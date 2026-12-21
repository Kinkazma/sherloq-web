import "../../runtime-context.js?v=0.33.3";
import {EngineError,checkAbort} from './errors.js';
export async function verifyM3Bytes(data,identity,signal){
 checkAbort(signal);if(!(data instanceof Uint8Array)||data.length!==identity.bytes)throw new EngineError('ASSET_INTEGRITY','Learned asset size mismatch.');
 const sha=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),x=>x.toString(16).padStart(2,'0')).join('');checkAbort(signal);
 if(sha!==identity.sha256)throw new EngineError('ASSET_INTEGRITY','Learned asset identity mismatch.');return data;
}
export async function fetchM3Asset(url,identity,signal){
 const response=await fetch(url,{signal});if(!response.ok)throw new EngineError('CODEC_UNAVAILABLE','Learned runtime could not load.');
 const reader=response.body.getReader(),data=new Uint8Array(identity.bytes);let size=0;
 try{for(;;){checkAbort(signal);const {done,value}=await reader.read();if(done)break;if(size+value.length>data.length)throw new EngineError('ASSET_INTEGRITY','Learned runtime exceeds pinned size.');data.set(value,size);size+=value.length;}}finally{await reader.cancel();}
 if(size!==data.length)throw new EngineError('ASSET_INTEGRITY','Learned runtime is incomplete.');return verifyM3Bytes(data,identity,signal);
}

// Inputs are pinned by digest and length. Research workers receive a
// structured clone for every borrowed or retained graph.
export async function researchGraph(owner,supplied,identity,signal){
 checkAbort(signal);
 if(supplied.data)return verifyM3Bytes(supplied.data,identity,signal);
 const prefix=owner.profile.batchGraphPrefix;
 const key=prefix&&prefix+identity.sha256;
 const hit=key&&owner.budget.get(key)?.value;
 if(hit?.byteLength===identity.bytes)return hit;
 const data=await fetchM3Asset(new URL(supplied.url,globalThis.location.href),identity,signal);
 if(key)owner.budget.put(key,{value:data,byteLength:data.byteLength});
 return data;
}

// Transfer only private, one-use downloads. Inputs and the shared batch cache
// must stay readable, including when a stage must be retried on another provider.
export async function researchGraphStage(owner,supplied,identity,signal){
 if(owner.profile.workingSet?.form!=='phone'||owner.profile.workingSet.narrow!==true||
    supplied.data||owner.profile.batchGraphPrefix){
  return {model:await researchGraph(owner,supplied,identity,signal),transfer:[]};
 }
 const model=await fetchM3Asset(new URL(supplied.url,globalThis.location.href),identity,signal);
 checkAbort(signal);
 return {model,transfer:[model.buffer]};
}
