const express       =   require('express')
const router        =   express.Router()
const axios         =   require('axios');
const useragent     =   require('useragent');


// Authentication
const bcrypt        =   require('bcryptjs');
const jwt           =   require('jsonwebtoken');
const JWT_SECRET    =   process.env.JWT_SECRET;
const CALLER_ID     =   '08047191111'//process.env.CALLER_ID;

// Auth Middleware
const { is_authenticated, is_super_admin, user_logger_middleware }  =   require('../middleware/auth');

// CRUD Router
const CRUDRouter = require('./CRUDRouter')

const {encrypt,decrypt} = require('./crypto_ext')
const imoniter = require('../service/imoniter')


// Prisma
// const { PrismaClient }  =   require('@prisma/client');
const enc               =   require('crypto-js');
// const prisma            =   new PrismaClient();
const {prisma,PrismaClient} = require('../prisma/prisma');


var nodemailer                              =   require ('nodemailer'); //Mailer




// Consts for SMS Credentials
const SMS_API_KEY           =   process.env.SMS_API_KEY;
const SMS_API_TOKEN         =   process.env.SMS_API_TOKEN;
const SMS_SID               =   process.env.SMS_SID;
const SMS_FROM              =   process.env.SMS_FROM;
const SMS_DltEntityId       =   process.env.SMS_DltEntityId;
const SMS_DltTemplateId     =   process.env.SMS_DltTemplateId;
const SMS_SmsType           =   process.env.SMS_SmsType;
const T_C                   =   process.env.T_C;
const GATEWAY_TOKEN_URL           =   process.env.GATEWAY_TOKEN_URL;
const GATEWAY_SMS_URL               =   process.env.GATEWAY_SMS_URL;
const USER_NAME                     = process.env.USER_NAME;
const PASSWORD                      = process.env.PASSWORD;


// Model Setup
const model = prisma.User

const available_months = ["January","February","March","April","May","June","July","August","September","October","November","December"];


const filterIncentives = () => {

    const today = new Date();

    const month = today.getMonth() + 1; // getMonth() returns 0-11, so add 1
    const year = today.getFullYear();

    let last12 = Number(month) - 12;

    let query_year = [];

    let queryObj = {};

    query_year.push(String(year));

    if(last12 < 0){
        query_year.push(String(year-1));

        let sub1 = [...available_months].slice(0,month);


        let sub2 = [...available_months].reverse().slice(0,(last12*-1));


        queryObj[String(year-1)] = sub2;
        queryObj[String(year)] = sub1;


        return queryObj
        
    }

   queryObj[String(year)] = available_months;

   return queryObj;



}


const sortSearch = (args) => {

    if(args?.length == 0)  return [];

    // additionally check duplicate months added to incentives;

    let copy_args = structuredClone(args);

    let store = {};


    args.forEach((arg,index)=>{

        let incentive_month = arg?.Incentive_month?.toLowerCase()?.slice(0,3)
        if(store[incentive_month] && store[incentive_month]?.[arg?.Year]){

            copy_args.splice(index,1)
        }

        if(!store[incentive_month]){
            store[incentive_month] = {};
        };

        store[incentive_month][arg.Year] = true;
    })
    


const sorted_data = copy_args.sort((a, b) => {
  const aMonthIndex = available_months.findIndex(
    (m) => m.toLowerCase() === a?.Incentive_month?.toLowerCase()
  );
  const bMonthIndex = available_months.findIndex(
    (m) => m.toLowerCase() === b?.Incentive_month?.toLowerCase()
  );
  return aMonthIndex - bMonthIndex;
});
    console.log("SORTED DATA",sorted_data)
    return sorted_data

}


class MainRouter extends CRUDRouter {
    constructor(model) {
        super(model);
    }

