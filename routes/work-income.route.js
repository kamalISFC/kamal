const express   =   require ('express')
const router    =   express.Router()

// CRUD Router
const CRUDRouter = require('./CRUDRouter')

// Prisma
// const   { PrismaClient }    =   require('@prisma/client')
// const   prisma              =   new PrismaClient()

const {prisma,PrismaClient} = require('../prisma/prisma');


prisma.$use(async (params, next) => {
  const isTargetModel = params.model === 'WorkIncomeDetail';
  const isCreate = params.action === 'create';
  

  if(isTargetModel){
  console.log( params.action,"METHOD")

  }

//   console.log( params.model,"MODEL")


// //     console.log("Data:", params.args?.data);
//   console.log("WHERE:", params.args?.where)

  if (!isTargetModel || !isCreate) {
    return next(params); // Not our target scenario, continue as usual
  }

  

//   console.log(">> Prisma Middleware Triggered");
//   console.log("Model:", params.model);
//   console.log("Action:", params.action);
// //   console.log("Data:", params.args?.data);
//   console.log("WHERE:", params.args?.where)

//   console.log("PARAMS FOR UPDATE",params)

  try {
    let applicant_id = params?.args?.data?.applicant_id;

    const checkExisting = await prisma.WorkIncomeDetail.findFirst({
        where:{
            applicant_id:Number(applicant_id)
        }
    });

    if(checkExisting && checkExisting?.id){

        return checkExisting;
    }
    
  } catch (err) {   

    console.log(err,"error from middleware work-income")
    // Fail-safe: allow request to continue unblocked
  }

  return next(params);
});


// Model Setup
const model = prisma.WorkIncomeDetail


class MainRouter extends CRUDRouter {
    constructor(model) {
        super(model);
    }

    setupRoutes() {
        super.setupRoutes();

        // Additional Routes
        this.router.get('/by-lead/:lead_id', this.getByLead.bind(this));

        // GST API
        this.router.post('/gst/:applicant_id', this.gst.bind(this));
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

    // GST API
    async gst(req, res, next) {

        let id;
        try {
            const { applicant_id } = req.params;
            let object = await prisma.WorkIncomeDetail.findFirst({
                where: {
                    applicant_id: Number(applicant_id)
                }
            });

            id = object?.id;
            let applicant_data = await prisma.ApplicantDetail.findUnique({
                where: {
                    id: object.applicant_id
                }
            });

            if (!object || object.length === 0) throw Error('No Work Income data found for this applicant.');

            const body_old =  {
                "consent"       :   "Y",
                "gstin"         :   object.gst_number,
                "clientData"    :   {
                    "caseId": applicant_id
                }

            }

            const body_new = {
                "consent"       :   "Y",
                "gstin"         :   object.gst_number,
                "clientData"    :   {
                    "caseId": applicant_id
                }
            }

            const random_type = await prisma.thirdPartyApiCollection.findMany({
                where: {
                    type: 'GST',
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
                    type: 'GST',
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

            let response;

            if(selectedTypeId == 0) {
                response = await this.gst_api(body_old)
            }

            else {
                response = await this.gst_api_new(body_new)
            }

           
            // Update Verified Boolean
            let is_gst_verified = false;
            try{
                if(response.data.statusCode != 200 && response.data.statusCode != 101){
                    is_gst_verified = false;
                }else{
                    is_gst_verified = true;
                }
            }catch(error){
                is_gst_verified = false;
            }

            
            let final_response = JSON.parse(JSON.stringify(response?.data || response || {}));
            final_response = { ...final_response, vendor_name: selectedTypeId == 0?"Karza":"Hyperverge" };

            // Update Work Income Response Data
            object =  await prisma.WorkIncomeDetail.update({
                where   :   {
                    id  :   Number(object.id)
                },
                data: {
                    'gst_response'  : final_response,
                    'is_gst_verified': is_gst_verified
                }
            })


            res.json({
                work_income_detail: object,
                gst_response: response.data,
                help_text: "Front end team, take a note that we are storing the gst response in the work income detail table. This was a requirement from the client."
            });

        } catch (error) {

            // if(error.message == 'ERROR IN GST API') {
            //     // Update Work Income Response Data
            // await prisma.WorkIncomeDetail.update({
            //     where   :   {
            //         id  :   Number(id)
            //     },
            //     data: {
            //         'gst_response'  : error.resp,
            //         'is_gst_verified': false
            //     }
            // })
            // }
            next(error);
        }
    }
}

const RouterInstance        = new MainRouter(model);
const Router                = RouterInstance.getRouter();
module.exports              = Router;


