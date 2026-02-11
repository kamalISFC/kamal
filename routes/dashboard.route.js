
const express = require('express')

const router = express.Router()

 

// CRUD Router

const CRUDRouter = require('./CRUDRouter')

 
const { S3Client, PutObjectCommand, GetObjectCommand } = require('@aws-sdk/client-s3');

// Prisma

// const { PrismaClient } = require('@prisma/client')

// const prisma = new PrismaClient()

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

 

const {prisma,PrismaClient} = require('../prisma/prisma');

const { encrypt, decrypt,eKycApplicantdata,eKycPersonaldata,eKycAddressdata } = require('./crypto_ext'); //EKYC Data Encryption

// Model Setup

const model = prisma.Lead

 

 

 

class MainRouter extends CRUDRouter {

    constructor(model) {

        super(model);

    }

 

    setupRoutes() {

        super.setupRoutes();

 

        // Additional Routes

        this.router.get('/lead-list/l', this.get_lead_list.bind(this));

 

        //getPaginatedLead

 

        this.router.get('/lead-list/paginated', this.getPaginatedLead.bind(this));

 

 

        //get applicant documents

 

        this.router.get('/documents/:id',this.getDocuments)

 

        this.router.get('/lead/:lead_id', this.dashboard_get_lead.bind(this));

 

       

        this.router.get('/lo_details/l', this.get_lo_details.bind(this));

 

        this.router.get('/lo_data/l', this.bm_lo_data.bind(this));

 

        // api to get lead status update

 

        this.router.get('/lead-status/:id', this.updateLeadStatus.bind(this));

        this.router.get('/lead-status-single/:id', this.updateSingleLeadStatus.bind(this));

        //updateSingleLeadStatus

        this.router.get('/get-contest-url/:id', this.getContestUrl.bind(this));   // edit here

 

    }



    async getContestUrl(req,res,next){

        try {

            const {id} = req?.params;

            if(!id) throw new Error("No LO Or BM ID Found");


            const user = await prisma.User.findUnique({
                where:{
                    id:Number(id)
                },
                select:{
                    id:true,
                    role:true
                }
            })

            if(!user) throw new Error("No User Found for the ID provided");

            const role = user?.role;

            const contest_url = await prisma.thirdPartyApiCollection.findFirst({
                where:{
                    type:role
                },
                select:{
                    type:true,
                    api_url:true
                }
            });

               if(!contest_url || !contest_url?.api_url || !contest_url?.api_url?.["images"]?.length){
             throw new Error("NO DATA FOUND FOR CONTEST")
            }

            // modify here;


              let copy_urls = structuredClone(contest_url?.api_url);
            
                                let images = copy_urls?.images ||[];
            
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


    

            // if db is updated with url

            console.log("RESPONSE BEFORE",copy_urls)

            return res.json({
                messsage:"Success",
                contest_url:copy_urls
            })


        }

        catch(err){

            next(err)
        }
    }


 

    async getDocuments (req,res,next) {

 

        console.log('I am the one trigerred document')

 

        const {id} = req.params;

 

        try {

            let documents = await prisma.UploadDocument.findMany({

                where:{

                    applicant_id:Number(id),

                }

            })

   

            console.log(documents)

 

            res.json({

                data:documents

            })

        }

 

        catch(err) {

            console.log(err)

 

            throw new Error(err)

        }

 

    }

 

    async get_lead_list_old(req, res, next) {

        const { fromDate, toDate, search, status } = req.query;

       

        // Function to convert "dd-mm-yyyy" format to a Date object

        const parseDate = (str) => {

            const [day, month, year] = str.split('-');

            return new Date(year, month - 1, day); // month is 0-indexed

        };

       

        // User

        let user = req.user;

 

        // Construct the where clause for filtering

        let whereClause = {};

 

        // Only allow the user to see their own leads

        whereClause.lo_id = user.id;

 

          // check if user if LO or not

          const user_details = await prisma.user.findUnique({

            where: {

                id: user.id

 

            }

        });

 

 

        if (user_details.role === 'Loan Officer') {

 

 

// If date filters are provided, add them to the where clause

if (fromDate || toDate) {

    whereClause.created_at = {};

    if (fromDate) {

        whereClause.created_at.gte = parseDate(fromDate);

    }

    if (toDate) {

        whereClause.created_at.lte = parseDate(toDate);

    }

}

 

 

// If search filter is provided, add it to the where clause

if (search) {

    whereClause.ApplicantDetail = {

        OR: [

            { personal_detail: { first_name: { contains: search, mode: "insensitive" } } },

            { personal_detail: { last_name: { contains: search, mode: "insensitive" } } }

        ],

    };

}

 

// If status is provided, add it to the where clause

if (status) {

    whereClause.status = status;

}

 

try {

    // Fetch the list of leads with their primary applicant data

    const leads = await prisma.Lead.findMany({

        where: whereClause,

        orderBy: {

            created_at: 'desc'

        },

    });

   

    // Fetch the primary applicant data for each lead

    for (let lead of leads) {

       

        const applicantDetails = await prisma.ApplicantDetail.findMany({

            where: {

                lead_id: lead.id,

                is_primary: true,

                is_deleted: false

            }

        });

 

        for(let i=0;i<applicantDetails.length;i++){

                      

            //applicant_data?.ekyc_data?.err!=false

            if(applicantDetails[i].ekyc_data!=null && applicantDetails[i].ekyc_data.err==false){

                applicantDetails[i]=eKycApplicantdata(applicantDetails[i]);

                //applicantDetails[i].first_name=decrypt(applicantDetails[i].first_name);

                //applicantDetails[i].middle_name=decrypt(applicantDetails[i].middle_name);

                //applicantDetails[i].last_name=decrypt(applicantDetails[i].last_name);

            }

          

         }

       

        lead.applicants = applicantDetails;

    }           

 

    res.json({ leads });

} catch (error) {

    console.error('Error fetching lead list:', error);

    res.status(500).json({ error: 'Internal server error' });

}

 

        }

 

        else {    // if the user is not an LO ie a branch manager;

 

 

            if (fromDate || toDate) {

                whereClause.created_at = {};

                if (fromDate) {

                    whereClause.created_at.gte = parseDate(fromDate);

                }

                if (toDate) {

                    whereClause.created_at.lte = parseDate(toDate);

                }

            }

           

            

            // If search filter is provided, add it to the where clause

            if (search) {

                whereClause.ApplicantDetail = {

                    OR: [

                        { personal_detail: { first_name: { contains: search, mode: "insensitive" } } },

                        { personal_detail: { last_name: { contains: search, mode: "insensitive" } } }

                    ],

                };

            }

           

            // If status is provided, add it to the where clause

            if (status) {

                whereClause.status = status;

            }

 

            let leads;

           

            try {

                // Fetch the list of leads with their primary applicant data

                leads = await prisma.Lead.findMany({

                    where: whereClause,

                    orderBy: {

                        created_at: 'desc'

                    },

                });

 

 

                console.log("Lead",leads)

               

                // Fetch the primary applicant data for each lead

                for (let lead of leads) {

                   

                    const applicantDetails = await prisma.ApplicantDetail.findMany({

                        where: {

                            lead_id: lead.id,

                            is_primary: true,

                            is_deleted: false

                        }

                    });

                   

                    for(let i=0;i<applicantDetails.length;i++){

                      

                        //applicant_data?.ekyc_data?.err!=false

                        if(applicantDetails[i].ekyc_data!=null && applicantDetails[i].ekyc_data.err==false){

                            applicantDetails[i]=eKycApplicantdata(applicantDetails[i]);

                            //applicantDetails[i].first_name=decrypt(applicantDetails[i].first_name);

                            //applicantDetails[i].middle_name=decrypt(applicantDetails[i].middle_name);

                            //applicantDetails[i].last_name=decrypt(applicantDetails[i].last_name);

                        }

                      

                     }

                   

                    lead.applicants = applicantDetails;

                }           

            

                // res.json({ leads });

            } catch (error) {

                console.error('Error fetching lead list:', error);

                res.status(500).json({ error: 'Internal server error' });

            }

 

            console.log("I AM THE ONE CALLED NOW")

 

            const employee_code = user_details.employee_code;

 

            // Check LO Employee ID in Source Mapping w.r.t BM

            const source_mapping = await prisma.SourceMapping.findMany({

                where: {

                    OR: [

                        { Source2: employee_code },

                        { Source3: employee_code },

                        { Source4: employee_code },

                        { Source5: employee_code },

                        { Source6: employee_code },

                        { Source7: employee_code },

                    ],

                },

                select: {

                    Source1: true,

                },

            });

 

            // Extract the Source1 values

            const source1_values = source_mapping.map(record => record.Source1);

 

 

 

            // check if user if LO or not

            const lo_details = await prisma.user.findMany({

                where: {

                    employee_code: {

                        in: source1_values

                    }

 

                },

                select: {

                    id: true,

                },

            });

            // Extract the LO IDs values

            const lo_id = lo_details.map(record => record.id);

 

 

 

            // Only allow LO mapped to see there  leads

            whereClause.lo_id = {

                in: lo_id // Assuming lo_id is an array containing multiple values

            };

 

            // If date filters are provided, add them to the where clause

            if (fromDate || toDate) {

                whereClause.created_at = {};

                if (fromDate) {

                    whereClause.created_at.gte = parseDate(fromDate);

                }

                if (toDate) {

                    whereClause.created_at.lte = parseDate(toDate);

                }

            }

 

 

            // If search filter is provided, add it to the where clause

            if (search) {

                whereClause.ApplicantDetail = {

                    OR: [

                        { personal_detail: { first_name: { contains: search, mode: "insensitive" } } },

                        { personal_detail: { last_name: { contains: search, mode: "insensitive" } } }

                    ],

                };

            }

 

            // If status is provided, add it to the where clause

            if (status) {

                whereClause.status = status;

            }

 

            try {

                // Fetch the list of leads with their primary applicant data

                const mappedleads = await prisma.Lead.findMany({

                    where: whereClause,

                    orderBy: {

                        created_at: 'desc'

                    },

                });

 

                // Fetch the primary applicant data for each lead

                for (let lead of mappedleads) {

 

                    const applicantDetails = await prisma.ApplicantDetail.findMany({

                        where: {

                            lead_id: lead.id,

                            is_primary: true,

                            is_deleted: false

                        }

                    });

 

                    for(let i=0;i<applicantDetails.length;i++){

                      

                        //applicant_data?.ekyc_data?.err!=false

                        if(applicantDetails[i].ekyc_data!=null && applicantDetails[i].ekyc_data.err==false){

                            applicantDetails[i]=eKycApplicantdata(applicantDetails[i]);

                            //applicantDetails[i].first_name=decrypt(applicantDetails[i].first_name);

                            //applicantDetails[i].middle_name=decrypt(applicantDetails[i].middle_name);

                            //applicantDetails[i].last_name=decrypt(applicantDetails[i].last_name);

                        }

                      

                     }

                   

                    lead.applicants = applicantDetails;

                }

 

                const order = [

                    'Lead',

                    'L&T Paid',

                    'Login from iTrust',

                    'Login approved by EBS',

                    'Login rejected by EBS',

                    'Sanctioned Approved',

                    'Sanction Rejected',

                    'Disbursed'

                  ];

 

                // Create a mapping object for quick lookup

                const orderMap = {};

                order.forEach((status, index) => {

                    orderMap[status] = index;

                });

                  

                // Sort users based on a specific column value

                // leads.sort((a, b) => {

                //     const statusAIndex = order.indexOf(a.status);

                //     const statusBIndex = order.indexOf(b.status);

                //     // Custom logic to prioritize 'Lead' to appear first

                //     if (a.status === 'Lead') return -1; // 'Lead' comes before any other status

                //     if (b.status === 'Lead') return 1; // 'Lead' comes before any other status

 

                //     // Default sorting based on order array

                //     return statusAIndex - statusBIndex;

                //     //return order.indexOf(a.status) - order.indexOf(b.status);

                //   });

                mappedleads.sort((a, b) => {

                    const statusAIndex = orderMap[a.status];

                    const statusBIndex = orderMap[b.status];

                   

                    // Handle cases where status is not found in the order array

                    if (statusAIndex === undefined) return 1; // Move items not in order to end

                    if (statusBIndex === undefined) return -1; // Move items not in order to end

                   

                    // Sorting based on the predefined order

                    return statusAIndex - statusBIndex;

                });

 

                leads = [...mappedleads,...leads]   // merging BM leads with all mapped leads

 

 

                res.json({ leads });

            } catch (error) {

                console.error('Error fetching lead list:', error);

                res.status(500).json({ error: 'Internal server error' });

            }

 

 

        }

 

      

    }

 

 

 

