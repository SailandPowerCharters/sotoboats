const test = require("node:test");
const assert = require("node:assert/strict");
const {runControlledReply}=require("../whatsapp-controlled-reply");
const env={WHATSAPP_CONTROLLED_REPLY:"true",WHATSAPP_SEND_ENABLED:"false",WHATSAPP_PHONE_NUMBER_ID:"1462573000281322"};
function fixture({age=0,body="Hello Rach testing",claimed=false}={}){
 let calls=0;
 const row={received_at:new Date(Date.now()-age),payload:{entry:[{changes:[{value:{metadata:{phone_number_id:env.WHATSAPP_PHONE_NUMBER_ID},messages:[{from:"34123456789",type:"text",text:{body}}]}}]}]}};
 const pool={query:async(sql)=>sql.startsWith("SELECT")?{rows:[row]}:sql.startsWith("INSERT")?{rowCount:claimed?0:1}:{}};
 const send=async(m,o)=>{calls++;assert.equal(m.to,"34123456789");assert.equal(o.env.WHATSAPP_SEND_ENABLED,"true");return {messages:[{id:"fake"}]};};
 return {pool,send,calls:()=>calls};
}
test("disabled by default",async()=>{const f=fixture();assert.equal(await runControlledReply(f.pool,{},f.send),"disabled");assert.equal(f.calls(),0);});
test("rejects general sending enabled",async()=>{const f=fixture();assert.equal(await runControlledReply(f.pool,{...env,WHATSAPP_SEND_ENABLED:"true"},f.send),"configuration_mismatch");assert.equal(f.calls(),0);});
test("rejects stale conversation",async()=>{const f=fixture({age:86400000});assert.equal(await runControlledReply(f.pool,env,f.send),"no_eligible_test");assert.equal(f.calls(),0);});
test("rejects different body",async()=>{const f=fixture({body:"other"});assert.equal(await runControlledReply(f.pool,env,f.send),"no_eligible_test");assert.equal(f.calls(),0);});
test("rejects duplicate attempt",async()=>{const f=fixture({claimed:true});assert.equal(await runControlledReply(f.pool,env,f.send),"already_attempted");assert.equal(f.calls(),0);});
test("sends only to original verified sender",async()=>{const f=fixture();assert.equal(await runControlledReply(f.pool,env,f.send),"accepted");assert.equal(f.calls(),1);});
test("does not retry unknown outcome",async()=>{const f=fixture();assert.equal(await runControlledReply(f.pool,env,async()=>{throw Error("timeout")}),"failed_or_unknown");});
