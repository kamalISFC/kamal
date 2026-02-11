
const express   =   require ('express')
const router    =   express.Router()
const multer    =   require('multer'); // for handling multipart/form-data
const { S3Client, PutObjectCommand, GetObjectCommand } = require('@aws-sdk/client-s3');
const { v4: uuidv4 } = require('uuid');
const cloneDeep = require('lodash/cloneDeep');
const { encrypt, decrypt,eKycApplicantdata,eKycPersonaldata,eKycAddressdata } = require('./crypto_ext'); //EKYC Data Encryption
const fs = require('fs');
const { XMLParser } = require('fast-xml-parser');
const axios =   require ('axios');
const zlib = require('zlib');
const path = require('path');
const imoniter = require('../service/imoniter')

// Setting up AWS SDK with S3 v3
const s3Client = new S3Client({
    region: process.env.S3_REGION,
    credentials: {
        accessKeyId: process.env.S3_ACCESS_KEY_ID,
        secretAccessKey: process.env.S3_SECRET_ACCESS_KEY
    }
});

const storage   = multer.memoryStorage(); // Store the file in memory
const upload    = multer({ storage: storage });

// CRUD Router
const CRUDRouter = require('./CRUDRouter')

// Prisma
//const   { PrismaClient }    =   require('@prisma/client')
//const   prisma              =   new PrismaClient()
const {prisma,PrismaClient} = require('../prisma/prisma');
// const prisma = require('../prisma/prismaMiddleware')

// Model Setup
const model_test = prisma.EKYCRequestLog



async function check_null(field){
    if(field === null || field === undefined || field === "undefined" || field === "null" || field === "" )
        return false;
    return true;
}
const removeSpecialCharacters = (str) => {
    // Check for null or empty string
    if (str === undefined || str === null || str === '') {
        return '';
    }

    return str.replace(/[^a-zA-Z0-9, -]/g, '');
};


// A function that will loop into a json key value pair and sanitize all the values for special characters
function sanitize_json(json, regex_mapper) {
    for (let key in json) {
        if (json[key] instanceof Object && !(json[key] instanceof Array)) {
            // Assuming regex_mapper for nested objects follows the same structure
            sanitize_json(json[key], regex_mapper);
        } else {
            // Check if there's a specific regex for the current key
            if (regex_mapper.hasOwnProperty(key)) {
                // Apply the specific regex to this key's value
                json[key] = json[key].toString().replace(regex_mapper[key]["check"], regex_mapper[key]["default"]);
            } else {
                // Fallback behavior if no specific regex is found for the key
                // You might want to define a default regex or leave the value as is.
                // Here's an example of removing all non-alphanumeric characters as default.
                json[key] = json[key].toString().replace(/[^a-zA-Z0-9 ]/g, "");
            }
        }
    }
    return json;
}


class MainRouter extends CRUDRouter {
    constructor(model_test) {
        super(model_test);
    }

    setupRoutes() {
        super.setupRoutes();

        // Additional Routes
        this.router.post('/generate-otp/', this.generate_ekyc_otp.bind(this));
        this.router.post('/validate-otp/', this.validate_ekyc_otp.bind(this));
        this.router.post('/perform-ekyc-biometric/', this.perform_ekyc_biometric.bind(this));
        this.router.post('/add-face-auth/:applicant_id',this.addFaceAuth.bind(this))
        this.router.get('/get-face-auth/:mobile_number',this.faceAuthData.bind(this))
        this.router.post('/update-face-auth',this.updateFaceAuth.bind(this))
        this.router.get('/get-face-auth-status/:id',this.getFaceAuthStatus.bind(this))
        this.router.post('/test',this.testRoute.bind(this))


    }



    async faceAuthData (req,res,next) {

        const {mobile_number} = req?.params;    

        try{

            const faceAuthData = await prisma.FaceAuthentication.findFirst({
                where: {
                    mobile_number: mobile_number,
                    is_ekyc_done:null
                },
                orderBy: {
                    createdAt: 'desc' // Sort by createdAt in descending order to get the latest entry
                }
            });


            if(!faceAuthData){

                let error = new Error();

                error.message = "NO KYC DATA FOUND";

                error.status = 500;

                throw error;
            }



            const applicant_id = faceAuthData?.applicant_id;


            if(!applicant_id) throw new Error("APPLICANT ID NOT FOUND")

            const applicant = await prisma.ApplicantDetail.findFirst({
                where:{
                    id:Number(applicant_id)
                }
            });


            let send_body = {...faceAuthData};

            send_body.name = applicant?.first_name;

            send_body.date_of_birth = applicant?.date_of_birth;

            send_body.applicant_type = applicant?.applicant_type

            // name,dob


        if(!faceAuthData) throw new Error("Face Auth Data does not exist for this applicant");


        res.status(200).json({
            message:"Success",
            face_auth_data:send_body
        })

    }

    catch(error) {
        next(error)
    }

    }


