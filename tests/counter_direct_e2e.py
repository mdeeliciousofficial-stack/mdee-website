"""Real cross-origin Chrome -> workerd -> persistent D1. Local QA only.
No counter response is fulfilled or mocked by the browser harness.
"""
import argparse
import shutil
import base64
import functools
import http.server
import json
import pathlib
import queue
import subprocess
import threading
import time
import urllib.parse
from analytics_smoke import Chrome

ROOT = pathlib.Path(__file__).resolve().parents[1]
NODE = shutil.which('node') or 'node'
PAGES = ['index.html','home-shop.html','recipes.html','how-it-works.html','our-story.html','contact.html','mi-goreng-mamak.html','nasi-goreng-kampung.html','privacy.html']

class Site(http.server.SimpleHTTPRequestHandler):
    worker_origin = None
    def log_message(self, format, *args):
        pass
    def do_GET(self):
        if urllib.parse.urlsplit(self.path).path == '/asset/mdee-visit-counter-config.js':
            body = ('window.MDEE_VISITS_CONFIG=Object.freeze(' + json.dumps({'mode':'qa','endpoint':self.worker_origin}) + ');').encode()
            self.send_response(200)
            self.send_header('Content-Type','application/javascript')
            self.send_header('Cache-Control','no-store')
            self.send_header('Content-Length',str(len(body)))
            self.end_headers()
            self.wfile.write(body)
        else:
            super().do_GET()

