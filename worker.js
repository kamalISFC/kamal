const cron = require('node-cron');
const { PrismaClient }                      =   require('@prisma/client');
const axios = require('axios'); 
const { format, isBefore, subDays } = require('date-fns');
const { encrypt, decrypt,eKycApplicantdata,eKycPersonaldata,eKycAddressdata } = require('./routes/crypto_ext'); //EKYC Data Encryption
require('dotenv').config();

const fs = require('fs');
const path = require('path');

const imoniter = require('./service/imoniter')

// CRUD Router
const CRUDRouter = require("./routes/CRUDRouter");





const   prisma  =   new PrismaClient()





async function run_cron() {
  return new Promise(async (res, rej) => {
    try {
      const today = new Date();
const target_date = subDays(today, process.env.CRONE_DAYS); // Subtract 30 days
const formattedDate = format(target_date, "yyyy-MM-dd");


  const token_reject_path = path.join(__dirname, 'no_token.txt');
let leadIds = [];
if (fs.existsSync(token_reject_path)) {
  const data = fs.readFileSync(token_reject_path, 'utf-8');
  leadIds = data
    .split('\n')               
    .map(line => line.trim())  
    .filter(Boolean)           
    .map(Number);           
};


console.log("lead id's",leadIds)


const matchingLeads = await prisma.lead.findMany({
  where: {
    id:{
      notIn:leadIds
    },
    created_at: { gte: new Date('2025-03-01')},
    OR: [
      { sfdc_status: null },
      { sfdc_status: '' },
      {
        NOT: {
          sfdc_status: {
            in: ['Complete', 'Login Reject','SFDC called but not fully Completed']
          },
        }
      }
    ],
      LTCharges: {
      some: {
        status: 'Complete d',
        created_at: { lt: target_date,
          gte: new Date('2025-03-01')
         }
      }
    },
    AND: [
      {
        OR: [
          { applicant_type: null },  
          { applicant_type: '' },
          {NOT:[
            { applicant_type: 'C' },   
            { applicant_type: 'G' }   
          ]}     
        ]
      },
      {
        OR: [
          { salesforce_application_id: null },
          { salesforce_application_id: '' }    
        ]
      },
      {
        OR: [
          { salesforce_opp_id: null }, 
          { salesforce_opp_id: '' }   
        ]
      }
    ]
  },
  take:Number(process.env.CRONE_LIMIT)

});

      if(!matchingLeads || matchingLeads?.length == 0) throw new Error("NO LEADS FOUND")


      console.log("LEADS EXECUTED",matchingLeads)

            
res([matchingLeads[matchingLeads?.length-1]])     // limits the total number of leads to specified numbers


    }

    catch(error) {

      console.log("ERROR IN FETCHING LEADS",error)
      
    }
      // Iterate over each lead and check conditions
     
    } )
  
}


const excuteProcess = async () => {

  const cronData = await run_cron();


  console.log("CRON",cronData)

  resubmitSalesforce(cronData);   // ** COMMENTED FOR TESTING
}





const LTpaidLeads =  async (req, res, next) =>{
    try {
        const today = new Date();
        const oneMonthAgo = new Date(today.setMonth(today.getMonth() - 1));
        const ltPaidLeads = await prisma.lTCharges.findMany({
            where: {
                status: 'Completed', // Assuming "Completed" indicates a paid charge
                updated_at: {
                    lt: oneMonthAgo
                }
            },
            select: {
                lead_id: true
            }
        });

        console.log('lead',ltPaidLeads)
        const leadIds = [...new Set(ltPaidLeads.map(obj => obj.lead_id))];
        const leads = await prisma.lead.findMany({
            where: {
                OR: [
                    { sfdc_status: { not: "Completed" } },
                    { sfdc_status: null }
                ],
                id: {
                    in: leadIds
                }
            }
        });


        return leads;
   
        // res.status(200).json({
        //     status: "success",
        //     data: {
        //         leads
        //     }
        // });
    } catch (error) {
        console.log("🚀 ~ MainRouter ~ LTpaidLeads ~ error:", error)
        next(error)
    }
}



// Schedule the job to start at 11:00 PM every day
// const cron_schedule = cron.schedule('51 14 * * *', () => {
//     console.log("Starting the job at 11:00 PM");

//     // Run your function every 10 minutes for 3 hours
//     const interval = setInterval(() => {
        
//         console.log("LT Leads",LTpaidLeads?.splice(0,2));

        
//     }, 0.5 * 60 * 1000); // Adjust interval as needed

//     // Stop the function after 3 hours
//     setTimeout(() => {
//         clearInterval(interval);
//         console.log("Job ended after 3 hours");
//     }, 3 * 60 * 60 * 1000);
// });





const cron_schedule = cron.schedule(process.env.CRONE_TIME, () => {    // runs crone everyday at env specified time  ** RUN ECECUTION


  // excuteProcess();    // will execute search of leads & resubmit salesforce
  console.log("Started Crone Job");

});

// excuteProcess();



