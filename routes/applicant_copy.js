​
const express       =   require('express')

 

const router        =   express.Router()

 

const axios         =   require('axios');

 

const CryptoJS      =   require('crypto-js');

 

//const AWS = require('aws-sdk');

 

const fs = require("fs");

 

const { PassThrough } = require("stream");

 

const AWS = require("aws-sdk");require("aws-sdk/lib/maintenance_mode_message").suppress = true;

 

const multer                            =   require('multer'); // for handling multipart/form-data

 

const { S3Client, PutObjectCommand,GetObjectCommand }    =   require('@aws-sdk/client-s3');

 

const { v4: uuidv4 }                    =   require('uuid');

 

const { encrypt, decrypt,eKycApplicantdata,eKycPersonaldata,eKycAddressdata,sanitize_ekyc,isEncrypted } = require('./crypto_ext'); //EKYC Data Encryption

 

const path = require('path');

 


 

// CRUD Router

 

const CRUDRouter = require('./CRUDRouter')

 


 

// Prisma

 

// const { PrismaClient } = require('@prisma/client')

 

// const prisma = new PrismaClient();

 

const {prisma,PrismaClient} = require('../prisma/prisma');

const { sanitizeResponse } = require('./helper');

 

 

 

// prisma middleware to handle data loss ** As identified in CIBIL CASE

 

 

prisma.$use(async (params, next) => {

    const isTargetModel = ['PersonalDetail', 'AddressDetail'].includes(params.model || '');

    const isUpdate = params.action === 'update' || params.action === 'updateMany';

 

    const filterFields = ['gender','id_type','selected_address_proof'];

 

    if (isTargetModel && isUpdate) {

 

          const cleanedData = { ...params.args.data };

 

          let found = false;

 

          for (const key of Object.keys(cleanedData)) {

            if (filterFields.includes(key) && (cleanedData[key] === '' || cleanedData[key] === null)) {

              delete cleanedData[key];

 

              found = true;

 

 

            }

          }

 

          if(found == true){

            params.args.data = cleanedData;

          }

         

      

    }

 

    return next(params);

  });


 

// Model Setup

 

const model = prisma.ApplicantDetail

 

// BRE_101 API URLs and credentials

 

const BRE_101_TOKEN_URL       = process.env.BRE_101_TOKEN_URL;

 

const BRE_101_API_URL         = process.env.BRE_101_API_URL;

 

const BRE_101_DOC_API_URL     = process.env.BRE_101_DOC_API_URL;

 

const BRE_101_API_KEY         = process.env.BRE_101_API_KEY;

 


 

// Setting up AWS SDK with S3 v3

 

const s3Client = new S3Client({

 

    region: process.env.S3_REGION,

 

    credentials: {

 

        accessKeyId: process.env.S3_ACCESS_KEY_ID,

 

        secretAccessKey: process.env.S3_SECRET_ACCESS_KEY

 

    }

 

});

 


 

// Configure AWS SDK

 

AWS.config.update({

 

    region: `${process.env.S3_REGION}`,

 

    accessKeyId: `${process.env.S3_ACCESS_KEY_ID}`,

 

    secretAccessKey: `${process.env.S3_SECRET_ACCESS_KEY}`

 

  });

 

  // Create an S3 service object

 

const s3 = new AWS.S3();

 


 

const storage = multer.memoryStorage(); // Store the file in memory

 

const upload = multer({ storage: storage });

 

// BRE_101 API

 

const BRE_101_api = async (BRE_101_body) => {

 

    const axiosInstanceBRE_101        = axios.create();

 

    axiosInstanceBRE_101.interceptors.request.use(async(config) => {

            try{

                const data = {

                    timestamp       : new Date(),

                    endpoint        : config.url,

                    method          : config.method,

                    dump            : config.data

                }

                const APILog = await prisma.BRE99RequestLog.create({

                    data: data

                })

                config.log = APILog;

                return await config;

            }catch(error){

                console.log(`Error occured in logging outgoing request to ${api_name} API: `, error);

                return Promise.reject(error);

            }

        });

 

        axiosInstanceBRE_101.interceptors.response.use(async (response) => {

            try{

                const data = {

                    timestamp               :   new Date(),

                    endpoint                :   response.config.url,

                    method                  :   response.config.method,

                    dump                    :   response.data,

                    requestLogId            :   Number(response.config.log.id)

                }

                const APILog = await prisma.BRE99ResponseLog.create({

                    data: data

                })

                return await response;

            }catch(error){

                console.log(`Error occured in logging incoming response from ${api_name} API: `, error);

                return Promise.reject(error);

            }

        }, async (error) => {

            // Handle error response and log it

            try {

                const data = {

                    timestamp       :   new Date(),

                    endpoint        :   error.response.config.url,

                    method          :   error.response.config.method,

                    dump            :   error.response.data,

                    requestLogId    :   Number(error.response.config.log.id)

                }

                await prisma.BRE99ResponseLog.create({

                    data: data

                })

            } catch (logError) {

                console.log(`Error occured in logging incoming response from ${api_name} API: `, error);

            }

            return Promise.reject(error);

        });

 

    const res = await axiosInstanceBRE_101.post(process.env.BRE_101_URL,BRE_101_body);

 

 

    return res;

   

 

}

 

 

// end

 

const structure_hyperverge = (resp)=>{

 


 

    if(!resp) return;

 


 


 

    let resp_copy = {...resp}

 


 

    let address_arr = [];

 


 

    address_arr = [...address_arr,resp_copy?.result?.address];

 


 


 

    let obj = {"pin": "", "type": "NA", "state": "", "country": "", "district": "", "addressLine1": "", "completeAddress":address_arr};

 


 

    resp_copy.result.address = [obj];

 


 

    return resp_copy;

 


 

}

 


 


 

class MainRouter extends CRUDRouter {

 

    constructor(model) {

 

        super(model);

 


 

        this.EXISTING_CUSTOMER_API_URL = process.env.EXISTING_CUSTOMER_API_URL;

 

    }

 


 

    setupRoutes() {

 

        super.setupRoutes();

 


 

        // Additional Routes

 

        this.router.get('/by-lead/:lead_id', this.getByLead.bind(this));

 


 

        // Existing Customer

 

        this.router.post('/existing-customer/:id', this.existingCustomer.bind(this));

 


 

        // PAN

 

        this.router.post('/pan/:id', this.pan.bind(this));

 


 

        // DL

 

        this.router.post('/driver-license/:id', this.dl.bind(this));

 


 

        // Voter ID

 

        this.router.post('/voter/:id', this.voter.bind(this));

 


 

        // UAN

 

        this.router.post('/uan/:id', this.uan.bind(this));

 


 

        // Dedupe

 

        this.router.post('/dedupe/:id', this.dedupe.bind(this));

 


 

        // BRE99

 

        this.router.post('/bre-99/:id', this.bre99.bind(this));

 


 

        // Penny Drop

 

        this.router.post('/penny-drop/:id', this.pennyDrop.bind(this));

 


 

        // BRE 201

 

        this.router.post('/bre-201/:lead_id', this.bre_201.bind(this));

 


 

        // Account Aggregator

 

        this.router.post('/account-aggregator/initiate-by-phone-number/:id', this.account_aggregator_initiate_by_phone.bind(this));

 

        this.router.post('/account-aggregator/regenerate-redirection-url/:id', this.account_aggregator_regenerate_redirection.bind(this));

 

        this.router.post('/account-aggregator/tracking-status/:id', this.account_aggregator_tracking_status.bind(this));

 

 

        this.router.get('/applicant-data/:id',this.getApplicantData.bind(this));  //need here

 


 

        // this.router.post('/account-aggregator/get-json-data/:id', this.account_aggregator_get_json_data_api.bind(this));

 

        // this.router.post('/account-aggregator/get-pdf-data/:id', this.account_aggregator_get_pdf_data_api.bind(this));

 

        // this.router.post('/account-aggregator/get-excel-data/:id', this.account_aggregator_get_excel_data_api.bind(this));

 


 

        // this.router.post('/account-aggregator/fetch-analytics-json/:id', this.account_aggregator_get_json_data_api.bind(this));

 

        // this.router.post('/account-aggregator/fetch-analytics-excel/:id', this.account_aggregator_get_json_data_api.bind(this));

 


 

    }

 


 

    // Get Model Details by Lead ID

 

    async getByLead(req, res, next) {

 

        try {

 

            const { lead_id } = req.params;

 

            const object = await this.model.findMany({

 

                where: {

 

                    lead_id: Number(lead_id)

 

                },

 

                orderBy: {

 

                    updated_at: 'desc'

 

                }

 

            });

 


 

            if (!object || object.length === 0) throw Error('No data found');

 

            res.json(object);

 

        } catch (error) {

 

            next(error);

 

        }

 

    }

 

 

    // get specific applicant data for CIBIL data missing check

 

 

    async getApplicantData(req,res,next){

       

        const{id} = req.params;

 

        try{

 

            let missing_data = [];

 

            if(!id) throw new Error("NO Applicant ID recieved");

 

            const applicant = await prisma.ApplicantDetail.findFirst({

                where:{

                    id:Number(id)

                }

            });

 

            if(!applicant) throw new Error("No Applicant Details Found")

 

            const personal = await prisma.PersonalDetail.findFirst({

                where:{

                    applicant_id:Number(id)

                }

            });

 

            if(!personal) throw new Error("No Personal Details Found")

 

            const address = await prisma.AddressDetail.findFirst({

                where:{

                    applicant_id:Number(id)

                }

            });

 

            if(!address) throw new Error("No Address Details Found");

 

 

            const tableObj = {personal:personal,address:address}

 

 

 

            let fieldObj = {

                personal:["gender","id_number","id_type","address_proof_number","selected_address_proof"],

                address:["current_pincode","current_flat_no_building_name","current_street_area_locality","current_city",

                    "additional_flat_no_building_name","additional_street_area_locality","additional_city","additional_pincode"

                ]

            };

 

 

            // progress calculation function **

 

            const calculateTotalProgress = (requiredFields) => {      //Calculate progress for applicant switch ** 27/12

 

                let totalKeys = Object?.keys(requiredFields)?.length;

       

                let trueCount = 0;

              

                const keys = Object?.keys(requiredFields);

       

                for(const field of keys) {

       

                    if(requiredFields[field] && requiredFields[field] == true) {

                        trueCount++

                    }

                }

       

                return Math.ceil((trueCount / totalKeys) * 100);

       

            }

 

 

            const keys = Object.keys(fieldObj);

 

            for(const key of keys){

 

 

                let table = tableObj[key];

 

                let extra_params = {...table?.extra_params}

 

                fieldObj[key].forEach((ele)=> {

 

                    if(!table[ele] || table[ele] == "" || table[ele]?.length == 0){

                        missing_data.push(ele.replace('_',' '));

 

                        extra_params.required_fields_status[ele] = false;

                    }

 

 

                    // recalculate percentage based on the missing fields and update correctly;

 

                    extra_params.progress = calculateTotalProgress(extra_params?.required_fields_status)

 

                });

 

                switch(key){

                    case('personal'):

                    await prisma.PersonalDetail.update({

                        where:{

                            applicant_id:Number(id)

                        },

                        data:{

                            extra_params:extra_params

                        }

                    })

                    break;

 

                    case('address'):

                    await prisma.AddressDetail.update({

                        where:{

                            applicant_id:Number(id)

                        },

                        data:{

                            extra_params:extra_params

                        }

                    })

                    break;

                }

            }

 

 

            if(missing_data?.length > 0){

 

 

                const updated_personal = await prisma.PersonalDetail.findFirst({

                    where:{

                        applicant_id:Number(id)

                    }

                });

 

                const updated_address = await prisma.AddressDetail.findFirst({

                    where:{

                        applicant_id:Number(id)

                    }

                });

 

                return res.status(400).json({

                    message:"Fields Missing",

                    fields:missing_data,

                    personal:updated_personal,

                    address:updated_address

                })

            }

 

            res.json({

                message:"No Data missing"

            })

 

 

        }

 

        catch(err){

 

            next(err)

        }

    }

 


 

    // Existing Customer

 

    async existingCustomer(req, res, next) {

 

 

        // Log Existing Customer API

 

        const axiosInstance = axios.create();

 


 

        axiosInstance.interceptors.request.use(async(config) => {

 

            try{

 

                const data = {

 

                    timestamp       : new Date(),

 

                    endpoint        : config.url,

 

                    method          : config.method,

 


 

                    dump            : config.data,

 

                }

 

                const APILog = await prisma.ExistingCustomerRequestLog.create({

 

                    data: data

 

                })

 

                config.log = APILog;

 

                return await config;

 

            }catch(error){

 

                console.log('Error occured in logging outgoing request to Existing Customer API: ', error);

 

                return Promise.reject(error);

 

            }

 

            return config;

 

        });

 


 

        axiosInstance.interceptors.response.use(async (response) => {

 

            try{

 

                const data = {

 

                    timestamp               :   new Date(),

 

                    endpoint                :   response.config.url,

 

                    method                  :   response.config.method,

 


 

                    dump                    :   response.data,

 

                    requestLogId            :   Number(response.config.log.id)

 

                }

 

                const APILog = await prisma.ExistingCustomerResponseLog.create({

 

                    data: data

 

                })

 


 

                return await response;

 


 

            }catch(error){

 

                console.log('Error occured in logging incoming response from Existing Customer API: ', error);

 

                return Promise.reject(error);

 

            }

 

        });

 


 

        try {

 

            // Get Applicant Details

 

            const { id } = req.params;

 

            const object = await this.model.findUnique({

 

                where: {

 

                    id: Number(id),

 

                    date_of_birth: {

 

                        not: null

 

                    }

 

                }

 

            });

 


 

            if (!object || object.length === 0) throw Error('No data found');

 


 

            function isValidDate(dateString) {

 

                // Regular expression to match YYYY-MM-DD format

 

                const regex = /^\d{4}-\d{2}-\d{2}$/;

 


 

                // Check if the format is correct

 

                if (!regex.test(dateString)) {

 

                    return false; // Invalid format

 

                }

 


 

                // Split the date string into components

 

                const [year, month, day] = dateString.split('-').map(Number);

 


 

                // Check for logical year range (e.g., greater than 0)

 

                if (year < 1) {

 

                    return false; // Reject years like 0003 or 0099

 

                }

 


 

                // Create a Date object and check its validity

 

                const date = new Date(year, month - 1, day); // Month is 0-indexed

 

                return date.getFullYear() === year &&

 

                       date.getMonth() === month - 1 &&

 

                       date.getDate() === day;

 

            }

 


 

            if(!isValidDate(object.date_of_birth)){

 

                throw Error('Invalid date');

 

            }

 

            // API Call

 

            const date_of_birth   =   object.date_of_birth;

 

            const mobile_number   =   object.mobile_number;

 


 

            const body = {

 

                "resource": "/customer_check",

 

                "path": "/customer_check",

 

                "httpMethod": "POST",

 

                "auth": "exi$t_Sys@85",

 

                "source flag": "1",

 

                "body": {

 

                    "Application": "",

 

                    "Loan Number": "",

 

                    "PAN": "",

 

                    "date_of_birth": date_of_birth, // YYYY-MM-DD

 

                    "mobile_number": mobile_number, // Mobile Number

 

                    "ACCOUNT_NAME": "",

 

                    "father_husband_name": "",

 

                    "VOTER_CARD_NO": "",

 

                    "DL_NO": "",

 

                    "PASSPORT_NO": "",

 

                    "loan_type": "Home Loan" // Client needs to give us this

 

                }

 

            }

 


 

            await axiosInstance

 

                .post(this.EXISTING_CUSTOMER_API_URL,body,{

 

                    headers: {

 

                        "Content-Type": "application/json",

 

                    }

 

                })

 

                .then(async (response) => {

 

                    if(response.data.ErrorCode != 200)

 

                        res.status(500).send({message: "Error in Existing Customer API.", error: response.data});

 


 

                    // Add the existing customer api response to the applicant details

 

                    const update_data = {

 

                        existing_customer_DOB                               : String(response?.data?.body[0]?.existing_customer_date_of_birth                               ),

 

                        existing_customer_Mobile                            : String(response?.data?.body[0]?.existing_customer_Mobile                            ),

 

                        existing_customer_Product                           : String(response?.data?.body[0]?.existing_customer_loan_type                           ),

 

                        existing_customer_is_existing_customer              : String(response?.data?.body[0]?.existing_customer_is_existing_customer              ),

 

                        existing_customer_pre_approved_amount               : String(response?.data?.body[0]?.existing_customer_pre_approved_amount               ),

 

                        existing_customer_id_type                           : String(response?.data?.body[0]?.existing_customer_id_type                           ),

 

                        existing_customer_id_number                         : String(response?.data?.body[0]?.existing_customer_id_number                         ),

 

                        existing_customer_selected_address_proof            : String(response?.data?.body[0]?.existing_customer_selected_address_proof            ),

 

                        existing_customer_address_proof_number              : String(response?.data?.body[0]?.existing_customer_address_proof_number              ),

 

                        existing_customer_first_name                        : String(response?.data?.body[0]?.existing_customer_first_name                        ),

 

                        existing_customer_middle_name                       : String(response?.data?.body[0]?.existing_customer_middle_name                       ),

 

                        existing_customer_last_name                         : String(response?.data?.body[0]?.existing_customer_last_name                         ),

 

                        existing_customer_gender                            : String(response?.data?.body[0]?.existing_customer_gender                            ),

 

                        existing_customer_father_husband_name               : String(response?.data?.body[0]?.existing_customer_father_husband_name               ),

 

                        existing_customer_mother_name                       : String(response?.data?.body[0]?.existing_customer_mother_name                       ),

 

                        existing_customer_current_flat_no_building_name     : String(response?.data?.body[0]?.existing_customer_current_flat_no_building_name     ),

 

                        existing_customer_current_street_area_locality      : String(response?.data?.body[0]?.existing_customer_current_street_area_locality      ),

 

                        existing_customer_current_town                      : String(response?.data?.body[0]?.existing_customer_current_town                      ),

 

                        existing_customer_current_landmark                  : String(response?.data?.body[0]?.existing_customer_current_landmark                  ),

 

                        existing_customer_current_pincode                   : String(response?.data?.body[0]?.existing_customer_current_pincode                   ),

 

                        existing_customer_current_city                      : String(response?.data?.body[0]?.existing_customer_current_city                      ),

 

                        existing_customer_current_state                     : String(response?.data?.body[0]?.existing_customer_current_state                     ),

 

                        existing_customer_current_no_of_year_residing       : String(response?.data?.body[0]?.existing_customer_current_no_of_year_residing       ),

 

                        existing_customer_additional_flat_no_building_name   : String(response?.data?.body[0]?.existing_customer_permanent_flat_no_building_name   ),

 

                        existing_customer_additional_street_area_locality    : String(response?.data?.body[0]?.existing_customer_permanent_street_area_locality    ),

 

                        existing_customer_additional_town                    : String(response?.data?.body[0]?.existing_customer_permanent_town                    ),

 

                        existing_customer_additional_landmark                : String(response?.data?.body[0]?.existing_customer_permanent_landmark                ),

 

                        existing_customer_additional_pincode                 : String(response?.data?.body[0]?.existing_customer_permanent_pincode                 ),

 

                        existing_customer_additional_city                    : String(response?.data?.body[0]?.existing_customer_permanent_city                    ),

 

                        existing_customer_additional_state                   : String(response?.data?.body[0]?.existing_customer_permanent_state                   ),

 

                        existing_customer_additional_no_of_year_residing     : String(response?.data?.body[0]?.existing_customer_permanent_no_of_year_residing     ),

 

                    }

 

                    const updated_object = await this.updateEntry(id,update_data);

 

                    console.log(JSON.stringify(response?.data?.body[0]))

 

                    res.json(response?.data);

 

                })

 

                .catch(async (error) => {

 

                    console.log('***** ERROR in Existing Customer API *****')

 

                    console.log(error)

 

                    console.log('***************************')

 

                    throw error;

 

                });

 


 

            res.json({applicant: object, existing_customer: "No response, Check logs for more details."});

 

        } catch (error) {

 

            next(error);

 

        }

 

    }

 


 


 


 