    // pagination BM Lead Route

 

 

    async getPaginatedLead(req,res,next){

 

        const { fromDate, toDate, search, status,skip,take,type,LoId } = req.query;

        const parseDate = (str) => {

            const [day, month, year] = str.split('-');

            return new Date(year, month - 1, day); // month is 0-indexed

        };

       

        // User

        let user = req.user;

 

        let whereClause = {};

 

        if (fromDate || toDate) {

            whereClause.created_at = {};

            if (fromDate) {

                whereClause.created_at.gte = parseDate(fromDate);

            }

            if (toDate) {

                whereClause.created_at.lte = parseDate(toDate);

            }

        }

 

        const user_details = await prisma.user.findUnique({

            where: {

                id: user.id

 

            }

        });

 

        // start mapping

 

        const employee_code = user_details.employee_code;

 

            // Check LO Employee ID in Source Mapping w.r.t BM

            const source_mapping = await prisma.SourceMapping.findMany({

                where: {

                    OR: [

                        { Source2: employee_code },

                        { Source3: employee_code },

                        { Source4: employee_code },

                        { Source5: employee_code },

                        { Source6: employee_code },

                        { Source7: employee_code },

                    ],

                },

                select: {

                    Source1: true,

                },

            });

 

            // Extract the Source1 values

            const source1_values = source_mapping.map(record => record.Source1);

 

 

 

            // check if user if LO or not

            const lo_details = await prisma.user.findMany({

                where: {

                    employee_code: {

                        in: source1_values

                    }

 

                },

                select: {

                    id: true,

                },

            });

            // Extract the LO IDs values

            const lo_id = lo_details.map(record => record.id);

 

 

 

            // Only allow LO mapped to see there  leads

 

            if(type == 'all'){

 

                if(LoId){

                    whereClause.lo_id = Number(LoId)

                }

 

                else {

                whereClause.lo_id = {

                    in: lo_id // Assuming lo_id is an array containing multiple values

                };

            }

            }

 

            if(type == 'BM_leads'){

                whereClause.lo_id = user.id

            }

 

            if(type == 'pending'){

               

                if(LoId){

                    whereClause.lo_id = Number(LoId)

 

                    whereClause.bm_submit = true;

 

                    whereClause.sfdc_status = {

                        not: 'complete',

                      };

 

                }

 

                else {

                    whereClause.bm_submit = true;

 

                    whereClause.sfdc_status = {

                        not: 'complete',

                      };

 

                }

            }

          

 

            // If date filters are provided, add them to the where clause

            if (fromDate || toDate) {

                whereClause.created_at = {};

                if (fromDate) {

                    whereClause.created_at.gte = parseDate(fromDate);

                }

                if (toDate) {

                    whereClause.created_at.lte = parseDate(toDate);

                }

            }

 

 

            // If search filter is provided, add it to the where clause

            if (search) {

                whereClause.ApplicantDetail = {

                    OR: [

                        { personal_detail: { first_name: { contains: search, mode: "insensitive" } } },

                        { personal_detail: { last_name: { contains: search, mode: "insensitive" } } }

                    ],

                };

            }

 

            // If status is provided, add it to the where clause

            if (status) {

                whereClause.status = status;

            }

 

            try {

                // Fetch the list of leads with their primary applicant data

                const mappedleads = await prisma.Lead.findMany({

                    where: whereClause,

                    select: {

                        id: true,

                        lo_id: true,

                        status: true,

                        lead_type: true,

                        lead_code: true,

                        applicant_type: true,

                        bm_submit: true,

                        // bm_remarks: true,

                        salesforce_application_id: true,

                        sfdc_status: true,

                        sfdc_submit_pwa: true,

                        status:true,

                        sfdc_count:true,

                        updated_at:true

                    },

                    orderBy: {

                        created_at: 'desc'

                    },

                    skip: Number(skip) || 0,

                    take: Number(take) || 10

                });

 

                console.log("CLAUSE",whereClause)

 

                // Fetch the primary applicant data for each lead

                for (let lead of mappedleads) {

 

                    const applicantDetails = await prisma.ApplicantDetail.findMany({

                        where: {

                            lead_id: lead.id,

                            is_primary: true,

                            is_deleted: false

                        },

                        select: {

                            id: true,

                            lead_id: true,

                            is_primary: true,

                            applicant_type: true,

                            ekyc_data: true,

                            first_name: true,

                            middle_name: true,

                            last_name: true,

                            date_of_birth: true,

                            mobile_number: true,

                            email: true,

                            extra_params: true,

                            created_at: true,

                            updated_at: true,

                        }

                    });

 

                    for(let i=0;i<applicantDetails.length;i++){

                      

                        //applicant_data?.ekyc_data?.err!=false

                        if(applicantDetails[i].ekyc_data!=null && applicantDetails[i].ekyc_data.err==false){

                            applicantDetails[i]=eKycApplicantdata(applicantDetails[i]);

                            //applicantDetails[i].first_name=decrypt(applicantDetails[i].first_name);

                            //applicantDetails[i].middle_name=decrypt(applicantDetails[i].middle_name);

                            //applicantDetails[i].last_name=decrypt(applicantDetails[i].last_name);

                        }

                      

                     }

                    console.log("🚀 ~ MainRouter ~ get_lead_list ~ applicantDetails:", applicantDetails)

 

                   

                    lead.applicants = applicantDetails;

                }

 

                const order = [

                    'Lead',

                    'L&T Paid',

                    'Login from iTrust',

                    'Login approved by EBS',

                    'Login rejected by EBS',

                    'Sanctioned Approved',

                    'Sanction Rejected',

                    'Disbursed'

                  ];

 

                // Create a mapping object for quick lookup

                const orderMap = {};

                order.forEach((status, index) => {

                    orderMap[status] = index;

                });

                  

                // Sort users based on a specific column value

                // leads.sort((a, b) => {

                //     const statusAIndex = order.indexOf(a.status);

                //     const statusBIndex = order.indexOf(b.status);

                //     // Custom logic to prioritize 'Lead' to appear first

                //     if (a.status === 'Lead') return -1; // 'Lead' comes before any other status

                //     if (b.status === 'Lead') return 1; // 'Lead' comes before any other status

 

                //     // Default sorting based on order array

                //     return statusAIndex - statusBIndex;

                //     //return order.indexOf(a.status) - order.indexOf(b.status);

                //   });

                mappedleads.sort((a, b) => {

                    const statusAIndex = orderMap[a.status];

                    const statusBIndex = orderMap[b.status];

                   

                    // Handle cases where status is not found in the order array

                    if (statusAIndex === undefined) return 1; // Move items not in order to end

                    if (statusBIndex === undefined) return -1; // Move items not in order to end

                   

                    // Sorting based on the predefined order

                    return statusAIndex - statusBIndex;

                });

 

                // leads = [...mappedleads,...leads]   // merging BM leads with all mapped leads

 

                let leads = mappedleads

 

                res.json({ leads });

 

 

 

    }

 

    catch(err){

        next(err)

    }

 

}

 

 