    async updateFaceAuth(req, res, next) {
        try {
            const {applicant_id,pid_data} = req.body;


            if(!applicant_id) {
                next(err);
                return;
            }


            // temporary logging pid data for testing

            const timestamp = new Date().toISOString();
                  const logMessage = `[${timestamp}] PID-DATA = ${pid_data}`;
            
                // Append log message
                fs.appendFile(path.join(__dirname, 'FACE_AUTH_PID'), logMessage, (errorLog) => {
                    if (errorLog) console.error("Error writing to log file:", errorLog);
                });
            

            function generateFullName(firstname, middlename, lastname) {
                const fullName = middlename !== '' ? lastname !== '' ? `${firstname} ${middlename} ${lastname}` : `${firstname} ${middlename}` : (lastname !== '' ? `${firstname} ${lastname}` : `${firstname} ${firstname}`);
                return fullName;
            }
            // if(fail)
            //     throw new Error("Error validating EKYC BIO");


            const existingUser = await prisma.FaceAuthentication.findFirst({
                where:{
                    applicant_id:Number(applicant_id)
                },
                orderBy: {
                    createdAt: 'desc' // Sort by createdAt in descending order to get the latest entry
                }

            });

            const field_name = existingUser?.field_name;

            if(!field_name) {
                next(err);
                return;
            }

            req.body["ekyc_type"] = "BIOMETRIC";

            let address_detail, personal, document_1;
            
            // Applicant data
            let applicant = await prisma.ApplicantDetail.findUnique({
                where: {
                    id: Number(applicant_id)
                }
            });
            let aadharname=generateFullName(applicant.first_name,applicant.middle_name,applicant.last_name);
           
            // LOG Request
            let req_log  = await this.common_logger("prisma.EKYCRequestLog", req.url, req.method, req.body);


            let updated_params_applicant = {...applicant?.extra_params}


            // static fields here **

            const consent = "I hereby consent to provide my Aadhaar Number and One Time Pin (OTP) data for Aadhaar based authentication for the purpose of establishing my identity and providing demographic details for the loan application. I have no objection in authenticating myself and fully understand that information provided by me shall be used for authenticating my identity through Aadhaar Authentication System for the purpose stated above and no other purpose."

            const bio_type = "FMR";

            const fmr_type = "3";

            const uses_otp = "";


            // FOR REAL TIME DATA

            const face_auth_existing = await prisma.FaceAuthentication.findFirst({
                where:{
                    applicant_id:Number(applicant_id)   //*DOING HERE
                },
        
                orderBy: {
                    createdAt: 'desc' // Sort by createdAt in descending order to get the latest entry
                }
            })

            const adhaar_number = face_auth_existing?.adhaar_number;

            if(!adhaar_number) throw new Error("NO ADHAAR FOUND")

            // Call API   ** commented for testing
            let response = await this.perform_kyc_biometric_api(adhaar_number, consent, pid_data, bio_type, fmr_type, "false");


            //let bypass_response = require('../ekyc_bypass');

            //let response = JSON.parse(JSON.stringify(bypass_response));
            
            // Sanitize response
            const regex_mapper = {
                dob         :   {check: /[^0-9-\/\s]/g,           default: ""},     // dob allow number and - and / and space
                birthDate   :   {check: /[^0-9-\/\s]/g,           default: ""},     // dob allow number and - and / and space
                pincode     :   {check: /[^0-9]/g,                default: ""},     // Only allow numbers for pincode
                address     :   {check: /^[a-zA-Z0-9\\/-\s,.]+$/, default: ""},     // allow few special characters
                gender      :   {check: /^[a-zA-Z]+$/,            default: ""},     // only allow alphabets
                co          :   {check: /^[a-zA-Z0-9\\/-\s,.]+$/, default: ""},     // allow few special characters
                house       :   {check: /^[a-zA-Z0-9\\/-\s,.]+$/, default: ""},     // allow few special characters
                street      :   {check: /^[a-zA-Z0-9\\/-\s,.]+$/, default: ""},     // allow few special characters
                loc         :   {check: /^[a-zA-Z0-9\\/-\s,.]+$/, default: ""},     // allow few special characters
                vtc         :   {check: /^[a-zA-Z0-9\\/-\s,.]+$/, default: ""},     // allow few special characters
                dist        :   {check: /^[a-zA-Z0-9\\/-\s,.]+$/, default: ""},     // allow few special characters
                state       :   {check: /^[a-zA-Z0-9\\/-\s,.]+$/, default: ""},     // allow few special characters
                pc          :   {check: /^[a-zA-Z0-9\\/-\s,.]+$/, default: ""},     // allow few special characters
                country     :   {check: /^[a-zA-Z0-9\\/-\s,.]+$/, default: ""},     // allow few special characters
            };
            response.data = sanitize_json(response.data, regex_mapper);


            // LOG Response
            await this.common_logger("prisma.EKYCResponseLog", req.url, req.method, response, req_log.id);
            //console.log('pid_data before parsing----------------------------------------------------------'+pid_data)
            
            // Initialize the XML parser with attribute support
                const parser = new XMLParser({
                    ignoreAttributes: false, // This tells the parser to keep attributes
                    attributeNamePrefix: "", // No prefix for attributes (makes it easier to access)
                });
                let srnoValue="";
                let dcValue="";
                // Parse the XML string
                const parsedPidData = parser.parse(pid_data);
                
                // Log the entire parsed object to inspect the structure
               // console.log("Parsed Object Structure:", JSON.stringify(parsedPidData, null, 2));
                
                // Safely access and log the srno value
                try {
                    const params = parsedPidData?.PidData?.DeviceInfo?.additional_info?.Param;
                
                    // Ensure 'Param' is an array and find the one with name='srno'
                    const srnoParam = Array.isArray(params) ? params.find(param => param.name === "srno") : null;
                
                    // Extract the value if the srnoParam exists
                    srnoValue = srnoParam ? srnoParam.value : null;
                
                    console.log("SRNO Value:", srnoValue);

                      // Extract the dc value from DeviceInfo
                    const deviceInfo = parsedPidData?.PidData?.DeviceInfo;
                    dcValue = deviceInfo?.dc;
                    console.log("DC Value:", dcValue);

                } catch (error) {
                    console.error("Error accessing SRNO:", error.message);
                }
            
            // Check Response
            if (response.err) {
                // Update applicant data

                console.log("RESPONSE ERR",response.err)
                
                if(applicant.is_ekyc_verified!=true){
                    applicant = await prisma.ApplicantDetail.update({
                        where: {
                            id: Number(applicant_id)
                        },
                        data: {
                            is_ekyc_verified: false,
                            ekyc_data: null,
                            SerialNumber:srnoValue,
                            DeviceCode:dcValue
                        }
                    });
                    // Send failure sms
                    await this.send_ekyc_aadhar_sms(applicant, 1);


                    // update face auth table if error from API


                    const faceAuthApplicant = await prisma.FaceAuthentication.findFirst({
                        where:{
                            applicant_id:Number(applicant_id)   //*DOING HERE
                        },
                
                        orderBy: {
                            createdAt: 'desc' // Sort by createdAt in descending order to get the latest entry
                        }
                    })
                
                    const latest_id = faceAuthApplicant?.id;
                
                
                    if(latest_id) {
                
                        const updatedFaceAuth = await prisma.FaceAuthentication.update({
                            where:{
                                id:Number(latest_id)
                            },
                            data:{
                                is_ekyc_done:false,
                                response:response
                            }
                        })
                    }
                
    
                    res.status(400).json({ error: "Error validating EKYC OTP", details: response });
                }else{
                    res.json({"ekyc_response": response, "lead": await this.full_lead_data(applicant.lead_id)});
                }
               
            }else{
                console.log('inside else response '+JSON.stringify(response));
                let name            =   String(response?.poi?.name).split(' ');
                let first_name, middle_name, last_name = '';


                // if name is 2 words then first name and last name else first name, middle name and last name
                if(name.length==1){
                    first_name  = name[0];
                }
                if(name.length==2){
                    first_name  = name[0];
                    last_name   = name[1];
                }else{
                    first_name  = name[0];
                    middle_name = name[1];
                    last_name   = name[2];
                }

                console.log("NAME HERE",first_name)

                let id_number   =   response?.poi?.aadhaarNumber;
                // only show last 4 digit of id_number rest mask them with *
                id_number       =   id_number.replace(/.(?=.{4})/g, '*');

                let dob         =   response?.poi?.dob;
                dob             =   String(dob).split("-").reverse().join("-")
                if(dob.split("-").length < 3)
                    dob         =   ""
                if(dob.split("-")[0] == "01" && dob.split("-")[1] == "01")
                    dob         =   ""
                

                let gender;
                if (response.poi.gender === "M")
                    gender      =   "Male";
                else if (response.poi.gender === "F")
                    gender      =   "Female"
                else
                    gender      =   ""
                
                    //gender      =   "Transgender"
                
                /*let co          =   response.poa.co;
                let house       =   removeSpecialCharacters(response.poa.house);
                let street      =   removeSpecialCharacters(response.poa.street);
                let loc         =   removeSpecialCharacters(response.poa.loc);
                let vtc         =   removeSpecialCharacters(response.poa.vtc);
                let dist        =   response.poa.dist;
                let state       =   response.poa.state;
                let pc          =   response.poa.pc;
                let country     =   response.poa.country;*/
                // Changes after Business define logic for empty data in ekyc    
                let address_vtc_populate=false;
                if(response?.poa?.house===undefined||response?.poa?.street===undefined||response?.poa?.loc===undefined){
                    address_vtc_populate=true;
                }

                /*let co          =   response.poa.co;
                let house       =   (response?.poa?.house ? removeSpecialCharacters(response?.poa?.house) : removeSpecialCharacters(response?.poa?.vtc));
                let street      =   (response?.poa?.street ? removeSpecialCharacters(response?.poa?.street) : removeSpecialCharacters(response?.poa?.vtc)); //removeSpecialCharacters(response?.poa?.street);
                let loc         =   (response?.poa?.loc ? removeSpecialCharacters(response?.poa?.loc) : removeSpecialCharacters(response?.poa?.vtc)); //removeSpecialCharacters(response?.poa?.loc);
                //let vtc         =   removeSpecialCharacters(response?.poa?.vtc);
                let vtc         =   (response?.poa?.lm ? removeSpecialCharacters(response?.poa?.lm) : removeSpecialCharacters(response?.poa?.vtc));;//removeSpecialCharacters(response?.poa?.vtc);              
                let dist        =   response.poa.dist;
                let state       =   response.poa.state;
                let pc          =   response.poa.pc;
                let country     =   response.poa.country;*/
                //let lm          =   response.poa.lm;
                //chnages after getting "." in response
                let co          =   response.poa.co;
                let house       =   removeSpecialCharacters(response?.poa?.house);
                let street      =   removeSpecialCharacters(response?.poa?.street);
                let loc         =   removeSpecialCharacters(response?.poa?.loc);
                let lm         =    removeSpecialCharacters(response?.poa?.lm);
                let vtc         =   removeSpecialCharacters(response?.poa?.vtc);
                let dist        =   response?.poa?.dist;
                let state       =   response?.poa?.state;
                let pc          =   response?.poa?.pc;
                let country     =   response?.poa?.country;

                if(house==null || house=="" || house.length==0){
                    house=vtc;
                }
                
                if(street==null || street=="" || street.length==0){
                    street=vtc;
                }
                
                if(loc==null || loc=="" || loc.length==0){
                    loc=vtc;
                }
                
                if(lm==null || lm=="" || lm.length==0){
                    lm=vtc;
                }
                // File
                let file_base64 = response?.prn?.data;//response.respAsB64;

                // Upload the document to S3 and save the metadata to Prisma
                // I have implemented the code in a if else and not in a fuction because in future both cases can be handled differently
                if(field_name === 'id_type' && file_base64!=null ){

                    // Upload the document to S3 and save the metadata to Prisma
                                        // file,    document_type, applicant_id, document_name,                  geo_lat, geo_long
                    document_1 = await this.ekyc_document_api(file_base64, "EKYC", applicant_id, "EKYC", null, null);

                    let meta = applicant.document_meta;

                    // check if id_proof_photos key exists or not, if no then assign an empty array.
                    if(!meta.hasOwnProperty('id_proof_photos'))
                        meta['id_proof_photos'] = [];
                    
                    meta['id_proof_photos'].push(document_1);

                    //editing extra_params to set ekyuc_option

                    updated_params_applicant["is_ekyc_performed_id"] = true;

                    // update applicant with the new meta
                    applicant = await prisma.ApplicantDetail.update({
                        where: {
                            id: Number(applicant_id)
                        },
                        data: {
                            document_meta: meta,
                            extra_params:updated_params_applicant
                        }
                    });
                }else if(field_name === 'selected_address_proof' && file_base64!=null){
                    // Upload the document to S3 and save the metadata to Prisma
                    // file,    document_type, applicant_id, document_name,                  geo_lat, geo_long
                    document_1 = await this.ekyc_document_api(file_base64, "EKYC", applicant_id, "EKYC", null, null);

                    let meta = applicant.document_meta;

                    // check if id_proof_photos key exists or not, if no then assign an empty array.
                    if(!meta.hasOwnProperty('address_proof_photos'))
                        meta['address_proof_photos'] = [];
                    
                    meta['address_proof_photos'].push(document_1)

                    // updating params 

                    updated_params_applicant["is_ekyc_performed_address"] = true;


                    // update applicant with the new meta
                    applicant = await prisma.ApplicantDetail.update({
                        where: {
                            id: Number(applicant_id)
                        },
                        data: {
                            document_meta: meta,
                            extra_params:updated_params_applicant
                        }
                    });
                }
            

                // extra params need to be updated ** ---

                // Update applicant data

                //for KYC this data need to be encrypted
                
                first_name=encrypt(first_name);
                middle_name=middle_name === undefined?null:encrypt(middle_name);
                last_name=encrypt(last_name);
                dob=encrypt(String(dob));
                let keyData=response;
                keyData.poi.name=encrypt(keyData.poi.name);
                keyData.poi.dob=encrypt(keyData.poi.dob);
                keyData.poi.gender=encrypt(keyData.poi.gender);
                keyData.poa.co=encrypt(keyData.poa.co);
                keyData.poa.house=encrypt(keyData.poa.house);
                keyData.poa.street=encrypt(keyData.poa.street);
                keyData.poa.loc=encrypt(keyData.poa.loc);
                keyData.poa.vtc=encrypt(keyData.poa.vtc);
                keyData.poa.dist=encrypt(keyData.poa.dist);
                keyData.poa.subdist=encrypt(keyData.poa.subdist);
                keyData.poa.state=encrypt(keyData.poa.state);
                keyData.poa.pc=encrypt( keyData.poa.pc);
                keyData.poa.country=encrypt(keyData.poa.country);
                keyData.poa.lm=encrypt(keyData.poa.lm);

                keyData.regionalData.co=encrypt(keyData.regionalData.co);
                keyData.regionalData.house=encrypt(keyData.regionalData.house);
                keyData.regionalData.street=encrypt(keyData.regionalData.street);
                keyData.regionalData.loc=encrypt(keyData.regionalData.loc);
                    keyData.regionalData.vtc=encrypt(keyData.regionalData.vtc);
                    keyData.regionalData.dist=encrypt(keyData.regionalData.dist);
                    //keyData.regionalData.subdist=encrypt(keyData.regionalData.subdist);
                    keyData.regionalData.name=encrypt(keyData.regionalData.name);
                    keyData.regionalData.state=encrypt(keyData.regionalData.state);
                    keyData.regionalData.pc=encrypt( keyData.regionalData.pc);
                    keyData.regionalData.country=encrypt(keyData.regionalData.country);
               console.log('applicant updated');
                applicant = await prisma.ApplicantDetail.update({
                    where: {
                        id: Number(applicant_id)
                    },
                    data: {
                        first_name          :   first_name,
                        middle_name         :   middle_name,
                        last_name           :   last_name,
                        date_of_birth       :   dob,
                        is_ekyc_verified    :   true,
                        ekyc_data           :   keyData,
                        ekyc_field_name     :   field_name,  
                        SerialNumber        :   srnoValue, 
                        DeviceCode          :   dcValue,
                       // UIDtokens           :   String(response.uidToken)         //chnages for aadhar KYC             
                    },
                   
                });

                // Get Address Detail if it does not exists then create it
                address_detail = await prisma.AddressDetail.findUnique({
                    where: {
                        applicant_id: Number(applicant_id)
                    }
                })
                if (address_detail == null){
                    address_detail = await prisma.AddressDetail.create({
                        data: {
                            applicant_id: Number(applicant_id),   
                        }
                    });
                }
                
                 // This Data also need to be encrypted
                 house=encrypt(house);
                 street=encrypt(street);
                 loc=encrypt(loc);
                 vtc=encrypt(vtc);
                 pc=encrypt(pc);
                 dist=encrypt(dist);
                 state=encrypt(state);
                 //lm=encrypt(lm);
                 console.log('address updated');
                 address_detail = await prisma.AddressDetail.update({
                    where: {
                        id: Number(address_detail.id)
                    },
                    data: {
                        current_flat_no_building_name   :   house,     
                        current_street_area_locality    :   street,     
                        current_town                    :   loc,     
                        current_landmark                :   vtc,     
                        current_pincode                 :   pc,     
                        current_city                    :   dist,     
                        current_state                   :   state,  
                        is_vtc_populate                 :   address_vtc_populate     
                    }
                });
                

                let dbpersonal = await prisma.PersonalDetail.findUnique({
                    where: {
                        applicant_id: Number(applicant_id)
                    }
                });
                
                let name_as_per_aadhar=encrypt(aadharname);  // pass old name for BRE
                
                gender=encrypt(gender);
           
                let data;
                if (field_name == "id_type"){

                    console.log("EXECUTED")
                    data = {
                        first_name      :   first_name,
                        middle_name     :   middle_name,
                        last_name       :   last_name,
                        date_of_birth   :   dob,
                        gender          :   gender,
                        id_number       :   id_number,
                        //name_as_per_aadhar : String(response.poi.name) //chnages for aadhar KYC
                        eKYC_number_of_attempts: dbpersonal?.eKYC_number_of_attempts + 1 || 1, //chnages for aadhar KYC
                        eKYC_last_attempt_datetime : new Date(),
                        name_as_per_aadhar : name_as_per_aadhar, //chnages for aadhar KYC
                       // UIDtokens           :   String(response.uidToken) 
                    }
                }else{
                    data = {
                        first_name              :   first_name,
                        middle_name             :   middle_name,
                        last_name               :   last_name,
                        date_of_birth           :   dob,
                        gender                  :   gender,
                        address_proof_number    :   id_number,
                        //name_as_per_aadhar : String(response.poi.name) //chnages for aadhar KYC
                        eKYC_number_of_attempts: dbpersonal?.eKYC_number_of_attempts + 1 || 1, //chnages for aadhar KYC
                        eKYC_last_attempt_datetime : new Date(),
                        name_as_per_aadhar : name_as_per_aadhar, //chnages for aadhar KYC
                        //UIDtokens           :   String(response.uidToken) 
                    }
                }

                console.log('personal updated');
                personal = await prisma.PersonalDetail.update({
                    where: {
                        applicant_id: Number(applicant_id)
                    },
                    data: data                     
                });


                // Send success sms
                await this.send_ekyc_aadhar_sms(applicant, 2);

                await this.update_extra_params("PersonalDetail", applicant_id, field_name);
                await this.update_extra_params("ApplicantDetail", applicant_id, field_name);
                await this.update_extra_params("AddressDetail", applicant_id, field_name);
                


                 const latestEntry = await prisma.FaceAuthentication.findFirst({
        where:{
            applicant_id:Number(applicant_id)   //*DOING HERE
        },

        orderBy: {
            createdAt: 'desc' // Sort by createdAt in descending order to get the latest entry
        }
    })

    const latest_id = latestEntry?.id;


    if(latest_id) {

        const updatedFaceAuth = await prisma.FaceAuthentication.update({
            where:{
                id:Number(latest_id)
            },
            data:{
                is_ekyc_done:true,
                response:response
            }
        })
    }

            }

            console.log('extra param updated');
            // Update extra params
            
        
            console.log('ekyc response');
            res.json({"message": 'success'});

        } catch (error) {
            if(error.message==="Cannot read properties of undefined (reading 'replace')"){
                error.message='EKYC Validation failed!'
            }
            console.log('ekyc response'+error);

            // update failed for FAUTH in Face Authentication table to know if its failed


            try{

            const latestEntry = await prisma.FaceAuthentication.findFirst({
                where:{
                    applicant_id:Number(applicant_id)   //*DOING HERE
                },
        
                orderBy: {
                    createdAt: 'desc' // Sort by createdAt in descending order to get the latest entry
                }
            })
        
            const latest_id = latestEntry?.id;
        
        
            if(latest_id) {
        
                const updatedFaceAuth = await prisma.FaceAuthentication.update({
                    where:{
                        id:Number(latest_id)
                    },
                    data:{
                        is_ekyc_done:false,
                    }
                })
            }

        }
        catch(err) {
            console.log("ERROR UPDATING")
        }
            next(error);
        }
    

    }




