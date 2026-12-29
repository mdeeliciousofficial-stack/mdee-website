import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import readline from 'node:readline';
import {once} from 'node:events';

test('local harness mode locks late POSTs and unlocks across restart without losing aggregate or receipts', async t => {
 const persist=await mkdtemp(path.join(process.env.TMPDIR,'counter-mode-'));
 const child=spawn(process.execPath,[new URL('./counter-direct-worker-server.mjs',import.meta.url).pathname.replace(/^\/([A-Za-z]:)/,'$1'),'http://localhost:4321',persist],{stdio:['pipe','pipe','pipe']});
 let stderr='';child.stderr.on('data',b=>stderr+=b);
 const lines=readline.createInterface({input:child.stdout});
 const pending=[],buffer=[];
 lines.on('line',line=>{let value;try{value=JSON.parse(line);}catch{return;} if(pending.length)pending.shift()(value);else buffer.push(value);});
 const next=()=>buffer.length?Promise.resolve(buffer.shift()):new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error('Harness timeout: '+stderr)),10000);pending.push(value=>{clearTimeout(timer);resolve(value);});});
 const command=async text=>{child.stdin.write(text+'\n');return next();};
 t.after(async()=>{child.kill();await rm(persist,{recursive:true,force:true,maxRetries:10,retryDelay:100});});
 const ready=await next();assert.equal(ready.type,'ready');
 const call=(route='/public/total',id)=>fetch(ready.workerOrigin+route,{headers:{Origin:'http://localhost:4321',...(id?{'Content-Type':'application/json'}:{})},...(id?{method:'POST',body:JSON.stringify({visit:id})}:{})});
 const id='12345678-1234-4123-8123-123456789abc',fresh='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';
 const active=await call('/public/visit',id);assert.equal(active.headers.get('X-MDEE-Counter-Active'),'true');assert.deepEqual(await active.json(),{value:1});
 const before=await command('snapshot');
 const locked=await command('mode false');assert.equal(locked.type,'mode');assert.equal(locked.active,false);assert.deepEqual(locked.counter,before.counter);assert.deepEqual(locked.receipts.results,before.receipts.results);
 const late=await call('/public/visit',fresh);assert.equal(late.status,423);assert.equal(await late.text(),'');assert.equal(late.headers.get('X-MDEE-Counter-Active'),'false');
 assert.deepEqual(await (await call()).json(),{value:1});
 const restarted=await command('restart');assert.equal(restarted.workerOrigin,ready.workerOrigin);assert.deepEqual(restarted.receipts.results,before.receipts.results);assert.equal((await call('/public/visit',fresh)).status,423);
 const unlocked=await command('mode true');assert.equal(unlocked.type,'mode');assert.equal(unlocked.active,true);assert.deepEqual(unlocked.counter,before.counter);assert.deepEqual(unlocked.receipts.results,before.receipts.results);
 assert.deepEqual(await (await call('/public/visit',id)).json(),{value:1});assert.deepEqual(await (await call('/public/visit',fresh)).json(),{value:2});
 const final=await command('restart');assert.equal(final.workerOrigin,ready.workerOrigin);assert.equal(final.counter.value,2);assert.equal(final.receipts.results.length,2);
 const exit=once(child,'exit');assert.equal((await command('quit')).type,'done');await exit;
});
import {createRequire} from 'node:module';
import {randomBytes,randomUUID} from 'node:crypto';
import path from 'node:path';
import {Miniflare,convertV4MiniflareOptions} from '../infra/visitor-counter/node_modules/miniflare/dist/src/index.js';
const require=createRequire(import.meta.url);
const {createHandler}=require('./fixtures/legacy-counter-proxy.cjs');
const dir=new URL('../infra/visitor-counter/',import.meta.url);
const workerPath=new URL('worker.mjs',dir).pathname.replace(/^\/([A-Za-z]:)/,'$1');
function response(){return {headers:{},setHeader(k,v){this.headers[k]=v;},end(text){this.body=JSON.parse(text);}};}
test('archived proxy reference → local workerd D1; idempotency, additive migration, restart persistence',async t=>{
 const secret=randomBytes(32).toString('hex');
 const persist=await mkdtemp(path.join(process.env.TMPDIR||'C:/Users/Rosidi/AppData/Local/hermes/cache/scratch','mdee-counter-d1-'));
 const make=()=>new Miniflare({...convertV4MiniflareOptions({workers:[{name:'counter-integration',modules:true,scriptPath:workerPath,compatibilityDate:'2026-12-01',d1Databases:['DB'],bindings:{COUNTER_TOKEN:secret,COUNTER_WRITES_ENABLED:'true'}}]}),resourcePersistencePath:persist});
 let mf=make();t.after(()=>mf.dispose());
 const schema=await readFile(new URL('migrations/0001_counter.sql',dir),'utf8');
 async function migrate(){const db=await mf.getD1Database('DB');for(const sql of schema.split('-- statement-break'))if(sql.trim())await db.prepare(sql).run();}
 await migrate();
 const handler=createHandler({env:{VERCEL_ENV:'production',MDEE_COUNTER_ENABLED:'true',MDEE_COUNTER_TOKEN:secret,MDEE_COUNTER_WORKER_URL:'https://counter-integration.example.workers.dev'},fetchImpl:(url,opts)=>mf.dispatchFetch(url,opts)});
 async function call(id){const res=response();await handler({method:id?'POST':'GET',headers:id?{origin:'https://www.mdeelicious.com','content-type':'application/json'}:{},...(id?{body:{visit:id}}:{})},res);assert.equal(res.statusCode,200);return res.body.value;}
 assert.equal(await call(),0);
 const id=randomUUID();assert.equal(await call(id),1);assert.equal(await call(id),1);
 await Promise.all([call(randomUUID()),call(randomUUID())]);assert.equal(await call(),3);
 await migrate();assert.equal(await call(),3);
 await mf.dispose();mf=make();assert.equal(await call(),3,'Aggregate lost after local runtime restart');
});
