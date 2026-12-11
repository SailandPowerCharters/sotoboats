"use strict";
const PILOT_ID = "1462573000281322";
function accounts(env=process.env) {
 const result = {pilot:{id:PILOT_ID,token:env.WHATSAPP_ACCESS_TOKEN,enabled:env.WHATSAPP_HQ_PILOT==="true" && env.WHATSAPP_PHONE_NUMBER_ID===PILOT_ID}};
 const seen = new Set([PILOT_ID]);
 for(const [key,prefix] of [["sp","WHATSAPP_SP"],["soto","WHATSAPP_SOTO"]]){
   const id=env[prefix+"_PHONE_ID"];
   const valid=typeof id==="string" && /^\d{5,30}$/.test(id) && !seen.has(id);
   if(valid)seen.add(id);
   // No live sending for additional accounts in this release.
   result[key]={id:valid?id:null,token:null,enabled:false};
 }
 return result;
}
function pilotRoute(account, env=process.env){
 if(account!==undefined && account!=="pilot")return null;
 const route=accounts(env).pilot;
 return route.enabled?route:null;
}
module.exports={accounts,pilotRoute,PILOT_ID};
