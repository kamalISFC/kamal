const express = require('express')
const router = express.Router()
const multer =   require('multer'); // for handling multipart/form-data 
const fs        =   require("fs");
const { parse } =   require("csv-parse");
const path = require('path');
const xlsx = require('xlsx');
const { v4: uuidv4 } = require('uuid');



// CRUD Router
const CRUDRouter = require('./CRUDRouter')

// Prisma
// const { PrismaClient } = require('@prisma/client')
const { is_super_admin, is_admin, is_admin_or_super_admin, logger_middleware } = require('../middleware/auth')
// const prisma = new PrismaClient()
const {prisma,PrismaClient} = require('../prisma/prisma');

// Model Setup
const model = prisma.User

const { S3Client, PutObjectCommand, GetObjectCommand } = require('@aws-sdk/client-s3');
const { random } = require('lodash');

    const s3Client = new S3Client({
    region: process.env.S3_REGION,
    credentials: {
        accessKeyId: process.env.S3_ACCESS_KEY_ID,
        secretAccessKey: process.env.S3_SECRET_ACCESS_KEY
    }
});


// Helper function to convert stream to buffer
const streamToBuffer = async (stream) => {
  return new Promise((resolve, reject) => {
    const chunks = [];
    stream.on("data", (chunk) => chunks.push(chunk));
    stream.on("end", () => resolve(Buffer.concat(chunks)));
    stream.on("error", reject);
  });
};


const storage   = multer.memoryStorage(); // Store the file in memory
const upload = multer({ dest: 'public/' });
const memoryUpload = multer({ storage: multer.memoryStorage() }); // used for S3 uploads

// const upload = multer({ dest: 'uploads/' }); // Directory for uploaded files

// Consts for SMS Credentials
const RESET_LINK           =    process.env.RESET_LINK;
const SMS_DltEntityId       =   process.env.SMS_DltEntityId;
const SMS_DltTemplateId     =   process.env.SMS_DltTemplateId;
const SMS_SmsType           =   process.env.SMS_SmsType;


class MainRouter extends CRUDRouter {
    constructor(model) {
        super(model);
    }

    setupRoutes() {
        // super.setupRoutes();

        // Additional Routes
        this.router.get('/get-user-roles/', this.get_user_roles.bind(this));
        this.router.get('/get-user-departments/', this.get_user_department.bind(this));
        this.router.get('/get-user-branches/', this.get_user_branch.bind(this));

        this.router.post('/add-user/',          [is_admin_or_super_admin, logger_middleware], this.add_user.bind(this));
        this.router.post('/edit-user/:id',      [is_admin_or_super_admin, logger_middleware], this.edit_user.bind(this));
        this.router.post('/delete-user/:id',    [is_admin_or_super_admin, logger_middleware], this.delete_user.bind(this));
        
        
        this.router.post('/assign-lo',  this.assign_lo.bind(this));
        this.router.post('/get-user-list/', this.get_user_list.bind(this));
        this.router.get('/get-activity-logs/', this.getLog.bind(this));
        this.router.post('/upload-csv',upload.single('file'),this.upload_csv.bind(this));
        this.router.post('/upload-csv-state-pin',upload.single('file'), this.upload_csv_state_pin.bind(this));
        this.router.post('/upload-csv-branch-master',upload.single('file'), this.upload_csv_branch_master.bind(this));
        this.router.post('/upload-csv-colateral-state-pin',upload.single('file'), this.upload_csv_colateral_state_pin.bind(this));
        this.router.post('/upload-csv-incentive',upload.single('file'), this.uploadIncentiveCSV.bind(this));
        this.router.post('/lo-bm-relation', this.lo_bm_relation.bind(this));
        this.router.get('/get-bm-lo-users-code', this.getBranchManagerAndLoanOfficerCodes.bind(this));
        this.router.get('/get-bm-lo-users-list', this.getUsersRelatedToLead.bind(this));
        this.router.post('/update-lead-assignee', this.updateLeadAssignee.bind(this));
        this.router.get('/get-user-leads/:loId', this.getUserLeads.bind(this));
        this.router.get('/user-mapping-list', this.userMappingList.bind(this));
        this.router.delete('/delete-user-mapping/:id', this.removeUserMapping.bind(this));
        this.router.post('/maintenance-configuration',  this.maintenance_configuration.bind(this))  // CHANGES VIPUL
        this.router.get('/down-time-list', this.down_time_list.bind(this));// CHANGES VIPUL
        this.router.get('/get-existing-contest-urls/:role', this.getContestUrl.bind(this));
        this.router.post('/upload-contest-image/:role',  memoryUpload.single('file'),this.uploadContestImages.bind(this));

    }