    async getFaceAuthStatus(req,res,next) {   //** check */

        try{
        const{id} = req?.params;


        // check if ekyc_verified is set to true which identifies that the ekyc is success from face auth

        const face_auth_data = await prisma.FaceAuthentication.findFirst({
            where: {
                applicant_id: Number(id),
                is_ekyc_done: { not: null }  // Ensures the value is not null
            },
            orderBy: {
                createdAt: 'desc'  // Orders by latest created entry
            }
        });

        // double checking if object exists
        if(face_auth_data) {

            if(face_auth_data?.is_ekyc_done == true) {

                // get the latest applicant table and send it to the client **


                try {

                const applicant_details = await prisma.ApplicantDetail.findFirst({
                    where:{
                        id:Number(id)
                    }
                })

                console.log("ID FETCH",applicant_details);


            res.json({"ekyc_status": 'success', "lead": await this.full_lead_data(applicant_details.lead_id)});
            

        }

        catch(err) {
            throw err
        }

    }

            else {
                res.status(500).json({
                    "ekyc_status":"failed"
                  })
            }
        }

        else {
            res.status(500).json({
              "ekyc_status":"pending"
            })
        }

    }catch(err) {

        // if the object does not exist ** if ekyc not true send error to frontend

        next(err)
    }


    }


   

    async addFaceAuth (req,res,next) {

        const {applicant_id} = req?.params;

        const body = req.body;

        const{mobile_number} = req.body;

        try{

        if(!applicant_id) throw new Error("Missing value applicant id");

        if(!mobile_number)  throw new Error("Missing Mobile Number");

        if(!body?.adhaar_number) throw new Error("MISSING ADHAAR NUMBER")


        const addData = await prisma.FaceAuthentication.create({
           data:{...body,applicant_id:Number(applicant_id)}
        })

        res.status(200).json({
            message:"Successfully created",
            face_auth_added:addData
        })

    }

    catch(error) {
        next(error)
    }

    }

    async send_ekyc_aadhar_sms(applicant, state) {
        let template_id;
        let message;
        let mobile_number = applicant.mobile_number;
        
        switch (state){

            // EKYC Failed
            case 1:
                template_id = "1007171100652022172"
                message = `We regret to inform you that your Aadhaar eKYC verification was unsuccessful for your Loan Application Process. Please double-check the information provided and try again. In case you have not initiated the Loan Application please call at 123`;
                message = encodeURIComponent(message).replace(/%2C/g, ',').replace(/%2F/g, '/').replace(/%3A/g, ':')
                break; 

            // Ekyc Success
            case 2:
                template_id = "1007171100649183343"
                message = `Congratulations! Your Aadhaar eKYC verification was successful for your Loan Application Process. Thank you for your cooperation. In case you have not initiated the Loan Application please call at 1800-572-8888\nThank you\nIndia Shelter Finance Corporation`
                message = encodeURIComponent(message).replace(/%2C/g, ',').replace(/%2F/g, '/').replace(/%3A/g, ':')
                break; 
            
        }

        console.log("CALLEDD")
        let response = await this.sendSMSMaster(mobile_number, message, process.env.SMS_DltEntityId, template_id, process.env.SMS_SmsType);
        console.log('EKYC SMS Response');
        console.log(response.data);

        return response;
    }

    async full_lead_data(lead_id){
    
        try {
            
            // Fetch the main Lead data
            const leadData = await prisma.Lead.findUnique({
                where: { 
                    id      :   Number(lead_id), 
                }
            });
    
            if (!leadData) {
                return res.status(404).json({ error: 'Lead not found' });
            }
    
            // Fetch directly dependent tables on Lead
            const propertyDetails = await prisma.PropertyDetail.findMany({
                where: { lead_id: Number(lead_id) }
            });
    
            const referenceDetails = await prisma.ReferenceDetails.findMany({
                where: { lead_id: Number(lead_id) }
            });
            
            const LTDetails = await prisma.LTCharges.findMany({
                where: { lead_id: Number(lead_id) }
            });
            
    
            // Fetch ApplicantDetail data using lead_id
            const applicantDetailsRaw = await prisma.ApplicantDetail.findMany({
                where: { 
                    lead_id: Number(lead_id),
                    is_deleted: false
                },
                orderBy: {
                    id: 'asc'
                }
            });
    
            let applicants = [];
    
            for (let applicant of applicantDetailsRaw) {
                let personalDetail = await prisma.PersonalDetail.findMany({
                    where: { applicant_id: applicant.id }
                });
    
                let addressDetail = await prisma.AddressDetail.findMany({
                    where: { applicant_id: applicant.id }
                });


                //additional check if adhaar is already updated as pan number in work income detail

                const check_pan = await this.pan_check(applicant.id);

                let workIncomeDetail = await prisma.WorkIncomeDetail.findMany({
                    where: { applicant_id: applicant.id }
                });
                
                console.log(" I AM WORK INCOME",workIncomeDetail)
    
                let bankingDetails = await prisma.BankingDetails.findMany({
                    where: { 
                        applicant_id: applicant.id ,
                        
                    }
                });
                if(applicant.ekyc_data!=null && applicant.ekyc_data.err==false && applicant?.is_ekyc_verified){

                applicant= eKycApplicantdata(applicant);
                personalDetail[0]= eKycPersonaldata(personalDetail[0]);
                addressDetail[0]= eKycAddressdata(addressDetail[0]);
                }

		if(addressDetail?.[0]?.current_flat_no_building_name && addressDetail?.[0]?.current_flat_no_building_name?.length > 35){
                    addressDetail[0].current_flat_no_building_name = addressDetail?.[0]?.current_flat_no_building_name?.slice(0,35)
                }

                console.log("PERSONAL",personalDetail[0])
                applicants.push({
                    applicant_details: applicant,
                    personal_details: personalDetail[0],
                    address_detail: addressDetail[0],
                    work_income_detail: workIncomeDetail[0],
                    banking_details: bankingDetails
                });
            }

            console.log("APPLICANTS AFTER",applicants)
    
            // Construct the response
            const responseData = {
                lead: leadData,
                lt_charges: LTDetails,
                property_details: propertyDetails[0],
                reference_details: referenceDetails[0],
                applicants: applicants
            };
    
            return (responseData);
        } catch (error) {
            return (error);
        }   
    }


    async pan_check(applicant_id) {

        let pan_regex = /^[A-Z]{5}[0-9]{4}[A-Z]$/
       
        let valid_pan;

        let pan_required;

        let data = {}

        try{
        const work_income = await prisma.WorkIncomeDetail.findMany({
            where: { applicant_id: applicant_id }
        });

        const work_income_table =  work_income?.[0];

        if(work_income_table?.extra_params?.required_fields_status?.hasOwnProperty("pan_number")) {pan_required = true}

        if(work_income_table?.pan_number?.length) {
            valid_pan = pan_regex.test(work_income_table.pan_number);

            if(valid_pan == false) {

                console.log(" I AM EXECUTED")

                data.pan_number = '';

                let extra_params = work_income_table?.extra_params;

                if(pan_required == true){
                    extra_params.required_fields_status.pan_number = false;

                    data.extra_params = extra_params;
                }

                await prisma.WorkIncomeDetail.updateMany({
                    where:{
                        applicant_id:applicant_id
                    },
                    data:data
                })
            }
        }

    }

    catch(err){
        console.log("I AM THE ERROR",err)
    }

    }

    async update_extra_params(model, applicant_id, field_type='id_type'){
        let _model = model;
        let _local = null;
        let extra_params = null;

        switch (_model){
            case ('ApplicantDetail'):
                _local = await prisma.ApplicantDetail.findUnique({
                    where: {
                        id: Number(applicant_id)
                    },
                });
                extra_params = _local.extra_params ||  {};
                

                extra_params['required_fields_status']['first_name']    = await check_null(_local.first_name);
                extra_params['required_fields_status']['date_of_birth'] = await check_null(_local.date_of_birth);
                

                if(field_type === 'id_type')
                    extra_params['upload_required_fields_status']["id_proof"]    =  true
                else
                    extra_params['upload_required_fields_status']['address_proof']    =  true
                let a = await prisma.ApplicantDetail.update({
                    where: {
                        id: Number(applicant_id)
                    },
                    data: {
                        extra_params: extra_params
                    }
                });
                return a;

            case ('PersonalDetail'):
                _local = await prisma.PersonalDetail.findUnique({
                    where: {
                        applicant_id: Number(applicant_id)
                    },
                });
                extra_params = _local.extra_params || {};

                extra_params['required_fields_status']['first_name']    = await check_null(_local.first_name);
                extra_params['required_fields_status']['date_of_birth'] = await check_null(_local.date_of_birth);
                // extra_params['required_fields_status']['father_name']   = await check_null(_local.father_name);
                extra_params['required_fields_status']['gender']        = await check_null(_local.gender);

                if(field_type === 'id_type')
                    extra_params.required_fields_status['id_number']        =   true
                else
                    extra_params.required_fields_status['address_proof_number']   =   true
                    
                let _a = await prisma.PersonalDetail.update({
                    where: {
                        applicant_id: Number(applicant_id)
                    },
                    data: {
                        extra_params: extra_params
                    }
                });
                return _a;

            case ('AddressDetail'):
                _local  =   await prisma.AddressDetail.findUnique({
                    where: {
                        applicant_id: Number(applicant_id)
                    },
                });
                extra_params = _local.extra_params || {};

                extra_params['required_fields_status']['current_flat_no_building_name'] = await check_null(_local.current_flat_no_building_name);
                extra_params['required_fields_status']['current_street_area_locality']  = await check_null(_local.current_street_area_locality);
                extra_params['required_fields_status']['current_town']                  = await check_null(_local.current_town);
                extra_params['required_fields_status']['current_landmark']              = await check_null(_local.current_landmark);
                extra_params['required_fields_status']['current_pincode']               = await check_null(_local.current_pincode);

                let _b = await prisma.AddressDetail.update({
                    where: {
                        applicant_id: Number(applicant_id)
                    },
                    data: {
                        extra_params: extra_params
                    }
                });
                return _b;

            case ('WorkIncomeDetail'):
                let b = await prisma.WorkIncomeDetail.findFirst({
                    where: {
                        applicant_id: Number(applicant_id)
                    },
                });
                extra_params = b.extra_params || {};

                extra_params['required_fields_status']['pan_number'] = await check_null(b.pan_number);
                
                b = await await prisma.WorkIncomeDetail.update({
                    where: {
                        id: Number(b.id)
                    },
                    data: {
                        extra_params: extra_params
                    }
                });
                return b;
        }
    }

