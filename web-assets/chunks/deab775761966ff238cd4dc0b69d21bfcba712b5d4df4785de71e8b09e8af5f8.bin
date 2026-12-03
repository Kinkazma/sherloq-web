import {createToolClient} from '../tool-client.js?v=0.34.0';
import {createM2WorkerClient} from '../unified-engine/src/m2-worker-client.js';
import {OPERATION,truforV3Configuration} from './configuration.mjs';

/** Dedicated public operation; the isolated worker retains M2's existing trufor RPC and render/export contract. */
export async function createTruforV3ToolClient(options={}) {
  const {modelURL,...clientOptions}=options;
  const configuration=await truforV3Configuration({modelURL});
  let worker;
  const client=await createToolClient({...clientOptions,
    truforWebGPUOperation:OPERATION,usefulWorkCodeIdentity:configuration.v3.codeIdentity,
    m2Factory:async({method,memoryBudgetBytes,computeProfile})=>{
      if(method!=='trufor')throw Error('The V3 worker accepts only its dedicated TruFor route');
      worker=await createM2WorkerClient({memoryBudgetBytes,computeProfile,methods:{trufor:configuration}}, {
        workerFactory:()=>new Worker(new URL('./worker.mjs',import.meta.url),{type:'module'}),
      });
      return worker;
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
        ||v3.guardProfile!==configuration.v3.guardProfile||execution?.sessionRuns!==1
        ||execution.outputResidualBitwiseEqual!==true||result.metrics?.qualificationGpu?.actualGpuWork!==true
        ||!execution.noiseprint?.length||!execution.noiseprint.every(p=>p.provider==='webgpu'&&p.actualGpuWork)
        ||result.provenance.noiseprintAssetSha256!==configuration.noiseprint.asset.sha256
        ||result.provenance.noiseprintProgramSha256!==configuration.noiseprint.asset.program.sha256) {
      throw Error('TruFor V3 execution identity was not attested');
    }
    return {...result,operation:OPERATION};
  }});
}
