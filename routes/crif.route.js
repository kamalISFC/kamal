const express = require('express')
const axios = require('axios');
const he = require('he');
const { DOMParser } = require('xmldom');
const router = express.Router()

// Prisma
// const { PrismaClient } = require('@prisma/client');
const { captureRejectionSymbol } = require('nodemailer/lib/xoauth2');
// const prisma = new PrismaClient()
const {prisma,PrismaClient} = require('../prisma/prisma');
const imoniter = require('../service/imoniter')

const { encrypt, decrypt,eKycApplicantdata,eKycPersonaldata,eKycAddressdata } = require('./crypto_ext'); //EKYC Data Encryption
// Model Setup
const model = prisma.Lead

// CRIF API URLs and credentials
const CRIF_TOKEN_URL = process.env.CRIF_TOKEN_URL;
const CRIF_API_URL = process.env.CRIF_API_URL;
const CRIF_DOC_API_URL = process.env.CRIF_DOC_API_URL;
const CRIF_API_KEY = process.env.CRIF_API_KEY;


// Create an Axios instance with custom interceptors for logging
const axiosInstanceCRIFTOKEN = axios.create();
const axiosInstanceCRIF = axios.create();

// Log CRIF Main
axiosInstanceCRIF.interceptors.request.use(async (config) => {
    try {
        const data = {
            timestamp: new Date(),
            endpoint: config.url,
            method: config.method,

            dump: config.data,
        }
        const APILog = await prisma.CRIFRequestLog.create({
            data: data
        })
               imoniter.insertdataimoniter('CRIFRequestLog', APILog)
        config.log = APILog;
        return await config;
    } catch (error) {
        console.log('Error occured in logging outgoing request to CRIF: ', error);
        return Promise.reject(error);
    }
    return config;
});

axiosInstanceCRIF.interceptors.response.use(async (response) => {
    try {
        const data = {
            timestamp: new Date(),
            endpoint: response.config.url,
            method: response.config.method,

            dump: response.data,
            requestLogId: Number(response.config.log.id)
        }
        const APILog = await prisma.CRIFResponseLog.create({
            data: data
        })
               imoniter.insertdataimoniter('CRIFResponseLog', APILog)

        return await response;

    } catch (error) {
        console.log('Error occured in logging incoming response from CRIF: ', error);
        return Promise.reject(error);
    }
});


// Log Token
axiosInstanceCRIFTOKEN.interceptors.request.use(async (config) => {
    try {
        const data = {
            timestamp: new Date(),
            endpoint: config.url,
            method: config.method,

            dump: config.data,
        }
        const APILog = await prisma.CRIFRequestLog.create({
            data: data
        })
               imoniter.insertdataimoniter('CRIFRequestLog', APILog)
        config.log = APILog;
        return await config;
    } catch (error) {
        console.log('Error occured in logging outgoing request to CRIF TOKEN: ', error);
        return Promise.reject(error);
    }
    return config;
});

axiosInstanceCRIFTOKEN.interceptors.response.use(async (response) => {
    try {
        const data = {
            timestamp: new Date(),
            endpoint: response.config.url,
            method: response.config.method,

            dump: response.data,
            requestLogId: Number(response.config.log.id)
        }
        const APILog = await prisma.CRIFResponseLog.create({
            data: data
        })
               imoniter.insertdataimoniter('CRIFResponseLog', APILog)

        return await response;

    } catch (error) {
        console.log('Error occured in logging incoming response from CRIF TOKEN: ', error);
        return Promise.reject(error);
    }
})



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


  const validateCityName = (city) => {
    // Replace underscores with hyphens
    const replacedUnderscore = city.replace(/_/g, '-');

    // remove the special characters if any

    const cleanedCity = replacedUnderscore.replace(/[^A-Za-z.,\- ]+/g, '');

    //const cleanedCity = replacedUnderscore.replace(/[^A-Za-z0-9.,\- ]+/g, '');

    return cleanedCity;
};