            async uploadContestImages(req,res,next) {

            try{

                const file = req?.file;

                const {deleteImage,id} = req?.body;



                if (!file && !deleteImage) {
                return res.status(400).send({ message: 'File is required.' });                
            }


            if(!['image/jpeg','image/png'].includes(file?.mimetype) && !deleteImage){
                throw new Error("Invalid File Format")
            };


            const {role} = req?.params; 

            if(!role) throw new Error("Please specify Role");


            
            if(deleteImage == true){

                if(!id) throw new Error("NO ID FOUND FOR DELETION")

                  let existing_meta = await prisma.thirdPartyApiCollection.findFirst({
                    where:{
                        type:role
                    },
                    select:{
                        id:true,
                        type:true,
                        api_url:true
                    }
                });

                let api_copy = structuredClone(existing_meta?.api_url);

                let images = api_copy?.images || [];

                console.log("ID RETRIEVED",id)

                if(images?.length){

                    let filtered = images.filter((img)=>{
                        console.log("IMG ID",img["id"])
                        return img["id"] !== id
                    });

                    api_copy.images = filtered;

                    console.log("FILTERED",filtered)

                    console.log("API COPY",api_copy)

                    const updated = await prisma.thirdPartyApiCollection.update({
                        where:{
                            id:Number(existing_meta?.id)
                        },
                        data:{
                        api_url:api_copy

                        }
                    })
                };

                return res.json({
                    message:"Success",
                })
                

            }

            const uniqueFilename = `${uuidv4()}-${file.originalname}`;

                  let role_key;

            switch(role){
                case('Loan Officer'):
                role_key = "loan-officer"
                break;

                case("Branch Manager"):
                role_key = "branch-manager"
                break;

                default:
                    role_key = ''
                    break;
            }

             let params = {
                    Bucket: process.env.S3_BUCKET,
                    Key: `${process.env.AWS_UPLOAD_FOLER}/contest-images-${role_key}/${uniqueFilename}`,
                    Body: file.buffer,
                    ContentType: file.mimetype
                };


                console.log("FILE BUFFER",file?.buffer);

                


            await s3Client.send(new PutObjectCommand(params));

    
                

             // Construct the URL for the uploaded object
                const s3Url = `https://${process.env.S3_BUCKET}.s3.${process.env.S3_REGION}.amazonaws.com/${process.env.AWS_UPLOAD_FOLER}/contest-images-${role_key}/${uniqueFilename}`;
                const fetchUrl = `${process.env.PRODUCTION_URL}api/doc/get/${process.env.AWS_UPLOAD_FOLER}/contest-images-${role_key}/${uniqueFilename}`;

                let existing_meta = await prisma.thirdPartyApiCollection.findFirst({
                    where:{
                        type:role
                    },
                    select:{
                        id:true,
                        type:true,
                        api_url:true
                    }
                });

                let imageObj = {
                    id: existing_meta?.api_url?.images?.length + 1 || 1,
                    document_fetch_url:fetchUrl,
                    fetch_url:s3Url,
                    time_stamp:new Date(),
                    active:true
                }

                console.log("META",existing_meta);

                console.log("ROLE",role);

                if(!existing_meta) {

                    // existing_meta = await prisma.thirdPartyApiCollection.create({
                    //     data:{
                    //         type:role,
                    //         status:true,
                    //         random:false,
                    //         type_id:0
                    //     }
                    // })    // will fix db then update

                    throw new Error("No Contest Data found")
                }

                let api_url = existing_meta?.api_url || {};

                if(!api_url || api_url == undefined) api_url = {};

                let array_images = api_url?.images || [];

                
                // add base 64 to image obj but will not be stored in db ** safe

                const base64 = file.buffer.toString('base64');


                array_images = [...array_images,imageObj];

                api_url.images = array_images;


                

                const updated = await prisma.thirdPartyApiCollection.update({
                    where:{
                        id:Number(existing_meta?.id)
                    },
                    data:{
                        api_url:api_url
                    }
                })


                res.json({
                    message:"Success",
                    contest_url:{...imageObj,base64:base64}
                })


            }

            catch(err){

                next(err);

                console.log("ERROR HERE",err)

            }

        }


    //contest image retrieve

       async getContestUrl(req,res,next){
    
            try {
    
                const {role} = req?.params;
    
                if(!role) throw new Error("No Role Found");
            
                const contest_url = await prisma.thirdPartyApiCollection.findFirst({
                    where:{
                        type:role
                    },
                    select:{
                        type:true,
                        api_url:true
                    }
                });

                if(contest_url && contest_url?.api_url && contest_url?.api_url?.images?.length){

                    let copy_urls = structuredClone(contest_url?.api_url);

                    let images = copy_urls?.images;

                    for(const img of images){

                        let doc_fetch = img?.document_fetch_url;

                        if(!doc_fetch) continue;

    const key = doc_fetch.split('/get/')[1]; // This is the actual S3 key

    console.log("KEY FOUND",key)

    try{

                           // Define the parameters for calling S3.getObject
                                    const params = {
                                        Bucket: process.env.S3_BUCKET,
                                        Key: key
                                    };
                        
                                    // Use the AWS SDK to fetch the object from S3
                                    const data = await s3Client.send(new GetObjectCommand(params));

const buffer = await streamToBuffer(data.Body);

if(!data) console.warn("NO DATA FOUND FROM BUCKET",key) 

    console.log(data,"DATA FROM AWS")
const base64 = buffer.toString("base64");

img.base64 = base64;
                                }

                                catch(err){
                                    console.warn("ERROR FETCHING",err)
                                }

                    }

                    copy_urls.images = images;


                    return res.json({
                    contest_url:copy_urls || {}
                    })

                  
                }

    
                // if db is updated with url
    
                return res.json({
                    contest_url:contest_url?.api_url || {}
                })
    
    
            }
    
            catch(err){
    
                next(err)
            }
        }


    // Common Logger
    async common_logger(model, url, method, body) {
        try {
            const data = {
                timestamp: new Date(),
                endpoint: url,
                method: method,
                dump: body,
            }
            await model.create({ data: data });
        } catch (error) {
            console.log("Error in Common Logger", error);
        }
    }

    // Get Roles
    async get_user_roles(req, res, next) {
        try {
            // User all unique roles
            const roles = await prisma.RoleMaster.findMany();

            console.log("ROLE",roles)
            return res.status(200).json(roles)

        } catch (error) {
            next(error);
        }
    }

    // Get Department
    async get_user_department(req, res, next) {
        try {
            // User all unique department
            const department = await prisma.DepartmentMaster.findMany();
            return res.status(200).json(department)

        } catch (error) {
            next(error);
        }
    }

    // Get Branch
    async get_user_branch(req, res, next) {
        try {
            // User all unique branch
            const branch = await prisma.BranchMaster.findMany();
            return res.status(200).json(branch)

        } catch (error) {
            next(error);
        }
    }

