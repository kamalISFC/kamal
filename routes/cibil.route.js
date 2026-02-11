const express       =   require ('express')
const axios         =   require('axios');
const he            =   require('he');
const { DOMParser } =   require('xmldom');
const router        =   express.Router()
const { S3Client, PutObjectCommand, GetObjectCommand } = require('@aws-sdk/client-s3');

// Prisma
// const   { PrismaClient }    =   require('@prisma/client')
// const   prisma              =   new PrismaClient()

const {prisma,PrismaClient} = require('../prisma/prisma');

const { encrypt, decrypt,eKycApplicantdata,eKycPersonaldata,eKycAddressdata } = require('./crypto_ext'); //EKYC Data Encryption
// Model Setup
const model = prisma.Lead

// CIBIL API URLs and credentials
const CIBIL_TOKEN_URL       = process.env.CIBIL_TOKEN_URL;
const CIBIL_API_URL         = process.env.CIBIL_API_URL;
const CIBIL_DOC_API_URL     = process.env.CIBIL_DOC_API_URL;
const CIBIL_API_KEY         = process.env.CIBIL_API_KEY;


// Create an Axios instance with custom interceptors for logging
const axiosInstanceCIBILTOKEN   = axios.create();
const axiosInstanceCIBIL        = axios.create();
const axiosInstanceCIBILDOC     = axios.create();
const imoniter = require('../service/imoniter')

// Setting up AWS SDK with S3 v3
const s3Client = new S3Client({
    region: process.env.S3_REGION,
    credentials: {
        accessKeyId: process.env.S3_ACCESS_KEY_ID,
        secretAccessKey: process.env.S3_SECRET_ACCESS_KEY
    }
});



// Log Cibil Main
axiosInstanceCIBIL.interceptors.request.use(async(config) => {
    try{
        const data = {
            timestamp       : new Date(),
            endpoint        : config.url,
            method          : config.method,
            
            dump            : config.data,
        }
        const APILog = await prisma.CIBILRequestLog.create({
            data: data
        })
          imoniter.insertdataimoniter('CIBILRequestLog', APILog)
        config.log = APILog;
        return await config;
    }catch(error){
        console.log('Error occured in logging outgoing request to CIBIL: ', error);
        return Promise.reject(error);
    }
    return config;
});

axiosInstanceCIBIL.interceptors.response.use(async (response) => {
    try{
        const data = {
            timestamp               :   new Date(),
            endpoint                :   response.config.url,
            method                  :   response.config.method,
            
            dump                    :   response.data,
            requestLogId            :   Number(response.config.log.id)
        }
        const APILog = await prisma.CIBILResponseLog.create({
            data: data
        })
               imoniter.insertdataimoniter('CIBILResponseLog', APILog)

        return await response;
        
    }catch(error){
        console.log('Error occured in logging incoming response from CIBIL: ', error);
        return Promise.reject(error);
    }
});


// Log Token
axiosInstanceCIBILTOKEN.interceptors.request.use(async(config) => {
    try{
        const data = {
            timestamp       : new Date(),
            endpoint        : config.url,
            method          : config.method,

            dump            : config.data,
        }
        const APILog = await prisma.CIBILRequestLog.create({
            data: data
        })
               imoniter.insertdataimoniter('CIBILRequestLog', APILog)
        config.log = APILog;
        return await config;
    }catch(error){
        console.log('Error occured in logging outgoing request to CIBIL TOKEN: ', error);
        return Promise.reject(error);
    }
    return config;
});

axiosInstanceCIBILTOKEN.interceptors.response.use(async (response) => {
    try{
        const data = {
            timestamp               :   new Date(),
            endpoint                :   response.config.url,
            method                  :   response.config.method,
            
            dump                    :   response.data,
            requestLogId            :   Number(response.config.log.id)
        }
        const APILog = await prisma.CIBILResponseLog.create({
            data: data
        })

               imoniter.insertdataimoniter('CIBILResponseLog', APILog)
        return await response;
        
    }catch(error){
        console.log('Error occured in logging incoming response from CIBIL TOKEN: ', error);
        return Promise.reject(error);
    }
})

// Log Cibil Doc
axiosInstanceCIBILDOC.interceptors.request.use(async(config) => {
    try{
        const data = {
            timestamp       : new Date(),
            endpoint        : config.url,
            method          : config.method,
            
            dump            : config.data,
        }
        const APILog = await prisma.CIBILRequestLog.create({
            data: data
        })
               imoniter.insertdataimoniter('CIBILRequestLog', APILog)
        config.log = APILog;
        return await config;
    }catch(error){
        console.log('Error occured in logging outgoing request to CIBIL DOC: ', error);
        return Promise.reject(error);
    }
});

