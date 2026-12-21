import test from 'node:test';
import assert from 'node:assert/strict';
import {cloneControls,verifyCloneControls} from './clones.mjs';

const origin='http://127.0.0.1:12345/lab/',id='tampering.copyMove.sparse',dense='tampering.copyMove.dense';
const extended='Extended: PatchMatch Zernike + PatchMatch SIFT + Mirror',target='PatchMatch Zernike';
const digest='c'.repeat(64),privateValue='private-clone-test';
const find=(doc,name)=>doc.facts.find(f=>f.step===name)?.values;
const visible=(extra={})=>Object.assign(new EventTarget(),{disabled:false,getClientRects:()=>[{}]},extra);
const checkbox=checked=>visible({type:'checkbox',checked});
const numeric=(v,min=1)=>visible({type:'number',value:String(v),min:String(min),max:'32'});
const select=v=>visible({value:JSON.stringify(v),type:'select-one'});

// Only controlled doubles. No product imports, pixel buffers, disk or browser.
async function simulate(mode='ok'){
  const file={type:'image/png'},docs=new Map(),progress=[],calls=[];
  let url=origin,disposed=0,watching=0,callback,report,busy=false,preparing=false,preview=false;
  let duringPrep=0,duringRun=0;
  const state={language:'fr',layout:'tabs',documents:docs};
  const settings=visible({open:false}),toggle=visible({getAttribute:()=>String(settings.open)});
  const algorithm=select(extended);
  algorithm.options=[extended,...(mode==='missing'?[]:[target])].map(v=>({value:JSON.stringify(v)}));
  const iterations=numeric(8),reflection=checkbox(true),patch=numeric(8,3),run=visible(),close=visible();
  reflection.disabled=true;
  const fields={algorithm,iterations,reflections:reflection,patch,texture:numeric(2,0),compare:checkbox(false),
    model:select('Similarity'),rotationMode:select('none'),normalizationLongEdge:numeric(3000)};
  for(const key of ['rotationMode','normalizationLongEdge'])Object.assign(fields[key],{disabled:true,hidden:true});
  const provenance={get textContent(){return report?JSON.stringify(report):'';}};
  const root={getElementById:name=>name.startsWith('tool-param-')?fields[name.slice(11)]:
    ({'sparse-parameters':settings,'sparse-parameters-toggle':toggle,'task-run':run,provenance})[name]};
  const active=k=>state.active===k;
  function create(key){
    const ctrl={input:()=>({file,hash:digest,source:{width:1000,height:1000},imageId:privateValue}),
      get busy(){return busy;},get previewPreparationBusy(){return preparing;},snapshot:()=>({
        previewPending:preview,
        status:report?.ui?'Erreur · '+privateValue:report?'Terminé.':'Cliquez sur Calculer.',
        busy,hasReport:!!report,hasResult:!!report&&!report.ui,progress:report?1:0})};
    docs.set(key,{id:key,controller:ctrl,panel:{shadowRoot:root},element:visible(),
      tab:{querySelector:s=>s==='.tab-close'?close:{getAttribute:()=>String(active(key))}}});
  }
  const ws={state,openImage:async(f,o)=>{
    assert.equal(f,file);assert.deepEqual(o,{requestedTool:id});calls.push('open');
    create('original');create(id);state.active=id;
    if(mode==='automatic')publish();
  }};
  const deps={
    makeInputs:async row=>{
      assert.deepEqual(row,{fixture:'copy-move',sizeMP:1,config:'clone-19',seed:112,variant:'mirror-x'});
      return {files:[file],hashes:[digest],truth:{synthetic:true,width:1000,height:1000,
        transform:mode==='fixture'?'scale-125':'mirror-x'}};
    },hashFile:async f=>f===file?digest:null,observeRoute:a=>({actual:a.metrics?'mixed':'unknown'})
  };
  function publish(){
    const p={profile:mode==='wrong-method'?extended:target,patch:8,iterations:1,texture:2,flip:mode!=='flip',
      compare:false,model:'Similarity',ignored:privateValue,regions:[],guides:[]};
    report={id:privateValue,status:'ok',operation:dense,metrics:{totalMs:377},
      provenance:{params:p,originalSha256:mode==='source'?'a'.repeat(64):digest,sourceRegionOriginalParams:{...p}}};
    if(mode==='refused')report.ui={failedAttempt:{operation:dense,status:'error',context:{phase:'calculation'},
      originalSha256:digest,error:{code:'BACKEND_NOT_ADMITTED',message:privateValue}}};
    busy=false;callback?.();
  }
  const globals={self:globalThis,top:globalThis,location:{href:url},labWorkspace:ws,
    getComputedStyle:()=>({visibility:'visible'}),MutationObserver:class{
      constructor(fn){watching++;callback=fn;}
      observe(el){assert.equal(el,provenance);}
      disconnect(){callback=null;watching--;}
    }};
  const previous=new Map(Object.keys(globals).map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
  const page={url:()=>url,async evaluateHandle(fn,args){
    const reader=await fn(args,deps);
    return {
      async evaluate(fn,params){
        if(params?.stage==='settle'){
          assert.ok(preparing||preview);
          if(mode==='stuck')docs.delete(id);
          else if(mode==='long'&&duringPrep++<120)params={...params,interval:0};
          else setImmediate(()=>{preparing=false;preview=false;callback?.();});
        }
        if(params?.stage==='result'&&mode==='render-loss')docs.delete(id);
        if(params?.stage==='result'&&mode==='long'){
          if(duringRun++<500)params={...params,interval:0};
          else publish();
        }
        if(params?.stage==='result'&&mode==='sample'&&!progress.includes('result-sample'))
          return {signal:'sample',bound:true,events:{run:1},busy:true};
        return fn(reader,params);
      },
      async evaluateHandle(fn,key){
        const el=fn(reader,key);
        return {asElement:()=>!el?null:{
          async evaluate(){return true;},
          async selectOption({value},options){assert.equal(options.timeout,0);
            assert.equal(el,algorithm);assert.ok(settings.open);assert.equal(value,JSON.stringify(target));
            calls.push('algorithm');
            if(mode==='ignored')return;
            algorithm.value=value;patch.min='2';reflection.checked=false;
            reflection.disabled=mode==='disabled';algorithm.dispatchEvent(new Event('change'));
            if(['transient','stuck','long'].includes(mode))preparing=true;
            if(mode==='lost')url='about:blank';
            if(mode==='replaced')create(id);
          },
          async fill(value){
            assert.equal(el,iterations);assert.equal(value,'1');assert.equal(preparing,false);calls.push('fill');
            iterations.value=mode==='expensive'?'8':value;
          },
          async press(key){
            assert.equal(key,'Tab');iterations.dispatchEvent(new Event('change'));
            if(mode==='transient')preview=true;
          },
          async click(options){if(options?.trial)return;
            if(el===toggle){settings.open=true;calls.push('expand');}
            else if(el===reflection){
              assert.ok(!reflection.disabled);assert.equal(preview,false);reflection.checked=true;calls.push('flip');
              reflection.dispatchEvent(new Event('change'));if(mode==='no-run')run.disabled=true;
              if(mode==='transient')preparing=true;
            }else if(el===run){
              assert.equal(calls.includes('run'),false);assert.equal(iterations.value,'1');assert.equal(preparing,false);
              assert.equal(algorithm.value,JSON.stringify(target));assert.ok(reflection.checked);
              calls.push('run');run.dispatchEvent(new Event('click'));busy=true;
              if(mode==='async')setImmediate(publish);
              else if(mode!=='render-loss'&&mode!=='long')publish();
            }else{
              assert.equal(el,close);assert.equal(busy,false);calls.push('close');
              if(mode!=='open'){docs.get(id).closed=true;docs.delete(id);state.active='original';}
            }
          }
        },dispose:async()=>{}};
      },
      async dispose(){disposed++;}
    };
  }};
  try{
    for(const [key,value] of Object.entries(globals))Object.defineProperty(globalThis,key,{configurable:true,value});
    const doc=await cloneControls(page,async(step,values)=>{
      assert.ok(JSON.stringify(values).length<=4096);
      progress.push(step);
      if(mode==='progress'&&step==='run-request')throw Error(privateValue);
    },{recordOnly:true});
    assert.equal(disposed,1);assert.equal(watching,0);
    assert.deepEqual(progress,doc.facts.map(f=>f.step));assert.ok(progress.length<=46);
    assert.doesNotMatch(JSON.stringify(doc),/private-clone-test|127\.0\.|\.png|https?:/);
    return {doc,calls};
  }finally{
    for(const [key,descriptor] of previous)if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];
  }
}