    setupRoutes() {
        // super.setupRoutes();

        // Additional Routes
        // Register
        this.router.post('/register', this.register.bind(this));

        // Login & Logout
        this.router.post('/login', this.login.bind(this));
        this.router.post('/user/logout', is_authenticated, this.logout.bind(this));

        // Check if user exists
        this.router.get('/r/check-if-user-exists/:username', this.check_if_user_exists.bind(this));
        this.router.post('/check_if_face_authencticate/', this.check_if_face_authencticate.bind(this));

        this.router.get('/user-otp',  this.generateUserOtp.bind(this));

        // SMS Login 
        this.router.post('/login-sms-otp-request/:username', user_logger_middleware, this.login_sms_otp_request.bind(this)); // Request OTP
        this.router.post('/login-sms-otp-verify/:username', user_logger_middleware, this.login_sms_otp_verify.bind(this)); // Verify OTP and Login
        this.router.post('/text-on-call-otp/:username', this.text_on_call_otp.bind(this)); // Request OTP

        this.router.post('/reset-password-otp-request', user_logger_middleware, this.reset_otp.bind(this));
        this.router.post('/reset-password-otp-verify', user_logger_middleware, this.reset_otp_verify.bind(this));
        this.router.post('/set-password', user_logger_middleware, this.set_password.bind(this));
        // check LO login
        this.router.post('/lo_user', this.lo_user.bind(this));

        // new cr change for sms

        this.router.post('/send-sms-global/:type/:id', this.sendGlobalSMS.bind(this));

        this.router.post('/get-incentives',this.getIncentiveData.bind(this));

		this.router.get('/get-lo-image/:username',this.fetchLoImage.bind(this));

        this.router.post('/face-login/:username',this.verifyFaceLogin.bind(this));


    }


//     async sendGlobalSMS(req,res,next) {

//         const{type,id} = req?.params;


//         const axiosInstance = axios.create();

//         try {

//         if(!type || !id) throw new Error("NO TYPE OR ID DEFINED");

        
//         const random_type = await prisma.thirdPartyApiCollection.findMany({
//             where: {
//                 type: 'SMS',
//                 // status: true,
//                 random: true,
//             },
//             select: {
//                 type_id: true
//             }
//           });

//           let selectedTypeId;

//           if (random_type?.length > 0) {
//             // additional logic to ensure it changes type every time;

//             const latest_request_type = await prisma.SMSAPIRequestLog.findFirst({
//                 orderBy: {
//                   id: 'desc', // or use 'id' if that's the preferred field
//                 },
//               });

//               let last_type;


             
//             const randomIndex = Math.floor(Math.random() * random_type.length);
//             selectedTypeId = random_type[randomIndex].type_id;

//             if(latest_request_type && (latest_request_type?.dump?.["type"] || latest_request_type?.dump?.["type"] == 0)) {
//                 last_type = latest_request_type?.dump?.["type"] || 0

//                 console.log("AST TIME ",last_type)


//                 while (last_type === selectedTypeId) {

//                     console.log("YES IT MATCHES")
//                     selectedTypeId = Math.floor(Math.random() * random_type.length)
//                   }
               
//               }

//               console.log(" I AM SELECTED ON",selectedTypeId)
//         }

//         else {

//                 const dbType = await prisma.thirdPartyApiCollection.findFirst({
//             where: {
//                 type: 'SMS',
//                 status: true,
//                 random: false,
//             },
//             select: {
//                 type_id: true
//             }
//           });
//             if (dbType && dbType?.type_id || dbType?.type_id == 0) {
//               selectedTypeId = dbType.type_id;
 
//               console.log("CALLED",dbType)
 
//             }


//         }


//             const lead = await prisma.lead.findFirst({
//                 where:{
//                     id:Number(id)
//                 }
//             });


//             if(!lead) throw new Error("NO LEAD DATA FOUND")

//             // fetch the LO & BM DETAILS

//             const lo_id = lead?.lo_id;

//             if(!lo_id) throw new Error("NO LO DATA FOUND");


//             const lo_user = await prisma.user.findFirst({
//                 where:{
//                     id:Number(lo_id)
//                 }
//             });


//             const bm_user = await prisma.sourceMapping.findFirst({
//                 where:{
//                     Source1:lo_user?.employee_code
//                 }
//             })

//             const mapped_bm = await prisma.user.findFirst({
//                 where:{
//                     employee_code:bm_user?.Source2
//                 }
//             })
//             // construct body based on type of message

//             const submitSMS = `Dear User,${lo_user?.first_name} LO has submitted a case to you with lead id ${id} for verification.India Shelter Home Loan`

//             const BM_remark_SMS = `Dear User,Your BM has raised some remarks on Lead Id:- ${id}.Please review and take necessary action. India Shelter Home Loan`

//             const serviceQuerySMS = `Dear User, Query has been raised to add a new applicant needs to be added to the AP ID - ${lead?.salesforce_application_id}. Please review and update accordingly. India Shelter Home Loan`


//             // formatting date

//             const date = new Date();
//     const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    
//     const day = date.getDate().toString().padStart(2, "0"); // Ensure two digits
//     const month = months[date.getMonth()];
//     const year = date.getFullYear();

//     let formatted_date =  `${day}-${month}-${year}`;


//             let body;

//             let mobile_number;

//             let email_body = `Dear User, 

// A new case has been submitted for your review in iTrust. Please find the details below : 


// Lead ID : ${id}

// Submitted by : ${lo_user?.first_name || "Loan Officer"}  

// Submission date : ${formatted_date} 

// Please login in iTrust to review and take the necessary action at the earliest . 


// Warm regards,
// India Shelter Home Loan `

//             let email = mapped_bm?.email


//                 // set up email  ** only trigger if email available for lead submit case **

//                             const transporter = nodemailer.createTransport({
//                                 port: Number(process.env.EMAIL_port),              
//                                 host: String(process.env.EMAIL_host),
//                                 auth: {
//                                         user: String(process.env.EMAIL_user),
//                                         pass: String(process.env.EMAIL_pass),
//                                     },
//                                 secure: Boolean(process.env.EMAIL_secure),  
//                                 service: String(process.env.EMAIL_service)
//                             });
                   
//                             const mailData = {
//                                 from: String(process.env.EMAIL_sender_address),       // sender address
//                                 to: email,                                  // list of receivers
//                                 subject: String(process.env.EMAIL_subject),
//                                 html: email_body
//                             };
                   
//                             // transporter.sendMail(mailData, function (err, info) {
//                             //     if(err)
//                             //         throw new Error(err)
//                             //     else
//                             //         res(OTP);
//                             // });

//                 switch(type){
//                     case('lead_submit'):

//                     if(process.env.BM_SUBMIT_SMS === 'false') {
//                         return res.status(500).json({
//                             message:"BM SMS CONCENT IS TURNED OFF"
//                         });

                  
//                     }
//                     body = submitSMS
//                     mobile_number = mapped_bm?.username


//                     // trigger email if available

//                     if(email?.length) {
//                          transporter.sendMail(mailData, function (err, info) {
//                                 if(err)
//                                     console.log("ERRORS SENDING EMAIL",err)
//                                 else
//                                    console.log("EMAIL SENT SUCCESSFULLY")
//                             });
//                     }
                    
//                     break;

//                     case('bm_remarks'):

//                     if(process.env.BM_REMARKS_SMS === 'false') {
//                         return res.status(500).json({
//                             message:"LO SMS CONCENT IS TURNED OFF"
//                         });

                    
//                     }
//                     body = BM_remark_SMS
//                     mobile_number = lo_user?.mobile_number

//                     break;

//                     case('service_query'):

                    
//                     if(process.env.SERVICE_QUERY_SMS === 'false') {
//                         return res.status(500).json({
//                             message:"SERVICE QUERY LO SMS CONCENT IS TURNED OFF"
//                         });

                    
//                     }

//                     body = serviceQuerySMS
//                     mobile_number = lo_user?.mobile_number

//                     break;

//                 }


              
//             var dataString  =   `From=${SMS_FROM}&To=${mobile_number}&Body=${body}&DltEntityId=${SMS_DltEntityId}&DltTemplateId=${SMS_DltTemplateId}&SmsType=${SMS_SmsType}`;

//             let api2 = `${process.env.SMS_API_KALEYRA}?api_key=${process.env.SMS_KEY_KALEYRA}&&method=sms&message=${body}&to=${mobile_number}&sender=ISFCHL`

//             const urls = [`https://${SMS_API_KEY}:${SMS_API_TOKEN}@api.exotel.com/v1/Accounts/${SMS_SID}/Sms/send?${dataString}`,api2]

//             let smsResponse;


//             console.log("body print",body)

//             // SMS Request interceptor
//             axiosInstance.interceptors.request.use(async (config) => {
//                 try{
//                     const data = {
//                         timestamp       : new Date(),
//                         endpoint        : config.url,
//                         method          : config.method,
                       
//                         dump            : {
//                             "body":body
//                           },
//                     }
//                     const APILog = await prisma.SMSAPIRequestLog.create({
//                         data: data
//                     })
//                     config.log = APILog;
//                     return await config;
//                 }catch(error){
//                     console.log('Error occured in logging outgoing request to SMS OTP: ', error);
//                     return Promise.reject(error);
//                 }
//             });
            
//             // SMS Response interceptor
//             axiosInstance.interceptors.response.use(async (response) => {
//                 try{
               
//                     const data = {
//                         timestamp               :   new Date(),
//                         endpoint                :   response.config.url,
//                         method                  :   response.config.method,
                       
//                         dump            :   response.data,
//                         requestLogId    :   Number(response.config.log.id)
//                     }
//                     await prisma.SMSAPIResponseLog.create({
//                         data: data
//                     });
            
//                     return await response;
//                 }catch(error){
//                     console.log('Error occured in logging incoming response from SMS OTP: ', error);
//                     return Promise.reject(error);
//                 }
//             })

//             //-----------------------

//             if(selectedTypeId == 0) {
//                 smsResponse =  await axiosInstance.post(`${urls[selectedTypeId]}`, {});
//             }

//             else {
//                 smsResponse =  await axiosInstance.get(`${urls[selectedTypeId]}`);

//             }

//             console.log(`sms response = ${smsResponse.data}`)

//             res.json({
//                 message:'success',
//                 // response:smsResponse
//             })
        

//         }

//         catch(err) {
//             next(err)
//         }

//     }

    // check if user exixts
    