    // Common Logger
    async common_logger(model, url, method, body, request_log = null, store_aadhar=false)   {
        try {

            // if body object has aadhar_number, pid_data and uses_otp then remove them from the body
            if(store_aadhar){
                if(body.hasOwnProperty('aadhaar_number'))
                    body['aadhaar_number']  = body['aadhaar_number'] ;
            }else{
                if(body.hasOwnProperty('aadhaar_number'))
                    body['aadhaar_number']  = "";
            }
            if(body.hasOwnProperty('pid_data'))
                body['pid_data']        = "";
            if(body.hasOwnProperty('uses_otp'))
                body['uses_otp']        = "";
            if(body.hasOwnProperty('otp_value'))
                body['otp_value']  = "";
            const compressed = zlib.gzipSync(JSON.stringify(body));
            const data = {
                timestamp       : new Date(),
                endpoint        : url,
                method          : method,
                dump            : compressed,
            }

            if(request_log!=null && request_log.applicant_id)
                body['applicant_id']  = applicant_id;
            
            let eBody={ebody:body};
            console.log('eBody--------------------------------'+eBody);
            switch (model){
                case "prisma.EKYCRequestLog":
                      imoniter.insertdataimoniter('EKYCRequestLog', data)

                    return await prisma.EKYCRequestLog.create({ data: data });
                case "prisma.EKYCResponseLog":
                    await prisma.EKYCResponseLog.create({ data: {
                            timestamp       : new Date(),
                            endpoint        : url,
                            method          : method,
                            dump            : compressed,
                            requestLogId    : Number(request_log),
                        } 
                    });
                      imoniter.insertdataimoniter('EKYCResponseLog', data)
                    break;
            }
            // await model_test.create({ data: data });

        } catch (error) {
            console.log("Error in Common Logger", error);
        }
    }