test('discloses a fixed mirror setting, changes method, selects one reflected pass and reads dense parameters',async()=>{
  for(const mode of ['ok','async','sample']){
    const {doc,calls}=await simulate(mode);
    assert.deepEqual(calls,['open','expand','algorithm','fill','flip','run','close']);
    assert.equal(find(doc,'expanded').fields.reflections.disabled,true);
    assert.equal(find(doc,'zernike').fields.reflections.value,false);
    assert.equal(find(doc,'configured').fields.rotationMode.visible,false);
    assert.deepEqual(find(doc,'configured').fields.scale,{present:false});
    assert.equal(find(doc,'result').report.params.flip,true);
    assert.equal(doc.status,'finished');assert.equal(doc.route.actual,'mixed');
    assert.equal(verifyCloneControls(doc),true);assert.equal(verifyCloneControls({...doc,status:'passed'}),true);
  }
});

test('enabled controls can still be preparing after a method change; await readiness without losing the first observation',async()=>{
  const {doc,calls}=await simulate('transient');
  assert.deepEqual(calls,['open','expand','algorithm','fill','flip','run','close']);
  const first=find(doc,'zernike');
  assert.equal(first.pending,true);assert.equal(first.preparing,true);assert.equal(first.busy,false);
  assert.equal(first.manual,true);assert.equal(first.fields.iterations.disabled,false);
  assert.equal(first.fields.iterations.visible,true);assert.equal(first.events.run,0);
  assert.equal(find(doc,'short').preview,true);
  for(const name of ['zernike','short','configured']){
    const step=find(doc,name+'-wait');
    assert.equal(step.signal,'settled');assert.equal(step.pending,false);
  }
  assert.equal(verifyCloneControls(doc),true);
  find(doc,'zernike-wait').signal='deadline';assert.equal(verifyCloneControls(doc),false);
  const stuck=await simulate('stuck');
  assert.deepEqual(stuck.calls,['open','expand','algorithm']);
  assert.equal(find(stuck.doc,'zernike-wait').signal,'ownership');
  assert.equal(verifyCloneControls(stuck.doc),false);
});