    // PAN API

 

 

    async pan(req, res, next) {

   

            try {

   

                // Get Applicant Details

   

                const { id } = req.params;

   

                let object = await prisma.WorkIncomeDetail.findFirst({

   

                    where: {

   

                        applicant_id: Number(id)

   

                    }

   

                });

   

     

    

                if (!object || object.length === 0) throw Error('No Work Income Detail data found for this applicant.');

   

     

    

     

    

                // const { type } = req.body;

   

                // const proof_number = type == 'id'? object.id_number : object.address_proof_number;

   

                // Throw error if we do not need to run PAN API

   

                // if(object.selected_address_proof !== 'PAN')

   

                //     throw Error('PAN API is not to be runned on this data, make sure selected_address_proof is "PAN"');

   

     

    

     

    

                const proof_number = object.pan_number;

   

                let applicant_data = await prisma.BankingDetails.findFirst({

   

                    where: {

   

                      applicant_id: Number(id),

   

                    },

   

                  });

   

     

    

                let object_pan_data = await prisma.PersonalDetail.findFirst({

   

                    where: {

   

                        applicant_id: Number(id)

   

                    }

   

                });

   

     

    

                let applicants = await prisma.ApplicantDetail.findFirst({

   

                    where: {

   

                      id: Number(id),

   

                    },

   

                  });

   

                //EKYC CHanges

   

                if(applicants?.ekyc_data!=null && applicants?.ekyc_data?.err==false && applicants?.is_ekyc_verified){

   

                    object_pan_data= eKycPersonaldata(object_pan_data);

   

                }

   

     

    

                function generateFullNameOld(firstname, middlename, lastname) {

   

                    const fullName = middlename !== '' ? lastname!== '' ? `${firstname} ${middlename} ${lastname}`:`${firstname} ${middlename}` : (lastname !== '' ? `${firstname} ${lastname}` : ``);

   

                    return fullName;

   

                 }

   

     

    

                 function generateFullName(firstname, middlename, lastname) {

   

                    let parts = [firstname];

   

             

    

                    if (middlename.trim()) parts.push(middlename);

   

                    if (lastname.trim()) parts.push(lastname);

   

             

    

                    return parts.join(" ");

   

                }

   

     

    

                //changes for getting OCR DOB is 1/1/2000

   

                 function convert(n) {

   

                    n = String(n)

   

                    if (n.length == 1)

   

                        n = '0' + n

   

                    return n

   

                }

   

     

    

                let dateArr=object_pan_data.date_of_birth.split("-").reverse();

   

                object_pan_data.date_of_birth = convert(dateArr[0]) + "/" + convert(dateArr[1]) + "/" + dateArr[2];

   

             //  object_pan_data.date_of_birth = object_pan_data.date_of_birth.split("-").reverse().join("/");

   

               let body =    {

   

                    "pan": proof_number,

   

                    "dob": object_pan_data.date_of_birth,

   

     

    

                    "name": generateFullName(object_pan_data.first_name, object_pan_data.middle_name,object_pan_data.last_name),

   

     

    

                    "channelType": "analytics",

   

                    "fathername":""

   

                }

   

     

    

                if (object.is_pan_verified == true)

   

                    return res.json({ message: "PAN is already verified." });

   

     

    

                let access_token = await this.generatePANToken()

   

                let response     = await this.pan_api(access_token, body)

   

     

    

                // Update PAN Verified Boolean

   

                let is_pan_verified = false;

   

                try{

   

                    if (response?.data?.response_Code == 1) {

   

                        if (response.data.name === 'Y' && response.data.pan_status === 'E') {

   

                            is_pan_verified = true;

   

                        }

   

                        else {

   

                            is_pan_verified = false;

   

                        }

   

     

    

                    } else {

   

                        is_pan_verified = false;

   

                    }

   

                }catch(error){

   

                    is_pan_verified = false;

   

                }

   

     

    

                // Capture response

   

                let pan_data = response?.data?.pan || "";

   

                let pan_firstname = response?.data?.firstname || "";

   

                let pan_lastname = response?.data?.lastname || "";

   

                let pan_middlename = response?.data?.middlename || "";

   

                let pan_title = response?.data?.title || "";

   

                let pan_lastupdatedate = response?.data?.lastupdatedate || "";

   

                let pan_aadhaarSeedingStatus = response?.data?.seeding_status || "";

   

                let pan_nameOncard = response?.data?.name || "";

   

                let pan_result = response?.data || "";

   

                let pan_status = response?.data?.pan_status || "";

   

                let pan_errorMessage = response?.data?.errorMessage || "";

   

 

                let pan_response = response?.data || {};

 

                // pan here ** ()

    

                let final_response = JSON.parse(JSON.stringify(response?.data || response || {}));

   

     

    

                // Store responses in Lead Table

   

                object =  await prisma.PersonalDetail.update({

   

                    where   :   {

   

                        applicant_id: Number(id)

   

                    },

   

                    data: {

   

                        'pan_data'                  : String(pan_data),

   

                        'pan_firstname'             : String(pan_firstname),

   

                        'pan_lastname'              : String(pan_lastname),

   

                        'pan_middlename'            : String(pan_middlename),

   

                        'pan_title'                 : String(pan_title),

   

                        'pan_lastupdatedate'        : String(pan_lastupdatedate),

   

                        'pan_aadhaarSeedingStatus'  : String(pan_aadhaarSeedingStatus),

   

                        'pan_nameOncard'            : String(pan_nameOncard),

   

                        'pan_result'                : String(pan_result),

   

                        'pan_status'                : String(pan_status),

   

                        'pan_errorMessage'          : String(pan_errorMessage),

   

                        'is_pan_verified'           : String(is_pan_verified),

                        'pan_response':final_response

   

                    }

   

                })

   

     

    

                res.json(

   

                    {   applicant_personal_detail: object,

   

                        pan_response: response.data,

   

                        help_text: "Front end team, take a note that we are storing the pan response in the personal detail table. This was a requirement from the client."

   

                    });

   

     

    

            } catch (error) {

   

                next(error);

   

            }

   

        }

   

    // async pan(req, res, next) {

 

    //     try {

 

    //         // Get Applicant Details

 

    //         const { id } = req.params;

 

    //         let object = await prisma.WorkIncomeDetail.findFirst({

 

    //             where: {

 

    //                 applicant_id: Number(id)

 

    //             }

 

    //         });

 


 

    //         console.log("APP**",id)

 


 

    //         if (!object || object.length === 0) throw Error('No Work Income Detail data found for this applicant.');

 


 


 

    //         // const { type } = req.body;

 

    //         // const proof_number = type == 'id'? object.id_number : object.address_proof_number;

 

    //         // Throw error if we do not need to run PAN API

 

    //         // if(object.selected_address_proof !== 'PAN')

 

    //         //     throw Error('PAN API is not to be runned on this data, make sure selected_address_proof is "PAN"');

 


 


 

    //         const proof_number = object.pan_number;

 


 

    //         console.log("PROOF",object.id)

 

    //         let applicant_data = await prisma.BankingDetails.findFirst({

 

    //             where: {

 

    //               applicant_id: Number(id),

 

    //             },

 

    //           });

 


 

    //         let object_pan_data = await prisma.PersonalDetail.findFirst({

 

    //             where: {

 

    //                 applicant_id: Number(id)

 

    //             }

 

    //         });

 


 

    //         let applicants = await prisma.ApplicantDetail.findFirst({

 

    //             where: {

 

    //               id: Number(id),

 

    //             },

 

    //           });

 

    //         //EKYC CHanges

 

    //         if(applicants?.ekyc_data!=null && applicants?.ekyc_data?.err==false && applicants?.is_ekyc_verified){

 

    //             object_pan_data= eKycPersonaldata(object_pan_data);

 

    //         }

 


 

    //         function generateFullNameOld(firstname, middlename, lastname) {

 

    //             const fullName = middlename !== '' ? lastname!== '' ? `${firstname} ${middlename} ${lastname}`:`${firstname} ${middlename}` : (lastname !== '' ? `${firstname} ${lastname}` : ``);

 

    //             return fullName;

 

    //          }

 


 

    //          function generateFullName(firstname, middlename, lastname) {

 

    //             let parts = [firstname];

 

         

 

    //             if (middlename.trim()) parts.push(middlename);

 

    //             if (lastname.trim()) parts.push(lastname);

 

         

 

    //             return parts.join(" ");

 

    //         }

 


 

    //         //changes for getting OCR DOB is 1/1/2000

 

    //          function convert(n) {

 

    //             n = String(n)

 

    //             if (n.length == 1)

 

    //                 n = '0' + n

 

    //             return n

 

    //         }

 


 

    //         let dateArr=object_pan_data.date_of_birth.split("-").reverse();

 

    //         object_pan_data.date_of_birth = convert(dateArr[0]) + "/" + convert(dateArr[1]) + "/" + dateArr[2];

 

    //         object_pan_data.date_of_birth = object_pan_data.date_of_birth.split("-").reverse().join("/");

 

    //        let body =    {

 

    //             "pan": proof_number,

 

    //             "dob": object_pan_data.date_of_birth.split("-").reverse().join("/"),

 


 

    //             "name": generateFullName(object_pan_data.first_name, object_pan_data.middle_name,object_pan_data.last_name),

 


 

    //             "channelType": "analytics",

 

    //             "fathername":""

 

    //         }

 


 

    //         if (object.is_pan_verified == true)

 

    //             return res.json({ message: "PAN is already verified." });

 


 

    //         let access_token = await this.generatePANToken()

 

    //         let response     = await this.pan_api(access_token, body)

 


 

    //         // let response = {data:{

 

    //         //     "dob": "Y",

 

    //         //     "pan": "FAYPS6975M",

 

    //         //     "name": "Y",

 

    //         //     "fathername": "",

 

    //         //     "pan_status": "E",

 

    //         //     "errormessage": "Success",

 

    //         //     "response_Code": "1",

 

    //         //     "seeding_status": "Y"

 

    //         // }

 

    //         //   }

 


 

    //         console.log("RESP",response?.data);

 


 

    //         let mismatches = [];

 

       

 

    //         // if (

 

    //         //     object_pan_data.id_number !== response?.data?.pan ||

 

    //         //    object.pan_number !== response?.data?.pan || !response?.data?.pan

 

    //         //   ) {

 

    //         //     mismatches.push("Pan Details not found.");

 

    //         //   }

 


 


 

    //         // Time out API ISSUES THROW ERROR

 


 

    //         if(!response?.data?.response_Code || response?.data?.response_Code == null){

 

    //             return res.status(500).json({

 

    //                 message:"PAN API FAILED TO RESPOND"

 

    //             })

 

    //         }

 


 

    //         if(response?.data?.pan_status === 'N' || object.pan_number != response?.data?.pan){

 

    //         mismatches.push("Pan Details not found.");          

 


 

    //         return res.json({      // early return if pan details are not valid ** No need to compare rest

 

    //             message: "Validation failed",

 

    //             mismatches,

 

    //             pan_response: response.data

 

    //         });

 


 

    //         };

 


 

    //         console.log("EXEC FURTHER");

 


 


 

    //         if (response?.data?.dob==='N'||response?.data?.dob==='') {

 

    //             mismatches.push("DOB is not as per the PAN.")

 

    //         };

 

    //         if (response?.data?.name==='N'||response?.data?.name==='') {

 

    //             mismatches.push("Name is not as per the PAN.")

 

    //         }

 


 

    //         // Update PAN Verified Boolean

 

    //         if (mismatches.length > 0) {

 

    //              res.json({

 

    //                 message: "Validation failed",

 

    //                 mismatches,

 

    //                 pan_response: response.data

 

    //             });

 


 

    //             return;

 

    //         }

 

    //         let is_pan_verified = false;  

 

    //         try{

 

    //             if (response.data.response_Code == 1) {

 

    //                 if (response.data.name === 'Y' && response.data.pan_status === 'E') {

 

    //                     is_pan_verified = true;

 

    //                 }

 

    //                 else {

 

    //                     is_pan_verified = false;

 

    //                 }

 


 

    //             } else {

 

    //                 is_pan_verified = false;

 

    //             }

 

    //         }catch(error){

 

    //             is_pan_verified = false;

 

    //         }

 


 

    //         // Capture response

 

    //         let pan_data = response?.data?.pan || "";

 

    //         let pan_firstname = response?.data?.firstname || "";

 

    //         let pan_lastname = response?.data?.lastname || "";

 

    //         let pan_middlename = response?.data?.middlename || "";

 

    //         let pan_title = response?.data?.title || "";

 

    //         let pan_lastupdatedate = response?.data?.lastupdatedate || "";

 

    //         let pan_aadhaarSeedingStatus = response?.data?.seeding_status || "";

 

    //         let pan_nameOncard = response?.data?.name || "";

 

    //         let pan_result = response?.data?.result || "";

 

    //         let pan_status = response?.data?.pan_status || "";

 

    //         let pan_errorMessage = response?.data?.errorMessage || "";

 


 


 

    //         // Store responses in Lead Table

 

    //         object =  await prisma.PersonalDetail.update({

 

    //             where   :   {

 

    //                 applicant_id: Number(id)

 

    //             },

 

    //             data: {

 

    //                 'pan_data'                  : String(pan_data),

 

    //                 'pan_firstname'             : String(pan_firstname),

 

    //                 'pan_lastname'              : String(pan_lastname),

 

    //                 'pan_middlename'            : String(pan_middlename),

 

    //                 'pan_title'                 : String(pan_title),

 

    //                 'pan_lastupdatedate'        : String(pan_lastupdatedate),

 

    //                 'pan_aadhaarSeedingStatus'  : String(pan_aadhaarSeedingStatus),

 

    //                 'pan_nameOncard'            : String(pan_nameOncard),

 

    //                 'pan_result'                : String(pan_result),

 

    //                 'pan_status'                : String(pan_status),

 

    //                 'pan_errorMessage'          : String(pan_errorMessage),

 

    //                 'is_pan_verified'           : String(is_pan_verified)

 

    //             }

 

    //         })

 


 

    //         res.json(

 

    //             {   applicant_personal_detail: object,

 

    //                 pan_response: response.data,

 

    //                 help_text: "Front end team, take a note that we are storing the pan response in the personal detail table. This was a requirement from the client."

 

    //             });

 


 

    //     } catch (error) {

 

    //         next(error);

 

    //     }

 

    // }


 

    // Driver License API

 

