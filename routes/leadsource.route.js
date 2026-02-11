const express   =   require ('express')
const router    =   express.Router()

// CRUD Router
const CRUDRouter = require('./CRUDRouter')

// Prisma
// const   { PrismaClient }    =   require('@prisma/client')
// const   prisma              =   new PrismaClient()

const {prisma,PrismaClient} = require('../prisma/prisma');

// Model Setup
const model = prisma.LeadSourceMaster



class MainRouter extends CRUDRouter {
    constructor(model) {
        super(model);
    }

    setupRoutes() {
        super.setupRoutes();

    }
}


const RouterInstance        = new MainRouter(model);
const Router                = RouterInstance.getRouter();
module.exports              = Router;

