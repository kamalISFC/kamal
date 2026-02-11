const express = require('express');
const router = express.Router();
const { S3Client, PutObjectCommand, GetObjectCommand } = require('@aws-sdk/client-s3');
const { decrypt } = require('./crypto_ext');
const zlib = require('zlib');




router.use(express.json())



const s3Client = new S3Client({
    region: process.env.S3_REGION,
    credentials: {
        accessKeyId: process.env.S3_ACCESS_KEY_ID,
        secretAccessKey: process.env.S3_SECRET_ACCESS_KEY
    }
});

router.get('/',async (req,res,next)=> {

    try{

        let splitted = req.originalUrl.split('?');

        let id = splitted?.[splitted?.length - 1]

        if(!id) throw new Error("Missing ID in Params");

        if(id?.[0] == '?') id = id?.slice(1,id?.length)

        console.log("ID ENC",typeof(id))


        const Hashids = require('hashids');
        const hashids = new Hashids('my-salt', 12);

        const base64Dec = Buffer.from(id,"base64").toString("utf8");


        id = hashids.decode(base64Dec);



        // retirieve HTML and send it to user

        const applicant = await prisma.ApplicantDetail.findUnique({
            where:{
                id:Number(id)
            }
        })

        if(!applicant || !applicant?.form_html?.length) throw new Error("Error Finding Applicant");



        let html = applicant?.form_html;

          // Decode base64 to buffer
  const buffer = Buffer.from(html, 'base64');

  // Decompress GZIP
  const decompressed = zlib.gunzipSync(buffer).toString('utf-8');



        

        // Set content type and send
res.setHeader("Content-Type", "text/html");
res.send(decompressed);





// res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
// res.setHeader('Pragma', 'no-cache');
// res.setHeader('Expires', '0');
// res.setHeader('Content-Type', 'application/pdf');
// res.setHeader('Content-Disposition', 'inline');
// res.send(objectData); // <-- raw PDF buffer

// res.setHeader('Content-Type', 'application/pdf');
// res.setHeader('Content-Disposition', 'inline; filename="application.pdf"');
// res.setHeader('Content-Length', objectData.length);
// res.setHeader('Access-Control-Allow-Origin', 'http://localhost:5173');
// res.setHeader('Cross-Origin-Embedder-Policy', 'unsafe-none');
// res.setHeader('Cross-Origin-Opener-Policy', 'unsafe-none');


// res.send(objectData);

    }

    catch(err){

        console.log("ERROR RETRIEVING FORM",err)

    }
});


module.exports = router;
