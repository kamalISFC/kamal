// Dependenciess
const express       = require('express');
const createError   = require('http-errors');
const morgan        = require('morgan');
const cors          = require('cors');
const helmet = require('helmet');
const { is_authenticated } = require('./middleware/auth');
const {cron_schedule,cron_schedule_AA,test_cron,dmsUploadPending} = require('./worker.js')
const client = require('./redis.js') 
// const {cron_schedule} = require('./worker.js')
// const { is_authenticated, is_super_admin, authenticate_jwt }  =   require('./middleware/auth');
require('dotenv').config();
const { prisma, cacheMiddleware } = require('./middleware/cacheMiddleware');

const cluster = require('cluster');
const os = require('os');
 
 console.log = () => {};
 console.error = () => {};
 
cron_schedule?.start();    // crone scheuler will start

// if (cluster.isMaster) {
//   const numCPUs = os.cpus().length;

//   for (let i = 0; i < numCPUs; i++) {
//       cluster.fork();
//   }

// } else {

//   const pm2ClusterId = process.env.NODE_APP_INSTANCE;
//   console.log(`Worker ${cluster.worker.id} (PM2 Cluster ID: ${pm2ClusterId}) started`);

//   if (pm2ClusterId == process.env.ACTIVECLUSTER) {
//     // test_cron.start();
//     console.log("CRON STARTED")
//   } else {
//     console.log("SKIP CRON")
//   }
// }


// Setup
const app   =   express();
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: false }));
app.use(morgan('dev'));
app.use(cors({
    origin: 'http://localhost:5173',
    //origin: "*",              
    methods: ['*'],
    credentials: true
}));

//prod-updated-latest
app.get('/oauth2/callback', (req, res) => {

  console.log("EXECUTED THE CALLBACK")
  const authorizationCode = req.query.code;

  if (!authorizationCode) {
    return res.status(400).send('Authorization code is missing');
  }

  // console.log('Received code:', authorizationCode);

  res.redirect('http://localhost:5173/'); // or your domain in prod
});

 
// Use Helmet with Content Security Policy configuration
// app.use(
//     helmet.contentSecurityPolicy({
//       directives: {
//         defaultSrc: ["'self'"], // Allow resources only from the same origin
//         scriptSrc: ["'self'", "'unsafe-inline'"], // Configure allowed script sources
//         styleSrc: ["'self'", 'https://fonts.googleapis.com'], // Example for fonts
//         imgSrc: ["'self'", 'data:'], // Allow images from the same origin and inline data
//         connectSrc: ["'self'"], // Configure APIs or external servers
//         fontSrc: ["'self'", 'https://fonts.gstatic.com'], // Fonts source
//         objectSrc: ["'none'"], // Disallow embedding object resources
//       },
//     })
//   );
//app.use(helmet());
 
 
// Use Helmet to set Cross-Origin-Resource-Policy header
// app.use(
//     helmet.crossOriginResourcePolicy({
//       policy: 'same-origin', // Options: 'same-origin', 'same-site', 'cross-origin'
//     })
//   );
 
  app.get('/', (req, res) => {
    res.send('Hello, World with CORP Header!');
  });
 
app.disable('x-powered-by');
 
// Set X-XSS-Protection header manually
app.use((req, res, next) => {
    res.setHeader('X-XSS-Protection', '1; mode=block');
    next();
  });
 
  app.get('/', (req, res) => {
    res.send('Hello, World with X-XSS-Protection!');
  });

  
 
  // Use Helmet to set Referrer-Policy header
// app.use(
//     helmet.referrerPolicy({
//       policy: 'no-referrer', // Options: 'no-referrer', 'strict-origin-when-cross-origin', etc.
//     })
//   );
 
  app.get('/', (req, res) => {
    res.send('Hello, World with Referrer-Policy!');
  });
 
  // Manually set Strict-Transport-Security header
