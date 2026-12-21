import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {PassThrough} from 'node:stream';
import {createInterface} from 'node:readline';
import {prefix} from '../../browser/server.mjs';
import {createPageGuard,finishSingle,runSeries,assetReference,watchPanelScripts} from './worker.mjs';
import {createHash} from 'node:crypto';
import {photoManifest} from '../../port/sources.mjs';

const origin='http://127.0.0.1:42987';
const asset=origin+prefix;
const request=(url,reason='net::ERR_ABORTED',type='fetch',method='GET')=>({
  url:()=>url,method:()=>method,resourceType:()=>type,
  failure:()=>({errorText:reason}),headers:()=>({range:'bytes=123-519',cookie:'unsafe-cookie'})
});
const response=(req,status)=>({request:()=>req,status:()=>status});
const stopped={close:async()=>{}};
test('Direct and grouped script observations exclude probes, origins and query data',async()=>{
  const page=new EventEmitter(),scripts=[];
  watchPanelScripts(page,origin,scripts);
  const code=Buffer.from('local test module'),sha256=createHash('sha256').update(code).digest('hex');
  const name='opening-panel-'+sha256.slice(0,20)+'.mjs';
  function emit(url,type='script',lost=false){
    const req=request(url,undefined,type);
    page.emit('response',{...response(req,200),url:req.url,body:async()=>{
      if(lost)throw Error('unavailable');
      return code;
    }});
  }
  emit(asset+'tool-workspace.js','fetch');
  emit(asset+name,'fetch');
  emit(asset+'opening-panel-unrelated.mjs');
  emit(asset+'folder/'+name);
  emit('http://127.0.0.1:99'+prefix+name);
  assert.equal(scripts.length,0);
  emit(asset+'tool-workspace.js?private=value');
  emit(asset+name+'?private=value');
  emit(asset+name,'script',true);
  assert.deepEqual(await Promise.all(scripts),[
    {status:200,sha256},{asset:name,status:200,sha256},{asset:name,status:200,sha256:null}
  ]);
  for(let i=0;i<12;i++)emit(asset+name);
  assert.equal(scripts.length,8);
});

function fixture(){
  const page=new EventEmitter(),context=new EventEmitter(),losses=[];
  let time=300;
  const observer=createPageGuard(origin,{now:()=>time++,onLoss(){
    losses.push(observer.milestone('page-loss',90,{}));
  }});
  context.close=async()=>page.emit('close');
  observer.watch(context,page);
  return {...observer,page,context,losses,trace:observer.guard.trace};
}

test('security notifications retain only the feature, embedding and anonymous position',()=>{
  const {page,trace}=fixture();
  page.emit('pageerror',{name:'SecurityError',message:'serviceWorker in sandbox opaque private',
    stack:'SecurityError at private\n at <anonymous>:4:17'});
  const [event]=trace.events;
  assert.equal(event.serviceWorker,true);assert.equal(event.sandbox,true);
  assert.deepEqual(event.anonymous,[4,17]);
  assert.doesNotMatch(JSON.stringify(event),/opaque|private/);
});

test('HTTP diagnostics correlate unresolved public assets without addresses, queries or user files',()=>{
  const {page,trace}=fixture();
  const path='models/item one.json';
  const req=request(asset+'models/item%20one.json?session=unsafe#unsafe');
  page.emit('response',response(req,404));
  const [http]=trace.events;
  assert.equal(http.assetKind,'json');
  assert.equal(http.assetPathSha256,createHash('sha256').update(path).digest('hex'));
  assert.equal(assetReference(asset+'models/item%20one.json',origin).assetPathSha256,http.assetPathSha256);
  assert.doesNotMatch(JSON.stringify(http),/unsafe|127\.0|models|item/);
  for(const piece of ['https://elsewhere.invalid'+prefix+'x.json',origin+'/samples/input.jpg',
    asset+'private/x.json',asset+'%2ehidden/x.json',asset+'x/%00unsafe','data:text/plain,abc'])
    assert.deepEqual(assetReference(piece,origin),{});
});

