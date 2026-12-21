import "../../runtime-context.js?v=0.33.3";
import {wasmAllocationFailure} from './allocation.js';
import {EngineError,requireValue} from './errors.js';
// Inclus dans pca-stream-math.js uniquement sur le montage privé demandé.
const pcaSimdOwners=new WeakMap();
function openPcaExtrema(module){
  if(typeof atob!=='function'||typeof WebAssembly.validate!=='function')return {reason:'simd-unavailable'};
  const memory=module.pcaLinearMemory;
  if(!(memory instanceof WebAssembly.Memory)||module.HEAPU8.buffer!==memory.buffer)
    return {reason:'linear-memory-unavailable'};
  if(pcaSimdOwners.has(memory))return pcaSimdOwners.get(memory);
  const bytes=Uint8Array.from(atob('AGFzbQEAAAABBwFgA39/fwACDwEDZW52Bm1lbW9yeQIAAQMDAgAABxUCB3JlZHVjZTEAAAdyZWR1Y2UzAAEK6QgCkAMDAnsDfwR7AkACQCABQQJPDQD9DAAAAAAAAPD/AAAAAAAA8P8hA/0MAAAAAAAA8H8AAAAAAADwfyEEDAEL/QwAAAAAAADwfwAAAAAAAPB/IQT9DAAAAAAAAPD/AAAAAAAA8P8hAwJAIAFBfmoiBUEBdkEBakEDcSIGRQ0AA0AgACIHQRBqIQAgAUF+aiEBIAMgB/0AAAAiCP31ASEDIAQgCP30ASEEIAZBf2oiBg0ACwsgBUEGSQ0AA0AgAyAA/QAAACII/fUBIABBEGr9AAAAIgn99QEgAEEgav0AAAAiCv31ASAAQTBq/QAAACIL/fUBIQMgBCAI/fQBIAn99AEgCv30ASAL/fQBIQQgAEHAAGohACABQXhqIgFBAUsNAAsLAkAgAUUNACADIAD9CgAAIgj99QEhAyAEIAj99AEhBAsgAiAEIAQgBP0NCAkKCwwNDg8AAQIDBAUGB/30ASADIAMgA/0NCAkKCwwNDg8AAQIDBAUGB/31Af0NAAECAwQFBgcQERITFBUWF/0LAAAL1AUDBnsBfwN7AkACQCABQQJPDQD9DAAAAAAAAPB/AAAAAAAA8H8hA/0MAAAAAAAA8P8AAAAAAADw/yEE/QwAAAAAAADw/wAAAAAAAPD/IgUhBv0MAAAAAAAA8H8AAAAAAADwfyIHIQgMAQsCQAJAIAFBfmoiCUECcUUNAP0MAAAAAAAA8H8AAAAAAADwfyIDIQggAyEH/QwAAAAAAADw/wAAAAAAAPD/IgohCyAKIQwMAQsgAP0AACAhByAA/QAAECEIIAD9AAAAIQMgAEEwaiEAIAkhASADIQogCCELIAchDAsgAyEEIAghBiAHIQUgCUECSQ0AIAohBCALIQYgDCEFA0AgBCAA/QAAACIK/fUBIABBMGr9AAAAIgv99QEhBCADIAr99AEgC/30ASEDIAUgAEEgav0AAAAiCv31ASAAQdAAav0AAAAiC/31ASEFIAcgCv30ASAL/fQBIQcgBiAAQRBq/QAAACIK/fUBIABBwABq/QAAACIL/fUBIQYgCCAK/fQBIAv99AEhCCAAQeAAaiEAIAFBfGoiAUEBSw0ACwsCQCABRQ0AIAQgAP0AAAAiCv31ASEEIAMgCv30ASEDIAUgCiAA/QoAECIL/Q0ICQoLDA0ODxAREhMUFRYXIgz99QEhBSAHIAz99AEhByAGIAsgCv0NAAECAwQFBgcQERITFBUWFyIK/fUBIQYgCCAK/fQBIQgLIAIgCCAHIAf9DQgJCgsMDQ4PCAkKCwwNDg/99AEgBiAFIAX9DQgJCgsMDQ4PCAkKCwwNDg/99QH9DQABAgMEBQYHEBESExQVFhf9CwAgIAIgAyAIIAf9DQgJCgsMDQ4PEBESExQVFhf99AEiByAEIAYgBf0NCAkKCwwNDg8QERITFBUWF/31ASIF/Q0ICQoLDA0ODxgZGhscHR4f/QsAECACIAcgBf0NAAECAwQFBgcQERITFBUWF/0LAAAL'),c=>c.charCodeAt(0));
  if(!WebAssembly.validate(bytes))return {reason:'simd-unavailable'};
  try{
    const compiled=new WebAssembly.Module(bytes);
    const {exports}=new WebAssembly.Instance(compiled,{env:{memory}});
    const owner={exports};
    pcaSimdOwners.set(memory,owner);
    return owner;
  }catch(error){
    if(error instanceof WebAssembly.LinkError)return {reason:'memory-link'};
    if(error instanceof WebAssembly.CompileError)return {reason:'simd-compilation'};
    throw error;
  }
}