    async sendGlobalSMS(req,res,next) {
        const{type,id} = req?.params;

        try{

            if(!type || !id) throw new Error("NO TYPE OR ID DEFINED");

            const callSMS = await this.globalSMSFunction(type,id);

            res.json({
                message:"Successful"
            })

        }

        catch(err) {

            if(err && err?.message && err?.error_type) {

                switch(err?.error_type){
                    case("1"):
                    res.status(500).json({
                        message:"BM SMS CONCENT IS TURNED OFF"
                    })
                    break;

                    case("2"):
                    res.status(500).json({
                        message:"LO SMS CONCENT IS TURNED OFF"
                    })
                    break;

                    case("3"):
                    res.status(500).json({
                        message:"SERVICE QUERY LO SMS CONCENT IS TURNED OFF"
                    })
                    break;
                }
            }
        }


    }


    async check_if_user_exists(req, res, next) {
        const { username }  =   req.params
        console.log(username)
        try{

            const user = await this.model.findUnique({
                where: {
                    username: String(username)
                }
            });

            
            if (user) 
                res.status(201).json({ message: "User exists", status:true});
            else;
                res.status(400).json({ error: "User does not exists", status:false });
        }
        catch(error){
            next(error);
        }   
    }

    // is face Authenticated API
    async check_if_face_authencticate(req, res, next) {
        let { reference_image_base64, live_image_base64_list }  =   req.body;

        // console.log(reference_image_base64, live_image_base64_list);

const crypto = require("crypto");

const algorithm = "aes-256-cbc";

const key = Buffer.from(
  process.env.HEX_KEY_FACE_LOGIN,
  "hex"
);

const iv = Buffer.alloc(16, 0);

const decryptTemp = (hexText) => {
  const decipher = crypto.createDecipheriv(algorithm, key, iv);
  let decrypted = decipher.update(hexText, "hex", "utf8");
  decrypted += decipher.final("utf8");
  return decrypted;
};


live_image_base64_list = live_image_base64_list.map((hex) =>
decryptTemp(hex)
);

reference_image_base64 = 'data:image/jpeg;base64,' + decrypt(reference_image_base64);

        try{
            if(!reference_image_base64 || !live_image_base64_list || live_image_base64_list.length == 0) {
                res.status(400).json({ error: "Invalid Data", status:false });
            }
            console.log("APi Link for call faceliveness:",process.env.FACE_DETECTION_URL)
            // console.log("process.env.FACE_DETECTION_URL",process.env.FACE_DETECTION_URL);


            const resp = await axios.post(
                        `${process.env.FACE_DETECTION_URL}`,
                            {
                                //  reference_image_base64: 'data:image/jpeg;base64,' + loimage,
                                 reference_image_base64: reference_image_base64,
                                 live_image_base64_list: live_image_base64_list,
                            },   
                );
                console.log("FACE AUTH RESPONSE:",resp.data);
                res.status(201).json({ data:resp.data , status:true});

        }
        catch(error){
            console.log("ERROR FACE AUTH",error);
            next(error);
        }   
    }

    // Generate OTP
    async generateUserOtpOld(req, res, next) {
        let { CallFrom }  =   req.query
        
        try{
            if(!CallFrom) throw new Error("Empty call with no query")
            
        if(CallFrom?.length == 11 && CallFrom?.[0] == '0') {

            CallFrom = CallFrom?.substring(1,11);
        }

            const user = await this.model.findUnique({
                where: {
                    username: String(CallFrom)
                }
            });

            let table = 'user';

            if (!user){
                // return res.status(400).json({ error: "User not found" });

                // check for applicant - if the request if for adding an applicant

                const applicant_table = await prisma.applicantDetail.findFirst({
                    where:{
                        mobile_number:CallFrom
                    }
                });

                if(!applicant_table) throw new Error("Data not found for this number");

                table = 'applicantDetail';

            }

            // Generate OTP
            let otp = Math.floor(10000 + Math.random() * 90000);
            console.log(otp)

            // Update the OTP send date, OTP
            const otp_send_on  =   new Date()
            otp          =   parseInt(otp);


            let clause = {};

            let newData = {}

            // conditions based on type of request

            switch(table){
                case('user'):
                clause.para = 'username'

                newData = {otp_send_on : otp_send_on ,
                    otp         : otp     ,
                    updated_at   : new Date(),
                    password_fail_count : 0
                }

                    case('applicantDetail'):

                    clause.para = 'mobile_number'

                    newData = {otp_send_on : otp_send_on ,
                        otp         : otp     }
            }

            // // Push update to db
            const otpUpdate = await prisma[table].update({
                where   :   {
                    [clause.para]   :   String(CallFrom),
                },
                data:newData
            });


            console.log("UPDATED>>",otpUpdate);


            console.log("UPDATED>>",table)

            
            const modifiedOtp = otp?.toString()?.split('')?.join('.')

            const text = `Your OTP is ${modifiedOtp}. Please do not share this with anyone.`

            // Send Response
            return res.status(200).header('Content-Type', 'text/plain').send(text);

        } catch (error) {
            next(error)
        }
    }


    // Generate OTP

    async generateUserOtp(req, res, next) {

        let { CallFrom }  =   req.query

        console.log(CallFrom);

        try{

	if(!CallFrom) throw new Error("Empty call with no query")

        if(CallFrom?.length == 11 && CallFrom?.[0] == '0') {

            CallFrom = CallFrom?.substring(1,11);

        }
 
            const user = await this.model.findUnique({

                where: {

                    username: String(CallFrom)

                }

            });
 
            let table = 'user';

            let applicant_table;

            if (!user){
                // return res.status(400).json({ error: "User not found" });

                // check for applicant - if the request if for adding an applicant

                 applicant_table = await prisma.applicantDetail.findFirst({
                    where:{
                        mobile_number:CallFrom
                    },
                    orderBy: {
                        id: 'desc' // or 'asc' depending on how you want to order it
                    }
                });

                if(!applicant_table) throw new Error("Data not found for this number");

                table = 'applicantDetail';

            }
            // Generate OTP

            let otp = Math.floor(10000 + Math.random() * 90000);

            console.log(otp)
 
            // Update the OTP send date, OTP

            const otp_send_on  =   new Date()

            otp          =   parseInt(otp)
 
            let clause = {};

            let newData = {}

            // conditions based on type of request

            switch(table){
                case('user'):
                
                clause = {username:String(CallFrom)}

                newData = {otp_send_on : otp_send_on ,
                    otp         : otp     ,
                    updated_at   : new Date(),
                    password_fail_count : 0
                }

                break;

                    case('applicantDetail'):

                    clause = {id:Number(applicant_table?.id)}

                    newData = {otp_send_on : otp_send_on ,
                        otp         : otp     }
            }

            // // Push update to db
            const otpUpdate = await prisma[table].update({
                where   :clause,
                data:newData
            });


            console.log("UPDATED>>",otpUpdate);


            console.log("UPDATED>>",table)

		const modifiedOtp = otp?.toString()?.split('')?.join(' ')

            const text = `Your OTP is ${modifiedOtp }. Please do not share this with anyone.`
 
            // Send Response

            //return res.status(200).json({ data: text});

		return res.status(200).header('Content-Type', 'text/plain').send(text);
 
        } catch (error) {

            next(error)

        }

    }

 

