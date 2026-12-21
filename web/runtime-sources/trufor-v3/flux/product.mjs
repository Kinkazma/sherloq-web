import {checkAbort} from '../../unified-engine/src/errors.js';
import {truforNeuron333Field,TRUFOR_NEURON333} from '../../unified-engine/src/trufor-neuron333.js';
import {DIAGNOSTIC_GRAPH_SHA256} from '../channel333.mjs';
import {assertAttentionSchedule} from '../geometry.mjs';
import {scratchFor} from './banks.mjs';
import {execute} from './run.mjs';
import {needsWindow} from './residency.mjs';
import {largestFragment} from './weights.mjs';

export {openPaged} from './sessions.mjs';

export function windowRequired({width,height},budget,v3,reused){
  const stages=assertAttentionSchedule(height,width,v3);
  return needsWindow({budget,stages,scratch:scratchFor(stages),pixels:width*height,
    graphBytes:v3.graph.bytes,largestFragment,reused});
}

// The original Noiseprint tensor and the three output banks are owned by
// the M2 result. Their backing may be temporary. Teardown is asynchronous.
export async function analyzePaged(model,image,options,noiseprint,call,start,reused){
  const {budget,v3,segments}=options;
  const {signal,onProgress}=call;
  const {surface}=image,desc=surface.descriptor;
  const {width,height}=desc;
  const form=options.resourceHints?.form;
  model.mobileGroups=form==='phone'||form==='tablet';
  const stages=assertAttentionSchedule(height,width,v3);
  const workspace=scratchFor(stages);
  let live,out,retirement,handed=false;
  async function close(){
    try{await out?.release();}finally{await live?.release();}
  }
  function release(){return retirement??=close();}
  try{
    checkAbort(signal);
    live=await noiseprint.run(surface,'webgpu',signal,onProgress,workspace,true);
    checkAbort(signal);
    const graphStart=performance.now();
    out=await execute(model,surface,live.store,{budget,signal,onProgress,v3});
    const graphMs=performance.now()-graphStart;
    const {map,confidence,activation,score,queue,proof}=out;
    const shaderBounds=await model.bounds();
    checkAbort(signal);
    const identity={graphSha256:model.verifiedSha256,planSha256:model.planSha256,
      referenceDiagnosticGraphSha256:DIAGNOSTIC_GRAPH_SHA256,guardProfile:v3.guardProfile};
    const data={width,height,score,segmented:true,map,confidence,noiseprint_pp:live.store,
      neuron333_activation:activation,neuron333:truforNeuron333Field(activation,width,height,{budget}),
      metadata:{method:'trufor',...identity,model:v3.id,modelVersion:v3.version,
        neuron333:{...TRUFOR_NEURON333,grid:[activation.height,activation.width],capturedDuringFullInference:true},
        rgbDivisor:256,imgsize:[height,width],coordinateSpace:'source-pixels',
        attention:'global',threshold:null,executor:'sherloq-trufor-v3-r48-stream-webgpu'}};
    const provenance={truforV3:{id:v3.id,version:v3.version,profile:v3.profile,...identity,
      codeIdentity:v3.codeIdentity,attention:'all-key global attention with R48 projections'},
      originalSourceSha256:image.sha256,checkpointSha256:segments.checkpointSha256,
      sourceSurfaceIdentity:desc.id+'/'+desc.revision,noiseprintAssetSha256:noiseprint.assetSha256,
      noiseprintProgramSha256:noiseprint.programSha256,
      provider:'Web Noiseprint++ and streamed ONNX Runtime WebGPU with GPU reductions and CPU normalization'};
    const execution={v3Queue:queue,shaderBounds,graphVerifiedSha256:model.verifiedSha256,
      rgb8Sha256:proof.rgb8Sha256,sessionRuns:queue.onnxCalls,fullInferences:1,
      sessionReused:reused,sessionCreateMs:reused?0:model.createMs,
      v3Stream:{...proof,score,planSha256:model.planSha256,
        residualStorage:live.store.storage,residualBytes:live.store.byteLength},
      noiseprint:live.executions,liveNoiseprintMs:live.nppMs,residualReadbackMs:0,
      graphAndReturnMs:graphMs,totalMs:performance.now()-start,
      outputResidualBitwiseEqual:proof.checkedPixels===width*height};
    const metrics={cache:{result:false},execution,memory:budget.snapshot(),preflightExecutions:0};
    handed=true;
    return {data,provenance,metrics,release};
  }finally{if(!handed)await release();}
}
