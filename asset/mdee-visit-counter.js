/* One sitewide browser inactivity session; independent of GA4 consent. */
(function () {
 'use strict';
 if(window.MdeeVisits)return;
 window.MdeeVisits=Object.freeze({version:1});
 var nodes=document.querySelectorAll('[data-mdee-visit-value]');
 if(!nodes.length)return;
 var KEY='mdee.visits.session.v1',IDLE=30*60*1000,claiming=false;
 var origins=['https://www.mdeelicious.com','https://mdeelicious.com'];
 var endpoint=null;
 function configuredEndpoint(){
  var config=window.MDEE_VISITS_CONFIG;
  if(!config||typeof config.endpoint!=='string')return null;
  var base=config.endpoint;
  if(config.mode==='production')return origins.indexOf(location.origin)>=0&&base==='https://mdee-visits.mdeeliciousofficial.workers.dev'?base:null;
  if(config.mode!=='qa')return null;
  // QA pages and local Miniflare endpoints must use explicit loopback hosts.
  if(!/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(location.origin))return null;
  if(base==='https://mdee-visits-qa.mdeeliciousofficial.workers.dev')return base;
  if(!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(base))return null;
  try{new URL(base);return base;}catch(_){return null;}
 }
 var channel=null,queue=Promise.resolve(),latestValue=null,active=false,lastProbe=-Infinity;
 // Serialize claims with requests too: a refresh must not overtake a pending claim.
 function enqueue(operation){queue=queue.then(operation,operation);return queue;}
 function refresh(){return enqueue(async function(){await request(null);await claim(true);});}
 function unavailable(){nodes.forEach(function(n){n.textContent='Tidak tersedia';});}
 function render(value){if(!Number.isSafeInteger(value)||value<0)throw new Error('Invalid counter');if(latestValue!==null&&value<latestValue)return;latestValue=value;nodes.forEach(function(n){n.textContent=new Intl.NumberFormat('ms-MY').format(value);n.removeAttribute('data-mdee-visit-stale');n.removeAttribute('aria-label');});}
 async function request(visit){
  if(!visit){active=false;lastProbe=Date.now();}
  var controller=new AbortController(),timer=setTimeout(function(){controller.abort();},6000);
  try{
   var response=await fetch(endpoint+'/public/'+(visit?'visit':'total'),{method:visit?'POST':'GET',headers:visit?{'Content-Type':'application/json'}:{},...(visit?{body:JSON.stringify({visit:visit})}:{}),credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',cache:'no-store',signal:controller.signal});
   if(visit&&response.status===423&&response.headers.get('X-MDEE-Counter-Active')==='false'&&await response.text()===''){
    active=false;lastProbe=Date.now();return 'locked';
   }
   if(!response.ok)throw new Error('Unavailable');
   var text=await response.text();if(text.length>1024)throw new Error('Invalid counter');
   var data=JSON.parse(text);
   if(!data||Object.keys(data).length!==1||!Object.prototype.hasOwnProperty.call(data,'value')||!Number.isSafeInteger(data.value)||data.value<0)throw new Error('Invalid counter');
   active=response.headers.get('X-MDEE-Counter-Active')==='true';
   if(visit&&!active)throw new Error('Unacknowledged visit');
   render(data.value);
   if(visit&&channel)channel.postMessage('refresh');
   return active?'confirmed':'uncertain';
  }catch(_){if(latestValue===null)unavailable();else nodes.forEach(function(n){n.setAttribute('data-mdee-visit-stale','true');n.setAttribute('aria-label','Jumlah terakhir disahkan: '+new Intl.NumberFormat('ms-MY').format(latestValue)+'; kemas kini tidak tersedia');});return 'uncertain';}finally{clearTimeout(timer);}
 }
 async function claim(checked){
  // Hold the shared Web Lock through POST and acknowledgement. A saved UUID is
  // only an attempt, never evidence of a committed increment.
  if(!active||!navigator.locks||!crypto.randomUUID)return;
  try{await navigator.locks.request(KEY,async function(){
   var now=Date.now(),state=JSON.parse(localStorage.getItem(KEY));
   var valid=state&&state.version===1&&typeof state.id==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(state.id)&&Number.isFinite(state.lastActivity)&&state.lastActivity>=0;
   // v1 predates acknowledgements: preserve its UUID and suppress replay for
   // this inactivity session, without claiming it counted. A pending record
   // found after acquiring the lock is likewise an abandoned/uncertain POST.
   // Uncertain/legacy attempts are never replayed. Like confirmed records,
   // they suppress a new UUID until a full 30-minute inactivity boundary.
   if(valid&&now-state.lastActivity<IDLE){
    if(state.status!=='confirmed')state.status='uncertain';
    state.lastActivity=now;localStorage.setItem(KEY,JSON.stringify(state));return;
   }
   if(!checked){await request(null);if(!active)return;now=Date.now();}
   state={version:1,id:crypto.randomUUID(),lastActivity:now,status:'pending'};
   localStorage.setItem(KEY,JSON.stringify(state));
   var status=await request(state.id);
   var current=JSON.parse(localStorage.getItem(KEY));
   if(current&&current.id===state.id&&current.status==='pending'){
    if(status==='locked')localStorage.removeItem(KEY);
    else{current.status=status;localStorage.setItem(KEY,JSON.stringify(current));}
   }
  });}catch(_){} // Storage and lock errors are always display-only.
 }
 async function activity(){
  if(claiming)return;
  claiming=true;
  return enqueue(async function(){
   try{var checked=false;if(!active&&Date.now()-lastProbe>=30000){await request(null);checked=true;}await claim(checked);}finally{claiming=false;}
  });
 }
 endpoint=configuredEndpoint();
 if(!endpoint){unavailable();return;}
 try{channel=new BroadcastChannel('mdee.visits.refresh.v1');channel.onmessage=function(e){if(e.data==='refresh')refresh();};}catch(_){}
 ['pointerdown','pointermove','keydown','scroll','touchstart'].forEach(function(name){
  window.addEventListener(name,function(e){if(e.isTrusted)activity();},{passive:true});
 });
 document.addEventListener('visibilitychange',function(){if(!document.hidden)refresh();});
 window.addEventListener('pageshow',function(e){if(e.persisted)refresh();});
 refresh();
}());
