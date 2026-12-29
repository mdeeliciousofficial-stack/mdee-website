"""Simulate lost POST response AFTER actual local D1 commit; no remote API."""
import argparse
import functools
import http.server
import json
import pathlib
import threading
import time
from counter_direct_e2e import DirectChrome,Site,Worker,ROOT,wait_value

class ResponseLossChrome(DirectChrome):
    def __init__(self,*args):
        self.drop_next_response=True
        self.dropped=0
        super().__init__(*args)
        self.cmd('Fetch.enable',{'patterns':[{'urlPattern':'*'},{'urlPattern':self.worker_origin+'/public/visit','requestStage':'Response'}]})
    def handle(self,message):
        if message.get('method')=='Fetch.requestPaused':
            p=message['params']
            if 'responseStatusCode' in p or 'responseErrorReason' in p:
                r=p['request']
                if self.drop_next_response and r['method']=='POST' and r['url']==self.worker_origin+'/public/visit':
                    assert p.get('responseStatusCode')==200,p.get('responseStatusCode')
                    self.drop_next_response=False;self.dropped+=1
                    self.send('Fetch.failRequest',{'requestId':p['requestId'],'errorReason':'Failed'})
                else:self.send('Fetch.continueResponse',{'requestId':p['requestId']})
                return
        super().handle(message)

def main():
    ap=argparse.ArgumentParser();ap.add_argument('--out',required=True,type=pathlib.Path);a=ap.parse_args()
    out=a.out.resolve();out.mkdir(parents=True,exist_ok=True)
    if (out/'d1-persistence').exists():raise ValueError('Fresh QA directory required')
    server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Site,directory=str(ROOT)))
    origin='http://127.0.0.1:'+str(server.server_port)
    threading.Thread(target=server.serve_forever,daemon=True).start()
    worker=browser=None
    report={'kind':'REAL_LOCAL_D1_COMMIT_WITH_SIMULATED_RESPONSE_LOSS','passed':False,'remote_counter_account_requests':0,'production_touched':False}
    try:
        worker=Worker(origin,out);Site.worker_origin=worker.ready['workerOrigin']
        browser=ResponseLossChrome(out,origin,worker.ready['workerOrigin'])
        browser.navigate('/index.html?phase=lost-post-response',390,host=origin)
        until=time.monotonic()+10;state=None
        while time.monotonic()<until:
            state=browser.ev("JSON.parse(localStorage.getItem('mdee.visits.session.v1'))")
            if state and state.get('status')=='uncertain':break
            browser.ev('document.readyState');time.sleep(.1)
        assert state and state['status']=='uncertain',state
        assert browser.dropped==1
        snap=worker.command('snapshot','snapshot')
        assert snap['counter']['value']==1 and len(snap['receipts']['results'])==1,snap
        first_id=state['id']
        posts_before=len([r for r in browser.worker_requests if r['method']=='POST']);assert posts_before==1
        report['after_loss']={'state':state,'actual_d1_value':1,'receipt_rows':1,'post_requests':posts_before}
        browser.navigate('/privacy.html?phase=after-lost-response',390,host=origin);wait_value(browser,'1')
        later=browser.ev("JSON.parse(localStorage.getItem('mdee.visits.session.v1'))")
        assert later['id']==first_id and later['status']=='uncertain',later
        assert len([r for r in browser.worker_requests if r['method']=='POST'])==1
        snap=worker.command('snapshot','snapshot');assert snap['counter']['value']==1 and len(snap['receipts']['results'])==1
        assert not browser.errors,browser.errors
        report.update(passed=True,after_navigation={'status':later['status'],'same_uuid':True,'actual_d1_value':1,'receipt_rows':1,'post_requests':1},response_loss_count=browser.dropped,runtime_errors=browser.errors)
        print(json.dumps({'passed':True,'d1_commit_value':1,'lost_ack_status':'uncertain','post_requests_before_and_after_navigation':1,'no_new_uuid_or_replay':True}))
    finally:
        if browser and not report['passed']:
            report['runtime_errors']=browser.errors;report['worker_requests']=browser.worker_requests
        (out/'RESPONSE_LOSS_E2E.json').write_text(json.dumps(report,indent=2),encoding='utf-8')
        if browser:browser.close()
        if worker:worker.close()
        server.shutdown();server.server_close()

if __name__=='__main__':main()
