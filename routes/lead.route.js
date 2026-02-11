const express = require("express");

const axios = require("axios");

const https = require("https");


const {

  S3Client,

  PutObjectCommand,

  GetObjectCommand,

} = require("@aws-sdk/client-s3");

const { v4: uuidv4 } = require("uuid");

const router = express.Router();

const { encrypt, decrypt,eKycApplicantdata,eKycPersonaldata,eKycAddressdata } = require('./crypto_ext'); //EKYC Data Encryption

// CRUD Router

const CRUDRouter = require("./CRUDRouter");

 


// Prisma

// const { PrismaClient } = require("@prisma/client");

// const prisma = new PrismaClient();

const {prisma,PrismaClient} = require('../prisma/prisma');

 

// Model Setup

const model = prisma.Lead;

 

 

const Regex = {

  pan:/^[A-Z]{5}[0-9]{4}[A-Z]$/,

  email:/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/,

  dob:/^\d{4}-\d{1,2}-\d{1,2}$/

}


// for comforable emi

function cleanString(input) {
  // Remove all non-alphanumeric characters
  const cleaned = input.replace(/[^0-9]/g, '');

  // If the cleaned string contains only digits, return it; else return null
  return /^\d+$/.test(cleaned) ? cleaned : null;
}


function safeParse(val) {
  return !isNaN(Number(val)) && val !== null && val !== "" && val !==0 ? Number(val) : 0;
}

function sortApplicants(applicant_data) {
  return applicant_data.sort((a, b) => {
    const aDetail = a?.workIncomeDetails?.[0] || {};
    const bDetail = b?.workIncomeDetails?.[0] || {};

    const a_other = safeParse(aDetail.salary_per_month) || safeParse(aDetail.pention_amount) || safeParse(aDetail.monthly_income);
    const b_other = safeParse(bDetail.salary_per_month) || safeParse(bDetail.pention_amount) || safeParse(bDetail.monthly_income);

    const a_income = aDetail.profession === 'Un-Employed' ? 0 : a_other;
    const b_income = bDetail.profession === 'Un-Employed' ? 0 : b_other;

    console.log("A IN",a_income);
        console.log("B IN",b_income)


    return b_income - a_income;
  });
}


function removeCharactersWorkIncome(args){

  if(!args || args == "") return "";

  const sanitized = args.replace(/[^a-zA-Z0-9]/g, '');

  return sanitized;

}


const sanitizeAAFormat = (date) => {

  if(!date || date == undefined || date == null) return ""

  const falseFormat = date?.trim()?.split('-');

  if(falseFormat && falseFormat?.length > 1){
    const formatted = falseFormat?.join('/')

    return formatted?.trim();
  }

  return date?.trim();

}

 

// Setting up AWS SDK with S3 v3

const s3Client = new S3Client({

  region: process.env.S3_REGION,

  credentials: {

    accessKeyId: process.env.S3_ACCESS_KEY_ID,

    secretAccessKey: process.env.S3_SECRET_ACCESS_KEY,

  },

});

 

// Setting up AWS SDK with S3 v3

const s3ClientDMS = new S3Client({

  region: process.env.DMS_S3_REGION,

  credentials: {

    accessKeyId: process.env.DMS_S3_ACCESS_KEY_ID,

    secretAccessKey: process.env.DMS_S3_SECRET_ACCESS_KEY,

  },

});

 

const removeSpecialCharacters = (str) => {
   if (!str) return "";
 
  let replaced =  str.replace(/[^a-zA-Z0-9\\/-\s,]/g, '');
  // Just in case apostrophes stay back
  replaced = replaced.replace(/'/g, '');
  return replaced
};

function removeSlash(input) {
  if (input === null || input === undefined) return "";
  return String(input).replace(/\//g, "");
}


// const ifGreaterThan50  = (str) => {

//         if (str.length > 50) {

//           return str.substring(str.length - 50);

//         }

//         return str;

// }

 

const ifGreaterThan50 = (str) => {

  if (str.length >= 50) {

      return str.substring(0, 49);  // Return the first 50 characters

  }

  return str;

};

 

 

 

class MainRouter extends CRUDRouter {

  constructor(model) {

    super(model);

  }

 

  setupRoutes() {

    super.setupRoutes();

 

    // Additional Routes

    this.router.get(

      "/get-phone-number/:phone_number",

      this.getByPhoneNumber.bind(this)

    );

    this.router.get(

      "/delete-number/:phone_number",

      this.deleteByPhoneNumber.bind(this)

    );

    this.router.get("/salesforce-push/:id", this.salesforce.bind(this));

    this.router.get(

      "/salesforce-push-docs/:id",

      this.salesforceUploadDoc.bind(this)

    );

    this.router.get(

      "/serviceQuery_salesforce/:id",

      this.serviceQuery_salesforce.bind(this)

    );

    this.router.get(

      "/serviceQuery_salesforce-docs/:id",

      this.serviceQuerySalesforceUploadDoc.bind(this)

    );

 

    // Lead Update Service Query Module

    this.router.post("/co-application-push-query", this.updatelead.bind(this));

  }

 

  async getImageAsBase64(url,bucket_type) {

    try {

      const decodedUrl = decodeURIComponent(url);
      let key = decodedUrl.split("/").pop();

      //key = key.replace(/ /g, "%20");


      // get the query bucket from db; ** 29-05

      const bucket_name = await prisma.thirdPartyApiCollection.findFirst({
        where:{
          type:"DMS"
        },
        select:{
          vendor:true
        }
      });

      let queryName = bucket_name?.vendor || "ITRUST-PROD"


      const isProd = url.includes(queryName);//"ITRUST-PROD");

 

      if (isProd) {

        key = `${queryName}/${key}`//`ITRUST-PROD/${key}`;

      }

 

      // Define the parameters for calling S3.getObject

      const params = {

        Bucket: process.env.S3_BUCKET,

        Key: key,

      };

 

      // Use the AWS SDK to fetch the object from S3

      const data = await s3Client.send(new GetObjectCommand(params));

 

      const objectData = await new Promise((resolve, reject) => {

        const chunks = [];

        data.Body.on("data", (chunk) => chunks.push(chunk));

        data.Body.on("end", () => resolve(Buffer.concat(chunks)));

        data.Body.on("error", reject);

      });

 

      return Buffer.from(objectData).toString("base64");

    } catch (error) {

      console.error("Error fetching or encoding image:", error);

      return "";

    }

  }

  async getImageAsBase64Old(url) {

    try {

      const axiosInstance = axios.create({

        httpsAgent: new https.Agent({

          rejectUnauthorized: false, // WARNING: This disables SSL certificate validation

        }),

      });

 

      const response = await axiosInstance.get(url, {

        responseType: "arraybuffer",

      });

 

      return Buffer.from(response.data).toString("base64");

    } catch (error) {

      console.error("Error fetching or encoding image:", error);

      return "";

    }

  }

 

  // Get Lead by Phone Number

  async getByPhoneNumber(req, res, next) {

    try {

      const { phone_number } = req.params;

      const object = await this.model.findMany({

        where: {

          phone_number: phone_number,

        },

        orderBy: {

          updated_at: "desc",

        },

      });

 

      if (!object || object.length === 0) throw Error("No data found");

      res.json(object);

    } catch (error) {

      next(error);

    }

  }

 

  // Delete Single Object with a particular phone number

  async deleteByPhoneNumber(req, res, next) {

    try {

      const { phone_number } = req.params;

      const object = await model.delete({

        where: {

          phone_number: String(phone_number),

        },

      });

      res.json(object);

    } catch (error) {

      next(error);

    }

  }

 

  async updatelead(req, res, next) {

    const { Application_Id, PWALO_OPP_Id, Applicant_Type } = req.body;

    try {

      let lead = await this.model.findFirst({

        where: {

          salesforce_application_id: Application_Id,

          // applicant_type:null

        },

      });

      if (!lead || lead.length === 0) throw Error("No data found");

 

       // to avoid re push issues or already pushed cases

 

 

       if(lead?.applicant_type !== null) {

 

        res.status(200).json({

          message:'success'

        })

 

        return;

      }

 

      lead = await this.model.update({

        where: {

          salesforce_application_id: Application_Id,

          id: lead.id,

        },

        data: {

          applicant_type: Applicant_Type,

          is_co_applicant_required: true,

          salesforce_opp_id: PWALO_OPP_Id,

          service_query_sfdc_submit_pwa:null,

          sfdc_service_query_upload_document_function:null,

          sfdc_status: null,

          bm_submit:null,

          status:"Lead",

          sfdc_count: 0,

          service_query_raised_date:new Date()

          // pushed_at: new Date(),      // service_query_raised_date:  ** NEED TO BE ADDED

        },

      });

 

      let _applicant_details = await prisma.ApplicantDetail.findMany({

        where: {

          lead_id: lead.id,

        },

      });

      let all_applicantdata = [];

      for (let j = 0; j < _applicant_details.length; j++) {

        all_applicantdata.push(_applicant_details[j].id);

      }

 

      for (let j = 0; j < all_applicantdata.length; j++) {

        console.log(all_applicantdata[j]);

        console.log(lead.id);

        await prisma.ApplicantDetail.update({

          where: {

            id: Number(all_applicantdata[j]),

            lead_id: lead.id,

          },

          data: {

            is_locked: true,

            locked_at: new Date(),

          },

        });

      }



      // sending confirmation sms to LO ** Notify  ** if error wont affect the query function


      try{
        const smsAlert = await this.globalSMSFunction('service_query',lead?.id);
      }

      catch(err) {

        console.log("*** ERROR SENDING SMS ALERT TO LO ***",err)
      }

 

      // Send Response

      return res.json({

        message: "Lead update successfully",

      });

    } catch (error) {

      next(error);

      // res.status(400).json({ error: "Username already exists" });

    }

  }

 

  ///////////////////////////SFDC Call////////////////////////////////////////


  // DOB CHECK ** STRICT 18 - 80


  isEighteenOrAbove = (date) => {

    if(Regex.dob.test(date) == false) {
      return {code:2,status:false}
    }

    const today = new Date();
    const [year, month, day] = date.split('-').map(Number);

    // check for non zero year ** case 0077

    if (year < 1 || year > 9999 || year?.toString()?.length !== 4 ) {
      return { code: 1, status: false };
    }

    const birthDate = new Date(year, month - 1, day);
  
    const MIN_ALLOWED_AGE = 18;
    const MAX_ALLOWED_AGE = 80;
  
    const age = today.getFullYear() - birthDate.getFullYear();
    const monthDifference = today.getMonth() - birthDate.getMonth();
    const dayDifference = today.getDate() - birthDate.getDate();
  
    // Check minimum age (18+)
    if (
      age < MIN_ALLOWED_AGE ||
      (age === MIN_ALLOWED_AGE && (monthDifference < 0 || (monthDifference === 0 && dayDifference < 0)))
    ) {
      return {code:1,status:false}
    }
  
    // Check maximum age (65 and below)
    if (
      age > MAX_ALLOWED_AGE ||
      (age === MAX_ALLOWED_AGE && (monthDifference > 0 || (monthDifference === 0 && dayDifference > 0)))
    ) {
  
      console.log("AGE><__",age)
      return {code:1,status:false}
    }
  
    return {status:true}
  
  }


  // format todays date for ** date of collection


  formatTodaysDate = () => {

    const today = new Date();
    const formatted = today.toISOString().split('T')[0];

    return formatted;

  }

 

 

 

  validate_pan = (number) => {

    if(!number || number == undefined) return false;

    number = number?.trim();

    if(["null","Null","NULL"]?.includes(number)) return false;
 

    let valid_pan = Regex.pan.test(number);

 

    if(!valid_pan || number.length !== 10) {

      return false;

    }

  }

 

 

  // SalesForce Push

  async salesforce(req, res, next) {

    const { id } = req.params;

   const client = require('../redis');

   let error_code = null;

    const lockKey = `lock:lead:${id}`;
    const lockValue = `${process.pid}-${Date.now()}`;

    try {

 

      // Lead

      let lead = await model.findUnique({

        where: {

          id: Number(id),

        },

      });

      if (!lead || lead.length === 0) throw Error("No lead data found");

      if (!lead.lo_id) throw Error("No LO User data found for this lead");

 
       //thread lock on single call using redis ** will be released in finally block  
      const lock_call = await client.set(lockKey,lockValue, { NX: true, EX: 60 });

      if(!lock_call){    // existing active request

        error_code = 1;
        throw new Error("Request Already in Progress!")
      }
      // User

      let user = await prisma.User.findUnique({

        where: {

           // id: req.user.id,      // replaced lo employee code with bm_employee code who is submitting the lead

           id:lead.lo_id,

 

        },

      });

      if (!user) throw Error("No LO User data found for this lead");

 

 

      console.log(user?.branch)

 

      console.log(user?.employee_code)

 

      // L&T

      let l_n_t_paid = await prisma.LTCharges.findFirst({

        where: {

          lead_id: Number(id),

          status: "Completed",

        },

      });

      if (!l_n_t_paid) throw Error("No Paid L&T data found for this lead");

 

 

      //check if LNT is null or date of collection does not exist

 

 

      let lnt_error = ""

 

 

      if(!l_n_t_paid?.payable_amount && !l_n_t_paid?.airpay_verify_amount) {

 

        lnt_error = "Payment Amount Not Available";

 

        // throw Error(lnt_error)

 

        res.status(500).json({

          error:lnt_error

        })

 

        return;

      }

      // if( !l_n_t_paid?.airpay_verify_transaction_time) {

 

      //   lnt_error = "Date of Collection could not be fetched as Transaction time is unavailable";

 

      //   // throw Error(lnt_error)

 

      //   res.status(500).json({

      //     error:lnt_error

      //   })

 

      //   return;

      // }

      // Reference Details

      let reference_details = await prisma.ReferenceDetails.findUnique({

        where: {

          lead_id: Number(id),

        },

      });

      // if (!reference_details)

      //   throw Error("No Reference Details data found for this lead");
      if (!reference_details) {
        let addition_ref = await prisma.ReferenceDetails.findUnique({


          where: {
            id: Number(lead.extra_1),
          },

        });

        if (!addition_ref) throw Error("No Reference Details data found for this lead");
        reference_details = addition_ref
      }
 

      // Property Details

      let property_detail = await prisma.PropertyDetail.findFirst({

        where: {

          lead_id: Number(id),

        },

        orderBy: {

          updated_at: "desc",

        },

      });

      if (!property_detail) {
        let addition_property = await prisma.PropertyDetail.findUnique({
 
 
          where: {
            id: Number(lead.extra_2),
          },
 
        });
 
        if (!addition_property) throw Error("No Property Details data found for this lead");
        property_detail = addition_property
      }
 

      // All Applicants

      let all_applicants = await prisma.ApplicantDetail.findMany({

        where: {

          lead_id: Number(id),

          is_deleted: false,

        },

      });

      if (!all_applicants) throw Error("No Applicant data found for this lead");

 

      // Primary Applicant

      let primary_applicant = await prisma.ApplicantDetail.findFirst({

        where: {

          lead_id: Number(id),

          is_primary: true,

          is_deleted: false,

        },

      });

      if (!primary_applicant)

        throw Error("No Primary Applicant data found for this lead");

 

      let primary_personal_detail = await prisma.PersonalDetail.findFirst({

        where: {

          applicant_id: primary_applicant.id,

        },

      });

      if (!primary_personal_detail)

        throw Error("No Personal Detail data found for this Primary Applicant");

 

      // Work Income of Primary Applicant

      let primary_work_income = await prisma.WorkIncomeDetail.findFirst({

        where: {

          applicant_id: primary_applicant.id,

        },

      });


      if (!primary_work_income)

        throw Error("No Work Income data found for this Primary Applicant");


      // sanitize work income to remove special characters

      let work_income_copy_primary = structuredClone(primary_work_income);

      // const required = ["flat_no_building_name","street_area_locality","town","landmark"];

      // for(const keys of Object.keys(work_income_copy_primary || {})){

      //   if(required?.includes(keys) && keys && keys?.length){
      //     let copy_key = removeCharactersWorkIncome(keys);
      //     work_income_copy_primary[keys] = copy_key
      //   }
      // }   ** commented will check and execute



      work_income_copy_primary.flat_no_building_name = (work_income_copy_primary.flat_no_building_name && work_income_copy_primary.flat_no_building_name?.length)?removeCharactersWorkIncome(work_income_copy_primary.flat_no_building_name):""

        work_income_copy_primary.street_area_locality = (work_income_copy_primary.street_area_locality && work_income_copy_primary.street_area_locality?.length)?removeCharactersWorkIncome(work_income_copy_primary.street_area_locality):""

         work_income_copy_primary.town = (work_income_copy_primary.town && work_income_copy_primary.town?.length)?removeCharactersWorkIncome(work_income_copy_primary.town):""

         
         work_income_copy_primary.landmark = (work_income_copy_primary.landmark && work_income_copy_primary.landmark?.length)?removeCharactersWorkIncome(work_income_copy_primary.landmark):""


         primary_work_income = work_income_copy_primary;
 

      // Address Detail of Primary Applicant

      let primary_address_detail = await prisma.AddressDetail.findFirst({

        where: {

          applicant_id: primary_applicant.id,

        },

      });

      if (!primary_address_detail)

        throw Error("No Address Detail data found for this Primary Applicant");

 

      // Banking of Primary Applicant

      let primary_banking_detail = await prisma.BankingDetails.findFirst({

        where: {

          applicant_id: primary_applicant.id,

        },

      });

      //   if (!primary_banking_detail) throw Error('No Banking Detail data found for this Primary Applicant');

 

      //if (!primary_banking_detail) throw Error('No Banking Detail data found for this Primary Applicant');

 

    if((primary_applicant?.ekyc_data!=null && primary_applicant?.ekyc_data?.err==false) || primary_applicant?.is_ekyc_verified){

        primary_applicant=eKycApplicantdata(primary_applicant);

        primary_personal_detail=eKycPersonaldata(primary_personal_detail);

        primary_address_detail=eKycAddressdata(primary_address_detail);       

    }

      console.log("all_applicants--" + all_applicants.length);

      // For each all_applicants get upload document

      let all_documents = [];

      for (let i = 0; i < all_applicants.length; i++) {

        let upload_document = await prisma.UploadDocument.findMany({

          where: {

            applicant_id: all_applicants[i].id,

            active: true,

            is_sfdc_pushed: false,

          },

        });

        if (!upload_document) {

          // Handle the case when upload document is not found

        }

        for (let j = 0; j < upload_document.length; j++) {

          all_documents.push(upload_document[j]);

        }

      }

 

      //for Account Agreegator PDF files

      let all_acc_agg_documents = [];

      for (let i = 0; i < all_applicants.length; i++) {  //start

        let banking_detail = await prisma.BankingDetails.findMany({

          where: {

            applicant_id: all_applicants[i].id,

          },

        });

        if (!banking_detail) {

          // Handle the case when upload document is not found

        }

        for (let j = 0; j < banking_detail.length; j++) {

          if (banking_detail[j].account_aggregator_file_paths != null) {

            all_acc_agg_documents.push(banking_detail[j]);

          }

        }

      }

 

 

      function leftTrimIfGreaterThan12(str) {

        if (str.length > 12) {

          return str.substring(str.length - 12);

        }

        return str;

      }

 

 

      // function ifGreaterThan50 (str) {

      //   if (str.length > 50) {

      //     return str.substring(str.length - 50);

      //   }

      //   return str;

      // }

 

      const ifGreaterThan50 = (str) => {

        if (str.length >= 50) {

            return str.substring(0, 49);  // Return the first 50 characters

        }

        return str;

    };

 

 

      console.log("all_acc_agg_documents--" + all_acc_agg_documents.length);

      console.log("all_documents--" + all_documents.length);

      let primary_upload_document = await prisma.UploadDocument.findMany({

        where: {

          applicant_id: primary_applicant.id,

          active: true,

          is_sfdc_pushed: false,

        },

      });

      if (!primary_upload_document)

        throw Error("No Upload Document data found for this Primary Applicant");

 

      /************************/

      /*SFDC API STARTS HERE  */

      /************************/

 

      // SFDC GLOBAL VARS

      let sfdc_warnings = [];

      let sfdc_upload_document_push_body;

      let sfdc_create_cibil_doc_api_push_body;

      let sfdc_create_cibil_data_api_push_body;

      let sfdc_create_cibil_data_api_push_body_list = [];

      let sfdc_create_cibil_doc_api_push_body_list = [];

      let sfdc_create_highmark_api_push_body;

      let sfdc_create_highmark_api_push_body_list = [];

      let sfdc_create_cibil_data_api_status = true;

      let sfdc_upload_document_status = true;

      let sfdc_create_cibil_doc_api_status = true;

      let sfdc_create_highmark_data_api_status = true;

      let sfdc_upload_document_function;

      let sfdc_upload_document_push_body_list = [];

 

      /*

                SFDC API 1st

            */

      const sfdc_supportbox_token = await this.sfdc_supportbox_token();

      const access_token = sfdc_supportbox_token.data.access_token;

 

      //await this.delay(5000); // add a 5 second await delay

 

      /*

                SFDC API 2nd

            */

 

      

      const sfdc_login = await this.sfdc_login_api(

         {

          empId: user?.employee_code, // "ISFC12959",

          branch: user?.branch, // "Gurugram-1"

        },

        access_token

      );

 

 

      console.log("HERE>>>", sfdc_login.data)

 

      const token_1 = sfdc_login.data.Token1;

      const token_2 = sfdc_login.data.Token2;

      if (!token_1) throw Error("No Token 1 found");

      if (!token_2) throw Error("No Token 2 found");

 

      //await this.delay(5000); // add a 5 second await delay

 

      /*

                SFDC API 3rd

            */

      // Applicant []

      let applicant_list = [];

           let applicant_data = [];
 
      let app_data = await prisma.ApplicantDetail.findMany({
 
        where: {
 
          lead_id: Number(id),
          is_deleted : false
        },
 
        orderBy: {
 
          is_primary: "desc",
 
        },
 
      });
 
 
      for(const applicant of app_data){
 
        let app_copy = {...applicant};
 
        let workIncome = await prisma.WorkIncomeDetail.findFirst({
          where:{
            applicant_id:Number(applicant?.id)
          },
               select:{
              salary_per_month:true,
              pention_amount:true,
              profession:true,
              monthly_income:true
            }
        });
 
     
        app_copy.workIncomeDetails = workIncome;
 
        applicant_data.push(app_copy);
 
      }
 
 
 


      console.log("REAL APPLICANT",applicant_data);

      let firstIndex = applicant_data[0];

      // sort applicants based on the order of earning ** new CR 02/06/25

      let updatedApplicants = sortApplicants(applicant_data?.slice(1));

      applicant_data = [firstIndex,...updatedApplicants];

      for (let i = 0; i < applicant_data.length; i++) {    // loop start submit

        let _applicant = await prisma.ApplicantDetail.findUnique({

          where: {

            id: applicant_data[i].id,

            is_deleted: false,

          },

        });

        if (!_applicant)

          throw Error("No Co-Applicant data found for this applicant id");

 

        let _personal_detail = await prisma.PersonalDetail.findUnique({

          where: {

            applicant_id: _applicant.id,

          },

        });

        if (!_personal_detail)

          throw Error(

            "No Co-Applicant personal_detail data found for this applicant id"

          );


          // ** HERE CHECK DOB


      //     // father name validation

          
      // let father_name = _personal_detail?.father_name;

      // if(!father_name || father_name?.length == 0 || father_name == "") {

        
      //   if(_applicant?.ekyc_data!=null && _applicant?.ekyc_data?.err==false && _applicant?.is_ekyc_verified){
          
      //     let father_name_adhaar = _applicant?.ekyc_data["poa"]["co"];

      //     if(father_name_adhaar?.length) {

      //       let updated_name = await prisma.personalDetail.update({
      //         where:{
      //           id:Number(_personal_detail?.id)
      //         },
      //         data:{
      //           father_name:father_name_adhaar
      //         }
      //       })
      //     }

      //     else {
      //       res.status(500).json({
      //         error:"Missing Father Name"
      //       })
      //     }

      //  }

      //  else {
      //   res.status(500).json({
      //     error:"Missing Father Name"
      //   })
      //  }


      // }

 

 

          let _work_income_detail = await prisma.WorkIncomeDetail.findFirst({

            where: {

              applicant_id: _applicant.id,

            },

          });

          if (!_work_income_detail)

            throw Error(

              "No Co-Applicant address_detail data found for this applicant id"

            );


            // remove characters of co applicant work income 

            let work_income_copy_coApp = structuredClone(_work_income_detail);

            work_income_copy_coApp.flat_no_building_name = (work_income_copy_coApp.flat_no_building_name && work_income_copy_coApp.flat_no_building_name?.length)?removeCharactersWorkIncome(work_income_copy_coApp.flat_no_building_name):""

        work_income_copy_coApp.street_area_locality = (work_income_copy_coApp.street_area_locality && work_income_copy_coApp.street_area_locality?.length)?removeCharactersWorkIncome(work_income_copy_coApp.street_area_locality):""

         work_income_copy_coApp.town = (work_income_copy_coApp.town && work_income_copy_coApp.town?.length)?removeCharactersWorkIncome(work_income_copy_coApp.town):""

         
         work_income_copy_coApp.landmark = (work_income_copy_coApp.landmark && work_income_copy_coApp.landmark?.length)?removeCharactersWorkIncome(work_income_copy_coApp.landmark):""

 
         _work_income_detail = work_income_copy_coApp;

          //#1 PAN VALIDATION

 

          if(_personal_detail?.id_type == 'PAN') {       // ** HERE (normal)

 

            // check if the PAN NUMBER Exists of not

 

            //

 

            let pan_number = _personal_detail?.id_number;

 

            if(!pan_number || pan_number == null) {

 

              let ocr_resp_pan = _applicant?.id_type_ocr_data?.["PAN"]?.["response"]?.["result"]?.["number"];

 

              if(ocr_resp_pan) {

                pan_number = ocr_resp_pan;

              }

            }

            if(!pan_number) {

              res.status(500).json({

                error:"INVALID PAN NUMBER DETECTED"

              })
              return;

            }    // return early if not PAN NUMBER after check


            let validate = this.validate_pan(pan_number);

 

            if(validate == false) {

              // throw Error(

              //   "INVALID PAN ID NUMBER DETECTED"

              // );

 

              res.status(500).json({

                error:"INVALID PAN NUMBER DETECTED"

              })
              return;

            }

            // additionaly check if work income pan exists or not and validate if not update **

            let work_income_pan = _work_income_detail?.pan_number;

            if(work_income_pan && work_income_pan?.length){

              let validated_pan = this.validate_pan(work_income_pan);

              if(validated_pan == false){
                  await prisma.WorkIncomeDetail.update({

                where: {

                  id: Number(_work_income_detail?.id),

                },

                data:{

                  pan_number:pan_number

                }

              });

              _work_income_detail.pan_number = pan_number

              
              }
            }
            else{

               await prisma.WorkIncomeDetail.update({

                where: {

                  id: Number(_work_income_detail?.id),

                },

                data:{

                  pan_number:pan_number

                }

              });
              _work_income_detail.pan_number = pan_number


            }


          }

 

        let _address_detail = await prisma.AddressDetail.findUnique({

          where: {

            applicant_id: _applicant.id,

          },

        });

        if (!_address_detail)

          throw Error(

            "No Co-Applicant address_detail data found for this applicant id"

          );

 

 

          //#2 PAN NUMBER VALIDATION

          if(_work_income_detail?.pan_number && _work_income_detail?.pan_number !== "" && _work_income_detail?.pan_number !== null) {

 

            let validate = this.validate_pan(_work_income_detail?.pan_number);

 

            if(validate == false)  { // additional check for PAN number

 

              // throw Error("INVALID PAN NUMBER DETECTED");

 

              res.status(500).json({

                error:"INVALID PAN NUMBER DETECTED"

              })

    

              return;

 

            }

          }

 

        let _banking_detail = await prisma.BankingDetails.findFirst({

          where: {

            applicant_id: _applicant.id,

          },

        });

        let _banking_temp = true; // Need this flag for SFDC Banking detail AA and PD response refer bottom json body code "BankingDetails" for clarity

        if (!_banking_detail) _banking_temp = false;

        // Old Logic: _banking_temp ? _banking_detail.account_aggregator_response ? _banking_detail.account_aggregator_response : _banking_detail.penny_drop_response : primary_banking_detail.account_aggregator_response ? primary_banking_detail.account_aggregator_response : primary_banking_detail.penny_drop_response

 

        //Populate EKYC Encrypted Data

        if((_applicant?.ekyc_data!=null && _applicant?.ekyc_data?.err==false) || _applicant?.is_ekyc_verified){

          _applicant=eKycApplicantdata(_applicant);

          _personal_detail=eKycPersonaldata(_personal_detail);

          _address_detail=eKycAddressdata(_address_detail);       

       }


       let validDob = this.isEighteenOrAbove(_applicant?.date_of_birth);

       if(validDob?.status == false || !validDob?.status) {


        //
        res.status(500).json({

          error:validDob?.code == 2?"INVALID DATE OF BIRTH FORMAT":"Date of Birth is Required. Minimum age must be between 18 and 80"

        })

        return;
       }

 

        let final_banking_detail;

        let is_penny_drop = false;

        let is_account_aggregator = false;

 

        // If Banking Detail is not present for Co-Applicant then use Primary Applicant Banking Detail    ** IDENT

        if (_banking_temp)

          if (_banking_detail.account_aggregator_response) {

            final_banking_detail = _banking_detail.account_aggregator_response;

            is_account_aggregator = true;

          } else {

            final_banking_detail = _banking_detail.penny_drop_response;

            is_penny_drop = true;

          }

        else if (primary_banking_detail?.account_aggregator_response) {

          final_banking_detail =

            primary_banking_detail.account_aggregator_response;

          is_account_aggregator = true;

        } else if (primary_banking_detail?.penny_drop_response) {

          final_banking_detail = primary_banking_detail.penny_drop_response;

          is_penny_drop = true;

        }

 

        // Add additional data

        final_banking_detail = final_banking_detail || {};

        final_banking_detail.Account_Name = _banking_detail?.account_holder_name

          ? String(_banking_detail?.account_holder_name)

          : "";

        final_banking_detail.Account_Number = _banking_detail?.account_number

          ? String(_banking_detail?.account_number)

          : "";

        final_banking_detail.ISFC = _banking_detail?.ifsc_code

          ? String(_banking_detail?.ifsc_code)

          : "";

 

        let _upload_document = await prisma.UploadDocument.findMany({

          where: {

            applicant_id: _applicant.id,

          },

        });

 

        // Get State Code

        let state_pin = await prisma.StatePin.findFirst({

          where: {

            pincode: Number(_address_detail.current_pincode),

          },

        });

 

        // Get State Code - Permanent

        let additional_state_pin;

        try {

          additional_state_pin = await prisma.StatePin.findFirst({

            where: {

              pincode: Number(_address_detail.additional_pincode),

            },

          });

        } catch (error) {

          additional_state_pin = "";

        }

 

        // BRE101 Display Details

        const displayData = _applicant.bre_101_response.body.Display;

 

        // Micro API Responses - We need this in SFDC Body

        const _dedupe = _personal_detail.dedupe_response;

        const _voter = _personal_detail.voter_response;

        const _dl = _personal_detail.dl_response;

        const _uan = _personal_detail.uan_response;

        const _gst = _work_income_detail.gst_response;

 

        let Salutation = "";

        if (_personal_detail.gender === "Male") {

          Salutation = "Mr.";

        } else if (_personal_detail.gender === "Female") {

          Salutation = _personal_detail.marital_status ? "Mrs." : "Ms.";

        } else if (_personal_detail.gender === "Third Gender") {

          Salutation = "Mr.";

        } else {

          Salutation = "Mr.";

        }

 

        // EKYC Response

        let ekyc_response = _applicant.ekyc_data;

        let ekyc_body = {

          Aadhar_XML: "",

          Aadhar_Photo: "",

          Aadhar_Gender: "",

          Aadhar_Street: "",

          Aadhar_District: "",

          Aadhar_House_No: "",

          Aadhar_Landmark: "",

          Aadhar_Location: "",

          Aadhar_Full_Name: "",

          Aadhar_Time_Stamp: "",

          Aadhar_Father_Name: "",

          Aadhar_Mother_Name: "",

          Aadhar_Post_Office: "",

          Aadhar_Husband_Name: "",

          Aadhar_Sub_District: "",

          Aadhar_Date_of_Birth: "",

          Aadhar_Number_Masked: "",

          Aadhar_Relative_Name: "",

          Aadhar_Combined_Address: "",

          Aadhar_Village_City_Town: "",

        };

 

        if (ekyc_response && ekyc_response.err != true) {

          ekyc_body = {

            Aadhar_XML: "",//String(ekyc_response["respAsB64"]),

            Aadhar_Photo: String(ekyc_response["poi"]["photo"]),

            Aadhar_Gender: String(ekyc_response["poi"]["gender"]),

            Aadhar_Street: String(ekyc_response["poa"]["street"]),

            Aadhar_District: String(ekyc_response["poa"]["dist"]),

            Aadhar_House_No: String(ekyc_response["poa"]["house"]),

            Aadhar_Landmark: String(""), // This information is not provided in the JSON

            Aadhar_Location: String(ekyc_response["poa"]["loc"]),

            Aadhar_Full_Name: String(ekyc_response["poi"]["name"]),

            Aadhar_Time_Stamp: String(ekyc_response["ts"]),

            Aadhar_Father_Name: String(ekyc_response["poa"]["co"]), //if "S/O" in ekyc_response["poa"]["co"] else "",

            Aadhar_Mother_Name: String(""), // This information is not provided in the JSO)N

            Aadhar_Post_Office: String(ekyc_response["poa"]["pc"]),

            Aadhar_Husband_Name: String(ekyc_response["poa"]["co"]), //if "W/O" in ekyc_response["poa"]["co"] else "",

            Aadhar_Sub_District: String(""), // This information is not provided in the JSO)N

            Aadhar_Date_of_Birth: String(ekyc_response["poi"]["dob"]),

            Aadhar_Number_Masked: String(ekyc_response["poi"]["aadhaarNumber"]),

            Aadhar_Relative_Name: String(""), // This information is not provided and needs further clarification

            Aadhar_Combined_Address: String(""), // This information is not provided and needs further clarification

            Aadhar_Village_City_Town: String(ekyc_response["poa"]["vtc"]),

          };

        }

 

        function generateFullName(firstname, middlename, lastname,sanitize) {

          if(sanitize){
            
  const nameParts = [];

  if (firstname) nameParts.push(firstname);
  if (middlename) nameParts.push(middlename);
  if (lastname) nameParts.push(lastname);

  return nameParts.join(' ').trim();

          }

          const fullName =

            middlename !== ""

              ? lastname !== ""

                ? `${firstname} ${middlename} ${lastname}`

                : `${firstname} ${middlename}`

              : lastname !== ""

              ? `${firstname} ${lastname}`

              : `${firstname} ${firstname}`;

          return fullName;

        }


        function checkObjectValue(args) {

          if(args && typeof args === 'object'){
            return Object.keys(args)?.length > 0
          }

          return false

        }
        // Gaurav Changes on 9 Nov 2025
	function getPANStatusText(code) {

          const statusMap = {

            "E": "EXISTING AND VALID",

            "F": "Marked as Fake",

            "X": "Marked as Deactivated",

            "D": "Deleted",

            "N": "Record (PAN) Not Found in ITD Database / Invalid PAN",

            "EA": "Existing and Valid but marked as Amalgamation in ITD database",

            "EC": "Existing and Valid but marked as Acquisition in ITD database",

            "ED": "Existing and Valid but marked as Death in ITD database",

            "EI": "Existing and Valid but marked as Dissolution in ITD database",

            "EL": "Existing and Valid but marked as Liquidated in ITD database",

            "EM": "Existing and Valid but marked as Merger in ITD database",

            "EP": "Existing and Valid but marked as Partition in ITD database",

            "ES": "Existing and Valid but marked as Split in ITD database",

            "EU": "Existing and Valid but marked as Under Liquidation in ITD database"

          };



          return statusMap[code] || "Unknown Status";

        }
        // Gaurav Changes on 9 Nov 2025
        // Push all the fetched stuff here

        function getAadharSeedingStatus(status) {
          if (!status ) return "";
          const value = status.toLowerCase();
          if (value === 'y') return 'Yes';
          if (value === 'n') return 'No';

          return '';
        }

        let _push_body = {      // here

          iTrust_Applicant_Id: _applicant.id ? String(_applicant.id) : "", //Table-ApplicantDetail ;Field-id

          Aadhar_Data: "Yes", //Default

          // new pan data included here **

          KYCLogs: {
	PAN_No:_personal_detail?.pan_response?.pan || "",
        Name_of_PAN_Validator: checkObjectValue(_personal_detail?.pan_response)?generateFullName(

              _applicant.first_name,

              _applicant.middle_name,

              _applicant.last_name,
              true

            ):"",
        //PAN_Status_New:_personal_detail?.pan_response?.pan_status || "",
        PAN_Status_New:(_personal_detail?.pan_response?.pan_status && getPANStatusText(_personal_detail?.pan_response?.pan_status)) || "",
        PAN_Verified: _personal_detail?.is_pan_verified || "",
        Seeding_Status_New: _personal_detail?.pan_response?.seeding_status || "",
        Response_Code_New: _personal_detail?.pan_response?.response_Code || "",
        ErrorMessage: "",
        //IsDOB: "",
        //IsName: "",
  	IsDOB: _personal_detail?.pan_response?.dob=="Y"?"true":"false",
        IsName: _personal_detail?.pan_response?.name=="Y"?"true":"false",
        Employee_Code: ""
      },

          Aadhar_Data_Details: {

            Name: generateFullName(

              _applicant.first_name,

              _applicant.middle_name,

              _applicant.last_name

            ),

            // "Name"          : _applicant.first_name ? String(_applicant.first_name) : "",//Table-ApplicantDetail ;Field-first_name

            Date_Of_Birth: "",

            Email: "",

            Gender: "",

            Phone: _personal_detail.mobile_number

              ? String(_personal_detail.mobile_number)

              : "", //Table-PersonalDetail ;Field-mobile_number

            CO: "",

            District: "",

            House: "",

            LC: "",

            LM: "",

            PC: "",

            PO: "",

            State: "",

            Sub_District: "",

            VTC: "",

            Street: "",

            Country: "",

            PHTPATH: "",

            UID: "",

          },

          Personal_Information: {

            salutation: Salutation, // Logic- Gender = male-> Mr. , Gender = Female + Unmarried -> Ms. , gender = Female + Married -> Mrs.

            Customer_First_Name: _applicant.first_name

              ? String(_applicant.first_name)

              : "", //Table-ApplicantDetail ;Field-first_name

            Customer_Last_Name: _applicant.last_name

              ? String(_applicant.last_name)

              : String(_applicant.first_name), //Table-ApplicantDetail ;Field-last_name

            org_name: _work_income_detail.company_name

              ? String(_work_income_detail.company_name)

              : _work_income_detail.business_name

              ? String(_work_income_detail.business_name)

              : "", //Company name or Business name on work and Income details page

            entity_type: "",


            Relation_With_Main_Applicant:_applicant?.is_primary?"":_personal_detail?.relation_with_main_applicant || "",

            Aadhar_Number:

              _personal_detail.id_type == "AADHAR"

                ? leftTrimIfGreaterThan12(String(_personal_detail.id_number.replaceAll('*', 'X')))

                : _personal_detail.selected_address_proof == "AADHAR"

                ? leftTrimIfGreaterThan12(String(_personal_detail.address_proof_number.replaceAll('*', 'X')))

                : "", //Table-PersonalDetail ;Field-if id_number=aadhar then yes

            // "Aadhar_Number"                         :   _personal_detail.id_type == "Aadhar" ? String(_personal_detail.id_number) : "",//Table-PersonalDetail ;Field-if id_number=aadhar then yes

            Father_Name: _personal_detail.father_name

              ? String(_personal_detail.father_name)

              : "", //Table-PersonalDetail ;Field-father_name

            Spouse_Name: _personal_detail.spouse_name

              ? String(_personal_detail.spouse_name)

              : "", //Table-PersonalDetail ;Field-presently not there

            Mother_Name: _personal_detail.mother_name

              ? String(_personal_detail.mother_name)

              : "", //Table-PersonalDetail ;Field-mother_name

            Date_Of_Birth: _applicant.date_of_birth

              ? String(_applicant.date_of_birth)

              : "", //Table-ApplicantDetail ;Field-date_of_birth

            Email_Address: _personal_detail?.is_email_verified && _personal_detail?.email && Regex.email.test(_personal_detail?.email)  // #4 Email not mandatory hence validating if passed will be sent otherwise empty string

              ? String(_personal_detail?.email)

              : "", //Table-PersonalDetail ;Field-email

              Current_Address: removeSlash(_address_detail.additional_type_of_residence)

              ? removeSlash(removeSpecialCharacters(`${_address_detail.current_flat_no_building_name} ${_address_detail.current_street_area_locality} ${_address_detail.current_town} ${_address_detail.current_landmark}`))

              : "", //Table-AddressDetail ;Field-current address

 

            Additional_Address_same_as_above: String(

              _address_detail.extra_params

                ?.additional_address_same_as_current || ""

            ), // "yes",//Table-AddressDetail ;Field-dump->permanent_address_same_as_current

            Additional_Address_Type:

              _address_detail.additional_type_of_residence == "Permanent"

                ? "Permanent"

                : "Communication", // "Residential",

 

                Additional_Address:

                _address_detail.additional_type_of_residence == "Permanent"

                  ? removeSlash(removeSpecialCharacters(`${_address_detail.additional_flat_no_building_name} ${_address_detail.additional_street_area_locality} ${_address_detail.current_town} ${_address_detail.current_landmark}`))

                  : "", //Table-AddressDetail ;Field-permanent address

            Gender: _personal_detail.gender

              ? String(_personal_detail.gender)

              : "", //Table-PersonalDetail ;Field-gender acceptable values (Male/Female/Third Gender)

            Qualification: _personal_detail.qualification

              ? String(_personal_detail.qualification)

              : "", //Table-PersonalDetail ;Field-qualification

            Mobile_Number: _applicant.mobile_number

              ? String(_applicant.mobile_number)

              : "", //Table-ApplicantDetail ;Field-mobile_number

            OTP: _applicant.otp ? String(_applicant.otp) : "", //Table-ApplicantDetail ;Field-otp

            Line1_Address: removeSlash(_address_detail.current_flat_no_building_name)

            ? removeSlash(String(removeSpecialCharacters(_address_detail.current_flat_no_building_name)))

            : "", //Table-AddressDetail ;Field-current_flat_no_building_name

          Line2_Address: removeSlash(_address_detail.current_street_area_locality)

            ? removeSlash(String(removeSpecialCharacters(_address_detail.current_street_area_locality)))

            : "", //Table-AddressDetail ;Field-current_street_area_locality

          Line3_Address: removeSlash(_address_detail.current_town)

            ? removeSlash(String(removeSpecialCharacters(_address_detail.current_town)))

            : "", //Table-AddressDetail ;Field-current_town

          City_Address: removeSlash(_address_detail.current_city)

            ? removeSlash(String(removeSpecialCharacters(_address_detail.current_city)))

            : "", //Table-AddressDetail ;Field-current_city

          State_Address: removeSlash(_address_detail.current_state)

            ? removeSlash(String(removeSpecialCharacters(_address_detail.current_state)))

            : "", //Table-AddressDetail ;Field-current_state

 

            Pin_Address: _address_detail.current_pincode

              ? String(_address_detail.current_pincode)

              : "", //Table-AddressDetail ;Field-current_pincode

            State_Code: state_pin

              ? String(state_pin.state_code).padStart(2, "0")

              : "", //Table-StatePin ;Field-State_code(mandatory two digits - 01,02,...0X)

            Sub_District_Address: state_pin ? String(state_pin.district) : "", //Table-StatePin ;Field-District

            District_Address: state_pin ? String(state_pin.district) : "", //Table-StatePin ;Field-District

            Area_Address: "",

            pr_Line1_Address: removeSlash(_address_detail.additional_flat_no_building_name)

              ? removeSlash(String(removeSpecialCharacters(_address_detail.additional_flat_no_building_name)))

              : "", //Table-AddressDetail ;Field-additional_flat_no_building_name

            pr_Line2_Address: removeSlash(_address_detail.additional_street_area_locality)

              ? removeSlash(String(removeSpecialCharacters(_address_detail.additional_street_area_locality)))

              : "", //Table-AddressDetail ;Field-additional_street_area_locality

            pr_Line3_Address: removeSlash(_address_detail.additional_town)

              ? removeSlash(String(removeSpecialCharacters(_address_detail.additional_town)))

              : "", //Table-AddressDetail ;Field-additional_town

            pr_City_Address: removeSlash(_address_detail.additional_city)

              ? removeSlash(String(removeSpecialCharacters(_address_detail.additional_city)))

              : "", //Table-AddressDetail ;Field-additional_city

            pr_State_Address: removeSlash(_address_detail.additional_state)

              ? removeSlash(String(removeSpecialCharacters(_address_detail.additional_state)))

              : "", //Table-AddressDetail ;Field-additional_state

 

            pr_Pin_Address: _address_detail.additional_pincode

              ? String(_address_detail.additional_pincode)

              : "", //Table-AddressDetail ;Field-additional_pincode

            pr_District_Address: additional_state_pin

              ? String(additional_state_pin.district)

              : "", //Table-StatePin ;Field-District

            pr_Sub_District: additional_state_pin

              ? String(additional_state_pin.district)

              : "", //Table-StatePin ;Field-District

            pr_Area: "",

            Phone_Number: _applicant.mobile_number

              ? String(_applicant.mobile_number)

              : "", //Table-ApplicantDetail ;Field-mobile_number

            Marital_Status: _personal_detail.marital_status

              ? String(_personal_detail.marital_status)

              : "", //Table-PersonalDetail ;Field-marital_ststus

            Religion: _personal_detail.religion

              ? String(_personal_detail.religion)

              : "", //Table-PersonalDetail ;Field-religion

            Preferred_Language: _personal_detail.preferred_language

              ? String(_personal_detail.preferred_language)

              : "", //Table-PersonalDetail ;Field-preferred_language

            Disability: "",

            Add_On_Proof: "",
            PAN_api:_personal_detail?.pan_response || "",

            PAN: (_work_income_detail.pan_number && _work_income_detail.pan_number?.length && !["Null","null","NULL"].includes(_work_income_detail.pan_number?.trim()))? String(_work_income_detail.pan_number):"", //either Table-PersonalDetail ;Field-if id_type=PAN then id_number or table-WorkIncomeDetail ;Field-PAN Number

            isPanVerified: _personal_detail.is_pan_verified ? "true" : "false", // Table-PersonalDetail ;Field-is_pan_verified

            //after discussion with mayank if pan enter then false else true 5 jun 2024  vijay uniyal

            Form_60: _work_income_detail.pan_number ? "false" : "true", // Form60 will be the inverse of is_pan_verified // Mayank told me to do this // As per CR table-WorkIncomeDetail, dropdown form 60

            Applicant_Flag: _applicant.is_primary

              ? String("primary applicant")

              : "co applicant", //Table-ApplicantDetail ;Field-applicant_type = primary/co applicant

            driving_LC:

              _personal_detail.id_type == "Driving license"

                ? String(_personal_detail.id_number)

                : "", //Table-PersonalDetail ;Field-if (id_type=driving license then id_number|| address_type=driving license then address_proof_number)

            voterID:

              _personal_detail.id_type == "Voter"

                ? String(_personal_detail.id_number)

                : "", //Table-PersonalDetail ;Field-if (id_type=voter then id_number|| address_type=voter then address_proof_number)

            passpost:

              _personal_detail.id_type == "Passport"

                ? String(_personal_detail.id_number)

                : "", //Table-PersonalDetail ;Field-if (id_type=passport then id_number|| address_type=passport then address_proof_number)

            rationCard: "",

            is_Whatsapp_Mobile_Number: false, // Default is false as per Mayank

            CKYC_Number: _personal_detail.ckyc_number ? String(_personal_detail.ckyc_number) : "", // Table-PersonalDetail ;Field-ckyc_number,

            Type_of_Constitution: "Individual", //Default

            Non_Individual_ref_no: "",

            Address_for_Correspondence: "Current Residence", //As per CR

            Nationality_Residential_Status: "Resident Indian", //Default

            Number_of_Dependents: _work_income_detail.otp

              ? String(_work_income_detail.no_of_dependents)

              : "", //Table-WorkIncomeDetail ;Field-no_of_dependents

            Type_of_Applicant: "Individual", //Default

            Verification_Flag: "",

            How_would_you_like_to_proceed:

              _personal_detail.how_would_you_like_to_proceed

                ? String(_personal_detail.how_would_you_like_to_proceed)

                : "", //Table-PersonalDetail ;Field-how_would_you_like_to_proceed

            Select_ID_Type: _personal_detail.id_type

              ? String(_personal_detail.id_type)

              : "", //Table-PersonalDetail ;Field-id_type

            Enter_ID_number: _personal_detail.id_number

              ? String(_personal_detail.id_number)

              : "", //Table-PersonalDetail ;Field-id_proof_number

            Select_Address_Proof: _personal_detail.selected_address_proof

              ? String(_personal_detail.selected_address_proof)

              : "", //Table-PersonalDetail ;Field-select_address_proof

            Enter_Address_Proof_Number: _personal_detail.address_proof_number

              ? String(_personal_detail.address_proof_number)

              : "", //Table-PersonalDetail ;Field-address_proof_number

            Email_Verified: _personal_detail.is_email_verified

              ? String(_personal_detail.is_email_verified)

              : "", //Table-PersonalDetail ;Field-is_email_verified

            Email_Verified_TimeStamp: _personal_detail.email_otp_send_on

              ? String(_personal_detail.email_otp_send_on)

              : "", //Table-PersonalDetail ;Field-email_otp_send_on

            Mobile_Number_Verified: _applicant.is_mobile_verified

              ? String(_applicant.is_mobile_verified)

              : "", //Table-ApplicantDetail ;Field-is_mobile_verified

            Mobile_Verified_TimeStamp: _applicant.otp_send_on

              ? String(_applicant.otp_send_on)

              : "", //Table-ApplicantDetail ;Field-otp_send_on

            Existing_Customer: _applicant.existing_customer_is_existing_customer

              ? String(_applicant.existing_customer_is_existing_customer)

              : "", //Table-ApplicantDetail ;Field-existing_customer_is_existing_customer

            Existing_Customer_PreApproved_Limit:

              _applicant.existing_customer_pre_approved_amount

                ? String(_applicant.existing_customer_pre_approved_amount)

                : "", //Table-ApplicantDetail ;Field-existing_customer_pre_approved_amount

            Current_Address_Same_As_Above: "yes", //Table-AddressDetail ;Field-dump->permanent_address_same_as_current

            Type_of_Residence: _address_detail.current_type_of_residence

              ? String(_address_detail.current_type_of_residence)

              : "", // table - AddressDetail, field - current_type_of_residence

            Number_of_Years_Residing:

              _address_detail.current_no_of_year_residing

                ? String(_address_detail.current_no_of_year_residing)

                : "", //Table-AddressDetail ;Field-current_no_of_year_residing

                Communication_Address:

                _address_detail.additional_type_of_residence ==

                "Communication Address"

                  ? removeSlash(removeSpecialCharacters(`${_address_detail.additional_flat_no_building_name} ${_address_detail.additional_street_area_locality} ${_address_detail.current_town} ${_address_detail.current_landmark}`))

                  : "", //Table-AddressDetail ;Field-permanent address

            pr_Type_of_Residence: "",

            pr_Number_of_Years_Residing:

              _address_detail.additional_no_of_year_residing

                ? String(_address_detail.additional_no_of_year_residing)

                : "", //Table-AddressDetail ;Field-additional_no_of_year_residing

            pr_Communication_Address: "",

            Test_Field_1: _personal_detail.cibil_s3_paths?.url

              ? String(_personal_detail.cibil_s3_paths?.url.split("/").pop())

              : "", //Table-PersonalDetail ;Field-cibil_s3_paths

            Test_Field_2: _personal_detail

              .account_aggregator_response_fetch_analytics_json?.url

              ? String(

                  _personal_detail.account_aggregator_response_fetch_analytics_json?.url

                    .split("/")

                    .pop()

                )

              : "",

            Test_Field_3: "General",

            Test_Field_4: "",

            Test_Field_5: "",     // ** HERE TO ADD

            Owner_of_Property:_applicant?.is_primary?"Yes":"No",     // primary applicant will be considered as owner of property

            City_of_Birth:_personal_detail?.city_of_birth?.length <=25 ? _personal_detail?.city_of_birth:"",

            Nationality:"Indian",

            Address_For_Tax_Purpose:_address_detail?.address_for_tax_purpose === "Permanent Address"

            ? "Address Information"

            : _address_detail?.address_for_tax_purpose === "Communication Address"

            ? "Communication Address"

            : _address_detail?.address_for_tax_purpose === "Current"

            ? "Communication Address":"",

          },

          Employment_Profile: {

            Applicant_Profile: _work_income_detail.profession

              ? _work_income_detail.profession=='Self Employed' ? 'Self Employed' : String(_work_income_detail.profession)

              : "", //Table-WorkIncomeDetail ;Field-profession

            Company_Name: _work_income_detail.company_name

              ? String(_work_income_detail.company_name)

              : "", //Table-WorkIncomeDetail ;Field-company_name

            Profile: "",

            Working_Since: _work_income_detail.working_since

              ? String(_work_income_detail.working_since)

              : "", //Table-WorkIncomeDetail ;Field-working_since (to be calculated)

            Number_Of_People_In_Business: "",

            State: _work_income_detail.state

              ? String(_work_income_detail.state)

              : "", //Table-WorkIncomeDetail ;Field-state

            District: "", //"JAIPUR",//Table-StatePin ;Field-District

            City: _work_income_detail.city

              ? String(_work_income_detail.city)

              : "", //Table-WorkIncomeDetail ;Field-city

            Pin_Code: _work_income_detail.pincode

              ? String(_work_income_detail.pincode)

              : "", //Table-WorkIncomeDetail ;Field-pincode

            Address_Line1: removeSlash(_work_income_detail.flat_no_building_name)

              ? removeSlash(String(_work_income_detail.flat_no_building_name))

              : "", //Table-WorkIncomeDetail ;Field-flat_no_building_name

            Address_Line2: removeSlash(_work_income_detail.street_area_locality)

              ? removeSlash(String(_work_income_detail.street_area_locality))

              : "", //Table-WorkIncomeDetail ;Field-street_area_locality

            UAN: _work_income_detail.pf_uan

              ? String(_work_income_detail.pf_uan)

              : "", //Table-WorkIncomeDetail ;Field-pf_uan

            Business_Name: _work_income_detail.business_name

              ? String(_work_income_detail.business_name)

              : "", //Table-WorkIncomeDetail ;Field-business_name

            Industries: _work_income_detail.industries

              ? String(_work_income_detail.industries)

              : "", //Table-WorkIncomeDetail ;Field-industries

            GST_Numbers: _work_income_detail.gst_number

              ? String(_work_income_detail.gst_number)

              : "", //Table-WorkIncomeDetail ;Field-gst_number

          },

          Income_Details: {

            Income_Type: _work_income_detail.mode_of_salary

              ? String(_work_income_detail.mode_of_salary)

              : "", // work and Income detail -> Mode of salary

            Income_Source: "",

            Monthly_Income: _work_income_detail?.salary_per_month || _work_income_detail?.monthly_income || "",

            Monthly_EMI: _work_income_detail.ongoing_emi

              ? String(_work_income_detail.ongoing_emi)

              : "", //Table-WorkIncomeDetail ;Field-ongoing_emi

            Monthly_Insurance: "",

            Total_Family_Obligation: "",

            Total_Montly_Obligation: "",

            Number_of_Current_Loans: _work_income_detail.no_current_loan

              ? String(_work_income_detail.no_current_loan)

              : "", //Table-WorkIncomeDetail ;Field-no_current_loan

            Number_of_Dependents: _work_income_detail.no_of_dependents

              ? String(_work_income_detail.no_of_dependents)

              : "", //Table-WorkIncomeDetail ;Field-no_of_dependents

          },

          EKYC_Details: ekyc_body,

          BRE1Details: {

            Red_Amber_Green: displayData ? displayData.red_amber_green : "",

            Score_customer_score_internal: displayData ? displayData.Score : "",

            Api_response_code: displayData ? displayData.Api_response_code : "",

            Risk_Category: displayData ? displayData.Risk_Category : "",

            Bureau_Type: displayData ? displayData.Bureau_Type : "",

            Bureau_Score: displayData ? displayData.Bureau_Score : "",

            Invocation_type: displayData ? displayData.Invocation_type : "",

            aws_request_id: displayData ? displayData.aws_request_id : "",

            time_stamp: displayData ? displayData.time_stamp : "",

            Total_Loan_Amount_Sanctioned_Guarantor_Loan_to_be_excluded:

              displayData

                ? displayData[

                    "Total_Loan_Amount_Sanctioned-_Guarantor_Loan_to_be_excluded."

                  ]

                : "",

            Current_Balance_Guarantor_Loan_to_be_excluded: displayData

              ? displayData["Current_Balance-_Guarantor_Loan_To_be_excluded"]

              : "",

            No_of_Active_Accounts: displayData

              ? displayData["No._of_Active_Accounts"]

              : "",

            No_of_Overdue_Accounts: displayData

              ? displayData["No._of_Overdue_Accounts"]

              : "",

            Total_overdue_Amount: displayData

              ? displayData.Total_overdue_Amount

              : "",

            New_Delinquent_Accounts_in_last_6_Months: displayData

              ? displayData["New_Delinquent_Account(s)_in_last_6_Months"]

              : "",

            No_of_Loan_Accounts_running_without_DPD: displayData

              ? displayData["No_of_Loan_Accounts_running_without_DPD"]

              : "",

            No_of_Loan_Account_closed_without_DPD: displayData

              ? displayData["No._of_Loan_Account_closed_without_DPD"]

              : "",

            No_of_Loans_Closed_with_Writeoff_Setlled_DBT_Restructured_SMA_LOS:

              displayData

                ? displayData[

                    "No._of_Loans_Closed_with_Writeoff,_Setlled,DBT,_Restructured,SMA,_LOS"

                  ]

                : "",

            No_of_Enquiries_of_Housing_Property_Loan_in_last_one_year:

              displayData

                ? displayData[

                    "No._of_Enquiries_of_Housing/Property_Loan_in_last_one_year"

                  ]

                : "",

            Eligibility_Amount: displayData

              ? displayData.Eligibility_Amount

              : "",

            L_T_Charges: displayData ? displayData["L&T_Charges"] : "",

            Extra1: displayData ? displayData.Extra1 : "",

            Extra2: displayData ? displayData.Extra2 : "",

            Extra3: displayData ? displayData.Extra3 : "",

            Extra4: displayData ? displayData.Extra4 : "",

 

            Dedupe_DPD_History: String(_dedupe?.Dedupe_DPD_History) ?? "",

            Dedupe_Loan_Status: _dedupe?.Dedupe_Loan_Status ?? "",

            Dedupe_Customer_Type: _dedupe?.Dedupe_Customer_Type ?? "",

 

            Out_Of_Geographic_Limit: displayData?.Out_Of_Geographic_Limit ?? "",

            Proposed_LTV: displayData?.Proposed_LTV ?? "",

            Proposed_Foir: displayData?.Proposed_Foir ?? "",

            Offer_Expiry_Date: displayData?.Offer_Expiry_Date ?? "",

            Offer_Generation_Date: displayData?.Offer_Generation_Date ?? "",

 //            PAN_Number: _personal_detail?.pan_data ?? "",


            PAN_Number: (_personal_detail.pan_data && _personal_detail.pan_data?.length && !["Null","null","NULL"].includes(_personal_detail.pan_data?.trim()))? String(_personal_detail.pan_data):"", //either Table-PersonalDetail ;Field-if id_type=PAN then id_number or table-WorkIncomeDetail ;Field-PAN Number

            
            PAN_Name_on_card: _personal_detail?.pan_nameOncard ?? "",

            is_pan_verified: _personal_detail?.is_pan_verified ?? "",

            PAN_aadhaarSeedingStatus:

              getAadharSeedingStatus(_personal_detail?.pan_aadhaarSeedingStatus),

            pan_match_with_bureau:

              _personal_detail?.pan_match_with_bureau ?? "",

            pan_name_match_percent:

              _personal_detail?.pan_name_match_percent ?? "",

 

            email_match_with_bureau: displayData

              ? displayData["rule_value/rule_name"] ?? ""

              : "",

 

            voter_id_EPIC_No: _voter ? _voter["EPIC No."] ?? "" : "",

            is_Voterid_verified: _voter?.is_Voterid_verified ?? "",

            voter_id_Full_Name: _voter?.name ?? "",

            voter_id_Name_of_Relative: _voter?.rlnName ?? "",

            voter_id_Relationship: _voter?.rlnType ?? "",

            voter_id_Gender: _voter?.gender ?? "",

            voter_id_Age: _voter?.age ?? "",

 

            Driving_License_Number: _dl?.result?.dlNumber ?? "",

            is_DL_Verified: _dl?.result?.is_DL_Verified ?? "",

            DL_Name: _dl?.result?.name ?? "",

            DL_Father_Husband_Name: _dl?.result?.["father/husband"] ?? "",

            DL_Date_of_Birth: _dl?.result?.dob ?? "",

            DL_Present_Address:

              _dl?.result?.address?.find((addr) => addr.type === "Present")

                ?.completeAddress ?? "",

            DL_Permanent_Address:

              _dl?.result?.address?.find((addr) => addr.type === "Permanent")

                ?.completeAddress ?? "",

 

            is_UAN_verified: _uan?.summary?.is_UAN_verified ?? "",

            UAN_minimumWorkExperienceInMonths:

              _uan?.summary?.LastEmployer?.minimumWorkExperienceInMonths ?? "",

            UAN_lastEmployer: _uan?.summary?.LastEmployer?.employerName ?? "",

            UAN_employerName: _uan?.summary?.LastEmployer?.employerName ?? "",

            UAN_startMonthYear:

              _uan?.summary?.LastEmployer?.startMonthYear ?? "",

            UAN_lastMonthYear: _uan?.summary?.LastEmployer?.lastMonthYear ?? "",

            UAN_vintageInMonths:

              _uan?.summary?.LastEmployer?.vintageInMonths ?? "",

 

            is_GST_verified: _gst?.is_GST_verified ?? "",

            GST_email: _gst?.email ?? "",

            GST_mobNum: _gst?.mobNum ?? "",

            GST_name: _gst?.name ?? "",

            GST_stjCd: _gst?.stjCd ?? "",

            GST_lstupdt: _gst?.lstupdt ?? "",

            GST_gstin: _gst?.gstin ?? "",

            GST_ctjCd: _gst?.ctjCd ?? "",

            GST_stj: _gst?.stj ?? "",

            GST_dty: _gst?.dty ?? "",

            GST_cxdt: _gst?.cxdt ?? "",

            GST_ctb: _gst?.ctb ?? "",

            GST_sts: _gst?.sts ?? "",

            GST_lgnm: _gst?.lgnm ?? "",

            GST_ctj: _gst?.ctj ?? "",

 

            Voter_Name_Match_Percentage:

              displayData?.Voter_Name_Match_Percentage ?? "",

 

            DL_Name_Match_Percentage:

              displayData?.DL_Name_Match_Percentage ?? "",

 

            UAN_Name_Match_Percentage:

              displayData?.UAN_Name_Match_Percentage ?? "",

 

            GST_Name_Match_Percentage:

              displayData?.GST_Name_Match_Percentage ?? "",

          },

          BankingDetails: {    // SF PUSH AA NORMAL

            Account_Name: final_banking_detail?.Account_Name || "", //Table-BankingDetail ;Field-account_holder_name

            Account_Number: final_banking_detail?.Account_Number || "", //Table-BankingDetail ;Field-account_number

            ISFC: final_banking_detail?.ISFC || "", //Table-BankingDetail ;Field-ifsc_code

            Account_Validated: "true",

            AA_Successful_Status: String(

              _personal_detail?.account_aggregator_response_tracking_status

                ?.status ?? ""

            ), //API_Name - Get tracking status ;Param - status

            Current_Balance: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.Summary?.currentBalance ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; Param - Summary -> currentBalance

            //_personal_detail?.account_aggregator_response_initiate_by_phone

            AA_Status: String(  //*update

              _personal_detail?.account_aggregator_response_tracking_status?.status ?_personal_detail?.account_aggregator_response_tracking_status?.status:_personal_detail?.account_aggregator_response_initiate_by_phone?.status?"PENDING":""

            ), //API_Name - Fetch Analytics (JSON) ; Param - Summary -> status

            Reference_ID: String(

              _personal_detail?.account_aggregator_response_initiate_by_phone

                ?.referenceId ?? ""

            ), //API_Name - Initiate by phone number ; param - referenceId

            Tracking_id: String(

              _personal_detail?.account_aggregator_response_initiate_by_phone

                ?.trackingId ?? ""

            ), //API_Name - Initiate by phone number ; param - trackingId

            AA_totalAccounts: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.totalAccounts ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; param - totalAccounts

            AA_creditDebitRatio: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.creditDebitRatio ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; param - creditDebitRatio

            AA_avgEodBalance: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.avgEodBalance ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; param - avgEodBalance

            AA_varianceOfBalance: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.varianceOfBalance ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; param - varianceOfBalance

            AA_stdDeviationOfBalance: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.stdDeviationOfBalance ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; param - stdDeviationOfBalance

            AA_closingBalance: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.closingBalance ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; param - closingBalance

            AA_minimumEodBalance: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.minimumEodBalance ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; param - minimumEodBalance

            AA_maximumEodBalance: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.maximumEodBalance ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; param - maximumEodBalance

            AA_totalCreditTxn: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.totalCreditTxn ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; param - totalCreditTxn

            AA_totalCreditAmount: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.totalCreditAmount ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; param - totalCreditAmount

            AA_avgCreditAmount: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.avgCreditAmount ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; param - avgCreditAmount

            AA_totalDebitTxn: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.totalDebitTxn ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; param - totalDebitTxn

            AA_totalDebitAmount: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.totalDebitAmount ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; param - totalDebitAmount

            AA_avgDebitAmount: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.avgDebitAmount ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; param - avgDebitAmount

            AA_minimumCreditAmount: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.minimumCreditAmount ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; param - minimumCreditAmount

            AA_maximumCreditAmount: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.maximumCreditAmount ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; param - maximumCreditAmount

            AA_minimumDebitAmount: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.minimumDebitAmount ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; param - minimumDebitAmount

            AA_maximumDebitAmount: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.maximumDebitAmount ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; param - maximumDebitAmount

            AA_totalCreditDebitAmount: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.totalCreditDebitAmount ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; param - totalCreditDebitAmount

            AA_surplusAmount: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.surplusAmount ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; param - surplusAmount

            AA_averageSurplusAmount: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.averageSurplusAmount ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; param - averageSurplusAmount

            AA_totalCreditTxnLast90Days: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.totalCreditTxnLast90Days ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; param - totalCreditTxnLast90Days

            AA_totalDebitTxnLast90Days: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.totalDebitTxnLast90Days ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; param - totalDebitTxnLast90Days

            AA_ratioOfTotalCreditTxnLast30to60Days: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.ratioOfTotalCreditTxnLast30to60Days ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; param - ratioOfTotalCreditTxnLast30to60Days

            AA_ratioOfTotalCreditTxnLast30To90Days: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.ratioOfTotalCreditTxnLast30To90Days ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; param - ratioOfTotalCreditTxnLast30To90Days

            AA_creditAmountLast90Days: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.creditAmountLast90Days ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; param - creditAmountLast90Days

            AA_totalDebitTxnLast180Days: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.totalDebitTxnLast180Days ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; param - totalDebitTxnLast180Days

            AA_avgEodBalanceLast90Days: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.avgEodBalanceLast90Days ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; param - avgEodBalanceLast90Days

            AA_avgEodBalanceLast180Days: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.avgEodBalanceLast180Days ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; param - avgEodBalanceLast180Days

            AA_avgEodBalance180to270Days: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.avgEodBalance180to270Days ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; param - avgEodBalance180to270Days

            AA_avgEodBalance270to365Days: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.avgEodBalance270to365Days ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; param - avgEodBalance270to365Days

            AA_ratioOfAvgEodBalance0to90vs90to180: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.ratioOfAvgEodBalance0to90vs90to180 ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; param - ratioOfAvgEodBalance0to90vs90to180

            AA_minEodBalanceLast90Days: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.minEodBalanceLast90Days ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; param - minEodBalanceLast90Days

            AA_PhoneNumber: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.data?.Profile?.Holders?.mobile ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; Param - data -> Profile -> Holders -> Holder -> mobile

 

            AA_ReferenceID: String(

              _personal_detail?.account_aggregator_response_initiate_by_phone

                ?.referenceId ?? ""

            ), //API_Name - Initiate by phone number ; param - referenceId

            AA_TrackingID: String(

              _personal_detail?.account_aggregator_response_initiate_by_phone

                ?.trackingId ?? ""

            ), //API_Name - Initiate by phone number ; param - trackingId

 

            AA_excel_Analytics: String(

              _personal_detail

                ?.account_aggregator_response_get_excel_data_by_tracking_id

                ?.fetch_url ?? ""

            ), //S3 Link

            AA_pdf_bankhistory: String(

              _personal_detail

                ?.account_aggregator_response_get_json_data_by_tracking_id

                ?.fetch_url ?? ""

            ), //S3 Link

 

            BankID_Fipid: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.fipId ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; Param - fipId

            Bank_Name: _personal_detail?.account_aggregator_response_fetch_analytics_json    //**ATTACH HERE */

            ?.data?.type?String(

              ifGreaterThan50(_personal_detail?.account_aggregator_response_fetch_analytics_json    //**ATTACH HERE */

                ?.data?.type)

            ):"", //API_Name - Fetch Analytics (JSON) ; Param - data -> fipName

            Account_Type: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.type ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; Param - data -> type

            fitype: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.fiType ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; Param - fiType

            bank: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.data?.fipName ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; Param - data -> fipName

            linkedAccRef: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.data?.linkedAccRef ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; Param - data -> linkedAccRef

            AccountHolder_Name: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.data?.Profile?.Holders?.Holder?.name ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; Param - data -> Profile -> Holders -> Holder -> name

            mobile: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.data?.Profile?.Holders?.Holder?.mobile ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; Param - data -> Profile -> Holders -> Holder -> mobile

            landline: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.data?.Profile?.Holders?.Holder?.landline ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; Param - data -> Profile -> Holders -> Holder -> landline

            address: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.data?.Profile?.Holders?.Holder?.address ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; Param - data -> Profile -> Holders -> Holder -> address

            email: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.data?.Profile?.Holders?.Holder?.email ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; Param - data -> Profile -> Holders -> Holder -> email

            ckycCompliance: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.data?.Profile?.Holders?.Holder?.ckycCompliance ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; Param - data -> Profile -> Holders -> Holder -> ckycCompliance

            Dob: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.data?.Profile?.Holders?.Holder?.Dob ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; Param - data -> Profile -> Holders -> Holder -> Dob

            Nominee: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.data?.Profile?.Holders?.Holder?.Nominee ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; Param - data -> Profile -> Holders -> Holder -> Nominee

            PAN: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.data?.Profile?.Holders?.Holder?.PAN ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; Param - data -> Profile -> Holders -> Holder -> PAN

            Penny_response: String(

              final_banking_detail?.result?.bankTransfer?.response ?? ""

            ), // Param - Bank transfer -> response

            Penny_Beneficiary_name: String(

              final_banking_detail?.essentials?.beneficiaryName ?? ""

            ), //Table- ;Field-dump->essential->beneficiaryName

            Penny_active: is_penny_drop ? "yes" : "", //Default if penny drop is used


            // new FIELDS 26/03 **

            Tracking_Status_API_Request:(_personal_detail?.account_aggregator_response_initiate_by_phone?.trackingId &&_personal_detail?.account_aggregator_response_initiate_by_phone?.referenceId)?`https://fiuprod.ignosis.ai:8086/fiu/api/indiashelter_fiu_prod/web/status?trackingId=${_personal_detail?.account_aggregator_response_initiate_by_phone?.trackingId}&referenceId=${_personal_detail?.account_aggregator_response_initiate_by_phone?.referenceId}`
            :"",
            Tracking_Status_API_Response:"Request",
            Fetch_Pdf_API_Request:(_personal_detail?.account_aggregator_response_initiate_by_phone?.trackingId &&_personal_detail?.account_aggregator_response_initiate_by_phone?.referenceId)?`https://fiuprod.ignosis.ai:8086/fiu/api/indiashelter_fiu_prod/web/fetch/pdf?trackingId=${_personal_detail?.account_aggregator_response_initiate_by_phone?.trackingId}&referenceId=${_personal_detail?.account_aggregator_response_initiate_by_phone?.referenceId}`
            :"",
            Fetch_Excel_API_Request:(_personal_detail?.account_aggregator_response_initiate_by_phone?.trackingId &&_personal_detail?.account_aggregator_response_initiate_by_phone?.referenceId)?`https://fiuprod.ignosis.ai:8086/fiu/api/indiashelter_fiu_prod/web/fetch/excel?trackingId=${_personal_detail?.account_aggregator_response_initiate_by_phone?.trackingId}&referenceId=${_personal_detail?.account_aggregator_response_initiate_by_phone?.referenceId}`
            :"", // end


            Fetch_Analytics_Excel_API_Request:(_personal_detail?.account_aggregator_response_initiate_by_phone?.trackingId &&_personal_detail?.account_aggregator_response_initiate_by_phone?.referenceId)?`https://fiuprod.ignosis.ai:8086/fiu/api/indiashelter_fiu_prod/web/fetch/analytics/excel??trackingId=${_personal_detail?.account_aggregator_response_initiate_by_phone?.trackingId}&referenceId=${_personal_detail?.account_aggregator_response_initiate_by_phone?.referenceId}`
            :"",


            InitiatedDateAndTime:sanitizeAAFormat(_personal_detail?.account_aggregator_response_initiate_by_phone?.initiated_time) || "",
            CompletedDateAndTime:sanitizeAAFormat(_personal_detail?.account_aggregator_response_tracking_status?.completed_time) || "",
            Account_Number:_personal_detail?.account_aggregator_response_tracking_status?.["accounts"]?.[0]?.["maskedAccountNumber"] || "",
            ISFC:""

          }, //Table-BankingDetails ;Field-account_aggregator_response

          UploadScreenDetails: {

            Face_Match_or_Face_Liveliness: "Face_Match", //

            Face_Match_With_ID_Proof_Check: "", //API Response

            POS_Photo_Match_ID_Percentage: "", //API Response

            Face_Match_With_Address_Proof_Check: "", //API Response

            POS_Photo_Match_Address_Proof_Percentage: "", //API Response

            Digital_OSV: "Yes",

          },

        };

        applicant_list.push(_push_body);

      }

 

      let Salutation = "";

      if (primary_personal_detail.gender === "Male") {

        Salutation = "Mr.";

      } else if (primary_personal_detail.gender === "Female") {

        Salutation = primary_personal_detail.marital_status ? "Mrs." : "Ms.";

      } else if (primary_personal_detail.gender === "Third Gender") {

        Salutation = "Mr.";

      } else {

        Salutation = "Mr.";

      }

 

      let instrument_lnt = "UPI";

      if (

        l_n_t_paid.method == "Online" &&

        l_n_t_paid.status == "Completed" &&

        (l_n_t_paid.payment_link != null || l_n_t_paid.payment_link != "")

      ) {

        instrument_lnt = "Electronic Payment";

      } else if (l_n_t_paid.method == "Cash") {

        instrument_lnt = "Cash";

      }

      let formattedDate = "";

      // if (l_n_t_paid.airpay_verify_transaction_time) {

      //   const dateParts = l_n_t_paid.airpay_verify_transaction_time.split(" ");

      //   const [day, month, year] = dateParts[0].split("-");

      //   formattedDate = `${year}-${month}-${day}`;

      // }

 

      if(l_n_t_paid?.gateway_name == 'Airpay') {

        if (l_n_t_paid.airpay_verify_transaction_time) {

          const dateParts = l_n_t_paid.airpay_verify_transaction_time.split(" ");

          const [day, month, year] = dateParts[0].split("-");

          formattedDate = `${year}-${month}-${day}`;

        }

      }

 

      else if(l_n_t_paid?.gateway_name == 'Easebuzz') {

        if (l_n_t_paid.airpay_verify_transaction_time) {

          const datePart = l_n_t_paid.airpay_verify_transaction_time.split("T")[0]; // '2025-01-24'

          formattedDate = datePart; // '2025-01-24'

        }

      }

      console.log("TRANSACTION",formattedDate);


      // formatting date according to submission day ** 09-04-2025

      //refer - "DateOfCollection": "2025-03-10",

      // const today_date = new Date();
      // const submission_date = today_date.toISOString().split('T')[0];
 

      // Main SFDC push body

      let _push_body = {

        Token2: token_2,

        Token1: token_1,
		Caste:primary_personal_detail?.caste || "",
		iTrust_Lead_Id:lead?.id,
        Location_Type:primary_address_detail?.location_type,

        Comfortable_EMI:primary_work_income?.comfortable_emi, 

        Collateral_Pin_Code_New: property_detail?.pincode

        ? String("110002")

        : "",

        Family_Member: primary_work_income.total_family_number

          ? String(primary_work_income.total_family_number)

          : "", //Table-WorkIncomeDetail ;Field-total_family_member

        Staying_Since: primary_address_detail.additional_no_of_year_residing

          ? String(primary_address_detail.additional_no_of_year_residing)

          : "", //Table-AddressDetail ;Field-additional_no_of_year_residing

        Total_Household_Income: primary_work_income.total_house_hold_income

          ? String(primary_work_income.total_house_hold_income)

          : "", //Table-WorkIncomeDetail ;Field-total_house_hold_income

        Loan_Type: lead.loan_type ? String(lead.loan_type) : "", //Table-Lead ;Field-loan_type

        Property_Type: lead.property_type ? String(lead.property_type) : "", //Table-Lead ;Field-property_type

        LeadDetails: {

          Salutation: String(Salutation), // Logic- Gender = male-> Mr. , Gender = Female + Unmarried -> Ms. , gender = Female + Married -> Mrs.

          Lead_Code: lead.lead_code ? String(lead.lead_code) : "",

          //"Lead_Code"             :    "",

          Customer_First_Name: primary_applicant.first_name, //Table-ApplicantDetail ;Field-first_name

          Customer_Last_Name: primary_applicant.last_name

            ? primary_applicant.last_name

            : primary_applicant.first_name, //Table-ApplicantDetail ;Field-last_name

          Mobile_Number: primary_applicant.mobile_number, //Table-ApplicantDetail ;Field-mobile_number

          Occupations: primary_work_income.profession

            ? String(primary_work_income.profession) === "Self Employed"

              ? "Self employed"

              : String(primary_work_income.profession)

            : "",

          // "Occupations"                       : primary_work_income.profession ? String(primary_work_income.profession) : "",//Table-WorkIncomeDetail ;Field-profession

          //  "OTP"                               : primary_applicant.otp ? String(primary_applicant.otp) : "" ,//Table-ApplicantDetail ;Field-otp

          OTP: lead.id,

          Purpose_Of_Loan: lead.purpose_of_loan

            ? String(lead.purpose_of_loan)

            : "", //Table-Lead ;Field-purpose_of_loan

          Latitude: lead.geo_lat ? String(lead.geo_lat) : "", // Lat of Customer POS photo     - DEFUALT PASSED FOR NOW

          Longitude: lead.geo_long ? String(lead.geo_long) : "", // long of Customer POS photo    - DEFUALT PASSED FOR NOW

          Loan_Amount: lead.applied_amount ? String(lead.applied_amount) : "", //Table-Lead ;Field-applied_amount

          Customer_Location: `${primary_address_detail.current_type_of_residence} ${primary_address_detail.current_flat_no_building_name} ${primary_address_detail.current_street_area_locality} ${primary_address_detail.current_town} ${primary_address_detail.current_landmark} ${primary_address_detail.current_pincode} ${primary_address_detail.current_city} ${primary_address_detail.current_state} ${primary_address_detail.current_no_of_year_residing}`, //Table-AddressDetail ;Field-Current address

          Lead_Source: "Digital Campaign", //Default will change later

          DSA_Connector: "",

          Is_the_Property_Selected: property_detail.property_identification_is

            ? String(

                property_detail.property_identification_is == "not-yet"

                  ? "No"

                  : "Yes"

              )

            : "Yes", //Table-PropertyDetail ;Field-property_identification_is

          How_did_you_come_to_know_about_us: "PWALO", //Default

        },

        LoginLODetails: {

          Mobile: user.username, //Table-User ;Field-username

          Employee_ID: String(user?.employee_code ?? "IFSC105"),

          OTP: String(user.otp), //Table-User ;Field-otp

          OTP_Verification_Time_Stamp: user.otp_send_on, //Table-User ;Field-otp_send_on

          LO_Name: user?.first_name ?? "", //Table-User ;Field-first_name

          LO_Branch: user?.branch, //"Gurugram-1",// need to create as per shared template

          Source1_ID: "DJIO34", // need to create as per shared template

          Source2_ID: "", // need to create as per shared template

          Source3_ID: "", // need to create as per shared template

          Source4_ID: "", // need to create as per shared template

          Source5_ID: "", // need to create as per shared template

          Source6_ID: "", // need to create as per shared template

          Source1_Name: "ABC", // need to create as per shared template

          Source2_Name: "", // need to create as per shared template

          Source3_Name: "", // need to create as per shared template

          Source4_Name: "", // need to create as per shared template

          Source5_Name: "", // need to create as per shared template

          Source6_Name: "", // need to create as per shared template

        },

        BRE2Details: {

          Api_response_code: lead.bre_201_response.statuscode

            ? lead.bre_201_response.statuscode

            : "", //Table-BRE201Response ;Field-dump->statuscode

          time_stamp: lead.bre_201_response.timestamp

            ? lead.bre_201_response.timestamp

            : "", //Table-BRE201Response ;Field-timestamp

          FinalRemarks: lead.bre_201_response.finalremarks

            ? lead.bre_201_response.finalremarks

            : "", //Table-BRE201ResponseLog ;Field-dump->finalremarks

        },

        //// first applicant details to be of primary applicant

        ApplicantList: applicant_list,

        ReferenceDetailList: [

          {

            Name: reference_details.reference_1_full_name

              ? reference_details.reference_1_full_name

              : "", //Table-ReferenceDetails ;Field-reference_1_full_name

            Mobile_Number: reference_details.reference_1_phone_number

              ? reference_details.reference_1_phone_number

              : "", //Table-ReferenceDetails ;Field-reference_1_phone_number

            Relation_With_Customer: reference_details.reference_1_type

              ? reference_details.reference_1_type

              : "", //Table-ReferenceDetails ;Field-reference_1_type

            Address: reference_details.reference_1_address

              ? reference_details.reference_1_address

              : "", //Table-ReferenceDetails ;Field-reference_1_address

            City: reference_details.reference_1_city

              ? reference_details.reference_1_city

              : "", //Table-ReferenceDetails ;Field-reference_1_city

            Email: reference_details.reference_1_email

              ? reference_details.reference_1_email

              : "", //Table-ReferenceDetails ;Field-reference_1_email

            Pincode: reference_details.reference_1_pincode

              ? reference_details.reference_1_pincode

              : "", //Table-ReferenceDetails ;Field-reference_1_pincode

            State: reference_details.reference_1_state

              ? reference_details.reference_1_state

              : "", //Table-ReferenceDetails ;Field-reference_1_state

          },

          {

            Name: reference_details.reference_2_full_name

              ? reference_details.reference_2_full_name

              : "", //Table-ReferenceDetails ;Field-reference_2_full_name

            Mobile_Number: reference_details.reference_2_phone_number

              ? reference_details.reference_2_phone_number

              : "", //Table-ReferenceDetails ;Field-reference_2_phone_number

            Relation_With_Customer: reference_details.reference_2_type

              ? reference_details.reference_2_type

              : "", //Table-ReferenceDetails ;Field-reference_2_type

            Address: reference_details.reference_2_address

              ? reference_details.reference_2_address

              : "", //Table-ReferenceDetails ;Field-reference_2_address

            City: reference_details.reference_2_city

              ? reference_details.reference_2_city

              : "", //Table-ReferenceDetails ;Field-reference_2_city

            Email: reference_details.reference_2_email

              ? reference_details.reference_2_email

              : "", //Table-ReferenceDetails ;Field-reference_2_email

            Pincode: reference_details.reference_2_pincode

              ? reference_details.reference_2_pincode

              : "", //Table-ReferenceDetails ;Field-reference_2_pincode

            State: reference_details.reference_2_state

              ? reference_details.reference_2_state

              : "", //Table-ReferenceDetails ;Field-reference_2_state

          },

        ],

        PropertyDetails: {

          Is_Property_Identified: property_detail.property_identification_is

            ? "Yes"

            : "No", //Table-PropertyDetail ;Field-property_identification_is

          Ownership_Type: "",

          Address_Line1: removeSlash(property_detail.plot_house_flat)

            ? removeSlash(String(property_detail.plot_house_flat))

            : "", //Table-PropertyDetail ;Field-plot_house_flat

          Address_Line2: removeSlash(property_detail.project_society_colony)

            ? removeSlash(String(property_detail.project_society_colony))

            : "", //Table-PropertyDetail ;Field-project_society_colony

          City: property_detail.city ? String(property_detail.city) : "", //Table-PropertyDetail ;Field-city

          Pin_Code: property_detail.pincode

            ? String(property_detail.pincode)

            : "", //Table-PropertyDetail ;Field-pincode

          State: property_detail.state ? String(property_detail.state) : "", //Table-PropertyDetail ;Field-state

          Property_Address: `${property_detail.plot_house_flat} ${property_detail.project_society_colony}`, //Table-PropertyDetail ;Field-concat(plot_house_flat,project_society_colony)

          Property_Address_Latitude: property_detail.geo_lat

            ? String(property_detail.geo_lat)

            : "", //Table-PropertyDetail ;Field-geo_lat

          Property_Address_Longitude: property_detail.geo_long

            ? String(property_detail.geo_long)

            : "", //Table-PropertyDetail ;Field-geo_long

          If_it_is_case_of_Property_Purchase: "",

          Property_Usage: "",

          Construction_Stage: "",

          AccountAgregator: "true",

          BankName: primary_banking_detail?.bank_name

            ? String(ifGreaterThan50(primary_banking_detail.bank_name))    // ** HERE NOTE

            : "", //Table-BankingDetail ;Field-bank_name

          BankBranchName: primary_banking_detail?.branch_name

            ? String(ifGreaterThan50(primary_banking_detail.branch_name))

            : "", //Table-BankingDetail ;Field-branch_name

          TypeofAccount: primary_banking_detail?.account_type

            ? String(primary_banking_detail.account_type)

            : "", //Table-BankingDetail ;Field-account_type

          BankAccountNumber: primary_banking_detail?.account_number

            ? String(primary_banking_detail.account_number)

            : "", //Table-BankingDetail ;Field-account_number

          AccountOperationalSince: "2000",

          The_property_value_is_estimated_to_be:

            property_detail.property_value_estimate

              ? String(property_detail.property_value_estimate)

              : "", //Table-PropertyDetail ;Field-property_value_estimate

        },

        L_and_TDetails: {

          DateOfCollection:this.formatTodaysDate() || "", // Default date format, adjust if necessary

          CustomerBankNameBranch: String(user?.branch),

          Status: l_n_t_paid.status ? "Active" : "", //Table-LTCharges ;Field- status

          Mode: l_n_t_paid.method ? "Sales" : "", //Table-LTCharges ;Field- Method

          Collector_Type: "LO", //Default

          Deposit_Channel: l_n_t_paid?.gateway_name?l_n_t_paid?.gateway_name:"Airpay",

          Amount: l_n_t_paid.payable_amount

          ? String(l_n_t_paid.payable_amount)

          : String(l_n_t_paid.airpay_verify_amount), //Table-LTCharges ;Field- payable_amount

        Instrument: instrument_lnt, // Electronic payment

        // "": "",

        },

        MiscellaneousDetails: {

          Lead_Source: "Digital", //Default will change later

          Lead_Sub_Source: "fb", //Default will change later

          Tranid: `PWALO${String(lead.id)}`, //Table-Lead ;Field-id

          Update_Call: "",

          Complete_journey: "",

          Incomplete_journey: "",

          Connector_Code: "",

          Corporate_customer_ID: "",

          Application_Form_Generation: "No", //Default

          Test_Field_6: l_n_t_paid?.airpay_verify_ap_transaction_id

            ? l_n_t_paid?.airpay_verify_ap_transaction_id

            : "",

          // "Test_Field_6": "",

      Test_Field_7: lead?.bre_201_response?.body?.PremiumPricing?.includes("CIBIL Trigger")
            ? "CIBIL Trigger \u2013 HO"
            : lead?.bre_201_response?.body?.PremiumPricing || "Regular Pricing",
          Test_Field_8: "Male",

          Test_Field_9: "",

          Test_Field_10: "",

          Test_Field_11: "",

          Test_Field_12: "",

          Test_Field_13: "",

          Test_Field_14: "",

          Test_Field_15: "",

          Test_Field_16: "",

          Test_Field_17: "",

          Test_Field_18: "",

          Test_Field_19: "",

          Test_Field_20: "",

        },

      };

      /// case assign flag true then second push body otherwise above body then refer submit postman collection

 

      // SFDC Submit PWA API

      let sfdc_submit_pwa;

      if (

        lead.sfdc_submit_pwa &&

        lead.sfdc_submit_pwa?.PWALO_ApplicantList &&

        lead.sfdc_submit_pwa?.Status != "Error"

      ) {

        sfdc_submit_pwa = lead.sfdc_submit_pwa;

      } else {

        sfdc_submit_pwa = await this.sfdc_submit_pwa_api(_push_body, token_2);

        let sfdc_submit_pwa_app_id = sfdc_submit_pwa?.data?.Application_Id;

        // Update the response of SFDC Submit PWA API

        let _updated_lead = await prisma.Lead.update({

          where: {

            id: Number(id),

          },

          data: {

            sfdc_submit_pwa: sfdc_submit_pwa.data,

            salesforce_application_id: sfdc_submit_pwa_app_id,
	    salesforce_opp_id   : sfdc_submit_pwa.data.PWALO_OPP_Id

          },

        });

        sfdc_submit_pwa = _updated_lead.sfdc_submit_pwa;

        // send sms for confirmation application submit

 

        // Send SMS

        if (sfdc_submit_pwa_app_id) {

          try{

          let sms_response_LO = await this.sendSMSMaster(

            primary_applicant?.mobile_number,

            `Dear Customer, Thank you for submitting your loan application with us. We have received your application and will review it shortly. You can expect a decision within ${process.env.SFDC_SUBMIT_SMS_DAYS}. For any queries, please contact us at 18005728888. Thanks, India Shelter Finance Corporation Limited`,

            process.env.SMS_DltEntityId,

            "1007901071118744201",

            process.env.SMS_SmsType

          );

        }

        catch(err) {
          console.log("**ERROR IN SENDING LO SMS - SUBMIT **",err)
        }

        try{

          // send sms to primary applicant ** mobile number
          let sms_response_customer = await this.sendSMSMaster(

            primary_applicant?.mobile_number,

            `Dear Customer, Thank you for submitting your loan application with us. We have received your application and will review it shortly. You can expect a decision within ${process.env.SFDC_SUBMIT_SMS_DAYS}. For any queries, please contact us at 18005728888. Thanks, India Shelter Finance Corporation Limited`,

            process.env.SMS_DltEntityId,

            "1007901071118744201",

            process.env.SMS_SmsType

          );

        }
        catch(err) {
          console.warn("ERROR SENDING CUSTOMER SMS SUBMIT",err)
        }

      }
      

 

        //

 

    

      }

      console.log(JSON.stringify(_push_body));

 

      /*

                SFDC API 4th & 5th

            */

      // SFDC Create CIBIL DATA and DOC for each applicant data received from SFDC 3rd API (SFDC Submit PWA api)

      let sfdc_create_cibil_data_api = [];

      let sfdc_create_cibil_doc_api = [];

      let sfdc_create_highmark_data_api = [];

      if (sfdc_submit_pwa?.PWALO_ApplicantList)

        // Ugly looking code will refactor later

        for (let i = 0; i < sfdc_submit_pwa.PWALO_ApplicantList.length; i++) {

          await this.delay(3000); // add a 3 second await delay

          // Make the Applicant Object

          let _applicant_object = sfdc_submit_pwa.PWALO_ApplicantList[i];

          let _applicant_applicant = await prisma.ApplicantDetail.findFirst({

            where: {

              //first_name  :   _applicant_object.CustomerName,

              id: Number(_applicant_object.iTrust_Applicant_Id),

              lead_id: Number(id),

            },

          });

          let _applicant_personal = await prisma.PersonalDetail.findFirst({

            where: {

              applicant_id: _applicant_applicant.id,

            },

          });

          if (_applicant_personal?.bre99_bureau_type === "CIBIL") {

            console.log("SDFC Create CIBIL started");

            // SFDC Create CIBIL Data

            try {

              sfdc_create_cibil_data_api_push_body = {

                APIType: "CIBIL_API",

                PWALO_Applicant_Id: String(

                  sfdc_submit_pwa.PWALO_ApplicantList[i].PWALO_Applicant_Id

                ),

                TranId: `PWALO${String(_applicant_applicant.id)}`, // String(_applicant_applicant.id)  Tran Id is the same we are sending in the CIBIL of this particular applicant

                RequestXml: _applicant_personal.Bureau_requestXml, // YOU HAVE TO SEND THE REQUEST XML

                ResponseXml: _applicant_personal.Bureau_responseXml, // YOU HAVE TO SEND THE RESPONSE XML

                Status: "200",

                Message: "Success",

              };

              let res = await this.sfdc_create_cibil_data_api(

                sfdc_create_cibil_data_api_push_body,

                token_2

              );

              if (res && res.data) sfdc_create_cibil_data_api.push(res.data);

              sfdc_create_cibil_data_api_push_body_list.push(

                sfdc_create_cibil_data_api_push_body

              );

              if (res.data.Status != "Success")

                throw new Error("Error in SFDC Create CIBIL Data API"); // If the status is not success then throw error

              sfdc_create_cibil_data_api_status &= true; // If all the status is success then sfdc_create_cibil_data_api_status will be true

            } catch (error) {

              sfdc_create_cibil_data_api_status &= false; // If any of the status is not success then sfdc_create_cibil_data_api_status will be false

              sfdc_warnings.push({

                message: `Error in SFDC Create CIBIL Data API for ${_applicant_object.CustomerName}`,

                error: error,

              });

            }

 

           // await this.delay(5000); // add a 5 second await delay

 

            // SFDC Create CIBIL Doc

            try {

              sfdc_create_cibil_doc_api_push_body = {

                APIType: "DOC_API",

                PWALO_Applicant_Id: String(

                  sfdc_submit_pwa.PWALO_ApplicantList[i].PWALO_Applicant_Id

                ),

                TranId: `PWALO${String(_applicant_applicant.id)}`, // Tran Id is the same we are sending in the CIBIL of this particular applicant

                requestXml: _applicant_personal.cibil_doc_requestXml, // YOU HAVE TO SEND THE REQUEST XML

                responseXml: _applicant_personal.cibil_doc_responseXml, // YOU HAVE TO SEND THE RESPONSE XML

                status: "200",

                message: "Success",

              };

              let res = await this.sfdc_create_cibil_doc_api(

                sfdc_create_cibil_doc_api_push_body,

                token_2

              );

              if (res && res.data) sfdc_create_cibil_doc_api.push(res.data);

              sfdc_create_cibil_doc_api_push_body_list.push(

                sfdc_create_cibil_doc_api_push_body

              );

              if (res.data.Status != "Success")

                throw new Error("Error in SFDC Create CIBIL Data API"); // If the status is not success then throw error

              sfdc_create_cibil_doc_api_status &= true; // If all the status is success then sfdc_create_cibil_doc_api_status will be true

            } catch (error) {

              sfdc_create_cibil_doc_api_status &= false; // If any of the status is not success then sfdc_create_cibil_doc_api_status will be false

              sfdc_warnings.push({

                message: `Error in SFDC Create CIBIL Doc for ${_applicant_object.CustomerName}`,

                error: error,

              });

            }

          } else {

            console.log("SDFC Create HIGHMARK started");

            // SFDC Create CIBIL Data

            try {

              sfdc_create_highmark_api_push_body = {

                PWALO_Applicant_Id: String(

                  sfdc_submit_pwa.PWALO_ApplicantList[i].PWALO_Applicant_Id

                ),

                TranId: `PWALO${String(_applicant_applicant.id)}`, // String(_applicant_applicant.id)  Tran Id is the same we are sending in the CIBIL of this particular applicant

                RequestXml: _applicant_personal.crif_requestXml, // YOU HAVE TO SEND THE REQUEST XML

                ResponseXml: _applicant_personal.crif_responseXml, // YOU HAVE TO SEND THE RESPONSE XML

                Status: "200",

                Message: "Success",

              };

              let res = await this.sfdc_create_highmark_data_api(

                sfdc_create_highmark_api_push_body,

                token_2

              );

              if (res && res.data) sfdc_create_highmark_data_api.push(res.data);

              sfdc_create_highmark_api_push_body_list.push(

                sfdc_create_highmark_data_api

              );

              if (res.data.Status != "Success")

                throw new Error("Error in SFDC Create HIGHMARK Data API"); // If the status is not success then throw error

              sfdc_create_highmark_data_api_status &= true; // If all the status is success then sfdc_create_cibil_data_api_status will be true

            } catch (error) {

              sfdc_create_highmark_data_api_status &= false; // If any of the status is not success then sfdc_create_cibil_data_api_status will be false

              sfdc_warnings.push({

                message: `Error in SFDC Create HIGHMARK Data API for ${_applicant_object.CustomerName}`,

                error: error,

              });

            }

          }

        }

 

      /*

                SFDC API 3rd

            */

     // await this.delay(2000); // add a 2 second await delay

      // SDFC Agreegator DOcument Supload

 

      console.log(

        "SDFC Create Agreegator Documents started--->" +

          all_acc_agg_documents.length

      );

    

 

      // HTML BRE DOC

      if (lead.bre_201_response.body.RuleSummary) {

        let document_body = "";

 

        let doc_body = [];

 

        document_body = lead.bre_201_response.body.RuleSummary;

        // added on 11 oct 2023 for nomanclature purpose for notes and attachment.

        let customer_id = sfdc_submit_pwa?.Application_Id+'-'+sfdc_submit_pwa?.PWALO_ApplicantList?.[0]?.CustomerName;

        doc_body = [

          {

            Document_Name: customer_id+'-'+String("html_doc_bre-201"),

            Document_Body: document_body, // A Based64 Format of the pan card

            File_Type: "html",

          },

        ];

 

        //await this.delay(3000);

        try {

          sfdc_upload_document_push_body = {

            Token1: token_1,

            PWALO_OPP_Id: String(sfdc_submit_pwa.PWALO_OPP_Id), // From SFDC 3 API response body

            Application_Id: String(sfdc_submit_pwa.Application_Id), // From SFDC 3 API response body

            FinalDocument: false, // As per Santosh 19 March 2024 if final document is being pushed then sfdc needs to close its port so for that we have made this logic

            BureauFlag: true,

            DocumentList: doc_body,

          };

          sfdc_upload_document_function =

            await this.sfdc_upload_document_function_api(

              sfdc_upload_document_push_body,

              token_2

            );

          sfdc_upload_document_push_body_list.push(

            sfdc_upload_document_push_body

          );

 

          sfdc_upload_document_status &= true; // If all the status is success then sfdc_upload_document_status will be true

        } catch (error) {

          sfdc_upload_document_status &= false;

          sfdc_warnings.push({

            message: "Received Error from HTML BRE  API",

            error_in_pushing_this_document: doc_body,

            //   file_url_in_our_server: String(all_acc_agg_documents[i].account_aggregator_file_paths["acc_agg_pdf_response"]["fetch_url"]),

            response_data: error.data,

            error: error,

          });

          // res.status(500).send({message: 'Received Error from sfdc_upload_document API', response: error, response_data: error.data });

        }

      }

    

 

      // If all api reponds ok then set sfdc_status = "Complete"

      // console.log('SDFC Status completed');

// console.log('SDFC Status completed');

let all_sfdc_status = "SFDC called but not fully Completed";

if (

  sfdc_supportbox_token.status === 200 &&

  sfdc_login.data?.Status === "Success" &&

  sfdc_submit_pwa?.Status === "Success" &&

  // sfdc_upload_document_status &&

  ((lead?.applied_amount > 1000000 &&

    sfdc_create_cibil_data_api_status &&

    sfdc_create_cibil_doc_api_status) ||

    sfdc_create_highmark_data_api_status)

) {

  all_sfdc_status = "SFDC called but not fully Completed";

  // Update lead

  lead = await model.update({

    where: {

      id: Number(id),

    },

    data: {

      sfdc_status: all_sfdc_status,

      //sfdc_count: lead.sfdc_count + 1,           

    },

  });

} else {

  // Update lead

  lead = await model.update({

    where: {

      id: Number(id),

       OR: [

            { sfdc_status: null }, // Check if sfdc_status is NULL

            { sfdc_status: { not: 'Complete' } } // Check if sfdc_status is not 'Complete'

          ]

    },

    data: {

      sfdc_status: all_sfdc_status,

      // sfdc_count: lead.sfdc_count + 1,

      sfdc_supportbox_token: sfdc_supportbox_token.data,

      sfdc_login: sfdc_login.data,

      sfdc_submit_pwa: sfdc_submit_pwa,
      salesforce_opp_id:sfdc_submit_pwa?.PWALO_OPP_Id

    },

  });

}

 

// update the lead count if development error in sfdc submit api

if(lead.sfdc_submit_pwa?.data?.Status == "Error"){

  let _updated_lead = await prisma.Lead.update({

          where: {

            id: Number(id),

          },

          data: {

            sfdc_count: lead.sfdc_count + 1,

          },

        });

}

 

 

lead = await model.findUnique({

  where: {

  id: Number(id)

  },

});

      res.json({

        sfdc_warnings: sfdc_warnings,

        sfdc_request_body: _push_body,

        // sfdc_upload_document_push_body: sfdc_upload_document_push_body_list,

        sfdc_create_cibil_data_api_push_body:

          sfdc_create_cibil_data_api_push_body_list,

        sfdc_create_cibil_doc_api_push_body:

          sfdc_create_cibil_doc_api_push_body_list,

        sfdc_create_highmark_api_push_body:

          sfdc_create_highmark_api_push_body_list,

        salesforce_response: {

          sfdc_supportbox_token: sfdc_supportbox_token.data,

          sfdc_login: sfdc_login.data,

          sfdc_submit_pwa: sfdc_submit_pwa,

          // sfdc_upload_document_function: sfdc_upload_document_function?.data || "",

          sfdc_create_cibil_data_api: sfdc_create_cibil_data_api || "",

          sfdc_create_cibil_doc_api: sfdc_create_cibil_doc_api || "",

          sfdc_create_highmark_data_api: sfdc_create_highmark_data_api

            ? sfdc_create_highmark_data_api

            : "",

        },

        lead: lead,

      });

    } catch (error) {
      if(error_code && error_code === 1) {

        next(error);

        return;
      } // if existing request pending ** no action executed

      let lead = await model.findUnique({

        where: {

          id: Number(id),

          NOT: {

            sfdc_status: 'Complete'

          }

        },

      });

      // Update lead

      if (lead) {

        lead = await model.update({

          where: {

            id: Number(id),

          },

          data: {

            sfdc_status: "SFDC called but not fully Completed",

            sfdc_count: lead.sfdc_count + 1,

          },

        });

      }

      next(error);

    }   finally {


      console.log("ERROR CODE HERE",error_code)

      // add unlock here **

      await client.eval(
        `
        if redis.call("GET", KEYS[1]) == ARGV[1] then
          return redis.call("DEL", KEYS[1])
        else
          return 0
        end
        `,
        { keys: [lockKey], arguments: [lockValue] }
      );

            // First, find the lead

            if(!error_code || error_code !== 1){ // if existing request pending ** no action executed

            let lead = await model.findUnique({

              where: {

                  id: Number(id),

                  OR: [

            { sfdc_status: null }, // Check if sfdc_status is NULL

            { sfdc_status: { not: 'Complete' } } // Check if sfdc_status is not 'Complete'

          ]

              },

            });

 

            // Check if the lead was found

            if (lead) {

              // Update lead only if it exists and the status is not "Complete"

              lead = await model.update({

                  where: {

                    id: Number(id),

                    NOT: {

                        sfdc_status: 'Complete'

                    }

                  },

                  data: {

                    sfdc_status: "SFDC called but not fully Completed",

                    //sfdc_count: lead.sfdc_count + 1,

                  },

              });

            } else {

              // Handle the case where the lead is not found or already complete

              console.log("Lead not found or already completed.");

            }

 

      }
      }
      }

 

  

 

 

  //

 

  // SalesForce service query Push   -- here ()

  async serviceQuery_salesforce(req, res, next) {

    const { id } = req.params;

    const client = require('../redis');

    let error_code = null;

    const lockKey = `lock:lead-service:${id}`;
    const lockValue = `${process.pid}-${Date.now()}`;

    try {

      // Lead

      let lead = await model.findUnique({

        where: {

          id: Number(id),

        },

      });

      if (!lead || lead.length === 0) throw Error("No lead data found");

      if (!lead.lo_id) throw Error("No LO User data found for this lead");


      
      //thread lock on single call using redis ** will be released in finally block  
      const lock_call = await client.set(lockKey,lockValue, { NX: true, EX: 60 });

      if(!lock_call){    // existing active request

        error_code = 1;
        throw new Error("Request Already in Progress!")
      }

 

      let status = lead?.status;

        // condition if lead is already sanctioned


      if(status == "Credit Approved"){

        throw Error("Case Already Sanctioned, Cannot Resubmit")

      }

 

      if(status == 'Disbursed') {

        throw Error("Case already disbursed hence cannot be submitted")

      }

 

      // User

      let user = await prisma.User.findUnique({

        where: {

          id: lead.lo_id,

        },

      });

      if (!user) throw Error("No LO User data found for this lead");

 

      // L&T

      let l_n_t_paid = await prisma.LTCharges.findFirst({

        where: {

          lead_id: Number(id),

          status: "Completed",

        },

      });

      if (!l_n_t_paid) throw Error("No Paid L&T data found for this lead");

 

      // Reference Details

      let reference_details = await prisma.ReferenceDetails.findUnique({

        where: {

          lead_id: Number(id),

        },

      });

       if (!reference_details) {
        let addition_ref = await prisma.ReferenceDetails.findUnique({
 
 
          where: {
            id: Number(lead.extra_1),
          },
 
        });
 
        if (!addition_ref) throw Error("No Reference Details data found for this lead");
        reference_details = addition_ref
      }

 

      // Property Details

      let property_detail = await prisma.PropertyDetail.findFirst({

        where: {

          lead_id: Number(id),

        },

        orderBy: {

          updated_at: "desc",

        },

      });

      if (!property_detail) {
        let addition_property = await prisma.PropertyDetail.findUnique({
 
 
          where: {
            id: Number(lead.extra_2),
          },
 
        });
 
        if (!addition_property) throw Error("No Property Details data found for this lead");
        property_detail = addition_property
      }
 

      // All Applicants

      let all_applicants = await prisma.ApplicantDetail.findMany({

        where: {

          lead_id: Number(id),

          is_deleted: false,

          is_locked: false,

        },

      });

      if (!all_applicants) throw Error("No Applicant data found for this lead");

 

      // Primary Applicant

      let primary_applicant = await prisma.ApplicantDetail.findFirst({

        where: {

          lead_id: Number(id),

          is_primary: true,

          is_deleted: false,

          // is_locked:false,

        },

      });

      //if (!primary_applicant) throw Error('No Primary Applicant data found for this lead');

 

      let primary_personal_detail = await prisma.PersonalDetail.findFirst({

        where: {

          applicant_id: primary_applicant.id,

        },

      });

      if (!primary_personal_detail)

        throw Error("No Personal Detail data found for this Primary Applicant");

 

      // Work Income of Primary Applicant

      let primary_work_income = await prisma.WorkIncomeDetail.findFirst({

        where: {

          applicant_id: primary_applicant.id,

        },

      });

      if (!primary_work_income)

        throw Error("No Work Income data found for this Primary Applicant");

 

      // Address Detail of Primary Applicant

      let primary_address_detail = await prisma.AddressDetail.findFirst({

        where: {

          applicant_id: primary_applicant.id,

        },

      });

      if (!primary_address_detail)

        throw Error("No Address Detail data found for this Primary Applicant");

 

      // Banking of Primary Applicant

      let primary_banking_detail = await prisma.BankingDetails.findFirst({

        where: {

          applicant_id: primary_applicant.id,

        },

      });

      //   if (!primary_banking_detail) throw Error('No Banking Detail data found for this Primary Applicant');

 

      //if (!primary_banking_detail) throw Error('No Banking Detail data found for this Primary Applicant');

 

      console.log("all_applicants--" + all_applicants.length);

      // For each all_applicants get upload document

      let all_documents = [];

      for (let i = 0; i < all_applicants.length; i++) {

        let upload_document = await prisma.UploadDocument.findMany({

          where: {

            applicant_id: all_applicants[i].id,

            active: true,

            is_sfdc_pushed: false,

          },

        });

        if (!upload_document) {

          // Handle the case when upload document is not found

        }

        for (let j = 0; j < upload_document.length; j++) {

          all_documents.push(upload_document[j]);

        }

      }

 

      //for Account Agreegator PDF files

      let all_acc_agg_documents = [];

      for (let i = 0; i < all_applicants.length; i++) {

        let banking_detail = await prisma.BankingDetails.findMany({

          where: {

            applicant_id: all_applicants[i].id,

          },

        });

        if (!banking_detail) {

          // Handle the case when upload document is not found

        }

        for (let j = 0; j < banking_detail.length; j++) {

          if (banking_detail[j].account_aggregator_file_paths != null) {

            all_acc_agg_documents.push(banking_detail[j]);

          }

        }

      }

 

      console.log("all_acc_agg_documents--" + all_acc_agg_documents.length);

      console.log("all_documents--" + all_documents.length);

 

      let primary_upload_document = await prisma.UploadDocument.findMany({

        where: {

          applicant_id: primary_applicant.id,

          active: true,

          is_sfdc_pushed: false,

        },

      });

      if (!primary_upload_document)

        throw Error("No Upload Document data found for this Primary Applicant");

 

      /************************/

      /*SFDC API STARTS HERE  */

      /************************/

 

      // SFDC GLOBAL VARS

      let sfdc_warnings = [];

      let sfdc_upload_document_push_body;

      let sfdc_create_cibil_doc_api_push_body;

      let sfdc_create_cibil_data_api_push_body;

      let sfdc_create_cibil_data_api_push_body_list = [];

      let sfdc_create_cibil_doc_api_push_body_list = [];

      let sfdc_create_highmark_api_push_body;

      let sfdc_create_highmark_api_push_body_list = [];

      let sfdc_create_cibil_data_api_status = true;

      let sfdc_upload_document_status = true;

      let sfdc_create_cibil_doc_api_status = true;

      let sfdc_create_highmark_data_api_status = true;

      let sfdc_upload_document_function;

      let sfdc_upload_document_push_body_list = [];

 

      /*

                SFDC API 1st

            */

      const sfdc_supportbox_token = await this.sfdc_supportbox_token();

      const access_token = sfdc_supportbox_token.data.access_token;

 

      await this.delay(2000); // add a 5 second await delay

 

      /*

                SFDC API 2nd

            */

      const sfdc_login = await this.sfdc_login_api(

        {

          empId: user?.employee_code, // "ISFC12959",

          branch: user?.branch, // "Gurugram-1"

        },

        access_token

      );

      const token_1 = sfdc_login.data.Token1;

      const token_2 = sfdc_login.data.Token2;

      if (!token_1) throw Error("No Token 1 found");

      if (!token_2) throw Error("No Token 2 found");


          // additionally check for the new app id status if success then proceed

    try{

      const newAxios = axios.create();

      const res_check = await newAxios.post(process.env.service_query_cam_url,{
        	"Token2": token_2,
	        "Token1": token_1,

          "Application_Id": lead?.salesforce_application_id,

          "PWALO_OPP_Id": lead?.salesforce_opp_id || lead?.sfdc_submit_pwa?.["PWALO_OPP_Id"]
      },{
        headers:{
          Authorization:`Bearer ${access_token}`,
          "Content-Type": "application/json"
        }
      });

      if(res_check?.data?.StatusCode !== 200){

        return res.status(500).json({
          message:res_check?.data?.Message || "Unable to raise service Query, please try again"
        })
      }

    }


    catch(err){

      let customError = new Error();

      customError.message = err?.response?.data?.Message || err?.Message || err?.message || "Unable to raise service Query, please try again";

      customError.status = err?.StatusCode || 500

      throw customError;

    }


 

     // await this.delay(5000); // add a 5 second await delay

 

      /*

                SFDC API 3rd

            */

      // Applicant []

      let applicant_list = [];

      let applicant_data = await prisma.ApplicantDetail.findMany({

        where: {

          lead_id: Number(id),

          is_deleted: false,

          is_locked: false,
          workIncomeDetails:{
            some:{}
          }
        },

      include:{
          workIncomeDetails:{
            select:{
              salary_per_month:true,
              pention_amount:true,
              profession:true,
              monthly_income:true
            }
          }
        },

        orderBy: {

          is_primary: "desc",

        },

      });

      // let updatedApplicants = sortApplicants(applicant_data);

      applicant_data = sortApplicants(applicant_data);


      for (let i = 0; i < applicant_data.length; i++) {

        let _applicant = await prisma.ApplicantDetail.findUnique({

          where: {

            id: applicant_data[i].id,

            is_deleted: false,

            is_locked: false,

          },

        });

        if (!_applicant)

          throw Error("No Co-Applicant data found for this applicant id");

 

        let _personal_detail = await prisma.PersonalDetail.findUnique({

          where: {

            applicant_id: _applicant.id,

          },

        });

        if (!_personal_detail)

          throw Error(

            "No Co-Applicant personal_detail data found for this applicant id"

          );


          // Check for DOB VALIDATION

                 let validDob = this.isEighteenOrAbove(_applicant?.date_of_birth);

       if(validDob?.status == false || !validDob?.status) {


        //
        res.status(500).json({

          error:validDob?.code == 2?"INVALID DATE OF BIRTH FORMAT":"Date of Birth is Required. Minimum age must be between 18 and 80"

        })

        return;
       }

 

        let _address_detail = await prisma.AddressDetail.findUnique({

          where: {

            applicant_id: _applicant.id,

          },

        });

        if (!_address_detail)

          throw Error(

            "No Co-Applicant address_detail data found for this applicant id"

          );

 

        let _work_income_detail = await prisma.WorkIncomeDetail.findFirst({

          where: {

            applicant_id: _applicant.id,

          },

        });

        if (!_work_income_detail)

          throw Error(

            "No Co-Applicant address_detail data found for this applicant id"

          );

 

          // PAN VALIDATION

 

 

          if(_personal_detail?.id_type == 'PAN') {       // ** here service

 

            // check if the PAN NUMBER Exists of not

 

            //

 

            let pan_number = _personal_detail?.id_number;

 

            if(!pan_number || pan_number == null) {

 

              let ocr_resp_pan = _applicant?.id_type_ocr_data?.["PAN"]?.["response"]?.["result"]?.["number"];

 

              if(ocr_resp_pan) {

                pan_number = ocr_resp_pan;

              }

            }

            if(!pan_number) {

              res.status(500).json({

                error:"INVALID PAN NUMBER DETECTED"

              })

    

              return;

            }    // return early if not PAN NUMBER after check

 

            // additional update for work income

 

 

            if(pan_number && pan_number?.length) {

              await prisma.WorkIncomeDetail.update({

                where: {

                  id: Number(_work_income_detail?.id),

                },

                data:{

                  pan_number:pan_number

                }

              });

            }

            let validate = this.validate_pan(pan_number);

 

            if(validate == false) {

              // throw Error(

              //   "INVALID PAN ID NUMBER DETECTED"

              // );

 

              res.status(500).json({

                error:"INVALID PAN NUMBER DETECTED"

              })

    

              return;

            }

          }

 

 

          //------------------ending

        let _banking_detail = await prisma.BankingDetails.findFirst({

          where: {

            applicant_id: _applicant.id,

          },

        });

        let _banking_temp = true; // Need this flag for SFDC Banking detail AA and PD response refer bottom json body code "BankingDetails" for clarity

        if (!_banking_detail) _banking_temp = false;

        // Old Logic: _banking_temp ? _banking_detail.account_aggregator_response ? _banking_detail.account_aggregator_response : _banking_detail.penny_drop_response : primary_banking_detail.account_aggregator_response ? primary_banking_detail.account_aggregator_response : primary_banking_detail.penny_drop_response

 

        let final_banking_detail;

        let is_penny_drop = false;

        let is_account_aggregator = false;

 

        // If Banking Detail is not present for Co-Applicant then use Primary Applicant Banking Detail

        if (_banking_temp)

          if (_banking_detail.account_aggregator_response) {

            final_banking_detail = _banking_detail.account_aggregator_response;

            is_account_aggregator = true;

          } else {

            final_banking_detail = _banking_detail.penny_drop_response;

            is_penny_drop = true;

          }

        else if (primary_banking_detail?.account_aggregator_response) {

          final_banking_detail =

            primary_banking_detail.account_aggregator_response;

          is_account_aggregator = true;

        } else if (primary_banking_detail?.penny_drop_response) {

          final_banking_detail = primary_banking_detail.penny_drop_response;

          is_penny_drop = true;

        }

 

        // Add additional data

        final_banking_detail = final_banking_detail || {};

        final_banking_detail.Account_Name = _banking_detail?.account_holder_name

          ? String(_banking_detail?.account_holder_name)

          : "";

        final_banking_detail.Account_Number = _banking_detail?.account_number

          ? String(_banking_detail?.account_number)

          : "";

        final_banking_detail.ISFC = _banking_detail?.ifsc_code

          ? String(_banking_detail?.ifsc_code)

          : "";

 

        let _upload_document = await prisma.UploadDocument.findMany({

          where: {

            applicant_id: _applicant.id,

          },

        });

 

        // Get State Code

        let state_pin = await prisma.StatePin.findFirst({

          where: {

            pincode: Number(_address_detail.current_pincode),

          },

        });

 

        // Get State Code - Permanent

        let additional_state_pin;

        try {

          additional_state_pin = await prisma.StatePin.findFirst({

            where: {

              pincode: Number(_address_detail.additional_pincode),

            },

          });

        } catch (error) {

          additional_state_pin = "";

        }

 

        // BRE101 Display Details

        const displayData = _applicant.bre_101_response.body.Display;

 

        // Micro API Responses - We need this in SFDC Body

        const _dedupe = _personal_detail.dedupe_response;

        const _voter = _personal_detail.voter_response;

        const _dl = _personal_detail.dl_response;

        const _uan = _personal_detail.uan_response;

        const _gst = _work_income_detail.gst_response;

 

        let Salutation = "";

        if (_personal_detail.gender === "Male") {

          Salutation = "Mr.";

        } else if (_personal_detail.gender === "Female") {

          Salutation = _personal_detail.marital_status ? "Mrs." : "Ms.";

        } else if (_personal_detail.gender === "Third Gender") {

          Salutation = "Mr.";

        } else {

          Salutation = "Mr.";

        }

 

 

      

        function leftTrimIfGreaterThan12(str) {

          if (str.length > 12) {

            return str.substring(str.length - 12);

          }

          return str;

        }

 

 

        // EKYC Response

        let ekyc_response = _applicant.ekyc_data;

        let ekyc_body = {

          Aadhar_XML: "",

          Aadhar_Photo: "",

          Aadhar_Gender: "",

          Aadhar_Street: "",

          Aadhar_District: "",

          Aadhar_House_No: "",

          Aadhar_Landmark: "",

          Aadhar_Location: "",

          Aadhar_Full_Name: "",

          Aadhar_Time_Stamp: "",

          Aadhar_Father_Name: "",

          Aadhar_Mother_Name: "",

          Aadhar_Post_Office: "",

          Aadhar_Husband_Name: "",

          Aadhar_Sub_District: "",

          Aadhar_Date_of_Birth: "",

          Aadhar_Number_Masked: "",

          Aadhar_Relative_Name: "",

          Aadhar_Combined_Address: "",

          Aadhar_Village_City_Town: "",

        };

 

        if (ekyc_response && ekyc_response.err != false) {

          ekyc_body = {

            Aadhar_XML: String(ekyc_response["respAsB64"]),

            Aadhar_Photo: String(ekyc_response["poi"]["photo"]),

            Aadhar_Gender: String(ekyc_response["poi"]["gender"]),

            Aadhar_Street: String(ekyc_response["poa"]["street"]),

            Aadhar_District: String(ekyc_response["poa"]["dist"]),

            Aadhar_House_No: String(ekyc_response["poa"]["house"]),

            Aadhar_Landmark: String(""), // This information is not provided in the JSON

            Aadhar_Location: String(ekyc_response["poa"]["loc"]),

            Aadhar_Full_Name: String(ekyc_response["poi"]["name"]),

            Aadhar_Time_Stamp: String(ekyc_response["ts"]),

            Aadhar_Father_Name: String(ekyc_response["poa"]["co"]), //if "S/O" in ekyc_response["poa"]["co"] else "",

            Aadhar_Mother_Name: String(""), // This information is not provided in the JSO)N

            Aadhar_Post_Office: String(ekyc_response["poa"]["pc"]),

            Aadhar_Husband_Name: String(ekyc_response["poa"]["co"]), //if "W/O" in ekyc_response["poa"]["co"] else "",

            Aadhar_Sub_District: String(""), // This information is not provided in the JSO)N

            Aadhar_Date_of_Birth: String(ekyc_response["poi"]["dob"]),

            Aadhar_Number_Masked: String(ekyc_response["poi"]["aadhaarNumber"]),

            Aadhar_Relative_Name: String(""), // This information is not provided and needs further clarification

            Aadhar_Combined_Address: String(""), // This information is not provided and needs further clarification

            Aadhar_Village_City_Town: String(ekyc_response["poa"]["vtc"]),

          };

        }

 

        function generateFullName(firstname, middlename, lastname,sanitize) {

          if(sanitize){
            
  const nameParts = [];

  if (firstname) nameParts.push(firstname);
  if (middlename) nameParts.push(middlename);
  if (lastname) nameParts.push(lastname);

  return nameParts.join(' ').trim();
          }

          const fullName =

            middlename !== ""

              ? lastname !== ""

                ? `${firstname} ${middlename} ${lastname}`

                : `${firstname} ${middlename}`

              : lastname !== ""

              ? `${firstname} ${lastname}`

              : `${firstname} ${firstname}`;

          return fullName;

        }


          function checkObjectValue(args) {

          if(args && typeof args === 'object'){
            return Object.keys(args)?.length > 0
          }

          return false

        }
        // GAURAV Change 9 Nov 2025
	function getPANStatusText(code) {

          const statusMap = {

            "E": "EXISTING AND VALID",

            "F": "Marked as Fake",

            "X": "Marked as Deactivated",

            "D": "Deleted",

            "N": "Record (PAN) Not Found in ITD Database / Invalid PAN",

            "EA": "Existing and Valid but marked as Amalgamation in ITD database",

            "EC": "Existing and Valid but marked as Acquisition in ITD database",

            "ED": "Existing and Valid but marked as Death in ITD database",

            "EI": "Existing and Valid but marked as Dissolution in ITD database",

            "EL": "Existing and Valid but marked as Liquidated in ITD database",

            "EM": "Existing and Valid but marked as Merger in ITD database",

            "EP": "Existing and Valid but marked as Partition in ITD database",

            "ES": "Existing and Valid but marked as Split in ITD database",

            "EU": "Existing and Valid but marked as Under Liquidation in ITD database"

          };



          return statusMap[code] || "Unknown Status";

        }

        function getAadharSeedingStatus(status) {
          if (!status ) return "";
          const value = status.toLowerCase();
          if (value === 'y') return 'Yes';
          if (value === 'n') return 'No';

          return '';
        }


        // Push all the fetched stuff here

        let _push_body = {

          iTrust_Applicant_Id: _applicant.id ? String(_applicant.id) : "", //Table-ApplicantDetail ;Field-id

          Aadhar_Data: "Yes", //Default

          // new pan data included here **

          KYCLogs: {
	PAN_No:_personal_detail?.pan_response?.pan || "",   
        Name_of_PAN_Validator: checkObjectValue(_personal_detail?.pan_response)?generateFullName(

              _applicant.first_name,

              _applicant.middle_name,

              _applicant.last_name,
              true

            ):"",
        // PAN_Status_New:_personal_detail?.pan_response?.pan_status || "",
        PAN_Status_New:(_personal_detail?.pan_response?.pan_status && getPANStatusText(_personal_detail?.pan_response?.pan_status)) || "",
        PAN_Verified: _personal_detail?.is_pan_verified || "",
        Seeding_Status_New: _personal_detail?.pan_response?.seeding_status || "",
        Response_Code_New: _personal_detail?.pan_response?.response_Code || "",
        ErrorMessage: "",
        //IsDOB: "",
        //IsName: "",
        IsDOB: _personal_detail?.pan_response?.dob=="Y"?"true":"false",

        IsName: _personal_detail?.pan_response?.name=="Y"?"true":"false",
        Employee_Code: ""
      },


          Aadhar_Data_Details: {

            Name: generateFullName(

              _applicant.first_name,

              _applicant.middle_name,

              _applicant.last_name

            ),

            // "Name"          : _applicant.first_name ? String(_applicant.first_name) : "",//Table-ApplicantDetail ;Field-first_name

            Date_Of_Birth: "",

            Email: "",

            Gender: "",

            Phone: _personal_detail.mobile_number

              ? String(_personal_detail.mobile_number)

              : "", //Table-PersonalDetail ;Field-mobile_number

            CO: "",

            District: "",

            House: "",

            LC: "",

            LM: "",

            PC: "",

            PO: "",

            State: "",

            Sub_District: "",

            VTC: "",

            Street: "",

            Country: "",

            PHTPATH: "",

            UID: "",

          },

          Personal_Information: {

            salutation: Salutation, // Logic- Gender = male-> Mr. , Gender = Female + Unmarried -> Ms. , gender = Female + Married -> Mrs.

            Customer_First_Name: _applicant.first_name

              ? String(_applicant.first_name)

              : "", //Table-ApplicantDetail ;Field-first_name

            Customer_Last_Name: _applicant.last_name

              ? String(_applicant.last_name)

              : String(_applicant.first_name), //Table-ApplicantDetail ;Field-last_name

            org_name: _work_income_detail.company_name

              ? String(_work_income_detail.company_name)

              : _work_income_detail.business_name

              ? String(_work_income_detail.business_name)

              : "", //Company name or Business name on work and Income details page

            entity_type: "",

            Aadhar_Number:

            _personal_detail.id_type == "AADHAR"

              ? leftTrimIfGreaterThan12(String(_personal_detail.id_number.replaceAll('*', 'X')))

              : _personal_detail.selected_address_proof == "AADHAR"

              ? leftTrimIfGreaterThan12(String(_personal_detail.address_proof_number.replaceAll('*', 'X')))

              : "", Aadhar_Number:

              _personal_detail.id_type == "AADHAR"

                ? String(_personal_detail.id_number)

                : _personal_detail.selected_address_proof == "AADHAR"

                ? String(_personal_detail.address_proof_number)

                : "", //Table-PersonalDetail ;Field-if id_number=aadhar then yes

            // "Aadhar_Number"                         :   _personal_detail.id_type == "Aadhar" ? String(_personal_detail.id_number) : "",//Table-PersonalDetail ;Field-if id_number=aadhar then yes

            Father_Name: _personal_detail.father_name

              ? String(_personal_detail.father_name)

              : "", //Table-PersonalDetail ;Field-father_name

            Spouse_Name: _personal_detail.spouse_name

              ? String(_personal_detail.spouse_name)

              : "", //Table-PersonalDetail ;Field-presently not there

            Mother_Name: _personal_detail.mother_name

              ? String(_personal_detail.mother_name)

              : "", //Table-PersonalDetail ;Field-mother_name

            Date_Of_Birth: _applicant.date_of_birth

              ? String(_applicant.date_of_birth)

              : "", //Table-ApplicantDetail ;Field-date_of_birth

            Email_Address: _personal_detail?.is_email_verified && _personal_detail?.email && Regex.email.test(_personal_detail?.email)  // #4 Email not mandatory hence validating if passed will be sent otherwise empty string

            ? String(_personal_detail?.email)

            : "", //Table-PersonalDetail ;Field-email


              Current_Address: removeSlash(_address_detail.additional_type_of_residence)

              ? removeSlash(removeSpecialCharacters(`${_address_detail.current_flat_no_building_name} ${_address_detail.current_street_area_locality} ${_address_detail.current_town} ${_address_detail.current_landmark}`))

              : "", //Table-AddressDetail ;Field-current address

 

 

            Additional_Address_same_as_above: String(

              _address_detail.extra_params

                ?.additional_address_same_as_current || ""

            ), // "yes",//Table-AddressDetail ;Field-dump->permanent_address_same_as_current

            Additional_Address_Type:

              _address_detail.additional_type_of_residence == "Permanent"

                ? "Permanent"

                : "Communication", // "Residential",

 

                Additional_Address:

                _address_detail.additional_type_of_residence == "Permanent"

                  ? removeSpecialCharacters(`${_address_detail.additional_flat_no_building_name} ${_address_detail.additional_street_area_locality} ${_address_detail.current_town} ${_address_detail.current_landmark}`)

                  : "", //Table-AddressDetail ;Field-permanent address

            Gender: _personal_detail.gender

              ? String(_personal_detail.gender)

              : "", //Table-PersonalDetail ;Field-gender acceptable values (Male/Female/Third Gender)

            Qualification: _personal_detail.qualification

              ? String(_personal_detail.qualification)

              : "", //Table-PersonalDetail ;Field-qualification

            Mobile_Number: _applicant.mobile_number

              ? String(_applicant.mobile_number)

              : "", //Table-ApplicantDetail ;Field-mobile_number

            OTP: _applicant.otp ? String(_applicant.otp) : "", //Table-ApplicantDetail ;Field-otp

            Line1_Address:removeSlash(_address_detail.current_flat_no_building_name)

            ? removeSlash(String(removeSpecialCharacters(_address_detail.current_flat_no_building_name)))

            : "", //Table-AddressDetail ;Field-current_flat_no_building_name

          Line2_Address: removeSlash(_address_detail.current_street_area_locality)

            ? removeSlash(String(removeSpecialCharacters(_address_detail.current_street_area_locality)))

            : "", //Table-AddressDetail ;Field-current_street_area_locality

          Line3_Address: removeSlash(_address_detail.current_town)

            ? removeSlash(String(removeSpecialCharacters(_address_detail.current_town)))

            : "", //Table-AddressDetail ;Field-current_town

          City_Address: _address_detail.current_city

            ? String(removeSpecialCharacters(_address_detail.current_city))

            : "", //Table-AddressDetail ;Field-current_city

          State_Address: _address_detail.current_state

            ? String(removeSpecialCharacters(_address_detail.current_state))

            : "", //Table-AddressDetail ;Field-current_state

 

            Pin_Address: _address_detail.current_pincode

              ? String(_address_detail.current_pincode)

              : "", //Table-AddressDetail ;Field-current_pincode

            State_Code: state_pin

              ? String(state_pin.state_code).padStart(2, "0")

              : "", //Table-StatePin ;Field-State_code(mandatory two digits - 01,02,...0X)

            Sub_District_Address: state_pin ? String(state_pin.district) : "", //Table-StatePin ;Field-District

            District_Address: state_pin ? String(state_pin.district) : "", //Table-StatePin ;Field-District

            Area_Address: "",

            pr_Line1_Address: removeSlash(_address_detail.additional_flat_no_building_name)

            ? removeSlash(String(removeSpecialCharacters(_address_detail.additional_flat_no_building_name)))

            : "", //Table-AddressDetail ;Field-additional_flat_no_building_name

          pr_Line2_Address: removeSlash(_address_detail.additional_street_area_locality)

            ? removeSlash(String(removeSpecialCharacters(_address_detail.additional_street_area_locality)))

            : "", //Table-AddressDetail ;Field-additional_street_area_locality

          pr_Line3_Address: removeSlash(_address_detail.additional_town)

            ? removeSlash(String(removeSpecialCharacters(_address_detail.additional_town)))

            : "", //Table-AddressDetail ;Field-additional_town

          pr_City_Address: _address_detail.additional_city

            ? String(removeSpecialCharacters(_address_detail.additional_city))

            : "", //Table-AddressDetail ;Field-additional_city

          pr_State_Address: _address_detail.additional_state

            ? String(removeSpecialCharacters(_address_detail.additional_state))

            : "", //Table-AddressDetail ;Field-additional_state

 

            pr_Pin_Address: _address_detail.additional_pincode

              ? String(_address_detail.additional_pincode)

              : "", //Table-AddressDetail ;Field-additional_pincode

            pr_District_Address: additional_state_pin

              ? String(additional_state_pin.district)

              : "", //Table-StatePin ;Field-District

            pr_Sub_District: additional_state_pin

              ? String(additional_state_pin.district)

              : "", //Table-StatePin ;Field-District

            pr_Area: "",

            Phone_Number: _applicant.mobile_number

              ? String(_applicant.mobile_number)

              : "", //Table-ApplicantDetail ;Field-mobile_number

            Marital_Status: _personal_detail.marital_status

              ? String(_personal_detail.marital_status)

              : "", //Table-PersonalDetail ;Field-marital_ststus

            Religion: _personal_detail.religion

              ? String(_personal_detail.religion)

              : "", //Table-PersonalDetail ;Field-religion

             Caste:_applicant?.is_primary?_personal_detail.caste

              ? String(_personal_detail.caste)

              : "":"",    // here working ** check

            Preferred_Language: _personal_detail.preferred_language

              ? String(_personal_detail.preferred_language)

              : "", //Table-PersonalDetail ;Field-preferred_language

            Disability: "",

            Add_On_Proof: "",

            Relation_With_Main_Applicant:_applicant?.is_primary?"":_personal_detail?.relation_with_main_applicant || "",
             PAN_api:_personal_detail?.pan_response || "",
       PAN: (_work_income_detail.pan_number && _work_income_detail.pan_number?.length && !["Null","null","NULL"].includes(_work_income_detail.pan_number?.trim()))? String(_work_income_detail.pan_number):"", //either Table-PersonalDetail ;Field-if id_type=PAN then id_number or table-WorkIncomeDetail ;Field-PAN Number
            isPanVerified: _personal_detail.is_pan_verified ? "true" : "false", // Table-PersonalDetail ;Field-is_pan_verified

            //after discussion with mayank if pan enter then false else true 5 jun 2024

            Form_60: _work_income_detail.pan_number ? "false" : "true", // Form60 will be the inverse of is_pan_verified // Mayank told me to do this // As per CR table-WorkIncomeDetail, dropdown form 60

            Applicant_Flag: _applicant.is_primary

              ? String("primary applicant")

              : "co applicant", //Table-ApplicantDetail ;Field-applicant_type = primary/co applicant

            driving_LC:

              _personal_detail.id_type == "Driving license"

                ? String(_personal_detail.id_number)

                : "", //Table-PersonalDetail ;Field-if (id_type=driving license then id_number|| address_type=driving license then address_proof_number)

            voterID:

              _personal_detail.id_type == "Voter"

                ? String(_personal_detail.id_number)

                : "", //Table-PersonalDetail ;Field-if (id_type=voter then id_number|| address_type=voter then address_proof_number)

            passpost:

              _personal_detail.id_type == "Passport"

                ? String(_personal_detail.id_number)

                : "", //Table-PersonalDetail ;Field-if (id_type=passport then id_number|| address_type=passport then address_proof_number)

            rationCard: "",

            is_Whatsapp_Mobile_Number: false, // Default is false as per Mayank

            CKYC_Number: _personal_detail.ckyc_number ? String(_personal_detail.ckyc_number) : "", // Table-PersonalDetail ;Field-ckyc_number,

            Type_of_Constitution: "Individual", //Default

            Non_Individual_ref_no: "",

            Address_for_Correspondence: "Current Residence", //As per CR

            Nationality_Residential_Status: "Resident Indian", //Default

            Number_of_Dependents: _work_income_detail.otp

              ? String(_work_income_detail.no_of_dependents)

              : "", //Table-WorkIncomeDetail ;Field-no_of_dependents

            Type_of_Applicant: "Individual", //Default

            Verification_Flag: "",

            How_would_you_like_to_proceed:

              _personal_detail.how_would_you_like_to_proceed

                ? String(_personal_detail.how_would_you_like_to_proceed)

                : "", //Table-PersonalDetail ;Field-how_would_you_like_to_proceed

            Select_ID_Type: _personal_detail.id_type

              ? String(_personal_detail.id_type)

              : "", //Table-PersonalDetail ;Field-id_type

            Enter_ID_number: _personal_detail.id_number

              ? String(_personal_detail.id_number)

              : "", //Table-PersonalDetail ;Field-id_proof_number

            Select_Address_Proof: _personal_detail.selected_address_proof

              ? String(_personal_detail.selected_address_proof)

              : "", //Table-PersonalDetail ;Field-select_address_proof

            Enter_Address_Proof_Number: _personal_detail.address_proof_number

              ? String(_personal_detail.address_proof_number)

              : "", //Table-PersonalDetail ;Field-address_proof_number

            Email_Verified: _personal_detail.is_email_verified

              ? String(_personal_detail.is_email_verified)

              : "", //Table-PersonalDetail ;Field-is_email_verified

            Email_Verified_TimeStamp: _personal_detail.email_otp_send_on

              ? String(_personal_detail.email_otp_send_on)

              : "", //Table-PersonalDetail ;Field-email_otp_send_on

            Mobile_Number_Verified: _applicant.is_mobile_verified

              ? String(_applicant.is_mobile_verified)

              : "", //Table-ApplicantDetail ;Field-is_mobile_verified

            Mobile_Verified_TimeStamp: _applicant.otp_send_on

              ? String(_applicant.otp_send_on)

              : "", //Table-ApplicantDetail ;Field-otp_send_on

            Existing_Customer: _applicant.existing_customer_is_existing_customer

              ? String(_applicant.existing_customer_is_existing_customer)

              : "", //Table-ApplicantDetail ;Field-existing_customer_is_existing_customer

            Existing_Customer_PreApproved_Limit:

              _applicant.existing_customer_pre_approved_amount

                ? String(_applicant.existing_customer_pre_approved_amount)

                : "", //TablVerification_Flage-ApplicantDetail ;Field-existing_customer_pre_approved_amount

            Current_Address_Same_As_Above: "yes", //Table-AddressDetail ;Field-dump->permanent_address_same_as_current

            Type_of_Residence: _address_detail.current_type_of_residence

              ? String(_address_detail.current_type_of_residence)

              : "", // table - AddressDetail, field - current_type_of_residence

            Number_of_Years_Residing:

              _address_detail.current_no_of_year_residing

                ? String(_address_detail.current_no_of_year_residing)

                : "", //Table-AddressDetail ;Field-current_no_of_year_residing

                Communication_Address:

                _address_detail.additional_type_of_residence ==

                "Communication Address"

                  ? removeSpecialCharacters(`${_address_detail.additional_flat_no_building_name} ${_address_detail.additional_street_area_locality} ${_address_detail.current_town} ${_address_detail.current_landmark}`)

                  : "", //Table-AddressDetail ;Field-permanent address

            pr_Type_of_Residence: "",

            pr_Number_of_Years_Residing:

              _address_detail.additional_no_of_year_residing

                ? String(_address_detail.additional_no_of_year_residing)

                : "", //Table-AddressDetail ;Field-additional_no_of_year_residing

            pr_Communication_Address: "",

            Test_Field_1: _personal_detail.cibil_s3_paths?.url

              ? String(_personal_detail.cibil_s3_paths?.url.split("/").pop())

              : "", //Table-PersonalDetail ;Field-cibil_s3_paths

            Test_Field_2: _personal_detail

              .account_aggregator_response_fetch_analytics_json?.url

              ? String(

                  _personal_detail.account_aggregator_response_fetch_analytics_json?.url

                    .split("/")

                    .pop()

                )

              : "",

            Test_Field_3: "General",

            Test_Field_4: "",

            Test_Field_5: "",

            Owner_of_Property:_applicant?.is_primary?"Yes":"No",

            City_of_Birth:_personal_detail?.city_of_birth?.length <=25 ? _personal_detail?.city_of_birth:"",

            Nationality:"Indian",

            Address_For_Tax_Purpose:_address_detail?.address_for_tax_purpose === "Permanent Address"

            ? "Address Information"

            : _address_detail?.address_for_tax_purpose === "Communication Address"

            ? "Communication Address"

             : _address_detail?.address_for_tax_purpose === "Current"

            ? "Communication Address":""

          },

          Employment_Profile: {

            Applicant_Profile: _work_income_detail.profession

              ? _work_income_detail.profession=='Self Employed' ? 'self Employed' : String(_work_income_detail.profession)

              : "", //Table-WorkIncomeDetail ;Field-profession

            Company_Name: _work_income_detail.company_name

              ? String(_work_income_detail.company_name)

              : "", //Table-WorkIncomeDetail ;Field-company_name

            Profile: "",

            Working_Since: _work_income_detail.working_since

              ? String(_work_income_detail.working_since)

              : "", //Table-WorkIncomeDetail ;Field-working_since (to be calculated)

            Number_Of_People_In_Business: "",

            State: _work_income_detail.state

              ? String(_work_income_detail.state)

              : "", //Table-WorkIncomeDetail ;Field-state

            District: "", //"JAIPUR",//Table-StatePin ;Field-District

            City: _work_income_detail.city

              ? String(_work_income_detail.city)

              : "", //Table-WorkIncomeDetail ;Field-city

            Pin_Code: _work_income_detail.pincode

              ? String(_work_income_detail.pincode)

              : "", //Table-WorkIncomeDetail ;Field-pincode

            Address_Line1: removeSlash(_work_income_detail.flat_no_building_name)

              ? String(_work_income_detail.flat_no_building_name)

              : "", //Table-WorkIncomeDetail ;Field-flat_no_building_name

            Address_Line2: removeSlash(_work_income_detail.street_area_locality)

              ? removeSlash(String(_work_income_detail.street_area_locality))

              : "", //Table-WorkIncomeDetail ;Field-street_area_locality

            UAN: _work_income_detail.pf_uan

              ? String(_work_income_detail.pf_uan)

              : "", //Table-WorkIncomeDetail ;Field-pf_uan

            Business_Name: _work_income_detail.business_name

              ? String(_work_income_detail.business_name)

              : "", //Table-WorkIncomeDetail ;Field-business_name

            Industries: _work_income_detail.industries

              ? String(_work_income_detail.industries)

              : "", //Table-WorkIncomeDetail ;Field-industries

            GST_Numbers: _work_income_detail.gst_number

              ? String(_work_income_detail.gst_number)

              : "", //Table-WorkIncomeDetail ;Field-gst_number

          },

          Income_Details: {

            Income_Type: _work_income_detail.mode_of_salary

              ? String(_work_income_detail.mode_of_salary)

              : "", // work and Income detail -> Mode of salary

            Income_Source: "",

            Monthly_Income: _work_income_detail.salary_per_month || _work_income_detail.monthly_income || "",

            Monthly_EMI: _work_income_detail.ongoing_emi

              ? String(_work_income_detail.ongoing_emi)

              : "", //Table-WorkIncomeDetail ;Field-ongoing_emi

            Monthly_Insurance: "",

            Total_Family_Obligation: "",

            Total_Montly_Obligation: "",

            Number_of_Current_Loans: _work_income_detail.no_current_loan

              ? String(_work_income_detail.no_current_loan)

              : "", //Table-WorkIncomeDetail ;Field-no_current_loan

            Number_of_Dependents: _work_income_detail.no_of_dependents

              ? String(_work_income_detail.no_of_dependents)

              : "", //Table-WorkIncomeDetail ;Field-no_of_dependents

          },

          EKYC_Details: ekyc_body,

          BRE1Details: {

            Red_Amber_Green: displayData ? displayData.red_amber_green : "",

            Score_customer_score_internal: displayData ? displayData.Score : "",

            Api_response_code: displayData ? displayData.Api_response_code : "",

            Risk_Category: displayData ? displayData.Risk_Category : "",

            Bureau_Type: displayData ? displayData.Bureau_Type : "",

            Bureau_Score: displayData ? displayData.Bureau_Score : "",

            Invocation_type: displayData ? displayData.Invocation_type : "",

            aws_request_id: displayData ? displayData.aws_request_id : "",

            time_stamp: displayData ? displayData.time_stamp : "",

            Total_Loan_Amount_Sanctioned_Guarantor_Loan_to_be_excluded:

              displayData

                ? displayData[

                    "Total_Loan_Amount_Sanctioned-_Guarantor_Loan_to_be_excluded."

                  ]

                : "",

            Current_Balance_Guarantor_Loan_to_be_excluded: displayData

              ? displayData["Current_Balance-_Guarantor_Loan_To_be_excluded"]

              : "",

            No_of_Active_Accounts: displayData

              ? displayData["No._of_Active_Accounts"]

              : "",

            No_of_Overdue_Accounts: displayData

              ? displayData["No._of_Overdue_Accounts"]

              : "",

            Total_overdue_Amount: displayData

              ? displayData.Total_overdue_Amount

              : "",

            New_Delinquent_Accounts_in_last_6_Months: displayData

              ? displayData["New_Delinquent_Account(s)_in_last_6_Months"]

              : "",

            No_of_Loan_Accounts_running_without_DPD: displayData

              ? displayData["No_of_Loan_Accounts_running_without_DPD"]

              : "",

            No_of_Loan_Account_closed_without_DPD: displayData

              ? displayData["No._of_Loan_Account_closed_without_DPD"]

              : "",

            No_of_Loans_Closed_with_Writeoff_Setlled_DBT_Restructured_SMA_LOS:

              displayData

                ? displayData[

                    "No._of_Loans_Closed_with_Writeoff,_Setlled,DBT,_Restructured,SMA,_LOS"

                  ]

                : "",

            No_of_Enquiries_of_Housing_Property_Loan_in_last_one_year:

              displayData

                ? displayData[

                    "No._of_Enquiries_of_Housing/Property_Loan_in_last_one_year"

                  ]

                : "",

            Eligibility_Amount: displayData

              ? displayData.Eligibility_Amount

              : "",

            L_T_Charges: displayData ? displayData["L&T_Charges"] : "",

            Extra1: displayData ? displayData.Extra1 : "",

            Extra2: displayData ? displayData.Extra2 : "",

            Extra3: displayData ? displayData.Extra3 : "",

            Extra4: displayData ? displayData.Extra4 : "",

 

            Dedupe_DPD_History: String(_dedupe?.Dedupe_DPD_History) ?? "",

            Dedupe_Loan_Status: _dedupe?.Dedupe_Loan_Status ?? "",

            Dedupe_Customer_Type: _dedupe?.Dedupe_Customer_Type ?? "",

 

            Out_Of_Geographic_Limit: displayData?.Out_Of_Geographic_Limit ?? "",

            Proposed_LTV: displayData?.Proposed_LTV ?? "",

            Proposed_Foir: displayData?.Proposed_Foir ?? "",

            Offer_Expiry_Date: displayData?.Offer_Expiry_Date ?? "",

            Offer_Generation_Date: displayData?.Offer_Generation_Date ?? "",

 


            PAN_Number: (_personal_detail.pan_data && _personal_detail.pan_data?.length && !["Null","null","NULL"].includes(_personal_detail.pan_data?.trim()))? String(_personal_detail.pan_data):"", //either Table-PersonalDetail ;Field-if id_type=PAN then id_number or table-WorkIncomeDetail ;Field-PAN Number
            PAN_Name_on_card: _personal_detail?.pan_nameOncard ?? "",

            is_pan_verified: _personal_detail?.is_pan_verified ?? "",

            PAN_aadhaarSeedingStatus:

              getAadharSeedingStatus(_personal_detail?.pan_aadhaarSeedingStatus),

            pan_match_with_bureau:

              _personal_detail?.pan_match_with_bureau ?? "",

            pan_name_match_percent:

              _personal_detail?.pan_name_match_percent ?? "",

 

            email_match_with_bureau: displayData

              ? displayData["rule_value/rule_name"] ?? ""

              : "",

 

            voter_id_EPIC_No: _voter ? _voter["EPIC No."] ?? "" : "",

            is_Voterid_verified: _voter?.is_Voterid_verified ?? "",

            voter_id_Full_Name: _voter?.name ?? "",

            voter_id_Name_of_Relative: _voter?.rlnName ?? "",

            voter_id_Relationship: _voter?.rlnType ?? "",

            voter_id_Gender: _voter?.gender ?? "",

            voter_id_Age: _voter?.age ?? "",

 

            Driving_License_Number:  "",

            is_DL_Verified: "",

            DL_Name: "",

            DL_Father_Husband_Name: "",

            DL_Date_of_Birth: "",

            DL_Present_Address:

              "",

            DL_Permanent_Address:

             "",

 

            is_UAN_verified: _uan?.summary?.is_UAN_verified ?? "",

            UAN_minimumWorkExperienceInMonths:

              _uan?.summary?.LastEmployer?.minimumWorkExperienceInMonths ?? "",

            UAN_lastEmployer: _uan?.summary?.LastEmployer?.employerName ?? "",

            UAN_employerName: _uan?.summary?.LastEmployer?.employerName ?? "",

            UAN_startMonthYear:

              _uan?.summary?.LastEmployer?.startMonthYear ?? "",

            UAN_lastMonthYear: _uan?.summary?.LastEmployer?.lastMonthYear ?? "",

            UAN_vintageInMonths:

              _uan?.summary?.LastEmployer?.vintageInMonths ?? "",

 

            is_GST_verified: _gst?.is_GST_verified ?? "",

            GST_email: _gst?.email ?? "",

            GST_mobNum: _gst?.mobNum ?? "",

            GST_name: _gst?.name ?? "",

            GST_stjCd: _gst?.stjCd ?? "",

            GST_lstupdt: _gst?.lstupdt ?? "",

            GST_gstin: _gst?.gstin ?? "",

            GST_ctjCd: _gst?.ctjCd ?? "",

            GST_stj: _gst?.stj ?? "",

            GST_dty: _gst?.dty ?? "",

            GST_cxdt: _gst?.cxdt ?? "",

            GST_ctb: _gst?.ctb ?? "",

            GST_sts: _gst?.sts ?? "",

            GST_lgnm: _gst?.lgnm ?? "",

            GST_ctj: _gst?.ctj ?? "",

 

            Voter_Name_Match_Percentage:

              displayData?.Voter_Name_Match_Percentage ?? "",

 

            DL_Name_Match_Percentage:

              displayData?.DL_Name_Match_Percentage ?? "",

 

            UAN_Name_Match_Percentage:

              displayData?.UAN_Name_Match_Percentage ?? "",

 

            GST_Name_Match_Percentage:

              displayData?.GST_Name_Match_Percentage ?? "",

          },

          BankingDetails: {    // AA BODY **

            Account_Name: final_banking_detail?.Account_Name || "", //Table-BankingDetail ;Field-account_holder_name

            Account_Number: final_banking_detail?.Account_Number || "", //Table-BankingDetail ;Field-account_number

            ISFC: final_banking_detail?.ISFC || "", //Table-BankingDetail ;Field-ifsc_code

            Account_Validated: "true",

            AA_Successful_Status: String(

              _personal_detail?.account_aggregator_response_tracking_status

                ?.status ?? ""

            ), //API_Name - Get tracking status ;Param - status

            Current_Balance: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.Summary?.currentBalance ?? ""

            ),

         //API_Name - Fetch Analytics (JSON) ; Param - Summary -> currentBalance

            AA_Status: String(

              _personal_detail?.account_aggregator_response_tracking_status?.status?_personal_detail?.account_aggregator_response_tracking_status?.status:_personal_detail?.account_aggregator_response_initiate_by_phone?.status?"PENDING":""
            )

          /* AA_Status: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.Summary?.status ?? ""

            )*/, //API_Name - Fetch Analytics (JSON) ; Param - Summary -> status

            Reference_ID: String(

              _personal_detail?.account_aggregator_response_initiate_by_phone

                ?.referenceId ?? ""

            ), //API_Name - Initiate by phone number ; param - referenceId

            Tracking_id: String(

              _personal_detail?.account_aggregator_response_initiate_by_phone

                ?.trackingId ?? ""

            ), //API_Name - Initiate by phone number ; param - trackingId

            AA_totalAccounts: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.totalAccounts ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; param - totalAccounts

            AA_creditDebitRatio: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.creditDebitRatio ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; param - creditDebitRatio

            AA_avgEodBalance: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.avgEodBalance ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; param - avgEodBalance

            AA_varianceOfBalance: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.varianceOfBalance ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; param - varianceOfBalance

            AA_stdDeviationOfBalance: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.stdDeviationOfBalance ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; param - stdDeviationOfBalance

            AA_closingBalance: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.closingBalance ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; param - closingBalance

            AA_minimumEodBalance: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.minimumEodBalance ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; param - minimumEodBalance

            AA_maximumEodBalance: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.maximumEodBalance ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; param - maximumEodBalance

            AA_totalCreditTxn: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.totalCreditTxn ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; param - totalCreditTxn

            AA_totalCreditAmount: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.totalCreditAmount ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; param - totalCreditAmount

            AA_avgCreditAmount: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.avgCreditAmount ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; param - avgCreditAmount

            AA_totalDebitTxn: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.totalDebitTxn ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; param - totalDebitTxn

            AA_totalDebitAmount: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.totalDebitAmount ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; param - totalDebitAmount

            AA_avgDebitAmount: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.avgDebitAmount ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; param - avgDebitAmount

            AA_minimumCreditAmount: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.minimumCreditAmount ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; param - minimumCreditAmount

            AA_maximumCreditAmount: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.maximumCreditAmount ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; param - maximumCreditAmount

            AA_minimumDebitAmount: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.minimumDebitAmount ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; param - minimumDebitAmount

            AA_maximumDebitAmount: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.maximumDebitAmount ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; param - maximumDebitAmount

            AA_totalCreditDebitAmount: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.totalCreditDebitAmount ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; param - totalCreditDebitAmount

            AA_surplusAmount: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.surplusAmount ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; param - surplusAmount

            AA_averageSurplusAmount: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.averageSurplusAmount ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; param - averageSurplusAmount

            AA_totalCreditTxnLast90Days: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.totalCreditTxnLast90Days ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; param - totalCreditTxnLast90Days

            AA_totalDebitTxnLast90Days: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.totalDebitTxnLast90Days ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; param - totalDebitTxnLast90Days

            AA_ratioOfTotalCreditTxnLast30to60Days: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.ratioOfTotalCreditTxnLast30to60Days ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; param - ratioOfTotalCreditTxnLast30to60Days

            AA_ratioOfTotalCreditTxnLast30To90Days: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.ratioOfTotalCreditTxnLast30To90Days ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; param - ratioOfTotalCreditTxnLast30To90Days

            AA_creditAmountLast90Days: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.creditAmountLast90Days ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; param - creditAmountLast90Days

            AA_totalDebitTxnLast180Days: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.totalDebitTxnLast180Days ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; param - totalDebitTxnLast180Days

            AA_avgEodBalanceLast90Days: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.avgEodBalanceLast90Days ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; param - avgEodBalanceLast90Days

            AA_avgEodBalanceLast180Days: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.avgEodBalanceLast180Days ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; param - avgEodBalanceLast180Days

            AA_avgEodBalance180to270Days: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.avgEodBalance180to270Days ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; param - avgEodBalance180to270Days

            AA_avgEodBalance270to365Days: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.avgEodBalance270to365Days ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; param - avgEodBalance270to365Days

            AA_ratioOfAvgEodBalance0to90vs90to180: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.ratioOfAvgEodBalance0to90vs90to180 ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; param - ratioOfAvgEodBalance0to90vs90to180

            AA_minEodBalanceLast90Days: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.minEodBalanceLast90Days ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; param - minEodBalanceLast90Days

            AA_PhoneNumber: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.data?.Profile?.Holders?.mobile ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; Param - data -> Profile -> Holders -> Holder -> mobile

 

            AA_ReferenceID: String(

              _personal_detail?.account_aggregator_response_initiate_by_phone

                ?.referenceId ?? ""

            ), //API_Name - Initiate by phone number ; param - referenceId

            AA_TrackingID: String(

              _personal_detail?.account_aggregator_response_initiate_by_phone

                ?.trackingId ?? ""

            ), //API_Name - Initiate by phone number ; param - trackingId

 

            AA_excel_Analytics: String(

              _personal_detail

                ?.account_aggregator_response_get_excel_data_by_tracking_id

                ?.fetch_url ?? ""

            ), //S3 Link

            AA_pdf_bankhistory: String(

              _personal_detail

                ?.account_aggregator_response_get_json_data_by_tracking_id

                ?.fetch_url ?? ""

            ), //S3 Link

 

            BankID_Fipid: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.fipId ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; Param - fipId

            Bank_Name: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.data?.type ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; Param - data -> fipName

            Account_Type: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.type ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; Param - data -> type

            fitype: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.fiType ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; Param - fiType

            bank: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.data?.fipName ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; Param - data -> fipName

            linkedAccRef: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.data?.linkedAccRef ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; Param - data -> linkedAccRef

            AccountHolder_Name: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.data?.Profile?.Holders?.Holder?.name ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; Param - data -> Profile -> Holders -> Holder -> name

            mobile: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.data?.Profile?.Holders?.Holder?.mobile ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; Param - data -> Profile -> Holders -> Holder -> mobile

            landline: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.data?.Profile?.Holders?.Holder?.landline ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; Param - data -> Profile -> Holders -> Holder -> landline

            address: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.data?.Profile?.Holders?.Holder?.address ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; Param - data -> Profile -> Holders -> Holder -> address

            email: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.data?.Profile?.Holders?.Holder?.email ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; Param - data -> Profile -> Holders -> Holder -> email

            ckycCompliance: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.data?.Profile?.Holders?.Holder?.ckycCompliance ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; Param - data -> Profile -> Holders -> Holder -> ckycCompliance

            Dob: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.data?.Profile?.Holders?.Holder?.Dob ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; Param - data -> Profile -> Holders -> Holder -> Dob

            Nominee: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.data?.Profile?.Holders?.Holder?.Nominee ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; Param - data -> Profile -> Holders -> Holder -> Nominee

            PAN: String(

              _personal_detail?.account_aggregator_response_fetch_analytics_json

                ?.data?.Profile?.Holders?.Holder?.PAN ?? ""

            ), //API_Name - Fetch Analytics (JSON) ; Param - data -> Profile -> Holders -> Holder -> PAN

            Penny_response: String(

              final_banking_detail?.result?.bankTransfer?.response ?? ""

            ), // Param - Bank transfer -> response

            Penny_Beneficiary_name: String(

              final_banking_detail?.essentials?.beneficiaryName ?? ""

            ), //Table- ;Field-dump->essential->beneficiaryName

            Penny_active: is_penny_drop ? "yes" : "", //Default if penny drop is used

          }, //Table-BankingDetails ;Field-account_aggregator_response

          UploadScreenDetails: {

            Face_Match_or_Face_Liveliness: "Face_Match", //

            Face_Match_With_ID_Proof_Check: "", //API Response

            POS_Photo_Match_ID_Percentage: "", //API Response

            Face_Match_With_Address_Proof_Check: "", //API Response

            POS_Photo_Match_Address_Proof_Percentage: "", //API Response

            Digital_OSV: "Yes",

          },

        };

        applicant_list.push(_push_body);

      }

 

      let Salutation = "";

      if (primary_personal_detail.gender === "Male") {

        Salutation = "Mr.";

      } else if (primary_personal_detail.gender === "Female") {

        Salutation = primary_personal_detail.marital_status ? "Mrs." : "Ms.";

      } else if (primary_personal_detail.gender === "Third Gender") {

        Salutation = "Mr.";

      } else {

        Salutation = "Mr.";

      }

 

      let instrument_lnt = "UPI";

      if (

        l_n_t_paid.method == "Online" &&

        l_n_t_paid.status == "Completed" &&

        (l_n_t_paid.payment_link != null || l_n_t_paid.payment_link != "")

      ) {

        instrument_lnt = "Electronic Payment";

      } else if (l_n_t_paid.method == "Cash") {

        instrument_lnt = "Cash";

      }

      let formattedDate = "";                                               // NEED TO UPDATE HERE ***** 24/01

      if (l_n_t_paid.airpay_verify_transaction_time) {

        const dateParts = l_n_t_paid.airpay_verify_transaction_time.split(" ");

        const [day, month, year] = dateParts[0].split("-");

        formattedDate = `${year}-${month}-${day}`;

      }

 

      // Main SFDC push body

 

      let service_query_sfdc_submit_pwa;

      let SERVICE_QUERY_PWALO_ApplicantList = [];

      if (

        lead.service_query_sfdc_submit_pwa &&

        lead.service_query_sfdc_submit_pwa?.PWALO_ApplicantList &&

        lead.service_query_sfdc_submit_pwa?.Status != "Error"

      ) {

        service_query_sfdc_submit_pwa = lead.service_query_sfdc_submit_pwa;

      } else {

        for (let app = 0; app < applicant_list.length; app++) {

          // if(applicant_list[app].is_push === false){

 

          let _push_body = {

            Token2: token_2,

            Token1: token_1,
		Caste:primary_personal_detail?.caste || "",
		iTrust_Lead_Id:lead?.id,

            Location_Type:primary_address_detail?.location_type,

        Comfortable_EMI:primary_work_income?.comfortable_emi,

        Collateral_Pin_Code_New: property_detail?.pincode

        ? String("110002")

        : "",

        Address_Line_1:"New Delhi, India",

            Application_Id: lead.salesforce_application_id,

            PWALO_OPP_Id: lead.salesforce_opp_id,

            Applicant_Type: lead.applicant_type,

            LeadDetails: {

              Salutation: String(Salutation), // Logic- Gender = male-> Mr. , Gender = Female + Unmarried -> Ms. , gender = Female + Married -> Mrs.

              Lead_Code: lead.lead_code ? String(lead.lead_code) : "",

              //"Lead_Code"             :    "",

              Customer_First_Name: primary_applicant.first_name, //Table-ApplicantDetail ;Field-first_name

              Customer_Last_Name: primary_applicant.last_name

                ? primary_applicant.last_name

                : primary_applicant.first_name, //Table-ApplicantDetail ;Field-last_name

              Mobile_Number: primary_applicant.mobile_number, //Table-ApplicantDetail ;Field-mobile_number

              Occupations: primary_work_income.profession

                ? String(primary_work_income.profession) === "self Employed"

                  ? "self employed"

                  : String(primary_work_income.profession)

                : "",

              // "Occupations"                       : primary_work_income.profession ? String(primary_work_income.profession) : "",//Table-WorkIncomeDetail ;Field-profession

              //  "OTP"                               : primary_applicant.otp ? String(primary_applicant.otp) : "" ,//Table-ApplicantDetail ;Field-otp

              OTP: primary_applicant.otp ? String(primary_applicant.otp) : "",

              iTrustLeadId:lead?.id,

              Purpose_Of_Loan: lead.purpose_of_loan

                ? String(lead.purpose_of_loan)

                : "", //Table-Lead ;Field-purpose_of_loan

              Latitude: lead.geo_lat ? String(lead.geo_lat) : "", // Lat of Customer POS photo     - DEFUALT PASSED FOR NOW

              Longitude: lead.geo_long ? String(lead.geo_long) : "", // long of Customer POS photo    - DEFUALT PASSED FOR NOW

              Loan_Amount: lead.applied_amount

                ? String(lead.applied_amount)

                : "", //Table-Lead ;Field-applied_amount

              Customer_Location: `${primary_address_detail.current_type_of_residence} ${primary_address_detail.current_flat_no_building_name} ${primary_address_detail.current_street_area_locality} ${primary_address_detail.current_town} ${primary_address_detail.current_landmark} ${primary_address_detail.current_pincode} ${primary_address_detail.current_city} ${primary_address_detail.current_state} ${primary_address_detail.current_no_of_year_residing}`, //Table-AddressDetail ;Field-Current address

              Lead_Source: "Digital Campaign", //Default will change later

              DSA_Connector: "",

              Is_the_Property_Selected:

                property_detail.property_identification_is

                  ? String(

                      property_detail.property_identification_is == "not-yet"

                        ? "No"

                        : "Yes"

                    )

                  : "Yes", //Table-PropertyDetail ;Field-property_identification_is

              How_did_you_come_to_know_about_us: "PWALO", //Default

            },

            LoginLODetails: {

              Mobile: user.username, //Table-User ;Field-username

              Employee_ID: String(user?.employee_code ?? "IFSC105"),

              OTP: String(user.otp), //Table-User ;Field-otp

              OTP_Verification_Time_Stamp: user.otp_send_on, //Table-User ;Field-otp_send_on

              LO_Name: user?.first_name ?? "", //Table-User ;Field-first_name

              LO_Branch: user?.branch, //"Gurugram-1",// need to create as per shared template

              Source1_ID: "DJIO34", // need to create as per shared template

              Source2_ID: "", // need to create as per shared template

              Source3_ID: "", // need to create as per shared template

              Source4_ID: "", // need to create as per shared template

              Source5_ID: "", // need to create as per shared template

              Source6_ID: "", // need to create as per shared template

              Source1_Name: "ABC", // need to create as per shared template

              Source2_Name: "", // need to create as per shared template

              Source3_Name: "", // need to create as per shared template

              Source4_Name: "", // need to create as per shared template

              Source5_Name: "", // need to create as per shared template

              Source6_Name: "", // need to create as per shared template

            },

            BRE2Details: {

              Api_response_code: lead.bre_201_response.statuscode

                ? lead.bre_201_response.statuscode

                : "", //Table-BRE201Response ;Field-dump->statuscode

              time_stamp: lead.bre_201_response.timestamp

                ? lead.bre_201_response.timestamp

                : "", //Table-BRE201Response ;Field-timestamp

              FinalRemarks: lead.bre_201_response.finalremarks

                ? lead.bre_201_response.finalremarks

                : "", //Table-BRE201ResponseLog ;Field-dump->finalremarks

            },

            //// first applicant details to be of primary applicant

            ApplicantData: applicant_list[app],

            ReferenceDetailList: [

              {

                Name: reference_details.reference_1_full_name

                  ? reference_details.reference_1_full_name

                  : "", //Table-ReferenceDetails ;Field-reference_1_full_name

                Mobile_Number: reference_details.reference_1_phone_number

                  ? reference_details.reference_1_phone_number

                  : "", //Table-ReferenceDetails ;Field-reference_1_phone_number

                Relation_With_Customer: reference_details.reference_1_type

                  ? reference_details.reference_1_type

                  : "", //Table-ReferenceDetails ;Field-reference_1_type

                Address: reference_details.reference_1_address

                  ? reference_details.reference_1_address

                  : "", //Table-ReferenceDetails ;Field-reference_1_address

                City: reference_details.reference_1_city

                  ? reference_details.reference_1_city

                  : "", //Table-ReferenceDetails ;Field-reference_1_city

                Email: reference_details.reference_1_email

                  ? reference_details.reference_1_email

                  : "", //Table-ReferenceDetails ;Field-reference_1_email

                Pincode: reference_details.reference_1_pincode

                  ? reference_details.reference_1_pincode

                  : "", //Table-ReferenceDetails ;Field-reference_1_pincode

                State: reference_details.reference_1_state

                  ? reference_details.reference_1_state

                  : "", //Table-ReferenceDetails ;Field-reference_1_state

              },

              {

                Name: reference_details.reference_2_full_name

                  ? reference_details.reference_2_full_name

                  : "", //Table-ReferenceDetails ;Field-reference_2_full_name

                Mobile_Number: reference_details.reference_2_phone_number

                  ? reference_details.reference_2_phone_number

                  : "", //Table-ReferenceDetails ;Field-reference_2_phone_number

                Relation_With_Customer: reference_details.reference_2_type

                  ? reference_details.reference_2_type

                  : "", //Table-ReferenceDetails ;Field-reference_2_type

                Address: reference_details.reference_2_address

                  ? reference_details.reference_2_address

                  : "", //Table-ReferenceDetails ;Field-reference_2_address

                City: reference_details.reference_2_city

                  ? reference_details.reference_2_city

                  : "", //Table-ReferenceDetails ;Field-reference_2_city

                Email: reference_details.reference_2_email

                  ? reference_details.reference_2_email

                  : "", //Table-ReferenceDetails ;Field-reference_2_email

                Pincode: reference_details.reference_2_pincode

                  ? reference_details.reference_2_pincode

                  : "", //Table-ReferenceDetails ;Field-reference_2_pincode

                State: reference_details.reference_2_state

                  ? reference_details.reference_2_state

                  : "", //Table-ReferenceDetails ;Field-reference_2_state

              },

            ],

            PropertyDetails: {

              Is_Property_Identified: property_detail.property_identification_is

                ? "Yes"

                : "No", //Table-PropertyDetail ;Field-property_identification_is

              Ownership_Type: "",

              Address_Line1: removeSlash(property_detail.plot_house_flat)

                ? removeSlash(String(property_detail.plot_house_flat))

                : "", //Table-PropertyDetail ;Field-plot_house_flat

              Address_Line2: removeSlash(property_detail.project_society_colony)

                ? removeSlash(String(property_detail.project_society_colony))

                : "", //Table-PropertyDetail ;Field-project_society_colony

              City: property_detail.city ? String(property_detail.city) : "", //Table-PropertyDetail ;Field-city

              Pin_Code: property_detail.pincode

                ? String(property_detail.pincode)

                : "", //Table-PropertyDetail ;Field-pincode

              State: property_detail.state ? String(property_detail.state) : "", //Table-PropertyDetail ;Field-state

              Property_Address: `${property_detail.plot_house_flat} ${property_detail.project_society_colony}`, //Table-PropertyDetail ;Field-concat(plot_house_flat,project_society_colony)

              Property_Address_Latitude: property_detail.geo_lat

                ? String(property_detail.geo_lat)

                : "", //Table-PropertyDetail ;Field-geo_lat

              Property_Address_Longitude: property_detail.geo_long

                ? String(property_detail.geo_long)

                : "", //Table-PropertyDetail ;Field-geo_long

              If_it_is_case_of_Property_Purchase: "",

              Property_Usage: "",

              Construction_Stage: "",

              AccountAgregator: "true",

              BankName: primary_banking_detail?.bank_name

                ? String(ifGreaterThan50(primary_banking_detail.bank_name))

                : "", //Table-BankingDetail ;Field-bank_name

              BankBranchName: primary_banking_detail?.branch_name

                ? String(ifGreaterThan50(primary_banking_detail.branch_name))

                : "", //Table-BankingDetail ;Field-branch_name

              TypeofAccount: primary_banking_detail?.account_type

                ? String(primary_banking_detail.account_type)

                : "", //Table-BankingDetail ;Field-account_type

              BankAccountNumber: primary_banking_detail?.account_number

                ? String(primary_banking_detail.account_number)

                : "", //Table-BankingDetail ;Field-account_number

              AccountOperationalSince: "2000",

              The_property_value_is_estimated_to_be:

                property_detail.property_value_estimate

                  ? String(property_detail.property_value_estimate)

                  : "", //Table-PropertyDetail ;Field-property_value_estimate

            },

            L_and_TDetails: {

              DateOfCollection: this.formatTodaysDate() || "", //Table-LTCharges ;Field-airpay_verify_transaction_time

              CustomerBankNameBranch: String(user?.branch),

              Status: l_n_t_paid.status ? "Active" : "", //Table-LTCharges ;Field- status

              Mode: l_n_t_paid.method ? "Sales" : "", //Table-LTCharges ;Field- Method

              Collector_Type: "LO", //Default

              Deposit_Channel: l_n_t_paid?.gateway_name?l_n_t_paid?.gateway_name:"Airpay",

              Amount: l_n_t_paid.payable_amount

              ? String(l_n_t_paid.payable_amount)

              : String(l_n_t_paid.airpay_verify_amount), //Table-LTCharges ;Field- payable_amount

            Instrument: instrument_lnt, // Electronic payment

            "": "",

          

            },

            MiscellaneousDetails: {

              Lead_Source: "Digital", //Default will change later

              Lead_Sub_Source: "fb", //Default will change later

              Tranid: `PWALO${String(lead.id)}`, //Table-Lead ;Field-id

              Update_Call: "",

              Complete_journey: "",

              Incomplete_journey: "",

              Connector_Code: "",

              Corporate_customer_ID: "",

              Application_Form_Generation: "No", //Default

              Test_Field_6: "",

      Test_Field_7: lead?.bre_201_response?.body?.PremiumPricing?.includes("CIBIL Trigger")
            ? "CIBIL Trigger \u2013 HO"
            : lead?.bre_201_response?.body?.PremiumPricing || "Regular Pricing",
              Test_Field_8: "Male",

              Test_Field_9: "",

              Test_Field_10: "",

              Test_Field_11: "",

              Test_Field_12: "",

              Test_Field_13: "",

              Test_Field_14: "",

              Test_Field_15: "",

              Test_Field_16: "",

              Test_Field_17: "",

              Test_Field_18: "",

              Test_Field_19: "",

              Test_Field_20: "",

            },

          };

          service_query_sfdc_submit_pwa =

            await this.sfdc_submit_service_query_pwa_api(_push_body, token_2);

          if (

            service_query_sfdc_submit_pwa?.data?.Message ===

            "Mobile Number Already Exists."

          ) {

            for (let i = 0; i < applicant_data.length; i++) {

              if (

                String(applicant_data[i].id) ===

                applicant_list[app].iTrust_Applicant_Id

              ) {

                service_query_sfdc_submit_pwa =

                  applicant_data[i].service_query_sfdc_submit_pwa;

                SERVICE_QUERY_PWALO_ApplicantList.push(

                  service_query_sfdc_submit_pwa

                );

              }

            }

          } else {

            //let service_query_sfdc_submit_pwa_app_id = service_query_sfdc_submit_pwa?.data?.Application_Id;

            // Update the response of SFDC Submit PWA API

            SERVICE_QUERY_PWALO_ApplicantList.push(service_query_sfdc_submit_pwa);

            let _updated_lead = await prisma.Lead.update({

              where: {

                id: Number(id),

              },

              data: {

                service_query_sfdc_submit_pwa:

                service_query_sfdc_submit_pwa.data,

              },

            });

 

            await prisma.ApplicantDetail.update({

              where: {

                id: Number(applicant_list[app].iTrust_Applicant_Id),

              },

              data: {

                //is_locked: true,

 

                //locked_at: new Date()

                is_push: true,

                service_query_sfdc_submit_pwa:

                  service_query_sfdc_submit_pwa.data,

              },

            });

 

            SERVICE_QUERY_PWALO_ApplicantList.push(

              service_query_sfdc_submit_pwa.data

            );

 

            service_query_sfdc_submit_pwa =

              _updated_lead.service_query_sfdc_submit_pwa;

 

            console.log(JSON.stringify(_push_body));

          }

          //}

        }

      }

 

      /*

                SFDC API 4th & 5th

            */

      // SFDC Create CIBIL DATA and DOC for each applicant data received from SFDC 3rd API (SFDC Submit PWA api)

      let sfdc_create_cibil_data_api = [];

      let sfdc_create_cibil_doc_api = [];

      let sfdc_create_highmark_data_api = [];

      if (SERVICE_QUERY_PWALO_ApplicantList && SERVICE_QUERY_PWALO_ApplicantList.length>0)

        // Ugly looking code will refactor later

        for (let i = 0; i < SERVICE_QUERY_PWALO_ApplicantList.length; i++) {

          await this.delay(3000); // add a 3 second await delay

          // Make the Applicant Object

          let _applicant_object = SERVICE_QUERY_PWALO_ApplicantList[i];

          let _applicant_applicant = await prisma.ApplicantDetail.findFirst({

            where: {

              //first_name  :   _applicant_object.CustomerName,

              id: Number(_applicant_object.iTrust_Applicant_Id),

              lead_id: Number(id),

              is_locked: false,

            },

          });

          let _applicant_personal = await prisma.PersonalDetail.findFirst({

            where: {

              applicant_id: _applicant_applicant.id,

            },

          });

          if (_applicant_personal?.bre99_bureau_type === "CIBIL") {

            console.log("SDFC Create CIBIL started");

            // SFDC Create CIBIL Data

            try {

              sfdc_create_cibil_data_api_push_body = {

                APIType: "CIBIL_API",

                PWALO_Applicant_Id: String(

                  SERVICE_QUERY_PWALO_ApplicantList[i].PWALO_Applicant_Id

                ),

                TranId: `PWALO${String(_applicant_applicant.id)}`, // String(_applicant_applicant.id)  Tran Id is the same we are sending in the CIBIL of this particular applicant

                RequestXml: _applicant_personal.Bureau_requestXml, // YOU HAVE TO SEND THE REQUEST XML

                ResponseXml: _applicant_personal.Bureau_responseXml, // YOU HAVE TO SEND THE RESPONSE XML

                Status: "200",

                Message: "Success",

              };

              let res = await this.sfdc_create_cibil_data_api(

                sfdc_create_cibil_data_api_push_body,

                token_2

              );

              if (res && res.data) sfdc_create_cibil_data_api.push(res.data);

              sfdc_create_cibil_data_api_push_body_list.push(

                sfdc_create_cibil_data_api_push_body

              );

              if (res.data.Status != "Success")

                throw new Error("Error in SFDC Create CIBIL Data API"); // If the status is not success then throw error

              sfdc_create_cibil_data_api_status &= true; // If all the status is success then sfdc_create_cibil_data_api_status will be true

            } catch (error) {

              sfdc_create_cibil_data_api_status &= false; // If any of the status is not success then sfdc_create_cibil_data_api_status will be false

              sfdc_warnings.push({

                message: `Error in SFDC Service Query Create CIBIL Data API for ${_applicant_object.CustomerName}`,

                error: error,

              });

            }

 

            await this.delay(5000); // add a 5 second await delay

 

            // SFDC Create CIBIL Doc

            try {

              sfdc_create_cibil_doc_api_push_body = {

                APIType: "DOC_API",

                PWALO_Applicant_Id: String(

                  SERVICE_QUERY_PWALO_ApplicantList[i].PWALO_Applicant_Id

                ),

                TranId: `PWALO${String(_applicant_applicant.id)}`, // // Tran Id is the same we are sending in the CIBIL of this particular applicant

                requestXml: _applicant_personal.cibil_doc_requestXml, // YOU HAVE TO SEND THE REQUEST XML

                responseXml: _applicant_personal.cibil_doc_responseXml, // YOU HAVE TO SEND THE RESPONSE XML

                status: "200",

                message: "Success",

              };

              let res = await this.sfdc_create_cibil_doc_api(

                sfdc_create_cibil_doc_api_push_body,

                token_2

              );

              if (res && res.data) sfdc_create_cibil_doc_api.push(res.data);

              sfdc_create_cibil_doc_api_push_body_list.push(

                sfdc_create_cibil_doc_api_push_body

              );

              if (res.data.Status != "Success")

                throw new Error("Error in SFDC Create CIBIL Data API"); // If the status is not success then throw error

              sfdc_create_cibil_doc_api_status &= true; // If all the status is success then sfdc_create_cibil_doc_api_status will be true

            } catch (error) {

              sfdc_create_cibil_doc_api_status &= false; // If any of the status is not success then sfdc_create_cibil_doc_api_status will be false

              sfdc_warnings.push({

                message: `Error in SFDC Create CIBIL Doc for ${_applicant_object.CustomerName}`,

                error: error,

              });

            }

          } else {

            console.log("SDFC Create HIGHMARK started");

            // SFDC Create CIBIL Data

            try {

              sfdc_create_highmark_api_push_body = {

                PWALO_Applicant_Id: String(

                  SERVICE_QUERY_PWALO_ApplicantList[i].PWALO_Applicant_Id

                ),

                TranId: `PWALO${String(_applicant_applicant.id)}`, // String(_applicant_applicant.id)  Tran Id is the same we are sending in the CIBIL of this particular applicant

                RequestXml: _applicant_personal.crif_requestXml, // YOU HAVE TO SEND THE REQUEST XML

                ResponseXml: _applicant_personal.crif_responseXml, // YOU HAVE TO SEND THE RESPONSE XML

                Status: "200",

                Message: "Success",

              };

              let res = await this.sfdc_create_highmark_data_api(

                sfdc_create_highmark_api_push_body,

                token_2

              );

              if (res && res.data) sfdc_create_highmark_data_api.push(res.data);

              sfdc_create_highmark_api_push_body_list.push(

                sfdc_create_highmark_data_api

              );

              if (res.data.Status != "Success")

                throw new Error("Error in SFDC Create HIGHMARK Data API"); // If the status is not success then throw error

              sfdc_create_highmark_data_api_status &= true; // If all the status is success then sfdc_create_cibil_data_api_status will be true

            } catch (error) {

              sfdc_create_highmark_data_api_status &= false; // If any of the status is not success then sfdc_create_cibil_data_api_status will be false

              sfdc_warnings.push({

                message: `Error in SFDC Create HIGHMARK Data API for ${_applicant_object.CustomerName}`,

                error: error,

              });

            }

          }

        }

 

      /*

                SFDC API 3rd

            */

      await this.delay(2000); // add a 2 second await delay

      // SDFC Agreegator DOcument Supload

      console.log(

        "SDFC Create Agreegator Documents started--->" +

          all_acc_agg_documents.length

      );

      if (all_acc_agg_documents && SERVICE_QUERY_PWALO_ApplicantList)

        // Ugly looking code will refactor later

        for (let i = 0; i < all_acc_agg_documents.length; i++) {

          // Get the document body

          let document_body = "";

          let doc_body = [];

          if (all_acc_agg_documents[i].account_aggregator_file_paths) {

            document_body = await this.getImageAsBase64(

              String(

                all_acc_agg_documents[i].account_aggregator_file_paths[

                  "acc_agg_pdf_response"

                ]["fetch_url"]

              )

            );

            doc_body = [

              {

                Document_Name: String("acc_agg_pdf_response"),

                Document_Body: document_body, // A Based64 Format of the pan card

                File_Type: "pdf",

              },

            ];

            // SFDC Upload Document

            console.log("SDFC Create Agreegator Document Uploaded");

            await this.delay(3000);

            try {

              sfdc_upload_document_push_body = {

                Token1: token_1,

                PWALO_OPP_Id: String(lead.salesforce_opp_id), // From SFDC 3 API response body

                Application_Id: String(lead.salesforce_application_id), // From SFDC 3 API response body

                FinalDocument: false, // As per Santosh 19 March 2024 if final document is being pushed then sfdc needs to close its port so for that we have made this logic

                BureauFlag: true,

                DocumentList: doc_body,

              };

              sfdc_upload_document_function =

                await this.sfdc_upload_document_function_api(

                  sfdc_upload_document_push_body,

                  token_2

                );

              sfdc_upload_document_push_body_list.push(

                sfdc_upload_document_push_body

              );

 

              sfdc_upload_document_status &= true; // If all the status is success then sfdc_upload_document_status will be true

            } catch (error) {

              sfdc_upload_document_status &= false;

              sfdc_warnings.push({

                message: "Received Error from sfdc_upload_document API",

                error_in_pushing_this_document: doc_body,

                file_url_in_our_server: String(

                  all_acc_agg_documents[i].account_aggregator_file_paths[

                    "acc_agg_pdf_response"

                  ]["fetch_url"]

                ),

                response_data: error.data,

                error: error,

              });

              // res.status(500).send({message: 'Received Error from sfdc_upload_document API', response: error, response_data: error.data });

            }

            // document_body = await this.getImageAsBase64(String(all_acc_agg_documents[i]["acc_agg_json_response"]["fetch_url"]));

            // document_body = await this.getImageAsBase64(String(all_acc_agg_documents[i]["analytics_json_response"]["fetch_url"]));

            // document_body = "";

 

            doc_body = [];

            document_body = await this.getImageAsBase64(

              String(

                all_acc_agg_documents[i].account_aggregator_file_paths[

                  "analytics_excel_response"

                ]["fetch_url"]

              )

            );

            doc_body = [

              {

                Document_Name: String("analytics_excel_response"),

                Document_Body: document_body, // A Based64 Format of the pan card

                File_Type: "xlsx",

              },

            ];

            await this.delay(3000);

            try {

              sfdc_upload_document_push_body = {

                Token1: token_1,

                PWALO_OPP_Id: String(lead.salesforce_opp_id), // From SFDC 3 API response body

                Application_Id: String(lead.salesforce_application_id), // From SFDC 3 API response body

                FinalDocument: false, // As per Santosh 19 March 2024 if final document is being pushed then sfdc needs to close its port so for that we have made this logic

                BureauFlag: true,

                DocumentList: doc_body,

              };

              sfdc_upload_document_function =

                await this.sfdc_upload_document_function_api(

                  sfdc_upload_document_push_body,

                  token_2

                );

              sfdc_upload_document_push_body_list.push(

                sfdc_upload_document_push_body

              );

 

              sfdc_upload_document_status &= true; // If all the status is success then sfdc_upload_document_status will be true

            } catch (error) {

              sfdc_upload_document_status &= false;

              sfdc_warnings.push({

                message: "Received Error from sfdc_upload_document API",

                error_in_pushing_this_document: doc_body,

                file_url_in_our_server: String(

                  all_acc_agg_documents[i].account_aggregator_file_paths[

                    "analytics_excel_response"

                  ]["fetch_url"]

                ),

                response_data: error.data,

                error: error,

              });

              // res.status(500).send({message: 'Received Error from sfdc_upload_document API', response: error, response_data: error.data });

            }

            // for acc_agregator excel response

            doc_body = [];

            document_body = await this.getImageAsBase64(

              String(

                all_acc_agg_documents[i].account_aggregator_file_paths[

                  "acc_agg_excel_response"

                ]["fetch_url"]

              )

            );

            doc_body = [

              {

                Document_Name: String("acc_agg_excel_response"),

                Document_Body: document_body, // A Based64 Format of the pan card

                File_Type: "xlsx",

              },

            ];

            await this.delay(3000);

            try {

              sfdc_upload_document_push_body = {

                Token1: token_1,

                PWALO_OPP_Id: String(lead.salesforce_opp_id), // From SFDC 3 API response body

                Application_Id: String(lead.salesforce_application_id), // From SFDC 3 API response body

                FinalDocument: false, // As per Santosh 19 March 2024 if final document is being pushed then sfdc needs to close its port so for that we have made this logic

                BureauFlag: true,

                DocumentList: doc_body,

              };

              sfdc_upload_document_function =

                await this.sfdc_upload_document_function_api(

                  sfdc_upload_document_push_body,

                  token_2

                );

              sfdc_upload_document_push_body_list.push(

                sfdc_upload_document_push_body

              );

 

              sfdc_upload_document_status &= true; // If all the status is success then sfdc_upload_document_status will be true

            } catch (error) {

              sfdc_upload_document_status &= false;

 

              sfdc_warnings.push({

                message: "Received Error from sfdc_upload_document API",

                error_in_pushing_this_document: doc_body,

                file_url_in_our_server: String(

                  all_acc_agg_documents[i].account_aggregator_file_paths[

                    "analytics_excel_response"

                  ]["fetch_url"]

                ),

                response_data: error.data,

                error: error,

              });

              // res.status(500).send({message: 'Received Error from sfdc_upload_document API', response: error, response_data: error.data });

            }

          }

        }

      // SFDC Upload Document

      console.log("SDFC Create Documents started--->" + all_documents.length);

      let primary_document_payload = [];

      // if (all_documents && SERVICE_QUERY_PWALO_ApplicantList) // Ugly looking code will refactor later

      //     for (let i = 0; i < all_documents.length; i++) {

      //         await this.delay(3000); // add a 3 second await delay

 

      //         let customer_id = '';

      //         if (all_documents[i]["document_type"] === "customer_photos") {

      //             if (SERVICE_QUERY_PWALO_ApplicantList) {

      //                 for (let j = 0; j < SERVICE_QUERY_PWALO_ApplicantList.length; j++) {

      //                     if (SERVICE_QUERY_PWALO_ApplicantList[j].iTrust_Applicant_Id === String(all_documents[i].applicant_id)) {

      //                         customer_id = SERVICE_QUERY_PWALO_ApplicantList[j].PWALO_Applicant_Id;

      //                     }

 

      //                 }

      //             }

      //         }

 

      //         // Get the document body

      //         let document_body = "";

      //         if (all_documents[i].document_fetch_url) {

      //             document_body = await this.getImageAsBase64(all_documents[i].document_fetch_url)

      //         }

 

      //         // Convert mime type

      //         let document_mime = String(all_documents[i]["document_meta"]["mimetype"])

      //         switch (document_mime) {

      //             case "application/xls":

      //                 document_mime = "xls";

      //                 break;

      //             case "application/xlsx":

      //                 document_mime = "xlsx";

      //                 break;

      //             case "application/pdf":

      //                 document_mime = "pdf";

      //                 break;

      //             case "image/jpg":

      //                 document_mime = "jpg";

      //                 break;

      //             case "image/jpeg":

      //                 document_mime = "jpeg";

      //                 break;

      //             case "image/png":

      //                 document_mime = "png";

      //                 break;

      //             default:

      //                 document_mime = "jpg";

      //                 break;

      //         }

 

      //         // Only push documents that are not property_paper_photos and bank_statement_photos

      //         let doc_body = [];

      //         switch (all_documents[i]["document_type"]) {

      //             case "property_paper_photos":

      //                 doc_body = [{

      //                     "Document_Name": String(all_documents[i]["document_type"]),

      //                     "Document_Body": document_body, // A Based64 Format of the pan card

      //                     "File_Type": document_mime

      //                 }]

      //                 primary_document_payload.push(doc_body)

      //                 break;

      //             case "bank_statement_photos":

      //                 doc_body = [{

      //                     "Document_Name": String(all_documents[i]["document_type"]),

      //                     "Document_Body": document_body, // A Based64 Format of the pan card

      //                     "File_Type": document_mime

      //                 }]

      //                 primary_document_payload.push(doc_body)

      //                 break;

      //             case "customer_photos":

      //                 doc_body = [{

      //                     //  "Document_Name":  `${sfdc_submit_pwa.PWALO_ApplicantList[i].PWALO_Applicant_Id}:7030-Customer_Real_Live_Photo`,

      //                     "Document_Name": `${customer_id}:7030-Customer_Real_Live_Photo`,

      //                     "Document_Body": document_body, // A Based64 Format of the pan card

      //                     "File_Type": document_mime

      //                 }]

      //                 primary_document_payload.push(doc_body)

      //                 break;

      //             default:

      //                 doc_body = [{

      //                     "Document_Name": String(all_documents[i]["document_type"]),

      //                     "Document_Body": document_body, // A Based64 Format of the pan card

      //                     "File_Type": document_mime

      //                 }]

      //                 primary_document_payload.push(doc_body)

      //                 break;

      //         }

 

      //         // SFDC Upload Document

      //         console.log('SDFC Create Document Uploaded');

      //         try {

      //             sfdc_upload_document_push_body = {

      //                 "Token1": token_1,

      //                 "PWALO_OPP_Id": String(lead.salesforce_opp_id), // From SFDC 3 API response body

      //                 "Application_Id": String(lead.salesforce_application_id), // From SFDC 3 API response body

      //                 "FinalDocument": (i == all_documents.length - 1) ? true : false, // As per Santosh 19 March 2024 if final document is being pushed then sfdc needs to close its port so for that we have made this logic

      //                 "BureauFlag": true,

      //                 "DocumentList": doc_body,

      //             }

      //             sfdc_upload_document_function = await this.sfdc_upload_document_function_api(

      //                 sfdc_upload_document_push_body

      //                 , token_2)

      //             sfdc_upload_document_push_body_list.push(sfdc_upload_document_push_body)

 

      //             sfdc_upload_document_status &= true; // If all the status is success then sfdc_upload_document_status will be true

 

      //             // Update UploadDocument if the api is success

      //             await prisma.UploadDocument.update({

      //                 where: {

      //                     id: Number(all_documents[i].id)

      //                 },

      //                 data: {

      //                     is_sfdc_pushed: true

      //                 }

      //             })

 

      //         } catch (error) {

      //             sfdc_upload_document_status &= false;

 

      //             sfdc_warnings.push({

      //                 message: 'Received Error from sfdc_upload_document API',

      //                 error_in_pushing_this_document: doc_body,

      //                 file_url_in_our_server: String(all_documents[i].document_fetch_url),

      //                 response_data: error.data,

      //                 error: error

      //             })

      //             // res.status(500).send({message: 'Received Error from sfdc_upload_document API', response: error, response_data: error.data });

      //         }

      //     }

 

      // If all api reponds ok then set sfdc_status = "Complete"

      console.log("SDFC Status completed");

      let all_sfdc_status = "SFDC called but not fully Completed";

      if (

        sfdc_supportbox_token.status === 200 &&

        sfdc_login.data?.Status === "Success" &&

        service_query_sfdc_submit_pwa?.Status === "Success" &&

        //sfdc_upload_document_status &&

        ((lead?.applied_amount > 1000000 &&

          sfdc_create_cibil_data_api_status &&

          sfdc_create_cibil_doc_api_status) ||

          sfdc_create_highmark_data_api_status)

      ) {

        all_sfdc_status = "SFDC called but not fully completed";

      }

 

      if(SERVICE_QUERY_PWALO_ApplicantList.length==0){

        SERVICE_QUERY_PWALO_ApplicantList.push(lead.service_query_sfdc_submit_pwa);

      }

      // Update lead

      lead = await model.update({

        where: {

          id: Number(id),

        },

        data: {

          sfdc_status: all_sfdc_status,

          applicant_type: null,

          sfdc_count: lead.sfdc_count + 1,

          sfdc_supportbox_token: sfdc_supportbox_token.data,

          sfdc_login: sfdc_login.data,

          service_query_sfdc_submit_pwa: SERVICE_QUERY_PWALO_ApplicantList,

          // sfdc_upload_document_function: sfdc_upload_document_function?.data,

          sfdc_create_cibil_data_api: sfdc_create_cibil_data_api

            ? sfdc_create_cibil_data_api

            : "",

          sfdc_create_cibil_doc_api: sfdc_create_cibil_doc_api

            ? sfdc_create_cibil_doc_api

            : "",

          sfdc_create_highmark_data_api: sfdc_create_highmark_data_api

            ? sfdc_create_highmark_data_api

            : "",

        },

      });

 

      for (let i = 0; i < applicant_list.length; i++) {

        await prisma.ApplicantDetail.update({

          where: {

            id: Number(applicant_list[i].iTrust_Applicant_Id),

          },

          data: {

            is_locked: true,

            locked_at: new Date(),

          },

        });

      }

      //   await prisma.ApplicantDetail.update({

      //     where: {

      //         id: Number(applicant_list[app].iTrust_Applicant_Id),

      //     },

      //     data: {

      //         is_locked: true,

      //         locked_at: new Date()

      //     }

      // })

      res.json({

        sfdc_warnings: sfdc_warnings,

        //sfdc_request_body: _push_body,

        // sfdc_upload_document_push_body: sfdc_upload_document_push_body_list,

        sfdc_create_cibil_data_api_push_body:

          sfdc_create_cibil_data_api_push_body_list,

        sfdc_create_cibil_doc_api_push_body:

          sfdc_create_cibil_doc_api_push_body_list,

        sfdc_create_highmark_api_push_body:

          sfdc_create_highmark_api_push_body_list,

        salesforce_response: {

          sfdc_supportbox_token: sfdc_supportbox_token.data,

          sfdc_login: sfdc_login.data,

          service_query_sfdc_submit_pwa: SERVICE_QUERY_PWALO_ApplicantList,

          //sfdc_upload_document_function: sfdc_upload_document_function?.data || "",

          sfdc_create_cibil_data_api: sfdc_create_cibil_data_api || "",

          sfdc_create_cibil_doc_api: sfdc_create_cibil_doc_api || "",

          sfdc_create_highmark_data_api: sfdc_create_highmark_data_api

            ? sfdc_create_highmark_data_api

            : "",

        },

        lead: lead,

      });

    } catch (error) {

      if(error_code && error_code === 1) {

        next(error);

        return;
      } // if existing request pending ** no action executed

      let lead = await model.findUnique({

        where: {

          id: Number(id),

        },

      });

      // Update lead

      lead = await model.update({

        where: {

          id: Number(id),

        },

        data: {

          sfdc_status: "SFDC called but not fully Completed",

          sfdc_count: lead.sfdc_count + 1,

        },

      });

      next(error);

    } 
    finally{

      // in case if there is no lock error execute finally & unlock ** vighneswar 15-12

      if(!error_code || error_code !== 1){
         await client.eval(
        `
        if redis.call("GET", KEYS[1]) == ARGV[1] then
          return redis.call("DEL", KEYS[1])
        else
          return 0
        end
        `,
        { keys: [lockKey], arguments: [lockValue] }
      );
      }
    }
  }

  /*async updatelead(req, res, next) {

    const { Application_Id, PWALO_OPP_Id, Applicant_Type } = req.body;

    try {

      let lead = await this.model.findFirst({

        where: {

          salesforce_application_id: Application_Id,

        },

      });

      if (!lead || lead.length === 0) throw Error("No data found");

 

      lead = await this.model.update({

        where: {

          salesforce_application_id: Application_Id,

          id: lead.id,

        },

        data: {

          applicant_type: Applicant_Type,

          is_co_applicant_required: true,

          salesforce_opp_id: PWALO_OPP_Id,

          sfdc_status: null,

          sfdc_count: 0,

          pushed_at: new Date(),

        },

      });

 

      let _applicant_details = await prisma.ApplicantDetail.findMany({

        where: {

          lead_id: lead.id,

        },

      });

      let all_applicantdata = [];

      for (let j = 0; j < _applicant_details.length; j++) {

        all_applicantdata.push(_applicant_details[j].id);

      }

 

      for (let j = 0; j < all_applicantdata.length; j++) {

        console.log(all_applicantdata[j]);

        console.log(lead.id);

        await prisma.ApplicantDetail.update({

          where: {

            id: Number(all_applicantdata[j]),

            lead_id: lead.id,

          },

          data: {

            is_locked: true,

            locked_at: new Date(),

          },

        });

      }

 

      // Send Response

      return res.json({

        message: "Lead update successfully",

      });

    } catch (error) {

      next(error);

      // res.status(400).json({ error: "Username already exists" });

    }

  }*/

 

 

  //------------- service query end**

 

 

 

  /*async serviceQuerySalesforceUploadDoc(req, res, next) {

    try {

      res.send("ok");

    } catch (error) {}

  }*/

 

    

    async serviceQuerySalesforceUploadDoc(req, res, next) {   // latest service query doc**

      const { id } = req.params;

      

      try {

        // Fetch lead details

        let lead = await model.findUnique({ where: { id: Number(id) } });

        if (!lead) throw new Error("Salesforce push not completed");

        console.log("------------------Lead Data ------------------");

        console.log(lead);


        // generate full name

           function generateFullName(firstname, middlename, lastname,ekyc) {

          if(ekyc === true){
            firstname = decrypt(firstname || null);
            middlename = decrypt(middlename || null);
            lastname = decrypt(lastname || null);
          }

      // const fullName =

      //   middlename !== ""

      //     ? lastname !== ""

      //       ? `${firstname} ${middlename} ${lastname}`

      //       : `${firstname} ${middlename}`

      //     : lastname !== ""

      //     ? `${firstname} ${lastname}`

      //     : `${firstname} ${firstname}`;

      // return fullName;

  const nameParts = [];

  if (firstname) nameParts.push(firstname);
  if (middlename) nameParts.push(middlename);
  if (lastname) nameParts.push(lastname);

  return nameParts.join(' ').trim();

    }

  

        // if(lead.applicant_type === null){

        //   console.warn(`No Applicant ID found for this application`);

        //   res.send('DMS Docs Already Submitted');

        //   return;

        // }

    

        if(!lead.salesforce_application_id) {

          console.warn(`No Applicant ID found for this application`);

          res.send('No salesforce application ID')

          return;

        }

    

        // Fetch all applicants for the lead

      

        const allApplicants = await prisma.ApplicantDetail.findMany({

          where: { lead_id: Number(lead.id), is_deleted: false, is_locked : false }

        });

        if(!allApplicants.length) {

          console.warn(`No Applicant ID found for this application`);

          res.send('No salesforce application ID')

  

          return;

        }

        //if (!allApplicants.length) throw new Error("No applicant data found for this lead");

    

        // Fetch the LO user data

        const user = await prisma.User.findUnique({ where: { id: lead.lo_id } });

        if (!user) throw new Error("No LO user data found for this lead");

    

        // Get Salesforce token and document data

        const { data: { access_token } } = await this.sfdc_supportbox_token();

    

        // salesforce login api

  

        // fetch co-applicant for serice query

  

           // Fetch all applicants for the lead

           const allCoApplicants = await prisma.ApplicantDetail.findMany({

            where: { lead_id: Number(lead.id), is_deleted: false, is_locked : true ,  NOT:{applicant_type:'Primary Applicant'}},

          

          });

          if (!allCoApplicants.length) throw new Error("No applicant data found for this lead");

  

   

     

        const sfdc_login = await this.sfdc_login_api(

          {

            empId: user?.employee_code, // "ISFC12959",

            branch: user?.branch, // "Gurugram-1"

          },

          access_token

        );

    

        const token_1 = sfdc_login.data.Token1;

        const token_2 = sfdc_login.data.Token2;

        if (!token_1) throw Error("No Token 1 found");

        if (!token_2) throw Error("No Token 2 found");

        const jsonData = await this.sfdc_dms_get_doc_api(lead.sfdc_submit_pwa, access_token);

      

        function shortenFileName(fileName, maxLength) {

          // Split the file name into name and extension

          const dotIndex = fileName.lastIndexOf('.');

          const baseName = dotIndex !== -1 ? fileName.substring(0, dotIndex) : fileName;

          const extension = dotIndex !== -1 ? fileName.substring(dotIndex) : '';

    

          // Check if the file name needs to be shortened

          if (baseName.length + extension.length > maxLength) {

              const truncatedBaseName = baseName.substring(0, maxLength - extension.length);

              return truncatedBaseName + extension;

          }

    

          return fileName;

       }

    

            // Helper function to process document uploads

        const processDocumentUploadAccountAgregrator = async (doc, category, subCategoryName) => {

          const kycCategory = jsonData.data.categories.find(c => c.name === category);

          const subCategory = kycCategory?.subCategories.find(sub => sub.name.trim() === subCategoryName.trim());

    

          if (!subCategory) {

            console.warn(`Subcategory ${subCategoryName} not found in category ${category}`);

            return;

          }

    

          const { awsFolderPath: folderPath } = subCategory;

          /*account_aggregator_file_paths[

                        "analytics_excel_response"

                      ]["fetch_url"]

                      account_aggregator_file_paths[

                      "acc_agg_excel_response"

                    ]["fetch_url"]

                    account_aggregator_file_paths[

                      "acc_agg_pdf_response"

                    ]["fetch_url"]

        

                    */

    

          if(doc.account_aggregator_file_paths["acc_agg_pdf_response"]["fetch_url"]) {

            const documentBody = await this.getImageAsBase64(doc.account_aggregator_file_paths[

              "acc_agg_pdf_response"

            ]["fetch_url"]);

            const buffer = Buffer.from(documentBody, "base64");

    

            let fileName=doc.account_aggregator_file_paths[

              "acc_agg_pdf_response"

            ]["fetch_url"].split('/').pop();

            fileName=shortenFileName(fileName,50);

            const uniqueFilename = `${folderPath}/${fileName}`;

    

            // let uniqueFilename = `${folderPath}/${doc.account_aggregator_file_paths[

            //   "acc_agg_pdf_response"

            // ]["fetch_url"].split('/').pop()}`;

            //uniqueFilename=shortenFileName(uniqueFilename,50);

            const params = {

              Bucket: process.env.DMS_S3_BUCKET,

              Key: uniqueFilename,

              Body: buffer,

              ContentType: "application/pdf"

            };

    

            // Upload file to S3

            await s3ClientDMS.send(new PutObjectCommand(params));

    

            // Link document in Salesforce

            await this.sfdc_dms_link_api([{

              Name: doc.account_aggregator_file_paths[

                "acc_agg_pdf_response"

              ]["fetch_url"].split('/').pop(),

              NEILON__Bucket_Name__C: process.env.DMS_S3_BUCKET,

              NEILON__Amazon_File_Key__C: uniqueFilename,

              NEILON__Size__C: buffer.length

            }], access_token);

          }       

         

          if(doc.account_aggregator_file_paths["analytics_excel_response"]["fetch_url"]) {

            const documentBody = await this.getImageAsBase64(doc.account_aggregator_file_paths[

              "analytics_excel_response"

            ]["fetch_url"]);

            const buffer = Buffer.from(documentBody, "base64");

    

            let fileName=doc.account_aggregator_file_paths[

              "analytics_excel_response"

            ]["fetch_url"].split('/').pop();

            fileName=shortenFileName(fileName,50);

            const uniqueFilename = `Income Document/Banking Analysis/${fileName}`;

            const params = {

              Bucket: process.env.DMS_S3_BUCKET,

              Key: uniqueFilename,

              Body: buffer,

              ContentType: "application/octet-stream"

            };

    

            // Upload file to S3

            await s3ClientDMS.send(new PutObjectCommand(params));

    

            // Link document in Salesforce

            await this.sfdc_dms_link_api([{

              Name: doc.account_aggregator_file_paths[

                "analytics_excel_response"

              ]["fetch_url"].split('/').pop(),

              NEILON__Bucket_Name__C: process.env.DMS_S3_BUCKET,

              NEILON__Amazon_File_Key__C: uniqueFilename,

              NEILON__Size__C: buffer.length

            }], access_token);

          }

    

          if(doc.account_aggregator_file_paths["acc_agg_excel_response"]["fetch_url"]) {

            const documentBody = await this.getImageAsBase64(doc.account_aggregator_file_paths[

              "acc_agg_excel_response"

            ]["fetch_url"]);

            const buffer = Buffer.from(documentBody, "base64");

    

            let fileName=doc.account_aggregator_file_paths[

              "acc_agg_excel_response"

            ]["fetch_url"].split('/').pop();

            fileName=shortenFileName(fileName,50);

            const uniqueFilename = `${folderPath}/${fileName}`;

          

            const params = {

              Bucket: process.env.DMS_S3_BUCKET,

              Key: uniqueFilename,

              Body: buffer,

              ContentType: "application/octet-stream"

            };

    

            // Upload file to S3

            await s3ClientDMS.send(new PutObjectCommand(params));

    

            // Link document in Salesforce

            await this.sfdc_dms_link_api([{

              Name: doc.account_aggregator_file_paths[

                "acc_agg_excel_response"

              ]["fetch_url"].split('/').pop(),

              NEILON__Bucket_Name__C: process.env.DMS_S3_BUCKET,

              NEILON__Amazon_File_Key__C: uniqueFilename,

              NEILON__Size__C: buffer.length

            }], access_token);

          }

    

         

         

        };


        // add it here rn

      const processAllApiDocs = async(category, subCategoryName,mime_type,name,applicant) => {

      try{
      const kycCategory = jsonData.data.categories.find(c => c.name === category);

      const subCategory = kycCategory?.subCategories.find(sub => sub.name.trim() === subCategoryName.trim());

      if (!subCategory) {

        console.warn(`Subcategory ${subCategoryName} not found in category ${category}`);

        return;

      }

      const { awsFolderPath: folderPath } = subCategory;

      const bre_response = applicant?.bre_101_response;

      if(bre_response && bre_response?.body?.Online_verification){
        const documentBody = bre_response?.body?.Online_verification
        const buffer = Buffer.from(documentBody, "base64");


         let fileName= `${lead?.salesforce_application_id}_${name}_Online_verification.html`     // updating here ** 

        // fileName=shortenFileName(fileName,50);

        const uniqueFilename = `${folderPath}/${fileName}`

        const params = {

          Bucket: process.env.DMS_S3_BUCKET,

          Key: uniqueFilename,

          Body: buffer,

          ContentType: "application/octet-stream"   // change to excel

        };

        // Upload file to S3

        await s3ClientDMS.send(new PutObjectCommand(params));

        // Link document in Salesforce

        await this.sfdc_dms_link_api([{

          Name: fileName,

          NEILON__Bucket_Name__C: process.env.DMS_S3_BUCKET,

          NEILON__Amazon_File_Key__C: uniqueFilename,

          NEILON__Size__C: buffer.length

        }], access_token);

      }

    }

    catch(err){

      console.warn("ERROR PUSHING BRE API's HTML TO S3");


    }

      }
    

        const processDocumentUpload = async (doc, category, subCategoryName,mime_type,name) => {  //service query one

 

 

          const kycCategory = jsonData.data.categories.find(c => c.name === category);

          const subCategory = kycCategory?.subCategories.find(sub => sub.name.trim() === subCategoryName.trim());

    

          if (!subCategory) {

            console.warn(`Subcategory ${subCategoryName} not found in category ${category}`);

            return;

          }

    

          const { awsFolderPath: folderPath } = subCategory;

          const documentBody = await this.getImageAsBase64(doc.document_fetch_url);

          const buffer = Buffer.from(documentBody, "base64");

          let fileName=doc.document_fetch_url.split('/').pop();

          fileName=shortenFileName(fileName,50);
         

        if(category == "Application Form"){
	mime_type = 'application/pdf'

        fileName = `${lead?.salesforce_application_id}_${name || ""}_Application_Form`     // updating here ** 

      }


          const uniqueFilename = `${folderPath}/${fileName}`;

 

          const params = {

            Bucket: process.env.DMS_S3_BUCKET,

            Key: uniqueFilename,

            Body: buffer,

            ContentType: mime_type //"image/jpeg"

          };

    

          // Upload file to S3

          await s3ClientDMS.send(new PutObjectCommand(params));

    

          // Link document in Salesforce

          await this.sfdc_dms_link_api([{

            Name: doc.document_fetch_url.split('/').pop(),

            NEILON__Bucket_Name__C: process.env.DMS_S3_BUCKET,

            NEILON__Amazon_File_Key__C: uniqueFilename,

            NEILON__Size__C: buffer.length

          }], access_token);

    

          // Mark document as pushed in the database

          await prisma.UploadDocument.update({

            where: { id: doc.id },

            data: { is_sfdc_pushed: true }

          });

        };

    

        // Process documents for each applicant

        let coappcount=allCoApplicants.length;

        for (const applicant of allApplicants) {

          if (applicant.applicant_type === "Co Applicant") {

            coappcount++;

            const uploadDocuments = await prisma.UploadDocument.findMany({

              where: { applicant_id: applicant.id, active: true, is_sfdc_pushed: false }

            });

            const personalDetails = await prisma.PersonalDetail.findUnique({

              where: { applicant_id: applicant.id }

            });

            let banking_detail = await prisma.BankingDetails.findMany({

              where: {

                applicant_id: applicant.id,

              },

            });

            
        // All docs HTML push change 09-06

        if(applicant?.bre_101_response && applicant?.bre_101_response?.body?.Online_verification){
          const api_upload = await processAllApiDocs("Online Verification","Verification File","application/octet-stream",generateFullName(applicant?.first_name,applicant?.middle_name,applicant?.last_name,applicant?.is_ekyc_verified),applicant);
        }

            for (const work of banking_detail) {

              if(work.account_aggregator_file_paths){

                const categoryMapping = {

                  property_paper_photos: { category: "Legal Vetting Document", subCategoryName: "Property Documents" },

                  bank_statement_photo: { category: "Income Document", subCategoryName: "Bank Statement" },             

                };

                const mapping = categoryMapping['bank_statement_photo'];

                if (mapping) {

                  await processDocumentUploadAccountAgregrator(work, mapping.category, mapping.subCategoryName);

                } else {

                  console.warn(`No category mapping found for document type ${doc.document_type}`);

                }

              }

    

            }

            for (const doc of uploadDocuments) {   // add it here **

              let categoryMapping = {

                property_paper_photos: { category: "Legal Vetting Document", subCategoryName: "Property Documents" },

                bank_statement_photo: { category: "Income Document", subCategoryName: "Bank Statement" },

                salary_slip_photos: { category: "Income Document", subCategoryName: "Salary Slip" },

                customer_photos: { category: "KYC", subCategoryName: "Co Applicant 1 Photo" },

                other_docs: { category: "Affidavit", subCategoryName: "Other Affidavits" },

                lo_selfie: { category: "Others", subCategoryName: "OSV" },

                form_60_photos: { category: "Financial Document", subCategoryName: "Form 60" },

                id_proof: { category: "KYC", subCategoryName: "Co-Applicant 1 KYC PAN Card" },

                address_proof: { category: "KYC", subCategoryName: "Co-Applicant 1 Address Proof" },

                // start of CR dms

                noc: { category: "Affidavit & Others", subCategoryName: "NOC ( No Objection Certificate )" },
                extra_work_agreement: { category: "Affidavit & Others", subCategoryName: "Extra Work Agreement" },
                loan_closure_proof: { category: "Affidavit & Others", subCategoryName: "Loan Closure Proof" },
                utility_bills: { category: "Technical Documents", subCategoryName: "Utility Bills" },
                miscellaneous_document: { category: "Technical Documents", subCategoryName: "Miscellaneous Dcouments" },
                itr_online_verification: { category: "Income Document", subCategoryName: "ITR Online Verification" },
                banking_analysis: { category: "Income Document", subCategoryName: "Banking Analysis" },                income_calculation_sheet: { category: "Income Document", subCategoryName: "Income Calculation Sheet" },
                income_document: { category: "Income Document", subCategoryName: "Income Document" },
                itr_computation_financials: { category: "Income Document", subCategoryName: "ITR - Computation & Financials" },

                bank_statement: { category: "Income Document", subCategoryName: "Bank Statement" },

                legal_documents_scanned: { category: "Legal Documents", subCategoryName: "Legal Documents Scanned" },

                saving_proof: { category: "Other Credit Document", subCategoryName: "Saving Proof" },
                relationship_proof: { category: "Other Credit Document", subCategoryName: "Relationship Proof" },
                commercial_bureau_report: { category: "Other Credit Document", subCategoryName: "Commerical Bureau Report" },
                legal_vetting_document_scanned: { category: "Legal Vetting Document", subCategoryName: "Legal Vetting Document Scanned" },

                udyam_certificate: { category: "Business Proof", subCategoryName: "Udyam Certificate" },
                gst_registration: { category: "Business Proof", subCategoryName: "GST Registration" },
                shop_registration: { category: "Business Proof", subCategoryName: "Shop Registration / Ghumasta" },

                gst_online_verification: { category: "Business Proof", subCategoryName: "GST Online Verification" },

                udyam_online_verification: { category: "Business Proof", subCategoryName: "Udyam Online verification" },

                rc_fitness_insurance: { category: "Business Proof", subCategoryName: "RC/Fitness/Insurance of Vehicle" },

                business_proof: { category: "Business Proof", subCategoryName: "Business Proof Scanned" },

                business_documents: { category: "Business Proof", subCategoryName: "Business Proof Documents" },

                kacha_pakka_bill: { category: "Income Document", subCategoryName: "Kacha Pakka Bill" },

                udyham_registration_certificate: { category: "Income Document", subCategoryName: "Udhyam Registration Certificate" },

                seller_kyc: { category: "KYC", subCategoryName: "Seller KYC" },

                online_verification_seller_kyc: { category: "KYC", subCategoryName: "Online Verification of Seller KYC" },

                online_verification_guarantor_kyc: { category: "KYC", subCategoryName: "Online Verification of Guarantor KYC" },

                seller_banking_details: { category: "KYC", subCategoryName: "Seller Banking Details" },

                ats_agreement_to_sell: { category: "Legal Documents", subCategoryName: "ATS (Agreement to Sell)" },

                rtr_sheet: { category: "Income Document", subCategoryName: "RTR Sheet" },
                marriage_certificate: { category: "Other Credit Document", subCategoryName: "Marriage certificate" },
            application_form: { category: "Application Form", subCategoryName: "Signed Application Form" },


              };

              // mapping here * service
 

              let mime_type = doc?.document_meta?.mimetype; // CHANGE FOR DYNAMIC UPDATE OF MEME TYPE IN AWS

 

 

              if(coappcount==1){

                categoryMapping = {

                  property_paper_photos: { category: "Legal Vetting Document", subCategoryName: "Property Documents" },

                  bank_statement_photo: { category: "Income Document", subCategoryName: "Bank Statement" },

                  salary_slip_photos: { category: "Income Document", subCategoryName: "Salary Slip" },

                  customer_photos: { category: "KYC", subCategoryName: "Co Applicant 1 Photo" },

                  other_docs: { category: "Affidavit", subCategoryName: "Other Affidavits" },

                  lo_selfie: { category: "Others", subCategoryName: "OSV" },

                  form_60_photos: { category: "Financial Document", subCategoryName: "Form 60" },

                  id_proof: { category: "KYC", subCategoryName: "Co-Applicant 1 KYC PAN Card" },

                  address_proof: { category: "KYC", subCategoryName: "Co-Applicant 1 Address Proof" },

                  // start of CR dms

                noc: { category: "Affidavit & Others", subCategoryName: "NOC ( No Objection Certificate )" },
                extra_work_agreement: { category: "Affidavit & Others", subCategoryName: "Extra Work Agreement" },
                loan_closure_proof: { category: "Affidavit & Others", subCategoryName: "Loan Closure Proof" },
                utility_bills: { category: "Technical Documents", subCategoryName: "Utility Bills" },
                miscellaneous_document: { category: "Technical Documents", subCategoryName: "Miscellaneous Dcouments" },
                itr_online_verification: { category: "Income Document", subCategoryName: "ITR Online Verification" },
                banking_analysis: { category: "Income Document", subCategoryName: "Banking Analysis" },                income_calculation_sheet: { category: "Income Document", subCategoryName: "Income Calculation Sheet" },
                income_document: { category: "Income Document", subCategoryName: "Income Document" },
                itr_computation_financials: { category: "Income Document", subCategoryName: "ITR - Computation & Financials" },

                bank_statement: { category: "Income Document", subCategoryName: "Bank Statement" },

                legal_documents_scanned: { category: "Legal Documents", subCategoryName: "Legal Documents Scanned" },

                saving_proof: { category: "Other Credit Document", subCategoryName: "Saving Proof" },
                relationship_proof: { category: "Other Credit Document", subCategoryName: "Relationship Proof" },
                commercial_bureau_report: { category: "Other Credit Document", subCategoryName: "Commerical Bureau Report" },
                legal_vetting_document_scanned: { category: "Legal Vetting Document", subCategoryName: "Legal Vetting Document Scanned" },

                udyam_certificate: { category: "Business Proof", subCategoryName: "Udyam Certificate" },
                gst_registration: { category: "Business Proof", subCategoryName: "GST Registration" },
                shop_registration: { category: "Business Proof", subCategoryName: "Shop Registration / Ghumasta" },

                gst_online_verification: { category: "Business Proof", subCategoryName: "GST Online Verification" },

                udyam_online_verification: { category: "Business Proof", subCategoryName: "Udyam Online verification" },

                rc_fitness_insurance: { category: "Business Proof", subCategoryName: "RC/Fitness/Insurance of Vehicle" },

                business_proof: { category: "Business Proof", subCategoryName: "Business Proof Scanned" },

                business_documents: { category: "Business Proof", subCategoryName: "Business Proof Documents" },

                kacha_pakka_bill: { category: "Income Document", subCategoryName: "Kacha Pakka Bill" },

                udyham_registration_certificate: { category: "Income Document", subCategoryName: "Udhyam Registration Certificate" },

                seller_kyc: { category: "KYC", subCategoryName: "Seller KYC" },

                online_verification_seller_kyc: { category: "KYC", subCategoryName: "Online Verification of Seller KYC" },

                online_verification_guarantor_kyc: { category: "KYC", subCategoryName: "Online Verification of Guarantor KYC" },

                seller_banking_details: { category: "KYC", subCategoryName: "Seller Banking Details" },

                ats_agreement_to_sell: { category: "Legal Documents", subCategoryName: "ATS (Agreement to Sell)" },

                rtr_sheet: { category: "Income Document", subCategoryName: "RTR Sheet" },
                marriage_certificate: { category: "Other Credit Document", subCategoryName: "Marriage certificate" },
            application_form: { category: "Application Form", subCategoryName: "Signed Application Form" },


                };

              }

              if(coappcount==2){

                categoryMapping = {

                  property_paper_photos: { category: "Legal Vetting Document", subCategoryName: "Property Documents" },

                  bank_statement_photo: { category: "Income Document", subCategoryName: "Bank Statement" },

                  salary_slip_photos: { category: "Income Document", subCategoryName: "Salary Slip" },

                  customer_photos: { category: "KYC", subCategoryName: "Co Applicant 2 Photo" },

                  other_docs: { category: "Affidavit", subCategoryName: "Other Affidavits" },

                  lo_selfie: { category: "Others", subCategoryName: "OSV" },

                  form_60_photos: { category: "Financial Document", subCategoryName: "Form 60" },

                  id_proof: { category: "KYC", subCategoryName: "Co-Applicant 2 KYC PAN Card" },

                  address_proof: { category: "KYC", subCategoryName: "Co-Applicant 2 Address Proof" },

                  // start of CR dms

                noc: { category: "Affidavit & Others", subCategoryName: "NOC ( No Objection Certificate )" },
                extra_work_agreement: { category: "Affidavit & Others", subCategoryName: "Extra Work Agreement" },
                loan_closure_proof: { category: "Affidavit & Others", subCategoryName: "Loan Closure Proof" },
                utility_bills: { category: "Technical Documents", subCategoryName: "Utility Bills" },
                miscellaneous_document: { category: "Technical Documents", subCategoryName: "Miscellaneous Dcouments" },
                itr_online_verification: { category: "Income Document", subCategoryName: "ITR Online Verification" },
                banking_analysis: { category: "Income Document", subCategoryName: "Banking Analysis" },                income_calculation_sheet: { category: "Income Document", subCategoryName: "Income Calculation Sheet" },
                income_document: { category: "Income Document", subCategoryName: "Income Document" },
                itr_computation_financials: { category: "Income Document", subCategoryName: "ITR - Computation & Financials" },

                bank_statement: { category: "Income Document", subCategoryName: "Bank Statement" },

                legal_documents_scanned: { category: "Legal Documents", subCategoryName: "Legal Documents Scanned" },

                saving_proof: { category: "Other Credit Document", subCategoryName: "Saving Proof" },
                relationship_proof: { category: "Other Credit Document", subCategoryName: "Relationship Proof" },
                commercial_bureau_report: { category: "Other Credit Document", subCategoryName: "Commerical Bureau Report" },
                legal_vetting_document_scanned: { category: "Legal Vetting Document", subCategoryName: "Legal Vetting Document Scanned" },

                udyam_certificate: { category: "Business Proof", subCategoryName: "Udyam Certificate" },
                gst_registration: { category: "Business Proof", subCategoryName: "GST Registration" },
                shop_registration: { category: "Business Proof", subCategoryName: "Shop Registration / Ghumasta" },

                gst_online_verification: { category: "Business Proof", subCategoryName: "GST Online Verification" },

                udyam_online_verification: { category: "Business Proof", subCategoryName: "Udyam Online verification" },

                rc_fitness_insurance: { category: "Business Proof", subCategoryName: "RC/Fitness/Insurance of Vehicle" },

                business_proof: { category: "Business Proof", subCategoryName: "Business Proof Scanned" },

                business_documents: { category: "Business Proof", subCategoryName: "Business Proof Documents" },

                kacha_pakka_bill: { category: "Income Document", subCategoryName: "Kacha Pakka Bill" },

                udyham_registration_certificate: { category: "Income Document", subCategoryName: "Udhyam Registration Certificate" },

                seller_kyc: { category: "KYC", subCategoryName: "Seller KYC" },

                online_verification_seller_kyc: { category: "KYC", subCategoryName: "Online Verification of Seller KYC" },

                online_verification_guarantor_kyc: { category: "KYC", subCategoryName: "Online Verification of Guarantor KYC" },

                seller_banking_details: { category: "KYC", subCategoryName: "Seller Banking Details" },

                ats_agreement_to_sell: { category: "Legal Documents", subCategoryName: "ATS (Agreement to Sell)" },

                rtr_sheet: { category: "Income Document", subCategoryName: "RTR Sheet" },
                marriage_certificate: { category: "Other Credit Document", subCategoryName: "Marriage certificate" },
            application_form: { category: "Application Form", subCategoryName: "Signed Application Form" },


                };

              }

              if(coappcount==3){

                categoryMapping = {

                  property_paper_photos: { category: "Legal Vetting Document", subCategoryName: "Property Documents" },

                  bank_statement_photo: { category: "Income Document", subCategoryName: "Bank Statement" },

                  salary_slip_photos: { category: "Income Document", subCategoryName: "Salary Slip" },

                  customer_photos: { category: "KYC", subCategoryName: "Co Applicant 3 Photo" },

                  other_docs: { category: "Affidavit", subCategoryName: "Other Affidavits" },

                  lo_selfie: { category: "Others", subCategoryName: "OSV" },

                  form_60_photos: { category: "Financial Document", subCategoryName: "Form 60" },

                  id_proof: { category: "KYC", subCategoryName: "Co-Applicant 3 KYC PAN Card" },

                  address_proof: { category: "KYC", subCategoryName: "Co-Applicant 3 Address Proof" },

                  // start of CR dms

                noc: { category: "Affidavit & Others", subCategoryName: "NOC ( No Objection Certificate )" },
                extra_work_agreement: { category: "Affidavit & Others", subCategoryName: "Extra Work Agreement" },
                loan_closure_proof: { category: "Affidavit & Others", subCategoryName: "Loan Closure Proof" },
                utility_bills: { category: "Technical Documents", subCategoryName: "Utility Bills" },
                miscellaneous_document: { category: "Technical Documents", subCategoryName: "Miscellaneous Dcouments" },
                itr_online_verification: { category: "Income Document", subCategoryName: "ITR Online Verification" },
                banking_analysis: { category: "Income Document", subCategoryName: "Banking Analysis" },                income_calculation_sheet: { category: "Income Document", subCategoryName: "Income Calculation Sheet" },
                income_document: { category: "Income Document", subCategoryName: "Income Document" },
                itr_computation_financials: { category: "Income Document", subCategoryName: "ITR - Computation & Financials" },

                bank_statement: { category: "Income Document", subCategoryName: "Bank Statement" },

                legal_documents_scanned: { category: "Legal Documents", subCategoryName: "Legal Documents Scanned" },

                saving_proof: { category: "Other Credit Document", subCategoryName: "Saving Proof" },
                relationship_proof: { category: "Other Credit Document", subCategoryName: "Relationship Proof" },
                commercial_bureau_report: { category: "Other Credit Document", subCategoryName: "Commerical Bureau Report" },
                legal_vetting_document_scanned: { category: "Legal Vetting Document", subCategoryName: "Legal Vetting Document Scanned" },

                udyam_certificate: { category: "Business Proof", subCategoryName: "Udyam Certificate" },
                gst_registration: { category: "Business Proof", subCategoryName: "GST Registration" },
                shop_registration: { category: "Business Proof", subCategoryName: "Shop Registration / Ghumasta" },

                gst_online_verification: { category: "Business Proof", subCategoryName: "GST Online Verification" },

                udyam_online_verification: { category: "Business Proof", subCategoryName: "Udyam Online verification" },

                rc_fitness_insurance: { category: "Business Proof", subCategoryName: "RC/Fitness/Insurance of Vehicle" },

                business_proof: { category: "Business Proof", subCategoryName: "Business Proof Scanned" },

                business_documents: { category: "Business Proof", subCategoryName: "Business Proof Documents" },

                kacha_pakka_bill: { category: "Income Document", subCategoryName: "Kacha Pakka Bill" },

                udyham_registration_certificate: { category: "Income Document", subCategoryName: "Udhyam Registration Certificate" },

                seller_kyc: { category: "KYC", subCategoryName: "Seller KYC" },

                online_verification_seller_kyc: { category: "KYC", subCategoryName: "Online Verification of Seller KYC" },

                online_verification_guarantor_kyc: { category: "KYC", subCategoryName: "Online Verification of Guarantor KYC" },

                seller_banking_details: { category: "KYC", subCategoryName: "Seller Banking Details" },

                ats_agreement_to_sell: { category: "Legal Documents", subCategoryName: "ATS (Agreement to Sell)" },

                rtr_sheet: { category: "Income Document", subCategoryName: "RTR Sheet" },
                marriage_certificate: { category: "Other Credit Document", subCategoryName: "Marriage certificate" },
            application_form: { category: "Application Form", subCategoryName: "Signed Application Form" },


                };

              }

              if(coappcount==4){

                categoryMapping = {

                  property_paper_photos: { category: "Legal Vetting Document", subCategoryName: "Property Documents" },

                  bank_statement_photo: { category: "Income Document", subCategoryName: "Bank Statement" },

                  salary_slip_photos: { category: "Income Document", subCategoryName: "Salary Slip" },

                  customer_photos: { category: "KYC", subCategoryName: "Co Applicant 4 Photo" },

                  other_docs: { category: "Affidavit", subCategoryName: "Other Affidavits" },

                  lo_selfie: { category: "Others", subCategoryName: "OSV" },

                  form_60_photos: { category: "Financial Document", subCategoryName: "Form 60" },

                  id_proof: { category: "KYC", subCategoryName: "Co-Applicant 4 KYC PAN Card" },

                  address_proof: { category: "KYC", subCategoryName: "Co-Applicant 4 Address Proof" },

                  // start of CR dms

                noc: { category: "Affidavit & Others", subCategoryName: "NOC ( No Objection Certificate )" },
                extra_work_agreement: { category: "Affidavit & Others", subCategoryName: "Extra Work Agreement" },
                loan_closure_proof: { category: "Affidavit & Others", subCategoryName: "Loan Closure Proof" },
                utility_bills: { category: "Technical Documents", subCategoryName: "Utility Bills" },
                miscellaneous_document: { category: "Technical Documents", subCategoryName: "Miscellaneous Dcouments" },
                itr_online_verification: { category: "Income Document", subCategoryName: "ITR Online Verification" },
                banking_analysis: { category: "Income Document", subCategoryName: "Banking Analysis" },                income_calculation_sheet: { category: "Income Document", subCategoryName: "Income Calculation Sheet" },
                income_document: { category: "Income Document", subCategoryName: "Income Document" },
                itr_computation_financials: { category: "Income Document", subCategoryName: "ITR - Computation & Financials" },

                bank_statement: { category: "Income Document", subCategoryName: "Bank Statement" },

                legal_documents_scanned: { category: "Legal Documents", subCategoryName: "Legal Documents Scanned" },

                saving_proof: { category: "Other Credit Document", subCategoryName: "Saving Proof" },
                relationship_proof: { category: "Other Credit Document", subCategoryName: "Relationship Proof" },
                commercial_bureau_report: { category: "Other Credit Document", subCategoryName: "Commerical Bureau Report" },
                legal_vetting_document_scanned: { category: "Legal Vetting Document", subCategoryName: "Legal Vetting Document Scanned" },

                udyam_certificate: { category: "Business Proof", subCategoryName: "Udyam Certificate" },
                gst_registration: { category: "Business Proof", subCategoryName: "GST Registration" },
                shop_registration: { category: "Business Proof", subCategoryName: "Shop Registration / Ghumasta" },

                gst_online_verification: { category: "Business Proof", subCategoryName: "GST Online Verification" },

                udyam_online_verification: { category: "Business Proof", subCategoryName: "Udyam Online verification" },

                rc_fitness_insurance: { category: "Business Proof", subCategoryName: "RC/Fitness/Insurance of Vehicle" },

                business_proof: { category: "Business Proof", subCategoryName: "Business Proof Scanned" },

                business_documents: { category: "Business Proof", subCategoryName: "Business Proof Documents" },

                kacha_pakka_bill: { category: "Income Document", subCategoryName: "Kacha Pakka Bill" },

                udyham_registration_certificate: { category: "Income Document", subCategoryName: "Udhyam Registration Certificate" },

                seller_kyc: { category: "KYC", subCategoryName: "Seller KYC" },

                online_verification_seller_kyc: { category: "KYC", subCategoryName: "Online Verification of Seller KYC" },

                online_verification_guarantor_kyc: { category: "KYC", subCategoryName: "Online Verification of Guarantor KYC" },

                seller_banking_details: { category: "KYC", subCategoryName: "Seller Banking Details" },

                ats_agreement_to_sell: { category: "Legal Documents", subCategoryName: "ATS (Agreement to Sell)" },

                rtr_sheet: { category: "Income Document", subCategoryName: "RTR Sheet" },
                marriage_certificate: { category: "Other Credit Document", subCategoryName: "Marriage certificate" },
            application_form: { category: "Application Form", subCategoryName: "Signed Application Form" },


                };

              }

              let mapping ='';

              if(doc.document_type=='EKYC'||doc.document_type=='Passport'||doc.document_type=='AADHAR'||doc.document_type=='PAN'||doc.document_type=='Driving license'||doc.document_type=='Voter ID'){

                // if(personalDetails.id_type==doc.document_type){

                //   mapping = categoryMapping['id_proof'];

                // }else if(personalDetails.selected_address_proof==doc.document_type){

                //   mapping = categoryMapping['address_proof'];

                // }

                if(personalDetails.id_type==doc.document_type){

                  mapping = categoryMapping['id_proof'];

                }else if(personalDetails.selected_address_proof==doc.document_type){

                  mapping = categoryMapping['address_proof'];

                }else if (personalDetails.id_type=='AADHAR' && doc.document_type=='EKYC'){

                  mapping = categoryMapping['id_proof'];

                }else if (personalDetails.selected_address_proof=='AADHAR' && doc.document_type=='EKYC'){

                  mapping = categoryMapping['address_proof'];

                }

    

              }else{   // conditioning here


                if(doc.document_type == 'other_docs') {   //** LATER */
                  mapping = categoryMapping[doc?.document_type_specific];
                }

                   else if(doc?.document_type == 'Application Form'){
              mapping = categoryMapping["application_form"]
            }


                else {

                mapping = categoryMapping[doc.document_type];

                }

                // mapping = categoryMapping[doc.document_type];


              }

              //const mapping = categoryMapping[doc.document_type_specific?doc.document_type_specific:doc.document_type];

              if (mapping) {    // check ** 1234

              let responseDocs =  await processDocumentUpload(doc, mapping.category, mapping.subCategoryName,mime_type??"image/jpeg",generateFullName(applicant?.first_name,applicant?.middle_name,applicant?.last_name,applicant?.is_ekyc_verified));

              } else {

                console.warn(`No category mapping found for document type ${doc.document_type}`);

              }

            }

            //coappcount++;

          }

        }

      

        let _dms_body = {

          "Token1": token_1,

          "PWALO_OPP_Id": lead?.salesforce_opp_id || lead.sfdc_submit_pwa.PWALO_OPP_Id,

          "Application_Id": lead.salesforce_application_id,

          "FinalDocument": false,

          "BureauFlag" : false

      

      }

    

        let dms_sfdc_submit_pwa = await this.dms_sfdc_submit_pwa_api(_dms_body, access_token,'Service Query');   // service query one

  

        for (let i = 0; i < allApplicants.length; i++) {

          await prisma.ApplicantDetail.update({

            where: {

              id: Number(allApplicants[i]?.id),

            },

            data: {

              is_locked: true,

              locked_at: new Date(),

            },

          });

        }

  

        console.log('dms_sfdc_submit_pwa', dms_sfdc_submit_pwa);

        console.log("dms_sfdc_submit_pwa", dms_sfdc_submit_pwa);

 

        let sfdc_status = "Complete";

        lead = await model.update({

          where: {

            id: Number(id),

          },

          data: {

            sfdc_status: sfdc_status,

            sfdc_service_query_upload_document_function:dms_sfdc_submit_pwa?.data,

            applicant_type: null,

            pushed_at:new Date(),     // pushed at added here

            // status:sfdc_status=='Complete'?'Login from iTrust':'Lead'

 

          },

        });

  

        lead = await model.findUnique({

          where: {

            id: Number(id),

          },

        });   

        res.send({status:'Success',lead:lead});

      

      } catch (error) {

        let lead = await model.findUnique({

          where: {

            id: Number(id),

          },

        });

        // Update lead

        lead = await model.update({

          where: {

            id: Number(id),

          },

          data: {

            sfdc_status: "SFDC called but not fully Completed",

            // sfdc_count: lead.sfdc_count + 1,

          },

        });

        console.error(error);     

        next(error); // Ensure error handling middleware is called

      }

    finally {

      console.log("Saleforce Service Query Document finally block run.");

      // First, find the lead

      let lead = await model.findUnique({

        where: {

        id: Number(id),

        NOT: {

          sfdc_status: 'Complete'

        }

        },

      });

  

      // Check if the lead was found

      if (lead && lead?.sfdc_service_query_upload_document_function?.Status == 'Success') {

        // Update lead only if it exists and the status is not "Complete"

        lead = await model.update({

        where: {

          id: Number(id),

          NOT: {

          sfdc_status: 'Complete'

          }

        },

        data: {

          sfdc_status: "Complete",

          sfdc_count: lead.sfdc_count + 1,

          applicant_type: null,

          // status:'Login from iTrust'

 

        },

        });

      } else {

        // Handle the case where the lead is not found or already complete

        console.log("Lead not found or already completed.");

      }

  

   

        }

      

      }

  

 

//DMS Integration 

async salesforceUploadDoc(req, res, next) {            // LATEST ***

  const { id } = req.params;

  try {

    // Fetch lead details

    let lead = await model.findUnique({ where: { id: Number(id) } });

    if (!lead) throw new Error("Salesforce push not completed");

    console.log("------------------Lead Data ------------------");

    console.log(lead);

    if(!lead.salesforce_application_id) {

      console.warn(`No Applicant ID found for this application`);

      res.send('No salesforce application ID')

      return;

    }


    // get environment type

    let environment_type = process.env.DMS_TYPE;

    if(!environment_type || !environment_type?.length){

    const path_data = await prisma.thirdPartyApiCollection.findFirst({
      where:{
       type:"DMS"
      }
    });

    environment_type = path_data?.vendor || "ITRUST-PROD"
  }



    // Fetch all applicants for the lead

    let allApplicants = await prisma.ApplicantDetail.findMany({
 
      where: { lead_id: Number(lead.id), is_deleted: false },
      orderBy:{
        is_primary:"desc"
      }
 
    });
 
 
    for(const app of allApplicants){
 
      const workIncome = await prisma.WorkIncomeDetail.findFirst({
        where:{
          applicant_id:Number(app?.id)
        },
        select:{
              salary_per_month:true,
              pention_amount:true,
              profession:true,
              monthly_income:true
            }
      });
 
      app.workIncomeDetails  = workIncome;
    }

    const firstIndex = allApplicants[0];

    const sortedApplicants = sortApplicants(allApplicants?.slice(1));

    allApplicants = [firstIndex,...sortedApplicants];

   if (!allApplicants.length) throw new Error("No applicant data found for this lead");

        function generateFullName(firstname, middlename, lastname,ekyc) {

          if(ekyc === true){
            firstname = decrypt(firstname || null);
            middlename = decrypt(middlename || null);
            lastname = decrypt(lastname || null);
          }

      // const fullName =

      //   middlename !== ""

      //     ? lastname !== ""

      //       ? `${firstname} ${middlename} ${lastname}`

      //       : `${firstname} ${middlename}`

      //     : lastname !== ""

      //     ? `${firstname} ${lastname}`

      //     : `${firstname} ${firstname}`;

      // return fullName;

  const nameParts = [];

  if (firstname) nameParts.push(firstname);
  if (middlename) nameParts.push(middlename);
  if (lastname) nameParts.push(lastname);

  return nameParts.join(' ').trim();

    }

    // Fetch the LO user data

    const user = await prisma.User.findUnique({ where: { id: lead.lo_id } });

    if (!user) throw new Error("No LO user data found for this lead");

    // Get Salesforce token and document data

    const { data: { access_token } } = await this.sfdc_supportbox_token();

    // salesforce login api

    const sfdc_login = await this.sfdc_login_api(

      {

        empId: user?.employee_code, // "ISFC12959",

        branch: user?.branch, // "Gurugram-1"

      },

      access_token

    );

    const token_1 = sfdc_login.data.Token1;

    const token_2 = sfdc_login.data.Token2;

    if (!token_1) throw Error("No Token 1 found");

    if (!token_2) throw Error("No Token 2 found");

    const jsonData = await this.sfdc_dms_get_doc_api(lead.sfdc_submit_pwa, access_token);

  

    function shortenFileName(fileName, maxLength) {

      // Split the file name into name and extension

      const dotIndex = fileName.lastIndexOf('.');

      const baseName = dotIndex !== -1 ? fileName.substring(0, dotIndex) : fileName;

      const extension = dotIndex !== -1 ? fileName.substring(dotIndex) : '';

      // Check if the file name needs to be shortened

      if (baseName.length + extension.length > maxLength) {

          const truncatedBaseName = baseName.substring(0, maxLength - extension.length);

          return truncatedBaseName + extension;

      }

      return fileName;

   }

 

   console.log("IMPLEMENTED")

        // Helper function to process document uploads   ** mail changes



//    const sanitizeDate = (date) => {
//   const d = new Date(date);

//   const day = String(d.getDate()).padStart(2, "0");
//   const month = String(d.getMonth() + 1).padStart(2, "0"); // months are 0-based
//   const year = String(d.getFullYear()).slice(-2); // last 2 digits

//   return `${day}${month}${year}`;
// };


const sanitizeDate = (date) => {
  const d = new Date(date);

  const day = String(d.getDate()).padStart(2, "0");
  const month = String(d.getMonth() + 1).padStart(2, "0"); // months are 0-based
  const year = String(d.getFullYear()).slice(-2); // last 2 digits

  const hours = String(d.getHours()).padStart(2, "0");
  const minutes = String(d.getMinutes()).padStart(2, "0");
  const seconds = String(d.getSeconds()).padStart(2, "0");

  return `${day}${month}${year}${hours}${minutes}${seconds}`;
};


    const processDocumentUploadAccountAgregrator = async (doc, category, subCategoryName,name,app) => {  // aggr doc normal

      const kycCategory = jsonData.data.categories.find(c => c.name === category);

      const subCategory = kycCategory?.subCategories.find(sub => sub.name.trim() === subCategoryName.trim());

      if (!subCategory) {

        console.warn(`Subcategory ${subCategoryName} not found in category ${category}`);

        return;

      }

      const { awsFolderPath: folderPath } = subCategory;


      console.log(":app",app)
      console.log("NAME HERE",name)
      name = name.split(' ')?.[0] || ""

      /*account_aggregator_file_paths[

                    "analytics_excel_response"

                  ]["fetch_url"]

                  account_aggregator_file_paths[

                  "acc_agg_excel_response"

                ]["fetch_url"]

                account_aggregator_file_paths[

                  "acc_agg_pdf_response"

                ]["fetch_url"]

    

                */

      if(doc.account_aggregator_file_paths["acc_agg_pdf_response"]["fetch_url"]) {

        const documentBody = await this.getImageAsBase64(doc.account_aggregator_file_paths[

          "acc_agg_pdf_response"

        ]["fetch_url"],environment_type);

        const buffer = Buffer.from(documentBody, "base64");

        let fileName=doc.account_aggregator_file_paths[

          "acc_agg_pdf_response"

        ]["fetch_url"].split('/').pop();

        fileName=shortenFileName(fileName,50);

        // const uniqueFilename = `${folderPath}/${fileName}`;

        // fileName = `${lead?.salesforce_application_id}-${name}-${fileName}-${sanitizeDate(new Date())}.pdf`

        const uniqueFilename =  `${folderPath}/${lead?.salesforce_application_id}${name}Statement${new Date().toISOString().replace(/[-:.]/g, "") 
  .replace("Z", "")}.pdf`

        // let uniqueFilename = `${folderPath}/${doc.account_aggregator_file_paths[

        //   "acc_agg_pdf_response"

        // ]["fetch_url"].split('/').pop()}`;

        //uniqueFilename=shortenFileName(uniqueFilename,50);

        const params = {

          Bucket: process.env.DMS_S3_BUCKET,

          Key: uniqueFilename,

          Body: buffer,

          ContentType: "application/pdf"   // change to pdf

        };

        // Upload file to S3

        await s3ClientDMS.send(new PutObjectCommand(params));

        // Link document in Salesforce

        await this.sfdc_dms_link_api([{

          Name:`${lead?.salesforce_application_id}${name}Statement${new Date().toISOString().replace(/[-:.]/g, "") 
  .replace("Z", "")}.pdf`,

          NEILON__Bucket_Name__C: process.env.DMS_S3_BUCKET,

          NEILON__Amazon_File_Key__C: uniqueFilename,

          NEILON__Size__C: buffer.length

        }], access_token);

      }       

     

      if(doc.account_aggregator_file_paths["analytics_excel_response"]["fetch_url"]) {   // need change here **

        const documentBody = await this.getImageAsBase64(doc.account_aggregator_file_paths[

          "analytics_excel_response"

        ]["fetch_url"],environment_type);

        const buffer = Buffer.from(documentBody, "base64");

        let fileName=doc.account_aggregator_file_paths[

          "analytics_excel_response"

        ]["fetch_url"].split('/').pop();

        fileName=shortenFileName(fileName,50);

        // const uniqueFilename = `${folderPath}/${fileName}`;

        const uniqueFilename = `Opportunities/${lead?.salesforce_application_id}/Income Document/Banking Analysis/${lead?.salesforce_application_id}${name}Analytics${new Date().toISOString().replace(/[-:.]/g, "") 
  .replace("Z", "")}.xlsx`
        


        const params = {

          Bucket: process.env.DMS_S3_BUCKET,

          Key: uniqueFilename,

          Body: buffer,

          ContentType: "application/octet-stream"   // change to excel

        };

        // Upload file to S3

        await s3ClientDMS.send(new PutObjectCommand(params));

        // Link document in Salesforce

        await this.sfdc_dms_link_api([{

          Name:`${lead?.salesforce_application_id}${name}Analytics${new Date().toISOString().replace(/[-:.]/g, "") 
  .replace("Z", "")}.xlsx`,

          NEILON__Bucket_Name__C: process.env.DMS_S3_BUCKET,

          NEILON__Amazon_File_Key__C: uniqueFilename,

          NEILON__Size__C: buffer.length

        }], access_token);

      }

      if(doc.account_aggregator_file_paths["acc_agg_excel_response"]["fetch_url"]) {

        const documentBody = await this.getImageAsBase64(doc.account_aggregator_file_paths[

          "acc_agg_excel_response"

        ]["fetch_url"],environment_type);

        const buffer = Buffer.from(documentBody, "base64");

        let fileName=doc.account_aggregator_file_paths[

          "acc_agg_excel_response"

        ]["fetch_url"].split('/').pop();

        fileName=shortenFileName(fileName,50);

        // const uniqueFilename = `${folderPath}/${fileName}`;

                const uniqueFilename = `${folderPath}/${lead?.salesforce_application_id}${name}Statement${new Date().toISOString().replace(/[-:.]/g, "") 
  .replace("Z", "")}.xlsx`

      

        const params = {

          Bucket: process.env.DMS_S3_BUCKET,

          Key: uniqueFilename,

          Body: buffer,

          ContentType: "application/octet-stream"   // change to excel

        };

        // Upload file to S3

        await s3ClientDMS.send(new PutObjectCommand(params));

        // Link document in Salesforce

        await this.sfdc_dms_link_api([{

          Name: `${lead?.salesforce_application_id}${name}Statement${new Date().toISOString().replace(/[-:.]/g, "") 
  .replace("Z", "")}.xlsx`,

          NEILON__Bucket_Name__C: process.env.DMS_S3_BUCKET,

          NEILON__Amazon_File_Key__C: uniqueFilename,

          NEILON__Size__C: buffer.length

        }], access_token);

      }

     

     

    };


    const processAllApiDocs = async(category, subCategoryName,mime_type,name,applicant) => {

      try{
      const kycCategory = jsonData.data.categories.find(c => c.name === category);

      const subCategory = kycCategory?.subCategories.find(sub => sub.name.trim() === subCategoryName.trim());

      if (!subCategory) {

        console.warn(`Subcategory ${subCategoryName} not found in category ${category}`);

        return;

      }

      const { awsFolderPath: folderPath } = subCategory;

      const bre_response = applicant?.bre_101_response;

      if(bre_response && bre_response?.body?.Online_verification){
        const documentBody = bre_response?.body?.Online_verification
        const buffer = Buffer.from(documentBody, "base64");


         let fileName= `${lead?.salesforce_application_id}_${name}_Online_verification.html`     // updating here ** 

        // fileName=shortenFileName(fileName,50);

        const uniqueFilename = `${folderPath}/${fileName}`

        const params = {

          Bucket: process.env.DMS_S3_BUCKET,

          Key: uniqueFilename,

          Body: buffer,

          ContentType: "application/octet-stream"   // change to excel

        };

        // Upload file to S3

        await s3ClientDMS.send(new PutObjectCommand(params));

        // Link document in Salesforce

        await this.sfdc_dms_link_api([{

          Name: fileName,

          NEILON__Bucket_Name__C: process.env.DMS_S3_BUCKET,

          NEILON__Amazon_File_Key__C: uniqueFilename,

          NEILON__Size__C: buffer.length

        }], access_token);

      }

    }

    catch(err){

      console.warn("ERROR PUSHING BRE API's HTML TO S3");


    }

      }
    


    const processDocumentBRE = async(category, subCategoryName,mime_type) => {  //** new func */

      const kycCategory = jsonData.data.categories.find(c => c.name === category);

      const subCategory = kycCategory?.subCategories.find(sub => sub.name.trim() === subCategoryName.trim());

      if (!subCategory) {

        console.warn(`Subcategory ${subCategoryName} not found in category ${category}`);

        return;

      }

      const { awsFolderPath: folderPath } = subCategory;


      if(lead.bre_201_response.body.RuleSummary) {

        const documentBody = lead.bre_201_response?.body?.RuleSummary

        const buffer = Buffer.from(documentBody, "base64");

        let fileName= 'Login Summary.html'

        // fileName=shortenFileName(fileName,50);

        const uniqueFilename = `${folderPath}/${fileName}`

        const params = {

          Bucket: process.env.DMS_S3_BUCKET,

          Key: uniqueFilename,

          Body: buffer,

          ContentType: "application/octet-stream"   // change to excel

        };

        // Upload file to S3

        await s3ClientDMS.send(new PutObjectCommand(params));

        // Link document in Salesforce

        await this.sfdc_dms_link_api([{

          Name: fileName,

          NEILON__Bucket_Name__C: process.env.DMS_S3_BUCKET,

          NEILON__Amazon_File_Key__C: uniqueFilename,

          NEILON__Size__C: buffer.length

        }], access_token);

      }

    }

 
    const processDocumentUpload = async (doc, category, subCategoryName,mime_type,name) => {     // TO CHANGE * ** process main

 

      try{
 

      const kycCategory = jsonData.data.categories.find(c => c.name === category);

      const subCategory = kycCategory?.subCategories.find(sub => sub.name.trim() === subCategoryName.trim());

      if (!subCategory) {

        console.warn(`Subcategory ${subCategoryName} not found in category ${category}`);

        return;

      }

      const { awsFolderPath: folderPath } = subCategory;

      const documentBody = await this.getImageAsBase64(doc.document_fetch_url,environment_type);

      const buffer = Buffer.from(documentBody, "base64");

      let fileName=doc.document_fetch_url.split('/').pop();

      fileName=shortenFileName(fileName,50);

      if(category == "Application Form"){
	mime_type = 'application/pdf'

        fileName = `${lead?.salesforce_application_id}_${name || ""}_Application_Form`     // updating here ** 

      };


      // for bank statement photo change name **

      if(doc?.document_type == 'bank_statement_photo'){
        fileName = `${name}-${fileName}-${sanitizeDate(new Date())}`
      }

      const uniqueFilename = `${folderPath}/${fileName}`;

      const params = {

        Bucket: process.env.DMS_S3_BUCKET,

        Key: uniqueFilename,

        Body: buffer,

        ContentType: mime_type

      };

      // Upload file to S3

      await s3ClientDMS.send(new PutObjectCommand(params));

      // Link document in Salesforce

      await this.sfdc_dms_link_api([{

        Name: doc.document_fetch_url.split('/').pop(),

        NEILON__Bucket_Name__C: process.env.DMS_S3_BUCKET,

        NEILON__Amazon_File_Key__C: uniqueFilename,

        NEILON__Size__C: buffer.length

      }], access_token);

      // Mark document as pushed in the database

      await prisma.UploadDocument.update({

        where: { id: doc.id },

        data: { is_sfdc_pushed: true }

      });

    }
    catch(error) {

      console.warn("ERROR IN DOC",error);

      throw new Error("FAILED")
    }

    };   //ending **

    /////////
 
 const processDocumentCibil = async(doc, category, subCategoryName,mime_type,name) => {    // cibil func
     
      const kycCategory = jsonData.data.categories.find(c => c.name === category);
 
      const subCategory = kycCategory?.subCategories.find(sub => sub.name.trim() === subCategoryName.trim());
 
      if (!subCategory) {
 
        console.warn(`Subcategory ${subCategoryName} not found in category ${category}`);
 
        return;
 
      }
 
      const { awsFolderPath: folderPath } = subCategory;
 
      // const folderPath = `Opportunities/${lead.salesforce_application_id}/CIBIL Report`
 
 
      if(doc) {
 
      // const documentBody = await this.getImageAsBase64(doc);  ** dora
 
      const match = doc.match(/<a:FileContent>(.*?)<\/a:FileContent>/s);
 
if (!match) return;
 
const base64Content = match[1].trim();
 
 
        // const documentBody = Buffer.from(doc_str)
 
 
const buffer = Buffer.from(base64Content, "base64");
 
let contentType = "application/octet-stream";
 
const preview = buffer.toString("utf8", 0, 100);
 
if (preview.startsWith("<?xml")) {
  contentType = "application/xml";
} else if (preview.toLowerCase().includes("<html")) {
  contentType = "text/html";
}
 
    let fileName =  `${lead?.salesforce_application_id} = ${name} = CIBIL.html`//`cibil-report-${uuidV4()}.html`;       // ** name change required
        fileName=shortenFileName(fileName,50);
 
        const uniqueFilename = `${folderPath}/${fileName}`;
 
        const params = {
 
          Bucket: process.env.DMS_S3_BUCKET,
 
          Key: uniqueFilename,
 
          Body: buffer,
 
          ContentType: contentType
 
        };
 
        // Upload file to S3
 
        await s3ClientDMS.send(new PutObjectCommand(params));
 
        // Link document in Salesforce
 
        await this.sfdc_dms_link_api([{
 
          Name: fileName,
 
          NEILON__Bucket_Name__C: process.env.DMS_S3_BUCKET,
 
          NEILON__Amazon_File_Key__C: uniqueFilename,
 
          NEILON__Size__C: buffer.length
 
        }], access_token);
 
      }
 
    }
 
 
 
////////////////////////
 
    const processDocumentCibil_OOS = async(doc, category, subCategoryName,mime_type,name) => {    // cibil func
      
      const kycCategory = jsonData.data.categories.find(c => c.name === category);

      const subCategory = kycCategory?.subCategories.find(sub => sub.name.trim() === subCategoryName.trim());

      if (!subCategory) {

        console.warn(`Subcategory ${subCategoryName} not found in category ${category}`);

        return;

      }

      const { awsFolderPath: folderPath } = subCategory;

      // const folderPath = `Opportunities/${lead.salesforce_application_id}/CIBIL Report`


      if(doc) {

      // const documentBody = await this.getImageAsBase64(doc);  ** dora

        const doc_str = `${doc}`

        // const documentBody = Buffer.from(doc_str)


        const buffer = Buffer.from(doc_str);


    let fileName =  `${lead?.salesforce_application_id} = ${name} = CIBIL.html`//`cibil-report-${uuidV4()}.html`;       // ** name change required
        fileName=shortenFileName(fileName,50);

        const uniqueFilename = `${folderPath}/${fileName}`;

        const params = {

          Bucket: process.env.DMS_S3_BUCKET,

          Key: uniqueFilename,

          Body: buffer,

          ContentType: mime_type || "application/octet-stream"   // change to excel

        };

        // Upload file to S3

        await s3ClientDMS.send(new PutObjectCommand(params));

        // Link document in Salesforce

        await this.sfdc_dms_link_api([{

          Name: fileName,

          NEILON__Bucket_Name__C: process.env.DMS_S3_BUCKET,

          NEILON__Amazon_File_Key__C: uniqueFilename,

          NEILON__Size__C: buffer.length

        }], access_token);

      }

    }


    const processHighmark = async (doc, category, subCategoryName,mime_type,name) => {  //highmark **
      const kycCategory = jsonData.data.categories.find(c => c.name === category);

      const subCategory = kycCategory?.subCategories.find(sub => sub.name.trim() === subCategoryName.trim());

      if (!subCategory) {

        console.warn(`Subcategory ${subCategoryName} not found in category ${category}`);

        return;

      }

      const { awsFolderPath: folderPath } = subCategory;

      // const folderPath = `Opportunities/${lead.salesforce_application_id}/CIBIL Report`


      if(doc) {

        // const documentBody = await this.getImageAsBase64(doc);

        // const buffer = Buffer.from(documentBody, "base64");

        let doc_str = `${doc}`.trim()

       if (doc_str.charCodeAt(0) === 0xFEFF) {
    doc_str = doc_str.slice(1);
}

doc_str = doc_str.split('<CONTENT>')[1].split('</CONTENT>')[0] || ''
        // const documentBody = Buffer.from(doc_str)

        if (doc_str.startsWith('<![CDATA[')) {
    doc_str = doc_str.slice(9);
}
if (doc_str.endsWith(']]>')) {
    doc_str = doc_str.slice(0, -3);
}


        const buffer = Buffer.from(doc_str);
        let fileName = `${lead?.salesforce_application_id} = ${name} = CRIF.html`; 
        fileName=shortenFileName(fileName,50);

        const uniqueFilename = `${folderPath}/${fileName}`;

        const params = {

          Bucket: process.env.DMS_S3_BUCKET,

          Key: uniqueFilename,

          Body: buffer,

          ContentType: mime_type || "text/html" //"application/octet-stream"   // change to excel

        };

        // Upload file to S3

        await s3ClientDMS.send(new PutObjectCommand(params));

        // Link document in Salesforce

        await this.sfdc_dms_link_api([{

          Name: fileName,

          NEILON__Bucket_Name__C: process.env.DMS_S3_BUCKET,

          NEILON__Amazon_File_Key__C: uniqueFilename,

          NEILON__Size__C: buffer.length

        }], access_token);

      }
    }



    // process Bre doc from lead ** 
    
    if(lead?.bre_201_response?.body?.RuleSummary?.length) {

      processDocumentBRE('Other Credit Document','Login Summary','image/jpeg')
    }

    // Process documents for each applicant

    let coappcount=0;

    for (const applicant of allApplicants) {

      if (applicant.applicant_type === "Primary Applicant") {       

        const uploadDocuments = await prisma.UploadDocument.findMany({

          where: { applicant_id: applicant.id, active: true, is_sfdc_pushed: false }

        });

        const personalDetails = await prisma.PersonalDetail.findUnique({

          where: { applicant_id: applicant.id }

        });


        // All docs HTML push change 09-06

        if(applicant?.bre_101_response && applicant?.bre_101_response?.body?.Online_verification){
          const api_upload = await processAllApiDocs("Online Verification","Verification File","application/octet-stream",generateFullName(applicant?.first_name,applicant?.middle_name,applicant?.last_name,applicant?.is_ekyc_verified),applicant);
        }

        // call cibil doc upload function ** if available

        if(personalDetails?.cibil_doc_requestXml) {
          processDocumentCibil(personalDetails?.cibil_doc_requestXml,'Bureau Report','CIBIL Report','application/octet-stream',generateFullName(applicant?.first_name,applicant?.middle_name,applicant?.last_name,applicant?.is_ekyc_verified))
        }

         if(personalDetails?.cibil_doc_responseXml) {
          processDocumentCibil(personalDetails?.cibil_doc_responseXml,'Bureau Report','CIBIL Report','application/octet-stream',generateFullName(applicant?.first_name,applicant?.middle_name,applicant?.last_name,applicant?.is_ekyc_verified))
        }


        // call highmark upload function **

       if(personalDetails?.crif_requestXml) {
          processHighmark(personalDetails?.crif_requestXml,'Bureau Report','Highmark Report','application/octet-stream',generateFullName(applicant?.first_name,applicant?.middle_name,applicant?.last_name,applicant?.is_ekyc_verified))
        }

        if(personalDetails?.crif_responseXml) {
          processHighmark(personalDetails?.crif_responseXml,'Bureau Report','Highmark Report','application/octet-stream',generateFullName(applicant?.first_name,applicant?.middle_name,applicant?.last_name,applicant?.is_ekyc_verified))

        }

        if(personalDetails?.bre99_bureau_type == 'HIGHMARK-S') {
          processHighmark(personalDetails?.crif_pre_contentXml,'Bureau Report','Highmark Soft Pull','application/octet-stream',generateFullName(applicant?.first_name,applicant?.middle_name,applicant?.last_name,applicant?.is_ekyc_verified))
        }

        let banking_detail = await prisma.BankingDetails.findMany({

          where: {

            applicant_id: applicant.id,

          },

        });

        for (const work of banking_detail) {

          if(work.account_aggregator_file_paths){

            const categoryMapping = {

              property_paper_photos: { category: "Legal Vetting Document", subCategoryName: "Property Documents" },

              bank_statement_photo: { category: "Income Document", subCategoryName: "Bank Statement" },             

            };

            const mapping = categoryMapping['bank_statement_photo'];

            if (mapping) {

              await processDocumentUploadAccountAgregrator(work, mapping.category, mapping.subCategoryName,generateFullName(applicant?.first_name,applicant?.middle_name,applicant?.last_name,applicant?.is_ekyc_verified),applicant);

            } else {

              console.warn(`No category mapping found for document type ${doc.document_type}`);

            }

          }

        }


        console.log("DOC",uploadDocuments)

        for (const doc of uploadDocuments) {

          const categoryMapping = {

            property_paper_photos: { category: "Legal Vetting Document", subCategoryName: "Property Documents" },

            bank_statement_photo: { category: "Income Document", subCategoryName: "Bank Statement" },

            salary_slip_photos: { category: "Income Document", subCategoryName: "Salary Slip" },

            customer_photos: { category: "KYC", subCategoryName: "Main Applicant Photo" },

            other_docs: { category: "Affidavit & Others", subCategoryName: "Other Affidavits" },

            lo_selfie: { category: "Others", subCategoryName: "OSV" },

            form_60_photos: { category: "Financial Document", subCategoryName: "Form 60" },

            id_proof: { category: "KYC", subCategoryName: "Main Applicant KYC PAN Card" },

            address_proof: { category: "KYC", subCategoryName: "Main Applicant Address Proof" },

            // start of CR dms

            noc: { category: "Affidavit & Others", subCategoryName: "NOC ( No Objection Certificate )" },
            extra_work_agreement: { category: "Affidavit & Others", subCategoryName: "Extra Work Agreement" },
            loan_closure_proof: { category: "Affidavit & Others", subCategoryName: "Loan Closure Proof" },
            utility_bills: { category: "Technical Documents", subCategoryName: "Utility Bills" },
            miscellaneous_document: { category: "Technical Documents", subCategoryName: "Miscellaneous Dcouments" },
            itr_online_verification: { category: "Income Document", subCategoryName: "ITR Online Verification" },
            banking_analysis: { category: "Income Document", subCategoryName: "Banking Analysis" },                income_calculation_sheet: { category: "Income Document", subCategoryName: "Income Calculation Sheet" },
            income_document: { category: "Income Document", subCategoryName: "Income Document" },
            itr_computation_financials: { category: "Income Document", subCategoryName: "ITR - Computation & Financials" },

            bank_statement: { category: "Income Document", subCategoryName: "Bank Statement" },

            legal_documents_scanned: { category: "Legal Documents", subCategoryName: "Legal Documents Scanned" },

            saving_proof: { category: "Other Credit Document", subCategoryName: "Saving Proof" },
            relationship_proof: { category: "Other Credit Document", subCategoryName: "Relationship Proof" },
            commercial_bureau_report: { category: "Other Credit Document", subCategoryName: "Commerical Bureau Report" },
            legal_vetting_document_scanned: { category: "Legal Vetting Document", subCategoryName: "Legal Vetting Document Scanned" },

            udyam_certificate: { category: "Business Proof", subCategoryName: "Udyam Certificate" },
            gst_registration: { category: "Business Proof", subCategoryName: "GST Registration" },
            shop_registration: { category: "Business Proof", subCategoryName: "Shop Registration / Ghumasta" },

            gst_online_verification: { category: "Business Proof", subCategoryName: "GST Online Verification" },

            udyam_online_verification: { category: "Business Proof", subCategoryName: "Udyam Online verification" },

            rc_fitness_insurance: { category: "Business Proof", subCategoryName: "RC/Fitness/Insurance of Vehicle" },

            business_proof: { category: "Business Proof", subCategoryName: "Business Proof Scanned" },

            business_documents: { category: "Business Proof", subCategoryName: "Business Proof Documents" },

            kacha_pakka_bill: { category: "Income Document", subCategoryName: "Kacha Pakka Bill" },

            udyham_registration_certificate: { category: "Income Document", subCategoryName: "Udhyam Registration Certificate" },

            seller_kyc: { category: "KYC", subCategoryName: "Seller KYC" },

            online_verification_seller_kyc: { category: "KYC", subCategoryName: "Online Verification of Seller KYC" },

            online_verification_guarantor_kyc: { category: "KYC", subCategoryName: "Online Verification of Guarantor KYC" },

            seller_banking_details: { category: "KYC", subCategoryName: "Seller Banking Details" },

            ats_agreement_to_sell: { category: "Legal Documents", subCategoryName: "ATS (Agreement to Sell)" },

            rtr_sheet: { category: "Income Document", subCategoryName: "RTR Sheet" },
            marriage_certificate: { category: "Other Credit Document", subCategoryName: "Marriage certificate" },
            application_form: { category: "Application Form", subCategoryName: "Signed Application Form" }


          };

 

          let mime_type = doc?.document_meta?.mimetype; // CHANGE FOR DYNAMIC UPDATE OF MEME TYPE IN AWS

 

          console.log("DOC TYPE HERE",mime_type)

 

          let mapping ='';

          if(doc.document_type=='EKYC'||doc.document_type=='Passport'||doc.document_type=='AADHAR'||doc.document_type=='PAN'||doc.document_type=='Driving license'||doc.document_type=='Voter ID'){

            // if(personalDetails.id_type==doc.document_type){

            //   mapping = categoryMapping['id_proof'];

            // }else if(personalDetails.selected_address_proof==doc.document_type){

            //   mapping = categoryMapping['address_proof'];

            // }

            if(personalDetails.id_type==doc.document_type){

              mapping = categoryMapping['id_proof'];

            }else if(personalDetails.selected_address_proof==doc.document_type){

              mapping = categoryMapping['address_proof'];

            }else if (personalDetails.id_type=='AADHAR' && doc.document_type=='EKYC'){

              mapping = categoryMapping['id_proof'];

            }else if (personalDetails.selected_address_proof=='AADHAR' && doc.document_type=='EKYC'){

              mapping = categoryMapping['address_proof'];

            }


          }else{

            if(doc.document_type == 'other_docs') {   //** LATER */
              mapping = categoryMapping[doc?.document_type_specific];
            }

            else if(doc?.document_type == 'Application Form'){
              mapping = categoryMapping["application_form"]
            }

            else {

            mapping = categoryMapping[doc.document_type];

            }

          }

          if (mapping) {

 

            console.log("MAPPING FOUND")

            await processDocumentUpload(doc, mapping.category, mapping.subCategoryName,mime_type??'image/jpeg',generateFullName(applicant?.first_name,applicant?.middle_name,applicant?.last_name,applicant?.is_ekyc_verified));

          } else {

            console.log("ERROR IN MAPPING")

            console.warn(`No category mapping found for document type ${doc.document_type}`);

          }

 

        }

      }else if (applicant.applicant_type === "Co Applicant") {

        coappcount++;

        const uploadDocuments = await prisma.UploadDocument.findMany({

          where: { applicant_id: applicant.id, active: true, is_sfdc_pushed: false }

        });

        const personalDetails = await prisma.PersonalDetail.findUnique({

          where: { applicant_id: applicant.id }

        });

        let banking_detail = await prisma.BankingDetails.findMany({

          where: {

            applicant_id: applicant.id,

          },

        });

         // call cibil doc upload function ** if available     ** 24/04

        if(personalDetails?.cibil_doc_requestXml) {
          processDocumentCibil(personalDetails?.cibil_doc_requestXml,'Bureau Report','CIBIL Report','application/octet-stream',generateFullName(applicant?.first_name,applicant?.middle_name,applicant?.last_name))
        }

        if(personalDetails?.cibil_doc_responseXml) {
          processDocumentCibil(personalDetails?.cibil_doc_responseXml,'Bureau Report','CIBIL Report','application/octet-stream',generateFullName(applicant?.first_name,applicant?.middle_name,applicant?.last_name))
        }


        // call highmark upload function **

        if(personalDetails?.crif_requestXml) {
          processHighmark(personalDetails?.crif_requestXml,'Bureau Report','Highmark Report','application/octet-stream',generateFullName(applicant?.first_name,applicant?.middle_name,applicant?.last_name))
        }

        if(personalDetails?.crif_responseXml) {
          processHighmark(personalDetails?.crif_responseXml,'Bureau Report','Highmark Report','application/octet-stream',generateFullName(applicant?.first_name,applicant?.middle_name,applicant?.last_name))

        }

        if(personalDetails?.bre99_bureau_type == 'HIGHMARK-S') {
          processHighmark(personalDetails?.crif_pre_contentXml,'Bureau Report','Highmark Soft Pull','application/octet-stream',generateFullName(applicant?.first_name,applicant?.middle_name,applicant?.last_name))
        }

        // add Online verification Bre_101 here

             // All docs HTML push change 09-06

        if(applicant?.bre_101_response && applicant?.bre_101_response?.body?.Online_verification){
          const api_upload_coapp = await processAllApiDocs("Online Verification","Verification File","application/octet-stream",generateFullName(applicant?.first_name,applicant?.middle_name,applicant?.last_name,applicant?.is_ekyc_verified),applicant);
        }

        for (const work of banking_detail) {

          if(work.account_aggregator_file_paths){

            const categoryMapping = {

              property_paper_photos: { category: "Legal Vetting Document", subCategoryName: "Property Documents" },

              bank_statement_photo: { category: "Income Document", subCategoryName: "Bank Statement" },             

            };

            const mapping = categoryMapping['bank_statement_photo'];

            if (mapping) {

              await processDocumentUploadAccountAgregrator(work, mapping.category, mapping.subCategoryName,applicant?.first_name);

            } else {

              console.warn(`No category mapping found for document type ${doc.document_type}`);

            }

          }

        }

        for (const doc of uploadDocuments) {

          let categoryMapping = {

            property_paper_photos: { category: "Legal Vetting Document", subCategoryName: "Property Documents" },

            bank_statement_photo: { category: "Income Document", subCategoryName: "Bank Statement" },

            salary_slip_photos: { category: "Income Document", subCategoryName: "Salary Slip" },

            customer_photos: { category: "KYC", subCategoryName: "Co Applicant 1 Photo" },

            other_docs: { category: "Affidavit", subCategoryName: "Other Affidavits" },

            lo_selfie: { category: "Others", subCategoryName: "OSV" },

            form_60_photos: { category: "Financial Document", subCategoryName: "Form 60" },

            id_proof: { category: "KYC", subCategoryName: "Co-Applicant 1 KYC PAN Card" },

            address_proof: { category: "KYC", subCategoryName: "Co-Applicant 1 Address Proof" },
            // start of CR dms

            noc: { category: "Affidavit & Others", subCategoryName: "NOC ( No Objection Certificate )" },
            extra_work_agreement: { category: "Affidavit & Others", subCategoryName: "Extra Work Agreement" },
            loan_closure_proof: { category: "Affidavit & Others", subCategoryName: "Loan Closure Proof" },
            utility_bills: { category: "Technical Documents", subCategoryName: "Utility Bills" },
            miscellaneous_document: { category: "Technical Documents", subCategoryName: "Miscellaneous Dcouments" },
            itr_online_verification: { category: "Income Document", subCategoryName: "ITR Online Verification" },
            banking_analysis: { category: "Income Document", subCategoryName: "Banking Analysis" },                income_calculation_sheet: { category: "Income Document", subCategoryName: "Income Calculation Sheet" },
            income_document: { category: "Income Document", subCategoryName: "Income Document" },
            itr_computation_financials: { category: "Income Document", subCategoryName: "ITR - Computation & Financials" },

            bank_statement: { category: "Income Document", subCategoryName: "Bank Statement" },

            legal_documents_scanned: { category: "Legal Documents", subCategoryName: "Legal Documents Scanned" },

            saving_proof: { category: "Other Credit Document", subCategoryName: "Saving Proof" },
            relationship_proof: { category: "Other Credit Document", subCategoryName: "Relationship Proof" },
            commercial_bureau_report: { category: "Other Credit Document", subCategoryName: "Commerical Bureau Report" },
            legal_vetting_document_scanned: { category: "Legal Vetting Document", subCategoryName: "Legal Vetting Document Scanned" },

            udyam_certificate: { category: "Business Proof", subCategoryName: "Udyam Certificate" },
            gst_registration: { category: "Business Proof", subCategoryName: "GST Registration" },
            shop_registration: { category: "Business Proof", subCategoryName: "Shop Registration / Ghumasta" },

            gst_online_verification: { category: "Business Proof", subCategoryName: "GST Online Verification" },

            udyam_online_verification: { category: "Business Proof", subCategoryName: "Udyam Online verification" },

            rc_fitness_insurance: { category: "Business Proof", subCategoryName: "RC/Fitness/Insurance of Vehicle" },

            business_proof: { category: "Business Proof", subCategoryName: "Business Proof Scanned" },

            business_documents: { category: "Business Proof", subCategoryName: "Business Proof Documents" },

            kacha_pakka_bill: { category: "Income Document", subCategoryName: "Kacha Pakka Bill" },

            udyham_registration_certificate: { category: "Income Document", subCategoryName: "Udhyam Registration Certificate" },

            seller_kyc: { category: "KYC", subCategoryName: "Seller KYC" },

            online_verification_seller_kyc: { category: "KYC", subCategoryName: "Online Verification of Seller KYC" },

            online_verification_guarantor_kyc: { category: "KYC", subCategoryName: "Online Verification of Guarantor KYC" },

            seller_banking_details: { category: "KYC", subCategoryName: "Seller Banking Details" },

            ats_agreement_to_sell: { category: "Legal Documents", subCategoryName: "ATS (Agreement to Sell)" },

            rtr_sheet: { category: "Income Document", subCategoryName: "RTR Sheet" },
            marriage_certificate: { category: "Other Credit Document", subCategoryName: "Marriage certificate" },
            application_form: { category: "Application Form", subCategoryName: "Signed Application Form" },

          };

          if(coappcount==1){

            categoryMapping = {

              property_paper_photos: { category: "Legal Vetting Document", subCategoryName: "Property Documents" },

              bank_statement_photo: { category: "Income Document", subCategoryName: "Bank Statement" },

              salary_slip_photos: { category: "Income Document", subCategoryName: "Salary Slip" },

              customer_photos: { category: "KYC", subCategoryName: "Co Applicant 1 Photo" },

              other_docs: { category: "Affidavit", subCategoryName: "Other Affidavits" },

              lo_selfie: { category: "Others", subCategoryName: "OSV" },

              form_60_photos: { category: "Financial Document", subCategoryName: "Form 60" },

              id_proof: { category: "KYC", subCategoryName: "Co-Applicant 1 KYC PAN Card" },

              address_proof: { category: "KYC", subCategoryName: "Co-Applicant 1 Address Proof" },
              // start of CR dms

              noc: { category: "Affidavit & Others", subCategoryName: "NOC ( No Objection Certificate )" },
              extra_work_agreement: { category: "Affidavit & Others", subCategoryName: "Extra Work Agreement" },
              loan_closure_proof: { category: "Affidavit & Others", subCategoryName: "Loan Closure Proof" },
              utility_bills: { category: "Technical Documents", subCategoryName: "Utility Bills" },
              miscellaneous_document: { category: "Technical Documents", subCategoryName: "Miscellaneous Dcouments" },
              itr_online_verification: { category: "Income Document", subCategoryName: "ITR Online Verification" },
              banking_analysis: { category: "Income Document", subCategoryName: "Banking Analysis" },                income_calculation_sheet: { category: "Income Document", subCategoryName: "Income Calculation Sheet" },
              income_document: { category: "Income Document", subCategoryName: "Income Document" },
              itr_computation_financials: { category: "Income Document", subCategoryName: "ITR - Computation & Financials" },

              bank_statement: { category: "Income Document", subCategoryName: "Bank Statement" },

              legal_documents_scanned: { category: "Legal Documents", subCategoryName: "Legal Documents Scanned" },

              saving_proof: { category: "Other Credit Document", subCategoryName: "Saving Proof" },
              relationship_proof: { category: "Other Credit Document", subCategoryName: "Relationship Proof" },
              commercial_bureau_report: { category: "Other Credit Document", subCategoryName: "Commerical Bureau Report" },
              legal_vetting_document_scanned: { category: "Legal Vetting Document", subCategoryName: "Legal Vetting Document Scanned" },

              udyam_certificate: { category: "Business Proof", subCategoryName: "Udyam Certificate" },
              gst_registration: { category: "Business Proof", subCategoryName: "GST Registration" },
              shop_registration: { category: "Business Proof", subCategoryName: "Shop Registration / Ghumasta" },

              gst_online_verification: { category: "Business Proof", subCategoryName: "GST Online Verification" },

              udyam_online_verification: { category: "Business Proof", subCategoryName: "Udyam Online verification" },

              rc_fitness_insurance: { category: "Business Proof", subCategoryName: "RC/Fitness/Insurance of Vehicle" },

              business_proof: { category: "Business Proof", subCategoryName: "Business Proof Scanned" },

              business_documents: { category: "Business Proof", subCategoryName: "Business Proof Documents" },

              kacha_pakka_bill: { category: "Income Document", subCategoryName: "Kacha Pakka Bill" },

              udyham_registration_certificate: { category: "Income Document", subCategoryName: "Udhyam Registration Certificate" },

              seller_kyc: { category: "KYC", subCategoryName: "Seller KYC" },

              online_verification_seller_kyc: { category: "KYC", subCategoryName: "Online Verification of Seller KYC" },

              online_verification_guarantor_kyc: { category: "KYC", subCategoryName: "Online Verification of Guarantor KYC" },

              seller_banking_details: { category: "KYC", subCategoryName: "Seller Banking Details" },

              ats_agreement_to_sell: { category: "Legal Documents", subCategoryName: "ATS (Agreement to Sell)" },

              rtr_sheet: { category: "Income Document", subCategoryName: "RTR Sheet" },
              marriage_certificate: { category: "Other Credit Document", subCategoryName: "Marriage certificate" },
            application_form: { category: "Application Form", subCategoryName: "Signed Application Form" },

            };

          }

          if(coappcount==2){

            categoryMapping = {

              property_paper_photos: { category: "Legal Vetting Document", subCategoryName: "Property Documents" },

              bank_statement_photo: { category: "Income Document", subCategoryName: "Bank Statement" },

              salary_slip_photos: { category: "Income Document", subCategoryName: "Salary Slip" },

              customer_photos: { category: "KYC", subCategoryName: "Co Applicant 2 Photo" },

              other_docs: { category: "Affidavit", subCategoryName: "Other Affidavits" },

              lo_selfie: { category: "Others", subCategoryName: "OSV" },

              form_60_photos: { category: "Financial Document", subCategoryName: "Form 60" },

              id_proof: { category: "KYC", subCategoryName: "Co-Applicant 2 KYC PAN Card" },

              address_proof: { category: "KYC", subCategoryName: "Co-Applicant 2 Address Proof" },
              // start of CR dms

              noc: { category: "Affidavit & Others", subCategoryName: "NOC ( No Objection Certificate )" },
              extra_work_agreement: { category: "Affidavit & Others", subCategoryName: "Extra Work Agreement" },
              loan_closure_proof: { category: "Affidavit & Others", subCategoryName: "Loan Closure Proof" },
              utility_bills: { category: "Technical Documents", subCategoryName: "Utility Bills" },
              miscellaneous_document: { category: "Technical Documents", subCategoryName: "Miscellaneous Dcouments" },
              itr_online_verification: { category: "Income Document", subCategoryName: "ITR Online Verification" },
              banking_analysis: { category: "Income Document", subCategoryName: "Banking Analysis" },                income_calculation_sheet: { category: "Income Document", subCategoryName: "Income Calculation Sheet" },
              income_document: { category: "Income Document", subCategoryName: "Income Document" },
              itr_computation_financials: { category: "Income Document", subCategoryName: "ITR - Computation & Financials" },

              bank_statement: { category: "Income Document", subCategoryName: "Bank Statement" },

              legal_documents_scanned: { category: "Legal Documents", subCategoryName: "Legal Documents Scanned" },

              saving_proof: { category: "Other Credit Document", subCategoryName: "Saving Proof" },
              relationship_proof: { category: "Other Credit Document", subCategoryName: "Relationship Proof" },
              commercial_bureau_report: { category: "Other Credit Document", subCategoryName: "Commerical Bureau Report" },
              legal_vetting_document_scanned: { category: "Legal Vetting Document", subCategoryName: "Legal Vetting Document Scanned" },

              udyam_certificate: { category: "Business Proof", subCategoryName: "Udyam Certificate" },
              gst_registration: { category: "Business Proof", subCategoryName: "GST Registration" },
              shop_registration: { category: "Business Proof", subCategoryName: "Shop Registration / Ghumasta" },

              gst_online_verification: { category: "Business Proof", subCategoryName: "GST Online Verification" },

              udyam_online_verification: { category: "Business Proof", subCategoryName: "Udyam Online verification" },

              rc_fitness_insurance: { category: "Business Proof", subCategoryName: "RC/Fitness/Insurance of Vehicle" },

              business_proof: { category: "Business Proof", subCategoryName: "Business Proof Scanned" },

              business_documents: { category: "Business Proof", subCategoryName: "Business Proof Documents" },

              kacha_pakka_bill: { category: "Income Document", subCategoryName: "Kacha Pakka Bill" },

              udyham_registration_certificate: { category: "Income Document", subCategoryName: "Udhyam Registration Certificate" },

              seller_kyc: { category: "KYC", subCategoryName: "Seller KYC" },

              online_verification_seller_kyc: { category: "KYC", subCategoryName: "Online Verification of Seller KYC" },

              online_verification_guarantor_kyc: { category: "KYC", subCategoryName: "Online Verification of Guarantor KYC" },

              seller_banking_details: { category: "KYC", subCategoryName: "Seller Banking Details" },

              ats_agreement_to_sell: { category: "Legal Documents", subCategoryName: "ATS (Agreement to Sell)" },

              rtr_sheet: { category: "Income Document", subCategoryName: "RTR Sheet" },
              marriage_certificate: { category: "Other Credit Document", subCategoryName: "Marriage certificate" },
            application_form: { category: "Application Form", subCategoryName: "Signed Application Form" },

            };

          }

          if(coappcount==3){

            categoryMapping = {

              property_paper_photos: { category: "Legal Vetting Document", subCategoryName: "Property Documents" },

              bank_statement_photo: { category: "Income Document", subCategoryName: "Bank Statement" },

              salary_slip_photos: { category: "Income Document", subCategoryName: "Salary Slip" },

              customer_photos: { category: "KYC", subCategoryName: "Co Applicant 3 Photo" },

              other_docs: { category: "Affidavit", subCategoryName: "Other Affidavits" },

              lo_selfie: { category: "Others", subCategoryName: "OSV" },

              form_60_photos: { category: "Financial Document", subCategoryName: "Form 60" },

              id_proof: { category: "KYC", subCategoryName: "Co-Applicant 3 KYC PAN Card" },

              address_proof: { category: "KYC", subCategoryName: "Co-Applicant 3 Address Proof" },
              // start of CR dms

              noc: { category: "Affidavit & Others", subCategoryName: "NOC ( No Objection Certificate )" },
              extra_work_agreement: { category: "Affidavit & Others", subCategoryName: "Extra Work Agreement" },
              loan_closure_proof: { category: "Affidavit & Others", subCategoryName: "Loan Closure Proof" },
              utility_bills: { category: "Technical Documents", subCategoryName: "Utility Bills" },
              miscellaneous_document: { category: "Technical Documents", subCategoryName: "Miscellaneous Dcouments" },
              itr_online_verification: { category: "Income Document", subCategoryName: "ITR Online Verification" },
              banking_analysis: { category: "Income Document", subCategoryName: "Banking Analysis" },                income_calculation_sheet: { category: "Income Document", subCategoryName: "Income Calculation Sheet" },
              income_document: { category: "Income Document", subCategoryName: "Income Document" },
              itr_computation_financials: { category: "Income Document", subCategoryName: "ITR - Computation & Financials" },

              bank_statement: { category: "Income Document", subCategoryName: "Bank Statement" },

              legal_documents_scanned: { category: "Legal Documents", subCategoryName: "Legal Documents Scanned" },

              saving_proof: { category: "Other Credit Document", subCategoryName: "Saving Proof" },
              relationship_proof: { category: "Other Credit Document", subCategoryName: "Relationship Proof" },
              commercial_bureau_report: { category: "Other Credit Document", subCategoryName: "Commerical Bureau Report" },
              legal_vetting_document_scanned: { category: "Legal Vetting Document", subCategoryName: "Legal Vetting Document Scanned" },

              udyam_certificate: { category: "Business Proof", subCategoryName: "Udyam Certificate" },
              gst_registration: { category: "Business Proof", subCategoryName: "GST Registration" },
              shop_registration: { category: "Business Proof", subCategoryName: "Shop Registration / Ghumasta" },

              gst_online_verification: { category: "Business Proof", subCategoryName: "GST Online Verification" },

              udyam_online_verification: { category: "Business Proof", subCategoryName: "Udyam Online verification" },

              rc_fitness_insurance: { category: "Business Proof", subCategoryName: "RC/Fitness/Insurance of Vehicle" },

              business_proof: { category: "Business Proof", subCategoryName: "Business Proof Scanned" },

              business_documents: { category: "Business Proof", subCategoryName: "Business Proof Documents" },

              kacha_pakka_bill: { category: "Income Document", subCategoryName: "Kacha Pakka Bill" },

              udyham_registration_certificate: { category: "Income Document", subCategoryName: "Udhyam Registration Certificate" },

              seller_kyc: { category: "KYC", subCategoryName: "Seller KYC" },

              online_verification_seller_kyc: { category: "KYC", subCategoryName: "Online Verification of Seller KYC" },

              online_verification_guarantor_kyc: { category: "KYC", subCategoryName: "Online Verification of Guarantor KYC" },

              seller_banking_details: { category: "KYC", subCategoryName: "Seller Banking Details" },

              ats_agreement_to_sell: { category: "Legal Documents", subCategoryName: "ATS (Agreement to Sell)" },

              rtr_sheet: { category: "Income Document", subCategoryName: "RTR Sheet" },
              marriage_certificate: { category: "Other Credit Document", subCategoryName: "Marriage certificate" },
            application_form: { category: "Application Form", subCategoryName: "Signed Application Form" },

            };

          }

          if(coappcount==4){

            categoryMapping = {

              property_paper_photos: { category: "Legal Vetting Document", subCategoryName: "Property Documents" },

              bank_statement_photo: { category: "Income Document", subCategoryName: "Bank Statement" },

              salary_slip_photos: { category: "Income Document", subCategoryName: "Salary Slip" },

              customer_photos: { category: "KYC", subCategoryName: "Co Applicant 4 Photo" },

              other_docs: { category: "Affidavit", subCategoryName: "Other Affidavits" },

              lo_selfie: { category: "Others", subCategoryName: "OSV" },

              form_60_photos: { category: "Financial Document", subCategoryName: "Form 60" },

              id_proof: { category: "KYC", subCategoryName: "Co-Applicant 4 KYC PAN Card" },

              address_proof: { category: "KYC", subCategoryName: "Co-Applicant 4 Address Proof" },
              // start of CR dms

              noc: { category: "Affidavit & Others", subCategoryName: "NOC ( No Objection Certificate )" },
              extra_work_agreement: { category: "Affidavit & Others", subCategoryName: "Extra Work Agreement" },
              loan_closure_proof: { category: "Affidavit & Others", subCategoryName: "Loan Closure Proof" },
              utility_bills: { category: "Technical Documents", subCategoryName: "Utility Bills" },
              miscellaneous_document: { category: "Technical Documents", subCategoryName: "Miscellaneous Dcouments" },
              itr_online_verification: { category: "Income Document", subCategoryName: "ITR Online Verification" },
              banking_analysis: { category: "Income Document", subCategoryName: "Banking Analysis" },                income_calculation_sheet: { category: "Income Document", subCategoryName: "Income Calculation Sheet" },
              income_document: { category: "Income Document", subCategoryName: "Income Document" },
              itr_computation_financials: { category: "Income Document", subCategoryName: "ITR - Computation & Financials" },

              bank_statement: { category: "Income Document", subCategoryName: "Bank Statement" },

              legal_documents_scanned: { category: "Legal Documents", subCategoryName: "Legal Documents Scanned" },

              saving_proof: { category: "Other Credit Document", subCategoryName: "Saving Proof" },
              relationship_proof: { category: "Other Credit Document", subCategoryName: "Relationship Proof" },
              commercial_bureau_report: { category: "Other Credit Document", subCategoryName: "Commerical Bureau Report" },
              legal_vetting_document_scanned: { category: "Legal Vetting Document", subCategoryName: "Legal Vetting Document Scanned" },

              udyam_certificate: { category: "Business Proof", subCategoryName: "Udyam Certificate" },
              gst_registration: { category: "Business Proof", subCategoryName: "GST Registration" },
              shop_registration: { category: "Business Proof", subCategoryName: "Shop Registration / Ghumasta" },

              gst_online_verification: { category: "Business Proof", subCategoryName: "GST Online Verification" },

              udyam_online_verification: { category: "Business Proof", subCategoryName: "Udyam Online verification" },

              rc_fitness_insurance: { category: "Business Proof", subCategoryName: "RC/Fitness/Insurance of Vehicle" },

              business_proof: { category: "Business Proof", subCategoryName: "Business Proof Scanned" },

              business_documents: { category: "Business Proof", subCategoryName: "Business Proof Documents" },

              kacha_pakka_bill: { category: "Income Document", subCategoryName: "Kacha Pakka Bill" },

              udyham_registration_certificate: { category: "Income Document", subCategoryName: "Udhyam Registration Certificate" },

              seller_kyc: { category: "KYC", subCategoryName: "Seller KYC" },

              online_verification_seller_kyc: { category: "KYC", subCategoryName: "Online Verification of Seller KYC" },

              online_verification_guarantor_kyc: { category: "KYC", subCategoryName: "Online Verification of Guarantor KYC" },

              seller_banking_details: { category: "KYC", subCategoryName: "Seller Banking Details" },

              ats_agreement_to_sell: { category: "Legal Documents", subCategoryName: "ATS (Agreement to Sell)" },

              rtr_sheet: { category: "Income Document", subCategoryName: "RTR Sheet" },
              marriage_certificate: { category: "Other Credit Document", subCategoryName: "Marriage certificate" },
            application_form: { category: "Application Form", subCategoryName: "Signed Application Form" },
            };

          }

 

          let mime_type = doc?.document_meta?.mimetype; // CHANGE FOR DYNAMIC UPDATE OF MEME TYPE IN AWS

 

          let mapping ='';

          if(doc.document_type=='EKYC'||doc.document_type=='Passport'||doc.document_type=='AADHAR'||doc.document_type=='PAN'||doc.document_type=='Driving license'||doc.document_type=='Voter ID'){

            if(personalDetails.id_type==doc.document_type){

              mapping = categoryMapping['id_proof'];

            }else if(personalDetails.selected_address_proof==doc.document_type){

              mapping = categoryMapping['address_proof'];

            }else if (personalDetails.id_type=='AADHAR' && doc.document_type=='EKYC'){

              mapping = categoryMapping['id_proof'];

            }else if (personalDetails.selected_address_proof=='AADHAR' && doc.document_type=='EKYC'){

              mapping = categoryMapping['address_proof'];

            }

          }else{

            if(doc.document_type == 'other_docs') {   //** LATER */
              mapping = categoryMapping[doc?.document_type_specific];
              
            }

            else if(doc?.document_type == 'Application Form'){
              mapping = categoryMapping["application_form"]
            }

            else {

            mapping = categoryMapping[doc.document_type];

            }

          }

          //const mapping = categoryMapping[doc.document_type_specific?doc.document_type_specific:doc.document_type];

          if (mapping) {

          let responseDocs =  await processDocumentUpload(doc, mapping.category, mapping.subCategoryName,mime_type??'image/jpeg',generateFullName(applicant?.first_name,applicant?.middle_name,applicant?.last_name,applicant?.is_ekyc_verified));

          } else {

            console.warn(`No category mapping found for document type ${doc.document_type}`);

          }

        }

        //coappcount++;

      }

    }

  

    let _dms_body = {

      "Token1": token_1,

      "PWALO_OPP_Id": lead?.salesforce_opp_id || lead.sfdc_submit_pwa.PWALO_OPP_Id,

      "Application_Id": lead.salesforce_application_id,

      "FinalDocument": true,

      "BureauFlag" : true

    

     

  }

  let dms_sfdc_submit_pwa = await this.dms_sfdc_submit_pwa_api(_dms_body,access_token);

//sfdc_upload_document_function: sfdc_upload_document_function?.data,

  console.log('dms_sfdc_submit_pwa',dms_sfdc_submit_pwa);

 

  let sfdc_status = 'SFDC called but not fully Completed';

 

  let lead_status = null;

 

 

  if(dms_sfdc_submit_pwa?.data?.Status==='Success'){

    sfdc_status = 'Complete'

    lead_status = "Login from iTrust"

  }

  lead = await model.findUnique({

        where: {

            id: Number(id),

            OR: [

            { sfdc_status: null }, // Check if sfdc_status is NULL

            { sfdc_status: { not: 'Complete' } } // Check if sfdc_status is not 'Complete'

          ]

        },

      });

 

      // Check if the lead was found

      if (lead) {

      lead = await model.update({

        where: {

            id: Number(id),

            OR: [

            { sfdc_status: null }, // Check if sfdc_status is NULL

            { sfdc_status: { not: 'Complete' } } // Check if sfdc_status is not 'Complete'

          ]

        },

        data: {

            sfdc_status: sfdc_status,

            //sfdc_count: lead.sfdc_count + 1,

    sfdc_count: 1,

    sfdc_upload_document_function:dms_sfdc_submit_pwa?.data,

    status:lead_status,

    pushed_at:new Date()     // pushed at added here

       

        },

      });

      }

  lead = await model.findUnique({

    where: {

    id: Number(id)

    },

  });

    res.send({status:'Success',lead:lead});

  }

  catch (error) {

 

    let lead = await model.findUnique({

      where: {

        id: Number(id),

      },

    });

    // Update lead

    lead = await model.update({

      where: {

        id: Number(id),

      },

      data: {

        sfdc_status: "SFDC called but not fully Completed",

        // sfdc_count: lead.sfdc_count + 1,

      },

    });

    console.error(error);     

    

    // next(error); // Ensure error handling middleware is called

    res.status(500).json({
      message:error?.message,
      error:"Something Went Wrong Please Try Again"
    })
// handing here
  }

finally {

      // First, find the lead

 

      let lead = await model.findUnique({

        where: {

            id: Number(id),

            OR: [

            { sfdc_status: null }, // Check if sfdc_status is NULL

            { sfdc_status: { not: 'Complete' } } // Check if sfdc_status is not 'Complete'

          ]

        },

      });

 

      // Check if the lead was found

      if (lead) {

        // Update lead only if it exists and the status is not "Complete"

        lead = await model.update({

            where: {

              id: Number(id),

              OR: [

            { sfdc_status: null }, // Check if sfdc_status is NULL

            { sfdc_status: { not: 'Complete' } } // Check if sfdc_status is not 'Complete'

          ]

            },

            data: {

              sfdc_status: "SFDC called but not fully Completed",

              sfdc_count: lead.sfdc_count + 1,

            },

        });

      } else {

        // Handle the case where the lead is not found or already complete

        console.log("Lead not found or already completed.");

      }

 

  

  }

}

 

 

//Update Service Query Submit

 

async serviceQuery_salesforce(req, res, next) {

  const { id } = req.params;

    const client = require('../redis');

    let error_code = null;

    const lockKey = `lock:lead:${id}`;
    const lockValue = `${process.pid}-${Date.now()}`;

  try {

    // Lead

    let lead = await model.findUnique({

      where: {

        id: Number(id),

      },

    });

 

    if (!lead || lead.length === 0) throw Error("No lead data found");

    if (!lead.lo_id) throw Error("No LO User data found for this lead");

    //thread lock on single call using redis ** will be released in finally block  
      const lock_call = await client.set(lockKey,lockValue, { NX: true, EX: 60 });

  if(!lock_call){    // existing active request

    error_code = 1;
      throw new Error("Request Already in Progress!")
  }

 

    // User

    let user = await prisma.User.findUnique({

      where: {

        id: lead.lo_id,

      },

    });

    if (!user) throw Error("No LO User data found for this lead");

 

    // L&T

    let l_n_t_paid = await prisma.LTCharges.findFirst({

      where: {

        lead_id: Number(id),

        status: "Completed",

      },

    });

    if (!l_n_t_paid) throw Error("No Paid L&T data found for this lead");

 

    // Reference Details

    let reference_details = await prisma.ReferenceDetails.findUnique({

      where: {

        lead_id: Number(id),

      },

    });

     if (!reference_details) {
        let addition_ref = await prisma.ReferenceDetails.findUnique({
 
 
          where: {
            id: Number(lead.extra_1),
          },
 
        });
 
        if (!addition_ref) throw Error("No Reference Details data found for this lead");
        reference_details = addition_ref
      }
 

    // Property Details

    let property_detail = await prisma.PropertyDetail.findFirst({

      where: {

        lead_id: Number(id),

      },

      orderBy: {

        updated_at: "desc",

      },

    });

    if (!property_detail)

      throw Error("No Property Details data found for this lead");

 

    // All Applicants

    let all_applicants = await prisma.ApplicantDetail.findMany({

      where: {

        lead_id: Number(id),

        is_deleted: false,

        is_locked: false,

      },

    });

    if (!all_applicants) throw Error("No Applicant data found for this lead");

  

 

    // Primary Applicant

    let primary_applicant = await prisma.ApplicantDetail.findFirst({

      where: {

        lead_id: Number(id),

        is_primary: true,

        is_deleted: false,

        // is_locked:false,

      },

    });

    //if (!primary_applicant) throw Error('No Primary Applicant data found for this lead');

 

    let primary_personal_detail = await prisma.PersonalDetail.findFirst({

      where: {

        applicant_id: primary_applicant.id,

      },

    });

    if (!primary_personal_detail)

      throw Error("No Personal Detail data found for this Primary Applicant");

 

    // Work Income of Primary Applicant

    let primary_work_income = await prisma.WorkIncomeDetail.findFirst({

      where: {

        applicant_id: primary_applicant.id,

      },

    });

    if (!primary_work_income)

      throw Error("No Work Income data found for this Primary Applicant");

 

    // Address Detail of Primary Applicant

    let primary_address_detail = await prisma.AddressDetail.findFirst({

      where: {

        applicant_id: primary_applicant.id,

      },

    });

    if (!primary_address_detail)

      throw Error("No Address Detail data found for this Primary Applicant");

 

    // Banking of Primary Applicant

    let primary_banking_detail = await prisma.BankingDetails.findFirst({

      where: {

        applicant_id: primary_applicant.id,

      },

    });

    //   if (!primary_banking_detail) throw Error('No Banking Detail data found for this Primary Applicant');

 

    //if (!primary_banking_detail) throw Error('No Banking Detail data found for this Primary Applicant');

 

    console.log("all_applicants--" + all_applicants.length);

    // For each all_applicants get upload document

    let all_documents = [];

    for (let i = 0; i < all_applicants.length; i++) {

      let upload_document = await prisma.UploadDocument.findMany({

        where: {

          applicant_id: all_applicants[i].id,

          active: true,

          is_sfdc_pushed: false,

        },

      });

      if (!upload_document) {

        // Handle the case when upload document is not found

      }

      for (let j = 0; j < upload_document.length; j++) {

        all_documents.push(upload_document[j]);

      }

    }

 

    //for Account Agreegator PDF files

    let all_acc_agg_documents = [];

    for (let i = 0; i < all_applicants.length; i++) {

      let banking_detail = await prisma.BankingDetails.findMany({

        where: {

          applicant_id: all_applicants[i].id,

        },

      });

      if (!banking_detail) {

        // Handle the case when upload document is not found

      }

      for (let j = 0; j < banking_detail.length; j++) {

        if (banking_detail[j].account_aggregator_file_paths != null) {

          all_acc_agg_documents.push(banking_detail[j]);

        }

      }

    }

 

    console.log("all_acc_agg_documents--" + all_acc_agg_documents.length);

    console.log("all_documents--" + all_documents.length);

    function leftTrimIfGreaterThan12(str) {

      if (str.length > 12) {

        return str.substring(str.length - 12);

      }

      return str;

    }

    let primary_upload_document = await prisma.UploadDocument.findMany({

      where: {

        applicant_id: primary_applicant.id,

        active: true,

        is_sfdc_pushed: false,

      },

    });

    if (!primary_upload_document)

      throw Error("No Upload Document data found for this Primary Applicant");

 

    if((primary_applicant?.ekyc_data!=null && primary_applicant?.ekyc_data?.err==false) || primary_applicant?.is_ekyc_verified){

      primary_applicant=eKycApplicantdata(primary_applicant);

      primary_personal_detail=eKycPersonaldata(primary_personal_detail);

      primary_address_detail=eKycAddressdata(primary_address_detail);       

    } 

 

    /************************/

    /*SFDC API STARTS HERE  */

    /************************/

 

    // SFDC GLOBAL VARS

    let sfdc_warnings = [];

    let sfdc_upload_document_push_body;

    let sfdc_create_cibil_doc_api_push_body;

    let sfdc_create_cibil_data_api_push_body;

    let sfdc_create_cibil_data_api_push_body_list = [];

    let sfdc_create_cibil_doc_api_push_body_list = [];

    let sfdc_create_highmark_api_push_body;

    let sfdc_create_highmark_api_push_body_list = [];

    let sfdc_create_cibil_data_api_status = true;

    let sfdc_upload_document_status = true;

    let sfdc_create_cibil_doc_api_status = true;

    let sfdc_create_highmark_data_api_status = true;

    let sfdc_upload_document_function;

    let sfdc_upload_document_push_body_list = [];

 

    /*

              SFDC API 1st

          */

    const sfdc_supportbox_token = await this.sfdc_supportbox_token();

    const access_token = sfdc_supportbox_token.data.access_token;

 

    await this.delay(2000); // add a 5 second await delay

 

    /*

              SFDC API 2nd

          */

    const sfdc_login = await this.sfdc_login_api(

      {

        empId: user?.employee_code, // "ISFC12959",

        branch: user?.branch, // "Gurugram-1"

      },

      access_token

    );

    const token_1 = sfdc_login.data.Token1;

    const token_2 = sfdc_login.data.Token2;

    if (!token_1) throw Error("No Token 1 found");

    if (!token_2) throw Error("No Token 2 found");

     // additionally check for the new app id status if success then proceed

    try{

      const newAxios = axios.create();

      const res_check = await newAxios.post(process.env.service_query_cam_url,{
        	"Token2": token_2,
	        "Token1": token_1,

          "Application_Id": lead?.salesforce_application_id,

          "PWALO_OPP_Id": lead?.salesforce_opp_id || lead?.sfdc_submit_pwa?.["PWALO_OPP_Id"]
      },{
        headers:{
          Authorization:`Bearer ${access_token}`,
          "Content-Type": "application/json"
        }
      });

      if(res_check?.data?.StatusCode !== 200){

        return res.status(500).json({
          message:res_check?.data?.Message || "Unable to raise service Query, please try again"
        })
      }

    }


    catch(err){

      let customError = new Error();

      customError.message = err?.response?.data?.Message || err?.Message || err?.message || "Unable to raise service Query, please try again";

      customError.status = err?.StatusCode || 500

      throw customError;

    }


    //await this.delay(5000); // add a 5 second await delay

 

    /*

              SFDC API 3rd

          */

    // Applicant []

    let applicant_list = [];

    let applicant_data = await prisma.ApplicantDetail.findMany({

      where: {

        lead_id: Number(id),

        is_deleted: false,

        is_locked: false,

      },

      orderBy: {

        is_primary: "desc",

      },

    });

    for (let i = 0; i < applicant_data.length; i++) {

      let _applicant = await prisma.ApplicantDetail.findUnique({

        where: {

          id: applicant_data[i].id,

          is_deleted: false,

          is_locked: false,

        },

      });

      if (!_applicant)

        throw Error("No Co-Applicant data found for this applicant id");

 

      let _personal_detail = await prisma.PersonalDetail.findUnique({

        where: {

          applicant_id: _applicant.id,

        },

      });

      if (!_personal_detail)

        throw Error(

          "No Co-Applicant personal_detail data found for this applicant id"

        );

 

      let _address_detail = await prisma.AddressDetail.findUnique({

        where: {

          applicant_id: _applicant.id,

        },

      });

      if (!_address_detail)

        throw Error(

          "No Co-Applicant address_detail data found for this applicant id"

        );

 

      let _work_income_detail = await prisma.WorkIncomeDetail.findFirst({

        where: {

          applicant_id: _applicant.id,

        },

      });

      if (!_work_income_detail)

        throw Error(

          "No Co-Applicant address_detail data found for this applicant id"

        );

 

      let _banking_detail = await prisma.BankingDetails.findFirst({

        where: {

          applicant_id: _applicant.id,

        },

      });

      //Populate EKYC Encrypted Data

      if((_applicant?.ekyc_data!=null && _applicant?.ekyc_data?.err==false) || _applicant?.is_ekyc_verified){

        _applicant=eKycApplicantdata(_applicant);

        _personal_detail=eKycPersonaldata(_personal_detail);

        _address_detail=eKycAddressdata(_address_detail);       

      }

      let _banking_temp = true; // Need this flag for SFDC Banking detail AA and PD response refer bottom json body code "BankingDetails" for clarity

      if (!_banking_detail) _banking_temp = false;

      // Old Logic: _banking_temp ? _banking_detail.account_aggregator_response ? _banking_detail.account_aggregator_response : _banking_detail.penny_drop_response : primary_banking_detail.account_aggregator_response ? primary_banking_detail.account_aggregator_response : primary_banking_detail.penny_drop_response

 

      let final_banking_detail;

      let is_penny_drop = false;

      let is_account_aggregator = false;

 

      // If Banking Detail is not present for Co-Applicant then use Primary Applicant Banking Detail

      if (_banking_temp)

        if (_banking_detail.account_aggregator_response) {

          final_banking_detail = _banking_detail.account_aggregator_response;

          is_account_aggregator = true;

        } else {

          final_banking_detail = _banking_detail.penny_drop_response;

          is_penny_drop = true;

        }

      else if (primary_banking_detail?.account_aggregator_response) {

        final_banking_detail =

          primary_banking_detail.account_aggregator_response;

        is_account_aggregator = true;

      } else if (primary_banking_detail?.penny_drop_response) {

        final_banking_detail = primary_banking_detail.penny_drop_response;

        is_penny_drop = true;

      }

 

      // Add additional data

      final_banking_detail = final_banking_detail || {};

      final_banking_detail.Account_Name = _banking_detail?.account_holder_name

        ? String(_banking_detail?.account_holder_name)

        : "";

      final_banking_detail.Account_Number = _banking_detail?.account_number

        ? String(_banking_detail?.account_number)

        : "";

      final_banking_detail.ISFC = _banking_detail?.ifsc_code

        ? String(_banking_detail?.ifsc_code)

        : "";

 

      let _upload_document = await prisma.UploadDocument.findMany({

        where: {

          applicant_id: _applicant.id,

        },

      });

 

      // Get State Code

      let state_pin = await prisma.StatePin.findFirst({

        where: {

          pincode: Number(_address_detail.current_pincode),

        },

      });

 

      // Get State Code - Permanent

      let additional_state_pin;

      try {

        additional_state_pin = await prisma.StatePin.findFirst({

          where: {

            pincode: Number(_address_detail.additional_pincode),

          },

        });

      } catch (error) {

        additional_state_pin = "";

      }

 

      // BRE101 Display Details

      const displayData = _applicant.bre_101_response.body.Display;

 

      // Micro API Responses - We need this in SFDC Body

      const _dedupe = _personal_detail.dedupe_response;

      const _voter = _personal_detail.voter_response;

      const _dl = _personal_detail.dl_response;

      const _uan = _personal_detail.uan_response;

      const _gst = _work_income_detail.gst_response;

 

      let Salutation = "";

      if (_personal_detail.gender === "Male") {

        Salutation = "Mr.";

      } else if (_personal_detail.gender === "Female") {

        Salutation = _personal_detail.marital_status ? "Mrs." : "Ms.";

      } else if (_personal_detail.gender === "Third Gender") {

        Salutation = "Mr.";

      } else {

        Salutation = "Mr.";

      }

 

      // EKYC Response

      let ekyc_response = _applicant.ekyc_data;

      let ekyc_body = {

        Aadhar_XML: "",

        Aadhar_Photo: "",

        Aadhar_Gender: "",

        Aadhar_Street: "",

        Aadhar_District: "",

        Aadhar_House_No: "",

        Aadhar_Landmark: "",

        Aadhar_Location: "",

        Aadhar_Full_Name: "",

        Aadhar_Time_Stamp: "",

        Aadhar_Father_Name: "",

        Aadhar_Mother_Name: "",

        Aadhar_Post_Office: "",

        Aadhar_Husband_Name: "",

        Aadhar_Sub_District: "",

        Aadhar_Date_of_Birth: "",

        Aadhar_Number_Masked: "",

        Aadhar_Relative_Name: "",

        Aadhar_Combined_Address: "",

        Aadhar_Village_City_Town: "",

      };

 

      if (ekyc_response && ekyc_response.err != false) {

        ekyc_body = {

          Aadhar_XML: String(ekyc_response["respAsB64"]),

          Aadhar_Photo: String(ekyc_response["poi"]["photo"]),

          Aadhar_Gender: String(ekyc_response["poi"]["gender"]),

          Aadhar_Street: String(ekyc_response["poa"]["street"]),

          Aadhar_District: String(ekyc_response["poa"]["dist"]),

          Aadhar_House_No: String(ekyc_response["poa"]["house"]),

          Aadhar_Landmark: String(""), // This information is not provided in the JSON

          Aadhar_Location: String(ekyc_response["poa"]["loc"]),

          Aadhar_Full_Name: String(ekyc_response["poi"]["name"]),

          Aadhar_Time_Stamp: String(ekyc_response["ts"]),

          Aadhar_Father_Name: String(ekyc_response["poa"]["co"]), //if "S/O" in ekyc_response["poa"]["co"] else "",

          Aadhar_Mother_Name: String(""), // This information is not provided in the JSO)N

          Aadhar_Post_Office: String(ekyc_response["poa"]["pc"]),

          Aadhar_Husband_Name: String(ekyc_response["poa"]["co"]), //if "W/O" in ekyc_response["poa"]["co"] else "",

          Aadhar_Sub_District: String(""), // This information is not provided in the JSO)N

          Aadhar_Date_of_Birth: String(ekyc_response["poi"]["dob"]),

          Aadhar_Number_Masked: String(ekyc_response["poi"]["aadhaarNumber"]),

          Aadhar_Relative_Name: String(""), // This information is not provided and needs further clarification

          Aadhar_Combined_Address: String(""), // This information is not provided and needs further clarification

          Aadhar_Village_City_Town: String(ekyc_response["poa"]["vtc"]),

        };

      }

      function getAadharSeedingStatus(status) {
          if (!status ) return "";
          const value = status.toLowerCase();
          if (value === 'y') return 'Yes';
          if (value === 'n') return 'No';

          return '';
        }

 

      function generateFullName(firstname, middlename, lastname) {

        const fullName =

          middlename !== ""

            ? lastname !== ""

              ? `${firstname} ${middlename} ${lastname}`

              : `${firstname} ${middlename}`

            : lastname !== ""

            ? `${firstname} ${lastname}`

            : `${firstname} ${firstname}`;

        return fullName;

      }

      // Push all the fetched stuff here

      let _push_body = {

        iTrust_Applicant_Id: _applicant.id ? String(_applicant.id) : "", //Table-ApplicantDetail ;Field-id

        Aadhar_Data: "Yes", //Default

        Aadhar_Data_Details: {

          Name: generateFullName(

            _applicant.first_name,

            _applicant.middle_name,

            _applicant.last_name

          ),

          // "Name"          : _applicant.first_name ? String(_applicant.first_name) : "",//Table-ApplicantDetail ;Field-first_name

          Date_Of_Birth: "",

          Email: "",

          Gender: "",

          Phone: _personal_detail.mobile_number

            ? String(_personal_detail.mobile_number)

            : "", //Table-PersonalDetail ;Field-mobile_number

          CO: "",

          District: "",

          House: "",

          LC: "",

          LM: "",

          PC: "",

          PO: "",

          State: "",

          Sub_District: "",

          VTC: "",

          Street: "",

          Country: "",

          PHTPATH: "",

          UID: "",

        },

        Personal_Information: {

          salutation: Salutation, // Logic- Gender = male-> Mr. , Gender = Female + Unmarried -> Ms. , gender = Female + Married -> Mrs.

          Customer_First_Name: _applicant.first_name

            ? String(_applicant.first_name)

            : "", //Table-ApplicantDetail ;Field-first_name

          Customer_Last_Name: _applicant.last_name

            ? String(_applicant.last_name)

            : String(_applicant.first_name), //Table-ApplicantDetail ;Field-last_name

          org_name: _work_income_detail.company_name

            ? String(_work_income_detail.company_name)

            : _work_income_detail.business_name

            ? String(_work_income_detail.business_name)

            : "", //Company name or Business name on work and Income details page

          entity_type: "",
          Aadhar_Number:

            _personal_detail.id_type == "AADHAR"

              ? leftTrimIfGreaterThan12(String(_personal_detail.id_number.replaceAll('*', 'X')))

              : _personal_detail.selected_address_proof == "AADHAR"

              ? leftTrimIfGreaterThan12(String(_personal_detail.address_proof_number.replaceAll('*', 'X')))

              : "", //Table-PersonalDetail ;Field-if id_number=aadhar then yes

          // "Aadhar_Number"                         :   _personal_detail.id_type == "Aadhar" ? String(_personal_detail.id_number) : "",//Table-PersonalDetail ;Field-if id_number=aadhar then yes

          Father_Name: _personal_detail.father_name

            ? String(_personal_detail.father_name)

            : "", //Table-PersonalDetail ;Field-father_name

          Spouse_Name: _personal_detail.spouse_name

            ? String(_personal_detail.spouse_name)

            : "", //Table-PersonalDetail ;Field-presently not there

          Mother_Name: _personal_detail.mother_name

            ? String(_personal_detail.mother_name)

            : "", //Table-PersonalDetail ;Field-mother_name

          Date_Of_Birth: _applicant.date_of_birth

            ? String(_applicant.date_of_birth)

            : "", //Table-ApplicantDetail ;Field-date_of_birth

          Email_Address: _personal_detail?.is_email_verified && _personal_detail?.email && Regex.email.test(_personal_detail?.email)  // #4 Email not mandatory hence validating if passed will be sent otherwise empty string

          ? String(_personal_detail?.email)

          : "", //Table-PersonalDetail ;Field-email


          Current_Address: removeSlash(_address_detail.additional_type_of_residence)

            ? removeSlash(`${_address_detail.current_flat_no_building_name} ${_address_detail.current_street_area_locality} ${_address_detail.current_town} ${_address_detail.current_landmark}`)

            : "", //Table-AddressDetail ;Field-current address

 

          Additional_Address_same_as_above: String(

            _address_detail.extra_params

              ?.additional_address_same_as_current || ""

          ), // "yes",//Table-AddressDetail ;Field-dump->permanent_address_same_as_current

          Additional_Address_Type:

            _address_detail.additional_type_of_residence == "Permanent"

              ? "Permanent"

              : "Communication", // "Residential",

 

          Additional_Address:

            _address_detail.additional_type_of_residence == "Permanent"

              ? `${_address_detail.additional_flat_no_building_name} ${_address_detail.additional_street_area_locality} ${_address_detail.current_town} ${_address_detail.current_landmark}`

              : "", //Table-AddressDetail ;Field-permanent address

          Gender: _personal_detail.gender

            ? String(_personal_detail.gender)

            : "", //Table-PersonalDetail ;Field-gender acceptable values (Male/Female/Third Gender)

          Qualification: _personal_detail.qualification

            ? String(_personal_detail.qualification)

            : "", //Table-PersonalDetail ;Field-qualification

          Mobile_Number: _applicant.mobile_number

            ? String(_applicant.mobile_number)

            : "", //Table-ApplicantDetail ;Field-mobile_number

          OTP: _applicant.otp ? String(_applicant.otp) : "", //Table-ApplicantDetail ;Field-otp

          Line1_Address:removeSlash(_address_detail.current_flat_no_building_name)

            ? removeSlash(String(removeSpecialCharacters(_address_detail.current_flat_no_building_name)))

            : "", //Table-AddressDetail ;Field-current_flat_no_building_name

          Line2_Address: removeSlash(_address_detail.current_street_area_locality)

            ? removeSlash(String(removeSpecialCharacters(_address_detail.current_street_area_locality)))

            : "", //Table-AddressDetail ;Field-current_street_area_locality

          Line3_Address: removeSlash(_address_detail.current_town)

            ? removeSlash(String(removeSpecialCharacters(_address_detail.current_town)))

            : "", //Table-AddressDetail ;Field-current_town

          City_Address: _address_detail.current_city

            ? String(removeSpecialCharacters(_address_detail.current_city))

            : "", //Table-AddressDetail ;Field-current_city

          State_Address: _address_detail.current_state

            ? String(removeSpecialCharacters(_address_detail.current_state))

            : "", //Table-AddressDetail ;Field-current_state

          Pin_Address: _address_detail.current_pincode

            ? String(_address_detail.current_pincode)

            : "", //Table-AddressDetail ;Field-current_pincode

          State_Code: state_pin

            ? String(state_pin.state_code).padStart(2, "0")

            : "", //Table-StatePin ;Field-State_code(mandatory two digits - 01,02,...0X)

          Sub_District_Address: state_pin ? String(state_pin.district) : "", //Table-StatePin ;Field-District

          District_Address: state_pin ? String(state_pin.district) : "", //Table-StatePin ;Field-District

          Area_Address: "",

          pr_Line1_Address: removeSlash(_address_detail.additional_flat_no_building_name)

            ? removeSlash(String(_address_detail.additional_flat_no_building_name))

            : "", //Table-AddressDetail ;Field-additional_flat_no_building_name

          pr_Line2_Address: removeSlash(_address_detail.additional_street_area_locality)

            ? removeSlash(String(_address_detail.additional_street_area_locality))

            : "", //Table-AddressDetail ;Field-additional_street_area_locality

          pr_Line3_Address: removeSlash(_address_detail.additional_town)

            ? removeSlash(String(_address_detail.additional_town))

            : "", //Table-AddressDetail ;Field-additional_town

          pr_City_Address: _address_detail.additional_city

            ? String(_address_detail.additional_city)

            : "", //Table-AddressDetail ;Field-additional_city

          pr_State_Address: _address_detail.additional_state

            ? String(_address_detail.additional_state)

            : "", //Table-AddressDetail ;Field-additional_state

          pr_Pin_Address: _address_detail.additional_pincode

            ? String(_address_detail.additional_pincode)

            : "", //Table-AddressDetail ;Field-additional_pincode

          pr_District_Address: additional_state_pin

            ? String(additional_state_pin.district)

            : "", //Table-StatePin ;Field-District

          pr_Sub_District: additional_state_pin

            ? String(additional_state_pin.district)

            : "", //Table-StatePin ;Field-District

          pr_Area: "",

          Phone_Number: _applicant.mobile_number

            ? String(_applicant.mobile_number)

            : "", //Table-ApplicantDetail ;Field-mobile_number

          Marital_Status: _personal_detail.marital_status

            ? String(_personal_detail.marital_status)

            : "", //Table-PersonalDetail ;Field-marital_ststus

          Religion: _personal_detail.religion

            ? String(_personal_detail.religion)

            : "", //Table-PersonalDetail ;Field-religion

               Caste:_applicant?.is_primary?_personal_detail.caste

              ? String(_personal_detail.caste)

              : "":"",    // here working ** check

          Preferred_Language: _personal_detail.preferred_language

            ? String(_personal_detail.preferred_language)

            : "", //Table-PersonalDetail ;Field-preferred_language

          Disability: "",

          Add_On_Proof: "",

            Relation_With_Main_Applicant:_applicant?.is_primary?"":_personal_detail?.relation_with_main_applicant || "",

          PAN_api:_personal_detail?.pan_response || "",

            PAN: (_work_income_detail.pan_number && _work_income_detail.pan_number?.length && !["Null","null","NULL"].includes(_work_income_detail.pan_number?.trim()))? String(_work_income_detail.pan_number):"", //either Table-PersonalDetail ;Field-if id_type=PAN then id_number or table-WorkIncomeDetail ;Field-PAN Number

          isPanVerified: _personal_detail.is_pan_verified ? "true" : "false", // Table-PersonalDetail ;Field-is_pan_verified

          //after discussion with mayank if pan enter then false else true 5 jun 2024

          Form_60: _work_income_detail.pan_number ? "false" : "true", // Form60 will be the inverse of is_pan_verified // Mayank told me to do this // As per CR table-WorkIncomeDetail, dropdown form 60

          Applicant_Flag: _applicant.is_primary

            ? String("primary applicant")

            : "co applicant", //Table-ApplicantDetail ;Field-applicant_type = primary/co applicant

          driving_LC:

            _personal_detail.id_type == "Driving license"

              ? String(_personal_detail.id_number)

              : "", //Table-PersonalDetail ;Field-if (id_type=driving license then id_number|| address_type=driving license then address_proof_number)

          voterID:

            _personal_detail.id_type == "Voter"

              ? String(_personal_detail.id_number)

              : "", //Table-PersonalDetail ;Field-if (id_type=voter then id_number|| address_type=voter then address_proof_number)

          passpost:

            _personal_detail.id_type == "Passport"

              ? String(_personal_detail.id_number)

              : "", //Table-PersonalDetail ;Field-if (id_type=passport then id_number|| address_type=passport then address_proof_number)

          rationCard: "",

          is_Whatsapp_Mobile_Number: false, // Default is false as per Mayank

          CKYC_Number: _personal_detail.ckyc_number ? String(_personal_detail.ckyc_number) : "", // Table-PersonalDetail ;Field-ckyc_number,

          Type_of_Constitution: "Individual", //Default

          Non_Individual_ref_no: "",

          Address_for_Correspondence: "Current Residence", //As per CR

          Nationality_Residential_Status: "Resident Indian", //Default

          Number_of_Dependents: _work_income_detail.otp

            ? String(_work_income_detail.no_of_dependents)

            : "", //Table-WorkIncomeDetail ;Field-no_of_dependents

          Type_of_Applicant: "Individual", //Default

          Verification_Flag: "",

          How_would_you_like_to_proceed:

            _personal_detail.how_would_you_like_to_proceed

              ? String(_personal_detail.how_would_you_like_to_proceed)

              : "", //Table-PersonalDetail ;Field-how_would_you_like_to_proceed

          Select_ID_Type: _personal_detail.id_type

            ? String(_personal_detail.id_type)

            : "", //Table-PersonalDetail ;Field-id_type

          Enter_ID_number: _personal_detail.id_number

            ? String(_personal_detail.id_number)

            : "", //Table-PersonalDetail ;Field-id_proof_number

          Select_Address_Proof: _personal_detail.selected_address_proof

            ? String(_personal_detail.selected_address_proof)

            : "", //Table-PersonalDetail ;Field-select_address_proof

          Enter_Address_Proof_Number: _personal_detail.address_proof_number

            ? String(_personal_detail.address_proof_number)

            : "", //Table-PersonalDetail ;Field-address_proof_number

          Email_Verified: _personal_detail.is_email_verified

            ? String(_personal_detail.is_email_verified)

            : "", //Table-PersonalDetail ;Field-is_email_verified

          Email_Verified_TimeStamp: _personal_detail.email_otp_send_on

            ? String(_personal_detail.email_otp_send_on)

            : "", //Table-PersonalDetail ;Field-email_otp_send_on

          Mobile_Number_Verified: _applicant.is_mobile_verified

            ? String(_applicant.is_mobile_verified)

            : "", //Table-ApplicantDetail ;Field-is_mobile_verified

          Mobile_Verified_TimeStamp: _applicant.otp_send_on

            ? String(_applicant.otp_send_on)

            : "", //Table-ApplicantDetail ;Field-otp_send_on

          Existing_Customer: _applicant.existing_customer_is_existing_customer

            ? String(_applicant.existing_customer_is_existing_customer)

            : "", //Table-ApplicantDetail ;Field-existing_customer_is_existing_customer

          Existing_Customer_PreApproved_Limit:

            _applicant.existing_customer_pre_approved_amount

              ? String(_applicant.existing_customer_pre_approved_amount)

              : "", //Table-ApplicantDetail ;Field-existing_customer_pre_approved_amount

          Current_Address_Same_As_Above: "yes", //Table-AddressDetail ;Field-dump->permanent_address_same_as_current

          Type_of_Residence: _address_detail.current_type_of_residence

            ? String(_address_detail.current_type_of_residence)

            : "", // table - AddressDetail, field - current_type_of_residence

          Number_of_Years_Residing:

            _address_detail.current_no_of_year_residing

              ? String(_address_detail.current_no_of_year_residing)

              : "", //Table-AddressDetail ;Field-current_no_of_year_residing

          Communication_Address:

            _address_detail.additional_type_of_residence ==

            "Communication Address"

              ? `${_address_detail.additional_flat_no_building_name} ${_address_detail.additional_street_area_locality} ${_address_detail.current_town} ${_address_detail.current_landmark}`

              : "", //Table-AddressDetail ;Field-permanent address

          pr_Type_of_Residence: "",

          pr_Number_of_Years_Residing:

            _address_detail.additional_no_of_year_residing

              ? String(_address_detail.additional_no_of_year_residing)

              : "", //Table-AddressDetail ;Field-additional_no_of_year_residing

          pr_Communication_Address: "",

          Test_Field_1: _personal_detail.cibil_s3_paths?.url

            ? String(_personal_detail.cibil_s3_paths?.url.split("/").pop())

            : "", //Table-PersonalDetail ;Field-cibil_s3_paths

          Test_Field_2: _personal_detail

            .account_aggregator_response_fetch_analytics_json?.url

            ? String(

                _personal_detail.account_aggregator_response_fetch_analytics_json?.url

                  .split("/")

                  .pop()

              )

            : "",

          Test_Field_3: "",

          Test_Field_4: "",

          Test_Field_5: "",

        },

        Employment_Profile: {

          Applicant_Profile: _work_income_detail.profession

              ? _work_income_detail.profession=='Self Employed' ? 'Self Employed' : String(_work_income_detail.profession)

              : "", //Table-WorkIncomeDetail ;Field-profession

          Company_Name: _work_income_detail.company_name

            ? String(_work_income_detail.company_name)

            : "", //Table-WorkIncomeDetail ;Field-company_name

          Profile: "",

          Working_Since: _work_income_detail.working_since

            ? String(_work_income_detail.working_since)

            : "", //Table-WorkIncomeDetail ;Field-working_since (to be calculated)

          Number_Of_People_In_Business: "",

          State: _work_income_detail.state

            ? String(_work_income_detail.state)

            : "", //Table-WorkIncomeDetail ;Field-state

          District: "", //"JAIPUR",//Table-StatePin ;Field-District

          City: _work_income_detail.city

            ? String(_work_income_detail.city)

            : "", //Table-WorkIncomeDetail ;Field-city

          Pin_Code: _work_income_detail.pincode

            ? String(_work_income_detail.pincode)

            : "", //Table-WorkIncomeDetail ;Field-pincode

          Address_Line1: removeSlash(_work_income_detail.flat_no_building_name)

            ? removeSlash(String(_work_income_detail.flat_no_building_name))

            : "", //Table-WorkIncomeDetail ;Field-flat_no_building_name

          Address_Line2: removeSlash(_work_income_detail.street_area_locality)

            ? removeSlash(String(_work_income_detail.street_area_locality))

            : "", //Table-WorkIncomeDetail ;Field-street_area_locality

          UAN: _work_income_detail.pf_uan

            ? String(_work_income_detail.pf_uan)

            : "", //Table-WorkIncomeDetail ;Field-pf_uan

          Business_Name: _work_income_detail.business_name

            ? String(_work_income_detail.business_name)

            : "", //Table-WorkIncomeDetail ;Field-business_name

          Industries: _work_income_detail.industries

            ? String(_work_income_detail.industries)

            : "", //Table-WorkIncomeDetail ;Field-industries

          GST_Numbers: _work_income_detail.gst_number

            ? String(_work_income_detail.gst_number)

            : "", //Table-WorkIncomeDetail ;Field-gst_number

        },

        Income_Details: {

          Income_Type: _work_income_detail.mode_of_salary

            ? String(_work_income_detail.mode_of_salary)

            : "", // work and Income detail -> Mode of salary

          Income_Source: "",

            Monthly_Income: _work_income_detail.salary_per_month || _work_income_detail.monthly_income || "",


          Monthly_EMI: _work_income_detail.ongoing_emi

            ? String(_work_income_detail.ongoing_emi)

            : "", //Table-WorkIncomeDetail ;Field-ongoing_emi

          Monthly_Insurance: "",

          Total_Family_Obligation: "",

          Total_Montly_Obligation: "",

          Number_of_Current_Loans: _work_income_detail.no_current_loan

            ? String(_work_income_detail.no_current_loan)

            : "", //Table-WorkIncomeDetail ;Field-no_current_loan

          Number_of_Dependents: _work_income_detail.no_of_dependents

            ? String(_work_income_detail.no_of_dependents)

            : "", //Table-WorkIncomeDetail ;Field-no_of_dependents

        },

        EKYC_Details: ekyc_body,

        BRE1Details: {

          Red_Amber_Green: displayData ? displayData.red_amber_green : "",

          Score_customer_score_internal: displayData ? displayData.Score : "",

          Api_response_code: displayData ? displayData.Api_response_code : "",

          Risk_Category: displayData ? displayData.Risk_Category : "",

          Bureau_Type: displayData ? displayData.Bureau_Type : "",

          Bureau_Score: displayData ? displayData.Bureau_Score : "",

          Invocation_type: displayData ? displayData.Invocation_type : "",

          aws_request_id: displayData ? displayData.aws_request_id : "",

          time_stamp: displayData ? displayData.time_stamp : "",

          Total_Loan_Amount_Sanctioned_Guarantor_Loan_to_be_excluded:

            displayData

              ? displayData[

                  "Total_Loan_Amount_Sanctioned-_Guarantor_Loan_to_be_excluded."

                ]

              : "",

          Current_Balance_Guarantor_Loan_to_be_excluded: displayData

            ? displayData["Current_Balance-_Guarantor_Loan_To_be_excluded"]

            : "",

          No_of_Active_Accounts: displayData

            ? displayData["No._of_Active_Accounts"]

            : "",

          No_of_Overdue_Accounts: displayData

            ? displayData["No._of_Overdue_Accounts"]

            : "",

          Total_overdue_Amount: displayData

            ? displayData.Total_overdue_Amount

            : "",

          New_Delinquent_Accounts_in_last_6_Months: displayData

            ? displayData["New_Delinquent_Account(s)_in_last_6_Months"]

            : "",

          No_of_Loan_Accounts_running_without_DPD: displayData

            ? displayData["No_of_Loan_Accounts_running_without_DPD"]

            : "",

          No_of_Loan_Account_closed_without_DPD: displayData

            ? displayData["No._of_Loan_Account_closed_without_DPD"]

            : "",

          No_of_Loans_Closed_with_Writeoff_Setlled_DBT_Restructured_SMA_LOS:

            displayData

              ? displayData[

                  "No._of_Loans_Closed_with_Writeoff,_Setlled,DBT,_Restructured,SMA,_LOS"

                ]

              : "",

          No_of_Enquiries_of_Housing_Property_Loan_in_last_one_year:

            displayData

              ? displayData[

                  "No._of_Enquiries_of_Housing/Property_Loan_in_last_one_year"

                ]

              : "",

          Eligibility_Amount: displayData

            ? displayData.Eligibility_Amount

            : "",

          L_T_Charges: displayData ? displayData["L&T_Charges"] : "",

          Extra1: displayData ? displayData.Extra1 : "",

          Extra2: displayData ? displayData.Extra2 : "",

          Extra3: displayData ? displayData.Extra3 : "",

          Extra4: displayData ? displayData.Extra4 : "",

 

          Dedupe_DPD_History: String(_dedupe?.Dedupe_DPD_History) ?? "",

          Dedupe_Loan_Status: _dedupe?.Dedupe_Loan_Status ?? "",

          Dedupe_Customer_Type: _dedupe?.Dedupe_Customer_Type ?? "",

 

          Out_Of_Geographic_Limit: displayData?.Out_Of_Geographic_Limit ?? "",

          Proposed_LTV: displayData?.Proposed_LTV ?? "",

          Proposed_Foir: displayData?.Proposed_Foir ?? "",

          Offer_Expiry_Date: displayData?.Offer_Expiry_Date ?? "",

          Offer_Generation_Date: displayData?.Offer_Generation_Date ?? "",

 


            PAN_Number: (_personal_detail.pan_data && _personal_detail.pan_data?.length && !["Null","null"].includes(_personal_detail.pan_data?.trim()))? String(_personal_detail.pan_data):"", //either Table-PersonalDetail ;Field-if id_type=PAN then id_number or table-WorkIncomeDetail ;Field-PAN Number
          PAN_Name_on_card: _personal_detail?.pan_nameOncard ?? "",

          is_pan_verified: _personal_detail?.is_pan_verified ?? "",

          PAN_aadhaarSeedingStatus:

            getAadharSeedingStatus(_personal_detail?.pan_aadhaarSeedingStatus),

          pan_match_with_bureau:

            _personal_detail?.pan_match_with_bureau ?? "",

          pan_name_match_percent:

            _personal_detail?.pan_name_match_percent ?? "",

 

          email_match_with_bureau: displayData

            ? displayData["rule_value/rule_name"] ?? ""

            : "",

 

          voter_id_EPIC_No: _voter ? _voter["EPIC No."] ?? "" : "",

          is_Voterid_verified: _voter?.is_Voterid_verified ?? "",

          voter_id_Full_Name: _voter?.name ?? "",

          voter_id_Name_of_Relative: _voter?.rlnName ?? "",

          voter_id_Relationship: _voter?.rlnType ?? "",

          voter_id_Gender: _voter?.gender ?? "",

          voter_id_Age: _voter?.age ?? "",

 

          Driving_License_Number: _dl?.result?.dlNumber ?? "",

          is_DL_Verified: _dl?.result?.is_DL_Verified ?? "",

          DL_Name: _dl?.result?.name ?? "",

          DL_Father_Husband_Name: _dl?.result?.["father/husband"] ?? "",

          DL_Date_of_Birth: _dl?.result?.dob ?? "",

          DL_Present_Address:

             "",

          DL_Permanent_Address:

          "",

 

          is_UAN_verified: _uan?.summary?.is_UAN_verified ?? "",

          UAN_minimumWorkExperienceInMonths:

            _uan?.summary?.LastEmployer?.minimumWorkExperienceInMonths ?? "",

          UAN_lastEmployer: _uan?.summary?.LastEmployer?.employerName ?? "",

          UAN_employerName: _uan?.summary?.LastEmployer?.employerName ?? "",

          UAN_startMonthYear:

            _uan?.summary?.LastEmployer?.startMonthYear ?? "",

          UAN_lastMonthYear: _uan?.summary?.LastEmployer?.lastMonthYear ?? "",

          UAN_vintageInMonths:

            _uan?.summary?.LastEmployer?.vintageInMonths ?? "",

 

          is_GST_verified: _gst?.is_GST_verified ?? "",

          GST_email: _gst?.email ?? "",

          GST_mobNum: _gst?.mobNum ?? "",

          GST_name: _gst?.name ?? "",

          GST_stjCd: _gst?.stjCd ?? "",

          GST_lstupdt: _gst?.lstupdt ?? "",

          GST_gstin: _gst?.gstin ?? "",

          GST_ctjCd: _gst?.ctjCd ?? "",

          GST_stj: _gst?.stj ?? "",

          GST_dty: _gst?.dty ?? "",

          GST_cxdt: _gst?.cxdt ?? "",

          GST_ctb: _gst?.ctb ?? "",

          GST_sts: _gst?.sts ?? "",

          GST_lgnm: _gst?.lgnm ?? "",

          GST_ctj: _gst?.ctj ?? "",

 

          Voter_Name_Match_Percentage:

            displayData?.Voter_Name_Match_Percentage ?? "",

 

          DL_Name_Match_Percentage:

            displayData?.DL_Name_Match_Percentage ?? "",

 

          UAN_Name_Match_Percentage:

            displayData?.UAN_Name_Match_Percentage ?? "",

 

          GST_Name_Match_Percentage:

            displayData?.GST_Name_Match_Percentage ?? "",

        },

        BankingDetails: {

          Account_Name: final_banking_detail?.Account_Name || "", //Table-BankingDetail ;Field-account_holder_name

          Account_Number: final_banking_detail?.Account_Number || "", //Table-BankingDetail ;Field-account_number

          ISFC: final_banking_detail?.ISFC || "", //Table-BankingDetail ;Field-ifsc_code

          Account_Validated: "true",

          AA_Successful_Status: String(

            _personal_detail?.account_aggregator_response_tracking_status

              ?.status ?? ""

          ), //API_Name - Get tracking status ;Param - status

          Current_Balance: String(

            _personal_detail?.account_aggregator_response_fetch_analytics_json

              ?.Summary?.currentBalance ?? ""

          ), //API_Name - Fetch Analytics (JSON) ; Param - Summary -> currentBalance

          AA_Status: String(

            _personal_detail?.account_aggregator_response_tracking_status

              ?.status ?? ""

          ), //API_Name - Fetch Analytics (JSON) ; Param - Summary -> status

          Reference_ID: String(

            _personal_detail?.account_aggregator_response_initiate_by_phone

              ?.referenceId ?? ""

          ), //API_Name - Initiate by phone number ; param - referenceId

          Tracking_id: String(

            _personal_detail?.account_aggregator_response_initiate_by_phone

              ?.trackingId ?? ""

          ), //API_Name - Initiate by phone number ; param - trackingId

          AA_totalAccounts: String(

            _personal_detail?.account_aggregator_response_fetch_analytics_json

              ?.totalAccounts ?? ""

          ), //API_Name - Fetch Analytics (JSON) ; param - totalAccounts

          AA_creditDebitRatio: String(

            _personal_detail?.account_aggregator_response_fetch_analytics_json

              ?.creditDebitRatio ?? ""

          ), //API_Name - Fetch Analytics (JSON) ; param - creditDebitRatio

          AA_avgEodBalance: String(

            _personal_detail?.account_aggregator_response_fetch_analytics_json

              ?.avgEodBalance ?? ""

          ), //API_Name - Fetch Analytics (JSON) ; param - avgEodBalance

          AA_varianceOfBalance: String(

            _personal_detail?.account_aggregator_response_fetch_analytics_json

              ?.varianceOfBalance ?? ""

          ), //API_Name - Fetch Analytics (JSON) ; param - varianceOfBalance

          AA_stdDeviationOfBalance: String(

            _personal_detail?.account_aggregator_response_fetch_analytics_json

              ?.stdDeviationOfBalance ?? ""

          ), //API_Name - Fetch Analytics (JSON) ; param - stdDeviationOfBalance

          AA_closingBalance: String(

            _personal_detail?.account_aggregator_response_fetch_analytics_json

              ?.closingBalance ?? ""

          ), //API_Name - Fetch Analytics (JSON) ; param - closingBalance

          AA_minimumEodBalance: String(

            _personal_detail?.account_aggregator_response_fetch_analytics_json

              ?.minimumEodBalance ?? ""

          ), //API_Name - Fetch Analytics (JSON) ; param - minimumEodBalance

          AA_maximumEodBalance: String(

            _personal_detail?.account_aggregator_response_fetch_analytics_json

              ?.maximumEodBalance ?? ""

          ), //API_Name - Fetch Analytics (JSON) ; param - maximumEodBalance

          AA_totalCreditTxn: String(

            _personal_detail?.account_aggregator_response_fetch_analytics_json

              ?.totalCreditTxn ?? ""

          ), //API_Name - Fetch Analytics (JSON) ; param - totalCreditTxn

          AA_totalCreditAmount: String(

            _personal_detail?.account_aggregator_response_fetch_analytics_json

              ?.totalCreditAmount ?? ""

          ), //API_Name - Fetch Analytics (JSON) ; param - totalCreditAmount

          AA_avgCreditAmount: String(

            _personal_detail?.account_aggregator_response_fetch_analytics_json

              ?.avgCreditAmount ?? ""

          ), //API_Name - Fetch Analytics (JSON) ; param - avgCreditAmount

          AA_totalDebitTxn: String(

            _personal_detail?.account_aggregator_response_fetch_analytics_json

              ?.totalDebitTxn ?? ""

          ), //API_Name - Fetch Analytics (JSON) ; param - totalDebitTxn

          AA_totalDebitAmount: String(

            _personal_detail?.account_aggregator_response_fetch_analytics_json

              ?.totalDebitAmount ?? ""

          ), //API_Name - Fetch Analytics (JSON) ; param - totalDebitAmount

          AA_avgDebitAmount: String(

            _personal_detail?.account_aggregator_response_fetch_analytics_json

              ?.avgDebitAmount ?? ""

          ), //API_Name - Fetch Analytics (JSON) ; param - avgDebitAmount

          AA_minimumCreditAmount: String(

            _personal_detail?.account_aggregator_response_fetch_analytics_json

              ?.minimumCreditAmount ?? ""

          ), //API_Name - Fetch Analytics (JSON) ; param - minimumCreditAmount

          AA_maximumCreditAmount: String(

            _personal_detail?.account_aggregator_response_fetch_analytics_json

              ?.maximumCreditAmount ?? ""

          ), //API_Name - Fetch Analytics (JSON) ; param - maximumCreditAmount

          AA_minimumDebitAmount: String(

            _personal_detail?.account_aggregator_response_fetch_analytics_json

              ?.minimumDebitAmount ?? ""

          ), //API_Name - Fetch Analytics (JSON) ; param - minimumDebitAmount

          AA_maximumDebitAmount: String(

            _personal_detail?.account_aggregator_response_fetch_analytics_json

              ?.maximumDebitAmount ?? ""

          ), //API_Name - Fetch Analytics (JSON) ; param - maximumDebitAmount

          AA_totalCreditDebitAmount: String(

            _personal_detail?.account_aggregator_response_fetch_analytics_json

              ?.totalCreditDebitAmount ?? ""

          ), //API_Name - Fetch Analytics (JSON) ; param - totalCreditDebitAmount

          AA_surplusAmount: String(

            _personal_detail?.account_aggregator_response_fetch_analytics_json

              ?.surplusAmount ?? ""

          ), //API_Name - Fetch Analytics (JSON) ; param - surplusAmount

          AA_averageSurplusAmount: String(

            _personal_detail?.account_aggregator_response_fetch_analytics_json

              ?.averageSurplusAmount ?? ""

          ), //API_Name - Fetch Analytics (JSON) ; param - averageSurplusAmount

          AA_totalCreditTxnLast90Days: String(

            _personal_detail?.account_aggregator_response_fetch_analytics_json

              ?.totalCreditTxnLast90Days ?? ""

          ), //API_Name - Fetch Analytics (JSON) ; param - totalCreditTxnLast90Days

          AA_totalDebitTxnLast90Days: String(

            _personal_detail?.account_aggregator_response_fetch_analytics_json

              ?.totalDebitTxnLast90Days ?? ""

          ), //API_Name - Fetch Analytics (JSON) ; param - totalDebitTxnLast90Days

          AA_ratioOfTotalCreditTxnLast30to60Days: String(

            _personal_detail?.account_aggregator_response_fetch_analytics_json

              ?.ratioOfTotalCreditTxnLast30to60Days ?? ""

          ), //API_Name - Fetch Analytics (JSON) ; param - ratioOfTotalCreditTxnLast30to60Days

          AA_ratioOfTotalCreditTxnLast30To90Days: String(

            _personal_detail?.account_aggregator_response_fetch_analytics_json

              ?.ratioOfTotalCreditTxnLast30To90Days ?? ""

          ), //API_Name - Fetch Analytics (JSON) ; param - ratioOfTotalCreditTxnLast30To90Days

          AA_creditAmountLast90Days: String(

            _personal_detail?.account_aggregator_response_fetch_analytics_json

              ?.creditAmountLast90Days ?? ""

          ), //API_Name - Fetch Analytics (JSON) ; param - creditAmountLast90Days

          AA_totalDebitTxnLast180Days: String(

            _personal_detail?.account_aggregator_response_fetch_analytics_json

              ?.totalDebitTxnLast180Days ?? ""

          ), //API_Name - Fetch Analytics (JSON) ; param - totalDebitTxnLast180Days

          AA_avgEodBalanceLast90Days: String(

            _personal_detail?.account_aggregator_response_fetch_analytics_json

              ?.avgEodBalanceLast90Days ?? ""

          ), //API_Name - Fetch Analytics (JSON) ; param - avgEodBalanceLast90Days

          AA_avgEodBalanceLast180Days: String(

            _personal_detail?.account_aggregator_response_fetch_analytics_json

              ?.avgEodBalanceLast180Days ?? ""

          ), //API_Name - Fetch Analytics (JSON) ; param - avgEodBalanceLast180Days

          AA_avgEodBalance180to270Days: String(

            _personal_detail?.account_aggregator_response_fetch_analytics_json

              ?.avgEodBalance180to270Days ?? ""

          ), //API_Name - Fetch Analytics (JSON) ; param - avgEodBalance180to270Days

          AA_avgEodBalance270to365Days: String(

            _personal_detail?.account_aggregator_response_fetch_analytics_json

              ?.avgEodBalance270to365Days ?? ""

          ), //API_Name - Fetch Analytics (JSON) ; param - avgEodBalance270to365Days

          AA_ratioOfAvgEodBalance0to90vs90to180: String(

            _personal_detail?.account_aggregator_response_fetch_analytics_json

              ?.ratioOfAvgEodBalance0to90vs90to180 ?? ""

          ), //API_Name - Fetch Analytics (JSON) ; param - ratioOfAvgEodBalance0to90vs90to180

          AA_minEodBalanceLast90Days: String(

            _personal_detail?.account_aggregator_response_fetch_analytics_json

              ?.minEodBalanceLast90Days ?? ""

          ), //API_Name - Fetch Analytics (JSON) ; param - minEodBalanceLast90Days

          AA_PhoneNumber: String(

            _personal_detail?.account_aggregator_response_fetch_analytics_json

              ?.data?.Profile?.Holders?.mobile ?? ""

          ), //API_Name - Fetch Analytics (JSON) ; Param - data -> Profile -> Holders -> Holder -> mobile

 

          AA_ReferenceID: String(

            _personal_detail?.account_aggregator_response_initiate_by_phone

              ?.referenceId ?? ""

          ), //API_Name - Initiate by phone number ; param - referenceId

          AA_TrackingID: String(

            _personal_detail?.account_aggregator_response_initiate_by_phone

              ?.trackingId ?? ""

          ), //API_Name - Initiate by phone number ; param - trackingId

 

          AA_excel_Analytics: String(

            _personal_detail

              ?.account_aggregator_response_get_excel_data_by_tracking_id

              ?.fetch_url ?? ""

          ), //S3 Link

          AA_pdf_bankhistory: String(

            _personal_detail

              ?.account_aggregator_response_get_json_data_by_tracking_id

              ?.fetch_url ?? ""

          ), //S3 Link

 

          BankID_Fipid: String(

            _personal_detail?.account_aggregator_response_fetch_analytics_json

              ?.fipId ?? ""

          ), //API_Name - Fetch Analytics (JSON) ; Param - fipId

          Bank_Name: _personal_detail?.account_aggregator_response_fetch_analytics_json    // ** NOW HERE

          ?.data?.type?String(

            ifGreaterThan50(_personal_detail?.account_aggregator_response_fetch_analytics_json

              ?.data?.type)

          ):"", //API_Name - Fetch Analytics (JSON) ; Param - data -> fipName

          Account_Type: String(

            _personal_detail?.account_aggregator_response_fetch_analytics_json

              ?.type ?? ""

          ), //API_Name - Fetch Analytics (JSON) ; Param - data -> type

          fitype: String(

            _personal_detail?.account_aggregator_response_fetch_analytics_json

              ?.fiType ?? ""

          ), //API_Name - Fetch Analytics (JSON) ; Param - fiType

          bank: String(

            _personal_detail?.account_aggregator_response_fetch_analytics_json

              ?.data?.fipName ?? ""

          ), //API_Name - Fetch Analytics (JSON) ; Param - data -> fipName

          linkedAccRef: String(

            _personal_detail?.account_aggregator_response_fetch_analytics_json

              ?.data?.linkedAccRef ?? ""

          ), //API_Name - Fetch Analytics (JSON) ; Param - data -> linkedAccRef

          AccountHolder_Name: String(

            _personal_detail?.account_aggregator_response_fetch_analytics_json

              ?.data?.Profile?.Holders?.Holder?.name ?? ""

          ), //API_Name - Fetch Analytics (JSON) ; Param - data -> Profile -> Holders -> Holder -> name

          mobile: String(

            _personal_detail?.account_aggregator_response_fetch_analytics_json

              ?.data?.Profile?.Holders?.Holder?.mobile ?? ""

          ), //API_Name - Fetch Analytics (JSON) ; Param - data -> Profile -> Holders -> Holder -> mobile

          landline: String(

            _personal_detail?.account_aggregator_response_fetch_analytics_json

              ?.data?.Profile?.Holders?.Holder?.landline ?? ""

          ), //API_Name - Fetch Analytics (JSON) ; Param - data -> Profile -> Holders -> Holder -> landline

          address: String(

            _personal_detail?.account_aggregator_response_fetch_analytics_json

              ?.data?.Profile?.Holders?.Holder?.address ?? ""

          ), //API_Name - Fetch Analytics (JSON) ; Param - data -> Profile -> Holders -> Holder -> address

          email: String(

            _personal_detail?.account_aggregator_response_fetch_analytics_json

              ?.data?.Profile?.Holders?.Holder?.email ?? ""

          ), //API_Name - Fetch Analytics (JSON) ; Param - data -> Profile -> Holders -> Holder -> email

          ckycCompliance: String(

            _personal_detail?.account_aggregator_response_fetch_analytics_json

              ?.data?.Profile?.Holders?.Holder?.ckycCompliance ?? ""

          ), //API_Name - Fetch Analytics (JSON) ; Param - data -> Profile -> Holders -> Holder -> ckycCompliance

          Dob: String(

            _personal_detail?.account_aggregator_response_fetch_analytics_json

              ?.data?.Profile?.Holders?.Holder?.Dob ?? ""

          ), //API_Name - Fetch Analytics (JSON) ; Param - data -> Profile -> Holders -> Holder -> Dob

          Nominee: String(

            _personal_detail?.account_aggregator_response_fetch_analytics_json

              ?.data?.Profile?.Holders?.Holder?.Nominee ?? ""

          ), //API_Name - Fetch Analytics (JSON) ; Param - data -> Profile -> Holders -> Holder -> Nominee

          PAN: String(

            _personal_detail?.account_aggregator_response_fetch_analytics_json

              ?.data?.Profile?.Holders?.Holder?.PAN ?? ""

          ), //API_Name - Fetch Analytics (JSON) ; Param - data -> Profile -> Holders -> Holder -> PAN

          Penny_response: String(

            final_banking_detail?.result?.bankTransfer?.response ?? ""

          ), // Param - Bank transfer -> response

          Penny_Beneficiary_name: String(

            final_banking_detail?.essentials?.beneficiaryName ?? ""

          ), //Table- ;Field-dump->essential->beneficiaryName

          Penny_active: is_penny_drop ? "yes" : "", //Default if penny drop is used

        }, //Table-BankingDetails ;Field-account_aggregator_response

        UploadScreenDetails: {

          Face_Match_or_Face_Liveliness: "Face_Match", //

          Face_Match_With_ID_Proof_Check: "", //API Response

          POS_Photo_Match_ID_Percentage: "", //API Response

          Face_Match_With_Address_Proof_Check: "", //API Response

          POS_Photo_Match_Address_Proof_Percentage: "", //API Response

          Digital_OSV: "Yes",

        },

      };

      applicant_list.push(_push_body);

    }

 

    let Salutation = "";

    if (primary_personal_detail.gender === "Male") {

      Salutation = "Mr.";

    } else if (primary_personal_detail.gender === "Female") {

      Salutation = primary_personal_detail.marital_status ? "Mrs." : "Ms.";

    } else if (primary_personal_detail.gender === "Third Gender") {

      Salutation = "Mr.";

    } else {

      Salutation = "Mr.";

    }

 

    let instrument_lnt = "UPI";

    if (

      l_n_t_paid.method == "Online" &&

      l_n_t_paid.status == "Completed" &&

      (l_n_t_paid.payment_link != null || l_n_t_paid.payment_link != "")

    ) {

      instrument_lnt = "Electronic Payment";

    } else if (l_n_t_paid.method == "Cash") {

      instrument_lnt = "Cash";

    }

    let formattedDate = "";

    if (l_n_t_paid.airpay_verify_transaction_time) {

      const dateParts = l_n_t_paid.airpay_verify_transaction_time.split(" ");

      const [day, month, year] = dateParts[0].split("-");

      formattedDate = `${year}-${month}-${day}`;

    }

 

    // Main SFDC push body

 

    let service_query_sfdc_submit_pwa;

    let SERVICE_QUERY_PWALO_ApplicantList = [];

    if (

      lead.service_query_sfdc_submit_pwa &&

      lead.service_query_sfdc_submit_pwa?.PWALO_ApplicantList &&

      lead.service_query_sfdc_submit_pwa?.Status != "Error"

    ) {

      service_query_sfdc_submit_pwa = lead.service_query_sfdc_submit_pwa;

    } else {

      for (let app = 0; app < applicant_list.length; app++) {

        // if(applicant_list[app].is_push === false){

 

        let _push_body = {

          Token2: token_2,

          Token1: token_1,

					Caste:primary_personal_detail?.caste || "",

          Application_Id: lead.salesforce_application_id,

          PWALO_OPP_Id: lead.salesforce_opp_id,

          Applicant_Type: lead.applicant_type,

          LeadDetails: {

            Salutation: String(Salutation), // Logic- Gender = male-> Mr. , Gender = Female + Unmarried -> Ms. , gender = Female + Married -> Mrs.

            Lead_Code: lead.lead_code ? String(lead.lead_code) : "",

            //"Lead_Code"             :    "",

            Customer_First_Name: primary_applicant.first_name, //Table-ApplicantDetail ;Field-first_name

            Customer_Last_Name: primary_applicant.last_name

              ? primary_applicant.last_name

              : primary_applicant.first_name, //Table-ApplicantDetail ;Field-last_name

            Mobile_Number: primary_applicant.mobile_number, //Table-ApplicantDetail ;Field-mobile_number

            Occupations: primary_work_income.profession

              ? String(primary_work_income.profession) === "Self Employed"

                ? "Self employed"

                : String(primary_work_income.profession)

              : "",

            // "Occupations"                       : primary_work_income.profession ? String(primary_work_income.profession) : "",//Table-WorkIncomeDetail ;Field-profession

            //  "OTP"                               : primary_applicant.otp ? String(primary_applicant.otp) : "" ,//Table-ApplicantDetail ;Field-otp

          OTP: primary_applicant.otp ? String(primary_applicant.otp) : "",

              iTrustLeadId:lead?.id,
            Purpose_Of_Loan: lead.purpose_of_loan

              ? String(lead.purpose_of_loan)

              : "", //Table-Lead ;Field-purpose_of_loan

            Latitude: lead.geo_lat ? String(lead.geo_lat) : "", // Lat of Customer POS photo     - DEFUALT PASSED FOR NOW

            Longitude: lead.geo_long ? String(lead.geo_long) : "", // long of Customer POS photo    - DEFUALT PASSED FOR NOW

            Loan_Amount: lead.applied_amount

              ? String(lead.applied_amount)

              : "", //Table-Lead ;Field-applied_amount

            Customer_Location: `${primary_address_detail.current_type_of_residence} ${primary_address_detail.current_flat_no_building_name} ${primary_address_detail.current_street_area_locality} ${primary_address_detail.current_town} ${primary_address_detail.current_landmark} ${primary_address_detail.current_pincode} ${primary_address_detail.current_city} ${primary_address_detail.current_state} ${primary_address_detail.current_no_of_year_residing}`, //Table-AddressDetail ;Field-Current address

            Lead_Source: "Digital Campaign", //Default will change later

            DSA_Connector: "",

            Is_the_Property_Selected:

              property_detail.property_identification_is

                ? String(

                    property_detail.property_identification_is == "not-yet"

                      ? "No"

                      : "Yes"

                  )

                : "Yes", //Table-PropertyDetail ;Field-property_identification_is

            How_did_you_come_to_know_about_us: "PWALO", //Default

          },

          LoginLODetails: {

            Mobile: user.username, //Table-User ;Field-username

            Employee_ID: String(user?.employee_code ?? "IFSC105"),

            OTP: String(user.otp), //Table-User ;Field-otp

            OTP_Verification_Time_Stamp: user.otp_send_on, //Table-User ;Field-otp_send_on

            LO_Name: user?.first_name ?? "", //Table-User ;Field-first_name

            LO_Branch: user?.branch, //"Gurugram-1",// need to create as per shared template

            Source1_ID: "DJIO34", // need to create as per shared template

            Source2_ID: "", // need to create as per shared template

            Source3_ID: "", // need to create as per shared template

            Source4_ID: "", // need to create as per shared template

            Source5_ID: "", // need to create as per shared template

            Source6_ID: "", // need to create as per shared template

            Source1_Name: "ABC", // need to create as per shared template

            Source2_Name: "", // need to create as per shared template

            Source3_Name: "", // need to create as per shared template

            Source4_Name: "", // need to create as per shared template

            Source5_Name: "", // need to create as per shared template

            Source6_Name: "", // need to create as per shared template

          },

          BRE2Details: {

            Api_response_code: lead.bre_201_response.statuscode

              ? lead.bre_201_response.statuscode

              : "", //Table-BRE201Response ;Field-dump->statuscode

            time_stamp: lead.bre_201_response.timestamp

              ? lead.bre_201_response.timestamp

              : "", //Table-BRE201Response ;Field-timestamp

            FinalRemarks: lead.bre_201_response.finalremarks

              ? lead.bre_201_response.finalremarks

              : "", //Table-BRE201ResponseLog ;Field-dump->finalremarks

          },

          //// first applicant details to be of primary applicant

          ApplicantData: applicant_list[app],

          ReferenceDetailList: [

            {

              Name: reference_details.reference_1_full_name

                ? reference_details.reference_1_full_name

                : "", //Table-ReferenceDetails ;Field-reference_1_full_name

              Mobile_Number: reference_details.reference_1_phone_number

                ? reference_details.reference_1_phone_number

                : "", //Table-ReferenceDetails ;Field-reference_1_phone_number

              Relation_With_Customer: reference_details.reference_1_type

                ? reference_details.reference_1_type

                : "", //Table-ReferenceDetails ;Field-reference_1_type

              Address: reference_details.reference_1_address

                ? reference_details.reference_1_address

                : "", //Table-ReferenceDetails ;Field-reference_1_address

              City: reference_details.reference_1_city

                ? reference_details.reference_1_city

                : "", //Table-ReferenceDetails ;Field-reference_1_city

              Email: reference_details.reference_1_email

                ? reference_details.reference_1_email

                : "", //Table-ReferenceDetails ;Field-reference_1_email

              Pincode: reference_details.reference_1_pincode

                ? reference_details.reference_1_pincode

                : "", //Table-ReferenceDetails ;Field-reference_1_pincode

              State: reference_details.reference_1_state

                ? reference_details.reference_1_state

                : "", //Table-ReferenceDetails ;Field-reference_1_state

            },

            {

              Name: reference_details.reference_2_full_name

                ? reference_details.reference_2_full_name

                : "", //Table-ReferenceDetails ;Field-reference_2_full_name

              Mobile_Number: reference_details.reference_2_phone_number

                ? reference_details.reference_2_phone_number

                : "", //Table-ReferenceDetails ;Field-reference_2_phone_number

              Relation_With_Customer: reference_details.reference_2_type

                ? reference_details.reference_2_type

                : "", //Table-ReferenceDetails ;Field-reference_2_type

              Address: reference_details.reference_2_address

                ? reference_details.reference_2_address

                : "", //Table-ReferenceDetails ;Field-reference_2_address

              City: reference_details.reference_2_city

                ? reference_details.reference_2_city

                : "", //Table-ReferenceDetails ;Field-reference_2_city

              Email: reference_details.reference_2_email

                ? reference_details.reference_2_email

                : "", //Table-ReferenceDetails ;Field-reference_2_email

              Pincode: reference_details.reference_2_pincode

                ? reference_details.reference_2_pincode

                : "", //Table-ReferenceDetails ;Field-reference_2_pincode

              State: reference_details.reference_2_state

                ? reference_details.reference_2_state

                : "", //Table-ReferenceDetails ;Field-reference_2_state

            },

          ],

          PropertyDetails: {

            Is_Property_Identified: property_detail.property_identification_is

              ? "Yes"

              : "No", //Table-PropertyDetail ;Field-property_identification_is

            Ownership_Type: "",

            Address_Line1: removeSlash(property_detail.plot_house_flat)

              ? removeSlash(String(property_detail.plot_house_flat))

              : "", //Table-PropertyDetail ;Field-plot_house_flat

            Address_Line2: removeSlash(property_detail.project_society_colony)

              ? removeSlash(String(property_detail.project_society_colony))

              : "", //Table-PropertyDetail ;Field-project_society_colony

            City: property_detail.city ? String(property_detail.city) : "", //Table-PropertyDetail ;Field-city

            Pin_Code: property_detail.pincode

              ? String(property_detail.pincode)

              : "", //Table-PropertyDetail ;Field-pincode

            State: property_detail.state ? String(property_detail.state) : "", //Table-PropertyDetail ;Field-state

            Property_Address: `${property_detail.plot_house_flat} ${property_detail.project_society_colony}`, //Table-PropertyDetail ;Field-concat(plot_house_flat,project_society_colony)

            Property_Address_Latitude: property_detail.geo_lat

              ? String(property_detail.geo_lat)

              : "", //Table-PropertyDetail ;Field-geo_lat

            Property_Address_Longitude: property_detail.geo_long

              ? String(property_detail.geo_long)

              : "", //Table-PropertyDetail ;Field-geo_long

            If_it_is_case_of_Property_Purchase: "",

            Property_Usage: "",

            Construction_Stage: "",

            AccountAgregator: "true",

            BankName: primary_banking_detail?.bank_name

              ? String(ifGreaterThan50(primary_banking_detail.bank_name))

              : "", //Table-BankingDetail ;Field-bank_name

            BankBranchName: primary_banking_detail?.branch_name

              ? String(ifGreaterThan50(primary_banking_detail.branch_name))

              : "", //Table-BankingDetail ;Field-branch_name

            TypeofAccount: primary_banking_detail?.account_type

              ? String(primary_banking_detail.account_type)

              : "", //Table-BankingDetail ;Field-account_type

            BankAccountNumber: primary_banking_detail?.account_number

              ? String(primary_banking_detail.account_number)

              : "", //Table-BankingDetail ;Field-account_number

            AccountOperationalSince: "2000",

            The_property_value_is_estimated_to_be:

              property_detail.property_value_estimate

                ? String(property_detail.property_value_estimate)

                : "", //Table-PropertyDetail ;Field-property_value_estimate

          },

          L_and_TDetails: {

            DateOfCollection: this.formatTodaysDate() || "", //Table-LTCharges ;Field-airpay_verify_transaction_time

            CustomerBankNameBranch: String(user?.branch),

            Status: l_n_t_paid.status ? "Active" : "", //Table-LTCharges ;Field- status

            Mode: l_n_t_paid.method ? "Sales" : "", //Table-LTCharges ;Field- Method

            Collector_Type: "LO", //Default

            Deposit_Channel: l_n_t_paid?.gateway_name?l_n_t_paid?.gateway_name:"Airpay",

            Amount: l_n_t_paid.payable_amount

            ? String(l_n_t_paid.payable_amount)

            : String(l_n_t_paid.airpay_verify_amount), //Table-LTCharges ;Field- payable_amount

          Instrument: instrument_lnt, // Electronic payment

          "": "",

          },

          MiscellaneousDetails: {

            Lead_Source: "Digital", //Default will change later

            Lead_Sub_Source: "fb", //Default will change later

            Tranid: `PWALO${String(lead.id)}`, //Table-Lead ;Field-id

            Update_Call: "",

            Complete_journey: "",

            Incomplete_journey: "",

            Connector_Code: "",

            Corporate_customer_ID: "",

            Application_Form_Generation: "No", //Default

            Test_Field_6: "",

      Test_Field_7: lead?.bre_201_response?.body?.PremiumPricing?.includes("CIBIL Trigger")
            ? "CIBIL Trigger \u2013 HO"
            : lead?.bre_201_response?.body?.PremiumPricing || "Regular Pricing",
            Test_Field_8: "",

            Test_Field_9: "",

            Test_Field_10: "",

            Test_Field_11: "",

            Test_Field_12: "",

            Test_Field_13: "",

            Test_Field_14: "",

            Test_Field_15: "",

            Test_Field_16: "",

            Test_Field_17: "",

            Test_Field_18: "",

            Test_Field_19: "",

            Test_Field_20: "",

          },

        };

 

// spot on
        service_query_sfdc_submit_pwa =

          await this.sfdc_submit_service_query_pwa_api(_push_body, token_2);
      

          console.log("ERR")
        
 

          console.log("SERVICE",service_query_sfdc_submit_pwa)

        if (

          service_query_sfdc_submit_pwa?.data?.Message ===

          "Mobile Number Already Exists."

        ) {

          for (let i = 0; i < applicant_data.length; i++) {

            if (

              String(applicant_data[i].id) ===

              applicant_list[app].iTrust_Applicant_Id && applicant_data[i]?.service_query_sfdc_submit_pwa?.Status==='Success'

            ) {

              service_query_sfdc_submit_pwa =

                applicant_data[i].service_query_sfdc_submit_pwa;

              SERVICE_QUERY_PWALO_ApplicantList.push(

                service_query_sfdc_submit_pwa

              );

            }

          }

        } else {

          //let service_query_sfdc_submit_pwa_app_id = service_query_sfdc_submit_pwa?.data?.Application_Id;

          // Update the response of SFDC Submit PWA API

          SERVICE_QUERY_PWALO_ApplicantList.push(service_query_sfdc_submit_pwa.data);

          let _updated_lead = await prisma.Lead.update({

            where: {

              id: Number(id),

            },

            data: {

              service_query_sfdc_submit_pwa:

              service_query_sfdc_submit_pwa.data,

            },

          });

 

          await prisma.ApplicantDetail.update({

            where: {

              id: Number(applicant_list[app].iTrust_Applicant_Id),

            },

            data: {

              //is_locked: true,

 

              //locked_at: new Date()

              is_push: true,

              service_query_sfdc_submit_pwa:

                service_query_sfdc_submit_pwa.data,

            },

          });

 

          SERVICE_QUERY_PWALO_ApplicantList.push(

            service_query_sfdc_submit_pwa.data

          );

 

          service_query_sfdc_submit_pwa =

            _updated_lead.service_query_sfdc_submit_pwa;

 

          console.log(JSON.stringify(_push_body));

        }

        //}

      }

    }

 

    /*

              SFDC API 4th & 5th

          */

    // SFDC Create CIBIL DATA and DOC for each applicant data received from SFDC 3rd API (SFDC Submit PWA api)

    let sfdc_create_cibil_data_api = [];

    let sfdc_create_cibil_doc_api = [];

    let sfdc_create_highmark_data_api = [];

    if (SERVICE_QUERY_PWALO_ApplicantList && SERVICE_QUERY_PWALO_ApplicantList.length>0){

      // Ugly looking code will refactor later

      for (let i = 0; i < SERVICE_QUERY_PWALO_ApplicantList.length; i++) {

        await this.delay(3000); // add a 3 second await delay

        // Make the Applicant Object

        let _applicant_object = SERVICE_QUERY_PWALO_ApplicantList[i];

        let _applicant_applicant = await prisma.ApplicantDetail.findFirst({

          where: {

            //first_name  :   _applicant_object.CustomerName,

            id: Number(_applicant_object.iTrust_Applicant_Id),

            lead_id: Number(id),

            is_locked: false,

          },

        });

        let _applicant_personal = await prisma.PersonalDetail.findFirst({

          where: {

            applicant_id: _applicant_applicant.id,

          },

        });

        if (_applicant_personal?.bre99_bureau_type === "CIBIL") {

          console.log("SDFC Create CIBIL started");

          // SFDC Create CIBIL Data

          try {

            sfdc_create_cibil_data_api_push_body = {

              APIType: "CIBIL_API",

              PWALO_Applicant_Id: String(

                SERVICE_QUERY_PWALO_ApplicantList[i].PWALO_Applicant_Id

              ),

              TranId: `PWALO${String(_applicant_applicant.id)}`, // String(_applicant_applicant.id)  Tran Id is the same we are sending in the CIBIL of this particular applicant

              RequestXml: _applicant_personal.Bureau_requestXml, // YOU HAVE TO SEND THE REQUEST XML

              ResponseXml: _applicant_personal.Bureau_responseXml, // YOU HAVE TO SEND THE RESPONSE XML

              Status: "200",

              Message: "Success",

            };

            let res = await this.sfdc_create_cibil_data_api(

              sfdc_create_cibil_data_api_push_body,

              token_2

            );

            if (res && res.data) sfdc_create_cibil_data_api.push(res.data);

            sfdc_create_cibil_data_api_push_body_list.push(

              sfdc_create_cibil_data_api_push_body

            );

            if (res.data.Status != "Success")

              throw new Error("Error in SFDC Create CIBIL Data API"); // If the status is not success then throw error

            sfdc_create_cibil_data_api_status &= true; // If all the status is success then sfdc_create_cibil_data_api_status will be true

          } catch (error) {

            sfdc_create_cibil_data_api_status &= false; // If any of the status is not success then sfdc_create_cibil_data_api_status will be false

            sfdc_warnings.push({

              message: `Error in SFDC Service Query Create CIBIL Data API for ${_applicant_object.CustomerName}`,

              error: error,

            });

          }

 

          await this.delay(2000); // add a 5 second await delay

 

          // SFDC Create CIBIL Doc

          try {

            sfdc_create_cibil_doc_api_push_body = {

              APIType: "DOC_API",

              PWALO_Applicant_Id: String(

                SERVICE_QUERY_PWALO_ApplicantList[i].PWALO_Applicant_Id

              ),

              TranId: `PWALO${String(_applicant_applicant.id)}`, // // Tran Id is the same we are sending in the CIBIL of this particular applicant

              requestXml: _applicant_personal.cibil_doc_requestXml, // YOU HAVE TO SEND THE REQUEST XML

              responseXml: _applicant_personal.cibil_doc_responseXml, // YOU HAVE TO SEND THE RESPONSE XML

              status: "200",

              message: "Success",

            };

            let res = await this.sfdc_create_cibil_doc_api(

              sfdc_create_cibil_doc_api_push_body,

              token_2

            );

            if (res && res.data) sfdc_create_cibil_doc_api.push(res.data);

            sfdc_create_cibil_doc_api_push_body_list.push(

              sfdc_create_cibil_doc_api_push_body

            );

            if (res.data.Status != "Success")

              throw new Error("Error in SFDC Create CIBIL Data API"); // If the status is not success then throw error

            sfdc_create_cibil_doc_api_status &= true; // If all the status is success then sfdc_create_cibil_doc_api_status will be true

          } catch (error) {

            sfdc_create_cibil_doc_api_status &= false; // If any of the status is not success then sfdc_create_cibil_doc_api_status will be false

            sfdc_warnings.push({

              message: `Error in SFDC Create CIBIL Doc for ${_applicant_object.CustomerName}`,

              error: error,

            });

          }

        } else {

          console.log("SDFC Create HIGHMARK started");

          // SFDC Create CIBIL Data

          try {

            sfdc_create_highmark_api_push_body = {

              PWALO_Applicant_Id: String(

                SERVICE_QUERY_PWALO_ApplicantList[i].PWALO_Applicant_Id

              ),

              TranId: `PWALO${String(_applicant_applicant.id)}`, // String(_applicant_applicant.id)  Tran Id is the same we are sending in the CIBIL of this particular applicant

              RequestXml: _applicant_personal.crif_requestXml, // YOU HAVE TO SEND THE REQUEST XML

              ResponseXml: _applicant_personal.crif_responseXml, // YOU HAVE TO SEND THE RESPONSE XML

              Status: "200",

              Message: "Success",

            };

            let res = await this.sfdc_create_highmark_data_api(

              sfdc_create_highmark_api_push_body,

              token_2

            );

            if (res && res.data) sfdc_create_highmark_data_api.push(res.data);

            sfdc_create_highmark_api_push_body_list.push(

              sfdc_create_highmark_data_api

            );

            if (res.data.Status != "Success")

              throw new Error("Error in SFDC Create HIGHMARK Data API"); // If the status is not success then throw error

            sfdc_create_highmark_data_api_status &= true; // If all the status is success then sfdc_create_cibil_data_api_status will be true

          } catch (error) {

            sfdc_create_highmark_data_api_status &= false; // If any of the status is not success then sfdc_create_cibil_data_api_status will be false

            sfdc_warnings.push({

              message: `Error in SFDC Create HIGHMARK Data API for ${_applicant_object.CustomerName}`,

              error: error,

            });

          }

        }

      }

    }

    /*

              SFDC API 3rd

          */

   // await this.delay(2000); // add a 2 second await delay

    // SDFC Agreegator DOcument Supload

    console.log(

      "SDFC Create Agreegator Documents started--->" +

        all_acc_agg_documents.length

    );

  

   

 

    // If all api reponds ok then set sfdc_status = "Complete"

    console.log("SDFC Status completed");

    let all_sfdc_status = "SFDC called but not fully Completed";

    if (

      sfdc_supportbox_token.status === 200 &&

      sfdc_login.data?.Status === "Success" &&

      service_query_sfdc_submit_pwa?.Status === "Success" &&

      //sfdc_upload_document_status &&

      ((lead?.applied_amount > 1000000 &&

        sfdc_create_cibil_data_api_status &&

        sfdc_create_cibil_doc_api_status) ||

        sfdc_create_highmark_data_api_status)

    ) {

      all_sfdc_status = "SFDC called but not fully completed";

    }

 

    if(SERVICE_QUERY_PWALO_ApplicantList.length==0 && lead.service_query_sfdc_submit_pwa.Status==='Success'){

      SERVICE_QUERY_PWALO_ApplicantList.push(lead.service_query_sfdc_submit_pwa);

    }

    // Update lead

    lead = await model.update({

      where: {

        id: Number(id),

      },

      data: {

        sfdc_status: all_sfdc_status,

        sfdc_supportbox_token: sfdc_supportbox_token.data,

        sfdc_login: sfdc_login.data,

        service_query_sfdc_submit_pwa: SERVICE_QUERY_PWALO_ApplicantList,

        // sfdc_upload_document_function: sfdc_upload_document_function?.data,

        sfdc_create_cibil_data_api: sfdc_create_cibil_data_api

          ? sfdc_create_cibil_data_api

          : "",

        sfdc_create_cibil_doc_api: sfdc_create_cibil_doc_api

          ? sfdc_create_cibil_doc_api

          : "",

        sfdc_create_highmark_data_api: sfdc_create_highmark_data_api

          ? sfdc_create_highmark_data_api

          : "",

      },

    });

 

    lead = await model.findUnique({

      where: {

      id: Number(id)

      },

    });

    res.json({

      sfdc_warnings: sfdc_warnings,

      //sfdc_request_body: _push_body,

      // sfdc_upload_document_push_body: sfdc_upload_document_push_body_list,

      sfdc_create_cibil_data_api_push_body:

        sfdc_create_cibil_data_api_push_body_list,

      sfdc_create_cibil_doc_api_push_body:

        sfdc_create_cibil_doc_api_push_body_list,

      sfdc_create_highmark_api_push_body:

        sfdc_create_highmark_api_push_body_list,

      salesforce_response: {

        sfdc_supportbox_token: sfdc_supportbox_token.data,

        sfdc_login: sfdc_login.data,

        service_query_sfdc_submit_pwa: SERVICE_QUERY_PWALO_ApplicantList,

        //sfdc_upload_document_function: sfdc_upload_document_function?.data || "",

        sfdc_create_cibil_data_api: sfdc_create_cibil_data_api || "",

        sfdc_create_cibil_doc_api: sfdc_create_cibil_doc_api || "",

        sfdc_create_highmark_data_api: sfdc_create_highmark_data_api

          ? sfdc_create_highmark_data_api

          : "",

      },

      lead: lead,

    });

  } catch (error) {
    if(error_code && error_code === 1) {

        next(error);

        return;
      } // if existing request pending ** no action executed

    let lead = await model.findUnique({

      where: {

        id: Number(id),

      },

    });

    // Update lead

    lead = await model.update({

      where: {

        id: Number(id),

      },

      data: {

        sfdc_status: "SFDC called but not fully Completed",

        // sfdc_count: lead.sfdc_count + 1,

      },

    });

    next(error);

  } finally {
    if(!error_code || error_code !== 1){

      // First, find the lead

  let lead = await model.findUnique({

    where: {

    id: Number(id),

    NOT: {

      sfdc_status: 'Complete'

    }

    },

  });

 

  // Check if the lead was found

  if (lead) {

    // Update lead only if it exists and the status is not "Complete"

    lead = await model.update({

    where: {

      id: Number(id),

      NOT: {

      sfdc_status: 'Complete'

      }

    },

    data: {

      sfdc_status: "SFDC called but not fully Completed",

      sfdc_count: lead.sfdc_count + 1,

    },

    });

  } else {

    // Handle the case where the lead is not found or already complete

    console.log("Lead not found or already completed.");

  }
            await client.eval(
  `
  if redis.call("GET", KEYS[1]) == ARGV[1] then
    return redis.call("DEL", KEYS[1])
  else
    return 0
  end
  `,
  { keys: [lockKey], arguments: [lockValue] }
);
      }

 

  }

}

 

 

 

}

 

const RouterInstance = new MainRouter(model);

const Router = RouterInstance.getRouter();

module.exports = Router;