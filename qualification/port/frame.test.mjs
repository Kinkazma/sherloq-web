// DOM protocol doubles only. No browser, resource fetch or product invocation.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {uiCase} from './frame.mjs';

const origin='http://127.0.0.1:5182';
const attempt='2'.repeat(32);
const hardware={arithmetic:true,adapter:true,fallback:false,software:false};
const noop=async()=>{};
const stalled=()=>new Promise(()=>{});
const response=job=>({id:job.row.id,results:job.modes.map(requested=>({requested}))});
const expose=(child,action)=>Object.defineProperty(child,'__sherloqUIFrame',{value:action});
function job(kind='studio'){
  const [config,fixture]=kind==='studio'?['inspection.histogram','color-chart']:
    kind==='views'?['ela.classic','jpeg-edit']:['detail.echo','edges'];
  return {row:{id:'unit-1mp',kind,config,operation:config,fixture,fixtureSource:'synthetic',
    runnable:true,sizeMP:1,...(kind==='proxy'?{gesture:{field:'radius',values:[1,2]}}:
      {params:{scenario:kind==='views'?'ela-auto':'resize'}})},
    sample:null,modes:['auto'],attempt,timeout:5000};
}

function documentDouble(t){
  const saved=Object.getOwnPropertyDescriptor(globalThis,'window');
  const host=Object.assign(new EventTarget(),{location:new URL(origin+'/lab/'),innerWidth:1250,
    innerHeight:720,frames:[],onAppend:frame=>{
      expose(frame.contentWindow,response);
      frame.dispatchEvent(new Event('load'));
    }});
  host.document={
    createElement(tag){
      assert.equal(tag,'iframe');
      const frame=Object.assign(new EventTarget(),{style:{},remove(){
        this.isConnected=false;
        this.removed=(this.removed??0)+1;
      }});
      host.frames.push(frame);
      return frame;
    },
    body:{append(frame){
      assert.equal(frame.src,origin+'/lab/frame/');
      frame.isConnected=true;
      frame.contentWindow=Object.assign(new EventTarget(),{parent:host,frameElement:frame,
        location:new URL(frame.src)});
      host.onAppend(frame);
    }}
  };
  Object.defineProperty(globalThis,'window',{configurable:true,value:host});
  t.after(()=>{
    if(saved)Object.defineProperty(globalThis,'window',saved);
    else delete globalThis.window;
    for(const frame of host.frames){
      assert.equal(frame.isConnected,false);
      assert.equal(frame.removed,1);
    }
  });
  return host;
}

test('one visible document per case, full viewport, copied result and awaited progress',async t=>{
  const host=documentDouble(t);
  const details=[],events=[];
  let packet,reply,notify;
  host.onAppend=frame=>{
    expose(frame.contentWindow,async(request,progress)=>{
      packet=request;
      notify=progress;
      const detail={requested:'auto',phase:'open'};
      await progress(attempt,detail);
      events.push('reply');
      detail.phase='mutated';
      return reply=response(request);
    });
    frame.dispatchEvent(new Event('load'));
  };
  for(const kind of ['studio','views','proxy']){
    const request=job(kind);
    if(kind==='proxy')request.modes=['cpu','auto'];
    const result=uiCase({...request,secret:'ignored'},{...hardware,identity:'ignored'},async(id,detail)=>{
      await Promise.resolve();
      events.push('progress');
      details.push([id,detail]);
    });
    const frame=host.frames.at(-1);
    assert.equal(frame.isConnected,true);
    assert.match(frame.style.cssText,/position:fixed/);
    assert.doesNotMatch(frame.style.cssText,/hidden|opacity|display:none/);
    assert.deepEqual([frame.style.width,frame.style.height],[host.innerWidth+'px',host.innerHeight+'px']);
    host.innerWidth-=50;
    host.innerHeight+=10;
    host.dispatchEvent(new Event('resize'));
    assert.deepEqual([frame.style.width,frame.style.height],[host.innerWidth+'px',host.innerHeight+'px']);
    const output=await result;
    assert.deepEqual(output,response(request));
    assert.notEqual(output,reply);
    assert.notEqual(output.results,reply.results);
    assert.equal(packet.row.kind,kind);
    assert.notEqual(packet.row,request.row);
    assert.deepEqual(packet.hardware,hardware);
    assert.equal(packet.secret,undefined);
    assert.deepEqual(details.at(-1),[attempt,{requested:'auto',phase:'open'}]);
    assert.equal(frame.isConnected,false);
    const oldWidth=frame.style.width;
    host.innerWidth-=10;
    host.dispatchEvent(new Event('resize'));
    assert.equal(frame.style.width,oldWidth);
    await notify(attempt,{phase:'late'});
  }
  assert.equal(new Set(host.frames).size,3);
  assert.deepEqual(events,['progress','reply','progress','reply','progress','reply']);
});

