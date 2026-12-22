import {resolveComputeProfile} from '../unified-engine/src/profiles.js';
import {createToolClient} from '../tool-client.js?v=0.33.2';
import {m2ToolConfiguration} from '../tool-models.js?v=0.33.2';
import {createM2WorkerClient} from '../unified-engine/src/m2-worker-client.js';
import {withNoiseprintCut} from './noiseprint-configuration.mjs';

export const OPERATION='m2.trufor-mini2p';
export const GRAPH='3e714a99de68800423631aa4ae72f905784caa079ac89341491b6f0ef4564733';

/** Dedicated operation over the already-qualified generic SHERLOQ M2 worker.
 * Only identity checking changes; the frozen P graph and numerical kernels do not.
 */
export async function createTruforMini2PToolClient(clientOptions={}) {
  const response=await fetch(new URL('./model.json',import.meta.url),{cache:'no-store'});
  if(!response.ok)throw Error('Mini2-P identity unavailable');
  const model=await response.json();
  if(model.schema!=='sherloq.trufor-mini2p/1'||model.operation!==OPERATION
      ||model.graphSha256!==GRAPH||model.guardProfile!=='v1'
      ||model.attention.kind!=='pooled-query-all-keys')throw Error('Wrong Mini2-P model');
  const base=new URL('./noiseprint/',import.meta.url);
  const manifest=await fetch(new URL('native-manifest.json',base));
  if(!manifest.ok)throw Error('Mini2-P Noiseprint++ manifest unavailable');
  const configuration=withNoiseprintCut(await m2ToolConfiguration('trufor'),await manifest.json(),base);
  let worker;
  let phased=false;
  const client=await createToolClient({...clientOptions,truforWebGPUOperation:OPERATION,usefulWorkCodeIdentity:model.codeIdentity,
    m2Factory:async options=>{
      if(options.method!=='trufor')throw Error('Mini2-P accepts only its TruFor operation');
      const {workingSet}=resolveComputeProfile(options.computeProfile,clientOptions.resourceHints);
      const phoneGraph=workingSet?.form==='phone'&&workingSet.uncertain;
      phased=phoneGraph;
      worker=await createM2WorkerClient({memoryBudgetBytes:options.memoryBudgetBytes,
        ...(phoneGraph?{resourceHints:{...clientOptions.resourceHints,form:'phone'}}:{}),
        computeProfile:options.computeProfile,methods:{trufor:{...configuration,phoneGraph,batchModelReuse:clientOptions.batchModelReuse===true}}}, {
        workerFactory(){return new Worker(new URL('./worker.mjs',import.meta.url),{type:'module'});},
      });
      return worker;
    },
  });
  return Object.assign(Object.create(client),{configuration,worker:()=>worker,async run(task,extras,context){
    if(task?.operation!==OPERATION||task.backend&&task.backend!=='webgpu'
        ||Object.keys(task.params??{}).length)throw Error('Mini2-P requires its native WebGPU operation');
    const result=await client.run({...task,operation:'m2.trufor',backend:'webgpu'},extras,context);
    if(result.status!=='ok')return {...result,operation:OPERATION};
    const identity=result.provenance?.truforMini2P;
    const execution=result.metrics?.execution;
    const validRun=phased
      ?execution?.sessionRuns>0&&execution.loader?.sessionRuns===execution.sessionRuns
        &&execution.loader.blocks===32&&execution.loader.fragments===191
        &&execution.loader.confirmed>0&&execution.loader.confirmed===execution.loader.submitted
        &&execution.loader.pairs>0&&execution.loader.checkedPixels>0
        &&execution.loader.graphSha256===GRAPH
        &&execution.loader.planSha256==='9dc16ce5e1fb876756661bedec99cc2c2b42093382718dce100a2e16851f319f'
      :execution?.sessionRuns===1&&!execution.loader;
    if(identity?.graphSha256!==GRAPH||identity.guardProfile!=='v1'
        ||identity.codeIdentity?.sha256!==model.codeIdentity.sha256
        ||!validRun
        ||result.metrics?.qualificationGpu?.actualGpuWork!==true)throw Error('Mini2-P execution identity was not attested');
    return {...result,operation:OPERATION};
  }});
}
