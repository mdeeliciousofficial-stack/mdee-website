// Offline transport regression fixtures; no network/provider responses.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../asset/mdee-analytics.js'),'utf8');
function fixture(){
 const calls=[],store=new Map(),buttons={},events={};let now=1000,reloads=0;
 class Element{setAttribute(k,v){this[k]=v;}setAttributeNS(ns,k,v){this.setAttribute(k,v);}querySelectorAll(){return [];}scrollIntoView(){}querySelector(){return{focus(){}};}}
 class Image extends Element{};class Script extends Element{};class Iframe extends Element{};
 for(const C of [Image,Script,Iframe])Object.defineProperty(C.prototype,'src',{configurable:true,get(){return this._src||'';},set(v){this._src=v;calls.push(['src',String(v)]);}});
 class XHR{open(m,u){this.url=String(u);calls.push(['open',this.url]);}send(){calls.push(['xhr',this.url]);}abort(){this.aborted=true;}}
 const panel=new Element();panel.querySelectorAll=()=>['granted','denied'].map(choice=>({getAttribute:()=>choice,addEventListener:(n,fn)=>buttons[choice]=fn}));
 const location={origin:'https://www.mdeelicious.com',hostname:'www.mdeelicious.com',pathname:'/',hash:'',search:'',reload(){reloads++;}};
 const ctx={URL,Request,Promise,TypeError,Error,Object,Reflect,HTMLImageElement:Image,HTMLScriptElement:Script,HTMLIFrameElement:Iframe,Element,XMLHttpRequest:XHR,
  navigator:{sendBeacon(u){calls.push(['beacon',String(u)]);return true;}},fetch(u){calls.push(['fetch',String(u.url||u)]);return Promise.resolve('native-result');},location,
  Date:class extends Date{static now(){return now;}},localStorage:{getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v)},history:{pushState(){},replaceState(){}},
  addEventListener:(n,fn)=>events[n]=fn,document:{createElement:t=>t==='section'?panel:new Script(),querySelector:()=>null,querySelectorAll:()=>[],body:{prepend(){}},head:{appendChild(){}},addEventListener(){},cookie:'',referrer:''}};
 ctx.window=ctx;vm.runInNewContext(source,ctx);return{ctx,calls,store,buttons,events,expire(){now+=181*24*60*60*1000;},reloads:()=>reloads};
}
const urls=['https://www.google-analytics.com/g/collect','https://region1.google-analytics.com/g/collect','https://www.google.com/g/collect','https://www.google.com/ccm/collect'];
test('queued transports captured while granted cannot dispatch after withdrawal',async()=>{
 const f=fixture();f.buttons.granted();const w=f.ctx;
 const fetch=w.fetch,beacon=w.navigator.sendBeacon.bind(w.navigator),xhr=new w.XMLHttpRequest();xhr.open('POST',urls[0]);
 f.buttons.denied();f.calls.length=0;
 for(const u of urls){await assert.rejects(fetch(u));assert.equal(beacon(u),false);new w.HTMLImageElement().src=u;const im=new w.HTMLImageElement();im.setAttribute('src',u);im.setAttributeNS(null,'src',u);}
 xhr.send();assert.equal(f.calls.length,0,'no native transport called after denial');assert.equal(xhr.aborted,true);
});
test('consented measurement works and non-measurement Counter/Maps remain unchanged',async()=>{
 const f=fixture(),w=f.ctx;f.buttons.granted();f.calls.length=0;
 assert.equal(await w.fetch(urls[0]),'native-result');assert.equal(w.navigator.sendBeacon(urls[0]),true);
 const x=new w.XMLHttpRequest();x.open('POST',urls[0]);x.send();new w.HTMLImageElement().src=urls[0];
 assert.equal(f.calls.filter(x=>x[0]!=='open').length,4);
 f.buttons.denied();f.calls.length=0;
 for(const u of ['https://mdee-visits.mdeeliciousofficial.workers.dev/public/total','https://maps.google.com/maps/vt','https://www.google.com/maps/embed'])assert.equal(await w.fetch(u),'native-result');
 assert.equal(f.calls.length,3);
});
test('expired and cross-tab denied consent stop captured dispatch without waiting for visibility',async()=>{
 for(const mode of ['expired','storage']){const f=fixture();f.buttons.granted();const send=f.ctx.fetch;if(mode==='expired')f.expire();else f.store.set('mdee.analytics.consent.v1',JSON.stringify({version:1,choice:'denied',expires:999999}));f.calls.length=0;await assert.rejects(send(new Request(urls[0])));assert.equal(f.calls.length,0);}
});
test('failed denial persistence cannot restore an old stored grant',async()=>{const f=fixture();f.buttons.granted();f.ctx.localStorage.setItem=()=>{throw Error('blocked storage');};f.buttons.denied();assert.equal(f.reloads(),0,'do not reload into retained stored grant');assert.equal(f.ctx.MdeeAnalytics.getConsent(),'denied');f.buttons.granted();assert.equal(f.ctx.MdeeAnalytics.getConsent(),'denied','failed-persistence regrant must not revive retained SDK');f.calls.length=0;await assert.rejects(f.ctx.fetch(urls[0]));assert.equal(f.calls.length,0);});
test('BFCache restore observes revoked shared consent and unloads retained SDK',()=>{const f=fixture();f.buttons.granted();f.store.set('mdee.analytics.consent.v1',JSON.stringify({version:1,choice:'denied',expires:999999}));f.events.pageshow({persisted:true});assert.equal(f.reloads(),1);assert.equal(f.ctx['ga-disable-G-TMZQ9FFXJS'],true);});
test('measurement hostname lookalikes are not overblocked',async()=>{const f=fixture();assert.equal(await f.ctx.fetch('https://google-analytics.com.example.invalid/g/collect'),'native-result');assert.equal(await f.ctx.fetch('https://www.google.com/maps/embed'),'native-result');});
test('withdrawal unloads the configured SDK but initial rejection does not reload',()=>{const f=fixture();f.buttons.denied();assert.equal(f.reloads(),0);f.buttons.granted();f.buttons.denied();assert.equal(f.reloads(),1);});
