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
const model = prisma.Session



class MainRouter extends CRUDRouter {
    constructor(model) {
        super(model);
    }

    setupRoutes() {

        super.setupRoutes();

        // Override the default routes
        this.router.get('/:id',is_authenticated , this.getSingle.bind(this));

    }
}


const RouterInstance        = new MainRouter(model);
const Router                = RouterInstance.getRouter();
module.exports              = Router;