app.use((req, res, next) => {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload');
    next();
  });
 
  app.get('/', (req, res) => {
    res.send('Hello, World with HSTS!');
  });
 
  // Manually set X-Content-Type-Options header
// app.use((req, res, next) => {
//     res.setHeader('X-Content-Type-Options', 'nosniff');
//     next();
//   });
 
  app.get('/', (req, res) => {
    res.send('Hello, World with X-Content-Type-Options!');
  });
 
  // Manually set Permissions-Policy header
// app.use((req, res, next) => {
//     res.setHeader(
//       'Permissions-Policy',
//       'geolocation=(self), microphone=()' // Customize the policy as needed
//     );
//     next();
//   });
 
  // app.get('/', (req, res) => {
  //   res.send('Hello, World with Permissions-Policy!');
  // });
 
  // Manually set the Cross-Origin-Embedder-Policy header
// app.use((req, res, next) => {
//     res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
//     next();
//   });
 
  app.get('/', (req, res) => {
    res.send('Hello, World with COEP Header!');
  });
 
  // Manually set Cross-Origin-Opener-Policy header
// app.use((req, res, next) => {
//     res.setHeader('Cross-Origin-Opener-Policy', 'same-origin'); // Customize the policy as needed
//     next();
//   });
 
  app.get('/', (req, res) => {
    res.send('Hello, World with COOP Header!');
  });


  
// Static
app.use('/static',express.static('public'));

app.use((req, res, next) => {
  // Remove x-frame-options completely (optional safety)
  res.removeHeader("X-Frame-Options");

  // Use CSP to allow iframe embedding from localhost:5173
  // res.setHeader("Content-Security-Policy", "frame-ancestors http://localhost:5173");

  next();
});
 
 
// Entry Point
// app.get('/', async (req, res, next) => {
//     res.send({ message: 'Awesome it works 🏠' });
// });
 
// Apply middleware globally
// prisma.$use(cacheMiddleware);
// API Routers
 
app.use('/api',                         require('./routes/api.route'));
app.use('/api/lead',                     require('./routes/lead.route'));
 
// Special API Routers is_authenticated,
app.use('/api/applicant/cibil',         is_authenticated, require('./routes/cibil.route'));
app.use('/api/applicant/crif',          is_authenticated, require('./routes/crif.route'));
app.use('/api/applicant/crif-highmark',            is_authenticated, require('./routes/highmark.route'));
app.use('/api/lead/bre-101',            is_authenticated, require('./routes/bre100.route'));
app.use('/api/lead/lntbre-101',            is_authenticated, require('./routes/lntbre100.route'));
 
app.use('/api/property',                is_authenticated, require('./routes/property.route'));
app.use('/api/personal',                is_authenticated, require('./routes/personal.route'));
app.use('/api/address',                 is_authenticated, require('./routes/address.route'));
app.use('/api/work-income',             is_authenticated, require('./routes/work-income.route'));
app.use('/api/applicant',               is_authenticated,require('./routes/applicant.route'));  //is_authenticated
app.use('/api/lt-charges',              is_authenticated, require('./routes/lt-charges.route.js'));
app.use('/api/banking',                 is_authenticated, require('./routes/banking.route'));
app.use('/api/reference',               is_authenticated, require('./routes/reference.route'));  //is_authenticated
app.use('/api/follow-up',               is_authenticated, require('./routes/follow-up.route'));
 
app.use('/api/dashboard',               is_authenticated,   require('./routes/dashboard.route'));
 
app.use('/api/ifsc',                    is_authenticated,require('./routes/ifsc.route'));
app.use('/api/doc',                     is_authenticated,require('./routes/upload.route'));  //is_authenticated


 
// Master Routers
app.use('/api/company-list',            is_authenticated,require('./routes/company-list.route'));
 
// AA Bank list Routers
app.use('/api/bank-list',              require('./routes/AABank-list.route'));
// Account Routers
app.use('/api/account',                 require('./routes/user.route'));
 
