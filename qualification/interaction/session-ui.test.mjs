import test from 'node:test';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
import {createHash} from 'node:crypto';
import {sessionUi,verifySessionUi} from './session-ui.mjs';

// Only a placeholder Blob, a small fake DOM and a map of temporary JSON files.
// The observer is run unchanged. The doubles never call fetch or a real browser.
const digest='50ea38908aff0250deb629e199313acde750382bb67d6269429ed592b3008d6f';
const op='noise.planes',params=bit=>({bit,channel:0,filter:0});
// Independent vectors, obtained with canonical Python json.dumps separators
// (',', ':') and hashlib.sha256 for the known empty source, parent and child.
function inherited(fault){
  const grid={width:1000,height:1000},identity={sourceSha256:digest,...grid};
  const rect={x0:0,y0:0,x1:1000,y1:1000};
  const source={schema:'sherloq.source-regions/1',...identity,enabled:false,positiveMode:'whole',zones:[],revision:0,
    fingerprint:'e9d6fe72f2aef31dcc6f413cb76174b71c1e592215a656cd61f273ddd4914954'};
  const ceiling={schema:'sherloq.source-region-domain/1',...grid,rect,origin:[0,0],countIncluded:1000000,
    snapshot:source,ceiling:null,fingerprint:'a179ef48ec00387568c2e0d03e6dd9ded5d2ec8e0495d263362975d364e6fc05'};
  const domain={...ceiling,ceiling,fingerprint:'3a034a62c227f01f89b37b1a9b684467541862ae907a64832b75c50889068f2c'};
  const frame={...rect,polygon:[[0,0],[1000,0],[1000,1000],[0,1000]],zoneId:'original-whole'};
  const manual={zones:[{...frame,id:'original-whole',kind:'acquisition'}]};
  const scope={schema:'sherloq.scientific-scope/1',...identity,status:'ready',regions:[frame],
    searchRegions:[frame],excluded:[],text:{polygons:[]},sourceRegions:source,originalSourceRegions:source,
    sourceRegionDomain:domain,manual};
  const item={...structuredClone(frame),kind:'acquisition',originalGeometry:frame};
  const result={regionMode:'whole',regions:[item],sourceRegionsLocalOverride:false,sourceRegions:source,
    originalSourceRegions:source,scientificRegions:{schema:'sherloq.individual-regions/1',sourceSha256:digest,scope}};
  if(fault==='crop')item.x1--;
  if(fault==='polygon')item.polygon[2][0]--;
  if(fault==='negative')scope.excluded.push([[3,4],[8,9],[3,9]]);
  if(fault==='missing')result.regions=[];
  if(fault==='wrong-snapshot')domain.snapshot={...source,sourceSha256:'2'.repeat(64)};
  if(fault==='ceiling')ceiling.countIncluded--;
  if(fault==='domain')domain.fingerprint='9'.repeat(64);
  if(fault==='override')result.sourceRegionsLocalOverride=true;
  if(fault==='pair')result.regionMode='pair';
  return result;
}
async function trial(fault='',recordOnly=false){
  const origin='http://127.0.0.1:3210';
  const url=fault==='remote'?'https://example.invalid/lab/':origin+'/lab/'+
    (fault==='cookie'?'?sherloqSession=00000000-0000-4000-8000-000000000001':'');
  const files=new Map(),table=new Map(),notes=[],operations=[],uploads=[];
  let intercepted=0,serial=0,reportId=1,bit=0,reported=0,resolvePicker,stored,releases=0;
  const input={file:new Blob(['placeholder']),source:{width:1000,height:1000},hash:digest,imageId:'private-id'};
  const docs=new Map(),state={language:'fr',active:null,documents:docs};
  if(fault==='document')docs.set('user',1);
  const report=()=>({operation:op,id:'private-report-'+reportId,status:'ok',
    provenance:{originalSha256:digest,params:params(reported)}});
  const field={get value(){return String(bit);}};
  const panel={shadowRoot:{getElementById:id=>id==='provenance'?{textContent:JSON.stringify(report())}:field}};
  const original={controller:{input:()=>({...input})}};
  let preparing=0;
  const study={panel,controller:{snapshot:()=>({hasReport:true,hasResult:true,workingDepth:8,
      previewPending:preparing-- > 0}),
    settings:()=>({individual:{[op]:params(bit)}}),input:()=>({...input})}};
  const ws={state,openImage:async(file,args)=>{
    assert.equal(file,input.file);assert.equal(args.requestedTool,op);
    docs.set('original',original);docs.set(op,study);state.active=op;
  }};
  const shelfNode={get hidden(){return !table.size;},querySelectorAll:()=>[...table.values()]};
  const nativeDownload=async(blob,filename,opts)=>{
    assert.equal(opts.autoDispatch,false);
    const id=++serial,key='blob:'+origin+'/00000000-0000-4000-8000-'+String(id).padStart(12,'0');
    let prepared=blob;
    if(fault==='bytes'&&id===1)prepared=new Blob([(await blob.text()).replace('none','lost')]);
    files.set(key,prepared);
    table.set(id,{id,size:blob.size,url:fault==='foreign'?'https://example.invalid/data':key,filename,
      mime:blob.type,state:'ready',attempts:0,storage:fault==='opfs'?'opfs':'memory'});
    return {id,state:'ready',async release(){
      releases++;
      if(fault==='cleanup'&&id===2)throw Error('private-fault');
      table.delete(id);files.delete(key);
    }};
  };
  const manager={download:nativeDownload,snapshot:()=>[...table.values()],pendingCleanupCount:0,
    retainedMemoryBytes:0,get retainedFiles(){return table.size;}};
  const shelf={element:shelfNode,manager};
  const controls={'file-menu':{open:false},'save-session':{disabled:false},'restore-session':{disabled:false},
    'session-file':{type:'file',accept:'application/json,.json',files:[]},'workspace-status':{textContent:''}};
  const menu=controls['file-menu'],selected=controls['session-file'];
  const document={querySelector:q=>q==='#toolbox .download-shelf'?shelfNode:null,
    getElementById:id=>controls[id],addEventListener(){intercepted++;},removeEventListener(){intercepted--;}};
  class LocalRequest {
    open(method,key){assert.equal(method,'GET');assert.ok(files.has(key));this.key=key;}
    send(){this.response=files.get(this.key);this.status=200;this.onload();}
  }
  const doubles={getDocumentDownloadShelf:()=>shelf,
    makeInputs:async()=>({files:[input.file],hashes:[fault==='fixture'?'0'.repeat(64):digest]}),
    hashFile:async f=>f===input.file?digest:createHash('sha256').update(Buffer.from(await f.arrayBuffer())).digest('hex')};
  const sandbox={document,self:document,top:document,labWorkspace:ws,location:{href:url,origin},
    localStorage:{getItem:()=>fault==='storage'?'private-item':null},Blob,TextDecoder,XMLHttpRequest:LocalRequest};
  let pickerChanged,notice;
  if(fault==='brief'){
    selected.addEventListener=(name,fn)=>{assert.equal(name,'change');pickerChanged=fn;};
    selected.removeEventListener=(name,fn)=>{assert.equal(fn,pickerChanged);pickerChanged=null;};
    sandbox.MutationObserver=class {
      constructor(fn){this.fn=fn;}
      observe(node){assert.equal(node,controls['workspace-status']);notice=this.fn;}
      disconnect(){notice=null;}
    };
  }
  const dom=(fn,...args)=>runInNewContext('('+fn.toString()+')',sandbox)(...args);
  const chooser={isMultiple:()=>false,element:()=>({evaluate:async fn=>dom(fn,
    fault==='wrong-picker'?{type:'file',accept:'',files:[]}:selected)}),
    async setFiles(payload){
      uploads.push(Array.isArray(payload)?'empty':'file');
      if(Array.isArray(payload)){
        assert.equal(payload.length,0);
        if(fault==='cancel')reportId++;
        return;
      }
      const {buffer}=payload;
      const file=new Blob([buffer]);selected.files=[file];
      pickerChanged?.();
      const value=JSON.parse(await file.text());
      if(value.sha256!==digest){
        assert.deepEqual(value,{...stored,sha256:'0'.repeat(64)});
        controls['workspace-status'].textContent='Cette session appartient à une autre image.';
        if(fault==='brief'){
          const first=controls['workspace-status'].textContent;
          controls['workspace-status'].textContent='private-irrelevant-status';
          notice([{addedNodes:[{textContent:first}]},{addedNodes:[controls['workspace-status']]}]);
        }
        if(fault==='corrupt')bit=5;
        return;
      }
      assert.deepEqual(value,stored);
      if(fault==='long')preparing=3;
      bit=value.individual[op].bit;reported=fault==='stale'?2:bit;reportId++;
      if(fault==='replaced')docs.set('original',{...original});
      if(fault==='identity')input.imageId='changed';
      controls['workspace-status'].textContent='done';
    }};
  const page={url:()=>url,async evaluateHandle(fn,args){
    const h=await dom(fn,args,doubles);
    return {evaluate:(reader,key)=>dom(reader,h,key),dispose:async()=>{}};
  },async waitForEvent(name){
    assert.equal(name,'filechooser');return new Promise(resolve=>{resolvePicker=resolve;});
  },locator(selector){
    if(selector==='input#tool-param-bit')return {
      async waitFor(options){assert.equal(options.state,'visible');},
      async isEditable(){return fault!=='disabled';},
      async fill(value){if(fault==='input')throw Error('private-fault');bit=Number(value);},
      async press(k){assert.equal(k,'Tab');reported=bit;reportId++;}
    };
    assert.ok(selector.startsWith('css:light=#'));
    return {async click(options){
      if(options.trial)return;
      const id=selector.slice('css:light=#'.length);
      operations.push(id);
      if(id==='file-menu > summary'){menu.open=!menu.open;return;}
      assert.ok(menu.open);menu.open=false;
      if(id==='save-session'){
        const session={schema:'sherloq.session/1',operation:op,sha256:digest,workingDepth:8,
          individual:{[op]:params(bit)},...inherited(fault),language:'fr',extra:'none'};
        if(fault==='wrong-file')session.sha256='1'.repeat(64);
        if(fault==='second'&&serial===1)session.individual[op].bit=2;
        if(!serial)stored=session;
        await manager.download(new Blob([JSON.stringify(session,null,2)],{type:'application/json'}),
          'sherloq-session.json');
      }else if(id==='restore-session'){selected.files=[];resolvePicker(chooser);}
      else throw Error('Unexpected action');
    }};
  }};
  const answer=await sessionUi(page,(step,v)=>{
    assert.ok(JSON.stringify(v).length<4096);notes.push(step);
  },{recordOnly});
  const doc=JSON.parse(JSON.stringify(answer));
  assert.equal(manager.download,nativeDownload);assert.equal(intercepted,0);
  if(fault==='brief'){assert.equal(notice,null);assert.equal(pickerChanged,null);}
  if(fault!=='cleanup')assert.equal(files.size,0);
  assert.doesNotMatch(JSON.stringify(doc),/private-|placeholder|blob:|sherloq-session\.json|https:|127\.0\.0\.1/);
  return {doc,uploads,notes,operations,releases};
}

