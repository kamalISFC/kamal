

const axios = require('axios');

const imonitertokengeneration = async () => {
    const url_token_url = process.env.IMONITER_TOKEN_URL?.trim();
    
    if (!url_token_url) {
        throw new Error('IMONITER_TOKEN_URL is not defined');
    }

    try {
        const resp = await axios.post(url_token_url, {});
        return resp?.data?.secretCode?.bearerToken;
    } catch (error) {
        console.error('Error in Create Token Function:', error.message);
        throw error;
    }
};
const insertdataimoniter = async (tablename, data) => {
    
    const url = `${process.env.IMONITER_API_BASE}/${tablename}`;
    return true;
    
    console.log("iMoniter URL:", url);

    try {
        const auth_token = await imonitertokengeneration();
        const headers = {
            'Content-Type': 'application/json',
            ...(auth_token ? { Authorization: `Bearer ${auth_token}` } : {})
        };

        const response = await axios.post(url, data, { headers });
        
        console.log("response send to imoniter", response.data);
        return true;
        
    } catch (error) {
        console.error('Error inserting data to imoniter:', error.message);
        throw error;
    }
}

module.exports = { insertdataimoniter };

