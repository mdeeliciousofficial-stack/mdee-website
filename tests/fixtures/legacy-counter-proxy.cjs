'use strict';
const ORIGINS=new Set(['https://www.mdeelicious.com','https://mdeelicious.com']);
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function createHandler({env=process.env,fetchImpl=globalThis.fetch,timeoutMs=4000}={}) {
 function send(res,status,body){res.setHeader('Content-Type','application/json; charset=utf-8');res.setHeader('Cache-Control','no-store, max-age=0');res.setHeader('X-Content-Type-Options','nosniff');res.statusCode=status;res.end(JSON.stringify(body));}
 return async function(req,res){
  let worker;
  try{worker=new URL(env.MDEE_COUNTER_WORKER_URL);if(env.MDEE_COUNTER_ENABLED!=='true'||env.VERCEL_ENV!=='production'||!env.MDEE_COUNTER_TOKEN||env.MDEE_COUNTER_TOKEN.length<32||worker.protocol!=='https:'||!worker.hostname.endsWith('.workers.dev')||worker.username||worker.password||worker.port||worker.pathname!=='/'||worker.search||worker.hash)throw new Error();}
  catch(_){return send(res,503,{error:'Counter unavailable'});}
  const method=req.method,headers=req.headers||{};
  if(method!=='GET'&&method!=='POST'){res.setHeader('Allow','GET, POST');return send(res,405,{error:'Method not allowed'});}
  if(req.url&&req.url.includes('?'))return send(res,400,{error:'Invalid request'});
  if(headers.origin&&!ORIGINS.has(headers.origin))return send(res,403,{error:'Origin not allowed'});
  let body;
  if(method==='POST'){
   if(!ORIGINS.has(headers.origin)||headers['sec-fetch-site']&&headers['sec-fetch-site']!=='same-origin')return send(res,403,{error:'Origin not allowed'});
   if(!/^application\/json(?:\s*;|$)/i.test(headers['content-type']||''))return send(res,415,{error:'JSON required'});
   try{
    if(req.body!==undefined)body=typeof req.body==='string'?JSON.parse(req.body):req.body;
    else{let text='';for await(const chunk of req){text+=chunk.toString();if(Buffer.byteLength(text)>1024)throw new Error();}body=JSON.parse(text);}
    if(!body||Array.isArray(body)||Object.keys(body).length!==1||typeof body.visit!=='string'||!UUID.test(body.visit)||Buffer.byteLength(JSON.stringify(body))>1024)throw new Error();
   }catch(_){return send(res,400,{error:'Invalid request'});}
  }
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeoutMs);
  try{
   // Fixed headers only: never forward visitor IP, referrer, cookies or customer fields.
   const response=await fetchImpl(new URL(method==='POST'?'/visit':'/total',worker).href,{method,redirect:'error',cache:'no-store',signal:controller.signal,headers:{Authorization:'Bearer '+env.MDEE_COUNTER_TOKEN,'Content-Type':'application/json','User-Agent':'MDEE-Visitor-Counter/1.0'},...(method==='POST'?{body:JSON.stringify({visit:body.visit})}:{})});
   if(!response.ok)throw new Error();const text=await response.text();if(text.length>1024)throw new Error();const data=JSON.parse(text);
   if(!Number.isSafeInteger(data.value)||data.value<0)throw new Error();return send(res,200,{value:data.value});
  }catch(_){return send(res,503,{error:'Counter unavailable'});}finally{clearTimeout(timer);}
 };
}
module.exports=createHandler();module.exports.createHandler=createHandler;