    async dl(req, res, next) {

 

        let activeBcp;

 

        let id;

 

        let final_response;

 

        try {

 

            // Get Applicant Details

 

            // const { id } = req.params;

 

            id = req?.params?.id

 

            let object = await prisma.PersonalDetail.findFirst({

 

                where: {

 

                    applicant_id: Number(id)

 

                }

 

            });

 

            let applicant_data = await prisma.ApplicantDetail.findUnique({

 

                where: {

 

                    id: object.applicant_id,

 

                }

 

            });

 


 

            //changes for EKYC

 

            if(applicant_data?.ekyc_data!=null && applicant_data?.ekyc_data?.err==false && applicant_data?.is_ekyc_verified){

 

                object= eKycPersonaldata(object);

 

            }

 


 

            if (!object || object.length === 0) throw Error('No Personal Detail data found for this applicant.');

 


 


 

            // Throw error if we do not need to run PAN API

 

            // if(object.selected_address_proof !== 'DL')

 

            //     throw Error('DL API is not to be runned on this data, make sure selected_address_proof is "DL"');

 

            const { type } = req.body;

 

            const proof_number = type == 'id'? object.id_number : object.address_proof_number;

 


 

            // Convert object.date_of_birth yyyy-mm-dd to dd-mm-yyyy

 

            // object.date_of_birth = object.date_of_birth.split("-").reverse().join("-");

 

            let dob = object.date_of_birth; // Example input

 


 

            // Split the date into components

 

            let dateParts = dob.split("-");

 


 

            // Pad month and day with leading zeros if necessary

 

            let year = dateParts[0];

 

            let month = String(dateParts[1]).padStart(2, '0'); // Ensures month is two digits

 

            let day = String(dateParts[2]).padStart(2, '0'); // Ensures day is two digits

 


 

            // Combine back into the desired format

 

            dob = `${day}-${month}-${year}`;

 

            // dob = dob.split("-").reverse().join("-").replace(/-/g, "-");   commented for testing **

 


 


 

            const body = {

 

                "dlNo":proof_number,

 

                "dob":dob,

 

                "additionalDetails":true,

 

                "consent":"Y",

 

                "clientData":{"caseId":id}

 

            }

 


 


 

            const body_hyperverge = {

 

                "dlNumber":proof_number.replace(/\//g, ""),   // remove special character if any

 

                "dob":dob,//object.date_of_birth.split("-").reverse().join("-"),

 

                "returnState":"yes"

 

            }

 


 

            if(object.is_dl_verfied == true)

 

                return res.json({ message: "DL is already verified." });

 


 

                  // Checking BCP Available **

 


 


 

                  const random_type = await prisma.thirdPartyApiCollection.findMany({

 

                    where: {

 

                        type: 'DL',

 

                        // status: true,

 

                        random: true,

 

                    },

 

                    select: {

 

                        type_id: true

 

                    }

 

                  });

 

     

 

                  let selectedTypeId;

 

     

 

                  if (random_type?.length > 0) {

 

                    const randomIndex = Math.floor(Math.random() * random_type.length);

 

                    selectedTypeId = random_type[randomIndex].type_id;

 

                }

 

     

 

                else {

 

     

 

                        const dbType = await prisma.thirdPartyApiCollection.findFirst({

 

                    where: {

 

                        type: 'DL',

 

                        status: true,

 

                        random: false,

 

                    },

 

                    select: {

 

                        type_id: true

 

                    }

 

                  });

 

                    if (dbType && dbType?.type_id || dbType?.type_id == 0) {

 

                      selectedTypeId = dbType.type_id;

 

       

 

                      console.log("CALLED",dbType)

 

       

 

                    }

 

     

 

                }

 


 

            let response;

 

         

 


 

            if(selectedTypeId == 0) {

 

                response =  await this.dl_api(body)

 

            }

 

         

 

            else {

 


 

                response =  await this.dl_api_hyperverge(body_hyperverge);   // ** HERE

 


 

                let data = {...response.data}

 


 

                console.error("TRY THIS",data.result)

 


 

                    let obj = {

 

                        "pin": "",

 

                        "type": "NA",

 

                        "state": "",

 

                        "country": "",

 

                        "district": "",

 

                        "addressLine1": "",

 

                        "completeAddress": response?.data?.["result"]?.["address"] || ""  // default to empty string if address is missing

 

                    };

 

             

 

                    // Update address if response.result exists

 

                    if(response?.data?.["result"]?.["address"]){

                        response.data["result"]["address"] = [obj];

                    }

 

            }          

 

          

 

            // Update Verified Boolean

 

            let is_dl_verfied = false;

 

            try{

 

                if(response?.data?.status=='Active' || response?.data?.status == 'success'){

 

                    is_dl_verfied = true;

 

                }else{

 

                    is_dl_verfied = false;

 

                }

 

            }catch(error){

 

                is_dl_verfied = false;

 

            }

 

            activeBcp = selectedTypeId == 0 ? "Karza" : "Hyperverge";

 

 

             final_response = JSON.parse(JSON.stringify(response?.data || response || {}));

             final_response = { ...final_response, vendor_name: activeBcp };

 


 

            // Update DL Response Data

 

            object =  await prisma.PersonalDetail.update({

 

                where   :   {

 

                    applicant_id: Number(id)

 

                },

 

                data: {

 

                    'dl_response'  : final_response,

 

                    'is_dl_verfied': is_dl_verfied

 

                }

 

            })

 


 


 

            res.json({

 

                applicant_personal_detail: object,

 

                dl_response: response?.data || response,

 

                help_text: "Front end team, take a note that we are storing the dl response in the personal detail table. This was a requirement from the client.",

 

            });

 


 

        } catch (error) {

 

            // update in case of error as well ** BRE CHANGE

 

        //     if(id){

 

        //     object =  await prisma.PersonalDetail.update({

 

        //         where   :   {

 

        //             applicant_id: Number(id)

 

        //         },

 

        //         data: {

 

        //             'dl_response'  : final_response || {},

 

        //             'is_dl_verfied': false

 

        //         }

 

        //     })

        // }

 

            next(error);

 

        }

 

    }

 


 

    // Voter ID API

 

    async voter(req, res, next) {

 

        try {

 

            // Get Applicant Details

 

            const { id } = req.params;

 

            let object = await prisma.PersonalDetail.findFirst({

 

                where: {

 

                    applicant_id: Number(id)

 

                }

 

            });

 

            let applicant_data = await prisma.ApplicantDetail.findUnique({

 

                where: {

 

                    id: object.applicant_id

 

                }

 

            });

 


 

            if (!object || object.length === 0) throw Error('No Personal Detail data found for this applicant.');

 


 


 

            // Throw error if we do not need to run PAN API

 

            // if(object.selected_address_proof !== 'VOTER')

 

            //     throw Error('VOTER API is not to be runned on this data, make sure selected_address_proof is "VOTER"');

 

            const { type } = req.body;

 

            const proof_number = type == 'id'? object.id_number : object.address_proof_number;

 


 

            const body = {

 

                "consent":"Y",

 

                "epicNo":proof_number,

 

                "clientData":{

 

                    "caseId": id

 

                }

 

            }

 


 


 

            const body_hyper_verge = {

 

                "epicNumber": proof_number

 

              }

 


 


 

              // Checking BCP Available **

 


 


 

              const random_type = await prisma.thirdPartyApiCollection.findMany({

 

                where: {

 

                    type: 'VOTER',

 

                    // status: true,

 

                    random: true,

 

                },

 

                select: {

 

                    type_id: true

 

                }

 

              });

 

 

 

              let selectedTypeId;

 

 

 

              if (random_type?.length > 0) {

 

                const randomIndex = Math.floor(Math.random() * random_type.length);

 

                selectedTypeId = random_type[randomIndex].type_id;

 

            }

 

 

 

            else {

 

 

 

                    const dbType = await prisma.thirdPartyApiCollection.findFirst({

 

                where: {

 

                    type: 'VOTER',

 

                    status: true,

 

                    random: false,

 

                },

 

                select: {

 

                    type_id: true

 

                }

 

              });

 

                if (dbType && dbType?.type_id || dbType?.type_id == 0) {

 

                  selectedTypeId = dbType.type_id;

 

   

 

                  console.log("CALLED",dbType)

 

   

 

                }

 

 

 

            }

 


 


 


 

            if(object.is_voter_verifed == true)

 

                return res.json({ message: "Voter is already verified." });

 


 


 

            let response;

 


 


 

            if(selectedTypeId == 0) {

 


 

                response =  await this.voter_api(body)

 


 

            }

 

            else {

 

                response =  await this.voter_api_hyperverge(body_hyper_verge)

 

            }

 

         

 


 

            // Update Verified Boolean

 

            let is_voter_verifed = false;

 

            try{

 

                if(response?.data?.status=='In-Valid' || response?.data?.status == 'failure'){

 

                    is_voter_verifed = false;

 

                }

               

                else if(!response?.data){

                    is_voter_verifed = false;

                }else{

 

                    is_voter_verifed = true;

 

                }

 

            }catch(error){

 

                is_voter_verifed = false;

 

            }

 

            let final_response = JSON.parse(JSON.stringify(response?.data || response || {}));

 

            // if(final_response?.result){

            //     final_response.result.status = final_response?.status;

            //     final_response.result.statusCode = final_response?.statusCode;

            //     final_response.result.vendor_name = selectedTypeId == 0?"Karza":"Hyperverge"

            // }

            final_response = { ...final_response, vendor_name:selectedTypeId == 0?"Karza":"Hyperverge"};

 

            console.log(" I AM THE LKOOK UP",response);

 


 

            // Update Voter Response Data

 

            object =  await prisma.PersonalDetail.update({

 

                where   :   {

 

                    applicant_id: Number(id)

 

                },

 

                data: {

 

                    'voter_response'  : final_response,

 

                    'is_voter_verifed': is_voter_verifed

 

                }

 

            })

 


 


 

            res.json({

 

                applicant_personal_detail: object,

 

                voter_response: response.data || response,

 

                help_text: "Front end team, take a note that we are storing the voter response in the personal detail table. This was a requirement from the client."

 

            });

 


 

        } catch (error) {

 

            next(error);

 

        }

 

    }

 


 

    // UAN API

 

    async uan(req, res, next) {

 


 

        let personal_id;

 

        try {

 

            // Get Applicant Details

 

            const { id } = req.params;

 

            let object = await prisma.PersonalDetail.findFirst({

 

                where: {

 

                    applicant_id: Number(id)

 

                }

 

            });

 

            let applicant_data = await prisma.ApplicantDetail.findUnique({

 

                where: {

 

                    id: object.applicant_id

 

                }

 

            });

 

            let work_income_data = await prisma.workIncomeDetail.findFirst({

 

                where: {

 

                    applicant_id: object.applicant_id

 

                }

 

            });

 


 

            personal_id = object?.id;

 


 

            if (!object || object.length === 0) throw Error('No Personal Detail data found for this applicant.');

 


 


 

            // Throw error if we do not need to run UAN API

 

            // if(object.selected_address_proof !== 'UAN')

 

            //     throw Error('UAN API is not to be runned on this data, make sure selected_address_proof is "UAN"');

 


 


 


 

            const random_type = await prisma.thirdPartyApiCollection.findMany({

 

                where: {

 

                    type: 'UAN',

 

                    // status: true,

 

                    random: true,

 

                },

 

                select: {

 

                    type_id: true

 

                }

 

              });

 


 

              let selectedTypeId;

 


 

              if (random_type?.length > 0) {

 

                const randomIndex = Math.floor(Math.random() * random_type.length);

 

                selectedTypeId = random_type[randomIndex].type_id;

 

            }

 


 

            else {

 


 

                    const dbType = await prisma.thirdPartyApiCollection.findFirst({

 

                where: {

 

                    type: 'UAN',

 

                    status: true,

 

                    random: false,

 

                },

 

                select: {

 

                    type_id: true

 

                }

 

              });

 

                if (dbType && dbType?.type_id || dbType?.type_id == 0) {

 

                  selectedTypeId = dbType.type_id;

 


 

                  console.log("CALLED",dbType)

 


 

                }

 


 

            }

 


 


 

            console.log("SELECTED TYPE",selectedTypeId)

 


 


 

            const body_old = {

 

                "consent":"Y",

 

                "uan":work_income_data.pf_uan,

 

                "clientData":{

 

                    "caseId": id

 

                }

 

            }

 


 

            const body_new = {

 

                "uanNumber":work_income_data?.pf_uan,

 

                "consent":"Y",

 

                "clientData":{

 

                    "caseId": Number(id)

 

                }

 

            }

 


 


 

            if(object.is_uan_verifed == true)

 

                return res.json({ message: "UAN is already verified." });

 


 

            let response;

 


 


 

            if(selectedTypeId == 0) {

 

                response = await this.uan_api(body_old);

 

            }

 


 

            else {

 

                response = await this.uan_api_new(body_new);

 

            }

 


 


 

            // Update Verified Boolean

 

            let is_uan_verifed = false;

 

            try{

 

                if(response.data.status=='In-Valid'){

 

                    is_uan_verifed = false;

 

                }else{

 

                    is_uan_verifed = true;

 

                }

 

            }catch(error){

 

                is_uan_verifed = false;

 

            }

 

           

            let final_response = JSON.parse(JSON.stringify(response?.data || response || {}));

 

            final_response = { ...final_response, vendor_name: selectedTypeId == 0?"Karza":"Hyperverge" };

 

 

           

 

            // Update Voter Response Data

 

            object =  await prisma.PersonalDetail.update({

 

                where   :   {

 

                    applicant_id: Number(id)

 

                },

 

                data: {

 

                    'uan_response'  : final_response,

 

                    'is_uan_verifed': is_uan_verifed

 

                }

 

            })

 


 

            res.json({

 

                applicant_personal_detail: object,

 

                uan_response: response.data,

 

                help_text: "Front end team, take a note that we are storing the uan response in the personal detail table. This was a requirement from the client."

 

            });

 


 

        } catch (error) {

 


 

            if(error.message == "ERROR IN UAN API") {

 

                const object =  await prisma.PersonalDetail.update({

 

                    where   :   {

 

                        id: Number(personal_id)

 

                    },

 

                    data: {

 

                        'uan_response'  : error?.response?.data,

 

                        'is_uan_verifed': false

 

                    }

 

                })

 

            }

 


 

            next(error);

 

        }

 

    }

 


 

    // dedupe API

 

    async dedupe(req, res, next) {

 

        try {

 

            // Get Applicant Details

 

            const { id } = req.params;

 

            let object = await prisma.PersonalDetail.findFirst({

 

                where: {

 

                    applicant_id: Number(id)

 

                }

 

            });

 


 

            let applicant_data = await prisma.ApplicantDetail.findUnique({

 

                where: {

 

                    id: object.applicant_id

 

                }

 

            });

 


 

            // console.log("applicant_data",applicant_data?.id)

 


 


 

            const lead_data = await prisma.Lead.findUnique({

 

                where:{

 

                    id:Number(applicant_data.lead_id)

 

                }

 

            })

 


 


 

            // console.log("NUMBER",lead_data?.id)

 


 

            //EKYC CHanges

 

            if(applicant_data?.ekyc_data!=null && applicant_data?.ekyc_data?.err==false && applicant_data?.is_ekyc_verified){

 

                object= eKycPersonaldata(object);

 

            }

 

            if (!object || object.length === 0) throw Error('No Personal Detail data found for this applicant.');

 


 

            let work_income_data = await prisma.WorkIncomeDetail.findFirst({

 

                where: {

 

                    id: object.applicant_id

 

                }

 

            });

 

            if (!object || object.length === 0) throw Error('No Personal Detail data found for this applicant.');

 


 

            const body =  {

 

                "resource": "/dedupe-check",

 

                "path": "/dedupe-check",

 

                "httpMethod": "POST",

 

                "auth": `${process.env.DEDUPE_AUTH}`,

 

                "source flag": "1",

 

                // "lead_id": id,

 

                "body": {

 

                    "Application"   : "",

 

                    "Loan Number"   :  String(lead_data?.id) ?? "",

 

                    "CLient Id"     :  String(applicant_data?.id) ?? "",

 

                    "PAN"           : work_income_data?.pan_number ?? "",

 

                    "DOB"           : String(object.date_of_birth),

 

                    "MOBILE"        : String(object.mobile_number),

 

                    "ACCOUNT_NAME"  : String(object.first_name),

 

                    "FATHERS_NAME"  : String(object.father_name),

 

                    "VOTER_CARD_NO" : object.id_type == "Voter ID" ? String(object.id_number) : object.selected_address_proof=="Voter ID" ? String(object.address_proof_number): "",

 

                    "DL_NO"         : object.id_type == "Driving license" ? String(object.id_number) : object.selected_address_proof=="Driving license" ? String(object.address_proof_number):"",

 

                    "PASSPORT_NO"   : object.id_type == "Passport"?String(object.id_number): object.selected_address_proof=="Passport" ? String(object.address_proof_number):"",

 

                }

 

            }

 


 

            // console log body in json

 

            console.log(JSON.stringify(body))

 


 

            let response = await this.dedupe_api(body)

 


 

            // Update Dedupe Response Data

 

            object =  await prisma.PersonalDetail.update({

 

                where   :   {

 

                    applicant_id: Number(id)

 

                },

 

                data: {

 

                    'dedupe_response'  : response?.sanitized || response,

                    'dedupe_dump':response?.full_resp || response

 

                }

 

            })

 


 

            res.json({

 

                applicant_personal_detail: object,

 

                dedupe_response: response.data,

 

                help_text: "Front end team, take a note that we are storing the dedupe response in the personal detail table. This was a requirement from the client."

 

            });

 


 

        } catch (error) {

 

            next(error);

 

        }

 

    }

 


 

    // Bre99 API

 

    async bre99(req, res, next) {

 

        try {

 

            // Get Applicant Details

 

            const { id } = req.params;

 

            let applicant_id = id;

 

            let applicant_data = await prisma.ApplicantDetail.findUnique({

 

                where: {

 

                    id: Number(applicant_id)

 

                }

 

            });

 

            if (!applicant_data || applicant_data.length === 0) throw Error('No Applicant Details data found.');

           

 


 

            // Get personal data of applicant

 

            let personal_data = await prisma.PersonalDetail.findUnique({

 

                where: {

 

                    applicant_id: Number(applicant_id)

 

                }

 

            });

 

            if (!personal_data || personal_data.length === 0) throw Error('No Personal Details data found.');

 

            // Get Work and Income details of applicant

 

            let work_income_data = await prisma.WorkIncomeDetail.findFirst({

 

                where: {

 

                    applicant_id: Number(applicant_id)

 

                }

 

            });

 

            if (!work_income_data || work_income_data.length === 0) throw Error('No Work and Income Details data found.');

 


 

            // Get Lead data from applicant lead_id

 

            let lead_data = await prisma.Lead.findUnique({

 

                where: {

 

                    id: Number(applicant_data.lead_id)

 

                }

 

            });

 

            if (!lead_data || lead_data.length === 0) throw Error('No Lead data found.');

 


 

            // Get Address from applicant id

 

            let address_data = await prisma.AddressDetail.findUnique({

 

                where: {

 

                    applicant_id: Number(applicant_id)

 

                }

 

            });

 

            if (!address_data || address_data.length === 0) throw Error('No Address data found.');

 


 


 

            // Get User data from applicant lead_id

 

            let user_data = await prisma.User.findUnique({

 

                where: {

 

                    id: Number(lead_data.lo_id)

 

                }

 

            });

 

            if (!user_data || user_data.length === 0) throw Error('No User data found.');

 

 

            let ekyc_found = false;

 


 

            if(applicant_data?.ekyc_data!=null && applicant_data?.ekyc_data?.err==false){

 


 

                applicant_data=eKycApplicantdata(applicant_data);

 

                personal_data=eKycPersonaldata(personal_data);

 

                address_data=eKycAddressdata(address_data);

 

 

                ekyc_found = true;

 

            }

 

            let ekyc_resp;

 

            if(ekyc_found == true) {

                ekyc_resp = structuredClone(applicant_data.ekyc_data);

   

            // remove the photo base 64 string

   

            delete ekyc_resp.poi.photo;

 

            if(ekyc_resp?.prn?.data){

                delete ekyc_resp?.prn?.data;

            }

 

            if(ekyc_resp?.respAsB64){

                delete ekyc_resp?.respAsB64

            }

   

            ekyc_resp.poa = sanitize_ekyc(ekyc_resp?.poa || {});

            ekyc_resp.poi = sanitize_ekyc(ekyc_resp?.poi || {});

            ekyc_resp.regionalData = sanitize_ekyc(ekyc_resp?.regionalData || {});

            ekyc_resp.aadhaarResponseCode = isEncrypted(ekyc_resp?.aadhaarResponseCode)

            ? decrypt(ekyc_resp?.aadhaarResponseCode)

            : ekyc_resp?.aadhaarResponseCode;

            }

   

 

 

            let created_at = applicant_data.created_at

 

            // Convert the date to yyyy-mm-dd format

 

            created_at = created_at.toISOString().slice(0,10)

 


 

  // this is BRE-99 body

 

        let BRE_101_body = {

 

            "auth": process.env.BRE_101_AUTH,

 

            "bureau_selection":"true",

 

            "lnt_amount_flag": "false", //changes for LNT amount received

 

            "body": {

 

                "id": String(applicant_data.id || ""), //Applicant ID

 

                "lead_id": String(lead_data.id || ""), // Lead ID

 

                "lo_emp_id": String(user_data.employee_code || ""),

 

                "branch_name":String(user_data.branch || ""),

 

                "created_at"                : String(created_at), // lead table created_at

 

                "Bureau_Type"               : String(personal_data.bre99_bureau_type),

 

                "applicant_type"            : applicant_data.is_primary ? "Primary":"Co-Appilcant",

 

                "applicant_details" : {

 

                    "loan_type"             : String(lead_data.loan_type),

 

                    "purpose_of_loan"       : String(lead_data.purpose_of_loan),

 

                    "property_type"         : String(lead_data.property_type),

 

                    "mobile_number"         : String(personal_data.mobile_number),

 

                    "is_mobile_verified"    : applicant_data.is_mobile_verified ? "True":"False",

 

                    "date_of_birth"         : String(personal_data.date_of_birth),

 

                    "applied_amount"        : String(lead_data.applied_amount) // lead table amount

 

                },

 

                "personal_details": {

 

                    "how_would_you_like_to_proceed" :  "Manual", // This will change in future possible options are Manual/EKYC/OCR

 

                    "first_name"                    :   String(personal_data.first_name),

 

                    "middle_name"                   :   String(personal_data.middle_name),

 

                    "last_name"                     :   String(personal_data.last_name),

 

                    "gender"                        :   String(personal_data.gender),

 

                    "father_husband_name"           :   String(personal_data.father_name),

 

                    "mother_name"                   :   String(personal_data.mother_name),

 

                    "marital_status"                :   String(personal_data.marital_status),

 

                    "spouse_name"                   :   String(personal_data.spouse_name),// Personal details table spouse name

 

                    "religion"                      :   String(personal_data.religion),

 

                    "preferred_language"            :   String(personal_data.preferred_language),

 

                    "qualification"                 :   String(personal_data.qualification),

 

                    "email"                         :   String(personal_data.email),

 

                    "is_email_verified"             :    personal_data.is_email_verified ? "True":"False",

 

                    "id_type"                       :   String(personal_data.id_type),

 

                    "id_number"                     :   String(personal_data.id_number),

 

                    "selected_address_proof"        :   String(personal_data.selected_address_proof),

 

                    "address_proof_number"          :    String(personal_data.address_proof_number),

 

                    "Out_Of_Geographic_Limit"       :   "No",

 

                    "name_as_per_aadhar" : String(personal_data.name_as_per_aadhar), //chnages for aadhar KYC,

                    "eKYC_number_of_attempts"       : personal_data.eKYC_number_of_attempts,

                    "eKYC_last_attempt_datetime"    : personal_data.eKYC_last_attempt_datetime,

                   "is_ekyc": (personal_data?.id_type === 'AADHAR' || personal_data?.selected_address_proof === 'AADHAR')

  ? applicant_data?.is_ekyc_verified === true

    ? "true"

    : applicant_data?.is_ekyc_verified === false

    ? "false"

    : ""

  : ""

 

                    //applicant_data?.is_ekyc_verified?"True":"False"

 

                },

 

                "Existing_customer": {

 

                    "existing_customer_is_existing_customer"    : applicant_data.existing_customer_is_existing_customer ? "Yes": "No",

 

                    "existing_customer_pre_approved_amount"     : String(applicant_data.existing_customer_pre_approved_amount)

 

                },

 

                "Work_And_Income_details": {

 

                    "profession"                : String(work_income_data.profession),

 

                    "company_name"              : String(work_income_data.company_name),

 

                    "total_income"              : String(work_income_data.salary_per_month),

 

                    "PAN/Form_60"               : "PAN", // Work and Income

 

                    "pan_number"                : String(work_income_data?.pan_number) || "", // Work and Income PAN Number //Nishant 27-03-24

 

                    "pf_uan"                    : String(work_income_data.pf_uan),//Nishant 27-03-24

 

                    "no_current_loan"           : String(work_income_data.no_current_loan), //Nishant 27-03-24

 

                    "ongoing_emi"               : String(work_income_data.ongoing_emi),

 

                    "Current_Obligation"        : String(work_income_data.ongoing_emi),

 

                    "working_since"             : String(work_income_data.working_since),

 

                    "mode_of_salary"            : String(work_income_data.mode_of_salary),

 

                    "flat_no_building_name"     : String(work_income_data.flat_no_building_name),

 

                    "street_area_locality"      : String(work_income_data.street_area_locality),

 

                    "town"                      : String(work_income_data.town),

 

                    "landmark"                  : String(work_income_data.landmark),

 

                    "pincode"                   : String(work_income_data.pincode),

 

                    "city"                      : String(work_income_data.city),

 

                    "state"                     : String(work_income_data.state),

 

                    "total_family_number"       : String(work_income_data.total_family_number),

 

                    "total_household_income"    : String(work_income_data.total_household_income),

 

                    "no_of_dependents"          : String(work_income_data.no_of_dependents),//Nishant 27-03-24

 

                    "business_name"             : String(work_income_data.business_name),

 

                    "industries"                : String(work_income_data.industries),

 

                    "gst_number"                : String(work_income_data.gst_number),

 

                    "Town"                      : String(work_income_data.town),

 

                    "Number of Dependents"      : String(work_income_data.no_of_dependents),//Nishant 27-03-24

 

                    "udyam_number"              : String(work_income_data.udyam_number)// Workincome details table udyam number

 

                },

 

                "Address_details": {

 

                    "current_type_of_residence"             : String(address_data.current_type_of_residence),

 

                    "current_flat_no_building_name"         : String(address_data.current_flat_no_building_name),

 

                    "current_street_area_locality"          : String(address_data.current_street_area_locality),

 

                    "current_town"                          : String(address_data.current_town),

 

                    "current_landmark"                      : String(address_data.current_landmark),

 

                    "current_pincode"                       : String(address_data.current_pincode),

 

                    "current_city"                          : String(address_data.current_city),

 

                    "current_state"                         : String(address_data.current_state),

 

                    "current_no_of_year_residing"           : String(address_data.current_no_of_years_residing),

 


 

                    "Additional_address"                    : String(address_data.additional_type_of_residence),// Address details

 

                    "permanent_address_same_as_current"     : String(address_data.extra_params?.additional_address_same_as_current || ""),// address details

 


 

                    "permanent_type_of_residence"           : "", // String(address_data.additional_type_of_residence),

 

                    "permanent_flat_no_building_name"       : String(address_data.additional_flat_no_building_name),

 

                    "permanent_street_area_locality"        : String(address_data.additional_street_area_locality),

 

                    "permanent_town"                        : String(address_data.additional_town),

 

                    "permanent_landmark"                    : String(address_data.additional_landmark),

 

                    "permanent_pincode"                     : String(address_data.additional_pincode),

 

                    "permanent_city"                        : String(address_data.additional_city),

 

                    "permanent_state"                       : String(address_data.additional_state),

 

                    "permanent_no_of_year_residing"         : String(address_data.permanent_no_of_years_residing)

 

                },

 

                "pan_API":{

                    "vendor_name":"nsdl",

                    "response":personal_data?.pan_response || {}

                }, //sanitizeResponse(personal_data?.pan_response,'pan'),

 

                "Bureau": {

 

                    "Bureau_File_Bytes" :String(personal_data.Bureau_File_Bytes)

 

                },

 

 

                //personal_data.dedupe_response

                "Dedupe": personal_data?.dedupe_dump || {},//sanitizeResponse(personal_data?.dedupe_response,"dedupe"),

 

 

                "voter_API":{  //personal_data?.voter_response?.["result"] ||

                    "vendor_name":personal_data?.voter_response?.vendor_name || "",

                    "response":personal_data?.voter_response || {}

                },//sanitizeResponse(personal_data?.voter_response?.["result"],"voter"),

 

                "DL_API":{"vendor_name":personal_data?.dl_response?.vendor_name || "",

                    "response":personal_data?.dl_response || {}

                    },//sanitizeResponse(personal_data?.dl_response?.["result"],"dl"),

 

                "aadhar":ekyc_found == true && ekyc_resp?ekyc_resp:{},

 

 

                // "aadhar": {

 

                //     "is_Aadhar_verified"            :   "" , // "Valid" : "Invalid" : "NA",

 

                //     "Name_as_per_Aadhar"            :   "",

 

                //     "DOB_as_per_aadhar"             :   "",

 

                //     "Address_as_per_aadhar"         :   "",

 

                //     "Gender_as_per_aadhar"          :   "",

 

                //     "Pincode_as_per_aadhar"         :   "",

 

                //     "Fathername_as_per_aadhar"      :   "",

 

                // },

 

                //personal_data.uan_response

 

                "UAN_API":{

                    "vendor_name":personal_data?.uan_response?.vendor_name || "",

                    "response":personal_data?.uan_response || {}

                },//sanitizeResponse(personal_data?.uan_response?.["result"],"uan"),

 

                //work_income_data?.gst_response

 

                "GST_API":{"vendor_name":work_income_data?.gst_response?.vendor_name || "","response":work_income_data?.gst_response || {}},//sanitizeResponse(work_income_data?.gst_response?.["result"],"gst")

 

            }

 

        }


 

        let response         =   await BRE_101_api(BRE_101_body)

 

      console.log("BRE BODY RESP",response)

 

     const run_bureau_api =  response?.data?.body?.bureau_selection

 


 


 

        // Update Dedupe Response Data

 

      let  object =  await prisma.PersonalDetail.update({

 

            where   :   {

 

                applicant_id: Number(id)

 

            },

 

            data: {

 

                'bre99_response'    : response.data,

 

                'bre99_bureau_type' : run_bureau_api

 

            }

 

        })

 


 


 

        res.json({

 

            applicant_personal_detail   : object,

 

            bre_99_response             : response.data,

 

            bre99_bureau_type           : run_bureau_api,

 

            help_text                   : "Front end team, take a note that we are storing the BRE99 response in the personal detail table. This was a requirement from the client."

 

        });

 


 


 

        } catch (error) {

 

            next(error);

 

        }

 

    }

 


 

    // old Bre-99

 


 

        // Bre99 API

 

        async oldBre99(req, res, next) {

 

            try {

 

                // Get Applicant Details

 

                const { id } = req.params;

 

                let object = await prisma.PersonalDetail.findFirst({

 

                    where: {

 

                        applicant_id: Number(id)

 

                    }

 

                });

 

                let applicant_data = await prisma.ApplicantDetail.findUnique({

 

                    where: {

 

                        id: object.applicant_id

 

                    }

 

                });

 


 

                if (!object || object.length === 0) throw Error('No Personal Detail data found for this applicant.');

 


 

                // BRE 99 Object

 

                let body = {

 

                    "Authentication": `${process.env.BRE_99_AUTH}`,

 

                    "Login Date ": new Date().toJSON().slice(0, 10),

 

                    "Login_ID": id,

 

                    "Out_Of_Geographic_Limit": "False",

 

                    "Dedupe_Customer_Type": object.dedupe_response.Dedupe_Customer_Type,

 

                    "Dedupe_Loan_Status": object.dedupe_response.Dedupe_Loan_Status,

 

                    "Dedupe_DPD_History": object.dedupe_response.Dedupe_DPD_History

 

                }

 


 

                let response = await this.bre99_api(body)

 


 

                let rule_array = []

 

                // Set Bureau boolean

 

                rule_array = response.data.body.find(obj => {

 

                    return obj.Rule_Name == "Bureau_Type"

 

                });

 

                const run_bureau_api = rule_array.Rule_Value

 


 


 

                // Update Dedupe Response Data

 

                object =  await prisma.PersonalDetail.update({

 

                    where   :   {

 

                        applicant_id: Number(id)

 

                    },

 

                    data: {

 

                        'bre99_response'    : response.data,

 

                        'bre99_bureau_type' : run_bureau_api

 

                    }

 

                })

 


 


 

                res.json({

 

                    applicant_personal_detail   : object,

 

                    bre_99_response             : response.data,

 

                    bre99_bureau_type           : run_bureau_api,

 

                    help_text                   : "Front end team, take a note that we are storing the BRE99 response in the personal detail table. This was a requirement from the client."

 

                });

 


 

            } catch (error) {

 

                next(error);

 

            }

 

        }

 


 


 

     // Penny Drop API     // BEFORE HYPERVERGE LOGIC >>>

 

    //  async pennyDrop(req, res, next) {

 

    //     try {

 

    //         // Get Applicant Details

 

    //         const { id } = req.params;

 

    //         const { account_number, ifsc_code, account_holder_name, entity_type, account_type, bank_name, branch_name, banking_id, bank_statement_url, bank_statement_image } = req.body;

 


 

    //         let applicant_data = await prisma.ApplicantDetail.findUnique({

 

    //             where: {

 

    //                 id:  Number(id)

 

    //             }

 

    //         });

 

    //         if (!applicant_data) throw Error('No Applicant Detail data found for this applicant.');

 


 

    //         // Get or Create BankingDetails where account number, account holder name and ifsc code matches

 

    //         let banking_data = await prisma.BankingDetails.findFirst({      // ** HERE

 

    //             where: {

 

    //                 account_number: account_number,

 

    //                 // account_holder_name: account_holder_name,

 

    //                 ifsc_code: ifsc_code,

 

    //                 // applicant_id: Number(id),

 

    //                 lead_id: Number(applicant_data.lead_id),

 


 

    //                 extra_params:{

 

    //                     equals:null

 

    //                 }

 

    //             },

 

    //         });

 

    //         if (banking_data) throw Error('This Bank Account is already added.');

 


 


 


 

    //         console.log("BANKING",banking_data)

 


 


 

    //         // let personal_data = await prisma.PersonalDetail.findUnique({

 

    //         //     where: {

 

    //         //         applicant_id:  Number(id)

 

    //         //     }

 

    //         // });

 

    //         // if (!personal_data || personal_data.length === 0) throw Error('No Personal Detail data found for this applicant.');

 


 

    //         let body = {

 

    //            "task" : "bankTransfer",

 

    //            "essentials": {

 

    //                "beneficiaryAccount": account_number,

 

    //                "beneficiaryIFSC": ifsc_code,

 

    //                "beneficiaryMobile": "",

 

    //                "beneficiaryName": account_holder_name,

 

    //                "remarks": "",

 

    //                "nameMatchScore": "",

 

    //                "nameFuzzy" : "true",

 

    //                "email" : ""

 

    //             }

 

    //         }

 


 

    //         // let access_token    = await this.generatePennyDropToken()

 

    //         let response    = await this.penny_drop_api(process.env.PENNY_DROP_AUTH, body)

 


 

    //         let extraParams = applicant_data.extra_params;

 

    //         extraParams.banking_progress = 100;

 


 

    //         applicant_data.extra_params = extraParams;

 


 


 


 

    //         try{

 

    //             // Update Penny Drop Response Data

 

    //             applicant_data =  await prisma.ApplicantDetail.update({

 

    //                 where   :   {

 

    //                     id: Number(id)

 

    //                 },

 

    //                 data: {

 

    //                     'penny_drop_response'  : response.data,

 

    //                    // 'extra_params': applicant_data.extra_params

 

    //                 }

 

    //             })

 

    //             if (response?.data?.result?.active !== 'no') {

 

    //                 applicant_data = await prisma.ApplicantDetail.update({

 

    //                     where: {

 

    //                         id: Number(id)

 

    //                     },

 

    //                     data: {

 

    //                         'extra_params': applicant_data.extra_params

 

    //                     }

 

    //                 })

 

    //             }

 

    //             if (!banking_data) {

 

    //                 banking_data = await prisma.BankingDetails.create({

 

    //                     data: {

 

    //                         applicant_id: Number(id),

 

    //                         account_number: account_number,

 

    //                         account_holder_name: account_holder_name,

 

    //                         ifsc_code: ifsc_code,

 

    //                         entity_type: entity_type,

 

    //                         account_type: account_type,

 

    //                         bank_name: bank_name,

 

    //                         branch_name: branch_name,

 

    //                         bank_statement_url: bank_statement_url,

 

    //                         bank_statement_image: bank_statement_image,

 

    //                         penny_drop_response: response.data,

 

    //                         lead_id: Number(applicant_data.lead_id),

 

    //                     },

 

    //                 });

 

    //             } else if (banking_id) {

 

    //                 banking_data = await prisma.BankingDetails.update({

 

    //                     where: {

 

    //                         id: banking_id,

 

    //                     },

 

    //                     data: {

 

    //                         penny_drop_response: response.data,

 

    //                     },

 

    //                 });

 

    //             }

 


 

    //             if(response.data.result.active == 'yes'){

 

    //                 res.json({

 

    //                     banking_details: banking_data,

 

    //                     penny_drop_response: response.data,

 

    //                     help_text: "Front end team, take a note that we are storing the Penny Drop response in the personal detail table. This was a requirement from the client.",

 

    //                 });

 

    //             } else {

 

    //                 res.status(500).json({ message: "Penny Drop API failed", penny_drop_response: response.data });

 

    //             }

 


 

    //         }catch(error){

 

    //             console.log(error)

 

    //             res.status(500).json({message: 'Penny Drop API failed', error: error});

 

    //         }

 


 


 

    //     } catch(error){

 

    //         next(error);

 

    //     }

 

    // }

 


 


 


 


 


 

    // new penny drop after HYPER VERGE >>>>

 


 

    async pennyDrop(req, res, next) {

 

        try {

 

            // Get Applicant Details

 

            const { id } = req.params;

 

            const { account_number, ifsc_code, account_holder_name, entity_type, account_type, bank_name, branch_name, banking_id, bank_statement_url, bank_statement_image } = req.body;

 

         

 

            let applicant_data = await prisma.ApplicantDetail.findUnique({

 

                where: {

 

                    id:  Number(id)

 

                }

 

            });

 

            if (!applicant_data) throw Error('No Applicant Detail data found for this applicant.');

 

 

            // Get or Create BankingDetails where account number, account holder name and ifsc code matches

 

            let banking_data = await prisma.BankingDetails.findFirst({      // ** HERE

 

                where: {

 

                    account_number: account_number,

 

                    // account_holder_name: account_holder_name,

 

                    ifsc_code: ifsc_code,

 

                    // applicant_id: Number(id),

 

                    lead_id: Number(applicant_data.lead_id),

 


 

                    extra_params:{

 

                        equals:prisma.JsonNull

 

                    },

 

                    penny_drop_response: {

                        path: ['result', 'active'],

                        equals: 'yes'

                      }

 

                },

 

            });

 

            if (banking_data) throw Error('This Bank Account is already added.');


 

            console.log("BANKING",banking_data);

 

 


 

            let personal_data = await prisma.PersonalDetail.findUnique({

 

                where: {

 

                    applicant_id:  Number(id)

 

                }

 

            });

 

            if (!personal_data || personal_data.length === 0) throw Error('No Personal Detail data found for this applicant.');

 

            const random_type = await prisma.thirdPartyApiCollection.findMany({

 

                where: {

 

                    type: 'Penny Drop',

 

                    random: true,

 

                },

 

                select: {

 

                    type_id: true,

 

                }

 

              });

 

 

 

              let selectedTypeId = 0;

 

 

 

              if (random_type?.length > 0) {

 

                const randomIndex = Math.floor(Math.random() * random_type.length);

 

                selectedTypeId = random_type[randomIndex].type_id;

 

            }

 

            else {

 

            const dbType = await prisma.thirdPartyApiCollection.findFirst({

 

                where: {

 

                    type: 'Penny Drop',

 

                    status: true,

 

                    random: false,

 

                },

 

                select: {

 

                    type_id: true

 

                }

 

              });

 

                if (dbType && dbType?.type_id || dbType?.type_id == 0) {

 

                  selectedTypeId = dbType.type_id;

 

                }

 

            }

 

 

            let body = {

 

               "task" : "bankTransfer",

 

               "essentials": {

 

                   "beneficiaryAccount": account_number,

 

                   "beneficiaryIFSC": ifsc_code,

 

                   "beneficiaryMobile": "",

 

                   "beneficiaryName": account_holder_name,

 

                   "remarks": "",

 

                   "nameMatchScore": "",

 

                   "nameFuzzy" : "true",

 

                   "email" : ""

 

                }

 

            }

 


 

            let response;

 


 

            if (selectedTypeId === 1) { // Hyperverge api call

 

                body = {

 

                    "ifsc": ifsc_code,

 

                    "accountNumber": account_number,

 

                }

 


 

                response = await this.penny_drop_api_(body)

 

                if (response?.data?.status === 'success' && response?.data?.result?.bankTxnStatus == true) {

 

                    response.data.result.active = 'yes'

 

                }

 


 

            }

 


 

            else {

 

                // let access_token    = await this.generatePennyDropToken()

 

                response    = await this.penny_drop_api(process.env.PENNY_DROP_AUTH, body)

 

            }

 

 

            console.log("RESPONSE")

         

 

            let extraParams = applicant_data.extra_params;

 

            extraParams.banking_progress = 100;

 

 

            applicant_data.extra_params = extraParams;

 

           

 

        

 


 

            try{

 

                // Update Penny Drop Response Data

 

                applicant_data =  await prisma.ApplicantDetail.update({

 

                    where   :   {

 

                        id: Number(id)

 

                    },

 

                    data: {

 

                        'penny_drop_response'  : response.data,

 

                       // 'extra_params': applicant_data.extra_params

 

                    }

 

                })

 

                if (response?.data?.result?.active !== 'no') {

 

                    applicant_data = await prisma.ApplicantDetail.update({

 

                        where: {

 

                            id: Number(id)

 

                        },

 

                        data: {

 

                            'extra_params': applicant_data.extra_params

 

                        }

 

                    })

 

                }

 

                if (!banking_data) {

 

                    banking_data = await prisma.BankingDetails.create({

 

                        data: {

 

                            applicant_id: Number(id),

 

                            account_number: account_number,

 

                            account_holder_name: account_holder_name,

 

                            ifsc_code: ifsc_code,

 

                            entity_type: entity_type,

 

                            account_type: account_type,

 

                            bank_name: bank_name,

 

                            branch_name: branch_name,

 

                            bank_statement_url: bank_statement_url,

 

                            bank_statement_image: bank_statement_image,

 

                            penny_drop_response: response.data,

 

                            lead_id: Number(applicant_data.lead_id),

 

                        },

 

                    });

 

                } else if (banking_id) {

 

                    banking_data = await prisma.BankingDetails.update({

 

                        where: {

 

                            id: banking_id,

 

                        },

 

                        data: {

 

                            penny_drop_response: response.data,

 

                        },

 

                    });

 

                }

 

 

                if(response.data.result.active == 'yes'){

 

                    res.json({

 

                        banking_details: banking_data,

 

                        penny_drop_response: response.data,

 

                        help_text: "Front end team, take a note that we are storing the Penny Drop response in the personal detail table. This was a requirement from the client.",

 

                    });

 

                } else {

 

                    res.status(500).json({ message: "Penny Drop API failed", penny_drop_response: response.data });

 

                }

 

 

            }catch(error){

 

                console.log(error)

 

                res.status(500).json({message: 'Penny Drop API failed', error: error});

 

            }

 

         

 


 

        } catch(error){

 

            next(error);

 

        }

 

    }

 


 


 


 

    // Penny Drop API

 

    async pennyDropold(req, res, next) {

 

        try {

 

            // Get Applicant Details

 

            const { id } = req.params;

 

            const { account_number, ifsc_code, account_holder_name, entity_type, account_type, bank_name, branch_name, banking_id, bank_statement_url, bank_statement_image } = req.body;

 


 

            let applicant_data = await prisma.ApplicantDetail.findUnique({

 

                where: {

 

                    id:  Number(id)

 

                }

 

            });

 

            if (!applicant_data) throw Error('No Applicant Detail data found for this applicant.');

 


 

            // Get or Create BankingDetails where account number, account holder name and ifsc code matches

 

            let banking_data = await prisma.BankingDetails.findFirst({

 

                where: {

 

                    account_number: account_number,

 

                    // account_holder_name: account_holder_name,

 

                    ifsc_code: ifsc_code,

 

                    // applicant_id: Number(id),

 

                    lead_id: Number(applicant_data.lead_id),

 

                },

 

            });

 

            if (banking_data) throw Error('This Bank Account is already added.');

 


 


 

            // let personal_data = await prisma.PersonalDetail.findUnique({

 

            //     where: {

 

            //         applicant_id:  Number(id)

 

            //     }

 

            // });

 

            // if (!personal_data || personal_data.length === 0) throw Error('No Personal Detail data found for this applicant.');

 


 

            let body = {

 

               "task" : "bankTransfer",

 

               "essentials": {

 

                   "beneficiaryAccount": account_number,

 

                   "beneficiaryIFSC": ifsc_code,

 

                   "beneficiaryMobile": "",

 

                   "beneficiaryName": account_holder_name,

 

                   "remarks": "",

 

                   "nameMatchScore": "",

 

                   "nameFuzzy" : "true",

 

                   "email" : ""

 

                }

 

            }

 


 

            // let access_token    = await this.generatePennyDropToken()

 

            let response    = await this.penny_drop_api(process.env.PENNY_DROP_AUTH, body)

 


 


 

            try{

 

                // Update Penny Drop Response Data

 

                applicant_data =  await prisma.ApplicantDetail.update({

 

                    where   :   {

 

                        id: Number(id)

 

                    },

 

                    data: {

 

                        'penny_drop_response'  : response.data

 

                    }

 

                })

 


 

                if (!banking_data) {

 

                    banking_data = await prisma.BankingDetails.create({

 

                        data: {

 

                            applicant_id: Number(id),

 

                            account_number: account_number,

 

                            account_holder_name: account_holder_name,

 

                            ifsc_code: ifsc_code,

 

                            entity_type: entity_type,

 

                            account_type: account_type,

 

                            bank_name: bank_name,

 

                            branch_name: branch_name,

 

                            bank_statement_url: bank_statement_url,

 

                            bank_statement_image: bank_statement_image,

 

                            penny_drop_response: response.data,

 

                            lead_id: Number(applicant_data.lead_id),

 

                        },

 

                    });

 

                } else if (banking_id) {

 

                    banking_data = await prisma.BankingDetails.update({

 

                        where: {

 

                            id: banking_id,

 

                        },

 

                        data: {

 

                            penny_drop_response: response.data,

 

                        },

 

                    });

 

                }

 


 

                if(response.data.result.active == 'yes'){

 

                    res.json({

 

                        banking_details: banking_data,

 

                        penny_drop_response: response.data,

 

                        help_text: "Front end team, take a note that we are storing the Penny Drop response in the personal detail table. This was a requirement from the client.",

 

                    });

 

                } else {

 

                    res.status(500).json({ message: "Penny Drop API failed", penny_drop_response: response.data });

 

                }

 


 

            }catch(error){

 

                console.log(error)

 

                res.status(500).json({message: 'Penny Drop API failed', error: error});

 

            }

 


 


 

        } catch(error){

 

            next(error);

 

        }

 

    }

 


 

    // Account Aggregator API

 

    async account_aggregator_initiate_by_phone(req, res, next) {

 

        try {

 

            const { id }            =   req.params;

 

            const { phone_number }  =   req.body

 


 

            // Get Applicant Data

 

            let applicant_data = await prisma.ApplicantDetail.findUnique({

 

                where: {

 

                    id: Number(id)

 

                }

 

            });

 

            if (!applicant_data || applicant_data.length === 0) throw Error('No Applicant Detail data found for this applicant.');

 


 

            // Get Personal Data

 

            let personal_data = await prisma.PersonalDetail.findFirst({

 

                where: {

 

                    applicant_id: Number(id)

 

                }

 

            });

 

            if (!personal_data || personal_data.length === 0) throw Error('No Personal Detail data found for this applicant.');
 

            let body = {

 

                "phoneNumber": phone_number,

 

                "templateType": "UNDERWRITING",

 

                "trackingId": `${process.env.ACCOUNT_AGGREGATOR_TRACKINGID}_AAID_${id}`,

 

                "fipIds":[

 

                    "" // <-- need this in Production

 

                ],

 

                "redirectionUrl":"http://google.com" // <-- need this in Production

 

            }

 


 

            let response = await this.acc_agg_initiate_by_phone_api(body);

 

            if(!response || !response?.data?.redirectionUrl) throw new Error("Error In Account Aggregator")

 


 

            // Send SMS

 

            let sms_response = await this.sendSMSMaster(

 

                phone_number,

 

                `Dear Customer, Please use this link ${response.data.redirectionUrl} to approve your consent raised for fetching the financial information from your accounts for Aggregated statement. If the consent request is not initiated by you, please contact the customer care. India Shelter Finance`,

 

                process.env.SMS_DltEntityId,

 

                "1007167895730404153",

 

                process.env.SMS_SmsType

 

            )

 

            // set initiated date and time field

 

            const date = new Date();

 

            //initiated_time

 

 

            const pad = (n) => n.toString().padStart(2, '0');

 

  const day = pad(date.getDate());

  const month = pad(date.getMonth() + 1); // Months are 0-based

  const year = date.getFullYear();

 

  let hours = date.getHours();

  const minutes = pad(date.getMinutes());

  const seconds = pad(date.getSeconds());

  const ampm = hours >= 12 ? 'pm' : 'am';

 

  hours = hours % 12;

  hours = hours ? hours : 12; // the hour '0' should be '12'

  hours = pad(hours);

 

  const formatted = `${day}/${month}/${year} ${hours}:${minutes}:${seconds} ${ampm}`

 

 


 

            // Update Response Data

 

            personal_data =  await prisma.PersonalDetail.update({

 

                where   :   {

 

                    id: Number(personal_data.id)

 

                },

 

                data: {

 

                    'account_aggregator_response_initiate_by_phone'  : {...response.data,initiated_time:formatted}

 

                }

 

            })

 


 

            res.json({

 

                "personal_data"                                 :   personal_data,

 

                "sms_response"                                  :   sms_response.data,

 

                "account_aggregator_response_initiate_by_phone" :   response.data

 

            });

 


 

        } catch (error) {

 

            next(error);

 

        }

 

    }

 


 

    async account_aggregator_regenerate_redirection(req, res, next) {

 

        try {

 

            const { id }            =   req.params;

 

            const { referenceId }   =   req.body;

 


 

            // Get Applicant Data

 

            let applicant_data = await prisma.ApplicantDetail.findUnique({

 

                where: {

 

                    id: Number(id)

 

                }

 

            });

 

            if (!applicant_data || applicant_data.length === 0) throw Error('No Applicant Detail data found for this applicant.');

 


 

            // Get Personal Data

 

            let personal_data = await prisma.PersonalDetail.findFirst({

 

                where: {

 

                    applicant_id: Number(id)

 

                }

 

            });

 

            if (!personal_data || personal_data.length === 0) throw Error('No Personal Detail data found for this applicant.');

 


 

            let body = {

 

                "trackingId": `${process.env.ACCOUNT_AGGREGATOR_TRACKINGID}_AAID_${id}`,

 

                "referenceId": referenceId,

 

                "fipIds":[

 

                    "" // <-- need this in Production

 

                ],

 

                "redirectionUrl":"http://google.com" // <-- need this in Production

 

            }

 


 

            let response = await this.acc_agg_regenerate_redirection_api(body)

 


 

            // Send SMS

 

            let sms_response = await this.sendSMSMaster(

 

                personal_data.mobile_number,

 

                `Dear Customer, Please use this link ${response.data.redirectionUrl} to approve your consent raised for fetching the financial information from your accounts for Aggregated statement. If the consent request is not initiated by you, please contact the customer care. India Shelter Finance`,

 

                process.env.SMS_DltEntityId,

 

                "1007169579477031556",

 

                process.env.SMS_SmsType

 

            )

 


 


 

            // Update Response Data

 

            personal_data =  await prisma.PersonalDetail.update({

 

                where   :   {

 

                    id: Number(personal_data.id)

 

                },

 

                data: {

 

                    'account_aggregator_response_regenerate_redirection_api'  : response.data

 

                }

 

            })

 


 


 

            res.json({

 

                "personal_data"                 :   personal_data,

 

                "sms_response"                  :   sms_response.data,

 

                "account_aggregator_response"   :   response.data

 

            });

 


 

        } catch (error) {

 

            next(error);

 

        }

 

    }


        async account_aggregator_tracking_status(req, res, next) {

 

        try {

 

            const { id }            =   req.params;

 

            const { referenceId }   =   req.body;

 


 

            let account_list = [];

 

            let banking_data = null;

 


 

            // Get Applicant Data

 

            let applicant_data = await prisma.ApplicantDetail.findUnique({

 

                where: {

 

                    id: Number(id)

 

                }

 

            });

 

            if (!applicant_data || applicant_data.length === 0) throw Error('No Applicant Detail data found for this applicant.');

 


 

            // Get Personal Data

 

            let personal_data = await prisma.PersonalDetail.findFirst({

 

                where: {

 

                    applicant_id: Number(id)

 

                }

 

            });

 

            if (!personal_data || personal_data.length === 0) throw Error('No Personal Detail data found for this applicant.');

 


 

            let body = {

 

                "trackingId": `${process.env.ACCOUNT_AGGREGATOR_TRACKINGID}_AAID_${id}`,

 

                "referenceId": referenceId,

 

            }

 


 

            // Call tracking status api

 

            let response = await this.acc_agg_get_tracking_status_api(body)

 


 

            if(response?.data?.status != 'COMPLETED'){

 

                let obj = {account_aggregator_response:{

                    status:response?.data?.status,

                    message:'Status is not completed yet. Please try again later.'

                }}

 

            return res.json(obj);

 

        }

           

 

                // throw new Error('Account Aggregator API is not completed yet.')

 

 

                // attach date and time for completion

 

                            // set initiated date and time field

 

            const date = new Date();

 

            //initiated_time

 

 

            const pad = (n) => n.toString().padStart(2, '0');

 

  const day = pad(date.getDate());

  const month = pad(date.getMonth() + 1); // Months are 0-based

  const year = date.getFullYear();

 

  let hours = date.getHours();

  const minutes = pad(date.getMinutes());

  const seconds = pad(date.getSeconds());

  const ampm = hours >= 12 ? 'pm' : 'am';

 

  hours = hours % 12;

  hours = hours ? hours : 12; // the hour '0' should be '12'

  hours = pad(hours);

 

  const formatted = `${day}/${month}/${year} ${hours}:${minutes}:${seconds} ${ampm}`

 

//completed_time

 

 

 

 


 

            // JSON SAVE TO S3

 

            // Convert acc_agg_json_response.data to a JSON string format

 

            let acc_agg_json_response       = await this.acc_agg_get_json_data_api(body)

 

            let acc_agg_json_response_raw   = acc_agg_json_response.data

 

            const jsonString            = JSON.stringify(acc_agg_json_response.data);

 

            const json_unique_filename  = `${uuidv4()}.json`;

 

            const json_params = {

 

                Bucket: process.env.S3_BUCKET,

 


                Key: `${process.env.AWS_UPLOAD_FOLER}/${json_unique_filename}`,
 

                Body: jsonString,

 

                ContentType: 'application/json'

 

            };

 

            // Upload JSON to S3 using v3

 

            await s3Client.send(new PutObjectCommand(json_params));

 

            // Construct the URL for the uploaded object

 

             acc_agg_json_response = {

                url: `https://${process.env.S3_BUCKET}.s3.${process.env.S3_REGION}.amazonaws.com/${process.env.AWS_UPLOAD_FOLER}/${json_unique_filename}`,

                fetch_url: `${process.env.PRODUCTION_URL}api/doc/get/${process.env.AWS_UPLOAD_FOLER}/${json_unique_filename}`

            };

 


 


 

            // PDF SAVE TO S3

 

            // Convert acc_agg_pdf_response.data to a buffer for the upload

 

            // let acc_agg_pdf_response    = await this.acc_agg_get_pdf_data_api(body)

 

            // const pdfBuffer = Buffer.from(acc_agg_pdf_response.data, 'binary');

 

            // const pdf_unique_filename = `${uuidv4()}.pdf`;

 

            let docBody = {

 

                "trackingId": `${process.env.ACCOUNT_AGGREGATOR_TRACKINGID}_AAID_${id}`,

 

                "referenceId": referenceId,

 

            }

 


 

            let acc_agg_pdf_response = await uploadDocumentToS3(docBody,{type : 'pdf'});

 

            // Handle analytics excel response

 

            let acc_agg_excel_response = await uploadDocumentToS3(docBody,{type:'excel'});

 

            // const params = {

 

            //     Bucket: process.env.S3_BUCKET,

 

            //     Key: pdf_unique_filename,

 

            //     Body: pdfBuffer,

 

            //     ContentType: 'application/pdf'

 

            // };

 

            // // Upload PDF to S3 using v3

 

            // await s3Client.send(new PutObjectCommand(params));

 

            // // Construct the URL for the uploaded object

 

            // acc_agg_pdf_response = {

 

            //     url: `https://${process.env.S3_BUCKET}.s3.${process.env.S3_REGION}.amazonaws.com/${pdf_unique_filename}`,

 

            //     fetch_url: `${process.env.PRODUCTION_URL}api/doc/get/${pdf_unique_filename}`

 

            // };

 


 


 

            // Analytics JSON SAVE TO S3

 

            // Convert acc_agg_json_response.data to a JSON string format

 

            let analytics_json_response       = await this.acc_agg_fetch_analytics_json_data_api(body)

 

            let analytics_json_response_raw   = analytics_json_response.data

 

            const analytics_json_string             = JSON.stringify(analytics_json_response.data);

 

            const analytics_json_unique_filename    = `AccountAggregator/${applicant_data.id}_${applicant_data.lead_id}_${new Date().toISOString().replace(/[:.]/g, '-')}.json`

 

            const analytics_json_params = {

 

                Bucket: process.env.S3_BUCKET,

 


                Key: `${process.env.AWS_UPLOAD_FOLER}/${analytics_json_unique_filename}`,
 

                Body: analytics_json_string,

 

                ContentType: 'application/json'

 

            };

 

            // Upload JSON to S3 using v3

 

            await s3Client.send(new PutObjectCommand(analytics_json_params));

 

            // Construct the URL for the uploaded object

 

            analytics_json_response = {

 

                url: `https://${process.env.S3_BUCKET}.s3.${process.env.S3_REGION}.amazonaws.com/${process.env.AWS_UPLOAD_FOLER}/${analytics_json_unique_filename}`,

 

                fetch_url: `${process.env.PRODUCTION_URL}api/doc/get/${process.env.AWS_UPLOAD_FOLER}/${analytics_json_unique_filename}`

 

            };

 


 

            // Analytics Excel SAVE TO S3

 


 

            let analytics_excel_response =await uploadDocumentToS3(docBody,{type:'analyticexcel'});

 

            // let analytics_excel_response_raw   = analytics_excel_response.data

 

            // const analytics_excel_string            = JSON.stringify(analytics_excel_response.data);

 

            // const analytics_excel_unique_filename  = `${uuidv4()}.xlsx`;

 

            // const analytics_excel_params = {

 

            //     Bucket: process.env.S3_BUCKET,

 

            //     Key: analytics_excel_unique_filename,

 

            //     Body: analytics_excel_string,

 

            //     ContentType: 'application/xml'

 

            // };

 

            // // Upload Excel to S3 using v3

 

            // await s3Client.send(new PutObjectCommand(analytics_excel_params));

 

            // // Construct the URL for the uploaded object

 

            // analytics_excel_response = {

 

            //     url: `https://${process.env.S3_BUCKET}.s3.${process.env.S3_REGION}.amazonaws.com/${analytics_excel_unique_filename}`,

 

            //     fetch_url: `${process.env.PRODUCTION_URL}api/doc/get/${analytics_excel_unique_filename}`

 

            // };

 


 


 

            // Update Response Data

 

            personal_data =  await prisma.PersonalDetail.update({

 

                where   :   {

 

                    id: Number(personal_data.id)

 

                },

 

                data: {

 

                    'account_aggregator_response_tracking_status'               : {...response.data,completed_time:formatted},

 

                    'account_aggregator_response_get_json_data_by_tracking_id'  : acc_agg_json_response,

 

                    'account_aggregator_response_get_pdf_data_by_tracking_id'   : acc_agg_pdf_response,

 

                    'account_aggregator_response_get_excel_data_by_tracking_id' : acc_agg_excel_response,

 

                    'account_aggregator_response_fetch_analytics_json'          : analytics_json_response,

 

                    'account_aggregator_response_fetch_analytics_excel'         : analytics_excel_response,

 

                }

 

            })

 


 

            // Loop accounts and create banking details

 

            for (let index = 0; index < analytics_json_response_raw.account.length; index++) {

 

                const account = analytics_json_response_raw.account[index];

 


 

                // Get or Create BankingDetails where account number, account holder name and ifsc code matches

 

                banking_data = await prisma.BankingDetails.findFirst({

 

                    where: {

 

                        bank_name           :   account.fipName,

 

                        account_number      :   account.maskedAccountNumber,

 

                        // applicant_id        :   Number(id),

 

                        lead_id             :   Number(applicant_data.lead_id),

 

                    }

 

                });

 

                if (!banking_data || banking_data.length === 0) {

 


 

                    console.log(JSON.stringify(analytics_json_response_raw))

 

                    banking_data = await prisma.BankingDetails.create({

 

                        data: {

 

                            applicant_id                                        :   Number(id),

 

                            bank_name                                           :   account?.fipName,

 

                            account_number                                      :   account?.maskedAccountNumber,

 

                            account_holder_name                                 :   account?.data?.Profile?.Holders?.Holder?.name || '',

 

                            mobile_number                                       :   account?.data?.Profile?.Holders?.Holder?.mobile || '',

 

                            bank_statement_url                                  :   analytics_json_response?.url || '',

 

                            lead_id                                             :   Number(applicant_data.lead_id),

 

                            account_type                                        :   '', //analytics_json_response_raw.analytics?.accountProfiles[index]?.Account?.acctype || '', Santosh sir asked me to do this comment

 

                            ifsc_code                                           :   analytics_json_response_raw.analytics?.accountProfiles[index]?.summary?.ifsc || '',

 

                            branch_name                                         :   analytics_json_response_raw.analytics?.accountProfiles[index]?.summary?.branch || '',

 

                            account_aggregator_response                         :   analytics_json_response_raw,

 

                            account_aggregator_file_paths                       :   {

 

                                acc_agg_json_response: acc_agg_json_response,

 

                                acc_agg_pdf_response: acc_agg_pdf_response,

 

                                acc_agg_excel_response:acc_agg_excel_response,

 

                                analytics_json_response: analytics_json_response,

 

                                analytics_excel_response: analytics_excel_response

 

                            },

 

                        }

 

                    });

 


 


 

                    // Add banking_data to account_list

 

                    account_list.push(banking_data)

 

                }

 


 

            }

 


 


 

            res.json({

 

                "personal_data"                                             : personal_data,

 

                "account_aggregator_response"                               : response.data,

 

                'account_aggregator_response_get_json_data_by_tracking_id'  : acc_agg_json_response,

 

                'account_aggregator_response_get_pdf_data_by_tracking_id'   : acc_agg_pdf_response,

 

                "account_list"                                              : account_list,

 

                "banking_details"                                           : banking_data,

 

            });

 


 

        } catch (error) {

 

            next(error);

 

        }

 

    }

 


 

    async account_aggregator_tracking_status_old(req, res, next) {

 

        try {

 

            const { id }            =   req.params;

 

            const { referenceId }   =   req.body;

 


 

            let account_list = [];

 

            let banking_data = null;

 


 

            // Get Applicant Data

 

            let applicant_data = await prisma.ApplicantDetail.findUnique({

 

                where: {

 

                    id: Number(id)

 

                }

 

            });

 

            if (!applicant_data || applicant_data.length === 0) throw Error('No Applicant Detail data found for this applicant.');

 


 

            // Get Personal Data

 

            let personal_data = await prisma.PersonalDetail.findFirst({

 

                where: {

 

                    applicant_id: Number(id)

 

                }

 

            });

 

            if (!personal_data || personal_data.length === 0) throw Error('No Personal Detail data found for this applicant.');

 


 

            let body = {

 

                "trackingId": `${process.env.ACCOUNT_AGGREGATOR_TRACKINGID}_AAID_${id}`,

 

                "referenceId": referenceId,

 

            }

 


 

            // Call tracking status api

 

            let response = await this.acc_agg_get_tracking_status_api(body)

 


 

            if(response?.data?.status != 'COMPLETED'){

 

                let obj = {account_aggregator_response:{

                    status:response?.data?.status,

                    message:'Status is not completed yet. Please try again later.'

                }}

 

            return res.json(obj);

 

        }

           

 

                // throw new Error('Account Aggregator API is not completed yet.')

 

 

                // attach date and time for completion

 

                            // set initiated date and time field

 

            const date = new Date();

 

            //initiated_time

 

 

            const pad = (n) => n.toString().padStart(2, '0');

 

  const day = pad(date.getDate());

  const month = pad(date.getMonth() + 1); // Months are 0-based

  const year = date.getFullYear();

 

  let hours = date.getHours();

  const minutes = pad(date.getMinutes());

  const seconds = pad(date.getSeconds());

  const ampm = hours >= 12 ? 'pm' : 'am';

 

  hours = hours % 12;

  hours = hours ? hours : 12; // the hour '0' should be '12'

  hours = pad(hours);

 

  const formatted = `${day}/${month}/${year} ${hours}:${minutes}:${seconds} ${ampm}`

 

//completed_time

 

 

 

 


 

            // JSON SAVE TO S3

 

            // Convert acc_agg_json_response.data to a JSON string format

 

            let acc_agg_json_response       = await this.acc_agg_get_json_data_api(body)

 

            let acc_agg_json_response_raw   = acc_agg_json_response.data

 

            const jsonString            = JSON.stringify(acc_agg_json_response.data);

 

            const json_unique_filename  = `${uuidv4()}.json`;

 

            const json_params = {

 

                Bucket: process.env.S3_BUCKET,

 

                Key: json_unique_filename,

 

                Body: jsonString,

 

                ContentType: 'application/json'

 

            };

 

            // Upload JSON to S3 using v3

 

            await s3Client.send(new PutObjectCommand(json_params));

 

            // Construct the URL for the uploaded object

 

            acc_agg_json_response = {

 

                url: `https://${process.env.S3_BUCKET}.s3.${process.env.S3_REGION}.amazonaws.com/${json_unique_filename}`,

 

                fetch_url: `${process.env.PRODUCTION_URL}api/doc/get/${json_unique_filename}`

 

            };

 


 


 

            // PDF SAVE TO S3

 

            // Convert acc_agg_pdf_response.data to a buffer for the upload

 

            // let acc_agg_pdf_response    = await this.acc_agg_get_pdf_data_api(body)

 

            // const pdfBuffer = Buffer.from(acc_agg_pdf_response.data, 'binary');

 

            // const pdf_unique_filename = `${uuidv4()}.pdf`;

 

            let docBody = {

 

                "trackingId": `${process.env.ACCOUNT_AGGREGATOR_TRACKINGID}_AAID_${id}`,

 

                "referenceId": referenceId,

 

            }

 


 

            let acc_agg_pdf_response = await uploadDocumentToS3(docBody,{type : 'pdf'});

 

            // Handle analytics excel response

 

            let acc_agg_excel_response = await uploadDocumentToS3(docBody,{type:'excel'});

 

            // const params = {

 

            //     Bucket: process.env.S3_BUCKET,

 

            //     Key: pdf_unique_filename,

 

            //     Body: pdfBuffer,

 

            //     ContentType: 'application/pdf'

 

            // };

 

            // // Upload PDF to S3 using v3

 

            // await s3Client.send(new PutObjectCommand(params));

 

            // // Construct the URL for the uploaded object

 

            // acc_agg_pdf_response = {

 

            //     url: `https://${process.env.S3_BUCKET}.s3.${process.env.S3_REGION}.amazonaws.com/${pdf_unique_filename}`,

 

            //     fetch_url: `${process.env.PRODUCTION_URL}api/doc/get/${pdf_unique_filename}`

 

            // };

 


 


 

            // Analytics JSON SAVE TO S3

 

            // Convert acc_agg_json_response.data to a JSON string format

 

            let analytics_json_response       = await this.acc_agg_fetch_analytics_json_data_api(body)

 

            let analytics_json_response_raw   = analytics_json_response.data

 

            const analytics_json_string             = JSON.stringify(analytics_json_response.data);

 

            const analytics_json_unique_filename    = `AccountAggregator/${applicant_data.id}_${applicant_data.lead_id}_${new Date().toISOString().replace(/[:.]/g, '-')}.json`

 

            const analytics_json_params = {

 

                Bucket: process.env.S3_BUCKET,

 

                Key: analytics_json_unique_filename,

 

                Body: analytics_json_string,

 

                ContentType: 'application/json'

 

            };

 

            // Upload JSON to S3 using v3

 

            await s3Client.send(new PutObjectCommand(analytics_json_params));

 

            // Construct the URL for the uploaded object

 

            analytics_json_response = {

 

                url: `https://${process.env.S3_BUCKET}.s3.${process.env.S3_REGION}.amazonaws.com/${analytics_json_unique_filename}`,

 

                fetch_url: `${process.env.PRODUCTION_URL}api/doc/get/${analytics_json_unique_filename}`

 

            };

 


 

            // Analytics Excel SAVE TO S3

 


 

            let analytics_excel_response =await uploadDocumentToS3(docBody,{type:'analyticexcel'});

 

            // let analytics_excel_response_raw   = analytics_excel_response.data

 

            // const analytics_excel_string            = JSON.stringify(analytics_excel_response.data);

 

            // const analytics_excel_unique_filename  = `${uuidv4()}.xlsx`;

 

            // const analytics_excel_params = {

 

            //     Bucket: process.env.S3_BUCKET,

 

            //     Key: analytics_excel_unique_filename,

 

            //     Body: analytics_excel_string,

 

            //     ContentType: 'application/xml'

 

            // };

 

            // // Upload Excel to S3 using v3

 

            // await s3Client.send(new PutObjectCommand(analytics_excel_params));

 

            // // Construct the URL for the uploaded object

 

            // analytics_excel_response = {

 

            //     url: `https://${process.env.S3_BUCKET}.s3.${process.env.S3_REGION}.amazonaws.com/${analytics_excel_unique_filename}`,

 

            //     fetch_url: `${process.env.PRODUCTION_URL}api/doc/get/${analytics_excel_unique_filename}`

 

            // };

 


 


 

            // Update Response Data

 

            personal_data =  await prisma.PersonalDetail.update({

 

                where   :   {

 

                    id: Number(personal_data.id)

 

                },

 

                data: {

 

                    'account_aggregator_response_tracking_status'               : {...response.data,completed_time:formatted},

 

                    'account_aggregator_response_get_json_data_by_tracking_id'  : acc_agg_json_response,

 

                    'account_aggregator_response_get_pdf_data_by_tracking_id'   : acc_agg_pdf_response,

 

                    'account_aggregator_response_get_excel_data_by_tracking_id' : acc_agg_excel_response,

 

                    'account_aggregator_response_fetch_analytics_json'          : analytics_json_response,

 

                    'account_aggregator_response_fetch_analytics_excel'         : analytics_excel_response,

 

                }

 

            })

 


 

            // Loop accounts and create banking details

 

            for (let index = 0; index < analytics_json_response_raw.account.length; index++) {

 

                const account = analytics_json_response_raw.account[index];

 


 

                // Get or Create BankingDetails where account number, account holder name and ifsc code matches

 

                banking_data = await prisma.BankingDetails.findFirst({

 

                    where: {

 

                        bank_name           :   account.fipName,

 

                        account_number      :   account.maskedAccountNumber,

 

                        // applicant_id        :   Number(id),

 

                        lead_id             :   Number(applicant_data.lead_id),

 

                    }

 

                });

 

                if (!banking_data || banking_data.length === 0) {

 


 

                    console.log(JSON.stringify(analytics_json_response_raw))

 

                    banking_data = await prisma.BankingDetails.create({

 

                        data: {

 

                            applicant_id                                        :   Number(id),

 

                            bank_name                                           :   account?.fipName,

 

                            account_number                                      :   account?.maskedAccountNumber,

 

                            account_holder_name                                 :   account?.data?.Profile?.Holders?.Holder?.name || '',

 

                            mobile_number                                       :   account?.data?.Profile?.Holders?.Holder?.mobile || '',

 

                            bank_statement_url                                  :   analytics_json_response?.url || '',

 

                            lead_id                                             :   Number(applicant_data.lead_id),

 

                            account_type                                        :   '', //analytics_json_response_raw.analytics?.accountProfiles[index]?.Account?.acctype || '', Santosh sir asked me to do this comment

 

                            ifsc_code                                           :   analytics_json_response_raw.analytics?.accountProfiles[index]?.summary?.ifsc || '',

 

                            branch_name                                         :   analytics_json_response_raw.analytics?.accountProfiles[index]?.summary?.branch || '',

 

                            account_aggregator_response                         :   analytics_json_response_raw,

 

                            account_aggregator_file_paths                       :   {

 

                                acc_agg_json_response: acc_agg_json_response,

 

                                acc_agg_pdf_response: acc_agg_pdf_response,

 

                                acc_agg_excel_response:acc_agg_excel_response,

 

                                analytics_json_response: analytics_json_response,

 

                                analytics_excel_response: analytics_excel_response

 

                            },

 

                        }

 

                    });

 


 


 

                    // Add banking_data to account_list

 

                    account_list.push(banking_data)

 

                }

 


 

            }

 


 


 

            res.json({

 

                "personal_data"                                             : personal_data,

 

                "account_aggregator_response"                               : response.data,

 

                'account_aggregator_response_get_json_data_by_tracking_id'  : acc_agg_json_response,

 

                'account_aggregator_response_get_pdf_data_by_tracking_id'   : acc_agg_pdf_response,

 

                "account_list"                                              : account_list,

 

                "banking_details"                                           : banking_data,

 

            });

 


 

        } catch (error) {

 

            next(error);

 

        }

 

    }

 


 

    async bre_201(req, res, next){

 

        try{

 

            const { lead_id } = req.params;

 

            const user = req.user;

 


 


 

            /******* LEAD *********/

 

            // Get lead data from lead id

 

            let lead_data = await prisma.Lead.findUnique({

 

                where: {

 

                    id: Number(lead_id)

 

                }

 

            });

 

            if(!lead_data || lead_data.length === 0) throw Error('No Lead data found for this lead.');

 


 

            // Get property Detail of lead

 

            let property_data = await prisma.PropertyDetail.findFirst({

 

                where: {

 

                    lead_id: Number(lead_id)

 

                }

 

            });

 

            if(!property_data || property_data.length === 0) throw Error('No Property data found for this lead.');

 


 

            // Get paid L&T record

 

            let lnt_error;

 

            let paid_lnt_record = await prisma.LTCharges.findFirst({

 

                where: {

 

                    lead_id: Number(lead_id),

 

                    status: "Completed"

 

                }

 

            });

 

            if(!paid_lnt_record || paid_lnt_record.length === 0){

                lnt_error = true;

            }

 

            //throw Error('No Paid L&T record found for this lead.');

 

            // query to find the LNT BRE by pass

 

            let app_lnt = await prisma.ApplicantDetail.findMany({

                where:{

                    lead_id:Number(lead_id)

                }

            });

 

            let lt_bre_101_response;

 

            for(const app of app_lnt){

 

                if(app?.lt_bre_101_response){

                    lt_bre_101_response = app?.lt_bre_101_response;

                    break;

                }

            }

 

 

            if(lt_bre_101_response && lt_bre_101_response?.["body"]?.["L&T_Charges"] == 0){

                lnt_error = false;

            }

 

            console.log("LT RESP",lt_bre_101_response)

 

 

 

            // if(!paid_lnt_record || paid_lnt_record.length === 0) throw Error('No Paid L&T record found for this lead.');

 

            if(lnt_error == true) throw Error('No Paid L&T record found for this lead.');

 

 

            /******* PRIMARY APPLICANT *********/

 

            // Get primary applicant data from lead id

 

            let primary_applicant_data = await prisma.ApplicantDetail.findFirst({

 

                where: {

 

                    lead_id: Number(lead_id),

 

                    is_primary: true,

 

                    is_deleted: false,

 

                }

 

            });

 

            if(!primary_applicant_data || primary_applicant_data.length === 0) throw Error('No Primary Applicant data found for this lead.');

 


 

            let primary_applicant_personal_data = await prisma.PersonalDetail.findFirst({

 

                where: {

 

                    applicant_id: Number(primary_applicant_data.id)

 

                }

 

            });

 

            if(!primary_applicant_personal_data || primary_applicant_personal_data.length === 0) throw Error('No Primary Applicant Personal data found for this lead.');

 


 

            // Get all banking data for primary applicant

 

            let primary_banking_data = await prisma.BankingDetails.findMany({

 

                where: {

 

                    applicant_id: Number(primary_applicant_data.id)

 

                }

 

            });

 


 

            let primary_applicant_banking_array = [];

 


 

            if (primary_banking_data?.length) {

 

                for (let index = 0; index < primary_banking_data.length; index++) {

 

                    const element = primary_banking_data[index];

 

                    // Push element to banking array

 

                    primary_applicant_banking_array.push({

 

                        bank_account: element.account_holder_name || "", // Defaults to an empty string if undefined

 

                        account_no: element.account_number || "" // Defaults to an empty string if undefined

 

                    });

 

                }

 

            } else {

 

                // Fallback if primary_banking_data is empty or undefined

 

                primary_applicant_banking_array.push({

 

                    bank_account: "",

 

                    account_no: ""

 

                });

 

            }

 


 

            // check BCP if signzy to execute Face Match API

 

            const dbType = await prisma.thirdPartyApiCollection.findFirst({

                where: {

                    type: 'FaceLivesness',

                    status: true,

                    random: false,

                },

                select: {

                    type_id: true

                }

 

            })

 

            let primary_applicant_facematch;

 

            let activeBcp = 1;

 

            if(dbType && dbType?.type_id == 0) activeBcp = 0;

 

            // Facematch

 

 

            if(activeBcp == 0) {

 

               try{

 

                primary_applicant_facematch = await this.facematch(primary_applicant_data.id);

 

            }catch(error){

 

                primary_applicant_facematch = {id: null, result: {matchPercentage: null}};

 

            }

            }

 

 


 

            // UPI

 

            let primary_applicant_upi;

 

            try{

 

                primary_applicant_upi = await this.upi_verify(primary_applicant_data.mobile_number);

 

            }catch(error){

 

                primary_applicant_upi = null;

 

            }

 


 

            // Upload the facematch and upi response to the applicant detail table

 

            let updateData = {'upi_response'      : primary_applicant_upi}

 

            try{

 

                await prisma.ApplicantDetail.update({

 

                    where: {

 

                        id: Number(primary_applicant_data.id),

 

                        is_deleted: false,

 

                    },

 

                    data:activeBcp == 0?{...updateData,'facematch_response':primary_applicant_upi}:updateData

 

                });

 

            }catch(error){

 

                console.log(error)

 

            }

 


 


 


 


 

            /******* CO APPLICANT *********/

 

            // Get all applicant data from lead id

 

            let applicant_data = await prisma.ApplicantDetail.findMany({

 

                where: {

 

                    lead_id: Number(lead_id),

 

                    is_primary: false,

 

                    is_deleted: false,

 

                }

 

            });

 

 

           

                // construct face match data based on BCP

 

                const getFaceMatch = (data,faceMatch) => {

 

                    if(activeBcp == 0) {

                        return faceMatch?.result?.matchPercentage || "0.0%"

                    }

 

                    // if BCP is 1

 

                    if(data?.faceliveness_response?.["result"]?.["score"]){

                        return `${data?.faceliveness_response?.["result"]?.["score"]}%`

                    }

 

                    else {

                        return "0.0%"

                    }

 

                }

 


 

            // Construct the co-applicant data

 

            let co_applicants = [];

 

            for (let index = 0; index < applicant_data.length; index++) {

 

                const element = applicant_data[index];

 


 

                // Personal Detail Data

 

                let personal_data = await prisma.PersonalDetail.findFirst({

 

                    where: {

 

                        applicant_id: Number(element.id)

 

                    }

 

                });

 


 

                if(applicant_data[index]?.ekyc_data!=null && applicant_data[index]?.ekyc_data?.err==false && applicant_data[index]?.is_ekyc_verified){

 

                    personal_data=eKycPersonaldata(personal_data);

 

                }

 

                // Banking Detail Data

 

                let banking_data = await prisma.BankingDetails.findMany({

 

                    where: {

 

                        applicant_id: Number(element.id)

 

                    }

 

                });

 


 

                // Facematch

 

                let facematch;

 

                if(activeBcp == 0) {

 

                try{

 

                    facematch = await this.facematch(element.id);

 

                }catch(error){

 

                    facematch = {id: null, result: {matchPercentage: null}};

 

                }

 

                }

 


 

                // UPI

 

                let upi;

 

                try{

 

                    upi = await this.upi_verify(element.mobile_number);

 

                }catch(error){

 

                    upi = null;

 

                }

 


 

                // Upload the facematch and upi response to the applicant detail table

 

 

                let updateDataCoApp = {}

 

                try{

 

                    lead_data = await prisma.ApplicantDetail.update({

 

                        where: {

 

                            id: Number(element.id)

 

                        },

 

                        data:activeBcp == 0?{...updateDataCoApp,'facematch_response':facematch}:updateDataCoApp

 

 

                    });

 

 

 

                }catch(error){

 

                    console.log(error)

 

                }

 

                // Construct the co-applicant data

 

                let co_applicant_data = {

 

                    id: String(element.id),

 

                    name_of_applicant: `${personal_data.first_name} ${personal_data.last_name}`,

 

                    bre_101_response: element.bre_101_response,

 

                    banking_details: {

 

                        bank_account_details: banking_data?.length

 

                            ? banking_data.map(bank => ({

 

                                  bank_account: bank?.account_holder_name || "",

 

                                  account_no: bank?.account_number || "" // Defaults to an empty string if undefined

 

                              }))

 

                            : [{ bank_account: "", account_no: "" }], // Fallback to a default object with empty keys

 

                       "account_agg_response":  banking_data?.map((element) =>element?.bank_statement_url ? element.bank_statement_url : ""),

 

                                             // account_agg_response: banking_data?.length?banking_data?.filter((bank)=>!bank?.extra_params && bank?.bank_statement_url !== null)?.[0]?.bank_statement_url || "":"",

 

                        //banking_data?.bank_statement_url || "",

 

                        penny_drop_response: element.penny_drop_response

 

                    },

 

                    facematch_id: getFaceMatch(element,facematch),

                    facematch_address:getFaceMatch(element,facematch),

 

                    facematch_liveness: element?.fl_Status ?? "0.0%",

 

                    upi_name: upi ? upi.result.payerAccountName : "",

 

                    upi_id: upi ? upi.result.vpa : ""

 

                };

 


 

                // Add the co-applicant data to the co_applicants array with the desired format

 

                let co_applicant_key = `co_applicant_${index + 1}`;

 

                let co_applicant_obj = {};

 

                co_applicant_obj[co_applicant_key] = co_applicant_data;

 

                co_applicants.push(co_applicant_obj);

 


 


 

            }

 

            if(primary_applicant_data?.ekyc_data!=null && primary_applicant_data?.ekyc_data?.err==false && primary_applicant_data?.is_ekyc_verified){

 

                primary_applicant_data= eKycPersonaldata(primary_applicant_data);

 


 

            }

 

 

            const refetch_lead = await prisma.Lead.findUnique({

 

                where: {

 

                    id: Number(lead_id)

 

                }

 

            });

 

 

            // Get the LO data to pass to branch ** 18-04

 

            const lo_user = await prisma.User.findUnique({

                where:{

                    id:Number(refetch_lead?.lo_id)

                }

            })

 

            if(!lo_user) throw new Error("NO LO FOUND FOR THIS LEAD")

 

            const branch_name = lo_user?.branch


 

            // Construct the body

 

            let body = {

 

                "auth": process.env.BRE_201_AUTH,

 

                "lead_id": String(lead_id),

                //"Branch":branch_name || "",

 

                "branch_name":branch_name || "",

 

                "body": {

 

                    "main_applicant": {

 

                        "id": String(primary_applicant_data.id),

 

                        "name_of_applicant": `${primary_applicant_data.first_name} ${primary_applicant_data.last_name}`,

 

                        "bre_101_response": primary_applicant_data.bre_101_response,

 

                        "banking_details": {

 

                            "bank_account_details": primary_applicant_banking_array,

 

                         "account_agg_response":  primary_banking_data?.map((element) =>element?.bank_statement_url ? element.bank_statement_url : ""),

 

                                             //"account_agg_response":  primary_banking_data?.length?primary_banking_data?.filter((bank)=> !bank?.extra_params && bank?.bank_statement_url !== null)?.[0]?.bank_statement_url || "":"",

 


 

                            //primary_applicant_banking_array?.map((element) =>

 

                                //element?.bank_statement_url ? element.bank_statement_url : ""),

 

                            "penny_drop_response": primary_applicant_data.penny_drop_response

 

                        },

 

                        "facematch_id"          : getFaceMatch(primary_applicant_data,primary_applicant_facematch),

                        "facematch_address"     :  getFaceMatch(primary_applicant_data,primary_applicant_facematch),

 

                        "facematch_liveness"    :  primary_applicant_data?.fl_Status ?? "0.0%",

 

                        "upi_name"              :  primary_applicant_upi ? primary_applicant_upi.result.payerAccountName : "",

 

                        "upi_id"                :  primary_applicant_upi ? primary_applicant_upi.result.vpa : ""

 

                    },

 

                    "co_applicants": co_applicants,

 

                    "properties": {

 

                        "property_identification_is": property_data?.property_identification_is,

 

                        "Branch_Geo_Lat": "",

 

                        "Branch_Geo_Long": "",

 

                        "geo_lat": property_data.geo_lat,

 

                        "geo_long": property_data.geo_long,

 

                        "property_value_estimate": property_data.property_value_estimate || 0

 

                    },

 

                    "LnT": {

 

                        "Lnt_Fee": paid_lnt_record ? paid_lnt_record.payable_amount: "",

 

                        "Lnt_Mode_of_Payment": paid_lnt_record ? paid_lnt_record.method : ""

 

                    }

 

                }

 

            }

 


 


 


 


 

            // Call BRE201 api

 

            let BRE_201_response = await this.bre_201_api(body)

 


 

            // Update Lead Data

 

            lead_data = await prisma.Lead.update({

 

                where: {

 

                    id: Number(lead_id)

 

                },

 

                data: {

 

                    'bre_201_response': BRE_201_response.data

 

                }

 

            });

 


 

            res.send({

 

                "bre_201_response": BRE_201_response.data,

 

                "bre_201_request_body": body,

 

                "object": lead_data,

 

            })

 


 

        }catch(error){

 


 

            console.log("BRE ERROR",error)

 

            // next(error);

 


 

            res.status(500).json({

 

                success: false,

 

                message: error.message || "TIME OUT ERROR",

 

              });

 

        }

 

    }

 


 

    // Face Match Function for better readablity

 

    async facematch(applicant_id) {

 

        const axiosInstance = axios.create();

 


 

        axiosInstance.interceptors.request.use(async (config) => {

 

            try {

 

                const data = {

 

                    applicant_id:applicant_id,

 

                    timestamp: new Date(),

 

                    endpoint: config.url,

 

                    method: config.method,

 

                    dump: config.data,

 

                }

 

                const APILog = await prisma.FaceMatchRequestLog.create({ data: data });

 

                config.log = APILog;

 

                return config;

 

            } catch (error) {

 

                console.error('Error logging outgoing FaceMatch request:', error);

 

                return Promise.reject(error);

 

            }

 

        });

 


 

        axiosInstance.interceptors.response.use(async (response) => {

 

            try {

 

                const data = {

 

                    applicant_id:applicant_id,

 

                    timestamp: new Date(),

 

                    endpoint: response.config.url,

 

                    method: response.config.method,

 

                    dump: response.data,

 

                    requestLogId: Number(response.config.log.id)

 

                }

 

                await prisma.FaceMatchResponseLog.create({ data: data });

 

                return response;

 

            } catch (error) {

 

                console.error('Error logging incoming FaceMatch response:', error);

 

                return Promise.reject(error);

 

            }

 

        });

 


 

        try {

 

            let selfie_data = await prisma.UploadDocument.findMany({

 

                where: {

 

                    applicant_id: Number(applicant_id),

 

                    document_type: "customer_photos",

 

                    active: true,

 

                },

 

                orderBy: {

 

                    created_at: "desc"

 

                },

 

            });

 


 

            let reference_document_data = await prisma.UploadDocument.findMany({

 

                where: {

 

                    applicant_id: Number(applicant_id),

 

                    document_type: {

 

                        in: ["PAN", "AADHAR", "Driving license", "Voter ID"]

 

                    },

 

                    active: true,

 

                },

 

                orderBy: {

 

                    created_at: "desc"

 

                },

 

            });

 


 

           /* const body = {

 

                "essentials": {

 

                    "firstImage": selfie_data.length > 0 ? selfie_data[0].document_fetch_url : null,

 

                    "secondImage": reference_document_data.length > 0 ? reference_document_data[0].document_fetch_url : null

 

                }

 

            }*/

 

          const firstBase64 = await fetchBase64String(selfie_data[0].document_fetch_url);

 

            const firstFileUrl = await fetchFileUrl(firstBase64);

 

            const secondBase64 = await fetchBase64String(reference_document_data[0].document_fetch_url);

 

            const secondFileUrl = await fetchFileUrl( secondBase64);

 


 

            const body = {

 

                "essentials": {

 

                    "firstImage": selfie_data.length > 0 ? firstFileUrl : null,

 

                    "secondImage":reference_document_data.length > 0 ? secondFileUrl : null

 

                }

 

            }

 


 

            console.log('Sending request with body:', body);

 


 

            const response = await axiosInstance.post(process.env.FACEMATCH_API_URL, body, {

 

                headers: {

 

                    "Authorization": process.env.FACEMATCH_AUTH

 

                }

 

            });

 


 

            return response.data;

 


 

        } catch (error) {

 

            console.error('Error making FaceMatch API call:', error);

 

            if (error.response) {

 

                console.error('Server responded with:', error.response.data);

 

            }

 

            throw error;

 

        }

 

    }

 


 

    // Face Match Function for better readablity

 

    async upi_verify(mobile_number) {

 

        const key           =   process.env.UPI_KEY;  // Merchant KEY ( alias )

 

        const secret        =   process.env.UPI_SECRET; // Merchant SALT ( salt )

 

        const axiosInstance =   axios.create();

 


 

        axiosInstance.interceptors.request.use(async (config) => {

 

            try {

 

                const data = {

 

                    timestamp: new Date(),

 

                    endpoint: config.url,

 

                    method: config.method,

 

                    dump: config.data,

 

                }

 

                const APILog = await prisma.UPIVerifyRequestLog.create({ data: data });

 

                config.log = APILog;

 

                return config;

 

            } catch (error) {

 

                console.error('Error logging outgoing UPIVerify request:', error);

 

                return Promise.reject(error);

 

            }

 

        });

 


 

        axiosInstance.interceptors.response.use(async (response) => {

 

            try {

 

                const data = {

 

                    timestamp: new Date(),

 

                    endpoint: response.config.url,

 

                    method: response.config.method,

 

                    dump: response.data,

 

                    requestLogId: Number(response.config.log.id)

 

                }

 

                await prisma.UPIVerifyResponseLog.create({ data: data });

 

                return response;

 

            } catch (error) {

 

                console.error('Error logging incoming UPIVerify response:', error);

 

                return Promise.reject(error);

 

            }

 

        });

 


 

        try {

 

            const urlPath = new URL(process.env.UPI_VERIFY_API_URL).pathname.split('/')[1];

 

            let digest, auth, date, signature;

 


 

            if (urlPath === "payment-mode") {

 

                digest          =   CryptoJS.enc.Base64.stringify(CryptoJS.SHA256(""));

 

                date            =   new Date().toUTCString();

 

                signature       =   CryptoJS.enc.Base64.stringify(CryptoJS.HmacSHA256(`date: ${date}\ndigest: ${digest}`, secret));

 

                auth            =   `hmac username="${key}", algorithm="hmac-sha256", headers="date digest", signature="${signature}"`;

 

            } else if (urlPath  === "merchant") {

 

                // This part is not clear in the Postman script for a GET request, so I'm skipping it.

 

            } else {

 

                // Handle other cases if needed

 

            }

 


 

            let url = process.env.UPI_VERIFY_API_URL + String(mobile_number);

 

            const response = await axiosInstance.get(url, {

 

                headers: {

 

                    "Date": date,

 

                    "Digest": digest,

 

                    "Authorization": auth

 

                }

 

            });

 


 

            return response.data;

 


 

        } catch (error) {

 

            console.error('Error making UPIVerify API call:', error);

 

            if (error.response) {

 

                console.error('Server responded with:', error.response.data);

 

            }

 

            throw error;

 

        }

 

    }

 


 


 


 

}

 


 

async function fetchBase64String(fileUrl) {

 

    try {

 


 

        const pathname = new URL(fileUrl).pathname;

 

        const key = path.basename(pathname);

 

        // Define the parameters for calling S3.getObject

 

        const params = {

 

            Bucket: process.env.S3_BUCKET,

 

            Key: key

 

        };

 


 

        // Use the AWS SDK to fetch the object from S3

 

        const data = await s3Client.send(new GetObjectCommand(params));

 


 

        // Convert the object data to a buffer

 

        const objectData = await new Promise((resolve, reject) => {

 

            const chunks = [];

 

            data.Body.on('data', chunk => chunks.push(chunk));

 

            data.Body.on('end', () => resolve(Buffer.concat(chunks)));

 

            data.Body.on('error', reject);

 

        });

 


 

        // Convert the buffer to a base64 string

 

        const base64String = objectData.toString('base64');

 


 

        return base64String;

 

    } catch (error) {

 

        throw error;

 

    }

 

}

 


 


 


 

async function fetchFileUrl(imageBase64){

 

    try{

 

        const imageApiUrl = `${process.env.FACELIVE_BASE64_CREATION_URL}`;

 


 

        let formData = new FormData();

 

        formData.append('base64string', imageBase64);

 

        formData.append('ttl', '30 mins');  // Assuming 'file' is the field name for the file

 

        formData.append('mimetype', 'image/jpg');

 


 

        const axiosInstance = axios.create();

 


 

        const response = await axiosInstance.post(imageApiUrl, formData, {

 

            headers: {

 

                'Content-Type': 'multipart/form-data'

 

            }

 

        });

 


 

        return response.data.file.directURL;

 


 

    } catch (error) {

 

        console.log('***** ERROR in Face liveness *****')

 

        console.log(error)

 

        console.log('***************************')

 

        throw error;

 

    }

 

}

 


 

// new s3 client aa document upload


async function uploadDocumentToS3(body, object) {

 

  try {

 

    let config = {};

 

    if (object.type == "analyticexcel") {

 

      config = {

 

        method: "get",

 

        maxBodyLength: Infinity,

 

        url: `${process.env.ACCOUNT_AGGREGATOR_CONFIG_URL}/fetch/analytics/excel?trackingId=${body.trackingId}&referenceId=${body.referenceId}`,

 

        headers: {

 

          API_KEY: `${process.env.ACCOUNT_AGGREGATOR_CONFIG_API_KEY}`,

 

          Cookie: "JSESSIONID=75C299BEB0727ED25C01312FFA475794",

 

        },

 

        responseType: "stream",

 

      };

 

    } else {

 

      config = {

 

        method: "get",

 

        maxBodyLength: Infinity,

 

        url: `${process.env.ACCOUNT_AGGREGATOR_CONFIG_URL}/fetch/${object.type}?trackingId=${body.trackingId}&referenceId=${body.referenceId}`,

 

        headers: {

 

          API_KEY: `${process.env.ACCOUNT_AGGREGATOR_CONFIG_API_KEY}`,

 

          Cookie: "JSESSIONID=75C299BEB0727ED25C01312FFA475794",

 

        },

 

        responseType: "stream",

 

      };

 

    }

 


 

    const response = await axios.request(config);

 

    // Upload PDF file to S3

 

    if (object.type === "pdf") {

 

      // Write the PDF to a temporary file

 

      const tempFilePath = path.join(__dirname, "temp.pdf");

 

      const writer = fs.createWriteStream(tempFilePath);

 

      response.data.pipe(writer);

 

      const pdf_unique_filename = `${uuidv4()}.pdf`;

 

      // Wait for the file to be fully written

 

      writer.on("finish", async () => {

 

        try {

 

          // Read the file back into memory

 

          const fileContent = fs.readFileSync(tempFilePath);

 


 

          // Define the S3 upload parameters

 

          const uploadParams = {

 

            Bucket: "pwabucket",

 

            Key: `${process.env.AWS_UPLOAD_FOLER}/${pdf_unique_filename}`,

 

            Body: fileContent,

 

            ContentType: "application/pdf",

 

          };

 


 

          // Create the PutObjectCommand

 

          const putObjectCommand = new PutObjectCommand(uploadParams);

 


 

          // Send the PutObjectCommand to S3

 

          await s3Client.send(putObjectCommand);

 


 

          console.log("PDF successfully uploaded to S3");

 


 

          // Clean up the temporary file

 

          fs.unlinkSync(tempFilePath);

 

        } catch (uploadError) {

 

          console.error("Error uploading PDF:", uploadError);

 

        }

 

      });

 


 

      writer.on("error", (writeError) => {

 

        console.error("Error writing file:", writeError);

 

      });

 


 

      // Construct the URL for the uploaded object

 

      const acc_agg_pdf_response = {

 
      url: `https://${process.env.S3_BUCKET}.s3.${process.env.S3_REGION}.amazonaws.com/${process.env.AWS_UPLOAD_FOLER}/${pdf_unique_filename}`,
 

          fetch_url: `${process.env.PRODUCTION_URL}api/doc/get/${process.env.AWS_UPLOAD_FOLER}/${pdf_unique_filename}`,

 

      };

 


 

      return acc_agg_pdf_response;

 

    } else if (object.type === "excel" || object.type === "analyticexcel") {

 

      const tempFilePath = path.join(__dirname, "temp.xlsx");

 

      const writer = fs.createWriteStream(tempFilePath);

 

      response.data.pipe(writer);

 

      const analytics_excel_unique_filename = `${uuidv4()}.xlsx`;

 

      // Wait for the file to be fully written

 

      writer.on("finish", async () => {

 

        try {

 

          // Read the file back into memory

 

          const fileContent = fs.readFileSync(tempFilePath);

 


 

          // Define the S3 upload parameters

 

          const uploadParams = {

 

            Bucket: "pwabucket",

 

 Key: `${process.env.AWS_UPLOAD_FOLER}/${analytics_excel_unique_filename}`,
 

            Body: fileContent,

 

            ContentType: "application/octet-stream",

 

          };

 


 

          // Create the PutObjectCommand

 

          const putObjectCommand = new PutObjectCommand(uploadParams);

 


 

          // Send the PutObjectCommand to S3

 

          await s3Client.send(putObjectCommand);

 


 

          console.log("Excel successfully uploaded to S3");

 


 

          // Clean up the temporary file

 

          fs.unlinkSync(tempFilePath);

 

        } catch (uploadError) {

 

          console.error("Error uploading Excel:", uploadError);

 

        }

 

      });

 


 

      writer.on("error", (writeError) => {

 

        console.error("Error writing file:", writeError);

 

      });

 


 

      // Construct the URL for the uploaded object

 

      const analytics_excel_response = {

 

       url: `https://${process.env.S3_BUCKET}.s3.${process.env.S3_REGION}.amazonaws.com/${process.env.AWS_UPLOAD_FOLER}/${analytics_excel_unique_filename}`,

 

     fetch_url: `${process.env.PRODUCTION_URL}api/doc/get/${process.env.AWS_UPLOAD_FOLER}/${analytics_excel_unique_filename}`,

 

      };

 


 

      return analytics_excel_response;

 

    }

 

  } catch (error) {

 

    console.log("***** ERROR in upload aggregator document in S3 *****");

 

    console.log(error);

 

    console.log("***************************");

 

    throw error;

 

  }

 

}


 


 

async function uploadDocumentToS3_old_1(body, object) {

 

  try {

 

    let config = {};

 

    if (object.type == "analyticexcel") {

 

      config = {

 

        method: "get",

 

        maxBodyLength: Infinity,

 

        url: `${process.env.ACCOUNT_AGGREGATOR_CONFIG_URL}/fetch/analytics/excel?trackingId=${body.trackingId}&referenceId=${body.referenceId}`,

 

        headers: {

 

          API_KEY: `${process.env.ACCOUNT_AGGREGATOR_CONFIG_API_KEY}`,

 

          Cookie: "JSESSIONID=75C299BEB0727ED25C01312FFA475794",

 

        },

 

        responseType: "stream",

 

      };

 

    } else {

 

      config = {

 

        method: "get",

 

        maxBodyLength: Infinity,

 

        url: `${process.env.ACCOUNT_AGGREGATOR_CONFIG_URL}/fetch/${object.type}?trackingId=${body.trackingId}&referenceId=${body.referenceId}`,

 

        headers: {

 

          API_KEY: `${process.env.ACCOUNT_AGGREGATOR_CONFIG_API_KEY}`,

 

          Cookie: "JSESSIONID=75C299BEB0727ED25C01312FFA475794",

 

        },

 

        responseType: "stream",

 

      };

 

    }

 


 

    const response = await axios.request(config);

 

    // Upload PDF file to S3

 

    if (object.type === "pdf") {

 

      // Write the PDF to a temporary file

 

      const tempFilePath = path.join(__dirname, "temp.pdf");

 

      const writer = fs.createWriteStream(tempFilePath);

 

      response.data.pipe(writer);

 

      const pdf_unique_filename = `${uuidv4()}.pdf`;

 

      // Wait for the file to be fully written

 

      writer.on("finish", async () => {

 

        try {

 

          // Read the file back into memory

 

          const fileContent = fs.readFileSync(tempFilePath);

 


 

          // Define the S3 upload parameters

 

          const uploadParams = {

 

            Bucket: "pwabucket",

 

            Key: pdf_unique_filename,

 

            Body: fileContent,

 

            ContentType: "application/pdf",

 

          };

 


 

          // Create the PutObjectCommand

 

          const putObjectCommand = new PutObjectCommand(uploadParams);

 


 

          // Send the PutObjectCommand to S3

 

          await s3Client.send(putObjectCommand);

 


 

          console.log("PDF successfully uploaded to S3");

 


 

          // Clean up the temporary file

 

          fs.unlinkSync(tempFilePath);

 

        } catch (uploadError) {

 

          console.error("Error uploading PDF:", uploadError);

 

        }

 

      });

 


 

      writer.on("error", (writeError) => {

 

        console.error("Error writing file:", writeError);

 

      });

 


 

      // Construct the URL for the uploaded object

 

      const acc_agg_pdf_response = {

 

        url: `https://${process.env.S3_BUCKET}.s3.${process.env.S3_REGION}.amazonaws.com/${pdf_unique_filename}`,

 

        fetch_url: `${process.env.PRODUCTION_URL}api/doc/get/${pdf_unique_filename}`,

 

      };

 


 

      return acc_agg_pdf_response;

 

    } else if (object.type === "excel" || object.type === "analyticexcel") {

 

      const tempFilePath = path.join(__dirname, "temp.xlsx");

 

      const writer = fs.createWriteStream(tempFilePath);

 

      response.data.pipe(writer);

 

      const analytics_excel_unique_filename = `${uuidv4()}.xlsx`;

 

      // Wait for the file to be fully written

 

      writer.on("finish", async () => {

 

        try {

 

          // Read the file back into memory

 

          const fileContent = fs.readFileSync(tempFilePath);

 


 

          // Define the S3 upload parameters

 

          const uploadParams = {

 

            Bucket: "pwabucket",

 

            Key: analytics_excel_unique_filename,

 

            Body: fileContent,

 

            ContentType: "application/octet-stream",

 

          };

 


 

          // Create the PutObjectCommand

 

          const putObjectCommand = new PutObjectCommand(uploadParams);

 


 

          // Send the PutObjectCommand to S3

 

          await s3Client.send(putObjectCommand);

 


 

          console.log("Excel successfully uploaded to S3");

 


 

          // Clean up the temporary file

 

          fs.unlinkSync(tempFilePath);

 

        } catch (uploadError) {

 

          console.error("Error uploading Excel:", uploadError);

 

        }

 

      });

 


 

      writer.on("error", (writeError) => {

 

        console.error("Error writing file:", writeError);

 

      });

 


 

      // Construct the URL for the uploaded object

 

      const analytics_excel_response = {

 

        url: `https://${process.env.S3_BUCKET}.s3.${process.env.S3_REGION}.amazonaws.com/${analytics_excel_unique_filename}`,

 

        fetch_url: `${process.env.PRODUCTION_URL}api/doc/get/${analytics_excel_unique_filename}`,

 

      };

 


 

      return analytics_excel_response;

 

    }

 

  } catch (error) {

 

    console.log("***** ERROR in upload aggregator document in S3 *****");

 

    console.log(error);

 

    console.log("***************************");

 

    throw error;

 

  }

 

}

 


 

// method to implement doc upload on s3

 

async function uploadDocumentToS3old(body,object) {

 

    try {

 

        let config = {};

 

        if(object.type=='analyticexcel'){

 

            config = {

 

                method: 'get',

 

                maxBodyLength: Infinity,

 

                url: `${process.env.ACCOUNT_AGGREGATOR_CONFIG_URL}/fetch/analytics/excel?trackingId=${body.trackingId}&referenceId=${body.referenceId}`,

 

                headers: {

 

                    'API_KEY': `${process.env.ACCOUNT_AGGREGATOR_CONFIG_API_KEY}`,

 

                    'Cookie': 'JSESSIONID=75C299BEB0727ED25C01312FFA475794'

 

                },

 

                responseType: 'stream'

 

            };

 

        }else{

 

            config = {

 

                method: 'get',

 

                maxBodyLength: Infinity,

 

                url: `${process.env.ACCOUNT_AGGREGATOR_CONFIG_URL}/fetch/${object.type}?trackingId=${body.trackingId}&referenceId=${body.referenceId}`,

 

                headers: {

 

                    'API_KEY': `${process.env.ACCOUNT_AGGREGATOR_CONFIG_API_KEY}`,

 

                    'Cookie': 'JSESSIONID=75C299BEB0727ED25C01312FFA475794'

 

                },

 

                responseType: 'stream'

 

            };

 

        }

 


 


 

        const response = await axios.request(config);

 

        // Upload PDF file to S3

 

        if(object.type === 'pdf'){

 


 

            const pdf_unique_filename = `${uuidv4()}.pdf`;

 

            const uploadParams = {

 

                Bucket: 'pwabucket',

 

                Key: pdf_unique_filename,

 

                Body: response.data, // Use response.data directly as the Body

 

                ACL: 'public-read'

 

            };

 


 

            const data = await s3.upload(uploadParams).promise();

 


 

            // Construct the URL for the uploaded object

 

            const acc_agg_pdf_response = {

 

                url: `https://${process.env.S3_BUCKET}.s3.${process.env.S3_REGION}.amazonaws.com/${pdf_unique_filename}`,

 

                fetch_url: `${process.env.PRODUCTION_URL}api/doc/get/${pdf_unique_filename}`

 

            };

 


 

            return acc_agg_pdf_response;

 

        }else if(object.type === 'excel'||object.type === 'analyticexcel'){

 


 

            const analytics_excel_unique_filename  = `${uuidv4()}.xlsx`;

 

            const uploadParams = {

 

                Bucket: 'pwabucket',

 

                Key: analytics_excel_unique_filename,

 

                Body: response.data, // Use response.data directly as the Body

 

                ACL: 'public-read'

 

            };

 


 

            const data = await s3.upload(uploadParams).promise();

 


 

            // Construct the URL for the uploaded object

 

            const analytics_excel_response = {

 

                url: `https://${process.env.S3_BUCKET}.s3.${process.env.S3_REGION}.amazonaws.com/${analytics_excel_unique_filename}`,

 

                fetch_url: `${process.env.PRODUCTION_URL}api/doc/get/${analytics_excel_unique_filename}`

 

            };

 


 

            return analytics_excel_response;

 

        }

 

    } catch (error) {

 

        console.log('***** ERROR in upload aggregator document in S3 *****');

 

        console.log(error);

 

        console.log('***************************');

 

        throw error;

 

    }

 

}

 


 

const RouterInstance    = new MainRouter(model);

 

const Router            = RouterInstance.getRouter();

 

module.exports          = Router;
// 4	ISFC1057777	June	3322	2024	01:33.8
// 14	ISFC1057777	Sept	3343	2024	01:33.8
// 13	ISFC1057777	Oct	7827	2024	01:33.8
// 12	ISFC1057777	Nov	87798	2024	01:33.8
// 11	ISFC1057777	Dec	34534	2024	01:33.8
// 10	ISFC1057777	June	8768	2025	01:33.8
// 9	ISFC1057777	May	345334	2025	01:33.8
// 8	ISFC1057777	April	87878	2025	01:33.8
// 7	ISFC1057777	March	8773	2025	01:33.8
// 6	ISFC1057777	Feb	7348	2025	01:33.8
// 5	ISFC1057777	Jan	7278	2025	01:33.8
// 15	ISFC10823	Nov	2342	2025	13:18.4
// 1	ISFC105	May	1500	2025	55:33.4
// 2	ISFC105	Feb	2000	2025	01:19.4