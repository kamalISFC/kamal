const express = require("express");
const axios = require("axios");
const { prisma } = require("../prisma/prisma");
require("dotenv").config();
 
const axiosInstanceDMS = axios.create();
axiosInstanceDMS.interceptors.request.use(async (config) => {
  try {
    const data = {
      s3Url: config.data?.linkfile || "",
      applicant_id: config.data?.id || ""
    };
    const APILog = await prisma.DocVerifyRequestLog.create({ data });
    config.log = APILog;
 
    return config;
  } catch (error) {
    console.log("Error logging outgoing request:", error);
    return Promise.reject(error);
  }
});
axiosInstanceDMS.interceptors.response.use(
  async (response) => {
    console.log("Incoming response:", response);
    try {
      const data = {
        response_body: response?.data
 
      };
      await prisma.DocVerifyRequestLog.update({ where: { id: Number(response?.config?.log?.id) }, data });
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
        message: error.message,
        status: response?.status ?? null,
        statusText: response?.statusText ?? null,
        data: response?.data ?? null,
        errorCode: error.code || null,
        errorName: error.name || null,
        requestLogId: config?.log?.id ? Number(config.log.id) : null,
      };
      const data = {
        error_message: dumpPayload
      };
      await prisma.DocVerifyRequestLog.update({ where: { id: Number(config?.log?.id) }, data });
    } catch (loggingError) {
      console.log("Error logging failed API response:", loggingError);
    }
 
    return Promise.reject(error);
  }
);
 