    async add_user(req, res, next) {
        try {
         const { employee_code, username, ...otherData } = req.body;

            // req.user_details.role Admin can only add Loan Officer
            //if (req.user_details.role == "Admin" && req.body.role != "Loan Officer")
            if (req.user_details.role == "Admin" && (req.body.role == "Admin" || req.body.role == 'Super Admin') )
                return res.status(400).json({ message: 'Admin can only add Loan Officer' });



            // Check if a user with the given employee_code or username already exists
            const existingUserUsername = await prisma.User.findFirst({
                where: {
                    username: username,
                },
            });
            if (existingUserUsername) return res.status(400).json({ message: 'User with this username already exists.' });

            // Check if a user with the given employee_code or username already exists
            const existingUserEmpCode = await prisma.User.findFirst({
                where: {
                    employee_code : employee_code,
                },
            });
            if (existingUserEmpCode) return res.status(400).json({ message: 'User with this employee code already exists.' });


            // Check if a user with the given employee_code or username already exists
            const existingUser = await prisma.User.findFirst({
                where: {
                    OR: [
                        { employee_code },
                        { username }
                    ],
                },
            });
            if (existingUser) return res.status(400).json({ message: 'User with this employee code or username already exists.' });


            // Get the largest id of user from user table 
            const last_user = await prisma.User.findFirst({
                select: {
                    id: true
                },
                orderBy: {
                    id: 'desc'
                }
            });

             const data = {
                id              : Number(Number(last_user.id) + 1),
                employee_code   : employee_code,
                username        : username,
                status          : 'active',
                ...otherData,
                email:otherData.email?.trim() === "" ? null : otherData.email,
                extra_params    : otherData.extra_params ?? prisma.JsonNull, // Assuming you're handling JSON nulls
                created_at      : new Date(),
                updated_at      : new Date(),
            };

            const user = await prisma.User.create({ data });
            res.new_object = user;

            // RESET SMS OTP
            let reset_link = process.env.RESET_LINK;
            let reset_sms_message = `Hello ${user.first_name}, your user account has been successfully created. You can now setup your account password on the iTrust application using the following link: ${reset_link}\nThank you\nIndia Shelter Finance Corporation`
            reset_sms_message = encodeURIComponent(reset_sms_message).replace(/%2C/g, ',').replace(/%2F/g, '/').replace(/%3A/g, ':')
            let sms_res = await this.sendSMSMaster(user.username, reset_sms_message, '1201159141940678598', '1007171100645857112', 'transactional')
            console.log(sms_res)

            return res.status(200).json(user);
        } catch (error) {
            // if (error instanceof prisma.PrismaClientKnownRequestError) {
            //     // Handle known errors here, e.g., unique constraint violation
            //     if (error.code === 'P2002') {
            //         return res.status(400).json({ message: 'There is a unique constraint violation, a new user cannot be created with this employee code or username' });
            //     }
            // }
            // For other kinds of errors, pass them to the next error handler
            
            return res.status(500).json({
                message: 'An unexpected error occurred',
                error: error.message, // for general error info
                stack: error.stack,   // optional: full stack trace for debugging
            });
            // next(error);
        }
    }


    async maintenance_configuration(req, res, next){    // maintanance ** VIPUL 
   
        try {
 
            const {date , start_time, end_time, is_active, message } = req.body
            console.log("Request Body", req.body)
 
            if(!start_time || !end_time){
                return res.status(400).json({ error : 'Start time and End time required'})
            }
 
            const startDateTime = new Date(`${date}T${start_time}`);
            const endDateTime = new Date(`${date}T${end_time}`);
           
            if(isNaN(startDateTime.getTime()) || isNaN(endDateTime.getTime())){
                return res.status(400).json({ error: 'Invalid start time or end time format.'})
            }
 
            const maintenance = await prisma.Maintenanceconfiguration.create({
                data : {
                    date : new Date(date),
                    start_time : startDateTime,
                    end_time : endDateTime,
                    is_active : is_active,
                    message : message
                },
            });
 
            console.log('Maintenance Configuration Submitted :', maintenance )
 
            res.status(200).json({
                maintenance_configuration : maintenance,
                message : 'Maintenance Configuration Submitted Succesfully',
            });
 
           
           
        } catch (error) {
            console.error(error);
            next(error);
           
        }
       
       
         
     }
 

     async down_time_list(req, res, next){   // DOWNTIME ** VIPUL   
        try {
 
            const {page , page_size} = req?.query
 
            const take = parseInt(page_size) || 10;
            const skip = page && page_size ? (page -1) * parseInt(page_size) : 0;
 
            const list = await prisma.Maintenanceconfiguration.findMany({
 
                where : {
                    is_active : true
                },
 
                select : {
 
                    id : true,
                    date: true,
                    start_time : true,
                    end_time : true,
                    message : true
 
                },
                skip,
                take
 
            });
 
            res.status(200).json({
                status : "success",
                data : {
                    list
                }
            })
 
 
           
        } catch (error) {
 
            console.log(error)
            next(error)
           
        }
    }
   
    async assign_lo(req, res, next){
 
        try {
  
         const {  current_lo_id, lead_id, new_lo_id, remarks} = req.body;
      
         console.log('Request Body:', req.body);
  
  
     const document = await prisma.loAssignLogger.create({
        data : {
            current_lo_id : current_lo_id,
            lead_id : lead_id,
            new_lo_id : new_lo_id,
            remarks : remarks,
       
        }
     })

     console.log('Document uploaded:', document);


     res.status(200).json({
        document: document,
        message: 'LO assigned successfully'
      });

     
        } catch (error) { 
         next(error);       
        }
     }

    async edit_user(req, res, next) {
        try {
            const { id }                                    = req.params;
            const data                                      = req.body;
            const { employee_code, username, ...otherData } = req.body;

            // Get the user from the user id
            // this will be used inside the logger
            res.old_object = await prisma.User.findFirst({
                where: {
                    id: Number(id)
                }
            });

            if (!data.extra_params) data.extra_params = PrismaClient.JsonNull;

            data.updated_at = new Date();
            
            
            if (username){
                // Check if a user with the given employee_code or username already exists
                const existingUserUsername = await prisma.User.findFirst({
                    where: {
                        username: username,
                        NOT: {
                            id: Number(id),
                        },
                    },
                });
                if (existingUserUsername) return res.status(400).json({ message: 'User with this username already exists.' });
            }

            if (employee_code){
                // Check if a user with the given employee_code or username already exists
                const existingUserEmpCode = await prisma.User.findFirst({
                    where: {
                        employee_code : employee_code,
                        NOT: {
                            id: Number(id),
                        },
                    },
                });
                if (existingUserEmpCode) return res.status(400).json({ message: 'User with this employee code already exists.' });
            }
            
            // get user from user id
            const user = await prisma.User.findFirst({
                where: {
                    id: Number(id)
                }
            });
        
            // req.user_details.role Admin can only edit Loan Officer
            //if (req.user_details.role == "Admin" && user.role != "Loan Officer")
            if (req.user_details.role == "Admin" && (user.role == "Admin" || user.role == 'Super Admin') )
                return res.status(400).json({ message: 'Admin can only edit Loan Officer' });

            const object = await prisma.User.update({ where: { id: Number(id) }, data });
            
            res.new_object = object;

            res.json(object);
        } catch (error) {
            next(error);
        }
    }