    // Register
    async register(req, res, next) {
        const { username, password }    = req.body;
        const hashed_password            = await bcrypt.hash(password, 10);
        
        try {
            const newUser = await this.model.create({
                data: {
                    username,
                    password: hashed_password
                }
            });
            res.status(201).json(newUser);
        } catch (error) {
            next(error);
            // res.status(400).json({ error: "Username already exists" });
        }
    }

    // Login
    async login(req, res, next) {
        try{
            const { username, password } = req.body;
        
            const user = await this.model.findUnique({
                where: {
                    username
                }
            });

            // Verify user
            if (!user) 
                return res.status(400).json({ error: "User not found" });

            // Verify password
            const validPassword = await bcrypt.compare(password, user.password);
            if (!validPassword) 
                return res.status(400).json({ error: "Invalid password" });

            const clientIp = req.headers['x-forwarded-for'] ? req.headers['x-forwarded-for'].split(',')[0] : req.connection.remoteAddress;
            let ipv4ClientIp = clientIp === '::1' ? '127.0.0.1' : clientIp;  // Replace ::1 with 127.0.0.1

            if(ipv4ClientIp?.startsWith('::ffff:')){
                ipv4ClientIp = ipv4ClientIp?.substring(7)
            }
            
            console.log('Client IP:', ipv4ClientIp);

            // Log IP to verify it's being captured
            console.log('Client IP:', clientIp);

            let token = jwt.sign({ id: user.id, username: user.username,ip:ipv4ClientIp }, JWT_SECRET, { expiresIn: '1h' });


             token = encrypt(token)

            // commented for testing purpose  ** need to revise

            // const encrypted_token = token


            // encrypt the token to keep it safe
            res.json({ token });

        }catch(error){
            next(error);
        }
    }

    // SMS Login
    async login_sms_otp_request(req, res, next) {

        console.log("CRTTE")
        try {
            const { username }  =   req.params
            const { password }  =   req.body;

            req.username = username;

            // Check password and username valid combo
            if(password == null || password == '') throw new Error('Password is required.')

            // Search for the user record
            let _object =   await this.model.findUnique({
                where   :   {
                    username    :   String(username),
                    is_active   :   true,
                }
            })
            if (!_object || _object.length === 0) throw Error('No User found.');

            // Check is this user is not locked
            if (_object.is_lock) {
                // Logout the session
                await prisma.Session.updateMany({
                    where: {
                        user_id         :   _object.id,
                        logged_out_at   :   null,  // Only update sessions that haven't been logged out
                    },
                    data: {
                        logged_out_at   :   new Date(),
                        logout_via      :   'Account locked due to incorrect password attempts.'
                    }
                });
                throw Error('User is locked. Please reset your password to unlock your account.');
            }
            
            // if password_set_on is greater than 90 days then show error
            switch(_object.role){
                case ("Loan Officer"):    // remember to uncomment
                    // if (_object.password_set_on < this.addDays(new Date(),process.env.RESET_PASSWORD_DAYS_LO*-1)) throw Error(`Password is older than ${String(process.env.RESET_PASSWORD_DAYS_LO)} days. Please reset your password.`);
                    break;
                case ("Admin"):
                    // if (_object.password_set_on < this.addDays(new Date(),process.env.RESET_PASSWORD_DAYS_ADMIN*-1)) throw Error(`Password is older than ${String(process.env.RESET_PASSWORD_DAYS_ADMIN)} days. Please reset your password.`);
                    break;
                case ("Super Admin"):
                    if (_object.password_set_on < this.addDays(new Date(),process.env.RESET_PASSWORD_DAYS_SUPER_ADMIN*-1)) throw Error(`Password is older than ${String(process.env.RESET_PASSWORD_DAYS_SUPER_ADMIN)} days. Please reset your password.`);
                    break;
            }
            
            // Compare the submitted password with the stored hash
            const is_match = await bcrypt.compare(password, _object.password);
            if (!is_match) {
                // Increament the failed login count
                _object.password_fail_count += 1;

                // If fail count increases to 3 then lock the user
                if (_object.password_fail_count >= process.env.PASSWORD_FAIL_COUNT){
                    _object.is_lock         = true;
                    _object.lock_message    = `User is locked due to ${_object.password_fail_count} failed login attempts. Please reset your password to unlock your account.`
                }

                // Push the update to the DB
                _object = await this.model.update({
                    where   :   {
                        username    :   String(username),
                        is_active   :   true
                    },
                    data: {
                        password_fail_count : _object.password_fail_count,
                        is_lock             : _object.is_lock,
                        lock_message        : _object.lock_message,
                        updated_at          : new Date()
                    }
                })
                
                // send error 500
                return res.status(500).json({
                    message: 'Invalid password.',
                    fail_count: _object.password_fail_count,
                })

            }
            

            if (!_object.is_active) throw Error('User is Inactive.');
            
            const mobile_number  =   _object.username
            var otp;

            // if OTP send on 

            console.log("CUREENT",new Date().getTimezoneOffset())


            const addedTime = this.addSeconds(_object.otp_send_on, 30);

            const currentTime = new Date();


            // Round both times to the nearest second
const addedTimeInSeconds = Math.floor(addedTime.getTime() / 1000);
const currentTimeInSeconds = Math.floor(currentTime.getTime() / 1000);

            if (_object.otp_send_on == null || addedTimeInSeconds <= currentTimeInSeconds){
                // Send OTP service
                otp     = await this.sendLoginSMSOTP(mobile_number)
                
                _object = await this.model.update({
                    where   :   {
                        username   :   String(username),
                    },
                    data: {
                        sms_login_log   : {
                            "sms_request": {"sms_log_data":otp["sms_log"], "response_data": otp['response'].data, "response_headers": otp['response'].headers, "response_status": otp['response'].status, "response_date": new Date(), "user_agent": req.headers['user-agent'], "ip": req.ip},
                        },
                        updated_at      : new Date()    
                    }
                })

                otp = otp["otp"]
            }else{
                throw new Error(`Wait for 30 Seconds before requesting new OTP.`)
            }

            // Update the OTP send date, OTP
            _object.otp_send_on  =   new Date()
            _object.otp          =   parseInt(otp)

            // Push update to db
            _object = await this.model.update({
                where   :   {
                    username   :   String(username),
                    is_active  :   true
                },
                data: {
                    otp_send_on : _object.otp_send_on ,
                    otp         : _object.otp     ,
                    updated_at   : new Date()    ,
                    password_fail_count : 0
                }
            })


            // Send Response
            return res.json({
                message: 'OTP sent successfully'
            })

        } catch (error) {
            next(error)

            console.log("ERR",error)
        }
    }


