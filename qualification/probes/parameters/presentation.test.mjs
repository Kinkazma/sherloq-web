import test from 'node:test';
import assert from 'node:assert/strict';
import {watchDraws} from '../../browser/views.mjs';
import {frames,readView} from './presentation.mjs';
import {trackRequests} from './requests.mjs';

async function fixture(fn){
  const prior=new Map();
  const element={isConnected:true,getClientRects:()=>[{}],getRootNode:()=>({}),width:240,height:160,
    getBoundingClientRect:()=>({left:0,top:0,right:240,bottom:160,width:240,height:160})};
  const context={drawImage(){},isContextLost:()=>false};
  const canvas={...element,getContext:()=>context},layer={value:'result'};
  const root={querySelector(){return null;},getElementById:id=>({canvas,layer})[id]};
  const model={hasResult:true,tone:55,blocked:false};
  const panel={panel:{shadowRoot:root},controller:{snapshot:()=>model}};
  const probe={visual:{doubles:{watchDraws}},resultPanel:()=>panel};
  const handle={evaluate:(call,arg)=>call(probe,arg)};
  const document=Object.assign(new EventTarget(),{hidden:false,createElement(){
    return {getContext:()=>({drawImage(el,sx,sy,w,h,x,y,nx,ny){
      assert.equal(el,canvas);assert.deepEqual([sx,sy,w,h,x,y,nx,ny],[0,0,120,canvas.height,0,0,32,32]);
    },getImageData(){
      if(model.blocked)throw Error('private');
      return {data:new Uint8ClampedArray(4096).fill(model.tone)};
    }})};
  }});
  const globals={document,innerWidth:120,innerHeight:160,getComputedStyle:()=>({visibility:'visible',opacity:'1'}),
    requestAnimationFrame:cb=>setImmediate(cb),cancelAnimationFrame:clearImmediate};
  for(const [k,v] of Object.entries(globals)){
    prior.set(k,Object.getOwnPropertyDescriptor(globalThis,k));
    Object.defineProperty(globalThis,k,{configurable:true,value:v});
  }
  const original=context.drawImage;
  try{
    await fn({read:stage=>readView(handle,()=>{},stage),context,model,root,probe,canvas,document,layer});
  }finally{
    probe.visual.release?.();
    assert.equal(context.drawImage,original);
    for(const [k,d] of prior)if(d)Object.defineProperty(globalThis,k,d);else delete globalThis[k];
  }
}

test('retained draw, pending reads, then the first eligible paint are separate facts',()=>fixture(
  async({read,context,model,probe})=>{
    const before=await read('before');
    assert.equal(before.state,'sampled');assert.deepEqual(before.area,[120,160]);
    assert.equal(before.nonzeroAlpha,1024);assert.equal(before.distinctRgb,1);
    context.drawImage({});probe.visual.begin('change');
    model.hasResult=false;context.drawImage({});await frames();
    let pending=1;
    probe.visual.requests={pending:()=>pending,facts:()=>({reads:1})};
    model.hasResult=true;context.drawImage({});await frames();
    pending=0;model.tone=68;context.drawImage({});await frames();
    const after=await read('after');
    assert.equal(after.event,'change');assert.equal(after.draws,3);
    assert.equal(after.first.state,'sampled');assert(after.first.ms>=after.firstDrawMs);
    assert.equal(after.first.sha256,after.sha256);assert.notEqual(before.sha256,after.sha256);
    assert.equal(after.sameSurface,true);
    assert(Buffer.byteLength(JSON.stringify(after))<1024);
    assert.doesNotMatch(JSON.stringify(after),/data:|base64|private/);
  }));

test('equal samples remain readable and are not an error or proof of a missed event',()=>fixture(
  async({read,context,probe})=>{
    const before=await read('before');probe.visual.begin('input');
    context.drawImage({});const after=await read('after');
    assert.equal(after.draws,1);assert.equal(after.sha256,before.sha256);
    assert.equal(after.first.sha256,before.sha256);
    assert(!('passed' in after));
  }));

test('a resized full canvas is read at its new height on the first frame',()=>fixture(
  async({read,context,canvas,probe})=>{
    canvas.getBoundingClientRect=()=>({left:0,top:0,width:120,height:canvas.height,right:120,bottom:canvas.height});
    canvas.width=120;
    await read('before');probe.visual.begin('change');
    canvas.height=130;context.drawImage({});
    const after=await read('after');
    assert.equal(after.first.resized,true);assert.deepEqual(after.first.area,[120,130]);
    assert.equal(after.first.sha256,after.sha256);assert.equal(after.first.tests,0);
  }));

test('missing view, blocked pixels, source, empty result and hidden page remain distinct',()=>fixture(
  async({read,model,document,layer,canvas})=>{
    model.blocked=true;
    const fault=await read('before');assert.equal(fault.state,'read-unavailable');
    assert(!JSON.stringify(fault).includes('private'));
    model.blocked=false;layer.value='source';assert.equal((await read('after')).state,'source');
    layer.value='result';model.hasResult=false;assert.equal((await read('after')).state,'no-result');
    canvas.hidden=true;assert.equal((await read('after')).state,'no-view');
    document.hidden=true;assert.equal((await read('after')).state,'hidden');
    assert.equal(await frames(),false);
  }));

test('display responses settle by worker and request, including termination and deserialization loss',()=>{
  class Peer extends EventTarget{postMessage(data){return data.method;}terminate(){return true;}}
  const old=Object.getOwnPropertyDescriptor(globalThis,'Worker');
  const a=new Peer(),b=new Peer(),send=a.postMessage,end=a.terminate;
  const visual={};let wakes=0;
  try{
    globalThis.Worker=Peer;
    trackRequests({visual});visual.wake=()=>wakes++;
    const req=visual.requests;
    a.postMessage({method:'run'});req.begin();
    for(const peer of [a,b])peer.postMessage({method:'readDisplay',sequence:1});
    const reply=data=>a.dispatchEvent(new MessageEvent('message',{data}));
    reply({sequence:2,result:true});reply({sequence:1,progress:true});
    assert.equal(req.pending(),2);
    reply({sequence:1,result:{private:true}});
    assert.equal(req.pending(),1);assert.equal(b.terminate(),true);
    assert.equal(wakes,1);
    a.postMessage({action:'read-display',id:55});
    a.dispatchEvent(new Event('messageerror'));
    assert.deepEqual(req.facts(),{runs:0,reads:3,pending:0,failed:2});
    assert.equal(a.postMessage({method:'run'}),'run');assert.equal(req.facts().runs,1);
    for(const operation of ['analyze','analyzeBlob','analyzeNativeSource'])a.postMessage({operation,id:8});
    assert.equal(req.facts().runs,4);
    req.begin();
    a.postMessage({operation:'readDisplay',id:10});
    assert.equal(req.pending(),1);reply({id:10,value:{}});
    assert.deepEqual(req.facts(),{runs:0,reads:1,pending:0,failed:0});
  }finally{
    visual.requests?.stop();
    assert.equal(a.postMessage,send);assert.equal(b.terminate,end);
    if(old)Object.defineProperty(globalThis,'Worker',old);else delete globalThis.Worker;
  }
});