test('bounded model response facts do not crowd out HTTP faults or imply a completed body',()=>{
  const {page,guard,trace}=fixture();
  for(const name of ['private/model.json','info.json?test=/model.json','model.json?x=unsafe',
      ...Array(7).fill('foo/native-manifest.json')])
    page.emit('response',response(request(asset+name),200));
  const req=request(asset+'foo/native-manifest.json');
  page.emit('response',response(req,404));
  page.emit('requestfailed',req);
  assert.equal(guard.errors,1);assert.equal(guard.aborted,1);
  assert.equal(trace.omitted.manifest,2);
  assert.deepEqual(trace.events.map(e=>e.kind),[...Array(6).fill('manifest'),'http','aborted']);
  const [http,aborted]=trace.events.slice(-2);
  assert.equal(http.request,aborted.request);
  assert.equal(aborted.assetPathSha256,http.assetPathSha256);
  assert.equal(http.assetPathSha256,trace.events[1].assetPathSha256);
  assert.equal(trace.events[1].status,200);
  assert.doesNotMatch(JSON.stringify(guard),/foo|private|127\.0|unsafe|model\.json/);
});

test('cancelled model blocks remain identifiable across byte-bounded milestones',()=>{
  const {page,guard,trace,permit,milestone}=fixture();
  milestone('panel-watch',13,{});
  const ids=[];
  for(let n=0;n<13;n++){
    const path='unified-engine/src/dinolizer/full/block'+n+'.bin';
    const req=request(asset+path+'?token=unsafe');
    req.headers=()=>({});
    assert.ok(permit(req));
    page.emit('response',response(req,200));
    page.emit('requestfailed',req);
    ids.push(createHash('sha256').update(path).digest('hex'));
  }
  assert.deepEqual([guard.requests,guard.aborted,guard.errors],[13,13,0]);
  assert.deepEqual(trace.events.map(e=>e.assetPathSha256),ids);
  assert.ok(trace.events.every(e=>e.assetKind==='bin'&&e.kind==='aborted'&&
    e.code==='ERR_ABORTED'&&e.status===200&&!e.range&&e.phase==='panel-watch'));
  const failure=request(asset+'decoder.wasm','net::ERR_CONNECTION_RESET');
  page.emit('requestfailed',failure);
  assert.equal(trace.events.at(-1).assetKind,'wasm');
  assert.equal(trace.events.at(-1).status,undefined);
  const first=milestone('panel-output',14,{detail:'é'.repeat(1050)});
  assert.ok(first.pageEvents.some(e=>e.kind==='request'));
  const second=milestone('panel-close',15,{});
  for(const entry of [first,second])assert.ok(Buffer.byteLength(JSON.stringify(entry))<=4000);
  const all=[...first.pageEvents,...second.pageEvents].sort((a,b)=>a.seq-b.seq);
  assert.deepEqual(all,trace.events);
  assert.deepEqual(milestone('done',16,{}),{});
  assert.doesNotMatch(JSON.stringify(guard),/unsafe|127\.0|dinolizer|block\d|decoder/);
});

test('failed requests never fingerprint an input, private asset or non-product route',()=>{
  const {page,trace}=fixture();
  for(const path of [origin+'/samples/'+'e'.repeat(36),asset+'private/hidden.bin',
      asset+'private-data/file.onnx',asset+'%2ehidden/model.js',origin+'/lab/unknown.mjs',
      'https://elsewhere.invalid'+prefix+'image.png']){
    page.emit('requestfailed',request(path));
  }
  assert.equal(trace.events.length,6);
  assert.ok(trace.events.every(e=>!('assetPathSha256' in e)&&!('assetKind' in e)));
  assert.doesNotMatch(JSON.stringify(trace),/hidden|private|127\.0|elsewhere|e{36}/);
});

test('fifteen cancellations cannot conceal two different incidents in one panel',()=>{
  const {page,guard,trace,permit,milestone}=fixture();
  milestone('exif-menu',14,{});
  for(let n=0;n<15;n++){
    const req=request(asset+'composite-engine/vendor/exiftool/libraries.pack?token=unsafe');
    assert.ok(permit(req));
    page.emit('requestfailed',req);
  }
  const req=request(asset+'unified-engine/vendor/exiftool/zeroperl.wasm','net::ERR_FAILED');
  assert.ok(permit(req));
  page.emit('response',response(req,416));
  page.emit('requestfailed',req);
  const facts={counter:2};
  const next=milestone('exif-open',15,facts);
  assert.deepEqual(facts,{counter:2});
  assert.equal(next.counter,2);
  assert.deepEqual(next.pageEvents.slice(-2).map(e=>e.kind),['http','request']);
  assert.deepEqual([guard.requests,guard.errors,guard.blocked,guard.aborted],[16,2,0,15]);
  assert.equal(trace.schema,'sherloq.page-trace/1');
  assert.equal(trace.events.length,17);
  assert.ok(trace.events.every((e,n)=>e.phase==='exif-menu'&&e.index===14&&e.seq===n+1&&e.ms===n+1));
  assert.deepEqual(trace.events[15],{seq:16,ms:16,phase:'exif-menu',index:14,kind:'http',
    request:16,startedIndex:14,code:416,status:416,resource:'zeroperl.wasm',type:'fetch',method:'GET',range:true});
  assert.equal(trace.events[16].request,16);
  assert.equal(trace.events[16].status,416);
  assert.equal(trace.events[16].code,'ERR_FAILED');
  assert.ok(!JSON.stringify(guard).includes('unsafe'));
});

