import test from 'node:test';
import assert from 'node:assert/strict';
import {makeInputs,hashFile} from '../browser/inputs.mjs';
import {filePanels,reviewFilePanels,verifyFilePanels} from './file-panels.mjs';

const origin='http://127.0.0.1:1234/lab/?sherloqSession=00000000-1234-abcd-1234-000000000000';
const visible=(props={})=>({hidden:false,disabled:false,getClientRects:()=>[1],...props});
function table(data,second=false){
  const rows=Object.entries(data).map(([k,v])=>({cells:[{textContent:k},typeof v==='object'?v:{textContent:String(v)}]}));
  return visible({querySelectorAll:s=>s===':scope > table'?(second?[{rows},{rows:[]}]:[{rows}]):[],querySelector:()=>null});
}

// A single, in-memory fixture, with detached report, panel, controls and tab
// doubles. No decoding, model, HTML interpretation or actual browser.
async function simulate(fault='',recordOnly=true){
  let file,bytes,hash,op,serial=0,mode='dump',perceptual=true,info=false,offset=0;
  let closed=0,disposed=0,unfold=0,active=0;
  const docs=new Map(),state={documents:docs,language:'fr',layout:'tabs',active:null},notes=[],actions=[];
  const coordinates=()=>table({latitude:fault==='gps'?0:12.5,longitude:34.25});
  const header=visible({getAttribute:k=>k==='sandbox'?(fault==='sandbox'?'allow-scripts':''):
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'"><div id=p1 class=tt>Orientation APP1 GPSLatitude GPSLongitude</div>',
    hasAttribute:()=>false});
  function panel(){
    const report={id:'private-report-'+serial,operation:op,status:'ok',provenance:{
      originalSha256:fault==='wrong'&&op==='metadata.exiftool'?'bad':hash,backend:'cpu',
      params:{mode,imageHashes:perceptual,offset,length:256}}};
    const thumb=op==='metadata.thumbnail';
    const body=op==='metadata.location'?table({coordinates:coordinates()}):
      op==='metadata.exiftool'&&mode==='dump'?table({coordinates:coordinates(),
        metadata:table({'Composite:GPSLatitude':12.5,'Composite:GPSLongitude':34.25})}):
      thumb?table({available:true,embedded:table({width:128,height:128})}):
      op==='metadata.c2pa'?table({manifest:fault==='manifest'?'present':'absent',signature:'unknown',
        integrity:'unknown',trust:'not_configured'}):table({});
    const digest=table({'SHA2-256':hash},perceptual);
    digest.querySelector=()=>({...table({'Taille (octets)':file.size,'Type déclaré':file.type}),open:info});
    body.querySelector=s=>s==='.file-digest-panel'?digest:s.startsWith('iframe')&&
      (op==='metadata.structure'||mode==='headers'&&op==='metadata.exiftool')?header:null;
    const tables=body.querySelectorAll;
    body.querySelectorAll=s=>s.startsWith('.hex-table')?
      Array.from({length:256},(_,i)=>({dataset:{offset:String(i+offset)},value:
        (bytes[i+offset]^(fault==='octet'&&offset&&i===25?1:0)).toString(16).padStart(2,'0')})):
      s.includes('.row > button')?[{disabled:offset===0&&fault!=='previous',textContent:'← Page précédente'},
        {disabled:false,textContent:'Page suivante →'}]:tables(s);
    const ids={provenance:{textContent:JSON.stringify(report)},'tool-results':body,
      'tool-param-imageHashes':visible({checked:perceptual}),'tool-param-offset':{value:String(offset)},
      'tool-param-mode':visible({value:JSON.stringify(mode),options:[1,2,3,4]}),'tool-layer':visible({options:[1,2,3]})};
    return {getElementById:id=>ids[id],querySelector:()=>visible({value:''}),
      querySelectorAll:()=>[visible({textContent:'Extraire la miniature originale'})]};
  }
  function entry(id){
    const value={id,element:visible(),loading:false,panel:{get shadowRoot(){return panel()}},
      tab:{querySelector:()=>({getAttribute:()=>String(state.active===id)})},
      controller:{input:()=>({file,source:{width:1000,height:1000},hash}),
        snapshot:()=>({busy:active-->0,progress:active===30?0.98:0.1,previewPending:false,hasReport:true})}};
    docs.set(id,value);state.active=id;
  }
  const doc={querySelector:s=>({ ...visible(),classList:{contains:()=>s.includes('"'+state.active+'"')},
    closest:()=>({open:true})}),querySelectorAll:()=>[1]};
  const ws={state,openImage:async source=>{
    file=source;hash=await hashFile(file);bytes=new Uint8Array(await file.arrayBuffer());entry('original');
  }};
  const scope={document:doc,self:globalThis,top:globalThis,location:{href:origin},
    getComputedStyle:()=>({visibility:'visible'}),labWorkspace:ws};
  const prior=Object.fromEntries(Object.keys(scope).map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
  const page={url:()=>origin,async evaluateHandle(fn,arg){
    const reader=await fn(arg,{makeInputs,hashFile:f=>fault==='fixture'?'wrong':hashFile(f)});
    return {evaluate:(fn,a)=>fn(reader,fault==='long'&&a?.interval?{...a,interval:0}:a),
      dispose:async()=>{disposed++}};
  },locator(s){
    return {count:async()=>1,evaluate:async()=>true,selectOption:async({value},options)=>{assert.equal(options.timeout,0);
      assert.match(s,/select#tool-param-mode$/);mode=JSON.parse(value);actions.push(s);
      if(fault!=='unchanged'||mode!=='dump')serial++;
      if(fault==='long'&&mode==='dump')active=450;
    },async click(options){if(options?.trial)return;
      actions.push(s);
      if(s.includes('details:not([open])'))unfold++;
      else if(s.startsWith('css:light=#tool-tree button')){
        op=s.match(/data-tool-id="([^"]+)"/)[1];serial++;entry(op);
      }else if(s.endsWith('details > summary')){
        if(fault==='missing')throw Error('private-error');
        info=true;
      }else if(s.endsWith('#tool-param-imageHashes')){perceptual=!perceptual;info=false;serial++}
      else if(s.endsWith('.row > button:last-child')){offset=256;serial++}
      else if(s.endsWith('.row > button:first-child')){offset=0;serial++}
      else if(s.endsWith('.tab-label'))state.active=state.active===op?'original':op;
      else if(s.endsWith('.tab-close')){
        assert.equal(state.active,op);
        assert.ok(active<=0);
        docs.delete(op);state.active='original';closed++;
      }else assert.fail(s);
    }};
  }};
  Object.assign(globalThis,scope);
  try{
    const result=await filePanels(page,async(step,values)=>{
      assert.ok(JSON.stringify(values).length<4096);
      notes.push(step);
    },{recordOnly});
    assert.equal(disposed,1);
    assert.ok(notes.length<=48);
    assert.doesNotMatch(JSON.stringify(result),/private|\.jpg|127\.0\.0\.1|APP1|12\.5|34\.25|https?:|[a-f0-9]{64}/);
    assert.ok(actions.every(s=>!/download|href|tool-exports|extract|save|reset/.test(s)));
    return {result,notes,closed,unfold};
  }finally{
    for(const [key,value] of Object.entries(prior))if(value)Object.defineProperty(globalThis,key,value);else delete globalThis[key];
  }
}

test('seven menu entries share one input, with changes and restoration',async()=>{
  const {result,notes,closed,unfold}=await simulate();
  assert.equal(result.status,'passed',result.step+' '+result.reason);
  assert.equal(verifyFilePanels(result),true);
  assert.equal(closed,7);assert.equal(unfold,7);assert.equal(notes.length,37);
  assert.deepEqual(notes,result.facts.map(x=>x.step));
});
test('receiver, not collector, checks contradictions in panel content',async()=>{
  for(const fault of ['gps','manifest','octet','previous','sandbox','wrong']){
    const {result,closed}=await simulate(fault);
    assert.equal(result.status,'passed',fault);assert.equal(closed,7);
    assert.equal(verifyFilePanels(result),false,fault);
  }
  assert.equal((await simulate('wrong',false)).result.reason,'observations');
});
test('an unavailable command is recorded without discarding independent panels',async()=>{
  const {result,notes,closed}=await simulate('missing');
  assert.equal(result.status,'failed');assert.equal(result.reason,'click');
  assert.ok(notes.includes('digest-info-interrupted'));assert.equal(notes.at(-1),'c2pa-close');
  assert.equal(closed,7);assert.equal(verifyFilePanels(result),false);
  assert.ok(reviewFilePanels(result).panels[0].issues.some(i=>i.step==='digest-info'&&i.kind==='interrupted'));
});
test('a late EXIF dump is observed without a cap, an unchanged report is recorded separately',async()=>{
  const {result,notes,closed}=await simulate('long');
  assert.equal(verifyFilePanels(result),true);assert.equal(closed,7);assert.equal(notes.length,37);
  const dump=doc=>doc.facts.find(e=>e.step==='exif-dump').values;
  const {samples}=dump(result);
  assert.equal(samples.busy,450);assert.equal(samples.max,0.98);assert.equal(samples.min,0.1);
  samples.busy=451;assert.equal(verifyFilePanels(result),false);
  const other=await simulate('unchanged');
  assert.equal(dump(other.result).stop,'unchanged');assert.equal(other.closed,7);
  assert.equal(verifyFilePanels(other.result),false);
});
test('no other origin or fixture',async()=>{
  assert.equal((await filePanels({url:()=> 'https://example.invalid/lab/'})).reason,'not-local');
  const {result,notes}=await simulate('fixture');
  assert.equal(result.reason,'fixture');assert.equal(notes.length,0);
});
test('stale reports, changed measures, extras and missing steps do not qualify',async()=>{
  const {result}=await simulate();
  const values=(doc,step)=>doc.facts.find(f=>f.step===step).values;
  for(const [step,field,value] of [
    ['digest-info','report',4],['hex-next','report',values(result,'hex-open').report],
    ['structure-return','report',1],['location-close','active',false],['thumbnail-menu','unique',false],
    ['thumbnail-open','source',false],['c2pa-close','extra',true]
  ]){
    const doc=structuredClone(result);
    values(doc,step)[field]=value;assert.equal(verifyFilePanels(doc),false,step+' '+field);
  }
  const doc=structuredClone(result);
  values(doc,'thumbnail-return').detail.layers=5;
  assert.equal(verifyFilePanels(doc),false);
  result.facts.splice(9,1);
  assert.equal(verifyFilePanels(result),false);assert.equal(verifyFilePanels(null),false);
});

test('receiver separates enabled Previous at the origin from the byte comparison',async()=>{
  const {result}=await simulate('previous');
  const report=reviewFilePanels(result);
  assert.equal(report.accepted,false);
  assert.deepEqual(report.issues,[]);
  assert.equal(report.panels.length,7);
  assert.deepEqual(report.panels.filter(p=>!p.accepted).map(p=>p.operation),['file.hex']);
  const hex=report.panels.find(p=>p.operation==='file.hex');
  assert.equal(hex.observed,hex.steps);
  assert.deepEqual(hex.issues,['hex-open','hex-back'].map(step=>({
    step,field:'values.detail.previous',kind:'different',expected:false,observed:true
  })));
});
test('one missing step does not shift every later panel, no arbitrary names or values leave the reader',async()=>{
  const {result}=await simulate();
  const edited=structuredClone(result);
  edited.facts.splice(edited.facts.findIndex(f=>f.step==='hex-next'),1);
  const partial=reviewFilePanels(edited);
  assert.equal(partial.accepted,false);
  assert.deepEqual(partial.panels.filter(p=>!p.accepted).map(p=>p.operation),['file.hex']);
  assert.equal(partial.panels[1].issues[0].kind,'missing');
  const field=result.facts.find(f=>f.step==='location-open').values;
  field['private-path']='private-name';field.detail.gps='private-observation';delete field.reported;
  const report=reviewFilePanels(result);
  assert.equal(report.accepted,false);
  assert.ok(report.panels[4].issues.some(i=>i.field==='values.reported'&&i.kind==='missing'));
  assert.doesNotMatch(JSON.stringify(report),/private/);
});
test('reader rejects out-of-order, duplicate and extra steps without adopting untrusted labels',async()=>{
  const {result}=await simulate();
  assert.ok(reviewFilePanels(result).accepted);
  [result.facts[1],result.facts[2]]=[result.facts[2],result.facts[1]];
  assert.equal(verifyFilePanels(result),false);
  assert.ok(reviewFilePanels(result).panels[0].issues.some(i=>i.kind==='order'));
  result.facts[3]=result.facts[2];
  assert.ok(reviewFilePanels(result).panels[0].issues.some(i=>i.kind==='duplicate'));
  result.facts.push({step:'private-step',values:{private:'private-value'}});
  const report=reviewFilePanels(result);
  assert.ok(report.issues.some(i=>i.kind==='unplanned'));
  assert.doesNotMatch(JSON.stringify(report),/private/);
});
