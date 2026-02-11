const express = require("express");
const router = express.Router();
const { prisma } = require("../prisma/prisma");

router.post("/", async (req, res) => {
  try {
    let data = JSON.parse(JSON.stringify(req.body));

    if (
      !data.purpose ||
      !data.full_name ||
      !data.mobile ||
      !data.place ||
      !data.visit_outcome
    ) {
      return res.status(400).json({
        success: false,
        message: "Required fields missing",
      });
    }

    data.geo_lat = data.geo_lat ? String(data.geo_lat) : "";
    data.geo_long = data.geo_long ? String(data.geo_long) : "";

    const visit = await prisma.Visit.create({
      data: data,
    });

    return res.status(201).json({
      success: true,
      message: "Visit created successfully",
      data: visit,
    });
  } catch (error) {
    console.error("Create Visit Error:", error);

    return res.status(500).json({
      success: false,
      message: "Internal Server Error",
    });
  }
});

router.get("/", async (req, res) => {
  try {
    const { fromDate, toDate, lo_id } = req.query;
    let user = req.user;
    const user_details = await prisma.user.findUnique({
      where: {
        id: user.id,
      },
    });

    const parseDate = (str) => {
      if (!str) return undefined;
      const [day, month, year] = str.split("-");
      return new Date(year, month - 1, day);
    };

    let whereClause = {};

    if (user_details.role === "Loan Officer") {
      whereClause.lo_id = user.id;
    } else if (user_details.role === "Branch Manager") {
      if (lo_id) {
        const loArray = lo_id
          .split(",")
          .map((i) => parseInt(i))
          .filter(Boolean);

        if (loArray.length) {
          whereClause.lo_id = { in: loArray };
        }
      } else {
        const employee_code = user_details.employee_code;
        const source_mapping = await prisma.SourceMapping.findMany({
          where: {
            OR: [
              { Source2: employee_code },

              { Source3: employee_code },

              { Source4: employee_code },

              { Source5: employee_code },

              { Source6: employee_code },

              { Source7: employee_code },
            ],
          },

          select: {
            Source1: true,
          },
        });

        const source1_values = source_mapping.map((record) => record.Source1);
        const lo_details = await prisma.user.findMany({
          where: {
            employee_code: {
              in: source1_values,
            },
          },

          select: {
            id: true,
          },
        });
        const lo_id = lo_details.map((record) => record.id);
        whereClause.lo_id = {
          in: lo_id,
        };
      }
    }

    if (fromDate || toDate) {
      whereClause.created_at = {};
      if (fromDate) {
        whereClause.created_at.gte = parseDate(fromDate);
      }
      if (toDate) {
        whereClause.created_at.lte = parseDate(toDate);
      }
    }

    console.log("where CLouse", whereClause);
    console.log("where CLouse", user);
    const visits = await prisma.visit.findMany({
      where: whereClause,
      orderBy: { created_at: "desc" },
    });

    const totalCount = await prisma.visit.count({
      where: whereClause,
    });

    return res.status(200).json({
      success: true,
      count: totalCount,
      data: visits,
    });
  } catch (error) {
    console.error("Get Visits Error:", error);
    return res.status(500).json({
      success: false,
      message: "Internal Server Error",
    });
  }
});

router.get("/search/:query", async (req, res) => {
  try {
    const { query } = req.params;
    const { fromDate, toDate, skip, take, loId } = req.query;

    const parseDate = (str) => {
      const [day, month, year] = str.split("-");
      return new Date(year, month - 1, day);
    };

    let whereClause = {
      OR: [
        { full_name: { contains: query,mode: "insensitive",  } },
        { id: { equals: Number(query) || undefined } },
      ],
    };

    if (fromDate || toDate) {
      whereClause.created_at = {};
      if (fromDate) whereClause.created_at.gte = parseDate(fromDate);
      if (toDate) whereClause.created_at.lte = parseDate(toDate);
    }

    if (loId) {
      whereClause.lo_id = Number(loId);
    }

    const perPage = take ? parseInt(take) : 10;
    const skipCount = skip ? parseInt(skip) : 0;

    const visits = await prisma.visit.findMany({
      where: whereClause,
      skip: skipCount,
      take: perPage,
      orderBy: { created_at: "desc" },
    });

    const totalCount = await prisma.visit.count({ where: whereClause });

    return res.status(200).json({
      success: true,
      count: totalCount,
      data: visits,
    });
  } catch (error) {
    console.error("Search Visits Error:", error);
    return res.status(500).json({
      success: false,
      message: "Internal Server Error",
    });
  }
});

router.get("/:id", async (req, res) => {
  try {
    const id = Number(req.params.id);

    const visit = await prisma.Visit.findUnique({
      where: { id },
    });
    if (!visit) {
      return res.status(404).json({
        success: false,
        message: "Visit not found",
      });
    }

    return res.status(200).json({
      success: true,
      data: visit,
    });
  } catch (error) {
    console.error("Get Single Visit Error:", error);
    return res.status(500).json({
      success: false,
      message: "Internal Server Error",
    });
  }
});

router.post("/:id", async (req, res) => {
  try {
    const id = Number(req.params.id);
    let data = JSON.parse(JSON.stringify(req.body));

    const existingVisit = await prisma.Visit.findUnique({
      where: { id },
    });

    if (!existingVisit) {
      return res.status(404).json({
        success: false,
        message: "Visit not found",
      });
    }

    data.geo_lat = data.geo_lat ? String(data.geo_lat) : existingVisit.geo_lat;

    data.geo_long = data.geo_long
      ? String(data.geo_long)
      : existingVisit.geo_long;

    const updatedData = {
      ...existingVisit,
      ...data,
    };

    delete updatedData.id;
    delete updatedData.created_at;
    delete updatedData.updated_at;

    const updatedVisit = await prisma.Visit.update({
      where: { id },
      data: updatedData,
    });

    return res.status(200).json({
      success: true,
      message: "Visit updated successfully",
      data: updatedVisit,
    });
  } catch (error) {
    console.error("Update Visit Error:", error);
    return res.status(500).json({
      success: false,
      message: "Internal Server Error",
    });
  }
});

module.exports = router;