    async delete_user(req, res, next) {
        try {
            const { id } = req.params;
            
            // get user from user id
            res.old_object = await prisma.User.findFirst({
                where: {
                    id: Number(id)
                }
            });

            if (!res.old_object) return res.status(400).json({ message: 'User not found, or perhaps this user is already deleted.' });


            // req.user_details.role Admin can only delete Loan Officer
            //if (req.user_details.role == "Admin" && res.old_object.role != "Loan Officer")
            if (req.user_details.role == "Admin" && (res.old_object.role == "Admin" || res.old_object.role == 'Super Admin') )
                return res.status(400).json({ message: 'Admin can only delete Loan Officer' });

            const object = await prisma.User.delete({ where: { id: Number(id) } });


            res.json({ message: 'User deleted successfully' });
        } catch (error) {
            next(error);
        }
    }

    async get_user_list(req, res, next) {
        try {
            // Destructure pagination and date range parameters from request body or query
            const { start_date, end_date, page, page_size, yesterday} = req.body; // Consider using req.query for GET requests

            // Calculate skip and take values for pagination
            const take = parseInt(page_size) || 10; // Number of records per page
            const skip = page && page_size ? (page - 1) * parseInt(page_size) : 0; // Number of records to skip for pagination

            let users;

            // Construct base where clause depending on the role
            let whereClause = {
            };
            if (req.user_details.role === "Admin") {
                whereClause = {
                    AND: [
                        {
                            role: {
                                not: "Super Admin", // Exclude users with the role "Super Admin"
                            },
                        },
                        {
                            OR: [
                                { role: "Loan Officer" }, // Include users with the role "Loan Officer"
                                { role: "Branch Manager" },
                            ],
                        },

                        
                       
                    ],
                    ...whereClause,
                };
            } else if (req.user_details.role === "Super Admin") {
                // If the role is neither Admin nor Super Admin, adjust the logic to your needs
                // For example, you might want to limit the results or throw an error
                whereClause = {
                    AND: [
                        {
                            role: {
                                not: "Super Admin", // Exclude users with the role "Super Admin"
                            },
                        },
                        {
                            OR: [
                                { role: "Admin" }, // Include users with the role "Admin"
                                { role: "Loan Officer" }, 
                                { role: "Branch Manager" }// Include users with the role "Loan Officer"
                            ],
                        },
                    ],
                    ...whereClause,
                };
            } else {
                return res.status(403).json({ message: 'You are not authorized to access this resource' });
            }

            // Add date filtering to the where clause if dates are provided
            if (start_date && end_date && !yesterday) {
                whereClause.created_at = {
                    gte: new Date(start_date),
                    lte: new Date(end_date),
                };
            } else if (start_date && end_date && yesterday) {
                whereClause.created_at = {
                    gte: new Date(start_date),
                    lt: new Date(end_date),
                };
            }
            
            // console.log(new Date(start_date))
            // console.log(new Date(end_date))
            // console.log(JSON.stringify(whereClause.created_at))
            // Fetch users based on the constructed where clause, skip, and take values and order by updated_at
            users = await prisma.User.findMany({
                where: whereClause,
                skip,
                take,
                orderBy: {
                    updated_at: 'desc',
                },
            });

             
            //  Extract Employee LO IDs from the fetched user data
        const employeeLOIDs = users.map(user => user.id);


            // Optionally, count total records for the given criteria to support pagination on the frontend
            const total_records = await prisma.User.count({
                where: whereClause,
            });

            res.json({
                data: users,
                employeeLOIDs: employeeLOIDs,
                pagination: {
                    total_records,
                    current_page: page || 1,
                    page_size: take,
                    total_pages: Math.ceil(total_records / take),
                },
            });
        } catch (error) {
            next(error);

            console.log(error)
        }
    }
 

