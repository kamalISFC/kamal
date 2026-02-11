const jwt           =   require('jsonwebtoken');
const expressJwt    =   require('express-jwt');

// Prisma
const { PrismaClient }  =   require('@prisma/client')
const prisma            =   new PrismaClient();

const{decrypt} = require('../routes/crypto_ext')

// HTTP status code constants for better readability
const HTTP_UNAUTHORIZED =   401;
const HTTP_FORBIDDEN    =   403;


function normalizeIp(ip) {
    if (!ip) return '';
    if (ip === '::1') return '127.0.0.1'; // localhost
    if (ip.startsWith('::ffff:')) return ip.substring(7); // IPv4-mapped IPv6
    return ip;
  }


// Middleware to check if the user is authenticated
const is_authenticated = async (req, res, next) => {
    const JWT_SECRET    =   process.env.JWT_SECRET; 
    
    // Extract the JWT from the request headers
    let token         =   req.headers.authorization;
    if(token===undefined){
        token=req?.body?.headers?.authorization;
    }


    console.log(" I AM TOKEN EXTRACTED",token)

    // If no JWT is provided, return unauthorized status
    if (!token) 
        return res.sendStatus(HTTP_UNAUTHORIZED);
    


    // decrypt the token before verification & assign the user accordingly;

    token = decrypt(token)?.trim();

    console.log("DECRYPTED",token)

    console.log("PART COUNT:", token.split('.').length);


    // Verify the JWT
    jwt.verify(token, JWT_SECRET, async (err, user) => {
        // Handle JWT errors
        if (err) {

            console.log("ERROR TRIGERRED",err)
            // If the JWT is expired
            if (err.message === 'jwt expired') {
                try {
                    // Update all active sessions for the user to reflect token expiration
                    await prisma.Session.updateMany({
                        where: {
                            token: token,
                            logged_out_at: null
                        },
                        data: {
                            logged_out_at: new Date(),
                            logout_via: "Token Expired"
                        }
                    });
                    // Notify the client about the token expiration
                    res.status(HTTP_FORBIDDEN).json({ message: 'Token Expired you are now auto logged out.', error: err });
                } catch (dbError) {
                    // Handle potential database errors
                    return res.status(500).json({ message: 'Internal server error.' });
                }
            } else {
                // For other JWT errors, return forbidden status
                return res.status(HTTP_FORBIDDEN).json({ message: 'The token you have sent is incorrect.', error: err });
            }
        } else {
            try {
                // check ip of the token issued to and compare with the request IP;

                const clientIp = req.headers['x-forwarded-for'] ? req.headers['x-forwarded-for'].split(',')[0] : req.connection.remoteAddress;
                // let ipv4ClientIp = clientIp === '::1' ? '127.0.0.1' : clientIp;  // Replace ::1 with 127.0.0.1;


                // if(ipv4ClientIp?.startsWith("::ffff:")){
                //     ipv4ClientIp = ipv4ClientIp?.substring(7)
                // }

                user.ip = normalizeIp(user?.ip);

                let ipv4ClientIp = normalizeIp(clientIp)



                console.log("USER IP",user.ip);

                console.log("request IP",ipv4ClientIp)

    // Verify if the IP in the token matches the current IP
    //if (user.ip !== ipv4ClientIp) {
    //  return res.status(HTTP_FORBIDDEN).json({ message: 'Token does not match the request IP' });
    //}
    //             // Check if the JWT corresponds to a logged-out session
                const sessions = await prisma.Session.findMany({
                    where: {
                        token: token
                    }
                });

                // If the JWT corresponds to a logged-out session, return forbidden status
                if (sessions.length > 0 && sessions[0].logged_out_at !== null) {
                    return res.status(HTTP_FORBIDDEN).json({ message: 'The token you have sent is expired.', error: err });
                }

                // If the JWT is not in the session table or has a logged_out_at value of null, proceed
                if (sessions.length === 0 || (sessions.length > 0 && sessions[0].logged_out_at === null)) {


                    // Attach the user payload to the request object for subsequent middlewares or route handlers
                    req.user = user;
                    req.user_details = await prisma.User.findFirst({
                        where: {
                            id: user.id
                        }
                    });

                    // if user.is_active is false then return forbidden status
                    if (!req.user_details.is_active) 
                        return res.status(HTTP_FORBIDDEN).json({ message: 'Your account is deactivated.', error: err });
                    
                    // Attach the user payload to the request object for subsequent middlewares or route handlers
                    req.user = user;
                    req.session = sessions[0];
                    next();
                }
            } catch (dbError) {
                // Handle potential database errors
                return res.status(500).json({ message: 'Internal server error.', error: dbError });
            }
        }
    });
}


