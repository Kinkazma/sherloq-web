import "../../runtime-context.js?v=0.33.3";
// Adapt the existing mountPixelCache contract to its parent-owned byte stores.
// The same Asyncify syscall waits for all bounded chunks of one native I/O.
export function createWorkerCacheBridge(request,maximumTransferBytes){
 let sequence=0,closed=false,closing;const files=new Set();
 const ack=async action=>{const value=await action();if(value===false||value===0)throw value;return value;};
 // transferFactory transfers the parent's entire reply buffer. Keep at most
 // one of those admitted buffers across all files and only while useful.
 const limit=Math.min(maximumTransferBytes,1024**2);
 let epoch=0,changes=0,window,windowHits=0;
 const invalidate=()=>{window=null;return ++epoch;};
 const change=async action=>{
  invalidate();changes++;
  try{return await action();}finally{changes--;invalidate();}
 };
 return{
  createFile(){
   if(closed||closing)throw new Error('The Core cache bridge is retired.');
   const id=++sequence;let length=0,retired=false,disposal,prefix=0;
   const alive=()=>{if(closed||closing||retired||disposal)throw new Error('The Core cache file is retired.');};
   const file={get byteLength(){return length;},
    async ensureLength(next){
     alive();
     return change(async()=>{
      const reply=await request('cache-grow',{id,bytes:next});
      if(reply?.byteLength!==next)throw new Error('The parent did not acknowledge the cache extent.');
      length=next;
     });
    },
    async readInto(target,offset){
     alive();const n=target.length;
     const sequential=n>0&&window?.id===id&&offset===window.next&&n===window.step;
     if(sequential&&window.data&&offset+n<=window.start+window.data.length){
      const at=offset-window.start;target.set(window.data.subarray(at,at+n));
      window.next+=n;windowHits++;
      if(at+n===window.data.length)window.data=null;
      return n;
     }
     const token=invalidate();
     let done=0;
     while(done<n){
      const count=Math.min(maximumTransferBytes,n-done);
      // Start on the second consecutive equal-size read, within the
      // acknowledged contiguous prefix. Never anticipate sparse extents.
      const wanted=sequential&&count===n&&offset+n<=prefix?
       Math.max(n,Math.floor(Math.min(limit,prefix-offset)/n)*n):count;
      const part=await request('cache-read',{id,offset:offset+done,length:wanted});
      if(!(part.cacheBytes instanceof Uint8Array)||part.cacheBytes.length!==wanted||part.count!==wanted)
       throw new Error('The parent cache returned a different byte range.');
      target.set(part.cacheBytes.subarray(0,count),done);
      if(token===epoch&&!changes&&count===n&&part.cacheBytes.buffer instanceof ArrayBuffer&&
         part.cacheBytes.buffer.byteLength===wanted&&!disposal&&!closed&&!closing)
       window={id,start:offset,next:offset+n,step:n,data:wanted>n?part.cacheBytes:null};
      done+=count;
     }
     return done;
    },
    async write(source,offset){
     alive();
     return change(async()=>{
      let done=0;
      try{
       while(done<source.length){
        const bytes=source.slice(done,done+Math.min(maximumTransferBytes,source.length-done)),count=bytes.length;
        const result=await request('cache-write',{id,offset:offset+done,length:count,bytes},[bytes.buffer]);
        if(result.count!==count)throw new Error('The parent cache accepted an incomplete byte range.');
        if(offset+done<=prefix)prefix=Math.max(prefix,offset+done+count);
        done+=count;
       }
       return done;
      }catch(error){prefix=Math.min(prefix,offset+done);throw error;}
     });
    },
    async flush(){
     alive();
     return change(async()=>{
      const reply=await request('cache-flush',{id});
      if(reply?.flushed!==true)throw new Error('The parent did not acknowledge its cache flush.');
     });
    },
    dispose(){
     if(retired)return Promise.resolve();if(disposal)return disposal;
     const task=change(async()=>{
      const reply=await request('cache-retire',{id});
      if(reply?.retired!==true)throw new Error('The parent did not acknowledge its cache retirement.');
      retired=true;files.delete(file);
     });
     disposal=task;task.catch(()=>{if(disposal===task)disposal=null;});return task;
    },
   };files.add(file);return file;
  },
  retire:file=>ack(()=>file.dispose()),
  dispose(){if(closed)return Promise.resolve();if(closing)return closing;invalidate();const task=(async()=>{for(const file of [...files])await ack(()=>file.dispose());closed=true;})();closing=task;task.catch(()=>{if(closing===task)closing=null;});return task;},
  metrics:()=>({remoteParentBacking:true,openFiles:files.size,createdFiles:sequence,maximumTransferBytes,
   heldReadBytes:window?.data?.byteLength??0,windowHits}),
 };
}