    async get_log(req, res, next) {
        try {
            const { from_date, to_date, yesterday, user_id, page_size, page, employee_code, branch, department, username, first_name, search  } = req.query;
            
            // Calculate skip and take values for pagination
            const take  =   parseInt(page_size) || 10; // Number of records per page
            const skip  =   page && page_size ? (page - 1) * parseInt(page_size) : 0; // Number of records to skip for pagination
            
            // Initialize whereClause for Prisma query
            let whereClause = {
                AND: [], // Use AND to combine conditions
            };
            
            // Handle date ranges, including "yesterday" logic
            if (yesterday) {
                const today = new Date();
                const yesterdayStart = new Date(today);
                yesterdayStart.setDate(yesterdayStart.getDate() - 1);
                yesterdayStart.setHours(0, 0, 0, 0);
    
                const yesterdayEnd = new Date(today);
                yesterdayEnd.setDate(yesterdayEnd.getDate() - 1);
                yesterdayEnd.setHours(23, 59, 59, 999);
    
                whereClause.AND.push({
                    timestamp: {
                        gte: yesterdayStart,
                        lt: yesterdayEnd,
                    },
                });
            } else if (from_date && to_date) {
                whereClause.AND.push({
                    timestamp: {
                        gte: new Date(from_date),
                        lte: new Date(to_date),
                    },
                });
            }



            // Conditional filters
            const filters = [
                {field: 'id', value: user_id},
                {field: 'employee_code', value: employee_code},
                {field: 'branch', value: branch},
                {field: 'department', value: department},
                {field: 'username', value: username},
                {field: 'first_name', value: first_name}
            ];
            filters.forEach(filter => {
                if (filter.value) {
                    whereClause.AND.push({
                        dump: {
                            path: ["old_object", filter.field],
                            equals: filter.value,
                        },
                    });
                }
            });




            // Filter by user_id if provided, considering it's inside the dump JSON field
            if (user_id) {
                
                whereClause.AND.push({
                    dump: {
                        path: ["old_object", "id", ],
                        equals: Number(user_id),
                    },
                });
            }

            if (employee_code) {
                whereClause.AND.push({
                    dump: {
                        path: ["old_object", "employee_code"],
                        equals: employee_code,
                    },
                });
                
            }

            if (branch) {
                whereClause.AND.push({
                    dump: {
                        path: ["old_object", "branch"],
                        equals: employee_code,
                    },
                });
                
            }

            if (department) {
                
                whereClause.AND.push({
                    dump: {
                        path: ["old_object", "department"],
                        equals: employee_code,
                    },
                });
                
            }

            if (username) {
                whereClause.AND.push({
                    dump: {
                        path: ["old_object", "username"],
                        equals: username,
                    },
                });
            }

            if (first_name) {
                whereClause.AND.push({
                    dump: {
                        path: ["old_object", "first_name"],
                        equals: first_name,
                    },
                });
            }
           
           
            // If search query is provided, search for the query in the old_object and new_object fields against the user_id, employee_code, branch, department, username, and first_name fields
            // Search functionality
            if (search) {
                const searchFields = ['id', 'employee_code', 'branch', 'department', 'username', 'first_name'];
                const orConditions = [];
                searchFields.forEach(field => {
                    if (field==='id'){
                        orConditions.push({ dump: { path: ["old_object", field], equals: Number(search) } });
                        orConditions.push({ dump: { path: ["new_object", field], equals: Number(search) } });
                    }
                    else{
                        orConditions.push({ dump: { path: ["old_object", field], equals: search } });
                        orConditions.push({ dump: { path: ["new_object", field], equals: search } });
                        // Uppercase search
                        orConditions.push({ dump: { path: ["old_object", field], equals: search.toUpperCase() } });
                        orConditions.push({ dump: { path: ["new_object", field], equals: search.toUpperCase() } });
                        // Lowercase search
                        orConditions.push({ dump: { path: ["old_object", field], equals: search.toLowerCase() } });
                        orConditions.push({ dump: { path: ["new_object", field], equals: search.toLowerCase() } });
                        // First Letter caps
                        orConditions.push({ dump: { path: ["old_object", field], equals: search.charAt(0).toUpperCase() + search.slice(1) } });
                        orConditions.push({ dump: { path: ["new_object", field], equals: search.charAt(0).toUpperCase() + search.slice(1) } });
                        
                    }
                });
                whereClause.AND.push({ OR: orConditions });
            }

    
            // Ensure the AND array is removed if empty to avoid invalid queries
            if (whereClause.AND.length === 0) {
                delete whereClause.AND;
            }
    
            // Fetch ActivityLogger based on the constructed where clause, skip, and take values
            const logs = await prisma.ActivityLogger.findMany({
                where: whereClause,
                skip,
                take,
                orderBy: {
                    timestamp: 'desc',
                },
            });
    
            // Return logs in response
            res.json(logs);
        } catch (error) {
            // Forward error to the next error handling middleware
            next(error);
        }
    }
    
    async getLog(req, res, next) {
        try {
            const { from_date, to_date, yesterday, user_id, page_size, page, employee_code, branch, department, username, first_name, search } = req.query;
    
            const take = parseInt(page_size) || 10;
            const skip = page && page_size ? (page - 1) * parseInt(page_size) : 0;
    
            let whereConditions = [];
    
            // Date filters
            if (yesterday) {
                let yesterdayStart = new Date();
                yesterdayStart.setDate(yesterdayStart.getDate() - 1);
                yesterdayStart.setHours(0, 0, 0, 0);
    
                let yesterdayEnd = new Date();
                yesterdayEnd.setDate(yesterdayEnd.getDate() - 1);
                yesterdayEnd.setHours(23, 59, 59, 999);
    
                whereConditions.push(`"timestamp" BETWEEN '${yesterdayStart.toISOString()}' AND '${yesterdayEnd.toISOString()}'`);
            } else if (from_date && to_date) {
                whereConditions.push(`"timestamp" BETWEEN '${new Date(from_date).toISOString()}' AND '${new Date(to_date).toISOString()}'`);
            }
    
            // Search functionality
            if (search) {
                const searchFields = ['id', 'employee_code', 'branch', 'department', 'username', 'first_name'];
                const searchConditions = searchFields.map(field => {
                    return `("dump"->'old_object'->>'${field}' ILIKE '%${search}%' OR "dump"->'new_object'->>'${field}' ILIKE '%${search}%')`;
                });
                whereConditions.push(`(${searchConditions.join(' OR ')})`);
            }


            // If user is admin then only show the logs of admin
            if (req.user_details.role == "Admin" && req.body.role != "Loan Officer"){
                whereConditions.push(`("dump"->'request'->'user_detail'->>'role' != 'Super Admin')`);
            }

    
            // Combine all conditions
            let sqlQuery = `SELECT * FROM "ActivityLogger"`;
            if (whereConditions.length > 0) {
                sqlQuery += ` WHERE ${whereConditions.join(' AND ')}`;
            }
            sqlQuery += ` ORDER BY "timestamp" DESC LIMIT ${take} OFFSET ${skip}`;
    
            // Execute the query safely
            const logs = await prisma.$queryRawUnsafe(sqlQuery);  // Replace $queryRawUnsafe with your Prisma method

            // Print Logs for debugging
            // Logs array size
            console.log(logs.length);
            console.log(logs);




            res.json(logs);
        } catch (error) {
            next(error);
        }
    }

