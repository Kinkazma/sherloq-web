// Automatic dispatch stays disabled. A separate, opt-in exercise dispatches
// exactly one temporary shelf item through the product's download manager.
import {interactionWait,startOperation} from './open-ui.mjs';
const schema='sherloq.exports-ui/1',scenario='exports-ui';
const digest='50ea38908aff0250deb629e199313acde750382bb67d6269429ed592b3008d6f';
const dialog='#image-export-dialog ',confirm=dialog+'[data-action="export"]',menu='#file-menu > summary';
const png=dialog+'[data-export="format"]';
const remove='.download-shelf-row button[aria-label^="Retirer la préparation"]';
const steps=[
  ['start','start'],
  ['gradient','panel'],
  ['quick-menu','menu',menu],['quick','file','#quick-export-image'],['quick-release','clear',remove],
  ['cancel-menu','menu',menu],['cancel-dialog','dialog','#export-image'],
  ['cancel','clear',dialog+'[data-action="cancel"]'],
  ['image-menu','menu',menu],['image-dialog','dialog','#export-image'],
  ['image-png','dialog',png],['image','file',confirm],['image-release','clear',remove],
  ['report-menu','menu',menu],['report','file','#export-report'],['report-release','clear',remove],
  ['planes','panel'],
  ['bits-menu','menu',menu],['bits-dialog','dialog','#export-image'],
  ['bits','file',confirm],['bits-release','clear',remove],
  ['tabs-menu','menu',menu],['tabs-dialog','dialog','#export-all-tabs'],
  ['tabs','file',confirm],['tabs-release','clear',remove],['finish','finish']
];

