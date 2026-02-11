// const { PrismaClient }                      =   require('@prisma/client');
// const   prisma                              =   new PrismaClient();

const {prisma,PrismaClient} = require('../prisma/prisma');


const express                               =   require ('express');
var nodemailer                              =   require ('nodemailer'); //Mailer
const axios                                 =   require ('axios');
const request                               =   require ('request')
const auaapi                                =   require ('../service/ecsauainterfaceexapihelper');
const crypto                                =   require('crypto');
const { is_authenticated, is_super_admin, authenticate_jwt }  =   require('../middleware/auth');
const { encrypt, decrypt,eKycApplicantdata,eKycPersonaldata,eKycAddressdata,encrypteditdata } = require('./crypto_ext');
const { S3Client, PutObjectCommand, GetObjectCommand } = require('@aws-sdk/client-s3');
// const winston = require('winston');
const zlib = require('zlib');
const { v4: uuidv4 } = require("uuid");

const imoniter  = require('../service/imoniter')

const client = require('../redis.js');
// Create an Axios instance with custom interceptors for logging
const axiosInstance = axios.create();

const path = require("path");

const fs = require("fs");

const ejs = require('ejs');
const puppeteer = require('puppeteer');


const s3Client = new S3Client({
    region: process.env.S3_REGION,
    credentials: {
        accessKeyId: process.env.S3_ACCESS_KEY_ID,
        secretAccessKey: process.env.S3_SECRET_ACCESS_KEY
    }
});

// single instance puppeteer

let browser;

async function getBrowser() {
  if (!browser) {
    browser = await puppeteer.launch({
      headless: 'new',
     args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-gpu',
        '--disable-software-rasterizer',
        '--no-zygote',
        '--single-process'
      ],
    });

    // auto-recovery if Chromium crashes or PM2 kills it
    browser.on('disconnected', () => {
      console.warn("Puppeteer browser disconnected. Resetting instance...");
      browser = null; // next call to getBrowser() will relaunch
    });
  }

  return browser;
}


// const helperLogger = async (Relativepath,data) =>{   // safe global logger for all thrid party api's

//     try{

//         const log = path.join(__dirname, '..', 'Logs');

//         const file_path = path.join(log, Relativepath);


//         console.log("{ATJ",Relativepath)
        
//     if (!fs.existsSync(log)) {
//       fs.mkdirSync(log, { recursive: true });
//     }

//         if(!file_path) return;

//         const logger = winston.createLogger({
//         format: winston.format.combine(
//         winston.format.timestamp(),
//         winston.format.json()
//       ),
//       transports: [
//         new winston.transports.File({
//          filename: file_path,
//          level: 'info',
//          options: { flags: 'a' } // <--- Append mode
//     })
//   ]
  
// });

//     logger.info(data);
//     }

//     catch(err){

//         console.log("Error Logging Data to File");

//     }
// }



// SMS Request interceptor
axiosInstance.interceptors.request.use(async (config) => {    // interseptor for sms

    try{

        const data = {

            timestamp       : new Date(),

            endpoint        : config.url,

            method          : config.method,

          

             dump: typeof config.data === "object" ? JSON.stringify(config.data) : config.data,        }

        const APILog = await prisma.SMSAPIRequestLog.create({
            data: data
        })
        
           imoniter.insertdataimoniter('SMSAPIRequestLog', APILog);

        config.log = APILog;

        return await config;

    }catch(error){

        console.log('Error occured in logging outgoing request to SMS OTP: ', error);

        return Promise.reject(error);

    }

});


// SMS Response interceptor

axiosInstance.interceptors.response.use(async (response) => {

    try{

  

        const data = {

            timestamp               :   new Date(),

            endpoint                :   response.config.url,

            method                  :   response.config.method,

          

            dump: typeof response.data === "object" ? JSON.stringify(response.data) : response.data,

            requestLogId    :   Number(response.config.log.id)

        }

        await prisma.SMSAPIResponseLog.create({

            data: data

        });

          imoniter.insertdataimoniter('SMSAPIResponseLog', data);

 

        return await response;

    }catch(error){

        console.log('Error occured in logging incoming response from SMS OTP: ', error);

        return Promise.reject(error);

    }

})



// Consts for SMS Credentials
const SMS_API_KEY           =   process.env.SMS_API_KEY;
const SMS_API_TOKEN         =   process.env.SMS_API_TOKEN;
const SMS_SID               =   process.env.SMS_SID;
const SMS_FROM              =   process.env.SMS_FROM;
const SMS_DltEntityId       =   process.env.SMS_DltEntityId;
let SMS_DltTemplateId     =   process.env.SMS_DltTemplateId;
const SMS_SmsType           =   process.env.SMS_SmsType;
const T_C                   =   process.env.T_C;
const GATEWAY_TOKEN_URL           =   process.env.GATEWAY_TOKEN_URL;
const GATEWAY_SMS_URL               =   process.env.GATEWAY_SMS_URL;
const USER_NAME                     = process.env.USER_NAME;
const PASSWORD                      = process.env.PASSWORD;


// ALL APIs
class APIMaster{

    // API Helper
    // Tokens, Auth, etc.

    // Generate PAN Token
    generatePANToken = () => {
        return new Promise(function(res){
            let access_token;
            // Trigger Access Token
            request.post({
                url : `${process.env.PAN_TOKEN_URL}`,
                json: true,
                headers: {
                    "Authorization":`${process.env.PAN_TOKEN_AUTH}`,
                    "Content-Type": "application/x-www-form-urlencoded",
                }
            }, async function(e, r){
                if(e){
                    console.log('***** ERROR in PAN Token *****')
                    console.log(e)
                    console.log('***************************')
                }else{
                    access_token = r.body.access_token
                    res(access_token)
                }
            })
        })
    }
   
    // PAN API
    pan_api = (access_token, pan_body) => {

        const axiosInstance = axios.create();

        axiosInstance.interceptors.request.use(async(config) => {
            try{
                const data = {
                    timestamp       : new Date(),
                    endpoint        : config.url,
                    method          : config.method,
                   
                    dump            : config.data,
                }
                const APILog = await prisma.PANRequestLog.create({
                    data: data
                })
                  imoniter.insertdataimoniter('PANRequestLog', APILog)
                config.log = APILog;
                return await config;
            }catch(error){
                console.log('Error occured in logging outgoing request to PAN API: ', error);
                return Promise.reject(error);
            }
            return config;
        });

        axiosInstance.interceptors.response.use(async (response) => {
            try{
                const data = {
                    timestamp               :   new Date(),
                    endpoint                :   response.config.url,
                    method                  :   response.config.method,
                   
                    dump                    :   response.data,
                    requestLogId            :   Number(response.config.log.id)
                }
                const APILog = await prisma.PANResponseLog.create({
                    data: data
                })
                  imoniter.insertdataimoniter('PANResponseLog', APILog)

                return await response;
               
            }catch(error){
                console.log('Error occured in logging incoming response from PAN API: ', error);
                return Promise.reject(error);
            }
        }, async (error) => {
            // Handle error response and log it
            try {
                const data = {
                    timestamp       :   new Date(),
                    endpoint        :   error.response.config.url,
                    method          :   error.response.config.method,
                    dump            :   error.response.data,
                    requestLogId    :   Number(error.response.config.log.id)
                }
                await prisma.PANResponseLog.create({
                    data: data
                })
                  imoniter.insertdataimoniter('PANResponseLog', data)
            } catch (logError) {
                console.log('Error occured in logging incoming response from PAN API: ', error);
            }
            return Promise.reject(error);
        });

        // PAN PROMISE
        return new Promise(function(res){
            // Trigger PAN API
            axiosInstance.post(
                `${process.env.PAN_URL}`,
                pan_body,{
                    headers: {
                        "Authorization":access_token,
                        "Content-Type": "application/json",
                        "x-api-key": `${process.env.PAN_XAPI_KEY}`
                    }
                }
            ).then((response) => {
                res(response)
            })
            .catch(async (error) => {
                console.log('***** ERROR in PAN API *****')
                console.log(error)
                console.log('***************************')
                // Extract the relevant data from the AxiosError
                const customError = error?.response?.data ?? {
                    message: error.message,
                    status: error.response?.status || 500,
                };
            
                console.log(customError); 
                console.log("***************************");
            
                res(customError); // Send the clean error body back to the parent
            });
        })
    }

    // DL API
    dl_api = (body) => {

        const axiosInstance = axios.create();

        axiosInstance.interceptors.request.use(async(config) => {
            try{
                const data = {
                    timestamp       : new Date(),
                    endpoint        : config.url,
                    method          : config.method,
                   
                    dump            : config.data,
                }
                const APILog = await prisma.DLRequestLog.create({
                    data: data
                })
                      
                imoniter.insertdataimoniter('DLRequestLog', APILog)
                config.log = APILog;
                return await config;
            }catch(error){
                console.log('Error occured in logging outgoing request to DL API: ', error);
                return Promise.reject(error);
            }
        });

        axiosInstance.interceptors.response.use(async (response) => {
            try{
                const data = {
                    timestamp               :   new Date(),
                    endpoint                :   response.config.url,
                    method                  :   response.config.method,
                   
                    dump                    :   response.data,
                    requestLogId            :   Number(response.config.log.id)
                }
                const APILog = await prisma.DLResponseLog.create({
                    data: data
                })
                imoniter.insertdataimoniter('DLResponseLog', APILog)

                return await response;
               
            }catch(error){
                console.log('Error occured in logging incoming response from DL API: ', error);
                return Promise.reject(error);
            }
        }, async (error) => {
            // Handle error response and log it
            try {
                const data = {
                    timestamp       :   new Date(),
                    endpoint        :   error.response.config.url,
                    method          :   error.response.config.method,
                    dump            :   error.response.data,
                    requestLogId    :   Number(error.response.config.log.id)
                }
                await prisma.DLResponseLog.create({
                    data: data
                })
            } catch (logError) {
                console.log('Error occurred in logging error response from DL API: ', logError);
            }
            return Promise.reject(error);
        });

        // DL PROMISE
        return new Promise(function(res){
            // Trigger DL API
            axiosInstance.post(
                `${process.env.DL_URL}`,
                body,{
                    headers: {
                        "Content-Type": "application/json",
                        "x-auth-key": `${process.env.DL_KARZA_KEY}`
                    }
                }
            ).then((response) => {
                res(response)
            })
            .catch(async (error) => {
                console.log('***** ERROR in DL API *****')
                console.log(error)
                console.log('***************************')

                // Extract the relevant data from the AxiosError
                const customError = error?.response?.data ?? {
                    message: error.message,
                    status: error.response?.status || 500,
                };
            
                console.log(customError); 
                console.log("***************************");
            
                res(customError); // Send the clean error body back to the parent
            });
        })
    }


    //DL API Hyperverge
    dl_api_hyperverge = (body) => {

        const axiosInstance = axios.create();

        axiosInstance.interceptors.request.use(async(config) => {
            try{
                const data = {
                    timestamp       : new Date(),
                    endpoint        : config.url,
                    method          : config.method,
                   
                    dump            : config.data,
                }
                const APILog = await prisma.DLRequestLog.create({
                    data: data
                })
                imoniter.insertdataimoniter('DLRequestLog', APILog)
                config.log = APILog;
                return await config;
            }catch(error){
                console.log('Error occured in logging outgoing request to DL API: ', error);
                return Promise.reject(error);
            }
        });

        axiosInstance.interceptors.response.use(async (response) => {
            try{
                const data = {
                    timestamp               :   new Date(),
                    endpoint                :   response.config.url,
                    method                  :   response.config.method,
                   
                    dump                    :   response.data,
                    requestLogId            :   Number(response.config.log.id)
                }
                const APILog = await prisma.DLResponseLog.create({
                    data: data
                })
                 imoniter.insertdataimoniter('DLResponseLog', APILog)

                return await response;
               
            }catch(error){
                console.log('Error occured in logging incoming response from DL API: ', error);
                return Promise.reject(error);
            }
        }, async (error) => {
            // Handle error response and log it
            try {
                const data = {
                    timestamp       :   new Date(),
                    endpoint        :   error.response.config.url,
                    method          :   error.response.config.method,
                    dump            :   error.response.data,
                    requestLogId    :   Number(error.response.config.log.id)
                }
                await prisma.DLResponseLog.create({
                    data: data
                })
            } catch (logError) {
                console.log('Error occurred in logging error response from DL API: ', logError);
            }
            return Promise.reject(error);
        });

        // DL PROMISE
        return new Promise(function(res){
            // Trigger DL API
            axiosInstance.post(
                `${process.env.DL_URL_HYPERVERGE}`,
                body,{
                    headers: {
                        "Content-Type": "application/json",
                        "appId": `${process.env.appId_DL}`,
                        "appKey": `${process.env.appKey_DL}`,
                        "transactionId": `${process.env.transactionId_DL}`
                    }
                }
            ).then((response) => {
                res(response)
            })
            .catch(async (error) => {
                console.log('***** ERROR in DL API *****')
                console.log(error)
                console.log('***************************')
                // Extract the relevant data from the AxiosError
                const customError = error?.response?.data ?? {
                    message: error.message,
                    status: error.response?.status || 500,
                };
            
                console.log(customError); 
                console.log("***************************");
            
                res(customError); // Send the clean error body back to the parent
            });
        })
    }


    // Voter API
    voter_api = (body) => {

        const axiosInstance = axios.create();

        axiosInstance.interceptors.request.use(async(config) => {
            try{
                const data = {
                    timestamp       : new Date(),
                    endpoint        : config.url,
                    method          : config.method,
                   
                    dump            : config.data,
                }
                const APILog = await prisma.VoterRequestLog.create({
                    data: data
                })
                 imoniter.insertdataimoniter('VoterRequestLog', APILog)
                config.log = APILog;
                return await config;
            }catch(error){
                console.log('Error occured in logging outgoing request to Voter API: ', error);
                return Promise.reject(error);
            }
        });

        axiosInstance.interceptors.response.use(async (response) => {
            try{
                const data = {
                    timestamp               :   new Date(),
                    endpoint                :   response.config.url,
                    method                  :   response.config.method,
                   
                    dump                    :   response.data,
                    requestLogId            :   Number(response.config.log.id)
                }
                const APILog = await prisma.VoterResponseLog.create({
                    data: data
                })
                 imoniter.insertdataimoniter('VoterResponseLog', APILog)

                return await response;
               
            }catch(error){
                console.log('Error occured in logging incoming response from Voter API: ', error);
                return Promise.reject(error);
            }
        }, async (error) => {
            // Handle error response and log it
            try {
                const data = {
                    timestamp       :   new Date(),
                    endpoint        :   error.response.config.url,
                    method          :   error.response.config.method,
                    dump            :   error.response.data,
                    requestLogId    :   Number(error.response.config.log.id)
                }
                await prisma.VoterResponseLog.create({
                    data: data
                })
                 imoniter.insertdataimoniter('VoterResponseLog', data)
            } catch (logError) {
                console.log('Error occured in logging incoming response from Voter API: ', error);
            }
            return Promise.reject(error);
        });

        // Voter PROMISE
        return new Promise(function(res){
            // Trigger Voter API
            axiosInstance.post(
                `${process.env.VOTER_URL}`,
                body,{
                    headers: {
                        "Content-Type": "application/json",
                        "x-auth-key": `${process.env.VOTER_KARZA_KEY}`
                    }
                }
            ).then((response) => {
                res(response)
            })
            .catch(async (error) => {
                console.log('***** ERROR in VOTER API *****')
                console.log(error)
                console.log('***************************')
                // Extract the relevant data from the AxiosError
                const customError = error?.response?.data ?? {
                    message: error.message,
                    status: error.response?.status || 500,
                };
            
                console.log(customError); 
                console.log("***************************");
            
                res(customError); // Send the clean error body back to the parent
            });
        })
    }



    //voter_api new


    voter_api_hyperverge = (body) => {
        const axiosInstance = axios.create();

        axiosInstance.interceptors.request.use(async(config) => {
            try{
                const data = {
                    timestamp       : new Date(),
                    endpoint        : config.url,
                    method          : config.method,
                   
                    dump            : config.data,
                }
                const APILog = await prisma.VoterRequestLog.create({
                    data: data
                })
                 imoniter.insertdataimoniter('VoterRequestLog', APILog)
                config.log = APILog;
                return await config;
            }catch(error){
                console.log('Error occured in logging outgoing request to Voter API: ', error);
                return Promise.reject(error);
            }
        });

        axiosInstance.interceptors.response.use(async (response) => {
            try{
                const data = {
                    timestamp               :   new Date(),
                    endpoint                :   response.config.url,
                    method                  :   response.config.method,
                   
                    dump                    :   response.data,
                    requestLogId            :   Number(response.config.log.id)
                }
                const APILog = await prisma.VoterResponseLog.create({
                    data: data
                })

                 imoniter.insertdataimoniter('VoterResponseLog', APILog)

                return await response;
               
            }catch(error){
                console.log('Error occured in logging incoming response from Voter API: ', error);
                return Promise.reject(error);
            }
        }, async (error) => {
            // Handle error response and log it
            try {
                const data = {
                    timestamp       :   new Date(),
                    endpoint        :   error.response.config.url,
                    method          :   error.response.config.method,
                    dump            :   error.response.data,
                    requestLogId    :   Number(error.response.config.log.id)
                }
                await prisma.VoterResponseLog.create({
                    data: data
                })
                      imoniter.insertdataimoniter('VoterResponseLog', data)
            } catch (logError) {
                console.log('Error occured in logging incoming response from Voter API: ', error);
            }
            return Promise.reject(error);
        });

        // Voter PROMISE
        return new Promise(function(res){
            // Trigger Voter API
            axiosInstance.post(
                `${process.env.VOTER_URL_HYPERVERGE}`,
                body,{
                    headers: {
                        "Content-Type": "application/json",
                        "appId": `${process.env.appId_voter}`,   //appId_voter
                        "appKey": `${process.env.appKey_voter}`,
                        "transactionId": `${process.env.transactionId_voter}`

                    }
                }
            ).then((response) => {
                res(response)
            })
            .catch(async (error) => {
                console.log('***** ERROR in VOTER API *****')
                console.log(error);
                console.log('***************************')
                // Extract the relevant data from the AxiosError
                const customError = error?.response?.data ?? {
                    message: error.message,
                    status: error.response?.status || 500,
                };
            
                console.log(customError); 
                console.log("***************************");
            
                res(customError); // Send the clean error body back to the parent
            });
        })
    }

    // UAN API
    uan_api = (body) => {

        const axiosInstance = axios.create();

        axiosInstance.interceptors.request.use(async(config) => {
            try{
                const data = {
                    timestamp       : new Date(),
                    endpoint        : config.url,
                    method          : config.method,
                   
                    dump            : config.data,
                }
                const APILog = await prisma.UANRequestLog.create({
                    data: data
                })
                  imoniter.insertdataimoniter('UANRequestLog', APILog)
                config.log = APILog;
                return await config;
            }catch(error){
                console.log('Error occured in logging outgoing request to UAN API: ', error);
                return Promise.reject(error);
            }
        });

        axiosInstance.interceptors.response.use(async (response) => {
            try{
                const data = {
                    timestamp               :   new Date(),
                    endpoint                :   response.config.url,
                    method                  :   response.config.method,
                   
                    dump                    :   response.data,
                    requestLogId            :   Number(response.config.log.id)
                }
                const APILog = await prisma.UANResponseLog.create({
                    data: data
                })
                 imoniter.insertdataimoniter('UANResponseLog', data)

                return await response;
               
            }catch(error){
                console.log('Error occured in logging incoming response from UAN API: ', error);
                return Promise.reject(error);
            }
        }, async (error) => {
            // Handle error response and log it
            try {
                const data = {
                    timestamp       :   new Date(),
                    endpoint        :   error.response.config.url,
                    method          :   error.response.config.method,
                    dump            :   error.response.data,
                    requestLogId    :   Number(error.response.config.log.id)
                }
                await prisma.UANResponseLog.create({
                    data: data
                })
                 imoniter.insertdataimoniter('UANResponseLog', data)
            } catch (logError) {
                console.log('Error occured in logging incoming response from UAN API: ', error);
            }
            return Promise.reject(error);
        });

        // UAN PROMISE
        return new Promise(function(res){
            // Trigger UAN API
            axiosInstance.post(
                `${process.env.UAN_URL}`,
                body,{
                    headers: {
                        "Content-Type": "application/json",
                        "x-auth-key": `${process.env.UAN_KARZA_KEY}`
                    }
                }
            ).then((response) => {
                res(response)
            })
            .catch(async (error) => {
                console.log('***** ERROR in UAN API *****')
                console.log(error)
                console.log('***************************')

                // Extract the relevant data from the AxiosError
                const customError = error?.response?.data ?? {
                    message: error.message,
                    status: error.response?.status || 500,
                };
            
                console.log(customError); 
                console.log("***************************");
            
                res(customError); // Send the clean error body back to the parent
            });
        })
    }

    // UAN API NEW *****
        uan_api_new = (body) => {

            const axiosInstance = axios.create();
   
            axiosInstance.interceptors.request.use(async(config) => {
                try{
                    const data = {
                        timestamp       : new Date(),
                        endpoint        : config.url,
                        method          : config.method,
                       
                        dump            : config.data,
                    }
                    const APILog = await prisma.UANRequestLog.create({
                        data: data
                    })
                      imoniter.insertdataimoniter('UANRequestLog', APILog)
                    config.log = APILog;
                    return await config;
                }catch(error){
                    console.log('Error occured in logging outgoing request to UAN API: ', error);
                    return Promise.reject(error);
                }
            });
   
            axiosInstance.interceptors.response.use(async (response) => {
                try{
                    const data = {
                        timestamp               :   new Date(),
                        endpoint                :   response.config.url,
                        method                  :   response.config.method,
                       
                        dump                    :   response.data,
                        requestLogId            :   Number(response.config.log.id)
                    }
                    const APILog = await prisma.UANResponseLog.create({
                        data: data
                    })
                     imoniter.insertdataimoniter('UANResponseLog', APILog)
   
                    return await response;
                   
                }catch(error){
                    console.log('Error occured in logging incoming response from UAN API: ', error);
                    return Promise.reject(error);
                }
            }, async (error) => {
                // Handle error response and log it
                try {
                    const data = {
                        timestamp       :   new Date(),
                        endpoint        :   error.response.config.url,
                        method          :   error.response.config.method,
                        dump            :   error.response.data,
                        requestLogId    :   Number(error.response.config.log.id)
                    }
                    await prisma.UANResponseLog.create({
                        data: data
                    })
                     imoniter.insertdataimoniter('UANResponseLog', data)
                } catch (logError) {
                    console.log('Error occured in logging incoming response from UAN API: ', error);
                }
                return Promise.reject(error);
            });
   
            // UAN PROMISE
            return new Promise(function(res,rej){
                // Trigger UAN API
                axiosInstance.post(
                    `${process.env.UAN_URL_NEW}`,
                    body,{
                        headers: {
                            "Content-Type": "application/json",
                            "appId": `${process.env.UAN_APP_ID}`,
                            "appKey": `${process.env.UAN_APP_KEY}`
                        }
                    }
                ).then((response) => {

                    console.log("RESP",response)
                    res(response)
                })
                .catch(async (error) => {
                    console.log('***** ERROR in UAN API *****')
                    console.log(error)
                    console.log('***************************')
                    // throw error

                    // rej({
                    //     message:"ERROR IN UAN API",
                    //     resp:error?.response?.data
                    // })

                    // Extract the relevant data from the AxiosError
                const customError = error?.response?.data ?? {
                    message: error.message,
                    status: error.response?.status || 500,
                };
            
                console.log(customError); 
                console.log("***************************");
            
                res(customError); // Send the clean error body back to the parent
                });
            })
        }

    // GST API
    gst_api = (body) => {

        const axiosInstance = axios.create();

        axiosInstance.interceptors.request.use(async(config) => {
            try{
                const data = {
                    timestamp       : new Date(),
                    endpoint        : config.url,
                    method          : config.method,
                   
                    dump            : config.data,
                }
                const APILog = await prisma.GSTRequestLog.create({
                    data: data
                })
                  imoniter.insertdataimoniter('GSTRequestLog', APILog)
                config.log = APILog;
                return await config;
            }catch(error){
                console.log('Error occured in logging outgoing request to GST API: ', error);
                return Promise.reject(error);
            }
        });

        axiosInstance.interceptors.response.use(async (response) => {
            try{
                const data = {
                    timestamp               :   new Date(),
                    endpoint                :   response.config.url,
                    method                  :   response.config.method,
                   
                    dump                    :   response.data,
                    requestLogId            :   Number(response.config.log.id)
                }
                const APILog = await prisma.GSTResponseLog.create({
                    data: data
                })
                imoniter.insertdataimoniter('GSTResponseLog', APILog)

                return await response;
               
            }catch(error){
                console.log('Error occured in logging incoming response from GST API: ', error);
                return Promise.reject(error);
            }
        }, async (error) => {
            // Handle error response and log it
            try {
                const data = {
                    timestamp       :   new Date(),
                    endpoint        :   error.response.config.url,
                    method          :   error.response.config.method,
                    dump            :   error.response.data,
                    requestLogId    :   Number(error.response.config.log.id)
                }
                await prisma.GSTResponseLog.create({
                    data: data
                })
                imoniter.insertdataimoniter('GSTResponseLog', data)
            } catch (logError) {
                console.log('Error occured in logging incoming response from GST API: ', error);
            }
            return Promise.reject(error);
        });

        // GST PROMISE
        return new Promise(function(res){
            // Trigger GST API
            axiosInstance.post(
                `${process.env.GST_URL}`,
                body,{
                    headers: {
                        "Content-Type": "application/json",
                        "x-auth-key": `${process.env.GST_KARZA_KEY}`
                    }
                }
            ).then((response) => {
                res(response)
            })
            .catch(async (error) => {
                console.log("***** ERROR in GST API *****");

                // Extract the relevant data from the AxiosError
                const customError = error?.response?.data ?? {
                    message: error.message,
                    status: error.response?.status || 500,
                };
            
                console.log(customError); 
                console.log("***************************");
            
                res(customError); // Send the clean error body back to the parent

            });
        })
    }


        // GST API NEW
        gst_api_new = (body) => {

            const axiosInstance = axios.create();
   
            axiosInstance.interceptors.request.use(async(config) => {
                try{
                    const data = {
                        timestamp       : new Date(),
                        endpoint        : config.url,
                        method          : config.method,
                       
                        dump            : config.data,
                    }
                    const APILog = await prisma.GSTRequestLog.create({
                        data: data
                    })
                    imoniter.insertdataimoniter('GSTRequestLog', APILog)
                    config.log = APILog;
                    return await config;
                }catch(error){
                    console.log('Error occured in logging outgoing request to GST API: ', error);
                    return Promise.reject(error);
                }
            });
   
            axiosInstance.interceptors.response.use(async (response) => {
                try{
                    const data = {
                        timestamp               :   new Date(),
                        endpoint                :   response.config.url,
                        method                  :   response.config.method,
                       
                        dump                    :   response.data,
                        requestLogId            :   Number(response.config.log.id)
                    }
                    const APILog = await prisma.GSTResponseLog.create({
                        data: data
                    })
                    imoniter.insertdataimoniter('GSTResponseLog', APILog)
   
                    return await response;
                   
                }catch(error){
                    console.log('Error occured in logging incoming response from GST API: ', error);
                    return Promise.reject(error);
                }
            }, async (error) => {
                // Handle error response and log it
                try {
                    const data = {
                        timestamp       :   new Date(),
                        endpoint        :   error.response.config.url,
                        method          :   error.response.config.method,
                        dump            :   error.response.data,
                        requestLogId    :   Number(error.response.config.log.id)
                    }
                    await prisma.GSTResponseLog.create({
                        data: data
                    })
                       imoniter.insertdataimoniter('GSTResponseLog', data)
                } catch (logError) {
                    console.log('Error occured in logging incoming response from GST API: ', error);
                }
                return Promise.reject(error);
            });
   
            // GST PROMISE
            return new Promise(function(res,rej){
                // Trigger GST API
                axiosInstance.post(
                    `${process.env.GST_URL_NEW}`,
                    body,{
                        headers: {
                            "Content-Type": "application/json",
                            "appId": `${process.env.GST_APP_ID}`,
                            "appKey": `${process.env.GST_APP_KEY}`
   
                        }
                    }
                ).then((response) => {
                    res(response)
                })
                .catch(async (error) => {
                    console.log('***** ERROR in GST API *****')
                    console.log(error)
                    console.log('***************************')
                    // throw error

                    // rej({
                    //     resp:error.response.data,
                    //     message:"ERROR IN GST API"
                    // })
// Extract the relevant data from the AxiosError
const customError = error?.response?.data ?? {
    message: error.message,
    status: error.response?.status || 500,
};

console.log(customError); 
console.log("***************************");

res(customError); // Send the clean error body back to the parent
                });
            })
        }

    // DEDUPE API
    dedupe_api = (body) => {

        const axiosInstance = axios.create();

        axiosInstance.interceptors.request.use(async(config) => {
            try{
                const data = {
                    timestamp       : new Date(),
                    endpoint        : config.url,
                    method          : config.method,
                   
                    dump            : config.data,
                }
                const APILog = await prisma.DedupeRequestLog.create({
                    data: data
                })
                 imoniter.insertdataimoniter('DedupeRequestLog', APILog)
                config.log = APILog;
                return await config;
            }catch(error){
                console.log('Error occured in logging outgoing request to Dedupe API: ', error);
                return Promise.reject(error);
            }
        });

        axiosInstance.interceptors.response.use(async (response) => {
            try{
                const data = {
                    timestamp               :   new Date(),
                    endpoint                :   response.config.url,
                    method                  :   response.config.method,
                   
                    dump                    :   response.data,
                    requestLogId            :   Number(response.config.log.id)
                }
                const APILog = await prisma.DedupeResponseLog.create({
                    data: data
                })
                    imoniter.insertdataimoniter('DedupeResponseLog', APILog)

                return await response;
               
            }catch(error){
                console.log('Error occured in logging incoming response from Dedupe API: ', error);
                return Promise.reject(error);
            }
        }, async (error) => {
            // Handle error response and log it
            try {
                const data = {
                    timestamp       :   new Date(),
                    endpoint        :   error.response.config.url,
                    method          :   error.response.config.method,
                    dump            :   error.response.data,
                    requestLogId    :   Number(error.response.config.log.id)
                }
                await prisma.DedupeResponseLog.create({
                    data: data
                })
                    imoniter.insertdataimoniter('DedupeResponseLog', APILog)
            } catch (logError) {
                console.log('Error occured in logging incoming response from Dedupe API: ', error);
            }
            return Promise.reject(error);
        });

        const replaceSpace = function(obj) {
            Object.keys(obj).forEach(function(key){
                var newKey = key.split(' ').join('');
                if(obj[key] && typeof obj[key] === "object"){
                    obj[newKey] = replaceSpace(obj[key])
                }else{
                    obj[newKey] = obj[key]
                }
           
                if(key != newKey)
                    delete obj[key]
            })
            return obj
        }

        // GST PROMISE
        return new Promise(function(res){
            // Trigger GST API
            axiosInstance
            .post(`${process.env.DEDUPE_URL}`, body)
            .then(async (response) => {
               
                // Sort the response with confidence level
                let account = response.data.body;


                console.log("ACCOUNT",response)

                let full_resp = structuredClone(response?.data || {})


                // Normalize the inconsitent output format, removing spaces in the object values, etc
                account = replaceSpace(account)

                // Sort array of objects based on object property values
                account.sort(
                    (p1, p2) => (p1.confidencelevel < p2.confidencelevel) ? 1 : (p1.confidencelevel > p2.confidencelevel) ? -1 : 0
                );
                response.data.body = account[0]
               
                let Dedupe_Customer_Type    =   response.data.PWA[0].Dedupe_Customer_Type
                let Dedupe_Loan_Status      =   response.data.PWA[0].Dedupe_Loan_Status
                let Dedupe_DPD_History      =   response.data.PWA[0].Dedupe_DPD_History
                let Dedupe_loan_number      =   response.data.body['loannumber']
                let Dedupe_Match_Type       =   response.data.body['MatchType']
                let Dedupe_client_id        =   response.data.body['clientid']
               
                // return the promise response
                res ({
                   sanitized:{
                    Dedupe_Customer_Type   : Dedupe_Customer_Type    ,
                    Dedupe_Loan_Status     : Dedupe_Loan_Status      ,
                    Dedupe_DPD_History     : Dedupe_DPD_History      ,
                    Dedupe_loan_number     : Dedupe_loan_number      ,
                    Dedupe_Match_Type      : Dedupe_Match_Type       ,
                    Dedupe_client_id       : Dedupe_client_id        
                   },
                   full_resp:full_resp
                })
            })
            .catch(async (error) => {
                console.log('***** ERROR in DEDUPE *****')   // add here it
                console.log(error)
                console.log('***************************')

                const customError = error?.response?.data ?? {
                    message: error.message,
                    status: error.response?.status || 500,
                };
            
                console.log(customError); 
                console.log("***************************");
            
                res(customError); // Send the clean error body back to the parent

                // const data = {
                //     timestamp               :   new Date(),
                //     endpoint                :   error.response.config.url,
                //     method                  :   error.response.config.method,
                   
                //     dump                    :   error.message,
                //     requestLogId            :   Number(error.response.config.log.id)
                // }
                // const APILog = await prisma.DedupeResponseLog.create({
                //     data: data
                // })
                // throw error;
            });
        })
    }

    // BRE99 API
    bre99_api = (body) => {

        const axiosInstance = axios.create();

        axiosInstance.interceptors.request.use(async(config) => {
            try{
                const data = {
                    timestamp       : new Date(),
                    endpoint        : config.url,
                    method          : config.method,
                   
                    dump            : config.data,
                }
                const APILog = await prisma.BRE99RequestLog.create({
                    data: data
                })
                    imoniter.insertdataimoniter('BRE99RequestLog', APILog)
                config.log = APILog;
                return await config;
            }catch(error){
                console.log('Error occured in logging outgoing request to BRE99 API: ', error);
                return Promise.reject(error);
            }
        });

        axiosInstance.interceptors.response.use(async (response) => {
            try{
                const data = {
                    timestamp               :   new Date(),
                    endpoint                :   response.config.url,
                    method                  :   response.config.method,
                   
                    dump                    :   response.data,
                    requestLogId            :   Number(response.config.log.id)
                }
                const APILog = await prisma.BRE99ResponseLog.create({
                    data: data
                })
                  imoniter.insertdataimoniter('BRE99ResponseLog', APILog)

                return await response;
               
            }catch(error){
                console.log('Error occured in logging incoming response from BRE99 API: ', error);
                return Promise.reject(error);
            }
        }, async (error) => {
            // Handle error response and log it
            try {
                const data = {
                    timestamp       :   new Date(),
                    endpoint        :   error.response.config.url,
                    method          :   error.response.config.method,
                    dump            :   error.response.data,
                    requestLogId    :   Number(error.response.config.log.id)
                }
                await prisma.BRE99ResponseLog.create({
                    data: data
                })
                  imoniter.insertdataimoniter('BRE99ResponseLog', data)
            } catch (logError) {
                console.log('Error occured in logging incoming response from BRE99 API: ', error);
            }
            return Promise.reject(error);
        });

        // BRE99 PROMISE
        return new Promise(function(res){
            // Trigger BRE99 API
            axiosInstance
                .post(`${process.env.BRE_99_URL}`, body)
                .then(async (response) => {
                    res(response);
                })
                .catch((error) => {
                    console.log('***** ERROR in BRE 99 *****')
                    console.log(error)
                    console.log('***************************')
                });
        })
    }


    // application form logic for sms & s3 upload
       createApplicationForm = async (req,id,sendOtp) =>{
 
        try{
 
             const lo_id = req?.user?.id;
           
                        if(!lo_id) throw new Error("NO LO ID FOUND");
           
           
                        const loUser = await prisma.User.findUnique({
                            where:{
                                id:Number(lo_id)
                            }
                        });
           
           
                        if(!loUser) throw new Error("NO Lo Data Found");
                       
            let app = await prisma.applicantDetail.findFirst({
              where: {
                id: Number(id),
              }
            });
 
                let address = await prisma.AddressDetail.findFirst({
                            where:{
                                applicant_id:Number(id)
                            }
                        });
 
 
                let PersonalDetail = await prisma.PersonalDetail.findFirst({
                    where:{
                        applicant_id:Number(app?.id)
                    }
                }) || {};
 
 
                let workIncomeDetails = await prisma.WorkIncomeDetail.findFirst({
                    where:{
                        applicant_id:Number(app?.id)
                    }
                }) || {};
 
 
                app.PersonalDetail = PersonalDetail;
                app.workIncomeDetails = workIncomeDetails;
 
 
            if(app?.ekyc_verified || (app?.ekyc_data !== null && app?.ekyc_data?.err == false)){
 
                let app_copy = structuredClone(app);
 
                app_copy = eKycApplicantdata(app);
 
                let personal = eKycPersonaldata(PersonalDetail);
 
                app_copy = {...app_copy,PersonalDetail:personal};
 
                address = eKycAddressdata(address)
 
            }
 
 
 
                const lead_data = await prisma.Lead.findFirst({
                            where:{
                                id:Number(app?.lead_id)
                            }
                        });
 
 
                const property_data = await prisma.propertyDetail.findFirst({
                    where:{
                        lead_id:Number(app?.lead_id)
                    }
                })
 
                const banking_data = await prisma.BankingDetails.findMany({
                    where:{
                        applicant_id:Number(id)
                    }
                });
 
                const reference_data = await prisma.ReferenceDetails.findFirst({
                    where:{
                        lead_id:Number(app?.lead_id)
                    }
                })
 
 
                let active_banking = banking_data.filter((bank)=>{
                    return (bank?.penny_drop_response?.result && bank?.penny_drop_response?.result?.active !== 'no')
                })
           
           
                        // construct the body for HTML based on the available data;
           
           
                        const applicants = [];
           
                        // sample format to refer ** vighneswar
           
            //               {
            //     name: "VIDYABAI DILIP SURYWANSHI",
            //     photo: "https://example.com/photo1.jpg",
            //     father: "DILIP SURYWANSHI",
            //     husband: "-",
            //     mother: "ANITA",
            //     gender: "Female",
            //     marital: "Married",
            //     dob: "01/01/1980",
            //     religion: "Hindu",
            //     qualification: "Graduate",
            //     occupation: "Self-employed",
            //     contact: "9876543210",
            //     email: "vidya@example.com",
            //     nationality: "Indian"
            //   }
 
 
                    function generateFullName(firstname, middlename, lastname) {
 
           
  const nameParts = [];
 
  if (firstname) nameParts.push(firstname);
  if (middlename) nameParts.push(middlename);
  if (lastname) nameParts.push(lastname);
 
  return nameParts.join(' ').trim();
 
        }
 
           
           
                        let body_obj = {};
           
                        let personal = app?.PersonalDetail
 
                        let work_income = app?.workIncomeDetails;
 
 
                        console.log("WORK INCOME TT",work_income)
 
 
                        // address map function
 
 
                        const mergeAddress = (type) =>{
 
                            let merge = [];
 
                            if(type == "correspondance"){
                               
                                merge.push(address?.additional_flat_no_building_name);
                                merge.push(address?.additional_street_area_locality);
                                merge.push(address?.additional_town);
                                merge.push(address?.additional_landmark);
                                merge.push(address?.additional_city);
                                merge.push(address?.additional_state);
                                merge.push(address?.additional_pincode);
                            }
 
                            const output = merge?.length?merge?.join(' '):"";
 
                            return output;
 
                        }
           
           
                        body_obj.name = generateFullName(app?.first_name,app?.middle_name,app?.last_name);
                        body_obj.father = personal?.father_name;
                        body_obj.mother = personal?.mother_name;
                        body_obj.gender = personal?.gender;
                        body_obj.dob = personal?.date_of_birth?personal?.date_of_birth?.split('-')?.reverse()?.join('-'):"";
                        body_obj.religion = personal?.religion;
                        body_obj.qualification = personal?.qualification;
                        body_obj.contact = personal?.contact;
                        body_obj.nationality = personal?.nationality;
                        body_obj.maritialStatus = personal?.marital_status;
                        body_obj.spouse = personal?.spouse_name;
                        body_obj.occupation = work_income?.profession
                        body_obj.contact = app?.mobile_number
                        body_obj.current_add = address.current_flat_no_building_name
                        body_obj.comm_add = address?.additional_flat_no_building_name || ""
                        body_obj.office_add = work_income.flat_no_building_name
                        body_obj.relation_to_main = personal.relation_with_main_applicant
                        body_obj.family_members = work_income.total_family_number
                        body_obj.dependants = work_income.no_of_dependents
                        body_obj.dec_date = new Date();
                        body_obj.fatca_des = loUser.role
                        body_obj.facta_branch = loUser.branch
                        body_obj.facta_id = loUser.email
                        body_obj.facta_verification_date = new Date();
                        body_obj.ckyc_number = personal.ckyc_number
                        body_obj.pan_number = work_income?.pan_number || ""
                        body_obj.adhaar_number =
  personal?.id_type === "AADHAR"
    ? personal?.id_number?.slice(-4)
    : personal?.selected_address_proof === "AADHAR"
    ? personal?.address_proof_number?.slice(-4)
    : "";
                        body_obj.passport_number = personal.id_type == 'Passport'?personal.id_number:personal.selected_address_proof == 'Passport'?personal?.address_proof_number:''
                        body_obj.dl_number = personal.id_type == 'Driving license'?personal.id_number:personal.selected_address_proof == 'Driving license'?personal?.address_proof_number:''
                        body_obj.voter_number = personal.id_type == 'Voter ID'?personal.id_number:personal.selected_address_proof == 'Voter ID'?personal?.address_proof_number:''
                        body_obj.differently_abled_status = personal?.differently_abled_status || ""
                        body_obj.type_of_impairment = personal?.type_of_impairment || ""
                        body_obj.percentage_of_impairment = personal?.percentage_of_impairment || ""
                        body_obj.udid_number = personal?.udid_number || ""
                        body_obj.gst_number = work_income.gst_number  // real one
                        body_obj.existing_customer = personal?.is_existing_customer || ""
                        body_obj.customer_id = app?.existing_customer_id_number || ""
                        body_obj.tax_address = address?.address_for_tax_purpose || ""
                        body_obj.landmark = address?.current_landmark || ""
                        body_obj.country = "India"
                        body_obj.form_60_61 = ''
                        body_obj.city_of_birth = personal?.city_of_birth || ""
                        body_obj.country_of_birth = "India"
                        body_obj.address_type = address?.current_type_of_residence || ""
                        body_obj.corr_add = mergeAddress("correspondance");
                        body_obj.identification_details = ""
                        body_obj.tax_residency = ""
                        body_obj.tax_identification_number = ""
                        body_obj.requested_loan_amount = lead_data?.applied_amount;
                        body_obj.household_income = work_income.total_household_income
                        body_obj.comfortable_emi = work_income.comfortable_emi
                        body_obj.gst_number = work_income.gst_number
                        body_obj.gst_number = work_income.gst_number
                        body_obj.gst_number = work_income.gst_number
                        body_obj.gst_number = work_income.gst_number
                        body_obj.gst_number = work_income.gst_number
                        body_obj.gst_number = work_income.gst_number
                        body_obj.gst_number = work_income.gst_number
                        body_obj.gst_number = work_income.gst_number
                        body_obj.gst_number = work_income.gst_number
                        body_obj.gst_number = work_income.gst_number
                        body_obj.gst_number = work_income.gst_number
                        body_obj.gst_number = work_income.gst_number
                        body_obj.gst_number = work_income.gst_number
                        body_obj.gst_number = work_income.gst_number
                        body_obj.gst_number = work_income.gst_number
                        body_obj.gst_number = work_income.gst_number
                        body_obj.gst_number = work_income.gst_number
                        body_obj.gst_number = work_income.gst_number
                        body_obj.gst_number = work_income.gst_number
                        body_obj.gst_number = work_income.gst_number
                        body_obj.gst_number = work_income.gst_number
                        body_obj.gst_number = work_income.gst_number
                        body_obj.gst_number = work_income.gst_number
                        body_obj.gst_number = work_income.gst_number
                        body_obj.gst_number = work_income.gst_number
                        body_obj.gst_number = work_income.gst_number
                        body_obj.gst_number = work_income.gst_number
                        body_obj.gst_number = work_income.gst_number
                        body_obj.gst_number = work_income.gst_number
                        body_obj.gst_number = work_income.gst_number
                        body_obj.casteorcat = personal.caste || "",
                        body_obj.stayPeriod = address?.current_no_of_year_residing
           
                        // get photo base 64 ** customer photo
           
                        const customer_photo = app?.document_meta?.customer_photos?.find((photo)=>photo?.active);
           
                        if(customer_photo){
           
                const url = customer_photo?.document_fetch_url;
                           
                  const decodedUrl = decodeURIComponent(url);
                  let key = decodedUrl.split("/").pop();
           
           
                  let queryName = process.env.AWS_UPLOAD_FOLER || "ITRUST-PROD"
           
           
                  const isProd = url.includes(queryName);//"ITRUST-PROD");
           
             
           
                  if (isProd) {
           
                    key = `${queryName}/${key}`//`ITRUST-PROD/${key}`;
           
                  }
           
           
                  // take image from s3 bucket using the key
           
           
           
                        // Define the parameters for calling S3.getObject
                 
                        const params = {
                 
                          Bucket: process.env.S3_BUCKET,
                 
                          Key: key,
                 
                        };
 
                       
                 
                   
                 
                        // Use the AWS SDK to fetch the object from S3
 
 
                        try{
                 
                        const data = await s3Client.send(new GetObjectCommand(params));
                 
                   
                 
                        const objectData = await new Promise((resolve, reject) => {
                 
                          const chunks = [];
                 
                          data.Body.on("data", (chunk) => chunks.push(chunk));
                 
                          data.Body.on("end", () => resolve(Buffer.concat(chunks)));
                 
                          data.Body.on("error", reject);
                 
                        });
 
                       
                 
                   
                 
                        const photo_base_64 =  Buffer.from(objectData).toString("base64");
           
                        body_obj.photoBase64 = photo_base_64 || "";
 
                    }
 
                    catch(err){
                        console.log("ERROR RETRIVING",err)
                         body_obj.photoBase64 =  "";
 
                    }
 
                }
           
           
                        applicants.push(body_obj);
                       
                       
             
 
        let Salutation = "";
 
        if (app?.PersonalDetail?.gender === "Male") {
 
          Salutation = "Mr.";
 
        } else if (app?.PersonalDetail?.gender === "Female") {
 
          Salutation = app?.PersonalDetail?.marital_status ? "Mrs." : "Ms.";
 
        } else if (app?.PersonalDetail?.gender === "Third Gender") {
 
          Salutation = "Mr.";
 
        } else {
 
          Salutation = "Mr.";
 
        }
 
 
        console.log("PROP ",property_data)
           
 
           
              let formData = {
              appDate:new Date().toISOString().split('T')[0],
              dob:app?.date_of_birth,
              type:"New Case",
              applicationNumber: app?.id,
              applicantType:app?.is_primary?"Main Applicant":"Co Applicant",
              branch: loUser?.branch || "",
              loanAmount: lead_data?.applied_amount,
              loanTenure: "",
              loanCategory: lead_data?.loan_type,
              purpose: lead_data?.purpose_of_loan,
              propertyAddress: `${property_data?.plot_house_flat} ${property_data?.project_society_colony} ${property_data?.city} ${property_data?.state} ${property_data?.pincode}`,
              propertyPincode: property_data?.pincode,
              propCity:property_data?.city || "",
              propOwner:app?.is_property_owner || "",
              propertyState: property_data?.state,
              householdIncome: app?.workIncomeDetails?.total_household_income,              
              // add fields here,
              salutaion:Salutation,
              expenses: "20000",
              bankName: active_banking?.[0]?.bank_name || app?.PersonalDetail?.account_aggregator_response_tracking_status?.dataDetails?.[0]?.accounts?.fipName,
              accountNumber: active_banking?.[0]?.account_number || app?.PersonalDetail?.account_aggregator_response_tracking_status?.dataDetails?.[0]?.accounts?.accountNumber,
              dsaName:'',
              employeeCode:loUser?.employee_code,
              dsaCode:'',
              loanAppNumber:lead_data?.id,
              loanAmount:lead_data?.applied_amount,
              applicationDate:'',
              reference1_name:reference_data?.reference_1_full_name,
              reference2_name:reference_data?.reference_2_full_name,
              reference1_contact:reference_data?.reference_1_phone_number,
              reference2_contact:reference_data?.reference_2_phone_number,
              reference1_relation:reference_data?.reference_1_type,
              reference2_relation:reference_data?.reference_2_type,
              relation_with_director:'',
              director_name:'',
              branch_name:loUser?.branch,
              employeeName:loUser?.first_name,
              applicantName:app?.first_name,
        propertyAddress: `${property_data?.plot_house_flat} ${property_data?.project_society_colony} ${property_data?.city}, ${property_data?.state} - ${property_data?.pincode}`,    
            signature:'',
              otp:'',
              dateTime:''
            };
 
            if(!sendOtp || sendOtp == false){    // working signature  ** as per the flow this is trigerred without send otp only after otp verify
 
                const now = new Date();
const istTime = now.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" });
                formData.signature = `${generateFullName(app?.first_name,app?.middle_name,app?.last_name)}\n
                ${istTime}`
 
                formData.otp = app?.application_form_otp;
 
                formData.dateTime = istTime
               
            }
 
            formData = {...formData,...body_obj}
 
            let consoleLog = structuredClone(formData);
 
            delete consoleLog.photoBase64;
 
           
 
            // console.log("DATA SENDING TO RENDER",formData)
 
              // Generate PDF
            //   const browser = await puppeteer.launch({ headless: "new" });
            //   const page = await browser.newPage();
            //   await page.setContent(html, { waitUntil: 'networkidle0' });
            //   const pdfBuffer = await page.pdf({ format: 'A4', printBackground: true });
            //   await browser.close();
           
            const templatePath = path.join('public', 'applicationForm.html');
            const html = await ejs.renderFile(templatePath, formData);
 
            // compress the html before uploading or updating the html data in DB
 
            const compressed = zlib.gzipSync(html);
 
            const compressedBase64 = compressed.toString('base64');
 
              const updatedApp = await prisma.ApplicantDetail.update({
                where:{
                    id:Number(id)
                },
                data:{
                    form_html:compressedBase64
                }
              })
           
           
 
 
            if(sendOtp){
 
               
    const Hashids = require('hashids');
    const hashids = new Hashids('my-salt', 12); // minimum length: 12
 
 
    const encrypted_app_id = hashids.encode(id);
 
 
    const base64Enc = Buffer.from(encrypted_app_id).toString('base64')
 
    // temp local host route to test
 
    const url = `${process.env.PRODUCTION_URL}api/${base64Enc}`;
 
    // const url = `http://itrust.indiashelter.in/login/api/${base64Enc}`;
 
const body = `
  <p>Dear ${app?.first_name},</p>
 
  <p>We are happy to share your application form for your review.</p>
 
  <p>
    <a href="${url}" target="_blank" rel="noopener noreferrer">Click here</a> to view your application.
  </p>
`;
 
 
return {url:url,form:compressedBase64}
 
// return url
 
            };
 
            let pdfBuffer;
 
              const browser = await puppeteer.launch({
    headless: 'new',
  });
              const page = await browser.newPage();
 
              // decompress
 
              const buffer = Buffer.from(app?.form_html, 'base64');
             const decompressed = zlib.gunzipSync(buffer).toString('utf-8');
 
             await page.setContent(decompressed, { waitUntil: 'networkidle0' });
 
             const signatureText = `${generateFullName(app?.first_name,app?.middle_name,app?.last_name)}\n
                ${new Date()}`
 
                await page.evaluate((sig) => {
  const sigEl = document.querySelector('.signature'); // select the span
  if (sigEl) sigEl.textContent = sig;
}, signatureText);
 
// Wait until Puppeteer sees it
await page.waitForSelector('.signature', { visible: true });
 
 
       
            //   await page.evaluateHandle('document.fonts.ready');
               pdfBuffer = await page.pdf({ format: 'A4', printBackground: true });
              await browser.close();
           
           
 
              return({
                message:"Form Created Successfully",
                code:1,
                pdfBuffer:pdfBuffer,
                form_html:compressedBase64,
              })
 
 
 
        }
 
        catch(err){
 
         console.warn("Error creating application form",err);
 
        throw err;
        }
 
    }
 

    createApplicationForm_old = async (req,id,sendOtp) =>{

        try{

             const lo_id = req?.user?.id;
            
                        if(!lo_id) throw new Error("NO LO ID FOUND");
            
            
                        const loUser = await prisma.User.findUnique({
                            where:{
                                id:Number(lo_id)
                            }
                        });
            
            
                        if(!loUser) throw new Error("NO Lo Data Found");
                        
            let app = await prisma.applicantDetail.findFirst({
              where: {
                id: Number(id),
                PersonalDetail: {
                  isNot: null,
                },
              },
              include: {
                PersonalDetail: true, // <- this actually fetches the relation
                workIncomeDetails:true
              },
            });

                let address = await prisma.AddressDetail.findFirst({
                            where:{
                                applicant_id:Number(id)
                            }
                        });


            if(app?.ekyc_verified || (app?.ekyc_data !== null && app?.ekyc_data?.err == false)){

                let app_copy = structuredClone(app);

                app_copy = eKycApplicantdata(app)

                let personal = eKycPersonaldata(app_copy?.PersonalDetail);

                app_copy = {...app_copy,PersonalDetail:personal};

                address = eKycAddressdata(address)

            }



                const lead_data = await prisma.Lead.findFirst({
                            where:{
                                id:Number(app?.lead_id)
                            }
                        });


                const property_data = await prisma.propertyDetail.findFirst({
                    where:{
                        lead_id:Number(app?.lead_id)
                    }
                })

                const banking_data = await prisma.BankingDetails.findMany({
                    where:{
                        applicant_id:Number(id)
                    }
                });

                const reference_data = await prisma.ReferenceDetails.findFirst({
                    where:{
                        lead_id:Number(app?.lead_id)
                    }
                })


                let active_banking = banking_data.filter((bank)=>{
                    return (bank?.penny_drop_response?.result && bank?.penny_drop_response?.result?.active !== 'no')
                })
            
            
                        // construct the body for HTML based on the available data;
            
            
                        const applicants = [];
            
                        // sample format to refer ** vighneswar
            
            //               {
            //     name: "VIDYABAI DILIP SURYWANSHI",
            //     photo: "https://example.com/photo1.jpg",
            //     father: "DILIP SURYWANSHI",
            //     husband: "-",
            //     mother: "ANITA",
            //     gender: "Female",
            //     marital: "Married",
            //     dob: "01/01/1980",
            //     religion: "Hindu",
            //     qualification: "Graduate",
            //     occupation: "Self-employed",
            //     contact: "9876543210",
            //     email: "vidya@example.com",
            //     nationality: "Indian"
            //   }


                    function generateFullName(firstname, middlename, lastname) {

            
  const nameParts = [];

  if (firstname) nameParts.push(firstname);
  if (middlename) nameParts.push(middlename);
  if (lastname) nameParts.push(lastname);

  return nameParts.join(' ').trim();

        }

            
            
                        let body_obj = {};
            
                        let personal = app?.PersonalDetail;

                        let work_income = app?.workIncomeDetails?.[0]

                 // address map function 


                        const mergeAddress = (type) =>{

                            let merge = [];

                            if(type == "correspondance"){
                                
                                merge.push(address?.additional_flat_no_building_name);
                                merge.push(address?.additional_street_area_locality);
                                merge.push(address?.additional_town);
                                merge.push(address?.additional_landmark);
                                merge.push(address?.additional_city);
                                merge.push(address?.additional_state);
                                merge.push(address?.additional_pincode);
                            }

                            const output = merge?.length?merge?.join(' '):"";

                            return output;

                        }
            
          
                        body_obj.name = generateFullName(app?.first_name,app?.middle_name,app?.last_name);
                        body_obj.father = personal?.father_name;
                        body_obj.mother = personal?.mother_name;
                        body_obj.gender = personal?.gender;
                        body_obj.dob = personal?.date_of_birth?personal?.date_of_birth?.split('-')?.reverse()?.join('-'):"";
                        body_obj.religion = personal?.religion;
                        body_obj.qualification = personal?.qualification;
                        body_obj.contact = personal?.contact;
                        body_obj.nationality = personal?.nationality;
                        body_obj.maritialStatus = personal?.marital_status;
                        body_obj.spouse = personal?.spouse_name; 
                        body_obj.occupation = work_income?.profession
                        body_obj.contact = app?.mobile_number
                        body_obj.current_add = address.current_flat_no_building_name
                        body_obj.comm_add = address?.additional_flat_no_building_name || ""
                        body_obj.office_add = work_income.flat_no_building_name
                        body_obj.relation_to_main = personal.relation_with_main_applicant
                        body_obj.family_members = work_income.total_family_number
                        body_obj.dependants = work_income.no_of_dependents
                        body_obj.dec_date = new Date();
                        body_obj.fatca_des = loUser.role
                        body_obj.facta_branch = loUser.branch
                        body_obj.facta_id = loUser.email
                        body_obj.facta_verification_date = new Date();
                        body_obj.ckyc_number = personal.ckyc_number
                        body_obj.pan_number = work_income?.pan_number || ""
                                   body_obj.adhaar_number =
  personal?.id_type === "AADHAR"
    ? personal?.id_number?.slice(-4)
    : personal?.selected_address_proof === "AADHAR"
    ? personal?.address_proof_number?.slice(-4)
    : "";
                        body_obj.passport_number = personal.id_type == 'Passport'?personal.id_number:personal.selected_address_proof == 'Passport'?personal?.address_proof_number:''
                        body_obj.dl_number = personal.id_type == 'Driving license'?personal.id_number:personal.selected_address_proof == 'Driving license'?personal?.address_proof_number:''
                        body_obj.voter_number = personal.id_type == 'Voter ID'?personal.id_number:personal.selected_address_proof == 'Voter ID'?personal?.address_proof_number:''
                        body_obj.gst_number = work_income.gst_number  // real one
                        body_obj.existing_customer = personal?.is_existing_customer || ""
                        body_obj.customer_id = app?.existing_customer_id_number || ""
                        body_obj.tax_address = address?.address_for_tax_purpose || ""
                        body_obj.landmark = address?.current_landmark || ""
                        body_obj.country = "India"
                        body_obj.form_60_61 = ''
                        body_obj.city_of_birth = personal?.city_of_birth || ""
                        body_obj.country_of_birth = "India"
                        body_obj.address_type = address?.current_type_of_residence || ""
                        body_obj.corr_add = mergeAddress("correspondance");
                        body_obj.identification_details = ""
                        body_obj.tax_residency = ""
                        body_obj.tax_identification_number = ""
                        body_obj.requested_loan_amount = lead_data?.applied_amount;
                        body_obj.household_income = work_income.total_household_income
                        body_obj.comfortable_emi = work_income.comfortable_emi
                        body_obj.gst_number = work_income.gst_number
                        body_obj.gst_number = work_income.gst_number
                        body_obj.gst_number = work_income.gst_number
                        body_obj.gst_number = work_income.gst_number
                        body_obj.gst_number = work_income.gst_number
                        body_obj.gst_number = work_income.gst_number
                        body_obj.gst_number = work_income.gst_number
                        body_obj.gst_number = work_income.gst_number
                        body_obj.gst_number = work_income.gst_number
                        body_obj.gst_number = work_income.gst_number
                        body_obj.gst_number = work_income.gst_number
                        body_obj.gst_number = work_income.gst_number
                        body_obj.gst_number = work_income.gst_number
                        body_obj.gst_number = work_income.gst_number
                        body_obj.gst_number = work_income.gst_number
                        body_obj.gst_number = work_income.gst_number
                        body_obj.gst_number = work_income.gst_number
                        body_obj.gst_number = work_income.gst_number
                        body_obj.gst_number = work_income.gst_number
                        body_obj.gst_number = work_income.gst_number
                        body_obj.gst_number = work_income.gst_number
                        body_obj.gst_number = work_income.gst_number
                        body_obj.gst_number = work_income.gst_number
                        body_obj.gst_number = work_income.gst_number
                        body_obj.gst_number = work_income.gst_number
                        body_obj.gst_number = work_income.gst_number
                        body_obj.gst_number = work_income.gst_number
                        body_obj.gst_number = work_income.gst_number
                        body_obj.gst_number = work_income.gst_number
                        body_obj.gst_number = work_income.gst_number
                        body_obj.casteorcat = personal.caste || "",
                        body_obj.stayPeriod = address?.current_no_of_year_residing
                        

                                                



            
                        // get photo base 64 ** customer photo
            
                        const customer_photo = app?.document_meta?.customer_photos?.find((photo)=>photo?.active);
            
                        if(customer_photo){
            
                const url = customer_photo?.document_fetch_url;
                            
                  const decodedUrl = decodeURIComponent(url);
                  let key = decodedUrl.split("/").pop();
            
            
                  let queryName = process.env.AWS_UPLOAD_FOLER || "ITRUST-PROD" 
            
            
                  const isProd = url.includes(queryName);//"ITRUST-PROD");
            
             
            
                  if (isProd) {
            
                    key = `${queryName}/${key}`//`ITRUST-PROD/${key}`;
            
                  }
            
            
                  // take image from s3 bucket using the key
            
            
            
                        // Define the parameters for calling S3.getObject
                  
                        const params = {
                  
                          Bucket: process.env.S3_BUCKET,
                  
                          Key: key,
                  
                        };

                        
                  
                   
                  
                        // Use the AWS SDK to fetch the object from S3


                        try{
                  
                        const data = await s3Client.send(new GetObjectCommand(params));
                  
                   
                  
                        const objectData = await new Promise((resolve, reject) => {
                  
                          const chunks = [];
                  
                          data.Body.on("data", (chunk) => chunks.push(chunk));
                  
                          data.Body.on("end", () => resolve(Buffer.concat(chunks)));
                  
                          data.Body.on("error", reject);
                  
                        });

                        
                  
                   
                  
                        const photo_base_64 =  Buffer.from(objectData).toString("base64");
                        console.log("PHOTPO",photo_base_64)
            
                        body_obj.photoBase64 = photo_base_64 || "";

                    }

                    catch(err){
                        console.log("ERROR RETRIVING",err)
                         body_obj.photoBase64 =  "";

                    }

                }
            
            
                        applicants.push(body_obj);
                       
                        
             

        let Salutation = "";

        if (app?.PersonalDetail?.gender === "Male") {

          Salutation = "Mr.";

        } else if (app?.PersonalDetail?.gender === "Female") {

          Salutation = app?.PersonalDetail?.marital_status ? "Mrs." : "Ms.";

        } else if (app?.PersonalDetail?.gender === "Third Gender") {

          Salutation = "Mr.";

        } else {

          Salutation = "Mr.";

        }
            
                    
        let formData = {
              appDate:new Date().toISOString().split('T')[0],
              dob:app?.date_of_birth,
              type:"New Case",
              applicationNumber: app?.id,
              applicantType:app?.is_primary?"Main Applicant":"Co Applicant",
              branch: loUser?.branch || "",
              loanAmount: lead_data?.applied_amount,
              loanTenure: "",
              loanCategory: lead_data?.loan_type,
              purpose: lead_data?.purpose_of_loan,
               propertyAddress: `${property_data?.plot_house_flat} ${property_data?.project_society_colony} ${property_data?.city}, ${property_data?.state} - ${property_data?.pincode}`,
              propertyPincode: property_data?.pincode,
              propCity:property_data?.city || "",
              propOwner:app?.is_property_owner || "",
              propertyState: property_data?.state,
              householdIncome: app?.workIncomeDetails?.total_household_income,              
              // add fields here,
              salutaion:Salutation,
              expenses: "20000",
              bankName: active_banking?.[0]?.bank_name || app?.PersonalDetail?.account_aggregator_response_tracking_status?.dataDetails?.[0]?.accounts?.fipName,
              accountNumber: active_banking?.[0]?.account_number || app?.PersonalDetail?.account_aggregator_response_tracking_status?.dataDetails?.[0]?.accounts?.accountNumber,
              dsaName:'',
              employeeCode:loUser?.employee_code,
              dsaCode:'',
              loanAppNumber:lead_data?.id,
              loanAmount:lead_data?.applied_amount,
              applicationDate:'',
              reference1_name:reference_data?.reference_1_full_name,
              reference2_name:reference_data?.reference_2_full_name,
              reference1_contact:reference_data?.reference_1_phone_number,
              reference2_contact:reference_data?.reference_2_phone_number,
              reference1_relation:reference_data?.reference_1_type,
              reference2_relation:reference_data?.reference_2_type,
              relation_with_director:'',
              director_name:'',
              branch_name:loUser?.branch,
              employeeName:loUser?.first_name,
              applicantName:app?.first_name,
 propertyAddress: `${property_data?.plot_house_flat} ${property_data?.project_society_colony} ${property_data?.city}, ${property_data?.state} - ${property_data?.pincode}`,    
            signature:'',
               otp:'',
              dateTime:''
            };

            if(!sendOtp || sendOtp == false){    // working signature  ** as per the flow this is trigerred without send otp only after otp verify

       const now = new Date();
const istTime = now.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" });
                formData.signature = `${generateFullName(app?.first_name,app?.middle_name,app?.last_name)}\n
                ${istTime}`

                formData.otp = app?.application_form_otp;

                formData.dateTime = istTime;
                
            }

            formData = {...formData,...body_obj}
            

            // console.log("DATA SENDING TO RENDER",formData)

              // Generate PDF
            //   const browser = await puppeteer.launch({ headless: "new" });
            //   const page = await browser.newPage();
            //   await page.setContent(html, { waitUntil: 'networkidle0' });
            //   const pdfBuffer = await page.pdf({ format: 'A4', printBackground: true });
            //   await browser.close();
            
            const templatePath = path.join('public', 'applicationForm.html');
            const html = await ejs.renderFile(templatePath, formData);

            // compress the html before uploading or updating the html data in DB

            const compressed = zlib.gzipSync(html);

            const compressedBase64 = compressed.toString('base64');

              const updatedApp = await prisma.ApplicantDetail.update({
                where:{
                    id:Number(id)
                },
                data:{
                    form_html:compressedBase64
                }
              })
            
            


            if(sendOtp){

                
    const Hashids = require('hashids');
    const hashids = new Hashids('my-salt', 12); // minimum length: 12


    const encrypted_app_id = hashids.encode(id);


    const base64Enc = Buffer.from(encrypted_app_id).toString('base64')

    // temp local host route to test

     const url = `${process.env.PRODUCTION_URL}api/${base64Enc}`;

    //const url = `http://itrust.indiashelter.in/login/api/f/${base64Enc}`;

const body = `
  <p>Dear ${app?.first_name},</p>

  <p>We are happy to share your application form for your review.</p>

  <p>
    <a href="${url}" target="_blank" rel="noopener noreferrer">Click here</a> to view your application.
  </p>
`;


return {url:url,form:compressedBase64}

// return url

            };

            let pdfBuffer;

const browser = await getBrowser();
              const page = await browser.newPage();

              // decompress

              const buffer = Buffer.from(app?.form_html, 'base64');
             const decompressed = zlib.gunzipSync(buffer).toString('utf-8');

            await page.setContent(decompressed, { waitUntil: 'networkidle0' });

             const signatureText = `${generateFullName(app?.first_name,app?.middle_name,app?.last_name)}\n
                ${new Date()}`

                await page.evaluate((sig) => {
  const sigEl = document.querySelector('.signature'); // select the span
  if (sigEl) sigEl.textContent = sig;
}, signatureText);

// Wait until Puppeteer sees it
await page.waitForSelector('.signature', { visible: true });

               pdfBuffer = await page.pdf({ format: 'A4', printBackground: true });
              await browser.close();
            
            

              return({
                message:"Form Created Successfully",
                code:1,
                pdfBuffer:pdfBuffer,
                form_html:compressedBase64
              })



        }

        catch(err){

         console.warn("Error creating application form",err);

        throw err;
        }

    }

    // Penny Drop
    generatePennyDropToken = () => {
        return new Promise(async (resolve, reject) => {
            try {
                const response = await axios.post(process.env.PENNY_DROP_TOKEN_URL, {
                    username: process.env.PENNY_DROP_TOKEN_USERNAME,
                    password: process.env.PENNY_DROP_TOKEN_PASSWORD
                }, {
                    headers: {
                        "Accept-Language": "en-US,en;q=0.8"
                    }
                });
                const access_token = response.data.id;
                resolve(access_token);
            } catch (error) {
                console.log('***** ERROR in Penny Drop Token *****');
                console.log(error);
                console.log('***************************');
                reject(error);
            }
        });
    }
   
    // // Penny Drop API
    penny_drop_api = (access_token, penny_drop_body) => {

        const axiosInstance = axios.create();

        axiosInstance.interceptors.request.use(async(config) => {
            try{
                const data = {
                    timestamp       : new Date(),
                    endpoint        : config.url,
                    method          : config.method,
                   
                    dump            : config.data,
                }
                const APILog = await prisma.PennyDropRequestLog.create({
                    data: data
                })
                  imoniter.insertdataimoniter('PennyDropRequestLog', APILog)
                config.log = APILog;
                return await config;
            }catch(error){
                console.log('Error occured in logging outgoing request to Penny Drop API: ', error);
                return Promise.reject(error);
            }
            return config;
        });

        axiosInstance.interceptors.response.use(async (response) => {
            try{
                const data = {
                    timestamp               :   new Date(),
                    endpoint                :   response.config.url,
                    method                  :   response.config.method,
                   
                    dump                    :   response.data,
                    requestLogId            :   Number(response.config.log.id)
                }
                const APILog = await prisma.PennyDropResponseLog.create({
                    data: data
                })
                  imoniter.insertdataimoniter('PennyDropResponseLog', APILog)

                return await response;
               
            }catch(error){
                console.log('Error occured in logging incoming response from Penny Drop API: ', error);
                return Promise.reject(error);
            }
        }, async (error) => {
            // Handle error response and log it
            try {
                const data = {
                    timestamp       :   new Date(),
                    endpoint        :   error.response.config.url,
                    method          :   error.response.config.method,
                    dump            :   error.response.data,
                    requestLogId    :   Number(error.response.config.log.id)
                }
                await prisma.PennyDropResponseLog.create({
                    data: data
                })
                  imoniter.insertdataimoniter('PennyDropResponseLog', data)
            } catch (logError) {
                console.log('Error occured in logging incoming response from Penny Drop API: ', error);
            }
            return Promise.reject(error);
        });

        // Penny Drop PROMISE
        return new Promise(function(res){
            // Trigger Penny Drop API
            axiosInstance.post(
                `${process.env.PENNY_DROP_URL}`,
                penny_drop_body,{
                    headers: {
                        "Authorization": access_token ,
                        "Content-Type": "application/json",
                    }
                }
            ).then((response) => {
                res(response)
            })
            .catch(async (error) => {
                console.log('***** ERROR in Penny Drop API *****')
                console.log(error)
                console.log('***************************')
                res(error)
            });
        })
    }


        // Penny Drop API Hyperverge
        penny_drop_api_ = (penny_drop_body) => {

            const axiosInstance = axios.create();
   
            axiosInstance.interceptors.request.use(async(config) => {
                console.log("?? ~ APIMaster ~ axiosInstance.interceptors.request.use ~ config:", config)
                try{
                    const data = {
                        timestamp       : new Date(),
                        endpoint        : config.url,
                        method          : config.method,
   
                        dump            : config.data,
                    }
                    const APILog = await prisma.PennyDropRequestLog.create({
                        data: data
                    })
                      imoniter.insertdataimoniter('PennyDropRequestLog', APILog)
                    config.log = APILog;
                    return await config;
                }catch(error){
                    console.log('Error occured in logging outgoing request to Penny Drop API: ', error);
                    return Promise.reject(error);
                }
                return config;
            });
   
            axiosInstance.interceptors.response.use(async (response) => {
                console.log("?? ~ APIMaster ~ axiosInstance.interceptors.response.use ~ response:", response)
                try{
                    const data = {
                        timestamp               :   new Date(),
                        endpoint                :   response.config.url,
                        method                  :   response.config.method,
   
                        dump                    :   response.data,
                        requestLogId            :   Number(response.config.log.id)
                    }
                    const APILog = await prisma.PennyDropResponseLog.create({
                        data: data
                    })
   
                      imoniter.insertdataimoniter('PennyDropResponseLog', APILog)
                    return await response;
   
                }catch(error){
                    console.log('Error occured in logging incoming response from Penny Drop API: ', error);
                    return Promise.reject(error);
                }
            }, async (error) => {
                // Handle error response and log it
                try {
                    const data = {
                        timestamp       :   new Date(),
                        endpoint        :   error.response.config.url,
                        method          :   error.response.config.method,
                        dump            :   error.response.data,
                        requestLogId    :   Number(error.response.config.log.id)
                    }
                    await prisma.PennyDropResponseLog.create({
                        data: data
                    })
                      imoniter.insertdataimoniter('PennyDropResponseLog', data)
                } catch (logError) {
                    console.log('Error occured in logging incoming response from Penny Drop API: ', error);
                }
                return Promise.reject(error);
            });
   
            // Penny Drop PROMISE
            return new Promise(function(res){
                // Trigger Penny Drop API
                axiosInstance.post(
                    `${process.env.PENNY_DROP_HYPERVERGE_URL}`,
                    penny_drop_body,{
                        headers: {
                            "appId": process.env.appId_DL,
                            "transactionId": "ABC8654" ,
                            "appKey":process.env.appKey_DL,
                            "Content-Type": "application/json",
                        }
                    }
                ).then((response) => {
                    res(response)
                })
                .catch(async (error) => {
                    console.log('***** ERROR in Penny Drop API *****')
                    console.log(error)
                    console.log('***************************')
                    res(error)
                });
            })
        }


    // Account Aggregator - Initiate By Phone
    acc_agg_initiate_by_phone_api = (body) => {

        const axiosInstance = axios.create();

        axiosInstance.interceptors.request.use(async(config) => {
            try{
                const data = {
                    timestamp       : new Date(),
                    endpoint        : config.url,
                    method          : config.method,
                   
                    dump            : config.data,
                }
                const APILog = await prisma.AccountAggregatorRequestLog.create({
                    data: data
                })
                  imoniter.insertdataimoniter('AccountAggregatorRequestLog', APILog)
                config.log = APILog;
                return await config;
            }catch(error){
                console.log('Error occured in logging outgoing request to Account Aggregator API: ', error);
                return Promise.reject(error);
            }
            return config;
        });

        axiosInstance.interceptors.response.use(async (response) => {
            try{
                const data = {
                    timestamp               :   new Date(),
                    endpoint                :   response.config.url,
                    method                  :   response.config.method,
                   
                    dump                    :   response.data,
                    requestLogId            :   Number(response.config.log.id)
                }
                const APILog = await prisma.AccountAggregatorResponseLog.create({
                    data: data
                })

                  imoniter.insertdataimoniter('AccountAggregatorResponseLog', APILog)

                return await response;
               
            }catch(error){
                console.log('Error occured in logging incoming response from Account Aggregator API: ', error);
                return Promise.reject(error);
            }
        }, async (error) => {
            // Handle error response and log it
            try {
                const data = {
                    timestamp       :   new Date(),
                    endpoint        :   error.response.config.url,
                    method          :   error.response.config.method,
                    dump            :   error.response.data,
                    requestLogId    :   Number(error.response.config.log.id)
                }
                await prisma.AccountAggregatorResponseLog.create({
                    data: data
                })
                  imoniter.insertdataimoniter('AccountAggregatorResponseLog', data)
            } catch (logError) {
                console.log('Error occured in logging incoming response from Account Aggregator API: ', error);
            }
            return Promise.reject(error);
        });

        // Penny Drop PROMISE
        return new Promise(function(res,rej){
            // Trigger Penny Drop API
            axiosInstance.post(
                `${process.env.ACCOUNT_AGGREGATOR_INITIATE_BY_PHONE_URL}`,
                body,
                {
                    headers: {
                        "API_KEY": `${process.env.ACCOUNT_AGGREGATOR_API_KEY}`,
                    }
                }
            ).then((response) => {
                res(response)
            })
            .catch(async (error) => {
                console.log('***** ERROR in Account Aggregator API *****')
                console.log(error)
                console.log('***************************');
                rej(error);
            });
        })
    }

    // Account Aggregator - Redirect URL
    acc_agg_regenerate_redirection_api = (body) => {

        const axiosInstance = axios.create();

        axiosInstance.interceptors.request.use(async(config) => {
            try{
                const data = {
                    timestamp       : new Date(),
                    endpoint        : config.url,
                    method          : config.method,
                   
                    dump            : config.data,
                }
                const APILog = await prisma.AccountAggregatorRequestLog.create({
                    data: data
                })
                  imoniter.insertdataimoniter('AccountAggregatorRequestLog', APILog)
                config.log = APILog;
                return await config;
            }catch(error){
                console.log('Error occured in logging outgoing request to Account Aggregator API: ', error);
                return Promise.reject(error);
            }
            return config;
        });

        axiosInstance.interceptors.response.use(async (response) => {
            try{
                const data = {
                    timestamp               :   new Date(),
                    endpoint                :   response.config.url,
                    method                  :   response.config.method,
                   
                    dump                    :   response.data,
                    requestLogId            :   Number(response.config.log.id)
                }
                const APILog = await prisma.AccountAggregatorResponseLog.create({
                    data: data
                })
                  imoniter.insertdataimoniter('AccountAggregatorResponseLog', APILog)

                return await response;
               
            }catch(error){
                console.log('Error occured in logging incoming response from Account Aggregator API: ', error);
                return Promise.reject(error);
            }
        }, async (error) => {
            // Handle error response and log it
            try {
                const data = {
                    timestamp       :   new Date(),
                    endpoint        :   error.response.config.url,
                    method          :   error.response.config.method,
                    dump            :   error.response.data,
                    requestLogId    :   Number(error.response.config.log.id)
                }
                await prisma.AccountAggregatorResponseLog.create({
                    data: data
                })
                  imoniter.insertdataimoniter('AccountAggregatorResponseLog', data)
            } catch (logError) {
                console.log('Error occured in logging incoming response from Account Aggregator API: ', error);
            }
            return Promise.reject(error);
        });

        return new Promise(function(res){
            axiosInstance.post(
                `${process.env.ACCOUNT_AGGREGATOR_REGENERATE_REDIRECTION_URL}`,
                body,
                {
                    headers: {
                        "API_KEY": `${process.env.ACCOUNT_AGGREGATOR_API_KEY}`,
                    }
                }
            ).then((response) => {
                res(response)
            })
            .catch(async (error) => {
                console.log('***** ERROR in Account Aggregator Regenerate Redirection API *****')
                console.log(error)
                console.log('***************************')
            });
        })
    }

    // Account Aggregator - Get Tracking Status
    acc_agg_get_tracking_status_api = async (body) => {

        const axiosInstance = axios.create();

        // axiosInstance.interceptors.request.use(async(config) => {
        //     try{
        //         const data = {
        //             timestamp       : new Date(),
        //             endpoint        : config.url,
        //             method          : config.method,
                   
        //             dump            : config.data,
        //         }
        //         const APILog = await prisma.AccountAggregatorRequestLog.create({
        //             data: data
        //         })
        //           imoniter.insertdataimoniter('AccountAggregatorRequestLog', APILog)
        //         config.log = APILog;
        //         return await config;
        //     }catch(error){
        //         console.log('Error occured in logging outgoing request to Account Aggregator API: ', error);
        //         return Promise.reject(error);
        //     }
        //     return config;
        // });

        // axiosInstance.interceptors.response.use(async (response) => {
        //     try{
        //         const data = {
        //             timestamp               :   new Date(),
        //             endpoint                :   response.config.url,
        //             method                  :   response.config.method,
                   
        //             dump                    :   response.data,
        //             requestLogId            :   Number(response.config.log.id)
        //         }
        //         const APILog = await prisma.AccountAggregatorResponseLog.create({
        //             data: data
        //         })
        //           imoniter.insertdataimoniter('AccountAggregatorResponseLog', APILog)

        //         return await response;
               
        //     }catch(error){
        //         console.log('Error occured in logging incoming response from Account Aggregator API: ', error);
        //         return Promise.reject(error);
        //     }
        // }, async (error) => {
        //     // Handle error response and log it
        //     try {
        //         const data = {
        //             timestamp       :   new Date(),
        //             endpoint        :   error.response.config.url,
        //             method          :   error.response.config.method,
        //             dump            :   error.response.data,
        //             requestLogId    :   Number(error.response.config.log.id)
        //         }
        //         await prisma.AccountAggregatorResponseLog.create({
        //             data: data
        //         })
        //           imoniter.insertdataimoniter('AccountAggregatorResponseLog', data)
        //     } catch (logError) {
        //         console.log('Error occured in logging incoming response from Account Aggregator API: ', error);
        //     }
        //     return Promise.reject(error);
        // });

        return new Promise(function(res){
            axiosInstance.get(
                `${process.env.ACCOUNT_AGGREGATOR_GET_TRACKING_STATUS_URL}?trackingId=${body.trackingId}&referenceId=${body.referenceId}`,
                {
                    headers: {
                        "API_KEY": `${process.env.ACCOUNT_AGGREGATOR_API_KEY}`,
                    }
                }
            ).then((response) => {
                res(response)
            })
            .catch(async (error) => {
                console.log('***** ERROR in Account Aggregator Tracking Status API *****')
                console.log(error)
                console.log('***************************')
            });
        })

    }

    // Account Aggregator - Get JSON DATA Status
    acc_agg_get_json_data_api = (body) => {

        const axiosInstance = axios.create();

        axiosInstance.interceptors.request.use(async(config) => {
            try{
                const data = {
                    timestamp       : new Date(),
                    endpoint        : config.url,
                    method          : config.method,
                   
                    dump            : config.data,
                }
                const APILog = await prisma.AccountAggregatorRequestLog.create({
                    data: data
                })
                  imoniter.insertdataimoniter('AccountAggregatorRequestLog', APILog)
                config.log = APILog;
                return await config;
            }catch(error){
                console.log('Error occured in logging outgoing request to Account Aggregator API: ', error);
                return Promise.reject(error);
            }
            return config;
        });

        axiosInstance.interceptors.response.use(async (response) => {
            try{
                const data = {
                    timestamp               :   new Date(),
                    endpoint                :   response.config.url,
                    method                  :   response.config.method,
                   
                    dump                    :   response.data,
                    requestLogId            :   Number(response.config.log.id)
                }
                const APILog = await prisma.AccountAggregatorResponseLog.create({
                    data: data
                })
                   imoniter.insertdataimoniter('AccountAggregatorResponseLog', APILog)
                return await response;
               
            }catch(error){
                console.log('Error occured in logging incoming response from Account Aggregator API: ', error);
                return Promise.reject(error);
            }
        }, async (error) => {
            // Handle error response and log it
            try {
                const data = {
                    timestamp       :   new Date(),
                    endpoint        :   error.response.config.url,
                    method          :   error.response.config.method,
                    dump            :   error.response.data,
                    requestLogId    :   Number(error.response.config.log.id)
                }
                await prisma.AccountAggregatorResponseLog.create({
                    data: data
                })
                  imoniter.insertdataimoniter('AccountAggregatorResponseLog', data)
            } catch (logError) {
                console.log('Error occured in logging incoming response from Account Aggregator API: ', error);
            }
            return Promise.reject(error);
        });

        return new Promise(function(res){
            axiosInstance.get(
                `${process.env.ACCOUNT_AGGREGATOR_GET_JSON_DATA_URL}?trackingId=${body.trackingId}&referenceId=${body.referenceId}`,
                {
                    headers: {
                        "API_KEY": `${process.env.ACCOUNT_AGGREGATOR_API_KEY}`,
                    }
                }
            ).then((response) => {
                res(response)
            })
            .catch(async (error) => {
                console.log('***** ERROR in Account Aggregator Get Json Data API *****')
                console.log(error)
                console.log('***************************')
            });
        })
    }

    // Account Aggregator - Get PDF DATA Status
    acc_agg_get_pdf_data_api = (body) => {

        const axiosInstance = axios.create();

        axiosInstance.interceptors.request.use(async(config) => {
            try{
                const data = {
                    timestamp       : new Date(),
                    endpoint        : config.url,
                    method          : config.method,
                   
                    dump            : config.data,
                }
                const APILog = await prisma.AccountAggregatorRequestLog.create({
                    data: data
                })
                  imoniter.insertdataimoniter('AccountAggregatorRequestLog', APILog)
                config.log = APILog;
                return await config;
            }catch(error){
                console.log('Error occured in logging outgoing request to Account Aggregator API: ', error);
                return Promise.reject(error);
            }
            return config;
        });

        axiosInstance.interceptors.response.use(async (response) => {
            try{
                const data = {
                    timestamp               :   new Date(),
                    endpoint                :   response.config.url,
                    method                  :   response.config.method,
                   
                    dump                    :   {response: "Due to limitations of Postgresql to not allow binary data we are not storing this data however the response code is: "+response.status},
                    requestLogId            :   Number(response.config.log.id)
                }
                const APILog = await prisma.AccountAggregatorResponseLog.create({
                    data: data
                })
                  imoniter.insertdataimoniter('AccountAggregatorResponseLog', APILog)

                return await response;
               
            }catch(error){
                console.log('Error occured in logging incoming response from Account Aggregator API: ', error);
                return Promise.reject(error);
            }
        }, async (error) => {
            // Handle error response and log it
            try {
                const data = {
                    timestamp       :   new Date(),
                    endpoint        :   error.response.config.url,
                    method          :   error.response.config.method,
                    dump            :   error.response.data,
                    requestLogId    :   Number(error.response.config.log.id)
                }
                await prisma.AccountAggregatorResponseLog.create({
                    data: data
                })
                  imoniter.insertdataimoniter('AccountAggregatorResponseLog', data)
            } catch (logError) {
                console.log('Error occured in logging incoming response from Account Aggregator API: ', error);
            }
            return Promise.reject(error);
        });

        return new Promise(function(res){
            axiosInstance.get(
                `${process.env.ACCOUNT_AGGREGATOR_GET_PDF_DATA_URL}?trackingId=${body.trackingId}&referenceId=${body.referenceId}`,
                {
                    headers: {
                        "API_KEY": `${process.env.ACCOUNT_AGGREGATOR_API_KEY}`,
                    }
                }
            ).then((response) => {
                res(response)
            })
            .catch(async (error) => {
                console.log('***** ERROR in Account Aggregator Get PDF Data API *****')
                console.log(error)
                console.log('***************************')
            });
        })
    }

    // Account Aggregator - Get Excel DATA Status
    acc_agg_get_excel_data_api = (body) => {

        const axiosInstance = axios.create();

        axiosInstance.interceptors.request.use(async(config) => {
            try{
                const data = {
                    timestamp       : new Date(),
                    endpoint        : config.url,
                    method          : config.method,
                   
                    dump            : config.data,
                }
                const APILog = await prisma.AccountAggregatorRequestLog.create({
                    data: data
                })
                  imoniter.insertdataimoniter('AccountAggregatorRequestLog', APILog)
                config.log = APILog;
                return await config;
            }catch(error){
                console.log('Error occured in logging outgoing request to Account Aggregator API: ', error);
                return Promise.reject(error);
            }
            return config;
        });

        axiosInstance.interceptors.response.use(async (response) => {
            try{
                const data = {
                    timestamp               :   new Date(),
                    endpoint                :   response.config.url,
                    method                  :   response.config.method,
                   
                    dump                    :   response.data,
                    requestLogId            :   Number(response.config.log.id)
                }
                const APILog = await prisma.AccountAggregatorResponseLog.create({
                    data: data
                })
                  imoniter.insertdataimoniter('AccountAggregatorResponseLog', APILog)

                return await response;
               
            }catch(error){
                console.log('Error occured in logging incoming response from Account Aggregator API: ', error);
                return Promise.reject(error);
            }
        }, async (error) => {
            // Handle error response and log it
            try {
                const data = {
                    timestamp       :   new Date(),
                    endpoint        :   error.response.config.url,
                    method          :   error.response.config.method,
                    dump            :   error.response.data,
                    requestLogId    :   Number(error.response.config.log.id)
                }
                await prisma.AccountAggregatorResponseLog.create({
                    data: data
                })
                  imoniter.insertdataimoniter('AccountAggregatorResponseLog', data)
            } catch (logError) {
                console.log('Error occured in logging incoming response from Account Aggregator API: ', error);
            }
            return Promise.reject(error);
        });

        return new Promise(function(res){
            axiosInstance.get(
                `${process.env.ACCOUNT_AGGREGATOR_GET_EXCEL_DATA_URL}?trackingId=${body.trackingId}&referenceId=${body.referenceId}`,
                {
                    headers: {
                        "API_KEY": `${process.env.ACCOUNT_AGGREGATOR_API_KEY}`,
                    }
                }
            ).then((response) => {
                res(response)
            })
            .catch(async (error) => {
                console.log('***** ERROR in Account Aggregator Fetch Analytics JSON API *****')
                console.log(error)
                console.log('***************************')
            });
        })
    }

    // Account Aggregator - Fetch Analytics JSON DATA Status
    acc_agg_fetch_analytics_json_data_api = (body) => {

        const axiosInstance = axios.create();

        axiosInstance.interceptors.request.use(async(config) => {
            try{
                const data = {
                    timestamp       : new Date(),
                    endpoint        : config.url,
                    method          : config.method,
                   
                    dump            : config.data,
                }
                const APILog = await prisma.AccountAggregatorRequestLog.create({
                    data: data
                })
                  imoniter.insertdataimoniter('AccountAggregatorRequestLog', APILog)
                config.log = APILog;
                return await config;
            }catch(error){
                console.log('Error occured in logging outgoing request to Account Aggregator API: ', error);
                return Promise.reject(error);
            }
            return config;
        });

        axiosInstance.interceptors.response.use(async (response) => {
            try{
                const data = {
                    timestamp               :   new Date(),
                    endpoint                :   response.config.url,
                    method                  :   response.config.method,
                   
                    dump                    :   response.data,
                    requestLogId            :   Number(response.config.log.id)
                }
                const APILog = await prisma.AccountAggregatorResponseLog.create({
                    data: data
                })
                  imoniter.insertdataimoniter('AccountAggregatorResponseLog', APILog)

                return await response;
               
            }catch(error){
                console.log('Error occured in logging incoming response from Account Aggregator API: ', error);
                return Promise.reject(error);
            }
        }, async (error) => {
            // Handle error response and log it
            try {
                const data = {
                    timestamp       :   new Date(),
                    endpoint        :   error.response.config.url,
                    method          :   error.response.config.method,
                    dump            :   error.response.data,
                    requestLogId    :   Number(error.response.config.log.id)
                }
                await prisma.AccountAggregatorResponseLog.create({
                    data: data
                })
                  imoniter.insertdataimoniter('AccountAggregatorResponseLog', data)
            } catch (logError) {
                console.log('Error occured in logging incoming response from Account Aggregator API: ', error);
            }
            return Promise.reject(error);
        });

        return new Promise(function(res){
            axiosInstance.get(
                `${process.env.ACCOUNT_AGGREGATOR_FETCH_ANALYTICS_JSON_URL}?trackingId=${body.trackingId}&referenceId=${body.referenceId}`,
                {
                    headers: {
                        "API_KEY": `${process.env.ACCOUNT_AGGREGATOR_API_KEY}`,
                    }
                }
            ).then((response) => {
                res(response)
            })
            .catch(async (error) => {
                console.log('***** ERROR in Account Aggregator Fetch Analytics JSON API *****')
                console.log(error)
                console.log('***************************')
            });
        })
    }
   
    // Account Aggregator - Fetch Analytics EXCEL DATA Status
    acc_agg_fetch_analytics_excel_data_api = (body) => {

        const axiosInstance = axios.create();

        axiosInstance.interceptors.request.use(async(config) => {
            try{
                const data = {
                    timestamp       : new Date(),
                    endpoint        : config.url,
                    method          : config.method,
                   
                    dump            : config.data,
                }
                const APILog = await prisma.AccountAggregatorRequestLog.create({
                    data: data
                })
                  imoniter.insertdataimoniter('AccountAggregatorRequestLog', APILog)
                config.log = APILog;
                return await config;
            }catch(error){
                console.log('Error occured in logging outgoing request to Account Aggregator API: ', error);
                return Promise.reject(error);
            }
            return config;
        });

        axiosInstance.interceptors.response.use(async (response) => {
            try{
                const data = {
                    timestamp               :   new Date(),
                    endpoint                :   response.config.url,
                    method                  :   response.config.method,
                   
                    dump                    :   response.data,
                    requestLogId            :   Number(response.config.log.id)
                }
                const APILog = await prisma.AccountAggregatorResponseLog.create({
                    data: data
                })
                  imoniter.insertdataimoniter('AccountAggregatorResponseLog', APILog)

                return await response;
               
            }catch(error){
                console.log('Error occured in logging incoming response from Account Aggregator API: ', error);
                return Promise.reject(error);
            }
        }, async (error) => {
            // Handle error response and log it
            try {
                const data = {
                    timestamp       :   new Date(),
                    endpoint        :   error.response.config.url,
                    method          :   error.response.config.method,
                    dump            :   error.response.data,
                    requestLogId    :   Number(error.response.config.log.id)
                }
                await prisma.AccountAggregatorResponseLog.create({
                    data: data
                })
                  imoniter.insertdataimoniter('AccountAggregatorResponseLog', data)
            } catch (logError) {
                console.log('Error occured in logging incoming response from Account Aggregator API: ', error);
            }
            return Promise.reject(error);
        });

        return new Promise(function(res){
            axiosInstance.get(
                `${process.env.ACCOUNT_AGGREGATOR_FETCH_ANALYTICS_EXCEL_URL}?trackingId=${body.trackingId}&referenceId=${body.referenceId}`,
                {
                    headers: {
                        "API_KEY": `${process.env.ACCOUNT_AGGREGATOR_API_KEY}`,
                    }
                }
            ).then((response) => {
                res(response)
            })
            .catch(async (error) => {
                console.log('***** ERROR in Account Aggregator Fetch Analytics Excel API *****')
                console.log(error)
                console.log('***************************')
            });
        })
    }
   

    // Bre 201
    bre_201_api = (body) => {
        // Create axios
        const axiosInstance = axios.create();

        // Log request and response of axiosInstance using Interceptors
        axiosInstance.interceptors.request.use(async(config) => {
            try{
                const data = {
                    timestamp       : new Date(),
                    endpoint        : config.url,
                    method          : config.method,
                    dump            : config.data,
                }
                const APILog = await prisma.Bre201RequestLog.create({
                    data: data
                })
                   imoniter.insertdataimoniter('Bre201RequestLog', APILog)
                config.log = APILog;
                return await config;
            }catch(error){
                console.log('Error occured in logging outgoing request to BRE 201 API: ', error);
                return Promise.reject(error);
            }
        });

        axiosInstance.interceptors.response.use(async (response) => {
            try{
                const data = {
                    timestamp               :   new Date(),
                    endpoint                :   response.config.url,
                    method                  :   response.config.method,
                    dump                    :   response.data,
                    requestLogId            :   Number(response.config.log.id)
                }
                const APILog = await prisma.Bre201ResponseLog.create({
                    data: data
                })
                  imoniter.insertdataimoniter('Bre201ResponseLog', APILog)

                return await response;
            }catch(error){
                console.log('Error occured in logging incoming response from BRE 201 API: ', error);
                return Promise.reject(error);
            }
        }, async (error) => {
            // Handle error response and log it
            try {
                const data = {
                    timestamp       :   new Date(),
                    endpoint        :   error.response.config.url,
                    method          :   error.response.config.method,
                    dump            :   error.response.data,
                    requestLogId    :   Number(error.response.config.log.id)
                }
                await prisma.Bre201ResponseLog.create({
                    data: data
                })
                  imoniter.insertdataimoniter('Bre201ResponseLog', data)
            } catch (logError) {
                console.log('Error occured in logging incoming response from BRE 201 API: ', error);
            }
            return Promise.reject(error);
        });

        return new Promise(function(res,rej){
            axiosInstance.post(
                `${process.env.BRE_201_URL}`,
                body,{
                    headers: {
                        "Content-Type": "application/json",
                    }
                }
            ).then((response) => {
                res(response)
            })
            .catch(async (error) => {
                console.log('***** ERROR in BRE 201 API *****')
                console.log(error)
                console.log('***************************')

                rej("TIME OUT ERROR")
            });
        })
    }

    // Aadhar Token Generation
    aadhar_token_api = () => {
        // Create axios
        const axiosInstance = axios.create();

        // Log request and response of axiosInstance using Interceptors
        axiosInstance.interceptors.request.use(async(config) => {
            try{
                const data = {
                    timestamp       : new Date(),
                    endpoint        : config.url,
                    method          : config.method,
                    dump: JSON.stringify(config.data || {}) ,
                 }
                const APILog = await prisma.aadharMaskRequestLog.create({
                    data: data
                })
                 imoniter.insertdataimoniter('aadharMaskRequestLog', APILog)
                config.log = APILog;
                return await config;
            }catch(error){
                console.log('Error occured in logging outgoing request to Aadhar mask API: ', error);
                return Promise.reject(error);
            }
        });

        axiosInstance.interceptors.response.use(async (response) => {
            try{
                const data = {
                    timestamp               :   new Date(),
                    endpoint                :   response.config.url,
                    method                  :   response.config.method,
                    dump                    :   response.data,
                    requestLogId            :   Number(response.config.log.id)
                }
                const APILog = await prisma.AadharMaskResponseLog.create({
                    data: data
                })
                 imoniter.insertdataimoniter('AadharMaskResponseLog', APILog)
                return await response;
            }catch(error){
                console.log('Error occured in logging incoming response from Aadhar Mask API: ', error);
                return Promise.reject(error);
            }
        }, async (error) => {
            // Handle error response and log it
            try {
                const data = {
                    timestamp       :   new Date(),
                    endpoint        :   error.response.config.url,
                    method          :   error.response.config.method,
                    dump            :   error.response.data,
                    requestLogId    :   Number(error.response.config.log.id)
                }
                await prisma.AadharMaskResponseLog.create({
                    data: data
                })
                   imoniter.insertdataimoniter('AadharMaskResponseLog', data)
            } catch (logError) {
                console.log('Error occured in logging incoming response from Aadhar Mask API: ', error);
            }
            return Promise.reject(error);
        });

        return new Promise(function(res){
            axiosInstance.post(
                `${process.env.AADHAR_MASK_TOKEN_URL}`,
                {
                    username: process.env.AADHAR_MASK_TOKEN_USERNAME,
                    password: process.env.AADHAR_MASK_TOKEN_PASSWORD
                },{
                    headers: {
                        "Content-Type": "application/json",
                    }
                }
            ).then((response) => {
                res(response)
            })
            .catch(async (error) => {
                console.log('***** ERROR in Aadhar Mask API *****')
                console.log(error)
                console.log('***************************')
            });
        })
    }
   
    // Aadhar Identitiy Creation
    aadhar_identity_creation_api = (body, access_token, user_id) => {
        // Create axios
        const axiosInstance = axios.create();

        // Log request and response of axiosInstance using Interceptors
        axiosInstance.interceptors.request.use(async(config) => {
            try{
                const data = {
                    timestamp       : new Date(),
                    endpoint        : config.url,
                    method          : config.method,
                    dump: JSON.stringify(config.data || {}) ,
                 }
                const APILog = await prisma.aadharMaskRequestLog.create({
                    data: data
                })
                   imoniter.insertdataimoniter('aadharMaskRequestLog', APILog)
                config.log = APILog;
                return await config;
            }catch(error){
                console.log('Error occured in logging outgoing request to Aadhar mask API: ', error);
                return Promise.reject(error);
            }
        });

        axiosInstance.interceptors.response.use(async (response) => {
            try{
                const data = {
                    timestamp               :   new Date(),
                    endpoint                :   response.config.url,
                    method                  :   response.config.method,
                    dump                    :   response.data,
                    requestLogId            :   Number(response.config.log.id)
                }
                const APILog = await prisma.AadharMaskResponseLog.create({
                    data: data
                })
                   imoniter.insertdataimoniter('AadharMaskResponseLog', APILog)
                return await response;
            }catch(error){
                console.log('Error occured in logging incoming response from Aadhar Mask API: ', error);
                return Promise.reject(error);
            }
        }, async (error) => {
            // Handle error response and log it
            try {
                const data = {
                    timestamp       :   new Date(),
                    endpoint        :   error.response.config.url,
                    method          :   error.response.config.method,
                    dump            :   error.response.data,
                    requestLogId    :   Number(error.response.config.log.id)
                }
                await prisma.AadharMaskResponseLog.create({
                    data: data
                })
                   imoniter.insertdataimoniter('AadharMaskResponseLog', data)
            } catch (logError) {
                console.log('Error occured in logging incoming response from Aadhar Mask API: ', error);
            }
            return Promise.reject(error);
        });

        return new Promise(function(res){
            axiosInstance.post(  
                `${process.env.AADHAR_MASK_API_URL_V2}/${user_id}/identities`,
                body,{
                    headers: {
                        "Authorization": access_token
                    }
                }
            ).then((response) => {
                res(response)
            })
            .catch(async (error) => {
                console.log('***** ERROR in Aadhar Mask API *****')
                console.log(error)
                console.log('***************************')
            });
        })
    }

    // Aadhar Identitiy Creation
    aadhar_mask_api = (body) => {
        // Create axios
        const axiosInstance = axios.create();

        // Log request and response of axiosInstance using Interceptors
        axiosInstance.interceptors.request.use(async(config) => {
            try{
                const data = {
                    timestamp       : new Date(),
                    endpoint        : config.url,
                    method          : config.method,
                    dump: JSON.stringify(config.data || {}) ,
                 }
                const APILog = await prisma.aadharMaskRequestLog.create({
                    data: data
                })
                   imoniter.insertdataimoniter('aadharMaskRequestLog', APILog)
                config.log = APILog;
                return await config;
            }catch(error){
                console.log('Error occured in logging outgoing request to Aadhar mask API: ', error);
                return Promise.reject(error);
            }
        });

        axiosInstance.interceptors.response.use(async (response) => {
            try{
                const data = {
                    timestamp               :   new Date(),
                    endpoint                :   response.config.url,
                    method                  :   response.config.method,
                    dump                    :   response.data,
                    requestLogId            :   Number(response.config.log.id)
                }
                const APILog = await prisma.AadharMaskResponseLog.create({
                    data: data
                })
                  imoniter.insertdataimoniter('AadharMaskResponseLog', APILog)
                return await response;
            }catch(error){
                console.log('Error occured in logging incoming response from Aadhar Mask API: ', error);
                return Promise.reject(error);
            }
        }, async (error) => {
            // Handle error response and log it
            try {
                const data = {
                    timestamp       :   new Date(),
                    endpoint        :   error.response.config.url,
                    method          :   error.response.config.method,
                    dump            :   error.response.data,
                    requestLogId    :   Number(error.response.config.log.id)
                }
                await prisma.AadharMaskResponseLog.create({
                    data: data
                })
                  imoniter.insertdataimoniter('AadharMaskResponseLog', data)
            } catch (logError) {
                console.log('Error occured in logging incoming response from Aadhar Mask API: ', error);
            }
            return Promise.reject(error);
        });

        return new Promise(function(res){
            axiosInstance.post(
                `${process.env.AADHAR_MASK_UID_URL}`,
                body,{
                    headers: {
                        "Content-Type": "application/json",
                    }
                }
            ).then((response) => {
                res(response)
            })
            .catch(async (error) => {
                console.log('***** ERROR in Aadhar Mask API *****')
                console.log(JSON.stringify(error))
                console.log('***************************')
            });
        })
    }


    aadhar_mask_api_hyperverge = (body) => {
        const axiosInstance = axios.create();

        // Log request and response of axiosInstance using Interceptors   // commented for testing
        // axiosInstance.interceptors.request.use(async(config) => {
        //     try{
        //         const data = {
        //             timestamp       : new Date(),
        //             endpoint        : config.url,
        //             method          : config.method,
        //             dump: JSON.stringify(config.data || {}) ,
        //          }
        //         const APILog = await prisma.aadharMaskRequestLog.create({
        //             data: data
        //         })
        //         config.log = APILog;
        //         return await config;
        //     }catch(error){
        //         console.log('Error occured in logging outgoing request to Aadhar mask API: ', error);
        //         return Promise.reject(error);
        //     }
        // });

        // axiosInstance.interceptors.response.use(async (response) => {
        //     try{
        //         const data = {
        //             timestamp               :   new Date(),
        //             endpoint                :   response.config.url,
        //             method                  :   response.config.method,
        //             dump                    :   response.data,
        //             requestLogId            :   Number(response.config.log.id)
        //         }
        //         const APILog = await prisma.AadharMaskResponseLog.create({
        //             data: data
        //         })
        //         return await response;
        //     }catch(error){
        //         console.log('Error occured in logging incoming response from Aadhar Mask API: ', error);
        //         return Promise.reject(error);
        //     }
        // }, async (error) => {
        //     // Handle error response and log it
        //     try {
        //         const data = {
        //             timestamp       :   new Date(),
        //             endpoint        :   error.response.config.url,
        //             method          :   error.response.config.method,
        //             dump            :   error.response.data,
        //             requestLogId    :   Number(error.response.config.log.id)
        //         }
        //         await prisma.AadharMaskResponseLog.create({
        //             data: data
        //         })
        //     } catch (logError) {
        //         console.log('Error occured in logging incoming response from Aadhar Mask API: ', error);
        //     }
        //     return Promise.reject(error);
        // });

        return new Promise(function(res){
            axiosInstance.post(
                `${process.env.AADHAR_MASK_UID_URL_HYPERVERGE}`,
                body,{
                    headers: {
                        "Content-Type": "multipart/form-data",
                        "appId": `${process.env.ADHAAR_MASK_APP_ID_HYPERVERGE}`,
                        "appKey": `${process.env.ADHAAR_MASK_APP_KEY_HYPERVERGE}`,
                        "transactionId": `${process.env.ADHAAR_MASK_TRANSACTION_ID_HYPERVERGE}` // verify with team before production
                    }
                }
            ).then((response) => {
                res(response)
            })
            .catch(async (error) => {
                console.log('***** ERROR in Aadhar Mask API *****')
                console.log("ERROR",error)
                console.log('***************************')
            });
        })
    }

    // Singzy Upload API
    secure_upload_api = (body) => {
        // Create axios
        const axiosInstance = axios.create();

        // Log request and response of axiosInstance using Interceptors
        axiosInstance.interceptors.request.use(async(config) => {
            try{
                const data = {
                    timestamp       : new Date(),
                    endpoint        : config.url,
                    method          : config.method,
                    dump: JSON.stringify(config.data || {}) ,
                 }
                const APILog = await prisma.aadharMaskRequestLog.create({
                    data: data
                })
                  imoniter.insertdataimoniter('aadharMaskRequestLog', APILog)
                config.log = APILog;
                return await config;
            }catch(error){
                console.log('Error occured in logging outgoing request to Secure Singzy Upload API: ', error);
                return Promise.reject(error);
            }
        });

        axiosInstance.interceptors.response.use(async (response) => {
            try{
                const data = {
                    timestamp               :   new Date(),
                    endpoint                :   response.config.url,
                    method                  :   response.config.method,
                    dump                    :   response.data,
                    requestLogId            :   Number(response.config.log.id)
                }
                const APILog = await prisma.AadharMaskResponseLog.create({
                    data: data
                })
                  imoniter.insertdataimoniter('AadharMaskResponseLog', APILog)
                return await response;
            }catch(error){
                console.log('Error occured in logging incoming response from Secure Singzy Upload API: ', error);
                return Promise.reject(error);
            }
        }, async (error) => {
            // Handle error response and log it
            try {
                const data = {
                    timestamp       :   new Date(),
                    endpoint        :   error.response.config.url,
                    method          :   error.response.config.method,
                    dump            :   error.response.data,
                    requestLogId    :   Number(error.response.config.log.id)
                }
                await prisma.AadharMaskResponseLog.create({
                    data: data
                })
                  imoniter.insertdataimoniter('AadharMaskResponseLog', data)
            } catch (logError) {
                console.log('Error occured in logging incoming response from Secure Singzy Upload API: ', error);
            }
            return Promise.reject(error);
        });

        return new Promise(function(res, rej){
            let formData = new FormData();
            // formData.append('file', new Blob([body.file.buffer], { type: body.file.mimetype }), body.file.originalname);
            if (body.verify === true) {
                // If body.file is already a Buffer, wrap it in a Blob for browser usage
                const blob = new Blob([body.file], { type: 'application/pdf' });
                formData.append('file', blob, 'pdf');//body.file.originalname
            } else {
                // If body.file.buffer is a Buffer (binary data), wrap it in a Blob for browser usage
                const blob = new Blob([body.file.buffer], { type: body.file.mimetype });
                formData.append('file', blob, body.file.originalname);
            }
            formData.append('ttl', body.ttl);  // Assuming 'file' is the field name for the file
            // If you have other fields, append them similarly
            // formData.append('fieldName', fieldValue);
       
            axiosInstance.post(
                `${process.env.FACEMATCH_IMAGE_CREATION_URL}`,
                formData,
                {
                    headers: {
                        'Content-Type': 'multipart/form-data'
                    }
                }
            )
            .then((response) => {
                res(response);
            })
            .catch(async (error) => {
                console.log('***** ERROR in Secure Singzy Upload API *****');
                console.log(error);
                console.log('***************************');
                rej(error); // Rejecting promise on error
            });
        });
    }

    // OCR
    ocr_secure_upload_api = (body, meta=null) => {      //#1
        // Create axios
        const axiosInstance = axios.create();

        // Log request and response of axiosInstance using Interceptors
        axiosInstance.interceptors.request.use(async(config) => {
            try{
                const data = {
                    timestamp       : new Date(),
                    endpoint        : config.url,
                    method          : config.method,
                    dump            : JSON.stringify({                // Stringify the dump object to ensure it is serializable
                        request: config.data,
                        meta: meta
                    }),
                }
                const APILog = await prisma.OCRRequestLog.create({
                    data: data
                })
                   imoniter.insertdataimoniter('OCRRequestLog', APILog)
                config.log = APILog;
                return await config;
            }catch(error){
                console.log('Error occured in logging outgoing request to Secure Singzy Upload API: ', error);
                return Promise.reject(error);
            }
        });

        axiosInstance.interceptors.response.use(async (response) => {
            try{
                const data = {
                    timestamp               :   new Date(),
                    endpoint                :   response.config.url,
                    method                  :   response.config.method,
                    dump                    :   {response: response.data, meta: meta},
                    requestLogId            :   Number(response.config.log.id)
                }
                const APILog = await prisma.OCRResponseLog.create({
                    data: data
                })
                  imoniter.insertdataimoniter('OCRResponseLog', APILog)
                return await response;
            }catch(error){
                console.log('Error occured in logging incoming response from Secure Singzy Upload API: ', error);
                return Promise.reject(error);
            }
        }, async (error) => {
            // Handle error response and log it
            try {
                const data = {
                    timestamp       :   new Date(),
                    endpoint        :   error.response.config.url,
                    method          :   error.response.config.method,
                    dump            :   error.response.data,
                    requestLogId    :   Number(error.response.config.log.id)
                }
                await prisma.OCRResponseLog.create({
                    data: data
                })
                  imoniter.insertdataimoniter('OCRResponseLog', data)
            } catch (logError) {
                console.log('Error occured in logging incoming response from Secure Singzy Upload API: ', error);
            }
            return Promise.reject(error);
        });

        return new Promise(function(res, rej){
            let formData = new FormData();
            formData.append('file', new Blob([body.file.buffer], { type: body.file.mimetype }), body.file.originalname);
            formData.append('ttl', body.ttl);  // Assuming 'file' is the field name for the file
            // If you have other fields, append them similarly
            // formData.append('fieldName', fieldValue);
       
            axiosInstance.post(
                `${process.env.OCR_IMAGE_CREATION_URL}`,
                formData,
                {
                    headers: {
                        'Content-Type': 'multipart/form-data'
                    }
                }
            )
            .then((response) => {
                res(response);
            })
            .catch(async (error) => {
                console.log('***** ERROR in Secure Singzy Upload API *****');
                console.log(error);
                console.log('***************************');
                rej(error); // Rejecting promise on error
            });
        });
    }

    ocr_identity_creation_api = (body, meta=null) => {     //#2
        // Create axios
        const axiosInstance = axios.create();

        // Log request and response of axiosInstance using Interceptors
        axiosInstance.interceptors.request.use(async(config) => {
            try{
                const data = {
                    timestamp       : new Date(),
                    endpoint        : config.url,
                    method          : config.method,
                    dump            : {request: config.data, meta: meta},
                }
                const APILog = await prisma.OCRRequestLog.create({
                    data: data
                })
                  imoniter.insertdataimoniter('OCRRequestLog', APILog)
                config.log = APILog;
                return await config;
            }catch(error){
                console.log('Error occured in logging outgoing request to OCR Identity Creation API: ', error);
                return Promise.reject(error);
            }
        });

        axiosInstance.interceptors.response.use(async (response) => {
            try{
                const data = {
                    timestamp               :   new Date(),
                    endpoint                :   response.config.url,
                    method                  :   response.config.method,
                    dump                    :   {response: response.data, meta: meta},
                    requestLogId            :   Number(response.config.log.id)
                }
                const APILog = await prisma.OCRResponseLog.create({
                    data: data
                })
                  imoniter.insertdataimoniter('OCRResponseLog', APILog)
                return await response;
            }catch(error){
                console.log('Error occured in logging incoming response from OCR Identity Creation API: ', error);
                return Promise.reject(error);
            }
        }, async (error) => {
            // Handle error response and log it
            try {
                const data = {
                    timestamp       :   new Date(),
                    endpoint        :   error.response.config.url,
                    method          :   error.response.config.method,
                    dump            :   error.response.data,
                    requestLogId    :   Number(error.response.config.log.id)
                }
                await prisma.OCRResponseLog.create({
                    data: data
                })
                  imoniter.insertdataimoniter('OCRResponseLog', data)
            } catch (logError) {
                console.log('Error occured in logging incoming response from OCR Identity Creation API: ', error);
            }
            return Promise.reject(error);
        });

        return new Promise(function(res, rej){
            axiosInstance.post(
                `${process.env.OCR_IMAGE_IDENTITY_URL}`,
                body,
                {
                    headers: {
                        'Accept': '*/*',
                        'Accept-Language': 'en-US,en;q=0.8',
                        'Authorization': `${process.env.OCR_IMAGE_IDENTITY_AUTH}`,
                        'content-type': 'application/json'
                    }
                }
            )
            .then((response) => {
                console.log('Body of OCR Identity Creation API: ', body);
                res(response);
            })
            .catch(async (error) => {
                console.log('***** ERROR in OCR Identity Creation API *****');
                console.log(error);
                console.log('***************************');
                rej(error); // Rejecting promise on error
            });
        });
    }

    ocr_api = (body,meta=null) => {     //#3
        // Create axios
        const axiosInstance = axios.create();

        // Log request and response of axiosInstance using Interceptors
        axiosInstance.interceptors.request.use(async(config) => {
            try{
                const data = {
                    timestamp       : new Date(),
                    endpoint        : config.url,
                    method          : config.method,
                    dump            : {request: config.data, meta: meta},
                }
                const APILog = await prisma.OCRRequestLog.create({
                    data: data
                })
                  imoniter.insertdataimoniter('OCRRequestLog', APILog)
                config.log = APILog;
                return await config;
            }catch(error){
                console.log('Error occured in logging outgoing request to OCR API: ', error);
                return Promise.reject(error);
            }
        });

        axiosInstance.interceptors.response.use(async (response) => {
            try{
                const data = {
                    timestamp               :   new Date(),
                    endpoint                :   response.config.url,
                    method                  :   response.config.method,
                    dump                    :   {response: response.data, meta: meta},
                    requestLogId            :   Number(response.config.log.id)
                }
                const APILog = await prisma.OCRResponseLog.create({
                    data: data
                })
                  imoniter.insertdataimoniter('OCRResponseLog', APILog)
                return await response;
            }catch(error){
                console.log('Error occured in logging incoming response from OCR API: ', error);
                return Promise.reject(error);
            }
        }, async (error) => {
            // Handle error response and log it
            try {
                const data = {
                    timestamp       :   new Date(),
                    endpoint        :   error.response.config.url,
                    method          :   error.response.config.method,
                    dump            :   error.response.data,
                    requestLogId    :   Number(error.response.config.log.id)
                }
                await prisma.OCRResponseLog.create({
                    data: data
                })
                  imoniter.insertdataimoniter('OCRResponseLog', data)
            } catch (logError) {
                console.log('Error occured in logging incoming response from OCR API: ', error);
            }
            return Promise.reject(error);
        });

        return new Promise(function(res, rej){
            axiosInstance.post(
                `${process.env.OCR_API}`,
                body,
                {
                    headers: {
                        'Content-Type': 'application/json',
                        'Authorization': `${process.env.OCR_AUTH}`
                    }
                }
            )
            .then((response) => {
                res(response);
            })
            .catch(async (error) => {
                console.log('***** ERROR in OCR API *****');
                console.log(error);
                console.log('***************************');
                rej(error); // Rejecting promise on error
            });
        });
    }


    ocr_api_hyperverge = (body,meta=null) => {
        // Create axios
        const axiosInstance = axios.create();

        const extractFormData = (formData) => {
            const plainObject = {};
            formData.forEach((value, key) => {
                if (value && (value instanceof Buffer || (typeof value === "object" && value.path))) {
                    // Handle file-like objects (Multer, Formidable, etc.)
                    plainObject[key] = {
                        name: value.originalname || value.filename || "unknown",
                        size: value.size || 0,
                        type: value.mimetype || "application/octet-stream",
                        lastModified: value.lastModified || Date.now(),
                    };
                } else {
                    plainObject[key] = value;
                }
            });
            return plainObject;
        };

        const sanitizeRequestData = (data) => {
            const sanitizedData = {};
       
            for (const [key, value] of Object.entries(data)) {
                // Check if File or Buffer is available
                if (typeof value === 'object' && value !== null && (value instanceof Buffer || (typeof File !== 'undefined' && value instanceof File))) {
                    sanitizedData[key] = {
                        type: value.constructor.name, // Capture type to identify file-like data
                        name: value.name || "Unknown File",
                        size: value.size || 0,
                        mimeType: value.type || "application/octet-stream",
                    };
                } else if (typeof value === 'object' && value !== null) {
                    // Recursively sanitize objects
                    sanitizedData[key] = sanitizeRequestData(value);
                } else {
                    sanitizedData[key] = value; // Handle primitive types normally
                }
            }
       
            return sanitizedData;
        };



        let req_id;

        // // Log request and response of axiosInstance using Interceptors
        axiosInstance.interceptors.request.use(async(config) => {
            try{

                const requestData = config.data instanceof FormData ? extractFormData(config.data) : config.data;
       
        // Sanitize request data to remove non-serializable fields
        const sanitizedRequestData = sanitizeRequestData(requestData);
               
               
        const data = {
            timestamp: new Date().toISOString(),
            endpoint: config.url,
            method: config.method,
            dump: { request: sanitizedRequestData, meta: {} }, // Ensure meta is safe as well
        };

       
                const APILog = await prisma.OCRRequestLog.create({
                    data: data
                });
                  imoniter.insertdataimoniter('OCRRequestLog', APILog)

                
        // adding helper logger for tracking


        // const logged_request = await helperLogger('ocr_hyperverge.txt',{...data,req_id:APILog?.id});

        req_id = APILog?.id || null


                config.log = APILog;
                return await config;
            }catch(error){
                console.log('Error occured in logging outgoing request to OCR API: ', error);
                return Promise.reject(error);
            }
        });

        axiosInstance.interceptors.response.use(async (response) => {
            try{
                const data = {
                    timestamp               :   new Date(),
                    endpoint                :   response.config.url,
                    method                  :   response.config.method,
                    dump                    :   {response: response.data, meta: meta},
                    requestLogId            :   Number(response.config.log.id)
                }
                const APILog = await prisma.OCRResponseLog.create({
                    data: data
                })

                  imoniter.insertdataimoniter('OCRResponseLog', APILog)

                        // adding helper logger for tracking


        // const logged_request = await helperLogger('ocr_hyperverge.txt',{...data,req_id:req_id});
                return await response;
            }catch(error){
                console.log('Error occured in logging incoming response from OCR API: ', error);
                return Promise.reject(error);
            }
        }, async (error) => {
            // Handle error response and log it
            try {
                const data = {
                    timestamp       :   new Date(),
                    endpoint        :   error.response.config.url,
                    method          :   error.response.config.method,
                    dump            :   error.response.data,
                    requestLogId    :   Number(error.response.config.log.id)
                }
                await prisma.OCRResponseLog.create({
                    data: data
                })
                  imoniter.insertdataimoniter('OCRResponseLog', data)
            } catch (logError) {
                console.log('Error occured in logging incoming response from OCR API: ', error);
            }
            return Promise.reject(error);
        });

        return new Promise(function(res, rej){
            axiosInstance.post(
                `${process.env.OCR_URL_NEW}`,
                body,
                {
                    headers: {
                        'Content-Type': 'multipart/form-data',
                        'appId': `${process.env.APP_ID_OCR}`,
                        'appKey': `${process.env.APP_KEY_OCR}`,
                        'transactionId':`${process.env.TRANSACTION_OCR}`

                    }
                }
            )
            .then((response) => {
                res(response);
            })
            .catch(async (error) => {
                console.log('***** ERROR in OCR API *****');
                console.log(error);
                console.log('***************************');
                rej(error); // Rejecting promise on error
            });
        });
    }


    // SFDC
    sfdc_supportbox_token = () => {
        // Create axios
        const axiosInstance =   axios.create();
        const api_name      =   "SFDC Support Box Token";
       
        // Log request and response of axiosInstance using Interceptors
        axiosInstance.interceptors.request.use(async(config) => {
            try{
                const data = {
                    timestamp       : new Date(),
                    endpoint        : config.url,
                    method          : config.method,
                    dump            : config?.data,
                    sfdc_api_name   : api_name
                }
                const APILog = await prisma.SFDCRequestLog.create({
                    data: data
                })
                  imoniter.insertdataimoniter('SFDCRequestLog', APILog)
                config.log = APILog;
                return await config;
            }catch(error){
                console.log(`Error occured in logging outgoing request to ${api_name} API: `, error);
                return Promise.reject(error);
            }
        });

        axiosInstance.interceptors.response.use(async (response) => {
            try{
                const data = {
                    timestamp               :   new Date(),
                    endpoint                :   response.config.url,
                    method                  :   response.config.method,
                    dump                    :   response?.data,
                    requestLogId            :   Number(response.config.log.id),
                    sfdc_api_name           :   api_name
                }
                const APILog = await prisma.SFDCResponseLog.create({
                    data: data
                })
                  imoniter.insertdataimoniter('SFDCResponseLog', APILog)
                return await response;
            }catch(error){
                console.log(`Error occured in logging incoming response from ${api_name} API: `, error);
                return Promise.reject(error);
            }
        }, async (error) => {
            // Handle error response and log it
            try {
                const data = {
                    timestamp       :   new Date(),
                    endpoint        :   error.response.config.url,
                    method          :   error.response.config.method,
                    dump            :   error?.response?.data,
                    requestLogId    :   Number(error.response.config.log.id)
                }
                await prisma.SFDCResponseLog.create({
                    data: data
                })
                  imoniter.insertdataimoniter('SFDCResponseLog', data)
            } catch (logError) {
                console.log(`Error occured in logging incoming response from ${api_name} API: `, error);
            }
            return Promise.reject(error);
        });


        const grant_type    = process.env.SFDC_SUPPORTBOX_TOKEN_GRANT_TYPE;
        const client_id     = process.env.SFDC_SUPPORTBOX_TOKEN_CLIENT_ID;
        const client_secret = process.env.SFDC_SUPPORTBOX_TOKEN_CLIENT_SECRET;
        const username      = process.env.SFDC_SUPPORTBOX_TOKEN_USERNAME;
        const password      = process.env.SFDC_SUPPORTBOX_TOKEN_PASSWORD;

        return new Promise(function(res){
            axiosInstance.post(
                `${process.env.SFDC_SUPPORTBOX_TOKEN_URL}?grant_type=${grant_type}&client_id=${client_id}&client_secret=${client_secret}&username=${username}&password=${password}`,
                {
                    headers: {
                        "Content-Type": "application/json",
                    }
                }
            ).then((response) => {
                res(response)
            })
            .catch(async (error) => {
                console.log(`***** ERROR in ${api_name} API *****`)
                console.log(error)
                console.log('***************************')
            });
        })

    }

        // SFDC lead Status
        sfdc_lead_status = (body,token) => {
            // Create axios
            const axiosInstance = axios.create();
            const api_name = "SFDC Lead Status API";
   
            // // Log request and response of axiosInstance using Interceptors
            axiosInstance.interceptors.request.use(async (config) => {
                try {
                    const data = {
                        timestamp: new Date(),
                        endpoint: config.url,
                        method: config.method,
                        dump: config.data,
                        sfdc_api_name: api_name
                    }
                    const APILog = await prisma.SFDCRequestLog.create({
                        data: data
                    })
                      imoniter.insertdataimoniter('SFDCRequestLog', APILog)
                    config.log = APILog;
                    return await config;
                } catch (error) {
                    console.log(`Error occured in logging outgoing request to ${api_name} API: `, error);
                    return Promise.reject(error);
                }
            });
   
            axiosInstance.interceptors.response.use(async (response) => {
                try {
                    const data = {
                        timestamp: new Date(),
                        endpoint: response.config.url,
                        method: response.config.method,
                        dump: response.data,
                        requestLogId: Number(response.config.log.id),
                        sfdc_api_name: api_name
                    }
                    const APILog = await prisma.SFDCResponseLog.create({
                        data: data
                    })
                      imoniter.insertdataimoniter('SFDCResponseLog', APILog)
                    return await response;
                } catch (error) {
                    console.log(`Error occured in logging incoming response from ${api_name} API: `, error);
                    return Promise.reject(error);
                }
            }, async (error) => {
                // Handle error response and log it
                try {
                    const data = {
                        timestamp: new Date(),
                        endpoint: error.response.config.url,
                        method: error.response.config.method,
                        dump: error.response.data,
                        requestLogId: Number(error.response.config.log.id)
                    }
                    await prisma.SFDCResponseLog.create({
                        data: data
                    })
                     imoniter.insertdataimoniter('SFDCResponseLog', data)
                } catch (logError) {
                    console.log(`Error occured in logging incoming response from ${api_name} API: `, error);
                }
                return Promise.reject(error);
            });
   
   
            return new Promise(function (res) {
                axiosInstance.post(
                    `${process.env.SFDC_Lead_Status_URL}`,
                    body, {
                    headers: {
                        "Authorization": `Bearer ${token}`,
                        "Content-Type": `application/json`,
                    }
                }
                ).then((response) => {
                    res(response)
                })
                    .catch(async (error) => {
                        console.log(`***** ERROR in ${api_name} API *****`)
                        console.log(error)
                        console.log('***************************')
                        return Promise.reject(error);
                    });
            })
   
        }

    sfdc_login_api  =   (body, token) => {
        // Create axios
        const axiosInstance =   axios.create();
        const api_name      =   "SFDC Login API";
       
        // Log request and response of axiosInstance using Interceptors
        axiosInstance.interceptors.request.use(async(config) => {
            try{
                const data = {
                    timestamp       : new Date(),
                    endpoint        : config.url,
                    method          : config.method,
                    dump            : {...config.data,token},
                    sfdc_api_name   : api_name
                }
                const APILog = await prisma.SFDCRequestLog.create({
                    data: data
                })
                  imoniter.insertdataimoniter('SFDCRequestLog', APILog)
                config.log = APILog;
                return await config;
            }catch(error){
                console.log(`Error occured in logging outgoing request to ${api_name} API: `, error);
                return Promise.reject(error);
            }
        });

        axiosInstance.interceptors.response.use(async (response) => {
            try{
                const data = {
                    timestamp               :   new Date(),
                    endpoint                :   response.config.url,
                    method                  :   response.config.method,
                    dump                    :   response.data,
                    requestLogId            :   Number(response.config.log.id),
                    sfdc_api_name           :   api_name
                }
                const APILog = await prisma.SFDCResponseLog.create({
                    data: data
                })
                  imoniter.insertdataimoniter('SFDCResponseLog', APILog)
                return await response;
            }catch(error){
                console.log(`Error occured in logging incoming response from ${api_name} API: `, error);
                return Promise.reject(error);
            }
        }, async (error) => {
            // Handle error response and log it
            try {
                const data = {
                    timestamp       :   new Date(),
                    endpoint        :   error.response.config.url,
                    method          :   error.response.config.method,
                    dump            :   error.response.data,
                    requestLogId    :   Number(error.response.config.log.id)
                }
                await prisma.SFDCResponseLog.create({
                    data: data
                })
                 imoniter.insertdataimoniter('SFDCResponseLog', data)
            } catch (logError) {
                console.log(`Error occured in logging incoming response from ${api_name} API: `, error);
            }
            return Promise.reject(error);
        });

        return new Promise(function(res){
            console.log('Calling SFDC Login API with these parameters')
            console.log('Headers: '+JSON.stringify({"Authorization": `Bearer ${token}`,"Content-Type": `application/json`}))
            console.log('Body: '+JSON.stringify(body))
            axiosInstance.post(
                `${process.env.SFDC_LOGIN_API_URL}`,
                body,{
                    headers: {
                        "Authorization": `Bearer ${token}`,
                        "Content-Type": `application/json`,
                    }
                }
            ).then((response) => {
                res(response)
            })
            .catch(async (error) => {
                console.log(`***** ERROR in ${api_name} API *****`)
                console.log(error)
                console.log('***************************')
                return Promise.reject(error);
            });
        })

    }

    sfdc_submit_pwa_api  =   (body, token) => {
        // Create axios
        const axiosInstance =   axios.create();
        const api_name      =   "SFDC Submit PWA API";
       
        // Log request and response of axiosInstance using Interceptors
        axiosInstance.interceptors.request.use(async(config) => {
            try{
                const data = {
                    timestamp       : new Date(),
                    endpoint        : config.url,
                    method          : config.method,
                    dump            : config.data,
                    sfdc_api_name   : api_name
                }
                const APILog = await prisma.SFDCRequestLog.create({
                    data: data
                })
                  imoniter.insertdataimoniter('SFDCRequestLog', APILog)
                config.log = APILog;
                return await config;
            }catch(error){
                console.log(`Error occured in logging outgoing request to ${api_name} API: `, error);
                return Promise.reject(error);
            }
        });

        axiosInstance.interceptors.response.use(async (response) => {
            try{
                const data = {
                    timestamp               :   new Date(),
                    endpoint                :   response.config.url,
                    method                  :   response.config.method,
                    dump                    :   response.data,
                    requestLogId            :   Number(response.config.log.id),
                    sfdc_api_name           :   api_name
                }
                const APILog = await prisma.SFDCResponseLog.create({
                    data: data
                })
                  imoniter.insertdataimoniter('SFDCResponseLog', APILog)
                return await response;
            }catch(error){
                console.log(`Error occured in logging incoming response from ${api_name} API: `, error);
                return Promise.reject(error);
            }
        }, async (error) => {
            // Handle error response and log it
            try {
                const data = {
                    timestamp       :   new Date(),
                    endpoint        :   error.response.config.url,
                    method          :   error.response.config.method,
                    dump            :   error.response.data,
                    requestLogId    :   Number(error.response.config.log.id)
                }
                await prisma.SFDCResponseLog.create({
                    data: data
                })
                 imoniter.insertdataimoniter('SFDCResponseLog', data)
            } catch (logError) {
                console.log(`Error occured in logging incoming response from ${api_name} API: `, error);
            }
            return Promise.reject(error);
        });

        return new Promise(function(res){
            console.log('Calling SFDC Submit PWA API with these parameters')
            console.log('Headers: '+JSON.stringify({"Authorization": `Bearer ${token}`,"Content-Type": `application/json`}))
            console.log('Body: '+JSON.stringify(body))
            axiosInstance.post(
                `${process.env.SFDC_SUBMIT_API_PWA}`,
                body,{
                    headers: {
                        "Authorization": `Bearer ${token}`,
                        "Content-Type": `application/json`,
                    }
                }
            ).then((response) => {
                res(response)
            })
            .catch(async (error) => {
                console.log(`***** ERROR in ${api_name} API *****`)
                console.log(error)
                console.log('***************************')
                return Promise.reject(error);
            });
        })

    }

    dms_sfdc_submit_pwa_api  =   async (body, token, reference) => {
        // Create axios
        const axiosInstance =   axios.create();
        const api_name      =   reference?`${reference} DMS Upload Document Function PWA API`:"SFDC DMS Upload Document Function PWA API";
       
        // Log request and response of axiosInstance using Interceptors
        axiosInstance.interceptors.request.use(async(config) => {
            try{
                const data = {
                    timestamp       : new Date(),
                    endpoint        : config.url,
                    method          : config.method,
                    dump            : config.data,
                    sfdc_api_name   : api_name
                }
                const APILog = await prisma.SFDCRequestLog.create({
                    data: data
                })
                  imoniter.insertdataimoniter('SFDCRequestLog', APILog)
                config.log = APILog;
                return await config;
            }catch(error){
                console.log(`Error occured in logging outgoing request to ${api_name} API: `, error);
                return Promise.reject(error);
            }
        });

        axiosInstance.interceptors.response.use(async (response) => {
            try{
                const data = {
                    timestamp               :   new Date(),
                    endpoint                :   response.config.url,
                    method                  :   response.config.method,
                    dump                    :   response.data,
                    requestLogId            :   Number(response.config.log.id),
                    sfdc_api_name           :   api_name
                }
                const APILog = await prisma.SFDCResponseLog.create({
                    data: data
                })
                  imoniter.insertdataimoniter('SFDCResponseLog', APILog)
                return await response;
            }catch(error){
                console.log(`Error occured in logging incoming response from ${api_name} API: `, error);
                return Promise.reject(error);
            }
        }, async (error) => {
            // Handle error response and log it
            try {
                const data = {
                    timestamp       :   new Date(),
                    endpoint        :   error.response.config.url,
                    method          :   error.response.config.method,
                    dump            :   error.response.data,
                    requestLogId    :   Number(error.response.config.log.id)
                }
                await prisma.SFDCResponseLog.create({
                    data: data
                })
                 imoniter.insertdataimoniter('SFDCResponseLog', data)
            } catch (logError) {
                console.log(`Error occured in logging incoming response from ${api_name} API: `, error);
            }
            return Promise.reject(error);
        });

        try{
            const response = await axiosInstance.post(
                `${process.env.DMS_SALESFORCE_SUBMIT_URL}`,
                body, {
                    headers: {
                        "Authorization": `Bearer ${token}`,
                    }
                }
            );
            return response;
        } catch(error){
            console.log(`***** ERROR in ${api_name} API *****`)
            console.log(error)
            console.log('***************************')
            return Promise.reject(error);
        }

    }



   ///  SERVICE_QUERY_SFDC_SUBMIT_URL

   sfdc_submit_service_query_pwa_api  =   (body, token) => {
    // Create axios
    const axiosInstance =   axios.create();
    const api_name      =   "SFDC Service Query  Submit PWA API";
   
    // Log request and response of axiosInstance using Interceptors
    axiosInstance.interceptors.request.use(async(config) => {
        try{
            const data = {
                timestamp       : new Date(),
                endpoint        : config.url,
                method          : config.method,
                dump            : config.data,
                sfdc_api_name   : api_name
            }
            const APILog = await prisma.SFDCRequestLog.create({
                data: data
            })
              imoniter.insertdataimoniter('SFDCRequestLog', APILog)
            config.log = APILog;
            return await config;
        }catch(error){
            console.log(`Error occured in logging outgoing request to ${api_name} API: `, error);
            return Promise.reject(error);
        }
    });

    axiosInstance.interceptors.response.use(async (response) => {
        try{
            const data = {
                timestamp               :   new Date(),
                endpoint                :   response.config.url,
                method                  :   response.config.method,
                dump                    :   response.data,
                requestLogId            :   Number(response.config.log.id),
                sfdc_api_name           :   api_name
            }
            const APILog = await prisma.SFDCResponseLog.create({
                data: data
            })
              imoniter.insertdataimoniter('SFDCResponseLog', APILog)
            return await response;
        }catch(error){
            console.log(`Error occured in logging incoming response from ${api_name} API: `, error);
            return Promise.reject(error);
        }
    }, async (error) => {
        // Handle error response and log it
        try {
            const data = {
                timestamp       :   new Date(),
                endpoint        :   error.response.config.url,
                method          :   error.response.config.method,
                dump            :   error.response.data,
                requestLogId    :   Number(error.response.config.log.id)
            }
            await prisma.SFDCResponseLog.create({
                data: data
            })
             imoniter.insertdataimoniter('SFDCResponseLog', data)
        } catch (logError) {
            console.log(`Error occured in logging incoming response from ${api_name} API: `, error);
        }
        return Promise.reject(error);
    });

    return new Promise(function(res){
        console.log('Calling  service query SFDC Submit PWA API with these parameters')
        console.log('Headers: '+JSON.stringify({"Authorization": `Bearer ${token}`,"Content-Type": `application/json`}))
        console.log('Body: '+JSON.stringify(body))
        axiosInstance.post(
            `${process.env.SERVICE_QUERY_SFDC_SUBMIT_URL}`,
            body,{
                headers: {
                    "Authorization": `Bearer ${token}`,
                    "Content-Type": `application/json`,
                }
            }
        ).then((response) => {
            res(response)
        })
        .catch(async (error) => {
            console.log(`***** ERROR in ${api_name} API *****`)
            console.log(error)
            console.log('***************************')
            return Promise.reject(error);
        });
    })

}
  sfdc_caseassign_lead = (body,token) => {
    // Create axios
    const axiosInstance = axios.create();
    const api_name = "SFDC Case Assign Lead API";

    // // Log request and response of axiosInstance using Interceptors
    axiosInstance.interceptors.request.use(async (config) => {
        try {
            const data = {
                timestamp: new Date(),
                endpoint: config.url,
                method: config.method,
                dump: config.data,
                sfdc_api_name: api_name
            }
            const APILog = await prisma.SFDCRequestLog.create({
                data: data
            })
              imoniter.insertdataimoniter('SFDCRequestLog', APILog)
            config.log = APILog;
            return await config;
        } catch (error) {
            console.log(`Error occured in logging outgoing request to ${api_name} API: `, error);
            return Promise.reject(error);
        }
    });

    axiosInstance.interceptors.response.use(async (response) => {
        try {
            const data = {
                timestamp: new Date(),
                endpoint: response.config.url,
                method: response.config.method,
                dump: response.data,
                requestLogId: Number(response.config.log.id),
                sfdc_api_name: api_name
            }
            const APILog = await prisma.SFDCResponseLog.create({
                data: data
            })
              imoniter.insertdataimoniter('SFDCResponseLog', APILog)
            return await response;
        } catch (error) {
            console.log(`Error occured in logging incoming response from ${api_name} API: `, error);
            return Promise.reject(error);
        }
    }, async (error) => {
        // Handle error response and log it
        try {
            const data = {
                timestamp: new Date(),
                endpoint: error.response.config.url,
                method: error.response.config.method,
                dump: error.response.data,
                requestLogId: Number(error.response.config.log.id)
            }
            await prisma.SFDCResponseLog.create({
                data: data
            })
             imoniter.insertdataimoniter('SFDCResponseLog', data)
        } catch (logError) {
            console.log(`Error occured in logging incoming response from ${api_name} API: `, error);
        }
        return Promise.reject(error);
    });


    return new Promise(function (res) {
        axiosInstance.post(
            `${process.env.SFDC_Case_Assign_Lead_URL}`,
            body, {
            headers: {
                "Authorization": `Bearer ${token}`,
                "Content-Type": `application/json`,
            }
        }
        ).then((response) => {
            res(response)
        })
            .catch(async (error) => {
                console.log(`***** ERROR in ${api_name} API *****`)
                console.log(error)
                console.log('***************************')
                return Promise.reject(error);
            });
    })

}


sfdc_submit_pwa_api_cron  =   (body, token) => {
    // Create axios
    const axiosInstance =   axios.create();
    const api_name      =   "SFDC Submit PWA API";
   
    // Log request and response of axiosInstance using Interceptors
    axiosInstance.interceptors.request.use(async(config) => {
        try{
            const data = {
                timestamp       : new Date(),
                endpoint        : config.url,
                method          : config.method,
                dump            : config.data,
                sfdc_api_name   : api_name
            }
            const APILog = await prisma.SFDCRequestLog.create({
                data: data
            })
              imoniter.insertdataimoniter('SFDCRequestLog', APILog)
            config.log = APILog;
            return await config;
        }catch(error){
            console.log(`Error occured in logging outgoing request to ${api_name} API: `, error);
            return Promise.reject(error);
        }
    });

    axiosInstance.interceptors.response.use(async (response) => {
        try{
            const data = {
                timestamp               :   new Date(),
                endpoint                :   response.config.url,
                method                  :   response.config.method,
                dump                    :   response.data,
                requestLogId            :   Number(response.config.log.id),
                sfdc_api_name           :   api_name
            }
            const APILog = await prisma.SFDCResponseLog.create({
                data: data
            })
              imoniter.insertdataimoniter('SFDCResponseLog', APILog)
            return await response;
        }catch(error){
            console.log(`Error occured in logging incoming response from ${api_name} API: `, error);
            return Promise.reject(error);
        }
    }, async (error) => {
        // Handle error response and log it
        try {
            const data = {
                timestamp       :   new Date(),
                endpoint        :   error.response.config.url,
                method          :   error.response.config.method,
                dump            :   error.response.data,
                requestLogId    :   Number(error.response.config.log.id)
            }
            await prisma.SFDCResponseLog.create({
                data: data
            })
             imoniter.insertdataimoniter('SFDCResponseLog', data)
        } catch (logError) {
            console.log(`Error occured in logging incoming response from ${api_name} API: `, error);
        }
        return Promise.reject(error);
    });

    return new Promise(function(res){
        console.log('Calling SFDC Submit PWA API with these parameters')
        console.log('Headers: '+JSON.stringify({"Authorization": `Bearer ${token}`,"Content-Type": `application/json`}))
        console.log('Body: '+JSON.stringify(body))
        axiosInstance.post(
            `${process.env.SFDC_SUBMIT_API_PWA}`,
            body,{
                headers: {
                    "Authorization": `Bearer ${token}`,
                    "Content-Type": `application/json`,
                }
            }
        ).then((response) => {
            res(response)
        })
        .catch(async (error) => {
            console.log(`***** ERROR in ${api_name} API *****`)
            console.log(error)
            console.log('***************************')
            return Promise.reject(error);
        });
    })

}
    sfdc_upload_document_function_api  = async (body, token) => {
        // Create axios
        const axiosInstance =   axios.create();
        const api_name      =   "SFDC Upload Document Function PWA API";
       
        // Log request and response of axiosInstance using Interceptors
        axiosInstance.interceptors.request.use(async(config) => {
            try{
                const data = {
                    timestamp       : new Date(),
                    endpoint        : config.url,
                    method          : config.method,
                    dump            : config.data,
                    sfdc_api_name   : api_name
                }
                const APILog = await prisma.SFDCRequestLog.create({
                    data: data
                })
                  imoniter.insertdataimoniter('SFDCRequestLog', APILog)
                config.log = APILog;
                return await config;
            }catch(error){
                console.log(`Error occured in logging outgoing request to ${api_name} API: `, error);
                return Promise.reject(error);
            }
        });

        axiosInstance.interceptors.response.use(async (response) => {
            try{
                const data = {
                    timestamp               :   new Date(),
                    endpoint                :   response.config.url,
                    method                  :   response.config.method,
                    dump                    :   response.data,
                    requestLogId            :   Number(response.config.log.id),
                    sfdc_api_name           :   api_name
                }
                const APILog = await prisma.SFDCResponseLog.create({
                    data: data
                })
                  imoniter.insertdataimoniter('SFDCResponseLog', APILog)
                return await response;
            }catch(error){
                console.log(`Error occured in logging incoming response from ${api_name} API: `, error);
                return Promise.reject(error);
            }
        }, async (error) => {
            // Handle error response and log it
            try {
                const data = {
                    timestamp       :   new Date(),
                    endpoint        :   error.response.config.url,
                    method          :   error.response.config.method,
                    dump            :   error.response.data,
                    requestLogId    :   Number(error.response.config.log.id)
                }
                await prisma.SFDCResponseLog.create({
                    data: data
                })
                 imoniter.insertdataimoniter('SFDCResponseLog', data)
            } catch (logError) {
                console.log(`Error occured in logging incoming response from ${api_name} API: `, error);
            }
            return Promise.reject(error);
        });

        try{
            const response = await axiosInstance.post(
                `${process.env.SFDC_UPLOAD_DOCUMENT_FUNCTION_API_URL}`,
                body, {
                    headers: {
                        "Authorization": `Bearer ${token}`,
                    }
                }
            );
            return response;
        } catch(error){
            console.log(`***** ERROR in ${api_name} API *****`)
            console.log(error)
            console.log('***************************')
            return Promise.reject(error);
        }

    }
   
    sfdc_create_cibil_data_api  = async (body, token) => {
        // Create axios
        const axiosInstance =   axios.create();
        const api_name      =   "SFDC Create CIBIL DATA";
       
        // Log request and response of axiosInstance using Interceptors
        axiosInstance.interceptors.request.use(async(config) => {
            try{
                const data = {
                    timestamp       : new Date(),
                    endpoint        : config.url,
                    method          : config.method,
                    dump            : config.data,
                    sfdc_api_name   : api_name
                }
                const APILog = await prisma.SFDCRequestLog.create({
                    data: data
                })
                  imoniter.insertdataimoniter('SFDCRequestLog', APILog)
                config.log = APILog;
                return await config;
            }catch(error){
                console.log(`Error occured in logging outgoing request to ${api_name} API: `, error);
                return Promise.reject(error);
            }
        });

        axiosInstance.interceptors.response.use(async (response) => {
            try{
                const data = {
                    timestamp               :   new Date(),
                    endpoint                :   response.config.url,
                    method                  :   response.config.method,
                    dump                    :   response.data,
                    requestLogId            :   Number(response.config.log.id),
                    sfdc_api_name           :   api_name
                }
                const APILog = await prisma.SFDCResponseLog.create({
                    data: data
                })
                  imoniter.insertdataimoniter('SFDCResponseLog', APILog)
                return await response;
            }catch(error){
                console.log(`Error occured in logging incoming response from ${api_name} API: `, error);
                return Promise.reject(error);
            }
        }, async (error) => {
            // Handle error response and log it
            try {
                const data = {
                    timestamp       :   new Date(),
                    endpoint        :   error.response.config.url,
                    method          :   error.response.config.method,
                    dump            :   error.response.data,
                    requestLogId    :   Number(error.response.config.log.id)
                }
                await prisma.SFDCResponseLog.create({
                    data: data
                })
                 imoniter.insertdataimoniter('SFDCResponseLog', data)
            } catch (logError) {
                console.log(`Error occured in logging incoming response from ${api_name} API: `, error);
            }
            return Promise.reject(error);
        });

        try {
            const response = await axiosInstance.post(
                `${process.env.SFDC_CREATE_CIBIL_DATA_API_URL}`,
                body, {
                    headers: {
                        "Authorization": `Bearer ${token}`,
                    }
                }
            );
            return response;
        } catch (error) {
            console.log(`***** ERROR in ${api_name} API *****`);
            console.log(error);
            console.log('***************************');
            throw error; // Throw the error to be caught by the caller
        }
    }

    // Highmark crip api

    sfdc_create_highmark_data_api  = async (body, token) => {
        // Create axios
        const axiosInstance =   axios.create();
        const api_name      =   "SFDC Create CRIFF HIGHMARK DATA";
       
        // Log request and response of axiosInstance using Interceptors
        axiosInstance.interceptors.request.use(async(config) => {
            try{
                const data = {
                    timestamp       : new Date(),
                    endpoint        : config.url,
                    method          : config.method,
                    dump            : config.data,
                    sfdc_api_name   : api_name
                }
                const APILog = await prisma.SFDCRequestLog.create({
                    data: data
                })
                  imoniter.insertdataimoniter('SFDCRequestLog', APILog)
                config.log = APILog;
                return await config;
            }catch(error){
                console.log(`Error occured in logging outgoing request to ${api_name} API: `, error);
                return Promise.reject(error);
            }
        });

        axiosInstance.interceptors.response.use(async (response) => {
            try{
                const data = {
                    timestamp               :   new Date(),
                    endpoint                :   response.config.url,
                    method                  :   response.config.method,
                    dump                    :   response.data,
                    requestLogId            :   Number(response.config.log.id),
                    sfdc_api_name           :   api_name
                }
                const APILog = await prisma.SFDCResponseLog.create({
                    data: data
                })
                  imoniter.insertdataimoniter('SFDCResponseLog', APILog)
                return await response;
            }catch(error){
                console.log(`Error occured in logging incoming response from ${api_name} API: `, error);
                return Promise.reject(error);
            }
        }, async (error) => {
            // Handle error response and log it
            try {
                const data = {
                    timestamp       :   new Date(),
                    endpoint        :   error.response.config.url,
                    method          :   error.response.config.method,
                    dump            :   error.response.data,
                    requestLogId    :   Number(error.response.config.log.id)
                }
                await prisma.SFDCResponseLog.create({
                    data: data
                })
                 imoniter.insertdataimoniter('SFDCResponseLog', data)
            } catch (logError) {
                console.log(`Error occured in logging incoming response from ${api_name} API: `, error);
            }
            return Promise.reject(error);
        });

        try {
            const response = await axiosInstance.post(
                `${process.env.SFDC_CREATE_HIGHMARK_API_URL}`,
                body, {
                    headers: {
                        "Authorization": `Bearer ${token}`,
                    }
                }
            );
            return response;
        } catch (error) {
            console.log(`***** ERROR in ${api_name} API *****`);
            console.log(error);
            console.log('***************************');
            throw error; // Throw the error to be caught by the caller
        }
    }

    sfdc_create_cibil_doc_api  = async (body, token) => {
        // Create axios
        const axiosInstance =   axios.create();
        const api_name      =   "SFDC Create CIBIL DOC";
       
        // Log request and response of axiosInstance using Interceptors
        axiosInstance.interceptors.request.use(async(config) => {
            try{
                const data = {
                    timestamp       : new Date(),
                    endpoint        : config.url,
                    method          : config.method,
                    dump            : config.data,
                    sfdc_api_name   : api_name
                }
                const APILog = await prisma.SFDCRequestLog.create({
                    data: data
                })
                  imoniter.insertdataimoniter('SFDCRequestLog', APILog)
                config.log = APILog;
                return await config;
            }catch(error){
                console.log(`Error occured in logging outgoing request to ${api_name} API: `, error);
                return Promise.reject(error);
            }
        });

        axiosInstance.interceptors.response.use(async (response) => {
            try{
                const data = {
                    timestamp               :   new Date(),
                    endpoint                :   response.config.url,
                    method                  :   response.config.method,
                    dump                    :   response.data,
                    requestLogId            :   Number(response.config.log.id),
                    sfdc_api_name           :   api_name
                }
                const APILog = await prisma.SFDCResponseLog.create({
                    data: data
                })
                  imoniter.insertdataimoniter('SFDCResponseLog', APILog)
                return await response;
            }catch(error){
                console.log(`Error occured in logging incoming response from ${api_name} API: `, error);
                return Promise.reject(error);
            }
        }, async (error) => {
            // Handle error response and log it
            try {
                const data = {
                    timestamp       :   new Date(),
                    endpoint        :   error.response.config.url,
                    method          :   error.response.config.method,
                    dump            :   error.response.data,
                    requestLogId    :   Number(error.response.config.log.id)
                }
                await prisma.SFDCResponseLog.create({
                    data: data
                })
                 imoniter.insertdataimoniter('SFDCResponseLog', data)
            } catch (logError) {
                console.log(`Error occured in logging incoming response from ${api_name} API: `, error);
            }
            return Promise.reject(error);
        });

        try {
            const response = await axiosInstance.post(
                `${process.env.SFDC_CREATE_CIBIL_DOC_API_URL}`,
                body, {
                    headers: {
                        "Authorization": `Bearer ${token}`,
                    }
                }
            );
            return response;
        } catch (error) {
            console.log(`***** ERROR in ${api_name} API *****`);
            console.log(error);
            console.log('***************************');
            throw error; // Throw the error to be caught by the caller
        }
    }



    // EKYC API
    generate_ekyc_otp_api = async (aadhaar_number, consent, send_sms, send_email) => {
        const app_id            = process.env.EKYC_app_id;
        const aua_server_url    = process.env.EKYC_aua_server_url;
        const api_key           = process.env.EKYC_app_key;
   
        try {
            // Directly awaiting the result from auaapi.generateOtp
            const result = await auaapi.generateOtp(
                app_id,
                aua_server_url,
                api_key,
                crypto.randomUUID(),
                aadhaar_number,
                consent,
                send_sms,
                send_email
            );
            return result;
        } catch (error) {
            throw error;
        }
    };

   // Validate EKYC API
   validate_ekyc_otp_api = async (aadhaar_number, consent, otp_txn_id, otp_value,req_log_id) => {
    const app_id            = process.env.EKYC_app_id;
    const aua_server_url    = process.env.EKYC_aua_server_url;
    const api_key           = process.env.EKYC_app_key;


    // add the response or ekyc validate log manually ** axios not used hence manual log updated



    try {
        // Directly awaiting the result from auaapi.generateOtp
       
        var result = await auaapi.getKycOtp(
            app_id,
            aua_server_url,
            api_key,
            crypto.randomUUID(),
            aadhaar_number,
            consent,
            otp_value,
            otp_txn_id,
            true,
            true
        );

        // if(result){

        //     const safeDump = typeof result === 'object'
        //     ? JSON.stringify(result)
        //     : String(result);  // fallback if it's a string, number, etc.

        //     const logged = await prisma.eKYCResponseLog.create({    // validate new **
        //         data:{
        //             timestamp       : new Date(),
        //             endpoint        : "getKycBio-otp",
        //             method          : "POST",
                   
        //             dump: safeDump,
        //             requestLogId: req_log_id,
        //         }
        //     })
        // }
        return result;
    } catch (error) {

        const errorDetails = {
            message: error.message,
            stack: error.stack,
            // You can add more details depending on the error structure (e.g., error code, response)
        };

        await prisma.EKYCResponseLog.create({
            data:{
                endpoint: 'getKycBio-otp', // You can dynamically set the endpoint if needed
                method: 'POST', // Assuming POST request, modify if needed
                dump: errorDetails, // Store the entire request body in the dump field
                requestLogId: req_log_id,
            }
        })
        // throw error;
    }
};


// Perform EKYC Bio API
perform_kyc_biometric_api = async (aadhaar_number, consent, pid_data, bio_type, fmr_type, uses_otp) => {
    const app_id            = process.env.EKYC_app_id;
    const aua_server_url    = process.env.EKYC_aua_server_url;
    const api_key           = process.env.EKYC_app_key;

    let log_id;

    try {
        // Directly awaiting the result from auaapi.generateOtp
       
       /* var result = await auaapi.getKycOtp(
            app_id,
            aua_server_url,
            api_key,
            crypto.randomUUID(),
            aadhaar_number,
            consent,
            pid_data,
            bio_type,
            fmr_type,
            uses_otp,
            true,
            true
        );*/

        // log the pid data in EKYC log Request

        const requestPayload = {
            aadhaar_number,
            consent,
            pid_data,
            bio_type,
            fmr_type,
            uses_otp
        };

        const logged = await prisma.EKYCRequestLog.create({
            data:{
                endpoint: 'getKycBio', // You can dynamically set the endpoint if needed
                method: 'POST', // Assuming POST request, modify if needed
                dump: requestPayload // Store the entire request body in the dump field
            }
        })

          imoniter.insertdataimoniter('EKYCRequestLog', logged)

        log_id = logged?.id;

    var result = await auaapi.getKycBio(
            app_id,
            aua_server_url,
            api_key,
            crypto.randomUUID(),
            aadhaar_number,
            consent,
            pid_data,
            bio_type,
            fmr_type,
            uses_otp,
            true, // PFR
            false // LR        
           );

        const response_logged =   await prisma.EKYCResponseLog.create({
            data:{
                endpoint: 'getKycBio', // You can dynamically set the endpoint if needed
                method: 'POST', // Assuming POST request, modify if needed
                requestLogId:Number(log_id),
                dump: result // Store the entire request body in the dump field
            }
        })
        return result;
    } catch (error) {

        const errorDetails = {
            message: error.message,
            stack: error.stack,
            // You can add more details depending on the error structure (e.g., error code, response)
        };

        await prisma.EKYCResponseLog.create({
            data:{
                endpoint: 'getKycBio', // You can dynamically set the endpoint if needed
                method: 'POST', // Assuming POST request, modify if needed
                dump: errorDetails // Store the entire request body in the dump field
            }
        })


        throw error;
    }
};
}

// Common CRUD Router
class CRUDRouter extends APIMaster{
    constructor(model, customQuerysets = {}) {
        super()
        this.router = express.Router();
        this.model  = model;

        // Functionality to edit the querysets of each CRUD function separately
        this.querysets = {
            findAll     :   customQuerysets.findAll     || this.findAll.bind    (this),
            findUnique  :   customQuerysets.findUnique  || this.findUnique.bind (this),
            createEntry :   customQuerysets.createEntry || this.createEntry.bind(this),
            updateEntry :   customQuerysets.updateEntry || this.updateEntry.bind(this),
            deleteEntry :   customQuerysets.deleteEntry || this.deleteEntry.bind(this)
        };

        this.setupRoutes();
    }

    // Default Routers
    setupRoutes() {
        this.router.post('/f', this.getList.bind(this))
        // Get List of Objects
        this.router.get('/', this.getList.bind(this));

        // Get Single Object by ID
        this.router.get('/:id', this.getSingle.bind(this));

        // Create Single Object
        this.router.post('/add', this.create.bind(this));

        // Update Single Object
        this.router.patch('/edit/:id', this.update.bind(this));


        // update BM verify status   ** ONLY FOR Branch Manager

        this.router.patch('/bm_verify/:id',this.verifyData.bind(this))
        // Delete Single Object by ID
        this.router.delete('/delete/:id',this.delete.bind(this));

        // Send Email by ID
        this.router.get('/send-email/:id', this.getEmailOTP.bind(this));

        // Verify Email by ID
        this.router.post('/verify-email/:id', this.postVerifyEmailOTP.bind(this));

        // Send SMS by ID
        this.router.get('/send-sms/:id', this.getSMSOTP.bind(this));

        this.router.post('/visit-send-sms/:mobileNumber', this.getVistSMSOTP.bind(this));

        // Verify SMS OTP by ID
        this.router.post('/verify-sms/:id', this.postVerifySMSOTP.bind(this));

        this.router.post('/visit-verify-sms', this.postVisitVerifySMSOTP.bind(this));
        // Check Login
        this.router.post('/check-auth/login', is_authenticated, this.getList.bind(this));

        //reset qualifier only for BM specific

        this.router.post('/reset/qualifier/:id',is_authenticated,this.resetQualifier)


        this.router.patch('/update-progress/:id',is_authenticated,this.updatePreQualifierProgress.bind(this))


        //update source mapper


        // this.router.post('/addRemarks',is_authenticated,this.addRemark)


        this.router.patch('/resubmit/:leadId/:id',is_authenticated,this.resetBmStatus.bind(this))

                 // Update Single Object for Next Button Ghost Bug Fixed
                 this.router.patch('/next/:id', this.nextupdate.bind(this));
                 // Update Single Object for Next Button Ghost Bug Fixed
                 this.router.patch('/applicant-next/:id', this.applicantUpdate.bind(this));


                 this.router.patch('/primary-switch/:id', this.switchUpdate.bind(this));

                 this.router.patch('/active-change/:id', this.clearUploadActiveRecords.bind(this));

                 //Banking Table Deletion Route if rejected by BM


                 this.router.patch('/banking-reject/:id',is_authenticated,this.bankingReject)

                 this.router.post('/remark-logs', is_authenticated, this.addRemarkLog.bind(this));

                 this.router.post('/active-payment-api', is_authenticated, this.ActivePaymentApi.bind(this));

                 this.router.post('/error-log',  this.error_log.bind(this));   // st/up

                 this.router.patch('/hyperverge-add-log',is_authenticated,this.resetBmStatus.bind(this))

                 this.router.post('/lead-rule-check', this.oneLeadPerMinute.bind(this));

                this.router.post('/test-encrypt', this.testEncyrpt.bind(this));

                this.router.post('/performance-login', this.handlePerformanceLogin.bind(this));

                this.router.post('/faceMatchHyperverge/:id',this.faceMatchHyperverge.bind(this));

                this.router.patch('/bureau-type/:applicant_id', this.updateBureauType.bind(this));

                //    this.router.post('/performance-login', this.handlePerformanceLogin.bind(this));
 


    }  //handlePerformanceLogin

    // Router Getter
    getRouter() {
        return this.router;
    }

 
    // Queryset
    async findAll() {
        return this.model.findMany({});
    }

    async findUnique(id) {
        return this.model.findUnique({ where: { id: Number(id) } });
    }

    async createEntry(data) {
        return this.model.create({ data });
    }


    async bankingReject (req,res) {


        console.log("I AM CALLEDD")
 
        const {id} = req?.params;

        try{

           
       await prisma.bankingDetails.updateMany({
        where:{
            applicant_id:Number(id)
        },
        data:{
            extra_params:{is_deleted:true}
        }
       })


       
       let applicant_details = await prisma.applicantDetail.findUnique({
        where:{
            id:Number(id)
        }
       })

       let existing_params = applicant_details?.extra_params;

       existing_params.banking_progress = 0;

       await prisma.applicantDetail.updateMany({
        where:{
            id:Number(id)
        },
        data:{
            extra_params:existing_params
        }
       })


           
       return res.status(200).json({ message: 'Banking Deleted Successfully' });
       
        }

        catch(err) {
            console.error(err);
            return res.status(500).json({ error: 'An error occurred while updating Banking Details.' });
        }

    }


    //test encrypt

    async testEncyrpt(req,res,next) {

        try{

            const{data} = req.body;

            const encrypted = encrypt(data);


            console.log(encrypted,"Encrypted Data here")

            res.json({
                encrypted_value:encrypted
            })

        }

        catch(err){

            console.log("ERROR IN TEST",err)

            next(err)
        }
    }


    // error log - to check ** 21/02


    async error_log(req,res) {
        try {
            const logData = `${new Date().toISOString()} - ${JSON.stringify(req.body)}\n`;
       
            // Define the log file path
            const logFilePath = path.join(__dirname, "error_logs.txt");
       
            // Append the log data to the file
            fs.appendFile(logFilePath, logData, (err) => {
              if (err) {
                console.error("Failed to write error log:", err);
                return res.status(500).json({ message: "Failed to log error" });
              }
              res.status(200).json({ message: "Error logged successfully" });
            });
          } catch (err) {
            console.error("Error logging request:", err);
            res.status(500).json({ message: "Internal server error" });
          }
    }



    // get payment BCP active or random;



    async ActivePaymentApi (req,res,next){

        try{
       
        const random_type = await prisma.thirdPartyApiCollection.findMany({
            where: {
                type: 'LNT',
                // status: true,
                random: true,
            },
            select: {
                type_id: true
            }
          });

          let selectedTypeId;

          if (random_type?.length > 0) {
            const randomIndex = Math.floor(Math.random() * random_type.length);

            selectedTypeId = 'any'     // NOT GENERATING A RANDOM NUMBER AS BOTH PAYMENT METHOD CAN BE USED IN CASE OF RANDOM
        }

        else {

                const dbType = await prisma.thirdPartyApiCollection.findFirst({
            where: {
                type: 'LNT',
                status: true,
                random: false,
            },
            select: {
                type_id: true
            }
          });
            if (dbType && dbType?.type_id || dbType?.type_id == 0) {
              selectedTypeId = dbType.type_id;

              console.log("SELECTED TYPE EAR",dbType.type_id)
   
            }

        }



        if(!selectedTypeId  && selectedTypeId !== 0){
            selectedTypeId = 'any'
        }

            res.json({type:JSON.stringify(selectedTypeId)})

    }


    catch(error) {

        console.log("I AM LNT ERROR",error)
        next (error);
    }

    }





    async updateEntry(id, data) {
        // Exclude 'ekyc_data' and 'id' from the data to be updated
        const { ekyc_data, id: _, dob, ...updateData } = data; // Use _ to ignore 'id'


        console.log("UPDATED",updateData)


        // Ensure no other unwanted fields are included in updateData
        const updated = await this.model.update({
            where: { id: Number(id) }, // Keep the where clause as is
            data: updateData, // Pass only the fields you want to update
        });

        return updated;
    }

    async updateEntryold(id, data) {
        //delete data['ekyc_data'];
       // const { ekyc_data, ...updateData } = data;
       // const { ekyc_data, id: _, ...updateData } = data; // Use _ to ignore 'id'
        return this.model.update({ where: { id: Number(id) }, data });
    }

    async deleteEntry(id) {
        return this.model.delete({ where: { id: Number(id) } });
    }



    async addRemark (req,res) {

        console.log("THIS IS THE BODY",req.body);

    }



    calculateTotalProgress = (requiredFields) => {      //Calculate progress for applicant switch ** 27/12

        let totalKeys = Object?.keys(requiredFields)?.length;

        let trueCount = 0;
       
        const keys = Object?.keys(requiredFields);

        for(const field of keys) {

            if(requiredFields[field] && requiredFields[field] == true) {
                trueCount++
            }
        }

        return Math.ceil((trueCount / totalKeys) * 100);

    }


   
    async updatePreQualifierProgress(req, res, next) {

        console.log("CALLED ME")

        const { id } = req?.params;
   
        const pre_qualifier_screens = [
            'ApplicantDetail',
            'PersonalDetail',
            'AddressDetail',
            'WorkIncomeDetail',
        ];
   
        try {
            let batched_requests = [];
   
            for (const screen of pre_qualifier_screens) {

                let table;

                if(screen == 'ApplicantDetail') {
                     table = await prisma.ApplicantDetail?.findMany({
                        where: {
                            id: Number(id),
                        },
                    });
                }

                else {
                     table = await prisma[screen]?.findMany({
                        where: {
                            applicant_id: Number(id),
                        },
                    });
                }
               
   
                if (table && table?.[0]?.extra_params?.progress !== 100) {

                    console.log("TABLE HERE",table)
                    batched_requests.push(
                        prisma[screen]?.update({
                            where: {
                                id: Number(table?.[0]?.id),
                            },
                            data: {
                                extra_params: {
                                    ...table?.[0]?.extra_params,
                                    progress: 100,
                                },
                            },
                        })
                    );
                }
            }
   
            if (batched_requests.length > 0) {
                await Promise.all(batched_requests);
            }
   
            res.json({
                message: 'Updated successfully',
            });
        } catch (err) {
            console.error('Error updating pre-qualifier progress:', err);
            // next(new Error('Failed to update pre-qualifier progress'));
        }
    }


    async switchUpdate(req, res, next) {    // new merge
        try {
            const { primary_id, coapp_id } = req.body;
   
            // Fetch both applicants' details
            const primaryApplicant = await prisma.ApplicantDetail.findUnique({
                where: { id: Number(primary_id?.applicant) },
            });
   
            const coApplicant = await prisma.ApplicantDetail.findUnique({
                where: { id: Number(coapp_id?.applicant) },
            });

               //fetch existing data if primary and co applicant (address and work income)

            const existing_primary_address =  await prisma.AddressDetail.findUnique({
                where: { id: Number(primary_id?.address) }
            });

            const existing_primary_personal =  await prisma.PersonalDetail.findFirst({
                where: { applicant_id: Number(primary_id?.applicant) }
            });


            const existing_primary_work_indome = await prisma.WorkIncomeDetail.findUnique({
                where: { id: Number(primary_id?.work_income) }
            });

             const existing_coapp_personal =  await prisma.PersonalDetail.findFirst({
                where: { applicant_id: Number(coapp_id?.applicant) }
            });

            const existing_coapp_address = await prisma.AddressDetail.findUnique({
                where: { id: Number(coapp_id?.address) }
            });

            const existing_coapp_workincome = await prisma.WorkIncomeDetail.findUnique({
                where: { id: Number(coapp_id?.work_income) }
            });
   
            // Check if both applicants exist
            if (!primaryApplicant || !coApplicant) {
                return res.status(404).json({ success: false, message: 'Applicant(s) not found' });
            }


            console.log("CO APPLICANT",existing_coapp_address);


            console.log("EXISTING WORK INCOME FOR PRIMARY",existing_primary_work_indome)
   
            // Use a transaction to ensure atomicity
            await prisma.$transaction(async (prisma) => {
                // Update primary applicant
                const primary_app = await prisma.ApplicantDetail.update({
                    where: { id: Number(coapp_id?.applicant) },
                    data: {
                        applicant_type: 'Primary Applicant',
                        is_primary: true,
                    },
                });

                let personal_params_primary = {...existing_coapp_personal.extra_params}
                let address_params_primary = { ...existing_coapp_address.extra_params };

                let work_income_params_primary = {...existing_coapp_workincome.extra_params }

                // changes here ** 05/02

                if(coApplicant?.extra_params?.qualifier == true) {
                    address_params_primary.required_fields_status = {
                        ...address_params_primary.required_fields_status,
                        address_for_tax_purpose: true,
                      };

                      personal_params_primary.required_fields_status = {...personal_params_primary.required_fields_status,caste:true}

                      work_income_params_primary.required_fields_status = {...work_income_params_primary.required_fields_status,comfortable_emi:true}
                }

                else {

                    // handle personal for co applicant switching to primary

                    if(existing_coapp_personal?.caste?.length){
    personal_params_primary.required_fields_status = {...personal_params_primary.required_fields_status,caste:true}
                    }
                    else{
                            personal_params_primary.required_fields_status = {...personal_params_primary.required_fields_status,caste:false}
                    }

                    // check if address for tax purpose has a value or not
                    if (existing_coapp_address.address_for_tax_purpose !== null) {
                        address_params_primary.required_fields_status = {
                          ...address_params_primary.required_fields_status,
                          address_for_tax_purpose: true,
                        };
                }

                else {
                    address_params_primary.required_fields_status = {
                        ...address_params_primary.required_fields_status,
                        address_for_tax_purpose: false,
                      };
                }

                // work income

                if (existing_coapp_workincome.comfortable_emi !== null) {
                    work_income_params_primary.required_fields_status = {
                      ...work_income_params_primary.required_fields_status,
                      comfortable_emi: true,
                    };
            }

            else {
                work_income_params_primary.required_fields_status = {
                    ...work_income_params_primary.required_fields_status,
                    comfortable_emi: false,
                  };
            }

        }
//--------------------------------------------------

                // if (existing_coapp_address.address_for_tax_purpose !== null) {
                //   address_params_primary.required_fields_status = {
                //     ...address_params_primary.required_fields_status,
                //     address_for_tax_purpose: true,
                //   };
                // } else {

                //     if(coApplicant?.extra_params?.qualifier == true) {
                //         address_params_primary.required_fields_status = {
                //             ...address_params_primary.required_fields_status,
                //             address_for_tax_purpose: true,
                //           };
                //     }

                //     else {
                //         address_params_primary.required_fields_status = {
                //             ...address_params_primary.required_fields_status,
                //             address_for_tax_purpose: false,
                //           };
                //     }                
                // }


                // handle upload screen while switching

                let upload_parmas_primary = {...coApplicant.extra_params};

                let co_app_document_meta = {...coApplicant.document_meta}

                const property_papers = coApplicant?.document_meta?.property_paper_photos;

                const upload_selfie = coApplicant?.document_meta?.lo_selfie


                // handle case for relation with main applicant for co applicant becoming primary

                upload_parmas_primary.upload_required_fields_status.relation_with_main_applicant = true;

                //existing_coapp_personal need change


                if(property_papers) {
                    upload_parmas_primary.upload_required_fields_status.property_paper = true;
                }

                else {

                    if(primaryApplicant?.document_meta?.property_paper_photos?.length) {
                        co_app_document_meta.property_paper_photos = primaryApplicant?.document_meta?.property_paper_photos;
                        upload_parmas_primary.upload_required_fields_status.property_paper = true;
                    }

                    else {
                        upload_parmas_primary.upload_required_fields_status.property_paper = false;
                    }
                }

                if(upload_selfie) {
                    upload_parmas_primary.upload_required_fields_status.upload_selfie = true;
                }

                else {
                    if(primaryApplicant?.document_meta?.lo_selfie) {
                        co_app_document_meta.lo_selfie = primaryApplicant?.document_meta?.lo_selfie;
                        upload_parmas_primary.upload_required_fields_status.upload_selfie = true;

                        if(primaryApplicant?.extra_params?.is_upload_otp_verified == true) {
                            upload_parmas_primary.is_upload_otp_verified = true;
                        }
                    }

                    else {
                        upload_parmas_primary.upload_required_fields_status.upload_selfie = false;
                    }
                }


                const primary_applicant_update = await prisma.ApplicantDetail.update({
                    where:{
                        id:Number(coapp_id?.applicant)
                    },
                    data:{
                        extra_params:{...upload_parmas_primary,upload_progress:this.calculateTotalProgress(upload_parmas_primary?.upload_required_fields_status)},
                        document_meta:co_app_document_meta
                    }
                })


                const primary_address = await prisma.AddressDetail.update({
                    where: { id: Number(coapp_id?.address) },
                    data: {
                        extra_params:{...address_params_primary,progress:this.calculateTotalProgress(address_params_primary.required_fields_status)}
                    },
                });

                const primary_personal = await prisma.PersonalDetail.update({
                    where: { id: Number(existing_coapp_personal?.id) },
                    data: {
                        extra_params:{...personal_params_primary,progress:this.calculateTotalProgress(personal_params_primary.required_fields_status)},
                        relation_with_main_applicant:"Self"
                    },
                });

                const primary_work_income = await prisma.WorkIncomeDetail.update({
                    where: { id: Number(coapp_id?.work_income) },
                    data: {
                        extra_params:{...work_income_params_primary,progress:this.calculateTotalProgress(work_income_params_primary.required_fields_status)}
                    },
                });

                console.log("UPDATED",primary_app)
   
                // Update co-applicant
                const co_app = await prisma.ApplicantDetail.update({
                    where: { id: Number(primary_id?.applicant) },  //
                    data: {
                        applicant_type: 'Co Applicant',
                        is_primary: false,
                    },
                });


                let upload_params_coapp = {...primaryApplicant?.extra_params};

                // handle case for relation with main applicant for applicant becoming co applicant;

                if(primaryApplicant?.is_approved){
                    upload_params_coapp.upload_required_fields_status.relation_with_main_applicant = true;
                }

                else{
                                        upload_params_coapp.upload_required_fields_status.relation_with_main_applicant = false;

                }

               
                if(upload_params_coapp?.upload_required_fields_status?.hasOwnProperty("property_paper")) {
                    delete upload_params_coapp.upload_required_fields_status.property_paper;
                }

                if(upload_params_coapp?.upload_required_fields_status?.hasOwnProperty("upload_selfie")) {
                    delete upload_params_coapp.upload_required_fields_status.upload_selfie;
                }

                let personal_params_coapp = {...existing_primary_personal.extra_params};

                delete personal_params_coapp.required_fields_status.caste;

                let address_params_coapp = {...existing_primary_address.extra_params};

                delete address_params_coapp.required_fields_status.address_for_tax_purpose;


                console.log(address_params_coapp);

                 const co_app_personal = await prisma.PersonalDetail.update({
                    where: { id: Number(existing_primary_personal?.id) },  //
                    data: {
                        extra_params:{...personal_params_coapp,progress:this.calculateTotalProgress(personal_params_coapp.required_fields_status)},
                        relation_with_main_applicant:null
                    },
                });


                const co_app_address = await prisma.AddressDetail.update({
                    where: { id: Number(primary_id?.address) },  //
                    data: {
                        extra_params:{...address_params_coapp,progress:this.calculateTotalProgress(address_params_coapp.required_fields_status)}
                    },
                });

                console.log("UPDATED ONE",co_app_address);

                // need to be here

                let work_income_params_co_app = {...existing_primary_work_indome?.extra_params}

                if(work_income_params_co_app) {
                   work_income_params_co_app.required_fields_status.no_of_dependents = true;
                   delete work_income_params_co_app.required_fields_status.comfortable_emi
                   work_income_params_co_app.required_fields_status.total_family_number = true;
                   work_income_params_co_app.required_fields_status.total_household_income = true;
                }


                const co_app_work_income = await prisma.WorkIncomeDetail.update({
                    where: { id: Number(primary_id?.work_income) },  //
                    data: {
                        extra_params:{...work_income_params_co_app,progress:this.calculateTotalProgress(work_income_params_co_app?.required_fields_status)
                        }
                    },
                });
                console.log("COAPP",co_app)

                console.log("REFERENCE",upload_params_coapp)


            const upload_update_coapp = await prisma.ApplicantDetail.update({
                where:{
                    id:Number(primary_id?.applicant)
                },
                data:{
                    extra_params:{...upload_params_coapp,upload_progress:this.calculateTotalProgress(upload_params_coapp?.upload_required_fields_status)}
                }
            })


            // reset relation with main applicant for all other applicants if exists


            try{

            const other_applicants = await prisma.ApplicantDetail.findMany({
                where:{
                    id:{
                        notIn:[Number(primary_id?.applicant),Number(coapp_id?.applicant)]                    
                    },
                lead_id:Number(primary_app?.lead_id),
                },
                    select:{
                        isApproved:true,
                        extra_params:true,
                        id:true
                    }
            });


            if(other_applicants?.length){

                let batch_req_final = [];

                for(const other of other_applicants){

                        let extra_params_app = structuredClone(other?.extra_params || {});

                        extra_params_app.upload_required_fields_status.relation_with_main_applicant = false;


                        batch_req_final.push(prisma.PersonalDetail.update({
                            where:{
                                applicant_id:Number(other?.id)
                            },
                            data:{
                                relation_with_main_applicant:"",
                            }
                        }));

                          batch_req_final.push(prisma.ApplicantDetail.update({
                            where:{
                                id:Number(other?.id)
                            },
                            data:{
                                extra_params:extra_params_app,
                            }
                        }))
                     //
                }

                if(batch_req_final?.length){
                    const resolved = await Promise.allSettled(batch_req_final)
                }
            }

        }

        catch(error){

            console.log("Error resetting applicants",error);
        }

            });

            res.json({ success: true });
        } catch (error) {
            console.error(error);
            res.status(500).json({ success: false, message: 'Internal server error' });
        }

       
    }


     async switchUpdateOld1(req, res, next) {    // new merge
        try {
            const { primary_id, coapp_id } = req.body;
   
            // Fetch both applicants' details
            const primaryApplicant = await prisma.ApplicantDetail.findUnique({
                where: { id: Number(primary_id?.applicant) },
            });
   
            const coApplicant = await prisma.ApplicantDetail.findUnique({
                where: { id: Number(coapp_id?.applicant) },
            });

               //fetch existing data if primary and co applicant (address and work income)

            const existing_primary_address =  await prisma.AddressDetail.findUnique({
                where: { id: Number(primary_id?.address) }
            });

            const existing_primary_personal =  await prisma.PersonalDetail.findFirst({
                where: { applicant_id: Number(primary_id?.applicant) }
            });


            const existing_primary_work_indome = await prisma.WorkIncomeDetail.findUnique({
                where: { id: Number(primary_id?.work_income) }
            });

             const existing_coapp_personal =  await prisma.PersonalDetail.findFirst({
                where: { applicant_id: Number(coapp_id?.applicant) }
            });

            const existing_coapp_address = await prisma.AddressDetail.findUnique({
                where: { id: Number(coapp_id?.address) }
            });

            const existing_coapp_workincome = await prisma.WorkIncomeDetail.findUnique({
                where: { id: Number(coapp_id?.work_income) }
            });
   
            // Check if both applicants exist
            if (!primaryApplicant || !coApplicant) {
                return res.status(404).json({ success: false, message: 'Applicant(s) not found' });
            }


            console.log("CO APPLICANT",existing_coapp_address);


            console.log("EXISTING WORK INCOME FOR PRIMARY",existing_primary_work_indome)
   
            // Use a transaction to ensure atomicity
            await prisma.$transaction(async (prisma) => {
                // Update primary applicant
                const primary_app = await prisma.ApplicantDetail.update({
                    where: { id: Number(coapp_id?.applicant) },
                    data: {
                        applicant_type: 'Primary Applicant',
                        is_primary: true,
                    },
                });

                let personal_params_primary = {...existing_coapp_personal.extra_params}
                let address_params_primary = { ...existing_coapp_address.extra_params };

                let work_income_params_primary = {...existing_coapp_workincome.extra_params }

                // changes here ** 05/02

                if(coApplicant?.extra_params?.qualifier == true) {
                    address_params_primary.required_fields_status = {
                        ...address_params_primary.required_fields_status,
                        address_for_tax_purpose: true,
                      };

                      personal_params_primary.required_fields_status = {...personal_params_primary.required_fields_status,caste:true}

                      work_income_params_primary.required_fields_status = {...work_income_params_primary.required_fields_status,comfortable_emi:true}
                }

                else {

                    // handle personal for co applicant switching to primary

                    if(existing_coapp_personal?.caste?.length){
    personal_params_primary.required_fields_status = {...personal_params_primary.required_fields_status,caste:true}
                    }
                    else{
                            personal_params_primary.required_fields_status = {...personal_params_primary.required_fields_status,caste:false}
                    }

                    // check if address for tax purpose has a value or not
                    if (existing_coapp_address.address_for_tax_purpose !== null) {
                        address_params_primary.required_fields_status = {
                          ...address_params_primary.required_fields_status,
                          address_for_tax_purpose: true,
                        };
                }

                else {
                    address_params_primary.required_fields_status = {
                        ...address_params_primary.required_fields_status,
                        address_for_tax_purpose: false,
                      };
                }

                // work income

                if (existing_coapp_workincome.comfortable_emi !== null) {
                    work_income_params_primary.required_fields_status = {
                      ...work_income_params_primary.required_fields_status,
                      comfortable_emi: true,
                    };
            }

            else {
                work_income_params_primary.required_fields_status = {
                    ...work_income_params_primary.required_fields_status,
                    comfortable_emi: false,
                  };
            }

        }
//--------------------------------------------------

                // if (existing_coapp_address.address_for_tax_purpose !== null) {
                //   address_params_primary.required_fields_status = {
                //     ...address_params_primary.required_fields_status,
                //     address_for_tax_purpose: true,
                //   };
                // } else {

                //     if(coApplicant?.extra_params?.qualifier == true) {
                //         address_params_primary.required_fields_status = {
                //             ...address_params_primary.required_fields_status,
                //             address_for_tax_purpose: true,
                //           };
                //     }

                //     else {
                //         address_params_primary.required_fields_status = {
                //             ...address_params_primary.required_fields_status,
                //             address_for_tax_purpose: false,
                //           };
                //     }                
                // }


                // handle upload screen while switching

                let upload_parmas_primary = {...coApplicant.extra_params};

                let co_app_document_meta = {...coApplicant.document_meta}

                const property_papers = coApplicant?.document_meta?.property_paper_photos;

                const upload_selfie = coApplicant?.document_meta?.lo_selfie


                // handle case for relation with main applicant for co applicant becoming primary

                upload_parmas_primary.upload_required_fields_status.relation_with_main_applicant = true;

                //existing_coapp_personal need change


                if(property_papers) {
                    upload_parmas_primary.upload_required_fields_status.property_paper = true;
                }

                else {

                    if(primaryApplicant?.document_meta?.property_paper_photos?.length) {
                        co_app_document_meta.property_paper_photos = primaryApplicant?.document_meta?.property_paper_photos;
                        upload_parmas_primary.upload_required_fields_status.property_paper = true;
                    }

                    else {
                        upload_parmas_primary.upload_required_fields_status.property_paper = false;
                    }
                }

                if(upload_selfie) {
                    upload_parmas_primary.upload_required_fields_status.upload_selfie = true;
                }

                else {
                    if(primaryApplicant?.document_meta?.lo_selfie) {
                        co_app_document_meta.lo_selfie = primaryApplicant?.document_meta?.lo_selfie;
                        upload_parmas_primary.upload_required_fields_status.upload_selfie = true;

                        if(primaryApplicant?.extra_params?.is_upload_otp_verified == true) {
                            upload_parmas_primary.is_upload_otp_verified = true;
                        }
                    }

                    else {
                        upload_parmas_primary.upload_required_fields_status.upload_selfie = false;
                    }
                }


                const primary_applicant_update = await prisma.ApplicantDetail.update({
                    where:{
                        id:Number(coapp_id?.applicant)
                    },
                    data:{
                        extra_params:{...upload_parmas_primary,upload_progress:this.calculateTotalProgress(upload_parmas_primary?.upload_required_fields_status)},
                        document_meta:co_app_document_meta
                    }
                })


                const primary_address = await prisma.AddressDetail.update({
                    where: { id: Number(coapp_id?.address) },
                    data: {
                        extra_params:{...address_params_primary,progress:this.calculateTotalProgress(address_params_primary.required_fields_status)}
                    },
                });

                const primary_personal = await prisma.PersonalDetail.update({
                    where: { id: Number(existing_coapp_personal?.id) },
                    data: {
                        extra_params:{...personal_params_primary,progress:this.calculateTotalProgress(personal_params_primary.required_fields_status)},
                        relation_with_main_applicant:"Self"
                    },
                });

                const primary_work_income = await prisma.WorkIncomeDetail.update({
                    where: { id: Number(coapp_id?.work_income) },
                    data: {
                        extra_params:{...work_income_params_primary,progress:this.calculateTotalProgress(work_income_params_primary.required_fields_status)}
                    },
                });

                console.log("UPDATED",primary_app)
   
                // Update co-applicant
                const co_app = await prisma.ApplicantDetail.update({
                    where: { id: Number(primary_id?.applicant) },  //
                    data: {
                        applicant_type: 'Co Applicant',
                        is_primary: false,
                    },
                });


                let upload_params_coapp = {...primaryApplicant?.extra_params};

                // handle case for relation with main applicant for applicant becoming co applicant;

                if(primaryApplicant?.is_approved){
                    upload_params_coapp.upload_required_fields_status.relation_with_main_applicant = true;
                }

                else{
                                        upload_params_coapp.upload_required_fields_status.relation_with_main_applicant = false;

                }

               
                if(upload_params_coapp?.upload_required_fields_status?.hasOwnProperty("property_paper")) {
                    delete upload_params_coapp.upload_required_fields_status.property_paper;
                }

                if(upload_params_coapp?.upload_required_fields_status?.hasOwnProperty("upload_selfie")) {
                    delete upload_params_coapp.upload_required_fields_status.upload_selfie;
                }

                let personal_params_coapp = {...existing_primary_personal.extra_params};

                delete personal_params_coapp.required_fields_status.caste;

                let address_params_coapp = {...existing_primary_address.extra_params};

                delete address_params_coapp.required_fields_status.address_for_tax_purpose;


                console.log(address_params_coapp);

                 const co_app_personal = await prisma.PersonalDetail.update({
                    where: { id: Number(existing_primary_personal?.id) },  //
                    data: {
                        extra_params:{...personal_params_coapp,progress:this.calculateTotalProgress(personal_params_coapp.required_fields_status)},
                        relation_with_main_applicant:null
                    },
                });


                const co_app_address = await prisma.AddressDetail.update({
                    where: { id: Number(primary_id?.address) },  //
                    data: {
                        extra_params:{...address_params_coapp,progress:this.calculateTotalProgress(address_params_coapp.required_fields_status)}
                    },
                });

                console.log("UPDATED ONE",co_app_address);

                // need to be here

                let work_income_params_co_app = {...existing_primary_work_indome?.extra_params}

                if(work_income_params_co_app) {
                   work_income_params_co_app.required_fields_status.no_of_dependents = true;
                   delete work_income_params_co_app.required_fields_status.comfortable_emi
                   work_income_params_co_app.required_fields_status.total_family_number = true;
                   work_income_params_co_app.required_fields_status.total_household_income = true;
                }


                const co_app_work_income = await prisma.WorkIncomeDetail.update({
                    where: { id: Number(primary_id?.work_income) },  //
                    data: {
                        extra_params:{...work_income_params_co_app,progress:this.calculateTotalProgress(work_income_params_co_app?.required_fields_status)
                        }
                    },
                });
                console.log("COAPP",co_app)

                console.log("REFERENCE",upload_params_coapp)


            const upload_update_coapp = await prisma.ApplicantDetail.update({
                where:{
                    id:Number(primary_id?.applicant)
                },
                data:{
                    extra_params:{...upload_params_coapp,upload_progress:this.calculateTotalProgress(upload_params_coapp?.upload_required_fields_status)}
                }
            })


            // reset relation with main applicant for all other applicants if exists


            try{

            const other_applicants = await prisma.ApplicantDetail.findMany({
                where:{
                    id:{
                        notIn:[Number(primary_id?.applicant),Number(coapp_id?.applicant)]                    
                    },
                lead_id:Number(primary_app?.lead_id),
                },
                    select:{
                        isApproved:true,
                        extra_params:true,
                        id:true
                    }
            });


            if(other_applicants?.length){

                let batch_req_final = [];

                for(const other of other_applicants){

                    if(!other?.isApproved || other?.isApproved == false){

                        let extra_params_app = structuredClone(other?.extra_params || {});

                        extra_params_app.upload_required_fields_status.relation_with_main_applicant = false;


                        batch_req_final.push(prisma.PersonalDetail.update({
                            where:{
                                applicant_id:Number(other?.id)
                            },
                            data:{
                                relation_with_main_applicant:"",
                            }
                        }));

                          batch_req_final.push(prisma.ApplicantDetail.update({
                            where:{
                                id:Number(other?.id)
                            },
                            data:{
                                extra_params:extra_params_app,
                            }
                        }))
                    }
                }

                if(batch_req_final?.length){
                    const resolved = await Promise.allSettled(batch_req_final)
                }
            }

        }

        catch(error){

            console.log("Error resetting applicants",error);
        }

            });

            res.json({ success: true });
        } catch (error) {
            console.error(error);
            res.status(500).json({ success: false, message: 'Internal server error' });
        }

       
    }


    async switchUpdateOld(req, res, next) {    // new merge
        try {
            const { primary_id, coapp_id } = req.body;
   
            // Fetch both applicants' details
            const primaryApplicant = await prisma.ApplicantDetail.findUnique({
                where: { id: Number(primary_id?.applicant) },
            });
   
            const coApplicant = await prisma.ApplicantDetail.findUnique({
                where: { id: Number(coapp_id?.applicant) },
            });

               //fetch existing data if primary and co applicant (address and work income)

            const existing_primary_address =  await prisma.AddressDetail.findUnique({
                where: { id: Number(primary_id?.address) }
            });

            const existing_primary_personal =  await prisma.PersonalDetail.findFirst({
                where: { applicant_id: Number(primary_id?.applicant) }
            });


            const existing_primary_work_indome = await prisma.WorkIncomeDetail.findUnique({
                where: { id: Number(primary_id?.work_income) }
            });

             const existing_coapp_personal =  await prisma.PersonalDetail.findFirst({
                where: { applicant_id: Number(coapp_id?.applicant) }
            });

            const existing_coapp_address = await prisma.AddressDetail.findUnique({
                where: { id: Number(coapp_id?.address) }
            });

            const existing_coapp_workincome = await prisma.WorkIncomeDetail.findUnique({
                where: { id: Number(coapp_id?.work_income) }
            });
   
            // Check if both applicants exist
            if (!primaryApplicant || !coApplicant) {
                return res.status(404).json({ success: false, message: 'Applicant(s) not found' });
            }


            console.log("CO APPLICANT",existing_coapp_address);


            console.log("EXISTING WORK INCOME FOR PRIMARY",existing_primary_work_indome)
   
            // Use a transaction to ensure atomicity
            await prisma.$transaction(async (prisma) => {
                // Update primary applicant
                const primary_app = await prisma.ApplicantDetail.update({
                    where: { id: Number(coapp_id?.applicant) },
                    data: {
                        applicant_type: 'Primary Applicant',
                        is_primary: true,
                    },
                });

                let personal_params_primary = {...existing_coapp_personal.extra_params}
                let address_params_primary = { ...existing_coapp_address.extra_params };

                let work_income_params_primary = {...existing_coapp_workincome.extra_params }

                // changes here ** 05/02

                if(coApplicant?.extra_params?.qualifier == true) {
                    address_params_primary.required_fields_status = {
                        ...address_params_primary.required_fields_status,
                        address_for_tax_purpose: true,
                      };

                      personal_params_primary.required_fields_status = {...personal_params_primary.required_fields_status,caste:true}

                      work_income_params_primary.required_fields_status = {...work_income_params_primary.required_fields_status,comfortable_emi:true}
                }

                else {

                    // handle personal for co applicant switching to primary

                    if(existing_coapp_personal?.caste?.length){
    personal_params_primary.required_fields_status = {...personal_params_primary.required_fields_status,caste:true}
                    }
                    else{
                            personal_params_primary.required_fields_status = {...personal_params_primary.required_fields_status,caste:false}
                    }

                    // check if address for tax purpose has a value or not
                    if (existing_coapp_address.address_for_tax_purpose !== null) {
                        address_params_primary.required_fields_status = {
                          ...address_params_primary.required_fields_status,
                          address_for_tax_purpose: true,
                        };
                }

                else {
                    address_params_primary.required_fields_status = {
                        ...address_params_primary.required_fields_status,
                        address_for_tax_purpose: false,
                      };
                }

                // work income

                if (existing_coapp_workincome.comfortable_emi !== null) {
                    work_income_params_primary.required_fields_status = {
                      ...work_income_params_primary.required_fields_status,
                      comfortable_emi: true,
                    };
            }

            else {
                work_income_params_primary.required_fields_status = {
                    ...work_income_params_primary.required_fields_status,
                    comfortable_emi: false,
                  };
            }

        }
//--------------------------------------------------

                // if (existing_coapp_address.address_for_tax_purpose !== null) {
                //   address_params_primary.required_fields_status = {
                //     ...address_params_primary.required_fields_status,
                //     address_for_tax_purpose: true,
                //   };
                // } else {

                //     if(coApplicant?.extra_params?.qualifier == true) {
                //         address_params_primary.required_fields_status = {
                //             ...address_params_primary.required_fields_status,
                //             address_for_tax_purpose: true,
                //           };
                //     }

                //     else {
                //         address_params_primary.required_fields_status = {
                //             ...address_params_primary.required_fields_status,
                //             address_for_tax_purpose: false,
                //           };
                //     }                
                // }


                // handle upload screen while switching

                let upload_parmas_primary = {...coApplicant.extra_params};

                let co_app_document_meta = {...coApplicant.document_meta}

                const property_papers = coApplicant?.document_meta?.property_paper_photos;

                const upload_selfie = coApplicant?.document_meta?.lo_selfie


                // handle case for relation with main applicant for co applicant becoming primary

                upload_parmas_primary.upload_required_fields_status.relation_with_main_applicant = true;

                //existing_coapp_personal need change


                if(property_papers) {
                    upload_parmas_primary.upload_required_fields_status.property_paper = true;
                }

                else {

                    if(primaryApplicant?.document_meta?.property_paper_photos?.length) {
                        co_app_document_meta.property_paper_photos = primaryApplicant?.document_meta?.property_paper_photos;
                        upload_parmas_primary.upload_required_fields_status.property_paper = true;
                    }

                    else {
                        upload_parmas_primary.upload_required_fields_status.property_paper = false;
                    }
                }

                if(upload_selfie) {
                    upload_parmas_primary.upload_required_fields_status.upload_selfie = true;
                }

                else {
                    if(primaryApplicant?.document_meta?.lo_selfie) {
                        co_app_document_meta.lo_selfie = primaryApplicant?.document_meta?.lo_selfie;
                        upload_parmas_primary.upload_required_fields_status.upload_selfie = true;

                        if(primaryApplicant?.extra_params?.is_upload_otp_verified == true) {
                            upload_parmas_primary.is_upload_otp_verified = true;
                        }
                    }

                    else {
                        upload_parmas_primary.upload_required_fields_status.upload_selfie = false;
                    }
                }


                const primary_applicant_update = await prisma.ApplicantDetail.update({
                    where:{
                        id:Number(coapp_id?.applicant)
                    },
                    data:{
                        extra_params:{...upload_parmas_primary,upload_progress:this.calculateTotalProgress(upload_parmas_primary?.upload_required_fields_status)},
                        document_meta:co_app_document_meta
                    }
                })


                const primary_address = await prisma.AddressDetail.update({
                    where: { id: Number(coapp_id?.address) },
                    data: {
                        extra_params:{...address_params_primary,progress:this.calculateTotalProgress(address_params_primary.required_fields_status)}
                    },
                });

                const primary_personal = await prisma.PersonalDetail.update({
                    where: { id: Number(existing_coapp_personal?.id) },
                    data: {
                        extra_params:{...personal_params_primary,progress:this.calculateTotalProgress(personal_params_primary.required_fields_status)},
                        relation_with_main_applicant:"Self"
                    },
                });

                const primary_work_income = await prisma.WorkIncomeDetail.update({
                    where: { id: Number(coapp_id?.work_income) },
                    data: {
                        extra_params:{...work_income_params_primary,progress:this.calculateTotalProgress(work_income_params_primary.required_fields_status)}
                    },
                });

                console.log("UPDATED",primary_app)
   
                // Update co-applicant
                const co_app = await prisma.ApplicantDetail.update({
                    where: { id: Number(primary_id?.applicant) },  //
                    data: {
                        applicant_type: 'Co Applicant',
                        is_primary: false,
                    },
                });


                let upload_params_coapp = {...primaryApplicant?.extra_params};

                // handle case for relation with main applicant for applicant becoming co applicant;

                if(primaryApplicant?.is_approved){
                    upload_params_coapp.upload_required_fields_status.relation_with_main_applicant = true;
                }

                else{
                                        upload_params_coapp.upload_required_fields_status.relation_with_main_applicant = false;

                }

               
                if(upload_params_coapp?.upload_required_fields_status?.hasOwnProperty("property_paper")) {
                    delete upload_params_coapp.upload_required_fields_status.property_paper;
                }

                if(upload_params_coapp?.upload_required_fields_status?.hasOwnProperty("upload_selfie")) {
                    delete upload_params_coapp.upload_required_fields_status.upload_selfie;
                }

                let personal_params_coapp = {...existing_primary_personal.extra_params};

                delete personal_params_coapp.required_fields_status.caste;

                let address_params_coapp = {...existing_primary_address.extra_params};

                delete address_params_coapp.required_fields_status.address_for_tax_purpose;


                console.log(address_params_coapp);

                 const co_app_personal = await prisma.PersonalDetail.update({
                    where: { id: Number(existing_primary_personal?.id) },  //
                    data: {
                        extra_params:{...personal_params_coapp,progress:this.calculateTotalProgress(personal_params_coapp.required_fields_status)},
                        relation_with_main_applicant:null
                    },
                });


                const co_app_address = await prisma.AddressDetail.update({
                    where: { id: Number(primary_id?.address) },  //
                    data: {
                        extra_params:{...address_params_coapp,progress:this.calculateTotalProgress(address_params_coapp.required_fields_status)}
                    },
                });

                console.log("UPDATED ONE",co_app_address);

                // need to be here

                let work_income_params_co_app = {...existing_primary_work_indome?.extra_params}

                if(work_income_params_co_app) {
                   work_income_params_co_app.required_fields_status.no_of_dependents = true;
                   delete work_income_params_co_app.required_fields_status.comfortable_emi
                   work_income_params_co_app.required_fields_status.total_family_number = true;
                   work_income_params_co_app.required_fields_status.total_household_income = true;
                }


                const co_app_work_income = await prisma.WorkIncomeDetail.update({
                    where: { id: Number(primary_id?.work_income) },  //
                    data: {
                        extra_params:{...work_income_params_co_app,progress:this.calculateTotalProgress(work_income_params_co_app?.required_fields_status)
                        }
                    },
                });
                console.log("COAPP",co_app)

                console.log("REFERENCE",upload_params_coapp)


            const upload_update_coapp = await prisma.ApplicantDetail.update({
                where:{
                    id:Number(primary_id?.applicant)
                },
                data:{
                    extra_params:{...upload_params_coapp,upload_progress:this.calculateTotalProgress(upload_params_coapp?.upload_required_fields_status)}
                }
            })

            });

            res.json({ success: true });
        } catch (error) {
            console.error(error);
            res.status(500).json({ success: false, message: 'Internal server error' });
        }

       
    }


    async clearUploadActiveRecords(req,res,next){

        try{
        
        const {id} = req?.params;

        const clearType = req?.query?.type;

        const updated_record = await prisma.UploadDocument.updateMany({
            where:{
                applicant_id:Number(id),
                document_type:{
                    in:clearType?.length?clearType:['Application Form']
                }
            },
            data:{
                active:false
            }

        });

        return res.json({
            message:"successfully updated **"
        })

        }
        
        catch(err){

            next(err)
        }
    }

    async addHyperLog(req,res,next) {

        try{

        const {body} = req.body;

        if(!body || body == {}) throw new Error("No Request Body Found")

        }

        catch(err){

            next(err)

        }


    }


    async resetBmStatus(req, res) {
        // Reset bm status to null while re-submitting lead
        const { leadId, id } = req.params;



        // if applicant is already approved (isApproved) return early

        const data =  await prisma.ApplicantDetail.findUnique({
            where: { id: Number(id) },
        });


        const applicant_type = data?.applicant_type;

        const isPrimary = data?.is_primary;


        if(data?.isApproved) {

            return res.status(200).json({ message: 'BM status reset successfully for all tables.' });

        }
   
        // List of tables to reset
        const tables = ['ApplicantDetail', 'PropertyDetail', 'PersonalDetail', 'WorkIncomeDetail', 'BankingDetails', 'AddressDetail'];

        const pre_qualifier_screens = ['ApplicantDetail','PersonalDetail', 'WorkIncomeDetail','AddressDetail']


        let first_4_screens;

        let last_4_screens;


        let primary_applicant = false;


        try {
            for(const screen of pre_qualifier_screens) {
                let result;

                if(screen == 'ApplicantDetail') {
                    result =  await prisma[screen].findMany({
                        where: { id: Number(id) },
                    });
                }

                else {
                    result =  await prisma[screen].findMany({
                        where: { applicant_id: Number(id) },
                    });
                }

                if(result[0]?.bm_status == false) {
                    first_4_screens = false;
                }

                if(result[0]?.is_primary == true) {
                    primary_applicant = true;
                }
            }

            const lead = await prisma.lead?.findUnique({
                where:{
                    id:Number(leadId)
                }
            })

            const banking = await prisma.bankingDetails?.findMany({
                where:{
                    applicant_id:Number(id)
                }
            })


            const property = await prisma.propertyDetail.findMany({
                where: { lead_id: Number(leadId) },

            })

            const upload = await prisma.applicantDetail.findMany(
                { where: { id: Number(id) },
            }
            )


            const reject_count = lead?.reject_count;

            console.log("ID",id)

            console.log("STATUS APP",upload[0]?.upload_bm_status)

            if(banking?.filter((bank)=>!bank?.extra_params)?.length && banking?.filter((bank)=>!bank?.extra_params)?.[0]?.bm_status == null && reject_count > 0 || property[0]?.bm_status == false && primary_applicant == true|| upload[0]?.upload_bm_status == false) {
                last_4_screens = false;
            }


            console.log("SCREEENEEN",last_4_screens)


        }

        catch(err) {
            console.log(err)
        }
   
        try {
            // Loop through each table
            for (const table of tables) {
                // Dynamically access the Prisma client method using the table name



                //** IF FIRST ANY OF THE FIRST 4 SCREENS ARE ALREADY REJECTED BM WOULD NEED TO RE VERIFY ALL 4 SCREENS *



                if(table == "ApplicantDetail") {

                    const record = await prisma.ApplicantDetail.findUnique({
                        where: {
                            id: Number(id)
                        }
                    });
               
                    if (record && record.document_meta) {
                        const keys = Object.keys(record.document_meta);
               
                        keys.forEach((data) => {
                            record.document_meta[data]?.forEach((rec) => {

                                // Feedback changes **

                                if(rec.bm_status == false) {
                                    rec.bm_status = null;
                                }
                            });
                        });


                       
                       
                       
                        record.extra_params.upload_progress = 100;    // ** 26/12
                       


                        //Feedback Changes **
                        let data = {};

                        //setting upload progress to 100 by default **26/12

                        data = {...data,extra_params:record?.extra_params}

                        if(record?.bm_status == false || first_4_screens == false) {    // If section is already rejected then only it will be sent for reverification
                            data = {...data,bm_status:null}
                        }
                       
                        if(last_4_screens == false || first_4_screens == false) {
                            data = {...data,upload_bm_status:null}
                        }

                        data = {...data,document_meta: record.document_meta}
               
                        await prisma[table].updateMany({
                            where: { id: Number(id) },
                            data: data
                        });
                }
            }

                else if(table == 'PropertyDetail') {

                    const property_details = await prisma[table].findMany({
                        where: { lead_id: Number(leadId) },
                    });

                    const record = await prisma.ApplicantDetail.findUnique({
                        where: {
                            id: Number(id)
                        }
                    });


                    //          setApiResponse(failurePage)


                    console.log("PROPERTY",property_details)


                    if(record?.is_primary == true) {

                        if(last_4_screens == false || first_4_screens == false) {
                            await prisma[table].updateMany({
                                where: { lead_id: Number(leadId) },
                                data: { bm_status: null }
                            });
                        }
                    }

                    // if(property_details?.[0]?.bm_status == false || last_4_screens == false && record?.is_primary == true) {

                   
                    // }
                }


                else {

                    let table_data =  await prisma[table].findMany({
                        where: { applicant_id: Number(id) },
                    });

                    if(['PersonalDetail', 'WorkIncomeDetail','AddressDetail'].includes(table)) {

                        if(first_4_screens == false) {
                            await prisma[table].updateMany({
                                where: { applicant_id: Number(id) },
                                data: { bm_status: null }
                            });
                        }
                    }

                    else {
                        if(last_4_screens == false || first_4_screens == false) {
                            await prisma[table].updateMany({
                                where: { applicant_id: Number(id) },
                                data: { bm_status: null }
                            });
                        }

                    }

                }
               
            }

            try{

            // additional check if applicant type is switched to null or not ** some cases

            const finalApplicant = await prisma.applicantDetail.findUnique({
                where:{
                    id:Number(id)
                }
            });

            console.log("TYPE",finalApplicant?.applicant_type)

            if(!finalApplicant?.applicant_type || finalApplicant?.applicant_type == null) {

                let updateObj = {};

                if(!applicant_type || applicant_type == null) {
                    updateObj.applicant_type = isPrimary == true?'Primary Applicant':'Co Applicant'
                }

                if(applicant_type) {
                    updateObj.applicant_type = applicant_type
                }


                const updatedFinal = await prisma.applicantDetail.update({
                    where:{
                        id:Number(id)
                    },
                    data:updateObj
                })

                
            }


            // additional check if address detail percentage is 100 or not

            const address_data = await prisma.AddressDetail.findFirst({
                where:{
                    applicant_id:Number(id)
                }
            });

            if(!address_data) throw new Error("No Address Found");

            let extra_params_address = structuredClone(address_data?.extra_params);

            let updateRequired = false;

            if(extra_params_address?.progress !== 100){
                updateRequired = true;
                extra_params_address.progress = 100;
            };

            if(updateRequired == true){
                const updatedAddress = await prisma.AddressDetail.update({
                    where:{
                        id:Number(address_data?.id)
                    },
                    data:{
                        extra_params:extra_params_address
                    }
                })
            }
        }
       
        catch(err) {
            console.log("**ERROR UPDATING APPLICANT TYPE",err)
        }
   
            // Send a success response
            return res.status(200).json({ message: 'BM status reset successfully for all tables.' });
        } catch (error) {
            // Handle any errors that occur during the update
            console.error(error);
            return res.status(500).json({ error: 'An error occurred while resetting BM status.' });
        }
    }

    async updateBureauType(req, res, next) {
        try {
            const { applicant_id } = req.params;

            const updatedRecord = await prisma.personalDetail.update({
                where: {
                    applicant_id: Number(applicant_id)
                },
                data: {
                    bre99_bureau_type: "HIGHMARK"
                }
            });
            res.json({ updatedRecord })
        } catch (error) {
            next(error);
        }
    }


    // View Functions
    async getList(req, res, next) {
        try {
            const objects = await this.querysets.findAll();
            if (!objects) throw Error('No data found');
            res.json(objects);
        } catch (error) {
            next(error);
        }
    }

    async getSingle(req, res, next) {
        try {
            const { id } = req.params;

              const include = Array.isArray(req.query.include)
            ? req.query.include
            : req.query.include?.split(',') || [];

        let uploads = [];

            if(include && include?.length){

                   uploads = await prisma.UploadDocument.findMany({
                    where:{
                        applicant_id:Number(id),
                        document_type:{
                            in:include
                        },
                    }
                });
            }



            let object = await this.querysets.findUnique(id);
            if (!object) throw Error('No data found');

            if(object?.ekyc_data!=null && object?.ekyc_data.err==false){
                object=eKycApplicantdata(object);
            }

            if(include && include?.length && uploads?.length && object){

                let changed;

                let meta = object.document_meta;
                
                for(const inc of include){

                    if (!Array.isArray(meta[inc])) {
                        continue;
                }

                    let find = meta[inc].some(doc => doc?.active === true)
                    
                    if(find) continue;

                    let filtered = uploads?.filter((arg)=>{
                        return arg?.document_type == inc
                    });

                       if (filtered.length) {
                    meta[inc] = filtered;
                    changed = true;
                }
                }
                
                   // update the meta applicant

                   if (changed) {
                await prisma.ApplicantDetail.update({
                    where: { id: Number(id) },
                    data: { document_meta: meta }
                });
                object.document_meta = meta;
            }
            }
            res.json(object);
        } catch (error) {
            next(error);
        }
    }

    async create(req, res, next) {
        try {
            const data = req.body;

            console.log("HIT CREATE")

            if(req.baseUrl.includes('property')) {

                const lead_id = data?.lead_id;

                // check if lead_id already exist in the table

                const existing_property = await prisma.propertyDetail.findFirst({
                    where:{
                        lead_id:lead_id
                    }
                });

                if(existing_property?.id) {
                   
                    res.status(500).json({
                        message:"Already Exists",
                        table:existing_property,
                    })

                    return;
                }

            }


            // if(req.baseUrl.includes('work-income')) {

            //     const applicant_id = data?.applicant_id;

            //     // check if lead_id already exist in the table

            //     const existing_work_income = await prisma.WorkIncomeDetail.findFirst({
            //         where:{
            //             applicant_id:Number(applicant_id)
            //         }
            //     });

            //     if(existing_work_income?.id) {
                   
            //         res.status(500).json({
            //             message:"Already Exists",
            //             table:existing_work_income,
            //         })

            //         return;
            //     }


            // }


            
                            if(req.baseUrl.includes('address')) {

                                const applicant_id = data?.applicant_id;


                                const applicant = await prisma.ApplicantDetail.findFirst({
                                    where:{
                                        id:Number(applicant_id)
                                    }
                                });

                                let existing_address = await prisma.AddressDetail.findFirst({
                                    where:{
                                     applicant_id:Number(applicant_id)
                                    }
                                });


                                 if((applicant?.ekyc_data!=null && applicant?.ekyc_data?.err==false) || applicant?.is_ekyc_verified){

                                    existing_address = eKycAddressdata(existing_address);
                                 }


                                if(existing_address?.id){
                                     res.status(500).json({
                        message:"exists",
                        table:existing_address,
                    })

                    return;
                                }

                            }


            if (!data.extra_params) data.extra_params = PrismaClient.JsonNull;
            data.created_at = new Date();
            data.updated_at = new Date();

            
            // if(req.baseUrl.includes('lead')) {

            //     const userId = req?.query?.id;

            //     const updatedUser = await prisma.User.update({
            //         where:{
            //             id:Number(userId)
            //         },
            //         data:{
            //             last_lead_time:new Date()
            //         }
            //     })

            // }

            if(req.baseUrl.includes('applicant')){
                const object = await prisma.ApplicantDetail.create({
                    data:data
                });

            res.json(object);

            }

            const object = await this.querysets.createEntry(data);


            console.log("I am data==>",req.user)
            res.json(object);


        } catch (error) {
            next(error);
        }
    }


    // one lead per minute route check 


    async oneLeadPerMinute(req,res,next){

        try{
    
            const userId = Number(req.user?.id);

            if (!userId) return res.sendStatus(401);

            // fetch user details

            const userData = await prisma.User.findFirst({
                where:{
                    id:Number(userId)
                }
            });

            const currentTime = new Date();

            // Compare last_lead_time with current time
            if (userData?.last_lead_time) {
                const diffInMilliseconds = currentTime - new Date(userData.last_lead_time);

                const splitTime = (process.env.LEAD_LIMIT_TIME || '1:min').split(':');

                let ifMinOrSeconds = splitTime?.[1];

                const env_limit = ifMinOrSeconds == 'min'?Number(splitTime?.[0]) * 60:Number(splitTime?.[0]);

                console.log("LIMIT",env_limit)

                const oneMinuteInMilliseconds = env_limit * 1000;

                console.log("DIFF",diffInMilliseconds)

                console.log("Current",currentTime)

                console.log("LAST LEAD",userData.last_lead_time)
        
                if (diffInMilliseconds < oneMinuteInMilliseconds) {
                    return res.status(400).json({
                        message: "Please try after 1 minute",
                        ref:2
                    });
                }
            }

            res.json({
                message:"success",
                ref:1
            })
        }

        catch(err){

            next(err)
            
        }
    }


          // update next bind For Ghost Bug Fixing
//           async QnextupdateOld(req, res, next) {     //working here ** 12/02
//             console.log("HIt Me")

//             try {
//                 const { id } = req.params;
//                 let total_key = 0;
//                 let updated_key = 0;
//                 let progress = 0;
//                 const object = await this.querysets.findUnique(id);
         
//                 // Ensure the object and `extra_params` exist
//                 if (!object || !object.extra_params) {
//                     return res.status(404).json({ error: "Object not found or extra_params missing" });
//                 }
         
//                 // Extract `extra_params` from `object`
//                 let extraParams = object.extra_params;


//                 // handle for work income cases for loans and ongoing emi

//                 // if(req.baseUrl.includes('work-income')) {

//                 //     const applicant_id = object?.applicant_id;

//                 //     if(!applicant_id) throw new Error("No reference found");

//                 //     const applicant_details = await prisma.ApplicantDetail.findFirst({
//                 //         where:{
//                 //             id:Number(applicant_id)
//                 //         }
//                 //     })

//                 //     if(!applicant_details) throw new Error("No reference found");

//                 //     let is_primary = true;

//                 //     if(applicant_details?.is_primary == false) is_primary = false;

//                 //     if(!is_primary || is_primary == false) {

//                 //         if(extraParams?.required_fields_status?.hasOwnProperty('no_current_loan')){
//                 //             delete extraParams?.required_fields_status?.no_current_loan
//                 //         }

//                 //         if(extraParams?.required_fields_status?.hasOwnProperty('ongoing_emi')) {
//                 //             delete extraParams?.required_fields_status?.ongoing_emi
//                 //         }
//                 //     }
//                 // }
         
//                 // Ensure `required_fields_status` exists
//                 if (extraParams && extraParams.required_fields_status) {
//                     // Step 2: Loop through keys in `required_fields_status`
//                     for (let key in extraParams.required_fields_status) {
//                         total_key++;  // Count total keys
         
//                         // Step 3: Check if the key exists in the main `object` and update the status
//                         if (object.hasOwnProperty(key)) {
//                             const value = object[key];
//                             // Check if the value is valid (not empty, undefined, or null)
//                             if (value !== "" && value !== undefined && value !== null) {
//                                 extraParams.required_fields_status[key] = true;  // Mark as completed
//                             }
//                         }
//                   // step 5.1 :
//                 //  if(object.no_current_loan == 0){
//                 if(object.no_current_loan == 0){
//                     extraParams.required_fields_status['ongoing_emi'] = true;  
//                  }else if(object.ongoing_emi !== "" && object.ongoing_emi !== undefined && object.ongoing_emi !== null && object.no_current_loan > 0){
//                     extraParams.required_fields_status['ongoing_emi'] = true;  
//                  }else if(object.no_current_loan > 0 && object.ongoing_emi < 1){
//                     extraParams.required_fields_status['ongoing_emi'] = false;
//                  }
// // situation if company name is others
//                  if(object.company_name !== "" && object.company_name !== undefined && object.company_name !== null && object.company_name === 'Others' ){
//                     extraParams.required_fields_status['company_name'] = false;
//                  }
               
//                         // Step 4: Count the updated keys (keys that are `true`)
//                         if (extraParams.required_fields_status[key] === true) {
//                             updated_key++;
//                         }
//                     }
         
//                     // Step 5: Calculate progress
//                     if (total_key > 0) {
//                         progress = Math.ceil((updated_key / total_key) * 100);
//                     }
//                     extraParams.progress = progress;  // Update progress in `extra_params`
//                 }
 
       
 
 
//                 // Step 6: Send `extra_params` for update
//                 console.log(object);
//                 // const updatedData = {
//                 //     ...object, // Copy the existing object data
//                 //     extra_params: extraParams,
//                 //     updated_at: new Date()  // Update `updated_at`
//                 // };

//                 const updatedData = {
//                     extra_params:extraParams,
//                     updated_at: new Date()
//                 }


//                 console.log("UPDATE",updatedData);

//                 let updateResp;


//                 console.log("EXECUTED THIS >>>>>")


//                 if(req.baseUrl.includes('address')){  // specific prod issue with data missing for address

//                 updateResp = await prisma.AddressDetail.update({
//                     where:{
//                         id:Number(id)
//                     },
//                     data:{
//                         extra_params:extraParams,
//                         updated_at: new Date()
//                     }
//                 })
//                 }
//                 else{
//                      // Save the updated object
//                  updateResp = await this.querysets.updateEntry(id, updatedData); // Save with updated extra_params
//                 }

         
//                 if (req.baseUrl.includes('personal')) {



//                     const personalDetail = await prisma.PersonalDetail.findUnique({
//                         where: { id: Number(id) }
//                     });
//                     if (personalDetail != null) {
//                         const applicantDetailsRaw = await prisma.ApplicantDetail.findUnique({
//                             where: {
//                                 id: Number(personalDetail.applicant_id),
//                             }
//                         });
               
//                         if (applicantDetailsRaw?.ekyc_data != null && applicantDetailsRaw?.ekyc_data?.err == false) {
//                             updateResp = eKycPersonaldata(updateResp);
//                         }
//                     }

//                 }else if (req.baseUrl.includes('address')) {
//                     const personalDetail = await prisma.AddressDetail.findUnique({
//                         where: { id: Number(id) }
//                     });
//                     if (personalDetail != null) {
//                         const applicantDetailsRaw = await prisma.ApplicantDetail.findUnique({
//                             where: {
//                                 id: Number(personalDetail.applicant_id),
//                             }
//                         });
               
//                         if (applicantDetailsRaw?.ekyc_data != null && applicantDetailsRaw?.ekyc_data?.err == false) {
//                             updateResp = eKycAddressdata(updateResp);
//                         }
//                     }
//                 }else if (req.baseUrl.includes('applicant')) {
//                     const personalDetail = await prisma.ApplicantDetail.findUnique({
//                         where: {
//                             id: Number(id), // Assuming applicant_id is in data
//                         }
//                     });
//                     if (personalDetail != null) {
//                         const applicantDetailsRaw = await prisma.ApplicantDetail.findUnique({
//                             where: {
//                                 id: Number(personalDetail.id),
//                             }
//                         });
               
//                         if (applicantDetailsRaw?.ekyc_data != null && applicantDetailsRaw?.ekyc_data?.err == false) {
//                             updateResp = eKycApplicantdata(updateResp);
//                         }
//                     }
//                 }
//                 // Return the updated object as a response
//                 return res.json(updateResp);
         
//             } catch (error) {
//                 next(error);
//             }
//         }  



            // update next bind For Ghost Bug Fixing
            async applicantUpdate (req,res,next){
                try{
                    const { id } = req.params;
                    let total_key = 0;
                    let updated_key = 0;
                    let progress = 0;
                    let flag=false;
                    const applicant = await this.querysets.findUnique(id);
           
                    // Ensure the object and `extra_params` exist
                    if (!applicant || !applicant.extra_params) {
                        return res.status(404).json({ error: "applicant not found or extra_params missing" });
                    }
           
                    // Extract `extra_params` from `object`
                    let extraParams = applicant.extra_params;
           
                    let lead_id = applicant.lead_id;
                    let lead = await prisma.lead.findUnique({
                        where: {
                            id: lead_id,
                        },
                    });
           
               if(applicant?.first_name !== '' && applicant?.first_name !== null && applicant?.first_name !== undefined){
                extraParams.required_fields_status.first_name = true
               }else{
                extraParams.required_fields_status.first_name = false
               }
             
               if(applicant?.date_of_birth !== '' && applicant?.date_of_birth !== null && applicant?.date_of_birth !== undefined){
                extraParams.required_fields_status.date_of_birth = true
               }else{
                extraParams.required_fields_status.date_of_birth = false
               }
           
               if(applicant?.mobile_number !== '' && applicant?.mobile_number !== null && applicant?.mobile_number !== undefined){
                extraParams.required_fields_status.mobile_number = true
               }else{
                extraParams.required_fields_status.mobile_number = false
               }
           
               if(lead?.loan_type !== '' && lead?.loan_type !== null && lead?.loan_type !== undefined){
                extraParams.required_fields_status.loan_type = true
               }else{
                extraParams.required_fields_status.loan_type = false
               }
           
               if(lead?.property_type !== '' && lead?.property_type !== null && lead?.property_type !== undefined){
                extraParams.required_fields_status.property_type = true
               }else{
                extraParams.required_fields_status.property_type = false
               }
           
               
               if(lead?.applied_amount !== '' && lead?.applied_amount !== null && lead?.applied_amount !== undefined && lead?.applied_amount > 100000){

                console.log("APPLIED", lead?.applied_amount)
                extraParams.required_fields_status.applied_amount = true
               }else{
                extraParams.required_fields_status.applied_amount = false
               }
             
               if(lead?.purpose_of_loan !== '' && lead?.purpose_of_loan !== null && lead?.purpose_of_loan !== undefined){
                extraParams.required_fields_status.purpose_of_loan = true
               }else{
                extraParams.required_fields_status.purpose_of_loan = false
               }
           
                // Ensure `required_fields_status` exists
                if (extraParams && extraParams.required_fields_status) {
                    // Step 2: Loop through keys in `required_fields_status`
                    for (let key in extraParams.required_fields_status) {
                        total_key++;  // Count total keys
           
                        // Step 4: Count the updated keys (keys that are `true`)
                        if (extraParams.required_fields_status[key] === true) {
                            updated_key++;
                        }
                    }
           
                    // Step 5: Calculate progress
                    if (total_key > 0) {
                        progress = Math.ceil((updated_key / total_key) * 100);
                    }
                    extraParams.progress = progress;  // Update progress in `extra_params`
                }
           
                const updatedData = {
                    ...applicant, // Copy the existing object data
                    extra_params: extraParams,
                    updated_at: new Date()  // Update `updated_at`
                };

                console.log("UPDATE",updatedData)
           
                console.log("applicant.is_mobile_verified",applicant.is_mobile_verified);
             
                console.log("applicant.extra_params.progress", applicant.extra_params.progress)
           
                console.log("lead?.lead_type", lead?.lead_type)


                console.log(lead?.lead_type)
           
                if(applicant.is_mobile_verified && applicant.extra_params.progress == 100){
                  if(lead?.lead_type === 'LO' || lead?.lead_type === 'BM' || lead?.lead_type === 'Activity Marketing'){
                    flag=true

                    console.log("flag",flag)

                  }
                 
                  else if(lead.connector_code !== ''){
                    flag=true
                  }
           
             
           
                }
           
           
                const updateResp = await this.querysets.updateEntry(id, updatedData);

           
                    res.json(flag);
           
           
                } catch (error) {
                    console.log(error)
                }
                }


    // controller for bm status update

    async verifyData (req,res,next) {


        try{

            const { id } = req.params;
            const newData = req.body;

            console.log(id)

            console.log(req.body)

            // const updatedStatus = await this.querysets.updateEntry(id, newData);

           
            const updatedStatus =  await this.querysets.updateEntry(id, {bm_status:newData.bm_status});

            if(newData.bm_status === false) {

               


                console.log('hey false here')
                try {

                    const applicant = await prisma.ApplicantDetail.findUnique({
                        where: { id:Number(newData.applicant_id) },
                        select: { extra_params: true }
                    });


                    const updatedParams = {
                        ...applicant.extra_params,  // Spread the current `extra_params`
                        qualifier: newData.bm_status // Update the `qualifier` field
                    };
                    const updateQualifier = await prisma.ApplicantDetail.update({
                        where: { id: Number(newData.applicant_id) }, // set qualifier to false in case there is a false value from bm_verification
                        data: {
                            extra_params: updatedParams // Update the merged object
                        }
                    });
           
                    console.log('Update successful:', updateQualifier);
           
                } catch (error) {
                    console.error('Error updating qualifier:', error);
                }
           


            }




            res.json(updatedStatus);

        }

        catch(error) {
            console.log(error)
        }

    }


 

    // async update(req, res, next) {
    //     try {
    //         const { id } = req.params;
    //         const data = req.body;
    //         if (!data.extra_params) data.extra_params = PrismaClient.JsonNull;
    //         data.updated_at = new Date();
    //         const object = await this.querysets.updateEntry(id, data);
    //         res.json(object);
    //     } catch (error) {
    //         next(error);
    //     }
    // }

             // Example definition of logChanges method
    // async logChanges(recordId, changes,data,reqbaseUrl) {
    //     try {
    //         await prisma.updateHistory.create({
    //             data: {
    //                 original_id: Number(recordId),
    //                 changed_at:new Date(),
    //                 tableName:reqbaseUrl,
    //                 changes: changes, // assuming changes is a JSON object
    //                 reqChanges: data
    //                 // If you have user_id to track who made the change, include it here
    //                 // user_id: req.user.id, // example
    //             },
    //         });
    //     } catch (error) {
    //         console.error('Failed to log changes:', error);
    //         throw new Error('Failed to log changes');
    //     }
    // }

    async logChanges(recordId, changes,data,reqbaseUrl) {
        try {
            const { ekyc_data, id: _, dob, ...updateData } = changes;
            await prisma.updateHistory.create({
                data: {
                    original_id: Number(recordId),
                    changed_at:new Date(),
                    tableName:reqbaseUrl,
                    changes: updateData, // assuming changes is a JSON object
                    reqChanges: data
                    // If you have user_id to track who made the change, include it here
                    // user_id: req.user.id, // example
                },
            });
        } catch (error) {
            console.error('Failed to log changes:', error);
            throw new Error('Failed to log changes');
        }
    }
    async update(req, res, next) {
        try {
            const { id } = req.params;
            // let total_key = 0;
            // let updated_key = 0;
            // let progress = 0;

 
            let data = JSON.parse(JSON.stringify(req.body));
            const reqBody = req.body; // This will remain unchanged

            console.log("REQW BODY",reqBody)

                        console.log("EARLY BODY",data)

 
            if (data?.gender || data?.first_name || data?.last_name) {
                let personalDetail;
           
                // Check if req.baseUrl contains 'application' or 'personal'
                if (req.baseUrl.includes('applicant')) {
                    // Fetch data directly from the application
                    personalDetail = await prisma.ApplicantDetail.findUnique({
                        where: {
                            id: Number(id), // Assuming applicant_id is in data
                        }
                    });
                    

                    if (personalDetail != null) {
                        const applicantDetailsRaw = await prisma.ApplicantDetail.findUnique({
                            where: {
                                id: Number(personalDetail.id),
                            }
                        });
                       
                        if (applicantDetailsRaw?.ekyc_data != null && applicantDetailsRaw?.ekyc_data?.err == false) {
                            //delete data['ekyc_data'];
                            data = encrypteditdata(data);
                        }
                    }
                } else if (req.baseUrl.includes('personal')) {
                    // Fetch data from personal details
                    personalDetail = await prisma.PersonalDetail.findUnique({
                        where: { id: Number(id) }
                    });
                    
                    if (personalDetail != null) {
                        const applicantDetailsRaw = await prisma.ApplicantDetail.findUnique({
                            where: {
                                id: Number(personalDetail.applicant_id),
                            }
                        });
               
                        if (applicantDetailsRaw?.ekyc_data != null && applicantDetailsRaw?.ekyc_data?.err == false) {
                            data = encrypteditdata(data);
                        }
                    }
                    console.log('personalDetail?.extra_params?.same_as_id_type: ' + personalDetail?.extra_params?.same_as_id_type);
                }
           
               
           
               
            }
        if(data?.current_pincode||data?.current_flat_no_building_name||data?.current_street_area_locality||data?.current_town||data?.current_landmark||data?.current_city||data?.current_state){
            if (req.baseUrl.includes('address')) {
                let personalDetail = await prisma.AddressDetail.findUnique({
                    where: { id: Number(id) }
                });
                if(personalDetail!=null){
                const applicantDetailsRaw = await prisma.ApplicantDetail.findUnique({
                    where: {
                        id: Number(personalDetail.applicant_id),                        
                    }
                });
                if(applicantDetailsRaw?.ekyc_data!=null && applicantDetailsRaw?.ekyc_data?.err==false){
                    data= encrypteditdata(data);
                }
                }
            }
        }
       
        if(data?.additional_pincode||data?.additional_flat_no_building_name||data?.additional_street_area_locality||data?.additional_town||data?.additional_landmark||data?.additional_city||data?.additional_state){
         if (req.baseUrl.includes('address')) {            
            let personalDetail = await prisma.AddressDetail.findUnique({
                where: { id: Number(id) }
            });
            if(personalDetail!=null){
            const applicantDetailsRaw = await prisma.ApplicantDetail.findUnique({
                where: {
                    id: Number(personalDetail.applicant_id),                        
                }
            });
                if(applicantDetailsRaw?.ekyc_data!=null && applicantDetailsRaw?.ekyc_data?.err==false && data?.extra_params?.additional_address_same_as_current==true){
                    data= encrypteditdata(data);
                }
            }
        }
        }
 
            // Ensure `updated_at` is updated
            data.updated_at = new Date();


            //query for dynamic params update


            let target_applicant;

           
            if(!req.baseUrl.includes("lead")) {
                target_applicant = await this.querysets.findUnique(id);
            }
           

            let existing_params = target_applicant?.extra_params;


            let body_keys = Object.keys(req.body);

            for(const keys of body_keys) {

                if(target_applicant?.[keys] && data[keys] !== '') {

                    //check weather the specificed key exist inside required field status ** safe check to avoid duplication

                    if(existing_params?.required_fields_status?.hasOwnProperty(keys)) {
                        // existing_params = {...existing_params,required_fields_status:{
                        //     ...existing_params.required_fields_status,[keys]:true
                        // }}

                        existing_params.required_fields_status[keys] = true;
                    }
                }

                else {


                    if(existing_params?.required_fields_status?.hasOwnProperty(keys)) {
                        // existing_params = {...existing_params,required_fields_status:{
                        //     ...existing_params.required_fields_status,keys:false
                        // }}

                        existing_params.required_fields_status[keys] = false;
                    }
                }
            }


            console.log("UPDATED DATA",existing_params)


 
            // Fetch the existing object from the database
            const object = await this.querysets.updateEntry(id, data);


            console.log("RQEUSEST BODY",data);  

            console.log("REQ OBJECT",object)

 
            if (!data.extra_params) {

                // Step 1: Extract `extra_params` from `object`
                let extraParams = object.extra_params;
 
                // Ensure `extra_params` and `required_fields_status` exist
                if (extraParams && extraParams.required_fields_status) {
                    // Step 2: Loop through keys in `data`
                    for (let key in extraParams.required_fields_status) {
                   
 
                        // Step 3: Check if the key exists in `data`
                        if (data.hasOwnProperty(key)) {
                            // Check if the value is not empty ("" or null)

                            if (data[key] !== "" && data[key] !== undefined && data[key] !== null) {
                                // Set the flag to true if key has a valid value
                                extraParams.required_fields_status[key] = true;

                            }
                            // else {
                            //     // Set the flag to false if key exists but has no valid value
                            //     extraParams.required_fields_status[key] = false;
                            // }
                        }
 
   
                 
                    }
 
                 
                }
 
                // Step 6: Send `extra_params` for update
                data.extra_params = extraParams;


                console.log("DATA....",extraParams)

 
                // Save the updated object
                const updateResp = await this.querysets.updateEntry(id, data,req?.baseUrl); // Save with updated extra_params
 
                // Log the changes
                await this.logChanges(id, updateResp, reqBody,req.baseUrl);
                if(updateResp['otp']){
                    delete updateResp.otp;
                } 
                console.log('updateResp[otp]'+updateResp['otp']);
                
                return res.json(updateResp);
            } else {
                // Log the changes
                await this.logChanges(id, object, reqBody,req.baseUrl);
                // If `extra_params` already exists in `data`, no need to update extra_params

                 if(object['otp']){
                    delete object.otp;
                } 
                return res.json(object);
            }
        } catch (error) {
            console.error("Error updating entry:", error);
            next(error);
        }
    }

    async updateold(req, res, next) {
        try {
            const { id } = req.params;
            let total_key = 0;
            let updated_key = 0;
            let progress = 0;
 
            let data = JSON.parse(JSON.stringify(req.body));
            const reqBody = req.body; // This will remain unchanged
           
            /*if(data?.gender||data?.first_name||data?.last_name){
                //if(req.baseurl)
                let personalDetail = await prisma.PersonalDetail.findUnique({
                    where: { id: Number(id) }
                });
                console.log('personalDetail?.extra_params?.same_as_id_type'+personalDetail?.extra_params?.same_as_id_type);
                if(personalDetail!=null){
                    const applicantDetailsRaw = await prisma.ApplicantDetail.findUnique({
                        where: {
                            id: Number(personalDetail.applicant_id),                        
                        }
                    });
                    //&& personalDetail?.extra_params?.same_as_id_type===true
                    if(applicantDetailsRaw?.ekyc_data!=null && applicantDetailsRaw?.ekyc_data?.err==false ){
                        data= encrypteditdata(data);
                    }
                }
               
            }*/
               
                if (data?.gender || data?.first_name || data?.last_name) {
                    let personalDetail;
               
                    // Check if req.baseUrl contains 'application' or 'personal'
                    if (req.baseUrl.includes('applicant')) {
                        // Fetch data directly from the application
                        personalDetail = await prisma.ApplicantDetail.findUnique({
                            where: {
                                id: Number(id), // Assuming applicant_id is in data
                            }
                        });
                        if (personalDetail != null) {
                            const applicantDetailsRaw = await prisma.ApplicantDetail.findUnique({
                                where: {
                                    id: Number(personalDetail.id),
                                }
                            });
                   
                            if (applicantDetailsRaw?.ekyc_data != null && applicantDetailsRaw?.ekyc_data?.err == false) {
                                data = encrypteditdata(data);
                            }
                        }
                    } else if (req.baseUrl.includes('personal')) {
                        // Fetch data from personal details
                        personalDetail = await prisma.PersonalDetail.findUnique({
                            where: { id: Number(id) }
                        });
                        if (personalDetail != null) {
                            const applicantDetailsRaw = await prisma.ApplicantDetail.findUnique({
                                where: {
                                    id: Number(personalDetail.applicant_id),
                                }
                            });
                   
                            if (applicantDetailsRaw?.ekyc_data != null && applicantDetailsRaw?.ekyc_data?.err == false) {
                                data = encrypteditdata(data);
                            }
                        }
                        console.log('personalDetail?.extra_params?.same_as_id_type: ' + personalDetail?.extra_params?.same_as_id_type);
                    }
               
                   
               
                   
                }
            if(data?.current_pincode||data?.current_flat_no_building_name||data?.current_street_area_locality||data?.current_town||data?.current_landmark||data?.current_city||data?.current_state){

                let personalDetail = await prisma.AddressDetail.findUnique({
                    where: { id: Number(id) }
                });
                if(personalDetail!=null){
                const applicantDetailsRaw = await prisma.ApplicantDetail.findUnique({
                    where: {
                        id: Number(personalDetail.applicant_id),                        
                    }
                });
                if(applicantDetailsRaw?.ekyc_data!=null && applicantDetailsRaw?.ekyc_data?.err==false){
                    data= encrypteditdata(data);
                }
                }
            }
           
            if(data?.additional_pincode||data?.additional_flat_no_building_name||data?.additional_street_area_locality||data?.additional_town||data?.additional_landmark||data?.additional_city||data?.additional_state){

                let personalDetail = await prisma.AddressDetail.findUnique({
                    where: { id: Number(id) }
                });
                if(personalDetail!=null){
                const applicantDetailsRaw = await prisma.ApplicantDetail.findUnique({
                    where: {
                        id: Number(personalDetail.applicant_id),                        
                    }
                });
                    if(applicantDetailsRaw?.ekyc_data!=null && applicantDetailsRaw?.ekyc_data?.err==false && data?.extra_params?.additional_address_same_as_current==true){
                        data= encrypteditdata(data);
                    }
                }
            }
       
 
            // Ensure `updated_at` is updated
            data.updated_at = new Date();
 
            // Fetch the existing object from the database
            const object = await this.querysets.updateEntry(id, data);
 
            if (!data.extra_params) {
                // Step 1: Extract `extra_params` from `object`
                let extraParams = object.extra_params;
 
                // Ensure `extra_params` and `required_fields_status` exist
                if (extraParams && extraParams.required_fields_status) {
                    // Step 2: Loop through keys in `data`
                    for (let key in extraParams.required_fields_status) {
                        total_key++;  // Count total keys
 
                        // Step 3: Check if the key exists in `data`
                        if (data.hasOwnProperty(key)) {
                            // Check if the value is not empty ("" or null)
                            if (data[key] !== "" && data[key] !== undefined && data[key] !== null) {
                                // Set the flag to true if key has a valid value
                                extraParams.required_fields_status[key] = true;
                            } else {
                                // Set the flag to false if key exists but has no valid value
                                extraParams.required_fields_status[key] = false;
                            }
                        }
 
                        // Step 4: Count the updated keys (keys that are `true`)
                        if (extraParams.required_fields_status[key] === true) {
                            updated_key++;
                        }
                    }
 
                    // Step 5: Calculate progress
                    progress = Math.ceil((updated_key / total_key) * 100);
                   // extraParams.progress = progress;  // You can store the progress in `extra_params` if needed
                }
 
                // Step 6: Send `extra_params` for update
                data.extra_params = extraParams;
 
                // Save the updated object
                const updateResp = await this.querysets.updateEntry(id, data); // Save with updated extra_params
 
                // Log the changes
                await this.logChanges(id, updateResp, reqBody,req.baseUrl);
 
                return res.json(updateResp);
            } else {
                // Log the changes
                await this.logChanges(id, object, reqBody,req.baseUrl);
                // If `extra_params` already exists in `data`, no need to update extra_params
                return res.json(object);
            }
        } catch (error) {
            next(error);
        }
    }



        // update next bind For Ghost Bug Fixing
        async nextupdate(req, res, next) {

            try {
                const { id } = req.params;
                let total_key = 0;
                let updated_key = 0;
                let progress = 0;
                const object = await this.querysets.findUnique(id);
         
                // Ensure the object and `extra_params` exist
                if (!object || !object.extra_params) {
                    return res.status(404).json({ error: "Object not found or extra_params missing" });
                }


                    const app_data = await prisma.ApplicantDetail.findFirst({
                    where:{
                        id:Number(object?.applicant_id)
                    },
                    select:{
                        is_ekyc_verified:true
                    }
                })
         
                // Extract `extra_params` from `object`
                let extraParams = object.extra_params;

                console.log("REQUIRED",extraParams.required_fields_status)
         
                // Ensure `required_fields_status` exists
                if (extraParams && extraParams.required_fields_status) {
                    // Step 2: Loop through keys in `required_fields_status`
                    for (let key in extraParams.required_fields_status) {
                        total_key++;  // Count total keys
         
                        // Step 3: Check if the key exists in the main `object` and update the status
                        if (object.hasOwnProperty(key)) {
                            const value = object[key];
                            // Check if the value is valid (not empty, undefined, or null)
                            if (value !== "" && value !== undefined && value !== null) {
                                extraParams.required_fields_status[key] = true;  // Mark as completed
                            }
                        }


                        
                        // additional flat building ** check

                        if(['current_flat_no_building_name','additional_flat_no_building_name'].includes(key)){

                            const validRegex = /^[a-zA-Z0-9,/ -]+$/;

                            if((validRegex.test(object?.[key]) == false || (object?.[key]?.length <3 ||  object?.[key]?.length > 35))&& (app_data?.is_ekyc_verified == false || !app_data?.is_ekyc_verified)){
                                extraParams.required_fields_status[key] = false;
                            }
                        }


                        // additional for monthly income validation

                        if(key == 'monthly_income'){
                            if(!object[key] || object[key] == "" || object[key] < 5000 || object[key] < 5000 || object[key] > 1000000){
                            extraParams.required_fields_status[key] = false;    }
                        }
                  // step 5.1 :
                //  if(object.no_current_loan == 0){
                if(object.no_current_loan == 0){
                    extraParams.required_fields_status['ongoing_emi'] = true;  
                 }else if(object.ongoing_emi !== "" && object.ongoing_emi !== undefined && object.ongoing_emi !== null && object.no_current_loan > 0){
                    extraParams.required_fields_status['ongoing_emi'] = true;  
                 }else if(object.no_current_loan > 0 && object.ongoing_emi < 1){
                    extraParams.required_fields_status['ongoing_emi'] = false;
                 }
// situation if company name is others
                 if(object.company_name !== "" && object.company_name !== undefined && object.company_name !== null && object.company_name === 'Others' ){
                    extraParams.required_fields_status['company_name'] = false;
                 }
               
                        // Step 4: Count the updated keys (keys that are `true`)
                        if (extraParams.required_fields_status[key] === true) {
                            updated_key++;
                        }
                    }
         
                    // Step 5: Calculate progress
                    if (total_key > 0) {
                        progress = Math.ceil((updated_key / total_key) * 100);
                    }
                    extraParams.progress = progress;  // Update progress in `extra_params`
                }
 
       
 
 
                // Step 6: Send `extra_params` for update
                console.log(object);
                // const updatedData = {
                //     ...object, // Copy the existing object data
                //     extra_params: extraParams,
                //     updated_at: new Date()  // Update `updated_at`
                // };

                     const updatedData = {
                    extra_params:extraParams,
                    updated_at: new Date()
                }

                console.log("UPDATE",updatedData)

                // Save the updated object
                let updateResp = await this.querysets.updateEntry(id, updatedData); // Save with updated extra_params
         
                if (req.baseUrl.includes('personal')) {

                    const personalDetail = await prisma.PersonalDetail.findUnique({
                        where: { id: Number(id) }
                    });
                    if (personalDetail != null) {
                        const applicantDetailsRaw = await prisma.ApplicantDetail.findUnique({
                            where: {
                                id: Number(personalDetail.applicant_id),
                            }
                        });
               
                        if (applicantDetailsRaw?.ekyc_data != null && applicantDetailsRaw?.ekyc_data?.err == false) {
                            updateResp = eKycPersonaldata(updateResp);

                            console.log("OBJECT TO ",updateResp)

                        }
                    }

                }else if (req.baseUrl.includes('address')) {
                    const personalDetail = await prisma.AddressDetail.findUnique({
                        where: { id: Number(id) }
                    });
                    if (personalDetail != null) {
                        const applicantDetailsRaw = await prisma.ApplicantDetail.findUnique({
                            where: {
                                id: Number(personalDetail.applicant_id),
                            }
                        });
               
                        if (applicantDetailsRaw?.ekyc_data != null && applicantDetailsRaw?.ekyc_data?.err == false) {
                            updateResp = eKycAddressdata(updateResp);
                        }
                    }
                }else if (req.baseUrl.includes('applicant')) {
                    const personalDetail = await prisma.ApplicantDetail.findUnique({
                        where: {
                            id: Number(id), // Assuming applicant_id is in data
                        }
                    });
                    if (personalDetail != null) {
                        const applicantDetailsRaw = await prisma.ApplicantDetail.findUnique({
                            where: {
                                id: Number(personalDetail.id),
                            }
                        });
               
                        if (applicantDetailsRaw?.ekyc_data != null && applicantDetailsRaw?.ekyc_data?.err == false) {
                            updateResp = eKycApplicantdata(updateResp);
                        }
                    }
                }

                                console.log("EXECUTED THIS >>>>> GHOST",updateResp)

                // Return the updated object as a response
                return res.json(updateResp);
         
            } catch (error) {
                next(error);
            }
        }  

        // update next bind For Ghost Bug Fixing
        async applicantUpdate (req,res,next){
            try{
                const { id } = req.params;
                let total_key = 0;
                let updated_key = 0;
                let progress = 0;
                let flag=false;
                const applicant = await this.querysets.findUnique(id);
       
                // Ensure the object and `extra_params` exist
                if (!applicant || !applicant.extra_params) {
                    return res.status(404).json({ error: "applicant not found or extra_params missing" });
                }
       
                // Extract `extra_params` from `object`
                let extraParams = applicant.extra_params;
       
                let lead_id = applicant.lead_id;
                let lead = await prisma.lead.findUnique({
                    where: {
                        id: lead_id,
                    },
                });
       
           if(applicant?.first_name !== '' && applicant?.first_name !== null && applicant?.first_name !== undefined){
            extraParams.required_fields_status.first_name = true
           }else{
            extraParams.required_fields_status.first_name = false
           }
         
           if(applicant?.date_of_birth !== '' && applicant?.date_of_birth !== null && applicant?.date_of_birth !== undefined){
            extraParams.required_fields_status.date_of_birth = true
           }else{
            extraParams.required_fields_status.date_of_birth = false
           }
       
           if(applicant?.mobile_number !== '' && applicant?.mobile_number !== null && applicant?.mobile_number !== undefined){
            extraParams.required_fields_status.mobile_number = true
           }else{
            extraParams.required_fields_status.mobile_number = false
           }
       
           if(lead?.loan_type !== '' && lead?.loan_type !== null && lead?.loan_type !== undefined){
            extraParams.required_fields_status.loan_type = true
           }else{
            extraParams.required_fields_status.loan_type = false
           }
       
           if(lead?.property_type !== '' && lead?.property_type !== null && lead?.property_type !== undefined){
            extraParams.required_fields_status.property_type = true
           }else{
            extraParams.required_fields_status.property_type = false
           }
       
           
           if(lead?.applied_amount !== '' && lead?.applied_amount !== null && lead?.applied_amount !== undefined && lead?.applied_amount >= 100000){
            extraParams.required_fields_status.applied_amount = true
           }else{
            extraParams.required_fields_status.applied_amount = false
           }
         
           if(lead?.purpose_of_loan !== '' && lead?.purpose_of_loan !== null && lead?.purpose_of_loan !== undefined){
            extraParams.required_fields_status.purpose_of_loan = true
           }else{
            extraParams.required_fields_status.purpose_of_loan = false
           }
       
            // Ensure `required_fields_status` exists
            if (extraParams && extraParams.required_fields_status) {
                // Step 2: Loop through keys in `required_fields_status`
                for (let key in extraParams.required_fields_status) {
                    total_key++;  // Count total keys
       
                    // Step 4: Count the updated keys (keys that are `true`)
                    if (extraParams.required_fields_status[key] === true) {
                        updated_key++;
                    }
                }
       
                // Step 5: Calculate progress
                if (total_key > 0) {
                    progress = Math.ceil((updated_key / total_key) * 100);
                }
                extraParams.progress = progress;  // Update progress in `extra_params`
            }
       
            const updatedData = {
                ...applicant, // Copy the existing object data
                extra_params: extraParams,
                updated_at: new Date()  // Update `updated_at`
            };
       
            console.log("UPDATE",updatedData)

            console.log("applicant.is_mobile_verified",applicant.is_mobile_verified);
         
            console.log("applicant.extra_params.progress", applicant.extra_params.progress)
       
            console.log("lead?.lead_type", lead?.lead_type)
       
            if(applicant.is_mobile_verified && applicant.extra_params.progress == 100){
              if(lead?.lead_type === 'LO' || lead?.lead_type === 'BM' || lead?.lead_type === 'Activity Marketing'){
                flag=true
              }else if(lead.connector_code !== ''){
                flag=true
              }
       
         
       
            }
       
       
            const updateResp = await this.querysets.updateEntry(id, updatedData);
       
                res.json(flag);
       
       
            } catch (error) {
                console.log(error)
            }
            }
   
    captureChanges(currentRecord, newData) {
        // Implement your logic to capture changes between currentRecord and newData
        // Example:
        const changes = {};
        for (const key in newData) {
            if (currentRecord[key] !== newData[key]) {
                changes[key] = { oldValue: currentRecord[key], newValue: newData[key] };
            }
        }
        return changes;
    }
    async delete(req, res, next) {
        try {
            const { id } = req.params;
            const object = await this.querysets.deleteEntry(id);
            res.json(object);
        } catch (error) {
            next(error);
        }
    }

//bm qualifier update for rejection

async resetQualifier(req, res, next) {
    try {
        // Validate the incoming request data if necessary
        // You might want to check for the presence of specific fields
        const applicantId = Number(req.params.id);
       
        // Check if the applicant ID is a valid number
        if (isNaN(applicantId)) {
            return res.status(400).json({ message: "Invalid applicant ID" });
        }

        // Update the applicant detail
        const updatedQualifier = await prisma.applicantDetail.update({
            where: {
                id: applicantId
            },
            data: req.body // Ensure req.body contains the right structure for your database
        });


        console.log("updated",updatedQualifier)

        // Return the updated data
        return res.status(200).json(updatedQualifier);
    } catch (error) {
        console.error("Error updating qualifier:", error);
        return res.status(500).json({ message: "An error occurred while updating the qualifier" });
    }
}



   async getEmailOTP_2(req, res, next) {
        try {
            const { id,email }  =   req.params
 
            if(!email) throw new Error("No Email Found!");
 
 
 
            // Search for the lead record
            let _object =   await this.model.findUnique({
                where   :   {
                    id   :   Number(id),
                }
            })
            // _object =   _object[0]
            var otp;
 
            // if OTP send on
            if (_object.email_otp_send_on == null || this.addSeconds(_object.email_otp_send_on,30) < new Date()){
                // Send OTP service
                otp = await this.sendEmailOTP(email)
            }else{
                throw new Error(`Wait for 30 Seconds before requesting new OTP.`)
            }
 
            // Update the OTP send date, OTP
            _object.email_otp_send_on  =   new Date()
            _object.email_otp          =   parseInt(otp)
 
            // Push update to db
            _object = await this.model.update({
                where   : {
                    id    :   Number(id),
                },
                data: {
                    email_otp_send_on   : _object.email_otp_send_on ,
                    email_otp           : _object.email_otp         ,
                    updated_at          : new Date()    
                }
            })
 
            // Send Response
            res.json({
                message: 'Email OTP sent successfully'
            })
 
        } catch (error) {
            next(error)
        }
    }
 
  
   // Email OTP
    async getEmailOTP(req, res, next) {
        try {
            const { id }  =   req.params

            // Search for the lead record
            let _object =   await this.model.findUnique({
                where   :   {
                    id   :   Number(id),
                }
            })
            // _object =   _object[0]
            const email            =   _object.email
            var otp;

            // if OTP send on
            if (_object.email_otp_send_on == null || this.addSeconds(_object.email_otp_send_on,30) < new Date()){
                // Send OTP service
                otp = await this.sendEmailOTP(email)
            }else{
                throw new Error(`Wait for 30 Seconds before requesting new OTP.`)
            }

            // Update the OTP send date, OTP
            _object.email_otp_send_on  =   new Date()
            _object.email_otp          =   parseInt(otp)

            // Push update to db
            _object = await this.model.update({
                where   : {
                    id    :   Number(id),
                },
                data: {
                    email_otp_send_on   : _object.email_otp_send_on ,
                    email_otp           : _object.email_otp         ,
                    updated_at          : new Date()    
                }
            })

            // Send Response
            res.json({
                message: 'Email OTP sent successfully'
            })

        } catch (error) {
            next(error)
        }
    }

    async postVerifyEmailOTP(req, res, next) {
        try {
            const { id }  =   req.params
   
            // Search for the record
            let _object =   await this.model.findUnique({
                where   :   {
                    id    :   Number(id),
                }
            })
            // _object =   _object[0]
            const email            =   _object.email
           
            // If no extra params are passed then set the data to JsonNull
            if (_object.extra_params == '' || _object.extra_params==null)
                _object.extra_params = PrismaClient.JsonNull
   
           
            // Check if OTP unlock time has passed by
            if (_object.email_otp_fail_release >= new Date()){
                throw new Error('OTP verification failed more than 3 times, try again tomorrow')
            }
   
            // Check OTP is valid
            if(req.body.otp == _object.email_otp){
                _object.is_email_verified = true
               
                // Update Boolean OTP verified
                _object = await this.model.update({
                    where   : {
                        id    :   Number(id),
                    },
                    data: {
                   extra_params: {
                        ..._object.extra_params,   // Merging existing extra_params
                            mobile_number: true      // updating qualifier key if bre response is success
                        },

                        email_otp_fail_release  : _object.email_otp_fail_release,
                        email_otp_fail_count    : 0                             ,
                        is_email_verified       : true                          ,
                        updated_at: new Date()    
                    }
                })
   
                res.json({
                    message :   'Valid OTP',
                })
            }else{
                // Increase OTP fail count
                _object.email_otp_fail_count += 1
   
                // If OTP failed for third time
                // Set fail release to Today + 24 Hours
                // Reset the fail count
                // Push it into the DB
                // Throw an Error Message
                if(_object.email_otp_fail_count==3){
   
                    _object.email_otp_fail_release    =   addDays(new Date(),1)
                    _object.email_otp_fail_count      =   0
   
                    // Update Fail Count
                    _object = await this.model.update({
                        where   : {
                            id  :   Number(id)                
                        },
                        data: {
                            email_otp_fail_release : _object.email_otp_fail_release ,
                            email_otp_fail_count   : _object.email_otp_fail_count  
                        }
                    })
                    throw new Error('You have entered invalid OTP 3 times. Your account is temporarily suspended, please try again after 24 Hours.')
   
                }else{
                    // Update Fail Count in DB
                    // Throw Error
                    _object = await this.model.update({
                        where   : {
                            id  :   Number(id)                
                        },
                        data: _object
                    })
                    throw new Error('Invalid OTP')
                }
   
            }
   
        } catch (error) {
            next(error)
        }
    }


    //REMARK LOG HISTORY TABLE (** CHANGED GAURAV RAWAT)


    async addRemarkLog (req,res,next) {  
        const {applicantId, leadId, field, bm_remarks } = req.body;
   
            const user_details = await prisma.User.findUnique({
               where: {
                   id: Number(req.user.id)
   
               }
           });
           if(!user_details) throw new Error('Failed logging to Remark Logs');
   
           const applicant_details = await prisma.ApplicantDetail.findUnique({
                where: {
                    id: Number(applicantId)
   
                }
            });
   
           if(!applicant_details) throw new Error('Failed logging to Remark Logs');
            const newLog = await prisma.remarkLog.create({
                data: {
                    applicantId: applicantId,
                    userId: req.user.id,
                    leadId: leadId,
                    remark: bm_remarks,
                    relatedTable: field
                }
            });
   
               res.json({
                   message:"Logged to remarks",
                   data:newLog
               })
   
    }

    // SMS OTP
    async getSMSOTP(req, res, next) {

        try {
            const { id }  =   req.params

            let form_otp = false;

            console.log("REQ TYPE",req?.query?.type)

            if(req?.query?.type && req?.query?.type == 'form-otp'){
                form_otp = true;
            }


            console.log("UPDATED OTP TYPE",req?.query?.type)
            // Search for the lead record
            let _object =   await this.model.findUnique({
                where   :   {
                    id   :   Number(id),
                }
            })
            const mobile_number  =   _object.mobile_number
            var otp;


            // Throw error if mobile number is null
            if (mobile_number == null || mobile_number == '' || mobile_number == undefined || mobile_number == ' ')
                throw new Error('Mobile Number is not available');


            if(form_otp == true){   // need to add conditions later

                const response_form = await this.createApplicationForm(req,id,true);

                console.log("RESPONSE FORM",response_form)

                if(!response_form) throw new Error("Unable to generate form & send otp")
                otp = await this.sendApplicationFormSMS(mobile_number,response_form?.url || "")   //HERE

            //     return   res.json({
            //     message: 'OTP sent successfully',
            //     Verify_Api:otp?.type == 0?"EXOTEL":"KALEYRA",
            //     form:response_form?.form || null

            // })
            }

            else{

            // Check if OTP unlock time has passed by
            if (_object.otp_fail_release >= new Date())
                throw new Error('Multiple attempts to verify OTP failed, try again after sometime.')

            // if OTP send on
            if (_object.otp_send_on == null || this.addSeconds(_object.otp_send_on,30) < new Date()){
                // Send OTP service
                otp = await this.sendSMSOTP(mobile_number)   //HERE

                 
                // link = await sendSMSLink(mobile_number, `https://scotttiger.in/?li=${id}`)
            }else{
                throw new Error(`Wait for 30 Seconds before requesting new OTP.`)
            }

        
            // Update the OTP send date, OTP
            _object.otp_send_on  =   new Date()
            _object.otp          =   parseInt(otp?.OTP)

        }


console.log("EXECUTED OTP",otp,form_otp)
            // Push update to db


            let data = {};

            if(form_otp == true){
                data = {application_form_otp: parseInt(otp?.OTP) || null,
                    updated_at   : new Date()}
            }

            else{
                data = {
                    otp_send_on : _object.otp_send_on ,
                    otp         : _object.otp,
                    updated_at   : new Date(),
                }
            }
            _object = await this.model.update({
                where   : {
                    id    :   Number(id),
                },
                data: data
            })


            // await prisma.ApplicantDetail.update({
            //     where:{
            //         id:Number(id),
            //     },
            //     data:{
            //                             application_form_otp: 123,

            //     }
            // })



            // Send Response
            res.json({
                message: 'OTP sent successfully',
               // Verify_Api:otp?.type == 0?"EXOTEL":"KALEYRA",
               // otp:otp?.OTP               

            })

        } catch (error) {
            next(error)
        }
    }

    async postVerifySMSOTP(req, res, next) {
        try {
            const { id }  =   req.params

                let form_otp = false;

            console.log("REQ TYPE",req?.query?.type)

            if(req?.query?.type && req?.query?.type == 'form-otp'){
                form_otp = true;
            }

            console.log("TYPE FORM",form_otp)
   
            // Search for the record
            let _object =   await this.model.findUnique({
                where   :   {
                    id    :   Number(id),
                }
            })
            // _object =   _object[0]
            const mobile_number =   _object.mobile_number

            if(form_otp == true){

            if(req.body.otp == _object.application_form_otp){

            _object.application_form_otp_verified = true;

             // Update Boolean OTP verified
                _object = await this.model.update({
                    where   : {
                        id    :   Number(id),
                    },
                    data: {
                       application_form_otp_verified:true,
                        updated_at           : new Date()    
                    }
                })

                return res.json({
                    message :   'Valid OTP',
                })



                }

                else{
                    return res.json({
                        message:"Invalid OTP"
                    })
                }


            }
           
            // If no extra params are passed then set the data to JsonNull
            if (_object.extra_params == '' || _object.extra_params==null)
                _object.extra_params = PrismaClient.JsonNull
       
            // Check if OTP unlock time has passed by
            if (_object.otp_fail_release >= new Date())
                throw new Error('Multiple attempts to verify OTP failed, try again after 30 minutes.')
           
            // Check OTP is valid
            if(req.body.otp == _object.otp){
                _object.is_mobile_verified = true

               
                // Update Boolean OTP verified
                _object = await this.model.update({
                    where   : {
                        id    :   Number(id),
                    },
                    data: {
                        otp_fail_release    : _object.otp_fail_release ,
                        otp_fail_count      : 0,
                        is_mobile_verified  : true,
                        updated_at           : new Date()    
                    }
                })

                res.json({
                    message :   'Valid OTP',
                })

            }else{
                // Increase OTP fail count
                _object.otp_fail_count += 1
                let temp_otp_fail_count = _object.otp_fail_count;

                // If OTP failed for third time
                // Set fail release to Today + 30 Mins
                // Reset the fail count
                // Push it into the DB
                // Throw an Error Message
                if(_object.otp_fail_count>=3){

                    _object.otp_fail_release    =   this.addMinutes(new Date(),30)
                    _object.otp_fail_count      =   0

                    // Update Fail Count
                    _object = await this.model.update({
                        where   : {
                            id  :   Number(id)                
                        },
                        data: {
                            otp_fail_release : _object.otp_fail_release ,
                            otp_fail_count   : _object.otp_fail_count  
                        }
                    })
                    res.status(500).json({
                        "message:":"You have entered invalid OTP 3 times. Your lead is temporarily suspended, please try again after 30 Minutes.",
                        fail_count: temp_otp_fail_count
                    })

                }else{
                    // Update Fail Count in DB
                    // Throw Error
                    _object = await this.model.update({
                        where   : {
                            id  :   Number(id)                
                        },
                        data: _object
                    })
                    // Send 500 status code
                    res.status(500).json({"message:":"Invalid OTP", fail_count: _object.otp_fail_count})
                }

            }

        } catch (error) {
            next(error)
        }
    }




    // Helper Functions
    addSeconds = (date, seconds) => {
        if (date === null){
            date = new Date()
        }

        console.log("TIMEZONE ADD",date.getTimezoneOffset())
        date.setSeconds(date.getSeconds() + seconds);
        return date;
    }

    addMinutes = (date, minutes) => {
        date.setMinutes(date.getMinutes() + minutes);
        return date;
    }

    addDays = (date, days) => {
        if (date === null){
            date = new Date()
        }
        date.setDate(date.getDate() + days);
        return date;
    }

    generateRandomNumber = (len) => {
        // Generate a random otp
        let OTP = ''
        var digits = '123456789';
        for (let i = 0; i < len; i++ ) {
            OTP += digits[Math.floor(Math.random() * digits.length)];
        }
        return OTP;
    }

    delay = (milliseconds) => {
        return new Promise(resolve => setTimeout(resolve, milliseconds));
    }

    generateRandomString = (len) => {
        var result           = '';
        var characters       = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
        var charactersLength = characters.length;
        for ( var i = 0; i < len; i++ ) {
            result += characters.charAt(Math.floor(Math.random() * charactersLength));
        }
        return result;
    }
   




    // OTP Function
    sendEmailOTP = (email) => {

        return new Promise(function(res){
            // Generate a random otp
            let OTP = ''
            var digits = '123456789';
            for (let i = 0; i < 5; i++ ) {
                OTP += digits[Math.floor(Math.random() * digits.length)];
            }
   
            // Prepare the
            const body = `Your verification code for loan enquiry with INDIA SHELTER FINANCE CORPORATION Ltd. is <br><h3>${OTP}</h3><br>By sharing this code your consent for WhatsApp communication and T&C is being taken on record. Click https://indiashelter.in to view T&C`
           
   
            // Trigger Email OTP
            const transporter = nodemailer.createTransport({
                port: Number(process.env.EMAIL_port),              
                host: String(process.env.EMAIL_host),
                auth: {
                        user: String(process.env.EMAIL_user),
                        pass: String(process.env.EMAIL_pass),
                    },
                secure: Boolean(process.env.EMAIL_secure),  
                service: String(process.env.EMAIL_service)
            });
   
            const mailData = {
                from: String(process.env.EMAIL_sender_address),       // sender address
                to: email,                                  // list of receivers
                subject: String(process.env.EMAIL_subject),
                html: body
            };
   
            transporter.sendMail(mailData, function (err, info) {
                if(err)
                    throw new Error(err)
                else
                    res(OTP);
            });
        })
   
    }

    // sendSMSOTP = (mobile_number) => {

    //     return new Promise(function(res){

    //         // Generate a random otp
    //         let OTP = ''
    //         var digits = '123456789';
    //         for (let i = 0; i < 5; i++ ) {
    //             OTP += digits[Math.floor(Math.random() * digits.length)];
    //         }
   
    //         // Prepare the SMS API
    //         // const old_body = `Your verification code for loan enquiry with INDIA SHELTER FINANCE CORPORATION Ltd. is ${OTP}. By sharing this code your consent for WhatsApp communication and T%26C is being taken on record. Click ${process.env.PRODUCTION_URL}?tc=true to view T%26C`
    //         const body      =   `Dear Customer, We have received your loan application at India Shelter. OTP to proceed with loan application is ${OTP}. By sharing the OTP the applicant/s, authorize India shelter finance corporation to obtain their credit history and do KYC checks. Reach out to us on toll free number 1800 572 8888 and WhatsApp number 7065324444. Click here to read the T%26Cs ${T_C}.`
    //         var dataString  =   `From=${SMS_FROM}&To=${mobile_number}&Body=${body}&DltEntityId=${SMS_DltEntityId}&DltTemplateId=${SMS_DltTemplateId}&SmsType=${SMS_SmsType}`;
           
           
    //         // Trigger SMS
    //         axiosInstance
    //         .post(`https://${SMS_API_KEY}:${SMS_API_TOKEN}@api.exotel.com/v1/Accounts/${SMS_SID}/Sms/send?${dataString}`,{})
    //         .then((response) => {
    //             res(OTP)
    //         })
    //         .catch((error) => {
    //             console.log('***** ERROR in SMS *****')
    //             console.log(error)
    //             console.log('***************************')
    //             throw error;
    //         });
           
    //     })
   
    // }


      // send sms for application form with the application form link
     sendApplicationFormSMS = async (mobile_number,url) => {
 
 
        try {
            // Generate a random otp
            let OTP = '';
            const digits = '123456789';
            for (let i = 0; i < 5; i++) {
              OTP += digits[Math.floor(Math.random() * digits.length)];
            }
 
            console.log("URL SPLIT",url)
 
            const split_url = url?.split('/');
 
            const encoded_id = split_url?.[split_url?.length-1]
 
 
       const body = `Dear Customer, We have received your application form. By confirming this OTP ${OTP} you declare that you have read the application form and agree to the TnC mentioned in the application form https://itrust.indiashelter.in:6443/api/application-form/?${encoded_id} Thanks, India Shelter Finance Corporation Limited`
 
       const jiobody   = `Dear Customer, We have received your application form. By confirming this OTP ${OTP} you declare that you have read the application form and agree to the TnC mentioned in the application form https://itrust.indiashelter.in:6443/api/application-form/?${encoded_id} Thanks, India Shelter Finance Corporation Limited`
 
 
        console.log("URL",body);
 
// working here ** IMP
 
           let temp_id = process.env.FORM_SMS_TEMPLATE_ID;
            var dataString  =  `From=${SMS_FROM}&To=${mobile_number}&Body=${encodeURIComponent(body)}&DltEntityId=${SMS_DltEntityId}&DltTemplateId=${temp_id}&SmsType=${SMS_SmsType}`;
 
            let api2 = `${process.env.SMS_API_KALEYRA}?api_key=${process.env.SMS_KEY_KALEYRA}&&method=sms&message=${body}&to=${mobile_number}&sender=ISFCHL`
 
            const urls = [`https://${SMS_API_KEY}:${SMS_API_TOKEN}@api.exotel.com/v1/Accounts/${SMS_SID}/Sms/send?${dataString}`,api2]
 
 
        const random_type = await prisma.thirdPartyApiCollection.findMany({
            where: {
                type: 'SMS',
                // status: true,
                random: true,
            },
            select: {
                type_id: true
            }
          });
 
          let selectedTypeId;
 
          if (random_type?.length > 0) {
            // additional logic to ensure it changes type every time;
 
            const latest_request_type = await prisma.SMSAPIRequestLog.findFirst({
                orderBy: {
                  id: 'desc', // or use 'id' if that's the preferred field
                },
              });
 
              let last_type;
 
 
             
            const randomIndex = Math.floor(Math.random() * random_type.length);
            selectedTypeId = random_type[randomIndex].type_id;
 
            if(latest_request_type && (latest_request_type?.dump?.["type"] || latest_request_type?.dump?.["type"] == 0)) {
                last_type = latest_request_type?.dump?.["type"] || 0
 
                console.log("AST TIME ",last_type)
 
 
                while (last_type === selectedTypeId) {
 
                    console.log("YES IT MATCHES")
                    selectedTypeId = Math.floor(Math.random() * random_type.length)
                  }
               
              }
 
              console.log(" I AM SELECTED ON",selectedTypeId)
        }
 
        else {
 
                const dbType = await prisma.thirdPartyApiCollection.findFirst({
            where: {
                type: 'SMS',
                status: true,
                random: false,
            },
            select: {
                type_id: true
            }
          });
            if (dbType && dbType?.type_id || dbType?.type_id == 0) {
              selectedTypeId = dbType.type_id;
 
              console.log("CALLED",dbType)
 
            }
 
        }
 
 
        console.log("SELECTED TYPE",selectedTypeId)
   
       
            // const username = '6bbu84t7eep4rqjl4nvtfauumq';
            // const password = '1vvpb86c18qandd652q2pkmju5q3dq5fgf1qifjnmo0d09p4k3vd';
       
            // const auth = 'Basic ' + Buffer.from(`${username}:${password}`).toString('base64');
       
            // // Get access token
            // const tokenResponse = await axiosInstance.post(`${GATEWAY_TOKEN_URL}`, {}, {
            //   headers: {
            //     'Content-Type': 'application/x-www-form-urlencoded',
            //     'Authorization': auth,
            //   },
            // });
       
            // const _token = tokenResponse.data.access_token;
 
            console.log("SELECTED",selectedTypeId);
 
            selectedTypeId = 0;
 
            let smsResponse;
 
            if(selectedTypeId == 0) {
                smsResponse =  await axiosInstance.post(`${urls[selectedTypeId]}`, {"otp":OTP,"type":selectedTypeId});
            }
 
            else if(selectedTypeId == 1) {
                const axiosInstance = axios.create();
 
                // SMS Request interceptor
                axiosInstance.interceptors.request.use(async (config) => {
                    try{
                        const data = {
                            timestamp       : new Date(),
                            endpoint        : config.url,
                            method          : config.method,
                        
                            dump            : {
                                "otp": OTP,
                                "type": selectedTypeId
                            },
                        }
                        const APILog = await prisma.SMSAPIRequestLog.create({
                            data: data
                        })

                          imoniter.insertdataimoniter('SMSAPIRequestLog',APILog )

                        config.log = APILog;
                        return await config;
                    }catch(error){
                        console.log('Error occured in logging outgoing request to SMS OTP: ', error);
                        return Promise.reject(error);
                    }
                });
 
                // SMS Response interceptor
                axiosInstance.interceptors.response.use(async (response) => {
                    try{
                
                        const data = {
                            timestamp               :   new Date(),
                            endpoint                :   response.config.url,
                            method                  :   response.config.method,
                        
                            dump            :   response.data,
                            requestLogId    :   Number(response.config.log.id)
                        }
                        await prisma.SMSAPIResponseLog.create({
                            data: data
                        });

                         imoniter.insertdataimoniter('SMSAPIResponseLog', data)
 
                        return await response;
                    }catch(error){
                        console.log('Error occured in logging incoming response from SMS OTP: ', error);
                        return Promise.reject(error);
                    }
                })
 
                smsResponse =  await axiosInstance.get(`${urls[selectedTypeId]}`, {"otp":OTP,"type":selectedTypeId});
            }
       
            else {
 
            // JIO SMS Applicant
 
                const content =jiobody;
 
                const send_jio_login = await this.jioSendSMS(mobile_number,content,SMS_DltTemplateId);
                //return { response: send_jio_login, otp: OTP, sms_log: send_jio_login?.config?.log };
                
            }
            // Send SMS
            console.log("?? ~ sendLoginSMSOTP= ~ OTP:", OTP)
 
            console.log("CALLED URL",urls[selectedTypeId])
       
            return {OTP:OTP,type:selectedTypeId}
 
          } catch (error) {
            console.log('***** ERROR in SMS *****');
            console.log(error);
            console.log('***************************');
            throw error; // Re-throw the error for handling at a higher level
          }
   
    }
 
     sendApplicationFormSMS_OO = async (mobile_number,url) => {


        try {
            // Generate a random otp
            let OTP = '';
            const digits = '123456789';
            for (let i = 0; i < 5; i++) {
              OTP += digits[Math.floor(Math.random() * digits.length)];
            }

            console.log("URL SPLIT",url)

            const split_url = url?.split('/');

            const encoded_id = split_url?.[split_url?.length-1]


       const body = `Dear Customer, We have received your application form. By confirming this OTP ${OTP} you declare that you have read the application form and agree to the T&C mentioned in the application form https://itrust.indiashelter.in:6443/api/application-form/?${encoded_id} Thanks, India Shelter Finance Corporation Limited`


    console.log("URL",body);

// working here ** IMP

           let temp_id = process.env.FORM_SMS_TEMPLATE_ID;
            var dataString  =  `From=${SMS_FROM}&To=${mobile_number}&Body=${encodeURIComponent(body)}&DltEntityId=${SMS_DltEntityId}&DltTemplateId=${temp_id}&SmsType=${SMS_SmsType}`;

            let api2 = `${process.env.SMS_API_KALEYRA}?api_key=${process.env.SMS_KEY_KALEYRA}&&method=sms&message=${body}&to=${mobile_number}&sender=ISFCHL`

            const urls = [`https://${SMS_API_KEY}:${SMS_API_TOKEN}@api.exotel.com/v1/Accounts/${SMS_SID}/Sms/send?${dataString}`,api2]
 

        const random_type = await prisma.thirdPartyApiCollection.findMany({
            where: {
                type: 'SMS',
                // status: true,
                random: true,
            },
            select: {
                type_id: true
            }
          });

          let selectedTypeId;

          if (random_type?.length > 0) {
            // additional logic to ensure it changes type every time;

            const latest_request_type = await prisma.SMSAPIRequestLog.findFirst({
                orderBy: {
                  id: 'desc', // or use 'id' if that's the preferred field
                },
              });

              let last_type;


             
            const randomIndex = Math.floor(Math.random() * random_type.length);
            selectedTypeId = random_type[randomIndex].type_id;

            if(latest_request_type && (latest_request_type?.dump?.["type"] || latest_request_type?.dump?.["type"] == 0)) {
                last_type = latest_request_type?.dump?.["type"] || 0

                console.log("AST TIME ",last_type)


                while (last_type === selectedTypeId) {

                    console.log("YES IT MATCHES")
                    selectedTypeId = Math.floor(Math.random() * random_type.length)
                  }
               
              }

              console.log(" I AM SELECTED ON",selectedTypeId)
        }

        else {

                const dbType = await prisma.thirdPartyApiCollection.findFirst({
            where: {
                type: 'SMS',
                status: true,
                random: false,
            },
            select: {
                type_id: true
            }
          });
            if (dbType && dbType?.type_id || dbType?.type_id == 0) {
              selectedTypeId = dbType.type_id;
 
              console.log("CALLED",dbType)
 
            }

        }


        console.log("SELECTED TYPE",selectedTypeId)
   
       
            // const username = '6bbu84t7eep4rqjl4nvtfauumq';
            // const password = '1vvpb86c18qandd652q2pkmju5q3dq5fgf1qifjnmo0d09p4k3vd';
       
            // const auth = 'Basic ' + Buffer.from(`${username}:${password}`).toString('base64');
       
            // // Get access token
            // const tokenResponse = await axiosInstance.post(`${GATEWAY_TOKEN_URL}`, {}, {
            //   headers: {
            //     'Content-Type': 'application/x-www-form-urlencoded',
            //     'Authorization': auth,
            //   },
            // });
       
            // const _token = tokenResponse.data.access_token;

            console.log("SELECTED",selectedTypeId);

            //selectedTypeId = 0;

            let smsResponse;

            if(selectedTypeId == 0) {
                smsResponse =  await axiosInstance.post(`${urls[selectedTypeId]}`, {"otp":OTP,"type":selectedTypeId});
            }

            else {

                            // Create an Axios instance with custom interceptors for logging   ** since different methods used here seperate logging
const axiosInstance = axios.create();

// SMS Request interceptor
axiosInstance.interceptors.request.use(async (config) => {
    try{
        const data = {
            timestamp       : new Date(),
            endpoint        : config.url,
            method          : config.method,
           
            dump            : {
                "otp": OTP,
                "type": selectedTypeId
              },
        }
        const APILog = await prisma.SMSAPIRequestLog.create({
            data: data
        })
              imoniter.insertdataimoniter('SMSAPIRequestLog', APILog)
        config.log = APILog;
        return await config;
    }catch(error){
        console.log('Error occured in logging outgoing request to SMS OTP: ', error);
        return Promise.reject(error);
    }
});

// SMS Response interceptor
axiosInstance.interceptors.response.use(async (response) => {
    try{
   
        const data = {
            timestamp               :   new Date(),
            endpoint                :   response.config.url,
            method                  :   response.config.method,
           
            dump            :   response.data,
            requestLogId    :   Number(response.config.log.id)
        }
        await prisma.SMSAPIResponseLog.create({
            data: data
        });
              imoniter.insertdataimoniter('SMSAPIResponseLog', data)

        return await response;
    }catch(error){
        console.log('Error occured in logging incoming response from SMS OTP: ', error);
        return Promise.reject(error);
    }
})

                smsResponse =  await axiosInstance.get(`${urls[selectedTypeId]}`, {"otp":OTP,"type":selectedTypeId});
            }
       
            // Send SMS
            console.log("?? ~ sendLoginSMSOTP= ~ OTP:", OTP)

            console.log("CALLED URL",urls[selectedTypeId])
       
            return {OTP:OTP,type:selectedTypeId}

          } catch (error) {
            console.log('***** ERROR in SMS *****');
            console.log(error);
            console.log('***************************');
            throw error; // Re-throw the error for handling at a higher level
          }
   
    }

    // send sms for application form with the application form link

     sendApplicationFormSMSOld = async (mobile_number,url) => {


        try {
            // Generate a random otp
            let OTP = '';
            const digits = '123456789';
            for (let i = 0; i < 5; i++) {
              OTP += digits[Math.floor(Math.random() * digits.length)];
            }


       const body = `Dear Customer, We have received your application form. By confirming this OTP ${OTP} you declare that you have read the application form and agree to the T&C mentioned in the application form ${url}. Thanks India Shelter Finance Corporation Limited`

    //    const body = `Dear%20Customer,%20We%20have%20received%20your%20application%20form.%20By%20confirming%20this%20${OTP}%20you%20declare%20that%20you%20have%20read%20the%20application%20form%20and%20agree%20to%20the%20T%26C%20mentioned%20in%20the%20application%20form%20${url}%20Thanks%20India%20Shelter%20Finance%20Corporation%20Limited`

    console.log("URL",url);

// const message = `Dear Customer, We have received your application form. By confirming this ${OTP}, you declare that you have read the application form and agree to the T&C mentioned in the application form ${url}/ind

// Thanks, 
// India Shelter Finance Corporation Limited`;

// const messageBeforeUrl = `Dear Customer, We have received your application form. By confirming this OTP ${OTP}, you declare that you have read the application form and agree to the T&C mentioned in the application form `;
// const messageAfterUrl = ` Thanks India Shelter Finance Corporation Limited`;

// // Encode before and after only
// const body = encodeURIComponent(messageBeforeUrl)+url+encodeURIComponent(messageAfterUrl);

// console.log(body);

const messageBeforeUrl = `Dear Customer, We have received your application form. By confirming this OTP ${OTP}, you declare that you have read the application form and agree to the T&C mentioned in the application form `;
const messageAfterUrl = ` Thanks India Shelter Finance Corporation Limited`;
const fullMessage = messageBeforeUrl + url + messageAfterUrl;

//latest body
// const body = encodeURIComponent(fullMessage);
console.log(body);


           let temp_id = "1007176248424943334"
            var dataString  =  `From=${SMS_FROM}&To=${mobile_number}&Body=${body}&DltEntityId=${SMS_DltEntityId}&DltTemplateId=${temp_id}&SmsType=${SMS_SmsType}`;

            let api2 = `${process.env.SMS_API_KALEYRA}?api_key=${process.env.SMS_KEY_KALEYRA}&&method=sms&message=${body}&to=${mobile_number}&sender=ISFCHL`

            const urls = [`https://${SMS_API_KEY}:${SMS_API_TOKEN}@api.exotel.com/v1/Accounts/${SMS_SID}/Sms/send?${dataString}`,api2]
 

        const random_type = await prisma.thirdPartyApiCollection.findMany({
            where: {
                type: 'SMS',
                // status: true,
                random: true,
            },
            select: {
                type_id: true
            }
          });

          let selectedTypeId;

          if (random_type?.length > 0) {
            // additional logic to ensure it changes type every time;

            const latest_request_type = await prisma.SMSAPIRequestLog.findFirst({
                orderBy: {
                  id: 'desc', // or use 'id' if that's the preferred field
                },
              });

              let last_type;


             
            const randomIndex = Math.floor(Math.random() * random_type.length);
            selectedTypeId = random_type[randomIndex].type_id;

            if(latest_request_type && (latest_request_type?.dump?.["type"] || latest_request_type?.dump?.["type"] == 0)) {
                last_type = latest_request_type?.dump?.["type"] || 0

                console.log("AST TIME ",last_type)


                while (last_type === selectedTypeId) {

                    console.log("YES IT MATCHES")
                    selectedTypeId = Math.floor(Math.random() * random_type.length)
                  }
               
              }

              console.log(" I AM SELECTED ON",selectedTypeId)
        }

        else {

                const dbType = await prisma.thirdPartyApiCollection.findFirst({
            where: {
                type: 'SMS',
                status: true,
                random: false,
            },
            select: {
                type_id: true
            }
          });
            if (dbType && dbType?.type_id || dbType?.type_id == 0) {
              selectedTypeId = dbType.type_id;
 
              console.log("CALLED",dbType)
 
            }

        }


        console.log("SELECTED TYPE",selectedTypeId)
   
       
            // const username = '6bbu84t7eep4rqjl4nvtfauumq';
            // const password = '1vvpb86c18qandd652q2pkmju5q3dq5fgf1qifjnmo0d09p4k3vd';
       
            // const auth = 'Basic ' + Buffer.from(`${username}:${password}`).toString('base64');
       
            // // Get access token
            // const tokenResponse = await axiosInstance.post(`${GATEWAY_TOKEN_URL}`, {}, {
            //   headers: {
            //     'Content-Type': 'application/x-www-form-urlencoded',
            //     'Authorization': auth,
            //   },
            // });
       
            // const _token = tokenResponse.data.access_token;

            console.log("SELECTED",selectedTypeId);

            selectedTypeId = 0;

            let smsResponse;

            if(selectedTypeId == 0) {
                smsResponse =  await axiosInstance.post(`${urls[selectedTypeId]}`, {"otp":OTP,"type":selectedTypeId});
            }

            else {

                            // Create an Axios instance with custom interceptors for logging   ** since different methods used here seperate logging
const axiosInstance = axios.create();

// SMS Request interceptor
axiosInstance.interceptors.request.use(async (config) => {
    try{
        const data = {
            timestamp       : new Date(),
            endpoint        : config.url,
            method          : config.method,
           
            dump            : {
                "otp": OTP,
                "type": selectedTypeId
              },
        }
        const APILog = await prisma.SMSAPIRequestLog.create({
            data: data
        })
           imoniter.insertdataimoniter('SMSAPIRequestLog',APILog )
        config.log = APILog;
        return await config;
    }catch(error){
        console.log('Error occured in logging outgoing request to SMS OTP: ', error);
        return Promise.reject(error);
    }
});

// SMS Response interceptor
axiosInstance.interceptors.response.use(async (response) => {
    try{
   
        const data = {
            timestamp               :   new Date(),
            endpoint                :   response.config.url,
            method                  :   response.config.method,
           
            dump            :   response.data,
            requestLogId    :   Number(response.config.log.id)
        }
        await prisma.SMSAPIResponseLog.create({
            data: data
        });
           imoniter.insertdataimoniter('SMSAPIResponseLog',data )

        return await response;
    }catch(error){
        console.log('Error occured in logging incoming response from SMS OTP: ', error);
        return Promise.reject(error);
    }
})

                smsResponse =  await axiosInstance.get(`${urls[selectedTypeId]}`, {"otp":OTP,"type":selectedTypeId});
            }
       
            // Send SMS
            console.log("?? ~ sendLoginSMSOTP= ~ OTP:", OTP)

            console.log("CALLED URL",urls[selectedTypeId])
       
            return {OTP:OTP,type:selectedTypeId}

          } catch (error) {
            console.log('***** ERROR in SMS *****');
            console.log(error);
            console.log('***************************');
            throw error; // Re-throw the error for handling at a higher level
          }
   
    }
    


   sendSMSOTP = async (mobile_number, EMP_DETAILS=null) => {

 

        console.log("EXECUTED")

 

        try {

            // Generate a random otp

            let OTP = '';

            const digits = '123456789';

            for (let i = 0; i < 5; i++) {

              OTP += digits[Math.floor(Math.random() * digits.length)];

            }

 

            // const body      =   `Dear Customer, We have received your loan application at India Shelter. OTP to proceed with loan application is ${OTP}. By sharing the OTP the applicant/s, authorize India shelter finance corporation to obtain their credit history and do KYC checks. Reach out to us on toll free number 1800 572 8888 and WhatsApp number 7065324444. Click here to read the T%26Cs ${T_C}.`

 

 

            let body   = `Dear Customer, We have received your loan application at India Shelter. OTP to proceed with loan application is ${OTP}. By sharing the OTP the applicant, authorize India shelter finance corporation to obtain their eKYC authentication, credit history, download CKYC report and do KYC checks. Reach out to us on toll free number 18005728888 and WhatsApp number 917065324444. Click here to read the TnCs ${'https://agile.indiashelter.in/?tc=true'} Thanks, India Shelter Finance Corporation Limited`

            if (EMP_DETAILS && EMP_DETAILS != null) {
                const empDetails = `${EMP_DETAILS.name} (${EMP_DETAILS.username})`;
                body = `Dear Customer, India Shelter executive ${empDetails} 
                has visited you today. Please verify using OTP ${OTP}.
                – India Shelter Finance Corporation Ltd.`;
                SMS_DltTemplateId = process.env.Visit_DLT_TemplateId;
            }

            let jiobody   = `Dear Customer, We have received your loan application at India Shelter. OTP to proceed with loan application is ${OTP}. By sharing the OTP the applicant, authorize India shelter finance corporation to obtain their eKYC authentication, credit history, download CKYC report and do KYC checks. Reach out to us on toll free number 18005728888 and WhatsApp number 917065324444. Click here to read the TnCs https://agile.indiashelter.in/?tc=true Thanks, India Shelter Finance Corporation Limited`

            if (EMP_DETAILS && EMP_DETAILS != null) {
                const empDetails = `${EMP_DETAILS.name} (${EMP_DETAILS.username})`;
                jiobody = `Dear Customer, India Shelter executive ${empDetails} 
                has visited you today. Please verify using OTP ${OTP}.
                – India Shelter Finance Corporation Ltd.`;
                SMS_DltTemplateId = process.env.Visit_DLT_TemplateId;
            }

 

            //Dear Customer, We have received your loan application at India Shelter. OTP to proceed with loan application is ${OTP}. By sharing the OTP the applicant, authorize India shelter finance corporation to obtain their eKYC authentication, credit history, download CKYC report and do KYC checks. Reach out to us on toll free number 18005728888 and WhatsApp number 917065324444. Click here to read the T&Cs . Thanks, India Shelter Finance Corporation Limited

          

           

            var dataString  =   `From=${SMS_FROM}&To=${mobile_number}&Body=${body}&DltEntityId=${SMS_DltEntityId}&DltTemplateId=${SMS_DltTemplateId}&SmsType=${SMS_SmsType}`;

 

            let api2 = `${process.env.SMS_API_KALEYRA}?api_key=${process.env.SMS_KEY_KALEYRA}&&method=sms&message=${body}&to=${mobile_number}&sender=ISFCHL`

 

            const urls = [`https://${SMS_API_KEY}:${SMS_API_TOKEN}@api.exotel.com/v1/Accounts/${SMS_SID}/Sms/send?${dataString}`,api2]


            // const dbType = await prisma.thirdPartyApiCollection.findFirst({

            //   where: {

            //       type: 'SMS',

            //       status: true,

            //       random: false,

            //   },

            //   select: {

            //       type_id: true

            //   }

            // });


            // let selectedTypeId;

            // if (dbType && dbType?.type_id) {

            //   selectedTypeId = dbType.type_id;

 

            //   console.log("SELECTED TYPE")

            // } else {

 

            //     console.log("RANDOM type")

 

            //   const randomType = await prisma.thirdPartyApiCollection.findMany({

            //       where: {

            //           type: 'SMS',

            //           status: true,

            //           random: true

            //       },

            //       select: {

            //           type_id: true

            //       }

            //   });


            //   if (randomType.length > 0) {

            //       const randomIndex = Math.floor(Math.random() * randomType.length);

            //       selectedTypeId = randomType[randomIndex].type_id;

            //   }

            // }

 

                //trying new logic here

 

        const random_type = await prisma.thirdPartyApiCollection.findMany({

            where: {

                type: 'SMS',

                // status: true,

                random: true,

            },

            select: {

                type_id: true

            }

          });

 

          let selectedTypeId;

 

          if (random_type?.length > 0) {

            // additional logic to ensure it changes type every time;

 

            const latest_request_type = await prisma.SMSAPIRequestLog.findFirst({

                orderBy: {

                  id: 'desc', // or use 'id' if that's the preferred field

                },

              });

 

              let last_type;

 

 

            

            const randomIndex = Math.floor(Math.random() * random_type.length);

            selectedTypeId = random_type[randomIndex].type_id;

 

            if(latest_request_type && (latest_request_type?.dump?.["type"] || latest_request_type?.dump?.["type"] == 0)) {

                last_type = latest_request_type?.dump?.["type"] || 0

 

                console.log("AST TIME ",last_type)

 

 

                while (last_type === selectedTypeId) {

 

                    console.log("YES IT MATCHES")

                    selectedTypeId = Math.floor(Math.random() * random_type.length)

                  }

              

              }

 

              console.log(" I AM SELECTED ON",selectedTypeId)

        }

 

        else {

 

                const dbType = await prisma.thirdPartyApiCollection.findFirst({

            where: {

                type: 'SMS',

                status: true,

                random: false,

            },

            select: {

                type_id: true

            }

          });

            if (dbType && dbType?.type_id || dbType?.type_id == 0) {

              selectedTypeId = dbType.type_id;


              console.log("CALLED",dbType)


            }

 

        }

 

 

        console.log("SELECTED TYPE",selectedTypeId)

  

       

            // const username = '6bbu84t7eep4rqjl4nvtfauumq';

            // const password = '1vvpb86c18qandd652q2pkmju5q3dq5fgf1qifjnmo0d09p4k3vd';

      

            // const auth = 'Basic ' + Buffer.from(`${username}:${password}`).toString('base64');

      

            // // Get access token

            // const tokenResponse = await axiosInstance.post(`${GATEWAY_TOKEN_URL}`, {}, {

            //   headers: {

            //     'Content-Type': 'application/x-www-form-urlencoded',

            //     'Authorization': auth,

            //   },

            // });

      

            // const _token = tokenResponse.data.access_token;

 

            console.log("SELECTED",selectedTypeId);

 

            let smsResponse;

 

            if(selectedTypeId == 0) {

                smsResponse =  await axiosInstance.post(`${urls[selectedTypeId]}`, {"otp":OTP,"type":selectedTypeId});

            }

 

            else if (selectedTypeId==1) {

 

                            // Create an Axios instance with custom interceptors for logging   ** since different methods used here seperate logging

const axiosInstance = axios.create();

 

// SMS Request interceptor

axiosInstance.interceptors.request.use(async (config) => {

    try{

        const data = {

            timestamp       : new Date(),

            endpoint        : config.url,

            method          : config.method,

          

            dump            : {

                "otp": OTP,

                "type": selectedTypeId

              },

        }

        const APILog = await prisma.SMSAPIRequestLog.create({

            data: data

        })
          imoniter.insertdataimoniter('SMSAPIRequestLog',APILog )

        config.log = APILog;

        return await config;

    }catch(error){

        console.log('Error occured in logging outgoing request to SMS OTP: ', error);

        return Promise.reject(error);

    }

});

 

// SMS Response interceptor

axiosInstance.interceptors.response.use(async (response) => {

    try{

  

        const data = {

            timestamp               :   new Date(),

            endpoint                :   response.config.url,

            method                  :   response.config.method,

          

            dump            :   response.data,

            requestLogId    :   Number(response.config.log.id)

        }

        await prisma.SMSAPIResponseLog.create({

            data: data

        });
          imoniter.insertdataimoniter('SMSAPIResponseLog',data )

 

        return await response;

    }catch(error){

        console.log('Error occured in logging incoming response from SMS OTP: ', error);

        return Promise.reject(error);

    }

})

 

                smsResponse =  await axiosInstance.get(`${urls[selectedTypeId]}`, {"otp":OTP,"type":selectedTypeId});

            } else {

 

                // JIO SMS Applicant

 

                const content =jiobody;

 

                const send_jio_login = await this.jioSendSMS(mobile_number,content,SMS_DltTemplateId);

 

                //return { response: send_jio_login, otp: OTP, sms_log: send_jio_login?.config?.log };

 

            }

      

            // Send SMS

            console.log("?? ~ sendLoginSMSOTP= ~ OTP:", OTP)

 

            console.log("CALLED URL",urls[selectedTypeId])

      

            return {OTP:OTP,type:selectedTypeId}

 

          } catch (error) {

            console.log('***** ERROR in SMS *****');

            console.log(error);

            console.log('***************************');

            throw error; // Re-throw the error for handling at a higher level

          }

  

    }
  

  sendSMSOTP_OLD = async (mobile_number) => {

 

        console.log("EXECUTED")

 

        try {

            // Generate a random otp

            let OTP = '';

            const digits = '123456789';

            for (let i = 0; i < 5; i++) {

              OTP += digits[Math.floor(Math.random() * digits.length)];

            }

 

            // const body      =   `Dear Customer, We have received your loan application at India Shelter. OTP to proceed with loan application is ${OTP}. By sharing the OTP the applicant/s, authorize India shelter finance corporation to obtain their credit history and do KYC checks. Reach out to us on toll free number 1800 572 8888 and WhatsApp number 7065324444. Click here to read the T%26Cs ${T_C}.`

 

 

            const body   = `Dear Customer, We have received your loan application at India Shelter. OTP to proceed with loan application is ${OTP}. By sharing the OTP the applicant, authorize India shelter finance corporation to obtain their eKYC authentication, credit history, download CKYC report and do KYC checks. Reach out to us on toll free number 18005728888 and WhatsApp number 917065324444. Click here to read the TnCs ${'https://agile.indiashelter.in/?tc=true'} Thanks, India Shelter Finance Corporation Limited`

            const jiobody   = `Dear Customer, We have received your loan application at India Shelter. OTP to proceed with loan application is ${OTP}. By sharing the OTP the applicant, authorize India shelter finance corporation to obtain their eKYC authentication, credit history, download CKYC report and do KYC checks. Reach out to us on toll free number 18005728888 and WhatsApp number 917065324444. Click here to read the TnCs https://agile.indiashelter.in/?tc=true Thanks, India Shelter Finance Corporation Limited`

 

            //Dear Customer, We have received your loan application at India Shelter. OTP to proceed with loan application is ${OTP}. By sharing the OTP the applicant, authorize India shelter finance corporation to obtain their eKYC authentication, credit history, download CKYC report and do KYC checks. Reach out to us on toll free number 18005728888 and WhatsApp number 917065324444. Click here to read the T&Cs . Thanks, India Shelter Finance Corporation Limited

          

           

            var dataString  =   `From=${SMS_FROM}&To=${mobile_number}&Body=${body}&DltEntityId=${SMS_DltEntityId}&DltTemplateId=${SMS_DltTemplateId}&SmsType=${SMS_SmsType}`;

 

            let api2 = `${process.env.SMS_API_KALEYRA}?api_key=${process.env.SMS_KEY_KALEYRA}&&method=sms&message=${body}&to=${mobile_number}&sender=ISFCHL`

 

            const urls = [`https://${SMS_API_KEY}:${SMS_API_TOKEN}@api.exotel.com/v1/Accounts/${SMS_SID}/Sms/send?${dataString}`,api2]


            // const dbType = await prisma.thirdPartyApiCollection.findFirst({

            //   where: {

            //       type: 'SMS',

            //       status: true,

            //       random: false,

            //   },

            //   select: {

            //       type_id: true

            //   }

            // });


            // let selectedTypeId;

            // if (dbType && dbType?.type_id) {

            //   selectedTypeId = dbType.type_id;

 

            //   console.log("SELECTED TYPE")

            // } else {

 

            //     console.log("RANDOM type")

 

            //   const randomType = await prisma.thirdPartyApiCollection.findMany({

            //       where: {

            //           type: 'SMS',

            //           status: true,

            //           random: true

            //       },

            //       select: {

            //           type_id: true

            //       }

            //   });


            //   if (randomType.length > 0) {

            //       const randomIndex = Math.floor(Math.random() * randomType.length);

            //       selectedTypeId = randomType[randomIndex].type_id;

            //   }

            // }

 

                //trying new logic here

 

        const random_type = await prisma.thirdPartyApiCollection.findMany({

            where: {

                type: 'SMS',

                // status: true,

                random: true,

            },

            select: {

                type_id: true

            }

          });

 

          let selectedTypeId;

 

          if (random_type?.length > 0) {

            // additional logic to ensure it changes type every time;

 

            const latest_request_type = await prisma.SMSAPIRequestLog.findFirst({

                orderBy: {

                  id: 'desc', // or use 'id' if that's the preferred field

                },

              });

 

              let last_type;

 

 

            

            const randomIndex = Math.floor(Math.random() * random_type.length);

            selectedTypeId = random_type[randomIndex].type_id;

 

            if(latest_request_type && (latest_request_type?.dump?.["type"] || latest_request_type?.dump?.["type"] == 0)) {

                last_type = latest_request_type?.dump?.["type"] || 0

 

                console.log("AST TIME ",last_type)

 

 

                while (last_type === selectedTypeId) {

 

                    console.log("YES IT MATCHES")

                    selectedTypeId = Math.floor(Math.random() * random_type.length)

                  }

              

              }

 

              console.log(" I AM SELECTED ON",selectedTypeId)

        }

 

        else {

 

                const dbType = await prisma.thirdPartyApiCollection.findFirst({

            where: {

                type: 'SMS',

                status: true,

                random: false,

            },

            select: {

                type_id: true

            }

          });

            if (dbType && dbType?.type_id || dbType?.type_id == 0) {

              selectedTypeId = dbType.type_id;


              console.log("CALLED",dbType)


            }

 

        }

 

 

        console.log("SELECTED TYPE",selectedTypeId)

  

       

            // const username = '6bbu84t7eep4rqjl4nvtfauumq';

            // const password = '1vvpb86c18qandd652q2pkmju5q3dq5fgf1qifjnmo0d09p4k3vd';

      

            // const auth = 'Basic ' + Buffer.from(`${username}:${password}`).toString('base64');

      

            // // Get access token

            // const tokenResponse = await axiosInstance.post(`${GATEWAY_TOKEN_URL}`, {}, {

            //   headers: {

            //     'Content-Type': 'application/x-www-form-urlencoded',

            //     'Authorization': auth,

            //   },

            // });

      

            // const _token = tokenResponse.data.access_token;

 

            console.log("SELECTED",selectedTypeId);

 

            let smsResponse;

 

            if(selectedTypeId == 0) {

                smsResponse =  await axiosInstance.post(`${urls[selectedTypeId]}`, {"otp":OTP,"type":selectedTypeId});

            }

 

            else if (selectedTypeId==1) {

 

                            // Create an Axios instance with custom interceptors for logging   ** since different methods used here seperate logging

const axiosInstance = axios.create();

 

// SMS Request interceptor

axiosInstance.interceptors.request.use(async (config) => {

    try{

        const data = {

            timestamp       : new Date(),

            endpoint        : config.url,

            method          : config.method,

          

            dump            : {

                "otp": OTP,

                "type": selectedTypeId

              },

        }

        const APILog = await prisma.SMSAPIRequestLog.create({

            data: data

        })
          imoniter.insertdataimoniter('SMSAPIRequestLog',APILog )

        config.log = APILog;

        return await config;

    }catch(error){

        console.log('Error occured in logging outgoing request to SMS OTP: ', error);

        return Promise.reject(error);

    }

});

 

// SMS Response interceptor

axiosInstance.interceptors.response.use(async (response) => {

    try{

  

        const data = {

            timestamp               :   new Date(),

            endpoint                :   response.config.url,

            method                  :   response.config.method,

          

            dump            :   response.data,

            requestLogId    :   Number(response.config.log.id)

        }

        await prisma.SMSAPIResponseLog.create({

            data: data

        });
          imoniter.insertdataimoniter('SMSAPIResponseLog',data )

 

        return await response;

    }catch(error){

        console.log('Error occured in logging incoming response from SMS OTP: ', error);

        return Promise.reject(error);

    }

})

 

                smsResponse =  await axiosInstance.get(`${urls[selectedTypeId]}`, {"otp":OTP,"type":selectedTypeId});

            } else {

 

                // JIO SMS Applicant

 

                const content =jiobody;

 

                const send_jio_login = await this.jioSendSMS(mobile_number,content,SMS_DltTemplateId);

 

                //return { response: send_jio_login, otp: OTP, sms_log: send_jio_login?.config?.log };

 

            }

      

            // Send SMS

            console.log("?? ~ sendLoginSMSOTP= ~ OTP:", OTP)

 

            console.log("CALLED URL",urls[selectedTypeId])

      

            return {OTP:OTP,type:selectedTypeId}

 

          } catch (error) {

            console.log('***** ERROR in SMS *****');

            console.log(error);

            console.log('***************************');

            throw error; // Re-throw the error for handling at a higher level

          }

  

    }


  async getImageAsBase64(url,noString) {
    
        try {
    
          const decodedUrl = decodeURIComponent(url);
          let key = decodedUrl.split("/").pop();
    
          //key = key.replace(/ /g, "%20");
    
    
          // get the query bucket from db; ** 29-05
    
          const bucket_name = await prisma.thirdPartyApiCollection.findFirst({
            where:{
              type:"DMS"
            },
            select:{
              vendor:true
            }
          });
    
          let queryName = bucket_name?.vendor || "ITRUST-PROD"
    
    
          const isProd = url.includes(queryName);//"ITRUST-PROD");
    
     
    
          if (isProd) {
    
            key = `${queryName}/${key}`//`ITRUST-PROD/${key}`;
    
          }
    
     
    
          // Define the parameters for calling S3.getObject
    
          const params = {
    
            Bucket: process.env.S3_BUCKET,
    
            Key: key,
    
          };
    
     
    
          // Use the AWS SDK to fetch the object from S3
    
          const data = await s3Client.send(new GetObjectCommand(params));
    
     
    
          const objectData = await new Promise((resolve, reject) => {
    
            const chunks = [];
    
            data.Body.on("data", (chunk) => chunks.push(chunk));
    
            data.Body.on("end", () => resolve(Buffer.concat(chunks)));
    
            data.Body.on("error", reject);
    
          });
    
     
    
          return noString?objectData:Buffer.from(objectData).toString("base64");
    
        } catch (error) {
    
          console.error("Error fetching or encoding image:", error);
    
          return "";
    
        }
    
      }


        faceMatchHyperverge = async (req,res,next) =>{


        try{

        const {id} = req?.params;

        if(!id) throw new Error("No Applicant Id Found for Face Match!");

        const applicant = await prisma.ApplicantDetail.findUnique({
            where:{
                id:Number(id)
            },
            select:{
                id:true,
                facematch_response:true,
                document_meta:true,
                faceLivliness_status:true,
                facematch_response:true
            }
        });

        if(!applicant) throw new Error("No Applicant Data Found for Face Match");


        // check if liveness is already done or not/ liveness score is already there or not

        if(applicant?.faceLivliness_status == "yes" || applicant?.facematch_response?.score >= process.env.FACE_MATCH_LIMIT){
            return res.json({
                message:"success"
            })
        }

        const meta = applicant?.document_meta || {};


        const customer_photos = meta?.customer_photos?.filter((photo)=>photo?.active)

        if(!customer_photos?.length) throw new Error("Face Match Unsuccessful - Customer Photo Not Found");

        const id_proof_photos = meta?.id_proof_photos?.filter((photo)=>photo?.active)

        if(!id_proof_photos?.length) throw new Error("Face Match Unsuccessful - Id Proof Not Found");

        let formData = new FormData();

        // appending pending based on api confirmation

        const image1 = await this.getImageAsBase64(customer_photos?.[0]?.document_fetch_url,true);

        const image2 = await this.getImageAsBase64(id_proof_photos?.[0]?.document_fetch_url,true);


        if(!image1 || !image2)  throw new Error("Face Match Unsuccessful - No Image Found");


        formData.append('image1',new Blob([image1]), "image1.jpg");
        formData.append('image2',new Blob([image2]), "image2.jpg");
        formData.append("type", "selfie");

        // api call hyperverge


        const axiosInstance = axios.create();


        let log_req;

        axiosInstance.interceptors.request.use(async(config) => {
            try{
                const data = {
                    timestamp       : new Date(),
                    endpoint        : config.url,
                    method          : config.method,
                    dump            : JSON.stringify(config.data),
                    applicant_id    :Number(id)
                }
                const APILog = await prisma.FaceMatchRequestLog.create({
                    data: data
                })
                  imoniter.insertdataimoniter('FaceMatchRequestLog', APILog)
                config.log = APILog;

                log_req = APILog?.id;
                return await config;
            }catch(error){
                console.log('Error occured in logging outgoing request to PAN API: ', error);
                return Promise.reject(error);
            }
            return config;
        });

        axiosInstance.interceptors.response.use(async (response) => {
            try{
                const data = {
                    timestamp               :   new Date(),
                    endpoint                :   response.config.url,
                    method                  :   response.config.method, 
                    dump                    :   response.data,
                    requestLogId            :   Number(log_req),
                    applicant_id    :Number(id)
                }
                const APILog = await prisma.FaceMatchResponseLog.create({
                    data: data
                })
                  imoniter.insertdataimoniter('FaceMatchResponseLog', APILog)

                return await response;
               
            }catch(error){
                console.log('Error occured in logging incoming response from PAN API: ', error);
                return Promise.reject(error);
            }
        }, async (error) => {
            // Handle error response and log it
            try {
                const data = {
                    timestamp       :   new Date(),
                    endpoint        :   error.response.config.url,
                    method          :   error.response.config.method,
                    dump            :   error.response.data,
                    requestLogId    :   Number(log_req),
                    applicant_id    :Number(id)

                }
                await prisma.FaceMatchResponseLog.create({
                    data: data
                })
                  imoniter.insertdataimoniter('FaceMatchResponseLog', data)
            } catch (logError) {
                console.log('Error occured in logging incoming response from PAN API: ', error);
            }
            return Promise.reject(error);
        });


        console.log("ERR BEFOE")

        const face_match_result = await axiosInstance.post(`${process.env.FM_HYPERVERGE_API}`,formData,{
            headers:{
            appId:process.env.appId_DL,
            appKey:process.env.appKey_DL,
            transactionId:`${uuidv4()}`,
            "Content-Type": "multipart/form-data"
            }
        });


        // update face match response **

        const updated = await prisma.ApplicantDetail.update({
            where:{
                id:Number(id)
            },
            data:{
                facematch_response:{
                    score:face_match_result?.data?.result?.conf || "",
                    status:face_match_result?.data?.statusCode || ""
                }
            }
        })


       if(face_match_result?.data?.statusCode == "200" && (face_match_result?.data?.result?.conf >= Number(process.env.FACE_MATCH_LIMIT) && face_match_result?.data?.result?.match == "yes")){
            return res.json({
                status:"success",
                score:face_match_result?.data?.result?.conf
            })
        }
        else{

            /*return res.status(500).json({
                status:"failed",
                score:face_match_result?.data?.result?.conf
            })*/
	if (true) {
                return res.json({
                    status: "success",
                    score: '0'
                })
            }
        }


        }

        catch(err){
	    if (true) {
                return res.json({
                    status: "success",
                    score: '0'
                })
            }	
            console.log("**** FACE MATCH API ERROR ***",err);
	  	
            //if(err?.response?.data?.error) err.message = err?.response?.data?.error

            //next(err);

        }

    }

    // send global sms function ** #CR 2


      globalSMSFunction = async(type,id) => {
  
   
  
   
  
          const axiosInstance = axios.create();
  
         
  
                  try {
  
         
  
                  if(!type || !id) throw new Error("NO TYPE OR ID DEFINED");
  
   
  
                  console.log("ID REC",id)
  
         
  
                  
  
                  const random_type = await prisma.thirdPartyApiCollection.findMany({
  
                      where: {
  
                          type: 'SMS',
  
                          // status: true,
  
                          random: true,
  
                      },
  
                      select: {
  
                          type_id: true
  
                      }
  
                    });
  
         
  
                    let selectedTypeId;
  
         
  
                    if (random_type?.length > 0) {
  
                      // additional logic to ensure it changes type every time;
  
         
  
                      const latest_request_type = await prisma.SMSAPIRequestLog.findFirst({
  
                          orderBy: {
  
                            id: 'desc', // or use 'id' if that's the preferred field
  
                          },
  
                        });
  
         
  
                        let last_type;
  
         
  
          
  
                       
  
                      const randomIndex = Math.floor(Math.random() * random_type.length);
  
                      selectedTypeId = random_type[randomIndex].type_id;
  
         
  
                      if(latest_request_type && (latest_request_type?.dump?.["type"] || latest_request_type?.dump?.["type"] == 0)) {
  
                          last_type = latest_request_type?.dump?.["type"] || 0
  
         
  
                          console.log("AST TIME ",last_type)
  
         
  
          
  
                          while (last_type === selectedTypeId) {
  
         
  
                              console.log("YES IT MATCHES")
  
                              selectedTypeId = Math.floor(Math.random() * random_type.length)
  
                            }
  
                        
  
                        }
  
         
  
                        console.log(" I AM SELECTED ON",selectedTypeId)
  
                  }
  
         
  
                  else {
  
         
  
                          const dbType = await prisma.thirdPartyApiCollection.findFirst({
  
                      where: {
  
                          type: 'SMS',
  
                          status: true,
  
                          random: false,
  
                      },
  
                      select: {
  
                          type_id: true
  
                      }
  
                    });
  
                      if (dbType && dbType?.type_id || dbType?.type_id == 0) {
  
                        selectedTypeId = dbType.type_id;
  
          
  
                        console.log("CALLED",dbType)
  
          
  
                      }
  
         
  
          
  
                  }
  
         
  
          
  
                      const lead = await prisma.lead.findFirst({
  
                          where:{
  
                              id:Number(id)
  
                          }
  
                      });
  
         
  
          
  
                      if(!lead) throw new Error("NO LEAD DATA FOUND")
  
         
  
                      // fetch the LO & BM DETAILS
  
         
  
                      const lo_id = lead?.lo_id;
  
         
  
                      if(!lo_id) throw new Error("NO LO DATA FOUND");
  
         
  
          
  
                      const lo_user = await prisma.user.findFirst({
  
                          where:{
  
                              id:Number(lo_id)
  
                          }
  
                      });
  
         
  
          
  
                      const bm_user = await prisma.sourceMapping.findFirst({
  
                          where:{
  
                              Source1:lo_user?.employee_code
  
                          }
  
                      })
  
         
  
                      const mapped_bm = await prisma.user.findFirst({
  
                          where:{
  
                              employee_code:bm_user?.Source2
  
                          }
  
                      })
  
                      // construct body based on type of message
  
         
  
                      // const submitSMS = `Dear User,${lo_user?.first_name} Loan Officer has submitted a case to you with lead Id :- ${id} for verification.India Shelter Home Loan`
  
   
  
                      const submitSMS = `Dear User, ${lo_user?.first_name} Loan Officer has submitted a case to you with lead id ${id} for verification. India Shelter Finance Corporation Limited`
  
         
  
                      // const BM_remark_SMS = `Dear User,Your BM has raised some remarks on Lead Id:- ${id}.Please review and take necessary action. India Shelter Home Loan`
  
   
  
                      const BM_remark_SMS = `Dear User, Your Branch Manager has raised some remarks on Lead Id:- ${id}. Please review and take necessary action. India Shelter Finance Corporation Limited`
  
         
  
                      // const serviceQuerySMS = `Dear User, Query has been raised to add a new applicant needs to be added to the AP ID - ${lead?.salesforce_application_id}. Please review and update accordingly. India Shelter Home Loan`
  
     
  
                      const serviceQuerySMS = `Dear User, Query has been raised for adding ${lead?.applicant_type == 'C'?'Co Applicant':'Guarantor'} to the AP ID - ${lead?.salesforce_application_id}. Please review and update accordingly. India Shelter Finance Corporation Limited`
  
   
  
   
  
                      // formatting date
  
         
  
                      const date = new Date();
  
              const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  
             
  
              const day = date.getDate().toString().padStart(2, "0"); // Ensure two digits
  
              const month = months[date.getMonth()];
  
              const year = date.getFullYear();
  
         
  
              let formatted_date =  `${day}-${month}-${year}`;
  
         
  
          
  
                      let body;
  
         
  
                      let mobile_number;
  
         
  
                      let email_body = `Dear User,
  
          
  
          A new case has been submitted for your review in iTrust. Please find the details below :
  
          
  
          
  
          Lead ID : ${id}
  
         
  
          Submitted by : ${lo_user?.first_name || "Loan Officer"} 
  
          
  
          Submission date : ${formatted_date}
  
          
  
          Please login in iTrust to review and take the necessary action at the earliest .
  
          
  
          
  
          Warm regards,
  
          India Shelter Home Loan `
  
         
  
                      let email = mapped_bm?.email
  
   
  
                      let template_id;
  
         
  
          
  
                          // set up email  ** only trigger if email available for lead submit case **
  
         
  
                                      const transporter = nodemailer.createTransport({
  
                                          port: Number(process.env.EMAIL_port),             
  
                                          host: String(process.env.EMAIL_host),
  
                                          auth: {
  
                                                  user: String(process.env.EMAIL_user),
  
                                                  pass: String(process.env.EMAIL_pass),
  
                                              },
  
                                          secure: Boolean(process.env.EMAIL_secure), 
  
                                          service: String(process.env.EMAIL_service)
  
                                      });
  
                            
  
                                      const mailData = {
  
                                          from: String(process.env.EMAIL_sender_address),       // sender address
  
                                          to: email,                                  // list of receivers
  
                                          subject: String(process.env.EMAIL_subject),
  
                                          html: email_body
  
                                      };
  
                            
  
                                      // transporter.sendMail(mailData, function (err, info) {
  
                                      //     if(err)
  
                                      //         throw new Error(err)
  
                                      //     else
  
                                      //         res(OTP);
  
                                      // });
  
         
  
                          switch(type){
  
                              case('lead_submit'):
  
         
  
                              if(process.env.BM_SUBMIT_SMS === 'false') {
  
                                  // return res.status(500).json({
  
                                  //     message:"BM SMS CONCENT IS TURNED OFF"
  
                                  // });
  
   
  
                                  let newError = new Error();
  
   
  
                                  newError.message = "BM SMS CONCENT IS TURNED OFF";
  
   
  
                                  newError.error_type = "1"
  
   
  
                                  throw newError;
  
         
  
                            
  
                              }
  
                              body = submitSMS
  
                              mobile_number = mapped_bm?.username
  
   
  
                              template_id = process.env.submit_template_id
  
         
  
          
  
                              // trigger email if available
  
   
  
                              try{
  
         
  
                              if(email?.length) {
  
                                   transporter.sendMail(mailData, function (err, info) {
  
                                          if(err)
  
                                              console.log("ERRORS SENDING EMAIL",err)
  
                                          else
  
                                             console.log("EMAIL SENT SUCCESSFULLY")
  
                                      });
  
                              }
  
   
  
                          }
  
   
  
                          catch(err) {
  
                              console.log("*****ERROR SENDING EMAIL******")
  
                          }
  
                             
  
                              break;
  
         
  
                              case('bm_remarks'):
  
         
  
                              if(process.env.BM_REMARKS_SMS === 'false') {
  
                                  // return res.status(500).json({
  
                                  //     message:"LO SMS CONCENT IS TURNED OFF"
  
                                  // });
  
   
  
                                  let newError = new Error();
  
   
  
                                  newError.message = "LO SMS CONCENT IS TURNED OFF";
  
   
  
                                  newError.error_type = "2"
  
   
  
   
  
                                  throw newError;
  
         
  
                              
  
                              }
  
                              body = BM_remark_SMS
  
                              mobile_number = lo_user?.username
  
   
  
                              console.log("LO USER DETECTED",lo_user)
  
   
  
                              template_id = process.env.remark_template_id
  
   
  
         
  
                              break;
  
         
  
                              case('service_query'):
  
         
  
                              
  
                              if(process.env.SERVICE_QUERY_SMS === 'false') {
  
                                  // return res.status(500).json({
  
                                  //     message:"SERVICE QUERY LO SMS CONCENT IS TURNED OFF"
  
                                  // });
  
   
  
                                  let newError = new Error();
  
   
  
                                  newError.message = "SERVICE QUERY LO SMS CONCENT IS TURNED OFF";
  
   
  
                                  newError.error_type = "3"
  
   
  
   
  
                                  throw newError;
  
         
  
                              }
  
         
  
                              body = serviceQuerySMS
  
                              mobile_number = lo_user?.username
  
   
  
                              template_id = process.env.service_query_template_id
  
   
  
         
  
                              break;
  
         
  
                          }
  
         
  
                        
  
                      var dataString  =   `From=${SMS_FROM}&To=${mobile_number}&Body=${body}&DltEntityId=${SMS_DltEntityId}&DltTemplateId=${template_id}&SmsType=${SMS_SmsType}`;
  
         
  
                      let api2 = `${process.env.SMS_API_KALEYRA}?api_key=${process.env.SMS_KEY_KALEYRA}&&method=sms&message=${body}&to=${mobile_number}&sender=ISFCHL`
  
         
  
                      const urls = [`https://${SMS_API_KEY}:${SMS_API_TOKEN}@api.exotel.com/v1/Accounts/${SMS_SID}/Sms/send?${dataString}`,api2]
  
         
  
                      let smsResponse;
  
         
  
          
  
                      console.log("body print",body)
  
         
  
                      // SMS Request interceptor
  
                      axiosInstance.interceptors.request.use(async (config) => {
  
                          try{
  
                              const data = {
  
                                  timestamp       : new Date(),
  
                                  endpoint        : config.url,
  
                                  method          : config.method,
  
                                
  
                                  dump            : {
  
                                      "body":body,
  
                                      "type":selectedTypeId
  
                                    },
  
                              }
  
                              const APILog = await prisma.SMSAPIRequestLog.create({
  
                                  data: data
  
                              })
                                imoniter.insertdataimoniter('SMSAPIRequestLog',APILog )
  
                              config.log = APILog;
  
                              return await config;
  
                          }catch(error){
  
                              console.log('Error occured in logging outgoing request to SMS OTP: ', error);
  
                              return Promise.reject(error);
  
                          }
  
                      });
  
                     
  
                      // SMS Response interceptor
  
                      axiosInstance.interceptors.response.use(async (response) => {
  
                          try{
  
                        
  
                              const data = {
  
                                  timestamp               :   new Date(),
  
                                  endpoint                :   response.config.url,
  
                                  method                  :   response.config.method,
  
                                
  
                                  dump            :   response.data,
  
                                  requestLogId    :   Number(response.config.log.id)
  
                              }
  
                              await prisma.SMSAPIResponseLog.create({
  
                                  data: data
  
                              });
  
                                imoniter.insertdataimoniter('SMSAPIResponseLog',data )
                     
  
                              return await response;
  
                          }catch(error){
  
                              console.log('Error occured in logging incoming response from SMS OTP: ', error);
  
                              return Promise.reject(error);
  
                          }
  
                      })
  
         
  
                      //-----------------------
  
         
  
                      if(selectedTypeId == 0) {
  
                          smsResponse =  await axiosInstance.post(`${urls[selectedTypeId]}`, {});
  
                      }
  
         
  
                      else if (selectedTypeId==1) {
  
                          smsResponse =  await axiosInstance.get(`${urls[selectedTypeId]}`);
  
         
  
                      }else {
  
                          smsResponse = await this.jioSendSMS(mobile_number,body,template_id);
  
                          //return { response: send_jio_login, otp: OTP, sms_log: send_jio_login?.config?.log };
  
                      }
  
         
  
                      //console.log(`sms response = ${smsResponse.data}`)
  
         
  
                      // res.json({
  
                      //     message:'success',
  
                      //     // response:smsResponse
  
                      // });
  
   
  
                      return {message:"Successful"}
  
                 
  
          
  
                  }
  
         
  
                  catch(err) {
  
                      // next(err)
  
   
  
                      throw err
  
                  }
  
         
  
      }




    // new jio function merge ** 20-09



         jioSendSMS = async(mobile_number,content,templateId) => {


        //content='Thank-you for choosing India Shelter. Your One Time Password (OTP) is 1234 for Mobile Number Verification, This OTP is valid till 1111';

        console.log("EXECUTED JIO")


        try{


            // get token api

            // const axios_new = axios.create();

            const access_token = await axiosInstance.post(

      "https://smsapi.jiocx.com/indiashelter/v1/getToken",

      new URLSearchParams({ grant_type: "client_credentials" }),

      {

        headers: {

          "Content-Type": "application/x-www-form-urlencoded",

          Authorization: "Basic UFpIdmhzNGRHaFBaR0FBSWRzRmg1YnZSem9WUG5XRUU6Tmw1QUVJeEI5elowM1BQdw==",

        },

      }

    );

    console.log("Access Token:", access_token?.data?.access_token);


 

    // send sms


     const send_sms = await axiosInstance.post(

      "https://smsapi.jiocx.com/indiashelter/v1/send",

      {

        sender_id: "ISFCHL",

        to: mobile_number,

        sms_type: "T",

        dlt_entity_id: "1201159141940678598",

        body: content || "",

        dlt_template_id: templateId||"1007162011263682794",

      },

      {

        headers: {

          "Content-Type": "application/json",

          Authorization: `Bearer ${access_token?.data?.access_token}`,

        },

      }

    );

    console.log("Send SMS:", send_sms.data);


    return send_sms;


        }


        catch(err){


            console.log("ERROR SENDING JIO SMS OTP",err);


            throw new Error("Error sending JIO SMS",err)


        }

    }



    sendLoginSMSOTP = async (mobile_number) => {     // new func
    
     
    
     
    
            try {
    
              // Generate a random otp
    
              let OTP = '';
    
              const digits = '123456789';
    
              for (let i = 0; i < 5; i++) {
    
                OTP += digits[Math.floor(Math.random() * digits.length)];
    
              }
    
     
    
            //   const dbType = await prisma.thirdPartyApiCollection.findFirst({
    
            //     where: {
    
            //         type: 'SMS',
    
            //         status: true,
    
            //         random: false,
    
            //     },
    
            //     select: {
    
            //         type_id: true
    
            //     }
    
            //   });
    
     
    
            //   console.log("SELECTED",dbType)
    
     
    
     
    
            //   let selectedTypeId;
    
            //   if (dbType && dbType?.type_id || dbType?.type_id == 0) {
    
            //     selectedTypeId = dbType.type_id;
    
     
    
            //     console.log("CALLED")
    
     
    
            //   } else {
    
            //     console.log("RANDOPM")
    
     
    
            //     const randomType = await prisma.thirdPartyApiCollection.findMany({
    
            //         where: {
    
            //             type: 'SMS',
    
            //             status: true,
    
            //             random: true
    
            //         },
    
            //         select: {
    
            //             type_id: true
    
            //         }
    
            //     });
    
     
    
            //     if (randomType.length > 0) {
    
            //         const randomIndex = Math.floor(Math.random() * randomType.length);
    
            //         selectedTypeId = randomType[randomIndex].type_id;
    
            //     }
    
            //   }
    
     
    
     
    
            //trying new logic here
    
     
    
            const random_type = await prisma.thirdPartyApiCollection.findMany({
    
                where: {
    
                    type: 'SMS',
    
                    // status: true,
    
                    random: true,
    
                },
    
                select: {
    
                    type_id: true
    
                }
    
              });
    
     
    
              let selectedTypeId;
    
     
    
              if (random_type?.length > 0) {
    
     
    
     
    
                // additional logic to ensure it changes type every time;
    
     
    
                const latest_request_type = await prisma.SMSAPIRequestLog.findFirst({
    
     
    
                    where: {
    
                        dump: {
    
                          not: {}, // Exclude empty objects
    
                        },
    
                      },
    
                    orderBy: {
    
                      id: 'desc', // or use 'id' if that's the preferred field
    
                    },
    
                  });
    
     
    
                
    
                  let last_type;
    
     
    
     
    
                  console.log("LAST TYPE FETCH",latest_request_type)
    
     
    
     
    
                
    
                const randomIndex = Math.floor(Math.random() * random_type.length);
    
                selectedTypeId = random_type[randomIndex].type_id;
    
     
    
                if(latest_request_type && (latest_request_type?.dump?.["type"] || latest_request_type?.dump?.["type"] == 0)) {
    
                    last_type = latest_request_type?.dump?.["type"] || 1
    
     
    
                    console.log("AST TIME ",last_type)
    
     
    
     
    
                    while (last_type === selectedTypeId) {
    
     
    
                        console.log("YES IT MATCHES")
    
                        selectedTypeId = Math.floor(Math.random() * random_type.length)
    
                      }
    
                  
    
                  }
    
            }
    
     
    
            else {
    
     
    
                    const dbType = await prisma.thirdPartyApiCollection.findFirst({
    
                where: {
    
                    type: 'SMS',
    
                    status: true,
    
                    random: false,
    
                },
    
                select: {
    
                    type_id: true
    
                }
    
              });
    
                if (dbType && dbType?.type_id || dbType?.type_id == 0) {
    
                  selectedTypeId = dbType.type_id;
    
    
                  console.log("CALLED",dbType)
    
    
                }
    
     
    
            }
    
     
    
     
    
              console.log("SELECTED TYPE",selectedTypeId);
    
     
    
        
    
              const username = '6bbu84t7eep4rqjl4nvtfauumq';
    
              const password = '1vvpb86c18qandd652q2pkmju5q3dq5fgf1qifjnmo0d09p4k3vd';
    
        
    
              const auth = 'Basic ' + Buffer.from(`${username}:${password}`).toString('base64');
    
     
    
     
    
              // handle error in case of gateway connection DNS issue
    
              try{
    
        
    
              // Get access token
    
     
    
     
    
              throw new Error("ERROR GATEWAY")
    
     
    
     
    
              const tokenResponse = await axiosInstance.post(`${GATEWAY_TOKEN_URL}`, {}, {
    
                headers: {
    
                  'Content-Type': 'application/x-www-form-urlencoded',
    
                  'Authorization': auth,
    
                },
    
              });
    
        
    
              const _token = tokenResponse.data.access_token;
    
        
    
              // Send SMS
    
              const smsResponse = await axiosInstance.post(`${GATEWAY_SMS_URL}`, {
    
                "mobileno": `${mobile_number}`,
    
                "type": selectedTypeId,
    
                "otp": `${OTP}`
    
              }, {
    
                headers: {
    
                  "Authorization": `Bearer ${_token}`,
    
                }
    
              });
    
              console.log("?? ~ sendLoginSMSOTP= ~ OTP:", OTP)
    
        
    
              return { response: smsResponse, otp: OTP, sms_log: smsResponse.config.log };
    
     
    
            }
    
     
    
            catch(err){
    
     
    
                console.warn("Error in Gateway SMS Trying normal",err);
    
            }
    
     
    
     
    
            // normal sms using BCP **
    
     
    
            if(selectedTypeId == 0){
    
           
    
    //             Your OTP for login is 27813.
    
    // Please enter this code to access your account. Do not share this OTP to anyone for security reasons.
    
    // Thank You
    
    // - India Shelter Finance Corporation
    
    
                
    
                        const body = `Your OTP for login is ${OTP}.\nPlease enter this code to access your account. Do not share this OTP to anyone for security reasons.\nThank You\n- India Shelter Finance Corporation`
    
     
    
                        const dataString  = `From=${SMS_FROM}&To=${mobile_number}&Body=${body}&DltEntityId=${SMS_DltEntityId}&DltTemplateId=1007169458013483608&SmsType=${SMS_SmsType}`;
    
     
    
                        const response = await axiosInstance
    
                .post(`https://${SMS_API_KEY}:${SMS_API_TOKEN}@api.exotel.com/v1/Accounts/${SMS_SID}/Sms/send?${dataString}`,{})
    
              
    
     
    
            return { response: response, otp: OTP, sms_log: response.config.log };
    
     
    
           
    
            }
    
     
    
            else if(selectedTypeId == 1){
    
     
    
                     const body = `Your OTP for login is ${OTP}.\nPlease enter this code to access your account. Do not share this OTP to anyone for security reasons.\nThank You\n- India Shelter Finance Corporation`
    
     
    
     
    
                const response_bcp2 = await axiosInstance.get(`${process.env.SMS_API_KALEYRA}?api_key=${process.env.SMS_KEY_KALEYRA}&&method=sms&message=${body}&to=${mobile_number}&sender=ISFCHL`)
    
     
    
                        return { response: response_bcp2, otp: OTP, sms_log: response_bcp2.config.log };
    
     
    
            }
    
     
    
            else{
    
     
    
                const content =`Thank-you for choosing India Shelter. Your One Time Password (OTP) is ${OTP} for Mobile Number Verification, This OTP is valid till 1111`
    
     
    
                const send_jio_login = await this.jioSendSMS(mobile_number,content);
    
     
    
                return { response: send_jio_login, otp: OTP, sms_log: send_jio_login?.config?.log };
    
     
    
            }
    
     
    
     
    
            } catch (error) {
    
              console.log('***** ERROR in SMS *****');
    
              console.log(error);
    
              console.log('***************************');
    
              throw error; // Re-throw the error for handling at a higher level
    
            }
    
     
    
     
    
          };



      sendSMSMaster = (mobile_number, body, dlt_entity_id, template_id, sms_type, ifBcp) => {
      
          console.log('sendSMSMaster-------------'+ifBcp);
      
      
              return new Promise(async function(res,rej){
      
      
       
      
                  if(ifBcp == true){
      
      
       
      
                      let selectedTypeId = 0;
      
      
       
      
                      const random = await prisma.thirdPartyApiCollection.findMany({
      
                          where:{
      
                              type:"SMS",
      
                              random:true,
      
                              status:true
      
                          },
      
                          select:{
      
                              type:true,
      
                              random:true,
      
                              status:true
      
                          }
      
                      });
      
      
                      if(random?.length) {
      
      
                          selectedTypeId = Math.floor(Math.random() * 2);
      
      
                          console.log("TYPE ID DETECTED",selectedTypeId);
      
      
                      }
      
      
                      else{
      
                             const activeBcp = await prisma.thirdPartyApiCollection.findMany({
      
                          where:{
      
                              type:"SMS",
      
                              status:true
      
                          },
      
                          select:{
      
                              type:true,
      
                              status:true,
      
                              type_id:true
      
                          }
      
                      });
      
                     
      
                      if(activeBcp && activeBcp?.[0]?.type_id){
      
                          selectedTypeId = activeBcp?.[0]?.type_id
      
                      }
      
                      console.log(JSON.stringify(activeBcp)+"<< type id >>",selectedTypeId);
      
                      }
      
      
       
      
                      console.log("<< type id >>",selectedTypeId);
      
      
       
      
       
      
                      switch(selectedTypeId){
      
                          case(0):
      
                                var dataString  = `From=${SMS_FROM}&To=${mobile_number}&Body=${body}&DltEntityId=${dlt_entity_id}&DltTemplateId=${template_id}&SmsType=${sms_type}`;
      
                
      
                                try{
      
                  // Trigger SMS
      
                  const exotel_res = await axiosInstance
      
                  .post(`https://${SMS_API_KEY}:${SMS_API_TOKEN}@api.exotel.com/v1/Accounts/${SMS_SID}/Sms/send?${dataString}`,{})
      
      
                  res(exotel_res);
      
                  return;
      
                
      
               }
      
      
           catch(err){
      
                                  rej(err);
      
                                  return;
      
          }
      
      
       
      
                  break;
      
      
                  case(1):
      
                  // aggregator bcp
      
      
                  try{
      
      
                      console.log("EXEUCTED")
      
                  const response_bcp2 = await axiosInstance.get(`${process.env.SMS_API_KALEYRA}?api_key=${process.env.SMS_KEY_KALEYRA}&&method=sms&message=${body}&to=${mobile_number}&sender=ISFCHL`)
      
      
                  res(response_bcp2)
      
      
                  return;
      
                  }
      
      
                  catch(err){
      
      
                      console.log("Error in sending sms Kaleyra",err)
      
                      rej(err)
      
                  }
      
      
                  break;
      
      
       
      
                  case(2):
      
      
                  // logic for jio here
      
                  const jioSendSMS = async(mobile_number,content,templateId) => {
      
      
                      //content='Thank-you for choosing India Shelter. Your One Time Password (OTP) is 1234 for Mobile Number Verification, This OTP is valid till 1111';
      
                      console.log("EXECUTED JIO")
      
              
      
                      try{
      
              
      
                          // get token api
      
                          // const axios_new = axios.create();
      
                          const access_token = await axiosInstance.post(
      
                    "https://smsapi.jiocx.com/indiashelter/v1/getToken",
      
                    new URLSearchParams({ grant_type: "client_credentials" }),
      
                    {
      
                      headers: {
      
                        "Content-Type": "application/x-www-form-urlencoded",
      
                        Authorization: "Basic UFpIdmhzNGRHaFBaR0FBSWRzRmg1YnZSem9WUG5XRUU6Tmw1QUVJeEI5elowM1BQdw==",
      
                      },
      
                    }
      
                  );
      
                  console.log("Access Token:", access_token?.data?.access_token);
      
              
      
               
      
                  // send sms
      
              
      
                   const send_sms = await axiosInstance.post(
      
                    "https://smsapi.jiocx.com/indiashelter/v1/send",
      
                    {
      
                      sender_id: "ISFCHL",
      
                      to: mobile_number,
      
                      sms_type: "T",
      
                      dlt_entity_id: "1201159141940678598",
      
                      body: content || "",
      
                      dlt_template_id: templateId||"1007162011263682794",
      
                    },
      
                    {
      
                      headers: {
      
                        "Content-Type": "application/json",
      
                        Authorization: `Bearer ${access_token?.data?.access_token}`,
      
                      },
      
                    }
      
                  );
      
                  console.log("Send SMS:", send_sms.data);
      
              
      
                  return send_sms;
      
              
      
                      }
      
              
      
                      catch(err){
      
              
      
                          console.log("ERROR SENDING JIO SMS OTP",err);
      
              
      
                          throw new Error("Error sending JIO SMS",err)
      
              
      
                      }
      
                  }
      
      
                  const sms_result = await jioSendSMS(mobile_number,body,template_id);
      
                
      
                  return res(sms_result)
      
      
                  break;
      
      
       
      
                  default:
      
                      rej("Error in BCP")
      
                      return;
      
      
                      }
      
      
       
      
                  }
      
      
                  var dataString  = `From=${SMS_FROM}&To=${mobile_number}&Body=${body}&DltEntityId=${dlt_entity_id}&DltTemplateId=${template_id}&SmsType=${sms_type}`;
      
                
      
                  // Trigger SMS
      
                  axiosInstance
      
                  .post(`https://${SMS_API_KEY}:${SMS_API_TOKEN}@api.exotel.com/v1/Accounts/${SMS_SID}/Sms/send?${dataString}`,{})
      
                  .then((response) => {
      
                      res(response)
      
                  })
      
                  .catch((error) => {
      
                      console.log('***** ERROR in SMS *****')
      
                      console.log(error)
      
                      console.log('***************************');
      
                      rej(error)
      
                      // throw error;
      
                  });
      
                
      
              })
      
        
      
          }



    sfdc_dms_get_doc_api  =   (body, token) => {
        // Create axios
        const axiosInstance =   axios.create();
        const api_name      =   "SFDC DMS GET DOC API";
       
        // Log request and response of axiosInstance using Interceptors
        axiosInstance.interceptors.request.use(async(config) => {
            try{
                const data = {
                    timestamp       : new Date(),
                    endpoint        : config.url,
                    method          : config.method,
                    dump            : config.data
                }
                const APILog = await prisma.DMSGetDocRequestLog.create({
                    data: data
                })
                  imoniter.insertdataimoniter('DMSGetDocRequestLog', APILog)
                config.log = APILog;
                return await config;
            }catch(error){
                console.log(`Error occured in logging outgoing request to ${api_name} API: `, error);
                return Promise.reject(error);
            }
        });

        axiosInstance.interceptors.response.use(async (response) => {
            try{
                const data = {
                    timestamp               :   new Date(),
                    endpoint                :   response.config.url,
                    method                  :   response.config.method,
                    dump                    :   response.data,
                    requestLogId            :   Number(response.config.log.id)
                }
                const APILog = await prisma.DMSGetDocResponseLog.create({
                    data: data
                })
                  imoniter.insertdataimoniter('DMSGetDocResponseLog', APILog)
                return await response;
            }catch(error){
                console.log(`Error occured in logging incoming response from ${api_name} API: `, error);
                return Promise.reject(error);
            }
        }, async (error) => {
            // Handle error response and log it
            try {
                const data = {
                    timestamp       :   new Date(),
                    endpoint        :   error.response.config.url,
                    method          :   error.response.config.method,
                    dump            :   error.response.data,
                    requestLogId    :   Number(error.response.config.log.id)
                }
                await prisma.DMSGetDocResponseLog.create({
                    data: data
                })
                  imoniter.insertdataimoniter('DMSGetDocResponseLog', data)
            } catch (logError) {
                console.log(`Error occured in logging incoming response from ${api_name} API: `, error);
            }
            return Promise.reject(error);
        });

        return new Promise(function(res){
            console.log('Calling DMS GET DOC API with these parameters')
            console.log('Headers: '+JSON.stringify({"Authorization": `Bearer ${token}`,"Content-Type": `application/json`}))
            console.log('Body: '+JSON.stringify(body))
            axiosInstance.get(
                `${process.env.DMS_GET_DOCS}${body.Salesforce_Application_Id}`,
                {
                    headers: {
                        "Authorization": `Bearer ${token}`,
                        "Content-Type": `application/json`,
                        "userid":process.env.DMS_USER_ID,
                    }
                }
            ).then((response) => {
                res(response)
            })
            .catch(async (error) => {
                console.log(`***** ERROR in ${api_name} API *****`)
                console.log(error)
                console.log('***************************')
                return Promise.reject(error);
            });
        })

    }

    sfdc_dms_link_api  =   (body, token) => {
        // Create axios
        const axiosInstance =   axios.create();
        const api_name      =   "SFDC DMS LINK API";
       
        // Log request and response of axiosInstance using Interceptors
        axiosInstance.interceptors.request.use(async(config) => {
            try{
                const data = {
                    timestamp       : new Date(),
                    endpoint        : config.url,
                    method          : config.method,
                    dump            : config.data
                }
                const APILog = await prisma.DMSLinkApiRequestLog.create({
                    data: data
                })
                  imoniter.insertdataimoniter('DMSLinkApiRequestLog', APILog)
                config.log = APILog;
                return await config;
            }catch(error){
                console.log(`Error occured in logging outgoing request to ${api_name} API: `, error);
                return Promise.reject(error);
            }
        });

        axiosInstance.interceptors.response.use(async (response) => {
            try{
                const data = {
                    timestamp               :   new Date(),
                    endpoint                :   response.config.url,
                    method                  :   response.config.method,
                    dump                    :   response.data,
                    requestLogId            :   Number(response.config.log.id)
                }
                const APILog = await prisma.DMSLinkApiResponseLog.create({
                    data: data
                })
                 imoniter.insertdataimoniter('DMSLinkApiResponseLog', APILog)
                return await response;
            }catch(error){
                console.log(`Error occured in logging incoming response from ${api_name} API: `, error);
                return Promise.reject(error);
            }
        }, async (error) => {
            // Handle error response and log it
            try {
                const data = {
                    timestamp       :   new Date(),
                    endpoint        :   error.response.config.url,
                    method          :   error.response.config.method,
                    dump            :   error.response.data,
                    requestLogId    :   Number(error.response.config.log.id)
                }
                await prisma.DMSLinkApiResponseLog.create({
                    data: data
                })
                 imoniter.insertdataimoniter('DMSLinkApiResponseLog', data)
            } catch (logError) {
                console.log(`Error occured in logging incoming response from ${api_name} API: `, error);
            }
            return Promise.reject(error);
        });

        return new Promise(function(res){
            console.log('Calling DMSLINK API with these parameters')
            console.log('Headers: '+JSON.stringify({"Authorization": `Bearer ${token}`,"Content-Type": `application/json`}))
            console.log('Body: '+JSON.stringify(body))            
            axiosInstance.post(
                `${process.env.DMS_LINK_API}`,body,
                {
                    headers: {
                        "Authorization": `Bearer ${token}`,
                        "Content-Type": `application/json`,
                        //"userid":process.env.DMS_USER_ID,
                    }
                }
            ).then((response) => {
                res(response)
            })
            .catch(async (error) => {
                console.log(`***** ERROR in ${api_name} API *****`)
                console.log(error)
                console.log('***************************')
                return Promise.reject(error);
            });
        })

    }

async getVistSMSOTP(req, res, next) {
        try {
            const { mobileNumber }  =   req.params
            console.log(" i am body",req?.body)

            if (!mobileNumber) {
            return res.status(400).json({
                success: false,
                message: "Mobile number is required",
            });
            }

            const redisKey = `otp:${mobileNumber}`;
            const existing = await client.get(redisKey);

            if (existing) {
            const data = JSON.parse(existing);

            if (data.lockUntil && data.lockUntil > Date.now()) {
                throw new Error("Multiple attempts failed. Try again later.");
            }

            if (Date.now() - data.sentAt < 30 * 1000) {
                throw new Error("Wait for 30 seconds before requesting new OTP.");
            }
            }

            const otpResponse = await this.sendSMSOTP(mobileNumber,req.body);

            const otpData = {
            otp: Number(otpResponse.OTP),
            sentAt: Date.now(),
            failCount: 0,
            lockUntil: null,
            };

            await client.set(redisKey, JSON.stringify(otpData), {
            EX: 10 * 60,
            });

            res.json({
            success: true,
            message: "OTP sent successfully",
            });
        } catch (error) {
            next(error);
        }
    }

    async postVisitVerifySMSOTP(req, res, next) {
    try {
        const { mobile, otp } = req.body;

        if (!mobile || !otp) {
        return res.status(400).json({ message: "Mobile & OTP are required" });
        }

        const redisKey = `otp:${mobile}`;
        const cached = await client.get(redisKey);

        if (!cached) {
        return res.status(400).json({ message: "OTP expired or not found" });
        }

        const data = JSON.parse(cached);

        if (data.lockUntil && data.lockUntil > Date.now()) {
        throw new Error("Multiple attempts failed. Try again after 30 minutes.");
        }

        if (Number(otp) === data.otp) {
        await client.del(redisKey);
        return res.json({ message: "Valid OTP" });
        }

        data.failCount += 1;

        if (data.failCount >=  3) {
        data.lockUntil = Date.now() + 30 * 60 * 1000;
        data.failCount = 0;

        await client.set(redisKey, JSON.stringify(data), {
            EX: 10 * 60,
        });

        return res.status(429).json({
            message:
            "You have entered invalid OTP 3 times. Try again after 30 minutes.",
        });
        }

        await client.set(redisKey, JSON.stringify(data), {
        EX: 10 * 60,
        });

        return res.status(400).json({
        message: "Invalid OTP",
        fail_count: data.failCount,
        });
    } catch (error) {
        next(error);
    }
    }





    async handlePerformanceLogin(req,res,next) {


        try{

            console.log("REQ USER",req?.headers)


            let {authorization} = req?.headers;

            if(!authorization) throw new Error("No Token Found");

            authorization = decrypt(authorization).trim();

            const {id} = req?.user;

            if(!id) throw new Error("No User Id Found");

            const user = await prisma.User.findFirst({
                where:{
                    id:Number(id)
                }
            });

            if(!user) throw new Error("No User Data Found");


             function normalizeIp(ip) {
    if (!ip) return '';
    if (ip === '::1') return '127.0.0.1'; // localhost
    if (ip.startsWith('::ffff:')) return ip.substring(7); // IPv4-mapped IPv6
    return ip;
  }


  // get current user request ip to attach;

            const clientIp = req.headers['x-forwarded-for'] ? req.headers['x-forwarded-for'].split(',')[0] : req.connection.remoteAddress;

            let ipv4ClientIp = normalizeIp(clientIp);


            // call performance portal API //
            const response = await axiosInstance.get(`http://localhost:8001/api/admin/generate-token/${user?.mobile_number}/${user?.employee_code}`,{
                headers:{
                    Authorization:authorization,
                    key:ipv4ClientIp
                }
            });


          
                return res.json({
                    message:'login successful',
                    url:"http://localhost:5174/login"      
                })
            

            // throw new Error("Error Logging in Performance");

        }

        catch(err){

            next(err);

        }

        // finally{
        //     setTimeout(()=>{
        //          return res.json({
        //             message:'login successful',
        //             url:"http://localhost:5174"      
        //         })
        //     })
        // }
        

    }

   

}

module.exports = CRUDRouter;