        // SMS sending logic for bulk upload
         sendUserCreationSMS = async(user) =>{
            try {
                const reset_sms_message = `Hello ${user.first_name}, your user account has been successfully created.
                 You can now setup your account password on the iTrust application using the following link:
                  ${RESET_LINK}\nThank you\nIndia Shelter Finance Corporation`;
    
                // Clean URL encoding for a more readable message
                const encoded_message = encodeURIComponent(reset_sms_message)
                    .replace(/%2C/g, ',')
                    .replace(/%2F/g, '/')
                    .replace(/%3A/g, ':');
    
                const sms_res = await this.sendSMSMaster(
                    user.username,
                    encoded_message,
                    SMS_DltEntityId,
                    SMS_DltTemplateId,
                    SMS_SmsType,
                );
                console.log("🚀 ~ MainRouter ~ sendUserCreationSMS ~ sms_res:", sms_res)
    
                return sms_res;
            } catch (error) {
                console.error('Error sending SMS:', error);
                throw error;
            }
        }

    async upload_csv(req, res, next) {
        try {
            const filePath = `./public/${req.file.filename}`; // Path to the uploaded file
            let data = [];
            console.log('Initialized Data', data);
    
            const stream = fs.createReadStream(filePath);
    
            stream.on('error', function(err) {
                console.error('Error reading file:', err);
                return next(err); // Pass the error to the error handling middleware
            });
    
            stream.pipe(parse({
                delimiter: ",",
                from_line: 2 // Skip header line
            }))
            .on('data', function(row) {
                console.log('Parsed row:', row);
    
                // Validate and parse the date directly in the entry creation
                const dob = row[9];
                let date_of_birth = null;
    
                if (dob) {
                    const parsedDate = new Date(dob);
                    if (!isNaN(parsedDate.getTime())) {
                        date_of_birth = parsedDate.toISOString().split('T')[0]; // Convert to 'YYYY-MM-DD' format
                    }
                }
    
                const entry = {
                    employee_code: String(row[1]),
                    first_name: String(row[2]),
                    middle_name: String(row[3] || ''),
                    last_name: String(row[4] || ''),
                    mobile_number: String(row[5]),
                    role: String(row[6]),
                    branch: String(row[7]),
                    department: String(row[8] || ''),
                    date_of_birth: date_of_birth, // Use the validated date
                    username: String(row[10]),
                    status: 'active', // As this key is being used on frontend
                };
                data.push(entry);
            })
            .on('end', async () => {
                console.log('Finished parsing CSV');
                console.log('Data:', data);
                try {
                    let createdUser = await prisma.User.createMany({
                        data,
                        skipDuplicates: true,
                    });
                    console.log('createdUser:', createdUser);
                    // Send SMS to each created user
                    for (const userData of data) {
                        const user = await prisma.User.findUnique({ where: { username: userData.username } });
                        if (user) {
                            try {
                                await this.sendUserCreationSMS(user);
                            } catch (smsError) {
                                console.error(`Failed to send SMS to user ${user.username}:`, smsError);
                            }
                        }
                    }
                    res.json({ message: 'Data inserted successfully', createdUser });
                } catch (error) {
                    console.error('Error inserting data:', error);
                    res.status(500).json({ error: 'Error inserting data' });
                }
            })
            .on('error', function(err) {
                console.error('Error during CSV parsing:', err);
                return next(err);
            });
        } catch (error) {
            console.error('Error uploading file:', error);
            next(error);
        }
    }

    // Helper function for parsing CSV rows
    parseCSVRow(row) {
        const dob = row[9];
        let date_of_birth = null;

        // Validate date of birth
        if (dob) {
            const parsedDate = new Date(dob);
            if (!isNaN(parsedDate.getTime())) {
                date_of_birth = parsedDate.toISOString().split('T')[0]; // Convert to 'YYYY-MM-DD' format
            }
        }

        // Construct entry object
        return {
            employee_code: String(row[1]),
            first_name: String(row[2]),
            middle_name: String(row[3] || ''),
            last_name: String(row[4] || ''),
            mobile_number: String(row[5]),
            role: String(row[6]),
            branch: String(row[7]),
            department: String(row[8] || ''),
            date_of_birth,
            username: String(row[10]),
            loimage: String(row[11]),
            status: 'active', // As this key is being used on frontend
        };
    }

    async upload_csv_state_pin(req, res, next){
        try {
            const filePath = `./public/${req.file.filename}`; // Path to the uploaded file
            let data = [];
            console.log('Initialized Data', data);
    
            const stream = fs.createReadStream(filePath);
    
            stream.on('error', function(err) {
                console.error('Error reading file:', err);
                return next(err); // Pass the error to the error handling middleware
            });
    
            stream.pipe(parse({
                delimiter: ",",
                from_line: 2 // Skip header line
            }))
            .on('data', function(row) {
                console.log('Parsed row:', row);
                const entry = {
                    state: String(row[1]),
                    district: String(row[2]),
                    city: String(row[3]),
                    pincode: Number(row[4]),
                    state_code: Number(row[5]),
                };
                data.push(entry);
            })
            .on('end', async function() {
                console.log('Finished parsing CSV');
                console.log('Data:', data);
                try {
                    let createdStatePin = await prisma.statePin.createMany({
                        data,
                        skipDuplicates: true,
                    });
                    console.log('createdStatePin:', createdStatePin);
                    res.json({ message: 'Data inserted successfully', createdStatePin });
                } catch (error) {
                    console.error('Error inserting data:', error);
                    res.status(500).json({ error: 'Error inserting data' });
                }
            });
        } catch (error) {
            console.error('Error uploading file:', error);
            next(error);
        }
    }