test('separate event budgets, byte budget for milestones, pending facts sent once',()=>{
  const {page,guard,trace,permit,milestone}=fixture();
  const req=request(origin+'/samples/'+'a'.repeat(36),'NS_BINDING_ABORTED');
  permit(req);
  milestone('exif-open',4,{});
  for(let n=0;n<500;n++)page.emit('requestfailed',req);
  const full={detail:'é'.repeat(2040)};
  assert.equal(milestone('exif-dump',5,full),full);
  for(let n=0;n<12;n++)page.emit('pageerror',new TypeError('unsafe message'));
  page.emit('response',response(req,500));
  const next=milestone('exif-close',6,{value:'é'.repeat(1830)});
  assert.ok(Buffer.byteLength(JSON.stringify(next))<=4000);
  assert.ok(next.pageEvents.length>=1&&next.pageEvents.every(e=>e.kind==='pageerror'));
  const all=[...next.pageEvents,...milestone('location-open',7,{}).pageEvents,
    ...(milestone('location-close',8,{}).pageEvents??[])];
  assert.deepEqual(all.map(e=>e.seq).sort((a,b)=>a-b),trace.events.map(e=>e.seq));
  assert.deepEqual(milestone('done',9,{}),{});
  assert.deepEqual(trace.omitted,{aborted:484,pageerror:4});
  assert.equal(guard.aborted,500);
  assert.equal(guard.errors,13);
  const final=trace.events.at(-1);
  assert.equal(final.kind,'http');
  assert.equal(final.startedIndex,0);
  assert.equal(final.index,5);
  assert.equal(final.resource,'sample');
  assert.equal(final.seq,513);
  assert.doesNotMatch(JSON.stringify(trace),/unsafe|a{36}|samples|42987|cookie/);
});

test('refusals and request failures stay separate, address and input are discarded',async()=>{
  const {context,page,trace,guard,permit,refuse}=fixture();
  const req=request('https://unsafe.invalid/user.jpg','user-message', 'user-type','user-method');
  assert.equal(permit(req),false);
  page.emit('requestfailed',req);
  assert.equal(permit(request('file:///Users/unsafe/app.js')),false);
  assert.equal(permit(request(origin.replace('://','://unsafe:pw@')+'/lab/')),false);
  assert.equal(permit(request('data:text/plain,unsafe')),false);
  let cancelled=0,closed=0;
  context.emit('page',page);
  context.emit('page',{close:async()=>{closed++;}});
  page.emit('download',{cancel:async()=>{cancelled++;}});
  refuse('websocket');
  assert.deepEqual([closed,cancelled],[1,1]);
  assert.deepEqual([guard.requests,guard.blocked,guard.errors,guard.aborted],[0,7,1,0]);
  assert.deepEqual(trace.events.map(e=>e.code),['route','unknown','route','route','route','popup','download','websocket']);
  assert.equal(trace.events[0].request,trace.events[1].request);
  assert.doesNotMatch(JSON.stringify(trace),/unsafe|user-|file:|data:|app\.js|pw@|\.jpg|http:|https:|123-519/);
});

