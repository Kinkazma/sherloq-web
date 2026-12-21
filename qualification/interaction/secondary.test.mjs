import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {jpegMethod,subimages,verifySecondary} from './secondary.mjs';
import {verify} from './dispatch.mjs';

const origin='http://127.0.0.1:14322',url=origin+'/lab/',sourceSha256='7'.repeat(64);
const dct='jpeg.multiple',curve='jpeg.recompression';
const assets=origin+'/wp-content/plugins/sherloq-browser/assets/';
// Do not import any product code. Replace the three module loads of the
// Playwright function in Node with fixed, in-memory test doubles.
const stubs=new Map([
  [url+'browser/inputs.mjs',`export const makeInputs=async r=>({files:[{type:'image/jpeg'}]});
    export const hashFile=async()=>'7'.repeat(64);`],
  [assets+'runtime-context.js',`export const runtimeContext={subscribe(f){
    globalThis.secondaryDoubles.event=f;return ()=>{globalThis.secondaryDoubles.event=null}}};`],
  [assets+'original-source-regions.js',`export const compileOriginalSourceRegions=
    async s=>globalThis.secondaryDoubles.domain(s);`]
]);
function listener(){
  const active=new Map();
  return {addEventListener:(k,fn)=>active.set(k,fn),
    removeEventListener(k,fn){assert.equal(fn,active.get(k));active.delete(k)},
    emit:(k,e)=>active.get(k)?.(e),size:()=>active.size};
}