    async get_lead_list(req, res, next) {

        const { fromDate, toDate, search, status,skip,take } = req.query;

       

        // Function to convert "dd-mm-yyyy" format to a Date object

        const parseDate = (str) => {

            const [day, month, year] = str.split('-');

            return new Date(year, month - 1, day); // month is 0-indexed

        };

       

        // User

        let user = req.user;

 

        // Construct the where clause for filtering

        let whereClause = {};

 

        // Only allow the user to see their own leads

        whereClause.lo_id = user.id;

 

          // check if user if LO or not

          const user_details = await prisma.user.findUnique({

            where: {

                id: user.id

 

            }

        });

 

 

        if (user_details.role === 'Loan Officer') {

 

 

// If date filters are provided, add them to the where clause

if (fromDate || toDate) {

    whereClause.created_at = {};

    if (fromDate) {

        whereClause.created_at.gte = parseDate(fromDate);

    }

    if (toDate) {

        whereClause.created_at.lte = parseDate(toDate);

    }

}

 

 

// If search filter is provided, add it to the where clause

if (search) {

    whereClause.ApplicantDetail = {

        OR: [

            { personal_detail: { first_name: { contains: search, mode: "insensitive" } } },

            { personal_detail: { last_name: { contains: search, mode: "insensitive" } } }

        ],

    };

}

 

// If status is provided, add it to the where clause

if (status) {

    whereClause.status = status;

}
 try {
  // Fetch the list of leads
  const leads = await prisma.Lead.findMany({
    where: {
      ...whereClause,
      applicantDetails: {
        some: {
          is_primary: true,
          is_deleted: false,
        },
      },
    },
    select: {
      id: true,
      lo_id: true,
      status: true,
      lead_type: true,
      lead_code: true,
      applicant_type: true,
      bm_submit: true,
      bm_remarks: true,
      salesforce_application_id: true,
      sfdc_status: true,
      sfdc_submit_pwa: true,
      sfdc_count: true,
      extra_params: true,
    },
    skip:Number(skip),
    take:Number(take),
    orderBy: { created_at: 'desc' },
  });
 
  // Fetch all applicant details in parallel
  const applicantPromises = leads.map((lead) =>
    prisma.ApplicantDetail.findMany({
      where: {
        lead_id: lead.id,
        is_primary: true,
        is_deleted: false,
      },
      select: {
        id: true,
        lead_id: true,
        is_primary: true,
        applicant_type: true,
        ekyc_data: true,
        first_name: true,
        middle_name: true,
        last_name: true,
        date_of_birth: true,
        mobile_number: true,
        email: true,
        extra_params: true,
        created_at: true,
        updated_at: true,
      },
    })
  );
 
  const allApplicants = await Promise.all(applicantPromises);
 
  // Attach applicants to leads and process them
  leads.forEach((lead, i) => {
    const applicantDetails = allApplicants[i];
 
    // Map applicants with processing
    lead.applicants = applicantDetails.map((app) => {
      let applicant = { ...app }; // shallow copy is enough
      if (app.ekyc_data?.err === false) {
        applicant = eKycApplicantdata(applicant);
      }
      // Remove unneeded fields
      delete applicant.ekyc_data;
      delete applicant.extra_params;
      return applicant;
    });
  });
 
  res.json({ leads });
} catch (error) {
  console.error('Error fetching lead list:', error);
  res.status(500).json({ error: 'Internal server error' });
}
 
 


 

        }

  // BM START

        else {    // if the user is not an LO ie a branch manager;

 

 

            if (fromDate || toDate) {

                whereClause.created_at = {};

                if (fromDate) {

                    whereClause.created_at.gte = parseDate(fromDate);

                }

                if (toDate) {

                    whereClause.created_at.lte = parseDate(toDate);

                }

            }

           

            

            // If search filter is provided, add it to the where clause

            if (search) {

                whereClause.ApplicantDetail = {

                    OR: [

                        { personal_detail: { first_name: { contains: search, mode: "insensitive" } } },

                        { personal_detail: { last_name: { contains: search, mode: "insensitive" } } }

                    ],

                };

            }

           

            // If status is provided, add it to the where clause

            if (status) {

                whereClause.status = status;

            }

 

            let leads;

           

            try {

                       
                leads = await prisma.Lead.findMany({
  where: {
    ...whereClause,
    applicantDetails: {
      some: {
        is_primary: true,
        is_deleted: false,
      },
    },
  },
  select: {
    id: true,
    lo_id: true,
    status: true,
    lead_type: true,
    lead_code: true,
    applicant_type: true,
    bm_submit: true,
    salesforce_application_id: true,
    sfdc_status: true,
    sfdc_submit_pwa: true,
    status: true,
    sfdc_count: true,
 
    applicantDetails: {
      where: {
        is_primary: true,
        is_deleted: false,
      },
      select: {
        id: true,
        lead_id: true,
        is_primary: true,
        applicant_type: true,
        ekyc_data: true,
        first_name: true,
        middle_name: true,
        last_name: true,
        date_of_birth: true,
        mobile_number: true,
        email: true,
        extra_params: true,
        created_at: true,
        updated_at: true,
      },
    },
  },
  orderBy: {
    created_at: "desc",
  },
  // skip: Number(skip) || 0,
  // take: Number(take) || 10,
});
 
                console.log("Lead count:", leads?.length);
                
                const finalLeads = leads.map((lead) => {
                const applicants = lead.applicantDetails.map((applicant) => {
                    let applicantCopy = { ...applicant };
                
                    if (applicantCopy.ekyc_data && applicantCopy.ekyc_data.err === false) {
                    applicantCopy = eKycApplicantdata(applicantCopy);
                    }
                
                    delete applicantCopy.ekyc_data;
                    delete applicantCopy.extra_params;
                
                    return applicantCopy;
                });
                
                return {
                    ...lead,
                    applicants,
                };
                });
                
                leads = finalLeads;
            

                // res.json({ leads });

            } catch (error) {

                console.error('Error fetching lead list:', error);

                res.status(500).json({ error: 'Internal server error' });

            }

 

            console.log("I AM THE ONE CALLED NOW")

 

            const employee_code = user_details.employee_code;

 

            // Check LO Employee ID in Source Mapping w.r.t BM

            const source_mapping = await prisma.SourceMapping.findMany({

                where: {

                    OR: [

                        { Source2: employee_code },

                        { Source3: employee_code },

                        { Source4: employee_code },

                        { Source5: employee_code },

                        { Source6: employee_code },

                        { Source7: employee_code },

                    ],

                },

                select: {

                    Source1: true,

                },

            });

 

            // Extract the Source1 values

            const source1_values = source_mapping.map(record => record.Source1);

 

 

 

            // check if user if LO or not

            const lo_details = await prisma.user.findMany({

                where: {

                    employee_code: {

                        in: source1_values

                    }

 

                },

                select: {

                    id: true,

                },

            });

            // Extract the LO IDs values

            const lo_id = lo_details.map(record => record.id);

 

 

 

            // Only allow LO mapped to see there  leads

            whereClause.lo_id = {

                in: lo_id // Assuming lo_id is an array containing multiple values

            };

 

            // If date filters are provided, add them to the where clause

            if (fromDate || toDate) {

                whereClause.created_at = {};

                if (fromDate) {

                    whereClause.created_at.gte = parseDate(fromDate);

                }

                if (toDate) {

                    whereClause.created_at.lte = parseDate(toDate);

                }

            }

 

 

            // If search filter is provided, add it to the where clause

            if (search) {

                whereClause.ApplicantDetail = {

                    OR: [

                        { personal_detail: { first_name: { contains: search, mode: "insensitive" } } },

                        { personal_detail: { last_name: { contains: search, mode: "insensitive" } } }

                    ],

                };

            }

 

            // If status is provided, add it to the where clause

            if (status) {

                whereClause.status = status;

            }

 

            try {

                // Fetch the list of leads with their primary applicant data
               
            const mappedLeads = await prisma.Lead.findMany({
  where: {
    ...whereClause,
  },
  select: {
 
     applicantDetails: {
      where: { is_primary: true, is_deleted: false },
      select: {
        id: true,
        lead_id: true,
        is_primary: true,
        applicant_type: true,
        ekyc_data: true,
        first_name: true,
        middle_name: true,
        last_name: true,
        date_of_birth: true,
        mobile_number: true,
        email: true,
        extra_params: true,
        created_at: true,
        updated_at: true,
      },
    },
    id: true,
    lo_id: true,
    status: true,
    lead_type: true,
    lead_code: true,
    applicant_type: true,
    bm_submit: true,
    salesforce_application_id: true,
    sfdc_status: true,
    sfdc_submit_pwa: true,
    status: true,
    sfdc_count: true,
    updated_at: true,
  },
  orderBy: { created_at: "desc" },
});

for (const lead of mappedLeads) {
  lead.applicants = lead.applicantDetails.map(app => {
    let copy = { ...app };
 
    if (copy.ekyc_data && copy.ekyc_data.err === false) {
      copy = eKycApplicantdata(copy);
    }
 
    delete copy.ekyc_data;
    delete copy.extra_params;
 
    return copy;
  });
 
  delete lead.applicantDetails; // optional cleanup
}
     
const leadIds = mappedLeads.map(l => l.id);
 

 
const order = [
  "Lead",
  "L&T Paid",
  "Login from iTrust",
  "Login approved by EBS",
  "Login rejected by EBS",
  "Sanctioned Approved",
  "Sanction Rejected",
  "Disbursed",
];
 
const orderMap = order.reduce((acc, status, i) => {
  acc[status] = i;
  return acc;
}, {});
 
mappedLeads.sort((a, b) => {
  const ai = orderMap[a.status];
  const bi = orderMap[b.status];
 
  if (ai === undefined) return 1;
  if (bi === undefined) return -1;
  return ai - bi;
});
 
 
 
 
                 leads = [...mappedLeads,...leads]   // merging BM leads with all mapped leads
 

 

                res.json({ leads });

            } catch (error) {

                console.error('Error fetching lead list:', error);

                res.status(500).json({ error: 'Internal server error' });

            }

 

 

        }

 

      

    }