test('retains a small vocabulary of page error sites, including Firefox and embedded frames',()=>{
  const {page,trace}=fixture();
  for(const stack of [
    'Error: unsafe\n    at fn ('+asset+'composite-engine/src/exiftool-report.js?unsafe:24:11)',
    'fn@'+origin+'/lab/observed.mjs:4:2',
    '    at about:srcdoc:127:35',
    '    at https://unsafe.invalid/app.js:1:2\n    at file:///Users/unsafe/profile.js:45:22',
    '    at '+asset+'unsafe.js:9:5',
    '    at blob:'+origin+'/unsafe:10:1'
  ])page.emit('pageerror',{name:'ReferenceError',message:'unsafe',stack});
  page.emit('pageerror',{name:'unsafe',stack:'private data'});
  assert.deepEqual(trace.events.map(e=>e.site),['exiftool-report.js:24:11','observed.mjs:4:2',
    'embedded:127:35',undefined,'module:9:5','local-blob:10:1',undefined]);
  assert.equal(trace.events[0].code,'ReferenceError');
  assert.equal(trace.events.at(-1).code,'unknown');
  assert.doesNotMatch(JSON.stringify(trace),/unsafe|Users|private|blob:\/|http/);
});

test('success responses are silent, response status follows a later cancellation',()=>{
  const {page,permit,guard,trace,milestone}=fixture();
  const req=request('blob:'+origin+'/ff112233-4499-0044-99dd-eeff22334455','cancelled','xhr');
  page.emit('request',req);
  assert.equal(permit(req),true);
  page.emit('response',response(req,206));
  assert.equal(trace.events.length,0);
  milestone('dump',1,{});
  page.emit('requestfailed',req);
  assert.equal(guard.aborted,1);
  const e=trace.events[0];
  assert.deepEqual([e.startedIndex,e.index,e.resource,e.status,e.code],[0,1,'local-blob',206,'CANCELLED']);
  assert.doesNotMatch(JSON.stringify(guard),/ff112233|127\.0\.0/);
});

test('emergency marker retains the loss with priority even when pending facts filled up',()=>{
  for(const kind of ['crash','close']){
    const {page,guard,trace,losses,milestone}=fixture();
    milestone('structure-open',4,{});
    for(let i=0;i<60;i++)page.emit('requestfailed',request(asset+'other.js'));
    for(let i=0;i<10;i++)page.emit('response',response(request(asset+'other.js'),404));
    page.emit(kind);
    if(kind==='crash')page.emit('close');
    assert.equal(losses.length,1);
    assert.equal(losses[0].pageEvents.at(-1).kind,kind);
    assert.equal(losses[0].pageEvents.at(-1).phase,'structure-open');
    assert.equal(trace.events.at(-1).kind,'close');
    assert.equal(guard.errors,kind==='crash'?11:10);
  }
});

test('intentional shutdown is separate from loss and context errors stay visible',async()=>{
  const {context,guard,trace,losses,close}=fixture();
  await close(context,stopped,stopped);
  assert.ok(guard.closed);
  assert.equal(guard.errors,0);
  assert.equal(losses.length,0);
  assert.equal(trace.events[0].code,'page-shutdown');
  assert.equal(trace.events[0].phase,'shutdown');
  const fail={close:()=>{throw new Error('unsafe');}};
  for(const target of ['context','browser','server']){
    const test=fixture();
    await test.close(...['context','browser','server'].map(x=>x===target?fail:stopped));
    assert.equal(test.guard.closed,false);
    assert.equal(test.guard.errors,target==='context'?1:0);
    assert.equal(test.trace.events[0].target,target);
    assert.doesNotMatch(JSON.stringify(test.guard),/unsafe/);
  }
});

test('one shot emits its measurement before a negative closure exit, independent of the result',async()=>{
  const attempt='b'.repeat(32);
  for(const target of ['context','browser','server',null]){
    const scene=fixture(),refused={close:async()=>{throw Error('private');}};
    await scene.close(...['context','browser','server'].map(x=>x===target?refused:stopped));
    const answer={status:target?'finished':'failed'},frames=[];
    const code=await finishSingle({attempt,guard:scene.guard,answer},async frame=>{
      await new Promise(resolve=>setImmediate(resolve));
      frames.push(frame);
    });
    assert.deepEqual(frames,[{type:'observed',attempt,guard:scene.guard,answer}]);
    assert.equal(code,target?75:0);
    assert.equal(scene.guard.closed,!target);
  }
  assert.equal(await finishSingle({attempt,guard:{},answer:{}},async()=>{}),75);
});

