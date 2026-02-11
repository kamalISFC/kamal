const express       =   require ('express')
const axios         =   require('axios');
const he            =   require('he');
const { DOMParser } =   require('xmldom');
const router        =   express.Router()
const zlib = require('zlib');
// Prisma
// const   { PrismaClient }    =   require('@prisma/client')
// const   prisma              =   new PrismaClient()

const {prisma,PrismaClient} = require('../prisma/prisma');

const { encrypt, decrypt,eKycApplicantdata,eKycPersonaldata,eKycAddressdata,sanitize_ekyc,isEncrypted } = require('./crypto_ext'); //EKYC Data Encryption
// Model Setup
const model = prisma.Lead

const { sanitizeResponse } = require('./helper');
const imoniter = require('../service/imoniter')

// BRE_101 API URLs and credentials
const BRE_101_TOKEN_URL       = process.env.BRE_101_TOKEN_URL;
const BRE_101_API_URL         = process.env.BRE_101_API_URL;
const BRE_101_DOC_API_URL     = process.env.BRE_101_DOC_API_URL;
const BRE_101_API_KEY         = process.env.BRE_101_API_KEY;



// Create an Axios instance with custom interceptors for logging
const axiosInstanceBRE_101        = axios.create();

// Log BRE_101 Main
axiosInstanceBRE_101.interceptors.request.use(async(config) => {
    // const compressed = zlib.gzipSync(JSON.stringify(config.data));
    try{
        const data = {
            timestamp       : new Date(),
            endpoint        : config.url,
            method          : config.method,
            
            dump            : config.data,
        }
        const APILog = await prisma.BRE_101RequestLog.create({
            data: data
        })
            imoniter.insertdataimoniter('BRE_101RequestLog', APILog)
        config.log = APILog;
        return await config;
    }catch(error){
        console.log('Error occured in logging outgoing request to BRE_101: ', error);
        return Promise.reject(error);
    }
    return config;
});

axiosInstanceBRE_101.interceptors.response.use(async (response) => {
    // const compressed = zlib.gzipSync(JSON.stringify(response.data));
    try{
        const data = {
            timestamp               :   new Date(),
            endpoint                :   response.config.url,
            method                  :   response.config.method,

            dump                    :   response.data,
            requestLogId            :   Number(response.config.log.id)
        }
        const APILog = await prisma.BRE_101ResponseLog.create({
            data: data
        })
          imoniter.insertdataimoniter('BRE_101ResponseLog', APILog)

        return await response;
        
    }catch(error){
        console.log('Error occured in logging incoming response from BRE_101: ', error);
        return Promise.reject(error);
    }
});






// BRE_101 API
const BRE_101_api = (BRE_101_body) => {
    return new Promise(function(res){

        // Trigger BRE_101 API
        axiosInstanceBRE_101
            .post(process.env.BRE_101_URL,BRE_101_body)
            .then((response) => {
                res(response)
            })
            .catch(async (error) => {
                console.log('***** ERROR in BRE_101 *****')
                console.log(error)
                console.log('***************************')
                
                throw error;
            });
    })
}