test('pass only an explicit collection request to the three UI drivers',async t=>{
  const host=documentDouble(t),seen=[];
  host.onAppend=frame=>{
    expose(frame.contentWindow,request=>{
      seen.push([request.row.kind,Object.hasOwn(request,'collect'),request.collect]);
      return response(request);
    });
    frame.dispatchEvent(new Event('load'));
  };
  for(const kind of ['studio','views','proxy']){
    const request=job(kind);
    request.row.collect=true;
    await uiCase(request,hardware,noop);
    await uiCase({...request,collect:false},hardware,noop);
    await uiCase({...request,collect:true},hardware,noop);
    assert.deepEqual(seen.splice(0),[[kind,false,undefined],[kind,false,undefined],[kind,true,true]]);
    for(const collect of [1,'true',{}])
      await assert.rejects(uiCase({...request,collect},hardware,noop),{code:'FRAME_INPUT'});
  }
});

test('refuse private sources, invalid modes, arbitrary entry points and nonlocal contexts before mount',async t=>{
  const host=documentDouble(t);
  const base=job();
  for(const change of [{sample:{files:[]}},{timeout:0},{timeout:2147483648},{attempt:'a'},
    {modes:[]},{modes:['cpu']},{modes:['auto','auto']},{modes:['unknown']}])
    await assert.rejects(uiCase({...base,...change},hardware,noop),{code:'FRAME_INPUT'});
  for(const change of [{kind:'constructor'},{kind:'../browser/studio.mjs'},{kind:'analysis'},
    {fixture:'photo'},{fixtureSource:'provided'},{sample:'photo'},{native:[100,300]},
    {inputHashes:['a'.repeat(64)]},{expectedReferences:[{}]},{auxiliaryHashes:{reference:'x'}}])
    await assert.rejects(uiCase({...base,row:{...base.row,...change}},hardware,noop),{code:'FRAME_INPUT'});
  for(const path of [origin+'/lab/?x',origin+'/not-lab/','https://invalid.invalid/lab/']){
    host.location=new URL(path);
    await assert.rejects(uiCase(base,hardware,noop),{code:'FRAME_CONTEXT'});
  }
  assert.equal(host.frames.length,0);
});

test('only the production session UUID may decorate the host and frame after imports',async t=>{
  const host=documentDouble(t);
  host.location.search='?sherloqSession='+crypto.randomUUID();
  host.onAppend=frame=>{
    expose(frame.contentWindow,request=>{
      frame.contentWindow.location.search='?sherloqSession='+crypto.randomUUID();
      return response(request);
    });
    frame.dispatchEvent(new Event('load'));
  };
  assert.deepEqual(await uiCase(job(),hardware,noop),response(job()));
  const valid=host.location.href;
  for(const url of [valid+'#x',valid+'&x',valid+'&sherloqSession='+crypto.randomUUID(),valid.slice(0,-1)]){
    host.location=new URL(url);
    await assert.rejects(uiCase(job(),hardware,noop),{code:'FRAME_CONTEXT'});
  }
});