class Worker:
    def __init__(self, origin, out):
        self.lines = queue.Queue()
        self.process = subprocess.Popen([NODE,str(ROOT/'tests/counter-direct-worker-server.mjs'),origin,str(out/'d1-persistence')], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        threading.Thread(target=self._reader, daemon=True).start()
        self.ready = self.read('ready')
    def _reader(self):
        assert self.process.stdout is not None
        for line in self.process.stdout:
            try:
                obj=json.loads(line)
                if isinstance(obj,dict) and 'type' in obj:
                    self.lines.put(obj)
            except ValueError:
                pass
    def read(self, kind):
        until=time.monotonic()+40
        while time.monotonic()<until:
            try:
                item=self.lines.get(timeout=.2)
            except queue.Empty:
                if self.process.poll() is not None:
                    assert self.process.stderr is not None
                    raise AssertionError('Local worker exited: '+self.process.stderr.read()[-3000:])
                continue
            if item['type']=='harness_error':
                raise AssertionError(item)
            if item['type']==kind:
                return item
        raise AssertionError('Local worker response timed out: '+kind)
    def command(self, text, kind):
        assert self.process.stdin is not None
        self.process.stdin.write(text+'\n');self.process.stdin.flush()
        return self.read(kind)
    def close(self):
        if self.process.poll() is None:
            try:
                self.command('quit','done');self.process.wait(timeout=10)
            except Exception:
                self.process.kill()

class DirectChrome(Chrome):
    def __init__(self, out, site, worker):
        self.allowed={site,worker}
        self.worker_origin=worker
        self.worker_requests=[]
        self.wire_headers={}
        self.worker_responses=[]
        self.blocked_external=[]
        super().__init__(out)
        self.cmd('Fetch.disable')
        self.cmd('Fetch.enable',{'patterns':[{'urlPattern':'*'}]})
    def handle(self,message):
        method=message.get('method');p=message.get('params',{})
        if method=='Network.requestWillBeSentExtraInfo':
            self.wire_headers[p['requestId']]={k.lower():v for k,v in p.get('headers',{}).items()}
        if method=='Runtime.exceptionThrown':
            self.errors.append(p)
        if method=='Network.requestWillBeSent':
            request=p['request'];self.requests.append(request)
            if request['url'].startswith(self.worker_origin+'/'):
                headers={k.lower():v for k,v in request.get('headers',{}).items()}
                self.worker_requests.append({'request_id':p['requestId'],'method':request['method'],'url':request['url'],'authorization_present':'authorization' in headers,'cookie_present':'cookie' in headers,'referer_present':'referer' in headers,'body':request.get('postData')})
        if method=='Network.responseReceived' and p['response']['url'].startswith(self.worker_origin+'/'):
            self.worker_responses.append({'url':p['response']['url'],'status':p['response']['status'],'headers':p['response'].get('headers',{})})
        if method!='Fetch.requestPaused':
            return
        req=p['request'];u=urllib.parse.urlsplit(req['url']);origin=u.scheme+'://'+u.netloc
        static_hosts={'d3e54v103j8qbb.cloudfront.net','cdnjs.cloudflare.com','ajax.googleapis.com','fonts.googleapis.com','fonts.gstatic.com','cdn.prod.website-files.com','assets.website-files.com','assets-global.website-files.com'}
        if origin in self.allowed or (u.hostname in static_hosts and p.get('resourceType') in ['Script','Font','Stylesheet','Image']):
            self.send('Fetch.continueRequest',{'requestId':p['requestId']})
        else:
            self.blocked_external.append({'url':req['url'],'type':p.get('resourceType')})
            self.send('Fetch.fulfillRequest',{'requestId':p['requestId'],'responseCode':204,'body':''})


def wait_value(browser, expected, seconds=12):
    value=None
    until=time.monotonic()+seconds
    while time.monotonic()<until:
        value=browser.ev("document.querySelector('[data-mdee-visit-value]')?.textContent")
        if value==expected:
            return
        browser.ev('document.readyState');time.sleep(.1)
    raise AssertionError({'expected':expected,'actual':value})


def main():
    ap=argparse.ArgumentParser();ap.add_argument('--out',required=True,type=pathlib.Path);ap.add_argument('--quick',action='store_true');args=ap.parse_args()
    out=args.out.resolve();out.mkdir(parents=True,exist_ok=True)
    site=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Site,directory=str(ROOT)))
    site_origin='http://127.0.0.1:'+str(site.server_port)
    threading.Thread(target=site.serve_forever,daemon=True).start()
    worker=browser=None
    report={'kind':'REAL_LOCAL_CROSS_ORIGIN_BROWSER_WORKER_D1','passed':False,'remote_cloudflare_requests':0,'production_touched':False,'views':[]}
    try:
        worker=Worker(site_origin,out);worker_origin=worker.ready['workerOrigin'];Site.worker_origin=worker_origin
        browser=DirectChrome(out,site_origin,worker_origin)
        browser.navigate('/index.html?private=REFERRER_CANARY#SECRET_FRAGMENT',1440,host=site_origin)
        wait_value(browser,'1')
        report['counter_before_ga4_consent']=True
        report['initial_ga4_choice']=browser.ev("localStorage.getItem('mdee.analytics.consent.v1')")
        assert report['initial_ga4_choice'] is None
        if browser.ev("!!document.querySelector('[data-mdee-consent=\"denied\"]')"):
            browser.click('[data-mdee-consent="denied"]')
        else:
            browser.ev("localStorage.setItem('mdee.analytics.consent.v1',JSON.stringify({version:1,choice:'denied',expires:Date.now()+86400000}))")
        widths=[390] if args.quick else [1440,390]
        pages=PAGES[:1] if args.quick else PAGES
        for width in widths:
            for page in pages:
                browser.navigate('/'+page,width,host=site_origin)
                wait_value(browser,'1')
                browser.ev("document.querySelector('[data-mdee-visit-counter]').scrollIntoView({block:'center',behavior:'instant'})")
                browser.settle()
                geometry=browser.ev("(()=>{const e=document.querySelector('[data-mdee-visit-counter]'),r=e.getBoundingClientRect(),s=getComputedStyle(e);return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:innerWidth,color:s.color,background:s.backgroundColor,value:document.querySelector('[data-mdee-visit-value]').textContent,ga4Choice:JSON.parse(localStorage.getItem('mdee.analytics.consent.v1')).choice,googleTag:[...document.scripts].some(s=>s.src.includes('googletagmanager.com'))}})()")
                assert geometry['left']>=-1 and geometry['right']<=width+1, geometry
                assert geometry['value']=='1' and geometry['ga4Choice']=='denied' and not geometry['googleTag'], geometry
                name='direct-'+pathlib.Path(page).stem+'-'+str(width)+'.png';browser.screenshot(name)
                report['views'].append({'page':page,'viewport':width,'screenshot':name,**geometry})
        before=worker.command('snapshot','snapshot')
        assert before['counter']['value']==1 and len(before['receipts']['results'])==1, before
        session=json.loads(browser.ev("localStorage.getItem('mdee.visits.session.v1')"))
        report['same_browser_session_id']=session['id']
        restarted=worker.command('restart','restarted')
        assert restarted['workerOrigin']==worker_origin and restarted['counter']['value']==1
        browser.navigate('/privacy.html',390,host=site_origin);wait_value(browser,'1')
        after=worker.command('snapshot','snapshot')
        assert after['counter']['value']==1 and len(after['receipts']['results'])==1, after
        report['runtime_restart_persistence']={'before':before['counter']['value'],'after':after['counter']['value'],'receipt_rows':len(after['receipts']['results'])}
        report['worker_requests']=browser.worker_requests
        report['wire_header_checks']=[{'method':r['method'],'wire_headers_available':r['request_id'] in browser.wire_headers,'referer':browser.wire_headers.get(r['request_id'],{}).get('referer')} for r in browser.worker_requests]
        for r in browser.worker_requests:
            # requestWillBeSent can contain provisional headers before referrer
            # policy. ExtraInfo describes the actual on-wire HTTP headers.
            assert r['request_id'] in browser.wire_headers, 'Missing on-wire header evidence'
            headers=browser.wire_headers[r['request_id']]
            r['provisional_referer_present']=r['referer_present']
            r.update(authorization_present='authorization' in headers,cookie_present='cookie' in headers,referer_present='referer' in headers)
        assert browser.worker_requests and not any(r['authorization_present'] or r['cookie_present'] or r['referer_present'] for r in browser.worker_requests), report['wire_header_checks']
        posts=[r for r in browser.worker_requests if r['method']=='POST']
        assert len(posts)==1 and set(json.loads(posts[0]['body']))=={'visit'}, posts
        assert all('/public/' in r['url'] and 'CANARY' not in r['url'] and 'SECRET_FRAGMENT' not in r['url'] for r in browser.worker_requests)
        assert any(r['method']=='OPTIONS' for r in browser.worker_requests), 'No real browser CORS preflight observed'
        assert not browser.errors, browser.errors
        report['real_browser_cors_preflight']=True
        report['browser_counter_post_count']=len(posts)
        report['worker_requests']=browser.worker_requests
        report['worker_responses']=browser.worker_responses
        report['runtime_errors']=browser.errors
        worker.close();worker=None
        browser.navigate('/index.html',390,host=site_origin)
        wait_value(browser,'Tidak tersedia')
        assert browser.ev("!!document.querySelector('a[href*=\"home-shop\"]')")
        report['offline_api_no_fake_count']=True
        assert len(report['views'])==len(pages)*len(widths)
        report['passed']=True
        print(json.dumps({'passed':True,'real_browser_views':len(report['views']),'counter_total':1,'post_count':len(posts),'restart_persistence':True,'real_cors_preflight':True,'offline_api_no_fake_count':True}),flush=True)
    finally:
        (out/'direct-e2e.json').write_text(json.dumps(report,indent=2),encoding='utf-8')
        if browser:browser.close()
        if worker:worker.close()
        site.shutdown()

if __name__=='__main__':
    main()
