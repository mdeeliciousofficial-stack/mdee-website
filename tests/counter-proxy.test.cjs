'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const target = path.join(__dirname, './fixtures/legacy-counter-proxy.cjs');
test('counter proxy exists and fails closed before production configuration', async () => {
  assert.ok(fs.existsSync(target), 'Missing counter proxy: no implementation exists');
  const { createHandler } = require(target);
  let calls = 0;
  const handler = createHandler({env:{}, fetchImpl:async()=>{calls++;}});
  const res={headers:{},setHeader(k,v){this.headers[k]=v;},end(body){this.body=JSON.parse(body);}};
  await handler({method:'GET',headers:{}},res);
  assert.equal(res.statusCode,503);assert.equal(calls,0);assert.equal(res.body.value,undefined);
});
const crypto=require('node:crypto');
const configured={MDEE_COUNTER_ENABLED:'true',VERCEL_ENV:'production',MDEE_COUNTER_WORKER_URL:'https://mdee-counter.example.workers.dev',MDEE_COUNTER_TOKEN:crypto.randomBytes(32).toString('hex')};
function response(){return {headers:{},setHeader(k,v){this.headers[k]=v;},end(body){this.body=JSON.parse(body);}};}
test('proxy forwards only a fixed operation and visit token, never visitor headers',async()=>{
 const {createHandler}=require(target);const sent=[];
 const handler=createHandler({env:configured,fetchImpl:async(...args)=>{sent.push(args);return new Response(JSON.stringify({value:8}));}});
 const res=response(),id=crypto.randomUUID();
 await handler({method:'POST',headers:{origin:'https://www.mdeelicious.com','content-type':'application/json','user-agent':'PRIVATE-UA','x-forwarded-for':'192.0.2.1',referer:'https://www.mdeelicious.com/?private=CANARY'},body:{visit:id}},res);
 assert.equal(res.statusCode,200);assert.equal(res.body.value,8);assert.equal(sent.length,1);
 assert.equal(sent[0][0],'https://mdee-counter.example.workers.dev/visit');
 assert.deepEqual(JSON.parse(sent[0][1].body),{visit:id});
 const serialized=JSON.stringify(sent);for(const v of ['PRIVATE-UA','192.0.2.1','CANARY'])assert.ok(!serialized.includes(v));
 assert.match(res.headers['Cache-Control'],/no-store/);
});
test('Preview remains disabled with credentials and enable flag',async()=>{
 const {createHandler}=require(target);let calls=0;const res=response();
 await createHandler({env:{...configured,VERCEL_ENV:'preview'},fetchImpl:async()=>{calls++;}})({method:'GET',headers:{}},res);
 assert.equal(res.statusCode,503);assert.equal(calls,0);
});
test('bad origin, extra fields, methods and upstream errors never return a fake count',async()=>{
 const {createHandler}=require(target);let calls=0;
 const handler=createHandler({env:configured,fetchImpl:async()=>{calls++;return new Response('bad gateway',{status:502});}});
 for(const req of [{method:'DELETE',headers:{}},{method:'POST',headers:{origin:'https://attacker.invalid','content-type':'application/json'},body:{visit:crypto.randomUUID()}},{method:'POST',headers:{origin:'https://www.mdeelicious.com','content-type':'application/json'},body:{visit:crypto.randomUUID(),email:'canary@example.invalid'}}]){
  const res=response();await handler(req,res);assert.ok(res.statusCode>=400);assert.equal(res.body.value,undefined);
 }
 assert.equal(calls,0);const res=response();await handler({method:'GET',headers:{}},res);assert.equal(res.statusCode,503);assert.equal(res.body.value,undefined);
});
