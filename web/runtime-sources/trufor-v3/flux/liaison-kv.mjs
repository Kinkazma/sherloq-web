// The pinned ORT provider inserts CopyKVCache even for dense, already
// contiguous K/V without a past. Fold only a proven identity immediately
// consumed by the recognised FlashAttention in the SAME compute pass.
// Descriptors or pipelines outside that contract take the native dispatch.
const devices=new WeakMap(),passes=new WeakMap();

export function directKeys(device,inputs,ledger,scratch,stream){
  const [query,key,value]=inputs;
  if(inputs.length!==3||!key?.dims||!value?.dims)return;
  const [batch,heads,length,depth]=key.dims,bytes=heads*length*depth*4;
  if(batch!==1||key.dims.length!==4||!Number.isSafeInteger(bytes)||
     key.dims.join('/')!==value.dims.join('/')||depth!==(heads===1?48:64)||
     ![1,2,5,8].includes(heads)||query.dims.length!==3||query.dims[0]!==1||
     query.dims[2]!==heads*64||query.dims[1]<32||bytes<=query.size*4||
     key.gpuBuffer.size!==bytes||value.gpuBuffer.size!==bytes)return;
  const run={device,stream,ledger,scratch,heads,bytes,queries:query.dims[1],k:key.gpuBuffer,v:value.gpuBuffer,
    groups:new WeakMap(),uses:new WeakMap()};
  devices.set(device,run);
  return ()=>{
    devices.delete(device);
    // At most the two omitted bindings. Any other recorded use preserves
    // the normal reset. No resources are shared across runs or shapes.
    if(run.skipped?.every(b=>run.uses.get(b)===2))scratch.untouched(...run.skipped);
  };
}

export function groupV3(device,desc){
  const group=device.createBindGroup(desc);
  const run=devices.get(device);
  if(!run)return group;
  for(const entry of desc.entries){
    const b=entry.resource?.buffer;
    if(b?.size===run.bytes)run.uses.set(b,(run.uses.get(b)??0)+1);
  }
  if(desc.entries.length===5&&desc.entries.every(({binding,resource:r},i)=>
      binding===i&&r?.buffer&&!(r.offset??0)&&(r.size??r.buffer.size)===r.buffer.size))
    run.groups.set(group,{run,desc});
  return group;
}

// In the common case the two ORT temporary buffers stay untouched. Keep
// their original budget charge. They cannot alias another tensor or job.
function match(pair,info,group){
  const {run,kOut,vOut}=pair;
  if(info?.heads!==run.heads||group?.run!==run)return false;
  const [q,k,v,o]=group.desc.entries.map(e=>e.resource.buffer);
  return k===kOut&&v===vOut&&run.uses.get(k)===2&&run.uses.get(v)===2&&
    q.size===run.queries*run.heads*(run.heads===1?48:64)*4&&
    o.size===q.size;
}

export function selectV3(pass,pipeline,info){
  const previous=passes.get(pass);
  if(previous?.pending){
    if(info?.heads===previous.run.heads&&info.device===previous.run.device&&!previous.next){
      previous.next={pipeline,info};
      return;
    }
    flushV3(pass);
  }
  pass.setPipeline(pipeline);
  if(info?.copy&&devices.has(info.device))passes.set(pass,{run:devices.get(info.device)});
  else passes.delete(pass);
}

export function flushV3(pass){
  const pair=passes.get(pass);
  if(!pair)return;
  passes.delete(pass);
  if(pair.pending)pass.dispatchWorkgroups(...pair.pending);
  if(pair.next)pass.setPipeline(pair.next.pipeline);
  if(pair.consumer)pass.setBindGroup(0,pair.consumer);
}

export function setGroupV3(pass,index,group){
  const pair=passes.get(pass);
  if(pair){
    const data=pair.run.groups.get(group);
    if(pair.pending){
      if(index===0&&!pair.consumer&&pair.next&&match(pair,pair.next.info,data)){
        pair.consumer=group;
        return;
      }
      flushV3(pass);
    }else if(!index&&data?.run===pair.run){
      pair.buffers=data.desc.entries.map(e=>e.resource.buffer);
    }else passes.delete(pass);
  }
  pass.setBindGroup(index,group);
}

export function dispatchDirect(pass,info,x,y,z){
  const pair=passes.get(pass);
  if(!pair)return false;
  const {run,next,consumer,kOut,vOut}=pair;
  const data=run.groups.get(consumer);
  if(!consumer||next?.info!==info||!match(pair,info,data)||y!==1||z!==1||
      x!==Math.ceil(run.queries/128)*run.heads){
    flushV3(pass);
    return false;
  }
  const entries=data.desc.entries.slice();
  entries[1]={binding:1,resource:{buffer:run.k}};
  entries[2]={binding:2,resource:{buffer:run.v}};
  const direct=run.device.createBindGroup({...data.desc,entries});
  const slices=info.lanes===8&&run.stream?.slices;
  if(slices)slices.dispatch(pass,entries,x);
  // Restore the five original bindings even if the provider reuses this
  // pipeline for a subsequent dispatch without another setPipeline call.
  pass.setPipeline(next.pipeline);
  pass.setBindGroup(0,direct);
  if(!slices)pass.dispatchWorkgroups(x,y,info.lanes);
  passes.delete(pass);
  run.skipped=[kOut,vOut];
  const t=run.ledger;
  t.directKeyPairs=(t.directKeyPairs??0)+1;
  t.directKeyBytes=(t.directKeyBytes??0)+2*run.bytes;
  return true;
}

export function deferCopy(pass,x,y,z){
  const pair=passes.get(pass);
  if(!pair)return false;
  if(!pair.pending&&pair.buffers&&y===1&&z===1){
    const [k,v,a,b]=pair.buffers,{run}=pair;
    if(k===run.k&&v===run.v&&a.size===run.bytes&&b.size===run.bytes&&
       new Set([k,v,a,b]).size===4&&x===Math.ceil(run.bytes/(16*64))){
      pair.kOut=a;
      pair.vOut=b;
      pair.pending=[x,y,z];
      return true;
    }
  }
  flushV3(pass);
  return false;
}