    async upload_csv_branch_master(req, res, next){
        try {
            const filePath = `./public/${req.file.filename}`; // Path to the uploaded file
            let data = [];
            console.log('Initialized Data', data);
    
            const stream = fs.createReadStream(filePath);
    
            stream.on('error', function(err) {
                console.error('Error reading file:', err);
                return next(err); // Pass the error to the error handling middleware
            });
    
            stream.pipe(parse({
                delimiter: ",",
                from_line: 2 // Skip header line
            }))
            .on('data', function(row) {
                console.log('Parsed row:', row);
                const entry = {
                    branch: String(row[1]),
                    description: String(row[2]),
                    
                };
                data.push(entry);
            })
            .on('end', async function() {
                console.log('Finished parsing CSV');
                console.log('Data:', data);
                try {
                    let createdBranchMaster = await prisma.BranchMaster.createMany({
                        data,
                        skipDuplicates: true,
                    });
                    console.log('createdBranchMaster:', createdBranchMaster);
                    res.json({ message: 'Data inserted successfully', createdBranchMaster });
                } catch (error) {
                    console.error('Error inserting data:', error);
                    res.status(500).json({ error: 'Error inserting data' });
                }
            });
        } catch (error) {
            console.error('Error uploading file:', error);
            next(error);
        }
    
    }


    async upload_csv_colateral_state_pin(req, res, next){
        try {
            
            const filePath = `./public/${req.file.filename}`; // Path to the uploaded file
            let data = [];
            console.log('Initialized Data', data);
    
            const stream = fs.createReadStream(filePath);
    
            stream.on('error', function(err) {
                console.error('Error reading file:', err);
                return next(err); // Pass the error to the error handling middleware
            });
    
            stream.pipe(parse({
                delimiter: ",",
                from_line: 2 // Skip header line
            }))
            .on('data', function(row) {
                console.log('Parsed row:', row);
                const entry = {
                    state: String(row[1]),
                    district: String(row[2]),
                    city: String(row[3]),
                    pincode: Number(row[4]),
                    state_code: Number(row[5]),
                };
                data.push(entry);
            })
            .on('end', async function() {
                console.log('Finished parsing CSV');
                console.log('Data:', data);
                try {
                    let createdStatePin = await prisma.CoLateralStatePin.createMany({
                        data,
                        skipDuplicates: true,
                    });
                    console.log('createdStatePin:', createdStatePin);
                    res.json({ message: 'Data inserted successfully', createdStatePin });
                } catch (error) {
                    console.error('Error inserting data:', error);
                    res.status(500).json({ error: 'Error inserting data' });
                }
            });
        } catch (error) {
            console.error('Error uploading file:', error);
            next(error);
        }
    
    }


   async  uploadIncentiveCSV(req, res, next) {
    try {
        
const available_months = ["january","february","march","april","may","june","july","august","september","october","november","december"];
        const filePath = `./public/${req.file.filename}`;

        const file_type = req.file.originalname.split('.').pop();

        let data = [];


        if(file_type == 'xlsx'){

             const workbook = req.file.buffer
                ? xlsx.read(req.file.buffer, { type: 'buffer' })
                : xlsx.readFile(filePath);

                // console.log("WORK BOOK",workbook);
 const sheetName = workbook.SheetNames[0];
            const rows = xlsx.utils.sheet_to_json(workbook.Sheets[sheetName], { header: 1, defval: "" });


            for(const row of rows.slice(1,rows.length)){

                let obj = {};

                obj.Employee_code = row[0];

                // validate incentive month before push;

                if(!obj.Incentive_month || !available_months?.includes(obj.Incentive_month?.toLowerCase())){
                    let customError = new Error();

                    customError.message = "Invalid Incentive Month Updated";
                    customError.code = 2;

                    throw customError;
                    
                }

                obj.Incentive_month = row[1];
                obj.Incentive_amount = row[2];
                obj.Year = row[3].toString();
                obj.Uploaded_at = new Date();

                data.push(obj);

            }

const result = await prisma.Incentives.createMany({
                        data,
                        skipDuplicates: false
                    });

        return   res.json({
                        message: 'Incentive data uploaded successfully',
                        insertedCount: result.count
                    });

        
        }

        const stream = fs.createReadStream(filePath);

        const parser = parse({
  delimiter: ",", //","// change to tab
                from_line: 2
            })

        stream.on('error', (err) => {
            console.error('Error reading file:', err);
            return next(err);
        });

        stream
            .pipe(parser)
            .on('data', (row) => {
                const Employee_code = String(row[0]).trim();

                  // validate incentive month before push;

                  console.log("MONTH",String(row[1]))

                  console.log("CONDITION",!available_months?.includes(String(row[1])?.trim()?.toLowerCase()))
                if(!String(row[1]) || !available_months?.includes(String(row[1])?.trim()?.toLowerCase())){
                    let customError = new Error();

                    console.log("ERRORMONTH",String(row[1]))

                    customError.message = "Invalid Incentive Month Updated";
                    customError.code = 2;

                     stream.destroy(); 
      parser.destroy(); 
      return res.status(500).json(customError);
                    
                }
                const Incentive_month = String(row[1]).trim();
                const Year = String(row[3]).trim()
                const Incentive_amount = parseFloat(row[2])//parseFloat(row[3]);

                console.log("AMOUNT ",Incentive_month)

                if (!Employee_code || !Incentive_month || !Year || isNaN(Incentive_amount)) {
                    console.warn('Skipping invalid row:', row);
                    return;
                }

                data.push({
                    Employee_code,
                    Incentive_month,
                    Incentive_amount,
                    Year,
                    Uploaded_at: new Date()
                });
            })
            .on('end', async () => {
                try {
                    const result = await prisma.Incentives.createMany({
                        data,
                        skipDuplicates: false
                    });

                    res.json({
                        message: 'Incentive data uploaded successfully',
                        insertedCount: result.count
                    });
                } catch (error) {
                    console.error('Database error:', error);

                    if(error?.code == 2){
                     return res.status(500).json(error);

                    }
                    res.status(500).json({ error: 'Error inserting data into DB' });
                }
            })
            .on('error', (err) => {
                console.error('CSV parse error:', err);
             
                next(err);
            });
    } catch (err) {
        console.error('Unexpected error:', err);

        if(err?.code == 2){
            return res.status(500).json({
                message:err?.message || "Invalid Incentive Month Detected"
            })
        }
        next(err);
    }
}

