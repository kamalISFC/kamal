const express   =   require ('express')
const router    =   express.Router()

// CRUD Router
const CRUDRouter = require('./CRUDRouter')

// Prisma
// const   { PrismaClient }    =   require('@prisma/client')
// const   prisma              =   new PrismaClient()

const {prisma,PrismaClient} = require('../prisma/prisma');


// Model Setup
const model = prisma.remarkLog;



class MainRouter extends CRUDRouter {
    constructor(model) {
        super(model);
    }

    setupRoutes() {
        super.setupRoutes();

        //check remarks history
        this.router.get('/history/:lead_id', this.remarksHistory.bind(this));
    }

    // Get Remarks History by Lead ID

    async remarksHistory(req, res, next) {
        try {
            const { lead_id } = req.params;
            const object = await this.model.findMany({
                where: {
                    leadId: Number(lead_id)
                },
                select: {
                    id: true,
                    leadId: true,
                    remark: true,
                    relatedTable: true,
                    timestamp: true,
                },
                orderBy: {
                    timestamp: 'desc'
                }
            });

            if (!object || object.length === 0) throw Error('No data found');
            res.json(object);
        } catch (error) {
            console.log("🚀 ~ MainRouter ~ remarksHistory ~ error:", error)
            next(error);
        }
    }
}


const RouterInstance        = new MainRouter(model);
const Router                = RouterInstance.getRouter();
module.exports              = Router;
