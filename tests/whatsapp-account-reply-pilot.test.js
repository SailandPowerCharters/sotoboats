"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const {gateway} = require("../whatsapp-hq-gateway");

test("separate sender credentials and a recent message for the selected number are required", async () => {
  const recipient = "34600000001";
  const env = {
    WHATSAPP_SEND_ENABLED: "false",
    WHATSAPP_HQ_SHARED_SECRET: "s".repeat(32),
    WHATSAPP_SP_PHONE_ID: "1122334455",
    WHATSAPP_SP_HQ_TEST_RECIPIENT: recipient,
    WHATSAPP_SP_ACCESS_TOKEN: "synthetic-legacy",
    WHATSAPP_SOTO_PHONE_ID: "5544332211",
    WHATSAPP_SOTO_HQ_TEST_RECIPIENT: recipient,
    WHATSAPP_SOTO_ACCESS_TOKEN: "synthetic-new"
  };
  let incomingSender = env.WHATSAPP_SP_PHONE_ID;
  const claims = [];
  const sent = [];
  const pool = {async query(sql, values) {
    if (sql.startsWith("SELECT")) {
      const value = {metadata: {phone_number_id: incomingSender}, messages: [
        {from: recipient, id: "inbound", timestamp: String(Math.floor(Date.now()/1000))}
      ]};
      return {rows: [{payload: {entry: [{changes: [{field: "messages", value}]}]}}]};
    }
    if (sql.startsWith("INSERT")) {
      if (claims.some(row => row[0] === values[0])) return {rowCount: 0};
      claims.push(values);
    }
    return {rowCount: 1};
  }};
  const run = gateway(pool, env, async (message, options) => {
    sent.push([message.to, options.env.WHATSAPP_PHONE_NUMBER_ID, options.env.WHATSAPP_ACCESS_TOKEN]);
    return {messages: [{id: "wamid.test"}]};
  });
  async function reply(account, to=recipient, id="a".repeat(32)) {
    const req = {get: () => "Bearer "+env.WHATSAPP_HQ_SHARED_SECRET,
      body: {account, recipient:to, request_id:id, body:"Test reply"}};
    const res = {code:200, sendStatus(code){this.code=code;return this;},
      status(code){this.code=code;return this;},json(){return this;}};
    await run(req,res);
    return res.code;
  }
  assert.equal(await reply("soto"), 409);
  assert.equal(await reply("sp", "34600000002"), 403);
  assert.equal(await reply("sp"), 200);
  assert.equal(await reply("sp"), 409);
  incomingSender = env.WHATSAPP_SOTO_PHONE_ID;
  assert.equal(await reply("soto", recipient, "b".repeat(32)), 200);
  assert.deepEqual(sent, [[recipient, "1122334455", "synthetic-legacy"],
    [recipient, "5544332211", "synthetic-new"]]);
  assert.deepEqual(claims.map(row => row.slice(3)), [["sp", "1122334455"], ["soto", "5544332211"]]);
});
