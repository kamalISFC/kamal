const express   =   require ('express')
const router    =   express.Router()
const multer    =   require('multer'); // for handling multipart/form-data
const { S3Client, PutObjectCommand, GetObjectCommand } = require('@aws-sdk/client-s3');
const { v4: uuidv4 } = require('uuid');
const { is_authenticated } = require('../middleware/auth');
const path = require('path');
const ejs = require('ejs');
const puppeteer = require('puppeteer');
const nodemailer = require('nodemailer');
const imoniter = require('../service/imoniter')



// Import axios
const axios = require('axios').default;

const fs = require('fs');


// CRUD Router
const CRUDRouter = require('./CRUDRouter')

// Prisma
// const   { PrismaClient }    =   require('@prisma/client')
// const   prisma              =   new PrismaClient()

const {prisma,PrismaClient} = require('../prisma/prisma');
const { encrypt } = require('./crypto_ext');
const { doc_upload_verify } = require('../service/docUploadVerify');
const { getTempUrlFromS3Url } = require('../service/s3-presign');


// Model Setup
const model = prisma.UploadDocument

// Setting up AWS SDK with S3 v3
const s3Client = new S3Client({
    region: process.env.S3_REGION,
    credentials: {
        accessKeyId: process.env.S3_ACCESS_KEY_ID,
        secretAccessKey: process.env.S3_SECRET_ACCESS_KEY
    }
});

const storage = multer.memoryStorage(); // Store the file in memory


const upload = multer({ storage: storage });

const SMS_FROM = process.env.SMS_FROM;
const SMS_DltEntityId = process.env.SMS_DltEntityId;
const template_id = "1007924708761956117"
const SMS_SmsType = process.env.SMS_SmsType;
const SMS_API_KEY = process.env.SMS_API_KEY;
const SMS_API_TOKEN = process.env.SMS_API_TOKEN;
const SMS_SID = process.env.SMS_SID;


class MainRouter extends CRUDRouter {
    constructor(model) {
        super(model);
    }

    setupRoutes() {
        super.setupRoutes();

        // Additional Routes
        this.router.post('/upload/document', upload.single('file'), this.upload.bind(this));
        this.router.post('/upload/document/re-upload/:id', upload.single('file'), this.edit_upload.bind(this));
        this.router.get('/get/:key', this.get_s3_object.bind(this));
        this.router.get('/get/:file_path/:key', this.get_s3_object.bind(this));

        // new URL to handle sinzy base64 comnversion

        this.router.post('/upload/document/imageLink/:key', this.convertsinzylink.bind(this));
        this.router.get('/upload/document/getimageLink/:key', this.getconvertsinzylink.bind(this));

        // Route to handle image upload for face livliness
        this.router.post('/upload/document/face-livliness', upload.single('file'), this.upload1.bind(this));

        // Send SMS by ID
        this.router.get('/send-lo-selfie-sms/:id/:lead_id', this._getSMSOTP.bind(this));

        // Verify SMS OTP by ID
        this.router.post('/verify-lo-selfie-sms/:id', this._postVerifySMSOTP.bind(this));

        // Routes for facelivliness
        this.router.post('/fL_create_url', this.faceLivliness.bind(this));
        this.router.post('/fL_create_url_hyperverge', this.faceLivenessHyperverge.bind(this));

        // Routes for facelivliness response
        this.router.post('/fL_response_url', this.faceLiveResult.bind(this));
        this.router.post('/fL_response_url_hyperverge', this.faceLivenessHypervergeResults.bind(this));

        this.router.post('/fL_base64_url', this.fetchDirectUrlFromBase64.bind(this));

        // BCP key check route
        this.router.get('/upload/bcp-key-check', this.bcpKeyCheck.bind(this));

        this.router.post('/fL_hyperverge_login', this.hypervergeLogin.bind(this));

        this.router.post('/update-customer-photo-liveness', this.uploadCustomerPhoto.bind(this));

        this.router.get('/create-application-form/:id', this.createApplication.bind(this));

       
    }


    async createApplication(req,res,next) {

        // create application form when OTP is verified for applicant 


        try{


            const{id} = req?.params;

            if(!id) throw new Error("No ID Found");


            const lo_id = req?.user?.id;

            if(!lo_id) throw new Error("NO LO ID FOUND");


            const email = req?.query?.email


            const loUser = await prisma.User.findUnique({
                where:{
                    id:Number(lo_id)
                }
            });


            if(!loUser) throw new Error("NO Lo Data Found");
            
const app = await prisma.applicantDetail.findFirst({
  where: {
    id: Number(id),
  }, 
});


    if(!app) throw new Error("No Applicant Found");


const formGenerated = await this.createApplicationForm(req,id,email || false);


console.log("FORM",formGenerated)

if(email == "true"){
    return res.json({
        form:formGenerated?.form,
        message:"Success"
    })
}


if(formGenerated?.code !== 1 || !formGenerated?.pdfBuffer) throw new Error("Error generating Applicant Form");
const uniqueFilename = `${uuidv4()}`;


     const s3Params = {
                    Bucket: process.env.S3_BUCKET,
                    Key: `${process.env.AWS_UPLOAD_FOLER}/app_form-${uniqueFilename}`,
                    Body: formGenerated?.pdfBuffer,
                    ContentType: 'application/pdf'
                };
                await s3Client.send(new PutObjectCommand(s3Params));

             const s3URL = `https://${process.env.S3_BUCKET}.s3.${process.env.S3_REGION}.amazonaws.com/${process.env.AWS_UPLOAD_FOLER}/app_form-${uniqueFilename}`;

                const doc_fetch_url = `${process.env.PRODUCTION_URL}api/doc/get/${process.env.AWS_UPLOAD_FOLER}/app_form-${uniqueFilename}`;


                console.log("FETCH URL COPY",doc_fetch_url);


                // update in document meta as well for application form;
                
                let document_meta = app?.document_meta;

                let app_form = document_meta?.application_form || [];


             const document = await prisma.uploadDocument.create({  // here going
                    data: {
                        applicant_id: Number(id),
                        document_type: "Application Form",
                        document_type_specific:null,
                        document_name: null,
                        geo_lat: null,
                        geo_long: null,
                        document_url: s3URL,
                        document_fetch_url: doc_fetch_url,
                        captureCamera:false,
                        document_meta: {
                            originalname: null,
                            encoding: null,
                            mimetype: null,
                            size: null,
                        }
                    }
                });

                console.log("DOPCUMENT",document)

            
                app_form = [...app_form,document];

                document_meta.application_form = app_form;

                // update the applicant meta with the url uploaded

                const updated = await prisma.ApplicantDetail.update({
                    where:{
                        id:Number(id)
                    },
                    data:{
                        document_meta:document_meta
                    }
                })


// temporary testing
// res.send(html);


res.json({
    message:"Successfully Created Application Form",
    url:doc_fetch_url,
    meta:document_meta,
    form_html:formGenerated?.form_html
})


}

        catch(err){

            console.log("ERROR IN RENDERING HTML",err);

            next(err)

        }

    }


