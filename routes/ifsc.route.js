const express   =   require ('express')
const router    =   express.Router()

// CRUD Router
const CRUDRouter = require('./CRUDRouter')

// Prisma
// const   { PrismaClient }    =   require('@prisma/client')
// const   prisma              =   new PrismaClient()

const {prisma,PrismaClient} = require('../prisma/prisma');


// Model Setup
const model = prisma.IFSCMaster



class MainRouter extends CRUDRouter {
    constructor(model) {
        super(model);
    }

    setupRoutes() {
        super.setupRoutes();

        // Additional Routes
        this.router.get('/r/get-all-bank', this.get_all_bank.bind(this));
        this.router.post('/r/get-bank-ifsc', this.get_bank_ifsc.bind(this));
    }
 
    // Get all banks
    async get_all_bank(req, res, next) {
        try {
            // Get all unique banks with alphabetical order
            const object = await this.model.findMany({
                distinct: ['name'],
                orderBy: {
                    name: 'asc'
                }
            });
            
            if (!object || object.length === 0) throw Error('No data found');
            res.json(object);
        } catch (error) {
            next(error);
        }
    }

    // Get IFSC of a bank
    async get_bank_ifsc(req, res, next) {
        try {
            // Get bank from request body
            const { bank, ifsc, branch } = req.body;
            let object = null;
            
            // Get all unique banks
            // if bank name then get data by bank name
            if (bank && !branch){
                object = await this.model.findMany({
                    where: {
                        name: bank,
                    },
                    orderBy: {
                        name: 'asc'
                    }
                });
            }else if (bank && branch){
                object = await this.model.findMany({
                    where: {
                        name: bank,
                        branch: {
                            startsWith: branch
                        }
                    },
                    orderBy: {
                        name: 'asc'
                    }
                });
            }else if (ifsc){
                object = await this.model.findMany({
                    where: {
                        ifsc_code: ifsc
                    },
                    orderBy: {
                        name: 'asc'
                    }
                });
            }
            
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

