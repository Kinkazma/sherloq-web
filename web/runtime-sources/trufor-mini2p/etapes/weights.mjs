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

// Optional fast path for an already cached, immutable graph. A cache miss
// uses the normal resource worker. Verify the complete graph in both cases.
// Nothing from partial or damaged entries can reach the inference session.
const parts=[["fbb617c336f1db43c6690cb33d9d43e3da2e2df89154855a02bdd2fefa46fd7b",67108864],["b10e42a5a79aa852b7bca61f4b5f2c38b9ae99faf34eef26346eb83b26158764",67108864],["c2e681ee7680e943bf96a1e51e3eaa3e8b6f484249f8413252ad0a1e93578303",67108864],["26643a94b19d9988f95ff98f75bbe3f2c5a2f5733efb1bbb0df94c3d1427b072",63585442]];
async function* cachedGraph(cache,signal,url,size){
  let offset=0;
  for(const [key,expected] of parts){
    checkAbort(signal);
    const address=new URL('../../__dependency_chunks__/'+key,import.meta.url);
    let response=await cache.match(address);
    if(!response){
      // A one-byte range makes the resource worker verify and cache this
      // complete pinned chunk. No second 64 MiB response crosses the bridge.
      const probe=await fetch(url,{signal,headers:{Range:'bytes='+offset+'-'+offset}});
      if(probe.status===200&&offset===0){
        yield* standardGraph(url,signal,probe);
        return;
      }
      if(probe.status!==206||probe.headers.get('Content-Range')!=='bytes '+offset+'-'+offset+'/'+size){
        await probe.body?.cancel().catch(()=>{});
        throw Error('Unsupported Mini2-P chunk range');
      }
      const reader=probe.body?.getReader();
      if(!reader)throw Error('Missing Mini2-P chunk response');
      try{
        const byte=await reader.read();
        if(byte.done||byte.value.byteLength!==1||!(await reader.read()).done)
          throw Error('Wrong Mini2-P chunk response');
      }finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
      response=await cache.match(address);
    }
    offset+=expected;
    if(!response?.ok||!response.body)throw Error('Missing Mini2-P chunk');
    const reader=response.body.getReader();
    let remaining=expected,done=false;
    try{
      while(!done){
        checkAbort(signal);
        const item=await reader.read();
        done=item.done;
        if(done)break;
        remaining-=item.value.byteLength;
        if(remaining<0)throw Error('Oversized Mini2-P chunk');
        yield item.value;
      }
    }finally{
      if(!done)await reader.cancel().catch(()=>{});
      reader.releaseLock();
    }
    if(remaining!==0)throw Error('Incomplete Mini2-P chunk');
  }
}
async function* standardGraph(url,signal,provided){
  const response=provided??await fetch(url,{signal});
  if(!response.ok||!response.body)throw Error('Missing TruFor Mini2-P graph');
  const reader=response.body.getReader();
  let done=false;
  try{
    while(!done){
      checkAbort(signal);
      const item=await reader.read();
      done=item.done;
      if(!done)yield item.value;
    }
  }finally{
    if(!done)await reader.cancel().catch(()=>{});
    reader.releaseLock();
  }
}

async function transfer(url,size,store,budget,signal,onProgress){
  // Read only the four public chunks for this exact model. No enumeration.
  if(store.file&&globalThis.caches){
    try{
      const name='sherloq-dependency-chunks-v1';
      if(await caches.has(name)){
        const cache=await caches.open(name);
        await write(cachedGraph(cache,signal,url,size),size,store,budget,signal,onProgress);
        store.verifiedCache=true;
        return;
      }
    }catch(error){
      checkAbort(signal);
      if(error?.code==='MEMORY_LIMIT'||error?.code==='STORAGE_IO')throw error;
    }
  }
  await write(standardGraph(url,signal),size,store,budget,signal,onProgress);
}

async function write(chunks,size,store,budget,signal,onProgress){
  const {hash}=store;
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
    for await(const value of chunks){
      checkAbort(signal);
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
      // The private fetch/cache reader has yielded this chunk once. At
      // this point both the file write and the hash update have completed.
      if(value.byteOffset===0&&value.byteLength===value.buffer.byteLength&&
         value.byteLength>=65536&&typeof value.buffer.transfer==='function')
        value.buffer.transfer(0);
      if(at>=threshold&&at<size){
        onProgress?.({phase:'mini2p-graph',completed:at,total:size});
        threshold=at+8*1024*1024;
      }
    }
    if(at!==size||hash.digest('hex')!==sourceSha256)throw Error('Mini2-P graph fingerprint differs');
    if(used)await store.file.write(page.subarray(0,used),at-used,{signal});
    await store.file?.flush();
  }finally{release?.();}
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
  const [head,ranges,pin]=(source.mobilePlan??fragments)[name],raw=atob(head);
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
