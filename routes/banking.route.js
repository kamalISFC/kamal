const express   =   require ('express')
const router    =   express.Router()

// CRUD Router
const CRUDRouter = require('./CRUDRouter')

// Prisma
// const   { PrismaClient }    =   require('@prisma/client')
// const   prisma              =   new PrismaClient()

const {prisma,PrismaClient} = require('../prisma/prisma');

const { encrypt, decrypt,eKycApplicantdata,eKycPersonaldata,eKycAddressdata } = require('./crypto_ext'); //EKYC Data Encryption
// Model Setup
const model = prisma.BankingDetails



class MainRouter extends CRUDRouter {
    constructor(model) {
        super(model);
    }

    setupRoutes() {
        super.setupRoutes();

        // Additional Routes
        this.router.get('/by-lead/:lead_id', this.getByLead.bind(this));
        this.router.get('/by-applicant/:applicant_id', this.getByApplicant.bind(this));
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

    // Get Model Details by Lead ID
    async getByApplicant(req, res, next) {
        try {
            const { applicant_id } = req.params;
            let object = await this.model.findMany({
                where: {
                    applicant_id: Number(applicant_id)
                },
                orderBy: {
                    updated_at: 'desc'
                }
            });            
            if (!object || object.length === 0) throw Error('No data found');

            if(object.ekyc_data!=null && object.ekyc_data.err==false){
                object=eKycApplicantdata(object);
            }

               // sanitize sensitive bank details before sending response
            /*object = object.map(item => {
                return { ...item, account_number: null, ifsc_code: null };
            });*/
            res.json(object);
        } catch (error) {
            next(error);
        }
    }

}


const RouterInstance        = new MainRouter(model);
const Router                = RouterInstance.getRouter();
module.exports              = Router;

