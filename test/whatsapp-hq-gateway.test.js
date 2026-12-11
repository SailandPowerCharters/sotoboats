const test=require("node:test");
const assert=require("node:assert/strict");
const {gateway,authorised,eligible}=require("../whatsapp-hq-gateway");
const phone="34123456789", id="1462573000281322", secret="a".repeat(48);
const env={WHATSAPP_HQ_PILOT:"true",WHATSAPP_SEND_ENABLED:"false",WHATSAPP_PHONE_NUMBER_ID:id,WHATSAPP_HQ_SHARED_SECRET:secret};
function row(timestamp=Math.floor(Date.now()/1000),from=phone){return {payload:{entry:[{changes:[{field:"messages",value:{metadata:{phone_number_id:id},messages:[{from,id:"incoming",timestamp:String(timestamp),text:{body:"Hello Rach testing"}}]}}]}]}}}
function fixture({recipient=phone,auth="Bearer "+secret,duplicate=false,stale=false,fail=false,config=env,account}={}){
 let sends=0; const req={get:()=>auth,body:{account,recipient,body:"Pilot reply",request_id:"b".repeat(32)}};
 const res={code:200,sendStatus(n){this.code=n;return this;},status(n){this.code=n;return this;},json(v){this.value=v;return this;}};
 const pool={query:async(sql)=>sql.includes("WHERE event_key")?{rows:[row()]}:sql.includes("interval")?{rows:[row(Math.floor(Date.now()/1000)-(stale?90000:0))]}:sql.startsWith("INSERT")?{rowCount:duplicate?0:1}:{}};
 const send=async(m,o)=>{sends++;assert.equal(m.to,phone);assert.equal(o.env.WHATSAPP_SEND_ENABLED,"true");if(fail)throw Error("timeout");return {messages:[{id:"out"}]}};
 return {run:async()=>gateway(pool,config,send)(req,res),res,sends:()=>sends};
}
test("rejects short secrets",()=>assert.equal(authorised("Bearer short","short"),false));
test("rejects wrong bearer",async()=>{const f=fixture({auth:"wrong"});await f.run();assert.equal(f.res.code,401);assert.equal(f.sends(),0)});
test("disabled by default",async()=>{const f=fixture({config:{}});await f.run();assert.equal(f.res.code,503);assert.equal(f.sends(),0)});
test("other recipient blocked",async()=>{const f=fixture({recipient:"34987654321"});await f.run();assert.equal(f.res.code,403);assert.equal(f.sends(),0)});
test("expired reply window blocked",async()=>{const f=fixture({stale:true});await f.run();assert.equal(f.res.code,409);assert.equal(f.sends(),0)});
test("future timestamp rejected",()=>assert.equal(eligible([row(Math.floor(Date.now()/1000)+100)],phone),false));
test("duplicate claim blocked",async()=>{const f=fixture({duplicate:true});await f.run();assert.equal(f.res.code,409);assert.equal(f.sends(),0)});
test("restricted send accepted",async()=>{const f=fixture();await f.run();assert.equal(f.res.value.ok,true);assert.equal(f.sends(),1)});
test("uncertain send not retried",async()=>{const f=fixture({fail:true});await f.run();assert.equal(f.res.code,502);assert.equal(f.sends(),1)});

test("explicit pilot account accepted",async()=>{const f=fixture({account:"pilot"});await f.run();assert.equal(f.res.value.ok,true);assert.equal(f.sends(),1)});
test("additional and unknown accounts blocked even when configured",async()=>{for(const account of ["sp","soto","unknown",null]){const f=fixture({account,config:{...env,WHATSAPP_SP_PHONE_ID:"123456789",WHATSAPP_SOTO_PHONE_ID:"987654321"}});await f.run();assert.equal(f.res.code,403);assert.equal(f.sends(),0)}});
test("registry rejects duplicate identifiers",()=>{const {accounts}=require("../whatsapp-accounts");const a=accounts({...env,WHATSAPP_SP_PHONE_ID:id,WHATSAPP_SOTO_PHONE_ID:id});assert.equal(a.sp.id,null);assert.equal(a.soto.id,null);assert.equal(a.sp.enabled,false)});
test("reply window belongs to selected business phone",()=>{assert.equal(eligible([row()],phone,Date.now(),"123456789"),false)});