// EKYC Routers
app.use('/api/ekyc',                      require('./routes/ekyc.route'));  //is_authenticated
 
// OCR Routers
app.use('/api/ocr',                      is_authenticated,require('./routes/ocr.route'));
 
// Admin Routers
 
//is_authenticated,
app.use('/api/admin',                    is_authenticated, require('./routes/admin.route'));
 
 
 
// Helper Routers  
app.use('/api/state-pin',              is_authenticated,require('./routes/statepin.route'));
app.use('/api/csv-push',               is_authenticated,require('./routes/csv-push.route'));
// app.use('/api/session',                require('./routes/session.route'));
 
app.use('/api/session',                is_authenticated,require('./routes/session.route'));
 
// Case Assiging
app.use('/api/case-assign', is_authenticated,require('./routes/caseassign.route'));
 
app.use('/api/colateral-state-pin',    require('./routes/colateralstatepin.route'));
 
app.use('/api/leadsource',              is_authenticated, require('./routes/leadsource.route.js'));
app.use('/api/dsa',                     is_authenticated, require('./routes/dsa.route.js'));
app.use('/api/connector',               is_authenticated, require('./routes/connector.route.js'));
 
app.use('/api/maintenance-configuration',  require('./routes/maintenance-configuration.route.js'))   //  ** VIPUL
 
app.use('/api/bm-remarks',is_authenticated, require('./routes/bmRemarks.route.js'));
app.use('/api/visit',is_authenticated,require('./routes/visit.route.js')); 

app.use('/api/application-form',require('./routes/application_form.js'))


app.post('/api/dms-upload',dmsUploadPending);

 
 
 
// UNEXPECTED ERROR HANDLING ***** AVOID SERVER
 
process.on('unhandledRejection', (error) => {
    console.error('Unhandled Rejection:', error);
 
 
});
 
// Catch uncaught exceptions
process.on('uncaughtException', (error) => {
    console.error('Uncaught Exception:', error);
 
});
 
// app.use('/api/test-active-login', is_authenticated, (req, res, next) => {
//     // Check if it's a GET request
//     if (req.method === 'GET') {
//         res.json({ message: "Dummy response for testing active login" });
//     } else {
//         next();  // if it's not a GET request, pass control to the next middleware/route handler
//     }
// });
 
app.use((err, req, res, next) => {

  console.error("ERROR CON",err);

  console.log("RES header",res)
    if (!res.headersSent) {
        // If the error object contains a `status`, handle it as a custom error
        if (err.status) {
            return res.status(err.status).json({
                success: false,
                message: err.message,
                error_type: err.error_type  // Include the error_type in the response
 
            });
        }
 
        // Handle specific error types (like UnauthorizedError)
        if (err.name === 'UnauthorizedError') {
            return res.status(401).send('Invalid token');
        }
 
        // Log and handle generic errors
        console.error('Error caught by middleware:', err);
        const statusCode = err.status || 500;
        // const errorMessage = process.env.NODE_ENV === 'development' ? err.message : 'Internal Server Error';
 
        const errorMessage = err.message || 'Internal Server Error';

        return res.status(statusCode).json({
            success: false,
            message: errorMessage,
            ...(process.env.NODE_ENV === 'development' && { stack: err.stack })
        });
    } else {
        // Delegate to default handler if headers are already sent
        next(err);
    }
});
 
 
app.use((req, res, next) => {
    if (!res.headersSent) {
        next(createError.NotFound());
    }
});
 
app.use((err, req, res, next) => {
    if (!res.headersSent) {
        res.status(err.status || 500);
        res.send({
            status: err.status || 500,
            message: err.message,
        });
    }
});
 
 
 
 
 
// Port
const PORT  =   process.env.PORT || 8000;
app.listen(PORT, () => console.log(`🚀 @ http://localhost:${PORT}`));
 
