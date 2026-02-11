const express       = require('express')
const router        = express.Router()
const CryptoJS      = require('crypto-js');
const axios         = require('axios');
const queryString   = require('querystring');  // Node.js built-in module
const xml2js        = require('xml2js');
const crypto        = require('crypto');
const { promisify } = require('util');

const fs = require('fs');
const path = require('path');
const { encrypt, decrypt,eKycApplicantdata } = require('./crypto_ext'); //EKYC Data Encryption
// CRUD Router
const CRUDRouter = require('./CRUDRouter')


// Prisma
// const { PrismaClient } = require('@prisma/client');
const { Decimal } = require('@prisma/client/runtime/library');
// const prisma = new PrismaClient()

const {prisma,PrismaClient} = require('../prisma/prisma');
// Model Setup
const model = prisma.LTCharges

const imoniter = require('../service/imoniter')

// Consts for SMS Credentials
const SMS_API_KEY           =   process.env.SMS_API_KEY;
const SMS_API_TOKEN         =   process.env.SMS_API_TOKEN;
const SMS_SID               =   process.env.SMS_SID;
const SMS_FROM              =   process.env.SMS_FROM;
const SMS_DltEntityId       =   process.env.SMS_DltEntityId;
const SMS_DltTemplateId     =   1007169466871015729;
const SMS_SmsType           =   process.env.SMS_SmsType;
const parseString = promisify(xml2js.parseString);

class MainRouter extends CRUDRouter {
    constructor(model) {
        super(model);
    }

    setupRoutes() {
        super.setupRoutes();

        // Additional Routes
        this.router.get('/by-lead/:lead_id', this.getByLead.bind(this));
        this.router.get('/check-lead-payment/:lead_id', this.getPaidLT.bind(this));
       
        // L&T Charges AirPay
        this.router.post('/invoice-create/:lead_id', this.create_invoice.bind(this));
        this.router.post('/payment-verify/:lead_id', this.verify_payment.bind(this));
        this.router.post('/payment-qr/:lead_id', this.payment_qr.bind(this));
        this.router.post('/payment-qr-ease-buzz/:lead_id', this.easebuzz_qr.bind(this));
    }

    async verify_payment(req, res, next) {

        console.log("ERROR RPOUTE")

        try {
            console.log('req --- start---')
            console.log(req.params);
            const { lead_id } = req.params;

            const{gateway} = req.body;
   
            let object = await this.model.findMany({
                where: {
                    lead_id: Number(lead_id),
                    invoice_number: {
                        not: null
                    }
                },
                orderBy: {
                    updated_at: 'desc'
                }
            });

            console.log("HERE")

   
            if (!object || object.length === 0) throw Error('No L&T data found');

            //filter according to selected payment gateway

            let easebuzz_invoices = object.filter((obj)=> {
                   
                if(obj?.invoice_number[0] == 'o' && obj?.invoice_number[1] == 'r' && obj?.invoice_number[2] == 'd') {
                    return obj
                }
            })


            let airpay_invoices = object.filter((obj)=> {
                if(obj?.invoice_number[0] == 'I' && obj?.invoice_number[1] == 'N' && obj?.invoice_number[2] == 'V') {
                    return obj
                }
            })

            console.log("AIRPAY INVOICES LIST",airpay_invoices)


            let easebuzz_pay_by_link_invoices = object.filter((obj)=> {
                if(obj?.invoice_number[0] == 'o' && obj?.invoice_number[1] == 'r' && obj?.invoice_number[2] == 'd') {
                    if(obj?.payment_link) {
                        return obj;
                    }
                }
            })


            let result1 = await Promise.all(easebuzz_invoices.map((transaction, index) => this.processTransaction_easebuzz(transaction, easebuzz_invoices, index, this.model, this.sendPaymentConfirmation)))

            let result2 = await Promise.all(airpay_invoices.map((transaction, index) => this.processTransaction(transaction, airpay_invoices, index, this.model, this.sendPaymentConfirmation)))

            let result3;

            if(easebuzz_pay_by_link_invoices?.length) {
                result3 = await Promise.all(easebuzz_pay_by_link_invoices.map((transaction, index) => this.process_transaction_pay_by_link_easebuzz(transaction, easebuzz_pay_by_link_invoices, index, this.model, this.sendPaymentConfirmation)))
            }

            console.log("RESULT1",result1)
   
            // const results = await Promise.all(object.map((transaction, index) => gateway == 'easebuzz'?this.processTransaction_easebuzz(transaction, object, index, this.model, this.sendPaymentConfirmation):this.processTransaction(transaction, object, index, this.model, this.sendPaymentConfirmation)));
   
            let completedTransaction = result1?.find(result => result.completed) || result2?.find(result => result.completed) || result3?.find(result => result.completed)

            let lastTransactionResponse = result1[result1.length - 1] || result2[result2.length - 1]
   

            // res.status(200).json({object: savedData, airpay_response: response.data, airpay_response_json: airpay_response_json});
            if (completedTransaction) {
                res.status(200).json({ object: completedTransaction.data, airpay_response: completedTransaction.data, airpay_response_json: completedTransaction.airpay_response_json});
            } else if (lastTransactionResponse) {
                res.status(200).json({ object: lastTransactionResponse.data, airpay_response: lastTransactionResponse.data, airpay_response_json: lastTransactionResponse.airpay_response_json});
            } else {
                res.status(500).json({ error: 'No transactions were processed successfully' });
            }
   
        } catch (error) {
            next(error);
        }
    }
   