    async lo_bm_relation(req, res, next) {
        try {
            const { bmCode, loCodes } = req.body;

    
            // Validate input
            if (!bmCode || !Array.isArray(loCodes) || loCodes.length === 0) {
                const error = new Error("Invalid input: 'bmCode' must be provided and 'loCodes' must be a non-empty array.");
                error.statusCode = 400;
                throw error;
            }
    
            const mappings = await Promise.all(
                loCodes.map(loCode => prisma.sourceMapping.create({
                    data: {
                        Source1: loCode,
                        Source2: bmCode,
                        is_active: true,
                    }
                }))
            );
    
            res.status(201).json({
                status: "success",
                message: `${loCodes.length} mappings created successfully`,
            });
    
        } catch (error) {
            console.error(`🚀 ~ Error in loBmRelation: ${error}`);
    
            if (!error.statusCode) error.statusCode = 500; // Default to 500 if not set
            next(error);
        }
    };

    async getBranchManagerAndLoanOfficerCodes(req, res, next) {
        try {
            const branchManagerCodes = await this.getEmployeeCodesByRole('Branch Manager');
    
            const loanOfficerCodes = await this.getLoanOfficerCodesExcludingSource1();
    
            res.status(201).json({
                status: "success",
                data: {
                    branchManagerCodes,
                    loanOfficerCodes,
                }
            });
        } catch (error) {
            console.error("🚀 ~ MainRouter ~ getBranchManagerAndLoanOfficerCodes ~ error:", error)
            next(error) 
        }
    };
    
    // Function to get employee codes by role
    async getEmployeeCodesByRole(role) {
        try {
            return await prisma.user.findMany({
                where: {
                    role: role,  // Use dynamic role
                    is_active: true,
                    employee_code: {
                        not: null,  // Ensure employee code exists
                    },
                },
                select: {
                    employee_code: true,
                    first_name: true,
                    username: true
                },
            });
        } catch (error) {
            console.error(`Error fetching employee codes for role ${role}: `, error);
            throw new Error(`Failed to retrieve employee codes for role: ${role}`);
        }
    };
    
    /**
     * Function to get Loan Officer employee codes excluding Source1 in SourceMapping
     * */ 
    async getLoanOfficerCodesExcludingSource1() {
        try {
            // Fetch Source1 employee codes from SourceMapping
            const excludedCodes = await prisma.sourceMapping.findMany({
                select: {
                    Source1: true,  // Only select Source1
                },
            }).then(sources => sources.map(source => source.Source1).filter(Boolean));  // Map Source1 values, filter nulls
    
            // Fetch Loan Officer codes that are not in excludedCodes
            return await prisma.user.findMany({
                where: {
                    role: 'Loan Officer',
                    is_active: true,
                    employee_code: {
                        notIn: excludedCodes,
                    },
                },
                select: {
                    employee_code: true,
                    first_name: true,
                    username: true,
                },
            });
        } catch (error) {
            console.error('Error fetching Loan Officer codes excluding Source1: ', error);
            throw new Error('Failed to retrieve Loan Officer employee codes.');
        }
    };


    async getUsersRelatedToLead (req, res, next){
        try {
            const users = await prisma.user.findMany({
                where : {
                    status: 'active',
                    role: {
                        in: ['Branch Manager', 'Loan Officer']
                    }
    
                },
                select: {
                    username: true,
                    first_name: true,
                    employee_code: true,
                    id: true
    
                },
            });

            res.status(200).json({
                status: "success",
                data: {
                    users
                }
            });
        } catch (error) {
            console.log("🚀 ~ MainRouter ~ getUsersRelatedToLead ~ error:", error)
            next(error) 
        }
    };
    
    async updateLeadAssignee (req, res, next){
        const {leadId, loId, newLoId, remarks} = req.body;
        const leadDetails = await prisma.lead.findUnique({
            where: {
                id: Number(leadId)
            },
        });

        if (!leadDetails || leadDetails?.lo_id !== loId) {
            throw new Error (`Lead Id or Current LO Id wrong !`);
        }

        const updateLead = await prisma.lead.update({
            where : {
                id: Number(leadId)
            },
            data: {
                lo_id: Number(newLoId)
            },
        });

        const leadLoggerEntry = await prisma.loAssignLogger.create({
            data: {
                current_lo_id: String(loId),
                lead_id: Number(leadId),
                new_lo_id: String(newLoId),
                remarks: remarks
            }
        });

        res.status(201).json({
            status: "success",
            message: "Lead assignee updated successfully"
        });
    };


    async getUserLeads (req, res, next){
        const { loId } = req.params;
        try {
            const leads = await prisma.lead.findMany({
                where: {
                    lo_id: Number(loId)
                },
                select: {
                    id: true
                },
            });
    
            res.status(200).json({
                status: "success",
                data: {
                    leads
                }
            });
        } catch (error) {
            console.log("🚀 ~ MainRouter ~ getUserLeads ~ error:", error)
            next(error)
            
        }

    }

    // source mapping list
    async userMappingList (req, res, next){
        try {

            const users = await prisma.sourceMapping.findMany({
                where: {
                    is_active: true
                },
                select: {
                    id: true,
                    Source1: true,
                    Source2: true
                },

            });
    
            // Function to transform the response
            function transformedResponse(users) {
                return users.map(user => ({
                id: user.id,
                LO: user.Source1,
                BM: user.Source2
                }));
            }
    
            const result = transformedResponse(users);
    
            res.status(200).json({
                status: "success",
                data: {
                    result
                }
            });
        } catch (error) {
            console.log("🚀 ~ MainRouter ~ userMappingList ~ error:", error)
            next(error)
        }
        
    }

    //delete source mapping
    async removeUserMapping (req, res, next){
        try {
            const {id} = req.params;
            const deleteMapping = await prisma.sourceMapping.delete({
                where: {
                    id: Number(id)
                },
            });

            res.status(201).json({
                status: "success",
                message: "User mapping removed successfully"
            });

        } catch (error) {
            console.log("🚀 ~ MainRouter ~ removeUserMapping ~ error:", error)
            next(error)
        }
    }
    

}


const RouterInstance = new MainRouter(model);
const Router = RouterInstance.getRouter();
module.exports = Router;