function pcaExtrema(module){
  const {exports,reason}=openPcaExtrema(module);
  let folded=false;
  const metrics={simdBlocks:0,scalarBlocks:0,simdPixels:0,borrowedBytes:0,fallback:reason??null};
  return {
    get folded(){return folded;},
    get metrics(){return {...metrics};},
    fold(values,outputBytes,arrays,inputs,limits){
      folded=false;
      if(!exports){metrics.scalarBlocks++;return;}
      const channels=limits.length/2,n=arrays[0].length/3;
      const last=inputs.length-1,temporary=inputs[last],room=arrays[last].byteLength;
      const bytes=channels*16,heap=module.HEAPU8;
      if(!(limits instanceof Float64Array)||![1,3].includes(channels)||
         !Number.isSafeInteger(n)||n<0||n>262144||outputBytes!==n*channels*8||
         heap.buffer!==module.pcaLinearMemory.buffer||temporary%8||values%8||
         temporary+room>heap.length||values+outputBytes>heap.length||
         (values<temporary+room&&temporary<values+outputBytes))throw Error('PCA extrema range');
      // Direct projection borrows the disposable copy of the model. A cached
      // projection borrows its already consumed RGB copy, never the live model.
      if(room<bytes){metrics.scalarBlocks++;metrics.fallback='short-cached-input';return;}
      const reduce=channels===1?exports.reduce1:exports.reduce3;
      reduce(values,n,temporary);
      const local=new Float64Array(heap.buffer,temporary,channels*2);
      for(let i=0;i<local.length;i+=2){
        limits[i]=Math.min(limits[i],local[i]);
        limits[i+1]=Math.max(limits[i+1],local[i+1]);
      }
      metrics.simdBlocks++;
      metrics.simdPixels+=n;
      metrics.borrowedBytes=Math.max(metrics.borrowedBytes,bytes);
      folded=true;
    }
  };
}