    async processTransaction(transaction, object, index, model, sendPaymentConfirmation) {

        try {
            const merchantId = process.env.AIRPAY_MERCHANT_ID;
            const merchantTxnId = transaction.invoice_number;
            const jsonObject = JSON.parse(transaction.qr_code);
            //const airpayTxnId =jsonObject.RID
            const checksum = await this.generateChecksum(merchantId, merchantTxnId);
            //console.log('merchantId'+merchantId+' merchantTxnId '+merchantTxnId+' airpayTxnId');
            console.log('checksum'+checksum);

   
            const axiosInstance = axios.create();
            axiosInstance.interceptors.request.use(async (config) => {
                try {
                    const data = {
                        timestamp: new Date(),
                        endpoint: config.url,
                        method: config.method,
                        dump: config.data,
                    };
   
                    const APILog = await prisma.AirpayVerificationRequestLog.create({
                        data: data
                    });
                          imoniter.insertdataimoniter('AirpayVerificationRequestLog', APILog)
                    config.log = APILog;
                    return config;
                } catch (error) {
                    console.log('Error occurred in logging outgoing request to Airpay Verification API: ', error);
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
                        requestLogId: Number(response.config.log.id)
                    };
                    await prisma.AirpayVerificationResponseLog.create({
                        data: data
                    });
                      imoniter.insertdataimoniter('AirpayVerificationResponseLog', data)
   
                    return response;
                } catch (error) {
                    console.log('Error occurred in logging incoming response from Airpay Verification API: ', error);
                    return Promise.reject(error);
                }
            });
   
            const response = await axiosInstance.post(process.env.AIRPAY_verify, {
                merchant_id: merchantId,
                merchant_txn_id: merchantTxnId,
                //processor_id:airpayTxnId,
                private_key: process.env.AIRPAY_PRIVATE_KEY,
                checksum: checksum
            }, {
                headers: {
                    'Content-Type': 'multipart/form-data'
                }
            });
   
            const responseXML = response.data;
            const result = await parseString(responseXML);
            const transactionData = result.RESPONSE.TRANSACTION[0];
   
            const airpay_response_json = {
                        airpay_verify_transaction_status          :   transactionData.TRANSACTIONSTATUS? String(transactionData.TRANSACTIONSTATUS[0]):null,
                        airpay_verify_message                     :   transactionData.MESSAGE?String(transactionData.MESSAGE[0]):null,
                        airpay_verify_ap_transaction_id           :   transactionData.APTRANSACTIONID?String(transactionData.APTRANSACTIONID[0]):null,
                        airpay_verify_amount                      :   transactionData.AMOUNT?String(transactionData.AMOUNT[0]):null,
                        airpay_verify_ap_secure_hash              :  transactionData.AP_SECUREHASH? String(transactionData.AP_SECUREHASH[0]):null,
                        airpay_verify_custom_var                  :   transactionData.CUSTOMVAR?String(transactionData.CUSTOMVAR[0]):null,
                        airpay_verify_card_country                :  transactionData.CARDCOUNTRY? String(transactionData.CARDCOUNTRY[0]):null,
                        airpay_verify_chmod                       :   transactionData.CHMOD?String(transactionData.CHMOD[0]):null,
                        airpay_verify_conversion_rate             :   transactionData.CONVERSIONRATE?String(transactionData.CONVERSIONRATE[0]):null,
                        airpay_verify_bank_name                   :  transactionData.BANKNAME? String(transactionData.BANKNAME[0]):null,
                        airpay_verify_card_issuer                 :   transactionData.CARDISSUER?String(transactionData.CARDISSUER[0]):null,
                        airpay_verify_card_type                   :  transactionData.CARDTYPE? String(transactionData.CARDTYPE[0]):null,
                        airpay_verify_customer_name               :  transactionData.CUSTOMER? String(transactionData.CUSTOMER[0]):null,
                        airpay_verify_customer_email              :  transactionData.CUSTOMEREMAIL? String(transactionData.CUSTOMEREMAIL[0]):null,
                        airpay_verify_customer_phone              :  transactionData.CUSTOMERPHONE? String(transactionData.CUSTOMERPHONE[0]):null,
                        airpay_verify_currency_code               :  transactionData.CURRENCYCODE? String(transactionData.CURRENCYCODE[0]):null,
                        airpay_verify_risk                        :  transactionData.RISK? String(transactionData.RISK[0]):null,
                        airpay_verify_transaction_type            :   transactionData.TRANSACTIONTYPE?String(transactionData.TRANSACTIONTYPE[0]):null,
                        airpay_verify_transaction_time            :   transactionData.TRANSACTIONTIME?String(transactionData.TRANSACTIONTIME[0]):null,
                        airpay_verify_transaction_payment_status  :   transactionData.TRANSACTIONPAYMENTSTATUS?String(transactionData.TRANSACTIONPAYMENTSTATUS[0]):null,
                        airpay_verify_merchant_name               :  transactionData.MERCHANT_NAME? String(transactionData.MERCHANT_NAME[0]):null,
                        airpay_verify_wallet_balance              :  transactionData.WALLETBALANCE? String(transactionData.WALLETBALANCE[0]):null,
                        airpay_verify_surcharge                   :  transactionData.SURCHARGE? String(transactionData.SURCHARGE[0]):null,
                        airpay_verify_settlement_date             :  transactionData.SETTLEMENT_DATE? String(transactionData.SETTLEMENT_DATE[0]):null,
                        airpay_verify_billed_amount               :  transactionData.BILLEDAMOUNT? String(transactionData.BILLEDAMOUNT[0]):null,
                        airpay_verify_customer_vpa                :  transactionData.CUSTOMERVPA? String(transactionData.CUSTOMERVPA[0]):null,
                        airpay_verify_transaction_reason          :  transactionData.TRANSACTIONREASON? String(transactionData.TRANSACTIONREASON[0]):null,
                        airpay_verify_rrn                         :   transactionData.RRN?String(transactionData.RRN[0]):null,
                        status: transactionData.TRANSACTIONSTATUS?transactionData.TRANSACTIONSTATUS[0]=='200'? 'Completed' : 'Failed':'Failed',
                        method: 'Online'
            }
   
            console.log("AIRPAY RES",airpay_response_json.status)

            const savedData = await model.update({
                where: {
                    id: object[index].id
                },
                data: airpay_response_json
            });
   
            if (transactionData.TRANSACTIONSTATUS[0] == '200' && object[index].mobile_number) {
                await sendPaymentConfirmation(object[index].mobile_number, object[index].lead_id, String(transactionData.APTRANSACTIONID[0]));
            }
   
            return {
                completed: transactionData.TRANSACTIONSTATUS[0] == '200',
                data: savedData,
                airpay_response: response.data,
                airpay_response_json: airpay_response_json
            };
        } catch (error) {
            console.log('Error processing transaction:', error);
            throw error;
        }
    }


   
    async processTransaction_easebuzz(transaction, object, index, model, sendPaymentConfirmation) {

        try {

            console.log("CALKLKED EASEBIZZ")
            const order_id = transaction?.invoice_number;
            const WIRE_API_KEY = process.env.WIRE_API_KEY;//"AKIAYG5WVKTVUTWPKVLD";
            const salt = process.env.EASEBUZZ_SALT//"B324E7950C"
            const key = process.env.EASEBUZZ_KEY//"7AB6A77B03"

            const hashSequence = `${key}|${order_id}|${salt}`;

            const hash = crypto.createHash('sha512').update(hashSequence).digest('hex');
            const authorization_string = hash;
           
            const axiosInstance = axios.create();
            axiosInstance.interceptors.request.use(async (config) => {
                try {
                    const data = {
                        timestamp: new Date(),
                        endpoint: config.url,
                        method: config.method,
                        dump: config.data,
                       
                    };
   
                    const APILog = await prisma.AirpayVerificationRequestLog.create({
                        data: data
                    });
                      imoniter.insertdataimoniter('AirpayVerificationRequestLog', APILog)
                    config.log = APILog;
                    return config;
                } catch (error) {
                    console.log('Error occurred in logging outgoing request to Airpay Verification API: ', error);
                    return Promise.reject(error);
                }
            });

            let log_id;
   
            axiosInstance.interceptors.response.use(async (response) => {
                try {
                    const data = {
                        timestamp: new Date(),
                        endpoint: response.config.url,
                        method: response.config.method,
                        dump: response.data,
                        requestLogId: Number(response.config.log.id)
                    };
                    let log_created = await prisma.AirpayVerificationResponseLog.create({
                        data: data
                    });
                      imoniter.insertdataimoniter('AirpayVerificationResponseLog', log_created)

                    log_id = log_created?.id
   
                    return response;
                } catch (error) {
                    console.log('Error occurred in logging incoming response from Airpay Verification API: ', error);
                    return Promise.reject(error);
                }
            });
   
            const response = await axiosInstance.get(`https://wire.easebuzz.in/api/v1/insta-collect/order/${order_id}/?key=7AB6A77B03`, {
                headers: {
                    'Authorization':authorization_string,
                    'WIRE-API-KEY':WIRE_API_KEY
                }
            });


            console.log("HEY RESPONSE",response.data.data)

            const payment_verified = response.data.data;

   
            //start here**
            // const responseXML = response.data;
            // const result = await parseString(responseXML);
            // const transactionData = result.RESPONSE.TRANSACTION[0];

            console.log("PAYMENT-VERIFIED-ISSUE",payment_verified?.transaction_order?.transactions?.filter((trans)=>['unsettled','received'].includes(trans?.status)))


            //payment_verified?.transaction_order?.transactions?.filter((trans)=>['unsettled ','received'].includes(trans?.status))?.[0]?
   
            const airpay_response_json = {
                airpay_verify_transaction_status          :   payment_verified?.transaction_order?.status == 'completed'?'200':'400',
                        airpay_verify_ap_transaction_id           :   payment_verified?.transaction_order?.transactions?.filter((trans)=>['unsettled','received'].includes(trans?.status))?.[0]?.id || null,
                        airpay_verify_amount                      :   payment_verified?.transaction_order?.amount?.toString(),
                        airpay_verify_ap_secure_hash              :   payment_verified?.transaction_order?.transactions?.filter((trans)=>['unsettled','received'].includes(trans?.status))?.[0]?.unique_transaction_reference || null,
                        airpay_verify_customer_email              :  payment_verified?.transaction_order?.customer_email,
                        airpay_verify_customer_phone              :  payment_verified?.transaction_order?.customer_phone,
                        airpay_verify_transaction_time            :   payment_verified?.transaction_order?.transactions?.filter((trans)=>['unsettled','received'].includes(trans?.status))?.[0]?.transaction_date || null,
                        airpay_verify_transaction_payment_status  :   payment_verified?.transaction_order?.transactions?.filter((trans)=>['unsettled','received'].includes(trans?.status))?.[0]?.status || null,
                        // status: payment_verified?.transaction_order?.status == 'completed'? 'Completed' : 'Failed',
                        // method: 'Online'
                         status: payment_verified?.transaction_order?.status == 'completed' && payment_verified?.transaction_order?.transactions?.filter((trans)=>['unsettled','received'].includes(trans?.status))?.[0]?.id? 'Completed' : 'Failed',
                        method: 'Online'
            }
   
            console.log("AIRPAY RES",airpay_response_json.status)

            const savedData = await model.update({
                where: {
                    id: object[index].id
                },
                data: airpay_response_json
            });


            // refetch the object and check for transaction date ** issue fix null


            if(airpay_response_json?.airpay_verify_transaction_status == '200') {

                try{
                const refetch = await prisma.lTCharges.findUnique({
                    where:{
                        id: object[index].id }
                })

                if(!refetch) throw new Error("NOT FOUND");

                if(!refetch?.airpay_verify_transaction_time || refetch?.airpay_verify_transaction_time == null) {

                    if(log_id) {
                        let logged_data =  await prisma.AirpayVerificationResponseLog.findFirst({
                            where:{
                                id:Number(log_id)
                            }
                        })

                        if(!logged_data) throw new Error("DATA LOG NOT FOUND");

                        let transaction_date_from_log = logged_data?.dump?.transaction_order?.transactions?.[0]?.
                        transaction_date

                        if(!transaction_date_from_log) throw new Error("No date found in log");

                        await model.update({
                            where: {
                                id: object[index].id
                            },
                            data: {
                                airpay_verify_transaction_time:transaction_date_from_log
                            }
                        });
                    }
                }
               
            }

            catch(err) {
                console.log("ERROR REFETCHING",err)
            }
            }

   
            if ((payment_verified?.transaction_order?.status == 'completed' && payment_verified?.transaction_order?.transactions?.filter((trans)=>['unsettled','received'].includes(trans?.status))?.[0]?.id) && object[index].mobile_number) {
                await sendPaymentConfirmation(object[index].mobile_number, object[index].lead_id, String(payment_verified?.transactions?.[0]));
            }


   
            return {
                completed: (payment_verified?.transaction_order?.status == 'completed' && payment_verified?.transaction_order?.transactions?.filter((trans)=>['unsettled','received'].includes(trans?.status))?.[0]?.id)? true : false,//transactionData.TRANSACTIONSTATUS[0] == '200',
                data: savedData,
                airpay_response:payment_verified,
                airpay_response_json:airpay_response_json
            };
        } catch (error) {
            console.log('Error processing transaction:', error);
            throw error;
        }
    }


    process_transaction_pay_by_link_easebuzz = async(transaction, object, index, model, sendPaymentConfirmatio) => {
        try {
            console.log("CALKLKED EASEBIZZ")
            const order_id = transaction?.invoice_number;
            const WIRE_API_KEY = process.env.WIRE_API_KEY;//"AKIAYG5WVKTVUTWPKVLD";
            const salt = process.env.EASEBUZZ_SALT_INVOICE
            const key = process.env.EASEBUZZ_KEY_INVOICE

            const hashSequence = `${key}|${order_id}|${salt}`;

            const hash = crypto.createHash('sha512').update(hashSequence).digest('hex');
            const authorization_string = hash;
           
            const axiosInstance = axios.create();
            axiosInstance.interceptors.request.use(async (config) => {
                try {
                    const data = {
                        timestamp: new Date(),
                        endpoint: config.url,
                        method: config.method,
                        dump: config.data,
                       
                    };
   
                    const APILog = await prisma.AirpayVerificationRequestLog.create({
                        data: data
                    });
                      imoniter.insertdataimoniter('AirpayVerificationRequestLog', APILog)
                    config.log = APILog;
                    return config;
                } catch (error) {
                    console.log('Error occurred in logging outgoing request to Airpay Verification API: ', error);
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
                        requestLogId: Number(response.config.log.id)
                    };
                    await prisma.AirpayVerificationResponseLog.create({
                        data: data
                    });
                      imoniter.insertdataimoniter('AirpayVerificationResponseLog', data)
   
                    return response;
                } catch (error) {
                    console.log('Error occurred in logging incoming response from Airpay Verification API: ', error);
                    return Promise.reject(error);
                }
            });
   
            const response = await axiosInstance.get(`${process.env.EASEBUZZ_PAYMENT_VERIFY_PAYBYLINK}?hash=${authorization_string}&key=${process.env.EASEBUZZ_KEY_INVOICE}&merchant_txn=${order_id}`);



            const payment_verified = response?.data?.data;


   
            //start here**
            // const responseXML = response.data;
            // const result = await parseString(responseXML);
            // const transactionData = result.RESPONSE.TRANSACTION[0];

            console.log("PAYMENT-VERIFIED-ISSUE",payment_verified?.transaction_order?.transactions?.[0]?.status)
   
            const airpay_response_json = {
                airpay_verify_transaction_status          :   (payment_verified?.transaction_id && payment_verified?.transaction_id !== 'NA') && payment_verified?.payment_made !== 0?'200':'400',
                        airpay_verify_ap_transaction_id           :   payment_verified?.transaction_id?payment_verified?.transaction_id == "NA"?transaction?.invoice_number:payment_verified?.transaction_id:transaction?.invoice_number,
                        airpay_verify_amount                      :   payment_verified?.amount.toString(),
                        airpay_verify_ap_secure_hash              :   payment_verified?.pay_hash_url,
                        airpay_verify_customer_email              :   payment_verified?.email,
                        airpay_verify_customer_phone              :   payment_verified?.phone,
                        airpay_verify_transaction_time            :   payment_verified?.quick_pay_transaction_date,
                        airpay_verify_transaction_payment_status  :   payment_verified?.transaction_id && payment_verified?.payment_made !== 0? 'Completed' : 'Failed',
                        status: payment_verified?.transaction_id && payment_verified?.payment_made !== 0? 'Completed' : 'Failed',
                        method: 'Online'
            }
   
            console.log("AIRPAY RES",airpay_response_json.status)

            const savedData = await model.update({
                where: {
                    id: object[index].id
                },
                data: airpay_response_json     // ** CHC
            });
   
            if (payment_verified?.transaction_order?.status == 'completed' && object[index].mobile_number) {
                await sendPaymentConfirmation(object[index].mobile_number, object[index].lead_id, String(payment_verified?.transactions?.[0]));
            }

   
            return {
                completed:payment_verified?.transaction_id && payment_verified?.payment_made !== 0? true : false,//transactionData.TRANSACTIONSTATUS[0] == '200',
                data: savedData,
                airpay_response:payment_verified,
                airpay_response_json:airpay_response_json
            };
        } catch (error) {
            console.log('Error processing transaction:', error);
            throw error;
        }
    }
   


    // Get Lead Payment
    async getPaidLT(req, res, next) {
        try {
            const { lead_id } = req.params;
            const object = await this.model.findMany({
                where: {
                    lead_id: Number(lead_id),
                    status: 'Completed'
                },
                orderBy: {
                    updated_at: 'desc'
                }
            });

            if (!object || object.length === 0) throw Error('No data found. This Lead has not paid.');
            res.json(object);
        } catch (error) {
            next(error);
        }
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

    // Create Invoice
    async create_invoice(req, res, next) {
      //  const filePath = path.join(__dirname, 'lntchargesLog.txt');
        try {
            const { lead_id } = req.params;
            let object = await this.model.findFirst({
                where: {
                    lead_id: Number(lead_id)
                },  
                orderBy: {
                    created_at: 'desc'
                }
            })
            if (!object || object.length === 0) throw Error('No L&T data found');


            //check the gateway request

            if(req.body.gateway == "easebuzz") {
                this.easebuzz_pay_by_link(req,res,next);
                return;

            }

            const lead = await prisma.Lead.findMany({
                where: {
                    id: Number(lead_id)
                },
                orderBy: {
                    updated_at: 'desc'
                }
            });
            if (!lead || lead.length === 0) throw Error('No lead data found');

            const primary_applicant = await prisma.ApplicantDetail.findMany({
                where: {
                    lead_id     : Number(lead_id),
                    is_primary  : true
                },
                orderBy: {
                    updated_at: 'desc'
                }
            });
            if (!primary_applicant || primary_applicant.length === 0) throw Error('No primary applicant data found');

            if(primary_applicant[0]?.ekyc_data!=null && primary_applicant[0]?.ekyc_data?.err==false){
                primary_applicant[0]=eKycApplicantdata(primary_applicant[0]);    //**HERE */
            }
           
            const uniqueNumber = await this.generateUniqueNumber();
            const mobile_number = req.body.mobile_number;
            const amount        = primary_applicant[0].lt_bre_101_response?primary_applicant[0].lt_bre_101_response["body"]["L&T_Charges"] :  primary_applicant[0].bre_101_response["body"]["Display"]["L&T_Charges"];;//primary_applicant[0].bre_101_response["body"]["Display"]["L&T_Charges"]; // <--- Changed this before going Production
            let body = {
                token: "",
                data: {
                    "MERCHANT_ID": process.env.AIRPAY_MERCHANT_ID,
                    "MODE": "",
                    "customer": {
                            "FIRST_NAME": primary_applicant[0].first_name || "NA",
                            "LAST_NAME": primary_applicant[0].last_name || "NA",
                            "EMAIL": primary_applicant[0].email || "test@test.com",
                            "PHONE": mobile_number || "NA"
                        },
                    "INVOICE_NUMBER": "INV"+uniqueNumber,
                    "TOTAL_AMOUNT": amount,
                    "SEND_REQUEST": {
                        "EMAIL": true, "SMS": true
                    },
                    "invoice_item": [{
                        "ITEM_NAME": object.loan_type || "NA",
                        "ITEM_DESCRIPTION": object.purpose_of_loan || "NA",
                        "ITEM_PRICE": amount,
                        "ITEM_TAX": "0.00",
                        "ITEM_QUANTITY": "1"
                    }],
          "CUSTOM_DATA": {"MOBILE_NUMBER":mobile_number}    
                   // "CUSTOM_DATA": "{\"YOUR_DATA\":\"YOUR_VALUE\"}"
                },
            }
           
            let data_str = JSON.stringify(body["data"])
            body["token"] = CryptoJS.MD5(`${process.env.AIRPAY_MD5_SALT}` + JSON.stringify(body["data"])).toString();
            body["data"] = data_str;
            console.log(data_str);
       

            // AIRPAY
            const axiosInstance = axios.create({
                baseURL: 'https://kraken.airpay.co.in',
                timeout: 10000, // adjust as necessary
                headers: {'Content-Type': 'application/x-www-form-urlencoded'}
            });
            axiosInstance.interceptors.request.use(async(config) => {
                try{
                    const data = {
                        timestamp       : new Date(),
                        endpoint        : config.url,
                        method          : config.method,
                       
                        dump            : config.data,
                    }
                    const APILog = await prisma.AirpayRequestLog.create({
                        data: data
                    })
                    
                imoniter.insertdataimoniter('AirpayRequestLog', APILog)
                    config.log = APILog;
                    return await config;
                }catch(error){
                    console.log('Error occured in logging outgoing request to Existing Customer API: ', error);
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
                    const APILog = await prisma.AirpayResponseLog.create({
                        data: data
                    })

                    
                imoniter.insertdataimoniter('AirpayResponseLog', APILog)
                    return await response;
                   
                }catch(error){
                    console.log('Error occured in logging incoming response from Existing Customer API: ', error);
                    return Promise.reject(error);
                }
            });


            const response = await axiosInstance.post('/airpay/ms/invoicepay/api/create', queryString.stringify(body));
           
            // Send link via sms
            let sms_response = await this.sendPaymentLink(mobile_number, response.data.payment_url, amount);

            console.log(sms_response)
            const filePath = path.join(__dirname, 'lntchargesLog.txt');
            let data3 = {
                line1:"------------------START Before---------------------",
                invoicenumbergenerated:uniqueNumber,
                invoice_number  : response.data.invoice_number,
                payment_link    : response.data.payment_url,            
                LNTTableBeforeUpdate: object,
                lead_id:Number(lead_id),
                lineEnd:'------------END------------------'
              }
              let dataToWrite3 = JSON.stringify(data3) + '\n';
                    fs.appendFile(filePath, dataToWrite3, (err) => {
                        if (err) {
                            console.error('Error writing to file', err);
                        }
                    });

            object = await this.model.update({
                where: {
                    id: object.id
                },
                data:{
                    invoice_number  : response.data.invoice_number,
                    payment_link    : response.data.payment_url,
                    payable_amount  : Decimal(amount),
                    mobile_number   : mobile_number,
                }
            });

            console.log(" I AM OBJ",object)

            console.log("ID",object.id)
   
      let data2 = {
        "line1":"------------------START---------------------",
        "LNTTableUpdate": object,
        "lead_id":Number(lead_id),
        "lineEnd":'------------END------------------'
      }
      let dataToWrite1 = JSON.stringify(data2) + '\n';
            fs.appendFile(filePath, dataToWrite1, (err) => {
                if (err) {
                    console.error('Error writing to file', err);
                }
            });


            res.json({object: object, airpay_response: response.data, payable_amount: amount});

        } catch (error) {
            next(error);
        }
    }

    async generateChecksumold(merchantId, merchantTxnId,airpayTxnId) {
        // Constants
        const username = `${process.env.AIRPAY_username}`;
        const password =`${process.env.AIRPAY_password}`;
       
        // Current date in YYYY-MM-DD format
        const currentDate = new Date();
        const formattedDate = `${currentDate.getFullYear()}-${String(currentDate.getMonth() + 1).padStart(2, '0')}-${String(currentDate.getDate()).padStart(2, '0')}`;
       
        // AllData
        const allData = `${merchantId}${merchantTxnId}${airpayTxnId}${formattedDate}`;
       
        // Key Generated By
        const keyString = `${username}~:~${password}`;
        const keyGeneratedBy = CryptoJS.SHA256(keyString).toString(CryptoJS.enc.Hex);
       
        const finalString = `${keyGeneratedBy}@${allData}`;
        return CryptoJS.SHA256(finalString).toString(CryptoJS.enc.Hex);
    }

    async generateChecksum(merchantId, merchantTxnId) {
        // Constants
        const username = `${process.env.AIRPAY_username}`;
        const password =`${process.env.AIRPAY_password}`;
       
        // Current date in YYYY-MM-DD format
        const currentDate = new Date();
        const formattedDate = `${currentDate.getFullYear()}-${String(currentDate.getMonth() + 1).padStart(2, '0')}-${String(currentDate.getDate()).padStart(2, '0')}`;
       
        // AllData
        const allData = `${merchantId}${merchantTxnId}${formattedDate}`;
       
        // Key Generated By
        const keyString = `${username}~:~${password}`;
        const keyGeneratedBy = CryptoJS.SHA256(keyString).toString(CryptoJS.enc.Hex);
       
        const finalString = `${keyGeneratedBy}@${allData}`;
        return CryptoJS.SHA256(finalString).toString(CryptoJS.enc.Hex);
    }

    async verify_paymentold(req, res, next) {
        try {
            // Get L&T Charges Data
            const { lead_id } = req.    params;

            let object = await this.model.findFirst({
                where: {
                    lead_id: Number(lead_id),
                    invoice_number: {
                        not: null
                    }
                },  
                orderBy: {
                    updated_at: 'desc'
                }
            })
            if (!object || object.length === 0) throw Error('No L&T data found');


            const merchantId    =   process.env.AIRPAY_MERCHANT_ID;  // Replace with the actual value from the request or a constant
            const merchantTxnId =   object.invoice_number;  // Replace with the correct request parameter name if different
   
            const checksum      = await this.generateChecksumold(merchantId, merchantTxnId);
           
        console.log(merchantTxnId+' checksum generated '+checksum);                 
           
            // AIRPAY
            const axiosInstance = axios.create();
            axiosInstance.interceptors.request.use(async(config) => {
                try{
                    const data = {
                        timestamp       : new Date(),
                        endpoint        : config.url,
                        method          : config.method,
                       
                        dump            : config.data,
                    }
           
                    const APILog = await prisma.AirpayVerificationRequestLog.create({
                        data: data
                    })
                      imoniter.insertdataimoniter('AirpayVerificationRequestLog', APILog)
                    config.log = APILog;
                    return await config;
                }catch(error){
                    console.log('Error occured in logging outgoing request to Airpay Verification API: ', error);
                    return Promise.reject(error);
                }
            });
           
            axiosInstance.interceptors.response.use(async (response) => {
           
           console.log('response'+response.config.log.id);
           
         try{
                    const data = {
                        timestamp               :   new Date(),
                        endpoint                :   response.config.url,
                        method                  :   response.config.method,
                       
                        dump                    :   response.data,
                        requestLogId            :   Number(response.config.log.id)
                    }
                    const APILog = await prisma.AirpayVerificationResponseLog.create({
                        data: data
                    })
                      imoniter.insertdataimoniter('AirpayVerificationResponseLog', APILog)

                    return await response;
                   
                }catch(error){
                    console.log('Error occured in logging incoming response from Airpay Verification API: ', error);
                    return Promise.reject(error);
                }
            });

            // Making a POST request to Airpay API
            const response = await axiosInstance.post(process.env.AIRPAY_verify, {
                merchant_id: merchantId,
                merchant_txn_id: merchantTxnId,
                private_key: process.env.AIRPAY_PRIVATE_KEY,
                checksum: checksum
            }, {
                headers: {
                    'Content-Type': 'multipart/form-data'
                }
            });
           
            // Assuming responseXML is the XML string response you received
            const responseXML = response.data; // Replace with actual response
       console.log('payment verify response'+responseXML);  
            xml2js.parseString(responseXML, async (err, result) => {
                if (err) {
                    // Handle the error
                    res.status(500).json({ error: 'The AIRPAY Verification API responded with a BAD RESPONSE FORMAT.', airpay_response: response.data, error_details: err });
                } else {
                    // Extracting the transaction data from the parsed result
                    const transaction = result.RESPONSE.TRANSACTION[0];
                    console.log(transaction)
                    // Airpay Response
                    const airpay_response_json = {
                        airpay_verify_transaction_status          :   String(transaction.TRANSACTIONSTATUS[0]),
                        airpay_verify_message                     :   String(transaction.MESSAGE[0]),
                        airpay_verify_ap_transaction_id           :   String(transaction.APTRANSACTIONID[0]),
                        airpay_verify_amount                      :   String(transaction.AMOUNT[0]),
                        airpay_verify_ap_secure_hash              :   String(transaction.AP_SECUREHASH[0]),
                        airpay_verify_custom_var                  :   String(transaction.CUSTOMVAR[0]),
                        airpay_verify_card_country                :   String(transaction.CARDCOUNTRY[0]),
                        airpay_verify_chmod                       :   String(transaction.CHMOD[0]),
                        airpay_verify_conversion_rate             :   String(transaction.CONVERSIONRATE[0]),
                        airpay_verify_bank_name                   :   String(transaction.BANKNAME[0]),
                        airpay_verify_card_issuer                 :   String(transaction.CARDISSUER[0]),
                        airpay_verify_card_type                   :   String(transaction.CARDTYPE[0]),
                        airpay_verify_customer_name               :   String(transaction.CUSTOMER[0]),
                        airpay_verify_customer_email              :   String(transaction.CUSTOMEREMAIL[0]),
                        airpay_verify_customer_phone              :   String(transaction.CUSTOMERPHONE[0]),
                        airpay_verify_currency_code               :   String(transaction.CURRENCYCODE[0]),
                        airpay_verify_risk                        :   String(transaction.RISK[0]),
                        airpay_verify_transaction_type            :   String(transaction.TRANSACTIONTYPE[0]),
                        airpay_verify_transaction_time            :   String(transaction.TRANSACTIONTIME[0]),
                        airpay_verify_transaction_payment_status  :   String(transaction.TRANSACTIONPAYMENTSTATUS[0]),
                        airpay_verify_merchant_name               :   String(transaction.MERCHANT_NAME[0]),
                        airpay_verify_wallet_balance              :   String(transaction.WALLETBALANCE[0]),
                        airpay_verify_surcharge                   :   String(transaction.SURCHARGE[0]),
                        airpay_verify_settlement_date             :   String(transaction.SETTLEMENT_DATE[0]),
                        airpay_verify_billed_amount               :   String(transaction.BILLEDAMOUNT[0]),
                        airpay_verify_customer_vpa                :   String(transaction.CUSTOMERVPA[0]),
                        airpay_verify_transaction_reason          :   String(transaction.TRANSACTIONREASON[0]),
                        airpay_verify_rrn                         :   String(transaction.RRN[0]),
                        status: transaction.TRANSACTIONSTATUS[0]=='200'? 'Completed' : 'Failed',
                        method: 'Online'
                    }

                    // Update model object with air pay
                    const savedData = await this.model.update({
                        where: {
                            id: object.id
                        },
                        data : airpay_response_json
                    })

                    if(transaction.TRANSACTIONSTATUS[0]=='200'){
                        let sms_response = await this.sendPaymentConfirmation(object.mobile_number,object.lead_id,String(transaction.APTRANSACTIONID[0]));
                        console.log(sms_response);
                    }
                   

                    // Send the saved data as a response
                    res.status(200).json({object: savedData, airpay_response: response.data, airpay_response_json: airpay_response_json});
                }
            });

        } catch (error) {
            next(error);
        }
    }

    // ** NEW 15/01 EaseBuzz QR

   
    async easebuzz_qr(req,res,next) {          // new payment qr for easebuzz

        const{lead_id} = req.params;

        let object = await this.model.findFirst({
            where: {
                lead_id: Number(lead_id)
            },  
            orderBy: {
                updated_at: 'desc'
            }
        })
        if (!object || object.length === 0) throw Error('No L&T data found');

        const {method,mobile} = req?.body;

        console.log(" I AM THE OBJECT",object)

        const lead = await prisma.Lead.findMany({
            where: {
                id: Number(lead_id)
            },
            orderBy: {
                updated_at: 'desc'
            }
        });
        if (!lead || lead.length === 0) throw Error('No lead data found');

        let primary_applicant = [];

        const primary_applicant_data = await prisma.ApplicantDetail.findMany({
            where: {
                lead_id     : Number(lead_id),
                is_primary  : true
            },
            orderBy: {
                updated_at: 'desc'
            }
        });
        if (!primary_applicant_data || primary_applicant_data.length === 0) throw Error('No primary applicant data found');


        primary_applicant = [{...primary_applicant_data?.[0]}]


        // for ekyc cases specific ** 05-03

        if(primary_applicant?.[0]?.ekyc_data!=null && primary_applicant?.[0]?.ekyc_data?.err==false && primary_applicant?.[0]?.is_ekyc_verified){
            primary_applicant[0]=eKycApplicantdata(primary_applicant[0]);    
          }  


        //generate QR CODE
        const unique_request_number = this.generateInvoiceNumberEaseBuzz();  //working here **00
        const amt = primary_applicant[0].lt_bre_101_response?primary_applicant[0].lt_bre_101_response["body"]["L&T_Charges"] :  primary_applicant[0].bre_101_response["body"]["Display"]["L&T_Charges"]; // You can adjust this based on your logic
        const buyerPhone = primary_applicant[0].mobile_number || "9920049588";
        const buyerEmail = primary_applicant[0].email || "test@test.com";
        const buyerName =  primary_applicant[0].first_name || "applicant";
       
        const udf1 = unique_request_number??""; // Default to an empty string if not provided  //unique_request_number??
        const udf2 = lead_id?.toString() || ""; //lead_id?.toString() || ""
        const udf3 = "";
        const udf4 = "";
        const udf5 = "";
       
        const salt = process.env.EASEBUZZ_SALT//"B324E7950C";
        const key =  process.env.EASEBUZZ_KEY //"7AB6A77B03";
       
        const hashSequence = `${key}|${unique_request_number}|${amt}|${amt}|${udf1}|${udf2}|${udf3}|${udf4}|${udf5}|${salt}`;

        console.log("HAS SEQ",hashSequence)
        const hash = crypto.createHash('sha512').update(hashSequence).digest('hex');
        const authorization_string = hash;


        console.log("REQ NUMBER",unique_request_number)

//         const today = new Date();
// const year = today.getFullYear();
// const month = String(today.getMonth() + 1).padStart(2, '0'); // Months are 0-indexed
// const day = String(today.getDate()).padStart(2, '0');

// const expiryDate = `${year}-${month}-${day} 23:59:59`;

const now = new Date();
let expiryDate = new Date(now.getTime() + 48 * 60 * 60 * 1000); // Add 48 hours in ms

// Format to "YYYY-MM-DD HH:MM:SS"
const year = expiryDate.getFullYear();
const month = String(expiryDate.getMonth() + 1).padStart(2, '0');
const day = String(expiryDate.getDate()).padStart(2, '0');
const hours = String(expiryDate.getHours()).padStart(2, '0');
const minutes = String(expiryDate.getMinutes()).padStart(2, '0');
const seconds = String(expiryDate.getSeconds()).padStart(2, '0');

 expiryDate = `${year}-${month}-${day} ${hours}:${minutes}:${seconds}`;
       
        const request_body = {
            key: key,
            unique_request_number: unique_request_number,
            amount: amt,
            per_transaction_amount: amt,
            customer_name: buyerName,
            customer_phone: method == 'pay-via-link'?mobile:buyerPhone,
            notify_customer_on_create: false,
            allowed_collection_modes: ["bank_account", "upi"],
            expiry_date:expiryDate,  // Ensure this format is acceptable by the API
            udf1: udf1,
            udf2: udf2,
            udf3: udf3,
            udf4: udf4,
            udf5: udf5,
            customer_email: buyerEmail || ""
        };
       
        console.log("REQ BODY", request_body);

        let response;
       
        try {
            const axiosInstance = axios.create();
             response = await axiosInstance.post(
                'https://wire.easebuzz.in/api/v1/insta-collect/order/create/',
                request_body, // Send request_body directly as the payload
                {
                    headers: {
                        'Content-Type': 'application/json',
                        'Authorization': authorization_string,  // If you need 'Bearer', add 'Bearer ' before the hash
                        'WIRE-API-KEY':  process.env.WIRE_API_KEY//"AKIAYG5WVKTVUTWPKVLD"  // Ensure this key is correct
                    }
                }
            );
            console.log(response.data); // Log response from the API
        } catch (error) {
            console.error("Error while sending request:", error,error.response?.data || error.message);
        }

   
           // const encryptedData = response.data.data

            const encryptedData   = response.data.data.transaction_order.virtual_account.upi_qrcode_url


            console.log("QR CODE",encryptedData)


            console.log("RESP ORDER",response.data.data)


            // console.log("I AM THE RESPONSE",response)


            // // Log the encryptedData for debugging
            // console.log("Encrypted Data:", encryptedData);
           
            // const iv    = encryptedData.substring(0, 16);
            // const data  = encryptedData.substring(16);
   
            // console.log("IV:", iv);
            // console.log("Data to be decrypted:", data);
            // console.log("Encryption Key:", encKey);
       
            // // const decipher = crypto.createDecipheriv('aes-256-cbc', encKey, Buffer.from(iv, 'hex'));
            // const decipher = crypto.createDecipheriv('aes-256-cbc', encKey, Buffer.from(iv));

            // let decryptedData = decipher.update(data, 'base64', 'utf-8');
            // decryptedData += decipher.final('utf-8');

            // console.log("DECRYPTED",decryptedData)
            const filePath = path.join(__dirname, 'lntchargesLogQR.txt');
            // let data3 = {
            //     line1:"------------------START Before---------------------",
            //     invoicenumbergenerated:uniqueNumber,
            //     invoice_number  : response.data.invoice_number,
            //    // payment_link    : response.data.payment_url,            
            //     LNTTableBeforeUpdate: object,
            //     lead_id:Number(lead_id),
            //     lineEnd:'------------END------------------'
            //   }
            //   let dataToWrite3 = JSON.stringify(data3) + '\n';
            //         fs.appendFile(filePath, dataToWrite3, (err) => {
            //             if (err) {
            //                 console.error('Error writing to file', err);
            //             }
            //         });

            const amount = primary_applicant[0].lt_bre_101_response?primary_applicant[0].lt_bre_101_response["body"]["L&T_Charges"] :  primary_applicant[0].bre_101_response["body"]["Display"]["L&T_Charges"];;//primary_applicant[0].bre_101_response["body"]["Display"]["L&T_Charges"]; // <--- Changed this before going Production
               
            // refetch : - after all tasks check if the latest entry as per the existing logic has invoice number already ** if yes create new one

           
             object = await this.model.findFirst({
            where: {
                lead_id: Number(lead_id)
            },  
            orderBy: {
                updated_at: 'desc'
            }
        })

        let updateRequired = true;

        if(object?.invoice_number || object?.invoice_number?.length){

                   object = await prisma.LTCharges.create({
                data:{
                    lead_id:Number(lead_id),
                     invoice_number: response.data.data.transaction_order.id,
                    qr_code : encryptedData,
                    mobile_number   : buyerPhone,
                    gateway_name:'Easebuzz',
                    payable_amount:amount
                }
            })

            updateRequired = false;
        }
           
        if(updateRequired == true){
            object = await this.model.update({
                where: {
                    id: Number(object.id)
                },  
                data: {
                    invoice_number: response.data.data.transaction_order.id,
                    qr_code : encryptedData,
                    mobile_number   : buyerPhone,
                    gateway_name:'Easebuzz',
                    payable_amount:amount

                }
            })
        }

            let data4 = {
                line1:"------------------START After---------------------",
                invoicenumbergenerated:response?.data?.data?.transaction_order?.id,
                invoice_number  : response.data.invoice_number,
               // payment_link    : response.data.payment_url,            
                LNTTableBeforeUpdate: object,
                lead_id:Number(lead_id),
                lineEnd:'------------END------------------'
              }
              let dataToWrite4 = JSON.stringify(data4) + '\n';
                    fs.appendFile(filePath, dataToWrite4, (err) => {
                        if (err) {
                            console.error('Error writing to file', err);
                        }
                    });

            res.json({ DecryptedData: encryptedData});

       

    }



    async easebuzz_pay_by_link(req,res,next) {      // WORKING HERE (***()())

        const { lead_id } = req.params;


        let object = await this.model.findFirst({
            where: {
                lead_id: Number(lead_id)
            },  
            orderBy: {
                created_at: 'desc'
            }
        })
        if (!object || object.length === 0) throw Error('No L&T data found');


        try{

        const lead = await prisma.Lead.findMany({
            where: {
                id: Number(lead_id)
            },
            orderBy: {
                updated_at: 'desc'
            }
        });
        if (!lead || lead.length === 0) throw Error('No lead data found');

        const primary_applicant = await prisma.ApplicantDetail.findMany({
            where: {
                lead_id     : Number(lead_id),
                is_primary  : true
            },
            orderBy: {
                updated_at: 'desc'
            }
        });
        if (!primary_applicant || primary_applicant.length === 0) throw Error('No primary applicant data found');

        if(primary_applicant[0]?.ekyc_data!=null && primary_applicant[0]?.ekyc_data?.err==false){
            primary_applicant[0]=eKycApplicantdata(primary_applicant[0]);    //**HERE */
        }
       
        const uniqueNumber = await this.generateInvoiceNumberEaseBuzz(true);
        const mobile_number = req.body.mobile_number || '7208660193';
        const amount        = primary_applicant[0].lt_bre_101_response?primary_applicant[0].lt_bre_101_response["body"]["L&T_Charges"] :  primary_applicant[0].bre_101_response["body"]["Display"]["L&T_Charges"];;//primary_applicant[0].bre_101_response["body"]["Display"]["L&T_Charges"]; // <--- Changed this before going Production


        const hashSequence= `${process.env.EASEBUZZ_KEY_INVOICE}|${uniqueNumber}|${primary_applicant[0]?.first_name}|${primary_applicant[0]?.email || 'test@test.com'}|${mobile_number}|${amount}|${uniqueNumber}|${lead_id?.toString()}|udf3|udf4|udf5|demo|${process.env.EASEBUZZ_SALT_INVOICE}`


        const today = new Date();
const formattedDate = today.getDate().toString().padStart(2, '0') + '-' + (today.getMonth() + 1).toString().padStart(2, '0') + '-' + today.getFullYear();



        const hash = crypto.createHash('sha512').update(hashSequence).digest('hex');

        console.log("HASH",hashSequence)

        console.log("NUMBER",uniqueNumber)



        //primary_applicant[0].first_name
        let body = {
                "merchant_txn": uniqueNumber,
                "key": process.env.EASEBUZZ_KEY_INVOICE,
  "email": primary_applicant[0]?.email || 'test@test.com',
  "name": primary_applicant[0]?.first_name,
  "amount": amount,
  "phone": mobile_number,
  "udf1": uniqueNumber??"",
  "udf2": lead_id?.toString() || "",
  "udf3": "udf3",
  "udf4": "udf4",
  "udf5": "udf5",
  "message": "demo",
  "expiry_date":formattedDate,
  "operation": [
    {
      "type": "sms",
      "template": "Default sms template"
    },
    {
      "type": "email",
      "template": "Default email template"
    },
    {
      "type": "whatsapp",
      "template": "Default whatsapp template"
    }
  ],
  "hash":hash
        }


        console.log("BODY SENT",JSON.stringify(body))
       
        let data_str = JSON.stringify(body["data"])
        // body["token"] = CryptoJS.MD5(`${process.env.AIRPAY_MD5_SALT}` + JSON.stringify(body["data"])).toString();
        body["data"] = data_str;
        console.log(data_str);
   

        // AIRPAY
        const axiosInstance = axios.create();
        axiosInstance.interceptors.request.use(async(config) => {
            try{
                const data = {
                    timestamp       : new Date(),
                    endpoint        : config.url,
                    method          : config.method,
                   
                    dump            : config.data,
                }
                const APILog = await prisma.AirpayRequestLog.create({
                    data: data
                })
         
                imoniter.insertdataimoniter('AirpayRequestLog', APILog)

                config.log = APILog;
                return await config;
            }catch(error){
                console.log('Error occured in logging outgoing request to Existing Customer API: ', error);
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
                const APILog = await prisma.AirpayResponseLog.create({
                    data: data
                })


                
                imoniter.insertdataimoniter('AirpayResponseLog', APILog)
                return await response;
               
            }catch(error){
                console.log('Error occured in logging incoming response from Existing Customer API: ', error);
                return Promise.reject(error);
            }
        });


        const response = await axiosInstance.post(process.env.EASEBUZZ_INVOICE_URL,body);
       
        // Send link via sms
        let sms_response = await this.sendPaymentLink(mobile_number, response?.data?.data.payment_url, amount);  // commented for later

       

        const filePath = path.join(__dirname, 'lntchargesLog.txt');    // COMMENTED TEXT LOG FOR TESTING
        let data3 = {
            line1:"------------------START Before---------------------",
            invoicenumbergenerated:uniqueNumber,
            invoice_number  : response?.data?.data?.invoice_number,
            payment_link    : response?.data?.data?.payment_url,            
            LNTTableBeforeUpdate: object,
            lead_id:Number(lead_id),
            lineEnd:'------------END------------------'
          }
          let dataToWrite3 = JSON.stringify(data3) + '\n';
                fs.appendFile(filePath, dataToWrite3, (err) => {
                    if (err) {
                        console.error('Error writing to file', err);
                    }
                });


                console.log("RESPONSE FROM API",response)

        object = await this.model.update({
            where: {
                id: object.id
            },
            data:{
                invoice_number  : response.data.data.merchant_txn,
                payment_link    : response.data.data.payment_url,
                payable_amount  : Decimal(amount),
                mobile_number   : mobile_number,
                gateway_name: 'Easebuzz'
            }
        });

//         console.log(" I AM OBJ",object)

//         console.log("ID",object.id)

  let data2 = {
    "line1":"------------------START---------------------",
    "LNTTableUpdate": object,
    "lead_id":Number(lead_id),
    "lineEnd":'------------END------------------'
  }
  let dataToWrite1 = JSON.stringify(data2) + '\n';
        fs.appendFile(filePath, dataToWrite1, (err) => {
            if (err) {
                console.error('Error writing to file', err);
            }
        });


        res.json({object: object, airpay_response: response.data, payable_amount: amount});

    } catch (error) {

        console.log("res error",error)
        next(error);
    }

    }

    //------------------------------------------//

    async payment_qr(req, res, next) {
        const { lead_id } = req.    params;
        let object = await this.model.findFirst({
            where: {
                lead_id: Number(lead_id)
            },  
            orderBy: {
                updated_at: 'desc'
            }
        })
        if (!object || object.length === 0) throw Error('No L&T data found');

        const lead = await prisma.Lead.findMany({
            where: {
                id: Number(lead_id)
            },
            orderBy: {
                updated_at: 'desc'
            }
        });
        if (!lead || lead.length === 0) throw Error('No lead data found');

        const primary_applicant = await prisma.ApplicantDetail.findMany({
            where: {
                lead_id     : Number(lead_id),
                is_primary  : true
            },
            orderBy: {
                updated_at: 'desc'
            }
        });
        if (!primary_applicant || primary_applicant.length === 0) throw Error('No primary applicant data found');


        //new change for payable amount

        const amount = primary_applicant[0].lt_bre_101_response?primary_applicant[0].lt_bre_101_response["body"]["L&T_Charges"] :  primary_applicant[0].bre_101_response["body"]["Display"]["L&T_Charges"];;//primary_applicant[0].bre_101_response["body"]["Display"]["L&T_Charges"]; // <--- Changed this before going Production

        //call BRE API for latest Application Fees  //vijay uniya added it
        // try {
           
           
        //     console.log('Constructed URL:', `${process.env.PRODUCTION_URL}api/lead/bre-101/${primary_applicant[0].id}`);

        //     const response = await axios.post(`${process.env.PRODUCTION_URL}api/lead/bre-101/${primary_applicant[0].id}`,{});
        //     primary_applicant = await prisma.ApplicantDetail.findMany({
        //         where: {
        //             lead_id     : Number(lead_id),
        //             is_primary  : true
        //         },
        //         orderBy: {
        //             updated_at: 'desc'
        //         }
        //     });
        //     if (!primary_applicant || primary_applicant.length === 0) throw Error('No primary applicant data found');
   
        //     console.log(response.data);
        // } catch (error) {
        //     console.log('Error calling BRE API');
        // }
       
        // Payment QR
        const axiosInstance = axios.create();
        axiosInstance.interceptors.request.use(async(config) => {
            try{
                const data = {
                    timestamp       : new Date(),
                    endpoint        : config.url,
                    method          : config.method,
                   
                    dump            : config.data,
                }
                const APILog = await prisma.AirpayRequestLog.create({
                    data: data
                })
                
                imoniter.insertdataimoniter('AirpayRequestLog', APILog)
                config.log = APILog;
                return await config;
            }catch(error){
                console.log('Error occured in logging outgoing request to Existing Customer API: ', error);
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
                const APILog = await prisma.AirpayResponseLog.create({
                    data: data
                })
                
                imoniter.insertdataimoniter('AirpayResponseLog', APILog)

                return await response;
               
            }catch(error){
                console.log('Error occured in logging incoming response from Existing Customer API: ', error);
                return Promise.reject(error);
            }
        });

        const uniqueNumber = await this.generateUniqueNumber();
        const username  = process.env.AIRPAY_username;
        const password  = process.env.AIRPAY_password;
        const secret    = process.env.AIRPAY_secret; // This should be replaced by the actual EncryptionKey provided by Airpay
        const mercid    = process.env.AIRPAY_mercid;
   
        const key256    = crypto.createHash('sha256').update(username + "~:~" + password).digest('hex');
   
        const orderid       =   "INV"+uniqueNumber;
        const amt           =   primary_applicant[0].lt_bre_101_response?primary_applicant[0].lt_bre_101_response["body"]["L&T_Charges"] :  primary_applicant[0].bre_101_response["body"]["Display"]["L&T_Charges"];
        const buyerPhone    =   primary_applicant[0].mobile_number || "9920049588";
        const buyerEmail    =   primary_applicant[0].email || "test@test.com";
        const mer_dom       =   `${process.env.AIRPAY_mer_dom}`;
        const call_type     =   "upiqr";
       

        const alldata = mercid + orderid + amt + "" + buyerPhone + buyerEmail + mer_dom + "" + "" + call_type; // empty strings for optional fields tid, surchargeAmount, and customvar
   
        const checksum = crypto.createHash('sha256').update(key256 + '@' + alldata + new Date().toISOString().split('T')[0]).digest('hex');
   
        const json_data = {
            mercid,
            orderid,
            amount: amt,
            buyerPhone,
            buyerEmail,
            mer_dom,
            call_type
        };
       
        console.log(json_data)

        const encKey    =   crypto.createHash('md5').update(secret).digest('hex');
        const iv        =   "1234567890123456";
        const cipher    =   crypto.createCipheriv('aes-256-cbc', encKey, iv);
        let encData     =   cipher.update(JSON.stringify(json_data), 'utf-8', 'base64');
        encData         +=  cipher.final('base64');
        encData         =   iv + encData;
       
        console.log("Encrypted Data:", encData);
        console.log("Check Sum:", checksum);
        console.log("Merc ID:", mercid);

        try {
            const response = await axiosInstance.post(process.env.AIRPAY_generate_order, {
                encData,
                checksum,
                mercid
            }, {
                headers: {
                    'Content-Type': 'application/json',
                    'mer_dom': process.env.AIRPAY_mer_dom,
                }
            });
   
            const encryptedData = response.data.data;


            // Log the encryptedData for debugging
            console.log("Encrypted Data:", encryptedData);
           
            const iv    = encryptedData.substring(0, 16);
            const data  = encryptedData.substring(16);
   
            console.log("IV:", iv);
            console.log("Data to be decrypted:", data);
            console.log("Encryption Key:", encKey);
       
            // const decipher = crypto.createDecipheriv('aes-256-cbc', encKey, Buffer.from(iv, 'hex'));
            const decipher = crypto.createDecipheriv('aes-256-cbc', encKey, Buffer.from(iv));

            let decryptedData = decipher.update(data, 'base64', 'utf-8');
            decryptedData += decipher.final('utf-8');
            const filePath = path.join(__dirname, 'lntchargesLogQR.txt');
            let data3 = {
                line1:"------------------START Before---------------------",
                invoicenumbergenerated:uniqueNumber,
                invoice_number  : response.data.invoice_number,
               // payment_link    : response.data.payment_url,            
                LNTTableBeforeUpdate: object,
                lead_id:Number(lead_id),
                lineEnd:'------------END------------------'
              }
              let dataToWrite3 = JSON.stringify(data3) + '\n';
                    fs.appendFile(filePath, dataToWrite3, (err) => {
                        if (err) {
                            console.error('Error writing to file', err);
                        }
                    });
            object = await this.model.update({
                where: {
                    id: Number(object.id)
                },  
                data: {
                    invoice_number: orderid,
                    qr_code : decryptedData,
                    mobile_number   : buyerPhone,
                    payable_amount:amount,     //new change
                    gateway_name:'Airpay'
                }
            })

            let data4 = {
                line1:"------------------START After---------------------",
                invoicenumbergenerated:uniqueNumber,
                invoice_number  : response.data.invoice_number,
               // payment_link    : response.data.payment_url,            
                LNTTableBeforeUpdate: object,
                lead_id:Number(lead_id),
                lineEnd:'------------END------------------'
              }
              let dataToWrite4 = JSON.stringify(data4) + '\n';
                    fs.appendFile(filePath, dataToWrite4, (err) => {
                        if (err) {
                            console.error('Error writing to file', err);
                        }
                    });

            res.json({ DecryptedData: JSON.parse(decryptedData) });

        } catch (error) {
            res.status(500).json({ error: 'Failed to process request', details: error.message });
        }
    }

    sendPaymentLink = (mobile_number, link, amount) => {

        console.log("EXECUTED SMS");


        return new Promise(function(res){

            // Create an Axios instance with custom interceptors for logging
            const axiosInstance = axios.create();

            // SMS Request interceptor
            axiosInstance.interceptors.request.use(async (config) => {
                try{
                    const data = {
                        timestamp       : new Date(),
                        endpoint        : config.url,
                        method          : config.method,
                       
                        dump            : config.data,
                    }
                    const APILog = await prisma.SMSAPIRequestLog.create({
                        data: data
                    })
                    
                imoniter.insertdataimoniter('SMSAPIRequestLog', APILog)
                    config.log = APILog;
                    return await config;
                }catch(error){
                    console.log('Error occured in logging outgoing request to SMS Payment Link: ', error);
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
                    console.log('Error occured in logging incoming response from SMS Payment Link: ', error);
                    return Promise.reject(error);
                }
            })

            let body      = `Dear Customer,\nPlease use the link below to process payment of amount Rs. ${amount} .\n${link} \nThank you,\nIndia Shelter Finance Corporation`

            var dataString  = `From=${SMS_FROM}&To=${mobile_number}&Body=${encodeURIComponent(body).replace(/%2C/g, ',').replace(/%2F/g, '/').replace(/%3A/g, ':')}&DltEntityId=${SMS_DltEntityId}&DltTemplateId=1007169466871015729&SmsType=${SMS_SmsType}`;
            console.log("body: ",body)
            console.log("datastring: ",dataString)
   
            // Trigger SMS
            axiosInstance
            .post(`https://${SMS_API_KEY}:${SMS_API_TOKEN}@api.exotel.com/v1/Accounts/${SMS_SID}/Sms/send?${dataString}`,{})
            .then((response) => {
                res(response)
            })
            .catch((error) => {
                console.log('***** ERROR in Payment Link SMS *****')
                console.log(error)
                console.log('***************************')
                throw error;
            });
           
        })
    }


    sendPaymentConfirmation = (mobile_number, lead_id, airpayid) => {

        console.log("EXEWUCTED SMS SEND")
        return new Promise(function(res){

            // Create an Axios instance with custom interceptors for logging
            const axiosInstance = axios.create();

            // SMS Request interceptor
            axiosInstance.interceptors.request.use(async (config) => {
                try{
                    const data = {
                        timestamp       : new Date(),
                        endpoint        : config.url,
                        method          : config.method,
                       
                        dump            : config.data,
                    }
                    const APILog = await prisma.SMSAPIRequestLog.create({
                        data: data
                    })
                       imoniter.insertdataimoniter('SMSAPIRequestLog', APILog)
                    config.log = APILog;
                    return await config;
                }catch(error){
                    console.log('Error occured in logging outgoing request to SMS Payment Link: ', error);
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
                    console.log('Error occured in logging incoming response from SMS Payment Link: ', error);
                    return Promise.reject(error);
                }
            })

            let body      = `Dear Customer,\nWe have received your payment successfully for Application ${lead_id} with Transaction ID ${airpayid}.\nThank you for your prompt payment.\nPlease note, for your safety and convenience, we recommend making payments online instead of using cash.\nIndiaShelter`

            var dataString  = `From=${SMS_FROM}&To=${mobile_number}&Body=${encodeURIComponent(body).replace(/%2C/g, ',').replace(/%2F/g, '/').replace(/%3A/g, ':')}&DltEntityId=${SMS_DltEntityId}&DltTemplateId=1007172248431800451&SmsType=${SMS_SmsType}`;
            console.log("body: ",body)
            console.log("datastring: ",dataString)
   
            // Trigger SMS
            axiosInstance
            .post(`https://${SMS_API_KEY}:${SMS_API_TOKEN}@api.exotel.com/v1/Accounts/${SMS_SID}/Sms/send?${dataString}`,{})
            .then((response) => {
                res(response)
            })
            .catch((error) => {
                console.log('***** ERROR in Payment Link SMS *****')
                console.log(error)
                console.log('***************************')
                throw error;
            });
           
        })
    }
    generateUniqueNumber() {
        const now = new Date();
   
        // Extract date and time components
        const day = String(now.getDate()).padStart(2, '0');
        const month = String(now.getMonth() + 1).padStart(2, '0'); // Months are zero-based
        const year = now.getFullYear();
        const hours = String(now.getHours()).padStart(2, '0');
        const minutes = String(now.getMinutes()).padStart(2, '0');
        const seconds = String(now.getSeconds()).padStart(2, '0');
   
        // Format as ddmmyyyyhhmmss
        return `${day}${month}${year}${hours}${minutes}${seconds}`;
    }

    generateInvoiceNumberEaseBuzz(invoice) {
        const now = new Date();
   
        // Extract date and time components
        const day = String(now.getDate()).padStart(2, '0');
        const month = String(now.getMonth() + 1).padStart(2, '0'); // Months are zero-based
        const year = now.getFullYear();
        const hours = String(now.getHours()).padStart(2, '0');
        const minutes = String(now.getMinutes()).padStart(2, '0');
        const seconds = String(now.getSeconds()).padStart(2, '0');
   
        // Timestamp in the format ddmmyyyyhhmmss
        const timestamp = `${day}${month}${year}${hours}${minutes}${seconds}`;
   
        // Generate 4 random alphanumeric characters
        const randomString = Math.random().toString(36).substring(2, 6).toUpperCase();
   
        // Combine with a prefix

        if(invoice == true) {
            return `order${timestamp}${randomString}`;
        }

        return `UTA${timestamp}${randomString}`;
    }

   
   

}


const RouterInstance = new MainRouter(model);
const Router = RouterInstance.getRouter();
module.exports = Router;