axiosInstanceCIBILDOC.interceptors.response.use(async (response) => {
    try{
        const data = {
            timestamp               :   new Date(),
            endpoint                :   response.config.url,
            method                  :   response.config.method,
            
            dump                    :   response.data,
            requestLogId            :   Number(response.config.log.id)
        }
        const APILog = await prisma.CIBILResponseLog.create({
            data: data
        })
               imoniter.insertdataimoniter('CIBILResponseLog', APILog)

        return await response;
        
    }catch(error){
        console.log('Error occured in logging incoming response from CIBIL DOC: ', error);
        return Promise.reject(error);
    }
})


const validateCityName = (city) => {
    // Replace underscores with hyphens
    const replacedUnderscore = city.replace(/_/g, '-');

    // remove the special characters if any

    const cleanedCity = replacedUnderscore.replace(/[^A-Za-z.,\- ]+/g, '');

    //const cleanedCity = replacedUnderscore.replace(/[^A-Za-z0-9.,\- ]+/g, '');

    return cleanedCity;
};



const Regex = {

  pan:/^[A-Z]{5}[0-9]{4}[A-Z]$/,

  email:/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/,

  dob:/^\d{4}-\d{1,2}-\d{1,2}$/

}

// dob check if under 18 dont pass it to cobil body

  const isEighteenOrAbove = (date) => {

    if(Regex.dob.test(date) == false) {

        return false;
    }

    const today = new Date();
    const [year, month, day] = date.split('-').map(Number);

    // check for non zero year ** case 0077

    if (year < 1 || year > 9999 || year?.toString()?.length !== 4 ) {
        return false;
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
      return false;
    }
  
    // Check maximum age (65 and below)
    if (
      age > MAX_ALLOWED_AGE ||
      (age === MAX_ALLOWED_AGE && (monthDifference > 0 || (monthDifference === 0 && dayDifference > 0)))
    ) {
  
      console.log("AGE><__",age)
      return {code:1,status:false}
    }
  
    return true;
  
  }


const checkValidAddress = (address,city) => {

    
    let validAddress = address.replace(/[^a-zA-Z0-9]/g, ' ');

    if(validAddress?.length >=3){
        return validAddress
    }

    if(city?.length == 0 || city == "" || !city) return ""

    return `${validAddress} ${city.replace(/_/g, '-')}`
}


const validateName = (firstName,lastName,type) => {

    let editedName;

    if(type == 0){

        if((!firstName || firstName?.length == 0 || firstName == "")) return ""

        editedName = firstName.replace(/[^a-zA-Z+]/g, '');

        if(editedName?.length < 3 && (lastName || lastName?.length >0 || lastName !== null)) {

            // check if last name exists or not

            editedName =  lastName.replace(/[^a-zA-Z+]/g, '');

            return editedName;

        }

        return editedName;
    }



    editedName = firstName.replace(/[^a-zA-Z+]/g, '');


    if(editedName?.length < 3 && (lastName || lastName?.length >0 || lastName !== null)) {

        return editedName;

    }


    if((!lastName || lastName?.length == 0 || lastName == "")) return "";

    editedName = lastName.replace(/[^a-zA-Z+]/g, '');

    return editedName;

    // if(!name || name?.length == 0 || name == "") return ""
    // return name.replace(/[^a-zA-Z+]/g, '');

  };




// Generate CIBIL Token 
const generateToken = async () => {
    let access_token;

    return new Promise(function(res){
        // Trigger Access Token
        axiosInstanceCIBILTOKEN
            .post(CIBIL_TOKEN_URL,{},{
                headers: {
                    "Authorization":`${process.env.CIBIL_TOKEN_AUTH}`,
                    "Content-Type": "application/x-www-form-urlencoded",
                }
            })
            .then((response) => {
                access_token = response.data.access_token;
                res(access_token)
            })
            .catch(async (error) => {
                console.log('***** ERROR in CIBIL TOKEN *****')
                console.log(error)
                console.log('***************************')
                const data = {
                    timestamp               :   new Date(),
                    endpoint                :   error.response.config.url,
                    method                  :   error.response.config.method,
                    
                    dump                    :   error.message,
                    requestLogId            :   Number(error.response.config.log.id)
                }
                const APILog = await prisma.CIBILResponseLog.create({
                    data: data
                })
                throw error;
            });

    })
}

