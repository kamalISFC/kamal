const express   =   require ('express')
const router    =   express.Router()

// CRUD Router
const CRUDRouter = require('./CRUDRouter')

// Prisma
// const   { PrismaClient }    =   require('@prisma/client')
// const   prisma              =   new PrismaClient()

const {prisma,PrismaClient} = require('../prisma/prisma');


// Model Setup
const model = prisma.ConnectorMaster



class MainRouter extends CRUDRouter {
    constructor(model) {
        super(model);
    }

    setupRoutes() {
        super.setupRoutes();
        this.router.get('/getconnector/:id', this.connector.bind(this));

    }

    async connector(req, res, next) {
        const { id } = req.params;
        try {
            
            let user = await prisma.User.findUnique({
                where: {
                    id: Number(id)
                }
            });

            const object =   await prisma.ConnectorMaster.findMany({
                where: {
                    branch:user.branch,                    
                }
            })
            res.json(object)
           // res.send('ok')
        } catch (error) {
            next(error)
        }

    }
}


const RouterInstance        = new MainRouter(model);
const Router                = RouterInstance.getRouter();
module.exports              = Router;

