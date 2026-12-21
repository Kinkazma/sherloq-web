import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {crc32} from 'node:zlib';
import {exportsUi,verifyExportsUi} from './exports-ui.mjs';

const gradient='detail.gradient',planes='noise.planes',stem='SHERLOQ-detail.gradient-krawetz';
const main=stem+'.png',second='SHERLOQ-noise.planes.png';
const hashFile=async file=>createHash('sha256').update(new Uint8Array(await file.arrayBuffer())).digest('hex');
const png=new Blob(['first stand-in'],{type:'image/png'}),bits=new Blob(['second stand-in'],{type:'image/png'});

// Only file signatures and synthetic non-image data. No encoder or decoder.
function header(){
  const b=Buffer.alloc(26);
  b.write('RIFF');b.writeUInt32LE(18,4);b.write('WEBPVP8L',8);b.writeUInt32LE(6,16);
  b[20]=47;b.writeUInt32LE((999<<14)+999,21);
  return new Blob([b],{type:'image/webp'});
}
async function archive(fault){
  const payload=[],index=[];
  let offset=0;
  for(const [name,file] of [[main,png],[fault==='duplicate'?main:fault==='path'?'../'+second:second,fault==='wrong'?png:bits]]){
    const data=Buffer.from(await file.arrayBuffer()),n=Buffer.from(name),size=data.length;
    const central=Buffer.alloc(46),local=Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50);central.writeUInt32LE(0x02014b50);
    const crc=fault==='crc'?0:crc32(data);
    for(const [b,pos] of [[local,14],[central,16]]){
      b.writeUInt32LE(crc,pos);b.writeUInt32LE(size,pos+4);b.writeUInt32LE(size,pos+8);b.writeUInt16LE(n.length,pos+12);
    }
    central.writeUInt32LE(offset,42);
    index.push(central,n);payload.push(local,n,data);offset+=local.length+n.length+size;
  }
  const end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50);end.writeUInt16LE(2,8);end.writeUInt16LE(2,10);
  end.writeUInt32LE(Buffer.concat(index).length,12);end.writeUInt32LE(offset,16);
  return new Blob([...payload,...index,end],{type:'application/zip'});
}

