import {EngineError,checkAbort} from './unified-engine/src/errors.js';
import {releaseResultPages,storageBlocked} from './unified-engine/src/result-residency.js';
import {energyArrays,retainedElaConsumer} from './ela-consumer.js?v=0.38.0';

const openFile=Symbol.for('sherloq.presentation.open');
const batch=1024**2;
const types=new Set([Uint8Array,Int8Array,Uint16Array,Int16Array,Uint32Array,Int32Array,Float32Array,Float64Array]);
function owned(view){
 return types.has(view?.constructor)&&view.byteOffset===0&&view.byteLength===view.buffer.byteLength&&view.byteLength>0;
}
async function transfer(store,method,view,offset,signal){
 const bytes=new Uint8Array(view.buffer,view.byteOffset,view.byteLength);
 for(let start=0;start<bytes.length;start+=batch){
  checkAbort(signal);
  const piece=bytes.subarray(start,start+batch),ack=await store[method](piece,offset+start,{signal});
  if(ack===false||typeof ack==='number'&&ack!==piece.length)
   throw new EngineError('STORAGE_IO','Incomplete transfer of a presentation file.');
 }
 checkAbort(signal);
}

// The endpoint serializes all access. An analysis is immutable, even when
// changing the displayed field. A new analysis invalidates its ticket by
// object identity even if a public result ID has been reused.
export function createElaResultBacking(){
 let display,planes;
 const retiring=new Set();
 const rgb=pixels=>display&&display.owner===pixels?display.surface:null;
 const energyCold=energy=>!!(energy&&planes?.owner===energy);
 async function drain(){
  for(const file of retiring){
   const ack=await file.dispose();
   if(ack===false||ack===0)throw new EngineError('BUSY','Presentation retirement not confirmed.');
   retiring.delete(file);
  }
 }
 function prune(energy,pixels){
  if(display&&display.owner!==pixels){retiring.add(display.file);display=undefined;}
  if(planes&&!energyCold(energy)&&!planes.warm?.has(energy)){retiring.add(planes.file);planes=undefined;}
  if(retiring.size)return drain();
 }
 async function save({engine,imageId,sourceSha256,signal},views,dimensions){
  const byteLength=views.reduce((n,view)=>n+view.byteLength,0);
  const file=await engine[openFile]({imageId,sourceSha256,byteLength,...dimensions},{signal});
  // A provisional file remains owned until a successful flush and commit,
  // or until the retirement is acknowledged.
  retiring.add(file);
  let offset=0;
  for(const view of views){
   await transfer(file.store,'write',view,offset,signal);offset+=view.byteLength;
  }
  const ack=await file.store.flush();
  if(ack===false||ack===0)throw new EngineError('STORAGE_IO','Presentation flush not confirmed.');
  checkAbort(signal);
  const surface=dimensions?file.publish():undefined;
  retiring.delete(file);
  return {file,surface,byteLength};
 }
 async function park(request,report){
  let {energy,pixels}=request;
  const {signal,targetBytes=Infinity}=request;
  const active=()=>!report.storageBlocked&&!report.failures.length&&!report.busy&&report.releasedBytes<targetBytes;
  const result=()=>({energy,pixels});
  if(!active()||retiring.size||typeof request.engine?.[openFile]!=='function')return result();
  const measured=retainedElaConsumer({...request,backing:api});
  if(measured===undefined)return result();
  // Check that removing each group really releases exactly the claimed
  // amount. Overlapping views, metadata aliases and new fields stay warm.
  function released(next,bytes){
   const after=retainedElaConsumer({...request,...next,backing:next.backing});
   return after!==undefined&&measured-after===bytes;
  }
  function count(key,bytes,written=true){
   report[key]=bytes;report.releasedBytes+=bytes;report.moved++;
   if(written)report.writtenBytes+=bytes;
  }
  try{
   if(energy&&energy.layout===undefined&&!energyCold(energy)){
    const views=energyArrays.map(name=>energy.data[name]);
    const fields=energyArrays.map((name,i)=>({name,Type:views[i].constructor,length:views[i].length}));
    const bytes=views.reduce((n,x)=>n+x.byteLength,0);
    const cold={...energy,data:{...energy.data}};
    for(const key of energyArrays)cold.data[key]=null;
    const backing={energyCold:value=>value===cold,rgb};
    const warm=planes?.warm?.get(energy);
    if(views.every(owned)&&released({energy:cold,backing},bytes)&&
       (!planes||warm&&views.every((v,i)=>warm[i]===v))){
     const saved=warm?planes:await save(request,views);
     planes={file:saved.file,owner:cold,fields};
     energy=cold;count('planeBytes',bytes,!warm);
    }
   }
   if(active()&&!rgb(pixels)&&pixels?.data instanceof Uint8Array&&owned(pixels.data)){
    const cold={...pixels,data:null},bytes=pixels.data.byteLength;
    const backing={energyCold:value=>energyCold(value),rgb:value=>value===cold};
    // Compare against the original analysis, including any just-cooled planes.
    if(released({pixels:cold,backing},bytes)){
     display={...await save(request,[pixels.data],{width:pixels.width,height:pixels.height}),owner:cold};
     pixels=cold;count('presentationBytes',bytes);
    }
   }
  }catch(error){
   // A previous group may already have committed. Return its owner even
   // on cancellation of the next write, and keep the remaining RAM bytes.
   report.failures.push(signal?.aborted?'CANCELLED':error?.code||'STORAGE_IO');
   if(storageBlocked(error))report.storageBlocked=true;
  }
  return result();
 }
 async function wake(energy,signal){
  if(!energyCold(energy))return energy;
  const data={...energy.data},views=[];
  let offset=0;
  for(const {name,Type,length} of planes.fields){
   checkAbort(signal);
   const view=new Type(length);
   await transfer(planes.file.store,'readInto',view,offset,signal);
   views.push(view);data[name]=view;offset+=view.byteLength;
  }
  checkAbort(signal);
  const owner={...energy,data};
  planes={file:planes.file,warm:new WeakMap([[owner,views]])};
  return owner;
 }
 // The archive writer requests at most one block at a time. A changed
 // presentation can use wake(), but reading the saved bytes does not.
 function exportFields(energy,signal){
  if(!energyCold(energy))return;
  const ticket=planes,fields=new Map();
  let offset=0;
  for(const {name,Type,length} of ticket.fields){
   const start=offset,byteLength=length*Type.BYTES_PER_ELEMENT;
   fields.set(name,{length,byteLength,Type,async read(at,target){
    if(planes!==ticket||!Number.isSafeInteger(at)||at<0||!(target instanceof Uint8Array)||
       target.byteLength>batch||at+target.byteLength>byteLength)
     throw new EngineError('INVALID_INPUT','Invalid or superseded scientific field.');
    await transfer(ticket.file.store,'readInto',target,start+at,signal);
   }});
   offset+=byteLength;
  }
  return fields;
 }
 function releasePages(report,energy,pixels){
  if(rgb(pixels))releaseResultPages(display.file.store,report);
  if(energyCold(energy)||planes?.warm?.has(energy))releaseResultPages(planes.file.store,report);
 }
 const api={rgb,energyCold,park,wake,prune,exportFields,releasePages};
 return api;
}
