const crypto = require("crypto");
const algorithm = "aes-256-cbc";
require('dotenv').config();
const password = "b2c2e4f6g8i0k2m4o6q8s0u2w4y6A8C" //process.env.CRYPTO_KEY;
const key = crypto.scryptSync(password, "salt", 32);
const iv = Buffer.alloc(16, 0); // Initialization vector.



const encrypt = (text) => {
  if (!text) return "";



  if((
    typeof text === 'string' &&
    /^[0-9a-fA-F]+$/.test(text) &&        // must be hex
    text.length % 2 === 0 &&              // even length
    text.length >= 32                     // typical encrypted strings are longer than 16 bytes (32 hex chars)
  )){
    console.log("returning as it is -",text)
    return text
  }

  const cipher = crypto.createCipheriv(algorithm, key, iv);
  let crypted = cipher.update(text, "utf-8", "hex");
  crypted += cipher.final("hex");
  return crypted;
};

const decryptold = (text) => {
  if (!text) return "";
  const decipher = crypto.createDecipheriv(algorithm, key, iv);
  let decrypted = decipher.update(text, "hex", "utf-8");
  decrypted += decipher.final("utf-8");
  return decrypted;
};

// Helper to check if string looks like hex
const isHex = (str) => {
  return typeof str === "string" && /^[0-9a-fA-F]+$/.test(str) && str.length % 2 === 0;
};


const decrypt = (text) => {
  if (!text) return "";

  try {
    if (!isHex(text)) return text;  // Not encrypted, return as-is

    const decipher = crypto.createDecipheriv(algorithm, key, iv);
    let decrypted = decipher.update(text, "hex", "utf-8");
    decrypted += decipher.final("utf-8");
    return decrypted;
  } catch (error) {
    console.log("ERROR IND", error.message);
    return text; // fallback if decryption fails
  }
};


// const decrypt = (text) => {
//   if (!text) return "";

//   try {
//     const decipher = crypto.createDecipheriv(algorithm, key, iv);
//     let decrypted = decipher.update(text, "hex", "utf-8");
//     decrypted += decipher.final("utf-8");
//     return decrypted;  // If decryption is successful, return decrypted data.
//   } catch (error) {
//     // If there's an error (e.g., not encrypted), return the original text.

//     console.log("ERROR IND",error);
//     return text;
//   }
// };

const eKycApplicantdata = (object) => {

  console.log("OBJECT",object)
  object.first_name = decrypt(object?.first_name);
  object.middle_name = decrypt(object?.middle_name);
  object.last_name = decrypt(object?.last_name);
  object.dob = decrypt(object?.date_of_birth);
  object.date_of_birth = decrypt(object?.date_of_birth);
  object.ekyc_data = eKycdata(object?.ekyc_data);
  return object;
};
const eKycdata = (object) => {
  object.name=decrypt(object?.poi?.name);
  object.poi.dob=decrypt(object?.poi?.dob);
  object.poi.gender=decrypt(object?.poi?.gender);
  object.poa.co=decrypt(object?.poa?.co);
  object.poa.house=decrypt(object?.poa?.house);
  object.poa.street=decrypt(object?.poa?.street);
  object.poa.loc=decrypt(object?.poa?.loc);
  object.poa.vtc=decrypt(object?.poa?.vtc);
  object.poa.dist=decrypt(object?.poa?.dist);
  object.poa.subdist=decrypt(object?.poa?.subdist);
  object.poa.state=decrypt(object?.poa?.state);
  object.poa.pc=decrypt( object?.poa?.pc);
  object.poa.country=decrypt(object?.poa?.country);

  object.regionalData.co=decrypt(object?.regionalData?.co);
  object.regionalData.house=decrypt(object?.regionalData?.house);
  object.regionalData.street=decrypt(object.regionalData.street);
  object.regionalData.loc=decrypt(object.regionalData.loc);
  object.regionalData.vtc=decrypt(object.regionalData.vtc);
  object.regionalData.dist=decrypt(object.regionalData.dist);
  object.regionalData.subdist=decrypt(object.regionalData.subdist);
  object.regionalData.name=decrypt(object.regionalData.name);
  object.regionalData.state=decrypt(object.regionalData.state);
  object.regionalData.pc=decrypt( object.regionalData.pc);
  object.regionalData.country=decrypt(object.regionalData.country);
  //object.poi.photo=null;
  object.prn.data=null;
  object.respAsB64=null;
  return object;
}

const eKycPersonaldata = (object) => {

  object.first_name = decrypt(object?.first_name);
  object.middle_name = decrypt(object?.middle_name);
  object.last_name = decrypt(object?.last_name);
  object.date_of_birth=decrypt(object?.date_of_birth);
  object.gender = decrypt(object?.gender);
  object.name_as_per_aadhar = decrypt(object?.name_as_per_aadhar);

  return object;
};

