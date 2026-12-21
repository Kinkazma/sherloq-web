// One device, one phase. Only fully overwritten arrays, tensors and an
// unmapped readback can be lent again. A lease is invisible to eviction.
export function workspace(budget,totals,allocateOwned,scratch){
  const idle=new Map();
  let remove,removeHost;
  function trim(kind){
    if(kind!=='array-buffer')scratch?.trim();
    for(const [role,{value,release,kind:owner}] of idle){
      if(kind&&kind!==owner)continue;
      idle.delete(role);
      release(value);
    }
  }
  function begin(){
    if(budget&&!remove)remove=budget.registerReclaimer(()=>trim('gpu'),{
      owner:'trufor-v3',label:'strip-buffers',allocationKind:'gpu'
    });
  }
  function end(){
    remove?.();
    remove=undefined;
    removeHost?.();
    removeHost=undefined;
    trim();
  }
  function take(role,bytes,shape,allocate){
    const old=idle.get(role);
    if(old){
      idle.delete(role);
      if(old.bytes>=bytes&&old.shape===shape){
        totals.stripReuses=(totals.stripReuses??0)+1;
        totals.stripReusedBytes=(totals.stripReusedBytes??0)+bytes;
        return old.value;
      }
      old.release(old.value);
    }
    return allocate();
  }
  function give(role,value,bytes,shape,release,kind='gpu'){
    if(!remove||budget.recovering||budget.isBackingUnderPressure(kind)||idle.has(role)){
      release(value);
      return;
    }
    idle.set(role,{value,bytes,shape,release,kind});
  }
  function host(role,count){
    if(!remove)return;
    if(!Number.isSafeInteger(count)||count<=0)throw RangeError('Invalid staging area');
    if(budget.recovering||budget.isBackingUnderPressure('array-buffer')){
      trim('array-buffer');
      return;
    }
    removeHost??=budget.registerReclaimer(()=>trim('array-buffer'),{
      owner:'trufor-v3',label:'strip-arrays',allocationKind:'array-buffer'
    });
    const key='cpu:'+role;
    const slot=take(key,count*4,'f32',()=>{
      try{
        const owner=allocateOwned(Float32Array,count,{budget,owner:'trufor-v3',label:'strip-'+role});
        totals.stagingBytes=(totals.stagingBytes??0)+owner.data.byteLength;
        return owner;
      }catch(e){
        if(e?.code!=='MEMORY_LIMIT'&&e?.code!=='MEMORY_ALLOCATION')throw e;
        trim('array-buffer');
        totals.stagingRefusals=(totals.stagingRefusals??0)+1;
      }
    });
    if(!slot)return;
    let active=true;
    return {data:slot.data.subarray(0,count),release(){
      if(!active)return;
      active=false;
      give(key,slot,slot.data.byteLength,'f32',item=>item.release(),'array-buffer');
    }};
  }
  // Planning only. All idle slots still own their reservations. Lending a
  // slot removes it from this map, and a real admission can reclaim the rest.
  function readyBytes(){
    if(!remove||budget.recovering||budget.total()>budget.limit||budget.isBackingUnderPressure('gpu'))return 0;
    let count=scratch?.readyBytes()??0;
    const hostAllowed=!budget.isBackingUnderPressure('array-buffer');
    for(const item of idle.values())if(item.kind==='gpu'||hostAllowed)count+=item.bytes;
    return count;
  }
  return {begin,end,trim,take,give,host,readyBytes,get active(){return !!remove;}};
}
