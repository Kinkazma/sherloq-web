import "../../runtime-context.js?v=0.33.3";
// A DOM File may change. Cached identity belongs to captured SHA prefix states;
// later reads use certified owned buffers, never an assumed immutable File.
import {EngineError,requireValue,checkAbort,controlCheckpoint} from './errors.js';
import {allocateTypedArray} from './allocation.js';
import {buildSourcePrefixIntegrity,createSourcePrefixVerifier,readPrefixSlice} from './source-prefix-integrity.js';
let serial=0;
export function createBlobSource(blob,{budget,chunkBytes=1024**2}={}){
 requireValue(blob instanceof Blob&&budget&&Number.isSafeInteger(chunkBytes)&&chunkBytes>0,'Blob source and shared budget required.');
 const byteLength=blob.size,cachePrefix=budget.cacheNamespace?.('encoded-source-block')??'encoded-source-block-'+(++serial)+'\0';let disposed=false,digest,integrity,metadataRelease,hashing;
 // The LRU owns only opaque tickets. No other source, even one using a
 // legacy external budget, can read an entry that belongs to this image.
 const blocks=new WeakMap();
 function rememberBlock(key,bytes){
  const entry={byteLength:bytes.length};
  blocks.set(entry,bytes);budget.put?.(key,entry);
 }
 const verification={physicalReadBytes:0,physicalReadCalls:0,verifiedBlocks:0,ownedCacheHits:0,metadataBytes:0};
 const alive=()=>{if(disposed)throw new EngineError('DISPOSED','Original byte source disposed.');};
 const range=(offset,length)=>requireValue(Number.isSafeInteger(offset)&&Number.isSafeInteger(length)&&offset>=0&&length>=0&&offset<=byteLength-length,'Invalid original byte range.');
 const readRaw=async(offset,length)=>{let bytes,owned;try{({bytes,owned}=await readPrefixSlice(blob,offset,length,'original-byte-staging'));}catch(cause){if(!integrity||['MEMORY_LIMIT','MEMORY_ALLOCATION'].includes(cause?.code))throw cause;throw new EngineError('SOURCE_CHANGED','The original source changed or became unreadable during analysis.',{cause});}verification.physicalReadCalls++;verification.physicalReadBytes+=bytes.length;if(bytes.length!==length)throw new EngineError('SOURCE_CHANGED','The original source returned an unexpected end of file.');return {bytes,owned};};
 const verificationWorkspace=()=>Math.min(chunkBytes,byteLength)+1024**2;
 const api={byteLength,chunkBytes,
  // A placement hint only. Reads still check every block ticket or verify
  // the source again after eviction. Touch the complete, private LRU range.
  hasCachedRanges(){
   alive();if(!integrity||budget.recovering)return false;
   for(let i=0;i*chunkBytes<byteLength;i++)if(!blocks.has(budget.get?.(cachePrefix+i)))return false;
   return true;
  },
  readWorkingBytes(length){alive();range(0,length);return length+(integrity&&length?verificationWorkspace():0);},
  blob(){alive();return blob;},integrity(){alive();return integrity;},verificationMetrics(){alive();return{...verification,sha256:digest??null};},
  async read(offset,length,{signal,cooperate}={}){requireValue(cooperate===undefined||typeof cooperate==='function','Invalid source transfer cooperation.');alive();range(offset,length);checkAbort(signal);const free=budget.reserve(length);let backing,bytes,work;
   try{if(!integrity)({bytes}=await readRaw(offset,length));else{bytes=allocateTypedArray(Uint8Array,length,{label:'verified-original-range'});let verifier;const end=offset+length;
    for(let index=Math.floor(offset/chunkBytes);length&&index*chunkBytes<end;index++){checkAbort(signal);await (cooperate??controlCheckpoint)(signal);alive();checkAbort(signal);const start=index*chunkBytes,n=Math.min(chunkBytes,byteLength-start),key=cachePrefix+index;let block=blocks.get(budget.get?.(key));
     if(block){verification.ownedCacheHits++;}else{work??=budget.reserve(verificationWorkspace());const slice=await readRaw(start,n);block=slice.bytes;alive();checkAbort(signal);verifier??=await createSourcePrefixVerifier(integrity);alive();checkAbort(signal);verifier.verifyBlock(index,block);verification.verifiedBlocks++;if(slice.owned&&!budget.recovering)rememberBlock(key,block);}
     const a=Math.max(offset,start),b=Math.min(end,start+n);bytes.set(block.subarray(a-start,b-start),a-offset);
    }
   }alive();checkAbort(signal);backing=budget.registerBacking?.('array-buffer',length,{owner:'source',label:'original-byte-staging'});let closed=false;const result={bytes,release(){if(closed)return;closed=true;result.bytes=null;bytes=null;backing?.();backing=null;free();budget.notifyBackingRelease?.('array-buffer',length);}};return result;}
   catch(error){bytes=null;backing?.();if(backing)budget.notifyBackingRelease?.('array-buffer',length);free();throw error;}finally{work?.();}
  },
  async visit(visitor,{signal,offset=0,length=byteLength-offset,cooperate}={}){alive();range(offset,length);for(let at=offset;at<offset+length;at+=chunkBytes){await (cooperate??controlCheckpoint)(signal);const part=await api.read(at,Math.min(chunkBytes,offset+length-at),{signal,cooperate});try{await visitor(part.bytes,at);checkAbort(signal);}finally{part.release();}}},
  async adoptIntegrity(manifest,{signal}={}){alive();checkAbort(signal);requireValue(!integrity&&!hashing&&manifest?.byteLength===byteLength,'Original source identity cannot be replaced.');const free=budget.reserve(manifest.states?.byteLength??0);try{await createSourcePrefixVerifier(manifest);alive();checkAbort(signal);if(budget.retain){free();budget.retain(manifest.states.byteLength);metadataRelease=()=>{budget.retained-=manifest.states.byteLength;};}else metadataRelease=free;integrity=manifest;digest=manifest.sha256;verification.metadataBytes=manifest.states.byteLength;}catch(error){free();throw error;}},
  async sha256({signal,onProgress,cacheForDecode=false}={}){
   alive();checkAbort(signal);if(digest)return digest;if(hashing)return hashing;
   // Reuse the private ArrayBuffers just read by Blob.arrayBuffer. A read
   // through a source shim may alias caller memory: never seed from it.
   const own=cacheForDecode&&blob.slice===Blob.prototype.slice&&
    (Object.getPrototypeOf(blob)===Blob.prototype||
     typeof File==='function'&&Object.getPrototypeOf(blob)===File.prototype);
   const capacity=own&&budget.put&&budget.get&&budget.clearPrefix&&budget.total?
    Math.min(32*1024**2,Math.floor((budget.limit-budget.total())/8)):0;
   const remember=capacity>0?(offset,bytes)=>{
    alive();
    if(offset+bytes.length>capacity||budget.recovering||
     budget.total()+bytes.length>budget.limit)return;
    rememberBlock(cachePrefix+offset/chunkBytes,bytes);
   }:undefined;
   hashing=(async()=>{
    let built;
    try{
     built=await buildSourcePrefixIntegrity(blob,{chunkBytes,signal,onProgress,
      onCapturedBlock:remember,reserveMemory:n=>budget.reserve(n)});
     alive();checkAbort(signal);
     if(budget.retain){
      built.release();budget.retain(built.metadataBytes);
      metadataRelease=()=>{budget.retained-=built.metadataBytes;};
     }else metadataRelease=built.release;
     integrity=built.manifest;digest=integrity.sha256;
     verification.metadataBytes=built.metadataBytes;
     return digest;
    }catch(error){
     built?.release();if(remember)budget.clearPrefix(cachePrefix);throw error;
    }finally{hashing=null;}
   })();return hashing;
  },
  // Retire only owned verified read-cache copies. The captured encoded Blob,
  // prefix states, SHA identity and every independently copied read stay live.
  evictCachedRanges(){alive();const before=budget.cacheBytes??0;budget.clearPrefix?.(cachePrefix);return Math.max(0,before-(budget.cacheBytes??0));},
  dispose(){if(disposed)return;disposed=true;budget.clearPrefix?.(cachePrefix);metadataRelease?.();metadataRelease=null;integrity=null;digest=null;blob=null;}
 };return api;
}
