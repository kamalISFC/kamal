const express = require("express");
const axios = require("axios");
const { prisma } = require("../prisma/prisma");
const { handleHighmarkError, isHighmarkErrorCandidate } = require("../handlers/highmarkErrorHandler");

const {
  eKycApplicantdata,
  eKycPersonaldata,
  eKycAddressdata,
} = require("./crypto_ext");
const imoniter = require('../service/imoniter')

const router = express.Router();

const HIGHMARK_BASE = process.env.HIGHMARK_BASE;
const HIGHMARK_ACCESS_CODE = process.env.HIGHMARK_ACCESS_CODE;
const HIGHMARK_APP_ID = process.env.HIGHMARK_APP_ID;
const HIGHMARK_MERCHANT_ID = process.env.HIGHMARK_MERCHANT_ID;
const HIGHMARK_CALLBACK_URL = process.env.HIGHMARK_CALLBACK_URL;
const HIGHMARK_PRODUCT_ID = process.env.HIGHMARK_PRODUCT_ID;
const HIGHMARK_CONSENT = process.env.HIGHMARK_CONSENT || "Y";

// Axios instance for logging
const axiosInstanceHIGHMARK = axios.create();

function formatDate(date) {
  // Convert UTC time to IST by adding 5 hours and 30 minutes
  const IST_OFFSET = 5.5 * 60; // in minutes
  const istDate = new Date(date.getTime() + IST_OFFSET * 60 * 1000);

  const dd = String(istDate.getDate()).padStart(2, '0');
  const mm = String(istDate.getMonth() + 1).padStart(2, '0');
  const yyyy = istDate.getFullYear();
  const hh = String(istDate.getHours()).padStart(2, '0');
  const mi = String(istDate.getMinutes()).padStart(2, '0');
  const ss = String(istDate.getSeconds()).padStart(2, '0');

  return `${dd}-${mm}-${yyyy} ${hh}:${mi}:${ss}`;
}

axiosInstanceHIGHMARK.interceptors.request.use(async (config) => {
  try {
    const data = {
      timestamp: new Date(),
      endpoint: config.url,
      method: config.method,
      dump: config.data,
    };
    const APILog = await prisma.CRIFRequestLog.create({ data });
           imoniter.insertdataimoniter('CRIFRequestLog', APILog)
    config.log = APILog;
    return config;
  } catch (error) {
    console.log("Error logging outgoing request:", error);
    return Promise.reject(error);
  }
});

axiosInstanceHIGHMARK.interceptors.response.use(
  async (response) => {
    console.log("Incoming response:", response);
    try {
      const data = {
        timestamp: new Date(),
        endpoint: response.config.url,
        method: response.config.method,
        dump: response.data,
        requestLogId: Number(response.config.log.id),
        // statusCode: response.status,
      };
      await prisma.CRIFResponseLog.create({ data });
             imoniter.insertdataimoniter('CRIFResponseLog', data)
      return response;
    } catch (error) {
      console.log("Error logging incoming response:", error);
      return Promise.reject(error);
    }
  },
  async (error) => {
    console.log("incoming Error:", error);
    try {
      const { config, response } = error;
      const dumpPayload = {
        isError: true,
        status: response?.status || null,
        statusText: response?.statusText || null,
        errorMessage: error.message,
        data: response?.data || null,
      };

      const data = {
        timestamp: new Date(),
        endpoint: config?.url,
        method: config?.method,
        dump: dumpPayload,
        requestLogId: config?.log?.id ? Number(config.log.id) : null,
      };
      await prisma.CRIFResponseLog.create({ data });
    } catch (loggingError) {
      console.log("Error logging failed API response:", loggingError);
    }
    return Promise.reject(error); // rethrow so caller still handles it
  }
);

const callHighmarkAPI = async (endpoint, body, headers = {}) => {
  try {
    const response = await axiosInstanceHIGHMARK.post(
      `${HIGHMARK_BASE}/${endpoint}`,
      body,
      { headers }
    );
    return response;
  } catch (error) {
    console.error("? Highmark API Error:", error.message);
    return error;
  }
};

