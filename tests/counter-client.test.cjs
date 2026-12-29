const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '../asset/mdee-visit-counter.js'), 'utf8');
const flush = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };
const PROD = 'https://mdee-visits.mdeeliciousofficial.workers.dev';
const QA = 'https://mdee-visits-qa.mdeeliciousofficial.workers.dev';
const KEY='mdee.visits.session.v1';
function sharedState() {
  const storage=new Map(); let queue=Promise.resolve(), uuid=0;
  return { storage, uuid:()=>`00000000-0000-4000-8000-${String(++uuid).padStart(12,'0')}`,
    locks:{request:(_key,fn)=>{const result=queue.then(fn);queue=result.catch(()=>{});return result;}} };
}
function fixture(config = { mode: 'production', endpoint: PROD }, origin = 'https://www.mdeelicious.com', shared=sharedState()) {
  let now = 10000000;
  const timers=new Set();
  const node = { textContent: 'Memuatkan', attrs:{}, setAttribute(k,v){this.attrs[k]=v;}, removeAttribute(k){delete this.attrs[k];} }, storage = shared.storage, pending = [], calls = [];
  const winEvents = {}, docEvents = {};
  let channel;
  const window = { MDEE_VISITS_CONFIG: config, addEventListener: (name, fn) => { winEvents[name] = fn; } };
  const document = { hidden: false, querySelectorAll: () => [node], addEventListener: (name, fn) => { docEvents[name] = fn; } };
  vm.runInNewContext(source, {
    window, document, location: { origin }, URL, Intl, AbortController,
    Date: class extends Date { static now() { return now; } },
    localStorage: { getItem: k => storage.get(k) || null, setItem: (k, v) => storage.set(k, v), removeItem: k => storage.delete(k) },
    navigator: { locks: shared.locks },
    crypto: { randomUUID: shared.uuid },
    BroadcastChannel: class { constructor() { channel = this; } postMessage() {} },
    setTimeout: fn => { timers.add(fn);return fn; }, clearTimeout: fn => timers.delete(fn),
    fetch: (_url, options) => new Promise((resolve, reject) => {
      options.signal.addEventListener('abort',()=>reject(new Error('timeout')),{once:true});
      const call = { url: _url, options, method: options.method, resolve: (value, active = 'true', status = 200, body = status === 423 ? '' : JSON.stringify({ value })) => resolve({ ok: status === 200, status, headers: { get: name => name === 'X-MDEE-Counter-Active' ? active : null }, text: async () => body }), reject };
      calls.push(call); pending.push(call);
    })
  });
  return { node, calls, pending, storage, timeout: () => { for(const fn of [...timers])fn();pending.shift(); }, advance: ms => { now += ms; }, expire: () => { now += 1800001; },
    visibility: () => docEvents.visibilitychange(),
    pageshow: () => winEvents.pageshow({ persisted: true }),
    refresh: () => channel.onmessage({ data: 'refresh' }),
    activity: () => winEvents.pointerdown({ isTrusted: true }),
    async complete(value, fail = false, active = 'true', status = 200) { await flush(); const call = pending.shift(); assert.ok(call, 'expected pending fetch'); fail ? call.reject(new Error('offline')) : call.resolve(value,active,status); await flush(); return call; }
  };
}
test('read-only readiness never claims a session or posts', async () => {
  const f=fixture(); await flush();
  assert.equal(f.calls[0].method,'GET');
  assert.equal(f.storage.size,0);
  f.pending.shift().resolve(41,'false'); await flush();
  f.activity(); await flush();
  assert.equal(f.node.textContent,'41'); assert.equal(f.storage.size,0);
  assert.equal(f.calls.filter(c=>c.method==='POST').length,0);
});
test('missing or invalid readiness is read-only, and trusted activity recovers after throttle', async () => {
  for(const header of [null,'false','TRUE',' true','true,false','']) {
    const f=fixture(); await f.complete(7,false,header);
    assert.equal(f.storage.size,0); assert.equal(f.calls.length,1);
    for(let i=0;i<100;i++)f.activity(); await flush();assert.equal(f.calls.length,1);
    f.advance(30001);f.activity();await flush();assert.equal(f.pending[0].method,'GET');
    await f.complete(7);assert.equal((await f.complete(8)).method,'POST');
    assert.equal(f.node.textContent,'8');
  }
});
test('POST acknowledgement alone confirms a pending session; ambiguous POST is uncertain and not replayed', async () => {
  for(const fail of [false,true]) {
    const f=fixture();await f.complete(4);
    const pending=JSON.parse(f.storage.get(KEY));assert.equal(pending.status,'pending');
    assert.equal(f.pending[0].method,'POST');
    await f.complete(fail?null:5,fail);
    const state=JSON.parse(f.storage.get(KEY));assert.equal(state.id,pending.id);
    assert.equal(state.status,fail?'uncertain':'confirmed');
    f.activity();f.pageshow();await flush();
    await f.complete(5);
    assert.equal(f.calls.filter(c=>c.method==='POST').length,1);
  }
});
test('active GET then authoritative empty inactive 423 releases only that pending attempt', async () => {
  const f=fixture();await f.complete(9);const id=JSON.parse(f.storage.get(KEY)).id;
  await f.complete(null,false,'false',423);
  assert.equal(f.storage.size,0);assert.equal(f.node.textContent,'9');
  f.advance(30001);f.activity();assert.equal((await f.complete(9)).method,'GET');
  await f.complete(10);const state=JSON.parse(f.storage.get(KEY));
  assert.notEqual(state.id,id);assert.equal(state.status,'confirmed');
});
test('legacy v1 and abandoned pending records migrate to uncertain, never confirmed or replayed', async () => {
  for(const status of [undefined,'pending']){
    const shared=sharedState();const old={version:1,id:shared.uuid(),lastActivity:9999999,...(status?{status}:{})};
    shared.storage.set(KEY,JSON.stringify(old));const f=fixture(undefined,undefined,shared);
    await f.complete(12);assert.equal(f.calls.length,1);
    let state=JSON.parse(f.storage.get(KEY));assert.equal(state.id,old.id);assert.equal(state.status,'uncertain');
    f.advance(1000);f.activity();await flush();state=JSON.parse(f.storage.get(KEY));
    assert.equal(state.status,'uncertain');assert.equal(state.lastActivity,10001000);
    assert.equal(f.calls.filter(c=>c.method==='POST').length,0);
  }
});
test('only exact active POST acknowledgement and exact valid value body can confirm or render', async () => {
  for(const [header,status,body] of [
    [null,200,'{"value":999}'],['false',200,'{"value":999}'],['true',200,'{"value":999,"extra":1}'],
    ['true',200,'{"value":-1}'],['true',200,'{"value":1.1}'],['true',200,'{"value":"999"}'],
    ['true',200,'invalid'],['true',500,''],[null,423,''],['true',423,''],['false',423,'not-empty']
  ]){
    const f=fixture();await f.complete(3);const id=JSON.parse(f.storage.get(KEY)).id;
    f.pending.shift().resolve(999,header,status,body);await flush();
    const state=JSON.parse(f.storage.get(KEY));assert.equal(state.status,'uncertain');assert.equal(state.id,id);
    assert.equal(f.node.textContent,'3');f.activity();await flush();assert.equal(f.calls.length,2);
  }
});
test('shared Web Lock covers POST acknowledgement and deduplicates simultaneous tabs and pages', async () => {
  const shared=sharedState(),a=fixture(undefined,undefined,shared),b=fixture(undefined,undefined,shared);
  await a.complete(0);await b.complete(0);
  assert.equal(a.pending[0].method,'POST');assert.equal(b.pending.length,0);
  assert.equal(JSON.parse(shared.storage.get(KEY)).status,'pending');
  await a.complete(1);assert.equal(JSON.parse(shared.storage.get(KEY)).status,'confirmed');
  assert.equal(b.calls.length,1);
  const c=fixture(undefined,undefined,shared);await c.complete(1);
  assert.equal(c.calls.length,1);assert.equal(JSON.parse(shared.storage.get(KEY)).status,'confirmed');
});
test('late acknowledgement or locked response never overwrites another confirmed state', async () => {
  for(const status of [200,423]){
    const f=fixture();await f.complete(8);
    const replacement={version:1,id:'00000000-0000-4000-8000-000000000099',lastActivity:10000000,status:'confirmed'};
    f.storage.set(KEY,JSON.stringify(replacement));await f.complete(9,false,status===423?'false':'true',status);
    assert.deepEqual(JSON.parse(f.storage.get(KEY)),replacement);
  }
});
test('inactive lifecycle never changes existing confirmed or legacy storage', async () => {
  for(const status of ['confirmed',undefined]){
    const shared=sharedState();const state={version:1,id:shared.uuid(),lastActivity:9999999,...(status?{status}:{})};
    const before=JSON.stringify(state);shared.storage.set(KEY,before);const f=fixture(undefined,undefined,shared);
    await f.complete(15,false,'false');f.advance(30001);f.activity();await f.complete(15,false,'false');
    f.visibility();await f.complete(15,false,'false');
    assert.equal(f.storage.get(KEY),before);assert.equal(f.calls.filter(c=>c.method==='POST').length,0);
  }
});
test('storage and lock failures are display-only, including failed reads and writes', async () => {
  for(const kind of ['read','write','lock','no-lock']){
    const shared=sharedState();
    if(kind==='read')shared.storage.get=()=>{throw Error('blocked');};
    if(kind==='write')shared.storage.set=()=>{throw Error('blocked');};
    if(kind==='lock')shared.locks.request=async()=>{throw Error('blocked');};
    if(kind==='no-lock')shared.locks=undefined;
    const f=fixture(undefined,undefined,shared);await f.complete(17);
    assert.equal(f.calls.length,1);assert.equal(f.storage.size,0);assert.equal(f.node.textContent,'17');
  }
});
test('malformed localStorage JSON stays unchanged and display-only after active readiness', async () => {
  for (const malformed of ['{', '{"version":1,', 'not-json']) {
    const shared=sharedState();shared.storage.set(KEY,malformed);
    const f=fixture(undefined,undefined,shared);await f.complete(17);
    assert.equal(f.node.textContent,'17');assert.equal(f.storage.get(KEY),malformed);
    assert.equal(f.calls.filter(c=>c.method==='POST').length,0);
    f.advance(30001);f.activity();await flush();
    assert.equal(f.storage.get(KEY),malformed);
    assert.equal(f.calls.filter(c=>c.method==='POST').length,0);
  }
});
test('POST timeout keeps one uncertain UUID across another tab and fresh readiness', async () => {
  const shared=sharedState(),a=fixture(undefined,undefined,shared);await a.complete(6);
  const id=JSON.parse(a.storage.get(KEY)).id;a.timeout();await flush();
  assert.equal(JSON.parse(a.storage.get(KEY)).status,'uncertain');
  const b=fixture(undefined,undefined,shared);await b.complete(7);
  a.advance(30001);a.activity();await flush();a.refresh();await a.complete(7);
  assert.equal(JSON.parse(a.storage.get(KEY)).id,id);assert.equal(JSON.parse(a.storage.get(KEY)).status,'uncertain');
  assert.equal(a.calls.filter(c=>c.method==='POST').length,1);assert.equal(b.calls.filter(c=>c.method==='POST').length,0);
});
test('malformed or failed readiness cannot create a pending session', async () => {
  for(const body of ['{"value":1,"active":true}','{"value":"1"}','{"value":-1}','[]','null','bad']){
    const f=fixture();await flush();f.pending.shift().resolve(1,'true',200,body);await flush();
    assert.equal(f.storage.size,0);assert.equal(f.calls.length,1);assert.equal(f.node.textContent,'Tidak tersedia');
  }
});
test('fresh readiness is required before activity can create an expired session', async () => {
  const f=fixture();await f.complete(0);await f.complete(1);const before=f.storage.get(KEY);
  f.expire();f.activity();assert.equal((await f.complete(1,false,'false')).method,'GET');
  assert.equal(f.storage.get(KEY),before);assert.equal(f.calls.filter(c=>c.method==='POST').length,1);
});
test('missing and disabled configuration fails closed before session claims', async () => {
  for (const config of [null, {}, {mode:'disabled',endpoint:PROD}]) {
    const f=fixture(config); await flush();
    assert.equal(f.calls.length,0); assert.equal(f.storage.size,0);
    assert.equal(f.node.textContent,'Tidak tersedia');
  }
});
test('configuration strictly isolates page origins and endpoint environments', async () => {
  const allowed = [
    ['production',PROD,'https://www.mdeelicious.com'], ['production',PROD,'https://mdeelicious.com'],
    ['qa',QA,'http://localhost:8080'], ['qa',QA,'http://127.0.0.1:8000'],
    ['qa','http://localhost:8787','http://localhost:8000'], ['qa','http://127.0.0.1:8787','http://127.0.0.1:8000']
  ];
  for (const [mode,endpoint,origin] of allowed) {
    const f=fixture({mode,endpoint},origin); assert.equal((await f.complete(0)).method,'GET'); const post=await f.complete(1);
    assert.equal(post.url,endpoint+'/public/visit');
    assert.equal(post.options.credentials,'omit'); assert.equal(post.options.referrerPolicy,'no-referrer');
    assert.equal(post.options.redirect,'error'); assert.equal(post.options.cache,'no-store');
    assert.equal(post.options.headers.Authorization,undefined);
    assert.match(JSON.parse(post.options.body).visit,/^[a-f0-9-]{36}$/);
    f.refresh(); assert.equal((await f.complete(1)).url,endpoint+'/public/total');
  }
  const denied = [
    ['production',QA,'https://www.mdeelicious.com'], ['production',PROD,'http://localhost:8000'],
    ['production',PROD,'https://preview.vercel.app'], ['qa',PROD,'http://localhost:8000'],
    ['qa',QA,'https://www.mdeelicious.com'], ['qa',QA,'https://preview.vercel.app'],
    ['unknown',PROD,'https://www.mdeelicious.com'],
    ...['',PROD+'/',PROD+'/public',PROD+'?x',PROD+'#x',PROD+'?',PROD+'#',PROD.replace('https://','https://user@'),PROD+':443','https://evil.workers.dev','http://mdee-visits.mdeeliciousofficial.workers.dev'].map(endpoint=>['production',endpoint,'https://www.mdeelicious.com']),
    ...['http://localhost:8787/path','http://127.0.0.2:8787','http://localhost.evil:8787','http://user@localhost:8787','http://localhost:8787?x','https://example.com'].map(endpoint=>['qa',endpoint,'http://localhost:8000'])
  ];
  for (const [mode,endpoint,origin] of denied) {
    const f=fixture({mode,endpoint},origin); await flush();
    assert.equal(f.calls.length,0,JSON.stringify([mode,endpoint,origin]));
    assert.equal(f.storage.size,0); assert.equal(f.node.textContent,'Tidak tersedia');
  }
});
test('local activation browser fixture has a valid denied-consent expiry expression', () => {
  const source=fs.readFileSync(path.join(__dirname,'counter_activation_e2e.py'),'utf8');
  const matches=[...source.matchAll(/expires:(Date\.now\(\)\+[^}]+)}/g)];
  assert.equal(matches.length,1,'exactly one denied-consent expiry fixture');
  const expiry=vm.runInNewContext(matches[0][1],{Date:{now:()=>1000}});
  assert.equal(expiry,1000+24*60*60*1000);
});

