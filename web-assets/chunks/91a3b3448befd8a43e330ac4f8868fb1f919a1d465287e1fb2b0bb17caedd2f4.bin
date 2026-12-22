import {checkAbort} from '../../unified-engine/src/errors.js';
import {createSHA256} from '../../unified-engine/vendor/hash-wasm/hashes.js';
import {assertAttentionSchedule} from '../geometry.mjs';
import {banks,rowsFor,scratchFor} from './banks.mjs';
import {lifecycle} from './recovery.mjs';
import {embed,block} from './encoder.mjs';
import {fuse} from './fusion.mjs';
import {decode} from './decoder.mjs';
import {finish} from './statistics.mjs';
import {attentionPacing,featurePeak,stripBudget} from './residency.mjs';

// Check the final FP32 fields as their strips return from the GPU. This
// needs no second pass over storage and retains no pixels in the receipt.
async function field(name,size){
  const hash=await createSHA256();
  let min=Infinity,max=-Infinity,count=0;
  hash.init();
  return {
    append(a,offset){
      if(offset!==count||count+a.length>size)throw Error('Out-of-order V3 '+name);
      for(let i=0;i<a.length;i++){
        min=Math.min(min,a[i]);
        max=Math.max(max,a[i]);
      }
      if(!Number.isFinite(min)||!Number.isFinite(max)||min<0)
        throw Error('Invalid V3 '+name);
      hash.update(new Uint8Array(a.buffer,a.byteOffset,a.byteLength));
      count+=a.length;
    },
    finish(){
      if(count!==size)throw Error('Incomplete V3 '+name);
      return {count,min,max,sha256:hash.digest('hex')};
    }};
}

// Only fused maps that wait for two more encoder stages are cold.
// They are written once, in FP32, and read in strips at decode time.
async function parkDecoderInputs(model,stages,peak,workspace,free,storage){
  if(!model.phone||!model.windowed||model.weightStorage!=='opfs'||
     storage==='memory'||peak+workspace<=Math.floor(free/3))return false;
  const bytes=stages.slice(0,-2).reduce((n,s)=>n+s.queries*s.heads*64*4,0);
  try{
    const estimate=await globalThis.navigator?.storage?.estimate?.();
    if(Number.isFinite(estimate?.quota)&&Number.isFinite(estimate?.usage)&&
       estimate.quota-estimate.usage<bytes)return false;
  }catch{} // The weight store has already demonstrated OPFS access.
  return bytes>0;
}

