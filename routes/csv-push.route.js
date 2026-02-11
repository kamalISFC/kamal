const express   =   require ('express')
const router    =   express.Router()
const fs        =   require("fs");
const { parse } =   require("csv-parse");

// Prisma
// const   { PrismaClient }    =   require('@prisma/client')
// const   prisma              =   new PrismaClient()

const {prisma,PrismaClient} = require('../prisma/prisma');


// Model Setup
const model = prisma.StatePin


// Get List of Objects
router.get('/state-pin-csv-push', async(req, res, next) => {
    try {
        let a = [];
        fs.createReadStream("./public/state-pin-master.csv")
            .pipe(parse({ delimiter: ",", from_line: 2 }))
            .on("data", async function (row) {
                
                await a.push({
                    state        : String(row[1]),
                    district     : String(row[2]),
                    city         : String(row[3]),
                    pincode      : Number(row[4]),
                    state_code   : Number(row[5]),
                })

            })
            .on("end",async function () {
                console.log("finished");
                let b = await prisma.StatePin.createMany({
                    data: a
                })
                res.send({message: "Pushed"})
            })
    } catch (error) {
        next(error)
    }
})

// Get List of Objects
router.get('/ogl-csv-push', async(req, res, next) => {
    try {
        let a = [];
        fs.createReadStream("./public/ogl-master.csv")
            .pipe(parse({ delimiter: ",", from_line: 2 }))
            .on("data", async function (row) {
                // console.log(row[0]);
                // console.log((row[1]=='true')?true:false);

                await a.push({
                    pincode: Number(String(row[0])),
                    ogl: (String(row[1]) == 'TRUE')?true:false,
                })
            })
            .on("end",async function () {
                console.log("finished");
                await prisma.OGL.createMany({
                    data: a
                })
                res.send({message: "Pushed"})
            })
    } catch (error) {
        next(error)
    }
})

// Get List of Objects
router.get('/company-list-csv-push', async(req, res, next) => {
    try {
        let a = [];
        fs.createReadStream("./public/company-list.csv")
            .pipe(parse({ delimiter: ",", from_line: 2 }))
            .on("data", async function (row) {
                
                await a.push({
                    name        : String(row[1]),
                    cin_number  : String(row[2]),
                    gst_number  : String(row[3]),
                    status      : String(row[4]),
                })
            })
            .on("end",async function () {
                console.log("finished");
                await prisma.CompanyList.createMany({
                    data: a
                })
                res.send({message: "Pushed"})
            })
    } catch (error) {
        next(error)
    }
})

// CSV Push for IFSC Code
router.get('/ifsc-code-csv-push', async(req, res, next) => {
    try {
        let a = [];
        fs.createReadStream("./public/ifsc-master.csv")
            .pipe(parse({ delimiter: ",", from_line: 2 }))
            .on("data", async function (row) {
                await a.push({
                    ifsc_code   :   String(row[1]),
                    name        :   String(row[2]),
                    branch      :   String(row[3]),
                    status      :   String(row[4]) == 'Active' ? true : false,
                })
            })
            .on("end",async function () {
                console.log("finished");
                await prisma.IFSCMaster.createMany({
                    data: a
                })
                res.send({message: "Pushed"})
            })
    } catch (error) {
        next(error)
    }
})

module.exports = router;
