"use strict";
const {authorised}=require("./whatsapp-hq-gateway");
const {PILOT_ID}=require("./whatsapp-accounts");
const WABA="29430266059974459", NAME="soto_booking_confirmation";
const HEADER="Your charter is confirmed!";
async function verify(env,fetchImpl) {
  const version=env.WHATSAPP_GRAPH_VERSION, token=env.WHATSAPP_ACCESS_TOKEN;
  if(!/^v\d+\.\d+$/.test(version||"") || !token) throw Error("Configuration missing");
  const language=env.WHATSAPP_TEMPLATE_PILOT_LANGUAGE;
  if(!["en","en_US","en_GB"].includes(language)) throw Error("Language missing");
  async function pages(edge,fields){
    const rows=[], seen=new Set();let after="";
    for(let i=0;i<20;i++){
      const params=new URLSearchParams({fields,limit:"100"});
      if(after)params.set("after",after);
      const response=await fetchImpl("https://graph.facebook.com/"+version+"/"+WABA+"/"+edge+"?"+params,{headers:{Authorization:"Bearer "+token},redirect:"error",signal:AbortSignal.timeout(10000)});
      if(!response.ok)throw Error("Lookup unavailable");
      const data=await response.json();
      if(!Array.isArray(data.data))throw Error("Invalid lookup");
      rows.push(...data.data);
      if(!data.paging?.next)return rows;
      after=data.paging?.cursors?.after;
      if(typeof after!=="string"||!after||seen.has(after))throw Error("Incomplete lookup");
      seen.add(after);
    }
    throw Error("Lookup page limit");
  }
  if((await pages("phone_numbers","id")).filter(p=>p.id===PILOT_ID).length!==1)throw Error("Pilot sender mismatch");
  const matches=(await pages("message_templates","name,status,language,category,components")).filter(t=>t.name===NAME&&t.language===language);
  if(matches.length!==1)throw Error("Template ambiguous");
  const t=matches[0];
  if(t.status!=="APPROVED"||t.category!=="UTILITY"||!Array.isArray(t.components)||t.components.length!==2)throw Error("Template not approved");
  const h=t.components.find(c=>c.type==="HEADER"), b=t.components.find(c=>c.type==="BODY");
  if(h?.format!=="TEXT"||h.text!==HEADER||typeof b?.text!=="string")throw Error("Template components mismatch");
  const matchesVars=[...b.text.matchAll(/\{\{(\d+)\}\}/g)].map(m=>m[1]);
  if(matchesVars.join(",")!=="1,2,3,4,5,6,7,8,9"||(b.text.match(/\{\{/g)||[]).length!==9||(b.text.match(/\}\}/g)||[]).length!==9)throw Error("Template placeholders mismatch");
  return language;
}
function gateway(pool,env=process.env,fetchImpl=globalThis.fetch){
  return async(req,res)=>{
    if(env.WHATSAPP_TEMPLATE_PILOT_ENABLED!=="true"||env.WHATSAPP_HQ_PILOT!=="true"||env.WHATSAPP_SEND_ENABLED!=="false"||env.WHATSAPP_PHONE_NUMBER_ID!==PILOT_ID||env.WHATSAPP_TEMPLATE_PILOT_WABA_ID!==WABA||!pool)return res.sendStatus(503);
    if(!authorised(req.get("authorization"),env.WHATSAPP_HQ_SHARED_SECRET))return res.sendStatus(401);
    const body=req.body||{}, id=body.request_id, recipient=env.WHATSAPP_TEMPLATE_PILOT_RECIPIENT;
    if(Object.keys(body).length!==1||typeof id!=="string"||!/^[a-f0-9]{32}$/.test(id)||!/^[1-9][0-9]{6,14}$/.test(recipient||""))return res.sendStatus(400);
    try{
      const language=await verify(env,fetchImpl);
      await pool.query("CREATE TABLE IF NOT EXISTS whatsapp_template_pilot (slot TEXT PRIMARY KEY, request_id TEXT UNIQUE NOT NULL, status TEXT NOT NULL, message_id TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now())");
      const claim=await pool.query("INSERT INTO whatsapp_template_pilot(slot,request_id,status) VALUES('first_confirmation',$1,'reserved') ON CONFLICT DO NOTHING RETURNING request_id",[id]);
      if(!claim.rowCount)return res.sendStatus(409);
      try{
        const response=await fetchImpl("https://graph.facebook.com/"+env.WHATSAPP_GRAPH_VERSION+"/"+PILOT_ID+"/messages",{method:"POST",headers:{Authorization:"Bearer "+env.WHATSAPP_ACCESS_TOKEN,"Content-Type":"application/json"},redirect:"error",signal:AbortSignal.timeout(15000),body:JSON.stringify({messaging_product:"whatsapp",to:recipient,type:"template",template:{name:NAME,language:{code:language},components:[{type:"body",parameters:Array.from({length:9},(_,i)=>({type:"text",text:"TEST "+(i+1)}))}]}})});
        if(!response.ok)throw Error("Send unavailable");
        const data=await response.json(), mid=data.messages?.[0]?.id;
        if(data.messages?.length!==1||typeof mid!=="string"||!/^wamid\.[A-Za-z0-9_+/=-]{1,512}$/.test(mid))throw Error("Missing message ID");
        await pool.query("UPDATE whatsapp_template_pilot SET status='accepted',message_id=$2 WHERE request_id=$1",[id,mid]);
        return res.json({status:"accepted",message_id:mid});
      }catch{
        await pool.query("UPDATE whatsapp_template_pilot SET status='uncertain' WHERE request_id=$1",[id]);
        return res.status(502).json({status:"uncertain"});
      }
    }catch{return res.sendStatus(503);}
  };
}
module.exports={gateway,verify};