    // face detction login

async verifyFaceLogin(req,res,next){

    try{

      const{username} = req.params;
      

      let _object = await this.model.findUnique({
                where: {
                    username : String(username),
                    is_active  :   true
                }

            })


    if(!_object) throw new Error("No User Found!");


                    const agent = useragent.parse(req.headers['user-agent']);

                // Extract the desired information
                const browserInfo = `${String(agent.family)} ${String(agent.toVersion())} ${String(agent.os)} ${String(agent.device)}`
                
                const clientIp = req.headers['x-forwarded-for'] ? req.headers['x-forwarded-for'].split(',')[0] : req.connection.remoteAddress;
const ipv4ClientIp = clientIp === '::1' ? '127.0.0.1' : clientIp;  // Replace ::1 with 127.0.0.1

console.log('Client IP:', ipv4ClientIp);


                // Create and assign token
                // Create a new session
                const token = jwt.sign({ id: _object.id, username: _object.username,ip: ipv4ClientIp }, JWT_SECRET, { expiresIn: '8h' });
               
                
                
                const new_session = await prisma.Session.create({
                    data: {
                        user_id             : _object.id,

                        employee_code       : _object.employee_code,
                        login_via           : req.body.login_via,
                        device_details      : browserInfo, // Store as a string or adjust your schema to store as separate fields
                        
                        geo_lat             : req.body.geo_lat,
                        geo_long            : req.body.geo_long,

                        sms_logs            : _object.sms_login_log,
                        token               : token,  // Optional: if you want to store the token in the session.
                    }
                });
                const old_session = await prisma.Session.findMany({
                    where: {
                        user_id         :   _object.id,
                        logged_out_at   :   null,  // Only update sessions that haven't been logged out
                        
                        // exempt currently created session
                        NOT : {
                            id : new_session.id
                        }
                    },
                })
                let old_session_message = "";
                if(old_session!==null && old_session.length>0){
                    old_session_message =   'Old sessions'
                }else{
                    old_session_message =   'No old sessions'
                }



        const encrypted_token = encrypt(token)

             // create a shallow copy and sanitize sensitive fields
                                let userSanitized = { ..._object };
                                userSanitized.otp = null;
                                userSanitized.password = null;
                                if (userSanitized.sms_login_log && userSanitized.sms_login_log.sms_request) {
                                    userSanitized.sms_login_log = {
                                        ...userSanitized.sms_login_log,
                                        sms_request: {
                                            ...userSanitized.sms_login_log.sms_request,
                                            response_data: null
                                        }
                                    };
                                }


                res.json({
                    message     :   'Successfully Logged In.',
                    token       :   encrypted_token,
                    session     :   new_session,
                    // old_session :   old_session,
                    old_session_message : old_session_message,
                    user : userSanitized,
                })
      

    }

    catch(err){

       next(err); 

    }

    }

    async login_sms_otp_verify(req, res, next) {
        try{
            const { username }  =   req.params
            const otp           =   req.body.otp;
            req.username = username;

            let _object = await this.model.findUnique({
                where: {
                    username : String(username),
                    is_active  :   true
                }
            });
            const mobile_number =   _object.username

            // Locked user needs to reset their account
            if (_object.is_lock) {
                // Logout the session
                await prisma.Session.updateMany({
                    where: {
                        user_id         :   _object.id,
                        logged_out_at   :   null,  // Only update sessions that haven't been logged out
                    },
                    data: {
                        logged_out_at   :   new Date(),
                        logout_via      :   'Account locked due to incorrect password attempts.'
                    }
                });
                
                throw Error(String(_object.lock_message))
            };


            // Verify user
            if (!_object) 
                return res.status(400).json({ error: "User not found" });

            // If no extra params are passed then set the data to JsonNull
            if (_object.extra_params == '' || _object.extra_params==null)
                // _object.extra_params = PrismaClient.JsonNull

            // Check if OTP unlock time has passed by
            if (_object.otp_fail_release >= new Date())
                throw new Error('Multiple attempts to verify OTP failed, try again tomorrow.')

            // Check OTP is valid
            if(req.body.otp == _object.otp){

                console.log("VERIFIED")
                _object.is_mobile_verified = true

                // Update Boolean OTP verified
                _object = await this.model.update({
                    where   : {
                        username    :   String(username),
                        is_active   :   true
                    },
                    data: {
                        otp_fail_release    : _object.otp_fail_release ,
                        otp_fail_count      : 0,
                        is_mobile_verified  : true,
                        updated_at          : new Date()    
                    }
                })

                // Fetch SMSAPIRequestLog where json dump contains otp and mobile number
                // const sms_api_request_log = await prisma.SMSAPIRequestLog.findMany({
                //     where: {
                //         json_dump: {
                //             contains: `${otp}`,
                //             mode: "insensitive"
                //         },
                //         mobile_number: mobile_number
                //     },
                //     orderBy: {
                //         created_at: 'desc'
                //     },
                // });

                // Get the user agent from the request headers
                const agent = useragent.parse(req.headers['user-agent']);

                // Extract the desired information
                const browserInfo = `${String(agent.family)} ${String(agent.toVersion())} ${String(agent.os)} ${String(agent.device)}`
                
                const clientIp = req.headers['x-forwarded-for'] ? req.headers['x-forwarded-for'].split(',')[0] : req.connection.remoteAddress;
const ipv4ClientIp = clientIp === '::1' ? '127.0.0.1' : clientIp;  // Replace ::1 with 127.0.0.1

console.log('Client IP:', ipv4ClientIp);


                // Create and assign token
                // Create a new session
                const token = jwt.sign({ id: _object.id, username: _object.username,ip: ipv4ClientIp }, JWT_SECRET, { expiresIn: '8h' });
               
                
                // Invalidate all other active sessions for this user
                // await prisma.Session.updateMany({
                //     where: {
                //         user_id: _object.id,
                //         logged_out_at: null, // Select only active sessions
                //         NOT: { token: token } // Exclude the current session token
                //     },
                //     data: {
                //         logged_out_at: new Date(), // Set the logged_out_at to now
                //         logout_via: 'Logged in from another device'
                //     }
                // });
                
                const new_session = await prisma.Session.create({
                    data: {
                        user_id             : _object.id,

                        employee_code       : _object.employee_code,
                        login_via           : req.body.login_via,
                        device_details      : browserInfo, // Store as a string or adjust your schema to store as separate fields
                        
                        geo_lat             : req.body.geo_lat,
                        geo_long            : req.body.geo_long,

                        sms_logs            : _object.sms_login_log,
                        token               : token,  // Optional: if you want to store the token in the session.
                    }
                });
                const old_session = await prisma.Session.findMany({
                    where: {
                        user_id         :   _object.id,
                        logged_out_at   :   null,  // Only update sessions that haven't been logged out
                        
                        // exempt currently created session
                        NOT : {
                            id : new_session.id
                        }
                    },
                })
                let old_session_message = "";
                if(old_session!==null && old_session.length>0){
                    old_session_message =   'Old sessions'
                }else{
                    old_session_message =   'No old sessions'
                }


                // encrypt the token safely

           // commented for testing purpose  ** need to revise

        //    const encrypted_token = token

        const encrypted_token = encrypt(token)

             // create a shallow copy and sanitize sensitive fields
                                let userSanitized = { ..._object };
                                userSanitized.otp = null;
                                userSanitized.password = null;
                                if (userSanitized.sms_login_log && userSanitized.sms_login_log.sms_request) {
                                    userSanitized.sms_login_log = {
                                        ...userSanitized.sms_login_log,
                                        sms_request: {
                                            ...userSanitized.sms_login_log.sms_request,
                                            response_data: null
                                        }
                                    };
                                }


                res.json({
                    message     :   'Successfully Logged In.',
                    token       :   encrypted_token,
                    session     :   new_session,
                    // old_session :   old_session,
                    old_session_message : old_session_message,
                    user : userSanitized,
                })

            }else{ 
                // Increase OTP fail count
                _object.otp_fail_count += 1

                // If OTP failed for third time
                // Set fail release to Today + 24 Hours
                // Reset the fail count
                // Push it into the DB
                // Throw an Error Message
                if(_object.otp_fail_count>3){

                    _object.otp_fail_release    =   this.addMinutes(new Date(),30)
                    _object.otp_fail_count      =   0

                    // Update Fail Count
                    _object = await this.model.update({
                        where   : {
                            username : String(username)           
                        },
                        data: {
                            otp_fail_release : _object.otp_fail_release ,
                            otp_fail_count   : _object.otp_fail_count   
                        }
                    })
                    res.status(500).json({
                        message         :   'You have entered invalid OTP 3 times. You can try after 30 minutes.',
                        fail_count      : _object.otp_fail_count,
                    })

                }else{
                    // Update Fail Count in DB
                    // Throw Error
                    _object = await this.model.update({
                        where   : {
                            username  :   String(username)                
                        },
                        data: _object
                    })
                    res.status(500).json({
                        message         :   'Invalid OTP.',
                        fail_count      : _object.otp_fail_count,
                        user: _object,
                    })
                }
            }

        }catch(error){
            //next(error);

              if (error instanceof AggregateError) {
    const errorsList = error.errors.map((e, i) => {
      console.error(`? Sub-error ${i + 1}:`, e);
      return {
        line: i + 1,
        message: e.message,
        name: e.name,
        stack: e.stack,
      };
    });

    return res.status(500).json({
      message: "Multiple errors occurred",
      errors: errorsList,
    });
  }

  console.error("[Unhandled Error]", error);
  return res.status(500).json({
    message: error.message ?? String(error),
    stack: error.stack ?? null,
    name: error.name ?? null,
  });
        }
    }

