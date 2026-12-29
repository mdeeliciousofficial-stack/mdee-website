"""Local browser tests; controlled counter responses, NEVER Production totals."""
import sys,pathlib,json,base64,time,urllib.parse
sys.path.insert(0,str(pathlib.Path(__file__).parent))
import analytics_smoke as harness
harness.ORIGIN="http://localhost:8123"
WORKER="https://mdee-visits-qa.mdeeliciousofficial.workers.dev"
# Catch every page request: this is an offline MOCK, not a Worker integration.
PATTERNS=[{'urlPattern':'*'}]
harness.ROOT=pathlib.Path(__file__).resolve().parents[1]
OUT=pathlib.Path(sys.argv[1]) if len(sys.argv)>1 else pathlib.Path('counter-browser-evidence')
OUT.mkdir(parents=True,exist_ok=True)
class CounterBrowser(harness.Chrome):
 def __init__(self,out):
  self.total=0;self.seen=set();self.api_calls=[];self.fail_api=False;self.active=True;self.lock_next_post=False;self.fixture_enabled=False;super().__init__(out)
  self.cmd('Fetch.enable',{'patterns':PATTERNS})
 def navigate(self,path='/',width=1440,host=None):
  return super().navigate(path,width,host or harness.ORIGIN)
 def handle(self,message):
  old=self.sid
  if message.get('sessionId'):self.sid=message['sessionId']
  try:self.route(message)
  finally:self.sid=old
 def route(self,message):
  p=message.get('params',{})
  msg=message
  if msg.get('method')=='Fetch.requestPaused' and urllib.parse.urlsplit(p['request']['url']).path=='/asset/mdee-visit-counter-config.js' and self.fixture_enabled:
   body='window.MDEE_VISITS_CONFIG='+json.dumps({'mode':'qa','endpoint':WORKER})+';'
   self.send('Fetch.fulfillRequest',{'requestId':p['requestId'],'responseCode':200,'responseHeaders':[{'name':'Content-Type','value':'application/javascript'}],'body':base64.b64encode(body.encode()).decode()});return
  if msg.get('method')=='Fetch.requestPaused' and p['request']['url'].startswith(WORKER+'/'):
   assert urllib.parse.urlsplit(p['request']['url']).path in ['/public/visit','/public/total']
   if p['request']['method']=='OPTIONS':
    self.send('Fetch.fulfillRequest',{'requestId':p['requestId'],'responseCode':204,'responseHeaders':self.cors(),'body':''});return
   req=p['request'];self.api_calls.append(req);code=503 if self.fail_api else 200
   if req['method']=='POST' and self.lock_next_post:self.active=False;self.lock_next_post=False
   if not self.fail_api and req['method']=='POST' and not self.active:
    self.send('Fetch.fulfillRequest',{'requestId':p['requestId'],'responseCode':423,'responseHeaders':self.cors(),'body':''});return
   if not self.fail_api and req['method']=='POST':
    visit=json.loads(req.get('postData','{}'))['visit']
    if visit not in self.seen:self.seen.add(visit);self.total+=1
   payload={'error':'Unavailable'} if self.fail_api else {'value':self.total}
   self.send('Fetch.fulfillRequest',{'requestId':p['requestId'],'responseCode':code,'responseHeaders':self.cors()+[{'name':'Content-Type','value':'application/json'}],'body':base64.b64encode(json.dumps(payload).encode()).decode()});return
  if msg.get('method')=='Fetch.requestPaused':
   if p['request']['url']=='https://ajax.googleapis.com/ajax/libs/webfont/1.6.26/webfont.js':
    # Explicit offline font-loader mock; screenshots use local fallback fonts.
    body='window.WebFont={load:function(){}};'
    self.send('Fetch.fulfillRequest',{'requestId':p['requestId'],'responseCode':200,'responseHeaders':[{'name':'Content-Type','value':'application/javascript'}],'body':base64.b64encode(body.encode()).decode()});return
   host=urllib.parse.urlsplit(p['request']['url']).hostname or ''
   if host!='localhost' and not host.endswith('google-analytics.com'):
    self.send('Fetch.fulfillRequest',{'requestId':p['requestId'],'responseCode':204,'responseHeaders':[],'body':''});return
  super().handle(msg)
 def cors(self):
  return [{'name':'Access-Control-Allow-Origin','value':harness.ORIGIN},{'name':'Access-Control-Allow-Methods','value':'GET, POST, OPTIONS'},{'name':'Access-Control-Allow-Headers','value':'Content-Type'},{'name':'Access-Control-Expose-Headers','value':'X-MDEE-Counter-Active'},{'name':'X-MDEE-Counter-Active','value':'true' if self.active else 'false'}]
