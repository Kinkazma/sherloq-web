// One verified graph per host. A windowed host owns its own temporary file,
// independent of the current analysis, failed GPUDevice and rendered result.
import {createSHA256} from '../../unified-engine/vendor/hash-wasm/hashes.js';
import {checkAbort} from '../../unified-engine/src/errors.js';
import {createTemporarySession} from '../../unified-engine/src/temporary-storage.js';
import {assemble} from './assembly.mjs';
import {fragments,sourceSha256} from './plan.mjs';

export const names=Object.keys(fragments);
function length(name){
  const [head,ranges]=fragments[name];
  return ranges.reduce((n,[,size])=>n+size,Math.ceil(head.length*3/4));
}
export const largestFragment=Math.max(...names.map(length));

const pageBytes=1024**2;

async function transfer(url,size,store,budget,signal,onProgress){
  const {hash}=store;
  const response=await fetch(url,{signal});
  if(!response.ok||!response.body)throw Error('Missing TruFor Mini2-P graph');
  const reader=response.body.getReader();
  let release;
  try{
    // IndexedDB updates a complete page for each write. Coalesce arbitrary
    // response chunks, otherwise a 64 KiB chunk can rewrite a whole MiB.
    let page,used=0,at=0,threshold=0;
    if(store.backend==='indexeddb'){
      release=budget.reserve(pageBytes);
      page=new Uint8Array(pageBytes);
    }
    hash.init();
    for(;;){
      checkAbort(signal);
      const {done,value}=await reader.read();
      if(done)break;
      if(value.byteLength>size-at)throw Error('Oversized Mini2-P graph');
      if(page){
        for(let pos=0;pos<value.byteLength;){
          const n=Math.min(pageBytes-used,value.byteLength-pos);
          page.set(value.subarray(pos,pos+n),used);
          used+=n;pos+=n;
          if(used===pageBytes){
            checkAbort(signal);
            await store.file.write(page,at+pos-used,{signal});
            used=0;
          }
        }
      }else if(store.file)await store.file.write(value,at,{signal});
      else store.data.set(value,at);
      hash.update(value);
      at+=value.byteLength;
      if(at>=threshold&&at<size){
        onProgress?.({phase:'mini2p-graph',completed:at,total:size});
        threshold=at+8*1024*1024;
      }
    }
    if(at!==size||hash.digest('hex')!==sourceSha256)throw Error('Mini2-P graph fingerprint differs');
    if(used)await store.file.write(page.subarray(0,used),at-used,{signal});
    await store.file?.flush();
  }catch(e){
    await reader.cancel().catch(()=>{});
    throw e;
  }finally{release?.();reader.releaseLock();}
}

async function clear(store){
  const {job,credit}=store;
  store.data=store.hash=store.file=store.job=store.credit=undefined;
  credit?.();
  await job?.dispose();
}

export async function loadSource(graph,budget,signal,{windowed,onProgress}={}){
  const url=new URL(graph.url,import.meta.url);
  if(url.origin!==new URL(import.meta.url).origin||graph.sha256!==sourceSha256||
      graph.bytes!==264912034)throw Error('Unexpected paged TruFor Mini2-P graph');
  const store={};
  try{
    if(windowed){
      try{
        const job=store.job=await createTemporarySession({budget,signal,pageBytes});
        store.backend=job.backend;
        store.file=await job.create(graph.bytes);
        checkAbort(signal);
      }catch(e){
        checkAbort(signal);
        // A browser may disable both private stores. Keep the CPU copy only
        // when there is credit, never bypass a failed allocation or bad read.
        if(!['STORAGE_QUOTA','STORAGE_UNAVAILABLE'].includes(e?.code)||
           budget.isBackingUnderPressure?.('array-buffer')||
           budget.limit-budget.total()<graph.bytes+largestFragment)throw e;
        await clear(store);
      }
    }
    if(!store.file){
      store.credit=budget.reserve(graph.bytes);
      store.data=new Uint8Array(graph.bytes);
      store.backend='memory';
    }
    store.hash=await createSHA256();
    await transfer(url,graph.bytes,store,budget,signal,onProgress);
    checkAbort(signal);
    return store;
  }catch(e){
    try{await clear(store);}catch(cleanup){e.cleanupError=cleanup;}
    throw e;
  }
}
export {clear as retireSource};

// The callback borrows the assembled bytes through completion of ORT.create.
// Never retain a view in the model. Recheck the fragment on every disk read.
export async function withFragment(source,name,budget,signal,stats,open,heap){
  const [head,ranges,pin]=fragments[name],raw=atob(head);
  const bytes=ranges.reduce((s,[,n])=>s+n,raw.length);
  return assemble(heap,bytes,budget,stats,async data=>{
    for(let i=0;i<raw.length;i++)data[i]=raw.charCodeAt(i);
    let offset=raw.length;
    for(const [at,n] of ranges){
      checkAbort(signal);
      if(source.file){
        await source.file.readInto(data.subarray(offset,offset+n),at,{signal});
        stats.modelReadBytes+=n;
      }else data.set(source.data.subarray(at,at+n),offset);
      offset+=n;
    }
    if(source.hash.init().update(data).digest('hex')!==pin)throw Error('Invalid Mini2-P fragment '+name);
    checkAbort(signal);
  },open);
}