// Protocol only. No job in this fixture creates a file, browser or listener.
function series(family,count,options={}){
  const photo=family==='photos',id='a'.repeat(32),link='d'.repeat(64);
  const page=new EventEmitter(),context=new EventEmitter(),log=[],bindings=[],acks=[];
  const pipe=options.stream?new PassThrough():null;
  const observer=createPageGuard(origin,{series:true});
  const source='b0793d2adda0fa6ae899c03989482bff9a42d3d5690fc7e3648f2795d730c23a';
  let busy=false,closed=0,issued=0,refreshes=0,retired=0,current=0,resolve,finish;
  const start=new Promise(ok=>{finish=ok;});
  const server={origin,inputs:photo?photoManifest:null,
    select(){
      assert.equal(busy,false);
      busy=true;
      return photo?{files:[{path:'/samples/'+'c'.repeat(36),sha256:source,ext:'.png'}]}:null;
    },
    clear(){if(busy)retired++;busy=false;},
    close(){closed++;if(options.refuse==='server')throw Error('private text');}
  };
  context.close=async()=>{closed++;page.emit('close');if(options.refuse==='context')throw Error();};
  const owner={close(){closed++;if(options.refuse==='browser')throw Error();}};
  observer.watch(context,page);
  page.exposeFunction=async(name,fn)=>{assert.equal(name,'instrumentMilestoneFor');bindings.push(fn);};
  page.evaluate=async(_,input)=>{
    issued++;
    const {attempt,row,requested,width,height}=input;
    const m={requested,operation:row.operation,width,height,phase:'finished',input:source,
      closed:{runner:true,importer:true,artifacts:true},
      lifecycle:{cleanup:['unload','clear','dispose'].map(action=>({action,ok:true})),
        failures:[],anomalies:[],phases:{cleaned:{batch:{running:false,images:0,studies:0,
          artifacts:{files:0,bytes:0,retainedResultBlobBytes:0}}}}}};
    finish();
    if(options.hang)return new Promise(()=>{});
    for(let i=0;i<issued;i++)observer.permit(request(asset+'batch-runner.js'));
    await bindings[0](attempt,'import',{n:issued});
    if(options.mutate)await options.mutate({m,page,issued,bindings,attempt});
    return m;
  };
  function slot(index){return {id,index,family,reused:index>1};}
  function attempt(index){return index?String(index).padStart(32,'0'):null;}
  function job(index){
    const row=photo?{native:[512,512],sizeMP:512*512/1e6,nativeControl:{},fixture:'photograph',fixtureSource:'provided',
      sample:'native-01',config:'inspection.histogram'}:
      {sizeMP:1,fixtureSource:'synthetic',fixture:'gradient-fronts',config:'detail.gradient',gpu:true};
    Object.assign(row,{id:'case-'+index,inputHashes:[source],operation:row.config,kind:'analysis',runnable:true});
    return {type:'witness',attempt:attempt(index),previous:attempt(index-1),session:slot(index),requested:'cpu',row,
      ...(photo?{width:512,height:512}:{width:1000,height:1000,chart:{sha256:source}})};
  }
  const lines=async function*(){
    for(let i=1;i<=count;i++){
      current=i;
      const request=job(i);
      options.change?.(request,i);
      const received=new Promise(ok=>{resolve=ok;});
      yield JSON.stringify(request);
      if(options.hang){
        await start;
        if(options.overlap)yield JSON.stringify(job(i+1));
        break;
      }
      const report=await received;
      if(!report.guard.continueSession&&!options.ignoreRetirement)break;
    }
    if(options.late)page.emit('pageerror',new Error('private text'));
    const stop={type:'finish-series',attempt:attempt(current),session:slot(current),link};
    options.changeClose?.(stop);
    yield JSON.stringify(stop);
  };
  const run=()=>runSeries({family,count,lines:pipe?createInterface({input:pipe}):lines(),
    observer,server,ready:{hardware:{}},page,
    announce:async()=>{
      assert.equal(bindings.length,1);
      if(!pipe)return;
      if(options.idle){pipe.end();return;}
      // The parent writes while ready is still in flight, before the next await.
      pipe.write(JSON.stringify(job(1))+'\n');
      await new Promise(resolve=>setImmediate(resolve));
    },
    close:()=>observer.close(context,owner,server),refresh:()=>refreshes++,
    emit:async data=>{
      if(data.type==='series-received'){
        assert.equal(busy,false);
        assert.equal(issued,acks.length);
        acks.push(data);
        return;
      }
      if(data.type==='observed'){
        assert.equal(busy,false);
        if(pipe)pipe.end(JSON.stringify({type:'finish-series',attempt:attempt(1),session:slot(1),link})+'\n');
        else resolve(data);
      }
      log.push(data);
    }});
  return {run,log,acks,slot,attempt,link,counts:()=>({closed,issued,retired,refreshes,bindings:bindings.length})};
}