const doc_upload_verify = async (body) => {
  try {
    /* const tokenResp = await axios.post(
      process.env.DMS_TOKEN_URL,
      new URLSearchParams({ grant_type: 'client_credentials' }),
      {
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Authorization': `Basic ${Buffer.from(`${process.env.DMS_CLIENT_ID}:${process.env.DMS_CLIENT_SECRET}`).toString('base64')}`,
      },
      }
    );*/
    const accessToken =
      "eyJraWQiOiJKOEcxTGRSeW1nTE9PMTgyRlFFdFlsK1Fzc1VWZ2FSMHMrcWowZTlvbnpJPSIsImFsZyI6IlJTMjU2In0.eyJzdWIiOiIxM244bmsxcnQ2NGJvbDIyMWs2bTVwdGFzNCIsInRva2VuX3VzZSI6ImFjY2VzcyIsInNjb3BlIjoiaHR0cHM6XC9cL2luZGlhc2hlbHRlcjQuYXV0aC5hcC1zb3V0aC0yLmFtYXpvbmNvZ25pdG8uY29tXC9SZWFkc2NvcGVcL3JlYWRzY29wZSIsImF1dGhfdGltZSI6MTc2NDY4Mjg4MCwiaXNzIjoiaHR0cHM6XC9cL2NvZ25pdG8taWRwLmFwLXNvdXRoLTIuYW1hem9uYXdzLmNvbVwvYXAtc291dGgtMl81SDVYT1RjYjEiLCJleHAiOjE3NjQ2ODY0ODAsImlhdCI6MTc2NDY4Mjg4MCwidmVyc2lvbiI6MiwianRpIjoiY2JiMGU4MWYtMTFjMy00YTQ0LWIzYzEtYjFmM2QyMzQxNjBiIiwiY2xpZW50X2lkIjoiMTNuOG5rMXJ0NjRib2wyMjFrNm01cHRhczQifQ.Awx_O4UXiW3dd3Rg6pDoVR0xdO6gHF9AZdags5TOk-Pe78ReQC07dFaGebaQAmQ2-Y9n41sU5ZoFVxZHp4yTCYbeSe7rkvgEt0Pd2HtGBZrTOyMppIEiQEA5hdiLODvadAPVZdtJGdHvd1QaJR9Kt8QhH5yGk0Z9lwKqWHaMgrKMBgk8sIkOWerPZU7-9A_-ABcSGQyvNuylPcJL9fW2L1NDc7dKyTz1AgcwFs7JObzy1lCe_C85IDfahDV3Zf4NiLjWwggG1eDOvuhoI5LuusT4idJTH4PpYqxOLbsvonu6v0sxYUMXqAlq7mRHYEF6_9i5CbdIwsdZlsgLC8wgiA"; // tokenResp?.data?.access_token
 
      let response;
      const verify_DOC_ENABLED = process.env.verify_DOC_ENABLED;
 
      if (verify_DOC_ENABLED === 1 || verify_DOC_ENABLED === "1" ) {
 
     response = await axiosInstanceDMS.post(
      process.env.DOC_API_URL,
      body,
      {
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
      }
    );
  }
    // const response = {"failed":0,"results":[{"classification":{"document_type_match":false,"documents":[{"category":"Legal Vetting Document","chronology_status":"Non-applicable","classification":"\u092d\u093e\u0930\u0924\u0940\u092f \u0917\u0948\u0930 \u0928\u094d\u092f\u093e\u092f\u093f\u0915 INDIA NON JUDICIAL, \u0930\u0941.5000 \u092a\u093e\u0901\u091a \u0939\u091c\u093e\u0930 \u0930\u0941\u092a\u092f\u0947 FIVE THOUSAND RUPEES, \u0909\u0924\u094d\u0924\u0930 \u092a\u094d\u0930\u0926\u0947\u0936 UTTAR PRADESH, \u0935\u093f\u0915\u094d\u0930\u092f \u092a\u0924\u094d\u0930 (Sale Deed/Letter) with property details","continuity_status":"Continuous","document_count_on_page":1,"document_number":1,"page_number":1,"subcategory":"Property Documents"},{"category":"Legal Vetting Document","chronology_status":"Non-applicable","classification":"\u0935\u093f\u0915\u094d\u0930\u092f \u092a\u0924\u094d\u0930 (Sale Deed/Letter) continuation with seller and buyer details, registration information, and official stamps","continuity_status":"Continuous","document_count_on_page":1,"document_number":1,"page_number":2,"subcategory":"Property Documents"},{"category":"Legal Vetting Document","chronology_status":"Non-applicable","classification":"\u092d\u093e\u0930\u0924\u0940\u092f \u0917\u0948\u0930 \u0928\u094d\u092f\u093e\u092f\u093f\u0915 INDIA NON JUDICIAL, \u0930\u0941.5000 \u092a\u093e\u0901\u091a \u0939\u091c\u093e\u0930 \u0930\u0941\u092a\u092f\u0947 FIVE THOUSAND RUPEES, \u0909\u0924\u094d\u0924\u0930 \u092a\u094d\u0930\u0926\u0947\u0936 UTTAR PRADESH, \u0935\u093f\u0915\u094d\u0930\u092f \u0938\u092e\u094d\u092a\u0924\u094d\u0924\u093f \u0915\u0940 \u0938\u0940\u092e\u093e\u092f\u0947 (property boundaries) and area details","continuity_status":"Continuous","document_count_on_page":1,"document_number":1,"page_number":3,"subcategory":"Property Documents"},{"category":"Legal Vetting Document","chronology_status":"Non-applicable","classification":"\u0935\u093f\u0915\u094d\u0930\u092f \u092a\u0924\u094d\u0930 (Sale Deed/Letter) continuation with stamp vendor details, official stamps, photo, and fingerprint","continuity_status":"Continuous","document_count_on_page":1,"document_number":1,"page_number":4,"subcategory":"Property Documents"},{"category":"Legal Vetting Document","chronology_status":"Non-applicable","classification":"\u092d\u093e\u0930\u0924\u0940\u092f \u0917\u0948\u0930 \u0928\u094d\u092f\u093e\u092f\u093f\u0915 INDIA NON JUDICIAL, \u090f\u0915 \u0939\u091c\u093e\u0930 \u0930\u0941\u092a\u092f\u0947 ONE THOUSAND RUPEES, \u0909\u0924\u094d\u0924\u0930 \u092a\u094d\u0930\u0926\u0947\u0936 UTTAR PRADESH, \u0935\u093f\u0915\u094d\u0930\u0947\u0924\u093e (seller) and \u0915\u094d\u0930\u0947\u0924\u093e (buyer) details","continuity_status":"Continuous","document_count_on_page":1,"document_number":1,"page_number":5,"subcategory":"Property Documents"},{"category":"Legal Vetting Document","chronology_status":"Non-applicable","classification":"\u0935\u093f\u0915\u094d\u0930\u092f \u092a\u0924\u094d\u0930 (Sale Deed/Letter) continuation with stamp vendor details, buyer's name (\u092e\u0941\u0915\u0947\u0936 \u092f\u093e\u0926\u0935), official stamps, photo, and fingerprint","continuity_status":"Continuous","document_count_on_page":1,"document_number":1,"page_number":6,"subcategory":"Property Documents"},{"category":"Legal Vetting Document","chronology_status":"Non-applicable","classification":"\u092d\u093e\u0930\u0924\u0940\u092f \u0917\u0948\u0930 \u0928\u094d\u092f\u093e\u092f\u093f\u0915 INDIA NON JUDICIAL, \u090f\u0915 \u0939\u091c\u093e\u0930 \u0930\u0941\u092a\u092f\u0947 ONE THOUSAND RUPEES, \u0909\u0924\u094d\u0924\u0930 \u092a\u094d\u0930\u0926\u0947\u0936 UTTAR PRADESH, \u0935\u093f\u0915\u094d\u0930\u092f \u0938\u092e\u094d\u092a\u0924\u094d\u0924\u093f \u0915\u093e \u0935\u093f\u0935\u0930\u0923 (property description) and '\u092b\u094d\u0930\u0940\u0939\u094b\u0932\u094d\u0921 \u0906\u0935\u093e\u0938\u093f\u0915 \u092a\u094d\u0932\u093e\u091f'","continuity_status":"Continuous","document_count_on_page":1,"document_number":1,"page_number":7,"subcategory":"Property Documents"},{"category":"Legal Vetting Document","chronology_status":"Non-applicable","classification":"\u0935\u093f\u0915\u094d\u0930\u092f \u092a\u0924\u094d\u0930 (Sale Deed/Letter) continuation with stamp vendor details, official stamps","continuity_status":"Continuous","document_count_on_page":1,"document_number":1,"page_number":8,"subcategory":"Property Documents"},{"category":"Legal Vetting Document","chronology_status":"Non-applicable","classification":"\u092d\u093e\u0930\u0924\u0940\u092f \u0917\u0948\u0930 \u0928\u094d\u092f\u093e\u092f\u093f\u0915, \u090f\u0915 \u0938\u094c \u0930\u0941\u092a\u092f\u0947 ONE HUNDRED RUPEES, \u0909\u0924\u094d\u0924\u0930 \u092a\u094d\u0930\u0926\u0947\u0936 UTTAR PRADESH, seller's declarations regarding the property and sale","continuity_status":"Continuous","document_count_on_page":1,"document_number":1,"page_number":9,"subcategory":"Property Documents"},{"category":"Legal Vetting Document","chronology_status":"Non-applicable","classification":"\u0935\u093f\u0915\u094d\u0930\u092f \u092a\u0924\u094d\u0930 (Sale Deed/Letter) continuation with stamp vendor details, official stamps","continuity_status":"Continuous","document_count_on_page":1,"document_number":1,"page_number":10,"subcategory":"Property Documents"},{"category":"Legal Vetting Document","chronology_status":"Non-applicable","classification":"\u092d\u093e\u0930\u0924\u0940\u092f \u0917\u0948\u0930 \u0928\u094d\u092f\u093e\u092f\u093f\u0915, \u090f\u0915 \u0938\u094c \u0930\u0941\u092a\u092f\u0947 ONE HUNDRED RUPEES, \u0909\u0924\u094d\u0924\u0930 \u092a\u094d\u0930\u0926\u0947\u0936 UTTAR PRADESH, details of ownership transfer, payment, and possession","continuity_status":"Continuous","document_count_on_page":1,"document_number":1,"page_number":11,"subcategory":"Property Documents"},{"category":"Legal Vetting Document","chronology_status":"Non-applicable","classification":"\u0935\u093f\u0915\u094d\u0930\u092f \u092a\u0924\u094d\u0930 (Sale Deed/Letter) continuation with stamp vendor details, official stamps, and a photo","continuity_status":"Continuous","document_count_on_page":1,"document_number":1,"page_number":12,"subcategory":"Property Documents"},{"category":"Legal Vetting Document","chronology_status":"Non-applicable","classification":"PLAN OF PLOT, SARLA VIHAR VILLE LONZ, TEHSIL & DISTT GHAZIABAD, PLOT AREA, SITE, SELLER'S SIGN, PUR. SIGN (Property Plan)","continuity_status":"Discontinuous","document_count_on_page":1,"document_number":1,"page_number":13,"subcategory":"Property Documents"},{"category":"Legal Vetting Document","chronology_status":"Non-applicable","classification":"Official stamp/seal page from '\u0926\u092b\u094d\u0924\u0930 \u0938\u092c \u0930\u091c\u093f\u0938\u094d\u091f\u094d\u0930\u093e\u0930 \u091a\u0924\u0941\u0930\u094d\u0925' (Office of Sub Registrar IV)","continuity_status":"Discontinuous","document_count_on_page":1,"document_number":1,"page_number":14,"subcategory":"Property Documents"},{"category":"Legal Vetting Document","chronology_status":"Non-applicable","classification":"\u092d\u093e\u0930\u0924\u0940\u092f \u0917\u0948\u0930 \u0928\u094d\u092f\u093e\u092f\u093f\u0915, \u090f\u0915 \u0938\u094c \u0930\u0941\u092a\u092f\u0947 ONE HUNDRED RUPEES, \u0909\u0924\u094d\u0924\u0930 \u092a\u094d\u0930\u0926\u0947\u0936 UTTAR PRADESH, final declarations, advocate's note, and photos","continuity_status":"Continuous","document_count_on_page":1,"document_number":1,"page_number":15,"subcategory":"Property Documents"},{"category":"Legal Vetting Document","chronology_status":"Non-applicable","classification":"\u0935\u093f\u0915\u094d\u0930\u092f \u092a\u0924\u094d\u0930 (Sale Deed/Letter) continuation with stamp vendor details, official stamps","continuity_status":"Continuous","document_count_on_page":1,"document_number":1,"page_number":16,"subcategory":"Property Documents"},{"category":"Legal Vetting Document","chronology_status":"Non-applicable","classification":"\u092d\u093e\u0930\u0924\u0940\u092f \u0917\u0948\u0930 \u0928\u094d\u092f\u093e\u092f\u093f\u0915, \u090f\u0915 \u0938\u094c \u0930\u0941\u092a\u092f\u0947 ONE HUNDRED RUPEES, \u0909\u0924\u094d\u0924\u0930 \u092a\u094d\u0930\u0926\u0947\u0936 UTTAR PRADESH, witness details and advocate's information","continuity_status":"Continuous","document_count_on_page":1,"document_number":1,"page_number":17,"subcategory":"Property Documents"},{"category":"Legal Vetting Document","chronology_status":"Non-applicable","classification":"\u0935\u093f\u0915\u094d\u0930\u092f \u092a\u0924\u094d\u0930 (Sale Deed/Letter) final registration details including book, volume, page numbers, date (27/01/2011), and registration authority","continuity_status":"Discontinuous","document_count_on_page":1,"document_number":1,"page_number":18,"subcategory":"Property Documents"}],"expected_document_type":"pan","file_id":"Sahil","gcs_url":"https://storage.googleapis.com/isfcbucket-1/Doc Identifier/Sahil.json","match_confidence":"High","overall_assessment":{"category_breakdown":{"Legal Vetting Document":18},"subcategory_breakdown":{"Property Documents":18},"total_documents_identified":1,"total_pages_analyzed":18},"timestamp":"2025-12-02T12:09:36.049688Z"},"file_id":"Sahil","index":0,"url":"https://s3.ap-south-1.amazonaws.com/testabhinav/Opportunities/AP-4119/Legal%20Vetting%20Document/Pro..."}],"status":"completed","successful":1,"total_urls":1}
    const result_ = response?.results?.[0] || response?.data?.results?.[0];
    const docMatch = result_?.result?.classification?.documentTypeMatch;
   
    // If no results or missing classification ? treat as error
    if (docMatch === false) {
      return { error: true, message: "Document type mismatch" };
    }
 
    return { error: false };
  } catch (error) {
    console.log("***** ERROR in Doc Upload Verify API *****");
    console.log(error?.response?.data || error.message);
    console.log("*******************************");
 
    return { error: false };
  }
};
 
module.exports = { doc_upload_verify };
 