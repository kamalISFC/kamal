const express       = require('express');
const axios = require("axios");
const { prisma } = require("../prisma/prisma");
require('dotenv').config();

const axiosInstanceScoreMe = axios.create();
axiosInstanceScoreMe.interceptors.request.use(async (config) => {
  try {
    const data = {
      timestamp: new Date(),
      endpoint: config.url,
      method: config.method,
      dump: config.data,
      applicant_id: Number(config?.meta?.applicant_id )?? null
    };
    const APILog = await prisma.ScoreMeRequestLog.create({ data });
    config.log = APILog;
    return config;
  } catch (error) {
    console.log("Error logging outgoing request:", error);
    return Promise.reject(error);
  }
});
axiosInstanceScoreMe.interceptors.response.use(
  async (response) => {
    console.log("Incoming response:", response);
    try {
      const data = {
        timestamp: new Date(),
        endpoint: response.config.url,
        method: response.config.method,
        dump: response.data,
        requestLogId: Number(response.config.log?.id),
        applicant_id: Number(response.config?.meta?.applicant_id )?? null
      };
      await prisma.ScoreMeResponseLog.create({ data });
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
        applicant_id: Number(config?.meta?.applicant_id )?? null
      };
      await prisma.ScoreMeResponseLog.create({ data });
    } catch (loggingError) {
      console.log("Error logging failed API response:", loggingError);
    }
    return Promise.reject(error);
  }
);

 const scoreme_api = async (pan_body, applicant_id) => {
  try {
    const response = await axiosInstanceScoreMe.post(
      process.env.SCOREME_URL,
      pan_body,
      {
        headers: {
          clientId: process.env.SCOREME_CLIENT_ID,
          clientSecret: process.env.SCOREME_CLIENT_SECRET,
          "Content-Type": "application/json",
        },
        meta: { applicant_id: Number(applicant_id) }
      }
    );

    return response.data;

  } catch (error) {
    console.log("***** ERROR in ScoreMe API *****");
    console.log(error?.response?.data || error.message);
    console.log("*******************************");

    return (
      error?.response?.data ?? {
        message: error.message,
        status: error.response?.status ?? 500,
      }
    );
  }
};

module.exports = { scoreme_api };