// Serialized by Playwright. No input, image, report content, URL, filename,
// session identifier or runtime message is returned to the collecting driver.
async function install({digest,downloadKey},doubles){
  const local=()=>self===top&&/^http:\/\/127\.0\.0\.1:\d+\/lab\/(?:\?sherloqSession=[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})?$/.test(location.href);
  const ws=globalThis.labWorkspace,docs=ws?.state.documents;
  const excluded=reason=>({reason});
  if(!local()||ws?.state.language!=='fr'||docs?.size!==0)return excluded('precondition');
  const root='/wp-content/plugins/sherloq-browser/assets/';
  const {makeInputs,hashFile}=doubles??await import('/lab/browser/inputs.mjs');
  const {inspectPng}=doubles??await import('/lab/science/scientific.mjs');
  const {getDocumentDownloadShelf}=doubles??await import(root+'download-shelf.js?v=0.33.3-51cef0bd');
  const existing=document.querySelector('.download-shelf');
  const shelf=getDocumentDownloadShelf(document),manager=shelf.manager;
  if(!existing||shelf.element!==existing||manager.retainedFiles!==0||manager.pendingCleanupCount||
    document.querySelectorAll('.download-shelf').length!==1)return excluded('shelf');
  const input=await makeInputs({fixture:'jpeg-edit',sizeMP:1,portableControl:true});
  if(input.files.length!==1||input.hashes[0]!==digest)return excluded('fixture');
  const gradient='detail.gradient',planes='noise.planes',stem='SHERLOQ-detail.gradient-krawetz';
  const names={quick:stem+'.webp',image:stem+'.png',report:stem+'-report.json',
    bits:'SHERLOQ-noise.planes.png',tabs:'SHERLOQ-onglets.zip'};
  const types={quick:'image/webp',image:'image/png',report:'application/json',
    bits:'image/png',tabs:'application/zip'};
  const id=k=>document.getElementById(k),dialog=id('image-export-dialog');
  const enable=k=>id(k)?.disabled===false;
  const count=v=>Number.isSafeInteger(v)&&v>=0&&v<=1000000?v:-1;
  const screen=operation=>{
    const tab=docs.get(operation),text=tab?.panel.shadowRoot?.getElementById('provenance')?.textContent;
    if(!text||text.length>2**20)return null;
    try{return JSON.parse(text)}catch{return null}
  };
  const expected={},alive=new Set();
  const stable=op=>!!expected[op]&&expected[op]===screen(op)?.id&&docs.get(op)?.controller?.input().hash===digest;
  const maxBytes=16*1024**2;
  const check=value=>{if(!value)throw Error()};
  const u32=(view,offset)=>view.getUint32(offset,true),u16=(view,offset)=>view.getUint16(offset,true);
  async function webp(file){
    const v=new DataView(await file.arrayBuffer());
    check(v.getUint32(0)===0x52494646&&u32(v,4)+8===file.size&&v.getUint32(8)===0x57454250);
    let at=12,frame=null,n=0;
    while(at<file.size){
      const size=u32(v,at+4),start=at+8;
      check(++n<=64&&start+size<=file.size);
      if(v.getUint32(at)===0x5650384c){
        check(!frame&&size>5&&v.getUint8(start)===47);
        const bits=u32(v,start+1);
        check((bits>>>29)===0);
        frame={width:(bits&16383)+1,height:((bits>>>14)&16383)+1,lossless:true};
      }
      at=start+size+(size&1);
    }
    check(frame&&at===file.size);return frame;
  }
  async function readReport(file){
    const report=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer()));
    const log=report.sessionLog,events=log?.events;
    return {linked:!!expected[gradient]&&report.id===expected[gradient],source:report.provenance?.originalSha256===digest,
      operation:report.operation===gradient,method:report.provenance?.params?.method==='krawetz',
      successful:report.status==='ok'&&!report.error,events:count(log?.eventCount),
      contiguous:log?.schema==='sherloq.session/1'&&Array.isArray(events)&&events.length===log.eventCount&&
        events.every((e,i)=>e.index===i+1)};
  }
  // The tabs exporter stores its two PNGs uncompressed. Accept only the bounded
  // ZIP32 subset with matching local/central headers, contiguous payloads and CRCs.
  async function zip(file){
    const bytes=new Uint8Array(await file.arrayBuffer()),v=new DataView(bytes.buffer);
    const end=bytes.length-22;
    check(u32(v,end)===0x06054b50&&u32(v,end+4)===0&&u16(v,end+8)===2&&u16(v,end+10)===2&&u16(v,end+20)===0);
    const dir=u32(v,end+16);check(dir+u32(v,end+12)===end);
    const table=Uint32Array.from({length:256},(_,x)=>{
      for(let j=0;j<8;j++)x=x&1?0xedb88320^(x>>>1):x>>>1;return x>>>0;
    });
    let cursor=dir,local=0;
    const seen=new Set(),out={entries:2};
    for(let i=0;i<2;i++){
      const n=u16(v,cursor+28),size=u32(v,cursor+24),flags=u16(v,cursor+8);
      check(n>0&&n<=128&&u32(v,cursor)===0x02014b50&&u32(v,cursor+42)===local&&
        [0,0x800].includes(flags)&&u16(v,cursor+10)===0&&size>0&&size===u32(v,cursor+20)&&
        !u32(v,cursor+30)&&!u16(v,cursor+34));
      const name=bytes.subarray(cursor+46,cursor+46+n);
      const path=new TextDecoder('utf-8',{fatal:true}).decode(name);
      const key=['image','bits'].find(k=>names[k]===path);
      check(key&&!seen.has(key));seen.add(key);
      const start=local+30+n,crc=u32(v,cursor+16);
      check(start+size<=dir&&u32(v,local)===0x04034b50&&u16(v,local+6)===flags&&!u16(v,local+8)&&
        u32(v,local+14)===crc&&u32(v,local+18)===size&&u32(v,local+22)===size&&u16(v,local+26)===n&&
        !u16(v,local+28)&&name.every((b,j)=>b===bytes[local+30+j]));
      let hash=0xffffffff;
      for(let j=start;j<start+size;j++)hash=table[(hash^bytes[j])&255]^(hash>>>8);
      check(((hash^0xffffffff)>>>0)===crc);
      out[key+'Sha256']=await hashFile(file.slice(start,start+size));
      local=start+size;cursor+=46+n;
    }
    check(cursor===end&&local===dir);return out;
  }
  async function inspect(slot,file){
    if(slot==='quick')return webp(file);
    if(slot==='report')return readReport(file);
    if(slot==='tabs')return zip(file);
    const {width,height,bitDepth,sampleSha256}=await inspectPng(file);
    return {width,height,bitDepth,sampleSha256};
  }

  let slot=null,attempts=0,prevented=0,last=null,pending=false,duplicate=false,permit=null,issued=false;
  const original=manager.download;
  const block=event=>{
    if(permit&&event.target?.tagName==='A'&&event.target.href===permit){
      permit=null;
      return;
    }
    if(event.composedPath().some(node=>node?.tagName==='A'&&node.hasAttribute('download'))){
      prevented++;event.preventDefault();event.stopImmediatePropagation();
    }
  };
  async function retain(value,filename,opts={}){
    attempts++;
    const key=slot;
    if(pending||!key||last){duplicate=true;throw Error('Unexpected preparation')}
    pending=true;
    const urls=new Map(),create=URL.createObjectURL;
    let lease;
    try{
      const data=value?.blob??value;
      check(data instanceof Blob&&data.size>0&&data.size<=maxBytes);
      // Resolve the *prepared* Blob by the exact URL issued for the lease.
      // No fetch on a blob URL and no object URL crosses the page boundary.
      try{
        URL.createObjectURL=function(blob){
          const url=create.call(this,blob);
          if(urls.size<8&&blob instanceof Blob&&blob.size===data.size)urls.set(url,blob);
          return url;
        };
        lease=await original.call(manager,value,filename,{...opts,autoDispatch:false});
        alive.add(lease);
      }finally{URL.createObjectURL=create}
      const record=manager.snapshot().find(r=>r.id===lease.id),file=urls.get(lease.url);
      const out={number:attempts,expectedName:filename===names[key]&&record?.filename===filename,
        mime:record?.mime===types[key]&&file?.type===types[key],bytes:record?.size??0,
        captured:!!file&&file.size===lease.size&&lease.size===data.size,
        ready:lease.ownsTemporaryFile===true&&lease.state==='ready'&&record?.state==='ready',
        dispatches:count(record?.attempts),automatic:opts.autoDispatch!==false,
        listed:shelf.element.querySelectorAll('.download-shelf-row').length===1&&
          shelf.element.querySelector('.download-shelf-name')?.textContent===filename,
        dialogClosed:dialog?.open===false,read:false};
      last=out;
      try{
        check(out.captured);
        out.sha256=await hashFile(file);
        if(!downloadKey)Object.assign(out,await inspect(key,file));
        out.read=true;
      }catch{}
      return lease;
    }finally{
      if(!last)last={number:attempts,read:false};
      urls.clear();pending=false;
    }
  }
  document.addEventListener('click',block,true);
  manager.download=retain;
  async function begin(step){
    if(!local()||manager.download!==retain)throw Error();
    if(step==='gradient')await ws.openImage(input.files[0],{requestedTool:gradient});
    if(step==='planes')await ws.openTool(planes);
    if(Object.hasOwn(names,step)){slot=step;last=null}
  }
  function read(step,kind){
    if(!local())throw Error();
    if(kind==='start')return {intercepted:manager.download===retain,files:count(manager.retainedFiles)};
    if(pending)return {waitingFor:'transferring'};
    for(const entry of docs.values()){
      const ctl=entry.controller,s=ctl?.snapshot?.();
      if(ctl?.busy||s?.busy)return {waitingFor:'busy',sample:{progress:Number.isFinite(s?.progress)?s.progress:null}};
      if(ctl?.importing)return {waitingFor:'importing'};
      if(ctl?.previewPreparationBusy||s?.sherloqScheduling?.pending)return {waitingFor:'preparing'};
      if(entry.closed||entry.error)return {fault:entry.closed?'closed':'opening-error'};
      if(!entry.loading&&s&&!s.hasReport){
        if(/^erreur\b/i.test(s.status))return {fault:'panel-error'};
        if(/cliquez sur calculer/i.test(s.status))return {fault:'manual'};
      }
      if(s?.previewPending||s?.openingPresentation)return {waitingFor:'preview'};
    }
    if(kind==='panel'){
      const op=step==='gradient'?gradient:planes,record=docs.get(op),ctl=record?.controller,s=ctl?.snapshot();
      if(!s||record.loading||!s.hasReport)return null;
      const r=screen(op),src=ctl.input();
      expected[op]=typeof r?.id==='string'?r.id:null;
      return {tabs:docs.size,active:ws.state.active===op,ready:s.hasResult===true,
        operation:r?.operation===op,source:src.hash===digest&&r?.provenance?.originalSha256===digest,
        width:count(src.source?.width),height:count(src.source?.height),report:!!expected[op]&&r?.status==='ok'};
    }
    if(kind==='menu')return {open:id('file-menu')?.open===true,quick:enable('quick-export-image'),
      image:enable('export-image'),report:enable('export-report'),tabs:enable('export-all-tabs')};
    if(kind==='dialog'){
      if(!dialog?.open)return null;
      const format=dialog.querySelector('[data-export="format"]')?.value;
      return {open:true,png:format==='png',webp:format==='webp',
        resize:dialog.querySelector('[data-export="resize"]')?.checked===true,
        confirm:dialog.querySelector('[data-action="export"]')?.disabled===false};
    }
    if(kind==='file'){
      // The combined ZIP runs outside each panel. Its command is disabled
      // while the archive is being assembled, before the shelf sees a file.
      if(step==='tabs'&&!last&&!dialog?.open&&id('export-all-tabs')?.disabled&&
        [gradient,planes].some(k=>docs.get(k)?.controller?.snapshot?.().hasResult))
        return {waitingFor:'exporting'};
      return last;
    }
    if(kind==='clear'){
      if(pending||manager.retainedFiles)return null;
      slot=null;alive.clear();
      return {retained:count(manager.retainedFiles),cleanup:count(manager.pendingCleanupCount),
        rows:count(shelf.element.querySelectorAll('.download-shelf-row').length),
        prepared:attempts,dialogClosed:dialog?.open===false};
    }
    if(kind==='finish')return {prepared:attempts,prevented,duplicate,gradient:stable(gradient),
      planes:stable(planes),retained:count(manager.retainedFiles),cleanup:count(manager.pendingCleanupCount)};
    return null;
  }
  async function dispose(complete){
    for(const lease of alive)await lease.release();
    // An interrupted export may still be preparing. Leave dispatch inhibited
    // until the host discards this page in that case.
    if(complete&&!pending){
      manager.download=original;
      document.removeEventListener('click',block,true);
    }
  }
  function target(key){
    if(!local()||!key||key!==downloadKey||slot!==key||issued||pending||alive.size!==1||
       !last?.captured||!last?.ready||!last?.sha256||manager.retainedFiles!==1)return null;
    return [...alive][0].url;
  }
  function dispatch(key){
    permit=target(key);
    if(!permit)throw Error();
    issued=true;
    const [lease]=alive;
    try{
      manager.dispatch(lease.id);
      return manager.snapshot().find(r=>r.id===lease.id)?.attempts??null;
    }finally{permit=null;}
  }
  return {begin,read,dispose,target,dispatch};
}