test('a command received before the ready write completes is never lost to readline',async()=>{
  const scene=series('photos',8,{stream:true});
  await scene.run();
  assert.equal(scene.counts().issued,1);
  assert.deepEqual(scene.acks,[{type:'series-received',attempt:scene.attempt(1),session:scene.slot(1),
    previous:null,case:'case-1',sample:'native-01',requested:'cpu'}]);
  assert.equal(scene.log.at(-1).closed,true);
});

test('a session cancelled after ready and before its first command checks physical closure',async()=>{
  for(const refuse of [false,'context','browser','server']){
    const scene=series('gradients',3,{stream:true,idle:true,refuse});
    if(refuse)await assert.rejects(scene.run(),/Unconfirmed idle close/);
    else await scene.run();
    assert.equal(scene.counts().closed,3);
    assert.equal(scene.acks.length,0);
    assert.equal(scene.log.length,0);
  }
});

test('work signals do not expose event data, consume milestones or transfer between attempts',async()=>{
  const scene=series('gradients',2,{async mutate({bindings,attempt}){
    const send=(phase,extra)=>bindings[0](attempt,'tool-activity',{phase,secret:'private',...extra});
    for(let i=0;i<190;i++)await send('heartbeat');
    const v3={v3Step:'recover',v3Slot:1,attempt:2,rowsDone:12,restoredUnits:0};
    await send('private-kernel',{completed:1,total:1,...v3});
    await send('private-kernel',{completed:1,total:8,slot:1,seriesSlot:33,...v3,v3Step:'private'});
    await send('private-kernel',{completed:3,total:8,slot:1,seriesSlot:2,groupSlot:3,attempt:1,groupAttempt:1});
    await send('resource-wait',{waitStage:'waiting',seriesSlot:1});
    await bindings[0](attempt,'export',{});
  }});
  await scene.run();
  for(let i=1;i<=2;i++){
    const signals=scene.log.filter(e=>e.type==='progress'&&e.attempt===scene.attempt(i)).map(e=>e.detail);
    assert.deepEqual(signals[1],{requested:'cpu',phase:'heartbeat',source:'page'});
    assert.deepEqual(signals.at(-5),{requested:'cpu',phase:'kernel',completed:1,total:1,
      v3Step:'recover',v3Slot:1,attempt:2,rowsDone:12,restoredUnits:0});
    assert.deepEqual(signals.at(-4),{requested:'cpu',phase:'kernel',completed:1,total:8,slot:1,attempt:2});
    assert.deepEqual(signals.at(-3),{requested:'cpu',phase:'kernel',completed:3,total:8,
      slot:1,seriesSlot:2,groupSlot:3,attempt:1,groupAttempt:1});
    assert.deepEqual(signals.at(-2),{requested:'cpu',phase:'resource-wait',waitStage:'waiting'});
    assert.equal(signals.at(-1).index,2);
    assert.doesNotMatch(JSON.stringify(signals),/private/);
  }
});

test('one instrument per family, per-attempt telemetry and distinct physical closure ACK',async()=>{
  for(const [family,count] of [['photos',8],['gradients',3],['gradients',9]]){
    const scene=series(family,count);
    await scene.run();
    assert.deepEqual(scene.counts(),{closed:3,issued:count,retired:count,refreshes:count,bindings:1});
    for(let i=1;i<=count;i++){
      const pulse=scene.log[2*i-2],out=scene.log[2*i-1];
      assert.equal(scene.acks[i-1].attempt,scene.attempt(i));
      assert.equal(scene.acks[i-1].previous,scene.attempt(i-1));
      assert.equal(pulse.detail.index,1);
      assert.equal(pulse.attempt,scene.attempt(i));
      assert.deepEqual(out.guard.session,scene.slot(i));
      assert.equal(out.guard.requests,i);
      assert.equal('closed' in out.guard,false);
      assert.equal(out.guard.attemptClosed,true);
      assert.equal(out.guard.continueSession,i<count);
      assert.deepEqual(out.guard.trace.events,[]);
    }
    assert.deepEqual(scene.log.at(-1),{type:'series-closed',attempt:scene.attempt(count),
      session:scene.slot(count),link:scene.link,closed:true});
  }
});

