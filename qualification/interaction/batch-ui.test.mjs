import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {crc32,deflateRawSync} from 'node:zlib';
import {batchUi,verifyBatchUi} from './batch-ui.mjs';
import {batchExport,verifyBatchExport} from './batch-export.mjs';
import {readBatchZip} from '../browser/archives.mjs';
import {verify} from './dispatch.mjs';

// Tiny ZIP32, one PNG header and compressed text. No encoded photo or file I/O.
function fixtureZip(fault){
  const digest=v=>createHash('sha256').update(v).digest('hex');
  const title='private-picture.png';
  const png=Buffer.from('89504e470d0a1a0a0000000d494844520000010000000100','hex');
  const run={operation:'inspection.sherloq7c',status:'done',files:[title,'private-data.json']};
  const manifest={schema:'sherloq.batch/1',archiveLayout:'flat/1',imageExportSettings:{format:'png'},
    studies:[{id:'secret'}],images:[{width:1000,height:1000,runs:[run],occurrences:[{studyId:'secret'}],
      sourceSha256:'50ea38908aff0250deb629e199313acde750382bb67d6269429ed592b3008d6f'}],
    archiveRasterConversions:[{role:'result',files:{visual:title},encodedSha256:digest(png),
      originalSha256:digest(fault==='identity'?'other':'method stand-in')}]};
  const members=[[title,png],['private-data.json','{}'],['rapport-SHERLOQ.pdf','%PDF-'],
    ['sherloq-batch.json',JSON.stringify(manifest)]];
  const payload=[],index=[];
  let offset=0;
  for(const [path,value] of members){
    const raw=Buffer.from(value),name=Buffer.from(path),compressed=path!==title;
    const bytes=compressed?deflateRawSync(raw):raw;
    const local=Buffer.alloc(30),central=Buffer.alloc(46);
    local.writeUInt32LE(0x04034b50);central.writeUInt32LE(0x02014b50);
    local.writeUInt16LE(compressed?8:0,8);
    local.writeUInt32LE(fault==='crc'&&!offset?0:crc32(raw),14);
    local.writeUInt32LE(bytes.length,18);
    local.writeUInt32LE(fault==='limit'&&compressed?16*1024**2:raw.length,22);
    local.writeUInt16LE(name.length,26);
    local.copy(central,6,4);central.writeUInt32LE(offset,42);
    payload.push(local,name,bytes);index.push(central,name);
    offset+=local.length+name.length+bytes.length;
  }
  const end=Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);end.writeUInt16LE(members.length,8);end.writeUInt16LE(members.length,10);
  end.writeUInt32LE(Buffer.concat(index).length,12);end.writeUInt32LE(offset,16);
  return new Blob([...payload,...index,end],{type:'application/zip'});
}

function shelfDouble(fault){
  const metrics={dispatches:0,prepared:0,released:0};
  let item;
  const manager={get retainedFiles(){return Number(!!item)},pendingCleanupCount:0,
    snapshot:()=>item?[item]:[],
    async download({blob},filename,options){
      if(options.autoDispatch!==false)metrics.dispatches++;
      const url=URL.createObjectURL(blob);
      item={id:++metrics.prepared,state:'ready',ownsTemporaryFile:true,url,filename,
        mime:blob.type,size:blob.size,attempts:metrics.dispatches,async release(){
          metrics.released++;URL.revokeObjectURL(url);
          if(fault==='release')throw Error('private-error');
          item=null;
        }};
      return item;
    }};
  return {metrics,doubles:{readBatchZip,getDocumentDownloadShelf:()=>({element:{isConnected:true},manager})},
    click:()=>manager.download({blob:fixtureZip(fault)},'SHERLOQ-lot-2026-12-21.zip',{})};
}

