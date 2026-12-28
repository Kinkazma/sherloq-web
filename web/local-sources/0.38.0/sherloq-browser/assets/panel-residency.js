// Keep the actual output owner. The visible canvas is only a disposable view
// of it. Inline arrays or previews without a reader are not substituted.
const bytesPerPixel={rgb8:3,rgb16:6,rgba8:4,mask8:1,flags8:1,float32:4,float64:8,int32:4};
function estimate(output,display){
 const values=[output?.surface,...['planeSurfaces','rgbSurfaces','maskSurfaces','flagSurfaces']
  .flatMap(key=>Object.values(output?.[key]??{}))];
 const ids=new Set();
 let total=0;
 for(const d of values){
  if(!d?.id||ids.has(d.id)||d.storage==='temporary')continue;
  ids.add(d.id);total+=(d.width*d.height||0)*(bytesPerPixel[d.format]??1);
 }
 return total||(display?.width*display?.height||0)*3;
}

export function createPanelResidency({read,cache,canvas,redraw,ela,prepare,onRestore}){
 let cold=null,pending,restoring,yielded=false,dropped=false,restoreStarted=null,restoreMs=0;
 let away=false,pageTrim;
 const pageReaders=new WeakSet();
 const ownerOf=s=>s.result??s.output??s.meta;
 const canDropPages=s=>pageReaders.has(ownerOf(s));
 function hidden(){away=true;restoreStarted=null;}
 // The independent ELA reader is financed by the page, not by the
 // Original. Before waking it, also return surplus from dormant children.
 const needsLoan=s=>s.allowance?.sleeping||s.ela&&s.mayParkConsumer;
 function visible(){
  const retry=away&&read().result?.retryFailedDisplay?.(),scene=read().scene;
  away=false;
  if(restoring||!retry&&!cold&&!pending&&!dropped&&!yielded&&!scene?.sleeping)return;
  dropped=yielded=false;
  cold=null;restoreStarted={start:performance.now(),surface:read().result};
  // Let the workspace finish hiding the former tab before transferring
  // its loan. An in-flight move must settle before the first read.
  const owner=read();
  if(pending||needsLoan(owner)||scene?.sleeping){
   restoring=Promise.resolve(pending).catch(()=>{}).then(()=>{
    const next=read();
    if(next.visible&&next.result===owner.result&&(needsLoan(next)||scene?.sleeping))return prepare('restore');
   }).then(()=>{
    const live=()=>{
     const now=read();
     return now.visible&&now.scene===scene&&now.result===owner.result&&now.revision===owner.revision;
    };
    if(scene?.sleeping&&live())return scene.resume(live);
   }).finally(()=>{restoring=null;redraw();});
   void restoring.catch(()=>{});
  }else redraw();
 }
 // A report and the old photo can coexist while the remote presentation
 // is still in flight. A failed read is terminal for this visit, not work.
 function waitingForFrame(surface,presented){
  return !!(surface&&!surface.previewOnly&&!surface.displayFailed&&
    (presented!==surface||!canvas.width||!canvas.height||restoring));
 }
 function painted(){
  if(restoreStarted===null)return;
  const {start,surface}=restoreStarted;restoreStarted=null;
  if(surface!==read().result)return;
  restoreMs=performance.now()-start;
  try{onRestore?.(restoreMs);}catch{}
 }
 function state(){
  const s=read(),{result,meta,output,source,client}=s;
  const allowance=s.allowance,hidden=cold?.has(result??output??meta);
  const cost=output?.metrics??meta?.metrics;
  const value=output??meta,bytes=estimate(value,result),scene=s.scene?.snapshot();
  // 7C exposes three readers of one shared computation, not three banks.
  const shared=result===source||value?.data?.version==='7C';
  return {
   ready:!!(s.valid&&(result||output||meta)&&(!hidden||allowance&&!allowance.sleeping)),
   demandBytes:Math.max((source?.width*source?.height||0)*4,cost?.memory?.peakAccountedBytes||cost?.peakAccountedBytes||0),
   bytes:hidden?0:bytes,sharedBytes:shared?bytes:0,
   sceneBytes:scene?.bytes??0,sceneState:scene,
   displayBytes:(scene?.bytes??0)+(!dropped&&result!==source&&result?.discardDisplayCache?cache.bytes+canvas.width*canvas.height*4:0),
   creditBytes:allowance&&!allowance.sleeping?allowance.held:0,
   idleGraphBytes:s.valid&&!s.visible&&allowance?.sleeping?allowance.idleGraphBytes:0,
   idleGraphCostMs:allowance?.idleGraphCostMs,
   computeMs:cost?.totalMs??cost?.durationMs??cost?.elapsedMs??0,restoreMs
  };
 }
 // Evict only the projection on screen. No interaction with the source,
 // analysis, numerical arrays, export owners or storage. An active preview
 // or an in-flight transition can decline.
 function dropFrame(before){
  if(dropped||before.visible||before.result===before.source)return 0;
  const start=cache.bytes;
  if(!before.result?.discardDisplayCache?.())return 0;
  const bytes=start-cache.bytes+canvas.width*canvas.height*4;
  canvas.width=canvas.height=0;dropped=true;
  return bytes;
 }
 function trimDisplay(current){
  if(pending||restoring||!current())return 0;
  const before=read();
  if(!before.valid)return 0;
  const bytes=dropFrame(before);
  // Keep the most recent viewports warm. A colder frame may also have
  // clean IndexedDB pages in its own worker. Never wake a sleeping worker
  // just to trim them or request a new write on a display-only departure.
  if(bytes&&canDropPages(before)&&!before.allowance?.sleeping&&!(before.ela&&before.mayParkConsumer)){
   pageTrim=cool({current,targetBytes:0});
   void pageTrim?.catch(()=>{});
  }
  return bytes;
 }
 // A pressure request can originate in the Original client's queue.
 // Do not wait on any panel queue or a graph that has started waking up.
 function trimGraphs({current,cacheTargetBytes}){
  if(pending||restoring||!current())return;
  const before={...read()};
  if(!before.valid||before.visible||!before.allowance?.sleeping)return;
  const stillIdle=()=>{
   const now=read();
   return current()&&now.valid&&!now.visible&&now.client===before.client&&now.revision===before.revision&&
    now.result===before.result&&now.source===before.source&&now.output===before.output;
  };
  return before.client?.trimGraphs?.({current:stillIdle,cacheTargetBytes});
 }
 function cool({current,targetBytes,deferStorage=false}){
  if(pending&&(pending!==pageTrim||targetBytes===0||deferStorage))return pending;
  const before={...read()};
  const valid=()=>{
   if(!current())return false;
   const now=read();
   return now.valid&&now.result===before.result&&now.client===before.client&&now.source===before.source&&
     now.meta===before.meta&&now.output===before.output&&now.revision===before.revision;
  };
  if(!before.valid||!valid())return;
  // A concurrent calculation may ask for a real move while the page-only
  // trim is finishing. Recheck the exact owner before admitting that move.
  if(pending)return pending.then(()=>valid()?cool({current,targetBytes,deferStorage}):undefined);
  const run=async()=>{
   let receipt;
   try{
    const requested=deferStorage?0:targetBytes;
    if(deferStorage&&!before.allowance)receipt={deferred:true};
    else if(before.client)receipt=await before.client.coolResults?.({targetBytes:requested,current:valid});
    else if(before.ela)receipt=await ela(requested);
   }catch(error){receipt={failures:[error?.code||error?.name||'STORAGE_ERROR']};}
   if(receipt?.hasReadCache&&valid()){
    const owner=ownerOf(before);
    if(owner&&typeof owner==='object')pageReaders.add(owner);
   }
   if(receipt?.creditBytes>0&&valid())yielded=true;
   // A concurrent return, edit, close or export supersedes this attempt.
   // Migrated handles are still live. The new view must keep its canvas.
   if(!valid()||!receipt||receipt.parked===false||targetBytes===0)return receipt;
   let displayBytes=dropFrame(before);
   if(before.scene&&!before.visible){
    try{displayBytes+=await before.scene.park()||0;}
    catch(error){return {...receipt,displayBytes,failures:[...(receipt.failures??[]),error?.code||'DISPLAY_ERROR']};}
   }
   if(!deferStorage&&!receipt.busy&&!receipt.unavailable&&!receipt.failures?.length&&targetBytes===undefined)
    cold=new WeakSet([before.result??before.output??before.meta].filter(x=>x&&typeof x==='object'));
   return {...receipt,displayBytes};
  };
  const task=run().finally(()=>{if(pending===task)pending=null;if(pageTrim===task)pageTrim=null;});
  pending=task;
  return task;
 }
 async function afterExport(){
  const s=read();
  if(!s.visible&&s.mayParkConsumer&&s.valid&&s.ela&&!s.allowance)
   await cool({targetBytes:1,current:()=>!read().visible});
  else if(!s.visible&&!s.allowance?.sleeping&&(s.allowance||canDropPages(s)))
   await cool({targetBytes:0,current:()=>!read().visible});
 }
 return {state,visible,hidden,painted,waitingForFrame,cool,trimDisplay,trimGraphs,afterExport,get restoring(){return !!restoring;}};
}
