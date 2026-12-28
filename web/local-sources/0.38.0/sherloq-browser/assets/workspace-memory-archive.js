import {scientificZipPlan,scientificZipLocal,scientificZipCentral,scientificZipEnd} from './unified-engine/src/scientific-zip.js';
import {createExportSinkScope} from './export-sink-owner.js?v=0.38.0';

import {createExportSink} from './export-sink.js?v=0.38.0';
import {linkedExportSize} from './media-settings.js?v=0.38.0';

const MiB=1024**2,headerLimit=2*65535+256;
const rasterFormats=new Set(['png','webp','avif','heic','tiff']);
const scopes=new WeakMap();
const table=Uint32Array.from({length:256},(_,n)=>{
 for(let i=0;i<8;i++)n=n&1?0xedb88320^(n>>>1):n>>>1;
 return n>>>0;
});

// Quota pressure is a reason to try a different backing only before handoff.
// A failed cleanup, cancellation, stale view or invalid result never qualifies.
export function storageRefused(error,opening=false){
 if(!error||error.downloadOwnershipTransferred||error.exportCleanupPending||error.cleanupError||
  error.cleanupFailures?.length||error.downloadCleanupErrors?.length||error.details?.cleanup||
  error.details?.temporaryArrayRetirementPending)return false;
 return opening&&error.code==='STORAGE_IO'||['STORAGE_UNAVAILABLE','STORAGE_QUOTA'].includes(error.code)||error.name==='QuotaExceededError';
}

function limitFor(controller,settings){
 const source=controller.exportSize?.();
 const size=settings.resize?linkedExportSize(settings,source):source;
 if(!size||![size.width,size.height].every(v=>Number.isSafeInteger(v)&&v>0))return 0;
 // Includes a native RGB16 frame and framing. Both the encoder and the
 // receiving sink still enforce their own limits. No fixed per-file cut-off.
 const limit=MiB+size.width*size.height*8;
 return Number.isSafeInteger(limit)?limit:0;
}

// The existing session writer serializes the small tool metadata before
// streaming the session log. Fund the JSON string, its prefix and UTF-8 bytes
// before that call. Only visit plain data, never invoke a custom serializer.
function reportWorkspace(payload){
 const seen=new Set(),text=n=>2+6*n;
 function bound(v){
  if(v==null||typeof v==='boolean')return 5;
  if(typeof v==='number')return 25;
  if(typeof v==='string')return text(v.length);
  if(typeof v!=='object'||seen.has(v))throw TypeError('Invalid report metadata.');
  if(ArrayBuffer.isView(v)&&Number.isSafeInteger(v.length))return 2+v.length*42;
  const array=Array.isArray(v),proto=Object.getPrototypeOf(v);
  if(array?proto!==Array.prototype:proto!==Object.prototype&&proto!==null)throw TypeError('Unsupported report metadata.');
  seen.add(v);
  let length=2+(array?v.length*5:0);
  for(const key in v){
   if(!Object.hasOwn(v,key))continue;
   const field=Object.getOwnPropertyDescriptor(v,key);
   if(!field||!('value' in field))throw TypeError('Invalid report property.');
   length+=text(key.length)+2+bound(field.value);
  }
  seen.delete(v);
  return length;
 }
 return 7*(bound(payload)+32);
}

// A report has no fixed size: the log grows during the session. Reserve
// additional blocks *before* retaining them, using the same Original as the
// image path. No nested request into a client running a raster encoder.
function reportDestination({signal,extend,prepare,current}){
 let created=false,finished,bytes=0;
 const factory=report=>async options=>{
  if(created)throw Error('Duplicate report.');
  created=true;
  const scratch=reportWorkspace(report);
  await prepare(scratch);
  current();
  const sink=await createExportSink({...options,memoryOnly:true,signal});
  return {...sink,async write(chunk){
   current();
   if(!(chunk instanceof Uint8Array))throw TypeError('Invalid report chunk.');
   await extend(chunk.byteLength);
   current();
   await sink.write(chunk);
   bytes+=chunk.byteLength;
  },async finish(){
   current();
   const output=await sink.finish();
   finished=output.blob;
   return output;
  }};
 };
 return {factory,owns:blob=>finished===blob&&bytes>0&&bytes===blob.size};
}

async function crc32(blob,signal){
 let crc=0xffffffff;
 for(let at=0;at<blob.size;at+=MiB){
  signal.throwIfAborted();
  const part=new Uint8Array(await blob.slice(at,at+MiB).arrayBuffer());
  if(part.length!==Math.min(MiB,blob.size-at))throw Error('Incomplete archive input.');
  for(const b of part)crc=table[(crc^b)&255]^(crc>>>8);
 }
 return (crc^0xffffffff)>>>0;
}

function assemble(entries,limit){
 const plan=scientificZipPlan(entries),parts=[];
 if(plan.capacity>limit)throw RangeError('Archive memory limit.');
 for(const e of entries){
  const local=scientificZipLocal(e);
  new DataView(local.buffer).setUint32(14,e.crc,true);
  parts.push(local,e.blob);
 }
 for(const e of entries)parts.push(scientificZipCentral(e));
 parts.push(scientificZipEnd(plan));
 const blob=new Blob(parts,{type:'application/zip'});
 if(blob.size!==plan.capacity)throw Error('Incomplete archive.');
 return blob;
}