// CIBIL API
const cibil_api = (access_token, cibil_body) => {
    return new Promise(function(res){

        // Trigger CIBIL API
        axiosInstanceCIBIL
            .post(CIBIL_API_URL,cibil_body,{
                headers: {
                    "Authorization": access_token,
                    "x-api-key": CIBIL_API_KEY,
                }
            })
            .then((response) => {
                res(response)
            })
            .catch(async (error) => {
                console.log('***** ERROR in CIBIL *****')
                console.log(error)
                console.log('***************************')
                const data = {
                    timestamp               :   new Date(),
                    endpoint                :   error.response.config.url,
                    method                  :   error.response.config.method,
                    
                    dump                    :   error.message,
                    requestLogId            :   Number(error.response.config.log.id)
                }
                const APILog = await prisma.CIBILResponseLog.create({
                    data: data
                })
                // throw error;

                
                const customError =  {
                    message: error?.message,
                    status: error?.response?.status || 500,
                };
            
                console.log(customError); 
                console.log("***************************");
            
                res(customError); // Send the clean error body back to the parent
            });
    })
}

// CIBIL DOC API 
const cibil_doc_api = (access_token, cibil_doc_body) => {
    return new Promise(function(res){
        // Trigger CIBIL API
        axiosInstanceCIBILDOC
            .post(CIBIL_DOC_API_URL, cibil_doc_body, {
                headers: {
                    "Authorization":access_token,
                    "x-api-key": `${process.env.CIBIL_DOC_XAPI_KEY}`,
                }
            })
            .then((response) => {
                res(response)
            })
            .catch(async (error) => {
                console.log('***** ERROR in CIBIL DOC *****')
                console.log(error)
                console.log('***************************')
                const data = {
                    timestamp               :   new Date(),
                    endpoint                :   error.response.config.url,
                    method                  :   error.response.config.method,
                    
                    dump                    :   error.message,
                    requestLogId            :   Number(error.response.config.log.id)
                }
                const APILog = await prisma.CIBILResponseLog.create({
                    data: data
                })
                throw error;
            });
    })
}



