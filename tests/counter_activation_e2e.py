"""Actual Chrome -> local workerd/D1 activation QA, no remote account.
Uses a fresh output directory; never resets/reuses an existing database.
"""
import argparse
import functools
import http.server
import json
import pathlib
import threading
import time
from counter_direct_e2e import DirectChrome,Site,Worker,ROOT,PAGES,wait_value

class GateChrome(DirectChrome):
    def __init__(self,*args):
        self.hold_next_post=False
        self.held_request=None
        super().__init__(*args)
    def handle(self,message):
        if message.get('method')=='Fetch.requestPaused':
            p=message['params'];r=p['request']
            if self.hold_next_post and r['method']=='POST' and r['url']==self.worker_origin+'/public/visit':
                self.hold_next_post=False;self.held_request=p['requestId'];return
        super().handle(message)

def storage(browser):
    return browser.ev("JSON.parse(localStorage.getItem('mdee.visits.session.v1'))")

def main():
    ap=argparse.ArgumentParser();ap.add_argument('--out',required=True,type=pathlib.Path);a=ap.parse_args()
    out=a.out.resolve();out.mkdir(parents=True,exist_ok=True)
    if (out/'d1-persistence').exists():raise ValueError('Use fresh QA output directory')
    server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Site,directory=str(ROOT)))
    origin='http://127.0.0.1:'+str(server.server_port)
    threading.Thread(target=server.serve_forever,daemon=True).start()
    report={'kind':'REAL_LOCAL_ACTIVATION_BROWSER_WORKER_D1','passed':False,'production_touched':False,'remote_counter_account_requests':0,'views':[]}
    worker=browser=None
    try:
        worker=Worker(origin,out);target=worker.ready['workerOrigin'];Site.worker_origin=target
        worker.command('mode false','mode')
        def db_check(value,receipts):
            snap=worker.command('snapshot','snapshot')
            assert snap['counter']['value']==value and len(snap['receipts']['results'])==receipts,snap
            return {'value':value,'receipt_rows':receipts}
        report['initial_readonly']=db_check(0,0)
        browser=GateChrome(out,origin,target)
        browser.cmd('Page.addScriptToEvaluateOnNewDocument',{'source':"if(location.origin==="+json.dumps(origin)+"){localStorage.setItem('mdee.analytics.consent.v1',JSON.stringify({version:1,choice:'denied',expires:Date.now()+86400000}));}"})
        for width in [1440,390]:
            for page in PAGES:
                browser.navigate('/'+page+'?phase=readonly&viewport='+str(width),width,host=origin)
                wait_value(browser,'0');assert storage(browser) is None
                browser.ev("document.querySelector('[data-mdee-visit-counter]').scrollIntoView({block:'center',behavior:'instant'})")
                browser.settle()
                box=browser.ev("(()=>{const r=document.querySelector('[data-mdee-visit-counter]').getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom}})()")
                assert box['left']>=-1 and box['right']<=width+1,box
                filename='READONLY_'+pathlib.Path(page).stem+'_'+str(width)+'.png';browser.screenshot(filename)
                report['views'].append({'page':page,'viewport':width,'value':0,'storage_absent':True,'screenshot':filename,**box})
        assert not any(r['method']=='POST' for r in browser.worker_requests)
        report['readonly_after_all_views']=db_check(0,0)
        # Deterministic real-network race: GET sees active, pause the subsequent
        # POST before it reaches the Worker, then lock the actual backend.
        worker.command('mode true','mode');browser.hold_next_post=True
        browser.navigate('/index.html?phase=lock-race',1440,host=origin)
        until=time.monotonic()+10
        while browser.held_request is None and time.monotonic()<until:
            browser.ev('document.readyState');time.sleep(.05)
        assert browser.held_request is not None,'Expected POST did not reach browser network boundary'
        pending=storage(browser);assert pending and pending.get('status')!='confirmed',pending
        worker.command('mode false','mode')
        browser.send('Fetch.continueRequest',{'requestId':browser.held_request});browser.held_request=None
        browser.settle();wait_value(browser,'0')
        until=time.monotonic()+8
        while storage(browser) is not None and time.monotonic()<until:browser.settle()
        assert storage(browser) is None,'Locked POST consumed a session'
        assert any(r['status']==423 for r in browser.worker_responses)
        report['late_lock_race']=db_check(0,0)
        # The same browser can now legitimately count one session after unlock.
        worker.command('mode true','mode')
        browser.navigate('/privacy.html?phase=active',390,host=origin);wait_value(browser,'1')
        confirmed=storage(browser);assert confirmed and confirmed.get('status')=='confirmed',confirmed
        first_id=confirmed['id'];report['first_activation']=db_check(1,1)
        browser.ev("document.querySelector('[data-mdee-visit-counter]').scrollIntoView({block:'center',behavior:'instant'})");browser.screenshot('ACTIVE_390.png')
        browser.navigate('/home-shop.html?phase=same-session',1440,host=origin);wait_value(browser,'1')
        assert storage(browser)['id']==first_id
        report['navigation_dedup']=db_check(1,1)
        browser.ev("document.querySelector('[data-mdee-visit-counter]').scrollIntoView({block:'center',behavior:'instant'})");browser.screenshot('ACTIVE_1440.png')
        # Pausing does not destroy data. A fresh would-be session stays absent.
        worker.command('mode false','mode')
        browser.ev("localStorage.removeItem('mdee.visits.session.v1')")
        browser.navigate('/index.html?phase=paused-again',390,host=origin);wait_value(browser,'1')
        assert storage(browser) is None
        report['pause_preserves_data']=db_check(1,1)
        worker.command('mode true','mode')
        browser.navigate('/privacy.html?phase=unpaused-again',390,host=origin);wait_value(browser,'2')
        second=storage(browser);assert second['status']=='confirmed' and second['id']!=first_id
        report['second_activation']=db_check(2,2)
        restarted=worker.command('restart','restarted');assert restarted['counter']['value']==2
        report['restart_persistence']=db_check(2,2)
        assert not browser.errors,browser.errors
        report['runtime_errors']=browser.errors;report['worker_requests']=browser.worker_requests;report['worker_responses']=browser.worker_responses
        report['confirmed_status_protocol']=confirmed['status'];report['passed']=True
        print(json.dumps({'passed':True,'readonly_views':len(report['views']),'readonly_total_receipts':[0,0],'late_lock_no_claim':True,'active_count_once':True,'pause_unpause_persistence':True,'final_local_total':2}))
    finally:
        if browser and not report['passed']:
            report['runtime_errors']=browser.errors;report['worker_requests']=browser.worker_requests;report['worker_responses']=browser.worker_responses
            try:report['failure_state']={'storage':storage(browser),'value':browser.ev("document.querySelector('[data-mdee-visit-value]')?.textContent")};browser.screenshot('FAILURE.png')
            except Exception:pass
        (out/'ACTIVATION_E2E.json').write_text(json.dumps(report,indent=2),encoding='utf-8')
        if browser:browser.close()
        if worker:worker.close()
        server.shutdown();server.server_close()

if __name__=='__main__':main()
