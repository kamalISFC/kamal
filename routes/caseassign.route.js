const express = require('express');
const router = express.Router();

// CRUD Router
const CRUDRouter = require('./CRUDRouter');

// Prisma
// const { PrismaClient } = require('@prisma/client');
// const prisma = new PrismaClient();

const {prisma,PrismaClient} = require('../prisma/prisma');


// Model Setup
const model = prisma.lead; // Should be lowercase "lead" as per the Prisma naming conventions

class MainRouter extends CRUDRouter {
    constructor(model) {
        super(model);
    }

    setupRoutes() {
        super.setupRoutes();

        // Additional Routes
        this.router.get('/loID/:lo_ID', this.case_assign_get_lead.bind(this));
    }

  
    async case_assign_get_lead(req, res, next) {
        const lo_ID = req.params.lo_ID;

        console.log('req.params', req.params.lo_ID);

        // User
        let user;
        try {
            user = await prisma.user.findUnique({
                where: {
                    id: Number(lo_ID)
                }
            });

            if (!user) {
                throw new Error('No LO User data found for this lead');
            }
        } catch (error) {
            console.error('Error finding user:', error);
            return res.status(404).json({ error: 'User not found' });
        }

        try {
            // SupportBox Token
            const sfdc_supportbox_token = await this.sfdc_supportbox_token();
            const access_token = sfdc_supportbox_token.data.access_token;

            await this.delay(5000); // add a 5 second await delay

            // Login API
            const sfdc_login = await this.sfdc_login_api({
                "empId": String(user.employee_code ?? "IFSC000"), // "ISFC105",
                "branch": String(user.branch ?? "") //"Seelampur-1"
            }, access_token);

            const token_1 = sfdc_login.data.Token1;
            const token_2 = sfdc_login.data.Token2;

            if (!token_1 || !token_2) {
                throw new Error('No Token found');
            }

            await this.delay(5000); // add a 5 second await delay

            // Case Assign Lead Details API
            let today = new Date(); 
            let priorDate = new Date(new Date().setDate(today.getDate() - 90));
            console.log(await this.convertDate(today))
            console.log(await this.convertDate(priorDate));

            


            const body = {
                Token1: token_1,
                LO_Id: String(user.employee_code ?? "IFSC000"),
                Branch: String(user.branch ?? ""),
               // Count: 10
               From_Date: await this.convertDate(priorDate),
               To_Date: await this.convertDate(today)
            };

            console.log(body)

 
            const case_assign_response = await this.sfdc_caseassign_lead(body, access_token);
            let case_assign_data = case_assign_response.data.leadDetailList;
              
            let i=0;

            // Use Promise.all to handle async operations within a loop
            await Promise.all(case_assign_data.map(async (lead) => {

                // Check if lead exists
                const existingLead = await prisma.lead.findFirst({
                    where: {
                        lead_code: lead.Lead_Code
                    }
                });

                //Vijay Uniyal Changes on 6 jun 2024
                // Create lead if not exists
                if (!existingLead && lead.Mobile_Number!=null && lead.Mobile_Number!="") {
                    const leadDetails = {
                        extra_params: {
                            "progress": 28,
                            "progress_without_eligibility": 33
                          },
                        lo_branch: String(user.branch ?? ""),
                        lo_id: Number(lo_ID),
                        is_mobile_verified: false,
                        purpose_of_loan: lead.Purpose_Of_Loan=='Plot Purchase and Construction'?'Plot + Construction':lead.Purpose_Of_Loan=='Home Improvement'?'Home Renovation':lead.Purpose_Of_Loan,
                        case_assign: true,
                        applied_amount:lead.Loan_Amount,
                        lead_code: lead.Lead_Code
                    };

                    let newLead = await prisma.lead.create({
                        data: leadDetails
                    });
                    let dob =lead.Date_of_Birth!=""? lead.Date_of_Birth.split("/").reverse().join("-"):"";

                    const applicantDetails = {
                        extra_params:{
                            "dl_ran": null,
                            "pf_ran": null,
                            "gst_ran": null,
                            "pan_ran": null,
                            "progress": 57,
                            "DL_Status": null,
                            "qualifier": false,
                            "voter_ran": null,
                            "GST_Status": null,
                            "PAN_status": null,
                            "UAN_Status": null,
                            "eligibility": false,
                            "is_existing": false,
                            "Voter_Status": null,
                            "previous_pf_uan": "",
                            "upload_progress": 0,
                            "banking_progress": 0,
                            "is_existing_done": false,
                            "previous_id_number": "",
                            "previous_gst_number": "",
                            "is_ekyc_performed_id": false,
                            "qualifier_api_progress": 0,
                            "required_fields_status": {
                              "loan_type": false,
                              "first_name": true,
                              "date_of_birth": lead.Date_of_Birth!=null?true:false,
                              "mobile_number": false,
                              "property_type": false,
                              "applied_amount": lead.Loan_Amount!=null?true:false,
                              "purpose_of_loan": lead.Purpose_Of_Loan!=null?true:false
                            },
                            "eligibility_api_progress": 0,
                            "is_ekyc_performed_address": false,
                            "previous_address_proof_number": "",
                            "upload_required_fields_status": {
                              "form_60": false,
                              "id_proof": false,
                              "salary_slip": false,
                              "address_proof": false,
                              "upload_selfie": false,
                              "customer_photo": false,
                              "property_paper": false
                            }
                          },
                        lead_id: Number(newLead.id),
                        applicant_type: 'Primary Applicant',
                        is_primary: true,
                        first_name: lead.Customer_First_Name,
                        last_name: lead.Customer_Last_Name,
                        date_of_birth: dob,
                        mobile_number: lead.Mobile_Number
                    }

                    await prisma.ApplicantDetail.create({
                        data: applicantDetails
                    });

                    i++;
                }
            }));

            res.json(i);
        } catch (error) {
            console.error('Error fetching case assign lead data:', error);
            res.status(500).json({ error: 'Internal server error' });
        }
    }

    async convertDate(date) {
        let yyyy = date.getFullYear().toString();
        let mm = (date.getMonth()+1).toString();
        let dd  = date.getDate().toString();
      
        let mmChars = mm.split('');
        let ddChars = dd.split('');
      
        return yyyy + '-' + (mmChars[1]?mm:"0"+mmChars[0]) + '-' + (ddChars[1]?dd:"0"+ddChars[0]);
      }
}

const RouterInstance = new MainRouter(model);
const Router = RouterInstance.getRouter();
module.exports = Router;