const is_super_admin = (req, res, next) => {
    if (req.user && req.user_details.role === 'Super Admin') {
        next();
    } else {
        res.sendStatus(403);
    }
}

const is_admin = (req, res, next) => {
    if (req.user && req.user_details.role === 'Admin') {
        next();
    } else {
        res.sendStatus(403);
    }
}

const is_admin_or_super_admin = (req, res, next) => {
    if (req.user && (req.user_details.role === 'Admin' || req.user_details.role === 'Super Admin')) {
        next();
    } else {
        res.sendStatus(403);
    }
}

// Middleware for logging request and response
const logger_middleware = async (req, res, next) => {
    const start = Date.now();
    const { method, url } = req;

    // To capture the response status, we wrap the original res.send method
    const originalSend = res.send.bind(res);
    res.send = async (body) => {
        const duration = Date.now() - start;
        const { statusCode }    = res;
        const req_user          = req.user ? req.user : null;
        const req_user_detail   = req.user_details ? req.user_details : null;
        const old_object        = res.old_object ? res.old_object : null;
        const new_object        = res.new_object ? res.new_object : null;
        
        // Get Ip address from req

        // Log the request and response details
        await prisma.ActivityLogger.create({
            data: {
                endpoint: url,
                method: method,
                dump: {
                    old_object: old_object,
                    new_object: new_object,
                    ip_address: req.headers['x-forwarded-for']?.split(',').shift() || req.ip || req.connection.remoteAddress, // Added IP address here
                    request: {
                        headers: req.headers,
                        query: req.query,
                        params: req.params,
                        body: req.body,
                        user: req_user,
                        user_detail: req_user_detail,
                        // Include other relevant request properties here
                    },
                    response: {
                        statusCode: statusCode,
                        body: body,
                        // Include other relevant response properties here
                        duration: `${duration}ms`,
                    },
                },
            },
        });

        // Continue with the original send
        return originalSend(body);
    };

    next();
};

const user_logger_middleware = async (req, res, next) => {

    try{
    const start = Date.now();
    const { method, url } = req;

    // To capture the response status, we wrap the original res.send method
    const originalSend = res.send.bind(res);
    res.send = async (body) => {
        const duration = Date.now() - start;
        const { statusCode }    = res;
        const req_user          = req.user ? req.user : null;
        const req_user_detail   = req.user_details ? req.user_details : null;
        const req_username      =   req.username ? req.username : null;
        
        // Get Ip address from req

        


        // Log the request and response details
        await prisma.UserLogger.create({
            data: {
                endpoint: url,
                method: method,
                dump: {
                    request: {
                        headers: req.headers,
                        query: req.query,
                        params: req.params,
                        username: req_username,
                        user: req_user,
                        user_detail: req_user_detail,
                    },
                    response: {
                        statusCode: statusCode,
                        duration: `${duration}ms`,
                    },
                },
            },
        });

        // Continue with the original send
        return originalSend(body);
    };

}

catch(err){

    console.log("ERROR LOGGING",err)
}

    next();
};


module.exports = { is_authenticated, is_super_admin, is_admin, is_admin_or_super_admin, logger_middleware, user_logger_middleware };


