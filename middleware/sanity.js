// Example of sensitive data keys that should be sanitized by default
const default_sensitive_keys = [
    'password'                          , 
    'reset_password_otp'                ,
    'reset_password_otp_send_on'        ,
    'reset_password_otp_fail_count'     ,
    'reset_password_otp_fail_release'   ,
    'reset_password_otp_meta'           ,
    'reset_password_otp_log'            ,
    'reset_password_secret'             ,
    'otp'                               ,
    'otp_send_on'                       ,
    'otp_fail_count'                    ,
    'otp_fail_release'                  ,
    'otp_meta'                          ,
    'otp_template'                      ,
    'password_set_on'                   ,
    'password_fail_count'               ,
    'previous_passwords'                ,
    'geo_lat'                           ,      
    'geo_long'                          ,
    'device_details'                    ,
];

// Special mappings for endpoints that allow certain sensitive data
// Format: 'METHOD /endpoint': ['allowed_key_1', 'allowed_key_2']
const endpoint_mappings = {
    'POST /api/user/login': [], // Example: Allow 'otp' in response for login
    'GET /api/user/profile': [] // Example: Do not allow any sensitive keys in the profile
};

// Helper function to recursively sanitize response data
const recursively_sanitize = (obj, keysToRemove) => {
    Object.keys(obj).forEach(key => {
        if (keysToRemove.includes(key)) {
            delete obj[key];
        } else if (obj[key] && typeof obj[key] === 'object') {
            recursively_sanitize(obj[key], keysToRemove);
        }
    });
};

// Middleware to sanitize response based on endpoint and method
const sanitize_response_middleware = (req, res, next) => {
    const old_send = res.send;
    res.send = function (data) {
        let response = typeof data === 'object' ? data : JSON.parse(data);
        const endpoint_key = `${req.method} ${req.path}`;
        const allowed_keys = endpoint_mappings[endpoint_key] || [];
        const keys_to_remove = default_sensitive_keys.filter(key => !allowed_keys.includes(key));

        // Apply recursive sanitization
        recursively_sanitize(response, keys_to_remove);

        arguments[0] = JSON.stringify(response);
        old_send.apply(res, arguments);
    };
    next();
};


module.exports = { sanitize_response_middleware };


