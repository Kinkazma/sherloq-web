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
const parts=[["caf7e9286256371a371b94ea8be008c76a8681793205debda6481d4961945468",67108864],["79f2ec32d2ee7d1e4469829e2118fac8334b826325eff45e7a2745b1b250a638",67108864],["3c8f2b2f85cee22115aa48504de78088b2a85b714e9ec0b4aa091eed89a60694",67108864],["51b673fcff7b8ed1dde5b80fd6e31e886c5974303aea5f8f8e85603c30f4ab3f",63522275]];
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
        throw Error('Unsupported V3 chunk range');
      }
      const reader=probe.body?.getReader();
      if(!reader)throw Error('Missing V3 chunk response');
      try{
        const byte=await reader.read();
        if(byte.done||byte.value.byteLength!==1||!(await reader.read()).done)
          throw Error('Wrong V3 chunk response');
      }finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
      response=await cache.match(address);
    }
    offset+=expected;
    if(!response?.ok||!response.body)throw Error('Missing V3 chunk');
    const reader=response.body.getReader();
    let remaining=expected,done=false;
    try{
      while(!done){
        checkAbort(signal);
        const item=await reader.read();
        done=item.done;
        if(done)break;
        remaining-=item.value.byteLength;
        if(remaining<0)throw Error('Oversized V3 chunk');
        yield item.value;
      }
    }finally{
      if(!done)await reader.cancel().catch(()=>{});
      reader.releaseLock();
    }
    if(remaining!==0)throw Error('Incomplete V3 chunk');
  }
}
async function* standardGraph(url,signal,provided){
  const response=provided??await fetch(url,{signal});
  if(!response.ok||!response.body)throw Error('Missing TruFor V3 graph');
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

async function transfer(url,size,store,budget,signal){
  // Read only the four public chunks for this exact model. No enumeration.
  if(store.phone&&store.file&&globalThis.caches){
    try{
      const name='sherloq-dependency-chunks-v1';
      if(await caches.has(name)){
        const cache=await caches.open(name);
        await write(cachedGraph(cache,signal,url,size),size,store,budget,signal);
        store.verifiedCache=true;
        return;
      }
    }catch(error){
      checkAbort(signal);
      if(error?.code==='MEMORY_LIMIT'||error?.code==='STORAGE_IO')throw error;
    }
  }
  await write(standardGraph(url,signal),size,store,budget,signal);
}

async function write(chunks,size,store,budget,signal){
  const {hash}=store;
  let release;
  try{
    // IndexedDB updates a complete page for each write. Coalesce arbitrary
    // response chunks, otherwise a 64 KiB chunk can rewrite a whole MiB.
    let page,used=0,at=0;
    if(store.backend==='indexeddb'){
      release=budget.reserve(pageBytes);
      page=new Uint8Array(pageBytes);
    }
    hash.init();
    for await(const value of chunks){
      checkAbort(signal);
      if(value.byteLength>size-at)throw Error('Oversized V3 graph');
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
    }
    if(at!==size||hash.digest('hex')!==sourceSha256)throw Error('V3 graph fingerprint differs');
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

export async function loadSource(graph,budget,signal,{windowed,phone=false}={}){
  const url=new URL(graph.url,import.meta.url);
  if(url.origin!==new URL(import.meta.url).origin||graph.sha256!==sourceSha256||
      graph.bytes!==264848867)throw Error('Unexpected paged TruFor V3 graph');
  const store={phone};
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
    await transfer(url,graph.bytes,store,budget,signal);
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
    if(source.hash.init().update(data).digest('hex')!==pin)throw Error('Invalid V3 fragment '+name);
    checkAbort(signal);
  },open);
}
