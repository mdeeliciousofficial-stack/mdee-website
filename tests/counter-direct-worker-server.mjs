// Local-only integration harness: real Miniflare/workerd + persistent D1.
// No Cloudflare account, remote request, production database or deployment.
import {Miniflare,convertV4MiniflareOptions} from '../infra/visitor-counter/node_modules/miniflare/dist/src/index.js';
import {readFile} from 'node:fs/promises';
import {randomBytes} from 'node:crypto';
import readline from 'node:readline';
const [siteOrigin,persist]=process.argv.slice(2);
const site=new URL(siteOrigin);
if(site.protocol!=='http:'||!['127.0.0.1','localhost'].includes(site.hostname)||site.origin!==siteOrigin||!persist)throw new Error('Local QA arguments required');
const workerPath=new URL('../infra/visitor-counter/worker.mjs',import.meta.url).pathname.replace(/^\/([A-Za-z]:)/,'$1');
const schema=await readFile(new URL('../infra/visitor-counter/migrations/0001_counter.sql',import.meta.url),'utf8');
const secret=randomBytes(32).toString('hex');
let port=0,mf,active=true;
async function start(){
 mf=new Miniflare({...convertV4MiniflareOptions({host:'127.0.0.1',port,workers:[{name:'direct-counter-local-e2e',modules:true,scriptPath:workerPath,compatibilityDate:'2026-12-15',d1Databases:['DB'],bindings:{COUNTER_WRITES_ENABLED:String(active),COUNTER_TOKEN:secret,COUNTER_PUBLIC_ENABLED:'true',COUNTER_ENVIRONMENT:'qa',COUNTER_ALLOWED_ORIGINS:JSON.stringify([siteOrigin]),COUNTER_PUBLIC_REQUESTS_PER_MINUTE:'1000'}}]}),resourcePersistencePath:persist});
 const ready=await mf.ready;port=Number(ready.port);
 const db=await mf.getD1Database('DB');
 for(const sql of schema.split('-- statement-break'))if(sql.trim())await db.prepare(sql).run();
 return 'http://127.0.0.1:'+port;
}
async function snapshot(){
 const db=await mf.getD1Database('DB');
 return {counter:await db.prepare('SELECT value FROM counter WHERE id=1').first(),receipts:await db.prepare('SELECT digest,expires_at FROM receipts ORDER BY digest').all()};
}
console.log(JSON.stringify({type:'ready',workerOrigin:await start()}));
const rl=readline.createInterface({input:process.stdin,crlfDelay:Infinity});
let queue=Promise.resolve();
rl.on('line',line=>{queue=queue.then(async()=>{
 if(line==='snapshot')console.log(JSON.stringify({type:'snapshot',...(await snapshot())}));
 else if(line==='restart'){
  await mf.dispose();console.log(JSON.stringify({type:'restarted',workerOrigin:await start(),...(await snapshot())}));
 }else if(line==='mode false'||line==='mode true'){
  active=line==='mode true';
  await mf.dispose();await start();
  console.log(JSON.stringify({type:'mode',active,...(await snapshot())}));
 }else if(line==='quit'){
  await mf.dispose();console.log(JSON.stringify({type:'done'}));process.exit(0);
 }
}).catch(error=>{console.log(JSON.stringify({type:'harness_error',error_type:error.constructor.name}));process.exitCode=1;});});
process.on('SIGTERM',async()=>{await mf?.dispose();process.exit(0);});
