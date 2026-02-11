const express   =   require ('express')
const router    =   express.Router()
const { is_authenticated }  =   require('../middleware/auth')

// CRUD Router
const CRUDRouter = require('./CRUDRouter')

// Prisma
// const   { PrismaClient }    =   require('@prisma/client')
// const   prisma              =   new PrismaClient()

const {prisma,PrismaClient} = require('../prisma/prisma');


// Model Setup
const model = prisma.FollowUp



class MainRouter extends CRUDRouter {
    constructor(model) {
        super(model);
    }

    setupRoutes() {
        super.setupRoutes();

        this.router.get('/by-applicant/:applicant_id', this.getByApplicant.bind(this));
        this.router.get('/by-lead/:lead_id', this.getByLead.bind(this));
        this.router.get('/by-lo/:lo_id', this.getByLO.bind(this));
    }

    async getList(req, res, next) {
        try {
            const { start_date, end_date, yesterday, id, page_size, page, search, lo_id, applicant_id, lead_id } = req.query;
            
            const take = parseInt(page_size) || 10;
            const skip = page && page_size ? (page - 1) * parseInt(page_size) : 0;
    
            let whereClause = {};
            
            // Add date filtering to the where clause if dates are provided
            if (start_date && end_date && !yesterday) {
                whereClause.follow_up_date = {
                    gte: new Date(start_date),
                    lte: new Date(end_date),
                };
            } else if (start_date && end_date && yesterday) {
                whereClause.follow_up_date = {
                    gte: new Date(start_date),
                    lt: new Date(end_date),
                };
            }
            
            if(lo_id) whereClause.lo_id = Number(lo_id);

            if(applicant_id) whereClause.applicant_id = Number(applicant_id);

            if(lead_id) whereClause.lead_id = Number(lead_id);

            const object = await this.model.findMany({
                where: whereClause,
                skip,
                take,
                orderBy: {
                    updated_at: 'desc'
                }
            });
            
            if (!object || object.length === 0) throw Error('No data found');

            res.json({follow_up: object});
        } catch (error) {
            next(error);
        }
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

            res.json({follow_up: object});
        } catch (error) {
            next(error);
        }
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

            res.json({follow_up: object});
        } catch (error) {
            next(error);
        }
    }


    // Get Model Details by Applicant ID
    async getByLO(req, res, next) {
        try {
            const { lo_id } = req.params;
            const object = await this.model.findMany({
                where: {
                    lo_id: Number(lo_id)
                },
                orderBy: {
                    updated_at: 'desc'
                }
            });
            
            if (!object || object.length === 0) throw Error('No data found');

            res.json({follow_up: object});
        } catch (error) {
            next(error);
        }
    }
}


const RouterInstance        = new MainRouter(model);
const Router                = RouterInstance.getRouter();
module.exports              = Router;

