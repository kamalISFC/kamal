const express   =   require ('express')
const router    =   express.Router()
const multer    =   require('multer'); // for handling multipart/form-data
const { S3Client, PutObjectCommand, GetObjectCommand } = require('@aws-sdk/client-s3');
const { Readable } = require('stream');

const { v4: uuidv4 } = require('uuid');
const { encrypt, decrypt,eKycApplicantdata,eKycPersonaldata,eKycAddressdata } = require('./crypto_ext'); //EKYC Data Encryption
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

const fs = require('fs');


// CRUD Router
const CRUDRouter = require('./CRUDRouter')

// Prisma
// const   { PrismaClient }    =   require('@prisma/client')
// const   prisma              =   new PrismaClient()

const {prisma,PrismaClient} = require('../prisma/prisma');
const { doc_upload_verify } = require('../service/docUploadVerify');
const { getTempUrlFromS3Url } = require('../service/s3-presign');


// Model Setup
const model_test = prisma.ApplicantDetail

const documentMapping = {
    PASSPORT: "Passport",
    VOTER: "Voter ID",
    DL: "Driving license",
    PAN: "PAN"
};
const getDocumentName = (inputCode) => {
    return documentMapping[inputCode.toUpperCase()] || NULL;
};
const removeSpecialCharacters = (str) => {
    return str.replace(/[^a-zA-Z0-9, -]/g, '');
};
async function check_null(field){
    if(field === null || field === undefined || field === "undefined" || field === "null" || field === "" )
        return false;
    return true;
}






 function isValidDob (date_of_birth) {

    console.log("DOB MATCH",date_of_birth);

    let split = date_of_birth?.split("/");

    let split2 = date_of_birth.split("-")


    if(split?.length>1) {
        date_of_birth   =   split.reverse().join("-")
    }

    else if(split2?.length>1) {
        date_of_birth   =   split2.reverse().join("-")
    }

    const [year, month, day] = date_of_birth.split("-");


    // const dobDate = new Date(`${year}-${month}-${day}`); // Convert to 'YYYY-MM-DD' for valid Date parsing

    const dobDate = new Date(year, month - 1, day); // Convert to 'YYYY-MM-DD' format for valid Date parsing

    console.log("DOB CHECK",date_of_birth)
    
    const today = new Date();

    // Calculate the age based on the year difference
    let age = today.getFullYear() - dobDate.getFullYear();

    // Check if the birthday has already occurred this year
    const isBeforeBirthdayThisYear = (today.getMonth() < dobDate.getMonth()) || 
                                      (today.getMonth() === dobDate.getMonth() && today.getDate() < dobDate.getDate());

    // If the birthday hasn't occurred yet this year, subtract 1 from the age
    if (isBeforeBirthdayThisYear) {
        age--;
    }

    // Output the calculated age to verify if it's correct
    console.log("Calculated Age:", age);

    // Return true if the age is 18 or more, otherwise false
    if(age>=18) {
        return true
    }
    else {
        return false
    }

}


function isValidAddress(address_valid){
    // Regex pattern to match valid characters in an address
    let regex = /^[a-zA-Z0-9\s,/-]+$/;

    // Test the address against the regex
    return regex.test(address_valid);
}

function check_pan_number(pan_number,keyword) {
    // check null 
    if(pan_number === null || pan_number === undefined || pan_number === "undefined" || pan_number === "null" || pan_number === "" || pan_number?.length == 0)
        return false;

    if (keyword?.['name']?.toLowerCase().includes('epic') || keyword?.['fatherName']?.toLowerCase().includes('epic')) {
    return false;
}      // EPIC Indicates Voter ID which is mis interpreted as PAN Number ** LATEST CHANGES

    const regex = /^[A-Z]{5}[0-9]{4}[A-Z]{1}$/;

    console.log("REGEX", regex.test(pan_number))
    return regex.test(pan_number);
}