test('a disabled control stops the action before any session transfer',async()=>{
  const {doc,uploads}=await trial('disabled',true);
  assert.equal(doc.reason,'field-unavailable');
  assert.equal(doc.step,'chosen');
  assert.deepEqual(uploads,[]);
});

test('a restored session may publish a delayed preview without a second import',async t=>{
  let clock=0;
  t.mock.method(Date,'now',()=>clock);
  t.mock.method(performance,'now',()=>clock);
  t.mock.method(globalThis,'setTimeout',fn=>{clock+=240000;queueMicrotask(fn);});
  const {doc,uploads,notes}=await trial('long',true);
  assert.ok(notes.includes('restored-waiting'));
  assert.equal(clock,3*240000);
  assert.equal(doc.status,'passed',doc.reason);
  assert.deepEqual(uploads,['empty','file','file']);
});

test('A later redraw cannot conceal a transient notification or carry it into the next input',async()=>{
  const {doc}=await trial('brief',true);
  const item=k=>doc.facts.find(v=>v.step===k).values;
  assert.equal(verifySessionUi(doc),true);
  assert.equal(item('refused').missingImage,false);
  assert.deepEqual(item('refused').notice,{updates:2,refusals:1});
  assert.deepEqual(item('restored').notice,{updates:0,refusals:0});
  item('refused').notice.refusals=0;
  assert.equal(verifySessionUi(doc),false);
});

