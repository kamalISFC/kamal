const express   =   require ('express')
const router    =   express.Router()

// CRUD Router
const CRUDRouter = require('./CRUDRouter')

// Prisma
// const   { PrismaClient }    =   require('@prisma/client')
// const   prisma              =   new PrismaClient();

const {prisma,PrismaClient} = require('../prisma/prisma');



// prisma middleware to handle data loss ** As identified in CIBIL CASE


prisma.$use(async (params, next) => {
    const isTargetModel = ['PersonalDetail', 'AddressDetail'].includes(params.model || '');
    const isUpdate = params.action === 'update' || params.action === 'updateMany';

    console.log(">> Prisma Middleware Triggered");
    // console.log("Model:", params.model);
    // console.log("Action:", params.action);
    // console.log("Data:", params.args?.data);

  
    const filterFields = ['gender','id_type','selected_address_proof'];
  
    if (isTargetModel && isUpdate) {

          const cleanedData = { ...params.args.data };

          let found = false;
  
          for (const key of Object.keys(cleanedData)) {
            if (filterFields.includes(key) && (cleanedData[key] === '' || cleanedData[key] === null)) {
              delete cleanedData[key];

              found = true;

            }
          }

          if(found == true){
            params.args.data = cleanedData;
          }

        //   console.log("CLEANED",cleanedData)
          
      
    }
  
    return next(params);
  });

// Model Setup
const model = prisma.PersonalDetail



class MainRouter extends CRUDRouter {
    constructor(model) {
        super(model);
    }

    setupRoutes() {
        super.setupRoutes();

        // Additional Routes
        this.router.get('/by-applicant/:applicant_id', this.getByApplicant.bind(this));
    }

    // Get Model Details by Applicant ID
    async getByApplicant(req, res, next) {
        try {
            const { applicant_id } = req.params;
            const object = await this.model.findMany({
                where: {
                    applicant_id: Number(applicant_id)
                },
                orderBy: {
                    updated_at: 'desc'
                }
            });
            
            if (!object || object.length === 0) throw Error('No data found');
            res.json({personal_detail: object[0]});
        } catch (error) {
            next(error);
        }
    }
}


const RouterInstance        = new MainRouter(model);
const Router                = RouterInstance.getRouter();
module.exports              = Router;

