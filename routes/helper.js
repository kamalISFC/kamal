 // global function to structure responsed ie - dl,voter,pan,uan..etc


 const sanitizeResponse = (data,type) => {

    let safeData = (typeof data === 'object' && data !== null) ? {...data} : {};

    const defaultDL = {
        dob: "",
        name: "",
        state: "",
        address: "",
        validity: {},
        dl_number: "",
        issue_date: "",
        blood_group: "",
        cov_details: [],
      };

      const defaultVoter = {
            "id": "",
            "age": "",
            "dob":"",
            "name": "",
            "ac_no":"",
            "state":"",
            "gender":"",
            "ac_name":"",
            "epic_no":"",
            "name_v1":"",
            "name_v2":"",
            "name_v3":"",
            "pc_name":"",
            "part_no": "",
            "ps_name":"",
            "st_code":"",
            "district": "",
            "house_no":"",
            "rln_name": "",
            "rln_type": "",
            "part_name":"",
            "section_no":"",
      }
      

      const defaultPan = {
        "dob": "",
        "pan": "",
        "name": "",
        "fathername": "",
        "pan_status": "",
        "errormessage": "",
        "response_Code": "",
        "seeding_status": ""
      }

      const defaultUAN = {
        "remark":"",
        "summary":{},
        "employers":[],
        "personalDetails":{}
      }

      const defaultGST = {
        "ctb":"",
        "ctj":"",
        "dty":"",
        "gti":"",
        "mbr":[],
        "nba":[],
        "ppr":"",
        "stj":"",
        "sts":"",
        "cxdt":"",
        "lgnm":"",
        "rgdt":"",
        "adadr":[],
        "cmpRt":"",
        "ctjCd":"",
        "gstin":"",
        "gtiFY":"",
        "pradr":{},
        "stjCd":"",
        "ntcrbs":"",
        "bzsdtls":[],
        "canFlag":"",
        "lstupdt":"",
        "bzgddtls":[],
        "compDetl":"",
        "tradeNam":"",
        "adhrVFlag":"",
        "contacted":{},
        "ekycVFlag":"",
        "aggreTurnOver":"",
        "einvoiceStatus":"",
        "aggreTurnOverFY":"",
        "mandatedeInvoice":"",
        "percentTaxInCash":"",
        "percentTaxInCashFY":""
      }

      const defaultDedupe = {
        "Dedupe_client_id": "",
        "Dedupe_Match_Type": "",
        "Dedupe_DPD_History": "",
        "Dedupe_Loan_Status": "",
        "Dedupe_loan_number": "",
        "Dedupe_Customer_Type": ""
      }

    let obj;

    switch(type){
        case('dl'):

        obj = {...defaultDL,...safeData};
        break;
        
        case("voter"):
    
        obj = {...defaultVoter,...safeData}
        break;

        case("pan"):

        obj = {...defaultPan,...safeData};

        break;

        case("uan"):

        obj = {...defaultUAN,...safeData};
        break;

        case("gst"):
        obj = {...defaultGST,...safeData}
        break;

        case("dedupe"):
        obj = {...defaultDedupe,...safeData}
    }

    return obj;


}

module.exports = {sanitizeResponse};