    // Text on Call OTP
    async text_on_call_otp(req, res, next) {
        try {
            let { username } = req.params;

            console.log("USERNAME FOUND",username)

            const {type,id} = req.body;

            let _object;


            switch(type) {
                case('add_applicant'):

                if(!id) throw new Error("APPLICANT ID NOT FOUND")

                _object = await prisma.applicantDetail.findUnique({
                  where:{
                    id:Number(id)
                  }
                })

                break;


                case('LO_SMS'):

                if(!username) throw new Error("LO NOT FOUND")

                _object = await prisma.User.findUnique({
                  where:{
                    id:Number(username)
                  }
                });

                username = _object?.username;

                break;
    
                default:
                    _object = await this.model.findUnique({
                        where: {
                            username: String(username),
                            is_active: true,
                        }
                    });
                    break;

            }
            if (!_object || _object.length === 0) throw Error('No User found.');
    
            // Replace with your Exotel API URL
            const apiUrl = 'https://api.exotel.com/v1/Accounts/indiashelter1/Calls/connect.json';
    
            // Base64 encoded Authorization header (replace with your credentials)
            const authHeader = 'Basic MjAyZTI0Y2QwNmEyYWRiOGJmZmM3YjljYTY0YTYwNzY2MjczZjQxZTVkY2JjNzI5OjVmNzk3MGE4OWQxODQyYWI2Njk2MmFhNWE0ODE0MWNiNzliMDUwMzE3NTNhMmZjNg==';
    
            // Data to be sent
            const data = new URLSearchParams();
            data.append('From', username); // username
            data.append('CallerId', CALLER_ID); 
            data.append('Url', 'http://my.exotel.com/indiashelter1/exoml/start_voice/916043'); // Replace with your 'Url'
    
            // Headers
            const headers = {
                'Authorization': authHeader,
                'Accept': 'application/json',
                'Content-Type': 'application/x-www-form-urlencoded'
            };


            // adding logging interseptor here for ** text on call OTP

            const axiosInstance = axios.create();

            let log_id;


             axiosInstance.interceptors.request.use(async(config) => {
                        try{

                            const payloadDump =
                            config.data instanceof URLSearchParams
                                ? config.data.toString()
                                : JSON.stringify(config.data);


                            const data = {
                                timestamp       : new Date(),
                                endpoint        : `${config.url}-TEXT-ON-CALL`,
                                method          : config.method,
                                dump            : payloadDump
                            }
                            const APILog = await prisma.SMSAPIRequestLog.create({
                                data: data
                            })
                             imoniter.insertdataimoniter('SMSAPIRequestLog', APILog)
                            config.log = APILog;
                            log_id = APILog.id
                            return await config;
                        }catch(error){
                            console.log(`Error occured in logging outgoing request to  API: `, error);
                            return Promise.reject(error);
                        }
                    });
            
                    axiosInstance.interceptors.response.use(async (response) => {
                        try{

                            const requestLogId = log_id;

                            const data = {
                                timestamp               :   new Date(),
                                endpoint                :   `${response.config.url}-TEXT-ON-CALL`,
                                method                  :   response.config.method,
                                dump                    :   response.data,
                                requestLog: {
                                    connect: { id: requestLogId }
                                  }
                            }
                            const APILog = await prisma.SMSAPIResponseLog.create({
                                data: data
                            })
                              imoniter.insertdataimoniter('SMSAPIResponseLog', APILog)
                            return await response;
                        }catch(error){
                            console.log(`Error occured in logging incoming response from API: `, error);
                            return Promise.reject(error);
                        }
                    }, async (error) => {
                        // Handle error response and log it
                        try {
                            const data = {
                                timestamp       :   new Date(),
                                endpoint        :   `${error.response.config.url}-TEXT-ON-CALL`,
                                method          :   error.response.config.method,
                                dump            :   error.response.data,
                            }
                            await prisma.SMSAPIResponseLog.create({
                                data: data
                            })
                             imoniter.insertdataimoniter('SMSAPIResponseLog', data)
                        } catch (logError) {
                            console.log(`Error occured in logging incoming response from API: `, error);
                        }
                        return Promise.reject(error);
                    });


    
            // Make POST request using Axios
            const response = await axiosInstance.post(apiUrl, data, { headers });
    
            // Handle response
            console.log('Exotel API Response:', response.data);
    
            // Respond to client or further process as needed
            return res.json({
                message: 'OTP sent successfully'
            })
        } catch (error) {

            console.log("ERROR IN OTP ON CALL",error)
            res.status(500).json({
                message:JSON.stringify(error)
            });

            return;
            next(error); // Pass error to Express error handler
        }
    }