    // Upload Document for EKYC
    async ekyc_document_api(file_base64, document_type, applicant_id, document_name, geo_lat, geo_long) {
        // Convert the base64 string to file buffer

        try {
        const file_buffer = Buffer.from(file_base64, 'base64');
    
        let unique_file_name = `${uuidv4()}-ekyc-doc.pdf`;

        let response_buffer;

        // mask the adhaar before uploading to s3 && upload document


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

            let imageUrl = await this.secure_upload_api({ file: file_buffer, ttl: "30 mins",verify:true }); // 'https://i.pinimg.com/564x/ac/3b/19/ac3b195812909b9747bc43a95360a20c.jpg'//await this.upload_image_to_server(file);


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

             response_buffer = await axios.get(maskResponse?.data?.result?.maskedFileUrl, { responseType: 'arraybuffer' });
            const fetched_buffer = Buffer.from(response.data);

            // response_buffer = {data:fetched_buffer}
        }

        else {

            console.log("0 is executed")


            let tokenResponse = await this.aadhar_token_api();
            let token = tokenResponse.data.id;
            let user_id = tokenResponse.data.userId;
            console.log('token' + token);
            // Implement secure upload
            let imageUrl = await this.secure_upload_api({ file: file_buffer, ttl: "30 mins",verify:true }); // 'https://i.pinimg.com/564x/ac/3b/19/ac3b195812909b9747bc43a95360a20c.jpg'//await this.upload_image_to_server(file);
            console.log("I AM THE IMAGE PUBLIC",imageUrl);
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
            console.log("this is masked url",maskedImageData);


            // reconvert the masked to public for testing

        let refetch_masked = await this.secure_upload_api({ file: maskedImageData, ttl: "30 mins",verify:true });

        console.log("TESTING PUBLIC",refetch_masked)

        console.log("type executed",selectedTypeId)

        response_buffer = await axios.get(refetch_masked.data.file.directURL, { responseType: 'arraybuffer' });


        console.log(response_buffer?.data)
        }


    
        // let params = {
        //     Bucket: process.env.S3_BUCKET,
        //     Key: unique_file_name,
        //     Body: file_buffer, // Use the buffer directly
        //     ContentType: 'application/pdf', // Explicitly set the content type
        // };

        const params = {
            Bucket: process.env.S3_BUCKET,
            Key: `${process.env.AWS_UPLOAD_FOLER}/${unique_file_name}`, // You might want to distinguish masked files with a prefix
            Body: response_buffer.data,
            ContentType: 'application/pdf' // Or the correct MIME type of your image
        };
        // Upload file to S3
        
            await s3Client.send(new PutObjectCommand(params));
    
            // Construct the URL for the uploaded object
            const s3Url = `https://${process.env.S3_BUCKET}.s3.${process.env.S3_REGION}.amazonaws.com/${process.env.AWS_UPLOAD_FOLER}/${unique_file_name}`;

            const fetchUrl = `${process.env.PRODUCTION_URL}api/doc/get/${process.env.AWS_UPLOAD_FOLER}/${unique_file_name}`;


            console.log(" I AM THE FETCH ",fetchUrl)
    
            // Save file metadata and other data to Prisma
            const document = await prisma.uploadDocument.create({
                data: {
                    applicant_id: applicant_id ? parseInt(applicant_id, 10) : null,
                    document_type: document_type,
                    document_name: document_name, // Assuming document_name is passed correctly
                    document_url: s3Url,
                    document_fetch_url: fetchUrl,
                    geo_lat: geo_lat,
                    geo_long: geo_long,
                    document_meta: {
                        // Assuming you might pass these as parameters or have defaults
                        originalname: document_name, // Example adjustment
                        encoding: "base64", // Since it's coming from a base64 string
                        mimetype: 'application/pdf',//"application/pdf",
                        size: file_buffer.length // The size of the buffer
                    }
                }
            });
    
            return document;
        } catch (error) {
            console.error("Error uploading document or saving metadata:", error);
            throw error; // Rethrow or handle as needed
        }
    }
    
    // Generate OTP
    async generate_ekyc_otp(req, res, next) {
        try {
            const {aadhaar_number, consent, send_sms, send_email, applicant_id, fail} = req.body;
            req.applicant_id = applicant_id;
            
            if(fail)
                res.status(400).json({ error: "Error validating EKYC OTP", details: 'fail=true' });
            req.body["generate_ekyc_otp_request"] = true;
            // LOG Request
            let req_log  = await this.common_logger("prisma.EKYCRequestLog", req.url, req.method, req.body);
            // Call API  ** COMMENTED FOR TESTING
            let response = await this.generate_ekyc_otp_api(aadhaar_number, consent, send_sms, send_email);
            // BYPASS RESPONSE
            // let response = {"ts": "2024-11-12T17:05:06.735+05:30", "err": false, "OtpTxnId": "OTP:0004240000:20241112170505994:8149477", "maskedMobile": "*******2323", "otpRespAsB64": "PD94bWwgdmVyc2lvbj0iMS4wIiBlbmNvZGluZz0idXRmLTgiPz4NCjxPdHBSZXMgdHhuPSJPVFA6MDAwNDI0MDAwMDoyMDI0MTExMjE3MDUwNTk5NDo4MTQ5NDc3IiBjb2RlPSJjNjM1YTJjNzJjMmI0ZDU0YjVjZTkxYWYzNjA2ZjRlOCIgdHM9IjIwMjQtMTEtMTJUMTc6MDU6MDYuNzM1KzA1OjMwIiByZXQ9InkiIGluZm89IjAxe0EsMjAyNC0xMS0xMlQxNzowNTowNSwyLjUsMTFlZjVjODM2Nzc5ZGFmM2VhMjUxMTYxMzYzZDU5YjQwMGJkOWNhNTEzNzY2OTU2MTRmMTFiYzY3MmViMjE2OSxiYjcwZWI1MmQzNDA2YmE5MmU0ODFlNjFlZjIwZGI3NWU5OGVjNGViNDNlZGVkMDQwZGZmOTZhMWFmZmNlYjI2LGJiNzBlYjUyZDM0MDZiYTkyZTQ4MWU2MWVmMjBkYjc1ZTk4ZWM0ZWI0M2VkZWQwNDBkZmY5NmExYWZmY2ViMjYsKioqKioqKjIzMjMsTkF9IiAvPg=="}
            
            // LOG Response
            await this.common_logger("prisma.EKYCResponseLog", req.url, req.method, response, req_log.id);
            // Check Response
            if (response.err) res.status(400).json({ error: "Error generating EKYC OTP", details: response });
            
            const personal_data = await prisma.PersonalDetail.findFirst({
                where:{
                    applicant_id:Number(applicant_id)
                },
                select:{
                    id:true,
                    extra_params:true
                }
            });
 
            let param_copy = structuredClone(personal_data.extra_params);
 
            param_copy.ekyc_txn = {};
 
            param_copy.ekyc_txn.req_id = response["OtpTxnId"];
 
 
            await prisma.PersonalDetail.update({
                where:{
                    id:Number(personal_data.id)
                },
                data:{
                    extra_params:param_copy
                }
            })
            res.json(response);
        } catch (error) {
            next(error);
            console.log(error)
        }
    }


        // Validate OTP
      async validate_ekyc_otp(req, res, next) {
        try {
        const {aadhaar_number, consent, otp_txn_id, otp_value, applicant_id, field_name, fail, language} = req.body;
        
        function generateFullName(firstname, middlename, lastname) {
        const fullName = middlename !== '' ? lastname !== '' ? `${firstname} ${middlename} ${lastname}` : `${firstname} ${middlename}` : (lastname !== '' ? `${firstname} ${lastname}` : `${firstname} ${firstname}`);
        return fullName;
        }
        
        if(fail)
        throw new Error("Error validating EKYC OTP");
        
        req.body["ekyc_type"] = "OTP";
        
        let address_detail, personal, document_1;
        
        // Applicant data
        let applicant = await prisma.ApplicantDetail.findUnique({
        where: {
        id: Number(applicant_id)
        }
        });
        let aadharname=generateFullName(applicant.first_name,applicant.middle_name,applicant.last_name);
        // LOG Request
        let req_log = await this.common_logger("prisma.EKYCRequestLog", req.url, req.method, req.body);
        console.log(req_log);
        
        // Call API ** COMMENTED FOR TESTING
        let response = await this.validate_ekyc_otp_api(aadhaar_number, consent, otp_txn_id, otp_value,req_log.id);
        
        // LOG Response
        await this.common_logger("prisma.EKYCResponseLog", req.url, req.method, response, req_log.id);

        
        
        //BYPASS Response
        
        // const bypass_response = require('../ekyc_bypass')
        
        // let response = bypass_response; //TEMP COMMENT // 
        
        
        
        // additional check for ekyc data exists or not
        
        if(!response || response == undefined) {
        
        res.status(500).json({
        message:'EKYC Validation failed!'
        })
        
        return;
        }
        
        
        // Sanitize response
        const regex_mapper = {
        dob : {check: /[^0-9-\/\s]/g, default: ""}, // dob allow number and - and / and space
        birthDate : {check: /[^0-9-\/\s]/g, default: ""}, // dob allow number and - and / and space
        pincode : {check: /[^0-9]/g, default: ""}, // Only allow numbers for pincode
        address : {check: /^[a-zA-Z0-9\\/-\s,.]+$/, default: ""}, // allow few special characters
        gender : {check: /^[a-zA-Z]+$/, default: ""}, // only allow alphabets
        co : {check: /^[a-zA-Z0-9\\/-\s,.]+$/, default: ""}, // allow few special characters
        house : {check: /^[a-zA-Z0-9\\/-\s,.]+$/, default: ""}, // allow few special characters
        street : {check: /^[a-zA-Z0-9\\/-\s,.]+$/, default: ""}, // allow few special characters
        loc : {check: /^[a-zA-Z0-9\\/-\s,.]+$/, default: ""}, // allow few special characters
        vtc : {check: /^[a-zA-Z0-9\\/-\s,.]+$/, default: ""}, // allow few special characters
        dist : {check: /^[a-zA-Z0-9\\/-\s,.]+$/, default: ""}, // allow few special characters
        state : {check: /^[a-zA-Z0-9\\/-\s,.]+$/, default: ""}, // allow few special characters
        pc : {check: /^[a-zA-Z0-9\\/-\s,.]+$/, default: ""}, // allow few special characters
        country : {check: /^[a-zA-Z0-9\\/-\s,.]+$/, default: ""}, // allow few special characters
        };
        
        response.data = sanitize_json(response?.data, regex_mapper);
        
        
        
        
        // LOG Response
        // await this.common_logger("prisma.EKYCResponseLog", req.url, req.method, response, req_log.id);
        
        // Check Response
        if (response?.err) {
        // Update applicant data
        if(applicant.is_ekyc_verified!=true){
        applicant = await prisma.ApplicantDetail.update({
        where: {
        id: Number(applicant_id)
        },
        data: {
        is_ekyc_verified: false,
        ekyc_data: null,
        }
        }); 
        // Send failure sms
        await this.send_ekyc_aadhar_sms(applicant, 1); 
        res.status(400).json({ error: "Error validating EKYC OTP", details: response }); 
        }else{
        res.json({"ekyc_response": response, "lead": await this.full_lead_data(applicant.lead_id)});
        } 
        
        }else{
        
        let name = String(response?.poi?.name).split(' ');
        let first_name, middle_name, last_name = '';
        
        
        // if name is 2 words then first name and last name else first name, middle name and last name
        if(name.length==1){
        first_name = name[0];
        }
        if(name.length==2){
        first_name = name[0];
        last_name = name[1];
        }else{
        first_name = name[0];
        middle_name = name[1];
        last_name = name[2];
        }
        
        let id_number = response.poi.aadhaarNumber;
        // only show last 4 digit of id_number rest mask them with *
        id_number = id_number.replace(/.(?=.{4})/g, '*');
        
        let dob = response.poi.dob;
        dob = String(dob).split("-").reverse().join("-")
        if(dob.split("-").length < 3)
        dob = ""
        if(dob.split("-")[0] == "01" && dob.split("-")[1] == "01")
        dob = ""
        
        
        let gender;
        if (response.poi.gender === "M" || response.poi.gender === "Male" ||response.poi.gender === "m" || response.poi.gender === "male" )
        gender = "Male";
        else if (response.poi.gender === "F" || response.poi.gender === "Female" || response.poi.gender === "f" || response.poi.gender === "female")
        gender = "Female"
        else
        gender = ""
        
        // gender = "Transgender"
        
        // Changes after Business define logic for empty data in ekyc 
        let address_vtc_populate=false;
        if(response?.poa?.house===undefined||response?.poa?.street===undefined||response?.poa?.loc===undefined){
        address_vtc_populate=true;
        }
        
        
        /*let co = response.poa.co;
        let house = (response?.poa?.house ? removeSpecialCharacters(response?.poa?.house) : removeSpecialCharacters(response?.poa?.vtc));
        let street = (response?.poa?.street ? removeSpecialCharacters(response?.poa?.street) : removeSpecialCharacters(response?.poa?.vtc)); //removeSpecialCharacters(response?.poa?.street);
        let loc = (response?.poa?.loc ? removeSpecialCharacters(response?.poa?.loc) : removeSpecialCharacters(response?.poa?.vtc)); //removeSpecialCharacters(response?.poa?.loc);
        let vtc = (response?.poa?.lm ? removeSpecialCharacters(response?.poa?.lm) : removeSpecialCharacters(response?.poa?.vtc));;//removeSpecialCharacters(response?.poa?.vtc);
        let dist = response?.poa?.dist;
        let state = response?.poa?.state;
        let pc = response?.poa?.pc;
        let country = response?.poa?.country;*/
        
        let co = response.poa.co;
        let house = removeSpecialCharacters(response?.poa?.house);
        let street = removeSpecialCharacters(response?.poa?.street);
        let loc = removeSpecialCharacters(response?.poa?.loc);
        let lm = removeSpecialCharacters(response?.poa?.lm);
        let vtc = removeSpecialCharacters(response?.poa?.vtc);
        let dist = response?.poa?.dist;
        let state = response?.poa?.state;
        let pc = response?.poa?.pc;
        let country = response?.poa?.country;
        
        if(house==null || house=="" || house.length==0){
        house=vtc;
        }
        
        if(street==null || street=="" || street.length==0){
        street=vtc;
        }
        
        if(loc==null || loc=="" || loc.length==0){
        loc=vtc;
        }
        
        if(lm==null || lm=="" || lm.length==0){
        lm=vtc;
        }
        // File
        let file_base64 = response.prn.data;// response.respAsB64;
        
        // Upload the document to S3 and save the metadata to Prisma
        // I have implemented the code in a if else and not in a fuction because in future both cases can be handled differently
        if(field_name === 'id_type' ){
        
        // Upload the document to S3 and save the metadata to Prisma
        // file, document_type, applicant_id, document_name, geo_lat, geo_long
        document_1 = await this.ekyc_document_api(file_base64, "EKYC", applicant_id, "EKYC", null, null);
        
        let meta = applicant.document_meta;
        
        // check if id_proof_photos key exists or not, if no then assign an empty array.
        if(!meta.hasOwnProperty('id_proof_photos'))
        meta['id_proof_photos'] = [];
        
        meta['id_proof_photos'].push(document_1)
        
        // update applicant with the new meta
        applicant = await prisma.ApplicantDetail.update({
        where: {
        id: Number(applicant_id)
        },
        data: {
        document_meta: meta
        }
        });
        }else if(field_name === 'selected_address_proof'){
        // Upload the document to S3 and save the metadata to Prisma
        // file, document_type, applicant_id, document_name, geo_lat, geo_long
        
        
        
        document_1 = await this.ekyc_document_api(file_base64, "EKYC", applicant_id, "EKYC", null, null);
        
        let meta = applicant.document_meta;
        
        // check if id_proof_photos key exists or not, if no then assign an empty array.
        if(!meta.hasOwnProperty('address_proof_photos'))
        meta['address_proof_photos'] = [];
        
        meta['address_proof_photos'].push(document_1)
        
        // update applicant with the new meta
        applicant = await prisma.ApplicantDetail.update({
        where: {
        id: Number(applicant_id)
        },
        data: {
        document_meta: meta
        }
        });
        }
        
        
        // Update applicant data
        //for KYC this data need to be encrypted
        
        first_name=encrypt(first_name);
        middle_name=middle_name === undefined?null:encrypt(middle_name);
        last_name=encrypt(last_name);
        dob=encrypt(String(dob));
        //let keyData=response;
        let encryptedResponse = cloneDeep(response);
        encryptedResponse.poi.name=encrypt(response?.poi?.name);
        encryptedResponse.poi.dob=encrypt(response?.poi?.dob);
        encryptedResponse.poi.gender=encrypt(response?.poi?.gender);
        encryptedResponse.poa.co=encrypt(response?.poa?.co);
        encryptedResponse.poa.house=encrypt(removeSpecialCharacters(response?.poa?.house));
        encryptedResponse.poa.street=encrypt(removeSpecialCharacters(response.poa?.street));
        encryptedResponse.poa.loc=encrypt(removeSpecialCharacters(response?.poa?.loc));
        encryptedResponse.poa.vtc=encrypt(removeSpecialCharacters(response?.poa?.vtc));
        encryptedResponse.poa.dist=encrypt(response?.poa?.dist);
        encryptedResponse.poa.subdist=encrypt(response?.poa?.subdist);
        encryptedResponse.poa.state=encrypt(response?.poa?.state);
        encryptedResponse.poa.pc=encrypt( response?.poa?.pc);
        encryptedResponse.poa.country=encrypt(response?.poa?.country);
        
        encryptedResponse.regionalData.co=encrypt(response?.regionalData?.co);
        encryptedResponse.regionalData.house=encrypt(response?.regionalData?.house);
        encryptedResponse.regionalData.street=encrypt(response?.regionalData?.street);
        encryptedResponse.regionalData.loc=encrypt(response?.regionalData?.loc);
        encryptedResponse.regionalData.vtc=encrypt(response?.regionalData?.vtc);
        encryptedResponse.regionalData.dist=encrypt(response?.regionalData?.dist);
        encryptedResponse.regionalData.subdist=encrypt(response?.regionalData?.subdist);
        encryptedResponse.regionalData.name=encrypt(response?.regionalData?.name);
        encryptedResponse.regionalData.state=encrypt(response?.regionalData?.state);
        encryptedResponse.regionalData.pc=encrypt( response?.regionalData?.pc);
        encryptedResponse.regionalData.country=encrypt(response?.regionalData?.country);
        
        
        console.log("ENCRYPTED",encryptedResponse);
        
        
        
        // If PAN OCR is complete, do not update first_name, last_name, date_of_birth for ApplicantDetail as well
        let aadhaar_name_encrypt_, aadhaar_dob_encrypt_;
        aadhaar_name_encrypt_ = encrypt(response?.poi?.name);
         aadhaar_dob_encrypt_ = encrypt(response?.poi?.dob);
        let applicantData = {
        aadhaar_name : aadhaar_name_encrypt_,
        aadhaar_dob : aadhaar_dob_encrypt_,
        is_ekyc_verified : true, 
        ekyc_data : encryptedResponse,
        //ekyc_data : response,
        ekyc_field_name : field_name,
        // UIDtokens : String(response.uidToken) //chnages for aadhar KYC
        };
        if (!(field_name === 'selected_address_proof' && applicant.id_type_ocr_latest === 'PAN' && applicant.id_type_ocr_status === true)) {
        applicantData.first_name = first_name;
        applicantData.middle_name = middle_name;
        applicantData.last_name = last_name;
        applicantData.date_of_birth = dob;
        }
        console.log("APPLICANT DATA UPDATE",applicantData);
        applicant = await prisma.ApplicantDetail.update({
        where: {
        id: Number(applicant_id)
        },
        data: applicantData
        });
        
        // Get Address Detail if it does not exists then create it
        address_detail = await prisma.AddressDetail.findUnique({
        where: {
        applicant_id: Number(applicant_id)
        }
        })
        if (address_detail == null){
        address_detail = await prisma.AddressDetail.create({
        data: {
        applicant_id: Number(applicant_id), 
        extra_params: {}
        }
        });
        }
        
        
        // This Data also need to be encrypted
        house=encrypt(house);
        street=encrypt(street);
        loc=encrypt(loc);
        vtc=encrypt(vtc);
        pc=encrypt(pc);
        dist=encrypt(dist);
        state=encrypt(state);
        
        address_detail = await prisma.AddressDetail.update({
        where: {
        id: Number(address_detail.id)
        },
        data: {
        current_flat_no_building_name : house, 
        current_street_area_locality : street, 
        current_town : loc, 
        current_landmark : vtc, 
        current_pincode : pc, 
        current_city : dist, 
        current_state : state, 
        is_vtc_populate : address_vtc_populate 
        }
        });
        
        
        //this data also need to be encrypted
        let dbpersonal = await prisma.PersonalDetail.findUnique({
        where: {
        applicant_id: Number(applicant_id)
        }
        });
        
        gender=encrypt(gender);
        let name_as_per_aadhar=encrypt(aadharname); // pass old name for BRE
        let data;
        if (field_name == "id_type"){
        data = {
        first_name : first_name,
        middle_name : middle_name,
        last_name : last_name,
        date_of_birth : dob,
        gender : gender,
        id_number : id_number,
        eKYC_number_of_attempts: dbpersonal.eKYC_number_of_attempts + 1, //chnages for aadhar KYC
        eKYC_last_attempt_datetime : new Date(),
        name_as_per_aadhar : name_as_per_aadhar, //chnages for aadhar KYC
        //UIDtokens : String(response.uidToken) 
        }
        }else{
        // If PAN OCR is complete, do not update first_name, last_name, date_of_birth
        let skipNameDob = false;
        if (
        applicant.id_type_ocr_latest === 'PAN' &&
        applicant.id_type_ocr_status === true
        ) {
        skipNameDob = true;
        }
        data = {
        gender : gender,
        address_proof_number : id_number,
        name_as_per_aadhar : name_as_per_aadhar, //chnages for aadhar KYC
        eKYC_number_of_attempts: dbpersonal.eKYC_number_of_attempts + 1, //chnages for aadhar KYC
        eKYC_last_attempt_datetime : new Date(),
        // UIDtokens : String(response.uidToken) 
        };
        if (!skipNameDob) {
        data.first_name = first_name;
        data.middle_name = middle_name;
        data.last_name = last_name;
        data.date_of_birth = dob;
        }
        }
        console.log("PERSONAL DATA UPDATE",data);
        personal = await prisma.PersonalDetail.update({
        where: {
        applicant_id: Number(applicant_id)
        },
        data: data
        });
        
        /*let app_ekyc_detail = await prisma.ApplicantEkycDetail.create({
        data: {
        applicant_id: Number(applicant_id), 
        oldApplicantName: name_as_per_aadhar,
        ekyc_data : encryptedResponse,
        }
        });*/
        
        // Send success sms
        await this.send_ekyc_aadhar_sms(applicant, 2);
        
        //
        const personal_data = await prisma.PersonalDetail.findFirst({
        where:{
        applicant_id:Number(applicant_id)
        },
        select:{
        id:true,
        extra_params:true
        }
        });
        
        let param_copy = structuredClone(personal_data.extra_params);
        
        let ekyc_obj = param_copy.ekyc_txn || {};
        
        ekyc_obj.res_id = response["txn"];
        
        
        param_copy.ekyc_txn = ekyc_obj;
        
        
        await prisma.PersonalDetail.update({
        where:{
        id:Number(personal_data.id)
        },
        data:{
        extra_params:param_copy
        }
        })
        // Update extra params
        await this.update_extra_params("PersonalDetail", applicant_id, field_name);
        await this.update_extra_params("ApplicantDetail", applicant_id, field_name);
        await this.update_extra_params("AddressDetail", applicant_id, field_name); 
        
        }
        
        
        
        res.json({"ekyc_response": response, "lead": await this.full_lead_data(applicant.lead_id)});
        
        } catch (error) {
        console.log(error);
        if(error.message==="Cannot read properties of undefined (reading 'replace')"){
        error.message='EKYC Validation failed!'
        }
        next(error);
        }
 }

    // Validate OTP
    async validate_ekyc_otp_old(req, res, next) {
        try {
            const {aadhaar_number, consent, otp_txn_id, otp_value, applicant_id, field_name, fail, language} = req.body;

            function generateFullName(firstname, middlename, lastname) {
                const fullName = middlename !== '' ? lastname !== '' ? `${firstname} ${middlename} ${lastname}` : `${firstname} ${middlename}` : (lastname !== '' ? `${firstname} ${lastname}` : `${firstname} ${firstname}`);
                return fullName;
            }

            if(fail)
                throw new Error("Error validating EKYC OTP");

            req.body["ekyc_type"]   = "OTP";

            let address_detail, personal, document_1;
            
            // Applicant data
            let applicant = await prisma.ApplicantDetail.findUnique({
                where: {
                    id: Number(applicant_id)
                }
            });
            let aadharname=generateFullName(applicant.first_name,applicant.middle_name,applicant.last_name);
            // LOG Request
            let req_log  = await this.common_logger("prisma.EKYCRequestLog", req.url, req.method, req.body);

            // Call API   ** COMMENTED FOR TESTING
            let response = await this.validate_ekyc_otp_api(aadhaar_number, consent, otp_txn_id, otp_value);



            //BYPASS Response

            //const bypass_response = require('../ekyc_bypass')

            //let response = bypass_response;    //TEMP COMMENT    // 


            
                // additional check for ekyc data exists or not

                if(!response || response == undefined) {

                    res.status(500).json({
                    message:'EKYC Validation failed!'
                    })

                    return;
                }

                        
            // Sanitize response
            const regex_mapper = {
                dob         :   {check: /[^0-9-\/\s]/g,           default: ""},     // dob allow number and - and / and space
                birthDate   :   {check: /[^0-9-\/\s]/g,           default: ""},     // dob allow number and - and / and space
                pincode     :   {check: /[^0-9]/g,                default: ""},     // Only allow numbers for pincode
                address     :   {check: /^[a-zA-Z0-9\\/-\s,.]+$/, default: ""},     // allow few special characters
                gender      :   {check: /^[a-zA-Z]+$/,            default: ""},     // only allow alphabets
                co          :   {check: /^[a-zA-Z0-9\\/-\s,.]+$/, default: ""},     // allow few special characters
                house       :   {check: /^[a-zA-Z0-9\\/-\s,.]+$/, default: ""},     // allow few special characters
                street      :   {check: /^[a-zA-Z0-9\\/-\s,.]+$/, default: ""},     // allow few special characters
                loc         :   {check: /^[a-zA-Z0-9\\/-\s,.]+$/, default: ""},     // allow few special characters
                vtc         :   {check: /^[a-zA-Z0-9\\/-\s,.]+$/, default: ""},     // allow few special characters
                dist        :   {check: /^[a-zA-Z0-9\\/-\s,.]+$/, default: ""},     // allow few special characters
                state       :   {check: /^[a-zA-Z0-9\\/-\s,.]+$/, default: ""},     // allow few special characters
                pc          :   {check: /^[a-zA-Z0-9\\/-\s,.]+$/, default: ""},     // allow few special characters
                country     :   {check: /^[a-zA-Z0-9\\/-\s,.]+$/, default: ""},     // allow few special characters
            };

            response.data = sanitize_json(response?.data, regex_mapper);




            // LOG Response
            // await this.common_logger("prisma.EKYCResponseLog", req.url, req.method, response, req_log.id);

            // Check Response
            if (response?.err) {
                // Update applicant data
                if(applicant.is_ekyc_verified!=true){
                    applicant = await prisma.ApplicantDetail.update({
                        where: {
                            id: Number(applicant_id)
                        },
                        data: {
                            is_ekyc_verified: false,
                            ekyc_data: null,
                        }
                    });    
                    // Send failure sms
                    await this.send_ekyc_aadhar_sms(applicant, 1);   
                    res.status(400).json({ error: "Error validating EKYC OTP", details: response }); 
                }else{
                    res.json({"ekyc_response": response, "lead": await this.full_lead_data(applicant.lead_id)});
                }                
                
            }else{
                let name =   String(response?.poi?.name).split(' ');
                let first_name, middle_name, last_name = '';


                // if name is 2 words then first name and last name else first name, middle name and last name
                if(name.length==1){
                    first_name  = name[0];
                }
                if(name.length==2){
                    first_name  = name[0];
                    last_name   = name[1];
                }else{
                    first_name  = name[0];
                    middle_name = name[1];
                    last_name   = name[2];
                }

                let id_number   =   response.poi.aadhaarNumber;
                // only show last 4 digit of id_number rest mask them with *
                id_number       =   id_number.replace(/.(?=.{4})/g, '*');

                let dob         =   response.poi.dob;
                dob             =   String(dob).split("-").reverse().join("-")
                if(dob.split("-").length < 3)
                    dob         =   ""
                if(dob.split("-")[0] == "01" && dob.split("-")[1] == "01")
                    dob         =   ""
                

                let gender;
                if (response.poi.gender === "M" || response.poi.gender === "Male" ||response.poi.gender === "m" || response.poi.gender === "male" )
                    gender      =   "Male";
                else if (response.poi.gender === "F" || response.poi.gender === "Female" || response.poi.gender === "f" || response.poi.gender === "female")
                    gender      =   "Female"
                else
                    gender      =   ""
                
                    // gender      =   "Transgender"

                // Changes after Business define logic for empty data in ekyc    
                let address_vtc_populate=false;
                if(response?.poa?.house===undefined||response?.poa?.street===undefined||response?.poa?.loc===undefined){
                    address_vtc_populate=true;
                }

                
                /*let co          =   response.poa.co;
                let house       =   (response?.poa?.house ? removeSpecialCharacters(response?.poa?.house) : removeSpecialCharacters(response?.poa?.vtc));
                let street      =   (response?.poa?.street ? removeSpecialCharacters(response?.poa?.street) : removeSpecialCharacters(response?.poa?.vtc)); //removeSpecialCharacters(response?.poa?.street);
                let loc         =   (response?.poa?.loc ? removeSpecialCharacters(response?.poa?.loc) : removeSpecialCharacters(response?.poa?.vtc)); //removeSpecialCharacters(response?.poa?.loc);
                let vtc         =   (response?.poa?.lm ? removeSpecialCharacters(response?.poa?.lm) : removeSpecialCharacters(response?.poa?.vtc));;//removeSpecialCharacters(response?.poa?.vtc);
                let dist        =   response?.poa?.dist;
                let state       =   response?.poa?.state;
                let pc          =   response?.poa?.pc;
                let country     =   response?.poa?.country;*/

                let co          =   response.poa.co;
                let house       =   removeSpecialCharacters(response?.poa?.house);
                let street      =   removeSpecialCharacters(response?.poa?.street);
                let loc         =   removeSpecialCharacters(response?.poa?.loc);
                let lm         =    removeSpecialCharacters(response?.poa?.lm);
                let vtc         =   removeSpecialCharacters(response?.poa?.vtc);
                let dist        =   response?.poa?.dist;
                let state       =   response?.poa?.state;
                let pc          =   response?.poa?.pc;
                let country     =   response?.poa?.country;

                if(house==null || house=="" || house.length==0){
                    house=vtc;
                }
                
                if(street==null || street=="" || street.length==0){
                    street=vtc;
                }
                
                if(loc==null || loc=="" || loc.length==0){
                    loc=vtc;
                }
                
                if(lm==null || lm=="" || lm.length==0){
                    lm=vtc;
                }
                // File
                let file_base64 = response.prn.data;// response.respAsB64;
                
                // Upload the document to S3 and save the metadata to Prisma
                // I have implemented the code in a if else and not in a fuction because in future both cases can be handled differently
                if(field_name === 'id_type' ){

                                     // Upload the document to S3 and save the metadata to Prisma
                                        // file,    document_type, applicant_id, document_name,                  geo_lat, geo_long
                    document_1 = await this.ekyc_document_api(file_base64, "EKYC", applicant_id, "EKYC", null, null);

                    let meta = applicant.document_meta;

                    // check if id_proof_photos key exists or not, if no then assign an empty array.
                    if(!meta.hasOwnProperty('id_proof_photos'))
                        meta['id_proof_photos'] = [];
                    
                    meta['id_proof_photos'].push(document_1)

                    // update applicant with the new meta
                    applicant = await prisma.ApplicantDetail.update({
                        where: {
                            id: Number(applicant_id)
                        },
                        data: {
                            document_meta: meta
                        }
                    });
                }else if(field_name === 'selected_address_proof'){
                    // Upload the document to S3 and save the metadata to Prisma
                    // file,    document_type, applicant_id, document_name,                  geo_lat, geo_long

                    

                    document_1 = await this.ekyc_document_api(file_base64, "EKYC", applicant_id, "EKYC", null, null);

                    let meta = applicant.document_meta;

                    // check if id_proof_photos key exists or not, if no then assign an empty array.
                    if(!meta.hasOwnProperty('address_proof_photos'))
                        meta['address_proof_photos'] = [];
                    
                    meta['address_proof_photos'].push(document_1)

                    // update applicant with the new meta
                    applicant = await prisma.ApplicantDetail.update({
                        where: {
                            id: Number(applicant_id)
                        },
                        data: {
                            document_meta: meta
                        }
                    });
                }
            

                // Update applicant data
                //for KYC this data need to be encrypted
                
                first_name=encrypt(first_name);
                middle_name=middle_name === undefined?null:encrypt(middle_name);
                last_name=encrypt(last_name);
                dob=encrypt(String(dob));
                //let keyData=response;
                let encryptedResponse = cloneDeep(response);
                encryptedResponse.poi.name=encrypt(response?.poi?.name);
                encryptedResponse.poi.dob=encrypt(response?.poi?.dob);
                encryptedResponse.poi.gender=encrypt(response?.poi?.gender);
                encryptedResponse.poa.co=encrypt(response?.poa?.co);
                encryptedResponse.poa.house=encrypt(removeSpecialCharacters(response?.poa?.house));
                encryptedResponse.poa.street=encrypt(removeSpecialCharacters(response.poa?.street));
                encryptedResponse.poa.loc=encrypt(removeSpecialCharacters(response?.poa?.loc));
                encryptedResponse.poa.vtc=encrypt(removeSpecialCharacters(response?.poa?.vtc));
                encryptedResponse.poa.dist=encrypt(response?.poa?.dist);
                encryptedResponse.poa.subdist=encrypt(response?.poa?.subdist);
                encryptedResponse.poa.state=encrypt(response?.poa?.state);
                encryptedResponse.poa.pc=encrypt( response?.poa?.pc);
                encryptedResponse.poa.country=encrypt(response?.poa?.country);

                encryptedResponse.regionalData.co=encrypt(response?.regionalData?.co);
                encryptedResponse.regionalData.house=encrypt(response?.regionalData?.house);
                encryptedResponse.regionalData.street=encrypt(response?.regionalData?.street);
                encryptedResponse.regionalData.loc=encrypt(response?.regionalData?.loc);
                encryptedResponse.regionalData.vtc=encrypt(response?.regionalData?.vtc);
                encryptedResponse.regionalData.dist=encrypt(response?.regionalData?.dist);
                encryptedResponse.regionalData.subdist=encrypt(response?.regionalData?.subdist);
                encryptedResponse.regionalData.name=encrypt(response?.regionalData?.name);
                encryptedResponse.regionalData.state=encrypt(response?.regionalData?.state);
                encryptedResponse.regionalData.pc=encrypt( response?.regionalData?.pc);
                encryptedResponse.regionalData.country=encrypt(response?.regionalData?.country);


                console.log("ENCRYPTED",encryptedResponse);



                // first will execute seperate update for is_ekyc_verified **

                await prisma.$transaction(async (prisma) => {
                    await prisma.ApplicantDetail.update({
                        where: { id: Number(applicant_id) },
                        data: { is_ekyc_verified: true }
                    });
                
                    applicant = await prisma.ApplicantDetail.update({
                        where: { id: Number(applicant_id) },
                        data: {
                            first_name: first_name,
                            middle_name: middle_name,
                            last_name: last_name,
                            date_of_birth: dob,
                            is_ekyc_verified: true,                        
                            ekyc_data: encryptedResponse,
                            ekyc_field_name: field_name,
                            //UIDtokens: String(response.uidToken) // Changes for Aadhaar KYC
                        }
                    });
                });


                // Get Address Detail if it does not exists then create it
                address_detail = await prisma.AddressDetail.findUnique({
                    where: {
                        applicant_id: Number(applicant_id)
                    }
                })
                if (address_detail == null){
                    address_detail = await prisma.AddressDetail.create({
                        data: {
                            applicant_id: Number(applicant_id),  
                            extra_params: {}
                        }
                    });
                }
                

                // This Data also need to be encrypted
                house=encrypt(house);
                street=encrypt(street);
                loc=encrypt(loc);
                vtc=encrypt(vtc);
                pc=encrypt(pc);
                dist=encrypt(dist);
                state=encrypt(state);

                address_detail = await prisma.AddressDetail.update({
                    where: {
                        id: Number(address_detail.id)
                    },
                    data: {
                        current_flat_no_building_name   :   house,     
                        current_street_area_locality    :   street,     
                        current_town                    :   loc,     
                        current_landmark                :   vtc,     
                        current_pincode                 :   pc,     
                        current_city                    :   dist,     
                        current_state                   :   state,  
                        is_vtc_populate                 :   address_vtc_populate   
                    }
                });


                //this data also need to be encrypted
                let dbpersonal = await prisma.PersonalDetail.findUnique({
                    where: {
                        applicant_id: Number(applicant_id)
                    }
                });
                
                gender=encrypt(gender);
                let name_as_per_aadhar=encrypt(aadharname);  // pass old name for BRE
                let data;
                if (field_name == "id_type"){
                    data = {
                        first_name      :   first_name,
                        middle_name     :   middle_name,
                        last_name       :   last_name,
                        date_of_birth   :   dob,
                        gender          :   gender,
                        id_number       :   id_number,
                        eKYC_number_of_attempts: dbpersonal.eKYC_number_of_attempts + 1, //chnages for aadhar KYC
                        eKYC_last_attempt_datetime : new Date(),
                        name_as_per_aadhar : name_as_per_aadhar, //chnages for aadhar KYC
                        //UIDtokens           :   String(response.uidToken) 
                    }
                }else{
                    data = {
                        first_name              :   first_name,
                        middle_name             :   middle_name,
                        last_name               :   last_name,
                        date_of_birth           :   dob,
                        gender                  :   gender,
                        address_proof_number    :   id_number,
                        name_as_per_aadhar : name_as_per_aadhar, //chnages for aadhar KYC
                        eKYC_number_of_attempts: dbpersonal.eKYC_number_of_attempts + 1, //chnages for aadhar KYC
                        eKYC_last_attempt_datetime : new Date(),
                       // UIDtokens           :   String(response.uidToken) 
                    }
                }
                personal = await prisma.PersonalDetail.update({
                    where: {
                        applicant_id: Number(applicant_id)
                    },
                    data: data
                });
               let app_ekyc_detail = await prisma.ApplicantEkycDetail.create({
                    data: {
                        applicant_id: Number(applicant_id),  
                        oldApplicantName: name_as_per_aadhar,
                        ekyc_data           :   encryptedResponse,
                    }
                });


                // refetch the updated applicant here ** 

                const updatedApplicant = await prisma.ApplicantDetail.findUnique({
                    where: { id: Number(applicant_id) }
                });

                // Send success sms
                await this.send_ekyc_aadhar_sms(updatedApplicant, 2);

                // Update extra params
                await this.update_extra_params("PersonalDetail", applicant_id, field_name);
                await this.update_extra_params("ApplicantDetail", applicant_id, field_name);
                await this.update_extra_params("AddressDetail", applicant_id, field_name);           
            
            }

            

            res.json({"ekyc_response": response, "lead": await this.full_lead_data(applicant.lead_id)});

        } catch (error) {
            console.log(error);
            if(error.message==="Cannot read properties of undefined (reading 'replace')"){
                error.message='EKYC Validation failed!'
            }
            next(error);
        }
    }

    // Perform EKYC using Biometrics
    async perform_ekyc_biometric(req, res, next) {
        try {
            const {aadhaar_number, consent, pid_data, bio_type, fmr_type, uses_otp, applicant_id, field_name, fail, language} = req.body;

            function generateFullName(firstname, middlename, lastname) {
                const fullName = middlename !== '' ? lastname !== '' ? `${firstname} ${middlename} ${lastname}` : `${firstname} ${middlename}` : (lastname !== '' ? `${firstname} ${lastname}` : `${firstname} ${firstname}`);
                return fullName;
            }
            if(fail)
                throw new Error("Error validating EKYC BIO");

            req.body["ekyc_type"] = "BIOMETRIC";

            let address_detail, personal, document_1;
            
            // Applicant data
            let applicant = await prisma.ApplicantDetail.findUnique({
                where: {
                    id: Number(applicant_id)
                }
            });
            let aadharname=generateFullName(applicant.first_name,applicant.middle_name,applicant.last_name);
           
            // LOG Request
            let req_log  = await this.common_logger("prisma.EKYCRequestLog", req.url, req.method, req.body);

            // Call API
            let response = await this.perform_kyc_biometric_api(aadhaar_number, consent, pid_data, bio_type, fmr_type, uses_otp);
            
            // Sanitize response
            const regex_mapper = {
                dob         :   {check: /[^0-9-\/\s]/g,           default: ""},     // dob allow number and - and / and space
                birthDate   :   {check: /[^0-9-\/\s]/g,           default: ""},     // dob allow number and - and / and space
                pincode     :   {check: /[^0-9]/g,                default: ""},     // Only allow numbers for pincode
                address     :   {check: /^[a-zA-Z0-9\\/-\s,.]+$/, default: ""},     // allow few special characters
                gender      :   {check: /^[a-zA-Z]+$/,            default: ""},     // only allow alphabets
                co          :   {check: /^[a-zA-Z0-9\\/-\s,.]+$/, default: ""},     // allow few special characters
                house       :   {check: /^[a-zA-Z0-9\\/-\s,.]+$/, default: ""},     // allow few special characters
                street      :   {check: /^[a-zA-Z0-9\\/-\s,.]+$/, default: ""},     // allow few special characters
                loc         :   {check: /^[a-zA-Z0-9\\/-\s,.]+$/, default: ""},     // allow few special characters
                vtc         :   {check: /^[a-zA-Z0-9\\/-\s,.]+$/, default: ""},     // allow few special characters
                dist        :   {check: /^[a-zA-Z0-9\\/-\s,.]+$/, default: ""},     // allow few special characters
                state       :   {check: /^[a-zA-Z0-9\\/-\s,.]+$/, default: ""},     // allow few special characters
                pc          :   {check: /^[a-zA-Z0-9\\/-\s,.]+$/, default: ""},     // allow few special characters
                country     :   {check: /^[a-zA-Z0-9\\/-\s,.]+$/, default: ""},     // allow few special characters
            };
            response.data = sanitize_json(response.data, regex_mapper);


            // LOG Response
            await this.common_logger("prisma.EKYCResponseLog", req.url, req.method, response, req_log.id);
            //console.log('pid_data before parsing----------------------------------------------------------'+pid_data)
            
            // Initialize the XML parser with attribute support
                const parser = new XMLParser({
                    ignoreAttributes: false, // This tells the parser to keep attributes
                    attributeNamePrefix: "", // No prefix for attributes (makes it easier to access)
                });
                let srnoValue="";
                let dcValue="";
                // Parse the XML string
                const parsedPidData = parser.parse(pid_data);
                
                // Log the entire parsed object to inspect the structure
               // console.log("Parsed Object Structure:", JSON.stringify(parsedPidData, null, 2));
                
                // Safely access and log the srno value
                try {
                    const params = parsedPidData?.PidData?.DeviceInfo?.additional_info?.Param;
                
                    // Ensure 'Param' is an array and find the one with name='srno'
                    const srnoParam = Array.isArray(params) ? params.find(param => param.name === "srno") : null;
                
                    // Extract the value if the srnoParam exists
                    srnoValue = srnoParam ? srnoParam.value : null;
                
                    console.log("SRNO Value:", srnoValue);

                      // Extract the dc value from DeviceInfo
                    const deviceInfo = parsedPidData?.PidData?.DeviceInfo;
                    dcValue = deviceInfo?.dc;
                    console.log("DC Value:", dcValue);

                } catch (error) {
                    console.error("Error accessing SRNO:", error.message);
                }
            
            // Check Response
            if (response.err) {
                // Update applicant data
                
                if(applicant.is_ekyc_verified!=true){
                    applicant = await prisma.ApplicantDetail.update({
                        where: {
                            id: Number(applicant_id)
                        },
                        data: {
                            is_ekyc_verified: false,
                            ekyc_data: null,
                            SerialNumber:srnoValue,
                            DeviceCode:dcValue
                        }
                    });
                    // Send failure sms
                    await this.send_ekyc_aadhar_sms(applicant, 1);
    
                    res.status(400).json({ error: "Error validating EKYC OTP", details: response });
                }else{
                    res.json({"ekyc_response": response, "lead": await this.full_lead_data(applicant.lead_id)});
                }
               
            }else{
                console.log('inside else response '+JSON.stringify(response));
                let name            =   String(response?.poi?.name).split(' ');
                let first_name, middle_name, last_name = '';


                // if name is 2 words then first name and last name else first name, middle name and last name
                if(name.length==1){
                    first_name  = name[0];
                }
                if(name.length==2){
                    first_name  = name[0];
                    last_name   = name[1];
                }else{
                    first_name  = name[0];
                    middle_name = name[1];
                    last_name   = name[2];
                }

                let id_number   =   response?.poi?.aadhaarNumber;
                // only show last 4 digit of id_number rest mask them with *
                id_number       =   id_number.replace(/.(?=.{4})/g, '*');

                let dob         =   response?.poi?.dob;
                dob             =   String(dob).split("-").reverse().join("-")
                if(dob.split("-").length < 3)
                    dob         =   ""
                if(dob.split("-")[0] == "01" && dob.split("-")[1] == "01")
                    dob         =   ""
                

                let gender;
                if (response.poi.gender === "M")
                    gender      =   "Male";
                else if (response.poi.gender === "F")
                    gender      =   "Female"
                else
                    gender      =   ""
                
                    //gender      =   "Transgender"
                
                /*let co          =   response.poa.co;
                let house       =   removeSpecialCharacters(response.poa.house);
                let street      =   removeSpecialCharacters(response.poa.street);
                let loc         =   removeSpecialCharacters(response.poa.loc);
                let vtc         =   removeSpecialCharacters(response.poa.vtc);
                let dist        =   response.poa.dist;
                let state       =   response.poa.state;
                let pc          =   response.poa.pc;
                let country     =   response.poa.country;*/
                // Changes after Business define logic for empty data in ekyc    
                let address_vtc_populate=false;
                if(response?.poa?.house===undefined||response?.poa?.street===undefined||response?.poa?.loc===undefined){
                    address_vtc_populate=true;
                }

                /*let co          =   response.poa.co;
                let house       =   (response?.poa?.house ? removeSpecialCharacters(response?.poa?.house) : removeSpecialCharacters(response?.poa?.vtc));
                let street      =   (response?.poa?.street ? removeSpecialCharacters(response?.poa?.street) : removeSpecialCharacters(response?.poa?.vtc)); //removeSpecialCharacters(response?.poa?.street);
                let loc         =   (response?.poa?.loc ? removeSpecialCharacters(response?.poa?.loc) : removeSpecialCharacters(response?.poa?.vtc)); //removeSpecialCharacters(response?.poa?.loc);
                //let vtc         =   removeSpecialCharacters(response?.poa?.vtc);
                let vtc         =   (response?.poa?.lm ? removeSpecialCharacters(response?.poa?.lm) : removeSpecialCharacters(response?.poa?.vtc));;//removeSpecialCharacters(response?.poa?.vtc);              
                let dist        =   response.poa.dist;
                let state       =   response.poa.state;
                let pc          =   response.poa.pc;
                let country     =   response.poa.country;*/
                //let lm          =   response.poa.lm;
                //chnages after getting "." in response
                let co          =   response.poa.co;
                let house       =   removeSpecialCharacters(response?.poa?.house);
                let street      =   removeSpecialCharacters(response?.poa?.street);
                let loc         =   removeSpecialCharacters(response?.poa?.loc);
                let lm         =    removeSpecialCharacters(response?.poa?.lm);
                let vtc         =   removeSpecialCharacters(response?.poa?.vtc);
                let dist        =   response?.poa?.dist;
                let state       =   response?.poa?.state;
                let pc          =   response?.poa?.pc;
                let country     =   response?.poa?.country;

                if(house==null || house=="" || house.length==0){
                    house=vtc;
                }
                
                if(street==null || street=="" || street.length==0){
                    street=vtc;
                }
                
                if(loc==null || loc=="" || loc.length==0){
                    loc=vtc;
                }
                
                if(lm==null || lm=="" || lm.length==0){
                    lm=vtc;
                }
                // File
                let file_base64 = response?.prn?.data;//response.respAsB64;

                // Upload the document to S3 and save the metadata to Prisma
                // I have implemented the code in a if else and not in a fuction because in future both cases can be handled differently
                if(field_name === 'id_type' && file_base64!=null ){

                    // Upload the document to S3 and save the metadata to Prisma
                                        // file,    document_type, applicant_id, document_name,                  geo_lat, geo_long
                    document_1 = await this.ekyc_document_api(file_base64, "EKYC", applicant_id, "EKYC", null, null);

                    let meta = applicant.document_meta;

                    // check if id_proof_photos key exists or not, if no then assign an empty array.
                    if(!meta.hasOwnProperty('id_proof_photos'))
                        meta['id_proof_photos'] = [];
                    
                    meta['id_proof_photos'].push(document_1)

                    // update applicant with the new meta
                    applicant = await prisma.ApplicantDetail.update({
                        where: {
                            id: Number(applicant_id)
                        },
                        data: {
                            document_meta: meta
                        }
                    });
                }else if(field_name === 'selected_address_proof' && file_base64!=null){
                    // Upload the document to S3 and save the metadata to Prisma
                    // file,    document_type, applicant_id, document_name,                  geo_lat, geo_long
                    document_1 = await this.ekyc_document_api(file_base64, "EKYC", applicant_id, "EKYC", null, null);

                    let meta = applicant.document_meta;

                    // check if id_proof_photos key exists or not, if no then assign an empty array.
                    if(!meta.hasOwnProperty('address_proof_photos'))
                        meta['address_proof_photos'] = [];
                    
                    meta['address_proof_photos'].push(document_1)

                    // update applicant with the new meta
                    applicant = await prisma.ApplicantDetail.update({
                        where: {
                            id: Number(applicant_id)
                        },
                        data: {
                            document_meta: meta
                        }
                    });
                }
            

                // Update applicant data

                //for KYC this data need to be encrypted
                
                first_name=encrypt(first_name);
                middle_name=middle_name === undefined?null:encrypt(middle_name);
                last_name=encrypt(last_name);
                dob=encrypt(String(dob));
                let keyData=response;
                keyData.poi.name=encrypt(keyData.poi.name);
                keyData.poi.dob=encrypt(keyData.poi.dob);
                keyData.poi.gender=encrypt(keyData.poi.gender);
                keyData.poa.co=encrypt(keyData.poa.co);
                keyData.poa.house=encrypt(keyData.poa.house);
                keyData.poa.street=encrypt(keyData.poa.street);
                keyData.poa.loc=encrypt(keyData.poa.loc);
                keyData.poa.vtc=encrypt(keyData.poa.vtc);
                keyData.poa.dist=encrypt(keyData.poa.dist);
                keyData.poa.subdist=encrypt(keyData.poa.subdist);
                keyData.poa.state=encrypt(keyData.poa.state);
                keyData.poa.pc=encrypt( keyData.poa.pc);
                keyData.poa.country=encrypt(keyData.poa.country);
                keyData.poa.lm=encrypt(keyData.poa.lm);

                keyData.regionalData.co=encrypt(keyData.regionalData.co);
                keyData.regionalData.house=encrypt(keyData.regionalData.house);
                keyData.regionalData.street=encrypt(keyData.regionalData.street);
                keyData.regionalData.loc=encrypt(keyData.regionalData.loc);
                    keyData.regionalData.vtc=encrypt(keyData.regionalData.vtc);
                    keyData.regionalData.dist=encrypt(keyData.regionalData.dist);
                    //keyData.regionalData.subdist=encrypt(keyData.regionalData.subdist);
                    keyData.regionalData.name=encrypt(keyData.regionalData.name);
                    keyData.regionalData.state=encrypt(keyData.regionalData.state);
                    keyData.regionalData.pc=encrypt( keyData.regionalData.pc);
                    keyData.regionalData.country=encrypt(keyData.regionalData.country);
               console.log('applicant updated');
                applicant = await prisma.ApplicantDetail.update({
                    where: {
                        id: Number(applicant_id)
                    },
                    data: {
                        first_name          :   first_name,
                        middle_name         :   middle_name,
                        last_name           :   last_name,
                        date_of_birth       :   dob,
                        is_ekyc_verified    :   true,
                        ekyc_data           :   keyData,
                        ekyc_field_name     :   field_name,  
                        SerialNumber        :   srnoValue, 
                        DeviceCode          :   dcValue,
                        //UIDtokens           :   String(response.uidToken)         //chnages for aadhar KYC             
                    },
                   
                });

                // Get Address Detail if it does not exists then create it
                address_detail = await prisma.AddressDetail.findUnique({
                    where: {
                        applicant_id: Number(applicant_id)
                    }
                })
                if (address_detail == null){
                    address_detail = await prisma.AddressDetail.create({
                        data: {
                            applicant_id: Number(applicant_id),   
                        }
                    });
                }
                
                 // This Data also need to be encrypted
                 house=encrypt(house);
                 street=encrypt(street);
                 loc=encrypt(loc);
                 vtc=encrypt(vtc);
                 pc=encrypt(pc);
                 dist=encrypt(dist);
                 state=encrypt(state);
                 //lm=encrypt(lm);
                 console.log('address updated');
                 address_detail = await prisma.AddressDetail.update({
                    where: {
                        id: Number(address_detail.id)
                    },
                    data: {
                        current_flat_no_building_name   :   house,     
                        current_street_area_locality    :   street,     
                        current_town                    :   loc,     
                        current_landmark                :   vtc,     
                        current_pincode                 :   pc,     
                        current_city                    :   dist,     
                        current_state                   :   state,  
                        is_vtc_populate                 :   address_vtc_populate     
                    }
                });
                

                let dbpersonal = await prisma.PersonalDetail.findUnique({
                    where: {
                        applicant_id: Number(applicant_id)
                    }
                });
                
                let name_as_per_aadhar=encrypt(aadharname);  // pass old name for BRE
                
                gender=encrypt(gender);
           
                let data;
                if (field_name == "id_type"){
                    data = {
                        first_name      :   first_name,
                        middle_name     :   middle_name,
                        last_name       :   last_name,
                        date_of_birth   :   dob,
                        gender          :   gender,
                        id_number       :   id_number,
                        //name_as_per_aadhar : String(response.poi.name) //chnages for aadhar KYC
                        eKYC_number_of_attempts: dbpersonal.eKYC_number_of_attempts + 1, //chnages for aadhar KYC
                        eKYC_last_attempt_datetime : new Date(),
                        name_as_per_aadhar : name_as_per_aadhar, //chnages for aadhar KYC
                        //UIDtokens           :   String(response.uidToken) 
                    }
                }else{
                    data = {
                        first_name              :   first_name,
                        middle_name             :   middle_name,
                        last_name               :   last_name,
                        date_of_birth           :   dob,
                        gender                  :   gender,
                        address_proof_number    :   id_number,
                        //name_as_per_aadhar : String(response.poi.name) //chnages for aadhar KYC
                        eKYC_number_of_attempts: dbpersonal.eKYC_number_of_attempts + 1, //chnages for aadhar KYC
                        eKYC_last_attempt_datetime : new Date(),
                        name_as_per_aadhar : name_as_per_aadhar, //chnages for aadhar KYC
                        //UIDtokens           :   String(response.uidToken) 
                    }
                }

                console.log('personal updated');
                personal = await prisma.PersonalDetail.update({
                    where: {
                        applicant_id: Number(applicant_id)
                    },
                    data: data                     
                });


                // Send success sms
                await this.send_ekyc_aadhar_sms(applicant, 2);

                 const personal_data = await prisma.PersonalDetail.findFirst({
                        where:{
                            applicant_id:Number(applicant_id)
                        },
                        select:{
                            id:true,
                            extra_params:true
                        }
                    });
 
                    let param_copy = structuredClone(personal_data.extra_params);
         
                    let ekyc_obj = param_copy.ekyc_txn || {};
        
                    ekyc_obj.res_id = response["txn"];
        
        
                    param_copy.ekyc_txn = ekyc_obj;
        
        
                    await prisma.PersonalDetail.update({
                        where:{
                            id:Number(personal_data.id)
                        },
                        data:{
                            extra_params:param_copy
                        }
                    })

                await this.update_extra_params("PersonalDetail", applicant_id, field_name);
                await this.update_extra_params("ApplicantDetail", applicant_id, field_name);
                await this.update_extra_params("AddressDetail", applicant_id, field_name);

            }

            console.log('extra param updated');
            // Update extra params
            
        
            console.log('ekyc response');
            res.json({"ekyc_response": response, "lead": await this.full_lead_data(applicant.lead_id)});

        } catch (error) {
            if(error.message==="Cannot read properties of undefined (reading 'replace')"){
                error.message='EKYC Validation failed!'
            }
            console.log('ekyc response'+error);
            next(error);
        }
    }


    async testRoute(req,res,next) {

        try {

        const personal = await prisma.personalDetail.updateMany({
            where:{
                applicant_id:550
            },
            data:req.body
        });

        let response = {};

        let updated = await prisma.personalDetail.findFirst({
            where:{
                applicant_id:550
            }
        })

        response.father_name = updated.father_name;
        response.mother_name = updated.mother_name;

        res.json({...response,success:true})

    }

    catch(err) {
        next(err)
    }
    }

     

}   


const RouterInstance        = new MainRouter(model_test);
const Router                = RouterInstance.getRouter();
module.exports              = Router;