b=CounterBrowser(OUT)
result={'scope':'Loopback pages and cross-origin Worker CORS fixture; all counter responses intercepted locally, NO real Worker or Production traffic','passed':False}
try:
 b.navigate('/');b.settle(1)
 assert not b.api_calls and b.total==0
 assert b.ev("localStorage.getItem('mdee.visits.session.v1')") is None
 assert b.ev("document.querySelector('[data-mdee-visit-value]').textContent")=='Tidak tersedia'
 b.fixture_enabled=True;b.active=False
 b.navigate('/');b.settle(1)
 assert b.total==0 and all(x['method']=='GET' for x in b.api_calls)
 assert b.ev("localStorage.getItem('mdee.visits.session.v1')") is None
 assert b.ev("document.querySelector('[data-mdee-visit-value]').textContent")=='0'
 # Same document activation through a lifecycle readiness refresh, no reload.
 b.active=True;b.lock_next_post=True;b.ev("document.dispatchEvent(new Event('visibilitychange'))");b.settle(1)
 assert b.total==0,'Mock gate race committed an increment'
 assert b.ev("localStorage.getItem('mdee.visits.session.v1')") is None,'Mock 423 consumed the session'
 b.active=True;b.ev("document.dispatchEvent(new Event('visibilitychange'))");b.settle(1)
 assert b.total==1
 assert b.ev("JSON.parse(localStorage.getItem('mdee.visits.session.v1')).status")=='confirmed'
 b.navigate('/')
 assert b.ev("!!document.querySelector('[data-mdee-visit-value]')"),'Missing public footer visitor counter'
 b.settle(1);assert b.total==1,(b.total,b.api_calls)
 assert not b.collect and not b.ev("!!document.querySelector('#mdee-ga4-tag')")
 for page in ['/home-shop.html','/our-story.html','/contact.html','/']:
  b.navigate(page);b.settle(.5);assert b.total==1,'Navigation/refresh incremented existing session'
 b.click('[data-mdee-consent="denied"]');b.settle(.5);assert b.total==1
 b.ev("(()=>{const k='mdee.visits.session.v1',s=JSON.parse(localStorage.getItem(k));s.lastActivity=Date.now()-30*60*1000-1;localStorage.setItem(k,JSON.stringify(s))})()")
 b.navigate('/home-shop.html');b.settle(1);assert b.total==2,'Expired session did not add one visit'
 b.fail_api=True;b.navigate('/our-story.html');b.settle(1)
 assert b.ev("document.querySelector('[data-mdee-visit-value]').textContent")=='Tidak tersedia'
 assert b.total==2
 b.fail_api=False
 for width in [1440,390]:
  for page in ['/','/home-shop.html','/our-story.html','/contact.html']:
   b.navigate(page,width);b.settle(1)
   assert b.total==2
   b.ev("document.querySelector('[data-mdee-visit-counter]').scrollIntoView({block:'center',behavior:'instant'})");b.settle(.5)
   g=b.ev("(()=>{const r=document.querySelector('[data-mdee-visit-counter]').getBoundingClientRect();return {inner:innerWidth,scroll:document.documentElement.scrollWidth,left:r.left,right:r.right}})()")
   assert g['scroll']<=g['inner'] and g['left']>=0 and g['right']<=width,(page,width,g)
   b.screenshot(('home' if page=='/' else page.strip('/').replace('.html',''))+'-counter-'+str(width)+'.png')
 # A failed refresh after a valid total must visibly label the last known value.
 b.navigate('/',390);b.settle(1);b.fail_api=True
 b.ev("document.dispatchEvent(new Event('visibilitychange'))");b.settle(1)
 assert b.ev("document.querySelector('[data-mdee-visit-value]').textContent")=='2'
 assert b.ev("document.querySelector('[data-mdee-visit-value]').getAttribute('data-mdee-visit-stale')")=='true'
 b.ev("document.querySelector('[data-mdee-visit-counter]').scrollIntoView({block:'center',behavior:'instant'})");b.screenshot('home-counter-390-stale.png')
 b.fail_api=False;b.ev("document.dispatchEvent(new Event('visibilitychange'))");b.settle(1)
 assert b.ev("document.querySelector('[data-mdee-visit-value]').getAttribute('data-mdee-visit-stale')") is None
 # Trusted activity renews the shared inactivity deadline without incrementing.
 b.ev("(()=>{const k='mdee.visits.session.v1',s=JSON.parse(localStorage.getItem(k));s.lastActivity=Date.now()-29*60*1000;localStorage.setItem(k,JSON.stringify(s))})()")
 b.cmd('Input.dispatchKeyEvent',{'type':'keyDown','key':'a','code':'KeyA','windowsVirtualKeyCode':65});b.cmd('Input.dispatchKeyEvent',{'type':'keyUp','key':'a','code':'KeyA','windowsVirtualKeyCode':65});b.settle(1)
 assert b.total==2
 assert b.ev("Date.now()-JSON.parse(localStorage.getItem('mdee.visits.session.v1')).lastActivity<5000")
 b.ev("(()=>{const k='mdee.visits.session.v1',s=JSON.parse(localStorage.getItem(k));s.lastActivity=Date.now()-30*60*1000-1;localStorage.setItem(k,JSON.stringify(s))})()")
 b.cmd('Input.dispatchKeyEvent',{'type':'keyDown','key':'b','code':'KeyB','windowsVirtualKeyCode':66});b.cmd('Input.dispatchKeyEvent',{'type':'keyUp','key':'b','code':'KeyB','windowsVirtualKeyCode':66});b.settle(1)
 assert b.total==3,'In-place activity after idle timeout must start one new session'
 # Two tabs start concurrently against one real browser storage/lock manager.
 first=b.sid;b.ev('localStorage.clear()');b.sid=None
 target=b.cmd('Target.createTarget',{'url':'about:blank'})['targetId'];second=b.cmd('Target.attachToTarget',{'targetId':target,'flatten':True})['sessionId'];b.sid=second
 for d in ['Page','Runtime','Network']:b.cmd(d+'.enable')
 b.cmd('Page.addScriptToEvaluateOnNewDocument',{'source':'window.__mdeeQaDocument=String(Date.now())+Math.random();'})
 b.cmd('Fetch.enable',{'patterns':PATTERNS})
 b.cmd('Page.navigate',{'url':harness.ORIGIN+'/home-shop.html'});b.sid=first;b.cmd('Page.navigate',{'url':harness.ORIGIN+'/our-story.html'});b.settle(5)
 assert b.total==4,'Concurrent tabs produced duplicate increments'
 b.sid=second;sid2=b.ev("JSON.parse(localStorage.getItem('mdee.visits.session.v1')).id");b.sid=first;assert b.ev("JSON.parse(localStorage.getItem('mdee.visits.session.v1')).id")==sid2
 b.cmd('Target.closeTarget',{'targetId':target});b.settle(1)
 # Fail-closed compatibility paths remain display-only rather than double-count.
 for source in ["Object.defineProperty(navigator,'locks',{value:undefined})","Storage.prototype.setItem=function(){throw new Error('storage blocked')}"]:
  b.ev('localStorage.clear()');hook=b.cmd('Page.addScriptToEvaluateOnNewDocument',{'source':source})['identifier'];b.navigate('/');b.settle(1)
  assert b.total==4
  assert b.ev("document.querySelector('[data-mdee-visit-value]').textContent")=='4'
  b.cmd('Page.removeScriptToEvaluateOnNewDocument',{'identifier':hook})
 assert not b.collect
 assert not b.errors,b.errors
 result.update(disabled_no_network_or_claim=True,readonly_no_session_or_post=True,same_document_activation=True,mocked_active_to_locked_race=True,acknowledged_session=True,cross_origin_cors_fixture=True,trusted_activity_renews_session=True,in_place_idle_session=True,multi_tab_single_increment=True,storage_and_lock_fail_closed=True)
 result.update(passed=True,session_navigation_refresh=True,expired_session=True,ga_reject_independent=True,api_failure_no_fake_number=True,views=8,total_fixture=b.total)
 print('COUNTER_BROWSER_PASS',json.dumps(result),flush=True)
finally:
 result['api_methods']=[x['method'] for x in b.api_calls];result['runtime_errors']=b.errors
 (OUT/'counter-browser.json').write_text(json.dumps(result,indent=2),encoding='utf-8');b.close()