    // Password Reset
    async reset_otp(req, res, next){
        try {
            const { employee_code, date_of_birth, username } = req.body;
            req.username = username;

            // Get applicant from employee_code, dob, username
            let user = await prisma.User.findFirst({
                where: {
                    // employee_code   : employee_code,
                    // date_of_birth   : date_of_birth,
                    username        : String(username),
                },
            });
            if (!user) throw new Error('User not found');
            if(user.is_active == false) throw new Error('User is not active. Please contact admin. BREADCRUMB FOR Indiashelter: This user is not active because this user is banned by your superadmin or admin from the admin dashboard. Please activate this user to reset the password. PLEASE NOTE THIS USER ID BANNED/INACTIVE and not locked.');

            
            const mobile_number     =   user.username
            let reset_password_otp  =   await this.sendLoginSMSOTP(mobile_number)

            if (user.reset_password_otp_send_on == null || this.addSeconds(user.reset_password_otp_send_on,30) < new Date()){
                user = await this.model.update({
                    where   :   {
                        username        :   String(username),
                        // employee_code   :   employee_code,
                        // date_of_birth   :   date_of_birth,
                    },
                    data: {
                        reset_password_otp_log   : {
                            "reset_password_sms_request": {"reset_password_sms_log_data":reset_password_otp["sms_log"], "response_data": reset_password_otp['response'].data, "response_headers": reset_password_otp['response'].headers, "response_status": reset_password_otp['response'].status, "response_date": new Date(), "user_agent": req.headers['user-agent'], "ip": req.ip},
                        },
                        updated_at      : new Date()    
                    }
                })
            } else {
                throw new Error(`Wait for 30 Seconds before requesting new OTP.`)
            }
            
            // Update the OTP send date, OTP
            user.reset_password_otp_send_on  =   new Date()
            user.reset_password_otp          =   parseInt(reset_password_otp.otp)


            // Push update to db
            user = await this.model.update({
                where: {
                    // employee_code   : employee_code,
                    // date_of_birth   : date_of_birth,
                    username        : String(username),
                },
                data: {
                    reset_password_otp_send_on  :   user.reset_password_otp_send_on    ,
                    reset_password_otp          :   user.reset_password_otp            ,
                    updated_at   : new Date()    
                }
            })

            // Send Response
            res.json({
                message: 'OTP sent successfully'
            })
        } catch (error){
            next(error)
        }

    }

    async reset_otp_verify(req, res, next){
        try{
            const { employee_code, date_of_birth, username, otp } = req.body;
            req.username = username;

            // Get applicant from employee_code, dob, username
            let user = await prisma.User.findFirst({
                where: {
                    // employee_code   : employee_code,
                    // date_of_birth   : date_of_birth,
                    username        : String(username),
                },
            });
            if (!user) throw new Error('User not found');
            if(user.is_active == false) throw new Error('User is not active. Please contact admin. BREADCRUMB FOR Indiashelter: This user is not active because this user is banned by your superadmin or admin from the admin dashboard. Please activate this user to reset the password. PLEASE NOTE THIS USER ID BANNED/INACTIVE and not locked.');

            const mobile_number =   user.username

            // If no extra params are passed then set the data to JsonNull
            if (user.extra_params == '' || user.extra_params==null)
                user.extra_params = PrismaClient.JsonNull

            // Check if OTP unlock time has passed by
            // if (user.otp_fail_release >= new Date())
            //     throw new Error('Multiple attempts to verify OTP failed, try again tomorrow.')

            // Check OTP is valid
            if(otp == user.reset_password_otp){
                let reset_password_secret = this.generateRandomString(10)

                // Update Boolean OTP verified
                user = await this.model.update({
                    where   : {
                        // employee_code   : employee_code,
                        // date_of_birth   : date_of_birth,
                        username        : String(username),
                    },
                    data: {
                        reset_password_otp_fail_release     : user.reset_password_otp_fail_release ,
                        reset_password_otp_fail_count       : 0,
                        reset_password_secret               : reset_password_secret,
                        updated_at                          : new Date()    
                    }
                })

                // Get the user agent from the request headers
                const agent = useragent.parse(req.headers['user-agent']);

                // Extract the desired information
                const browserInfo = `${String(agent.family)} ${String(agent.toVersion())} ${String(agent.os)} ${String(agent.device)}`
                

                // Create and assign token
                // Create a new session
                // const token = jwt.sign({ id: user.id, username: user.username }, JWT_SECRET, { expiresIn: '8h' });
               
                // const new_session = await prisma.Session.create({
                //     data: {
                //         user_id             : user.id,

                //         employee_code       : user.employee_code,
                //         login_via           : req.body.login_via,
                //         device_details      : browserInfo, // Store as a string or adjust your schema to store as separate fields
                        
                //         geo_lat             : req.body.geo_lat,
                //         geo_long            : req.body.geo_long,

                //         sms_logs            : user.sms_login_log,
                //         token               : token,  // Optional: if you want to store the token in the session.
                //     }
                // });
                // const old_session = await prisma.Session.findMany({
                //     where: {
                //         user_id         :   user.id,
                //         logged_out_at   :   null,  // Only update sessions that haven't been logged out
                        
                //         // exempt currently created session
                //         NOT : {
                //             id : new_session.id
                //         }
                //     },
                // })
                // let old_session_message = "";
                // if(old_session!==null && old_session.length>0){
                //     old_session_message =   'Old sessions'
                // }else{
                //     old_session_message =   'No old sessions'
                // }

                res.json({
                    message     :   'OTP verified successfully.',
                    token       :   reset_password_secret,
                    user        :   user,
                })

            }else{ 
                // Increase OTP fail count
                user.reset_password_otp_fail_count += 1

                // If OTP failed for third time
                // Set fail release to Today + 24 Hours
                // Reset the fail count
                // Push it into the DB
                // Throw an Error Message
                if(user.reset_password_otp_fail_count>3){

                    // user.reset_password_otp_fail_release    =   this.addMinutes(new Date(),30)
                    user.reset_password_otp_fail_count      =   0

                    // Update Fail Count
                    user = await this.model.update({
                        where   : {
                            username : String(username)           
                        },
                        data: {
                            // reset_password_otp_fail_release : user.reset_password_otp_fail_release ,
                            reset_password_otp_fail_count   : user.reset_password_otp_fail_count   
                        }
                    })
                    res.status(500).json({
                        message         :   `You have entered invalid OTP ${String(user.reset_password_otp_fail_count)} times`,
                        fail_count      : user.reset_password_otp_fail_count,
                    })

                }else{
                    // Update Fail Count in DB
                    // Throw Error
                    user = await this.model.update({
                        where   : {
                            username  :   String(username)                
                        },
                        data: user
                    })
                    res.status(500).json({
                        message         :   'Invalid OTP.',
                        fail_count      : user.reset_password_otp_fail_count,
                        user: user,
                    })
                }
            }

        }catch(error){
            next(error);
        }
    }