function check_dl_number(dl_number) {
    // Check null
    if(dl_number === null || dl_number === undefined || dl_number === "undefined" || dl_number === "null" || dl_number === "" )
        return false;
   
    // Adjust the regex according to the specific DL format in your country if needed
    dl_number = dl_number.replace(' ', '');
    dl_number = dl_number.replace('-', '');
    dl_number = dl_number.replace(/\//g, "");
 
 
 
    console.log("DL NUM",dl_number)
    // const regex = /^[A-Za-z]{2}\d{13}$/;   // updated Regex
 
    const regex = /^[A-Za-z]{2}\d{13}$/ ///^([A-Za-z]{2}\d{13}|\d{10})$/
 
    return regex.test(dl_number);
}
function check_dl_numberold(dl_number) {
    // Check null
    if(dl_number === null || dl_number === undefined || dl_number === "undefined" || dl_number === "null" || dl_number === "" )
        return false;
    
    // "MH0120200004792"
    // "MH-0120200004792"
    // "MH-01 20200004792"
    // "MH 01 20200004792"
    // "MH 01 20200004792"
    // "MH 0120200004792"
    // "DL5 20200004792"
    // Adjust the regex according to the specific DL format in your country if needed
    dl_number = dl_number.replace(' ', '');
    dl_number = dl_number.replace('-', '');
    dl_number = dl_number.replace(/\//g, "");



    console.log("DL NUM",dl_number)
    // const regex = /^[A-Za-z]{2}\d{13}$/;   // updated Regex

    const regex = /^([A-Za-z]{2}\d{13}|\d{10})$/

    return regex.test(dl_number);
}

function check_voter_id(voter_id) {
    // Check null
    if(voter_id === null || voter_id === undefined || voter_id === "undefined" || voter_id === "null" || voter_id === "" )
        return false;



    const regex = /^[A-Z]{3}[0-9]{7}$/;

    console.log("VOTER NUMBER",regex.test(voter_id))

    return regex.test(voter_id);
}

function check_passport_number(passport_number) {
    // Check null
    if(passport_number === null || passport_number === undefined || passport_number === "undefined" || passport_number === "null" || passport_number === "" )
        return false;

    const regex = /^[A-PR-WY][1-9]\d\s?\d{4}[1-9]$/;
    return regex.test(passport_number);
}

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

function sanitize_hyperverge(json, regex_mapper) {
    if (json.details && Array.isArray(json.details)) {
        json.details.forEach(item => {
            if (item.fieldsExtracted && typeof item.fieldsExtracted === 'object') {
                // Sanitize the fieldsExtracted object
                sanitize_fields(item.fieldsExtracted, regex_mapper);
            }
        });
    }
    return json;
}

function sanitize_fields(fields, regex_mapper) {
    for (let key in fields) {
        if (fields[key] instanceof Object) {
            // If the value is an object, recursively sanitize it
            sanitize_fields(fields[key], regex_mapper);
        } else {
            // Check if there's a specific regex for the current key
            if (regex_mapper.hasOwnProperty(key)) {
                // Apply the regex to the current value
                fields[key] = fields[key].toString().replace(regex_mapper[key]["check"], regex_mapper[key]["default"]);
            } else {
                // Default behavior if no regex is specified for the key
                fields[key] = fields[key].toString().replace(/[^a-zA-Z0-9 ]/g, "");
            }
        }
    }
}


function structureChangeHypervage (ocr_response) {   //working here 

    let resp_copy = {...ocr_response};



    let existing_response = ocr_response?.data?.result?.details?.[0]

    console.log("RESSP",existing_response)



    delete resp_copy.data.result;

    resp_copy.data.response = {result:{name:'',number:'',sex:'',gender:'',splitAddress:{
            city: "",
            state:"",
            country: "",
            pincode: "",
            district: "",
            addressLine: ""
          }}};

    resp_copy.data.response.result.name = existing_response?.["fieldsExtracted"]?.fullName?.value || existing_response?.["fieldsExtracted"]?.firstName?.value;

    resp_copy.data.response.result.number = existing_response?.["fieldsExtracted"]?.idNumber?.value?.replace(/[\s/-]+/g, '')

    //COMMENTED FOR TESTING ****** 


    if(existing_response?.["fieldsExtracted"]?.dateOfBirth?.value && existing_response?.["fieldsExtracted"]?.dateOfBirth?.value !== "") {
        resp_copy.data.response.result.dob = existing_response?.["fieldsExtracted"]?.dateOfBirth?.value
    }


    if(existing_response?.["fieldsExtracted"]?.fatherName?.value && existing_response?.["fieldsExtracted"]?.fatherName?.value !== "") {
        resp_copy.data.response.result.parentsGuardianName = existing_response?.["fieldsExtracted"]?.fatherName?.value
        resp_copy.data.response.result.fatherName = existing_response?.["fieldsExtracted"]?.fatherName?.value
    }


    resp_copy.data.response.result.sex = existing_response?.["fieldsExtracted"]?.gender?.value;
    resp_copy.data.response.result.gender = existing_response?.["fieldsExtracted"]?.gender?.value

    
    resp_copy.data.response.result.address = existing_response?.["fieldsExtracted"]?.address?.value

    let splitAddress_copy = {
            city: "",
            state:existing_response?.["fieldsExtracted"]?.address?.province,
            country: "India",
            pincode: existing_response?.["fieldsExtracted"]?.address?.zipCode,
            district: existing_response?.["fieldsExtracted"]?.address?.district,
            addressLine: existing_response?.["fieldsExtracted"]?.address?.value
    }

    resp_copy.data.response.result.splitAddress = splitAddress_copy

    console.log("FINAL RESP",resp_copy.data.response.result)

    return resp_copy;

}

class MainRouter extends CRUDRouter {
    constructor(model_test) {
        super(model_test);
    }

    setupRoutes() {
        this.router.post('/r/', upload.array('file'), this.ocr.bind(this));
        this.router.post('/populate/:id', this.runPopulateOCR.bind(this));
        this.router.post('/reject/:id', this.runRejectOCR.bind(this));
    }

    async ocr_response_checker(ocr_response, document_type){
        let is_valid_pan, is_valid_dl, id_valid_voter, is_valid_passport = false;

        // Check if Name from ocr_response is null

        console.log("DATA LOOKING FOR",JSON.stringify(ocr_response?.data?.result?.details?.[0].fieldsExtracted?.fullName))
        let is_valid_name = await check_null(ocr_response.data.response.result.name);

        // Check if the response is not null
        switch (document_type) {
            case "PAN":
                is_valid_pan = check_pan_number(ocr_response.data.response.result.number,ocr_response.data.response.result);

                console.log("VALID PAN ",is_valid_pan)
                if(!is_valid_pan || !is_valid_name)
                    return false;
                return true;
            case "DL":
                is_valid_dl = check_dl_number(ocr_response.data.response.result.number);

                console.log("IS VALID DL:",is_valid_dl)
                if(!is_valid_dl || !is_valid_name)
                return false;
                return true;
            case "VOTER":
                id_valid_voter = check_voter_id(ocr_response.data.response.result.epicNumber || ocr_response.data.response.result.number);
                if(!id_valid_voter || !is_valid_name)
                    return false;
                return true;
            case "PASSPORT":
                is_valid_passport = check_passport_number(ocr_response.data.response.result.passportNumber || ocr_response.data.response.result.number);
                if(!is_valid_passport || !is_valid_name)
                    return false;
                return true;
            default:
                throw new Error("Invalid Document Type");
        }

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
    
                let workIncomeDetail = await prisma.WorkIncomeDetail.findMany({
                    where: { applicant_id: applicant.id }
                });
    
                let bankingDetails = await prisma.BankingDetails.findMany({
                    where: { 
                        applicant_id: applicant.id ,
                        
                    }
                });
    
                if(applicant?.ekyc_data!=null && applicant?.ekyc_data?.err==false && applicant?.is_ekyc_verified){
                    applicant=eKycApplicantdata(applicant);
                    personalDetail[0]=eKycPersonaldata(personalDetail[0]);
                    addressDetail[0]=eKycAddressdata(addressDetail[0]);        
                }
                
                applicants.push({
                    applicant_details: applicant,
                    personal_details: personalDetail[0],   // testing uncomment mandate
                    address_detail: addressDetail[0],
                    work_income_detail: workIncomeDetail[0],
                    banking_details: bankingDetails
                });
            }
    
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

    async map_address_to_fields(address) {
        let address_parts = address.split(' ');
        let result = {
            current_flat_no_building_name: '',
            current_street_area_locality: '',
            current_town: ''
        };
    
        let current_field = 'current_flat_no_building_name';
        let current_length = 0;
        let limits = {
            current_flat_no_building_name: 90,
            current_street_area_locality: 90,
            current_town: 90 // Assuming 90 characters for simplicity, adjust if different
        };
    
        for (let part of address_parts) {
            // Check if adding this part would exceed the limit of the current field
            if (current_length + part.length + 1 > limits[current_field]) {
                // Move to the next field if there's space, else break to avoid splitting words incorrectly
                if (current_field === 'current_flat_no_building_name') {
                    current_field = 'current_street_area_locality';
                } else if (current_field === 'current_street_area_locality') {
                    current_field = 'current_town';
                } else {
                    // If the current field is 'current_town' and it's full, truncate the rest of the address.
                    break;
                }
                current_length = 0; // Reset length for the new field
            }
    
            // Add the part to the current field and update the length
            result[current_field] += part + ' ';
            current_length += part.length + 1;
        }
    
        // Trim the trailing space from each field
        // Object.keys(result).forEach(field => {
        //     result[field] = result[field].trim();
        // });

              Object.keys(result).forEach(field => {

                result[field] = result[field]?.trim()?.replace(/[^a-zA-Z0-9 ]/g, '');

        });


        console.log("result of pop",result);
    
        return result;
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
                extra_params = _local.extra_params;
                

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
                extra_params = _local.extra_params;

                extra_params['required_fields_status']['first_name']    = await check_null(_local.first_name);
                extra_params['required_fields_status']['date_of_birth'] = await check_null(_local.date_of_birth);
                extra_params['required_fields_status']['father_name']   = await check_null(_local.father_name);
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
                extra_params = _local.extra_params;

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
                extra_params = b.extra_params;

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

    // async ekyc_data_population(applicant_id, response, field_name){
    //     let name        =  String(response.poi.name).split(' ');
    //     let first_name  =   '';
    //     let middle_name =   '';
    //     let last_name   =   '';
    //     let applicant;
    //     let address_detail;
    //     let personal;


    //     // if name is 2 words then first name and last name else first name, middle name and last name
    //     if(name.length==1){
    //         first_name  = name[0];
    //     }
    //     if(name.length==2){
    //         first_name  = name[0];
    //         last_name   = name[1];
    //     }else{
    //         first_name  = name[0];
    //         middle_name = name[1];
    //         last_name   = name[2];
    //     }

    //     let id_number   =   response.poi.aadhaarNumber;
    //     // only show last 4 digit of id_number rest mask them with *
    //     id_number       =   id_number.replace(/.(?=.{4})/g, '*');

    //     let dob         =   response.poi.dob;
    //     dob             =   String(dob).split("-").reverse().join("-")
    //     if(dob.split("-").length < 3)
    //         dob         =   ""
    //     if(dob.split("-")[0] == "01" && dob.split("-")[1] == "01")
    //         dob         =   ""
        

    //     let gender;
    //     if (response.poi.gender === "M" || response.poi.gender === "Male" ||response.poi.gender === "m" || response.poi.gender === "male" )
    //         gender      =   "Male";
    //     else if (response.poi.gender === "F" || response.poi.gender === "Female" || response.poi.gender === "f" || response.poi.gender === "female")
    //         gender      =   "Female"
    //     else
    //         gender      =   ""

    //         //gender      =   "Transgender"
        
    //     let co          =   response.poa.co;
    //     let house       =   response.poa.house;
    //     let street      =   response.poa.street;
    //     let loc         =   response.poa.loc;
    //     let vtc         =   response.poa.vtc;
    //     let dist        =   response.poa.dist;
    //     let state       =   response.poa.state;
    //     let pc          =   response.poa.pc;
    //     let country     =   response.poa.country;

    //     // Update applicant data
    //     applicant = await prisma.ApplicantDetail.update({
    //         where: {
    //             id: Number(applicant_id)
    //         },
    //         data: {
    //             first_name          :   first_name,
    //             middle_name         :   middle_name,
    //             last_name           :   last_name,
    //             date_of_birth       :   dob,
    //             is_ekyc_verified    :   true,
    //             ekyc_data           :   response,
    //             ekyc_field_name     :   field_name,
    //         }
    //     });

    //     // Get Address Detail if it does not exists then create it
    //     address_detail = await prisma.AddressDetail.findUnique({
    //         where: {
    //             applicant_id: Number(applicant_id)
    //         }
    //     })
    //     if (address_detail == null){
    //         address_detail = await prisma.AddressDetail.create({
    //             data: {
    //                 applicant_id: Number(applicant_id),  
    //                 extra_params: {}
    //             }
    //         });
    //     }
        

    //     address_detail = await prisma.AddressDetail.update({
    //         where: {
    //             id: Number(address_detail.id)
    //         },
    //         data: {
    //             current_flat_no_building_name   :   house       || address_detail.current_flat_no_building_name     ,     
    //             current_street_area_locality    :   street      || address_detail.current_street_area_locality      ,     
    //             current_town                    :   loc         || address_detail.current_town                      ,     
    //             current_landmark                :   vtc         || address_detail.current_landmark                  ,     
    //             current_pincode                 :   pc          || address_detail.current_pincode                   ,     
    //             current_city                    :   dist        || address_detail.current_city                      ,     
    //             current_state                   :   state       || address_detail.current_state                     ,     
    //         }
    //     });
        
    //     let data;
    //     if (field_name == "id_type"){
    //         data = {
    //             first_name      :   first_name,
    //             middle_name     :   middle_name,
    //             last_name       :   last_name,
    //             date_of_birth   :   dob,
    //             gender          :   gender,
    //             id_number       :   id_number,
    //         }
    //     }else{
    //         data = {
    //             first_name              :   first_name,
    //             middle_name             :   middle_name,
    //             last_name               :   last_name,
    //             date_of_birth           :   dob,
    //             gender                  :   gender,
    //             address_proof_number    :   id_number,
    //         }
    //     }
    //     personal = await prisma.PersonalDetail.update({
    //         where: {
    //             applicant_id: Number(applicant_id)
    //         },
    //         data: data
    //     });



    //     await this.update_extra_params("PersonalDetail", applicant_id, field_name);
    //     await this.update_extra_params("ApplicantDetail", applicant_id, field_name);
    //     await this.update_extra_params("WorkIncomeDetail", applicant_id, field_name);
    //     await this.update_extra_params("AddressDetail", applicant_id, field_name);


    // }


    async ekyc_data_population(applicant_id, response, field_name){
        let name        =  String(decrypt(response.poi.name)).split(' ');
        let first_name  =   '';
        let middle_name =   '';
        let last_name   =   '';
        let applicant;
        let address_detail;
        let personal;
        
        //decrypt(String(response.poi.name).split(' '))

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

        let dob         =   decrypt(response.poi.dob);
        dob             =   String(dob).split("-").reverse().join("-")
        if(dob.split("-").length < 3)
            dob         =   ""
        if(dob.split("-")[0] == "01" && dob.split("-")[1] == "01")
            dob         =   ""
        

        let gender;
        if (decrypt(response.poi.gender) === "M" || decrypt(response.poi.gender) === "Male" ||decrypt(response.poi.gender) === "m" || decrypt(response.poi.gender) === "male" )
            gender      =   "Male";
        else if (decrypt(response.poi.gender) === "F" || decrypt(response.poi.gender) === "Female" || decrypt(response.poi.gender) === "f" || decrypt(response.poi.gender) === "female")
            gender      =   "Female"
        else
            gender      =   ""

            //gender      =   "Transgender"
        
        /*let co          =   response?.poa?.co;
        let house       =   response?.poa?.house;
        let street      =   response.poa.street;
        let loc         =   response.poa.loc;
        let vtc         =   response.poa.vtc;
        let dist        =   response.poa.dist;
        let state       =   response.poa.state;
        let pc          =   response.poa.pc;
        let country     =   response.poa.country;*/

                let co          =   response.poa.co;
                let house       =   (response?.poa?.house ? removeSpecialCharacters(response?.poa?.house) : removeSpecialCharacters(response?.poa?.vtc));
                let street      =   (response?.poa?.street ? removeSpecialCharacters(response?.poa?.street) : removeSpecialCharacters(response?.poa?.vtc)); //removeSpecialCharacters(response?.poa?.street);
                let loc         =   (response?.poa?.loc ? removeSpecialCharacters(response?.poa?.loc) : removeSpecialCharacters(response?.poa?.vtc)); //removeSpecialCharacters(response?.poa?.loc);
                let vtc         =   (response?.poa?.lm ? removeSpecialCharacters(response?.poa?.lm) : removeSpecialCharacters(response?.poa?.vtc));;//removeSpecialCharacters(response?.poa?.vtc);
                let dist        =   response.poa.dist;
                let state       =   response.poa.state;
                let pc          =   response.poa.pc;
                let country     =   response.poa.country;

        // Update applicant data
        applicant = await prisma.ApplicantDetail.update({
            where: {
                id: Number(applicant_id)
            },
            data: {
                first_name          :   encrypt(first_name),
                middle_name         :   (middle_name === undefined || middle_name==='')?null:encrypt(middle_name),
                last_name           :   encrypt(last_name),
                date_of_birth       :   dob,
                is_ekyc_verified    :   true,
                ekyc_data           :   response,
                ekyc_field_name     :   field_name,
            }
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
        

        address_detail = await prisma.AddressDetail.update({
            where: {
                id: Number(address_detail.id)
            },
            data: {
                current_flat_no_building_name   :   house       || address_detail.current_flat_no_building_name     ,     
                current_street_area_locality    :   street      || address_detail.current_street_area_locality      ,     
                current_town                    :   loc         || address_detail.current_town                      ,     
                current_landmark                :   vtc         || address_detail.current_landmark                  ,     
                current_pincode                 :   pc          || address_detail.current_pincode                   ,     
                current_city                    :   dist        || address_detail.current_city                      ,     
                current_state                   :   state       || address_detail.current_state                     ,     
            }
        });
        
        personal= address_detail = await prisma.PersonalDetail.findUnique({
            where: {
                applicant_id: Number(applicant_id)
            }
        });

        let data;
        if (field_name == "id_type"){
            data = {
                first_name      :   encrypt(first_name),
                middle_name     :  (middle_name === undefined || middle_name==='')?null:encrypt(middle_name),
                last_name       :   encrypt(last_name),
                date_of_birth   :   dob,
                gender          :   encrypt(gender),
                id_type         :   applicant?.id_type_ocr_latest!=null?getDocumentName(applicant?.id_type_ocr_latest):personal.id_type,  
                selected_address_proof  :   applicant?.selected_address_ocr_latest!=null?getDocumentName(applicant?.selected_address_ocr_latest):personal.selected_address_proof,              
                id_number       :   id_number,
            }
        }else{
            data = {
                first_name              :   encrypt(first_name),
                middle_name             :   (middle_name === undefined || middle_name==='')?null:encrypt(middle_name),
                last_name               :   encrypt(last_name),
                date_of_birth           :   dob,
                gender                  :   encrypt(gender),
                id_type         :   applicant?.id_type_ocr_latest!=null?getDocumentName(applicant?.id_type_ocr_latest):applicant.id_type,  
                selected_address_proof  :   applicant?.selected_address_ocr_latest!=null?getDocumentName(applicant?.selected_address_ocr_latest):applicant.selected_address_proof,              
           
                address_proof_number    :   id_number,
            }
        }
        console.log('data'+data);
        personal = await prisma.PersonalDetail.update({
            where: {
                applicant_id: Number(applicant_id)
            },
            data: data
        });



        await this.update_extra_params("PersonalDetail", applicant_id, field_name);
        await this.update_extra_params("ApplicantDetail", applicant_id, field_name);
        await this.update_extra_params("WorkIncomeDetail", applicant_id, field_name);
        await this.update_extra_params("AddressDetail", applicant_id, field_name);


    }
    async passport_ocr(applicant_id, ocr_response, field_name) {
        try{
            let applicant = await prisma.ApplicantDetail.findUnique({
                where: {
                    id: Number(applicant_id)
                }
            });

            let id_number       =   ocr_response?.response.result?.passportNumber || ocr_response?.response.result?.number
            let pincode         =   ocr_response?.response?.result?.["splitAddress"]?.["pincode"] || ocr_response?.response?.result?.zip_code
            
            if(field_name==="id_type"){ // AS PER SHASHI BHUSHAN SHARMA 18 March 2024
                let date_of_birth   =   ocr_response?.response?.result?.birthDate;
                if(await check_null(date_of_birth) && date_of_birth.length==10){
                    //date_of_birth   =   String(date_of_birth).split("/").reverse().join("-")

                    let split = date_of_birth?.split("/");

                    let split2 = date_of_birth.split("-");

                    console.log("RQ",split)


                    if(split?.length>1) {
                        date_of_birth   =   split.reverse().join("-")
                    }

                    else if(split2?.length>1) {
                        date_of_birth   =   split2.reverse().join("-")
                    }

                }else{
                    date_of_birth   =   applicant.date_of_birth
                }
                
                let name            =   String(ocr_response?.response?.result?.name).split(' ');
                let first_name      =   ""; 
                let middle_name     =   ""; 
                let last_name       =   "";
                // if name is 2 words then first name and last name else first name, middle name and last name
                if(name.length==1){
                    first_name  = name[0];
                }
                else if(name.length==2){
                    first_name  = name[0];
                    last_name   = name[1];
                }else{
                    first_name  = name[0];
                    middle_name = name[1];
                    last_name   = name[2];
                }

                let gender          =   ocr_response?.response?.result?.sex;
                let father_name     =   ocr_response?.response?.result?.parentsGuardianName;

                
                if(gender === "M" || gender === "m" || gender === "male" || gender=== "MALE")
                    gender = "Male"
                else if(gender === "F" || gender === "f" || gender === "female" || gender === "FEMALE")
                    gender = "Female"
                else if(!await check_null(gender))
                    gender = ""
                else
                    gender = ""

                

                let data = {
                    first_name      :   first_name,
                    middle_name     :   middle_name,
                    last_name       :   last_name,
                    date_of_birth   :   date_of_birth, // As per Sashi 19 March 2024
                    gender          :   gender,
                    father_name     :   father_name,
                }
                if(field_name === "id_type"){
                    data.id_number = id_number;
                }else if(field_name === "selected_address_proof"){
                    data.address_proof_number = id_number;
                }
            
                let personal_detail = await prisma.PersonalDetail.update({
                    where: {
                        applicant_id: Number(applicant_id)
                    },
                    data: data,
                });
    
                let applicant_detail = await prisma.ApplicantDetail.update({
                    where: {
                        id: Number(applicant_id)
                    },
                    data: {
                        first_name      :   first_name,
                        middle_name     :   middle_name,
                        last_name       :   last_name,
                        date_of_birth   :   String(date_of_birth).split("/").reverse().join("-"),
                    }
                });
            }

            if(field_name === "selected_address_proof"){
                let personal_detail = await prisma.PersonalDetail.update({
                    where: {
                        applicant_id: Number(applicant_id)
                    },
                    data : {address_proof_number : id_number},
                });
                let address_data = "";
                if(await check_null(ocr_response?.response?.result?.address)){
                    address_data = await this.map_address_to_fields(ocr_response?.response?.result?.address);
                }else{
                    address_data = await this.map_address_to_fields(ocr_response?.response?.result["splitAddress"]["addressLine"]);
                }
                address_data['current_pincode']     =   pincode;
                let address_detail = await prisma.AddressDetail.update({
                    where: {
                        applicant_id: Number(applicant_id)
                    },
                    data: address_data
                });
            }


            // Update extra params
            await this.update_extra_params("PersonalDetail", applicant_id, field_name);
            await this.update_extra_params("ApplicantDetail", applicant_id, field_name);
            await this.update_extra_params("AddressDetail", applicant_id, field_name); // Update Extra params of AddressDetail

            return true;
        }catch(error){
            console.log(error);
            return false;
        }
    }

    async voter_ocr(applicant_id, ocr_response, field_name) {
        try{
            let applicant = await prisma.ApplicantDetail.findUnique({
                where: {
                    id: Number(applicant_id)
                }
            });

            let id_number       =   ocr_response?.response?.result?.epicNumber || ocr_response?.response.result?.number
            let pincode         =   ocr_response?.response?.result?.["splitAddress"]?.["pincode"] || ocr_response?.response?.result?.zip_code

            if(field_name==="id_type"){ // AS PER SHASHI BHUSHAN SHARMA 18 March 2024
                let date_of_birth   =   ocr_response?.response?.result?.dob;
                if(await check_null(date_of_birth) && date_of_birth.length==10){
                    //date_of_birth   =   String(date_of_birth).split("/").reverse().join("-")

                    let split = date_of_birth?.split("/");

                    let split2 = date_of_birth.split("-")

                    console.log("RQ",split)


                    if(split?.length>1) {
                        date_of_birth   =   split.reverse().join("-")
                    }

                    else if(split2?.length>1) {
                        date_of_birth   =   split2.reverse().join("-")
                    }

                }else{
                    date_of_birth   =   applicant.date_of_birth
                }
                
                let name            =   String(ocr_response?.response?.result?.name).split(' ');
                let first_name      = "";
                let middle_name     = "";
                let last_name       = "";
                // if name is 2 words then first name and last name else first name, middle name and last name
                if(name.length==1){
                    first_name  = name[0];
                }
                else if(name.length==2){
                    first_name  = name[0];
                    last_name   = name[1];
                }else{
                    first_name  = name[0];
                    middle_name = name[1];
                    last_name   = name[2];
                }

                let gender          =   ocr_response?.response?.result?.gender;
                let father_name     =   ocr_response?.response?.result?.fatherName;   //fallbackl

                if(gender === "M" || gender === "m" || gender === "male" || gender=== "MALE")
                    gender = "Male"
                else if(gender === "F" || gender === "f" || gender === "female" || gender === "FEMALE")
                    gender = "Female"
                else if(!await check_null(gender))
                    gender = ""
                else
                    gender = ""


                let data = {
                    first_name      :   first_name,
                    middle_name     :   middle_name,
                    last_name       :   last_name,
                    date_of_birth   :   date_of_birth, // As per Sashi 19 March 2024
                    gender          :   gender,
                    father_name     :   father_name,
                }
                // if field_name = id_type then update the id_number else update the address_proof_number
                if(field_name === "id_type"){
                    data.id_number = id_number;
                } else if(field_name === "selected_address_proof"){
                    data.address_proof_number = id_number;
                }

                let personal_detail = await prisma.PersonalDetail.update({
                    where: {
                        applicant_id: Number(applicant_id)
                    },
                    data: data
                });

                let applicant_detail = await prisma.ApplicantDetail.update({
                    where: {
                        id: Number(applicant_id)
                    },
                    data: {
                        first_name      :   first_name,
                        middle_name     :   middle_name,
                        last_name       :   last_name,
                        date_of_birth   :   String(date_of_birth).split("/").reverse().join("-"),
                    }
                });
            }


            if(field_name === "selected_address_proof"){
                let personal_detail = await prisma.PersonalDetail.update({
                    where: {
                        applicant_id: Number(applicant_id)
                    },
                    data : {address_proof_number : id_number},
                });
            
                let address_data = "";
                if(await check_null(ocr_response?.response?.result?.address)){
                    address_data = await this.map_address_to_fields(ocr_response?.response?.result?.address);
                }else{
                    address_data = await this.map_address_to_fields(ocr_response?.response?.result?.["splitAddress"]["addressLine"]);
                }
                address_data['current_pincode']     =   pincode;
                let address_detail  = await prisma.AddressDetail.update({
                    where: {
                        applicant_id: Number(applicant_id)
                    },
                    data: address_data
                });
            }

            // Update extra params
            await this.update_extra_params("PersonalDetail", applicant_id, field_name);
            await this.update_extra_params("ApplicantDetail", applicant_id, field_name);
            await this.update_extra_params("AddressDetail", applicant_id, field_name);
        

            return true;
        }catch(error){
            console.log(error);
            return false;
        }
    }
    
    async dl_ocr(applicant_id, ocr_response, field_name) {

        

        console.log("ID TYPE EXECUtED",field_name)

        try{
            let applicant = await prisma.ApplicantDetail.findUnique({
                where: {
                    id: Number(applicant_id)
                }
            });
            let id_number       =   ocr_response.response.result.number;
            let pincode         =   ocr_response?.response.result?.splitAddress?.pincode || ocr_response?.response?.result?.zip_code

            if(field_name==="id_type"){ // AS PER SHASHI BHUSHAN SHARMA 18 March 2024

                console.log("NUMBER",id_number)

                let date_of_birth   =   ocr_response?.response?.result.dob;

                console.log("DOB BEFORE",date_of_birth);



                if(await check_null(date_of_birth) && date_of_birth?.length==10){

                    let split = date_of_birth?.split("/");

                    let split2 = date_of_birth.split("-")

                    console.log("RQ",split)


                    if(split?.length>1) {
                        date_of_birth   =   split.reverse().join("-")
                    }

                    else if(split2?.length>1) {
                        date_of_birth   =   split2.reverse().join("-")
                    }

                }else{
                    date_of_birth   =   applicant.date_of_birth
                }
                
                
                console.log(" I AM THE READ DOB",date_of_birth);


                let name            =   String(ocr_response.response.result.name).split(' ');
                let first_name      = ""; 
                let middle_name     = "";
                let last_name       = "";
                // if name is 2 words then first name and last name else first name, middle name and last name
                if(name.length==1){
                    first_name  = name[0];
                }
                else if(name.length==2){
                    first_name  = name[0];
                    last_name   = name[1];
                }else{
                    first_name  = name[0];
                    middle_name = name[1];
                    last_name   = name[2];
                }

                let gender          =   ocr_response?.response?.result?.summary?.gender;    //NOTED
                let father_name     =   ocr_response?.response?.result?.guardianName;


                
                if(gender === "M" || gender === "m" || gender === "male" || gender=== "MALE")
                    gender = "Male"
                else if(gender === "F" || gender === "f" || gender === "female" || gender === "FEMALE")
                    gender = "Female"
                else if(!await check_null(gender))
                    gender = ""
                else
                    gender = ""


                let data = {
                    first_name      :   first_name,
                    middle_name     :   middle_name,
                    last_name       :   last_name,
                    date_of_birth   :   date_of_birth, // As per Sashi 19 March 2024
                    gender          :   gender,
                    father_name     :   father_name,
                }
                if(field_name === "id_type"){
                    data.id_number = id_number;
                } else if(field_name === "selected_address_proof"){
                    data.address_proof_number = id_number;
                }

                let personal_detail = await prisma.PersonalDetail.update({
                    where: {
                        applicant_id: Number(applicant_id)
                    },
                    data: data
                });

                let applicant_detail = await prisma.ApplicantDetail.update({
                    where: {
                        id: Number(applicant_id)
                    },
                    data: {
                        first_name      :   first_name,
                        middle_name     :   middle_name,
                        last_name       :   last_name,
                        date_of_birth   :   String(date_of_birth).split("/").reverse().join("-"),
                    }
                });
            }

            if(field_name === "selected_address_proof"){
                let personal_detail = await prisma.PersonalDetail.update({
                    where: {
                        applicant_id: Number(applicant_id)
                    },
                    data : {address_proof_number : id_number},
                });

                let address_data = "";
                if(await check_null(ocr_response?.response?.result?.address)){
                    address_data = await this.map_address_to_fields(ocr_response?.response?.result?.address);
                }else{
                    address_data = await this.map_address_to_fields(ocr_response?.response?.result?.["splitAddress"]["addressLine"]??ocr_response?.response?.result?.address);
                }
                address_data['current_pincode']     =   pincode;
                let address_detail = await prisma.AddressDetail.update({
                    where: {
                        applicant_id: Number(applicant_id)
                    },
                    data: address_data
                });
            }

            await this.update_extra_params("PersonalDetail", applicant_id, field_name);
            await this.update_extra_params("ApplicantDetail", applicant_id, field_name);
            await this.update_extra_params("AddressDetail", applicant_id, field_name);
            
            
            return true;
        }catch(error){
            console.log(error);
            return false;
        }
    }

    async pan_ocr(applicant_id, ocr_response, field_name) {
        
        console.log("EXECUTED pan")
        try{
            let applicant = await prisma.ApplicantDetail.findUnique({
                where: {
                    id: Number(applicant_id)
                }
            });
            let date_of_birth   =   ocr_response?.response?.result?.dob;

            console.log("DOB i",date_of_birth)
            if(await check_null(date_of_birth) && date_of_birth?.length==10){
                //date_of_birth   =   String(date_of_birth).split("/").reverse().join("-")

                let split = date_of_birth?.split("/");

                    let split2 = date_of_birth.split("-")

                    console.log("RQ",split)


                    if(split?.length>1) {
                        date_of_birth   =   split.reverse().join("-")
                    }

                    else if(split2?.length>1) {
                        date_of_birth   =   split2.reverse().join("-")
                    }

            }else{
                date_of_birth   =   applicant.date_of_birth
            }
                
            let name            =   String(ocr_response?.response?.result?.name).split(' ');
            let first_name      =   "";
            let middle_name     =   "";
            let last_name       =   '';
            // if name is 2 words then first name and last name else first name, middle name and last name
            if(name.length==1){
                first_name  = name[0];
            }
            else if(name.length==2){
                first_name  = name[0];
                last_name   = name[1];
            }else{
                first_name  = name[0];
                middle_name = name[1];
                last_name   = name[2];
            }

            let id_number       =   ocr_response.response?.result?.number;
            let gender          =   ocr_response.response?.result?.gender;
            let father_name     =   ocr_response.response?.result?.fatherName;


            console.log("NUMBER",id_number)


            
            if(gender === "M" || gender === "m" || gender === "male" || gender=== "MALE")
                gender = "Male"
            else if(gender === "F" || gender === "f" || gender === "female" || gender === "FEMALE")
                gender = "Female"
            else if(!await check_null(gender))
                gender = ""
            else
                gender = ""




            let data = {
                first_name      :   first_name,
                middle_name     :   middle_name,
                last_name       :   last_name,
                date_of_birth   :   date_of_birth, // As per Sashi 19 March 2024
                father_name     :   father_name,
            }
            // if field_name = id_type then update the id_number else update the address_proof_number
            if(field_name === "id_type"){
                data.id_number = id_number;
                data.id_type = "PAN"
            } else if(field_name === "selected_address_proof"){
                data.address_proof_number = id_number;
            }

            let personal_detail = await prisma.PersonalDetail.update({
                where: {
                    applicant_id: Number(applicant_id)
                },
                data: data
            });

            let applicant_detail = await prisma.ApplicantDetail.update({
                where: {
                    id: Number(applicant_id)
                },
                data: {
                    first_name      :   first_name,
                    middle_name     :   middle_name,
                    last_name       :   last_name,
                    date_of_birth   :   String(date_of_birth).split("/").reverse().join("-"),
                }
            });

            let _work_income_detail = await prisma.WorkIncomeDetail.findFirst({
                where: {
                    applicant_id: Number(applicant_id)
                },
            });

            let work_income_detail = await prisma.WorkIncomeDetail.update({
                where: {
                    id: Number(_work_income_detail.id)
                },
                data: {
                    pan_number: id_number,
                }
            });
    


            await this.update_extra_params("PersonalDetail", applicant_id, field_name);
            await this.update_extra_params("ApplicantDetail", applicant_id, field_name);
            await this.update_extra_params("WorkIncomeDetail", applicant_id, field_name);


            return true;
        }catch(error){
            console.log(error);
            return false;
        }
    }
    
    async populate_ocr_data_to_fields(applicant, field_name){
        console.log("EXECUTED HERE POP")
        // check if selected_address_ocr_latest and id_type_ocr_latest is not null
        if(applicant.selected_address_ocr_latest==null && applicant.id_type_ocr_latest==null)
            return false;
        if(field_name=='id_type' && applicant.is_ekyc_verified){
            if (applicant.selected_address_ocr_latest == 'PASSPORT') {
                await this.passport_ocr(applicant.id, applicant.selected_address_proof_ocr_data['PASSPORT'], 'selected_address_proof');
            }
            if (applicant.selected_address_ocr_latest == 'VOTER') {
                await this.voter_ocr(applicant.id, applicant.selected_address_proof_ocr_data['VOTER'], 'selected_address_proof');
            } 
            if (applicant.selected_address_ocr_latest == 'DL') {
                await this.dl_ocr(applicant.id, applicant.selected_address_proof_ocr_data['DL'], 'selected_address_proof');
            }
            if (applicant.selected_address_ocr_latest == 'PAN') {
                await this.pan_ocr(applicant.id, applicant.selected_address_proof_ocr_data['PAN'], 'selected_address_proof');
            }
            // EKYC DATA POPULATION - HIGH PRIORITY
            if(applicant.is_ekyc_verified){
                await this.ekyc_data_population(applicant.id, applicant.ekyc_data, applicant.ekyc_field_name);
            }
        }else if(field_name=='selected_address_proof' && applicant.is_ekyc_verified){
            const skipNameDob = applicant.id_type_ocr_latest === 'PAN' && applicant.id_type_ocr_status === true;
            if (applicant.id_type_ocr_latest == 'PASSPORT') {
                await this.passport_ocr(applicant.id, applicant.id_type_ocr_data['PASSPORT'], 'id_type');
            }
            if (applicant.id_type_ocr_latest == 'VOTER') {
                await this.voter_ocr(applicant.id, applicant.id_type_ocr_data['VOTER'], 'id_type');
            }
            if (applicant.id_type_ocr_latest == 'DL') {
                await this.dl_ocr(applicant.id, applicant.id_type_ocr_data['DL'], 'id_type');
            }
             if (applicant.id_type_ocr_latest == 'PAN') {
                if (!skipNameDob) {
                    await this.pan_ocr(applicant.id, applicant.id_type_ocr_data['PAN'], 'id_type');
                   
                }
            }
            // EKYC DATA POPULATION - HIGH PRIORITY
            if(applicant.is_ekyc_verified){
               await this.ekyc_data_population(applicant.id, applicant.ekyc_data, applicant.ekyc_field_name);
            }
        }else{
         if (field_name == 'id_type') {
            if (applicant.id_type_ocr_latest == 'PASSPORT') {
                await this.passport_ocr(applicant.id, applicant.id_type_ocr_data['PASSPORT'], 'id_type');
            }
            if (applicant.id_type_ocr_latest == 'VOTER') {
                await this.voter_ocr(applicant.id, applicant.id_type_ocr_data['VOTER'], 'id_type');
            }
            if (applicant.id_type_ocr_latest == 'DL') {
                await this.dl_ocr(applicant.id, applicant.id_type_ocr_data['DL'], 'id_type');
            }
            if (applicant.id_type_ocr_latest == 'PAN' && field_name == 'id_type') {
                await this.pan_ocr(applicant.id, applicant.id_type_ocr_data['PAN'], 'id_type');
            }
        }
        if (field_name == 'selected_address_proof') {
            if (applicant.selected_address_ocr_latest == 'PASSPORT') {
                await this.passport_ocr(applicant.id, applicant.selected_address_proof_ocr_data['PASSPORT'], 'selected_address_proof');
            }
            if (applicant.selected_address_ocr_latest == 'VOTER') {
                await this.voter_ocr(applicant.id, applicant.selected_address_proof_ocr_data['VOTER'], 'selected_address_proof');
            }
            if (applicant.selected_address_ocr_latest == 'DL') {
                await this.dl_ocr(applicant.id, applicant.selected_address_proof_ocr_data['DL'], 'selected_address_proof');
            }
            if (applicant.selected_address_ocr_latest == 'PAN') {
                await this.pan_ocr(applicant.id, applicant.selected_address_proof_ocr_data['PAN'], 'selected_address_proof');
            }
        }
            
            // EKYC DATA POPULATION - HIGH PRIORITY
            if(applicant.is_ekyc_verified){
                await this.ekyc_data_population(applicant.id, applicant.ekyc_data,field_name);
            }
            return true;
        }
        // EKYC DATA POPULATION - HIGH PRIORITY
        //disable this on 4 oct 2024 it update kyc data after OCR
        if(applicant.is_ekyc_verified){
            await this.ekyc_data_population(applicant.id, applicant.ekyc_data,field_name);
        }
        // Populate Address data
        return true;
    }

    async ocr_document_api(file, document_type, applicant_id, document_name, geo_lat, geo_long,initial){
        let unique_file_name = `${uuidv4()}-${file.originalname}`;

        let params = {
            Bucket: process.env.S3_BUCKET,
            Key: `${process.env.AWS_UPLOAD_FOLER}/${unique_file_name}`,
            Body: file.buffer,
            ContentType: file.mimetype
        };


        // switch document type
        switch (document_type) {
            case "PAN":
                document_type = "PAN"
                break;
            case "DL":
                document_type = "Driving license"
                break;
            case "VOTER":
                document_type = "Voter ID"
                break;
            case "PASSPORT":
                document_type = "Passport"
                break;
            default:
                throw new Error("Invalid Document Type");
                break;
        }


        // Upload file to S3 using v3
        await s3Client.send(new PutObjectCommand(params));

        // Construct the URL for the uploaded object
        const s3Url             = `https://${process.env.S3_BUCKET}.s3.${process.env.S3_REGION}.amazonaws.com/${process.env.AWS_UPLOAD_FOLER}/${unique_file_name}`;
        const fetchUrl          = `${process.env.PRODUCTION_URL}api/doc/get/${process.env.AWS_UPLOAD_FOLER}/${unique_file_name}`;
        const publicUrl = await getTempUrlFromS3Url(s3Url, 60 * 5); // 5 minutes

        const doc_verify_body = {
            id: String(applicant_id) || "shailtest",
            linkfile: publicUrl,
            documentType: document_type
        }
        const VerificationResult = await doc_upload_verify(doc_verify_body);
        const error = VerificationResult.error


        let create_body = {
                applicant_id: applicant_id ? parseInt(applicant_id, 10) : null,
                document_type: document_type,
                document_name: document_name || file.originalname,
                document_url: s3Url,
                document_fetch_url: fetchUrl,
                geo_lat: geo_lat,
                geo_long: geo_long,
                document_meta: {
                    originalname: file.originalname,
                    encoding: file.encoding,
                    mimetype: file.mimetype,
                    size: file.size
                }
            }

        if(initial == true){
            create_body.active = false;
        }

        // Save file metadata and other data to Prisma
        const document = await prisma.UploadDocument.create({data:create_body});
        return {
            document: document,
            error: error,
            document_type: document_type
        };
    }

    async ocr(req, res, next) {


        try {
            let { applicant_id, document_type, field_name, geo_lat, geo_long }  = req.body;
           
            if (!req.files || req.files.length === 0) {
                return res.status(400).send({message: 'File is required.'});
            }

            console.log("EXECUTED HERE **")


            //  ** bypass ocr and only check document_api


           let doc_api_verify_response_
 
            const files_ = req.files;
            let image_1_ = files_[0];
            let image_2_ = files_[1]; 


if(field_name === 'id_type' ){
 
                // Upload the document to S3 and save the metadata to Prisma
                                    // file,    document_type, applicant_id, document_name,                  geo_lat, geo_long
                let document_1 = await this.ocr_document_api(image_1_, document_type, applicant_id, `${uuidv4()}-id_proof_photos_ocr`, geo_lat, geo_long,true);
                let document_2;
                if (document_1?.error) {
                    doc_api_verify_response_ = {
                        error: document_1?.error,
                        document_type: document_1?.document_type
                    }
                }

}

else{


                let document_1 = await this.ocr_document_api(image_2_, document_type, applicant_id, `${uuidv4()}-selected_address_proof_ocr`, geo_lat, geo_long,true);
                let document_2;
 
                if (document_1?.error) {
                    doc_api_verify_response_ = {
                        error: document_1?.error,
                        document_type: document_1?.document_type
                    }
                }


}

if( doc_api_verify_response_?.error == true){
return res.json({
                "error": doc_api_verify_response_?.error,
                "document_type": doc_api_verify_response_?.document_type
})
 
}


            // File quantity check
            if(document_type === "VOTER" && req.files.length < 2){
                return res.status(400).send({message: 'Two files are required for VOTER ID.'});
            }
            if(document_type === "DL" && req.files.length < 2){
                return res.status(400).send({message: 'Two files are required for Driving License.'});
            }
            if(document_type === "PASSPORT" && req.files.length > 2){
                return res.status(400).send({message: 'Two files are required for Passport.'});
            }
            if(document_type === "PAN" && req.files.length > 1){
                return res.status(400).send({message: 'One file is required for PAN.'});
            }
 
 
            const files = req.files;
            let image_1 = files[0];
            let image_2 = files[1];
 
            let _document_type = document_type; // Storing the original document type for using it inside the priority switch case
            switch (document_type) {
                case "PAN":
                    document_type = "individualPan"
                    image_1 = files[0];
                    image_2 = image_1;
                    break;
                case "DL":
                    document_type = "drivingLicence"
                    break;
                case "VOTER":
                    document_type = "voterid" // <--- NOW SEE THIS  WHEN I DO THIS IT WORKS
                    break;
                case "PASSPORT":
                    document_type = "passport"
                    break;
                default:
                    throw new Error("Invalid Document Type");
                    break;
            }
 
 
 
            let applicant = await prisma.ApplicantDetail.findUnique({
                where: {
                    id: Number(applicant_id)
                },
            });
            if(!applicant || applicant.length === 0) res.status(400).json({ message: 'No applicant data found' });
 
            let personal = await prisma.PersonalDetail.findUnique({
                where: {
                    applicant_id: Number(applicant_id)
                },
            });
            if(!personal || personal.length === 0) res.status(400).json({ message: 'No personal data found' });
 
 
            let lead = await prisma.Lead.findUnique({
                where: {
                    id: applicant.lead_id
                },
            });
            if(!lead || lead.length === 0) res.status(400).json({ message: 'No lead data found' });
 
            let address = await prisma.AddressDetail.findUnique({
                where: {
                    applicant_id: Number(applicant_id)
                },
            });
            if(!address || address.length === 0) res.status(400).json({ message: 'No address data found' });
 
            let work_income = await prisma.WorkIncomeDetail.findFirst({
                where: {
                    applicant_id: Number(applicant_id)
                },
            });
            if(!work_income || work_income.length === 0) res.status(400).json({ message: 'No work_income data found' });
 
           
            // Image Creation API
            let image_creation_1_response;
           
            let image_creation_2_response;

            let doc_api_verify_response;
 
            // Call the Identity Creation API
            let identity_creation_response;

            //BCP switch condition to be added here ***
           
            //const blob = new Blob([image_1.buffer], { type: image_1.mimetype });

            const blob = new Blob([files[0].buffer], { type: files[0].mimetype });   // new change


            let id_type_hyperverge;

            if(document_type == "individualPan") id_type_hyperverge = 'pan'
            if(document_type == "drivingLicence") id_type_hyperverge = 'dl'
            if(document_type == "passport") id_type_hyperverge = 'passport'
            if(document_type == "voterid") id_type_hyperverge = 'voterid'



            let ocrForm = new FormData();
            ocrForm.append('image',blob, files[0].originalname)
            ocrForm.append('countryId','ind')
            ocrForm.append('documentId',id_type_hyperverge)
            ocrForm.append('expectedDocumentSide','front')

            // try{
            //     let ocr_response_hyperverge = await this.ocr_api_hyperverge(ocrForm)

            //     console.log("HYPERVERGE RESP",ocr_response_hyperverge)
            // }
            // catch(err) {
            //     console.log("error",err)
            // } 



            const santize_execute = [sanitize_json,sanitize_hyperverge]

            let validTypeId;

            const random_check = await prisma.ThirdPartyApiCollection.findMany({
                where:{
                    type:'OCR',
                    random:true
                }
            })

            if(random_check?.length) {
                const randomIndex = Math.floor(Math.random() * random_check.length);
                validTypeId = random_check[randomIndex].type_id
            }

            else {

                console.log("executed")

                const single_api = await prisma.ThirdPartyApiCollection.findFirst({
                    where:{
                        type:'OCR',
                        status:true
                    }
                })

                    validTypeId = single_api?.type_id

                
            }
 
            // Call OCR

            let ocr_response;
    

            if(validTypeId == 0) {

                image_creation_1_response  = await this.ocr_secure_upload_api({
                    file: image_1, // Adjust based on how your API expects the file
                    ttl: "30 mins",
                },{applicant_id: applicant_id, document_type: document_type, field_name: field_name});


            image_creation_2_response  = await this.ocr_secure_upload_api({
                    file: image_2, // Adjust based on how your API expects the file
                    ttl: "30 mins",
                },{applicant_id: applicant_id, document_type: document_type, field_name: field_name});


            identity_creation_response   = await this.ocr_identity_creation_api({
                    "type"          :   document_type,
                    "callbackUrl"   :   process.env.OCR_CALLBACK_URL, // - put this in environment variable
                    "email"         :   process.env.OCR_CALLBACK_EMAIL,   // - put this in environment variable
                    "images"        :   [
                        image_creation_1_response.data.file.directURL,
                        image_creation_2_response.data.file.directURL
                    ]
                },{applicant_id: applicant_id, document_type: document_type, field_name: field_name});



                ocr_response = await this.ocr_api({
                    "service"       :   "Identity",
                    "itemId"        :   identity_creation_response.data.id,
                    "task"          :   "autoRecognition",
                    "accessToken"   :   identity_creation_response.data.accessToken,
                    "essentials"    :   {}
                },{applicant_id: applicant_id, document_type: document_type, field_name: field_name});
            }

            else {
                ocr_response = await this.ocr_api_hyperverge(ocrForm)


                console.log("FRESH OCR",JSON.stringify(ocr_response.data.result))
            }
 
 
            // Sanitize the OCR response
            const regex_mapper = {
                dob         :   {check: /[^0-9-\/\s]/g, default: ""},                                 // dob allow number and - and / and space
                birthDate   :   {check: /[^0-9-\/\s]/g, default: ""},                                 // dob allow number and - and / and space
                pincode     :   {check: /[^0-9]/g, default: ""},                                      // Only allow numbers for pincode
                address     :   {check: /^[a-zA-Z0-9\\/-\s,.]+$/, default: ""},                       // allow few special characters
                // gender      :   {check: /^[a-zA-Z]+$/, default: ""},                                  // only allow alphabets
            };
            

            console.log("TYPEID",validTypeId)
            ocr_response.data = santize_execute[validTypeId](ocr_response.data, regex_mapper);

            if(validTypeId !== 0) {
                ocr_response = structureChangeHypervage(ocr_response);


                console.log("STRUCTURIZED RESPONSE",JSON.stringify(ocr_response?.data.response?.result))

                if((!ocr_response?.data?.response?.result?.address || ocr_response?.data?.response?.result?.length?.address == 0) && document_type !== "individualPan") {

            let ocrForm_back = new FormData();
            ocrForm.append('image',blob, image_2.originalname)
            ocrForm.append('countryId','ind')
            ocrForm.append('documentId',id_type_hyperverge)
            ocrForm.append('expectedDocumentSide','front')

                    // const second_api = await this.ocr_api_hyperverge(ocrForm_back);    //FALL HERE


                    // if(second_api?.data?.result?.details?.[0]?.["fieldsExtracted"]?.address?.value?.length) {

                    //     ocr_response.data.response.result.address = second_api?.data?.result?.details?.[0]?.["fieldsExtracted"]?.address?.value;

                    // }

                
                }
            }



            // if ocr response is not between 200 and 300 then return the error
            if(ocr_response?.status < 200 || ocr_response?.status >= 300) {
                
                throw new Error("OCR API failed to respond");

            }
           
           
            // Update the ocr count and ocr data
            if(field_name === "id_type"){
                // Initialize OCR count and data if not already present
                let id_type_ocr_count = applicant.id_type_ocr_count ? {...applicant.id_type_ocr_count} : {};
                let id_type_ocr_data = applicant.id_type_ocr_data ? {...applicant.id_type_ocr_data} : {};
           
                // Check if the document type has been processed before
                // If not, initialize count to 0 and data to an empty array
                if(!id_type_ocr_count.hasOwnProperty(_document_type)){
                    id_type_ocr_count[_document_type] = 0;
                    id_type_ocr_data[_document_type] = [];
                }
           
                // Update OCR count for the specific document type
                id_type_ocr_count[_document_type] += 1;
                // Append the new OCR data response for the specific document type
                id_type_ocr_data[_document_type] = ocr_response.data;
           
                // Prepare the updated data object for database update
                let update_data = {
                    id_type_ocr_count: id_type_ocr_count,
                    id_type_ocr_data: id_type_ocr_data,
                    id_type_ocr_latest: _document_type,
                };
               
                // Perform the database update operation
                applicant = await prisma.ApplicantDetail.update({
                    where: {
                        id: Number(applicant_id)
                    },
                    data: update_data
                });
            } else if(field_name === "selected_address_proof"){
                // Initialize OCR count and data if not already present
                let selected_address_proof_ocr_count = applicant.selected_address_proof_ocr_count ? {...applicant.selected_address_proof_ocr_count} : {};
                let selected_address_proof_ocr_data = applicant.selected_address_proof_ocr_data ? {...applicant.selected_address_proof_ocr_data} : {};
           
                // Check if the document type has been processed before
                // If not, initialize count to 0 and data to an empty array
                if(!selected_address_proof_ocr_count.hasOwnProperty(_document_type)){
                    selected_address_proof_ocr_count[_document_type] = 0;
                    selected_address_proof_ocr_data[_document_type] = [];
                }
           
                // Update OCR count for the specific document type
                selected_address_proof_ocr_count[_document_type] += 1;
                // Append the new OCR data response for the specific document type
                selected_address_proof_ocr_data[_document_type] = ocr_response.data;
           
                // Prepare the updated data object for database update
                let update_data = {
                    selected_address_proof_ocr_count: selected_address_proof_ocr_count,
                    selected_address_proof_ocr_data: selected_address_proof_ocr_data,
                    selected_address_ocr_latest: _document_type,
                };
           
                // Perform the database update operation
                applicant = await prisma.ApplicantDetail.update({
                    where: {
                        id: Number(applicant_id)
                    },
                    data: update_data
                });
            }
 
 
            // Make a function that will check ocr response for all document based on regex filter
            // if the response is not correct then return the error
            let ocr_res_checker = await this.ocr_response_checker(ocr_response, _document_type);  //&HERE
 
           
            console.log("date of birth check",ocr_response?.data?.response?.result)
            // console.log("check invalid address",ocr_response?.data?.response?.result?.splitAddress?.addressLine)
 
            let address_valid = {address:ocr_response?.data?.response?.result?.summary?.splitAddress?.addressLine,isValidAddress:false}
           
            if(address_valid.address){
                address_valid.isValidAddress = isValidAddress(address_valid?.address)
                console.log("valid",address_valid.isValidAddress)
            }
 
            console.log(ocr_res_checker)
            if (ocr_res_checker === false){
                console.log("Singzy OCR API FAILED: Null or Incorrect ID Number was responded back.")                
                throw new Error("Singzy OCR API FAILED: Null or Incorrect ID Number was responded back.");
            }
 
            
            else if(address_valid?.address?.length > 0 && address_valid?.isValidAddress == false){
                console.log("ERROR IN Address>>>>")
                throw new Error("Invalid Address");
            }           

            
            let dob_exists = {birthDate:ocr_response?.data?.response?.result?.dob,isValid:false}

            if(dob_exists?.birthDate?.length>0) {
                console.log("BIRTH DATE EXISTS")
                dob_exists.isValid = isValidDob(dob_exists?.birthDate)
            }


             if(dob_exists?.birthDate?.length>0 && dob_exists?.isValid == false) {
                console.log("ERROR IN DOB>>>>");
                throw new Error("Invalid Date of Birth");

             }
 
           
            // Upload the document to S3 and save the metadata to Prisma
            // I have implemented the code in a if else and not in a fuction because in future both cases can be handled differently
            if(field_name === 'id_type' ){
 
                // Upload the document to S3 and save the metadata to Prisma
                                    // file,    document_type, applicant_id, document_name,                  geo_lat, geo_long
                let document_1 = await this.ocr_document_api(image_1, _document_type, applicant_id, `${uuidv4()}-id_proof_photos_ocr`, geo_lat, geo_long);
                let document_2;
                if (document_1?.error) {
                    doc_api_verify_response = {
                        error: document_1?.error,
                        document_type: document_1?.document_type
                    }
                }
               
 
                let meta = applicant.document_meta;
 
                // check if id_proof_photos key exists or not, if no then assign an empty array.
                if(!meta.hasOwnProperty('id_proof_photos'))
                    meta['id_proof_photos'] = [];
               
                meta['id_proof_photos'].push(document_1?.document)
               
                if(_document_type === "VOTER" || _document_type === "DL" || _document_type === "PASSPORT"){
                    document_2 = await this.ocr_document_api(image_2, _document_type, applicant_id, `${uuidv4()}-id_proof_photos_ocr`, geo_lat, geo_long);
                    meta['id_proof_photos'].push(document_2?.document)
                    if (document_2?.error) {
                    doc_api_verify_response = {
                        error: document_2?.error,
                        document_type: document_2?.document_type
                    }
                }
                }
 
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
                let document_1 = await this.ocr_document_api(image_1, _document_type, applicant_id, `${uuidv4()}-selected_address_proof_ocr`, geo_lat, geo_long);
                let document_2;
 
                let meta = applicant.document_meta;
                if (document_1?.error) {
                    doc_api_verify_response = {
                        error: document_1?.error,
                        document_type: document_1?.document_type
                    }
                }
 
                // check if id_proof_photos key exists or not, if no then assign an empty array.
                if(!meta.hasOwnProperty('address_proof_photos'))
                    meta['address_proof_photos'] = [];
               
                meta['address_proof_photos'].push(document_1?.document)
               
                if(_document_type === "VOTER" || _document_type === "DL" || _document_type === "PASSPORT"){
                    document_2 = await this.ocr_document_api(image_2, _document_type, applicant_id, `${uuidv4()}-selected_address_proof_ocr`, geo_lat, geo_long);
                    meta['address_proof_photos'].push(document_2?.document)
                    if (document_2?.error) {
                    doc_api_verify_response = {
                        error: document_2?.error,
                        document_type: document_2?.document_type
                    }
                }
                }
 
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
 
 
 
           
            // 1. PAN
            // 2. DL
            // 3. VOTER
            // 4. PASSPORT
           
           
            // // Data population from ocr to fields
            // try{
            //     // Run data population from ocr on id_type if the latest ocr is not null
            //     if(applicant.id_type_ocr_latest !== null || applicant.selected_address_ocr_latest !== null){
            //         await this.populate_ocr_data_to_fields(applicant, field_name);
            //     }
            // }catch(error){
            //     throw new Error("Error in populating ocr data to fields");
            // }
 
            // // Once fields are properly populated then update the status of the ocr
            // let status_data
            // if(field_name == 'id_type'){
            //     status_data = {
            //         id_type_ocr_status : true ,

            //     };
            // }
            // else{
            //     status_data = { 
            //         selected_address_ocr_status : true,
            //     };
            // }
            // applicant = await prisma.ApplicantDetail.update({
            //     where: {
            //         id : Number(applicant_id)
            //     },
            //     data: status_data
            // })
 
 
            // lead = await this.full_lead_data(applicant.lead_id);
 
            res.json({
                "image_creation_1_response": image_creation_1_response?.data,
                "image_creation_2_response": image_creation_2_response?.data,
                "identity_creation_response": identity_creation_response?.data,
                "ocr_response": ocr_response.data,
                // "full_lead": lead,
                "id_number":ocr_response.data?.response?.result?.epicNumber,
                "error": doc_api_verify_response?.error,
                "document_type": doc_api_verify_response?.document_type
            });
        } catch (error) {

            const errorResponse = {
                result: {
                    error: error?.result?.error,
                    summary: error?.result?.summary || { action: "fail", details: [] },
                },
                status: error?.status || "failure",
                metadata: error?.metadata || {},
                statusCode: error?.statusCode || 500,
                message:error?.message
            };
        
            res?.status(errorResponse.statusCode)?.json(errorResponse);
            // next(error);
        }
    }

    async runPopulateOCR(req, res) {
     try {
     const applicant_id = req.params.id; 
     const {field_name} = req.body; 

     let applicant = await prisma.ApplicantDetail.findUnique({
                where: {
                    id: Number(applicant_id)
                },
            });


    if (!applicant) {
      return res.status(404).json({ message: "Applicant not found" });
    }
     try{
                if(applicant.id_type_ocr_latest !== null || applicant.selected_address_ocr_latest !== null){
                    await this.populate_ocr_data_to_fields(applicant, field_name);
                }
            }catch(error){
                throw new Error("Error in populating ocr data to fields");
            }

    let status_data;
    if (field_name == "id_type") {
      status_data = { id_type_ocr_status: true };
    } else {
      status_data = { selected_address_ocr_status: true };
    }

    applicant = await prisma.ApplicantDetail.update({
      where: { id: Number(applicant_id) },
      data: status_data,
    });
    const lead = await this.full_lead_data(applicant.lead_id);
    res.json({
      message: "OCR data populated successfully",
      full_lead: lead,
    });
  } catch (error) {
    console.error("Populate OCR error:", error);
    res.status(500).json({ message: "Failed to populate OCR data" });
  }
}
async runRejectOCR(req, res) {
    const applicant_id = req.params.id; 
    const { field_name } = req.body; 

    let applicant = await prisma.ApplicantDetail.findUnique({
        where: {
            id: Number(applicant_id)
        },
    });

    if (!applicant) {
        return res.status(404).json({ message: "Applicant not found" });
    }

    let metaKey = null;
    if (field_name === "id_type") {
        metaKey = "id_proof_photos";
    } else if (field_name === "address_type" || field_name === "selected_address_proof") {
        metaKey = "address_proof_photos";
    }

    if (metaKey && applicant.document_meta && Array.isArray(applicant.document_meta[metaKey])) {
        applicant.document_meta[metaKey] = applicant.document_meta[metaKey].map(item => ({
            ...item,
            active: false
        }));

        await prisma.ApplicantDetail.update({
            where: { id: Number(applicant_id) },
            data: { document_meta: applicant.document_meta }
        });
    }

    const updatedDocuments = await prisma.UploadDocument.updateMany({
        where: {
            applicant_id: Number(applicant_id)
        },
        data: {
            active: false
        }
    });

    if (updatedDocuments.count === 0) {
        return res.status(404).json({ message: "No documents found to update in UploadDocument" });
    }

    return res.json({ message: "Document meta and UploadDocument updated successfully" });
}


}


const RouterInstance        = new MainRouter(model_test);
const Router                = RouterInstance.getRouter();
module.exports              = Router;
