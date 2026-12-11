"use strict";
const { sendMessage } = require("./whatsapp");
const KEY = "7e3e145055a78ae28119a5e4c21a66f4b27affcc279d7d0781bdcde90e879eae";
const PHONE_ID = "1462573000281322";
async function runControlledReply(pool, env = process.env, send = sendMessage) {
  if (env.WHATSAPP_CONTROLLED_REPLY !== "true") return "disabled";
  if (env.WHATSAPP_SEND_ENABLED !== "false" || env.WHATSAPP_PHONE_NUMBER_ID !== PHONE_ID) return "configuration_mismatch";
  const r = await pool.query("SELECT payload, received_at FROM whatsapp_webhook_events WHERE event_key=$1", [KEY]);
  const row = r.rows[0];
  const value = row?.payload?.entry?.[0]?.changes?.[0]?.value;
  const msg = value?.messages?.[0];
  const age = Date.now() - new Date(row?.received_at).getTime();
  if (!Number.isFinite(age) || age < 0 || age > 23*60*60*1000 || value?.metadata?.phone_number_id !== PHONE_ID || msg?.type !== "text" || msg?.text?.body !== "Hello Rach testing" || !/^\d{7,15}$/.test(msg?.from || "")) return "no_eligible_test";
  await pool.query("CREATE TABLE IF NOT EXISTS whatsapp_controlled_reply_attempts (event_key TEXT PRIMARY KEY, attempted_at TIMESTAMPTZ NOT NULL DEFAULT now(), result TEXT NOT NULL, message_id TEXT)");
  const claim = await pool.query("INSERT INTO whatsapp_controlled_reply_attempts(event_key,result) VALUES($1,'claimed') ON CONFLICT DO NOTHING RETURNING event_key", [KEY]);
  if (!claim.rowCount) return "already_attempted";
  try {
    const result = await send({to:msg.from,type:"text",text:{body:"Hello Rachie! This message has been sent directly from the Sotoboats server, without using the Meta dashboard."}}, {env:{...env,WHATSAPP_SEND_ENABLED:"true"}});
    const id = result?.messages?.[0]?.id;
    if (typeof id !== "string" || !id) throw new Error("Missing message ID");
    await pool.query("UPDATE whatsapp_controlled_reply_attempts SET result='accepted',message_id=$2 WHERE event_key=$1",[KEY,id]);
    return "accepted";
  } catch {
    await pool.query("UPDATE whatsapp_controlled_reply_attempts SET result='failed_or_unknown' WHERE event_key=$1",[KEY]);
    return "failed_or_unknown";
  }
}
module.exports = {runControlledReply};