const eKycAddressdata = (object) => {
  object.current_flat_no_building_name = decrypt(
    object?.current_flat_no_building_name
  );
  object.current_street_area_locality = decrypt(
    object?.current_street_area_locality
  );
  object.current_town = decrypt(object?.current_town);
  object.current_landmark = decrypt(object?.current_landmark);
  object.current_pincode = decrypt(object?.current_pincode);
  object.current_city = decrypt(object?.current_city);
  object.current_state = decrypt(object?.current_state);

  object.additional_flat_no_building_name = decrypt(object.additional_flat_no_building_name);
  object.additional_street_area_locality = decrypt(object.additional_street_area_locality);
  object.additional_town = decrypt(object.additional_town);
  object.additional_landmark = decrypt(object.additional_landmark);
  object.additional_pincode = decrypt(object.additional_pincode);
  object.additional_city = decrypt(object.additional_city);
  object.additional_state = decrypt(object.additional_state);
  

  return object;
};
// const encrypteditdata = (object) => {
//     console.log('Inside Encrypted EKYC encrypteditdata');
//   if (object?.first_name) {
//     object.first_name = encrypt(object.first_name);
//   }
//   if (object?.last_name) {
//     object.last_name = encrypt(object.last_name);
//   }
//   if (object?.gender) {
//     object.gender = encrypt(object.gender);
//   }
//   if (object?.name_as_per_aadhar) {
//     object.name_as_per_aadhar = encrypt(object.name_as_per_aadhar);
//   }

//   if (object?.current_flat_no_building_name) {
//     object.current_flat_no_building_name = encrypt(
//       object.current_flat_no_building_name
//     );
//   }

//   if (object?.current_street_area_locality) {
//     object.current_street_area_locality = encrypt(
//       object.current_street_area_locality
//     );
//   }
//   if (object?.current_town) {
//     object.current_town = encrypt(object.current_town);
//   }
//   if (object?.current_landmark) {
//     object.current_landmark = encrypt(object.current_landmark);
//   }
//   if (object?.current_pincode) {
//     object.current_pincode = encrypt(object.current_pincode);
//   }
//   if (object?.current_city) {
//     object.current_city = encrypt(object.current_city);
//   }
//   if (object?.current_state) {
//     object.current_state = encrypt(object.current_state);
//   }

//   return object;
// };

const encrypteditdata = (object) => {
  console.log('Inside Encrypted EKYC encrypteditdata');

  const shouldEncrypt = (value) => value !== undefined && value !== null && value !== ''; // Check for null, undefined, and empty strings
  
  if (shouldEncrypt(object?.first_name)) {
    object.first_name = encrypt(object.first_name);
  }
  if (shouldEncrypt(object?.last_name)) {
    object.last_name = encrypt(object.last_name);
  }
  if (shouldEncrypt(object?.gender)) {
    object.gender = encrypt(object.gender);
  }
  if (shouldEncrypt(object?.date_of_birth)) {
    object.date_of_birth = encrypt(object.date_of_birth);
  }
  if (shouldEncrypt(object?.name_as_per_aadhar)) {
    object.name_as_per_aadhar = encrypt(object.name_as_per_aadhar);
  }
  if (shouldEncrypt(object?.current_flat_no_building_name)) {
    object.current_flat_no_building_name = encrypt(object.current_flat_no_building_name);
  }
  if (shouldEncrypt(object?.current_street_area_locality)) {
    object.current_street_area_locality = encrypt(object.current_street_area_locality);
  }
  if (shouldEncrypt(object?.current_town)) {
    object.current_town = encrypt(object.current_town);
  }
  if (shouldEncrypt(object?.current_landmark)) {
    object.current_landmark = encrypt(object.current_landmark);
  }
  if (shouldEncrypt(object?.current_pincode)) {
    object.current_pincode = encrypt(object.current_pincode);
  }
  if (shouldEncrypt(object?.current_city)) {
    object.current_city = encrypt(object.current_city);
  }
  if (shouldEncrypt(object?.current_state)) {
    object.current_state = encrypt(object.current_state);
  }
  if (shouldEncrypt(object?.additional_flat_no_building_name)) {
    object.additional_flat_no_building_name = encrypt(object.additional_flat_no_building_name);
  }
  if (shouldEncrypt(object?.additional_street_area_locality)) {
    object.additional_street_area_locality = encrypt(object.additional_street_area_locality);
  }
  if (shouldEncrypt(object?.additional_town)) {
    object.additional_town = encrypt(object.additional_town);
  }
  if (shouldEncrypt(object?.additional_landmark)) {
    object.additional_landmark = encrypt(object.additional_landmark);
  }
  if (shouldEncrypt(object?.additional_pincode)) {
    object.additional_pincode = encrypt(object.additional_pincode);
  }
  if (shouldEncrypt(object?.additional_city)) {
    object.additional_city = encrypt(object.additional_city);
  }
  if (shouldEncrypt(object?.additional_state)) {
    object.additional_state = encrypt(object.additional_state);
  }

  return object;
};


// function sanitize & decrypt ekyc response

function isEncrypted(value) {
    return typeof value === 'string' && (
        /^[a-f0-9]{32,}$/i.test(value) || // Hex string
        /^[a-zA-Z0-9/+]{40,}={0,2}$/.test(value) // Base64-looking string
    );
}

function sanitize_ekyc(object) {

    if (!object || typeof object !== 'object') return object;


    let newObj = {};

    const keys = Object.keys(object);

    if(keys?.length == 0) return object;


    for(const key of keys){

        const value = object[key];
        if (typeof value === 'string' && isEncrypted(value)) {
            try {
                newObj[key] = decrypt(value);
            } catch (err) {
                console.error(`Decryption failed for key "${key}" with value "${value}"`);
                newObj[key] = value;
            }
        } else {
            newObj[key] = value;
        }

    }

    return newObj;

}


module.exports = {
  encrypt,
  decrypt,
  eKycApplicantdata,
  eKycPersonaldata,
  eKycAddressdata,
  encrypteditdata,
  sanitize_ekyc,
  isEncrypted
};