// Generate CRIF Token 
const generateToken = async () => {
    let access_token;

    return new Promise(function (res) {
        // Trigger Access Token
        axiosInstanceCRIFTOKEN
            .post(CRIF_TOKEN_URL, {}, {
                headers: {
                    "Authorization": `${process.env.CRIF_TOKEN_AUTH}`,
                    "Content-Type": "application/x-www-form-urlencoded"
                }
            })
            .then((response) => {
                access_token = response.data.access_token;
                res(access_token)
            })
            .catch(async (error) => {
                console.log('***** ERROR in CRIF TOKEN *****')
                console.log(error)
                console.log('***************************')
                const data = {
                    timestamp: new Date(),
                    endpoint: error.response.config.url,
                    method: error.response.config.method,

                    dump: error.message,
                    requestLogId: Number(error.response.config.log.id)
                }
                const APILog = await prisma.CRIFResponseLog.create({
                    data: data
                })
                throw error;
            });

    })
}

// CRIF API
const CRIF_api = (access_token, CRIF_body) => {
    return new Promise(function (res) {

        // Trigger CRIF API
        axiosInstanceCRIF
            .post(CRIF_API_URL, CRIF_body, {
                headers: {
                    "Authorization": access_token,
                }
            })
            .then((response) => {
             res(response)

            })
            .catch(async (error) => {
                console.log('***** ERROR in CRIF *****')
                console.log(error)
                console.log('***************************')
                const data = {
                    timestamp: new Date(),
                    endpoint: error.response.config.url,
                    method: error.response.config.method,

                    dump: error.message,
                    requestLogId: Number(error.response.config.log.id)
                }
                const APILog = await prisma.CRIFResponseLog.create({
                    data: data
                })
                // throw error; will not throw error instead keep it for Bre_101 validation

                const customError = {
                    message: error?.message,
                    status: error?.response?.status || 500,
                };
            
                console.log(customError); 
                console.log("***************************");
            
                res(customError); // Send the clean error body back to the parent

                //temporary bypass for ** UAT

                

                // const static = require('./crif-static');

                // res({data:static});
            });
    })
}