export const downloads=['quick','image','report','bits','tabs'];
function route(key){
  if(!downloads.includes(key))throw Error('Unknown file choice');
  const path=steps.filter(([id])=>id==='start'||id==='gradient'||id==='finish'||
    id==='planes'&&['bits','tabs'].includes(key)||id===key||id.startsWith(key+'-'));
  if(['bits','tabs'].includes(key))path.splice(path.findIndex(([id])=>id===key),0,['format-png','dialog',png]);
  return path;
}

export async function exportsUi(page,progress=async()=>{},{recordOnly=false,downloadKey,transfer}={}){
  const schedule=downloadKey?route(downloadKey):steps;
  const doc={schema,scenario:downloadKey?'download-'+downloadKey:scenario,status:'failed',reason:null,step:'start',facts:[]};
  let handle,reason='prepare';
  const wait=interactionWait(progress);
  try{
    if(!/^http:\/\/127\.0\.0\.1:\d+\/lab\/(?:\?sherloqSession=[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})?$/.test(page.url()))
      return {...doc,status:'excluded',reason:'not-local'};
    if(downloadKey&&!transfer)throw Error();
    handle=await page.evaluateHandle(install,{digest,downloadKey});
    const issue=await handle.evaluate(s=>s.reason??null);
    if(issue){doc.status='excluded';reason=issue;throw Error()}
    for(const [step,kind,selector] of schedule){
      doc.step=step;
      reason='begin';
      await handle.evaluate((s,id)=>s.begin(id),step);
      if(selector){
        reason='click';
        const locator=page.locator('css:light='+selector);
        if(selector===png)await locator.selectOption('png',{timeout:5000});
        else if(kind==='file')await startOperation(locator,5000);
        else await locator.click({timeout:5000});
      }
      reason='observe';
      const values=await wait(step,()=>handle.evaluate((s,[id,k])=>s.read(id,k),[step,kind]),
        kind==='panel'||kind==='file'?30000:5000,75);
      if(values?.fault){reason=values.fault;throw Error()}
      if(values===null){reason=kind==='file'?'file-not-observed':'wait';throw Error()}
      doc.facts.push({step,values});
      reason='progress';
      await progress(step,values);
      if(downloadKey===step){
        reason='dispatch';
        doc.transfer=await transfer.save(handle,step,progress);
        await progress('browser-download',doc.transfer);
      }
    }
    doc.status='passed';
    if(!recordOnly&&!(downloadKey?verifyDownload(doc):verifyExportsUi(doc))){doc.status='failed';doc.reason='observations'}
  }catch{doc.reason=reason}
  finally{
    if(handle){
      try{await handle.evaluate((s,complete)=>s.dispose?.(complete),doc.facts.length===schedule.length)}
      catch{doc.status='failed';doc.reason??='release'}
      await handle.dispose().catch(()=>{doc.status='failed';doc.reason??='dispose'});
    }
  }
  return doc;
}