async function simulate(scenario,fault='',recordOnly=false,events=[]){
  const jpeg=scenario==='jpeg-method',id=jpeg?dct:'original',width=jpeg?1000:200,height=jpeg?1000:120;
  const state={documents:new Map(),language:fault==='language'?'en':'fr',active:null};
  const button=listener(),selector=Object.assign(listener(),{value:dct});
  let step=0,revision=0,disposed=0,active=0;
  const snapshot=()=>{
    const active=revision%2===1;
    const zone=(x0,x1)=>({x0,y0:17,x1,y1:99,enabled:true,origin:'automatic',kind:'acquisition'});
    const zones=active?[zone(110,178),zone(12,80)]:[];
    if(active&&fault==='right-inclusive')zones[0].x1--;
    if(active&&fault==='manual')zones[0].origin='human';
    if(active&&fault==='missing')zones.pop();
    if(active&&fault==='many')for(let i=0;i<30;i++)zones.push(zone(12,80));
    if(active&&fault==='coordinate')zones[0].x0='private';
    const changed=fault==='swapped'&&revision===2;
    return {sourceSha256:changed?'3'.repeat(64):sourceSha256,width,height,enabled:active,revision,
      positiveMode:active?(fault==='mode'?'private':'selected'):'whole',
      zones,fingerprint:(revision===2&&fault==='undo'?'3':active?'1':'0').repeat(64)};
  };
  const owner={snapshot,serialize:snapshot,ready:Promise.resolve(),get busy(){return active-->0;},
    get canUndo(){return revision%2===1&&fault!=='no-undo'},
    get canRedo(){return revision===2&&fault!=='no-redo'},
    async undo(){assert.ok(this.canUndo);revision++},async redo(){assert.ok(this.canRedo);revision++}};
  const doubles={event:null,domain(s){return {sourceSha256,sourceWidth:width,sourceHeight:height,
    sourceFingerprint:fault==='domain'?'a'.repeat(64):s.fingerprint,countIncluded:11152,
    containsOriginal(x,y){
      const selected=y>=17&&y<99&&((12<=x&&x<80)||(110<=x&&x<178));
      // Move one selected pixel to the gutter, preserving the total.
      if(fault==='offset'&&y===17&&(x===79||x===80))return !selected;
      return selected;
    }};}};
  const controller={input:()=>({source:{width,height},hash:sourceSha256}),
    snapshot:()=>({busy:active-->0,previewPending:false,hasReport:fault!=='notice',
      status:fault==='notice'?'Cliquez sur Calculer.':''})};
  const report={get textContent(){
    return JSON.stringify({status:'ok',id:'output-'+(fault==='stale'&&step===2?0:step),
      operation:selector.value,provenance:{originalSha256:fault==='identity'?'0'.repeat(64):sourceSha256,
        backend:'cpu'}});
  }};
  const results={querySelectorAll(css){
    assert.equal(css,':scope > table');
    const row=(name,text)=>({cells:[{textContent:name},{textContent:text}]});
    if(selector.value===dct)return [{rows:[row('version',fault==='version'?'private':'aligned-lattice-v1'),
      row('source_sha256',fault==='measurement-source'?'6'.repeat(64):sourceSha256),
      row('tested_frequencies',fault==='frequency'?'42':fault==='missing-frequency'?'private':'9')]}];
    const q=Array.from({length:101},(_,i)=>i),raw=q.map(i=>i/3);
    if(fault==='order')q[49]=50;
    if(fault==='constant')raw.fill(0);
    if(fault==='nonfinite')raw[0]=NaN;
    if(fault==='truncated')raw.pop();
    if(fault==='outside'){raw[12]=-2;raw[30]=258;}
    if(fault==='nonumbers')raw.fill('private');
    if(fault==='short-quality')q.pop();
    return [{rows:[row('qualities',q.join(' · ')),row('raw',raw.join(' · ')),
      row('units',fault==='units'?'private':'mean_absolute_pixel_error_0_255')]}];
  }};
  const shadowRoot={querySelector:()=>button,querySelectorAll:()=>
    fault!=='no-csv'&&(selector.value===curve||fault==='csv')?
      [{textContent:'CSV',disabled:fault==='disabled-csv',hidden:fault==='hidden-csv'}]:[],
    getElementById:name=>({'tool-jpeg-method':selector,'provenance':report,'tool-results':results})[name]};
  const record={controller,panel:{shadowRoot},element:{isConnected:true},originalRegions:owner};
  const labWorkspace={state,async openImage(file,options){
    assert.equal(file.type,jpeg?'image/jpeg':'image/png');
    assert.deepEqual(options,jpeg?{requestedTool:dct}:{});
    state.active=id;
    state.documents.set('original',jpeg?{controller}:record);
    state.documents.set(id,record);
  }};
  const document={createElement(tag){
    assert.equal(tag,'canvas');
    return {getContext:()=>({createImageData:()=>({data:new Uint8Array(4*width*height)}),putImageData(){}}),
      toBlob:done=>done(new Blob(['stub'],{type:'image/png'}))};
  }};
  const search=fault==='session'?'?sherloqSession=abcdeabc-0123-4ba1-84b2-123456789abc':'';
  const page={url:()=>url+search,async evaluateHandle(fn,args){
    const obj=await fn(args);
    return {evaluate:(action,arg)=>action(obj,fault==='long'&&arg?.interval?{...arg,interval:0}:arg),
      dispose(){disposed++;if(fault==='cleanup')throw Error('private')}};
  },locator(css){
    assert.equal(css,jpeg?'#tool-jpeg-method:visible':'button[data-original-regions="detect-subimages"]:visible');
    return {
      async evaluate(){return true;},
          async selectOption({value},options){assert.equal(options.timeout,0);
        if(fault==='transport')throw Error('private');
        assert.ok(active<=0);
        step++;selector.value=value;selector.emit('change');
        if(fault==='long')active=300;
        if(fault==='preview')doubles.event({operation:value,kind:'parameter-preview.frame'});
      },
      async click(options){if(options?.trial)return;
        button.emit('click',{isTrusted:fault!=='untrusted'});revision=fault==='unchanged'?0:1;
        if(fault==='long')active=300;
      }
    };
  }};
  const frame={};
  const values={self:frame,top:frame,location:{origin,pathname:'/lab/',search,href:fault==='redirect'?url+'x':url+search},
    secondaryDoubles:doubles,labWorkspace,document};
  const previous=new Map(Object.keys(values).map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
  const hook=registerHooks({resolve(specifier,context,next){
    if(stubs.has(specifier))return {url:'data:text/javascript,'+encodeURIComponent(stubs.get(specifier)),shortCircuit:true};
    if(/^https?:/.test(specifier))throw Error('Unexpected import');
    return next(specifier,context);
  }});
  try{
    Object.assign(globalThis,values);
    const answer=await (jpeg?jpegMethod:subimages)(page,(phase,o={})=>{
      assert.ok(JSON.stringify(o).length<=4096);
      events.push([phase,structuredClone(o)]);
      if(fault==='lost-source'&&phase==='select-curve')state.active='other';
    },{recordOnly});
    if(fault==='lost-source')assert.equal(step,1);
    if(fault==='swapped')assert.equal(revision,2);
    assert.equal(disposed,1);
    assert.equal(button.size()+selector.size(),0);
    assert.equal(doubles.event,null);
    return answer;
  }finally{
    hook.deregister();
    for(const [k,saved] of previous)if(saved)Object.defineProperty(globalThis,k,saved);else delete globalThis[k];
  }
}

test('all non-lab targets are rejected before evaluating the page',async()=>{
  for(const path of ['https://example.invalid/lab/','file:///examples','http://127.0.0.1:8123/private/',
    'http://127.0.0.1:90000/lab/',url+'?file=private',url+'#private','http://127.0.0.1:11@host/lab/']){
    for(const fn of [jpegMethod,subimages]){
      let evaluated=false;
      const out=await fn({url:()=>path,evaluateHandle(){evaluated=true}});
      assert.equal(out.status,'excluded');assert.equal(evaluated,false);
      assert.equal(verifySecondary(out),false);
    }
  }
});
test('different URL at evaluation and wrong language cannot admit a run',async()=>{
  for(const fault of ['redirect','language']){
    const out=await simulate('subimages',fault);
    assert.equal(out.status,'excluded');
  }
});
test('the runtime can bind its own workspace UUID on the lab page',async()=>{
  assert.equal(verifySecondary(await simulate('subimages','session')),true);
});
test('two actual selectors, three reports, 101 values, CSV only on the middle result',async()=>{
  const doc=await simulate('jpeg-method');
  assert.equal(verifySecondary(doc),true,JSON.stringify(doc));
  assert.deepEqual(doc.steps.map(r=>r.csv),[0,1,0]);
  assert.equal(doc.losses.valid,101);
  assert.equal(verifySecondary(JSON.parse(JSON.stringify(doc))),true);
});
test('the JPEG control rejects stale results, malformed data, wrong bindings and proxy frames',async()=>{
  for(const fault of ['stale','order','constant','nonfinite','truncated','identity','measurement-source','csv','preview']){
    const doc=await simulate('jpeg-method',fault);
    assert.equal(doc.status,'failed',fault);
    assert.equal(verifySecondary(doc),false);
  }
});
test('two disjoint half-open panels, source domain and undo/redo',async()=>{
  const doc=await simulate('subimages');
  assert.equal(verifySecondary(doc),true,JSON.stringify(doc));
  assert.deepEqual(doc.geometry,{tested:24000,included:11152,tp:11152,fp:0,fn:0,tn:12848});
  assert.deepEqual(doc.history.revisions,[0,1,2,3]);
});
test('long detection, JPEG and DCT work survives repeated observations, a manual prompt stops automatic steps',async()=>{
  for(const name of ['jpeg-method','subimages']){
    const notes=[],doc=await simulate(name,'long',true,notes);
    assert.equal(verifySecondary(doc),true);
    assert.equal(notes.length,name==='jpeg-method'?4:2);
    assert.equal(notes.at(-1)[1].samples.busy,300);
    assert.equal(doc.waits[name==='jpeg-method'?'return-dct':'detect'].count,300);
    doc.waits.injected={};assert.equal(verifySecondary(doc),false);
  }
  const halted=await simulate('jpeg-method','notice',true);
  assert.equal(halted.reason,'manual');assert.equal(halted.status,'failed');
});
test('the same pixel count does not hide a leak, wrong shape, wrong owner or stale selection',async()=>{
  for(const fault of ['right-inclusive','manual','missing','domain','offset','undo','untrusted']){
    const doc=await simulate('subimages',fault);
    assert.equal(doc.status,'failed',fault);
  }
});
test('no text from transport or cleanup exceptions in the public receipt',async()=>{
  for(const fault of ['transport','cleanup']){
    const doc=await simulate('jpeg-method',fault);
    assert.equal(doc.status,'failed');
    assert.deepEqual(Object.keys(doc).sort(),['reason','scenario','schema','status']);
    assert.ok(!JSON.stringify(doc).includes('private'));
  }
});
test('offline replay rejects missing witnesses, appended fields, mixed scenarios and invented counts',async()=>{
  for(const scenario of ['jpeg-method','subimages']){
    const doc=await simulate(scenario);
    for(const prop of Object.keys(doc)){
      const copy=structuredClone(doc);delete copy[prop];assert.equal(verifySecondary(copy),false,prop);
    }
    for(const patch of [{sourceStable:false},{sourceSha256:0},{extra:1},{scenario:'auto'},{reason:'accepted'}]){
      assert.equal(verifySecondary({...doc,...patch}),false);
    }
    if(scenario==='subimages'){
      doc.geometry.tp--;doc.geometry.fn++;
    }else{
      assert.equal(verifySecondary({...doc,steps:new Array(3)}),false);
      doc.steps[0].reported=false;
    }
    assert.equal(verifySecondary(doc),false);
  }
});

test('receiver accepts both generations of complete observations and rejects missing new fields',async()=>{
  for(const name of ['jpeg-method','subimages']){
    const old=await simulate(name);
    assert.equal(old.schema,'sherloq.secondary/1');
    assert.equal(verify(name,{...old,status:'finished'}),true);
    const recorded=JSON.parse(JSON.stringify(await simulate(name,'',true)));
    assert.equal(recorded.schema,'sherloq.secondary/2');
    assert.equal(recorded.status,'finished');
    assert.equal(verify(name,recorded),true);
    assert.equal(verify(name,{...recorded,status:'failed'}),false);
    assert.equal(verify(name,{...recorded,schema:old.schema}),false);
    if(recorded.steps)delete recorded.steps[2].dct;
    else delete recorded.zoneCount;
    assert.equal(verify(name,recorded),false);
  }
});

test('a different JPEG measurement never suppresses a safe return to DCT',async()=>{
  const facts={
    truncated:r=>r.losses.observed===100,
    'short-quality':r=>r.losses.qualities===100,
    order:r=>r.losses.firstOutOfOrder===49,
    nonfinite:r=>r.losses.nonFinite===1,
    nonumbers:r=>r.losses.nonFinite===101&&r.losses.min===null&&r.losses.max===null,
    outside:r=>r.losses.belowZero===1&&r.losses.above255===1&&r.losses.min===-2&&r.losses.max===258,
    constant:r=>r.losses.min===r.losses.max,
    units:r=>r.losses.units==='other',
    frequency:r=>r.steps[0].dct.frequencies===42,
    'missing-frequency':r=>r.steps[0].dct.frequencies===null,
    version:r=>r.steps[0].dct.version==='other',
    csv:r=>r.steps[0].csv===1,
    'no-csv':r=>r.steps[1].csv===0,
    'hidden-csv':r=>r.steps[1].csvHidden===1,
    'disabled-csv':r=>r.steps[1].csvDisabled===1,
    'measurement-source':r=>r.steps[0].dct.sourceSha256!==r.sourceSha256,
    preview:r=>r.previews===2
  };
  for(const [fault,observed] of Object.entries(facts)){
    const notes=[],doc=await simulate('jpeg-method',fault,true,notes);
    assert.equal(doc.status,'finished',fault);
    assert.equal(doc.reason,null);
    assert.deepEqual(doc.steps.map(s=>s.operation),[dct,curve,dct]);
    assert.deepEqual(notes.map(([p])=>p),['prepared','initial-dct','select-curve','return-dct']);
    assert.deepEqual(notes[2][1].losses,doc.losses);
    assert.equal(observed(doc),true,fault);
    assert.equal(verify('jpeg-method',doc),false,fault);
    assert.equal(JSON.stringify({doc,notes}).includes('private'),false);
  }
});

test('invalid bindings stop commands and already recorded steps survive transport or cleanup faults',async()=>{
  for(const [fault,n] of [['identity',0],['transport',1],['lost-source',2],['stale',2],['cleanup',3]]){
    const doc=await simulate('jpeg-method',fault,true);
    assert.equal(doc.status,'failed',fault);
    assert.equal(doc.steps?.length??0,n);
    assert.equal(verify('jpeg-method',doc),false);
    assert.equal(JSON.stringify(doc).includes('private'),false);
  }
});

test('subimage observations include other shapes and stop at unavailable history commands',async()=>{
  for(const fault of ['missing','many','coordinate','mode','manual','offset','undo','unchanged','no-undo','no-redo']){
    const doc=await simulate('subimages',fault,true);
    assert.equal(doc.status,'finished',fault);
    assert.equal(verify('subimages',doc),false,fault);
    assert.equal(JSON.stringify(doc).includes('private'),false);
    if(fault==='many')assert.deepEqual([doc.zoneCount,doc.boxes.length],[32,16]);
    if(fault==='missing')assert.equal(doc.zoneCount,1);
    if(fault==='coordinate')assert.equal(doc.boxes.flat().includes(null),true);
    if(fault==='mode')assert.equal(doc.mode,null);
    assert.deepEqual(doc.history.revisions,fault==='unchanged'?[0,0,null,null]:
      fault==='no-undo'?[0,1,null,null]:fault==='no-redo'?[0,1,2,null]:[0,1,2,3]);
  }
  for(const fault of ['swapped','domain']){
    const notes=[],doc=await simulate('subimages',fault,true,notes);
    assert.equal(doc.status,'failed',fault);
    assert.equal(doc.zoneCount,2);
    assert.deepEqual(notes.at(-1)[1].boxes,doc.boxes);
    assert.equal(verify('subimages',doc),false);
  }
});
