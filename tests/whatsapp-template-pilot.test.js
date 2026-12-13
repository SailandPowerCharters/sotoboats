"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {gateway}=require("../whatsapp-template-pilot");
const {PILOT_ID}=require("../whatsapp-accounts");
function fixture(){
 const env={WHATSAPP_TEMPLATE_PILOT_ENABLED:"true",WHATSAPP_HQ_PILOT:"true",WHATSAPP_SEND_ENABLED:"false",WHATSAPP_PHONE_NUMBER_ID:PILOT_ID,WHATSAPP_TEMPLATE_PILOT_WABA_ID:"29430266059974459",WHATSAPP_TEMPLATE_PILOT_RECIPIENT:"34600000000",WHATSAPP_TEMPLATE_PILOT_LANGUAGE:"en",WHATSAPP_HQ_SHARED_SECRET:"s".repeat(32),WHATSAPP_ACCESS_TOKEN:"fixture",WHATSAPP_GRAPH_VERSION:"v23.0"};
 const state={claimed:false,calls:[],posts:[],queries:[],fail:false,wrongPhone:false,approval:"APPROVED"};
 const pool={query:async(sql,params)=>{state.queries.push(sql);if(sql.startsWith("INSERT")){if(state.claimed)return {rowCount:0};state.claimed=true;return {rowCount:1};}return {rowCount:1};}};
 const fetchImpl=async(url,options)=>{
 state.calls.push(url);
 if(options.method==="POST"){state.posts.push(JSON.parse(options.body));assert.equal(state.claimed,true);assert.equal(options.redirect,"error");if(state.fail)throw Error("timeout");return {ok:true,json:async()=>({messages:[{id:"wamid.fixture"}]})};}
 if(url.includes("/phone_numbers?"))return {ok:true,json:async()=>({data:[{id:state.wrongPhone?"other":PILOT_ID}]})};
 return {ok:true,json:async()=>({data:[{name:"soto_booking_confirmation",status:state.approval,language:"en",category:"UTILITY",components:[{type:"HEADER",format:"TEXT",text:"Your charter is confirmed!"},{type:"BODY",text:Array.from({length:9},(_,i)=>"{{"+(i+1)+"}}").join(" ")}]}]})};
 };
 const req={body:{request_id:"a".repeat(32)},get:()=>"Bearer "+env.WHATSAPP_HQ_SHARED_SECRET};
 const run=async()=>{const res={code:200,body:null,sendStatus(c){this.code=c;return this;},status(c){this.code=c;return this;},json(b){this.body=b;return this;}};await gateway(pool,env,fetchImpl)(req,res);return res;};
 return {env,state,req,run};
}
test("fixed synthetic payload and single durable claim",async()=>{
 const f=fixture();const r=await f.run();assert.equal(r.body.status,"accepted");assert.equal(f.state.posts.length,1);assert.equal(f.state.posts[0].to,f.env.WHATSAPP_TEMPLATE_PILOT_RECIPIENT);assert.equal(f.state.posts[0].template.components[0].parameters.length,9);assert.equal(f.state.posts[0].template.components[0].parameters[8].text,"TEST 9");f.req.body.request_id="b".repeat(32);assert.equal((await f.run()).code,409);assert.equal(f.state.posts.length,1);
});
test("disabled or wrong auth never contacts Meta",async()=>{
 const f=fixture();f.env.WHATSAPP_TEMPLATE_PILOT_ENABLED="false";assert.equal((await f.run()).code,503);f.env.WHATSAPP_TEMPLATE_PILOT_ENABLED="true";f.req.get=()=>"bad";assert.equal((await f.run()).code,401);assert.equal(f.state.calls.length,0);
});
test("reject caller-controlled recipient",async()=>{const f=fixture();f.req.body.recipient="34611111111";assert.equal((await f.run()).code,400);assert.equal(f.state.calls.length,0);});
test("wrong account association or pending approval blocks send",async()=>{const f=fixture();f.state.wrongPhone=true;assert.equal((await f.run()).code,503);f.state.wrongPhone=false;f.state.approval="PENDING";assert.equal((await f.run()).code,503);assert.equal(f.state.posts.length,0);assert.equal(f.state.claimed,false);});
test("uncertain send retains claim and prevents retry",async()=>{const f=fixture();f.state.fail=true;assert.equal((await f.run()).body.status,"uncertain");assert.equal((await f.run()).code,409);assert.equal(f.state.posts.length,1);});