    async dashboard_get_lead(req, res, next) {

        const { lead_id } = req.params;

 

        let user_details

 

        try{        //get user role to track if request if from Branch manager

 

            user_details = await prisma.user.findUnique({

 

                where: {

                    id: req.user.id

   

                }

            });

 

        }catch(error) {

            console.log(error)

        }

   

        try {

            // Fetch the main Lead data

 

            let leadData;

 

 

            if(user_details.role == "Loan Officer") {    // loan office can only access their leads

                leadData = await prisma.Lead.findUnique({

                where: {

                    id      :   Number(lead_id),

                    lo_id   :   req.user.id

                }

            });

            }

            else {

                leadData = await prisma.Lead.findUnique({   // Branch Manager or any other higher authorities can access all

                    where: {

                        id      :   Number(lead_id),

                    }

                });

            }

 

   

            if (!leadData) {

                return res.status(404).json({ error: 'Lead not found' });

            }

   

            // Fetch directly dependent tables on Lead

            const propertyDetails = await prisma.PropertyDetail.findMany({

                where: { lead_id: Number(lead_id) }

            });

   

            const referenceDetails = await prisma.ReferenceDetails.findMany({

                where: { lead_id: Number(lead_id) }

            });

           

            const LTDetails = await prisma.LTCharges.findMany({

                where: { lead_id: Number(lead_id) }

            });

           

    

            // Fetch ApplicantDetail data using lead_id

            const applicantDetailsRaw = await prisma.ApplicantDetail.findMany({

                where: {

                    lead_id: Number(lead_id),

                    is_deleted: false

                },

                orderBy: {

                    id: 'asc'

                }

            });

   

            let applicants = [];

   

            for (let applicant of applicantDetailsRaw) {

                      applicant = {
                        ...applicant,
                        UIDtokens: null,
                        applicant_form_otp: null,
                        application_form_otp: null,
                        otp: null,
                   
                      };

                let personalDetail = await prisma.PersonalDetail.findMany({

                    where: { applicant_id: applicant.id }

                });

   

                let addressDetail = await prisma.AddressDetail.findMany({

                    where: { applicant_id: applicant.id }

                });

                

                 // address issue temporary fix;

                // if(addressDetail?.[0] && addressDetail?.[0]?.extra_params && addressDetail?.[0]?.extra_params?.required_fields_status){

                //     let copy_params = {...addressDetail?.[0]?.extra_params};

                //     let copy_required = {...addressDetail?.[0]?.extra_params?.required_fields_status};

                //     let keys = Object.keys(copy_required);

                //     for(const key of keys){

                //         if(["id","geo_lat","geo_long","bm_status","bm_remarks","created_at","updated_at","nationality","applicant_id","current_city","extra_params","current_state","location_type","additional_city","is_vtc_populate","additional_state"]?.includes(key)){
                //             delete copy_required[key]
                //         }

                //              if(key == "address_for_tax_purpose"){

                //             if(applicant?.is_primary ){


                //                 if(addressDetail?.[0]?.address_for_tax_purpose?.length){
                //                     copy_required["address_for_tax_purpose"] = true;
                //                 }
                //                 else{
                //                 copy_required["address_for_tax_purpose"] = false;
                //                 }

                //             }

                //             else{

                //                 console.log("CALLED THIS ONE")

                //                 if(copy_required["address_for_tax_purpose"]){
                //                     delete copy_required["address_for_tax_purpose"]
                //                 }
                //             }
                //         }
                //     };

                //     copy_params.required_fields_status = copy_required;

                //     const updatedAddress = await prisma.AddressDetail.update({
                //         where:{
                //             id:Number(addressDetail[0]?.id)
                //         },
                //         data:{
                //             extra_params:copy_params
                //         }
                //     })

                //     addressDetail[0] = updatedAddress;

                // }

   

                let workIncomeDetail = await prisma.WorkIncomeDetail.findMany({

                    where: { applicant_id: applicant.id }

                });

   

                let bankingDetails = await prisma.BankingDetails.findMany({

                    where: { applicant_id: applicant.id, }

                });


                        // if building name is more than 35 characters slice and send to avoid errors in frontend


                if(addressDetail?.[0]?.current_flat_no_building_name && addressDetail?.[0]?.current_flat_no_building_name?.length > 35){
                    addressDetail[0].current_flat_no_building_name = addressDetail?.[0]?.current_flat_no_building_name?.slice(0,35)
                }

   

                applicants.push({

                    applicant_details: applicant,

                    personal_details: personalDetail[0],

                    address_detail: addressDetail[0],

                    work_income_detail: workIncomeDetail[0],

                    banking_details: bankingDetails

                });

            }

 

            /*

               SFDC Lead Status API Calll

           */

           

               let lead_status_ApplicationStatus = "Lead";

               if (leadData.sfdc_status === "Complete") {

  

                   const sfdc_supportbox_token = await this.sfdc_supportbox_token()

                   const access_token = sfdc_supportbox_token.data.access_token;

  

                   const lead_status_response = await this.sfdc_lead_status({ "ApplicationId":leadData.sfdc_submit_pwa.Application_Id}, access_token)

  

                   lead_status_ApplicationStatus = lead_status_response.data.ApplicationDetailList[0].ApplicationStatus

  

               }

   

            // Construct the response

            const responseData = {

                lead: leadData,

                lt_charges: LTDetails,

                property_details: propertyDetails[0],

                reference_details: referenceDetails[0],

                applicants: applicants,

                Lead_status: lead_status_ApplicationStatus,

            };

   

            res.json(responseData);

        } catch (error) {

            console.error('Error fetching lead data:', error);

            res.status(500).json({ error: 'Internal server error' });

        }

    }

 

