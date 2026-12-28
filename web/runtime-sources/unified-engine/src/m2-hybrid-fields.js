import "../../runtime-context.js?v=0.33.3";
import {checkAbort,controlCheckpoint,EngineError} from './errors.js';
import {createTemporarySession} from './temporary-storage.js';
import {linkResultStores} from './result-residency.js';

const bytes=view=>new Uint8Array(view.buffer,view.byteOffset,view.byteLength);
const block=4*1024**2;

// ORT and the native residual reader already returned owned copies with
// reservations. Keep their direct read path until an idle host requests spill.
export function createHybridFields(budget,retained,residual){
 const fields=[],files=new Set(),pending=new Set();
 let closed=false,closing,session;
 function track(work){
  const task=Promise.resolve(work);
  pending.add(task);
  const done=()=>pending.delete(task);
  task.then(done,done);
  return task;
 }
 async function discard(file){
  await file.dispose();
  files.delete(file);
 }
 function field(data,width,height,noise=false){
  const {length,byteLength}=data,lease=noise?residual:retained;
  let bank,writing;
  function read(target,offset,Type,signal){
   checkAbort(signal);
   const count=Type===Float32Array?length:byteLength;
   if(closed||!(target instanceof Type)||!Number.isSafeInteger(offset)||offset<0||offset+target.length>count)
    throw new RangeError('Invalid or released hybrid scientific result window');
   if(bank)return track(bank.readInto(bytes(target),offset*Type.BYTES_PER_ELEMENT)).then(()=>{
    checkAbort(signal);return target;
   });
   const source=Type===Float32Array?data:bytes(data);
   target.set(source.subarray(offset,offset+target.length));
   return target;
  }
  async function migrate(signal){
   checkAbort(signal);
   session??=await createTemporarySession({budget,signal,readCache:false});
   const candidate=await session.create(byteLength,{signal});
   files.add(candidate);
   try{
    for(let i=0;i<byteLength;i+=block){
     if(i&&i%(4*block)===0)await controlCheckpoint(signal);
     checkAbort(signal);
     await candidate.write(bytes(data).subarray(i,i+block),i);
    }
    await candidate.flush();
    checkAbort(signal);
    if(closed)throw new EngineError('CANCELLED','Hybrid result released.');
    // Split only after the storage commit. The metadata and every other
    // resident field continue to use the original shared reservation.
    const repay=lease.split(byteLength);
    bank=candidate;data=null;
    repay();
    return true;
   }catch(error){
    if(!bank)await discard(candidate);
    throw error;
   }
  }
  const value=Object.freeze({
   width,height,length,channels:1,byteLength,elementType:'Float32Array',
   get storage(){return bank?'temporary':'memory';},
   async readInto(target,offset=0,{signal}={}){return read(target,offset,Float32Array,signal);},
   async readBytes(target,offset=0,{signal}={}){return read(target,offset,Uint8Array,signal);}
  });
  const store={byteLength,readInto:value.readInto,
   get storage(){return value.storage;},
   get canSpill(){return !closed&&data?.byteLength===data?.buffer.byteLength&&typeof lease.split==='function'&&lease.bytes>=byteLength;},
   spill({signal}={}){
    if(bank||closed||pending.size||writing)return false;
    writing=track(migrate(signal)).finally(()=>{writing=null;});
    return writing;
   }
  };
  fields.push(()=>{data=bank=null;});
  return linkResultStores(value,store);
 }
 async function finish(){
  closed=true;
  if(pending.size)await Promise.allSettled([...pending]);
  for(const clear of fields)clear();
  fields.length=0;
  residual();retained();
  for(const file of files)await discard(file);
  await session?.dispose();
  session=null;
 }
 function release(){
  if(!closing)closing=finish().catch(error=>{closing=null;throw error;});
  return closing;
 }
 release.retryableHybrid=true;
 return {field,release};
}
