const { prisma } = require("../prisma/prisma");

const ERROR_ACTIONS = {
  "401": { stages: [1, 2, 3], action: "BAU" },
  S00: { stages: [1], action: "RUN_CRIF" },
  S01: { stages: [2], action: "BAU" },
  S02: { stages: [2], action: "RUN_CRIF" },
  S03: { stages: [2], action: "RUN_CRIF" },
  // S04: { stages: [3], action: "RERUN_STAGE2" },
  S05: { stages: [1, 2], action: "RUN_CRIF" },
  S06: { stages: [1], action: "BAU" },
  S07: { stages: [1], action: "RUN_CRIF" },
  S08: { stages: [1, 2, 3], action: "RUN_CRIF" },
  S09: { stages: [2], action: "BAU" },
  S10: { stages: [2], action: "BAU" },
  S11: { stages: [2], action: "RUN_CRIF" },
};


async function handleHighmarkError(errorCode, stage, context) {
  try {
    const matched = ERROR_ACTIONS[errorCode];
    const action =
      matched && matched.stages.includes(stage)
        ? matched.action
        : "UNKNOWN_CODE";

    console.log(`Error Code: ${errorCode}, Stage: ${stage}, Action: ${action}`);

      switch (action) {
        case "RUN_CRIF":
          if (context?.applicantId) {
          try {
            await prisma.PersonalDetail.update({
              where: { applicant_id: context.applicantId },
              data: { bre99_bureau_type: "CRIF" },
            });
          } catch (err) {
            console.error("Error updating PersonalDetail.bre99_bureau_type to CRIF:", err.message);
          }
        }
          return { next: "CALL_CRIF", action, error: true };
        case "BAU":
           return { next: "CONTINUE", action, error: false };
        // case "RERUN_STAGE2":
        //   return { next: "RERUN_STAGE2", action };
        case "RETRY_CRIF":
          return { next: "RETRY_THEN_CRIF", action, error: true };
        default:
          return { next: "STOP", action };
    }
  } catch (error) {
    console.error("Error in handleHighmarkError:", error.message);
    return { next: "ERROR", action: "FAILED_LOGGING" };
  }
}

function isHighmarkErrorCandidate(errorCode, stage) {
  if (!errorCode) return true;
  const matched = ERROR_ACTIONS[errorCode];
  if (matched && matched.stages.includes(stage)) {
    return matched.action !== "BAU";
  }
  if (String(errorCode) === "401") return true;
  return false;
}

module.exports = { handleHighmarkError, isHighmarkErrorCandidate };