    // BM Dashboard - LO List Details

    async get_lo_details(req, res, next) {

 

        // User

        let user = req.user;

 

        // Construct the where clause for filtering

        let whereClause = {};

 

 

        // Only allow the user to see their own leads

        whereClause.lo_id = user.id;

 

        // check if user if LO or not

        const user_details = await prisma.user.findUnique({

            where: {

                id: user.id

 

            }

        });

 

        const employee_code = user_details.employee_code;

 

        // Check LO Employee ID in Source Mapping w.r.t BM

        const source_mapping = await prisma.SourceMapping.findMany({

            where: {

                OR: [

                    { Source2: employee_code },

                    { Source3: employee_code },

                    { Source4: employee_code },

                    { Source5: employee_code },

                    { Source6: employee_code },

                    { Source7: employee_code },

                ],

            },

            select: {

                Source1: true,

            },

        });

 

        // Extract the Source1 values

        const source1_values = source_mapping.map(record => record.Source1);

 

        // check if user if LO or not

        const lo_details = await prisma.user.findMany({

            where: {

                employee_code: {

                    in: source1_values

                }

 

            },

            select: {

                id: true,

                first_name: true,

                middle_name: true,

                last_name: true

            },

        });

 

 

        // Extract all ids and concatenate them

        const concatenatedIds = lo_details.map(obj => obj.id).join(',');

 

        // Create the new object

        const newObject = {

            id: concatenatedIds,

            first_name: "All",

            middle_name: null,

            last_name: ""

        };

 

        // Add the new object to the array

        lo_details.unshift(newObject);

 

        // Sort the array by id in ascending order

        lo_details.sort((a, b) => a.id - b.id);

 

        res.json({ lo_details });

 

    }

 

    // BM LO Data Based on Search

    async bm_lo_data(req, res, next) {

 

        const { fromDate, toDate, lo_id } = req.query;

 

 

        // Function to convert "dd-mm-yyyy" format to a Date object

        const parseDate = (str) => {

            const [day, month, year] = str.split('-');

            return new Date(year, month - 1, day); // month is 0-indexed

        };

 

        const loArray = lo_id.split(',').map(num => parseInt(num)); // Convert string to array of integers

 

        // Construct the where clause for filtering

        let whereClause = {};

 

        // LO ID.

        whereClause.lo_id = {

            in: loArray // Assuming lo_id is an array containing multiple valuess

        };

 

        // If date filters are provided, add them to the where clause

        if (fromDate || toDate) {

            whereClause.created_at = {};

            if (fromDate) {

                whereClause.created_at.gte = parseDate(fromDate);

            }

            if (toDate) {

                whereClause.created_at.lte = parseDate(toDate);

            }

        }

 

        try {

            console.log("Wherecluase->", whereClause);

            // Fetch the list of leads with their primary applicant data

            const leads = await prisma.Lead.findMany({

                where: whereClause,

                orderBy: {

                    created_at: 'desc'

                },

            });

 

            // Fetch the primary applicant data for each lead

            for (let lead of leads) {

 

                const applicantDetails = await prisma.ApplicantDetail.findMany({

                    where: {

                        lead_id: lead.id,

                        is_primary: true,

                        is_deleted: false

                    }

                });

 

                lead.applicants = applicantDetails;

            }

 

            res.json({ leads });

        } catch (error) {

            console.error('Error fetching lead list:', error);

            res.status(500).json({ error: 'Internal server error' });

        }

 

    }

 

    // async get_lead_list(req, res, next) {

    //     const { fromDate, toDate, search, status } = req.query;

 

    //     console.log("Query_>", req.query);

 

 

    //     // Function to convert "dd-mm-yyyy" format to a Date object

    //     const parseDate = (str) => {

    //         const [day, month, year] = str.split('-');

    //         return new Date(year, month - 1, day); // month is 0-indexed

    //     };

 

    //     // User

    //     let user = req.user;

 

    //     // Construct the where clause for filtering

    //     let whereClause = {};

 

 

    //     // Only allow the user to see their own leads

    //     whereClause.lo_id = user.id;

 

    //     // check if user if LO or not

    //     const user_details = await prisma.user.findUnique({

    //         where: {

    //             id: user.id

 

    //         }

    //     });

 

 

    //     if (user_details.role === 'Loan Officer') {

 

    //         console.log("LOOOooooo");

 

    //         // If date filters are provided, add them to the where clause

    //         if (fromDate || toDate) {

    //             whereClause.created_at = {};

    //             if (fromDate) {

    //                 whereClause.created_at.gte = parseDate(fromDate);

    //             }

    //             if (toDate) {

    //                 whereClause.created_at.lte = parseDate(toDate);

    //             }

    //         }

 

 

    //         // If search filter is provided, add it to the where clause

    //         if (search) {

    //             whereClause.ApplicantDetail = {

    //                 OR: [