for(const name of ['','cookie','opfs'])test('Saved, refused and restored on the same document '+(name||'memory'),async()=>{
  const {doc,uploads,operations,notes,releases}=await trial(name);
  assert.equal(doc.reason,null);
  assert.equal(verifySessionUi(doc),true);
  assert.equal(operations.filter(s=>s==='save-session').length,2);
  assert.equal(operations.filter(s=>s==='restore-session').length,3);
  assert.deepEqual(uploads,['empty','file','file']);
  assert.deepEqual(notes,doc.facts.map(f=>f.step));assert.equal(releases,2);
});
test('Exclude any wrong origin, workspace or source before touching the page',async()=>{
  for(const name of ['remote','document','storage','fixture']){
    const {doc,operations}=await trial(name);
    assert.equal(doc.status,'excluded');assert.equal(operations.length,0);
  }
});
test('Refuse an unsafe preparation, an unrelated session or the wrong input',async()=>{
  for(const name of ['foreign','wrong-picker','wrong-file','bytes','input']){
    const {doc,uploads}=await trial(name,true);
    assert.equal(doc.status,'failed');assert.deepEqual(uploads,[]);
    assert.ok(doc.last);assert.ok(doc.cleanup);
  }
});
test('Retain observations for the offline reader even if state drifts',async()=>{
  for(const name of ['cancel','corrupt','stale','replaced','identity','second','cleanup']){
    const {doc}=await trial(name,true);
    assert.equal(doc.status,'passed',name);
    assert.equal(verifySessionUi(doc),false,name);
  }
  assert.equal((await trial('corrupt')).doc.reason,'observations');
});
test('Receipt binds rejection, identity, control, result and selected bytes',async()=>{
  const {doc}=await trial('',true);
  for(const [step,key,value] of [['saved','attempts',1],['cancelled','report',999],
    ['refused','missingImage',false],['restore-picker','sha256','3'.repeat(64)],['restored','selected',null],
    ['restored','sameInput',false],['restored','bit',2],['resaved','whole',false],['finish','pending',1]]){
    const other=structuredClone(doc);
    other.facts.find(f=>f.step===step).values[key]=value;
    assert.equal(verifySessionUi(other),false,step);
  }
  assert.equal(verifySessionUi({...doc,facts:doc.facts.slice(1)}),false);
  assert.equal(verifySessionUi(null),false);
});

test('A complete inherited positive region requires its entire pixel domain and unedited parent',async()=>{
  const {doc}=await trial('',true);
  const first=doc.facts.find(f=>f.step==='saved').values;
  assert.equal(first.scope.regions,1);
  assert.equal(first.scope.pixels,1e6);
  assert.equal(first.whole,true);
  for(const name of ['crop','polygon','negative','missing','wrong-snapshot','ceiling','domain','override','pair']){
    const {doc}=await trial(name,true);
    assert.equal(doc.status,'passed',name);
    assert.equal(verifySessionUi(doc),false,name);
  }
  for(const [key,value] of [['pixels',999999],['geometry',false],['source','a'.repeat(64)],
    ['ceiling','0'.repeat(64)],['excluded',1],['text',1],['search',false],['manual',false]]){
    const changed=structuredClone(doc);
    changed.facts.find(f=>f.step==='resaved').values.scope[key]=value;
    assert.equal(verifySessionUi(changed),false,key);
  }
  delete first.scope;
  assert.equal(verifySessionUi(doc),false,'Legacy boolean does not supply the missing evidence');
});
