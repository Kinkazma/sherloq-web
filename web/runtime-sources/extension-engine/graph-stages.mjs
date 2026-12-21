// Read the release graph once. Weight bytes go straight to their destination,
// with only the portions preceding a later session's first read kept in JS.
const MiB=1024**2;
function ensure(ok,why){if(!ok)throw Error('ONNX transport: '+why)}
function checkedPart(item,previous,extent){
  const header=Uint8Array.from(atob(item.header),c=>c.charCodeAt(0));
  let end=0,bytes=header.length,prefix=0;
  for(const [pos,count] of item.ranges){
    ensure(Number.isSafeInteger(pos)&&Number.isSafeInteger(count)&&pos>=end&&count>0&&pos+count<=extent,'span');
    end=pos+count;bytes+=count;prefix+=Math.max(0,Math.min(previous-pos,count));
  }
  ensure(bytes===item.bytes&&end>=previous,'order');
  return {item,header,end,prefix,pos:0,span:0,write:0};
}

function deliver(part,offset,bytes){
  const spans=part.item.ranges;
  const end=offset+bytes.length;
  while(part.span<spans.length){
    const [pos,count]=spans[part.span];
    if(pos>=end)break;
    const start=Math.max(pos,offset),stop=Math.min(end,pos+count);
    ensure(stop>start&&part.target,'span offset');
    part.target.set(bytes.subarray(start-offset,stop-offset),part.write);
    part.write+=stop-start;
    if(stop<pos+count)break;
    part.span++;
  }
}

export async function graphReader(plan,asset,createSHA256,response){
  ensure(plan.sha256===asset.sha256&&plan.bytes===asset.bytes,'release identity');
  ensure(response.ok&&response.body,'response '+response.status);
  let stop=0,offset=0,next=0;
  const parts=plan.stages.map(item=>{
    const row=checkedPart(item,stop,plan.bytes);
    stop=row.end;
    return row;
  });
  const queued=parts.reduce((sum,row)=>sum+row.prefix,0);
  ensure(queued<=plan.aheadLimit&&queued<=(asset.method==='doctamper'?52:16)*MiB,'deferred weight budget');
  for(const row of parts)if(row.prefix)row.target=new Uint8Array(row.prefix);
  const original=await createSHA256();
  let reader,byob=true,slab;
  try{reader=response.body.getReader({mode:'byob'})}
  catch(error){if(!(error instanceof TypeError))throw error;reader=response.body.getReader();byob=false}
  let pending=null,closed=false;
  async function pump(end){
    while(offset<end){
      if(!pending){
        if(byob)slab??=new ArrayBuffer(MiB);
        const {value,done}=byob?await reader.read(new Uint8Array(slab)):await reader.read();
        ensure(!done&&value?.length&&offset+value.length<=plan.bytes,'source length');
        pending=value;
      }
      const n=Math.min(end-offset,pending.length,MiB),view=pending.subarray(0,n);
      original.update(view);
      for(const row of parts)deliver(row,offset,view);
      offset+=n;
      if(pending.length===n){
        if(byob)slab=pending.buffer;
        pending=null;
      }else pending=pending.subarray(n);
    }
  }
  return {
    queued,
    async fill(index,target){
      ensure(!closed&&index===next&&index<parts.length,'unexpected stage');
      const p=parts[index];
      ensure(target.length===p.item.bytes&&p.write===p.prefix,'destination');
      target.set(p.header);
      if(p.prefix)target.set(p.target,p.header.length);
      p.target=target;p.write+=p.header.length;
      try{
        await pump(index===parts.length-1?plan.bytes:p.end);
        ensure(p.write===target.length&&p.span===p.item.ranges.length,'incomplete graph');
        const partDigest=await createSHA256();
        for(let i=0;i<target.length;i+=MiB)partDigest.update(target.subarray(i,i+MiB));
        ensure(partDigest.digest('hex')===p.item.sha256,'stage identity mismatch');
        if(++next===parts.length){
          const tail=byob?await reader.read(new Uint8Array(slab)):await reader.read();
          ensure(tail.done&&!tail.value?.length&&!pending&&offset===plan.bytes,'trailing data');
          ensure(original.digest('hex')===asset.sha256,'source identity mismatch');
        }
      }finally{p.target=null}
    },
    async close(){
      if(closed)return;
      closed=true;pending=null;slab=null;
      for(const p of parts)p.target=null;
      try{await reader.cancel()}finally{reader.releaseLock()}
    }
  };
}

export async function openGraphStages(ort,asset,plan,options,createSHA256,record,guard,singlePass){
  const sessions=[];
  const reader=await graphReader(plan,asset,createSHA256,singlePass?.response??await fetch(asset.url));
  let closed=false;
  async function load(i){
    const bytes=plan.stages[i].bytes;
    let ticket;
    if(singlePass?.inputLimit){
      ensure(bytes<=singlePass.inputLimit,'graph input budget');
      ticket=new Uint8Array(bytes);
      await reader.fill(i,ticket);
    }else ticket=ort.spaiStream(bytes,dst=>reader.fill(i,dst));
    const s=await ort.InferenceSession.create(ticket,options);
    sessions.push(s);
    record?.(i);
    return s;
  }
  async function release(){
    if(closed)return;
    closed=true;
    const errors=[];
    try{await reader.close()}catch(e){errors.push(e)}
    while(sessions.length)try{await sessions.pop().release()}catch(e){errors.push(e)}
    if(errors.length)throw errors[0];
  }
  if(!singlePass)try{
    try{
      for(const i of plan.stages.keys())await load(i);
    }finally{await reader.close()}
  }catch(error){try{await release()}catch{}throw error}
  const final=new Set(plan.outputs);
  const last=new Map();
  plan.stages.forEach((s,i)=>s.inputs.forEach(k=>last.set(k,i)));
  let consumed=false;
  return {release,stageCount:plan.stages.length,queued:reader.queued,async run(inputs){
    ensure(!closed,'closed graph');
    if(singlePass){ensure(!consumed,'graph consumed');consumed=true}
    const active=new Map(Object.entries(inputs)),owned=new Set();
    function dispose(name){
      const tensor=active.get(name);
      active.delete(name);
      if(owned.delete(tensor))tensor.dispose();
    }
    try{
      for(const [i,stage] of plan.stages.entries()){
        const feed=Object.fromEntries(stage.inputs.map(name=>{
          ensure(active.has(name),'missing input');
          return [name,active.get(name)];
        }));
        const session=singlePass?await load(i):sessions[i];
        const outputs=await (guard?guard(ort.env.webgpu.device,()=>session.run(feed)):session.run(feed));
        for(const [key,value] of Object.entries(outputs)){
          owned.add(value);ensure(!active.has(key),'two producers');active.set(key,value);
        }
        ensure(stage.outputs.every(n=>Object.hasOwn(outputs,n)),'missing output');
        for(const k of stage.inputs)if(last.get(k)===i&&!final.has(k))dispose(k);
        if(singlePass){
          // Only host outputs can outlive their producing WebGPU session.
          for(const value of Object.values(outputs))ensure(value.location==='cpu','resident output');
          await sessions.pop().release();
          await singlePass.retire?.(i);
        }
      }
      if(singlePass)await release();
      const outputs={};
      for(const k of final){ensure(active.has(k),'result absent');outputs[k]=active.get(k)}
      for(const t of Object.values(outputs))owned.delete(t);
      return outputs;
    }finally{
      for(const t of owned)t.dispose();
      if(singlePass&&!closed)await release();
    }
  }};
}
