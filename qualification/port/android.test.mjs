// Only loopback listeners and simulated Chrome events. No ADB or browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {fileURLToPath} from 'node:url';
import {once} from 'node:events';
import {serve} from '../browser/server.mjs';
import {gateway} from './gateway.mjs';
import {openAndroid} from './android.mjs';

test('real worker requests USB binding before any connection or image and refuses a bad link',
  {timeout:8000},async t=>{
  const cwd=fileURLToPath(new URL('../',import.meta.url));
  const proc=spawn(process.execPath,['port/worker.mjs','chrome','none','android-usb'],
    {cwd,env:{SHERLOQ_ASSETS:cwd,SHERLOQ_PANEL_PIPE:'1',
      SHERLOQ_INPUTS:fileURLToPath(new URL('../photos/panels/inputs.json',import.meta.url))}});
  const exit=once(proc,'exit');
  t.after(()=>{if(proc.exitCode===null)proc.kill();});
  const replies=[];
  for await(const line of createInterface({input:proc.stdout})){
    const reply=JSON.parse(line);
    replies.push(reply);
    if(reply.type==='android-bind'){
      assert.ok(reply.port>=1024&&reply.port<=65535);
      proc.stdin.write('{"type":"android-connect","port":0,"arch":"invalid"}\n');
    }
  }
  await exit;
  assert.deepEqual(replies.map(r=>r.type),['android-bind','error']);
  assert.equal(replies[1].message,'Android startup refused at local binding');
});

test('one ticket serves the exact desktop analysis modules through the USB entry',async t=>{
  const backend=await serve([]);
  t.after(()=>backend.close());
  const front=await gateway(backend,{});
  t.after(()=>front.close());
  const grant=await fetch(front.start,{redirect:'manual'});
  assert.equal(grant.status,303);
  const cookie=grant.headers.get('set-cookie').split(';')[0];
  assert.equal((await fetch(front.start,{redirect:'manual'})).status,403);
  const url=front.origin+'/lab/';
  assert.equal((await fetch(url+'browser/engine.mjs')).status,403);
  for(const name of ['port/page','browser/engine','science/scientific','science/traces',
    'science/npz-traces','science/npz-layout','science/field-trace']){
    const reply=await fetch(url+name+'.mjs',{headers:{cookie}});
    assert.equal(reply.status,200,name);
    assert.equal(reply.headers.get('cross-origin-embedder-policy'),'require-corp');
    assert.equal(reply.headers.get('cache-control'),'no-store');
    assert.deepEqual(Buffer.from(await reply.arrayBuffer()),await readFile(new URL('../'+name+'.mjs',import.meta.url)));
  }
});

function rehearsal(change=()=>{},endpoint='ws://127.0.0.1:8809/devtools/browser'){
  const calls=[],errors=[],failures=[];
  let socket;
  const send=data=>socket.dispatchEvent(new MessageEvent('message',{data:JSON.stringify(data)}));
  const event=(method,params={},sessionId='mine')=>send({method,params,sessionId});
  const table={
    'Browser.getVersion':{product:'Chrome/139.0.7100.2',userAgent:'Test Android'},
    'Target.createBrowserContext':{browserContextId:'empty'},
    'Target.createTarget':{targetId:'new'},
    'Target.getTargetInfo':{targetInfo:{targetId:'new',type:'page',url:'about:blank',browserContextId:'empty'}},
    'Target.attachToTarget':{sessionId:'mine'},
    'Page.navigate':{frameId:'main'}
  };
  class Socket extends EventTarget{
    constructor(url){
      super();socket=this;
      assert.equal(url,endpoint);
      this.readyState=1;
      queueMicrotask(()=>this.dispatchEvent(new Event('open')));
    }
    send(json){
      const request=JSON.parse(json),{id,sessionId,method}=request;
      calls.push(request);
      const msg={id,sessionId,result:table[method]??{}};
      change(msg,method);
      queueMicrotask(()=>send(msg));
    }
    close(){this.readyState=3;}
  }
  const io={WebSocket:Socket,fetch:async(url,opt)=>{
    assert.equal(url,'http://127.0.0.1:8809/json/version');
    assert.equal(opt.redirect,'error');
    return {ok:true,json:async()=>({webSocketDebuggerUrl:endpoint})};
  }};
  const front={origin:'http://127.0.0.1:7000',start:'http://127.0.0.1:7000/start/local'};
  const channel={pageId:'a'.repeat(32),job:{attempt:'b'.repeat(32)}};
  const owner=openAndroid({type:'android-connect',port:8809,arch:'arm64-v8a'},front,channel,
    {lost:(...v)=>errors.push(v),record:v=>failures.push(v)},io);
  return {owner,calls,errors,failures,event,front,channel};
}