    //                     { personal_detail: { first_name: { contains: search, mode: "insensitive" } } },

    //                     { personal_detail: { last_name: { contains: search, mode: "insensitive" } } }

    //                 ],

    //             };

    //         }

 

    //         // If status is provided, add it to the where clause

    //         if (status) {

    //             whereClause.status = status;

    //         }

 

    //         try {

    //             // Fetch the list of leads with their primary applicant data

    //             const leads = await prisma.Lead.findMany({

    //                 where: whereClause,

    //                 orderBy: {

    //                     created_at: 'desc'

    //                 },

    //             });

 

    //             // Fetch the primary applicant data for each lead

    //             for (let lead of leads) {

 

    //                 const applicantDetails = await prisma.ApplicantDetail.findMany({

    //                     where: {

    //                         lead_id: lead.id,

    //                         is_primary: true,

    //                         is_deleted: false

    //                     }

    //                 });

 

    //                 for(let i=0;i<applicantDetails.length;i++){

                      

    //                     //applicant_data?.ekyc_data?.err!=false

    //                     if(applicantDetails[i].ekyc_data!=null && applicantDetails[i].ekyc_data.err==false){

    //                         applicantDetails[i]=eKycApplicantdata(applicantDetails[i]);

    //                         //applicantDetails[i].first_name=decrypt(applicantDetails[i].first_name);

    //                         //applicantDetails[i].middle_name=decrypt(applicantDetails[i].middle_name);

    //                         //applicantDetails[i].last_name=decrypt(applicantDetails[i].last_name);

    //                     }

                       

    //                  }

 

    //                 lead.applicants = applicantDetails;

    //             }

 

                

 

    //             res.json({ leads });

    //         } catch (error) {

    //             console.error('Error fetching lead list:', error);

    //             res.status(500).json({ error: 'Internal server error' });

    //         }

 

    //     }

    //     else {

    //         const employee_code = user_details.employee_code;

 

    //         // Check LO Employee ID in Source Mapping w.r.t BM

    //         const source_mapping = await prisma.SourceMapping.findMany({

    //             where: {

    //                 OR: [

    //                     { Source2: employee_code },

    //                     { Source3: employee_code },

    //                     { Source4: employee_code },

    //                     { Source5: employee_code },

    //                     { Source6: employee_code },

    //                     { Source7: employee_code },

    //                 ],

    //             },

    //             select: {

    //                 Source1: true,

    //             },

    //         });

 

    //         // Extract the Source1 values

    //         const source1_values = source_mapping.map(record => record.Source1);

 

 

 

    //         // check if user if LO or not

    //         const lo_details = await prisma.user.findMany({

    //             where: {

    //                 employee_code: {

    //                     in: source1_values

    //                 }

 

    //             },

    //             select: {

    //                 id: true,

    //             },

    //         });

    //         // Extract the LO IDs values

    //         const lo_id = lo_details.map(record => record.id);

 

 

 

    //         // Only allow LO mapped to see there  leads

    //         whereClause.lo_id = {

    //             in: lo_id // Assuming lo_id is an array containing multiple values

    //         };

 

    //         // If date filters are provided, add them to the where clause

    //         if (fromDate || toDate) {

    //             whereClause.created_at = {};

    //             if (fromDate) {

    //                 whereClause.created_at.gte = parseDate(fromDate);

    //             }

    //             if (toDate) {

    //                 whereClause.created_at.lte = parseDate(toDate);

    //             }

    //         }

 

 

    //         // If search filter is provided, add it to the where clause

    //         if (search) {

    //             whereClause.ApplicantDetail = {

    //                 OR: [

    //                     { personal_detail: { first_name: { contains: search, mode: "insensitive" } } },

    //                     { personal_detail: { last_name: { contains: search, mode: "insensitive" } } }

    //                 ],

    //             };

    //         }

 

    //         // If status is provided, add it to the where clause

    //         if (status) {

    //             whereClause.status = status;

    //         }

 

    //         try {

    //             // Fetch the list of leads with their primary applicant data

    //             const leads = await prisma.Lead.findMany({

    //                 where: whereClause,

    //                 orderBy: {

    //                     created_at: 'desc'

    //                 },

    //             });

 

    //             // Fetch the primary applicant data for each lead

    //             for (let lead of leads) {

 

    //                 const applicantDetails = await prisma.ApplicantDetail.findMany({

    //                     where: {

    //                         lead_id: lead.id,

    //                         is_primary: true,

    //                         is_deleted: false

    //                     }

    //                 });

 

    //                 for(let i=0;i<applicantDetails.length;i++){

    //                     if(applicantDetails[i]?.ekyc_data!=null && applicantDetails[i]?.ekyc_data?.err==false){

                          

    //                         applicantDetails[i]=eKycApplicantdata(applicantDetails[i]);

    //                         //applicantDetails[i].first_name=decrypt(applicantDetails[i].first_name);

    //                         //applicantDetails[i].middle_name=decrypt(applicantDetails[i].middle_name);

    //                         //applicantDetails[i].last_name=decrypt(applicantDetails[i].last_name);

    //                     }

                       

    //                  }

 

    //                 lead.applicants = applicantDetails;

    //             }

 

    //             const order = [

    //                 'Lead',

    //                 'L&T Paid',

    //                 'Login from I-trust',

    //                 'Login approved by EBS',

    //                 'Login rejected by EBS',

    //                 'Sanctioned Approved',

    //                 'Sanction Rejected',

    //                 'Disbursed'

    //               ];

 

    //             // Create a mapping object for quick lookup

    //             const orderMap = {};

    //             order.forEach((status, index) => {

    //                 orderMap[status] = index;

    //             });

                  

    //             // Sort users based on a specific column value

    //             // leads.sort((a, b) => {

    //             //     const statusAIndex = order.indexOf(a.status);

    //             //     const statusBIndex = order.indexOf(b.status);

    //             //     // Custom logic to prioritize 'Lead' to appear first

    //             //     if (a.status === 'Lead') return -1; // 'Lead' comes before any other status

    //             //     if (b.status === 'Lead') return 1; // 'Lead' comes before any other status

 

    //             //     // Default sorting based on order array

    //             //     return statusAIndex - statusBIndex;

    //             //     //return order.indexOf(a.status) - order.indexOf(b.status);

    //             //   });

    //             leads.sort((a, b) => {

    //                 const statusAIndex = orderMap[a.status];

    //                 const statusBIndex = orderMap[b.status];

                   

    //                 // Handle cases where status is not found in the order array

    //                 if (statusAIndex === undefined) return 1; // Move items not in order to end

    //                 if (statusBIndex === undefined) return -1; // Move items not in order to end

                   

    //                 // Sorting based on the predefined order

    //                 return statusAIndex - statusBIndex;

    //             });

 

 

    //             res.json({ leads });

    //         } catch (error) {

    //             console.error('Error fetching lead list:', error);

    //             res.status(500).json({ error: 'Internal server error' });

    //         }

 

    //     }

 

 

 

    // }

 

