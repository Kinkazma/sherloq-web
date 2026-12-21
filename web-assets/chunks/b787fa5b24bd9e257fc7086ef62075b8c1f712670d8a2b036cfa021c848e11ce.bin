import {installWorkerMessageProtocol,workerMessageFailure} from '../../src/worker-message-protocol.js';
import {requireValue, checkAbort, EngineError} from '../../src/errors.js';
import {SEGMENTATION_MODELS} from './models.js';
import {createCmsegInference} from './cmseg-inference.js';
import {createVigInference} from './vig-inference.js';
import {createTntInference} from './tnt-inference.js';
import {createSelfDMInference} from '../../src/selfdm-inference.js';
import {createSelfDMProposalInference} from '../../src/selfdm-proposal-inference.js';
import {prepareMgcfdnScientificScope} from '../../src/mgcfdn-scoped-graph.js';

export function createSegmentationInference({budget, profile, variant, modelUrl, backend = 'cpu'}) {
  requireValue(budget && typeof budget.reserve === 'function' && typeof budget.registerReclaimer === 'function', 'Shared budget required');
  const originalModel = Object.hasOwn(SEGMENTATION_MODELS, variant) ? SEGMENTATION_MODELS[variant] : null;
  requireValue(['cpu', 'webgpu'].includes(backend) && originalModel && (backend !== 'webgpu' || originalModel.gpu), 'Segmentation backend unavailable');
  const model = backend === 'webgpu' ? {...originalModel, ...originalModel.gpu} : originalModel;
  const hybrid = backend === 'webgpu', gpuBudgetBytes = hybrid ? 512 * 1024 ** 2 : 0;
  requireValue(model && typeof modelUrl === 'string' && /^https?:$/.test(new URL(modelUrl).protocol), 'Known segmentation model and absolute HTTP URL required');
  if (model.family === 'selfdm') return createSelfDMInference({budget, profile, model, modelUrl, backend});
  if (model.family === 'selfdm-proposal') return createSelfDMProposalInference({budget, profile, model, modelUrl, backend});
  if (model.family === 'cmseg') return createCmsegInference({budget, model, modelUrl, backend});
  if (model.family === 'vig') return createVigInference({budget, model, modelUrl, backend});
  if (model.family === 'tnt') return createTntInference({budget, model, modelUrl, backend});
  // The heap ceiling belongs to this shipped runtime, not a caller-supplied ORT.
  const ortUrl = new URL(hybrid ? model.splitGraph ? '../../vendor/segmentation/ort.bounded-cache.min.mjs' : '../../vendor/segmentation/ort.all.min.mjs' : '../../vendor/d2prl/ort.wasm.min.mjs', import.meta.url).href;
  const runtimeFactoryUrl = new URL(hybrid ? '../../vendor/segmentation/factory.mjs' : '../../vendor/d2prl/factory.mjs', import.meta.url).href;
  const wasmPaths = {mjs: runtimeFactoryUrl, wasm: new URL(hybrid ? '../../vendor/segmentation/ort-wasm-simd-threaded.jsep.wasm' : '../../vendor/d2prl/ort-wasm-simd-threaded.wasm', import.meta.url).href};
  const residentBytes = 512 * 1024 ** 2 + gpuBudgetBytes + 3 * (model.splitGraph ? model.assetBytes : model.bytes) + (model.splitGraph ? model.bridgeBytes : 0);
  let worker,lastAnalysis, residentRelease, residentAdmittedBytes=0,busy = false, disposed = false;
  const dropIdle = () => {if (!busy) {worker?.terminate(); worker = undefined; lastAnalysis=undefined; residentRelease?.(); residentRelease = undefined;residentAdmittedBytes=0;}};
  const unregister = budget.registerReclaimer(dropIdle);
  return {
    model, backend: hybrid ? 'webgpu-cpu' : 'cpu',
    // Only this single-thread ONNX path may be multiplied across independent
    // rectangles. CMSeg/TNT/VIG own internal pools and do not expose this flag.
    independentZoneWorker: !hybrid,
    get residentBytes() {return residentRelease ? residentAdmittedBytes : 0;},
    releaseIdle() {dropIdle();},
    async run(input, {signal, onProgress,scientificScope,analysisToken} = {}) {
      if (busy) throw new EngineError('BUSY', 'Segmentation inference busy');
      requireValue(!disposed && input instanceof Float32Array && input.length === 3 * model.side ** 2 && input.every(Number.isFinite), 'Prepared model tensor required');
      checkAbort(signal);
      let temporaryRelease, outputRelease, abort, protocol, complete = false,domain;
      try {
        if(scientificScope){busy=true;domain=await prepareMgcfdnScientificScope(scientificScope,{model,budget,signal});busy=false;}
        if(domain?.partial&&worker&&residentAdmittedBytes===residentBytes)dropIdle();
        // Admit copies before locking the idle helper: pressure may evict it.
        const outputBytes = (model.kind === 'softmax' ? 3 : 1) * model.side ** 2 * 4;
        temporaryRelease = budget.reserve(input.byteLength * 2 + outputBytes * 2);
        outputRelease = budget.reserve(outputBytes); busy = true;
        const workerReuses=Number(!!worker);
        if (!worker) {
          residentAdmittedBytes=residentBytes+(domain?.partial?1024**2:0);residentRelease = budget.reserve(residentAdmittedBytes);
          worker = new Worker(new URL(hybrid ? model.splitGraph ? './inference-split-gpu-worker.js' : './inference-gpu-worker.js' : './inference-worker.js', import.meta.url), {type: 'module'});
        }
        const result = await new Promise((resolve, reject) => {
          abort = () => reject(new EngineError('CANCELLED', 'Segmentation inference cancelled'));
          signal?.addEventListener('abort', abort, {once: true});
          worker.onerror = event => reject(new EngineError('WORKER_FAILED', event.message));
          const label='segmentation-response';
          protocol=installWorkerMessageProtocol(worker,data=>{
              if (data.phase!==undefined) {
                if (data.ok!==undefined || !['model-load','inference','split-head-webgpu','split-head-wasm'].includes(data.phase))
                  throw workerMessageFailure(label,'message','invalid-progress');
                onProgress?.({phase:data.phase}); return;
              }
              if (typeof data.ok!=='boolean') throw workerMessageFailure(label,'message','invalid-response');
              if (!data.ok) throw new EngineError(data.code??'MODEL_FAILED',data.error,{details:data.details});
              requireValue(data.raw instanceof Float32Array && data.raw.byteLength === outputBytes && Number.isInteger(data.heapBytes) && data.heapBytes <= 512 * 1024 ** 2, 'Bounded model result');
              if (hybrid) requireValue(data.gpu?.devices > 0 && data.gpu.allocations > 0 && data.gpu.peakAccountedBytes <= gpuBudgetBytes && data.gpu.errors.length === 0, 'Actual bounded GPU execution required');
              resolve(data);
          },{label,onFailure:error=>reject(error?.name==='DataCloneError'?workerMessageFailure(label):error)});
          const copy = input.slice();
          try{protocol.post({input: copy, model, modelUrl, ortUrl, runtimeFactoryUrl, wasmPaths, gpuBudgetBytes,...(domain?.partial?{mgcfScope:{indices:domain.indices,side:domain.side,count:domain.count,metadata:domain.metadata}}:{})}, [copy.buffer]);}
          catch(error){
            if(error?.name==='DataCloneError')throw workerMessageFailure('segmentation-request','postMessage','send-failed');
            throw error;
          }
          if (signal?.aborted) abort();
        });
        checkAbort(signal);
        if(domain?.partial)requireValue(result.metadata?.scientificScope?.graph?.policy===domain.metadata.graphTransform&&result.metadata.scientificScope.gridSha256===domain.metadata.gridSha256,'Native MGCFDN scientific receipt missing');
        
        const stages=model.splitGraph?2:1,sessionReuses=result.sessionReuses;
        const carried=workerReuses&&lastAnalysis!==undefined&&lastAnalysis!==analysisToken;
        const onnxLifecycle=Number.isInteger(sessionReuses)&&sessionReuses>=0&&sessionReuses<=stages
          ?{sessionCreates:stages-sessionReuses,sessionReuses,workerCreates:1-workerReuses,
            workerReuses,priorSessionReuses:carried?sessionReuses:0}:undefined;
        lastAnalysis=analysisToken;
        complete = true;
        return {...(onnxLifecycle?{onnxLifecycle}:{}),raw: result.raw, heapBytes: result.heapBytes, ort: result.ort, modelId: model.id, gpu: result.gpu,...(domain?{metadata:{scientificScope:domain.partial?result.metadata.scientificScope:domain.metadata}}:{}), timings: result.timings, release: outputRelease};
      } finally {
        if(protocol){protocol.dispose();worker.onerror=null;}
        signal?.removeEventListener('abort', abort); temporaryRelease?.();domain?.release(); busy = false;
        if (!complete) {outputRelease?.(); dropIdle();}
      }
    },
    dispose() {requireValue(!busy, 'Segmentation inference busy'); if (!disposed) {dropIdle(); unregister(); disposed = true;}}
  };
}