test('only the freshly created blank page can receive the ticket or a request decision',async()=>{
  const {owner,calls,errors,failures,event,front,channel}=rehearsal();
  await owner.ready;
  assert.deepEqual(owner.identity,{arch:'arm64-v8a',platform:'android',version:'139.0.7100.2'});
  const find=name=>calls.find(c=>c.method===name);
  assert.deepEqual(find('Target.createBrowserContext').params,{disposeOnDetach:true});
  assert.deepEqual(find('Browser.setDownloadBehavior').params,{browserContextId:'empty',behavior:'deny'});
  assert.deepEqual(find('Target.createTarget').params,{browserContextId:'empty',url:'about:blank'});
  assert.deepEqual(find('Target.attachToTarget').params,{targetId:'new',flatten:true});
  assert.equal(find('Page.navigate').params.url,front.start);
  assert.equal(find('Page.navigate').sessionId,'mine');
  event('Inspector.targetCrashed',{},'unrelated');
  event('Target.detachedFromTarget',{sessionId:'unrelated'});
  for(const url of [front.origin+'/port/next','http://127.0.0.1:8100/']){
    event('Fetch.requestPaused',{requestId:'one',request:{url,method:'POST'}});
  }
  assert.deepEqual(errors,[]);
  assert.deepEqual(failures,[{kind:'blocked-request'}]);
  assert.equal(find('Fetch.continueRequest').sessionId,'mine');
  assert.equal(find('Fetch.failRequest').sessionId,'mine');
  event('Page.frameNavigated',{frame:{url:'about:blank',urlFragment:'#sherloq-stop/'+channel.pageId+'/'+channel.job.attempt+'/task'}});
  assert.equal(errors[0][0],channel.job.attempt);
  await owner.close();await owner.close();
  assert.deepEqual(calls.filter(c=>!c.sessionId).map(c=>c.method),['Browser.getVersion',
    'Target.createBrowserContext','Browser.setDownloadBehavior','Target.createTarget','Target.getTargetInfo',
    'Target.attachToTarget','Target.disposeBrowserContext']);
  assert.deepEqual(find('Target.disposeBrowserContext').params,{browserContextId:'empty'});
});

test('no fallback to an existing context, non-Android browser or external debugger',async()=>{
  for(const [step,change,endpoint] of [
    ['Browser.getVersion',m=>{m.result.userAgent='Desktop';}],
    ['Target.createBrowserContext',m=>{m.error={};}],
    ['Target.getTargetInfo',m=>{m.result.targetInfo.browserContextId='other';}],
    ['Target.attachToTarget',m=>{m.result.sessionId='';}],
    ['Fetch.enable',m=>{m.error={};}],
    [null,null,'ws://192.0.2.1:8809/devtools/browser'],
    [null,null,'ws://127.0.0.1:8809/devtools/page/abcdef']
  ]){
    const {calls,owner}=rehearsal((m,k)=>{if(k===step)change(m);},endpoint);
    await assert.rejects(owner.ready);
    await owner.close();
    assert.ok(!calls.some(c=>['Page.navigate','Target.closeTarget','Browser.close'].includes(c.method)));
    if(!step)assert.equal(calls.length,0);
    if(step==='Target.getTargetInfo')assert.ok(!calls.some(c=>c.method==='Target.attachToTarget'));
    for(const c of calls.filter(c=>c.method==='Target.disposeBrowserContext'))assert.equal(c.params.browserContextId,'empty');
  }
});

test('a lost confirmation of disposal cannot be reported as a successful closure',async()=>{
  const {owner}=rehearsal((m,k)=>{if(k==='Target.disposeBrowserContext')m.error={};});
  await owner.ready;
  await assert.rejects(owner.close());
});

test('a detached inspector and a confirmed page crash are distinct observations',async()=>{
  for(const name of ['Inspector.detached','Inspector.targetCrashed']){
    const {owner,errors,failures,event}=rehearsal();
    await owner.ready;
    event(name);
    assert.equal(errors.length,1);
    assert.equal(errors[0][1].includes('crash'),name==='Inspector.targetCrashed');
    assert.equal(failures.length,Number(name==='Inspector.targetCrashed'));
    await owner.close();
  }
});
