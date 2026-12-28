// Large NPZ outputs stay opaque. Only an owned, streamed result may exceed the
// input-file limit. Documents, source images and JSON still use the old limits.
export const defaultFileBytes=256*1024**2;
export const defaultExpandedBytes=1024**3;
const resultPath=path=>/^resultats\/donnees\/[^./\\][^/\\]*\.npz$/i.test(path);
const invalid=name=>Error('Entrée ZIP trop grande ou invalide : '+name);

// Reserve the envelope for large compressed results as they are written.
// When it is exhausted, use STORE. The saved batch must be readable again
// without asking for a single model-sized allocation or an unlimited inflate.
export function scientificCompression(limit=defaultExpandedBytes,threshold=defaultFileBytes){
 let available=limit,inflate;
 return ({path,size})=>{
  if(size<=threshold||!resultPath(path))return true;
  if(inflate===undefined){
   try{new DecompressionStream('deflate-raw');inflate=true;}catch{inflate=false;}
  }
  if(!inflate||size>available)return false;
  available-=size;
  return true;
 };
}

export function largeResults(entries,limits,manifest,owners){
 const large=entries.filter(e=>e._data.uncompressedSize>limits.fileBytes);
 const accepted=new Set();
 if(!large.length)return accepted;
 if(manifest?.archiveLayout!=='flat/1'||!owners)throw invalid(large[0].name);
 const inputs=new Set([...manifest.studies,...manifest.images].map(x=>x.archivePath));
 const byPath=new Map();
 for(const image of manifest.images){
  for(const record of [image,...(image.history??[])]){
   for(const run of record.runs??[]){
    for(const path of run.files??[]){
     if(owners.get(path)===image.id&&image.id)byPath.set(path,image.id);
    }
   }
  }
 }
 let available=limits.expandedBytes;
 for(const entry of large){
  const {name,_data:{uncompressedSize:size,compressionMethod:method}}=entry;
  if(!resultPath(name)||!byPath.has(name)||inputs.has(name)||!Number.isSafeInteger(size)||
     typeof entry.streamScientific!=='function'||![0,8].includes(method))throw invalid(name);
  if(method===8){
   if(size>available)throw invalid(name);
   available-=size;
  }
  accepted.add(entry);
 }
 return accepted;
}

export async function streamScientific(blob,record,sink,table,signal){
 const {size,method}=record;
 signal?.throwIfAborted();
 sink.acceptArchive({byteLength:size});
 let source=blob.stream();
 if(method===8)source=source.pipeThrough(new DecompressionStream('deflate-raw'));
 const reader=source.getReader();
 let written=0,crc=0xffffffff;
 const cancel=()=>{void reader.cancel(signal.reason).catch(()=>{});};
 signal?.addEventListener('abort',cancel,{once:true});
 try{
  for(;;){
   signal?.throwIfAborted();
   const {value,done}=await reader.read();
   signal?.throwIfAborted();
   if(done)break;
   if(value.length>size-written)throw invalid(record.name);
   for(let i=0;i<value.length;i++)crc=table[(crc^value[i])&255]^(crc>>>8);
   await sink.write(value);
   written+=value.length;
  }
  if(written!==size||((crc^0xffffffff)>>>0)!==record.crc)throw invalid(record.name);
  return {expectedBytes:written};
 }catch(error){
  await reader.cancel(error).catch(()=>{});
  throw error;
 }finally{
  signal?.removeEventListener('abort',cancel);
  reader.releaseLock();
 }
}