        _sendSMSOTP = async (mobile_number, lead_id) => {

        console.log("MOBILE NUMBER",mobile_number)
        const lead_id1 = `iTrust:${lead_id}`;
        // Create axios
        const axiosInstance = axios.create();

        const jioInstance = axios.create();


        jioInstance.interceptors.request.use(async (config) => {    // interseptor for sms
        
            try{
        
                const data = {
        
                    timestamp       : new Date(),
        
                    endpoint        : config.url,
        
                    method          : config.method,
        
                  
        
                     dump: typeof config.data === "object" ? JSON.stringify(config.data) : config.data,        }
        
                const APILog = await prisma.SMSAPIRequestLog.create({
        
                    data: data
        
                })
                imoniter.insertdataimoniter('SMSAPIRequestLog', APILog)
        
                config.log = APILog;
        
                return await config;
        
            }catch(error){
        
                console.log('Error occured in logging outgoing request to SMS OTP: ', error);
        
                return Promise.reject(error);
        
            }
        
        });


        jioInstance.interceptors.response.use(async (response) => {
        
            try{
        
          
        
                const data = {
        
                    timestamp               :   new Date(),
        
                    endpoint                :   response.config.url,
        
                    method                  :   response.config.method,
        
                  
        
                    dump: typeof response.data === "object" ? JSON.stringify(response.data) : response.data,
        
                    requestLogId    :   Number(response.config.log.id)
        
                }
        
                await prisma.SMSAPIResponseLog.create({
        
                    data: data
        
                });
        
                    imoniter.insertdataimoniter('SMSAPIResponseLog', data)
         
        
                return await response;
        
            }catch(error){
        
                console.log('Error occured in logging incoming response from SMS OTP: ', error);
        
                return Promise.reject(error);
        
            }
        
        })




        // jio sms helper function


        const jioSendSMS = async(mobile_number,content,templateId) => {


        //content='Thank-you for choosing India Shelter. Your One Time Password (OTP) is 1234 for Mobile Number Verification, This OTP is valid till 1111';

        console.log("EXECUTED JIO")


        try{


            // get token api

            // const axios_new = axios.create();

            const access_token = await jioInstance.post(

      "https://smsapi.jiocx.com/indiashelter/v1/getToken",

      new URLSearchParams({ grant_type: "client_credentials" }),

      {

        headers: {

          "Content-Type": "application/x-www-form-urlencoded",

          Authorization: "Basic UFpIdmhzNGRHaFBaR0FBSWRzRmg1YnZSem9WUG5XRUU6Tmw1QUVJeEI5elowM1BQdw==",

        },

      }

    );

    console.log("Access Token:", access_token?.data?.access_token);



    // intersept the request for log seperately
 

    // send sms


     const send_sms = await jioInstance.post(

      "https://smsapi.jiocx.com/indiashelter/v1/send",

      {

        sender_id: "ISFCHL",

        to: mobile_number,

        sms_type: "T",

        dlt_entity_id: "1201159141940678598",

        body: content || "",

        dlt_template_id: templateId||"1007924708761956117",

      },

      {

        headers: {

          "Content-Type": "application/json",

          Authorization: `Bearer ${access_token?.data?.access_token}`,

        },

      }

    );

    console.log("Send SMS:", send_sms.data);


    return send_sms;


        }


        catch(err){


            console.log("ERROR SENDING JIO SMS OTP",err);


            throw new Error("Error sending JIO SMS",err)


        }

    }

        return new Promise(async function (res) {

            // Generate a random otp
            let OTP = ''
            var digits = '123456789';
            for (let i = 0; i < 5; i++) {
                OTP += digits[Math.floor(Math.random() * digits.length)];
            }

            // Prepare the SMS API updated by Pankaj yadav on Feb 6, 2024
            // const old_body = `Your verification code for loan enquiry with INDIA SHELTER FINANCE CORPORATION Ltd. is ${OTP}. By sharing this code your consent for WhatsApp communication and T%26C is being taken on record. Click ${process.env.PRODUCTION_URL}?tc=true to view T%26C`

            // const body      =   `Dear User, Your OTP for Application Verification is: ${OTP}.\nPlease enter this code to complete the verification and continue the application process.\nRegards,\nIndiaShelter`
            // var dataString  =   `From=${SMS_FROM}&To=${mobile_number}&Body=${encodeURIComponent(body).replace(/%2C/g, ',').replace(/%2F/g, '/').replace(/%3A/g, ':')}&DltEntityId=${SMS_DltEntityId}&DltTemplateId=${template_id}&SmsType=${SMS_SmsType}`;

            // const body1 = `Dear User, the OTP for application confirmation is: ${OTP}.\nThis confirms that you have seen and verified the provided original documents for ${lead_id1}. Keep the OTP confidential for security purposes. If you have any questions, reach out to our support team.\nRegards,\nIndiaShelter`

            const body1 = `Dear User, The OTP for authenticating the loan application is ${OTP}. By entering this OTP, for Loan Application ID iTrust: ${lead_id}, you would confirm that either the Aadhaar OTP-based e-KYC of the customer was successfully carried out in your presence, or you have compared copy of KYC documents provided by the customer with the original of the same. Please keep this OTP confidential for security purposes. Regards, India Shelter Finance Corporation Limited`

            var dataString = `From=${SMS_FROM}&To=${mobile_number}&Body=${encodeURIComponent(body1).replace(/%2C/g, ',').replace(/%2F/g, '/').replace(/%3A/g, ':')}&DltEntityId=${SMS_DltEntityId}&DltTemplateId=${template_id}&SmsType=${SMS_SmsType}`;



            // Trigger SMS
            // axiosInstance
            //     .post(`https://${SMS_API_KEY}:${SMS_API_TOKEN}@api.exotel.com/v1/Accounts/${SMS_SID}/Sms/send?${dataString}`, {})
            //     .then((response) => {
            //         res(OTP)
            //     })
            //     .catch((error) => {
            //         console.log('***** ERROR in SMS *****')
            //         console.log(error)
            //         console.log('***************************')
            //         throw error;
            //     });

            //BCP ADDED HERE *** 08/01


            try {
   
                // let api2 = `${process.env.SMS_API_KALEYRA}?api_key=${process.env.SMS_KEY_KALEYRA}&&method=sms&message=${body1}&to=${mobile_number}&sender=ISFCHL`

                let api2 = `${process.env.SMS_API_KALEYRA}?api_key=${process.env.SMS_KEY_KALEYRA}&&method=sms&message=${body1}&to=${mobile_number}&sender=ISFCHL`
   
                const urls = [`https://${SMS_API_KEY}:${SMS_API_TOKEN}@api.exotel.com/v1/Accounts/${SMS_SID}/Sms/send?${dataString}`,api2]
   
                    //trying new logic here
   
            const random_type = await prisma.thirdPartyApiCollection.findMany({
                where: {
                    type: 'SMS',
                    // status: true,
                    random: true,
                },
                select: {
                    type_id: true
                }
              });
   
              let selectedTypeId;
   
              if (random_type?.length > 0) {
                const latest_request_type = await prisma.SMSAPIRequestLog.findFirst({
                    orderBy: {
                      id: 'desc', // or use 'id' if that's the preferred field
                    },
                  });
   
                  let last_type;
   
   
                 
                const randomIndex = Math.floor(Math.random() * random_type.length);
                selectedTypeId = random_type[randomIndex].type_id;
   
                if(latest_request_type && (latest_request_type?.dump?.["type"] || latest_request_type?.dump?.["type"] == 0)) {
                    last_type = latest_request_type?.dump?.["type"] || 0
   
                    console.log("AST TIME ",last_type)
   
   
                    while (last_type === selectedTypeId) {
   
                        console.log("YES IT MATCHES")
                        selectedTypeId = Math.floor(Math.random() * random_type.length)
                      }
                   
                  }
   
                  console.log(" I AM SELECTED ON",selectedTypeId)
            }
   
            else {
   
                    const dbType = await prisma.thirdPartyApiCollection.findFirst({
                where: {
                    type: 'SMS',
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

             //  // Add interceptors for logging     // COMMENTED LOGGERS FOR TESTING
             axiosInstance.interceptors.request.use(
                async(config) => {
                    const data = {
                        timestamp       : new Date(),
                        endpoint        : config.url,
                        method          : config.method,
                        dump            : config.data,
                    }
                    const requestLog = await prisma.SMSAPIRequestLog.create({
                        data: data,
                    });
                     imoniter.insertdataimoniter('SMSAPIRequestLog', requestLog)
                    config.log = requestLog;
                return await config;
                },
                (error) => {
                    console.error('Request Error:', error);
                    return Promise.reject(error);
                }
            );
           
                // Send SMS
                let smsResponse;


                if(selectedTypeId == 0) {
                    smsResponse = await axiosInstance.post(`${urls[selectedTypeId]}`, {"otp":OTP,"type":selectedTypeId});

                }

                else if(selectedTypeId == 1){
                    const axiosInstance = axios.create();  // seperate instance for get request

                         //  // Add interceptors for logging     // COMMENTED LOGGERS FOR TESTING
             axiosInstance.interceptors.request.use(
                async(config) => {
                    const data = {
                        timestamp       : new Date(),
                        endpoint        : config.url,
                        method          : config.method,
                        dump            : {"otp":OTP,"type":selectedTypeId},
                    }
                    const requestLog = await prisma.SMSAPIRequestLog.create({
                        data: data,
                    });
                     imoniter.insertdataimoniter('SMSAPIRequestLog', requestLog)
                    config.log = requestLog;
                return await config;
                },
                (error) => {
                    console.error('Request Error:', error);
                    return Promise.reject(error);
                }
            );
                    smsResponse = await axiosInstance.get(`${urls[selectedTypeId]}`);


                    console.log()

                    console.log("REP",smsResponse)

                }

                else{

                    const jio_sms_sent = await jioSendSMS(mobile_number,body1,template_id);

                    console.log("JIO SMS SENT SUCCESSFULLY",jio_sms_sent)
                }
               
               
                console.log("SENT",urls[selectedTypeId])

                console.log("SM<S",smsResponse)
                console.log("?? ~ sendLoginSMSOTP= ~ OTP:", OTP)

                console.log("CALLED URL",urls[selectedTypeId])

           
                res(OTP);
   
              } catch (error) {
                console.log('***** ERROR in SMS *****');
                console.log(error);
                console.log('***************************');
                throw error; // Re-throw the error for handling at a higher level
              }
   

        })

    }

    _sendSMSOTPOld = async (mobile_number, lead_id) => {

        console.log("MOBILE NUMBER",mobile_number)
        const lead_id1 = `iTrust:${lead_id}`;
        // Create axios
        const axiosInstance = axios.create();

        return new Promise(async function (res) {

            // Generate a random otp
            let OTP = ''
            var digits = '123456789';
            for (let i = 0; i < 5; i++) {
                OTP += digits[Math.floor(Math.random() * digits.length)];
            }

            // Prepare the SMS API updated by Pankaj yadav on Feb 6, 2024
            // const old_body = `Your verification code for loan enquiry with INDIA SHELTER FINANCE CORPORATION Ltd. is ${OTP}. By sharing this code your consent for WhatsApp communication and T%26C is being taken on record. Click ${process.env.PRODUCTION_URL}?tc=true to view T%26C`

            // const body      =   `Dear User, Your OTP for Application Verification is: ${OTP}.\nPlease enter this code to complete the verification and continue the application process.\nRegards,\nIndiaShelter`
            // var dataString  =   `From=${SMS_FROM}&To=${mobile_number}&Body=${encodeURIComponent(body).replace(/%2C/g, ',').replace(/%2F/g, '/').replace(/%3A/g, ':')}&DltEntityId=${SMS_DltEntityId}&DltTemplateId=${template_id}&SmsType=${SMS_SmsType}`;

            const body1 = `Dear User, the OTP for application confirmation is: ${OTP}.\nThis confirms that you have seen and verified the provided original documents for ${lead_id1}. Keep the OTP confidential for security purposes. If you have any questions, reach out to our support team.\nRegards,\nIndiaShelter`

            var dataString = `From=${SMS_FROM}&To=${mobile_number}&Body=${encodeURIComponent(body1).replace(/%2C/g, ',').replace(/%2F/g, '/').replace(/%3A/g, ':')}&DltEntityId=${SMS_DltEntityId}&DltTemplateId=${template_id}&SmsType=${SMS_SmsType}`;



            // Trigger SMS
            // axiosInstance
            //     .post(`https://${SMS_API_KEY}:${SMS_API_TOKEN}@api.exotel.com/v1/Accounts/${SMS_SID}/Sms/send?${dataString}`, {})
            //     .then((response) => {
            //         res(OTP)
            //     })
            //     .catch((error) => {
            //         console.log('***** ERROR in SMS *****')
            //         console.log(error)
            //         console.log('***************************')
            //         throw error;
            //     });

            //BCP ADDED HERE *** 08/01


            try {
   
                // let api2 = `${process.env.SMS_API_KALEYRA}?api_key=${process.env.SMS_KEY_KALEYRA}&&method=sms&message=${body1}&to=${mobile_number}&sender=ISFCHL`

                let api2 = `${process.env.SMS_API_KALEYRA}?api_key=${process.env.SMS_KEY_KALEYRA}&&method=sms&message=${body1}&to=${mobile_number}&sender=ISFCHL`
   
                const urls = [`https://${SMS_API_KEY}:${SMS_API_TOKEN}@api.exotel.com/v1/Accounts/${SMS_SID}/Sms/send?${dataString}`,api2]
   
                    //trying new logic here
   
            const random_type = await prisma.thirdPartyApiCollection.findMany({
                where: {
                    type: 'SMS',
                    // status: true,
                    random: true,
                },
                select: {
                    type_id: true
                }
              });
   
              let selectedTypeId;
   
              if (random_type?.length > 0) {
                const latest_request_type = await prisma.SMSAPIRequestLog.findFirst({
                    orderBy: {
                      id: 'desc', // or use 'id' if that's the preferred field
                    },
                  });
   
                  let last_type;
   
   
                 
                const randomIndex = Math.floor(Math.random() * random_type.length);
                selectedTypeId = random_type[randomIndex].type_id;
   
                if(latest_request_type && (latest_request_type?.dump?.["type"] || latest_request_type?.dump?.["type"] == 0)) {
                    last_type = latest_request_type?.dump?.["type"] || 0
   
                    console.log("AST TIME ",last_type)
   
   
                    while (last_type === selectedTypeId) {
   
                        console.log("YES IT MATCHES")
                        selectedTypeId = Math.floor(Math.random() * random_type.length)
                      }
                   
                  }
   
                  console.log(" I AM SELECTED ON",selectedTypeId)
            }
   
            else {
   
                    const dbType = await prisma.thirdPartyApiCollection.findFirst({
                where: {
                    type: 'SMS',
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

             //  // Add interceptors for logging     // COMMENTED LOGGERS FOR TESTING
             axiosInstance.interceptors.request.use(
                async(config) => {
                    const data = {
                        timestamp       : new Date(),
                        endpoint        : config.url,
                        method          : config.method,
                        dump            : config.data,
                    }
                    const requestLog = await prisma.SMSAPIRequestLog.create({
                        data: data,
                    });
                     imoniter.insertdataimoniter('SMSAPIRequestLog', requestLog)
                    config.log = requestLog;
                return await config;
                },
                (error) => {
                    console.error('Request Error:', error);
                    return Promise.reject(error);
                }
            );
           
                // Send SMS
                let smsResponse;


                if(selectedTypeId == 0) {
                    smsResponse = await axiosInstance.post(`${urls[selectedTypeId]}`, {"otp":OTP,"type":selectedTypeId});

                }

                else {
                    const axiosInstance = axios.create();  // seperate instance for get request

                         //  // Add interceptors for logging     // COMMENTED LOGGERS FOR TESTING
             axiosInstance.interceptors.request.use(
                async(config) => {
                    const data = {
                        timestamp       : new Date(),
                        endpoint        : config.url,
                        method          : config.method,
                        dump            : {"otp":OTP,"type":selectedTypeId},
                    }
                    const requestLog = await prisma.SMSAPIRequestLog.create({
                        data: data,
                    });
                     imoniter.insertdataimoniter('SMSAPIRequestLog', requestLog)
                    config.log = requestLog;
                return await config;
                },
                (error) => {
                    console.error('Request Error:', error);
                    return Promise.reject(error);
                }
            );
                    smsResponse = await axiosInstance.get(`${urls[selectedTypeId]}`);


                    console.log()

                    console.log("REP",smsResponse)

                }
               
               
                console.log("SENT",urls[selectedTypeId])

                console.log("SM<S",smsResponse)
                console.log("?? ~ sendLoginSMSOTP= ~ OTP:", OTP)

                console.log("CALLED URL",urls[selectedTypeId])

           
                res(OTP);
   
              } catch (error) {
                console.log('***** ERROR in SMS *****');
                console.log(error);
                console.log('***************************');
                throw error; // Re-throw the error for handling at a higher level
              }
   

        })

    }

    // SMS OTP
    async _getSMSOTP(req, res, next) {

        try {
            const { id } = req.params
            const { lead_id } = req.params

            // Search for the lead record
            let _object = await prisma.User.findUnique({
                where: {
                    id: Number(id),
                }
            })
            const mobile_number = _object.mobile_number
            var otp;

            // Throw error if mobile number is null
            if (mobile_number == null || mobile_number == '' || mobile_number == undefined || mobile_number == ' ')
                throw new Error('Mobile Number is not available')

            // Check if OTP unlock time has passed by
            if (_object.otp_fail_release >= new Date())
                throw new Error('Multiple attempts to verify OTP failed, try again after sometime.')

            // if OTP send on
            if (_object.otp_send_on == null || this.addSeconds(_object.otp_send_on, 30) < new Date()) {
                // Send OTP service
                otp = await this._sendSMSOTP(mobile_number, lead_id);


                // link = await sendSMSLink(mobile_number, `https://scotttiger.in/?li=${id}`)
            } else {
                throw new Error(`Wait for 30 Seconds before requesting new OTP.`)
            }

            // Update the OTP send date, OTP
            _object.otp_send_on = new Date()
            _object.otp = parseInt(otp)

            // Push update to db
            _object = await prisma.User.update({
                where: {
                    id: Number(id),
                },
                data: {
                    otp_send_on: _object.otp_send_on,
                    otp: _object.otp,
                    updated_at: new Date()
                }
            })


            // Send Response
            res.json({
                message: 'OTP sent successfully'
            })

        } catch (error) {
            next(error)
        }
    }

    async hypervergeLogin(req, res, next) {
        try {

            const apiUrl = `${process.env.FACELIVENESS_HYPERVERGE_LOGIN}`;
            const body= {
                "appId": process.env.FL_HYPERVERGE_APP_ID,
                "appKey": process.env.FL_HYPERVERGE_APP_KEY,
                "expiry": 300,
            };


             // add body to face liveness log to store the image URL being sent ** without interseptor as req body do not contain url

             const logData = {
                timestamp       : new Date(),
                endpoint        : `${process.env.FACELIVENESS_HYPERVERGE_LOGIN}`,
                method          : "POST",
                dump            : {...body,details:req?.body},
            }

            const requestLog = await prisma.faceLivenessRequestLog.create({
                data: logData,
            });
               imoniter.insertdataimoniter('faceLivenessRequestLog', requestLog)

            const axiosInstance = axios.create();


            axiosInstance.interceptors.request.use(async (config) => {
                try{
                    const data = {
                        timestamp       : new Date(),
                        endpoint        : config.url,
                        method          : config.method,
                       
                        dump            : {
                          
                          },
                    }

              
                    return await config;
                }catch(error){
                    return Promise.reject(error);
                }
            });


            // interseptor log for response

            axiosInstance.interceptors.response.use(async (response) => {
                try{
               
                    const data = {
                        timestamp               :   new Date(),
                        endpoint                :   response.config.url,
                        method                  :   response.config.method,
                        dump            :   response.data,
                        requestLog   : {
                            connect: { id: requestLog?.id } // use the actual relation field
                          }
                    }
                    await prisma.FaceLivenessResponseLog.create({
                        data: data
                    });

                      imoniter.insertdataimoniter('FaceLivenessResponseLog', data)
            
                    return await response;
                }catch(error){
                    console.log('Error occured in logging FACE LIVENESS LOGIN: ', error);
                    return Promise.reject(error);
                }
            })

            // Trigger Login
                const response = await axiosInstance.post(apiUrl, body);
                const responseData = response.data;
                const data = {
                    token: responseData.result.token,
                };

                console.log("login",response)
                res.json(data);
            } catch (error) {
                console.log('***** ERROR in Hyperverge Login *****');
                console.error(error.response);
                res.status(500).json({ error: 'ERR_BAD_REQUEST',message:error});
            }
           
    }

    async _postVerifySMSOTP(req, res, next) {
        try {
            const { id } = req.params

            // Search for the record
            let _object = await prisma.User.findUnique({
                where: {
                    id: Number(id),
                }
            })
            // _object =   _object[0]
            const mobile_number = _object.mobile_number

            // If no extra params are passed then set the data to JsonNull
            if (_object.extra_params == '' || _object.extra_params == null)
                _object.extra_params = PrismaClient.JsonNull

            // Check if OTP unlock time has passed by
            if (_object.otp_fail_release >= new Date())
                throw new Error('Multiple attempts to verify OTP failed, try again after 30 minutes.')

            // Check OTP is valid
            if (req.body.otp == _object.otp) {
                _object.is_mobile_verified = true

                // Update Boolean OTP verified
                _object = await prisma.User.update({
                    where: {
                        id: Number(id),
                    },
                    data: {
                        otp_fail_release: _object.otp_fail_release,
                        otp_fail_count: 0,
                        is_mobile_verified: true,
                        updated_at: new Date()
                    }
                })

                res.json({
                    message: 'Valid OTP',
                })

            } else {
                // Increase OTP fail count
                _object.otp_fail_count += 1
                let temp_otp_fail_count = _object.otp_fail_count;

                // If OTP failed for third time
                // Set fail release to Today + 30 Mins
                // Reset the fail count
                // Push it into the DB
                // Throw an Error Message
                if (_object.otp_fail_count >= 3) {

                    _object.otp_fail_release = this.addMinutes(new Date(), 30)
                    _object.otp_fail_count = 0

                    // Update Fail Count
                    _object = await this.model.update({
                        where: {
                            id: Number(id)
                        },
                        data: {
                            otp_fail_release: _object.otp_fail_release,
                            otp_fail_count: _object.otp_fail_count
                        }
                    })
                    res.status(500).json({
                        "message:": "You have entered invalid OTP 3 times. Your lead is temporarily suspended, please try again after 30 Minutes.",
                        fail_count: temp_otp_fail_count
                    })

                } else {
                    // Update Fail Count in DB
                    // Throw Error
                    _object = await prisma.User.update({
                        where: {
                            id: Number(id)
                        },
                        data: _object
                    })
                    // Send 500 status code
                    res.status(500).json({ "message:": "Invalid OTP", fail_count: _object.otp_fail_count })
                }

            }

        } catch (error) {
            next(error)
        }
    }

    async upload(req, res, next) {
        try {
            if (!req.file) {
                return res.status(400).send({ message: 'File is required.' });
            }

            const file = req.file;
            const { applicant_id, document_type,document_type_specific, document_name, geo_lat, geo_long,captureCamera } = req.body;
            const uniqueFilename = `${uuidv4()}-${file.originalname}`;

            console.log('file----' + file);
            // If document is aadhar card, mask the aadhar number and upload its masked version to S3
            if (document_type === "AADHAR" || document_type === "aadhar" || document_type === "Aadhar" || document_type === "Aadhaar" || document_type === "aadhaar" || document_type === "Aadhaar Card" || document_type === "aadhaar card" || document_type === "Aadhar Card") {


                // check for bcp :- 1)

               
        //check bcp

       
        const random_type = await prisma.thirdPartyApiCollection.findMany({
            where: {
                type: 'AADHAR MASK',
                // status: true,
                random: true,
            },
            select: {
                type_id: true
            }
          });

          let selectedTypeId = 0;

          if (random_type?.length > 0) {
            const latest_request_type = await prisma.SMSAPIRequestLog.findFirst({
                orderBy: {
                  id: 'desc', // or use 'id' if that's the preferred field
                },
              });

             
            const randomIndex = Math.floor(Math.random() * random_type.length);
            selectedTypeId = random_type[randomIndex].type_id;

              console.log(" I AM SELECTED ON",selectedTypeId)
        }

        else {

                const dbType = await prisma.thirdPartyApiCollection.findFirst({
            where: {
                type: 'AADHAR MASK',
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

       
                if(selectedTypeId == 1) {
       
                    console.log(" 1 is executed")
       
                    let imageUrl = await this.secure_upload_api({ file: file, ttl: "30 mins"}); // 'https://i.pinimg.com/564x/ac/3b/19/ac3b195812909b9747bc43a95360a20c.jpg'//await this.upload_image_to_server(file);
       
       
                   console.log(" I AM THE BUFFER",imageUrl)
       
                   const response = await axios.get(imageUrl.data.file.directURL, { responseType: 'arraybuffer' });
                   const fileBuffer = Buffer.from(response.data);
       
                   let formData = new FormData();
       
                   formData.append('file', new Blob([fileBuffer], { type: 'application/octet-stream' }), 'filename.txt');
       
                   formData.append('maskQR',"yes")
       
                    let maskResponse = await this.aadhar_mask_api_hyperverge(formData);
       
                    console.log("MASKED RES1`",maskResponse)
       
       
                    if(maskResponse?.data?.result?.docType !== 'STANDARD_AADHAAR') {
                        throw new Error("You are uploading a non Aadhar image. Please upload a valid Aadhar image.")
                    }
       
                    const response_buffer = await axios.get(maskResponse?.data?.result?.maskedFileUrl, { responseType: 'arraybuffer' });
                    const fetched_buffer = Buffer.from(response.data);
       
                    // response_buffer = {data:fetched_buffer}

                                    // Define the S3 upload parameters of the masked image
                const s3Params = {
                    Bucket: process.env.S3_BUCKET,
                    Key: `${process.env.AWS_UPLOAD_FOLER}/masked-${uniqueFilename}`, // You might want to distinguish masked files with a prefix
                    Body: response_buffer.data,
                    ContentType: 'image/jpeg' // Or the correct MIME type of your image
                };
                // Upload the masked image to S3
                await s3Client.send(new PutObjectCommand(s3Params));
                console.log('s3 upload completed');
                // Construct the S3 URL for the uploaded masked image
                const s3MaskedUrl = `https://${process.env.S3_BUCKET}.s3.${process.env.S3_REGION}.amazonaws.com/${process.env.AWS_UPLOAD_FOLER}/masked-${uniqueFilename}`;
                const fetchMaskedUrl = `${process.env.PRODUCTION_URL}api/doc/get/${process.env.AWS_UPLOAD_FOLER}/masked-${uniqueFilename}`;
                const publicUrl = await getTempUrlFromS3Url(s3MaskedUrl, 60 * 5);

                const random4 = Math.floor(1000 + Math.random() * 9000);

                const doc_verify_body = {
                   id: `${String(applicant_id)}_${random4}` || "shailtest",
                    linkfile: publicUrl,
                    documentType: document_type
                }
                const VerificationResult = await doc_upload_verify(doc_verify_body);
                const error = VerificationResult.error
                // Save file metadata and other data to Prisma
                const document = await prisma.uploadDocument.create({
                    data: {
                        applicant_id: applicant_id ? parseInt(applicant_id, 10) : null,
                        document_type: document_type,
                        document_type_specific:document_type_specific,
                        document_name: document_name || file.originalname,
                        geo_lat: geo_lat,
                        geo_long: geo_long,
                        document_url: fetchMaskedUrl,
                        document_fetch_url: fetchMaskedUrl,
                        captureCamera: captureCamera != null ? Boolean(captureCamera) : false,
                        document_meta: {
                            originalname: null,
                            encoding: null,
                            mimetype: null,
                            size: null,
                            aadhar_meta: {
                                token: null,
                                identityResponse: null,
                                maskResponse: maskResponse.data
                            }
                        }
                    }
                });

                res.json({
                    document: document,
                    error,
                    document_type: document_type
                });
                }

                else{

                          // 1. Get token from Token Generation API
                let tokenResponse = await this.aadhar_token_api();
                let token = tokenResponse.data.id;
                let user_id = tokenResponse.data.userId;
                console.log('token' + token);
                // Implement secure upload
                let imageUrl = await this.secure_upload_api({ file: file, ttl: "30 mins" }); // 'https://i.pinimg.com/564x/ac/3b/19/ac3b195812909b9747bc43a95360a20c.jpg'//await this.upload_image_to_server(file);
                console.log(imageUrl);
                imageUrl = imageUrl.data.file.directURL

                // 2. Call Identity Creation API
                let identityResponse = await this.aadhar_identity_creation_api({
                    "type": "aadhaar",
                    "callbackUrl": process.env.PRODUCTION_URL,
                    "email": "nishant@indiashelter.in",
                    "images": [
                        String(imageUrl)
                    ]
                }, token, user_id);
                let itemId = String(identityResponse.data.id);
                let accessToken = String(identityResponse.data.accessToken);

                // 3. Call MaskUID API
                let maskResponse = await this.aadhar_mask_api({
                    "service": "Identity",
                    "itemId": itemId,
                    "accessToken": accessToken,
                    "task": "aadhaarMasker",
                    "essentials": {
                        "url": String(imageUrl)
                    }
                });
                console.log('aadhar masking completed');
                if (maskResponse.data.response.result.isMasked === 'no')
                    throw new Error("You are uploading a non Aadhar image. Please upload a valid Aadhar image.")
                let maskedImageUrl = maskResponse.data.response.result.maskedImages[0];

                // Get the Masked Aadhar Card image from the masked image url
                const maskedImageResponse = await axios({
                    method: 'get',
                    url: maskedImageUrl,
                    responseType: 'arraybuffer'
                });
                const maskedImageData = maskedImageResponse.data;
                console.log(maskedImageData);
                // Define the S3 upload parameters of the masked image
                const s3Params = {
                    Bucket: process.env.S3_BUCKET,
                    Key: `${process.env.AWS_UPLOAD_FOLER}/masked-${uniqueFilename}`, // You might want to distinguish masked files with a prefix
                    Body: maskedImageData,
                    ContentType: 'image/jpeg' // Or the correct MIME type of your image
                };
                // Upload the masked image to S3
                await s3Client.send(new PutObjectCommand(s3Params));
                console.log('s3 upload completed');
                // Construct the S3 URL for the uploaded masked image
                const s3MaskedUrl = `https://${process.env.S3_BUCKET}.s3.${process.env.S3_REGION}.amazonaws.com/${process.env.AWS_UPLOAD_FOLER}/masked-${uniqueFilename}`;
                const fetchMaskedUrl = `${process.env.PRODUCTION_URL}api/doc/get/${process.env.AWS_UPLOAD_FOLER}/masked-${uniqueFilename}`;
                const publicUrl = await getTempUrlFromS3Url(s3MaskedUrl, 60 * 5);
                const random4 = Math.floor(1000 + Math.random() * 9000);
                const doc_verify_body = {
                   id: `${String(applicant_id)}_${random4}` || "shailtest",
                    linkfile: publicUrl,
                    documentType: document_type
                }
                const VerificationResult = await doc_upload_verify(doc_verify_body);
                const error = VerificationResult.error

                // Save file metadata and other data to Prisma
                const document = await prisma.uploadDocument.create({
                    data: {
                        applicant_id: applicant_id ? parseInt(applicant_id, 10) : null,
                        document_type: document_type,
                        document_type_specific:document_type_specific,
                        document_name: document_name || file.originalname,
                        geo_lat: geo_lat,
                        geo_long: geo_long,
                        document_url: fetchMaskedUrl,
                        document_fetch_url: fetchMaskedUrl,
                        captureCamera: captureCamera != null ? Boolean(captureCamera) : false,
                        document_meta: {
                            originalname: null,
                            encoding: null,
                            mimetype: null,
                            size: null,
                            aadhar_meta: {
                                token: token.data,
                                identityResponse: identityResponse.data,
                                maskResponse: maskResponse.data
                            }
                        }
                    }
                });

                res.json({
                    document: document,
                    error,
                    document_type: document_type
                });
                console.log('document upload done');

                }

                //--------------------------------------------------------------------------------
         
            } else {

                console.log('Document upload else part');       // ** FOCUSED HERE
                let params = {
                    Bucket: process.env.S3_BUCKET,
                    Key: `${process.env.AWS_UPLOAD_FOLER}/${uniqueFilename}`,
                    Body: file.buffer,
                    ContentType: file.mimetype
                };

                // Upload file to S3 using v3
                await s3Client.send(new PutObjectCommand(params));

                // Construct the URL for the uploaded object
                const s3Url = `https://${process.env.S3_BUCKET}.s3.${process.env.S3_REGION}.amazonaws.com/${process.env.AWS_UPLOAD_FOLER}/${uniqueFilename}`;
                const fetchUrl = `${process.env.PRODUCTION_URL}api/doc/get/${process.env.AWS_UPLOAD_FOLER}/${uniqueFilename}`;
                const publicUrl = await getTempUrlFromS3Url(s3Url, 60 * 5); // 5 minutes

                console.log('before document create');
                const random4 = Math.floor(1000 + Math.random() * 9000);
                const doc_verify_body = {
                    id: `${String(applicant_id)}_${random4}` || "shailtest",
                    linkfile: publicUrl,
                   documentType: document_type=='other_docs'?document_type_specific:document_type
                }
                const VerificationResult = await doc_upload_verify(doc_verify_body);
                const error = VerificationResult.error

                // Save file metadata and other data to Prisma
                const document = await prisma.uploadDocument.create({
                    data: {
                        applicant_id: applicant_id ? parseInt(applicant_id, 10) : null,
                        document_type: document_type,
                        document_type_specific:document_type_specific,
                        document_name: document_name || file.originalname,
                        document_url: s3Url,
                        document_fetch_url: fetchUrl,
                        geo_lat: geo_lat,
                        geo_long: geo_long,
                        captureCamera: captureCamera != null ? Boolean(captureCamera) : false,
                        document_meta: {
                            originalname: file.originalname,
                            encoding: file.encoding,
                            mimetype: file.mimetype,
                            size: file.size
                        }
                    }
                });

                if(!document || Object.keys(document).length === 0){
                    return res.json(null)
                }

                res.json({
                    document: document,
                    error,
                    document_type: document_type
                });
            }

        } catch (error) {
            console.log('error document upload' + error);
            next(error);
        }
    }


    async uploadCustomerPhoto(req,res,next) {

        console.log("EXECUTED LIVE PHOTO API")

        try{

            const {imageUrl,applicant_id} = req.body;

            const response = await axios.get(imageUrl, { responseType: "arraybuffer" });
            const imageBuffer = Buffer.from(response.data);


            const uniqueFilename = `${uuidv4()}.jpeg`;


            let params = {
                Bucket: process.env.S3_BUCKET,
                Key: `${process.env.AWS_UPLOAD_FOLER}/${uniqueFilename}`,
                Body: imageBuffer,
                ContentType: 'image/jpeg'
            };

            // Upload file to S3 using v3
            await s3Client.send(new PutObjectCommand(params));

            // Construct the URL for the uploaded object
            const s3Url = `https://${process.env.S3_BUCKET}.s3.${process.env.S3_REGION}.amazonaws.com/${process.env.AWS_UPLOAD_FOLER}/${uniqueFilename}`;
            const fetchUrl = `${process.env.PRODUCTION_URL}api/doc/get/${process.env.AWS_UPLOAD_FOLER}/${uniqueFilename}`;

            console.log('before document create');

            // Save file metadata and other data to Prisma
            const document = await prisma.uploadDocument.create({
                data: {
                    applicant_id: applicant_id ? parseInt(applicant_id, 10) : null,
                    document_type: 'customer_photos',
                    // document_type_specific:document_type_specific,
                    document_name: uniqueFilename,
                    document_url: s3Url,
                    document_fetch_url: fetchUrl,
                    geo_lat: null,
                    geo_long: null,
                    document_meta: {
                        originalname: uniqueFilename,
                        // encoding: file.encoding,
                        mimetype: 'image/jpeg',
                        // size: file.size
                    }
                }
            });


            // update applicant table document meta and other parameter as well here **

            const applicant_details = await prisma.ApplicantDetail.findFirst({
                where:{
                    id:applicant_id
                }
            })

            let document_meta = {...applicant_details?.document_meta};   // fetch existing document meta


            let batch_requests = [];   // will update all requests here to resolve all promises once done


            //construct the body of document meta to be updated

    let new_data = {
        "id":document?.id,  // default if any data exists id will change accordingly
    "active": true,
      "geo_lat": null,
      "geo_long": null,
      "order_by": null,
      "bm_status": null,
      "bm_remarks": null,
      "created_at":  new Date().toISOString(),
      "updated_at":  new Date().toISOString(),
      "applicant_id": applicant_id,
      "document_url": s3Url,
      "captureCamera": false,
      "document_meta": {
        "size": "",
        "encoding": "",
        "mimetype": "image/jpeg",
        "originalname": uniqueFilename
      },
      "document_name": uniqueFilename,
      "document_type": "customer_photos",
      "is_sfdc_pushed": false,
      "document_fetch_url": fetchUrl,
      "document_type_specific": null}

            //if customer photo already exist take the id's of active ones to make it inactive in upload table as well

            let existing_ids

            if(document_meta?.customer_photos?.length){
                existing_ids = document_meta?.customer_photos?.filter((photo)=> {
                    return photo?.id
                })
            }

            if(document_meta?.customer_photos?.length && existing_ids?.length) {


                document_meta.customer_photos = document_meta?.customer_photos?.map((photo)=> {

                    return {...photo,active:false}
                })

                document_meta.customer_photos = [...document_meta?.customer_photos,new_data]
            }

            else {
                document_meta.customer_photos = [new_data]
            }


            console.log("THESE ARE EXISTING ID's",existing_ids)

            if(existing_ids?.length)  { // update upload document table if existing customer photos status active to false

                for(const ids of existing_ids) {
                    batch_requests.push(prisma.uploadDocument.update({
                        where:{
                            id: Number(ids?.id)
                        },
                        data:{
                            active:false
                        }
                    }))
                }
            }


            // update the FL response url as well; with the live photo fetched

            const faceliveness_response = {...applicant_details?.faceliveness_response};

            if(faceliveness_response) {
                faceliveness_response.videoUrl = fetchUrl;
                faceliveness_response.videoVerification = fetchUrl;
            }

            // final update of applicant details table with updated document meta

            batch_requests.push(prisma.ApplicantDetail.updateMany({
                where:{
                    id:applicant_id
                },
                data:{
                    document_meta:document_meta,
                    faceliveness_response:faceliveness_response
                }
            }))

            // finally resolve or call all pending promise requests for updates batched

            const promises = await Promise.all(batch_requests)

            res.json({
                document: document,
            });

        }

        catch(error) {
            console.log("***** ERROR IN UPDATING CUSTOMER PHOTO FROM FACE LIVENESS")
            console.log(error)
            next(error)
        }
    }

    async upload1(req, res, next) {    // detected **
        try {
            if (!req.file) {
                return res.status(400).send({ message: 'File is required.' });
            }

            //const imageApiUrl = 'https://preproduction-persist.signzy.tech/api/files/upload';
            const imageApiUrl = `${process.env.FACELIVE_IMAGE_CREATION_URL}`;

            const file = req.file;
            let formData = new FormData();
            formData.append('file', new Blob([file.buffer], { type: file.mimetype }), file.originalname);
            formData.append('ttl', '30 mins');  // Assuming 'file' is the field name for the file
            const axiosInstance = axios.create();
            // upload image trigger
            axiosInstance
                .post(imageApiUrl,
                    formData,
                    {
                        headers: {
                            'Content-Type': 'multipart/form-data'
                        }
                    })
                .then((response) => {
                    res.send(response.data);
                })
                .catch((error) => {
                    console.log('***** ERROR in Face liveness *****')
                    console.log(error)
                    console.log('***************************')
                    throw error;
                });


        } catch (error) {
            next(error);
        }
    }

    async edit_upload(req, res, next) {
        try {
            if (!req.file) {
                return res.status(400).send({ message: 'File is required.' });
            }
            const { id } = req.params;

            const file = req.file;
            const { applicant_id, document_type, document_name, geo_lat, geo_long,captureCamera } = req.body;
            const uniqueFilename = `${uuidv4()}-${file.originalname}`;

            if (document_type === "AADHAR" || document_type === "aadhar" || document_type === "Aadhar" || document_type === "Aadhaar" || document_type === "aadhaar" || document_type === "Aadhaar Card" || document_type === "aadhaar card" || document_type === "Aadhar Card")
                throw Error('You cannot edit Aadhar Card, you have to delete the aadhar card and reupload')

            const params = {
                Bucket: process.env.S3_BUCKET,
                Key: `${process.env.AWS_UPLOAD_FOLER}/${uniqueFilename}`,
                Body: file.buffer,
                ContentType: file.mimetype
            };

            // Upload file to S3 using v3
            await s3Client.send(new PutObjectCommand(params));

            // Construct the URL for the uploaded object
            const s3Url = `https://${process.env.S3_BUCKET}.s3.${process.env.S3_REGION}.amazonaws.com/${process.env.AWS_UPLOAD_FOLER}/${uniqueFilename}`;
            const fetchUrl = `${process.env.PRODUCTION_URL}api/doc/get/${process.env.AWS_UPLOAD_FOLER}/${uniqueFilename}`;

            // Save file metadata and other data to Prisma
            const document = await prisma.UploadDocument.update({
                where: {
                    id: Number(id)
                },
                data: {
                    document_type: document_type,
                    document_type_specific: document_type,
                    document_name: document_name || file.originalname,
                    document_url: s3Url,
                    document_fetch_url: fetchUrl,
                    geo_lat: geo_lat,
                    geo_long: geo_long,
                    captureCamera: captureCamera != null ? Boolean(captureCamera) : false,
                    document_meta: {
                        originalname: file.originalname,
                        encoding: file.encoding,
                        mimetype: file.mimetype,
                        size: file.size
                    }
                }
            });

            // Get applicant data from applicant id
            const applicant = await prisma.ApplicantDetail.findUnique({
                where: {
                    id: Number(document.applicant_id)
                }
            });
            if (!applicant) {
                return res.status(404).json({ error: 'Applicant not found' });
            }


            let updated = false;
            let document_meta = applicant.document_meta;

            if (document_meta === null)
                throw new Error("Document meta is null for this applicant. Use upload api to upload document first and then use this api to edit it.");

            let document_meta_warning = [];
            // Iterate over the keys in document_meta (e.g., "id_proof_photos", "address_proof_photos")
            for (let key of Object.keys(document_meta)) {
                try {
                    // Ensure that document_meta[key] is an array before calling findIndex
                    if (Array.isArray(document_meta[key])) {
                        // Find the index of the object with the matching id in the current array
                        const index = document_meta[key].findIndex(x => x.id === document.id);

                        // If a match is found
                        if (index !== -1) {
                            document_meta[key][index] = document;
                            updated = true;
                            break;  // Exit the loop once the update is done
                        }
                    }
                } catch (error) {
                    // Push error to warning array
                    document_meta_warning.push(`There was an error in updating document_meta[${key}]. Error: ${error.message}. Ignore this warning if you are not storing this image/document in document_meta of applicant id. How ever if you are changing the document_meta of applicant id, then you should fix this warning.`);
                }
            }


            // After the loop, you can proceed with updating the main `applicant` object using your database logic
            if (updated) {
                // Update the applicant data with the new document_meta
                await prisma.ApplicantDetail.update({
                    where: {
                        id: Number(document.applicant_id)
                    },
                    data: {
                        document_meta: document_meta
                    }
                });
            } else {
                console.error("Document with specified id not found.");
            }


            // Applicant data has a document_meta that contains document_meta of all documents
            // let document_meta = applicant.document_meta[document.document_type];

            // // find a object inside document meta array that has a specific id
            // const index = document_meta.findIndex(x => x.id === document.id);

            // // replace the specified object with new object but keep other array intact
            // document_meta[index] = document;

            // // update the applicant data with new document_meta array
            // await prisma.ApplicantDetail.update({
            //     where: {
            //         id: Number(document.applicant_id)
            //     },
            //     data: {
            //         document_meta: {
            //             ...applicant.document_meta,
            //             [document.document_type]: document_meta
            //         }
            //     }
            // });

            res.json({
                document: document,
                document_meta_warning: document_meta_warning
            });

        } catch (error) {
            next(error);
        }
    }

    async get_s3_object(req, res, next) {
        try {

            const key = !req.params.file_path ? req.params.key : `${req.params.file_path}/${req.params.key}`;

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


            // Return the object data and content type in the response
            res.set('Content-Type', data.ContentType);
            if (data.ContentType.includes("application/json")) {
                res.json(JSON.parse(objectData.toString()));
            } else {
                res.send(objectData);
            }

        } catch (error) {
            next(error);
        }
    }

    // Post request for face livliness


    async faceLivliness(req, res, next) {
        try {
            console.log('req........', req)
            const requestBody = req.body;
            // const apiUrl = 'https://preproduction.signzy.tech/api/v2/patrons/645b2c8e0a44553bfc008178/videoiframes';
            const apiUrl = `${process.env.FACELIVE_API_URL}`
            const headers = {
                'Content-Type': 'application/json',
                'Authorization': `${process.env.FACELIVE_AUTH}`,
            };

            const axiosInstance = axios.create();

             // Add interceptors for logging     // COMMENTED LOG FOR TESTING
             axiosInstance.interceptors.request.use(
                async(config) => {
                    const data = {
                        timestamp       : new Date(),
                        endpoint        : config.url,
                        method          : "POST",
                        dump            : config.data,
                    }
                    const requestLog = await prisma.faceLivenessRequestLog.create({
                        data: data,
                    });
                      imoniter.insertdataimoniter('faceLivenessRequestLog', requestLog)
                    config.log = requestLog;
                return await config;
                },
                (error) => {
                    console.error('Request Error:', error);
                    return Promise.reject(error);
                }
            );

            axiosInstance.interceptors.response.use(
                async (response) => {
                console.log("?? ~ MainRouter ~ response:", response.config)
                console.log("?? ~ MainRouter ~ response URL:", response.url)

                    // Log the response to the database
                    const data = {
                        timestamp       :   new Date(),
                        endpoint        :   response.config.url,
                        method          :   response.config.method,
                        dump            :   response.data,
                        requestLogId    :   Number(response.config.log.id)
                    }
                    await prisma.faceLivenessResponseLog.create({
                        data: data,
                    });
                      imoniter.insertdataimoniter('FaceLivenessResponseLog', data)

                    return await response;
                },
                async (error) => {
                    console.error('Response Error:', error.message);

                    const data = {
                        timestamp       :   new Date(),
                        endpoint        :   error.response.config.url,
                        method          :   error.response.config.method,
                        dump            :   error.response.data,
                        requestLogId    :   Number(error.response.config.log.id)
                    }

                    // Log the error response to the database
                    await prisma.faceLivenessResponseLog.create({
                        data: data,
                    });
                      imoniter.insertdataimoniter('faceLivenessResponseLog', data)

                    return Promise.reject(error);
                }
            );

            // Trigger Faceliveness
            try {
                const response = await axiosInstance.post(apiUrl, requestBody, { headers });
                const responseData = response.data;
                const data = {
                    iframeSource: responseData.result.videoUrl, // Replace with your actual iframe source URL
                    token: responseData.result.token,
                };
                res.send(data);
            } catch (error) {
                console.log('***** ERROR in Face liveness *****');
                console.error(error);
                res.status(500).send('Internal Server Error');
            }
           
        } catch (error) {
            console.error('Error making API request:', error.message);
            res.status(500).send('Internal Server Error');
        }
    }


    async faceLiveResult(req, res, next) {
        try {
            console.log('req........', req)
            const requestBody = req.body.faceData;
            const id = req.body.id
            // const apiUrl = 'https://preproduction.signzy.tech/api/v2/patrons/645b2c8e0a44553bfc008178/videoiframes';
            const apiUrl = `${process.env.FACELIVE_GET_RESULT}`
            const headers = {
                'Content-Type': 'application/json',
                'Authorization': `${process.env.FACELIVE_AUTH}`,
            };

            const axiosInstance = axios.create();

            //-----------------------------------------------------------------
            // log signzy response

            axiosInstance.interceptors.request.use(
                async(config) => {
                    const data = {
                        timestamp       : new Date(),
                        endpoint        : config.url,
                        method          : "POST",
                        dump            : config.data,
                    }
                    const requestLog = await prisma.faceLivenessRequestLog.create({
                        data: data,
                    });
                      imoniter.insertdataimoniter('faceLivenessRequestLog', requestLog)
                    config.log = requestLog;
                return await config;
                },
                (error) => {
                    console.error('Request Error:', error);
                    return Promise.reject(error);
                }
            );

            axiosInstance.interceptors.response.use(
                async (response) => {

                    // Log the response to the database
                    const data = {
                        timestamp       :   new Date(),
                        endpoint        :   response.config.url,
                        method          :   response.config.method,
                        dump            :   response.data,
                        requestLogId    :   Number(response.config.log.id)
                    }
                    await prisma.faceLivenessResponseLog.create({
                        data: data,
                    });
                      imoniter.insertdataimoniter('FaceLivenessResponseLog', data)

                    return await response;
                },
                async (error) => {
                    console.error('Response Error:', error.message);

                    const data = {
                        timestamp       :   new Date(),
                        endpoint        :   error.response.config.url,
                        method          :   error.response.config.method,
                        dump            :   error.response.data,
                        requestLogId    :   Number(error.response.config.log.id)
                    }

                    // Log the error response to the database
                    await prisma.faceLivenessResponseLog.create({
                        data: data,
                    });
                      imoniter.insertdataimoniter('FaceLivenessResponseLog', data)

                    return Promise.reject(error);
                }
            );

//---------------------------------------------------------

            axiosInstance
                .post(apiUrl, requestBody, { headers })
                .then(async(response) => {
                    const responseData = response.data;
                    const data = {
                        result: responseData.result // Replace with your actual iframe source URL
                    };
                    res.send(data);

                    await prisma.ApplicantDetail.update({
                        where: {
                            id: id
                        },
                        data: {
                            'faceliveness_response': data,
                        }
                    });
                })
                .catch((error) => {
                    console.log('***** ERROR in Face liveness Response API *****')
                    console.log(error)
                    console.log('***************************')
                    res.send(error.response.data);
                    throw error;
                });

        } catch (error) {
            console.error('Error making API request:', error.message);
            res.status(500).send('Internal Server Error');
        }
    }

    async faceLivenessHyperverge(req, res, next) {
        try {
            const requestBody = req.body;
            console.log("?? ~ MainRouter ~ faceLivenessHyperverge ~ requestBody:", requestBody)
            const apiUrl = `${process.env.FACELIVE_API_URL_HYPERVERGE}`;
            const headers= {
                "appId": process.env.FL_HYPERVERGE_APP_ID,
                "appKey": process.env.FL_HYPERVERGE_APP_KEY,
            };

            const axiosInstance = axios.create();

            //  // Add interceptors for logging     // COMMENTED LOGGERS FOR TESTING
             axiosInstance.interceptors.request.use(
                async(config) => {
                    const data = {
                        timestamp       : new Date(),
                        endpoint        : config.url,
                        method          : "POST",
                        dump            : config.data,
                    }
                    const requestLog = await prisma.faceLivenessRequestLog.create({
                        data: data,
                    });
                      imoniter.insertdataimoniter('faceLivenessRequestLog', requestLog)
                    config.log = requestLog;
                return await config;
                },
                (error) => {
                    console.error('Request Error:', error);
                    return Promise.reject(error);
                }
            );

            axiosInstance.interceptors.response.use(
                async (response) => {

                    // Log the response to the database
                    const data = {
                        timestamp       :   new Date(),
                        endpoint        :   response.config.url,
                        method          :   response.config.method,
                        dump            :   response.data,
                        requestLogId    :   Number(response.config.log.id)
                    }
                    await prisma.faceLivenessResponseLog.create({
                        data: data,
                    });

                      imoniter.insertdataimoniter('FaceLivenessResponseLog', data)

                    return await response;
                },
                async (error) => {
                    console.error('Response Error:', error.message);

                    const data = {
                        timestamp       :   new Date(),
                        endpoint        :   error.response.config.url,
                        method          :   error.response.config.method,
                        dump            :   error.response.data,
                        requestLogId    :   Number(error.response.config.log.id)
                    }

                    // Log the error response to the database
                    await prisma.faceLivenessResponseLog.create({
                        data: data,
                    });
                      imoniter.insertdataimoniter('FaceLivenessResponseLog', requestLog)

                    return Promise.reject(error);
                }
            );

            // Trigger Faceliveness
                const response = await axiosInstance.post(apiUrl, requestBody, { headers });
                const responseData = response.data;
                const data = {
                    iframeSource: responseData.result.startKycUrl, // Replace with your actual iframe source URL
                    token: responseData.metadata.requestId,
                };
                res.json(data);
            } catch (error) {
                console.log('***** ERROR in Face liveness *****');
                console.error(error);
                res.status(500).json({ error: 'ERR_BAD_REQUEST' });
            }
           
    }

    async faceLivenessHypervergeResults(req, res, next) {
        try {
            const requestBody = req.body;
            const transactionId = req.body.transactionId;
            const apiUrl = `${process.env.FACELIVE_API_URL_HYPERVERGE_RESULTS}`;
            const headers= {
                "appId": process.env.FL_HYPERVERGE_APP_ID,
                "appKey": process.env.FL_HYPERVERGE_APP_KEY,
                "Content-Type": "application/json",
                "transactionId": `${transactionId}`
            };

            const axiosInstance = axios.create();

             // Add interceptors for logging      // commented for testing
             axiosInstance.interceptors.request.use(
                async(config) => {
                    const data = {
                        timestamp       : new Date(),
                        endpoint        : config.url,
                        method          : "POST",
                        dump            : config.data,
                    }
                    const requestLog = await prisma.faceLivenessRequestLog.create({
                        data: data,
                    });
                      imoniter.insertdataimoniter('faceLivenessRequestLog', requestLog)
                    config.log = requestLog;
                return await config;
                },
                (error) => {
                    console.error('Request Error:', error);
                    return Promise.reject(error);
                }
            );

            axiosInstance.interceptors.response.use(
                async (response) => {

                    // Log the response to the database
                    const data = {
                        timestamp       :   new Date(),
                        endpoint        :   response.config.url,
                        method          :   response.config.method,
                        dump            :   response.data,
                        requestLogId    :   Number(response.config.log.id)
                    }
                    await prisma.faceLivenessResponseLog.create({
                        data: data,
                    });

                      imoniter.insertdataimoniter('FaceLivenessResponseLog', data)

                    return await response;
                },
                async (error) => {
                    console.error('Response Error:', error.message);

                    const data = {
                        timestamp       :   new Date(),
                        endpoint        :   error.response.config.url,
                        method          :   error.response.config.method,
                        dump            :   error.response.data,
                        requestLogId    :   Number(error.response.config.log.id)
                    }

                    // Log the error response to the database
                    await prisma.faceLivenessResponseLog.create({
                        data: data,
                    });

                      imoniter.insertdataimoniter('FaceLivenessResponseLog', data)

                    return Promise.reject(error);
                }
            );

            // Trigger Faceliveness
            try {
                const response = await axiosInstance.post(apiUrl, requestBody, { headers });
                const responseData = response.data;
                const data = {responseData};
                res.json(data);
            } catch (error) {
                console.log('***** ERROR in Face liveness *****');
                console.error(error);
                res.status(500).send('Internal Server Error');
            }
           
        } catch (error) {
            console.error('Error making API request:', error.message);
            res.status(500).send('Internal Server Error');
        }
    }

    async fetchDirectUrlFromBase64(req, res, next) {
        try {
           
           const baseKey= req.body.faceData;
            //const imageApiUrl = 'https://preproduction-persist.signzy.tech/api/files/upload';
            const imageApiUrl = `${process.env.FACELIVE_BASE64_CREATION_URL}`;
           // debugger;
            let formData = new FormData();
            formData.append('base64string', baseKey);
            formData.append('ttl', '30 mins');  // Assuming 'file' is the field name for the file
            formData.append('mimetype', 'image/jpg');
            const axiosInstance = axios.create();
            // upload image trigger
            axiosInstance
                .post(imageApiUrl,
                    formData,
                    {
                        headers: {
                            'Content-Type': 'multipart/form-data'
                        }
                    })
                .then((response) => {
                  console.log('response sinzy--------------------------'+response.data.file.directURL);
                    return  res.send(response.data);
                })
                .catch((error) => {
                    console.log('***** ERROR in Face liveness *****')
                    console.log(error)
                    console.log('***************************');
                    throw error;
                });


        } catch (error) {
            next(error);
        }
    }

   
    async getconvertsinzylink(req, res, next) {
        try {
            console.log('convertsinzylink inside', req);
            //const { id } = req.params;
            const key = !req.params.file_path ? req.params.key : `${req.params.file_path}/${req.params.key}`;

            console.log('convertsinzylink key' + key);
            // Define the parameters for calling S3.getObject
            const params = {
                Bucket: process.env.S3_BUCKET,
                Key: key
            };

            // Use the AWS SDK to fetch the object from S3
            const data = await s3Client.send(new GetObjectCommand(params));

            // Convert the object data to a buffer
            // Read the object data into a buffer
            const objectData = await new Promise((resolve, reject) => {
                const chunks = [];
                data.Body.on('data', chunk => chunks.push(chunk));
                data.Body.on('end', () => resolve(Buffer.concat(chunks)));
                data.Body.on('error', reject);
            });

            // Convert the buffer to a base64 string
            const base64String = objectData.toString('base64');

            console.log('base64String---------'+base64String);
            // Return the base64 string and content type in the response
            res.set('Content-Type', data.ContentType);
            if (data.ContentType.includes("application/json")) {
                res.json(JSON.parse(Buffer.from(base64String, 'base64').toString()));
            } else {

                const imageApiUrl = `${process.env.FACELIVE_BASE64_CREATION_URL}`;
            //debugger;
            let formData = new FormData();
            formData.append('base64string', base64String);
            formData.append('ttl', '30 mins');  // Assuming 'file' is the field name for the file
            formData.append('mimetype', 'image/jpg');
            const axiosInstance = axios.create();
            // upload image trigger
            axiosInstance
                .post(imageApiUrl,
                    formData,
                    {
                        headers: {
                            'Content-Type': 'multipart/form-data'
                        }
                    })
                .then((response) => {
                  console.log('response sinzy--------------------------'+response.data.file.directURL);
                  res.json(response.data.file.directURL);
                 
                })
                .catch((error) => {
                    console.log('***** ERROR in Face liveness *****')
                    console.log(error)
                    console.log('***************************');
                    throw error;
                });    

               
               
            }
        } catch (error) {
            console.log(error)
            next(error);
        }
    }
    async convertsinzylink(req, res, next) {
        try {
            console.log('convertsinzylink inside', req);
            //const { id } = req.params;
            const key = !req.params.file_path ? req.params.key : `${req.params.file_path}/${req.params.key}`;

            console.log('convertsinzylink key' + key);
            // Define the parameters for calling S3.getObject
            const params = {
                Bucket: process.env.S3_BUCKET,
                Key: key
            };

            // Use the AWS SDK to fetch the object from S3
            const data = await s3Client.send(new GetObjectCommand(params));

            // Convert the object data to a buffer
            // Read the object data into a buffer
            const objectData = await new Promise((resolve, reject) => {
                const chunks = [];
                data.Body.on('data', chunk => chunks.push(chunk));
                data.Body.on('end', () => resolve(Buffer.concat(chunks)));
                data.Body.on('error', reject);
            });

            // Convert the buffer to a base64 string
            const base64String = objectData.toString('base64');

            console.log('base64String---------'+base64String);
            // Return the base64 string and content type in the response
            res.set('Content-Type', data.ContentType);
            if (data.ContentType.includes("application/json")) {
                res.json(JSON.parse(Buffer.from(base64String, 'base64').toString()));
            } else {

                const imageApiUrl = `${process.env.FACELIVE_BASE64_CREATION_URL}`;
            //debugger;
            let formData = new FormData();
            formData.append('base64string', base64String);
            formData.append('ttl', '30 mins');  // Assuming 'file' is the field name for the file
            formData.append('mimetype', 'image/jpg');
            const axiosInstance = axios.create();
            // upload image trigger
            axiosInstance
                .post(imageApiUrl,
                    formData,
                    {
                        headers: {
                            'Content-Type': 'multipart/form-data'
                        }
                    })
                .then((response) => {
                  console.log('response sinzy--------------------------'+response.data.file.directURL);
                  res.json(response.data.file.directURL);
                 
                })
                .catch((error) => {
                    console.log('***** ERROR in Face liveness *****')
                    console.log(error)
                    console.log('***************************');
                    throw error;
                });    

               
               
            }
        } catch (error) {
            console.log(error)
            next(error);
        }
    }

    async bcpKeyCheck(req, res, next) {

        console.log("CALLED ME")
        const random_type = await prisma.thirdPartyApiCollection.findMany({
            where: {
                type: 'FaceLivesness',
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
                    type: 'FaceLivesness',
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

        res.json({
            selectedTypeId: selectedTypeId // need to change before deployment
        });
    }



}


const RouterInstance = new MainRouter(model);
const Router = RouterInstance.getRouter();
module.exports = Router;