test('a failed attempt or incomplete release retires its page without hiding the sample',async()=>{
  for(const [fault,released] of [['page',true],['crash',true],['fault',true],['lifecycle',false],
    ['unreleased',false],['retained',false],['no-ack',false],['wrong-shape',false],['late-callback',true]]){
    const scene=series('gradients',3,{mutate:async({m,page,bindings})=>{
      if(fault==='page')page.emit('pageerror',new TypeError('private text'));
      if(fault==='crash')page.emit('crash');
      if(fault==='fault')m.fault='export';
      if(fault==='lifecycle')m.lifecycle.failures.push({action:'dispose'});
      if(fault==='unreleased')m.closed.importer=false;
      if(fault==='retained')m.lifecycle.phases.cleaned.batch.images=1;
      if(fault==='no-ack')m.lifecycle.cleanup.pop();
      if(fault==='wrong-shape')m.width=17;
      if(fault==='late-callback')await assert.rejects(bindings[0]('wrong','late',{private:true}));
    }});
    await scene.run();
    assert.equal(scene.counts().issued,1,fault);
    const out=scene.log[1];
    assert.equal(out.guard.attemptClosed,released,fault);
    assert.equal(out.guard.continueSession,false);
    assert.equal(scene.log.at(-1).closed,true,fault);
    assert.doesNotMatch(JSON.stringify(scene.log),/private/);
  }
});

test('unsupported accelerator before opening a file leaves the next measurement available',async()=>{
  const scene=series('gradients',3,{change(job,i){if(i===1)job.requested='accelerated';},
    mutate({m,issued}){
      if(issued===1){
        delete m.lifecycle;delete m.input;
        Object.assign(m,{phase:'input',closed:{},unsupported:'no-verified-dispatch'});
      }
    }});
  await scene.run();
  assert.equal(scene.log[1].guard.continueSession,true);
  assert.equal(scene.counts().issued,3);
});

test('reject swaps of family, session, index, mode, old callback token or unacknowledged retirement',async()=>{
  for(const edit of [j=>j.interaction='open-ui',j=>j.session.id='f'.repeat(32),j=>j.session.index=3,
    j=>j.attempt=j.previous,j=>j.previous=null,j=>j.session.family='photos',j=>j.requested='auto',
    j=>j.row.config='other',j=>j.session.reused=false]){
    const scene=series('gradients',3,{change(job,i){if(i===2)edit(job);}});
    await assert.rejects(scene.run(),/Unexpected series request/);
    assert.equal(scene.counts().issued,1);
  }
  const extra=series('photos',8,{ignoreRetirement:true,mutate:({m})=>{m.cleanupFault='refused';}});
  await assert.rejects(extra.run(),/Unexpected series request/);
  assert.equal(extra.counts().issued,1);
  const overlap=series('photos',8,{hang:true,overlap:true});
  await assert.rejects(overlap.run(),/Unexpected series request/);
  for(const [kind,count] of [['photos',9],['gradients',10],['interface',2]])
    await assert.rejects(series(kind,count).run(),/Bad series/);
});

test('the last result never certifies closure, interrupted work can be closed without polling',async()=>{
  for(const options of [{refuse:'context'},{refuse:'browser'},{refuse:'server'},{late:true}]){
    const scene=series('gradients',3,options);
    await scene.run();
    assert.equal(scene.counts().issued,3);
    assert.equal(scene.log.at(-2).guard.attemptClosed,true);
    assert.equal(scene.log.at(-1).closed,false);
    assert.equal(scene.log.at(-1).refused,options.late?'late-event':'resources');
  }
  for(const edit of [j=>j.session.index=2,j=>j.attempt='f'.repeat(32),j=>j.link='wrong']){
    const scene=series('gradients',3,{changeClose:edit});
    await assert.rejects(scene.run(),/Bad close token/);
  }
  const aborted=series('gradients',3,{hang:true});
  await aborted.run();
  assert.equal(aborted.counts().issued,1);
  assert.equal(aborted.log.length,1);
  assert.equal(aborted.log[0].closed,true);
  assert.equal(aborted.log[0].attempt,aborted.attempt(1));
});