test('missing method, unchanged default, oversized request, busy ownership and interrupted setup cannot trigger the task',async()=>{
  for(const mode of ['missing','ignored','disabled','expensive','no-run','automatic','replaced','lost','fixture','progress']){
    const {doc,calls}=await simulate(mode);
    assert.equal(calls.includes('run'),false);assert.equal(verifyCloneControls(doc),false);
    if(mode==='automatic')assert.deepEqual(calls,['open','close']);
    if(mode==='fixture'){assert.equal(doc.status,'excluded');assert.deepEqual(calls,[]);}
    if(mode==='replaced'||mode==='lost')assert.equal(calls.includes('close'),false);
    if(mode==='lost')assert.equal(doc.reason,'address');
    if(mode==='progress'){assert.equal(doc.status,'failed');assert.equal(doc.step,'run-request');}
    if(mode==='expensive')assert.equal(find(doc,'run-unavailable').fields.iterations.value,8);
  }
});

test('a refusal, stale output or missing panel remains a measurement, with no second launch',async()=>{
  for(const mode of ['refused','wrong-method','source','flip','open','render-loss']){
    const {doc,calls}=await simulate(mode);
    assert.equal(calls.filter(k=>k==='run').length,1);assert.equal(doc.status,'finished');
    assert.equal(verifyCloneControls(doc),false);
    const out=find(doc,'result');
    if(mode==='refused'){
      assert.equal(out.signal,'error');assert.equal(out.report.failedAttempt,true);
      assert.equal(out.report.phase,'calculation');assert.equal(out.report.code,'BACKEND_NOT_ADMITTED');
    }
    if(mode==='render-loss'){assert.equal(out.signal,'ownership');assert.equal(calls.includes('close'),false);}
  }
});

test('long preparation and result windows never authorize closing a running task',async()=>{
  const {doc,calls}=await simulate('long');
  assert.equal(verifyCloneControls(doc),true);
  assert.equal(find(doc,'zernike-wait').samples.pending,120);
  assert.equal(find(doc,'result').samples.busy,500);
  assert.equal(doc.facts.filter(f=>f.step==='result-sample').length,4);
  assert.deepEqual(calls.slice(-2),['run','close']);
});

test('only the receiver rejects changed conditions, missing events and a substituted provenance',async()=>{
  const {doc}=await simulate();
  for(const edit of [
    d=>d.transform='shift',d=>find(d,'expanded').fields.patch.min=2,d=>find(d,'zernike').events.algorithm=0,
    d=>find(d,'configured').fields.reflections.value=false,d=>find(d,'configured').fields.rotationMode.visible=true,
    d=>find(d,'result').report.operation=id,d=>find(d,'result').report.submitted.iterations=8,
    d=>find(d,'result').report.status='error',d=>find(d,'result').events.run=2,
    d=>find(d,'result').report.params.texture=99,d=>find(d,'result').hasResult=false,
    d=>find(d,'closed').source=false,d=>d.facts.splice(6,1),d=>d.facts.reverse()
  ]){
    const altered=structuredClone(doc);edit(altered);assert.equal(verifyCloneControls(altered),false);
  }
});

test('a nonlocal origin or unexpected query is rejected before setup',async()=>{
  for(const url of ['https://invalid.invalid/lab/',origin+'?extra=1']){
    const doc=await cloneControls({url:()=>url});assert.equal(doc.reason,'not-local');assert.equal(doc.status,'excluded');
  }
});
