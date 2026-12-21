// Optional final step of the real batch dialogue. The ordinary batch-ui run
// never mounts this interceptor. Only the local receiver evaluates the facts.
import {batchUi,verifyBatchUi} from './batch-ui.mjs';
import {chooseOperation,startOperation} from './open-ui.mjs';

const schema='sherloq.batch-export/1',scenario='batch-export';
const limit=16*1024**2;
const scope='css:light=#batch-dialog[open] ';

// Serialized into the isolated page. Neither a Blob nor a filename leaves it.
async function install({digest,limit},doubles){
  if(self!==top||!/^http:\/\/127\.0\.0\.1:\d+\/lab\//.test(location.href))throw Error();
  const {readBatchZip}=doubles??await import('/lab/browser/archives.mjs');
  const {getDocumentDownloadShelf}=doubles??await import(
    '/wp-content/plugins/sherloq-browser/assets/download-shelf.js?v=0.33.3-51cef0bd');
  const shelf=getDocumentDownloadShelf(document),manager=shelf.manager;
  const dialog=document.querySelector('#batch-dialog[open]');
  const stop=dialog?.querySelector('.batch-actions button[data-batch-word="stop"]');
  const selected=dialog?.querySelector('.batch-export-settings select');
  if(!stop?.hidden||selected?.value!=='png'||!shelf.element?.isConnected||
     manager.retainedFiles!==0||manager.pendingCleanupCount)throw Error();
  const opened=globalThis.labWorkspace.state.documents.get('original')?.controller?.input()?.hash;
  const original=manager.download;
  const out={calls:0,prevented:0,bytes:0,entries:0,expanded:0,crc:0,stage:'waiting'};
  let pending=false,lease;
  const requireLimit=ok=>{if(!ok)throw Error()};
  async function inspect(file){
    out.stage='directory';
    requireLimit(file.size>=22&&file.size<=limit);
    const end=new DataView(await file.slice(-22).arrayBuffer());
    out.entries=end.getUint16(10,true);
    requireLimit(out.entries>0&&out.entries<=24);
    const {files}=await readBatchZip(file,out.entries,()=>{},(stage,f)=>{
      if(stage==='zip-member'){
        // The shared reader calls this before opening each bounded stream.
        out.stage='member';
        out.expanded+=f.bytes;
        requireLimit(out.expanded<=limit&&(f.format!=='manifest'||f.bytes<=2*1024**2));
      }
      if(stage==='zip-crc')out.crc++;
    });
    out.stage='manifest';
    const pdf=files.get('rapport-SHERLOQ.pdf')?.blob;
    out.pdf=!!pdf&&await pdf.slice(0,5).text()==='%PDF-';
    const data=await files.get('sherloq-batch.json')?.blob?.text();
    const m=JSON.parse(data),image=m.images?.[0],run=image?.runs?.[0];
    out.manifest=m.schema==='sherloq.batch/1'&&m.archiveLayout==='flat/1'&&!m.cancelled&&
      !m.errors?.length&&m.imageExportSettings?.format==='png'&&m.studies?.length===1&&m.images?.length===1;
    out.source=image?.sourceSha256===digest&&image.width===1000&&image.height===1000&&
      !!m.studies?.[0]?.id&&image.occurrences?.[0]?.studyId===m.studies[0].id;
    out.method=image?.runs?.length===1&&run?.operation==='inspection.sherloq7c'&&
      run.status==='done'&&!run.error&&!run.exportError&&!run.partial;
    out.stage='links';
    const paths=run?.files;
    out.linked=Array.isArray(paths)&&paths.length>=2&&new Set(paths).size===paths.length&&
      paths.every(path=>files.has(path))&&paths.some(path=>path.endsWith('.json')&&
        !/-(?:input-scope|reprise|error)\.json$/.test(path));
    const pictures=paths.filter(path=>path.endsWith('.png'));
    const picture=files.get(pictures[0]);
    const conversion=m.archiveRasterConversions?.find(item=>item.files?.visual===pictures[0]);
    out.opened=pictures.length===1&&conversion?.role==='result'&&!!opened&&
      conversion.originalSha256===opened&&conversion.encodedSha256===picture?.sha256;
    out.stage='png';
    const h=new DataView(await picture.blob.slice(0,24).arrayBuffer());
    out.png=h.getUint32(0)===0x89504e47&&h.getUint32(4)===0x0d0a1a0a&&
      h.getUint32(8)===13&&h.getUint32(12)===0x49484452;
    out.width=h.getUint32(16);out.height=h.getUint32(20);
    out.stage='read';
  }
  async function retain(value,filename,opts={}){
    out.calls++;
    if(out.calls!==1)throw Error();
    pending=true;
    const blob=value?.blob??value,urls=new Map(),create=URL.createObjectURL;
    try{
      out.stage='prepare';
      out.bytes=blob instanceof Blob?blob.size:0;
      requireLimit(out.bytes>0&&out.bytes<=limit);
      try{
        URL.createObjectURL=function(b){
          const url=create.call(this,b);
          if(urls.size<8&&b instanceof Blob&&b.size===out.bytes)urls.set(url,b);
          return url;
        };
        lease=await original.call(manager,value,filename,{...opts,autoDispatch:false});
      }finally{URL.createObjectURL=create}
      const record=manager.snapshot().find(r=>r.id===lease.id),file=urls.get(lease.url);
      out.ready=record?.state==='ready'&&lease.ownsTemporaryFile===true&&
        record.size===out.bytes&&record.mime==='application/zip'&&file?.type==='application/zip'&&
        record.filename===filename&&/^SHERLOQ-lot-\d{4}-\d\d-\d\d\.zip$/.test(filename);
      out.dispatches=record?.attempts??-1;
      // Inspection errors belong to the receipt, never to the product's export.
      try{await inspect(file)}catch(e){
        if(/^ZIP_[A-Z_]{1,28}$/.test(e?.message))out.issue=e.message;
      }
      return lease;
    }finally{urls.clear();pending=false}
  }
  function block(event){
    if(event.composedPath().some(n=>n?.tagName==='A'&&n.hasAttribute('download'))){
      out.prevented++;event.preventDefault();event.stopImmediatePropagation();
    }
  }
  document.addEventListener('click',block,true);
  manager.download=retain;
  return {
    read(){
      if(pending||!stop.hidden)return {waitingFor:pending?'transferring':'exporting',sample:{stage:out.stage}};
      return {idle:true};
    },
    async dispose(settled){
      try{await lease?.release()}
      catch{out.releaseError=true}
      out.released=!!lease&&!out.releaseError&&manager.retainedFiles===0&&manager.pendingCleanupCount===0;
      // An interrupted transfer must remain inhibited until the host discards this context.
      if(settled&&!pending&&out.calls){
        manager.download=original;
        document.removeEventListener('click',block,true);
      }
      return out;
    }
  };
}

async function observe(page,wait,digest){
  const format=page.locator(scope+'.batch-export-settings select').first();
  if(await format.inputValue({timeout:6000})!=='png')await chooseOperation(format,'png');
  const probe=await page.evaluateHandle(install,{digest,limit});
  let settled=false,values;
  try{
    await startOperation(page.locator(scope+'.batch-export-actions button[data-batch-word="zip"]'));
    await wait('archive',()=>probe.evaluate(p=>p.read()));
    settled=true;
  }finally{
    try{values=await probe.evaluate((p,ok)=>p.dispose(ok),settled)}
    finally{await probe.dispose()}
  }
  return values;
}

export async function batchExport(page,progress,{recordOnly=false}={}){
  const doc=await batchUi(page,progress,{recordOnly:true},observe);
  Object.assign(doc,{schema,scenario});
  if(!recordOnly&&doc.status==='passed'&&!verifyBatchExport(doc)){
    doc.status='failed';doc.reason='observations';
  }
  return doc;
}

export function verifyBatchExport(doc){
  if(doc?.schema!==schema||doc.scenario!==scenario||doc.status!=='passed'||
     !Array.isArray(doc.facts)||doc.facts.at(-2)?.step!=='archive')return false;
  const facts=doc.facts.slice(),[item]=facts.splice(-2,1),v=item.values;
  const flags=['ready','pdf','manifest','source','method','linked','opened','png','released'];
  const keys=['calls','prevented','bytes','entries','expanded','crc','stage','dispatches','width','height',...flags];
  const bounded=(n,max)=>Number.isSafeInteger(n)&&n>0&&n<=max;
  return Object.keys(item).length===2&&!!v&&Object.keys(v).length===keys.length&&
    keys.every(k=>Object.hasOwn(v,k))&&flags.every(k=>v[k]===true)&&
    v.calls===1&&v.prevented===0&&v.dispatches===0&&v.stage==='read'&&
    bounded(v.bytes,limit)&&bounded(v.expanded,limit)&&bounded(v.entries,24)&&v.entries===v.crc&&
    v.width===256&&v.height===256&&
    verifyBatchUi({...doc,schema:'sherloq.batch-ui/1',scenario:'batch-ui',facts});
}