// Validate Single Object
router.post('/:id', async (req, res, next) => {
    try {
        // Get Applicant Details
        const { id } = req.params;
        let object = await prisma.PersonalDetail.findFirst({
            where: {
                applicant_id: Number(id)
            }
        });
        if (!object || object.length === 0) throw Error('No Personal Detail data found for this applicant.');
        
        
        let applicant_data = await prisma.ApplicantDetail.findUnique({
            where: {
                id: object.applicant_id,
                is_deleted: false,
            }
        });
        if (!applicant_data || applicant_data.length === 0) throw Error('No Applicant data found for this applicant.');

        let work_income_detail = await prisma.WorkIncomeDetail.findFirst({
            where: {
                applicant_id: object.applicant_id
            }
        });
        if (!work_income_detail || work_income_detail.length === 0) throw Error('No Work Income Detail data found for this applicant.');

        

        let address_detail = await prisma.AddressDetail.findUnique({
            where: {
                applicant_id: object.applicant_id
            }
        });
        if (!address_detail || address_detail.length === 0) throw Error('No Address data found for this applicant.');



        let lead = await prisma.Lead.findUnique({
            where: {
                id: applicant_data.lead_id
            }
        });
        if (!lead || lead.length === 0) throw Error('No Lead data found for this applicant.');

        if(applicant_data?.is_ekyc_verified == true || (applicant_data?.ekyc_data!=null && applicant_data?.ekyc_data?.err==false && applicant_data?.is_ekyc_verified)){

            applicant_data=eKycApplicantdata(applicant_data);
            object=eKycPersonaldata(object);
            address_detail=eKycAddressdata(address_detail);

        }
        
        // Get State Code
        let state_pin =   await prisma.StatePin.findFirst({
            where   :   {
                pincode : Number(address_detail.current_pincode)
            }
        })  


        // Get State Code - Permanent
        let additional_state_pin;
        try{
            additional_state_pin =   await prisma.StatePin.findFirst({
                where   :   {
                    pincode : Number(address_detail.additional_pincode)
                }
            })
        }catch(error){
            additional_state_pin = "";
        }



        const current_city = address_detail?.current_city || state_pin?.city

        const additional_city = address_detail?.additional_city || additional_state_pin?.city




        // Convert object.date_of_birth yyyy-mm-dd to dd-mm-yyyy
        //object.date_of_birth    =   applicant_data.date_of_birth.split("-").reverse().join("-");
        //let dob                 =   object.date_of_birth.replace(/-/g, "");
        let dob = applicant_data.date_of_birth // Example input

        // Split the date into components
        let dateParts = dob.split("-");
        
        // Pad month and day with leading zeros if necessary
        let year = dateParts[0];
        let month = String(dateParts[1]).padStart(2, '0'); // Ensures month is two digits
        let day = String(dateParts[2]).padStart(2, '0'); // Ensures day is two digits
        
        // Combine back into the desired format
        dob = `${year}-${month}-${day}`;

        // logic to check if the users dob is under 18 or not
        
        let validDob = isEighteenOrAbove(dob);

        if(validDob == true){
        dob = dob.split("-").reverse().join("-").replace(/-/g, "");
        }
        else{
        dob = "";
        }
        // Change ID Type values as per CIBIL API
        switch(object.id_type){
            case "PAN":
                object.id_type = "PAN";
                break;
            case "Voter ID":
                object.id_type = "Voter_Card";
                break;
            case "Passport":
                object.id_type = "Passport_No";
                break;
            case "Driving license":
                object.id_type = "Drv_Licn";
                break;
            default:
                object.id_type = "null";
                object.id_number = "null";
                break;
        }

        // Change Address Proof values as per CIBIL API
        switch(object.selected_address_proof){
            case "PAN":
                object.selected_address_proof = "PAN";
                break;
            case "Voter ID":
                object.selected_address_proof = "Voter_Card";
                break;
            case "Passport":
                object.selected_address_proof = "Passport_No";
                break;
            case "Driving license":
                object.selected_address_proof = "Drv_Licn";
                break;
            default:
                object.selected_address_proof   = "null";
                object.address_proof_number     = "null";
                break;
        }

        let gender = object.gender;
        switch(object.gender){
            case "Male":
                break;
            case "Female":
                break;
            case "Third Gender":
                gender = "Transgender"
        }

        let cibil_body = {
            "tranid": String(applicant_data.id),
            "data": {
                "applicantType": "",
                "applicantFirstName": validateName(applicant_data.first_name,applicant_data.last_name,0),
                "applicantMiddleName": applicant_data.middle_name,
                "applicantLastName": validateName(applicant_data.first_name,applicant_data.last_name,1),
                "dateOfBirth": dob,
                "gender": gender,
                "emailAddress": object.email,
                "nomineeRelation": "",
                "nomineeName": "",
                "memberRelationType4": "",
                "memberRelationName4": "",
                "memberRelationType3": "",
                "memberRelationName3": "",
                "memberRelationType2": "",
                "memberRelationName2": "",
                "memberRelationType1": "",
                "memberRelationName1": "",
                "keyPersonRelation": "",
                "keyPersonName": "",
                "memberOtherId3": "",
                "memberOtherId3Type": "",
                "memberOtherId2": "",
                "memberOtherId2Type": "",
                "memberOtherId1": "",
                "memberOtherId1Type": "",
                "cibilBureauFlag": "False",
                "dSTuNtcFlag": "",
                "iDVerificationFlag": "",
                "mFIBureauFlag": "",
                "nTCProductType": "",
                "consumerConsentForUIDAIAuthentication": "",
                "mFIEnquiryAmount": "",
                "mFILoanPurpose": "",
                "mFICenterReferenceNo": "",
                "mFIBranchReferenceNo": "",
                "formattedReport": "",
                "companyName": "",
                "amount": lead.applied_amount,
                "gSTStateCode": (state_pin.state_code).toString().padStart(2, '0'),
                "telephones": [
                    {
                        "telephoneExtension": "",
                        "telephoneNumber": applicant_data.mobile_number,
                        "telephoneType": ""
                    }
                ],
                "identifiers": [
                    // {
                    //     "idNumber": object.id_number,
                    //     "idType": object.id_type, 
                    // },
                    // {
                    //     "idNumber": object.address_proof_number,
                    //     "idType": object.selected_address_proof, 
                    // }
                    
                ],
                "accounts": [
                    {
                        "accountNumber": ""
                    }
                ],

                //checkValidAddress(address_detail.current_flat_no_building_name,current_city)

                //address_detail.current_flat_no_building_name ? address_detail.current_flat_no_building_name : ""
                "addresses": [
                    {
                        "addressLine1": address_detail.current_flat_no_building_name?checkValidAddress(address_detail.current_flat_no_building_name,current_city):"",
                        "addressLine2": address_detail.current_street_area_locality ?checkValidAddress(address_detail.current_street_area_locality,current_city) : address_detail.current_flat_no_building_name?checkValidAddress(address_detail.current_flat_no_building_name,current_city):"",
                        "addressLine3": address_detail.current_town ? address_detail.current_town : "",
                        "addressLine4": address_detail.current_landmark ? address_detail.current_landmark : "",
                        "addressLine5": "",
                        "addressType": "Current",
                        "city": current_city? validateCityName(current_city) : "",
                        "pinCode": address_detail.current_pincode ? address_detail.current_pincode : "",
                        "residenceType": "",// address_detail.current_type_of_residence ? address_detail.current_type_of_residence : "",
       
			//"residenceType": address_detail.current_type_of_residence ? address_detail.current_type_of_residence : "",
                        "stateCode": state_pin ? (state_pin.state_code).toString().padStart(2, '0') : ""
                    },
                    {
                        "addressLine1": address_detail.additional_flat_no_building_name?checkValidAddress(address_detail.additional_flat_no_building_name,additional_city):"",
                        "addressLine2": address_detail.additional_street_area_locality?checkValidAddress(address_detail.additional_street_area_locality,additional_city):address_detail.additional_flat_no_building_name?checkValidAddress(address_detail.additional_flat_no_building_name,additional_city):"",
                        "addressLine3": address_detail.additional_town,
                        "addressLine4": address_detail.additional_landmark,
                        "addressLine5": "",
                        "addressType": "Permanent",
                        "city": additional_city?validateCityName(additional_city):"",
                        "pinCode": address_detail.additional_pincode,
                        "residenceType": "",// address_detail.additional_type_of_residence ? address_detail.additional_type_of_residence : "",
                  
			// "residenceType": address_detail.additional_type_of_residence ? address_detail.additional_type_of_residence : "",
                        "stateCode": additional_state_pin ? (additional_state_pin.state_code).toString().padStart(2, '0') : ""
                    },
                ]
            }
        }


let updated_addresses = cibil_body?.data?.addresses || [];

if (updated_addresses?.length) {
  for (const address of updated_addresses) {
    let line1 = address?.addressLine1 || "";
    let line2 = address?.addressLine2 || "";
    let line3 = address?.addressLine3 || "";

    if (line1.length > 40) {
      const overflow = line1.slice(40);
      const combinedLine2 = overflow + line2; // prepend

      if (combinedLine2.length <= 40) {
        line2 = combinedLine2;
      } else {
        line3 = overflow + line3; // fixed: assign to line3
      }

      line1 = line1.slice(0, 40);
    }

    if (line2.length > 40) {
      const line2Overflow = line2.slice(40);
      line2 = line2.slice(0, 40);
      line3 = line2Overflow + line3; // prepend overflow too if desired
    }

    address.addressLine1 = line1.slice(0, 40);
    address.addressLine2 = line2.slice(0, 40);
    address.addressLine3 = line3.slice(0, 40);
  }
}

cibil_body.data.addresses = updated_addresses;
        // {
        //     "idNumber": object.id_number,
        //     "idType": object.id_type, 
        // },
        // {
        //     "idNumber": object.address_proof_number,
        //     "idType": object.selected_address_proof, 
        // }

        // Check conditions for Adhaar cases **

        if(object.id_number !== "null" && object.id_type !== "null"){

            // exception for PAN

            let id_number = object?.id_number;

            if(object.id_type == "PAN" && (object?.id_number == "null" || object?.id_number?.length == 0 || object?.id_number == "" || !object?.id_number)){

                id_number = work_income_detail?.pan_number || ""
            }
            cibil_body.data.identifiers.push({
                "idNumber": id_number,
                "idType": object.id_type, 
            });


        }

        if(object.address_proof_number !== "null" && object.selected_address_proof !== "null"){
            cibil_body.data.identifiers.push({
                "idNumber": object.address_proof_number,
                "idType": object.selected_address_proof, 
            })
        }


        let pan_found = false;

        const identifiers = cibil_body.data.identifiers

        for(const ids of identifiers){

            if(ids?.idType == 'PAN'){
                pan_found = true;
            }
        }
        
        work_income_pan_detail = work_income_detail.pan_number ? work_income_detail.pan_number : false;
        // push pan details in cibil body -> data -> identifiers array
     
        if (work_income_pan_detail && pan_found == false){
            cibil_body.data.identifiers.push({
                "idNumber": work_income_pan_detail,
                "idType": "PAN", 
            })
        }

 

        if(cibil_body.data.identifiers == 0){
            cibil_body.data.identifiers.push({
                "idType": "null",
                "idNumber": "null"
              })
        }

        // additional if pan number is missing



                  
        
        console.log("CIBIL BODY")
        console.log(JSON.stringify(cibil_body))

        let access_token    =   await generateToken()
        let cibil_res       =   await cibil_api(access_token, cibil_body);

        let Bureau_File_Bytes

        if(cibil_res?.data?.responseXml){
            Bureau_File_Bytes   =   btoa(cibil_res?.data?.responseXml);
        }

        else {
        Bureau_File_Bytes = JSON.stringify(cibil_res?.data || cibil_res);

        }

        // let Bureau_File_Bytes   =   btoa(cibil_res?.data?.responseXml);

        // if(!Bureau_File_Bytes){
        //     Bureau_File_Bytes = JSON.stringify(cibil_res?.data || cibil_res);
        // }

        let requestXml          =   cibil_res?.data?.requestXml
        let responseXml         =   cibil_res?.data?.responseXml


        let application_id;
        let document_id;

        let cibil_doc_res = null;

        let response_xml_s3_file_paths = null;

        if(responseXml){
        
        // Upload responseXML to S3
        const response_xml_unique_filename    = `CIBIL/${applicant_data.id}_${applicant_data.lead_id}_${new Date().toISOString().replace(/[:.]/g, '-')}.xml`
        const response_xml_params = {
            Bucket          : process.env.S3_BUCKET,
            Key             : response_xml_unique_filename,
            Body            : responseXml,
            ContentType     : 'application/xml'
        };
        // Upload JSON to S3 using v3
        await s3Client.send(new PutObjectCommand(response_xml_params));
        // Construct the URL for the uploaded object
        response_xml_s3_file_paths = {
            url: `https://${process.env.S3_BUCKET}.s3.${process.env.S3_REGION}.amazonaws.com/${response_xml_unique_filename}`,
            fetch_url: `${process.env.PRODUCTION_URL}api/doc/get/${response_xml_unique_filename}`
        };

    


        // extract document id and applcation id from responseXML
         application_id  =   "0";
         document_id     =   "0";
        try{
            const parser            =   new DOMParser();
            let decodedXMLString    =   he.decode(responseXml)
            decodedXMLString        =   he.decode(decodedXMLString)
            const xmlDoc            =   parser.parseFromString(decodedXMLString, 'text/xml');
            document_id             =   xmlDoc.getElementsByTagName('Document')[0].getElementsByTagName('Id')[0].textContent;
            application_id          =   xmlDoc.getElementsByTagName('ApplicationId')[0].textContent;
        }catch(error){
            
            return res.status(500).send({message: "The CIBIL API did not returned a Document ID or Application ID: This can also be due to CIBIL API not returning with a correct responseXML.", response: error, response_data: error.data });
        }


        // Call CIBIL DOC API
        cibil_doc_res = await cibil_doc_api(access_token, {
            "tranid": `PWALO${String(applicant_data.id)}`,
            "data"  :   {
                "applicationId"     : application_id,
                "documentId"        : document_id,
            }
        })

    }
        
        // Update personal data
        const updated_lead = await prisma.PersonalDetail.update({
            where   :   {
                id  :   Number(object.id)
            },
            data: {
                "Bureau_File_Bytes"     :   Bureau_File_Bytes,
                "Bureau_requestXml"     :   requestXml,
                "Bureau_responseXml"    :   responseXml,
                "cibil_application_id"  :   application_id,
                "cibil_document_id"     :   document_id,
                "cibil_doc_requestXml"  :   cibil_doc_res?.data?.requestXml,
                "cibil_doc_responseXml" :   cibil_doc_res?.data?.responseXml,
                "cibil_s3_paths"        :   response_xml_s3_file_paths,
                'bre99_bureau_type'     :   "CIBIL"
            }
        })

        if(!responseXml) throw new Error("Cibil Api Failed")  // in case if request is failed - data will be logged and error will be sent to client ** 23-05

        res.send({
            "cibil_response": cibil_res?.data,
            "cibil_doc_res" : cibil_doc_res?.data,
            "personal_data": updated_lead,
            "cibil_body": cibil_body
        })

    } catch (error) {
        next(error)
    }
})

module.exports = router;
