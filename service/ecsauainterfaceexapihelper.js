const { URL } = require('url');

var logEnabled = true;

function getWebClient(protocol) {
    if(protocol === 'https:') {
        return require('https');
    } else {
        return require('http');
    }
}

function generateOtp(appId, auaServerUrl, apiKey, requestId, uid, consent, sendSMS, sendEmail) {
   // process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
    return new Promise((resolve, reject) => {
        try {
            if(logEnabled) {
                console.log("RequestId: " + requestId + ", uid: " + uid + ", consent: " + consent);
            }

            var channel = "00";
            if (sendSMS && sendEmail)
                channel = "00";
            else if (sendSMS)
                channel = "01";
            else if(sendEmail)
                channel = "02";

            var req = { 
                requestType: "ECSOtpRequest",
                apiKey: apiKey,
                appId : appId,
                appTxnId : requestId,
                uid : uid,
                consent : consent,
                ch : channel
            };

            var reqJson = JSON.stringify(req);

            if(logEnabled) {
                console.log("Request JSON is: " + reqJson);
            }

            const parsedUrl = new URL(auaServerUrl);
            var options = {
                hostname: parsedUrl.hostname,
                port: parsedUrl.port,
                path: parsedUrl.pathname,
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Content-Length': reqJson.length
                }
            };

            var webClient = getWebClient(parsedUrl.protocol);

            var dataReceived = "";
            var req = webClient.request(options, (res) => {
                res.on('data', (d) => {
                    dataReceived += (d.toString());
                });

                res.on('end', d=> {
                    if(logEnabled) {
                        console.log("RESPONSE FROM AUA: " + dataReceived);
                    }

                    try {
                        const response = JSON.parse(dataReceived);

                        if(response.err) {
                            var resp = { err: true, errCode: response.errCode, errMsg: response.errMsg };
                            reject(resp);
                            return resp;
                        }

                        var resp = { err: false,  maskedEmail: response.maskedEmail, maskedMobile: response.maskedMobile, 
                                        ts: response.ts, OtpTxnId: response.txn, otpRespAsB64: response.otpRes };

                        resolve(resp);
                        return resp;
                    } catch(e) {
                        console.log(e);
                        var resp = { err: true, errCode: "API101", errMsg: "Error parsing response from AUA Server" };
                        reject(resp);
                        return resp;
                    }
                });
            });

            req.on('error', (e) => {
                if(logEnabled) {
                    console.error("Error Received: " + e);
                }

                var resp = { err: true, errCode: "API101", errMsg: "Error sending request to AUA Server" };
                reject(resp);
                return resp;
            });

            req.write(reqJson);
            req.end();

        } catch(e) {
            if(logEnabled) {
                console.log(e);
            }

            var resp = { err: true, errCode: "API999", errMsg: "Error sending request to AUA Server" };
            reject(resp);
            return resp;
        }
    });
}

function getKycOtp(appId, auaServerUrl, apiKey, requestId, uid, consent, otp, otpReqTxnId, pfr, lr) {
   // process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
    return new Promise((resolve, reject) => {
        try {
            if(logEnabled) {
                console.log("GetKycOtp - RequestId: " + requestId + ", uid: " + uid + ", consent: " + consent + ", otp: " + otp + ", otpReqTxnId: " + otpReqTxnId
                    + ", pfr: " + pfr+ ", lr: " + lr);
            }

            var request = {
                requestType: "ECSOtpKycRequest",
                apiKey: apiKey,
                appId: appId,
                appTxnId: requestId,
                txnId: otpReqTxnId,
                consent: consent,
                uid: uid,
                pfr: pfr,
                lr : lr,
	        otp:otp
            };

            var requestJson = JSON.stringify(request);

            if(logEnabled) {
                console.log("Request XML is: " + requestJson);
            }

            const parsedUrl = new URL(auaServerUrl);

            var options = {
                hostname: parsedUrl.hostname,
                port: parsedUrl.port,
                path: parsedUrl.pathname,
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Content-Length': requestJson.length
                }
            };

            var webClient = getWebClient(parsedUrl.protocol);

            var dataReceived = "";

            var req = webClient.request(options, (res) => {
                res.on('data', (d) => {
                    dataReceived += d.toString();
                });

                res.on('end', () => {

                    if(logEnabled) {
                        console.log("RESPONSE FROM AUA: " + dataReceived);
                    }
                    try {

                        const response = JSON.parse(dataReceived);

                        if(response.err) {
                            var resp = { err: true, errCode: response.errCode, errMsg: response.errMsg };
                            reject(resp);
                            return resp;
                        }

                        var resp = { err: false, aadhaarResponseCode: response.aadhaarResponseCode, txn: response.txn, uidToken: response.uidToken, 
                            ts: response.ts, 
                            ttl: response.ttl,  poi: response.poi, poa: response.poa, 
                            regionalData: response.regionalData, prn: response.prn, respAsB64: response.resp};

                        resolve(resp);
                        return resp;
                    } catch(e) {
                        var resp = { err: true, errCode: "API101", errMsg: "Error parsing data from AUA Server" };
                        reject(resp);
                        return resp;
                    }
                });
            });

            req.on('error', (e) => {
                if(logEnabled) {
                    console.error("Error Received: " + e);
                }

                var resp = { err: true, errCode: "API101", errMsg: "Error sending request to AUA Server" };
                reject(resp);
                return resp;
            });

            req.write(requestJson);
            req.end();

        } catch(e) {
            if(logEnabled) {
                console.log(e);
            }

            var resp = { err: true, errCode: "API999", errMsg: "Error sending request to AUA Server" };
            reject(resp);
            return resp;
        }
    });
}