const shape=(v,keys)=>!!v&&typeof v==='object'&&!Array.isArray(v)&&
  Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const match=(v,expected)=>shape(v,Object.keys(expected))&&Object.entries(expected).every(([k,test])=>
  typeof test==='function'?test(v[k]):v[k]===test);
const hash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const positive=v=>Number.isSafeInteger(v)&&v>0;
const size=v=>positive(v)&&v<=16*1024**2;

export function verifyDownload(doc){
  try{
    const t=doc.transfer,path=route(t.key);
    // Equal bytes can coexist with a missing host notification. Require a
    // complete transfer record here while preserving the original byte facts.
    if(!Number.isFinite(t.ms)||t.ms<0||
       (t.notificationError!==undefined&&t.notificationError!==false))return false;
    const item=doc.facts.find(r=>r.step===t.key).values,final=doc.facts.at(-1).values;
    const panels=['bits','tabs'].includes(t.key);
    for(const [index,[id,kind]] of path.entries()){
      const values=doc.facts[index].values;
      if(kind==='start'&&!match(values,{intercepted:true,files:0}))return false;
      if(kind==='panel'&&!match(values,{tabs:id==='gradient'?2:3,active:true,ready:true,
        operation:true,source:true,width:1000,height:1000,report:true}))return false;
      if(kind==='menu'&&!(values.open&&values[t.key==='bits'?'image':t.key]))return false;
      if(kind==='dialog'&&(!values.open||!values.confirm||values.resize!==false||
         id.endsWith('-png')&&!(values.png===true&&values.webp===false)))return false;
      if(kind==='clear'&&!match(values,{retained:0,cleanup:0,rows:0,prepared:1,dialogClosed:true}))return false;
    }
    return doc.schema===schema&&doc.scenario==='download-'+t.key&&doc.status==='passed'&&doc.reason===null&&
      doc.step==='finish'&&final.gradient===true&&final.planes===panels&&item.number===1&&item.listed===true&&
      item.read===true&&item.dialogClosed===true&&item.automatic===(t.key!=='tabs')&&
      path.length===doc.facts.length&&path.every(([id],i)=>doc.facts[i].step===id)&&
      item.ready===true&&item.captured===true&&item.dispatches===0&&item.expectedName===true&&item.mime===true&&
      size(item.bytes)&&hash(item.sha256)&&t.received===true&&t.delivered===true&&!t.error&&
      t.attempts===1&&t.entries===1&&t.diskBytes===item.bytes&&t.bytes===item.bytes&&t.sha256===item.sha256&&
      t.deleted===true&&t.remaining===0&&final.prepared===1&&final.retained===0&&final.cleanup===0&&
      final.prevented===0&&final.duplicate===false;
  }catch{return false;}
}

