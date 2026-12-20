"use strict";
const crypto = require("node:crypto");
const {sendMessage} = require("./whatsapp");
const {controlledReplyRoute,PILOT_ID:PHONE_ID} = require("./whatsapp-accounts");
const TEST_EVENT = "7e3e145055a78ae28119a5e4c21a66f4b27affcc279d7d0781bdcde90e879eae";
function authorised(header, secret) {
  if (typeof secret !== "string" || secret.length < 32 || typeof header !== "string") return false;
  const a = Buffer.from(header), b = Buffer.from("Bearer " + secret);
  return a.length === b.length && crypto.timingSafeEqual(a,b);
}
function eligible(rows, phone, now = Date.now(), phoneId = PHONE_ID) {
  for (const row of rows) {
    for (const e of row.payload?.entry || []) for (const c of e.changes || []) {
      if(c.field !== "messages" || c.value?.metadata?.phone_number_id !== phoneId) continue;
      for(const m of c.value.messages || []) {
        const time = Number(m.timestamp)*1000;
        if(m.from === phone && m.id && Number.isFinite(time) && time <= now && now-time < 24*3600000) return true;
      }
    }
  }
  return false;
}
function gateway(pool, env=process.env, send=sendMessage) {
 return async (req,res) => {
  if(env.WHATSAPP_SEND_ENABLED !== "false" || !pool) return res.sendStatus(503);
  if(!authorised(req.get("authorization"),env.WHATSAPP_HQ_SHARED_SECRET)) return res.sendStatus(401);
  const {recipient,body,request_id,account}=req.body || {};
  const accountKey = account === undefined ? "pilot" : account;
  if (accountKey === "pilot" && (env.WHATSAPP_HQ_PILOT !== "true" || env.WHATSAPP_PHONE_NUMBER_ID !== PHONE_ID)) return res.sendStatus(503);
  const route=controlledReplyRoute(accountKey,env);
  if(!route) return res.sendStatus(403);
  if(typeof recipient !== "string" || !/^\d{7,15}$/.test(recipient) || typeof body !== "string" || !body.trim() || body.length>2000 || typeof request_id !== "string" || !/^[a-f0-9]{32}$/.test(request_id)) return res.sendStatus(400);
  try {
   if (accountKey === "pilot") {
    const original=await pool.query("SELECT payload FROM whatsapp_webhook_events WHERE event_key=$1",[TEST_EVENT]);
    const v=original.rows[0]?.payload?.entry?.[0]?.changes?.[0]?.value;
    const m=v?.messages?.[0];
    if(v?.metadata?.phone_number_id!==route.id || m?.text?.body!=="Hello Rach testing" || m?.from!==recipient) return res.sendStatus(403);
  } else if (!route.liveSend && recipient !== route.recipient) {
    return res.sendStatus(403);
}
   const recent=await pool.query("SELECT payload FROM whatsapp_webhook_events WHERE received_at > now() - interval '24 hours' ORDER BY received_at DESC LIMIT 2000");
   if(!eligible(recent.rows,recipient,Date.now(),route.id)) return res.status(409).json({error:"Reply window closed"});
   await pool.query("CREATE TABLE IF NOT EXISTS whatsapp_hq_outgoing (request_id TEXT PRIMARY KEY, recipient TEXT NOT NULL, body TEXT NOT NULL, attempted_at TIMESTAMPTZ NOT NULL DEFAULT now(), result TEXT NOT NULL, message_id TEXT, account_key TEXT NOT NULL DEFAULT 'pilot', phone_number_id TEXT)");
   await pool.query("ALTER TABLE whatsapp_hq_outgoing ADD COLUMN IF NOT EXISTS account_key TEXT NOT NULL DEFAULT 'pilot', ADD COLUMN IF NOT EXISTS phone_number_id TEXT");
   const claim=await pool.query("INSERT INTO whatsapp_hq_outgoing(request_id,recipient,body,result,account_key,phone_number_id) VALUES($1,$2,$3,'claimed',$4,$5) ON CONFLICT DO NOTHING RETURNING request_id",[request_id,recipient,body.trim(),accountKey,route.id]);
   if(!claim.rowCount) return res.status(409).json({error:"Already attempted; refresh history"});
   try {
    const result=await send({to:recipient,type:"text",text:{body:body.trim()}},{env:{...env,WHATSAPP_PHONE_NUMBER_ID:route.id,WHATSAPP_ACCESS_TOKEN:route.token,WHATSAPP_SEND_ENABLED:"true"}});
    const id=result?.messages?.[0]?.id;
    if(typeof id!=="string" || !id) throw Error("Missing message ID");
    await pool.query("UPDATE whatsapp_hq_outgoing SET result='accepted',message_id=$2 WHERE request_id=$1",[request_id,id]);
    return res.json({ok:true});
  }catch(err){
    console.error("WhatsApp HQ send failure:", {
        account: accountKey,
        requestId: request_id,
        errorName: err?.name,
        errorCode: err?.cause?.code || err?.code,
        errorType: err?.name === "TimeoutError"
            ? "timeout"
            : "send_or_recording_failure"
    });

    await pool.query("UPDATE whatsapp_hq_outgoing SET result='failed_or_unknown' WHERE request_id=$1",[request_id]);
    return res.status(502).json({error:"Send failed or uncertain; check phone before retrying"});
   }
  }catch{return res.sendStatus(503);}
 };
}
module.exports={gateway,authorised,eligible};