test('lesson exception remains limited to the studio tutorial',async t=>{
  documentDouble(t);
  const request=job();
  Object.assign(request.row,{fixture:'tutorial-ela',fixtureSource:'lesson',config:'ela.classic',
    operation:'ela.classic',params:{scenario:'tutorial-ela'},native:[5284,3523],sizeMP:5284*3523/1e6});
  assert.deepEqual(await uiCase(request,hardware,noop),response(request));
  request.row.kind='proxy';
  await assert.rejects(uiCase(request,hardware,noop),{code:'FRAME_INPUT'});
});

test('bound loading, execution and progress stalls, exclude concurrent cases and recover the slot',async t=>{
  const host=documentDouble(t),normal=host.onAppend;
  for(const stage of ['load','run','progress']){
    host.onAppend=frame=>{
      if(stage==='load')return;
      expose(frame.contentWindow,async(request,relay)=>{
        if(stage==='run')return stalled();
        await relay(request.attempt,{phase:'open'});
        return response(request);
      });
      frame.dispatchEvent(new Event('load'));
    };
    const pending=uiCase({...job(),timeout:15},hardware,stalled);
    await assert.rejects(uiCase(job(),hardware,noop),{code:'FRAME_BUSY'});
    await assert.rejects(pending,{code:'FRAME_TIMEOUT'});
    assert.equal(host.frames.at(-1).isConnected,false);
  }
  host.onAppend=normal;
  assert.deepEqual(await uiCase(job(),hardware,noop),response(job()));
});

test('fail closed on a load error, a replacement document or a stale result',async t=>{
  const host=documentDouble(t);
  for(const [fault,code] of Object.entries({load:'FRAME_LOAD',absent:'FRAME_LOAD',navigation:'FRAME_CONTEXT',
    origin:'FRAME_CONTEXT',reload:'FRAME_CONTEXT',pagehide:'FRAME_CONTEXT',hosthide:'FRAME_CONTEXT',
    thrown:'FRAME_EXECUTION',result:'FRAME_EXECUTION',mode:'FRAME_EXECUTION',attempt:'FRAME_PROGRESS',
    delivery:'FRAME_PROGRESS'})){
    host.onAppend=frame=>{
      const child=frame.contentWindow;
      if(fault==='origin')child.location=new URL('http://127.0.0.1:5183/lab/frame/');
      if(fault!=='absent')expose(child,async(request,relay)=>{
        if(fault==='navigation')child.location=new URL(origin+'/lab/');
        if(fault==='pagehide')child.dispatchEvent(new Event('pagehide'));
        if(fault==='hosthide')host.dispatchEvent(new Event('pagehide'));
        if(fault==='reload')frame.dispatchEvent(new Event('load'));
        if(fault==='thrown')throw Error('private');
        if(fault==='result')return {...response(request),id:'old'};
        if(fault==='mode')return {...response(request),results:[{requested:'cpu'}]};
        if(fault==='attempt'||fault==='delivery')
          await relay(fault==='attempt'?'0'.repeat(32):attempt,{phase:'open'});
        return response(request);
      });
      frame.dispatchEvent(new Event(fault==='load'?'error':'load'));
    };
    let calls=0;
    await assert.rejects(uiCase(job(),hardware,async()=>{calls++;throw Error('private');}),
      {code,message:code},fault);
    assert.equal(calls,fault==='delivery'?1:0);
  }
});

test('the real child entry rechecks admission and cannot be called twice',async t=>{
  const host=documentDouble(t);
  assert.equal(host.__sherloqUIFrame,undefined);
  const child={location:new URL(origin+'/lab/frame/'),parent:host};
  Object.defineProperty(globalThis,'window',{configurable:true,value:child});
  await import('./frame.mjs?child-double');
  await assert.rejects(child.__sherloqUIFrame({...job(),sample:{}},noop),{code:'FRAME_INPUT'});
  await assert.rejects(child.__sherloqUIFrame(job(),noop),{code:'FRAME_CONTEXT'});
  assert.equal(child.labProgress,undefined);
});
