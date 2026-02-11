const express   =   require ('express')
const router    =   express.Router()

// CRUD Router
const CRUDRouter = require('./CRUDRouter')

// Prisma
// const   { PrismaClient }    =   require('@prisma/client')
// const   prisma              =   new PrismaClient()

const {prisma,PrismaClient} = require('../prisma/prisma');


prisma.$use(async (params,next)=> {

    try{

    if(params.model == 'AddressDetail' && params.action == 'update'){

        console.log("MODEL",params.model)

     
        let clause = {

        }

        if(params.args.where.id){
            clause.para = "id",
            clause.id = params.args.where.id;
        }

        if(params.args.where.applicant_id){
            clause.para = "applicant_id",
            clause.id = params.args.where.applicant_id;
        }

        // const {id} = params.args.where

        if(!clause.id || !clause.para) throw new Error("No Id Found");

        const targetModel = await prisma.AddressDetail.findFirst({
            where:{
                [clause.para]:Number(clause.id)
            },
            select:{
                applicant_id:true
            }
        })

        if(!targetModel)  throw new Error("No Data Found");

        const _applicant = await prisma.ApplicantDetail.findFirst({
            where:{
                id:Number(targetModel?.applicant_id)
            },
            select:{
                id:true,
                extra_params:true
            }
        })

        if(!_applicant) throw new Error("No Applicant Data Found");

        const qualifier = _applicant.extra_params.qualifier;

        console.log("TRIGRRED TGHE NEW ONE")

        if(qualifier){

            let copy_args = structuredClone((params?.args?.data || {}));

            const keys = Object.keys(copy_args);

            for(const key of keys){
                if(key == "extra_params"){
                    copy_args["extra_params"].progress = 100;
                    continue;
                }

                if(!["bm_status","bm_remarks"].includes(key)){
                    delete copy_args[key]
                }
            }

            console.log("COPY ARGS FINAL",copy_args)

            params.args.data = copy_args;

        }
    }

}

catch(err){

    console.log("ERROR IN ADDRESS MIDDLEWARE",err)

}

return next(params)

})


// Model Setup
const model = prisma.AddressDetail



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
            res.json(object);
        } catch (error) {
            next(error);
        }
    }
}


const RouterInstance        = new MainRouter(model);
const Router                = RouterInstance.getRouter();
module.exports              = Router;

