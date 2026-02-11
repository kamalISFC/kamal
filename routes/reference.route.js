const express   =   require ('express')
const router    =   express.Router()

// CRUD Router
const CRUDRouter = require('./CRUDRouter')

// Prisma
// const   { PrismaClient }    =   require('@prisma/client')
// const   prisma              =   new PrismaClient()

const {prisma,PrismaClient} = require('../prisma/prisma');

// prisma middleware to handle data loss ** As identified in CIBIL CASE


prisma.$use(async (params, next) => {
  const isTargetModel = params.model === 'ReferenceDetails';
  const isUpdate = params.action === 'update' || params.action === 'updateMany';


  // reference create and update both handling for row missing issue

  if(isTargetModel && params.action == 'create' || isUpdate){
    let data = params.args.data;

    
    if(data.hasOwnProperty("lead_id") && (!data["lead_id"] || data["lead_id"] == null)){
      params.args.data = {}; // Prevent update by sending empty data
        return next(params);

    }
  }
  if(params.model === 'WorkIncomeDetail' && (params.action == 'create' || isUpdate)){

    let data = params.args.data;


    console.log("DATA IDENTIFIED",data)
    if(data.hasOwnProperty("applicant_id") && (!data["applicant_id"] || data["applicant_id"] == null)){
      params.args.data = {}; // Prevent update by sending empty data
        return next(params);
    }
  }

  if (!isTargetModel || !isUpdate) {
    return next(params); // Not our target scenario, continue as usual
  }

  // console.log(">> Prisma Middleware Triggered");
  // console.log("Model:", params.model);
  // console.log("Action:", params.action);
  // console.log("Data:", params.args?.data);

  // console.log("PARAMS FOR UPDATE",params)

  try {
    let leadId = null;

    // Determine lead_id based on where clause
    if (params?.args?.where?.id) {
      const reference = await prisma.ReferenceDetails.findFirst({
        where: { id: Number(params.args.where.id) },select:{lead_id:true},
      });
      leadId = reference?.lead_id;
    } else if (params?.args?.where?.lead_id) {
      leadId = Number(params.args.where.lead_id);
    }

    if (!leadId) {
      console.warn("No lead_id could be determined, continuing normally");
      return next(params);
    }

    const lead = await prisma.Lead.findFirst({ where: { id: leadId },select:{bre_201_response:true,bm_submit:true,applicant_type:true}});

    if (!lead) {
      console.warn(" Lead not found for id:", leadId);
      return next(params);
    }

    if (lead.bre_201_response || lead?.bm_submit == true || (lead?.applicant_type == 'C' || lead?.applicant_type == 'G')) {
      console.log("Lead has bre_201_response, cancelling update");
      params.args.data = {}; // Prevent update by sending empty data
    }
  } catch (err) {
    console.error(" Error in Prisma middleware:", err);
    // Fail-safe: allow request to continue unblocked
  }

  // console.log("returned params>>>",params)

  return next(params);
});

// Model Setup
const model = prisma.ReferenceDetails



class MainRouter extends CRUDRouter {
    constructor(model) {
        super(model);
    }

    setupRoutes() {
        super.setupRoutes();

        // Additional Routes
        this.router.get('/by-lead/:lead_id', this.getByLead.bind(this));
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
}


const RouterInstance        = new MainRouter(model);
const Router                = RouterInstance.getRouter();
module.exports              = Router;