    async dashboard_get_lead(req, res, next) {    //**NOW */

        const { lead_id } = req.params;

 

        console.log("Usre-->", req.user);

 

        // Construct the where clause for filtering

        let whereClause = {};

 

        whereClause.id = Number(lead_id);

 

        try {

            // Fetch the main Lead data

            const user = await prisma.User.findUnique({

                where: {

                    id: Number(req.user.id)

                }

            });

 

            console.log("UUUUUUser", user.role);

 

 

            if (user.role === 'Branch Manager') {

 

            } else {

                // Only allow the user to see their own leads

                whereClause.lo_id = user.id;

            }

 

            // Fetch the main Lead data

            const leadData = await prisma.Lead.findUnique({

                where: whereClause

            });

 

            if (!leadData) {

                return res.status(404).json({ error: 'Lead not found' });

            }

 

            // Fetch directly dependent tables on Lead

            const propertyDetails = await prisma.PropertyDetail.findMany({

                where: { lead_id: Number(lead_id) }

            });

 

            const referenceDetails = await prisma.ReferenceDetails.findMany({

                where: { lead_id: Number(lead_id) }

            });

 

            const LTDetails = await prisma.LTCharges.findMany({

                where: { lead_id: Number(lead_id) }

            });

 

 

            // Fetch ApplicantDetail data using lead_id

            const applicantDetailsRaw = await prisma.ApplicantDetail.findMany({

                where: {

                    lead_id: Number(lead_id),

                    is_deleted: false

                }

            });

 

            let applicants = [];

 

            for (let applicant of applicantDetailsRaw) {

                applicant = {
                    ...applicant,
                    UIDtokens: null,
                    applicant_form_otp: null,
                    application_form_otp: null,
                    otp: null,
                 //   ekyc_data: null,
                  };

              

 

                let personalDetail = await prisma.PersonalDetail.findMany({

                    where: { applicant_id: applicant.id }

                });

 

                let addressDetail = await prisma.AddressDetail.findMany({

                    where: { applicant_id: applicant.id }

                });


                 // address issue temporary fix;

                if(addressDetail?.[0] && addressDetail?.[0]?.extra_params && addressDetail?.[0]?.extra_params?.required_fields_status){

                    let copy_params = {...addressDetail?.[0]?.extra_params};

                    let copy_required = {...addressDetail?.[0]?.extra_params?.required_fields_status};

                    let keys = Object.keys(copy_required);

                    for(const key of keys){

                        if(["id","geo_lat","geo_long","bm_status","bm_remarks","created_at","updated_at","nationality","applicant_id","current_city","extra_params","current_state","location_type","additional_city","is_vtc_populate","additional_state"]?.includes(key)){
                            delete copy_required[key]
                        }

                             if(key == "address_for_tax_purpose"){

                            if(applicant?.is_primary ){


                                if(addressDetail?.[0]?.address_for_tax_purpose?.length){
                                    copy_required["address_for_tax_purpose"] = true;
                                }
                                else{
                                copy_required["address_for_tax_purpose"] = false;
                                }

                            }

                            else{
                                if(copy_required?.hasOwnProperty("address_for_tax_purpose")){
                                    delete copy_required["address_for_tax_purpose"]
                                }
                            }
                        }
                    };

                    copy_params.required_fields_status = copy_required;

                    const updatedAddress = await prisma.AddressDetail.update({
                        where:{
                            id:Number(addressDetail[0]?.id)
                        },
                        data:{
                            extra_params:copy_params
                        }
                    })

                    addressDetail[0] = updatedAddress;

                }

                


 

                let workIncomeDetail = await prisma.WorkIncomeDetail.findMany({

                    where: { applicant_id: applicant.id }

                });

 

                let bankingDetails = await prisma.BankingDetails.findMany({

                    where: {

                        applicant_id: applicant.id,

 

                    }

                });

 

                if((applicant?.ekyc_data!=null && applicant?.ekyc_data?.err==false) || applicant?.is_ekyc_verified){

 

                   

                    applicant=eKycApplicantdata(applicant);

                    //applicant.first_name=decrypt(applicant.first_name);

                    //applicant.middle_name=decrypt(applicant.middle_name);

                    //applicant.last_name=decrypt(applicant.last_name);

                    //applicant.dob=decrypt(applicant.dob);

 

                    console.log("PERSONAL FETCH",personalDetail)

 

                    if((personalDetail?.[0]!=null || personalDetail?.[0] != undefined) && (applicant?.is_ekyc_verified || applicant?.ekyc_data!=null)  ){ //&& applicant?.selected_address_proof_ocr_data==null

 

                        personalDetail[0]=eKycPersonaldata(personalDetail[0]);

                        /*personalDetail[0].first_name=decrypt(personalDetail[0].first_name);

                        personalDetail[0].middle_name=decrypt(personalDetail[0].middle_name);

                        personalDetail[0].last_name=decrypt(personalDetail[0].last_name);

                        personalDetail[0].date_of_birth=decrypt(personalDetail[0].date_of_birth);

                        personalDetail[0].gender=decrypt(personalDetail[0].gender);                      

                        personalDetail[0].name_as_per_aadhar=decrypt(personalDetail[0].name_as_per_aadhar);*/

                    }

                    if(addressDetail!=null && (applicant?.is_ekyc_verified ||applicant?.ekyc_data!=null)){ //&& applicant?.selected_address_proof_ocr_data==null

                       

                        /*addressDetail[0].current_flat_no_building_name=decrypt(addressDetail[0].current_flat_no_building_name);

                        addressDetail[0].current_street_area_locality=decrypt(addressDetail[0].current_street_area_locality);

                        addressDetail[0].current_town=decrypt(addressDetail[0].current_town);

                        addressDetail[0].current_landmark=decrypt(addressDetail[0].current_landmark);

                        addressDetail[0].current_pincode=decrypt(addressDetail[0].current_pincode);

                        addressDetail[0].current_city=decrypt(addressDetail[0].current_city);

                        addressDetail[0].current_state=decrypt(addressDetail[0].current_state);*/

                        addressDetail[0]=eKycAddressdata(addressDetail[0]);

                       

                    }

 

                }

                                    //  if building name is more than 35 characters slice and send to avoid errors in frontend


                if(addressDetail?.[0]?.current_flat_no_building_name && addressDetail?.[0]?.current_flat_no_building_name?.length > 35){
                    addressDetail[0].current_flat_no_building_name = addressDetail?.[0]?.current_flat_no_building_name?.slice(0,35)
                }

                applicants.push({

                    applicant_details: applicant,

                    personal_details: personalDetail[0],

                    address_detail: addressDetail[0],

                    work_income_detail: workIncomeDetail[0],

                    banking_details: bankingDetails

                });

            }

            /*

               SFDC Lead Status API Calll

           */

 

       //     let lead_status_ApplicationStatus = "Lead";

            // if (leadData.sfdc_status === "Complete") {

 

            //     const sfdc_supportbox_token = await this.sfdc_supportbox_token()

            //     const access_token = sfdc_supportbox_token.data.access_token;

 

            //     const lead_status_response = await this.sfdc_lead_status({ "ApplicationId": leadData.sfdc_submit_pwa.Application_Id }, access_token)

 

            //     lead_status_ApplicationStatus = lead_status_response.data.ApplicationDetailList[0].ApplicationStatus

 

            // }

 

            // Construct the response

            const responseData = {

                lead: leadData,

                lt_charges: LTDetails,

                property_details: propertyDetails[0],

                reference_details: referenceDetails[0],

                applicants: applicants,

              //  Lead_status: lead_status_ApplicationStatus,

              Lead_status: leadData.status,

            };

 

            res.json(responseData);

        } catch (error) {

            console.error('Error fetching lead data:', error);

            res.status(500).json({ error: 'Internal server error' });

        }

    }

 

    // check lead status

 