function mapHighmarkStatus(code) {
  console.log("Mapping Highmark Status Code:", code);
  const HM_STATUS_MAP = {
    S07: {
      title: "Request Format Error",
      message: "Invalid request body/format.",
    },
    S00: { title: "Transaction Error", message: "Processing error." },
    S01: {
      title: "Authentication Successful",
      message: "Proceed to final fetch.",
    },
    S02: { title: "Authentication Failed", message: "All attempts consumed." },
    S03: { title: "User Cancelled", message: "User aborted." },
    S04: {
      title: "Authorization Incomplete",
      message: "Missing/invalid params.",
    },
    S05: { title: "Validation Failed", message: "Mandatory fields missing." },
    S08: {
      title: "Technical Error",
      message: "OrderId/accessCode reuse or timestamp issue.",
    },
    S09: { title: "No Hit", message: "No matching profile found." },
    S10: {
      title: "Auto-authentication",
      message: "System matched confidently.",
    },
    S11: {
      title: "Questionnaire Triggered",
      message: "Questions asked; up to 3 attempts.",
    },
  };

  return (
    HM_STATUS_MAP[code] || {
      title: "Unknown",
      message: "Unmapped status code.",
    }
  );
}

function assertOkStatusOrThrow(st, stageLabel, expected = []) {
  if (expected.length && !expected.includes(st)) {
    const meta = mapHighmarkStatus(st);
    const err = new Error(
      `${stageLabel}: ${meta.title} (${st}) - ${meta.message}`
    );
    err.details = { stage: stageLabel, status: st, meta };
    throw err;
  }
  return st;
}

function generateOrderId() {
  const alphabet = String.fromCharCode(65 + Math.floor(Math.random() * 26));
  const number = Math.floor(Math.random() * 1e7)
    .toString()
    .padStart(7, "0");
  return alphabet + number;
}

function validateHighmarkData(object, fullAddress1) {
  const errors = [];
  if (!object.first_name) errors.push("First Name is required");
  // if (!object.last_name) errors.push("Last Name is required");
  if (!object.date_of_birth) errors.push("Date of Birth is required");
  if (!object.mobile_number) errors.push("Mobile Number is required");
  if (!object.id_number) errors.push("KYC ID (PAN/Aadhaar/etc.) is required");
  if (!fullAddress1) errors.push("Address Line 1 is required");
  if (!HIGHMARK_MERCHANT_ID) errors.push("HIGHMARK_MERCHANT_ID is required");
  if (!HIGHMARK_PRODUCT_ID) errors.push("HIGHMARK_PRODUCT_ID is required");
  if (HIGHMARK_CONSENT !== "Y") errors.push("Consent (Y) is required");

  if (errors.length > 0)
    throw new Error("Validation Failed: " + errors.join(", "));
  return true;
}