export async function execute(model,surface,residual,{budget,signal,onProgress,v3,storage,mini}){
  const {width,height}=surface.descriptor;
  const stages=assertAttentionSchedule(height,width,v3);
  const scratch=scratchFor(stages);
  const free=budget.limit-budget.total();
  const stripBytes=stripBudget(free,scratch,model.largestFragment);
  const workspace=Math.max(scratch,model.windowed?stripBytes:Math.floor(free/3));
  const stores=banks({budget,signal,workspace,storage});
  const peak=featurePeak(stages);
  const coldDecoder=model.phone===true&&await parkDecoderInputs(model,stages,peak,workspace,free,storage);
  const proof={coldDecoder,checkedPixels:0,pairs:0,blocks:0,queryCalls:0,workspaceBytes:workspace};
  const fields={};
  const depths=[3,4,6,3];
  let previous='',last=0,completed=false;
  const ctx={budget,stores,proof,signal,fields,used:new Set(),pacing:attentionPacing(model.windowed),
    spillFeatures:peak+workspace>stores.free(),
    coldFeature(i,bytes){
      return (coldDecoder&&i+1<stages.length)||
        stores.free()<workspace+bytes+featurePeak(stages.slice(i));
    },
    async rows(stride,params){
      const minimum=(params.alignment??1)+(params.halo??0);
      const need=minimum*params.copies*stride*4;
      // Existing GPU objects are already charged. Re-evaluate at each safe
      // boundary and spill only if the next window cannot otherwise be run.
      // A warm strip must not shrink its successor solely because its
      // reusable storage is still charged. Never change the actual limit.
      const pool=ctx.gpu.pool;
      // stripBudget also uses a third of the available room below its cap.
      const tight=model.windowed&&stores.free()<Math.max(need,3*stripBytes);
      const ready=tight?pool.readyBytes():0;
      if(stores.free()+ready<need){
        pool.trim();
        await stores.room(need);
      }else await stores.room(Math.max(0,need-ready));
      // If the four decoder inputs cannot coexist in RAM, use the same
      // workspace for strips as for the largest global attention stage.
      // Do not expand a transient convolution into all newly freed credit.
      const free=stores.free()+(ready?pool.readyBytes():0);
      // The K/V projection also holds the entire destination pair.
      // Give it one pair less than the other strips, without shrinking
      // small shapes below the amortized cost of a fragment.
      const target=model.windowed?Math.min(stripBytes,
        stripBudget(free,params.keys?scratch/2:scratch,model.largestFragment)):workspace;
      const available=model.windowed||ctx.spillFeatures?Math.min(free,Math.max(need,target)):free;
      const {gpu}=ctx;
      return rowsFor(available,gpu.capacity,stride,{maxRows:gpu.device.limits.maxComputeWorkgroupsPerDimension,...params});
    },
    progress(phase,part,done,total,issue){
      checkAbort(signal);
      const key=(mini?'mini2p-':'trufor-v3-')+phase+'-'+part,now=performance.now();
      if(previous!==key||done===total||now-last>=250){
        const q=ctx.gpu.ledger;
        onProgress?.({phase:key,completed:done,total,rowsDone:ctx.committedRows??0,
          budgetBytes:budget.limit,availableBytes:stores.free(),bankBytes:stores.resident(),
          gpuBufferBytes:ctx.gpu.bytes(),activeFields:model.sessions.size,
          attempt:1+(proof.recoveries??0),attentionParts:ctx.pacing.parts,
          waveSubmissions:q.submitted+q.failedSubmitted,confirmed:q.confirmed+q.failedConfirmed,
          bufferReuses:q.bufferReuses,stripReuses:q.stripReuses??0,
          providerBufferCreates:q.providerBufferCreates,providerBufferBytes:q.providerBufferBytes,
          stagingBytes:q.stagingBytes,stagedUploads:q.stagedUploads,
          intermediateReuses:q.intermediateReuses,intermediateReusedBytes:q.intermediateReusedBytes,
          stagedUploadBytes:q.stagedUploadBytes,stagingRefusals:q.stagingRefusals,
          providerAttempts:q.providerAttempts,mappedReads:q.mappedReads,lastMappedSubmission:q.lastMappedSubmission,
          cooperativeCalls:q.cooperativeCalls,directKeyPairs:q.directKeyPairs,restoredUnits:proof.restoredUnits??0,
          slicedCalls:q.slicedCalls,sliceDispatches:q.sliceDispatches,sliceCount:q.sliceCount,slicePeakBytes:q.slicePeakBytes,
          ...issue&&{recoveryStage:part,gpuStage:issue.details?.stage,
            scopeOom:issue.details?.scopeOom,scopeValidation:issue.details?.scopeValidation,
            gpuUncaptured:issue.details?.gpuUncaptured,stripTop:issue.details?.stripTop,
            queryIndex:issue.details?.queryIndex,queryStart:issue.details?.queryStart,
            queryCount:issue.details?.queryCount,keyCount:issue.details?.keyCount,
            attentionKernel:issue.details?.attentionKernel,currentSliceCount:issue.details?.currentSliceCount,
            gpuErrorKind:issue.details?.gpuErrorKind,reason:issue.details?.deviceReason,code:issue.code}});
        last=now;previous=key;
      }
    }};
  Object.assign(ctx,lifecycle(ctx,model));
  // A replay owns a different device. The old pool is drained before the
  // recovery path retires it. Multi-unit phases own their scopes separately.
  const phase=(label,action)=>ctx.unit(label,0,async()=>{
    const {pool}=ctx.gpu;
    pool.begin();
    try{return await action();}finally{pool.end();}
  });
  let result,primary;
  try{
    let inputs=[{w:width,h:height,surface},{w:width,h:height,data:residual}];
    const features=[];
    for(const stage of stages){
      const i=stage.stage;
      for(let m=0;m<2;m++){
        const bank=await phase(`patch-${i}.${m}`,()=>embed(ctx,stage,m,inputs[m]));
        if(i>1)await inputs[m].release();
        inputs[m]=bank;
        for(let b=0;b<depths[i-1];b++){
          await stores.room(scratchFor([stage]));
          await (mini?.block??block)(ctx,`${i}.${m}.${b}`,bank,stage);
        }
        // The first branch becomes cold while its peer runs. If both
        // branches and their output cannot coexist, move the completed
        // branch once, not the bank rewritten by every following block.
        if(!m&&model.windowed&&stores.free()<workspace+2*bank.data.byteLength)
          await stores.park(bank.data);
      }
      features.push(await fuse(ctx,i,inputs));
    }
    for(const x of inputs)await x.release();
    const pairs=mini?mini.pairs(stages,depths,height,width):stages.reduce((n,s)=>n+s.queries*s.keys*s.heads*depths[s.stage-1]*2,0);
    if(proof.checkedPixels!==width*height||proof.blocks!==32||proof.pairs!==pairs)
      throw Error('Incomplete native V3 inference');
    const logits=await phase('decoder',async()=>{
      fields.channel333=await field('channel 333',stages[0].queries);
      const output=await decode(ctx,features);
      await ctx.validate();
      return output;
    });
    for(const bank of features)await bank.release();
    result=await phase('score',async()=>{
      fields.map=await field('map',width*height);
      fields.confidence=await field('confidence',width*height);
      const output=await finish(ctx,width,height,logits);
      await ctx.validate();
      return output;
    });
    await logits.loc.release();
    await logits.conf.release();
    proof.fields=Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,v.finish()]));
    proof.attentionParts=ctx.pacing.parts;
    proof.sessions=ctx.used.size;
    proof.residentSessions=model.sessions.size;
    proof.windowed=model.windowed;
    proof.weightStorage=model.weightStorage;
    for(const [name,n] of Object.entries(model.counters)){
      proof[name]=name==='peakSessions'?n:n-(model.previous?.[name]??0);
    }
    model.previous={...model.counters};
    model.counters.peakSessions=model.sessions.size;
    checkAbort(signal);
  }catch(e){primary=e;}
  finally{
    try{
      const queue=await ctx.end(primary);
      Object.assign(result,{proof:{...proof,...stores.stats()},queue,release:stores.dispose});
      completed=true;
    }finally{if(!completed)await stores.dispose();}
  }
  return result;
}
