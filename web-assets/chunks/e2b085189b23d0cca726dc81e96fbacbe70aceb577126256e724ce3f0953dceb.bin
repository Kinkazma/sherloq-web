// Mini 2P uses its own graph, shader guard, attention and evidence. Only
// the streaming scheduler and the common operator implementations are shared.
import {openFragments} from '../../trufor-v3/flux/sessions.mjs';
import {execute} from '../../trufor-v3/flux/run.mjs';
import {installShaderBounds,stats} from '../layernorm-bounds-fix.mjs';
import {loadSource,retireSource,withFragment} from './weights.mjs';
import {fragments,sourceSha256,planSha256} from './mobile-plan.mjs';
import {grid,pooledBlock} from './pooled.mjs';

const names=Object.keys(fragments);
const largestFragment=Math.max(...Object.values(fragments).map(([head,ranges])=>
  ranges.reduce((n,[,size])=>n+size,Math.ceil(head.length*3/4))));
const geometry={guardProfile:'v1',attention:{scoresPerTile:33554432,maximumSoftmaxRows:65528}};
const reader={names,largestFragment,sourceSha256,planSha256,retireSource,
  withFragment,stats,install:installShaderBounds,phase:'mini2p-onnx',
  async loadSource(graph,budget,signal,options){
    const source=await loadSource(graph,budget,signal,options);
    source.mobilePlan=fragments;
    return source;
  }
};

function pairs(stages,depths,h,w){
  let total=0;
  for(const s of stages){
    const stride=s.stage===1?4:2;
    h=Math.ceil(h/stride);w=Math.ceil(w/stride);
    for(const branch of [0,1]){
      const q=grid(s.stage,branch,h,w);
      total+=q.h*q.w*s.keys*s.heads*depths[s.stage-1];
    }
  }
  return total;
}

export async function openMobile({url,signal,budget,onProgress}){
  const graph={url,bytes:264912034,sha256:sourceSha256};
  const model=await openFragments({budget,graph,signal,onProgress,windowed:true,
    phone:true,start:performance.now()},reader);
  model.mobileGroups=true;
  return model;
}

export async function analyzeMobile(model,image,live,{budget,signal,onProgress,reused,start}){
  const begin=performance.now();
  const out=await execute(model,image.surface,live.store,{budget,signal,onProgress,
    v3:geometry,mini:{block:pooledBlock,pairs}});
  try{
    const {queue,proof}=out;
    const {width,height}=image.surface.descriptor;
    const count=Math.ceil(width/4)*Math.ceil(height/4);
    if(proof.channel333Values!==count||proof.fields?.channel333?.count!==count||
       out.activation?.width!==Math.ceil(width/4)||out.activation.height!==Math.ceil(height/4)||
       out.activation.channels!==1||typeof out.activation.readInto!=='function')
      throw Error('Incomplete streamed Mini2-P channel 333');
    if(!Number.isFinite(out.score)||proof.checkedPixels!==width*height||
       proof.blocks!==32||proof.sessions!==names.length||model.verifiedSha256!==sourceSha256||
       model.planSha256!==planSha256||!queue.submitted||queue.submitted!==queue.confirmed)
      throw Error('Incomplete streamed Mini2-P inference');
    const loader={channel333Values:proof.channel333Values,channel333Sha256:proof.fields.channel333.sha256,
      planSha256,graphSha256:sourceSha256,storage:proof.weightStorage,
      blocks:proof.blocks,pairs:proof.pairs,checkedPixels:proof.checkedPixels,
      fragments:proof.sessions,peakSessions:proof.peakSessions,sessionRuns:queue.onnxCalls,
      submitted:queue.submitted,confirmed:queue.confirmed,recoveries:proof.recoveries??0,
      coldDecoder:proof.coldDecoder,backend:proof.backend,temporaryBanks:proof.temporaryBanks,
      peakTemporaryBytes:proof.peakTemporaryBytes,readBytes:proof.readBytes,writtenBytes:proof.writtenBytes,
      gpuPeak:queue.gpuPeakBytes,heap:queue.wasmHeapBytes};
    const execution={rgb8Sha256:proof.rgb8Sha256,shaderBounds:await model.bounds(),
      loader,sessionRuns:queue.onnxCalls,sessionReused:reused,sessionCreateMs:reused?0:model.createMs,
      noiseprint:live.executions,liveNoiseprintMs:live.nppMs,residualReadbackMs:0,
      tensorBridgeMs:0,graphAndReturnMs:performance.now()-begin,
      totalMs:performance.now()-start,outputResidualBitwiseEqual:true};
    const data={width,height,score:out.score,segmented:true,
      map:out.map,confidence:out.confidence,noiseprint_pp:live.store,neuron333_activation:out.activation,
      metadata:{method:'trufor',rgbDivisor:256,imgsize:[height,width],coordinateSpace:'source-pixels',
        attention:'pooled-query-all-keys',threshold:null,executor:'mini2p-stream-fp32'}};
    return {data,execution,release:out.release};
  }catch(error){await out.release();throw error;}
}