async function resubmitSalesforce (filtered_leads) {


   const formatTodaysDate = () => {

    const today = new Date();
    const formatted = today.toISOString().split('T')[0];

    return formatted;

  }


  if(filtered_leads?.length == 0) {
    return;
  }


  // get existing count of leads pushed/taken

  const count_path = path.join(__dirname, 'login_reject_count.txt');

  let count = filtered_leads?.length;


  // add with the current count

  if(fs.existsSync(count_path)) {
    existing_count = parseInt(fs.readFileSync(count_path, 'utf-8'), 10) + count;

    if (!isNaN(existing_count)) {
      count += existing_count;
    }
  }


  // write the final count


  fs.writeFileSync(count_path, count.toString(), 'utf-8');






   // Create an instance of CRUDRouter
   const crudRouterInstance = new CRUDRouter();
        
   // Call the sfdc_supportbox_token method on the instance
   const sfdc_supportbox_token = await crudRouterInstance.sfdc_supportbox_token();
   
   // Access the access token from the response
   const access_token = sfdc_supportbox_token.data.access_token;

   // Continue with your logic using the access_token
   console.log("Access Token:", access_token);
   
   // Example: use the access token with filtered leads
   // await someApiCallUsingAccessToken(access_token, filtered_leads




// const sfdc_supportbox_token = await CRUDRouter?.sfdc_supportbox_token();
// const access_token = sfdc_supportbox_token.data.access_token;




// const sfdc_login = await CRUDRouter?.sfdc_login_api(
//   {
//    empId: "ISFC4338", // "ISFC12959",
//    branch: "Shahpura Bhilwara-1", // "Gurugram-1"
//  },
//  access_token
// );



    const leads = filtered_leads;


    let dms_to_be_called = {docs:false,status:false};   // values will be changed based on sf push and doc existence


    for(let i=0; i<leads?.length; i++ ) {

        const id = leads[i]?.id

        const userId = leads[i]?.lo_id;

        const userDetails = await prisma.User.findUnique({
          where:{
            id:Number(userId)
          }
        });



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
          })

          let sfdc_login 

          try{

           sfdc_login = await crudRouterInstance.sfdc_login_api(
            {
             empId: userDetails?.employee_code, // "ISFC12959",
             branch: userDetails?.branch, // "Gurugram-1"
           },
           access_token
         );

        }

        catch(err){

          console.warn("ERROR LOGGING IN SFDC",err);

          continue;
        }


         const token_1 = sfdc_login.data.Token1;
         const token_2 = sfdc_login.data.Token2;
        //  if (!token_1) throw Error("No Token 1 found");
        //  if (!token_2) throw Error("No Token 2 found");

        if (!token_1 || !token_2) {
          console.warn(`Skipping lead ${id}: ${!token_1 ? 'TOKEN 1' : 'TOKEN 2'} not found.`);

          const token_reject_path = path.join(__dirname, 'no_token.txt');

          // store lead id of no token to skip next time;

            fs.appendFileSync(token_reject_path, `${id}\n`);

          continue;
        }


         console.log("LEAD",id)

         let primary_applicant = await prisma.ApplicantDetail.findFirst({
          where: {
            lead_id: Number(id),
            is_primary: true,
            is_deleted: false,
          },
        });
        if (!primary_applicant)
          throw Error("No Primary Applicant data found for this lead");



           // Reference Details
      let reference_details = await prisma.ReferenceDetails.findUnique({
        where: {
          lead_id: Number(id),
        },
      });
   



  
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

        if(primary_applicant?.ekyc_verified){
          primary_applicant=eKycApplicantdata(primary_applicant);
          primary_personal_detail = eKycPersonaldata(primary_personal_detail);
          primary_address_detail = eKycAddressdata(primary_address_detail)
        }
  
        // Banking of Primary Applicant
        let primary_banking_detail = await prisma.BankingDetails.findFirst({
          where: {
            applicant_id: primary_applicant.id,
          },
        });


        // if(primary_applicant?.ekyc_data!=null && primary_applicant?.ekyc_data?.err==false && primary_applicant?.is_ekyc_verified){
        //   primary_applicant=eKycApplicantdata(primary_applicant);
        //   primary_personal_detail=eKycPersonaldata(primary_personal_detail);
        //   primary_address_detail=eKycAddressdata(primary_address_detail);        
        // }  

        console.log("primary personal",primary_personal_detail?.gender);

              // All Applicants
      let all_applicants = await prisma.ApplicantDetail.findMany({
        where: {
          lead_id: Number(id),
          is_deleted: false,
        },
      });
      if (!all_applicants) throw Error("No Applicant data found for this lead");

        //   if (!primary_banking_detail) throw Error('No Banking Detail data found for this Primary Applicant');
  
        //if (!primary_banking_detail) throw Error('No Banking Detail data found for this Primary Applicant');

        function leftTrimIfGreaterThan12(str) {
          if (str.length > 12) {
            return str.substring(str.length - 12);
          }
          return str;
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
  


    
        for(let j =0; j<applicant_data.length; j++) {
            let _applicant = await prisma.ApplicantDetail.findUnique({
                where: {
                  id: applicant_data[j].id,
                  is_deleted: false,
                  is_locked: false,
                },
              });
        
//schedule DMS-CALL if documents**----

if(_applicant?.document_meta) {
  dms_to_be_called = {...dms_to_be_called,docs:true};
}
              let _personal_detail = await prisma.PersonalDetail.findUnique({
                where: {
                  applicant_id: _applicant.id,
                },
              });
          
      
              let _address_detail = await prisma.AddressDetail.findUnique({
                where: {
                  applicant_id: _applicant.id,
                },
              });


              if(_applicant?.is_ekyc_verified){
                _personal_detail = eKycPersonaldata(_personal_detail)   // putting
                _address_detail  = eKycPersonaldata(_address_detail)
              }
              


             
              let _work_income_detail = await prisma.WorkIncomeDetail.findFirst({
                where: {
                  applicant_id: _applicant.id,
                },
              });
            
      
              let _banking_detail = await prisma.BankingDetails.findFirst({
                where: {
                  applicant_id: _applicant.id,
                },
              });
              let _banking_temp = true; // Need this flag for SFDC Banking detail AA and PD response refer bottom json body code "BankingDetails" for clarity
              if (!_banking_detail) _banking_temp = false;
              // Old Logic: _banking_temp ? _banking_detail.account_aggregator_response ? _banking_detail.account_aggregator_response : _banking_detail.penny_drop_response : primary_banking_detail.account_aggregator_response ? primary_banking_detail.account_aggregator_response : primary_banking_detail.penny_drop_response

              if(_applicant?.ekyc_data!=null && _applicant?.ekyc_data?.err==false && _applicant?.is_ekyc_verified){
                _applicant=eKycApplicantdata(_applicant);
                _personal_detail=eKycPersonaldata(_personal_detail);
                _address_detail=eKycAddressdata(_address_detail);        
             }
      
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
              else if (_banking_detail?.account_aggregator_response) {
                final_banking_detail =
                _banking_detail.account_aggregator_response;
                is_account_aggregator = true;
              } else if (_banking_detail?.penny_drop_response) {
                final_banking_detail = _banking_detail.penny_drop_response;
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
              

              let state_pin;
              try{
      
              // Get State Code
              state_pin = await prisma.StatePin.findFirst({
                where: {
                  pincode: Number(_address_detail?.current_pincode),
                },
              });

            }

            catch(err){

            const token_reject_path = path.join(__dirname, 'no_token.txt');

            fs.appendFileSync(token_reject_path, `${id}\n`);

          continue;
            }
      
              // Get State Code - Permanent
              let additional_state_pin;
              try {
                additional_state_pin = await prisma.StatePin.findFirst({
                  where: {
                    pincode: Number(_address_detail?.additional_pincode),
                  },
                });
              } catch (error) {
                additional_state_pin = "";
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


    let l_n_t_paid = await prisma.LTCharges.findFirst({
      where: {
        lead_id: Number(id),
        status: "Completed",
      },
    });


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


    let formattedDate = "";
      if (l_n_t_paid.airpay_verify_transaction_time) {
        const dateParts = l_n_t_paid.airpay_verify_transaction_time.split(" ");
        const [day, month, year] = dateParts[0].split("-");
        formattedDate = `${year}-${month}-${day}`;
      }

         // Reference Details
         let reference_details = await prisma.ReferenceDetails.findUnique({
          where: {
            lead_id: Number(id),
          },
        });


         // BRE101 Display Details
         const displayData = _applicant?.bre_101_response?.body?.Display;

         // Micro API Responses - We need this in SFDC Body
         const _dedupe = _personal_detail?.dedupe_response;
         const _voter = _personal_detail?.voter_response;
         const _dl = _personal_detail?.dl_response;
         const _uan = _personal_detail?.uan_response;
         const _gst = _work_income_detail?.gst_response;

    const applicant_body =  {
      
        "Aadhar_Data": "Yes",
        "BRE1Details": {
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

            PAN_Number: _personal_detail?.pan_data ?? "",
            PAN_Name_on_card: _personal_detail?.pan_nameOncard ?? "",
            is_pan_verified: _personal_detail?.is_pan_verified ?? "",
            PAN_aadhaarSeedingStatus:
              _personal_detail?.pan_aadhaarSeedingStatus ?? "",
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
        "EKYC_Details": {
          "Aadhar_XML": "",
          "Aadhar_Photo": "",
          "Aadhar_Gender": "",
          "Aadhar_Street": "",
          "Aadhar_District": "",
          "Aadhar_House_No": "",
          "Aadhar_Landmark": "",
          "Aadhar_Location": "",
          "Aadhar_Full_Name": "",
          "Aadhar_Time_Stamp": "",
          "Aadhar_Father_Name": "",
          "Aadhar_Mother_Name": "",
          "Aadhar_Post_Office": "",
          "Aadhar_Husband_Name": "",
          "Aadhar_Sub_District": "",
          "Aadhar_Date_of_Birth": "",
          "Aadhar_Number_Masked": "",
          "Aadhar_Relative_Name": "",
          "Aadhar_Combined_Address": "",
          "Aadhar_Village_City_Town": ""
        },
        "BankingDetails": {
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
          )
          /*AA_Status: String(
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
        Income_Details: {
          Income_Type: _work_income_detail.mode_of_salary
            ? String(_work_income_detail.mode_of_salary)
            : "", // work and Income detail -> Mode of salary
          Income_Source: "",
          Monthly_Income: _work_income_detail?.salary_per_month
            ? String(_work_income_detail.salary_per_month)
            : "", //Table-WorkIncomeDetail ;Field-salary_per_month
          Monthly_EMI: _work_income_detail?.ongoing_emi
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
        Employment_Profile: {
          Applicant_Profile: _work_income_detail.profession
            ? String(_work_income_detail.profession)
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
          Address_Line1: _work_income_detail.flat_no_building_name
            ? String(_work_income_detail.flat_no_building_name)
            : "", //Table-WorkIncomeDetail ;Field-flat_no_building_name
          Address_Line2: _work_income_detail.street_area_locality
            ? String(_work_income_detail.street_area_locality)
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
        "UploadScreenDetails": {
          "Digital_OSV": "Yes",
          "Face_Match_or_Face_Liveliness": "Face_Match",
          "POS_Photo_Match_ID_Percentage": "",
          "Face_Match_With_ID_Proof_Check": "",
          "Face_Match_With_Address_Proof_Check": "",
          "POS_Photo_Match_Address_Proof_Percentage": ""
        },
        iTrust_Applicant_Id: _applicant.id ? String(_applicant.id) : "", //Table-ApplicantDetail ;Field-id        
        
        "Personal_Information": {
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
            Email_Address: _personal_detail.email
              ? String(_personal_detail.email)
              : "", //Table-PersonalDetail ;Field-email
            Current_Address: _address_detail.additional_type_of_residence
              ? `${_address_detail.current_flat_no_building_name} ${_address_detail.current_street_area_locality} ${_address_detail.current_town} ${_address_detail.current_landmark}`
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
            Line1_Address: _address_detail.current_flat_no_building_name
              ? String(_address_detail.current_flat_no_building_name)
              : "", //Table-AddressDetail ;Field-current_flat_no_building_name
            Line2_Address: _address_detail.current_street_area_locality
              ? String(_address_detail.current_street_area_locality)
              : "", //Table-AddressDetail ;Field-current_street_area_locality
            Line3_Address: _address_detail.current_town
              ? String(_address_detail.current_town)
              : "", //Table-AddressDetail ;Field-current_town
            City_Address: _address_detail.current_city
              ? String(_address_detail.current_city)
              : "", //Table-AddressDetail ;Field-current_city
            State_Address: _address_detail.current_state
              ? String(_address_detail.current_state)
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
            pr_Line1_Address: _address_detail.additional_flat_no_building_name
              ? String(_address_detail.additional_flat_no_building_name)
              : "", //Table-AddressDetail ;Field-additional_flat_no_building_name
            pr_Line2_Address: _address_detail.additional_street_area_locality
              ? String(_address_detail.additional_street_area_locality)
              : "", //Table-AddressDetail ;Field-additional_street_area_locality
            pr_Line3_Address: _address_detail.additional_town
              ? String(_address_detail.additional_town)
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
            Preferred_Language: _personal_detail.preferred_language
              ? String(_personal_detail.preferred_language)
              : "", //Table-PersonalDetail ;Field-preferred_language
            Disability: "",
            Add_On_Proof: "",
            Relation_With_Main_Applicant: "",
            PAN: String(_work_income_detail.pan_number), //either Table-PersonalDetail ;Field-if id_type=PAN then id_number or table-WorkIncomeDetail ;Field-PAN Number
            isPanVerified: _personal_detail.is_pan_verified ? "true" : "false", // Table-PersonalDetail ;Field-is_pan_verified
            //after discussion with mayank if pan enter then false else true 5 jun 2024
            Form_60: _work_income_detail.pan_number ? "false" : "true", // Form60 will be the inverse of is_pan_verified // Mayank told me to do this // As per CR table-WorkIncomeDetail, dropdown form 60
            Applicant_Flag: _applicant.is_primary
              ? String("primary applicant")
              : "co applicant", //Table-ApplicantDetail ;Field-applicant_type = primary/co applicant
            driving_LC:
              _personal_detail.id_type == "Driving license"
                ? String(_personal_detail.address_proof_number)
                : "", //Table-PersonalDetail ;Field-if (id_type=driving license then id_number|| address_type=driving license then address_proof_number)
            voterID:
              _personal_detail.id_type == "Voter"
                ? String(_personal_detail.address_proof_number)
                : "", //Table-PersonalDetail ;Field-if (id_type=voter then id_number|| address_type=voter then address_proof_number)
            passpost:
              _personal_detail.id_type == "Passport"
                ? String(_personal_detail.address_proof_number)
                : "", //Table-PersonalDetail ;Field-if (id_type=passport then id_number|| address_type=passport then address_proof_number)
            rationCard: "",
            is_Whatsapp_Mobile_Number: false, // Default is false as per Mayank
            CKYC_Number: "",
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
            Owner_of_Property:_applicant?.is_primary?"Yes":"No",
            City_of_Birth:_personal_detail?.city_of_birth,
            Nationality:"Indian",
            Address_For_Tax_Purpose:_address_detail?.address_for_tax_purpose === "Permanent"
            ? "Address Information"
            : _address_detail?.address_for_tax_purpose === "Communication Address"
            ? "Communication Address"
            : ""
        }
      
  }


// sfdc_submit_pwa = await crudRouterInstance?.sfdc_submit_pwa_api(salesforce_body, token_2);

applicant_list.push(applicant_body)

        }  // ends here


      let l_n_t_paid = await prisma.LTCharges.findFirst({
        where: {
          lead_id: Number(id),
          status: "Completed",
        },
      });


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
      let _push_body = {
        Token2: token_2,
        Token1: token_1,
        Location_Type:primary_address_detail?.location_type,
        Comfortable_EMI:primary_work_income?.comfortable_emi,
        Collateral_Pin_Code_New: property_detail?.pincode
        ? String("110002")
        : "",
        Address_Line_1:"New Delhi, India",
        Family_Member: primary_work_income.total_family_number
          ? String(primary_work_income.total_family_number)
          : "", //Table-WorkIncomeDetail ;Field-total_family_member
        Staying_Since: primary_address_detail.additional_no_of_year_residing
          ? String(primary_address_detail.additional_no_of_year_residing)
          : "", //Table-AddressDetail ;Field-additional_no_of_year_residing
        Total_Household_Income: primary_work_income.total_house_hold_income
          ? String(primary_work_income.total_house_hold_income)
          : "", //Table-WorkIncomeDetail ;Field-total_house_hold_income
        Loan_Type: leads[i].loan_type ? String(leads[i].loan_type) : "", //Table-Lead ;Field-loan_type
        Property_Type: leads[i].property_type ? String(leads[i].property_type) : "", //Table-Lead ;Field-property_type
        LeadDetails: {
          Salutation: String('Mr.'), // Logic- Gender = male-> Mr. , Gender = Female + Unmarried -> Ms. , gender = Female + Married -> Mrs.
          Lead_Code: leads[i].lead_code ? String(leads[i].lead_code) : "",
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
          OTP: leads[i].id,
          Purpose_Of_Loan: leads[i].purpose_of_loan
            ? String(leads[i].purpose_of_loan)
            : "", //Table-Lead ;Field-purpose_of_loan
          Latitude: leads[i].geo_lat ? String(leads[i].geo_lat) : "", // Lat of Customer POS photo     - DEFUALT PASSED FOR NOW
          Longitude: leads[i].geo_long ? String(leads[i].geo_long) : "", // long of Customer POS photo    - DEFUALT PASSED FOR NOW
          Loan_Amount: leads[i].applied_amount ? String(leads[i].applied_amount) : "", //Table-Lead ;Field-applied_amount
          Customer_Location: `${primary_address_detail.current_type_of_residence} ${primary_address_detail.current_flat_no_building_name} ${primary_address_detail.current_street_area_locality} ${primary_address_detail.current_town} ${primary_address_detail.current_landmark} ${primary_address_detail.current_pincode} ${primary_address_detail.current_city} ${primary_address_detail.current_state} ${primary_address_detail.current_no_of_year_residing}`, //Table-AddressDetail ;Field-Current address
          Lead_Source: "Digital Campaign", //Default will change later
          DSA_Connector: "",
          Is_the_Property_Selected: property_detail?.property_identification_is
            ? String(
                property_detail?.property_identification_is == "not-yet"
                  ? "No"
                  : "Yes"
              )
            : "Yes", //Table-PropertyDetail ;Field-property_identification_is
          How_did_you_come_to_know_about_us: "PWALO", //Default
        },
        LoginLODetails: {
          Mobile: '7208660193', //Table-User ;Field-username
          Employee_ID: String('ISFC4338'),
          OTP: '51359', //Table-User ;Field-otp
          OTP_Verification_Time_Stamp: '', //Table-User ;Field-otp_send_on
          LO_Name:  "Crone", //Table-User ;Field-first_name
          LO_Branch:'Shahpura Bhilwara-1', //"Gurugram-1",// need to create as per shared template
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
          Api_response_code:  leads[i]?.bre_201_response?.statuscode
            ? leads[i].bre_201_response.statuscode
            : "", //Table-BRE201Response ;Field-dump->statuscode
          time_stamp:  leads[i].bre_201_response?.timestamp
            ?  leads[i].bre_201_response.timestamp
            : "", //Table-BRE201Response ;Field-timestamp
          FinalRemarks:  leads[i].bre_201_response?.finalremarks
            ?  leads[i]?.bre_201_response.finalremarks
            : "", //Table-BRE201ResponseLog ;Field-dump->finalremarks
        },
        //// first applicant details to be of primary applicant
        ApplicantList: applicant_list,
        ReferenceDetailList: [
          {
            Name: reference_details?.reference_1_full_name
              ? reference_details?.reference_1_full_name
              : "", //Table-ReferenceDetails ;Field-reference_1_full_name
            Mobile_Number: reference_details?.reference_1_phone_number
              ? reference_details?.reference_1_phone_number
              : "", //Table-ReferenceDetails ;Field-reference_1_phone_number
            Relation_With_Customer: reference_details?.reference_1_type
              ? reference_details?.reference_1_type
              : "", //Table-ReferenceDetails ;Field-reference_1_type
            Address: reference_details?.reference_1_address
              ? reference_details.reference_1_address
              : "", //Table-ReferenceDetails ;Field-reference_1_address
            City: reference_details?.reference_1_city
              ? reference_details?.reference_1_city
              : "", //Table-ReferenceDetails ;Field-reference_1_city
            Email: reference_details?.reference_1_email
              ? reference_details.reference_1_email
              : "", //Table-ReferenceDetails ;Field-reference_1_email
            Pincode: reference_details?.reference_1_pincode
              ? reference_details?.reference_1_pincode
              : "", //Table-ReferenceDetails ;Field-reference_1_pincode
            State: reference_details?.reference_1_state
              ? reference_details?.reference_1_state
              : "", //Table-ReferenceDetails ;Field-reference_1_state
          },
          {
            Name: reference_details?.reference_2_full_name
              ? reference_details?.reference_2_full_name
              : "", //Table-ReferenceDetails ;Field-reference_2_full_name
            Mobile_Number: reference_details?.reference_2_phone_number
              ? reference_details?.reference_2_phone_number
              : "", //Table-ReferenceDetails ;Field-reference_2_phone_number
            Relation_With_Customer: reference_details?.reference_2_type
              ? reference_details?.reference_2_type
              : "", //Table-ReferenceDetails ;Field-reference_2_type
            Address: reference_details?.reference_2_address
              ? reference_details?.reference_2_address
              : "", //Table-ReferenceDetails ;Field-reference_2_address
            City: reference_details?.reference_2_city
              ? reference_details?.reference_2_city
              : "", //Table-ReferenceDetails ;Field-reference_2_city
            Email: reference_details?.reference_2_email
              ? reference_details?.reference_2_email
              : "", //Table-ReferenceDetails ;Field-reference_2_email
            Pincode: reference_details?.reference_2_pincode
              ? reference_details?.reference_2_pincode
              : "", //Table-ReferenceDetails ;Field-reference_2_pincode
            State: reference_details?.reference_2_state
              ? reference_details?.reference_2_state
              : "", //Table-ReferenceDetails ;Field-reference_2_state
          },
        ],
        PropertyDetails: {
          Is_Property_Identified: property_detail?.property_identification_is
            ? "Yes"
            : "No", //Table-PropertyDetail ;Field-property_identification_is
          Ownership_Type: "",
          Address_Line1: property_detail?.plot_house_flat
            ? String(property_detail?.plot_house_flat)
            : "", //Table-PropertyDetail ;Field-plot_house_flat
          Address_Line2: property_detail?.project_society_colony
            ? String(property_detail?.project_society_colony)
            : "", //Table-PropertyDetail ;Field-project_society_colony
          City: property_detail?.city ? String(property_detail?.city) : "", //Table-PropertyDetail ;Field-city
          Pin_Code: property_detail?.pincode
            ? String(property_detail?.pincode)
            : "", //Table-PropertyDetail ;Field-pincode
          State: property_detail?.state ? String(property_detail?.state) : "", //Table-PropertyDetail ;Field-state
          Property_Address: `${property_detail?.plot_house_flat} ${property_detail?.project_society_colony}`, //Table-PropertyDetail ;Field-concat(plot_house_flat,project_society_colony)
          Property_Address_Latitude: property_detail?.geo_lat
            ? String(property_detail?.geo_lat)
            : "", //Table-PropertyDetail ;Field-geo_lat
          Property_Address_Longitude: property_detail?.geo_long
            ? String(property_detail?.geo_long)
            : "", //Table-PropertyDetail ;Field-geo_long
          If_it_is_case_of_Property_Purchase: "",
          Property_Usage: "",
          Construction_Stage: "",
          AccountAgregator: "true",
          BankName: primary_banking_detail?.bank_name
            ? String(primary_banking_detail?.bank_name)
            : "", //Table-BankingDetail ;Field-bank_name
          BankBranchName: primary_banking_detail?.branch_name
            ? String(primary_banking_detail?.branch_name)
            : "", //Table-BankingDetail ;Field-branch_name
          TypeofAccount: primary_banking_detail?.account_type
            ? String(primary_banking_detail?.account_type)
            : "", //Table-BankingDetail ;Field-account_type
          BankAccountNumber: primary_banking_detail?.account_number
            ? String(primary_banking_detail?.account_number)
            : "", //Table-BankingDetail ;Field-account_number
          AccountOperationalSince: "2000",
          The_property_value_is_estimated_to_be:
            property_detail?.property_value_estimate
              ? String(property_detail?.property_value_estimate)
              : "", //Table-PropertyDetail ;Field-property_value_estimate
        },
        L_and_TDetails: {
          DateOfCollection:formatTodaysDate() || "", //Table-LTCharges ;Field-airpay_verify_transaction_time
          CustomerBankNameBranch: 'Shahpura Bhilwara-1',
          Status: l_n_t_paid.status ? "Active" : "", //Table-LTCharges ;Field- status
          Mode: l_n_t_paid.method ? "Sales" : "", //Table-LTCharges ;Field- Method
          Collector_Type: "LO", //Default
          Deposit_Channel: l_n_t_paid?.gateway_name?String(l_n_t_paid?.gateway_name):"",
          Amount: l_n_t_paid.payable_amount
            ? String(l_n_t_paid.payable_amount)
            : String(l_n_t_paid.airpay_verify_amount), //Table-LTCharges ;Field- payable_amount
          Instrument: instrument_lnt, // Electronic payment
          "": "",
        },
        MiscellaneousDetails: {
          Lead_Source: "Digital", //Default will change later
          Lead_Sub_Source: "fb", //Default will change later
          Tranid: `PWALO${String(leads[i].id)}`, //Table-Lead ;Field-id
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
          Test_Field_7: "",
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

        sfdc_submit_pwa_api_cron_job  =   (body, token) => {
    // Create axios
    const axiosInstance =   axios.create();
    const api_name      =   "SFDC Submit PWA API CRONE-JOB";
    
    // Log request and response of axiosInstance using Interceptors
    axiosInstance.interceptors.request.use(async(config) => {
        try{
            const data = {
                timestamp       : new Date(),
                endpoint        : config.url,
                method          : config.method,
                dump            : config.data,
                sfdc_api_name   : api_name
            }
            const APILog = await prisma.SFDCRequestLog.create({
                data: data
            })
              imoniter.insertdataimoniter('SFDCRequestLog', APILog)
            config.log = APILog;
            return await config;
        }catch(error){
            console.log(`Error occured in logging outgoing request to ${api_name} API: `, error);
            return Promise.reject(error);
        }
    });

    axiosInstance.interceptors.response.use(async (response) => {
        try{
            const data = {
                timestamp               :   new Date(),
                endpoint                :   response.config.url,
                method                  :   response.config.method,
                dump                    :   response.data,
                requestLogId            :   Number(response.config.log.id),
                sfdc_api_name           :   api_name
            }
            const APILog = await prisma.SFDCResponseLog.create({
                data: data
            })
              imoniter.insertdataimoniter('SFDCResponseLog', APILog)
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
            await prisma.SFDCResponseLog.create({
                data: data
            })
             imoniter.insertdataimoniter('SFDCResponseLog', data)
        } catch (logError) {
            console.log(`Error occured in logging incoming response from ${api_name} API: `, error);
        }
        return Promise.reject(error);
    });

    return new Promise(function(res){
        console.log('Calling SFDC Submit PWA API with these parameters')
        console.log('Headers: '+JSON.stringify({"Authorization": `Bearer ${token}`,"Content-Type": `application/json`}))
        console.log('Body: '+JSON.stringify(body))
        axiosInstance.post(
            process.env.CRONE_SF_API,
            body,{
                headers: {
                    "Authorization": `Bearer ${token}`,
                    "Content-Type": `application/json`,
                }
            }
        ).then((response) => {
            res(response)
        })
        .catch(async (error) => {
            console.log(`***** ERROR in ${api_name} API *****`)
            console.log(error)
            console.log('***************************')
            return Promise.reject(error);
        });
    })

}


        let sfdc_status;

        let status;

        sfdc_submit_pwa = await sfdc_submit_pwa_api_cron_job(_push_body, token_2);

        console.log("SFDC",sfdc_submit_pwa)



        if(sfdc_submit_pwa?.data?.Status == 'Success') {
          sfdc_status = 'Login Reject'
          status = 'Login Reject'                 // for crone cases it will update to login reject**
        } 
        let sfdc_submit_pwa_app_id = sfdc_submit_pwa?.data?.Application_Id;
        // Update the response of SFDC Submit PWA API
        let _updated_lead = await prisma.Lead.update({
          where: {
            id: Number(id),
          },
          data: {
            sfdc_submit_pwa: sfdc_submit_pwa.data,
            salesforce_application_id: sfdc_submit_pwa_app_id,
            sfdc_status:sfdc_status,
            status:status,
            sfdc_count:leads[i]?.sfdc_count + 1   //**Count Update on Hitting sfdc api for crone */
          },
        });
        sfdc_submit_pwa = _updated_lead.sfdc_submit_pwa;

      


      console.log(sfdc_submit_pwa)



    }

}



//----------------------------------------ACCOUNT AGGREGATOR --------------------------------------------------//


const getAALeads = async () => {

  console.log("STARTED AAA");
  
  const skipFilePath = path.join(__dirname, 'skip_count.txt');

  let skip_count = 0;


  // get the skip value if exists

  if(fs.existsSync(skipFilePath)) {
    skip_count = parseInt(fs.readFileSync(skipFilePath, 'utf-8'), 10)
  }



  try{

    const leads = await prisma.lead.findMany({
      where: {
        sfdc_status: 'Complete',
        salesforce_application_id: {
          not: null,  // Ensures the Salesforce application ID is not null
        },
      },
      take: 10,
      skip:skip_count
    });

  if(!leads) throw new Error("NO LEADS FOUND");

  const updated_skip = skip_count + leads?.length;

  // update the new skip value for next cron reference
  fs.writeFileSync(skipFilePath, updated_skip.toString(), 'utf-8');

  let batch = [];


  let limit = process?.env?.CRON_AA_LIMIT

   
    for(let i=0; i<leads?.length; i++) {     // iterate through the leads;


      let set_limit_reached;


      try{

      const applicant = await prisma.ApplicantDetail.findMany({
        where:{
          lead_id:Number(leads[i]?.id)
        }
      })

      if(!applicant || applicant?.length == 0) throw new Error("NO APPLICANT FOUND")

      if(applicant?.length) {

        for(app of applicant) {
          let collection = {};

          try{
            const personal = await prisma.personalDetail.findFirst({
              where:{
                applicant_id:app?.id
              }
            })

            if(!personal) throw new Error("ERROR IN PERSONAL")

            
              

            if(personal?.account_aggregator_response_initiate_by_phone && personal?.account_aggregator_response_initiate_by_phone?.["status"] == "INITIATED") {

              if(!personal?.account_aggregator_response_tracking_status || personal?.account_aggregator_response_tracking_status?.["status"] !== "COMPLETED") {

                collection = {
                  status:"INITIATED",
                  newReferenceId:personal?.account_aggregator_response_initiate_by_phone?.["referenceId"] || "",
                  mobileNumber:app?.mobile_number||"",
                  mobileType:"Mobile",
                  personAccountType:"Primary",
                  applicantName:app?.is_ekyc_verified?decrypt(app?.first_name):app?.first_name,
                  appId:leads[i]?.salesforce_application_id || "",
                  applicantType:app?.applicant_type || "",
                  trackingId:personal?.account_aggregator_response_initiate_by_phone?.["trackingId"],
                  personal_id:personal.id
                }

              }

            }
          }

          catch(err) {
            console.warn("ERROR IN APPLICANT")
          }

          if(Object.keys(collection)?.length) {

            // exit the loop if defined limit of records to be pushed is crossed in ENV
            batch = [...batch,collection]

            if(batch?.length >= limit) {
              set_limit_reached = true;
              break;
            }

          }

        }

      }

      // catch here

    }catch(err) {
      console.warn("ERROR IN APPLICANT FETCH")
    }

    if(set_limit_reached == true) break;
    }

// Create an instance of CRUDRouter
const crudRouterInstance = new CRUDRouter();
        
// Call the sfdc_supportbox_token method on the instance
const sfdc_supportbox_token = await crudRouterInstance.sfdc_supportbox_token();

// Access the access token from the response
const access_token = sfdc_supportbox_token.data.access_token;

// Continue with your logic using the access_token
console.log("Access Token:", access_token);

    
if(batch?.length == 0) throw new Error("NO CRON EXECUTED")

    // call the submit api **


    console.log("BATCHED REQUESTS",batch);

    // set interval for api call


    // logger function 

    function writeLog(message) {
      const timestamp = new Date().toISOString();
      const logMessage = `[${timestamp}] ${message}\n`;

    // Append log message
    fs.appendFile(path.join(__dirname, 'CRON_AA_LOG'), logMessage, (err) => {
        if (err) console.error("Error writing to log file:", err);
    });


  }

    let index = 0;

    let isProcessing = false; // Flag to prevent overlapping requests


    let interval = setInterval(async()=> {


      if (isProcessing) return; // Skip if a request is already running


      if (index >= batch.length) {
        clearInterval(interval); // Stop when all requests are done
        return;
      }


      isProcessing = true;


      try {

        let req = batch[index]

        const id = req.personal_id;

        let req_copy = {...req};

        delete req_copy.personal_id

        const axios_instance = axios.create();

        

        axios_instance.interceptors.request.use(request => {

          console.log("Interceptor executed with request:", request);

          writeLog(`REQUEST: APP_ID - ${req?.appId}, Tracking_ID - ${req?.trackingId}, Payload: ${JSON.stringify(request.data)}`);
          
          return request;
      }, error => {
          writeLog(`REQUEST ERROR: ${error?.message}`);
          return Promise.reject(error);
      });

      axios_instance.interceptors.response.use(response => {
        writeLog(`RESPONSE: ${response.status} ${response.config.url} - Data: ${JSON.stringify(response.data)}`);
        return response;
    }, error => {
        writeLog(`RESPONSE ERROR: ${error.message}`);
        return Promise.reject(error);
    });

        const response = await axios_instance.post(`${process.env.AA_SYNC_API}`,req_copy,{
          headers: {
              "Authorization": `Bearer ${access_token}`,
              "Content-Type": "application/json"
          }
      });


      console.log("RESPONSE FROM SALESFORCE",response)

      // if successfully pushed update the personal table

      console.log("PERSONAL ID",id)
      if(id) {

        let personal_data = await prisma.personalDetail.findUnique({
          where:{
            id:id
          }
        })

        if(!personal_data) throw new Error("CANNOT UPDATE PERSONAL DATA")

        let aggregatorObj = {...personal_data?.account_aggregator_response_initiate_by_phone};

        aggregatorObj["status"] = "PROCESSED"

        let updated_resp = await prisma.personalDetail.update({
          where:{
            id:Number(id)
          },
          data:{
            account_aggregator_response_initiate_by_phone:aggregatorObj
          }
        })

        console.log("UPDATED",updated_resp)

      }

      else {
        console.log("NO ID FOUND")
      }


    } catch (error) {
        console.error("Error processing request:",JSON.stringify(error?.response?.data));
    }

    isProcessing = false;

    index++; 

    },2000)


  }

  catch(error) {

    console.warn("INVALID DATA - NOT EXECUTED FURTHER")

  }
}


// run cron for AA 

const cluster = require('cluster');
const os = require('os');


const cron_schedule_AA = cron.schedule(process.env.CRONE_TIME_AA, () => {    // runs crone everyday at env specified time  ** RUN ECECUTION


  getAALeads();    // will execute search of leads & resubmit salesforce
  console.log("Started Crone Job");

},{ scheduled:false });

// scheduled:!cluster?.worker?.id?true:

//cluster?.worker?.id && cluster?.worker?.id == process.env.ACTIVECLUSTER



console.log("WORKER START")

// run_cron();


const test_cron = cron.schedule('* * * * *',()=> {

  const logPath = path.resolve(process.cwd(), 'hello-log.txt')
  const logMessage = `hello\n`;


  fs.appendFile(logPath, logMessage, (err) => {
    if (err) {
      console.error('Error appending to file:', err);
    } else {
      console.log('Appended "hello" to file');
    }
  });

},{ scheduled: false });



const {

  S3Client,

  PutObjectCommand,

  GetObjectCommand,

} = require("@aws-sdk/client-s3");



const s3ClientDMS = new S3Client({

  region: process.env.DMS_S3_REGION,

  credentials: {

    accessKeyId: process.env.DMS_S3_ACCESS_KEY_ID,

    secretAccessKey: process.env.DMS_S3_SECRET_ACCESS_KEY,

  },

});


// Setting up AWS SDK with S3 v3

const s3Client = new S3Client({

  region: process.env.S3_REGION,

  credentials: {

    accessKeyId: process.env.S3_ACCESS_KEY_ID,

    secretAccessKey: process.env.S3_SECRET_ACCESS_KEY,

  },

});





async function dmsUploadPending(req,res,next){

  try{
    // access token 


      // SFDC
        const sfdc_supportbox_token_func = async () => {
            // Create axios
            const axiosInstance =   axios.create();
            const api_name      =   "SFDC Support Box Token";
           
            // Log request and response of axiosInstance using Interceptors
            axiosInstance.interceptors.request.use(async(config) => {
                try{
                    const data = {
                        timestamp       : new Date(),
                        endpoint        : config.url,
                        method          : config.method,
                        dump            : config?.data,
                        sfdc_api_name   : api_name
                    }
                    const APILog = await prisma.SFDCRequestLog.create({
                        data: data
                    })
                      imoniter.insertdataimoniter('SFDCRequestLog', APILog)
                    config.log = APILog;
                    return await config;
                }catch(error){
                    console.log(`Error occured in logging outgoing request to ${api_name} API: `, error);
                    return Promise.reject(error);
                }
            });
    
            axiosInstance.interceptors.response.use(async (response) => {
                try{
                    const data = {
                        timestamp               :   new Date(),
                        endpoint                :   response.config.url,
                        method                  :   response.config.method,
                        dump                    :   response?.data,
                        requestLogId            :   Number(response.config.log.id),
                        sfdc_api_name           :   api_name
                    }
                    const APILog = await prisma.SFDCResponseLog.create({
                        data: data
                    })
                      imoniter.insertdataimoniter('SFDCResponseLog', APILog)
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
                        dump            :   error?.response?.data,
                        requestLogId    :   Number(error.response.config.log.id)
                    }
                    await prisma.SFDCResponseLog.create({
                        data: data
                    })
                     imoniter.insertdataimoniter('SFDCResponseLog', data)
                } catch (logError) {
                    console.log(`Error occured in logging incoming response from ${api_name} API: `, error);
                }
                return Promise.reject(error);
            });
    
    
            const grant_type    = process.env.SFDC_SUPPORTBOX_TOKEN_GRANT_TYPE;
            const client_id     = process.env.SFDC_SUPPORTBOX_TOKEN_CLIENT_ID;
            const client_secret = process.env.SFDC_SUPPORTBOX_TOKEN_CLIENT_SECRET;
            const username      = process.env.SFDC_SUPPORTBOX_TOKEN_USERNAME;
            const password      = process.env.SFDC_SUPPORTBOX_TOKEN_PASSWORD;
    
            return new Promise(function(res){
                axiosInstance.post(
                    `${process.env.SFDC_SUPPORTBOX_TOKEN_URL}?grant_type=${grant_type}&client_id=${client_id}&client_secret=${client_secret}&username=${username}&password=${password}`,
                    {
                        headers: {
                            "Content-Type": "application/json",
                        }
                    }
                ).then((response) => {
                    res(response)
                })
                .catch(async (error) => {
                    console.log(`***** ERROR in ${api_name} API *****`)
                    console.log(error)
                    console.log('***************************')
                });
            })
    
        }


        const sfdc_supportbox_token = await sfdc_supportbox_token_func();

        const access_token = sfdc_supportbox_token.data.access_token;


    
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


   async function getImageAsBase64(url) {

    try {

      const decodedUrl = decodeURIComponent(url);
      let key = decodedUrl.split("/").pop();

      //key = key.replace(/ /g, "%20");

      const isProd = url.includes("ITRUST-UAT");//"ITRUST-PROD");

 

      if (isProd) {

        key = `ITRUST-UAT/${key}`//`ITRUST-PROD/${key}`;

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


  // dms path fetch

  const sfdc_dms_get_doc_api_func  =   (body, token) => {
    // Create axios
    const axiosInstance =   axios.create();
    const api_name      =   "SFDC DMS GET DOC API";
   
    // Log request and response of axiosInstance using Interceptors
    axiosInstance.interceptors.request.use(async(config) => {
        try{
            const data = {
                timestamp       : new Date(),
                endpoint        : config.url,
                method          : config.method,
                dump            : config.data
            }
            const APILog = await prisma.DMSGetDocRequestLog.create({
                data: data
            })
             imoniter.insertdataimoniter('DMSGetDocRequestLog', APILog)
            config.log = APILog;
            return await config;
        }catch(error){
            console.log(`Error occured in logging outgoing request to ${api_name} API: `, error);
            return Promise.reject(error);
        }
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
            const APILog = await prisma.DMSGetDocResponseLog.create({
                data: data
            })
              imoniter.insertdataimoniter('DMSGetDocResponseLog', APILog)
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
            await prisma.DMSGetDocResponseLog.create({
                data: data
            })
              imoniter.insertdataimoniter('DMSGetDocResponseLog', data)
        } catch (logError) {
            console.log(`Error occured in logging incoming response from ${api_name} API: `, error);
        }
        return Promise.reject(error);
    });

    return new Promise(function(res){
        console.log('Calling DMS GET DOC API with these parameters')
        console.log('Headers: '+JSON.stringify({"Authorization": `Bearer ${token}`,"Content-Type": `application/json`}))
        console.log('Body: '+JSON.stringify(body))
        axiosInstance.get(
            `${process.env.DMS_GET_DOCS}${body.Salesforce_Application_Id}`,
            {
                headers: {
                    "Authorization": `Bearer ${token}`,
                    "Content-Type": `application/json`,
                    "userid":process.env.DMS_USER_ID,
                }
            }
        ).then((response) => {
            res(response)
        })
        .catch(async (error) => {
            console.log(`***** ERROR in ${api_name} API *****`)
            console.log(error)
            console.log('***************************')
            return Promise.reject(error);
        });
    })

}



const startDate = new Date('2025-04-21T00:00:00Z');
const endDate = new Date('2025-04-23T00:00:00Z');


// get existing count of leads pushed/taken

const count_path = path.join(__dirname, 'DMS_UPLOAD_COUNT.txt');

let count = 0;

let existing_count = 0;


// add with the current count

if(fs.existsSync(count_path)) {
  existing_count = parseInt(fs.readFileSync(count_path, 'utf-8'), 10) + count;

  if (!isNaN(existing_count)) {
    count += existing_count;
  }
}



const leadQuery = await prisma.Lead.findMany({
  where: {
    sfdc_status: 'Complete',
    updated_at: {
      gte: startDate,
      lt: endDate,
    },
  },
  skip:count,
  take: 1,
});

count += leadQuery?.length

console.log("LEADQUERY",leadQuery)


  // write the final count


  fs.writeFileSync(count_path, count.toString(), 'utf-8');


if(!leadQuery || leadQuery?.length == 0) throw new Error("NO LEADS FOUND SKIPPING EXECUTION");


  for(const lead of leadQuery){

    try{

    const applicant_data = await prisma.ApplicantDetail.findMany({
      where:{
        lead_id:lead?.id
      }
    })

    if(!applicant_data) throw new Error("NO APPLICANT DATA FOUND FOR THIS LEAD");


    const jsonData = await sfdc_dms_get_doc_api_func(lead.sfdc_submit_pwa, access_token);


    const processDocumentUpload = async (doc, category, subCategoryName,mime_type) => { 

      try{
 

      const kycCategory = jsonData.data.categories.find(c => c.name === category);

      const subCategory = kycCategory?.subCategories.find(sub => sub.name.trim() === subCategoryName.trim());

      if (!subCategory) {

        console.warn(`Subcategory ${subCategoryName} not found in category ${category}`);

        return;

      }

      const { awsFolderPath: folderPath } = subCategory;

      const documentBody = await getImageAsBase64(doc.document_fetch_url);

      const buffer = Buffer.from(documentBody, "base64");

      let fileName=doc.document_fetch_url.split('/').pop();

      fileName=shortenFileName(fileName,50);

      const uniqueFilename = `${folderPath}/${fileName}`;

      const params = {

        Bucket: process.env.DMS_S3_BUCKET,

        Key: uniqueFilename,

        Body: buffer,

        ContentType: mime_type

      };

      // Upload file to S3

      await s3ClientDMS.send(new PutObjectCommand(params));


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


    let customer_photo_text = `Main Applicant Photo`

    let id_proof_text = `Main Applicant KYC PAN Card`

    let address_proof_text = `Main Applicant Address Proof`

    let index = 0;

    let primary = false;

    for(const applicant of applicant_data){

      try{

        if(applicant?.is_primary){
          primary = true;
          customer_photo_text = `Main Applicant Photo`

          id_proof_text = `Main Applicant KYC PAN Card`

          address_proof_text = `Main Applicant Address Proof`

        }

        if(applicant?.is_primary == false){
          primary = false;
          index++
          customer_photo_text = `Co Applicant ${index} Photo`

          id_proof_text = `Co-Applicant ${index} KYC PAN Card`

          address_proof_text = `Co-Applicant ${index} Address Proof`
        }

        const upload_document = await prisma.UploadDocument.findMany({
          where:{
            applicant_id:Number(applicant?.id),
            is_sfdc_pushed:true,
            active:true
          }
        });

        const personalDetails = await prisma.PersonalDetail.findFirst({
          where:{
            applicant_id:Number(applicant?.id)
          }
        })

        // iterate over the docs and push it to s3


        for(const doc of upload_document){

        const categoryMapping = {

          property_paper_photos: { category: "Legal Vetting Document", subCategoryName: "Property Documents" },

          bank_statement_photo: { category: "Income Document", subCategoryName: "Bank Statement" },

          salary_slip_photos: { category: "Income Document", subCategoryName: "Salary Slip" },

          customer_photos: { category: "KYC", subCategoryName: customer_photo_text },

          other_docs: { category: "Affidavit & Others", subCategoryName: "Other Affidavits" },

          lo_selfie: { category: "Others", subCategoryName: "OSV" },

          form_60_photos: { category: "Financial Document", subCategoryName: "Form 60" },

          id_proof: { category: "KYC", subCategoryName: id_proof_text },

          address_proof: { category: "KYC", subCategoryName: address_proof_text },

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
          marriage_certificate: { category: "Other Credit Document", subCategoryName: "Marriage certificate" }

        };



        let mime_type = doc?.document_meta?.mimetype; // CHANGE FOR DYNAMIC UPDATE OF MEME TYPE IN AWS


        // conditional mapping here **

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

          else {

          mapping = categoryMapping[doc.document_type];

          }

        }

        if (mapping) {



          console.log("MAPPING FOUND")

          await processDocumentUpload(doc, mapping.category, mapping.subCategoryName,mime_type??'image/jpeg');

        } else {

          console.log("ERROR IN MAPPING")

          console.warn(`No category mapping found for document type ${doc.document_type}`);

        }


      }

      }

      catch(error){
        console.log("ERROR IN FINDING UPLOAD FOR APPLICANT")
      }

    }


  }

  catch(err){

    console.warn("ISSUE FETCHING APPLICANT DATA")

    console.log(err)

  }


  res.json({
    message:"Successfully pushed the bacth to DMS"
  })

  }


  }

  catch(parentErr){

    console.log("ERROR IN FUNCTION >>",parentErr)

    res.status(500).json({
      message:"FAILED TO EXECUTE THE PROCESS",
      error:JSON.stringify(parentErr)
    })

  }
}


module.exports = {cron_schedule,cron_schedule_AA,test_cron,dmsUploadPending}