// Minimal disposable DOM. Synchronous progress transitions exercise the mutation
// records even if a driver never polls while the status is "running".
async function replay(fault='',recordOnly=true,withZip=false){
  const events=[],clicks=[],state={language:'fr',active:null,documents:new Map()};
  const visible=(props={},on=true)=>({disabled:false,getClientRects:()=>on?[1]:[],...props});
  const by={'welcome-open':visible(),'batch-open':visible()};
  let panel=0,defaults=2,chosen=false,checked=false,imported=false,computed=false,expanded=false;
  let reader,side='512',disposed=false,disconnects=0,batches=0,inputs=0;
  const bar={value:0,hasAttribute:()=>true},stop=visible({hidden:true});
  let polls=0;
  if(fault==='long')Object.defineProperty(stop,'hidden',{get:()=>polls--<=0});
  const label={textContent:'',getAttribute:()=> 'polite'},input={accept:'.pdf,.zip,image/*',hidden:true,files:[]};
  const image={dataset:{imageId:'private-id'}},card={dataset:{resultImage:'private-id'}};
  const study={dataset:{studyId:'private-study'},querySelector:s=>s==='p'?{textContent:'C0 · tri 0 · 1/1'}:
    {dataset:{batchWord:'noSignal'}}};
  const row=()=>visible({querySelector:s=>s==='span'?{textContent:fault==='standalone'?
    'Égalisation SHERLOQ · Terminé':'SHERLOQ · image entière · Terminé'}:
    s==='.batch-evidence-support'?{textContent:'sans vote automatique'}:visible({},expanded)},expanded);
  const target='input[data-batch-tool="inspection.sherloq7c"]';
  const zip=shelfDouble(fault);
  const dialog={open:true,querySelector(selector){
    const controls={
      '.batch-footer progress':bar,'.batch-status':label,'.batch-actions button[data-batch-word="stop"]':stop,
      '.batch-export-settings select':{value:'png'},
      '.batch-panel:not([hidden])':visible({dataset:{batchStep:String(panel)}}),
      '.batch-nav button[aria-current="step"]':{dataset:{batchWord:['documents','images','analyses','results'][panel]}},
      '.batch-drop .batch-primary':visible(),':scope > input[type="file"]':input,
      '.batch-scope-state':{dataset:{preparationStatus:fault==='scope'?'missing':'needs-review'}},
      '.batch-image-card > small':{textContent:'1000 × 1000 · 1 occurrence'},
      '.batch-actions button[data-batch-word="start"]':visible(),
      '.batch-actions button[data-batch-word="resume"]':visible({hidden:true}),
      '.batch-individual-outputs':{open:expanded},'.batch-image-card':image,
      '.batch-image-result':card,'.batch-study-result':study,'.batch-individual-outputs .batch-run-result':row(),
      [target]:{disabled:false,checked:chosen,closest:()=>({querySelector:s=>({value:s.includes('maxSide')?side:'fast'})})}
    };
    return controls[selector]??null;
  },querySelectorAll(selector){
    const counts={
      '.batch-document':+imported,'.batch-image-card':+imported,'input[data-batch-tool]:checked':defaults+Number(chosen),
      '.batch-image-card > label > input[type="checkbox"]:checked':+checked,
      '.batch-image-card > label > input[type="checkbox"]:enabled':+imported,
      '.batch-image-card.excluded':Number(!checked),'.batch-run-result':+computed,
      '.batch-image-result':+computed,'.batch-study-result':+computed
    };
    return {length:counts[selector]??0};
  }};
  let observer;
  class Observer{
    constructor(fn){observer=this;this.fn=fn}
    observe(){}
    takeRecords(){return []}
    disconnect(){disconnects++}
  }
  function simulate(task){
    const messages=task?['Traitement en cours · Outil 1/1 · 1/1 · private-name','Traitement terminé']:
      ['Préparation des zones à analyser · 1/1 · private-name','Détection des textes · 1/1 · private-name','1 images · 1 documents'];
    label.textContent=messages.at(-1);
    bar.value=1;
    const attr=(target,attributeName,oldValue)=>({type:'attributes',target,attributeName,oldValue});
    observer.fn([attr(stop,'hidden',''),attr(bar,'value','0'),
      ...messages.map(textContent=>({type:'childList',addedNodes:[{textContent}]})),
      attr(bar,'value',null),attr(stop,'hidden',null)]);
    if(fault==='long')polls=2;
  }
  const picker={
    element:()=>({evaluate:fn=>fn(fault==='picker'?{...input}:input)}),
    isMultiple:()=>true,
    async setFiles(payload){
      inputs++;assert.ok(payload.buffer.length<65536);
      input.files=[new Blob([fault==='input'?'private-name':payload.buffer],{type:payload.mimeType})];
      imported=true;panel=1;simulate(false);
    }
  };
  const page={url:()=> 'http://127.0.0.1:1234/lab/?sherloqSession=00000000-1234-1234-1234-111111111111',
    async evaluateHandle(fn,arg){
      const handle=await fn(arg,zip.doubles);
      if(!reader)reader=handle;
      return {evaluate:(fn,value)=>fn(handle,value),dispose:async()=>{disposed=true}};
    },
    waitForEvent:async event=>{assert.equal(event,'filechooser');return picker},
    locator(selector){
      assert.ok(selector.startsWith('css:light='));
      const s=selector.slice(10).replace(/^#batch-dialog(?:\[open\])? /,'');
      return {first(){return this},count:async()=>s.includes(':has('+target+')')?1:0,
        inputValue:async()=>'png',
        async selectOption(value){assert.ok(s.includes('maxSide'));side=value},
        async click(options){
          if(options.trial)return;
          clicks.push(s);
          if(s==='#batch-open'){
            by['batch-dialog']=dialog;dialog.open=true;expanded=false;
            label.textContent='Prêt à préparer un lot.';
            if(fault==='changed'&&computed)card.dataset.resultImage='other';
          }else if(s.includes('"analyses"'))panel=2;
          else if(s.includes('"documents"'))panel=0;
          else if(s==='input[data-batch-tool]:checked')defaults--;
          else if(s===target)chosen=true;
          else if(s.includes('"none"'))checked=false;
          else if(s.includes('"all"'))checked=true;
          else if(s.includes('"selection"')){
            panel=2;label.textContent='Sélection confirmée.';
            if(fault==='preset')defaults++;
          }else if(s.includes('"start"')){
            batches++;panel=3;computed=true;simulate(true);
          }else if(s==='.batch-individual-outputs > summary')expanded=true;
          else if(s.includes('"view"')){
            dialog.open=false;
            const file=new Blob(['method stand-in'],{type:'image/png'});
            const hash=createHash('sha256').update('method stand-in').digest('hex');
            const source={width:fault==='size'?512:256,height:256};
            const src={id:'original',loading:false,panel:{inert:false},element:visible(),
              tab:{querySelector:()=>({getAttribute:()=> 'true'})},controller:{input:()=>({file,hash,source})}};
            state.active=src.id;state.documents.set(src.id,src);
          }else if(s.includes('.batch-export-actions')){
            assert.ok(s.includes('"zip"'));assert.ok(computed&&dialog.open);
            await zip.click();
          }else if(s.includes('.batch-close')){
            dialog.open=false;
            if(fault==='replaced')state.documents.set('original',{...state.documents.get('original')});
          }else assert.ok(s.includes('summary')||s.includes('.batch-drop'));
        }};
    }
  };
  const globals={self:globalThis,top:globalThis,location:{href:page.url()},labWorkspace:{state},
    getComputedStyle:()=>({visibility:'visible'}),MutationObserver:Observer,
    document:{getElementById:id=>by[id],querySelector:s=>s==='#batch-dialog[open]'?dialog:
      s.includes('#batch-dialog[open]')?input:null,addEventListener(){},removeEventListener(){}}};
  const prior=Object.fromEntries(Object.keys(globals).map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
  Object.assign(globalThis,globals);
  try{
    const doc=await (withZip?batchExport:batchUi)(page,async(step,values)=>{
      assert.ok(JSON.stringify(values).length<4096);
      events.push(step);
    },{recordOnly});
    assert.ok(disposed);assert.ok(events.length<=26);
    assert.doesNotMatch(JSON.stringify(doc),/private|\.jpg|127\.0\.0\.1/);
    if(withZip){
      assert.equal(clicks.filter(s=>s.includes('.batch-export-actions')).length,1);
      assert.deepEqual(zip.metrics,{dispatches:0,prepared:1,released:1});
    }else assert.doesNotMatch(clicks.join(' '),/clear|resume|export|download|stop/);
    return {doc,events,clicks,batches,inputs,disconnects};
  }finally{
    for(const [k,v] of Object.entries(prior))if(v)Object.defineProperty(globalThis,k,v);else delete globalThis[k];
  }
}

test('preparation and analysis can cross the former limits without replaying either action',async t=>{
  let time=0;
  t.mock.method(Date,'now',()=>time);
  t.mock.method(performance,'now',()=>time);
  t.mock.method(globalThis,'setTimeout',fn=>{time+=7200000;queueMicrotask(fn);});
  const {doc,events,batches,inputs}=await replay('long');
  assert.equal(doc.status,'passed',doc.reason);
  assert.equal(batches,1);assert.equal(inputs,1);
  assert.ok(events.includes('prepared-waiting')&&events.includes('results-waiting'));
  assert.equal(doc.facts.find(e=>e.step==='results').values.elapsedMs,14400000);
  assert.equal(verifyBatchUi(doc),true);
});

test('one chooser, one quick calculation and a second visit without another run',async()=>{
  const {doc,events,batches,inputs,disconnects}=await replay();
  assert.equal(doc.status,'passed',doc.step+' '+doc.reason);
  assert.equal(verifyBatchUi(doc),true);
  assert.deepEqual(events,doc.facts.map(f=>f.step));assert.equal(events.length,16);
  assert.equal(batches,1);assert.equal(inputs,1);assert.equal(disconnects,2);
});
test('ZIP is opt-in and follows the original result without a second run or dispatch',async()=>{
  const {doc,batches,inputs,events}=await replay('',true,true);
  assert.equal(doc.status,'passed',doc.step+' '+doc.reason);
  assert.equal(batches,1);assert.equal(inputs,1);assert.equal(events.length,17);
  assert.deepEqual(events.slice(-3),['reopened','archive','returned']);
  assert.equal(verifyBatchUi(doc),false);
  assert.equal(verifyBatchExport(doc),true);
  assert.equal(verify('batch-export',{...doc,status:'finished'}),true);
  for(const delta of [{dispatches:1},{crc:3},{height:1},{calls:2},{bytes:2**25},{released:false},{extra:'private'}]){
    const changed=structuredClone(doc);
    Object.assign(changed.facts.at(-2).values,delta);
    assert.equal(verifyBatchExport(changed),false);
  }
});
test('archive problems survive in the receipt and are evaluated only by the receiver',async()=>{
  for(const fault of ['crc','limit','identity','release']){
    const {doc}=await replay(fault,true,true);
    const v=doc.facts.at(-2).values;
    assert.equal(doc.status,'passed',fault);
    assert.equal(verifyBatchExport(doc),false);
    assert.equal(v.released,fault!=='release');
    if(fault==='crc')assert.equal(v.issue,'ZIP_CRC');
    if(fault==='limit'){assert.equal(v.crc,1);assert.equal(v.stage,'member')}
    if(fault==='identity')assert.equal(v.opened,false);
  }
});
test('refuse unknown picker, altered file and restored extra recipe before launch',async()=>{
  for(const [fault,reason] of [['picker','picker-target'],['input','source'],['preset','selection']]){
    const {doc,batches,inputs}=await replay(fault);
    assert.equal(doc.reason,reason);assert.equal(batches,0);assert.equal(inputs,fault==='picker'?0:1);
    assert.ok(doc.facts.length>=7);assert.equal(verifyBatchUi(doc),false);
  }
  const remote=await batchUi({url:()=> 'https://example.invalid/lab/'});
  assert.equal(remote.reason,'not-local');assert.equal(verifyBatchUi(remote),false);
});
test('receiver checks processing, identity on revisit, output and preparation separately',async()=>{
  for(const fault of ['scope','size','changed','replaced','standalone']){
    const {doc}=await replay(fault);
    assert.equal(doc.status,'passed');assert.equal(doc.step,'returned');
    assert.equal(verifyBatchUi(doc),false,fault);
  }
  assert.equal((await replay('changed',false)).doc.reason,'observations');
});
test('no verdict through a missing or contradictory observation',async()=>{
  const {doc}=await replay();
  for(const [step,key,value] of [
    ['prepared','progress',0],['prepared','scopeReady',true],['all','excluded',1],
    ['confirmed','side',512],['results','busySeen',false],['results','oneTool',false],
    ['results','completed',false],['results','errors',1],['individual','visible',false],
    ['results','title',false],['individual','title',false],['reopened','title',false],
    ['individual','whole',false],['returned','consistent',false],['returned','size',555],
    ['reopened','readyMessage',false],['output','url','unexpected']
  ]){
    const changed=structuredClone(doc);
    changed.facts.find(f=>f.step===step).values[key]=value;
    assert.equal(verifyBatchUi(changed),false,step+' '+key);
  }
  doc.facts.splice(5,1);
  assert.equal(verifyBatchUi(doc),false);assert.equal(verifyBatchUi(null),false);
});
