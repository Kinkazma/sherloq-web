import "../../runtime-context.js?v=0.33.3";
import {checkAbort} from './errors.js';

// A pair (propagate, commit) is indivisible. The next encoder reuses the
// same storage, flags, RNG, bind groups and field, without a host readback.
export async function submitWaves({device,api,asyncApi,signal,metrics,active,steps,stepRecords,
  blocks,groupsY,groups,iteration,iterations,stateCount,pipelines,symmetric,field,read,height,onProgress}){
  const count=active?steps.length:blocks;
  const stride=Math.min(64,Math.max(1,Math.floor(16384/groupsY)));
  const parts=Math.max(1,Math.ceil(count/stride));
  for(let part=0;part<parts;part++){
    checkAbort(signal);
    const start=part*stride,end=Math.min(count,start+stride);
    const last=part===parts-1;
    api(()=>{
      const encoder=device.createCommandEncoder();
      const pass=encoder.beginComputePass();
      if(part===0&&iteration===0){
        pass.setPipeline(pipelines.initialize);pass.setBindGroup(0,groups[0]);
        pass.dispatchWorkgroups(Math.ceil(stateCount/64));metrics.dispatches++;
      }
      for(let j=start;j<end;j++){
        const step=active?steps[j]:1+iteration*blocks+j;
        const rows=active?stepRecords[step].rowCount:groupsY;
        pass.setBindGroup(0,groups[step]);
        pass.setPipeline(pipelines.propagate);pass.dispatchWorkgroups(rows);
        pass.setPipeline(pipelines.commit);pass.dispatchWorkgroups(Math.ceil((active?rows*16:4*height)/64));
        metrics.dispatches+=2;
      }
      if(last){
        pass.setPipeline(symmetric?pipelines.reverseSymmetric:pipelines.reverseScores);
        pass.setBindGroup(0,groups[0]);pass.dispatchWorkgroups(Math.ceil(stateCount/64));metrics.dispatches++;
      }
      pass.end();
      if(last)encoder.copyBufferToBuffer(field,0,read,0,stateCount*16);
      device.queue.submit([encoder.finish()]);
    });
    metrics.waveSubmissions=(metrics.waveSubmissions??0)+1;
    onProgress?.({phase:'patchmatch-gpu-submitted',completed:iteration,total:iterations,
      dispatches:metrics.dispatches,waveSubmissions:metrics.waveSubmissions,wave:part+1,waves:parts});
    // A real completion fence bounds the amount of outstanding Metal work.
    // The usual mapAsync outside this helper fences the last batch.
    if(!last)await asyncApi(()=>device.queue.onSubmittedWorkDone());
  }
}