router.post("/:id", async (req, res, next) => {
  try {
    const { id } = req.params;

    let personal = await prisma.PersonalDetail.findFirst({
      where: { applicant_id: Number(id) },
    });
    if (!personal) throw Error("No Personal Detail data found.");

    let applicant = await prisma.ApplicantDetail.findUnique({
      where: { id: personal.applicant_id, is_deleted: false },
    });
    let allApplicants = await prisma.ApplicantDetail.findMany({
      where: { lead_id: applicant?.lead_id, is_deleted: false },
    })
    if (!applicant) throw Error("No Applicant data found.");

    let address = await prisma.AddressDetail.findUnique({
      where: { applicant_id: personal.applicant_id },
    });
    if (!address) throw Error("No Address data found.");
            let work_income = await prisma.WorkIncomeDetail.findFirst({
          where: {
            applicant_id: Number(id) ,
          },
        });
         if (!work_income) throw Error("No Work Income data found.");

    if (applicant?.ekyc_data && applicant?.ekyc_data?.err === false) {
      applicant = eKycApplicantdata(applicant);
      personal = eKycPersonaldata(personal);
      address = eKycAddressdata(address);
    }

    const orderId = generateOrderId();
    const fullAddress1 = `${address.additional_flat_no_building_name || ""} ${
      address.additional_street_area_locality || ""
    }`.trim();

    validateHighmarkData(personal, fullAddress1);
   const accessCode1 = `${process.env.HIGHMARK_USER_ID}|${process.env.HIGHMARK_CUSTOMER_ID}|${process.env.HIGHMARK_PRODUCT_CODE}|${process.env.HIGHMARK_PASSWORD}|${formatDate(new Date())}`;
    const base641 = Buffer.from(accessCode1).toString('base64');
    const st1Headers = {
      orderId,
      accessCode: base641,
      appID: HIGHMARK_APP_ID,
      merchantID: HIGHMARK_MERCHANT_ID,
      "Content-Type": "text/plain",
    };

    const formatDOB = (dob) => {
      if (!dob) return "";
      const d = new Date(dob);
      return `${String(d.getDate()).padStart(2, "0")}-${String(
        d.getMonth() + 1
      ).padStart(2, "0")}-${d.getFullYear()}`;
    };

    const findDocumentNumber = (type) =>{

      if(!type) return ""

      let doc_match = null;


      if(personal?.id_type == type) doc_match = 'id_number';

      if(personal?.selected_address_proof == type) doc_match = 'address_proof_number';

      console.log("DOC MATCH",personal[doc_match])

      return (doc_match && doc_match?.length)?personal[doc_match] || "":""
    }
    const idNumber =
      personal?.id_type === "PAN" && personal?.id_number?personal?.id_number:
      work_income?.pan_number?work_income?.pan_number:""
    // const st1Body = [
    //   personal.first_name || "",
    //   personal.middle_name || "",
    //   personal.last_name || "",
    //   "",
    //   formatDOB(personal.date_of_birth),
    //   "",
    //   "",
    //   applicant?.applicant_type === "Primary Applicant"
    //     ? applicant?.mobile_number || ""
    //     : applicant?.applicant_type === "Co Applicant"
    //     ? (() => {
    //         const primaryNumber = allApplicants?.find(
    //           (d) => d.applicant_type === "Primary Applicant"
    //         )?.mobile_number;

    //         const currentCoApplicantNumber = applicant?.mobile_number;

    //         const otherCoApplicantNumber = allApplicants
    //           ?.filter(
    //             (d) =>
    //               d.applicant_type === "Co Applicant" &&
    //               d.mobile_number !== currentCoApplicantNumber
    //           )
    //           ?.map((d) => d.mobile_number)?.[0];

    //         return [
    //           primaryNumber,
    //           currentCoApplicantNumber,
    //           otherCoApplicantNumber,
    //         ]
    //           .filter(Boolean)
    //           .slice(0, 3)
    //           .join("||");
    //       })()
    //     : "",
    //   "",
    //   "",
    //   personal.email || "abc@abc.com",
    //   "",
    //   idNumber,
    //   "",
    //   "",
    //   "",
    //   "",
    //   "",
    //   "",
    //   "",
    //   "NA",
    //   "",
    //   "",
    //   fullAddress1,
    //   "",
    //   (address.additional_city || "").replace(/\s+/g, " "),
    //   address.additional_state || address.state || "",
    //   address.additional_pincode || "",
    //   "india",
    //   "",
    //   "",
    //   "",
    //   "",
    //   "",
    //   "",
    //   HIGHMARK_MERCHANT_ID,
    //   HIGHMARK_PRODUCT_ID,
    //   HIGHMARK_CONSENT,
    // ].join("|");
         const st1Body = [
      personal.first_name || "",
      personal.middle_name || "",
      personal.last_name || "",
      "",
      formatDOB(personal.date_of_birth),
      "",
      "",
      applicant?.applicant_type === "Primary Applicant"
        ? applicant?.mobile_number || ""
        :allApplicants?.find(
              (d) => d.applicant_type === "Primary Applicant"
            )?.mobile_number || "",   // end of 1
      applicant?.applicant_type === "Primary Applicant"?"":applicant?.mobile_number || "",   // end of 2
      applicant?.applicant_type === "Primary Applicant"?"":allApplicants
              ?.filter(
                (d) =>
                  d.applicant_type === "Co Applicant" &&
                  d.mobile_number !== applicant?.mobile_number
              )
              ?.map((d) => d.mobile_number)?.[0] || "", // end of 3
      personal.email || "abc@abc.com",
      "",
      idNumber || "",
      findDocumentNumber("Driving license"),
      findDocumentNumber("Voter ID"),
      findDocumentNumber("Passport"),
      "",
      findDocumentNumber("AADHAR"),   // UID/Adhaar
      "",
      "",
      "NA",
      "",
      "",
      fullAddress1,
      "",
      (address.additional_city || "").replace(/\s+/g, " "),
      address.additional_state || address.state || "",
      address.additional_pincode || "",
      "india",
      "",
      "",
      "",
      "",
      "",
      "",
      HIGHMARK_MERCHANT_ID,
      HIGHMARK_PRODUCT_ID,
      HIGHMARK_CONSENT,
    ].join("|");

    let st1Resp;
    try {
      const r = await callHighmarkAPI("initiate", st1Body, st1Headers);
      st1Resp = r?.data;
      console.log("Highmark Stage1 Response:", st1Resp);
    } catch (e) {
      throw new Error(
        `Highmark Stage1 failed: ${e?.message || "Request error"}`
      );
    }

    if (st1Resp?.status && isHighmarkErrorCandidate(st1Resp.status, 1)) {
      const result = await handleHighmarkError(st1Resp.status, 1, {
        applicantId: personal.applicant_id,
        response: st1Resp,
      });
      if (result && result.error) {
        return res.send({ ok: false, error: result, stage: 1, message: 'Highmark Stage1 error' });
      }
    }

    const st1Status = assertOkStatusOrThrow(st1Resp?.status, "Stage1", [
      "S06",
      "S00",
    ]);

    const reportId = st1Resp?.reportId;
    if (!reportId) throw new Error("Stage1: Missing reportId in response");
   const accessCode2 = `${process.env.HIGHMARK_USER_ID}|${process.env.HIGHMARK_CUSTOMER_ID}|${process.env.HIGHMARK_PRODUCT_CODE}|${process.env.HIGHMARK_PASSWORD}|${formatDate(new Date())}`;
    const base642 = Buffer.from(accessCode2).toString('base64');
    const st2Headers = {
      requestType: "Authorization",
      reportId,
      orderId,
      accessCode: base642,
      appID: HIGHMARK_APP_ID,
      merchantID: HIGHMARK_MERCHANT_ID,
      Accept: "application/xml",
      "Content-Type": "text/plain",
    };

    const st2Body = `${orderId}|${reportId}|${HIGHMARK_ACCESS_CODE}|${HIGHMARK_CALLBACK_URL}|N|N|Y`;

    let st2Resp;
    try {
      const r = await callHighmarkAPI("response", st2Body, st2Headers);
      st2Resp = r?.data;
    } catch (e) {
      throw new Error(
        `Highmark Stage2 failed: ${e?.message || "Request error"}`
      );
    }

    if (st2Resp?.status && isHighmarkErrorCandidate(st2Resp.status, 2)) {
      const result = await handleHighmarkError(st2Resp.status, 2, {
        applicantId: personal.applicant_id,
        response: st2Resp,
      });
      if (result && result.error) {
        return res.send({ ok: false, error: result, stage: 2, message: 'Highmark Stage2 error' });
      }
    }

    if (!st2Resp?.status)
      throw new Error("Stage2: Missing status in response.");
    if (st2Resp?.status && st2Resp?.status.startsWith("S")) {
      console.log(
        "----Stage2 completed successfully, waiting 3 seconds before Stage3..."
      );
      await new Promise((resolve) => setTimeout(resolve, 3000));
    }
  const accessCode = `${process.env.HIGHMARK_USER_ID}|${process.env.HIGHMARK_CUSTOMER_ID}|${process.env.HIGHMARK_PRODUCT_CODE}|${process.env.HIGHMARK_PASSWORD}|${formatDate(new Date())}`;
    const base64 = Buffer.from(accessCode).toString('base64');
    const st3Headers = {
      reportId,
      orderId,
      accessCode: base64,
      appID: HIGHMARK_APP_ID,
      merchantID: HIGHMARK_MERCHANT_ID,
      Accept: "application/xml",
      "Content-Type": "text/plain",
    };
    const st3Body = `${orderId}|${reportId}|${HIGHMARK_ACCESS_CODE}|${HIGHMARK_CALLBACK_URL}|N|N|Y`;

    let st3Resp;
    try {
      const r = await callHighmarkAPI("response", st3Body, st3Headers);
      st3Resp = r?.data;

      await prisma.PersonalDetail.update({
        where: { id: Number(personal.id) },
        data: { crif_pre_contentXml: JSON.stringify(st3Resp) },
      });
    } catch (e) {
      throw new Error(
        `Highmark Stage3 failed: ${e?.message || "Request error"}`
      );
    }

    if (st3Resp?.status && isHighmarkErrorCandidate(st3Resp.status, 3)) {
      const result = await handleHighmarkError(st3Resp.status, 3, {
        applicantId: personal.applicant_id,
        response: st3Resp,
      });
      if (result && result.error) {
        return res.send({ ok: false, error: result, stage: 3, message: 'Highmark Stage3 error' });
      }
    }

    return res.send({
      ok: true,
      stage1: st1Resp,
      stage2: st2Resp,
      stage3: st3Resp,
      status: {
        stage1: st1Status,
        stage2: st2Resp?.status,
        stage3: st3Resp?.status,
      },
    });
  } catch (error) {
    next(error);
  }
});

module.exports = router;