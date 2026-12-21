import {routing,protectSession} from './flux/route.mjs';
import {requestNativeWebGpuAdapter} from '../native-webgpu-adapter.js';
import {resolveComputeProfile} from '../unified-engine/src/profiles.js';
import {createToolClient} from '../tool-client.js';
import {createM2WorkerClient} from '../unified-engine/src/m2-worker-client.js';
import {OPERATION,truforV3Configuration} from './configuration.mjs';

/** Dedicated public operation; the isolated worker retains M2's existing trufor RPC and render/export contract. */
export async function createTruforV3ToolClient(options={}) {
  const {modelURL,...clientOptions}=options;
  const configuration=await truforV3Configuration({modelURL});
  let worker,route,credit;
  const phone=resolveComputeProfile(clientOptions.computeProfile,clientOptions.resourceHints).workingSet;
  const paged=phone?.form==='phone' && phone.uncertain;
  const select=paged ? async ()=>'stream' : routing(surface=>demandV3(surface,configuration.v3),requestNativeWebGpuAdapter);
  const client=await createToolClient({...clientOptions,truforWebGPUOperation:OPERATION,
    m2Projection:surface=>demandV3(surface,configuration.v3),
    usefulWorkCodeIdentity:configuration.v3.codeIdentity,
    m2Compatible:async surface=>route===await select(surface,credit),
    m2Factory:async({method,memoryBudgetBytes,computeProfile,surface})=>{
      credit=memoryBudgetBytes;
      route=await select(surface,credit);
      if(method!=='trufor')throw Error('The V3 worker accepts only its dedicated TruFor route');
      const {workingSet}=resolveComputeProfile(computeProfile,clientOptions.resourceHints);
      const mobile=['phone','tablet'].includes(workingSet?.form);
      worker=await createM2WorkerClient({memoryBudgetBytes,computeProfile,
        ...(mobile?{resourceHints:{...clientOptions.resourceHints,form:workingSet.form}}:{}),methods:{trufor:{...configuration,v3Route:route,v3Windowed:paged,batchModelReuse:clientOptions.batchModelReuse===true}}}, {
        workerFactory:()=>new Worker(new URL('./worker.mjs',import.meta.url),{type:'module'}),
      });
      return route==='stream'?protectSession(worker):worker;
    },
  });
  return Object.assign(Object.create(client),{configuration,worker:()=>worker,async run(task,extras,context) {
    if(task?.operation!==OPERATION)throw Error('This client requires m2.trufor-v3');
    if(task.backend&&task.backend!=='webgpu')throw Error('TruFor V3 requires its WebGPU route');
    if(Object.keys(task.params??{}).length)throw Error('TruFor V3 currently requires native whole-image parameters');
    const result=await client.run({...task,operation:'m2.trufor',backend:'webgpu'},extras,context);
    if(result.status!=='ok')return {...result,operation:OPERATION};
    const v3=result.provenance?.truforV3;
    const execution=result.metrics?.execution;
    if(v3?.id!==configuration.v3.id||v3.graphSha256!==configuration.v3.graph.sha256
        ||v3.guardProfile!==configuration.v3.guardProfile||!(execution?.v3Stream
          ? route==='stream'&&execution.fullInferences===1&&execution.v3Stream.blocks===32
            &&execution.v3Stream.checkedPixels===result.data.width*result.data.height
            &&execution.v3Stream.channel333Values===Math.ceil(result.data.width/4)*Math.ceil(result.data.height/4)
            &&Number.isFinite(result.data.score)&&execution.v3Stream.score===result.data.score
            &&execution.v3Stream.planSha256===v3.planSha256&&v3.planSha256===configuration.v3.stream.planSha256
            &&execution.v3Stream.sessions===configuration.v3.stream.sessions&&execution.v3Queue?.confirmed>0
            &&execution.v3Queue.confirmed===execution.v3Queue.submitted
            &&execution.sessionRuns===execution.v3Queue.onnxCalls&&execution.sessionRuns>1
          : route==='single'&&execution?.sessionRuns===1)
        ||execution.outputResidualBitwiseEqual!==true||result.metrics?.qualificationGpu?.actualGpuWork!==true
        ||!execution.noiseprint?.length||!execution.noiseprint.every(p=>p.provider==='webgpu'&&p.actualGpuWork)
        ||result.provenance.noiseprintAssetSha256!==configuration.noiseprint.asset.sha256
        ||result.provenance.noiseprintProgramSha256!==configuration.noiseprint.asset.program.sha256) {
      throw Error('TruFor V3 execution identity was not attested');
    }
    if(result.metrics?.externalAdmission)return {...result,operation:OPERATION,
      metrics:{...result.metrics,execution:{...execution,v3Admission:result.metrics.externalAdmission}}};
    return {...result,operation:OPERATION};
  }});
}

export function demandV3(surface,model){
  // Warm high-water mark of this graph on a 1000 x 1000 control. A trigger
  // for idle reclaim, never an allocation limit or a memory guarantee.
  const width=surface?.width,height=surface?.height;
  const pixels=width*height,grid=Math.ceil(width/4)*Math.ceil(height/4);
  // f51f, two consecutive calls, same graph and tensor layout. Only the
  // known scratch and result terms are extrapolated beyond the control.
  if(model.graph?.sha256!=='078016b5d6efeae0eb5dd0a5e2d63513eab2ff340ba9c8f62823e081c9f85bc1')
    return 0; // different graph: rely on available parent credits
  return 1992421213+(Number.isSafeInteger(pixels)?
    27*Math.max(0,pixels-1e6)+4*Math.max(0,grid-62500):0);
}