    async set_password(req, res, next){
        try{
            const { username, password, token } = req.body;
            req.username = username;

            // Get user
            let user = await prisma.User.findFirst({
                where: {
                    username        : String(username),
                },
            });
            if (!user) throw new Error('User not found');
            if(user.is_active == false) throw new Error('User is not active. Please contact admin. BREADCRUMB FOR Indiashelter: This user is not active because this user is banned by your superadmin or admin from the admin dashboard. Please activate this user to reset the password. PLEASE NOTE THIS USER ID BANNED/INACTIVE and not locked.');

            // Check if token is valid
            if(token != user.reset_password_secret) throw new Error('Invalid token');

            // Hash the password
            const hashed_password = await bcrypt.hash(password, 10);

            // Encrypt the password
            const encrypted_password = enc.SHA256(password).toString();

            // Check if user.previous_password contains a history key with an array value
            if (!user.previous_passwords || !user.previous_passwords.history) 
                user.previous_passwords = { history: [] };

            // if previous_password has this same password then throw error
            let previous_password   = user.previous_passwords.history 
            previous_password       = previous_password.length > 5 ? previous_password.slice(-5) : previous_password; // get last 5 passwords

            if (previous_password.includes(encrypted_password)) throw new Error('Password cannot be the same as the previous 5 passwords.');
 
            // Update the password
            user.password                           =   hashed_password;
            user.password_set_on                    =   new Date();
            user.password_fail_count                =   0;
            user.lock_message                       =   "";
            user.reset_password_secret              =   null;
            user.reset_password_otp                 =   null;
            user.reset_password_otp_send_on         =   null;
            user.reset_password_otp_fail_count      =   0;
            user.reset_password_otp_fail_release    =   null;
            user.updated_at                         =   new Date();
            user.is_lock                            =   false;

            // Update history
            user.previous_passwords.history.push(encrypted_password);

            // Push the update to the DB
            await prisma.User.update({
                where: {
                    username        : String(username),
                },
                data: user,
            });

            // Logout the session
            await prisma.Session.updateMany({
                where: {
                    user_id         :   user.id,
                    logged_out_at   :   null,  // Only update sessions that haven't been logged out
                },
                data: {
                    logged_out_at   :   new Date(),
                    logout_via      :   'Password Reset'
                }
            });

            // Send Response
            res.json({
                message: 'Password updated successfully'
            })

        }catch (error){
            next(error);
        }
    }


    async logout(req, res, next) {
        try {
            // Extract user ID from the JWT
            let token     =   req.headers.authorization;  // Assuming the header is in the format "Bearer <token>"

            token = decrypt(token)?.trim();
            const decoded   =   jwt.verify(token, JWT_SECRET);
            const userId    =   decoded.id;  // Extract the user's ID from the JWT payload

            const status    =   req.body.status;

            if(status === "no"){
                // Find and update all active sessions for the user
                await prisma.Session.updateMany({
                    where: {
                        token: token,
                    },
                    data: {
                        logged_out_at   :   new Date(),
                        logout_via      :   req.body.logout_via  
                    }
                });
            }else if(status === "yes"){
                // Find and update all active sessions for the user
                await prisma.Session.updateMany({
                    where: {
                        user_id         :   userId,
                        logged_out_at   :   null,  // Only update sessions that haven't been logged out

                        // exempt currently created session
                        NOT: {
                            token: token,
                        }
                    },
                    data: {
                        logged_out_at   :   new Date(),
                        logout_via      :   req.body.logout_via  
                    }
                });
            }else{ // Normal Logout
                await prisma.Session.updateMany({
                    where: {
                        token: token,
                    },
                    data: {
                        logged_out_at   :   new Date(),
                        logout_via      :   req.body.logout_via  
                    }
                });
                // Find and update all active sessions for the user
                await prisma.Session.updateMany({
                    where: {
                        user_id         :   userId,
                        logged_out_at   :   null  // Only update sessions that haven't been logged out
                    },
                    data: {
                        logged_out_at   :   new Date(),
                        logout_via      :   req.body.logout_via  
                    }
                });
            }


            res.json({ message: 'Successfully logged out from all sessions.' });
    

        } catch (error) {
            next(error);
        }
    }

    // LO User
    async lo_user(req, res, next) {
        try {
            const username = req.body.mobile_number;
            const user = await this.model.findUnique({
                where: {
                    username: String(username),
                }
            });
            //Verify user
            if (!user) {
                return res.status(200).json({ message: "User not found" });
            }
            else {
                return res.status(200).json({ message: "User found" });
            }
        } catch (error) {
            next(error);
        }
    }


    // incentive handler for LO & BM

    async getIncentiveData(req,res,next) {

        try{
        const {type,id,lo_id} = req?.body;

        console.log("ID RE",req?.body)

        if(!id) throw new Error("No User Id Found");

        if(!type) throw new Error("No Incentive Type defined");


        const user = await prisma.User.findFirst({
            where:{
                id:Number(id)
            }
        })

        if(!user) throw new Error("No User Data Found");

        const{employee_code} = user;

        let queryObj = filterIncentives();

        switch(type){

            case("self"):

            let keys = Object.keys(queryObj);

            let incentive_data = [];

            if(keys?.length){

                for(const key of keys){

                    console.log("KEY DATA",queryObj[key])

                    let search = await prisma.Incentives.findMany({
                where:{
                    Employee_code:employee_code,
                    Year:key,
                    OR: 
                        queryObj[key]?.map((element)=>{
                            return {Incentive_month: { startsWith: element?.slice(0,3), mode: "insensitive" }}  
                        })
  
                }
            })

            const sort = sortSearch(search || [])


            incentive_data = [...incentive_data,...sort]
            
    }

            }


            if(!incentive_data || !incentive_data?.length){
                return res.json({
                    incentive:[]
                })
            }

            res.json({
                status:"success",
                incentive:incentive_data?.reverse()
            });

            break;

            case("team"):

            if(user.role !== "Branch Manager") return res.status(500).json({
                    message:"Unauthorized to access the data"
                });

            if(!lo_id) return res.status(500).json({
                    message:"No Lo ID Found, Please select LO"
                });

            const loUser = await prisma.User.findFirst({
                where:{
                    id:Number(lo_id)
                }
            })

            if(!loUser) return res.status(500).json({
                    message:"No Lo Data Found!"
                });
                

                
            let yearKeys = Object.keys(queryObj);

            let incentive_team = [];

            if(yearKeys?.length){

                for(const key of yearKeys){

                    console.log("KEY DATA",`${queryObj[key]} Yead - ${key}`)

                    let search = await prisma.Incentives.findMany({
                where:{
                    Employee_code:loUser?.employee_code,
                    Year:key,
                    OR: 
                        queryObj[key]?.map((element)=>{
                            return {Incentive_month: { startsWith: element?.slice(0,3), mode: "insensitive" }}  
                        })
                }
            });

            const sortData = sortSearch(search || [])

            incentive_team = [...incentive_team,...sortData]
            
    }

            }
            if(!incentive_team || !incentive_team?.length){
                res.json({
                    incentive:incentive_team
                })
            }

            res.json({
                 status:"success",
                 incentive:incentive_team?.reverse()
            });

            break;


            default:
            
            return res.status(500).json({
                message:"Invalid Incentive Type Request"
            });

        }



        }

        catch(err){

            console.log(err);

            next(err)
        }

    }

      async fetchLoImage(req,res,next){

        try{

         const{username} = req.params;
         
         if(!username) throw new Error("No Username Found!");

         const user = await prisma.User.findFirst({
            where:{
                username:username
            }
         });

         if(!user?.id) throw new Error("Invalid User!");

         const loimage = user?.loimage;

         if(!loimage || !loimage?.length) throw new Error("No Image Found For Reference!");

         const image_base_64 = await this.getImageAsBase64(loimage);

         return res.json({
            message:"Success",
            image_string:encrypt(image_base_64)
         })

        }

        catch(err){

            console.log("Error Fetching LO Image",err);

            next(err);
        }
    }
    

}


const RouterInstance    = new MainRouter(model);
const Router            = RouterInstance.getRouter();
module.exports          = Router;