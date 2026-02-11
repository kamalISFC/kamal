const express   =   require ('express')
const router    =   express.Router()

// Prisma
// const   { PrismaClient }    =   require('@prisma/client')
// const   prisma              =   new PrismaClient()

const {prisma,PrismaClient} = require('../prisma/prisma');

// Model Setup
const model = prisma.AccountBankList

// Get List of Objects
router.get('/', async(req, res, next) => {
    try {
        const object =   await model.findMany()
        res.json(object)
       // res.send('ok')
    } catch (error) {
        next(error)
    }
})



module.exports = router;