async function simulate(fault='',recordOnly=true){
  const events=[],ids={},docs=new Map(),ws={state:{language:'fr',active:null,documents:docs}};
  const originalURL=URL.createObjectURL,sourceHash='50ea38908aff0250deb629e199313acde750382bb67d6269429ed592b3008d6f';
  const address='http://127.0.0.1:1234/lab/';
  const menu={open:false},format={value:'webp'},dialog={open:false,querySelector:s=>
    s.includes('format')?format:s.includes('resize')?{checked:false}:{disabled:false}};
  ids['image-export-dialog']=dialog;ids['file-menu']=menu;
  for(const k of ['export-image','export-report','quick-export-image','export-all-tabs'])ids[k]={disabled:false};
  const shelfNode={querySelectorAll:()=>records,querySelector:()=>({textContent:records[0]?.filename})};
  const records=[],guard={};
  const document={getElementById:key=>ids[key],querySelector:()=>shelfNode,querySelectorAll:()=>[shelfNode],
    addEventListener:(key,fn)=>guard[key]=fn,removeEventListener:key=>delete guard[key]};
  let releases=0,unsafe=0,disposed=false,sends=0,archiveMode=false;
  let deferred,archivePolls=0,busy=fault==='long'?2:0;
  async function download(value,name,opts){
    if(opts.autoDispatch!==false)unsafe++;
    const blob=value?.blob??value,url=URL.createObjectURL(blob);
    const lease={id:++sends,url,ownsTemporaryFile:true,state:'ready',size:blob.size,filename:name,
      mime:blob.type,attempts:0,release:async()=>{
        releases++;records.splice(records.indexOf(lease),1);URL.revokeObjectURL(url);
      }};
    records.push(lease);return lease;
  }
  const manager={download,get retainedFiles(){return records.length},pendingCleanupCount:0,snapshot:()=>records};
  const doubles={
    getDocumentDownloadShelf:()=>({element:shelfNode,manager}),
    makeInputs:async()=>({files:[{}],hashes:[sourceHash]}),hashFile,
    inspectPng:async file=>({width:1000,height:1000,bitDepth:8,sampleSha256:await hashFile(file)})
  };
  const globals={self:document,top:document,document,labWorkspace:ws,location:{href:address}};
  const report=op=>({operation:op,id:'private-'+op,status:'ok',
    provenance:{params:{method:'krawetz'},originalSha256:sourceHash}});
  function open(op){
    const panel={shadowRoot:{getElementById:()=>({textContent:JSON.stringify(report(op))})}};
    docs.set(op,{panel,controller:{snapshot:()=>fault==='manual'?
      {status:'Cliquez sur Calculer',hasReport:false,hasResult:false,previewPending:true}:
      {busy:busy-- > 0,hasReport:true,hasResult:true},
      input:()=>({hash:sourceHash,source:{width:1000,height:1000}})}});ws.state.active=op;
  }
  ws.openImage=async(_,opts)=>{docs.set('original',{});open(opts.requestedTool)};
  ws.openTool=async op=>open(op);
  async function click(s){
    if(s==='#file-menu > summary'){menu.open=true;return}
    menu.open=false;
    if(s==='#quick-export-image'){
      if(fault==='click')throw Error('private data');
      await manager.download({blob:header()},stem+'.webp');return;
    }
    if(s==='#export-image'||s==='#export-all-tabs'){
      archiveMode=s==='#export-all-tabs';dialog.open=true;return;
    }
    if(s==='#export-report'){
      const log={schema:'sherloq.session/1',eventCount:1,events:[{index:fault==='skip'?2:1,details:'private data'}]};
      const payload={...report(gradient),sessionLog:log};
      if(fault==='stale')payload.id='older';
      await manager.download(new Blob([JSON.stringify(payload)],{type:'application/json'}),stem+'-report.json');return;
    }
    if(s.includes('[data-action="cancel"]')){dialog.open=false;return}
    if(s.includes('[data-action="export"]')){
      assert.ok(dialog.open);dialog.open=false;
      if(archiveMode&&fault==='long'){
        ids['export-all-tabs'].disabled=true;
        deferred=async()=>manager.download({blob:await archive(fault)},'SHERLOQ-onglets.zip',{autoDispatch:false});
      }
      else if(archiveMode)await manager.download({blob:await archive(fault)},'SHERLOQ-onglets.zip',{autoDispatch:false});
      else if(ws.state.active===gradient)await manager.download({blob:png},fault==='name'?'unsafe.png':main);
      else await manager.download({blob:bits},second);
      return;
    }
    if(s.includes('Retirer la préparation')){
      if(fault==='remove')throw Error('private failure');
      await records[0].release();return;
    }
    throw Error('unplanned click');
  }
  const page={url:()=>fault==='remote'?'https://example.invalid':address,
    async evaluateHandle(fn,args){
      const ctx=await fn(args,doubles);
      return {async evaluate(cb,arg){
        if(deferred&&++archivePolls===3){
          await deferred();deferred=null;ids['export-all-tabs'].disabled=false;
        }
        return structuredClone(await cb(ctx,arg));
      },async dispose(){disposed=true}};
    },
    locator:s=>{
      assert.ok(s.startsWith('css:light='));
      return {click:options=>options.trial?undefined:click(s.slice(10)),selectOption:async key=>{assert.ok(dialog.open);format.value=key}};
    }
  };
  const restore=new Map(Object.keys(globals).map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
  try{
    for(const [k,value] of Object.entries(globals))Object.defineProperty(globalThis,k,{configurable:true,value});
    const result=await exportsUi(page,async(k,v)=>{
      assert.ok(JSON.stringify(v).length<4096);events.push(k);
    },{recordOnly});
    assert.equal(unsafe,0);assert.equal(records.length,0);assert.equal(releases,sends);
    assert.equal(URL.createObjectURL,originalURL);
    if(fault!=='remote')assert.equal(disposed,true);
    if(result.step==='finish'){assert.equal(manager.download,download);assert.equal(guard.click,undefined)}
    assert.doesNotMatch(JSON.stringify(result),/private|\.png|unsafe|sherloqSession|https?:|blob:/);
    return {result:JSON.parse(JSON.stringify(result)),events,sends};
  }finally{
    for(const lease of [...records])await lease.release();
    for(const [key,d] of restore)if(d)Object.defineProperty(globalThis,key,d);else delete globalThis[key];
  }
}

test('ongoing panel work and ZIP assembly are independent of selector and total time',async t=>{
  let clock=0;
  t.mock.method(Date,'now',()=>clock);
  t.mock.method(performance,'now',()=>clock);
  t.mock.method(globalThis,'setTimeout',fn=>{clock+=3600000;queueMicrotask(fn);});
  const {result,events,sends}=await simulate('long');
  assert.equal(result.status,'passed',result.reason);
  assert.equal(sends,5);
  assert.ok(events.includes('gradient-waiting')&&events.includes('tabs-waiting'));
  assert.equal(clock,4*3600000);
});

test('a panel requesting manual input cannot silently produce an export',async()=>{
  const {result,sends}=await simulate('manual');
  assert.equal(result.reason,'manual');
  assert.equal(sends,0);
});

test('real observer on doubles, five guarded preparations and only five removals',async()=>{
  const {result,events,sends}=await simulate();
  assert.equal(result.status,'passed',result.step);assert.equal(verifyExportsUi(result),true);
  assert.equal(sends,5);assert.equal(events.length,26);assert.deepEqual(events,result.facts.map(v=>v.step));
});

test('recording continues through wrong names, stale reports, incomplete logs and bad ZIPs',async()=>{
  for(const fault of ['name','stale','skip','wrong','path','crc','duplicate']){
    const {result}=await simulate(fault);
    assert.equal(result.status,'passed',fault+' '+result.step);assert.equal(result.step,'finish');
    assert.equal(verifyExportsUi(result),false,fault);
  }
  const {result}=await simulate('wrong',false);
  assert.equal(result.reason,'observations');
});

test('an interrupted action or removal still releases the controlled lease',async()=>{
  for(const fault of ['click','remove']){
    const {result,sends}=await simulate(fault);
    assert.equal(sends,fault==='remove'?1:0);assert.equal(result.reason,'click');
    assert.ok(result.facts.length>=3);assert.equal(verifyExportsUi(result),false);
  }
  const {result,sends}=await simulate('remote');assert.equal(sends,0);assert.equal(result.status,'excluded');
});

test('the receiver rejects evidence missing one observation, an unexpected field or a changed hash',async()=>{
  const {result}=await simulate();
  for(const [step,key,value] of [
    ['quick','lossless',false],['quick','dispatches',1],['quick','bytes',17*1024**2],['gradient','source',false],
    ['image','expectedName',false],['image','listed',false],['image','read',false],['report','events',0],
    ['report','linked',false],['report','contiguous',false],['tabs','entries',3],['tabs','bitsSha256','a'.repeat(64)],
    ['tabs','automatic',true],['finish','planes',false],['finish','cleanup',1],['finish','free',0]
  ]){
    const x=structuredClone(result);x.facts.find(v=>v.step===step).values[key]=value;
    assert.equal(verifyExportsUi(x),false,step+' '+key);
  }
  result.facts.splice(14,1);assert.equal(verifyExportsUi(result),false);assert.equal(verifyExportsUi(null),false);
});
