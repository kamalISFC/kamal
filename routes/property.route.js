const express   =   require ('express')
const router    =   express.Router()

// CRUD Router
const CRUDRouter = require('./CRUDRouter')

// Prisma
// const   { PrismaClient }    =   require('@prisma/client')
// const   prisma              =   new PrismaClient()

const {prisma,PrismaClient} = require('../prisma/prisma');


// Model Setup
const model = prisma.PropertyDetail



class MainRouter extends CRUDRouter {
    constructor(model) {
        super(model);
    }

    setupRoutes() {
        super.setupRoutes();

        // Additional Routes
        this.router.get('/by-lead/:lead_id', this.getByLead.bind(this));

        //check property papers
        this.router.post('/check-property-papers', this.checkPropertyPapers.bind(this));
        this.router.get('/property-paper-types/:state', this.getPropertyPaperTypes.bind(this));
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

    // property docs applicable 
async checkPropertyPapers(req, res, next) {
    try {
        const {Authority_Name, Property_Category, Property_Transaction_Type, Type_of_Property} = req.body;
        if (!Authority_Name || !Property_Category || !Property_Transaction_Type || !Type_of_Property) {
            return res.status(400).json({ message: "Missing required fields" });
        }
        const _propertyPapers = await prisma.propertyPapersChecker.findMany({
            where: {
                Authority_Name,
                Property_Category,
                Property_Transaction_Type,
                Type_of_Property
            },
            select: {
                Property_Papers: true,
            }
        });
        return res.status(200).json({data: _propertyPapers});
    } catch (error) {
        console.error("🚀 ~ checkPropertyPapers ~ error:", error)
        next(error);
    }
}

async getPropertyPaperTypes (req, res, next) {
    const {state} = req.params;
    try {
        const propertyPaperTypes = await prisma.propertyPapersChecker.findMany({
            where: {
                state: {
                    equals: state.toLowerCase(), // Convert the frontend state to lowercase
                    mode: "insensitive",        // Perform a case-insensitive match
                },
            },
            select: {
                Property_Category: true,
                Property_Transaction_Type: true,
                Type_of_Property: true,
                Authority_Name: true,
            }
        });
        // Function to create arrays for each property
        function createPropertyArrays(papers) {
            const result = {};

            papers.forEach(paper => {
                for (const [key, value] of Object.entries(paper)) {
                    if (!result[key]) {
                        result[key] = [];
                    }
                    if (!result[key].includes(value)) {
                        result[key].push(value);
                    }
                }
            });

            return result;
        }

        const propertyArrays = createPropertyArrays(propertyPaperTypes);
        return res.status(200).json({data: propertyArrays});
    } catch (error) {
        console.error("🚀 ~ getPropertyPaperTypes ~ error:", error)
        next(error);
    }
}
}


const RouterInstance        = new MainRouter(model);
const Router                = RouterInstance.getRouter();
module.exports              = Router;

