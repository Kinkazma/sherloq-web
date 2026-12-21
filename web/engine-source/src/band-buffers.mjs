// One serial band loop. The borrowed set is invisible to the budget's
// reclaimer until the caller has unmapped, drained and checked both scopes.
// Only the two six-buffer kernels opt in. No published output lives here.
const maximum = 3 * 8 * 1024 ** 2 + 40;
export function bandBuffers(budget,owner){
  let idle,remove;
  const pressure=()=>budget.recovering||budget.isBackingUnderPressure?.('gpu')||
    budget.isBackingUnderPressure?.('gpu-mapped')||budget.total()>budget.limit;

  function clear(){
    if(!idle)return;
    // Keep ownership on failure. A subsequent cleanup can finish the
    // remaining entries, but no partially retired set may be reused.
    idle.retiring=true;
    for(const entry of idle.entries){
      if(!entry.destroyed){entry.buffer.destroy();entry.destroyed=true;}
      if(!entry.backingRetired){
        entry.retiredBytes=entry.release?.();
        entry.backingRetired=true;
      }
      if(!entry.notified){
        if(entry.retiredBytes!==0)budget.notifyBackingRelease?.('gpu',entry.retiredBytes??entry.bytes);
        entry.notified=true;
      }
    }
    idle.credit();
    idle=undefined;
    remove?.();
    remove=undefined;
  }
  function match(device,key){
    if(idle&&(idle.retiring||idle.device!==device||idle.key!==key||pressure()))clear();
  }
  function take(device,key,workspace,reserve){
    match(device,key);
    if(idle&&budget.total()+workspace-idle.credit.bytes>budget.limit)clear();
    // No gap and no double debit. The retained grant covers only real
    // GPU buffers. Staging, mapping, outputs and the lease are per band.
    const grant=reserve(workspace-(idle?.credit.bytes??0));
    const entries=idle?.entries??[],reused=!!idle;
    let credit=idle?.credit,index=0;
    idle=undefined;
    remove?.();
    remove=undefined;
    const release=()=>{grant();credit?.();};
    release.split=bytes=>grant.split(bytes);
    return {
      entries,reused,release,
      next(bytes,usage){
        const entry=entries[index++];
        if(!entry||entry.bytes!==bytes||entry.usage!==usage)throw Error('Different GPU band layout');
        return entry.buffer;
      },
      keep(){
        if(idle||entries.length!==6||(reused&&index!==6)||!grant.split||
           !budget.registerReclaimer||pressure()||entries.some(e=>e.buffer.mapState!=='unmapped'))return false;
        const bytes=entries.reduce((n,e)=>n+e.bytes,0);
        if(bytes>maximum||bytes>(credit??grant).bytes)return false;
        remove=budget.registerReclaimer(clear,{allocationKind:'gpu',owner,label:'band-buffers'});
        idle={device,key,entries,credit:credit??grant.split(bytes)};
        credit=undefined;
        return true;
      }
    };
  }
  return {take,clear,match,get bytes(){
    if(idle&&pressure())clear();
    return idle?.credit.bytes??0;
  }};
}
