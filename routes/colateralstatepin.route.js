const express   =   require ('express')
const router    =   express.Router()

// Prisma
// const   { PrismaClient }    =   require('@prisma/client')
// const   prisma              =   new PrismaClient()
const {prisma,PrismaClient} = require('../prisma/prisma');


// Model Setup
const model = prisma.CoLateralStatePin

// Get List of Objects
router.get('/', async(req, res, next) => {
    try {
        const object =   await model.findMany({})
        res.json(object)
    } catch (error) {
        next(error)
    }
})

// Get Single Object
.get('/:pincode', async(req, res, next) => {
    try {
        
        const { pincode } = req.params
        const object =   await prisma.CoLateralStatePin.findFirst({
            where   :   {
                pincode  :   Number(pincode)
            }
        })
        res.json(object)
    }catch(error) {
        next(error)
    } 
})

module.exports = router;