function getKycBio(appId, auaServerUrl, apiKey, requestId, uid, consent, pidData, bioType, fmrType, usesOtp, pfr, lr) {
  //  process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
    return new Promise((resolve, reject) => {
        try {
            if(logEnabled) {
                console.log("GetKycBio - RequestId: " + requestId + ", uid: " + uid + ", consent: " + consent + ", pidData: " + pidData 
                    + ", bioType: " + bioType + ", fmrType: " + fmrType + ", usesOtp: " + usesOtp
                    + ", pfr: " + pfr+ ", lr: " + lr);
            }

            var usesBt = '';

            if(bioType === 'IIR') {
                usesBt = 'IIR';
            } else if(fmrType === "0") {
                usesBt = "FMR";
            } else if(fmrType == "1") {
                usesBt = "FIR";
            } else if(fmrType == "2") {
                usesBt = "FMR,FIR";
            }
            else if(fmrType == "3") {
                usesBt = "FID"
            }

            var request = {
                requestType: "ECSRDKycRequest",
                apiKey: apiKey,
                appId: appId,
                appTxnId: requestId,
                consent: consent,
                uid: uid,
                pfr: pfr,
                lr : lr,
                usesOtp: usesOtp,
                usesBio : true,
                usesBt: usesBt,
                rdData: Buffer.from(pidData).toString('base64')
            };

            var requestJson = JSON.stringify(request);

            if(logEnabled) {
                console.log("Request XML is: " + requestJson);
            }

            const parsedUrl = new URL(auaServerUrl);

            var options = {
                hostname: parsedUrl.hostname,
                port: parsedUrl.port,
                path: parsedUrl.pathname,
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Content-Length': requestJson.length
                }
            };

            console.log("OPTIONS",options)

            var webClient = getWebClient(parsedUrl.protocol);  //here

            var dataReceived = "";

            var req = webClient.request(options, (res) => {

                console.log("ERROR INTERNAL",res)
                res.on('data', (d) => {
                    dataReceived += d.toString();
                });

                console.log("Request Options:", options);



                console.log("REQUEST CLIUENT",req)

                res.on('end', () => {

                    if(logEnabled) {
                        console.log("RESPONSE FROM AUA: " + dataReceived);
                    }
                    try {

                        const response = JSON.parse(dataReceived);

                        if(response.err) {
                            var resp = { err: true, errCode: response.errCode, errMsg: response.errMsg };
                            reject(resp);
                            return resp;
                        }

                        var resp = { err: false, aadhaarResponseCode: response.aadhaarResponseCode, txn: response.txn, uidToken: response.uidToken, 
                            ts: response.ts, 
                            ttl: response.ttl,  poi: response.poi, poa: response.poa, 
                            regionalData: response.regionalData, prn: response.prn, respAsB64: response.resp};

                        resolve(resp);
                        return resp;
                    } catch(e) {
                        var resp = { err: true, errCode: "API101", errMsg: "Error parsing data from AUA Server" };
                        reject(resp);
                        return resp;
                    }
                });
            });

            req.on('error', (e) => {
                if(logEnabled) {
                    console.error("Error Received: " + e);
                }

                var resp = { err: true, errCode: "API101", errMsg: "Error sending request to AUA Server" };
                reject(resp);
                return resp;
            });

            req.write(requestJson);
            req.end();

        } catch(e) {
            if(logEnabled) {
                console.log(e);
            }

            var resp = { err: true, errCode: "API999", errMsg: "Error sending request to AUA Server" };
            reject(resp);
            return resp;
        }
    });
}

module.exports.setLog = function(isEnabled) {
    logEnabled = isEnabled;
};

module.exports.generateOtp = async function(appId, auaServerUrl, apiKey, requestId, uid, consent, 
    sendSMS, sendEmail) {

    try {
        return await generateOtp(appId, auaServerUrl, apiKey, requestId, uid, consent, sendSMS, sendEmail);
    } catch(e) {
        if(logEnabled) {
            console.log("RECEIVED ERROR : " + JSON.stringify(e));
        }
        return e;
    }
};

module.exports.getKycOtp = async function (appId, auaServerUrl, apiKey, requestId, uid, consent, otp, otpReqTxnId, pfr, lr) {

    try {
        return await getKycOtp(appId, auaServerUrl, apiKey, requestId, uid, consent, otp, otpReqTxnId, pfr, lr);
    } catch(e) {
        if(logEnabled) {
            console.log("RECEIVED ERROR : " + JSON.stringify(e));
        }
        return e;
    }
}

module.exports.getKycBio = async function (appId, auaServerUrl, apiKey, requestId, uid, consent, pidData, bioType, fmrType, usesOtp, pfr, lr) {

    try {
        return await getKycBio(appId, auaServerUrl, apiKey, requestId, uid, consent, pidData, bioType, fmrType, usesOtp, pfr, lr);
    } catch(e) {
        if(logEnabled) {
            console.log("RECEIVED ERROR : " + JSON.stringify(e));
        }
        return e;
    }
}