test('tracked production release config pins the endpoint and only two official origins; all nine pages load it before counter', async () => {
  const window={}; vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../asset/mdee-visit-counter-config.js'),'utf8'),{window});
  assert.equal(window.MDEE_VISITS_CONFIG.mode,'production'); assert.equal(window.MDEE_VISITS_CONFIG.endpoint,PROD);
  assert.equal(Object.isFrozen(window.MDEE_VISITS_CONFIG),true);
  for (const origin of ['https://www.mdeelicious.com','https://mdeelicious.com']) {
    const f=fixture(window.MDEE_VISITS_CONFIG,origin); await flush();
    assert.equal(f.calls.length,1); assert.equal(f.calls[0].url,PROD+'/public/total');
    assert.equal(f.calls[0].method,'GET'); assert.equal(f.storage.size,0);
    await f.complete(0,false,'false'); assert.equal(f.calls.length,1); assert.equal(f.storage.size,0);
  }
  for (const origin of ['http://localhost:8000','https://preview.vercel.app','http://www.mdeelicious.com','https://www.mdeelicious.com.evil.test']) {
    const f=fixture(window.MDEE_VISITS_CONFIG,origin); await flush();
    assert.equal(f.calls.length,0); assert.equal(f.storage.size,0);
  }
  assert.deepEqual(Object.keys(window.MDEE_VISITS_CONFIG).sort(),['endpoint','mode']);
  const pages=['index','home-shop','recipes','how-it-works','our-story','contact','mi-goreng-mamak','nasi-goreng-kampung','privacy'];
  for(const page of pages){const html=fs.readFileSync(path.join(__dirname,'../'+page+'.html'),'utf8');assert.match(html,/<script defer src="\/asset\/mdee-visit-counter-config.js"><\/script>\s*<script defer src="\/asset\/mdee-visit-counter.js"><\/script>/);}
});
test('failed refresh cannot erase an authoritative total', async () => {
  const f = fixture(); await f.complete(1); await f.complete(2); f.refresh(); await f.complete(null, true);
  assert.equal(f.node.textContent, '2');
  assert.equal(f.node.attrs['data-mdee-visit-stale'],'true','Last known total must be labelled, not presented as a fresh total');
  f.refresh();await f.complete(3);assert.equal(f.node.attrs['data-mdee-visit-stale'],undefined);
});
test('lifecycle readiness precedes a renewed POST and requests never overlap', async () => {
  const f=fixture();await f.complete(0);await f.complete(1);f.expire();f.visibility();await flush();
  assert.equal(f.pending.length,1);assert.equal((await f.complete(1)).method,'GET');
  assert.equal((await f.complete(2)).method,'POST');
  assert.equal(f.pending.length,0);assert.equal(f.node.textContent,'2');
});
test('initial claim, BroadcastChannel, pageshow and activity share one request order', async () => {
  const f=fixture();f.refresh();f.pageshow();f.activity();await flush();
  for(const method of ['GET','POST','GET','GET']){
    assert.equal(f.pending.length,1);assert.equal((await f.complete(1)).method,method);
  }
  assert.equal(f.pending.length,0);
  f.expire();f.activity();f.activity();f.pageshow();f.refresh();await flush();
  for(const method of ['GET','POST','GET','GET']){
    assert.equal(f.pending.length,1);assert.equal((await f.complete(2)).method,method);
  }
  assert.equal(f.pending.length,0);assert.equal(f.calls.filter(c=>c.method==='POST').length,2);
});
test('API failures before any authoritative response never fabricate a count; queue recovers', async () => {
  const f = fixture(); await f.complete(null, true);
  assert.equal(f.node.textContent, 'Tidak tersedia');
  f.refresh(); await f.complete(null, true);
  assert.equal(f.node.textContent, 'Tidak tersedia');
  f.refresh(); await f.complete(0);await f.complete(1);
  assert.equal(f.node.textContent, '1');assert.equal(f.pending.length,0);
  assert.equal(f.calls.filter(c => c.method === 'POST').length, 1);
});
test('expired lifecycle readiness and older snapshots cannot lower the total', async () => {
  const f=fixture();await f.complete(0);await f.complete(1);f.expire();f.visibility();
  assert.equal((await f.complete(1)).method,'GET');assert.equal((await f.complete(2)).method,'POST');
  f.refresh();await f.complete(1);assert.equal(f.node.textContent,'2');
  f.refresh();await f.complete(null,true);assert.equal(f.node.textContent,'2');
  assert.equal(f.node.attrs['data-mdee-visit-stale'],'true');
  assert.equal(f.pending.length,0);assert.equal(f.calls.filter(c=>c.method==='POST').length,2);
});
