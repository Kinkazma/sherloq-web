import {checkAbort} from '../../unified-engine/src/errors.js';
import {resources} from './gpu.mjs';
import {attentionLost} from './key-slices.mjs';

// Only one active unit. The caller retains its inputs and publishes the
// outputs after validate(). A retry must use a different device and discard
// every pipeline, tensor, pending copy and partial reduction of the old one.
export function lifecycle(ctx,model){
  const {stores,proof,signal}=ctx;
  let scoped=false,publishing=false;
  function begin(ledger){
    const gpu=ctx.gpu=resources(model,signal,ledger,ctx.used,ctx.budget);
    gpu.device.pushErrorScope('validation');
    gpu.device.pushErrorScope('out-of-memory');
    scoped=true;
  }
  async function validate(renew=true){
    if(!scoped)return;
    const {device,state}=ctx.gpu;
    scoped=false;
    // Both scopes already exist. Preserve both outcomes even if the driver
    // reports a loss in the same turn. A rejection is not an OOM signal.
    const [oom,invalid]=await Promise.allSettled([device.popErrorScope(),device.popErrorScope()]);
    for(const [result,key] of [[oom,'scopeOom'],[invalid,'scopeValidation']]){
      if(result.status==='rejected')state.evidence[key]='rejected';
      else if(result.value)state.evidence[key]='error';
    }
    state.check('trufor-commit');
    if(oom.status==='rejected'||invalid.status==='rejected')throw Error('V3 GPU error scope rejected');
    if(oom.value||invalid.value)throw Error(oom.value?'V3 GPU out of memory':'V3 GPU validation error');
    if(renew){
      device.pushErrorScope('validation');
      device.pushErrorScope('out-of-memory');
      scoped=true;
    }
  }
  function annotate(error,gpu){
    if(!(error instanceof Error)||!Object.isExtensible(error)||error.recoveryError)return;
    const q=gpu.ledger;
    error.details={...error.details,...gpu.state.evidence,providerAttempts:q.providerAttempts,
      mappedReads:q.mappedReads,lastMappedSubmission:q.lastMappedSubmission,
      stagingBytes:q.stagingBytes,stagedUploads:q.stagedUploads,
      intermediateReuses:q.intermediateReuses,intermediateReusedBytes:q.intermediateReusedBytes,
      stagedUploadBytes:q.stagedUploadBytes,stagingRefusals:q.stagingRefusals,
      cooperativeCalls:q.cooperativeCalls,directKeyPairs:q.directKeyPairs,directKeyBytes:q.directKeyBytes,
      slicedCalls:q.slicedCalls,sliceDispatches:q.sliceDispatches,sliceCount:q.sliceCount,slicePeakBytes:q.slicePeakBytes,
      rowsDone:ctx.committedRows??error.details?.rowsDone??0,restoredUnits:proof.restoredUnits??0,
      submissions:q.submitted+q.failedSubmitted,confirmed:q.confirmed+q.failedConfirmed};
  }
  begin();
  async function end(primary){
    try{ctx.gpu.dispose();}catch(e){primary??=e;}
    try{await validate(false);}catch(e){primary??=e;}
    if(primary){annotate(primary,ctx.gpu);throw primary;}
    const q=ctx.gpu.stats();
    if(!q.onnxCalls||q.submitted!==q.confirmed)throw Error('Incomplete V3 GPU work');
    return q;
  }
  async function replace(label,row,issue){
    const {device,ledger}=ctx.gpu;
    const t0=performance.now();
    try{
      ctx.gpu.dispose();
      model.pipelines?.clear();
      checkAbort(signal);
      ctx.progress('recover',label,0,1,issue);
      // Keep committed inputs and the verified file across device loss.
      // An eager host no longer holds the source. It switches to a single
      // reusable file on the first failure, never rebuilds completed steps.
      const reused=model.windowed;
      await model.restart(signal);
      if(label.startsWith('block-'))ctx.pacing.lost(model.windowed);
      if(reused)proof.sourceReuses=(proof.sourceReuses??0)+1;
      else if(model.weightStorage!=='memory')proof.temporaryModels=(proof.temporaryModels??0)+1;
      if(model.device===device)throw Error('V3 did not obtain a fresh GPU');
      if(attentionLost(issue.details))ledger.attentionLoss=true;
      begin(ledger);
      ctx.gpu.state.check('trufor-reopen');
      // Getting a different device and creating a session does not prove
      // the new queue can execute a command. Verify a nonzero round trip
      // before announcing a recovery. Never run this on a healthy device.
      const marker=await ctx.gpu.upload([1],a=>{a[0]=17;});
      try{
        await ctx.gpu.read(marker,a=>{if(a[0]!==17)throw Error('V3 GPU recovery readback failed');});
        await validate();
      }finally{ctx.gpu.drop(marker);}
      proof.recoveries=(proof.recoveries??0)+1;
      proof.reopenMs=(proof.reopenMs??0)+performance.now()-t0;
      proof.recoveryPhase=label;
      proof.recoveryRow=row;
      proof.preservedBlocks=proof.blocks;
      proof.preservedPairs=proof.pairs;
      ctx.progress('recover',label,1,1,issue);
    }catch(cause){
      checkAbort(signal);
      issue.recoveryError=cause;
      issue.details={...issue.details,recoveryFailed:true,recoveryPhase:label,recoveryRow:row,
        recoveryCode:cause?.code??'WEBGPU_REOPEN'};
      throw issue;
    }
  }
  async function unit(label,row,work){
    checkAbort(signal);
    publishing=false;
    const saved={...proof},rollback=stores.checkpoint();
    try{return await work();}
    catch(error){
      checkAbort(signal);
      if(publishing||error?.code==='CANCELLED'||error?.name==='AbortError'||error?.code==='MEMORY_LIMIT'||
         error?.code?.startsWith?.('STORAGE_'))throw error;
      const gpu=ctx.gpu;
      // A failed map may arrive before device.lost. Drain the error scopes
      // once. Never infer a device loss from elapsed time or a failed map.
      let issue;
      try{await validate(false);}catch(e){issue=e;}
      if(!gpu.state.lost){annotate(error,gpu);throw error;}
      if(error?.code==='GPU_DEVICE_LOST')issue=error;
      else if(issue?.code!=='GPU_DEVICE_LOST')try{gpu.state.check('trufor-retry');}catch(e){issue=e;}
      if(!issue)throw error;
      if(issue!==error){
        issue.cause=error;
        issue.details={...error?.details,...issue.details};
      }
      annotate(issue,gpu);
      await rollback();
      const extra=proof.pairs-saved.pairs;
      for(const k of Object.keys(proof))if(!(k in saved))delete proof[k];
      Object.assign(proof,saved);
      proof.discardedPairs=(proof.discardedPairs??0)+extra;
      await replace(label,row,issue);
      // No unbounded loop if the same unit fails again without progress.
      try{
        const value=await work(issue.details);
        proof.restoredUnits=(proof.restoredUnits??0)+1;
        ctx.progress('resumed',label,1,1);
        return value;
      }catch(e){
        if(e instanceof Error&&Object.isExtensible(e))
          e.details={...e.details,recoveryPhase:label,recoveryRow:row,replayFailed:true,rowsDone:ctx.committedRows};
        throw e;
      }
    }
  }
  async function publish(){
    await validate();
    checkAbort(signal);
    publishing=true;
  }
  return {validate,publish,end,unit};
}
