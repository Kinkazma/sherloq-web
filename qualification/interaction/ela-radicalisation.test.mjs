import {test} from 'node:test';
import assert from 'node:assert/strict';
import {watchDraws} from '../browser/views.mjs';
import {elaRadicalisation,verifyElaRadicalisation} from './ela-radicalisation.mjs';

const origin='http://127.0.0.1:51801/lab/';
const digest='988caec6008e07951122ba27682129b5bc9f596b3efd506fede02116be92e3ad';
const visible={isConnected:true,getClientRects:()=>[1]};

async function trial(fault=''){
  const file={type:'image/jpeg'},state={language:'fr',layout:'tabs',documents:new Map()};
  let on=false,menu=false,hover=false,enabled=false,draft=false,pointer=false,committed=1,seq=0,closes=0;
  const jobs=[],source={file,hash:digest,source:{width:1000,height:1000}};
  class LocalWorker extends EventTarget {
    postMessage({id,action}){
      jobs.push(action);
      setImmediate(()=>{
        this.dispatchEvent(new MessageEvent('message',{data:{id,result:{}}}));
        if(action!=='run')paint();
      });
    }
  }
  const worker=new LocalWorker(),post=worker.postMessage;
  const send=action=>worker.postMessage({id:++seq,action,payload:{operation:'ela.classic',
    display:enabled?{radicalisation:{removed:committed}}:{}}});
  const ctx={canvas:{...visible,width:500,height:640},drawImage(){}};
  const run=()=>send('run');
  const paint=()=>ctx.drawImage({});
  const exact=()=>{
    draft=false;
    // The old frozen surface may still be drawn first.
    paint();
    queueMicrotask(()=>send('read-display'));
  };
  const slider={...visible,min:'0',max:'2',step:'0.1',value:'1',get hidden(){return !enabled;},
    dispatchEvent(evt){
      if(evt.type==='pointerdown')pointer=true;
      if(evt.type==='pointerup'||evt.type==='pointercancel')pointer=false;
      if(evt.type==='input'){
        if(!draft||fault==='repeat')send('radical-frame');
        if(fault==='recalc')run();
        if(draft)paint();
        draft=true;
      }
      if(evt.type==='change'){committed=Number(this.value);exact();}
    }};
  const synthesis={};
  const elements={'ela-tab-classic':{getAttribute:()=>'true'},'ela-mode':{value:'classic'},'ela-synthesis':synthesis,
    'ela-radicalisation':{...visible,textContent:'Radicalisation',previousElementSibling:synthesis,closest:()=>({}),
      getAttribute:k=>k==='aria-pressed'?String(enabled):'ela-radical-info'},
    'ela-radical-info':{...visible,id:'ela-radical-info',textContent:'dernier bit',getAttribute:()=>'tooltip',get hidden(){return !hover;}},
    'ela-removed':slider,canvas:{getContext:()=>ctx},layer:{value:'result'},
    provenance:{get textContent(){
      const postProcessing=enabled?{operation:'ela.bitrate',input:'ela.classic.rgb8',params:{removed:committed}}:undefined;
      return JSON.stringify({id:'sensitive',status:'ok',operation:'ela.classic',provenance:{originalSha256:digest},
        ui:{sourceSha256:digest,postProcessing}});
    }}};
  function add(id){
    state.active=id;state.documents.set(id,{element:visible,
      panel:{shadowRoot:{getElementById:k=>elements[k]}},
      controller:{input:()=>source,get previewPreparationBusy(){return pointer;},
        snapshot:()=>({hasResult:!draft,hasReport:true})}});
  }
  const ws={state,openImage:f=>{assert.equal(f,file);add('original');},
    openTool:id=>{assert.ok(on);add(id);run();setImmediate(exact);},
    closeAll:()=>{assert.equal(worker.postMessage,post);closes++;state.documents.clear();return {pending:0,refused:0};}};
  const globals={self:globalThis,top:globalThis,labWorkspace:ws,location:{href:origin},
    PointerEvent:Event,Worker:LocalWorker,requestAnimationFrame:setImmediate,cancelAnimationFrame:clearImmediate,
    getComputedStyle:()=>({visibility:'visible'}),localStorage:{getItem:()=>JSON.stringify({experimentalTools:on})},
    document:{getElementById:()=>({checked:on}),querySelector:()=>on?{}:null}};
  const previous=new Map(Object.keys(globals).map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
  const page={url:()=>origin,async evaluateHandle(fn,args){
    const reader=await fn(args,{makeInputs:async()=>({files:[file],hashes:[fault==='fixture'?'wrong':digest]}),watchDraws});
    return {evaluate:(fn,a)=>fn(reader,a),dispose(){}};
  },locator(selector){
    return {isVisible:()=>menu,hover(){hover=true;},click(options){
      if(options.trial)return;assert.equal(options.timeout,0);
      if(selector.includes('summary'))menu=!menu;
      else if(selector.includes('experimental-tools')){assert.equal(state.documents.size,0);on=!on;}
      else{assert.ok(selector.endsWith('#ela-radicalisation'));enabled=!enabled;exact();}
    }};
  }};
  Object.assign(globalThis,globals);
  try{
    const doc=await elaRadicalisation(page,async(_,v)=>assert.ok(JSON.stringify(v).length<4096));
    assert.ok(!JSON.stringify(doc).includes('sensitive'));assert.equal(worker.postMessage,post);
    return {doc,jobs,closes};
  }finally{for(const [k,d] of previous)if(d)Object.defineProperty(globalThis,k,d);else delete globalThis[k];}
}

test('one frame request, three provisional draws and one result restored before closure',async()=>{
  const {doc,jobs,closes}=await trial();
  assert.equal(closes,1);assert.equal(doc.status,'finished');assert.equal(verifyElaRadicalisation(doc),true);
  assert.equal(verifyElaRadicalisation({...doc,status:'passed'}),true);
  assert.deepEqual(jobs,['run','read-display','read-display','radical-frame','read-display','read-display']);
  for(const [step,k,value] of [
    ['experimental','saved',false],['classic','button',false],['classic','tip',false],
    ['enabled','range',[0,1,.1]],['drag-2','tiles',3],['drag-0','draws',0],['drag-1','changed',false],
    ['drag-2','exact',true],['commit','post',1],['commit','displayBits',1],['commit','same',false],['back','pressed',true],
    ['close','refused',1],['restored','checked',true]
  ]){
    const copy=structuredClone(doc);
    copy.facts.find(p=>p.step===step).values[k]=value;
    assert.equal(verifyElaRadicalisation(copy),false,step+' '+k);
  }
});
test('the receiver can detect extra ELA runs or repeated preview requests after collection',async()=>{
  for(const fault of ['repeat','recalc']){
    const {doc}=await trial(fault);
    assert.equal(doc.status,'finished');assert.equal(verifyElaRadicalisation(doc),false);
  }
});
test('reject unrelated origins and inputs before mounting an image',async()=>{
  assert.equal((await elaRadicalisation({url:()=>origin+'other'})).status,'excluded');
  const bad=await trial('fixture');assert.equal(bad.doc.reason,'fixture');assert.equal(bad.jobs.length,0);
});