// Use the same encoders, reports and descriptors as the disk path. Reserve both
// the immutable inputs and the final ZIP, including the largest allowed ZIP
// names, before starting any producer. Only one CRC window is read at a time.
// The shelf admits all finished bytes before it retires the Original loan.
export async function memoryTabArchive(targets,settings,{signal,language,download,reserveArchive,onProgress},uniquePath){
 const fr=language==='fr',message=(frText,enText)=>fr?frText:enText;
 const refuse=(code,text,cause)=>Object.assign(Error(text,{cause}),{code});
 const unsupported=message('Stockage temporaire indisponible. Un onglet ne peut pas être exporté dans le format demandé. Aucun ZIP créé.',
  'Temporary storage is unavailable. A tab cannot be exported in the requested format. No ZIP was created.');
 const failed=message('Impossible de préparer tous les fichiers avec le stockage et la mémoire disponibles. Libérez de l’espace et réessayez.',
  'There is not enough temporary storage or memory to prepare every file. Free up space and try again.');
 signal.throwIfAborted();
 if(!rasterFormats.has(settings?.format)||!targets.length||typeof reserveArchive!=='function'||
    targets.some(t=>!t.current()||typeof t.controller?.[t.image?'exportImage':'exportReport']!=='function'))throw refuse('STORAGE_UNAVAILABLE',unsupported);
 const limits=targets.map(t=>t.image?limitFor(t.controller,settings):0);
 if(targets.some((t,i)=>t.image&&!limits[i]))throw refuse('INVALID_EXPORT',unsupported);
 let capacity=limits.reduce((sum,n)=>sum+n+headerLimit,128),reportBytes=0,reportCredit=0,workspace=2*MiB;
 let scope=scopes.get(download);
 if(!scope){scope=createExportSinkScope();scopes.set(download,scope);}
 await scope.retryFailed();
 const owner=scope.begin(),entries=[],used=new Set();
 const current=()=>{
  signal.throwIfAborted();
  if(!targets.every(t=>t.current()))throw refuse('SOURCE_CHANGED',message(
   'Un résultat a changé pendant l’export. Vérifiez les onglets et réessayez.',
   'A result changed during export. Check the tabs and try again.'));
 };
 const reserve=async debit=>{
  if(!Number.isSafeInteger(debit)||debit<=0)throw refuse('MEMORY_LIMIT',failed);
  const release=await reserveArchive(debit);
  if(typeof release!=='function')throw refuse('MEMORY_LIMIT',failed);
  owner.after(async()=>{
   const ack=await release();
   if(ack===false||ack===0)throw refuse('MEMORY_RELEASE_FAILED',failed);
  });
 };
 const prepare=async bytes=>{
  if(!Number.isSafeInteger(bytes)||bytes<1)throw refuse('MEMORY_LIMIT',failed);
  if(bytes>workspace){await reserve(bytes-workspace);workspace=bytes;}
 };
 const extend=async bytes=>{
  reportBytes+=bytes;
  if(reportBytes>reportCredit){
   const block=Math.ceil((reportBytes-reportCredit)/MiB)*MiB;
   await reserve(2*block);
   reportCredit+=block;capacity+=block;
  }
 };
 let publishing=false;
 try{
  await reserve(2*capacity+workspace);
  for(const [index,{controller,image}] of targets.entries()){
   current();const local=value=>onProgress(.97*(index+value)/targets.length);local(0);
   const groupMemory=limits[index],format=image?settings.format:'json';
   const report=image?null:reportDestination({signal,extend,prepare,current});
   const write=async(output,name,options={})=>{
    const blob=output?.blob??output;
    try{
     signal.throwIfAborted();
     const storage=output?.storage??options.storage;
     if(entries.length!==index||storage!=='memory'||!(blob instanceof Blob)||!blob.size||
        blob.type!==(image?'image/'+format:'application/json')||
        (image?blob.size>groupMemory:!report.owns(blob))||
        typeof name!=='string'||!name.toLowerCase().endsWith('.'+format))throw refuse('INVALID_EXPORT',unsupported);
     const path=uniquePath(name,used),encoded=new TextEncoder().encode(path);
     if(!encoded.length||encoded.length>65535)throw refuse('INVALID_EXPORT',unsupported);
     const crc=await crc32(blob,signal);
     entries.push({name:encoded,size:blob.size,crc,blob});
     return {schema:'sherloq.download-lease/1',ownsTemporaryFile:true,id:path,state:'ready'};
    }finally{await (options.cleanup??output?.cleanup)?.();}
   };
   const result=image?await controller.exportImage(settings,{write,resultOnly:true,groupSignal:signal,groupMemory,groupProgress:local}):
    await controller.exportReport({write,groupProgress:local,groupReport:report.factory});
   if(result?.ok===false&&result.error)throw result.error;
   if(result===false||result?.ok===false||entries.length!==index+1)throw refuse('INVALID_EXPORT',unsupported);
  }
  current();
  onProgress(.98);const blob=assemble(entries,capacity);
  entries.length=0;
  current();
  const file=owner.borrow({blob,storage:'memory'});
  publishing=true;
  const lease=await download(file,fr?'SHERLOQ-onglets.zip':'SHERLOQ-tabs.zip',{signal,autoDispatch:false,retainMemory:true});
  if(lease?.ownsTemporaryFile!==true||lease.size!==blob.size||lease.storage!=='memory')
   throw refuse('DOWNLOAD_STORAGE_INVALID',failed);
  return {exported:targets.length,skipped:0};
 }catch(error){
  entries.length=0;
  if(publishing&&error?.downloadOwnershipTransferred)throw error;
  if(signal.aborted||['CANCELLED','SOURCE_CHANGED','INVALID_EXPORT'].includes(error?.code))
   return owner.fail(signal.aborted?signal.reason:error);
  return owner.fail(refuse(error?.code??'STORAGE_UNAVAILABLE',failed,error));
 }
}
