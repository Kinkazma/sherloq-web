import test from 'node:test';
import assert from 'node:assert/strict';
import {comparisonPair,verifyComparisonPair} from './comparison.mjs';

const origin='http://127.0.0.1:12345/lab/?sherloqSession=99999999-1234-1234-1234-123456789012';
const id='comparison.image',sourceSha256='1'.repeat(64),referenceSha256='2'.repeat(64);
const fact=(doc,name)=>doc.facts.find(item=>item.step===name)?.values;
const visible=extra=>({getClientRects:()=>[{}],...extra});

// Run the actual in-page reader with fake DOM events, two opaque File stand-ins
// and in-memory public reports. Nothing opens the product or creates image data.
async function simulate(mode='ok'){
  const file={type:'image/png',size:10},reference={type:'image/png',size:11};
  const calls=[],progress=[],docs=new Map(),ws={state:{documents:docs,language:'fr',layout:'tabs'}};
  const active=key=>ws.state.active===key;
  let attached,busy=false,report=null,url=origin,disposed=0,watched=0;
  let callback,connected=0,windows=0;
  const privateToken='not-for-recording';
  const selector=Object.assign(new EventTarget(),visible({tagName:'SELECT',value:'"normal"',
    disabled:false,options:['normal','ssim'].slice(0,mode==='no-ssim'?1:2).map(v=>({value:JSON.stringify(v)}))}));
  const field=Object.assign(new EventTarget(),{files:[],disabled:false,multiple:false});
  const provenance={get textContent(){return report?JSON.stringify(report):'';}};
  const root={
    querySelectorAll:()=>mode==='no-field'?[]:[field],
    querySelector:()=>field,
    getElementById:name=>({provenance,'tool-param-view':selector})[name]
  };
  const expose=view=>{
    const ref='reference-secret-'+(mode==='new-ref'?view:'shared');
    report={id:'secret-'+view,status:'ok',operation:id,
      metrics:{totalMs:15,actualBackend:view==='ssim'?'hybrid':'cpu'},
      provenance:{originalSha256:sourceSha256,backend:view==='ssim'?'webgpu':'cpu',
        references:[{imageId:ref,originalSha256:mode==='wrong-ref'?sourceSha256:referenceSha256}],
        params:{view,referenceImageId:ref,ignored:privateToken}}};
    if(view==='ssim'&&mode==='failed')report.ui={failedAttempt:{
      operation:id,status:'error',error:{code:'BAD_INPUT',message:privateToken},originalSha256:sourceSha256}};
    busy=false;
    callback?.();
  };
  field.onchange=()=>{};
  field.addEventListener('change',()=>{
    assert.equal(field.files[0],reference);calls.push('change');attached=true;
    if(mode==='drop-source'){docs.delete('original');return;}
    if(mode==='changed-file'){field.files=[file];return;}
    if(mode==='slow'){
      busy=true;setImmediate(()=>expose('normal'));
    }else expose('normal');
  });
  const close=visible();
  function record(key){
    const original=key==='original';
    const ctrl={input:()=>({file,hash:sourceSha256,source:{width:1000,height:1000},imageId:privateToken}),
      get busy(){return !original&&busy;},snapshot:()=>({busy,previewPending:false,
        hasReport:!!report,hasResult:!!report&&!report.ui,status:report?.ui?'Erreur · '+privateToken:privateToken})};
    const value={id:key,element:visible(),controller:ctrl,panel:{shadowRoot:root},
      tab:{querySelector:s=>s==='.tab-close'?close:{getAttribute:()=>String(active(key))}}};
    docs.set(key,value);return value;
  }
  ws.openImage=async (input,params)=>{
    assert.equal(input,file);assert.deepEqual(params,{requestedTool:id});
    calls.push('open');record('original');record(id);ws.state.active=id;
  };
  const deps={
    makeInputs:async row=>{
      assert.deepEqual(row,{fixture:'aligned-edit',sizeMP:1,seed:112,config:id});
      return {files:[file],reference,truth:{synthetic:true,width:1000,height:1000},hashes:[sourceSha256]};
    },
    hashFile:async f=>f===file||mode==='identical'?sourceSha256:referenceSha256,
    readPixels:async f=>{
      if(mode==='undecodable')throw new TypeError(privateToken);
      return {signal:'read',bytes:4000000,sha256:(f===file?'5':'6').repeat(64)};
    },
    observeRoute:r=>({actual:r.metrics?.actualBackend==='hybrid'?'mixed':r.metrics?.actualBackend??'unknown',
      source:r.metrics?'metrics.actualBackend':null,signals:{}})
  };
  const temporary={
    labWorkspace:ws,top:globalThis,self:globalThis,location:{href:url},
    getComputedStyle:()=>({visibility:'visible'}),
    MutationObserver:class{
      constructor(fn){callback=fn;connected++;}
      observe(node){assert.equal(node,provenance);}
      disconnect(){callback=null;connected--;}
    },
    DataTransfer:class{files=[];items={add:f=>this.files.push(f)};}
  };
  const page={url:()=>url,async evaluateHandle(fn,arg){
    const api=await fn(arg,deps);
    return {
      async evaluate(fn,params){
        if(params?.view){
          watched++;
          if(mode==='long'&&params.view==='ssim'){
            if(windows++<400)params={...params,interval:0};
            else expose('ssim');
          }
          if(mode==='intermediate'&&watched===1)return {signal:'sample',paired:true,busy:true};
        }
        return fn(api,params);
      },
      async evaluateHandle(fn,key){
        const el=fn(api,key);
        return {asElement:()=>!el?null:{
          async evaluate(){return true;},
          async selectOption({value},options){assert.equal(options.timeout,0);
            assert.equal(el,selector);assert.equal(value,'"ssim"');assert.ok(attached);
            calls.push('select');selector.value=value;selector.dispatchEvent(new Event('change'));
            if(mode==='stale')return;
            if(mode==='long'){busy=true;return;}
            if(mode==='lost'){url='about:blank';return;}
            expose('ssim');
          },
          async click(options){if(options?.trial)return;
            assert.equal(el,close);assert.equal(busy,false);calls.push('close');
            if(mode!=='open'){
              docs.get(id).closed=true;docs.delete(id);ws.state.active='original';
            }
          }
        },dispose:async()=>{}};
      },
      async dispose(){disposed++;}
    };
  }};
  const before=Object.fromEntries(Object.keys(temporary).map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
  try{
    for(const [k,v] of Object.entries(temporary))
      Object.defineProperty(globalThis,k,{value:v,configurable:true});
    const doc=await comparisonPair(page,async(step,values)=>{
      assert.ok(JSON.stringify(values).length<=4096);
      progress.push(step);
      if(mode==='progress'&&step==='attached')throw Error(privateToken);
    },{recordOnly:true});
    assert.equal(disposed,1);assert.equal(connected,0);
    assert.deepEqual(progress,doc.facts.map(v=>v.step));
    assert.ok(progress.length<48);
    assert.doesNotMatch(JSON.stringify(doc),/not-for-recording|secret-|127\.0\.|sherloqSession/);
    return {doc,calls};
  }finally{
    for(const [k,v] of Object.entries(before))if(v)Object.defineProperty(globalThis,k,v);else delete globalThis[k];
  }
}

test('loads one attachment, observes normal then SSIM, closes the panel and keeps the original',async()=>{
  for(const mode of ['ok','slow','intermediate']){
    const {doc,calls}=await simulate(mode);
    assert.deepEqual(calls,['open','change','select','close']);
    assert.equal(doc.status,'finished');assert.equal(doc.step,'closed');
    assert.equal(fact(doc,'normal').route.actual,'cpu');
    assert.equal(fact(doc,'ssim').route.actual,'mixed');
    assert.equal(doc.routeView,'ssim');
    assert.equal(verifyComparisonPair(doc),true);
    assert.equal(verifyComparisonPair({...doc,status:'passed'}),true);
  }
});

test('pixel identities are optional input observations, distinct from file digests',async()=>{
  const {doc}=await simulate();
  assert.notEqual(doc.pixels.source.sha256,doc.sourceSha256);
  assert.notEqual(doc.pixels.reference.sha256,doc.referenceSha256);
  const changed=JSON.parse(JSON.stringify(doc));
  changed.pixels.source.sha256=sourceSha256;
  assert.equal(verifyComparisonPair(changed),false);
  delete changed.pixels;
  assert.equal(verifyComparisonPair(changed),false);
  delete fact(changed,'open').pixels;
  assert.equal(verifyComparisonPair(changed),true);
  const fallback=(await simulate('undecodable')).doc;
  assert.deepEqual(fallback.pixels.reference,{signal:'error',name:'TypeError'});
  assert.equal(verifyComparisonPair(fallback),true);
  assert.ok(fact(fallback,'ssim').hasResult);
});

test('the station still reports mismatched reference, stale report and product refusal',async()=>{
  for(const mode of ['wrong-ref','new-ref','failed','stale','open']){
    const {doc,calls}=await simulate(mode);
    assert.deepEqual(calls,['open','change','select','close']);
    assert.equal(doc.status,'finished');assert.equal(doc.reason,null);
    assert.equal(verifyComparisonPair(doc),false);
    const step=fact(doc,'ssim');
    if(mode==='failed'){
      assert.equal(step.report.failedAttempt,true);assert.equal(step.report.code,'BAD_INPUT');
      assert.equal(step.signal,'error');
    }
    if(mode==='stale'){assert.equal(step.signal,'stale');assert.equal(step.report.newTask,false);}
    if(mode==='wrong-ref')assert.equal(step.report.reference,'source');
    if(mode==='new-ref')assert.equal(step.report.reusedReference,false);
    if(mode==='open')assert.equal(fact(doc,'closed').present,true);
  }
});

test('a long second calculation is not confused with the previous report',async()=>{
  const {doc,calls}=await simulate('long');
  assert.equal(verifyComparisonPair(doc),true);
  assert.equal(fact(doc,'ssim').samples.busy,400);
  assert.equal(doc.facts.filter(f=>f.step==='ssim-sample').length,4);
  assert.deepEqual(calls,['open','change','select','close']);
});

test('a missing option or attachment stays visible and ownership loss prevents unsafe actions',async()=>{
  for(const mode of ['no-field','no-ssim','changed-file','drop-source','identical','lost','progress']){
    const {doc,calls}=await simulate(mode);
    assert.equal(verifyComparisonPair(doc),false);
    if(mode==='no-field')assert.deepEqual(calls,['open','close']);
    if(mode==='no-ssim'){assert.ok(fact(doc,'ssim-unavailable'));assert.ok(!calls.includes('select'));}
    if(mode==='drop-source')assert.deepEqual(calls,['open','change']);
    if(mode==='changed-file')assert.ok(!calls.includes('select'));
    if(mode==='identical'){assert.equal(doc.status,'excluded');assert.deepEqual(calls,[]);}
    if(mode==='lost'){assert.equal(doc.reason,'address');assert.ok(!calls.includes('close'));}
    if(mode==='progress'){assert.equal(doc.status,'failed');assert.equal(doc.step,'attached');}
  }
});

test('receiver rejects changed or missing evidence of source, report, action, result or closure',async()=>{
  const {doc}=await simulate();
  for(const mutate of [
    d=>d.sourceSha256=referenceSha256,d=>fact(d,'panel').files=1,d=>fact(d,'attached').role='source',
    d=>fact(d,'normal').report.source='other',d=>fact(d,'ssim').report.view='normal',
    d=>fact(d,'ssim').report.referenceBound=false,d=>fact(d,'ssim').report.newTask=false,
    d=>fact(d,'ssim').report.status='error',d=>fact(d,'normal').report.read='absent',
    d=>fact(d,'ssim').changes=0,d=>fact(d,'ssim').hasResult=false,d=>fact(d,'closed').original=false,
    d=>d.route={actual:'cpu'},d=>d.facts.splice(3,1),d=>d.facts.reverse()
  ]){
    const changed=structuredClone(doc);mutate(changed);assert.equal(verifyComparisonPair(changed),false);
  }
});

test('rejects nonlocal URLs and extra parameters without mounting',async()=>{
  for(const url of ['https://invalid.invalid/lab/','http://127.0.0.1:1234/lab/?x=1',origin+'&extra=1']){
    const r=await comparisonPair({url:()=>url});
    assert.equal(r.status,'excluded');assert.equal(r.reason,'not-local');assert.equal(r.step,'start');
  }
});