    async updateLeadStatus(req, res, next) {

        try {

            const whereClause = {};

            console.log("================")

            console.log(req.params)

            const { id } = req.params;

            const user_details = await prisma.user.findUnique({

                where: {

                    id: Number(id)

 

                }

            });

 

            console.log(user_details)

 

            const employee_code = user_details.employee_code;

 

            // Check LO Employee ID in Source Mapping w.r.t BM

            const source_mapping = await prisma.SourceMapping.findMany({

                where: {

                    OR: [

                        { Source2: employee_code },

                        { Source3: employee_code },

                        { Source4: employee_code },

                        { Source5: employee_code },

                        { Source6: employee_code },

                        { Source7: employee_code },

                    ],

                },

                select: {

                    Source1: true,

                },

            });

 

            // Extract the Source1 values

 

            const source1_values = source_mapping.map(record => record.Source1);

         console.log(source1_values)

 

 

            // check if user if LO or not

            const lo_details = await prisma.user.findMany({

                where: {

                    employee_code: {

                        in: source1_values

                    }

 

                },

                select: {

                    id: true,

                },

            });

            // Extract the LO IDs values

            const lo_id = lo_details.map(record => record.id);

 

 

 

            // Only allow LO mapped to see there  leads

            whereClause.lo_id = {

                in: lo_id // Assuming lo_id is an array containing multiple values

            };

            let statusArray = ['Login Rejected', 'Login Approved', 'Credit Rejected', 'Credit Approved', 'Login from iTrust'];

            whereClause.status = {

                in: statusArray // Assuming lo_id is an array containing multiple values

            };

 

            whereClause.salesforce_application_id = {

                not: null // Assuming lo_id is an array containing multiple values

            };

 

            // Fetch the list of leads with their primary applicant data

            let leads = await prisma.Lead.findMany({

                where: whereClause,

                orderBy: {

                    created_at: 'desc'

                },

            });

 

 

            for (let i = 0; i < leads.length; i++) {

                console.log(Number(leads[i].id))

 

                const sfdc_supportbox_token = await this.sfdc_supportbox_token()

                const access_token = sfdc_supportbox_token.data.access_token;

 

                const lead_status_response = await this.sfdc_lead_status({ "ApplicationId": leads[i].salesforce_application_id }, access_token)

                let appStatus = lead_status_response.data.ApplicationDetailList[0].ApplicationStatus;


                console.log("APP_STATUS",appStatus)
 

                //bypass

 

                switch (appStatus) {

                    case "Cancelled":

                        appStatus = "Login Rejected";

                        break;

                    case "Cancelled - DE":

                        appStatus = "Login Rejected";

                        break;

                    case "Cibil Reject":

                        appStatus = "Login Rejected";

                        break;

                    case "Dedupe Rejected":

                        appStatus = "Login Rejected";

                        break;

                    case "Fully Disbursed (Active)":

                        appStatus = "Disbursed";

                        break;

                    case "In process":

                        appStatus = "Login from iTrust";

                        break;

                    case "Login Approved":

                        appStatus = "Login Approved";

                        break;

                    case "Login Reject":

                        appStatus = "Login Rejected";

                        break;

                    case "Matured":

                        appStatus = "Disbursed";

                        break;

                    case "NA":

                        appStatus = "Login from iTrust";

                        break;

                    case "New Login":

                        appStatus = "Login from iTrust";

                        break;

                    case "Partially Disbursed":

                        appStatus = "Disbursed";

                        break;

                    case "Pending":

                        appStatus = "Login from iTrust";

                        break;

                    case "Pending for Insurance":

                        appStatus = "Disbursed";

                        break;

                    case "Prepaid":

                        appStatus = "Disbursed";

                        break;

                    case "Prepaid - Topup":

                        appStatus = "Disbursed";

                        break;

                    case "Rejected by Call Center":

                        appStatus = "Login Rejected";

                        break;

                    case "Rejected by Credit":

                        appStatus = "Credit Rejected";

                        break;

                    case "Rejected By Customer":

                        appStatus = "Credit Rejected";

                        break;

                    case "Rejected By HS Unit":

                        appStatus = "Credit Rejected";

                        break;

                    case "Rejected by ISFC":

                        appStatus = "Credit Rejected";

                        break;

                    case "Rejected By Operation":

                        appStatus = "Credit Rejected";

                        break;

                    case "Rejected by Sales":

                        appStatus = "Credit Rejected";

                        break;

                    case "Rejected Post Disbursement":

                        appStatus = "Credit Rejected";

                        break;

                    case "Sanctioned":

                        appStatus = "Credit Approved";

                        break;

                    case "Sanctioned Expired":

                        appStatus = "Credit Rejected";

                        break;

                    case "Submit Application":

                        appStatus = "Login from iTrust";

                        break;

                    case "Term Reduction":

                        appStatus = "Disbursed";

                        break;

                    case "Top-up":

                        appStatus = "Disbursed";

                        break;

                    case "Rejected By RCU":

                        appStatus = "Credit Rejected";

                        break;

 

                    default:

                        appStatus = "New";

                     

                        break;

                }

 

 

                let _updated_lead = await prisma.Lead.update({

                    where: {

                        id: Number(leads[i].id)

                    },

                    data: {

                        status: appStatus

                    }

 

                })

                console.log(Number(leads[i].id))

            }

             leads = await prisma.Lead.findMany({

                where: whereClause,

                orderBy: {

                    created_at: 'desc'

                },

            });

 

 

            res.send(leads)

        } catch (error) {

            console.log(error)

        }

    }


    async updateSingleLeadStatus(req,res,next){

                try {


            const { id } = req.params;


            let statusArray = ['Login Rejected', 'Login Approved', 'Credit Rejected', 'Credit Approved', 'Login from iTrust'];

      

 

            // Fetch the list of leads with their primary applicant data

            let leads = await prisma.Lead.findFirst({

                where: {
                    id:Number(id),
                    sfdc_status:{
                        not:null
                    }
                }

            });

                const sfdc_supportbox_token = await this.sfdc_supportbox_token()

                const access_token = sfdc_supportbox_token.data.access_token;

 

                const lead_status_response = await this.sfdc_lead_status({ "ApplicationId": leads.salesforce_application_id }, access_token)

                let appStatus = lead_status_response.data.ApplicationDetailList[0].ApplicationStatus;

 
                console.log("APP_STATUS",appStatus)

                //bypass

 

                switch (appStatus) {

                    case "Cancelled":

                        appStatus = "Login Rejected";

                        break;

                    case "Cancelled - DE":

                        appStatus = "Login Rejected";

                        break;

                    case "Cibil Reject":

                        appStatus = "Login Rejected";

                        break;

                    case "Dedupe Rejected":

                        appStatus = "Login Rejected";

                        break;

                    case "Fully Disbursed (Active)":

                        appStatus = "Disbursed";

                        break;

                    case "In process":

                        appStatus = "Login from iTrust";

                        break;

                    case "Login Approved":

                        appStatus = "Login Approved";

                        break;

                    case "Login Reject":

                        appStatus = "Login Rejected";

                        break;

                    case "Matured":

                        appStatus = "Disbursed";

                        break;

                    case "NA":

                        appStatus = "Login from iTrust";

                        break;

                    case "New Login":

                        appStatus = "Login from iTrust";

                        break;

                    case "Partially Disbursed":

                        appStatus = "Disbursed";

                        break;

                    case "Pending":

                        appStatus = "Login from iTrust";

                        break;

                    case "Pending for Insurance":

                        appStatus = "Disbursed";

                        break;

                    case "Prepaid":

                        appStatus = "Disbursed";

                        break;

                    case "Prepaid - Topup":

                        appStatus = "Disbursed";

                        break;

                    case "Rejected by Call Center":

                        appStatus = "Login Rejected";

                        break;

                    case "Rejected by Credit":

                        appStatus = "Credit Rejected";

                        break;

                    case "Rejected By Customer":

                        appStatus = "Credit Rejected";

                        break;

                    case "Rejected By HS Unit":

                        appStatus = "Credit Rejected";

                        break;

                    case "Rejected by ISFC":

                        appStatus = "Credit Rejected";

                        break;

                    case "Rejected By Operation":

                        appStatus = "Credit Rejected";

                        break;

                    case "Rejected by Sales":

                        appStatus = "Credit Rejected";

                        break;

                    case "Rejected Post Disbursement":

                        appStatus = "Credit Rejected";

                        break;

                    case "Sanctioned":

                        appStatus = "Credit Approved";

                        break;

                    case "Sanctioned Expired":

                        appStatus = "Credit Rejected";

                        break;

                    case "Submit Application":

                        appStatus = "Login from iTrust";

                        break;

                    case "Term Reduction":

                        appStatus = "Disbursed";

                        break;

                    case "Top-up":

                        appStatus = "Disbursed";

                        break;

                    case "Rejected By RCU":

                        appStatus = "Credit Rejected";

                        break;

 

                    default:

                        appStatus = "New";

                     

                        break;

                }

 

 

                let _updated_lead = await prisma.Lead.update({

                    where: {

                        id: Number(id)

                    },

                    data: {

                        status: appStatus

                    }

                })

            

             leads = await prisma.Lead.findFirst({

                where: {
                    id:Number(id)
                },

            });

            res.send(leads)

        } catch (error) {

            console.log(error)

        }

    }

 

}

 

const RouterInstance = new MainRouter(model);

const Router = RouterInstance.getRouter();

module.exports = Router;

 

 