let ready,pending;
export const pcaStreamHeapBytes=()=>ready?.HEAPU8.byteLength??0;
export async function pcaStreamMath(options){
 pending??=import('../vendor/pca-stream/pca-stream.js').then(({default:create})=>create());
 try{ready=await pending;}catch(error){pending=null;throw error;}const m=ready;
 const extrema=options?.simdPca===true?pcaExtrema(m):null;
 function call(arrays,outputBytes,run,Type,limits){
  const pointers=[];
  const alloc=n=>{const p=m._malloc(Math.max(1,n));if(!p)throw wasmAllocationFailure(m,'PCA block allocation failed.',Math.max(1,n));pointers.push(p);return p;};
  try{const inputs=arrays.map(a=>{const p=alloc(a.byteLength);m.HEAPU8.set(new Uint8Array(a.buffer,a.byteOffset,a.byteLength),p);return p;});const out=alloc(outputBytes);run(inputs,out);if(limits)extrema?.fold(out,outputBytes,arrays,inputs,limits);return new Type(m.HEAPU8.buffer.slice(out,out+outputBytes));}finally{for(const p of pointers)m._free(p);}
 }
 const rgb=a=>requireValue((a instanceof Uint8Array||a instanceof Uint16Array)&&a.length%3===0&&a.length<=3*262144,'Invalid PCA pixel block.');
 return {
  mean(bytes,sums){rgb(bytes);return call([bytes,sums],24,([src,sum],out)=>{(bytes instanceof Uint16Array?m._pca_stream_mean16:m._pca_stream_mean)(src,bytes.length/3,sum);m.HEAPU8.copyWithin(out,sum,sum+24);},Float64Array);},
  covariance(bytes,mean,cov){rgb(bytes);return call([bytes,mean,cov],72,([src,mu,c],out)=>{(bytes instanceof Uint16Array?m._pca_stream_cov16:m._pca_stream_cov)(src,bytes.length/3,mu,c);m.HEAPU8.copyWithin(out,c,c+72);},Float64Array);},
  covarianceRange(bytes,mean,cov,first,last){rgb(bytes);requireValue(Number.isInteger(first)&&Number.isInteger(last)&&first>=0&&last<=6&&first<last,'Invalid covariance entry range.');return call([bytes,mean,cov],72,([src,mu,c],out)=>{(bytes instanceof Uint16Array?m._pca_stream_cov_range16:m._pca_stream_cov_range)(src,bytes.length/3,mu,c,first,last);m.HEAPU8.copyWithin(out,c,c+72);},Float64Array);},
  finish(mean,cov,total){return call([mean,cov],120,([mu,c],out)=>m._pca_stream_finish(mu,c,total,out),Float64Array);},
  extrema,
  project(bytes,basis,component,mode,limits){rgb(bytes);const channels=mode===2?3:1;return call([bytes,basis],bytes.length/3*channels*8,([src,model],out)=>(bytes instanceof Uint16Array?m._pca_stream_project16:m._pca_stream_project)(src,bytes.length/3,model,component,mode,out),Float64Array,limits);},
  projector(basis,component,{inputDepth=8}={}){
   requireValue(inputDepth===8||inputDepth===16,'Invalid PCA projector input depth.');
   requireValue(basis instanceof Float64Array&&basis.length===15&&Number.isInteger(component)&&component>=0&&component<3,'Invalid cached PCA projector.');
   const pointers=[],entries=131072,keyBytes=inputDepth===16?8:4;let hits=0,misses=0,closed=false;
   const alloc=n=>{const p=m._malloc(n);if(!p)throw wasmAllocationFailure(m,'PCA projector cache allocation failed.',n);pointers.push(p);return p;};
   try{
    const model=alloc(120),keys=alloc(entries*keyBytes),values=alloc(entries*8),stats=alloc(8);m.HEAPU8.set(new Uint8Array(basis.buffer,basis.byteOffset,120),model);m.HEAPU8.fill(0,keys,keys+entries*keyBytes);
    return {project(bytes,limits){requireValue(!closed,'PCA projector is closed.');rgb(bytes);requireValue((bytes instanceof Uint16Array?16:8)===inputDepth,'PCA cached projector type changed.');const out=call([bytes],bytes.length/3*8,([src],out)=>(inputDepth===16?m._pca_stream_project_cached16:m._pca_stream_project_cached)(src,bytes.length/3,model,component,keys,values,stats,out),Float64Array,limits);const counters=new Uint32Array(m.HEAPU8.buffer,stats,2);hits+=counters[0];misses+=counters[1];return out;},get metrics(){return {entries,hits,misses,bytes:entries*(keyBytes+8)+128,...(inputDepth===16?{inputDepth:16,keyBits:48}:{})};},dispose(){if(closed)return;closed=true;for(const p of pointers)m._free(p);}};
   }catch(error){for(const p of pointers)m._free(p);throw error;}
  },
  normalize(raw,channels,limits,total,invert,{outputDepth=8}={}){requireValue(outputDepth===8||outputDepth===16,'Invalid PCA output depth.');const Type=outputDepth===16?Uint16Array:Uint8Array;return call([raw,limits],raw.length/channels*3*Type.BYTES_PER_ELEMENT,([src,range],out)=>(outputDepth===16?m._pca_stream_normalize16:m._pca_stream_normalize)(src,raw.length/channels,channels,range,total,+invert,out),Type);},
  lut(histogram,total,{outputDepth=8}={}){requireValue(outputDepth===8||outputDepth===16,'Invalid PCA LUT depth.');const Type=outputDepth===16?Uint16Array:Uint8Array,count=3*(outputDepth===16?65536:256);if(outputDepth===16)requireValue(histogram instanceof Float64Array&&histogram.length===count,'Complete16-bit PCA histogram required.');return call([histogram],count*Type.BYTES_PER_ELEMENT,([hist],out)=>(outputDepth===16?m._pca_stream_lut16:m._pca_stream_lut)(hist,total,out),Type);},
 };
}