// Validate Single Object
router.post('/:id', async (req, res, next) => {
    try {
        // const { id } = req.params
        // const object = await model.findUnique({
        //     where   :   {
        //         id  :   Number(id)
        //     }
        // })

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
        if (!address_detail || address_detail.length === 0) throw Error('No Lead data found for this applicant.');

        if(applicant_data?.ekyc_data!=null && applicant_data?.ekyc_data?.err==false){

            applicant_data=eKycApplicantdata(applicant_data);
            object=eKycPersonaldata(object);
            address_detail=eKycAddressdata(address_detail);

        }

        // Get State Code
        let state_pin = await prisma.StatePin.findFirst({
            where: {
                //pincode: Number(address_detail.current_pincode)
                pincode: Number(address_detail.additional_pincode) //here passing current_pincode, but passing below adding address data
            }
        })

       
        let dob = object.date_of_birth; // Example input

        // Split the date into components
        let dateParts = dob.split("-");
        
        // Pad month and day with leading zeros if necessary
        let year = dateParts[0];
        let month = String(dateParts[1]).padStart(2, '0'); // Ensures month is two digits
        let day = String(dateParts[2]).padStart(2, '0'); // Ensures day is two digits
        
        // Combine back into the desired format
        dob = `${year}-${month}-${day}`;
        dob = dob.split("-").reverse().join("-").replace(/-/g, "");

        // let dob = object.date_of_birth.split("-").reverse().join("-").replace(/-/g, "");
        // Change ID Type values as per CIBIL API
        switch (object.id_type) {
            case "PAN":
                object.id_type = "ID07";
                break;
            case "Voter ID":
                object.id_type = "ID02";
                break;
            case "Passport":
                object.id_type = "ID01";
                break;
            case "Driving license":
                object.id_type = "ID06";
                break;
            default:
                object.id_type = "null";
                object.id_number = "null";
                break;
        }

        // Change Address Proof values as per CIBIL API
        switch (object.selected_address_proof) {
            case "PAN":
                object.selected_address_proof = "ID07";
                break;
            case "Voter ID":
                object.selected_address_proof = "ID02";
                break;
            case "Passport":
                object.selected_address_proof = "ID01";
                break;
            case "Driving license":
                object.selected_address_proof = "ID06";
                break;
            default:
                object.selected_address_proof = "null";
                object.address_proof_number = "null";
                break;
        }

        let gender = object.gender;
        switch (object.gender) {
            case "Male":
                break;
            case "Female":
                break;
            case "Third Gender":
                gender = "Other"
        }


        switch (state_pin.state.toLowerCase()) {
            case "Andhra Pradesh".toLowerCase(): state_pin.state = "AP"; break;

            case "Arunachal Pradesh".toLowerCase(): state_pin.state = "AR"; break;

            case "Assam".toLowerCase(): state_pin.state = "AS"; break;

            case "Bihar".toLowerCase(): state_pin.state = "BR"; break;

            case "Chhattisgarh".toLowerCase(): state_pin.state = "CG"; break;

            case "Goa".toLowerCase(): state_pin.state = "GA"; break;

            case "Gujarat".toLowerCase(): state_pin.state = "GJ"; break;

            case "Haryana".toLowerCase(): state_pin.state = "HR"; break;

            case "Himachal Pradesh".toLowerCase(): state_pin.state = "HP"; break;

            case "Jammu & Kashmir".toLowerCase(): state_pin.state = "JK"; break;

            case "Jharkhand".toLowerCase(): state_pin.state = "JH"; break;

            case "Karnataka".toLowerCase(): state_pin.state = "KA"; break;

            case "Kerala".toLowerCase(): state_pin.state = "KL"; break;

            case "Madhya Pradesh".toLowerCase(): state_pin.state = "MP"; break;

            case "Maharashtra".toLowerCase(): state_pin.state = "MH"; break;

            case "Manipur".toLowerCase(): state_pin.state = "MN"; break;

            case "Meghalaya".toLowerCase(): state_pin.state = "ML"; break;

            case "Mizoram".toLowerCase(): state_pin.state = "MZ"; break;

            case "Nagaland".toLowerCase(): state_pin.state = "NL"; break;

            case "Orissa".toLowerCase(): state_pin.state = "OR"; break;

            case "Punjab".toLowerCase(): state_pin.state = "PB"; break;

            case "Rajasthan".toLowerCase(): state_pin.state = "RJ"; break;

            case "Sikkim".toLowerCase(): state_pin.state = "SK"; break;

            case "Tamil Nadu".toLowerCase(): state_pin.state = "TN"; break;

            case "Telangana".toLowerCase(): state_pin.state = "TS"; break;

            case "Tripura".toLowerCase(): state_pin.state = "TR"; break;

            case "Uttarakhand".toLowerCase(): state_pin.state = "UK"; break;

            case "Uttar Pradesh".toLowerCase(): state_pin.state = "UP"; break;

            case "West Bengal".toLowerCase(): state_pin.state = "WB"; break;

            case "Andaman & Nicobar".toLowerCase(): state_pin.state = "AN"; break;

            case "Chandigarh".toLowerCase(): state_pin.state = "CH"; break;

            case "Delhi".toLowerCase(): state_pin.state = "DL"; break;

            default: state_pin.state = "null"; break;
        }


        const additional_city = address_detail?.additional_city || additional_state_pin?.city


        let CRIF_body = {
            "tranid": String(applicant_data.lead_id),
            "data": {
                "applicantFirstName": validateName(object.first_name,object.last_name,0),
                "applicantMiddleName": object.middle_name,
                "applicantLastName": validateName(object.first_name,object.last_name,1),
                "dateOfBirth": dob,
                "gender": object.gender,
                "amount": lead.applied_amount,
                "telephones": [
                    {
                        "telephoneNumber": object.mobile_number,
                        "telephoneType": "P04"
                    }
                ],
                "identifiers": [
                    {
                        "idNumber": object.id_number,
                        "idType": object.id_type,
                    },
                    {
                        "idNumber": object.address_proof_number,
                        "idType": object.selected_address_proof,
                    }
                ],
                "addresses": [
                    {
                        "addressLine1": address_detail.additional_flat_no_building_name?checkValidAddress(address_detail.additional_flat_no_building_name,additional_city):"",
                       //"addressLine1": "",
                        "addressLine2": address_detail.additional_street_area_locality?checkValidAddress(address_detail.additional_street_area_locality,additional_city):address_detail.additional_flat_no_building_name?checkValidAddress(address_detail.additional_flat_no_building_name,additional_city):"",
                        "addressType": "D04",
                        "city": additional_city?validateCityName(additional_city):"",
                        "pinCode": address_detail.additional_pincode,
                        "stateCode": state_pin.state
                    }

                ]
            }
        }






        console.log("CRIF BODY")
        console.log(JSON.stringify(CRIF_body))

        let access_token = await generateToken()
        let CRIF_res = await CRIF_api(access_token, CRIF_body)
        let pre_contentXml = null;
        let contentXml;
        try {
            // Get the complete data of CRIF_res.data.responseXml before <CONTENT> Tag
            //pre_contentXml = btoa(CRIF_res.data.responseXml.split('<CONTENT>')[0])
            //changes after discussion with analytical team on 31 july 2024
            //pre_contentXml = btoa(CRIF_res.data.responseXml.split('<CONTENT>')[0])

            if(!CRIF_res?.data?.responseXml) {
                pre_contentXml = JSON.stringify(CRIF_res?.data || CRIF_res)
                throw new Error("No Response XML Found")
            
            }

            pre_contentXml = btoa(CRIF_res?.data?.responseXml)
            if(!pre_contentXml) throw new Error("Crif Api Failed")


            // Get the complete data of CRIF_res.data.responseXml inside the <CONTENT></CONTENT> tag
            contentXml = CRIF_res.data.responseXml.split('<CONTENT>')[1].split('</CONTENT>')[0]
        } catch (error) {
            console.log(error)
        }


        // Upload responseXML to S3
        // const response_xml_unique_filename    = `Highmark/${applicant_data.id}_${applicant_data.lead_id}_${new Date().toISOString().replace(/[:.]/g, '-')}.xml`
        // const response_xml_params = {
        //     Bucket          : process.env.S3_BUCKET,
        //     Key             : response_xml_unique_filename,
        //     Body            : responseXml,
        //     ContentType     : 'application/xml'
        // };
        // // Upload JSON to S3 using v3
        // await s3Client.send(new PutObjectCommand(response_xml_params));
        // // Construct the URL for the uploaded object
        // response_xml_s3_file_paths = {
        //     url: `https://${process.env.S3_BUCKET}.s3.${process.env.S3_REGION}.amazonaws.com/${response_xml_unique_filename}`,
        //     fetch_url: `${process.env.PRODUCTION_URL}api/doc/get/${response_xml_unique_filename}`
        // };


        let requestXml = CRIF_res?.data?.requestXml
        let responseXml = CRIF_res?.data?.responseXml


        // Update personal data
        const updated_lead = await prisma.PersonalDetail.update({
            where: {
                id: Number(object.id)
            },
            data: {
                "bre99_bureau_type": "HIGHMARK",
                "crif_requestXml": requestXml,
                "crif_responseXml": responseXml,
                "crif_pre_contentXml": pre_contentXml,
                "crif_contentXml": contentXml,
            }
        });     

        res.send({
            "CRIF_response": CRIF_res?.data,
            "personal_data": updated_lead,
            "CRIF_body": CRIF_body
        })

    } catch (error) {
        next(error)
    }
})

module.exports = router;