// Validate Single Object
router.post('/:applicant_id', async (req, res, next) => {
    try {
        console.log('Request received at /api/lead/bre-101/:applicant_id');

        // Get applicant data
        const { applicant_id } = req.params;

        // Get the session login data from request object
        // This data is filled in by a middleware function
        let session;
        try{
            if(req.session == undefined) throw Error('Session is undefined');  
            session = req.session;
        }catch(error){
            session = {
                id: String(applicant_id), 
                token: null,
                user_id: null, 
                employee_code: null,
                login_via: null,
                logout_via: null,
                logged_out_at: null,
                device_details: null,
                created_at:null,
                updated_at:null,
            }; // Init Null Session
        }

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

        console.log("VOTER STATUE",personal_data.is_voter_verifed ? (personal_data.voter_response?.statusCode == 101 || personal_data.voter_response?.statusCode == 200) ? "Valid" : "Invalid" : "NA");

        console.log("ADDITIONAL CHECK",personal_data.voter_response?.statusCode)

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
        
        // let BRE_101_body = {
        //     "auth": process.env.BRE_101_AUTH,
        //     "body": {
        //         "How would you like to proceed?"        :   "Manual", // This will change in future possible options are Manual/EKYC/OCR
        //         "Select ID Type"                        :   String(personal_data.id_type),
        //         "Enter ID number"                       :   String(personal_data.id_number),
        //         "Select Address proof"                  :   String(personal_data.selected_address_proof),
        //         "Enter address proof Number"            :   String(personal_data.address_proof_number),
        //         "First Name"                            :   String(personal_data.first_name),
        //         "Middle Name"                           :   String(personal_data.middle_name),
        //         "Last Name"                             :   String(personal_data.last_name),
        //         "Gender"                                :   String(personal_data.gender),
        //         "Date of Birth"                         :   String(personal_data.date_of_birth),
        //         "Mobile Number"                         :   String(personal_data.mobile_number),
        //         "Father/Husband Name"                   :   String(personal_data.father_name),
        //         "Mother's Name"                         :   String(personal_data.mother_name),
        //         "Martial Status"                        :   String(personal_data.marital_status),
        //         "Religion"                              :   String(personal_data.religion),
        //         "Preffered Language"                    :   String(personal_data.preferred_language),
        //         "Qualification"                         :   String(personal_data.qualification),
        //         "Email"                                 :   String(personal_data.email),
        //         "email Verified"                        :   personal_data.is_email_verified ? "True":"False",
        //         "Mobile Number Verified"                :   applicant_data.is_mobile_verified ? "True":"False",
        //         "Existing Customer"                     :   applicant_data.existing_customer_is_existing_customer ? "Yes": "No",
        //         "Existing Customer PreApproved Limit"   :   String(applicant_data.existing_customer_pre_approved_amount),
        //         "Applicant Type"                        :   applicant_data.is_primary ? "Primary":"Co-Appilcant",
        //         "Profession"                            :   String(work_income_data.profession),
        //         "Company Name"                          :   String(work_income_data.company_name),
        //         "Total Income"                          :   String(work_income_data.salary_per_month),
        //         "UAN"                                   :   String(work_income_data.uan),
        //         "Ongoing EMI(s)"                        :   String(work_income_data.ongoing_emi),
        //         "Working since"                         :   String(work_income_data.working_since),
        //         "Mode of Salary"                        :   String(work_income_data.mode_of_salary),

        //         // This block may look like address details but it is actuall from work income details table
        //         "Flat Number/ Building Name"    :   String(work_income_data.flat_no_building_name), 
        //         "Street/ Area/ Locality"        :   String(work_income_data.street_area_locality),
        //         "Town "                         :   String(work_income_data.town),
        //         "Landmark"                      :   String(work_income_data.landmark),
        //         "Pincode"                       :   String(work_income_data.pincode),
        //         "City"                          :   String(work_income_data.city),
        //         "State"                         :   String(work_income_data.state),
        //         "Total family members"          :   String(work_income_data.total_family_number),
        //         "Total household income"        :   String(work_income_data.total_household_income),
        //         "Number  of Dependents"         :   String(work_income_data.number_of_dependents),

        //         "Business Name"                 :   String(work_income_data.business_name),
        //         "Industries"                    :   String(work_income_data.industries),
        //         "GST Numbers"                   :   String(work_income_data.gst_number),

        //         // "Town": "Igatpuri",  THIS IS REPEATED 
        //         // "Number of Dependents": "2", THIS IS REPEATED

        //         "Loan Type"                 : String(lead_data.loan_type),
        //         "Purpose of Loan"           : String(lead_data.purpose_of_loan),
        //         "Property Type"             : String(lead_data.property_type),

        //         // THIS IS A TYPO OF KEYS IN THE API it is "Current" and not "Communication"
        //         "Communication_Type of Residence"           : String(address_data.current_type_of_residence),
        //         "Communication_Flat Number/ Building Name"  : String(address_data.current_flat_no_building_name),
        //         "Communication_Street/ Area/ Locality"      : String(address_data.current_street_area_locality),
        //         "Communication_Town"                        : String(address_data.current_town),
        //         "Communication_Landmark"                    : String(address_data.current_landmark),
        //         "Communication_Pincode"                     : String(address_data.current_pincode),
        //         "Communication_City"                        : String(address_data.current_city),
        //         "Communication_State"                       : String(address_data.current_state),
        //         "Communication_Number of Years residing"    : String(address_data.current_no_of_years_residing),

        //         "Current Address Same As Above"             : "True", // LEMON YELLOW BACKEND DO NOT NEED THIS VALUE
                
        //         "Permanent_Type of Residence"               : String(address_data.additional_type_of_residence),
        //         "Permanent_Flat Number/ Building Name"      : String(address_data.additional_flat_no_building_name),
        //         "Permanent_Street/ Area/ Locality"          : String(address_data.additional_street_area_locality),
        //         "Permanent_Town"                            : String(address_data.additional_town),
        //         "Permanent_Landmark"                        : String(address_data.additional_landmark),
        //         "Permanent_Pincode"                         : String(address_data.additional_pincode),
        //         "Permanent_City"                            : String(address_data.additional_city),
        //         "Permanent_State"                           : String(address_data.additional_state),
        //         "Permanent_Number of Years residing"        : String(address_data.permanent_no_of_years_residing),
                
        //         "Login_Id"                                  : String(session.id),
        //         "Login_Date"                                : String(session.created_at),   

        //         "Bureau_Type"                               : String(personal_data.bre99_bureau_type),

        //         "Is_Pan_Verified"                           : personal_data.is_pan_verified ? "Yes" : "No",
        //         "Name_as_per_PAN"                           : String(personal_data.pan_nameOncard), // <--- This is what I have assumed as no api responds with this value but nameOncard sounds like it
                
        //         "Bureau_File_Bytes"                         : String(personal_data.Bureau_File_Bytes), // <--- Base64 encoded file from CIBIL API RESPONSE
        //         "Current_Obligation"                        : String(work_income_data.ongoing_emi), // <--- This is what I have assumed as no api responds with this value

        //         // Check for null, undefined, empty string and then convert to empty strings '' in personal_data.dedupe_response.*
        //         "Dedupe_DPD_History"                        : personal_data.dedupe_response.Dedupe_DPD_History ? personal_data.dedupe_response.Dedupe_DPD_History : "",
        //         "Dedupe_Loan_Status"                        : personal_data.dedupe_response.Dedupe_Loan_Status ? personal_data.dedupe_response.Dedupe_Loan_Status : "",
        //         "Dedupe_Customer_Type"                      : personal_data.dedupe_response.Dedupe_Customer_Type ? personal_data.dedupe_response.Dedupe_Customer_Type : "",

        //         "Total_Property_Value"                      : "",
        //         "Out_Of_Geographic_Limit"                   : "",
        //         "is_voterid_verified"                       : "",
        //         "Name_as_per_VoterID"                       : "",
                
        //         "is_DL_verified"                            : "",

        //         "Name_as_per_DL"                            : "",
        //         "is_Aadhar_verified"                        : "",
        //         "Name_as_per_Aadhar"                        : "",
        //         "DOB_as_per_aadhar"                         : "",
        //         "Address_as_per_aadhar"                     : "",
        //         "Gender_as_per_aadhar"                      : "",
        //         "Pincode_as_per_aadhar"                     : "",
        //         "Fathername_as_per_aadhar"                  : "",
        //         "is_UAN_verified"                           : "",
        //         "UAN_minimumWorkExperienceInMonths"         : "",
        //         "UAN_lastEmployer"                          : "",
        //         "UAN_employerName"                          : "",
        //         "UAN_startMonthYear"                        : "",
        //         "UAN_lastMonthYear"                         : "",
        //         "UAN_vintageInMonths"                       : "",
        //         "is_GST_verified"                           : "",
        //         "GST_email"                                 : "",
        //         "GST_mobNum"                                : "",
        //         "GST_name"                                  : "",
        //         "GST_stjCd"                                 : "",
        //         "GST_lstupdt"                               : "",
        //         "GST_gstin"                                 : "",
        //         "GST_ctjCd"                                 : "",
        //         "GST_stj"                                   : "",
        //         "GST_dty"                                   : "",
        //         "GST_cxdt"                                  : "",
        //         "GST_ctb"                                   : "",
        //         "GST_sts"                                   : "",
        //         "GST_lgnm"                                  : "",
        //         "GST_ctj"                                   : ""
        //     }
        // }
        let created_at = applicant_data.created_at
        // Convert the date to yyyy-mm-dd format
        created_at = created_at.toISOString().slice(0,10);

        let ekyc_found = false;
        if(applicant_data.ekyc_data!=null && applicant_data.ekyc_data.err==false){
            applicant_data= eKycApplicantdata(applicant_data);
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

        let aadhaar_name_decrypted_ = "";
        let aadhaar_dob_decrypted_ = "";
        if (applicant_data?.aadhaar_name || applicant_data?.aadhaar_dob){
            aadhaar_name_decrypted_ = isEncrypted(applicant_data?.aadhaar_name)
            ? decrypt(applicant_data?.aadhaar_name)
            : applicant_data?.aadhaar_name;

            aadhaar_dob_decrypted_ = isEncrypted(applicant_data?.aadhaar_dob)
            ? decrypt(applicant_data?.aadhaar_dob)
            : applicant_data?.aadhaar_dob;
        }
        let softPull = false
        if(personal_data?.bre99_bureau_type==="HIGHMARK-S"){
            softPull = true
        }
        let  Bureau =  {
                   // "Bureau_File_Bytes" :String(personal_data.Bureau_File_Bytes) 
                   "Bureau_File_Bytes_Cibil":personal_data.Bureau_File_Bytes!=null?String(personal_data.Bureau_File_Bytes):"",
                   "Bureau_File_Bytes_Crif":personal_data?.crif_responseXml || "",
		           "Bureau_File_Bytes" :personal_data.Bureau_File_Bytes!=null?String(personal_data.Bureau_File_Bytes): String(personal_data.crif_pre_contentXml),
                }
                if(softPull===true){
                    Bureau =  {
                   // "Bureau_File_Bytes" :String(personal_data.Bureau_File_Bytes) 
                   "Bureau_File_Bytes_Cibil":"",
                   "Bureau_File_Bytes_Crif": "",
		           "Bureau_File_Bytes_Crif_Softpull" :String(personal_data.crif_pre_contentXml),
                }
                }
            const applicantDetailsRaw = await prisma.ApplicantDetail.findMany({
            where: {
                lead_id: Number(applicant_data.lead_id),
                is_deleted: false,
            },
            orderBy: {
                id: "asc",
            },
            select: {
                mobile_number: true,
            },
            });
            const applicantsMobileNumbers = applicantDetailsRaw.map(
            (applicant) => applicant?.mobile_number
        );
        // this is bre-101 body
        let BRE_101_body = {
            "auth": process.env.BRE_101_AUTH,
            "bureau_selection":"false",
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
                    "applied_amount"        : String(lead_data.applied_amount), // lead table amount
                    "is_property_owner"     : String(applicant_data.is_property_owner),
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
                     "differently_abled_status":String(personal_data?.differently_abled_status || ""),
                    "type_of_impairment":String(personal_data?.type_of_impairment || ""),
                    "percentage_of_impairment":String(personal_data?.percentage_of_impairment || ""),
                    "udid_number":String(personal_data?.udid_number || ""),
                    "caste":String(personal_data?.caste || ""),
                    "preferred_language"            :   String(personal_data.preferred_language),
                    "qualification"                 :   String(personal_data.qualification),
                    "email"                         :   (personal_data?.email && personal_data?.email?.length)?String(personal_data?.email) : "test@gmail.com",
                    "is_email_verified"             :    "True",//personal_data.is_email_verified ? "True":"False",
                    "id_type"                       :   String(personal_data.id_type),
                    "id_number"                     :   String(personal_data.id_number),
                    "selected_address_proof"        :   String(personal_data.selected_address_proof),
                    "address_proof_number"          :    String(personal_data.address_proof_number),
                    "Out_Of_Geographic_Limit"       :   "No",
                    "eKYC_number_of_attempts"       : personal_data.eKYC_number_of_attempts,
                    "eKYC_last_attempt_datetime"    : personal_data.eKYC_last_attempt_datetime,
                    "is_ekyc": (personal_data?.id_type === 'AADHAR' || personal_data?.selected_address_proof === 'AADHAR')
  ? applicant_data?.is_ekyc_verified === true
    ? "true"
    : applicant_data?.is_ekyc_verified === false
    ? "false"
    : ""
  : ""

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
                    "pan_number"                : String(work_income_data.pan_number), // Work and Income PAN Number //Nishant 27-03-24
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
                    "udyam_number"              : String(work_income_data.udyam_number),// Workincome details table udyam number
                    "monthly_income"            : String(work_income_data.monthly_income)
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
                "scoreme":{
                    "response":personal_data?.score_me_response||{}
                },
                "Bureau": Bureau,
                "Dedupe": personal_data?.dedupe_dump || {},//sanitizeResponse(personal_data?.dedupe_response,"dedupe"),
                "voter_API":{  //personal_data?.voter_response?.["result"] || 
                    "vendor_name":personal_data?.voter_response?.vendor_name || "",
                    "response":personal_data?.voter_response || {}
                },//sanitizeResponse(personal_data?.voter_response?.["result"],"voter"),

                "DL_API":{"vendor_name":personal_data?.dl_response?.vendor_name || "",
                    "response":personal_data?.dl_response || {}
                    },//sanitizeResponse(personal_data?.dl_response?.["result"],"dl"),

                // "aadhar": {
                //     "is_Aadhar_verified"            :   applicant_data?.ekyc_data!=null ? applicant_data?.ekyc_data?.err==false ?"Valid": "Invalid":"NA", // "Valid" : "Invalid" : "NA",
                //     "Name_as_per_Aadhar"            :   personal_data.name_as_per_aadhar!=null?personal_data.name_as_per_aadhar:"",
                //     "DOB_as_per_aadhar"             :   "",
                //     "Address_as_per_aadhar"         :   "",
                //     "Gender_as_per_aadhar"          :   "",
                //     "Pincode_as_per_aadhar"         :   "",
                //     "Fathername_as_per_aadhar"      :   ""
                // },
                "aadhar":ekyc_found == true && ekyc_resp?ekyc_resp:{},
//                 "UAN_API": {
//                     "is_UAN_verified": personal_data.is_uan_verifed //true
//   ? (
//       ((personal_data.uan_response?.statusCode == 200 && personal_data.uan_response.result?.message == 'Employment history fetched.') || personal_data.uan_response?.statusCode == 101) 
//   ) 
//   ? "Valid" 
//   : "Invalid" 
//   : "Invalid",
//                     "UAN_minimumWorkExperienceInMonths" : (personal_data.uan_response?.statusCode == 200 || personal_data.uan_response?.statusCode == 101) ?personal_data.uan_response.result?.summary?.minimumWorkExperienceInMonths || "" : "",
//                     "UAN_employerName": (personal_data.uan_response?.statusCode == 200 || personal_data.uan_response?.statusCode == 101)
//   ? (personal_data.uan_response.result.summary?.lastEmployer?.employerName 
//     || personal_data.uan_response.result.employmentData?.[0]?.establishmentName 
//     || "")
//   : "",
//                    "UAN_startMonthYear": (personal_data.uan_response?.statusCode == 200 || personal_data.uan_response?.statusCode == 101)
//   ? (personal_data.uan_response.result?.lastEmployer?.startMonthYear 
//     || personal_data.uan_response.result.employmentData?.[0]?.dateOfJoining?.split('-').slice(0, 2).join('-') 
//     || "")
//   : "",  //latest split
//                     "UAN_lastMonthYear"                 :(personal_data.uan_response?.statusCode == 200 || personal_data.uan_response?.statusCode == 101) ? personal_data.uan_response.result?.lastEmployer?.lastMonthYear || "" : "",  // na
//                     "UAN_vintageInMonths"               : (personal_data.uan_response?.statusCode == 200 || personal_data.uan_response?.statusCode == 101) ? personal_data.uan_response.result?.lastEmployer?.vintageInMonths || "0" : "",  //0
//                 },
"UAN_API":{
    "vendor_name":personal_data?.uan_response?.vendor_name || "",
    "response":personal_data?.uan_response || {}
},//sanitizeResponse(personal_data?.uan_response?.["result"],"uan"),

//work_income_data?.gst_response

"GST_API":{"vendor_name":work_income_data?.gst_response?.vendor_name || "","response":work_income_data?.gst_response || {}},
"Name_as_per_Aadhaar": aadhaar_name_decrypted_ || null,
"Aadhaar_registered_Date_of_birth": aadhaar_dob_decrypted_ || null,
"Aadhaar_registered_mobile_number": applicant_data?.aadhar_registered_mobile_number || null,
"Applicants_Mobile_Number": applicantsMobileNumbers,
"Source": "iTrust",
//sanitizeResponse(work_income_data?.gst_response?.["result"],"gst")


//                 "GST_API": {
//                     "is_GST_verified"   : work_income_data.is_gst_verified ? (work_income_data.gst_response?.statusCode == 200 || work_income_data.gst_response?.statusCode == 101) ? "Valid" : "Invalid" : "Invalid",
//                     "GST_email"         : (work_income_data.gst_response?.statusCode == 200 || work_income_data.gst_response?.statusCode == 101) ? work_income_data.gst_response.result?.contacted?.email || "" : "",
//                     "GST_mobNum"        : (work_income_data.gst_response?.statusCode == 200 || work_income_data.gst_response?.statusCode == 101) ? work_income_data.gst_response.result?.contacted?.mobNum || "" : "",
//                     "GST_name"          : (work_income_data.gst_response?.statusCode == 200 || work_income_data.gst_response?.statusCode == 101) ? work_income_data.gst_response.result?.contacted?.name || "" : "",
//                     "GST_stjCd"         : (work_income_data.gst_response?.statusCode == 200 || work_income_data.gst_response?.statusCode == 101) ? work_income_data.gst_response.result?.stjCd || ""   : "",
//                     "GST_lstupdt"       : (work_income_data.gst_response?.statusCode == 200 || work_income_data.gst_response?.statusCode == 101) ? work_income_data.gst_response.result?.lstupdt || ""  : "",
//                     "GST_gstin"         : (work_income_data.gst_response?.statusCode == 200 || work_income_data.gst_response?.statusCode == 101) ? (work_income_data.gst_response.result?.gstin 
//                         || work_income_data.gst_response.result?.data?.gstin 
//                         || ""): "",
//                     "GST_ctjCd"         :(work_income_data.gst_response?.statusCode == 200 || work_income_data.gst_response?.statusCode == 101) ? work_income_data.gst_response.result?.ctjCd || ""   : "",
//                     "GST_stj"           : (work_income_data.gst_response?.statusCode == 200 || work_income_data.gst_response?.statusCode == 101) ? work_income_data.gst_response.result?.stj || ""      : "",
//                  "GST_dty": (work_income_data.gst_response?.statusCode == 200 || work_income_data.gst_response?.statusCode == 101)
//   ? (work_income_data.gst_response.result?.dty 
//     || work_income_data.gst_response.result?.data?.taxpayerType 
//     || "")
//   : "",
//                     "GST_cxdt"          : (work_income_data.gst_response?.statusCode == 200 || work_income_data.gst_response?.statusCode == 101) ? work_income_data.gst_response.result?.cxdt || ""     : "",
//                     "GST_ctb": (work_income_data.gst_response?.statusCode == 200 || work_income_data.gst_response?.statusCode == 101)
//   ? (work_income_data?.gst_response?.result?.ctb 
//     || work_income_data.gst_response.result?.data?.constitutionOfBusiness 
//     || "")
//   : "",

//                     "GST_sts": (work_income_data.gst_response?.statusCode == 200 || work_income_data.gst_response?.statusCode == 101)
//   ? (work_income_data?.gst_response?.result?.sts 
//     || work_income_data?.gst_response.result?.data?.status 
//     || "")
//   : "",
//                     "GST_lgnm":(work_income_data.gst_response?.statusCode == 200 || work_income_data.gst_response?.statusCode == 101)
//   ? (work_income_data?.gst_response.result?.lgnm 
//     || work_income_data.gst_response.result?.data?.legalName 
//     || "")
//   : "",
//                     "GST_ctj"           :(work_income_data.gst_response?.statusCode == 200 || work_income_data.gst_response?.statusCode == 101) ? work_income_data.gst_response.result?.ctj     : "",
//                 }
            }
        }
        
        console.log('BRE_101_body')
        console.log(JSON.stringify(BRE_101_body))

       
	const _object = await prisma.ApplicantDetail.findUnique({
            where: { id: Number(applicant_id) }
        });
   
        // Check if the record exists
        if (!_object) {
            throw new Error("Applicant Detail not found");
        }


        // Call BRE_101 API
        let BRE_101_res         =   await BRE_101_api(BRE_101_body);


        //start: added for qualifier true


        let set_extra_params = applicant_data?.extra_params;
 
        let bre_res = { "bre_101_response"     :   BRE_101_res.data};
 
        if (BRE_101_res?.data?.statusCode == 200) {
            set_extra_params.qualifier = true;
            bre_res.extra_params = set_extra_params;
           
        }

        //end
        // Update personal data
        const updated_applicant = await prisma.ApplicantDetail.update({
            where   :   {
                id  :   Number(applicant_id)
            },
            data: {
                "bre_101_response"     :   BRE_101_res.data,
                 extra_params: {
                            ..._object.extra_params,   // Merging existing extra_params
                                qualifier: true,      // updating qualifier key if bre response is success
                            previous_id_number: personal_data?.id_number,
                                previous_address_proof_number:personal_data?.address_proof_number,
                                previous_pf_uan: work_income_data?.pf_uan,
                                previous_gst_number: work_income_data?.gst_number,
                                        PAN_status: BRE_101_res.data.body.Display.PAN_status,
                                DL_Status: BRE_101_res.data.body.Display.DL_Status,
                                Voter_Status: BRE_101_res.data.body.Display.Voter_Status,
                                UAN_Status: BRE_101_res.data.body.Display.UAN_Status,
                                GST_Status: BRE_101_res.data.body.Display.GST_Status,
                    }
            }
        })

        res.send({
            "bre_101_request": BRE_101_body,
            "bre_101_response": BRE_101_res.data,
            "applicant_data": updated_applicant,
        })

    } catch (error) {
        next(error);
    }
})

module.exports = router;