export function verifyExportsUi(doc){
  try{
    if(!shape(doc,['schema','scenario','status','reason','step','facts'])||doc.schema!==schema||
      doc.scenario!==scenario||doc.status!=='passed'||doc.reason!==null||doc.step!=='finish'||
      !Array.isArray(doc.facts)||doc.facts.length!==steps.length)return false;
    let prepared=0;
    const images={};
    for(const [i,[step,kind]] of steps.entries()){
      const f=doc.facts[i];
      if(!shape(f,['step','values'])||f.step!==step)return false;
      const v=f.values;
      let expected;
      switch(kind){
        case 'start':expected={intercepted:true,files:0};break;
        case 'panel':expected={tabs:step==='gradient'?2:3,active:true,ready:true,
          operation:true,source:true,width:1000,height:1000,report:true};break;
        case 'menu':expected={open:true,quick:true,image:true,report:true,tabs:true};break;
        case 'dialog':{
          const webp=['cancel-dialog','image-dialog'].includes(step);
          expected={open:true,png:!webp,webp,resize:false,confirm:true};break;
        }
        case 'file':{
          expected={number:++prepared,expectedName:true,mime:true,bytes:size,captured:true,ready:true,
            dispatches:0,automatic:step!=='tabs',listed:true,dialogClosed:true,read:true,sha256:hash};
          if(step==='quick')Object.assign(expected,{width:1000,height:1000,lossless:true});
          else if(step==='report')Object.assign(expected,{linked:true,source:true,operation:true,method:true,
            successful:true,events:n=>positive(n)&&n<=1000000,contiguous:true});
          else if(step==='tabs'){
            if(images.image.sampleSha256===images.bits.sampleSha256||images.image.sha256===images.bits.sha256||
              v.bytes<=images.image.bytes+images.bits.bytes)return false;
            Object.assign(expected,{entries:2,imageSha256:images.image.sha256,bitsSha256:images.bits.sha256});
          }else{
            Object.assign(expected,{width:1000,height:1000,bitDepth:8,sampleSha256:hash});
            images[step]=v;
          }
          break;
        }
        case 'clear':expected={retained:0,cleanup:0,rows:0,prepared,dialogClosed:true};break;
        case 'finish':expected={prepared:5,prevented:0,duplicate:false,gradient:true,planes:true,retained:0,cleanup:0};break;
      }
      if(!match(v,expected))return false;
    }
    return true;
  }catch{return false}
}
