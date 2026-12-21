// Per successful invocation. Never attach these counts to cached probability
// grids. The same zone can be present in several views of one analysis.
function emptyOnnxLifecycle(){
  return {sessionCreates:0,sessionReuses:0,workerCreates:0,workerReuses:0,priorSessionReuses:0};
}

function countOnnx(totals,call){
  if(!call)return;
  for(const name in totals)totals[name]+=call[name];
}

function measuredOnnx(totals,inferences,model){
  const tail=model.family==='vig'||model.family==='tnt';
  const expectsOnnx=tail||model.id.startsWith('mgcfdn-');
  return (inferences>0||expectsOnnx)&&totals.workerCreates+totals.workerReuses===inferences
    ?{onnxLifecycle:totals,...(tail?{onnxScope:'cpu-tail'}:{})}:{};
}

// Source ownership, independent real crop jobs and cache-only recomposition.
import {requireValue, checkAbort, controlCheckpoint, EngineError} from '../../src/errors.js';
import {segmentationZoneConcurrency, runSegmentationZones} from './zone-scheduler.js';
import {getExecutionScheduler} from '../../src/execution-scheduler.js';
import {retireCompositeOwners} from '../../src/composite-owner-release.js';
import{sourceRegionTransportBytes}from'../../src/source-region-transport.js';
let sequence = 0;
function commonNeuralExecution(runs, values, concurrency, budget) {
  const cvPools=runs.filter(run=>run.metrics?.cv).map(run=>({zoneIds:run.zoneIds,zoneIndex:run.zoneIndex,laneIndex:run.laneIndex,pools:structuredClone(run.metrics.cv),scope:'Cumulative counters for this pipeline instance after the request; admitted worker counts, not physical CPU utilization'}));
  // A completed model grid can contain a whole native pipeline. Count its
  // actual graph jobs, rather than treating the whole pipeline as one team.
  runs = runs.flatMap(run => Array.isArray(run.metrics?.stages) ? run.metrics.stages.filter(stage=>stage.inferenceExecutions>0).map(stage=>({...run,stage:stage.stage,heapBytes:stage.heapBytes,metrics:stage})) : [run]);
  const threads = runs.map(run => run.metrics?.threads).filter(value => Number.isSafeInteger(value) && value > 0);
  const range = threads.length ? {minimum: Math.min(...threads), maximum: Math.max(...threads)} : runs.length ? {minimum: null, maximum: null} : {minimum: 0, maximum: 0};
  const uniform = runs.length === 0 ? 0 : threads.length === runs.length && range.minimum === range.maximum ? range.minimum : null;
  const latest = new Map(); for (const run of runs) latest.set(run.laneIndex, run);
  const teams = runs.slice().sort((a, b) => a.zoneIndex - b.zoneIndex).map(run => ({
    zoneIds: run.zoneIds, zoneIndex: run.zoneIndex, laneIndex: run.laneIndex, ...(run.stage?{stage:run.stage}:{}),
    threads: run.metrics?.threads ?? null, cpuGranted: run.metrics?.cpuGranted ?? null, gpuGranted: run.metrics?.gpuGranted ?? null,
    provider: run.metrics?.provider ?? null, memoryMaximumBytes: run.metrics?.memoryMaximumBytes ?? null,
    heapBytes: run.heapBytes, workerReused: run.metrics?.workerReused ?? null,
    threadReconfigured: run.metrics?.threadReconfigured ?? null, modelReconfigured: run.metrics?.modelReconfigured ?? null,
    admissionWaitMs: Number.isFinite(run.metrics?.admissionWaitMs) ? run.metrics.admissionWaitMs : null,
    ...(run.metrics?.retry ? {recovery: structuredClone(run.metrics.retry)} : {})
  }));
  const caps = values.map(value => value.neuralMemoryMaximumBytes).filter(value => Number.isSafeInteger(value) && value > 0);
  const sharedBroker = getExecutionScheduler(budget).snapshot();
  return {
    independentZones: {...concurrency, internalThreadsPerWorker: uniform, admittedThreadsPerWorker: range,
      meaning: 'Region tasks include cache lookups; thread teams below are admitted by the shared broker, not physical CPU utilization'},
    wasmMaximumBytes: caps.length ? Math.max(...caps) : null, wasmMaximumScope: 'Completed model-grid admission, including cached grid provenance', runtimeMaximumBytes: 2 * 1024 ** 3,
    ...(cvPools.length?{pipelineCvPools:cvPools}:{}),neuralPool: {
      enabled: true, scope: 'Successful final useful inferences in this request; cache-only views perform none', jobs: runs.length,
      admittedTeams: teams, workerReuses: runs.filter(run => run.metrics?.workerReused === true && !run.metrics?.threadReconfigured).length,
      modelReuses: runs.filter(run => run.metrics?.workerReused === true && !run.metrics?.threadReconfigured && !run.metrics?.modelReconfigured).length,
      runtimeInitializations: runs.filter(run => run.metrics?.workerReused === false || run.metrics?.threadReconfigured === true).length,
      modelInitializations: runs.filter(run => run.metrics?.workerReused === false || run.metrics?.threadReconfigured === true || run.metrics?.modelReconfigured === true).length,
      initializationMeaning: 'Initializations of successful final executions; retry evidence is retained per team',
      preflightExecutions: runs.reduce((sum, run) => sum + (run.metrics?.preflightExecutions ?? 0), 0),
      laneSnapshots: [...latest].map(([laneIndex, run]) => ({laneIndex, scope: 'Cumulative counters of this lane at its latest completed inference', pool: structuredClone(run.metrics?.pool ?? null), runtime: structuredClone(run.metrics?.runtime ?? null)})),
      sharedBroker: {...sharedBroker, observationPhase: 'After model-grid work, before result projection', observedAt: Date.now(), scope: 'Shared engine snapshot with cumulative counters; not a per-request wait-time or physical-utilization measurement'}
    }
  };
}
export function createSegmentationAnalysis({budget, prepare, inference, project, createLane}) {
  requireValue(budget && prepare && inference?.model && project, 'Actual segmentation pipeline required');
  const model = inference.model, rawBytes = model.side ** 2 * (model.kind === 'softmax' ? 3 : 1) * 4, prefix = 'segmentation-' + (++sequence) + ':';
  const sourceResolution=model.family==='selfdm-proposal';
  const bytesForZone=zone=>sourceResolution?(zone.bounds[2]-zone.bounds[0])*(zone.bounds[3]-zone.bounds[1])*4:rawBytes;
  const lanes = [{prepare, inference}];
  let revision = 0, current, tail = Promise.resolve(), last, disposed = false, closing = false, closeTask;
  const windowContexts=new Map();let windowIndexRelease;
  const windowContext=id=>{const key=windowContexts.get(id);return key?budget.get(key)?.value:null;};
  const admitWindow=id=>{if(!id)return;if(!windowContexts.has(id)&&windowContexts.size>=256)throw new EngineError('SOURCE_REGION_NATIVE_ZONE_LIMIT','At most256 autonomous native window contexts may be retained; retire prior contexts before new analysis.');windowIndexRelease??=budget.reserve(65536);};
  const rememberWindow=context=>{
    const id=context.analysisWindowIdentity;if(!id)return false;
    admitWindow(id);const key=prefix+'window:'+id;
    budget.put(key,{value:context,byteLength:256+2*sourceRegionTransportBytes(context,{allowUndefined:true,allowAliases:true})});windowContexts.set(id,key);return !!budget.get(key);
  };
  const retiringLanes = new Map();
  async function retireLane(lane) {
    requireValue(lane !== lanes[0], 'The main segmentation lane belongs to the caller');
    let owners = retiringLanes.get(lane);
    if (!owners) {
      owners = new Map([['inference', () => lane.inference.dispose()], ['prepare', () => lane.prepare.dispose()]]);
      retiringLanes.set(lane, owners);
    }
    await retireCompositeOwners([...owners].map(([key, retire]) => async () => {await retire(); owners.delete(key);}));
    retiringLanes.delete(lane);
    const index = lanes.indexOf(lane); if (index > 0) lanes.splice(index, 1);
  }
  const validate = (width, height, zones, mode, segmented = false) => {
    requireValue([width, height].every(v => Number.isInteger(v) && v > 0 && v <= (segmented ? 131072 : 8192)) && (segmented || width * height <= 32 * 1024 ** 2), 'Source geometry');
    requireValue(['regions', 'whole-image'].includes(mode) && Array.isArray(zones) && zones.length > 0 && zones.length <= 256, 'Explicit active zones');
    const ids = new Set();
    for (const zone of zones) {
      const b = zone.bounds, minimum = mode === 'whole-image' ? 1 : 8;
      requireValue(typeof zone.id === 'string' && zone.id.length > 0 && zone.id.length <= 128 && !ids.has(zone.id) && ['region', 'envelope', 'whole-image'].includes(zone.kind), 'Unique zone provenance'); ids.add(zone.id);
      requireValue(Array.isArray(b) && b.length === 4 && b.every(Number.isInteger) && b[0] >= 0 && b[1] >= 0 && b[2] <= width && b[3] <= height && b[2] - b[0] >= minimum && b[3] - b[1] >= minimum, 'Half-open source bounds');
    }
    if (mode === 'whole-image') requireValue(zones.length === 1 && JSON.stringify(zones[0].bounds) === JSON.stringify([0, 0, width, height]), 'Whole source required');
  };
  const start = (work, options = {}) => {
    requireValue(!disposed && !closing, 'Segmentation session disposed'); current?.abort(); const controller = new AbortController(), id = ++revision, previous = tail; current = controller;
    const abort = () => controller.abort(); options.signal?.addEventListener('abort', abort, {once: true}); if (options.signal?.aborted) controller.abort();
    const check = () => {checkAbort(controller.signal); if (id !== revision || disposed) throw new EngineError('CANCELLED', 'Superseded segmentation result');};
    const progress = event => {check(); options.onProgress?.({...event, revision: id}); check();};
    const task = (async () => {try {await previous; check(); return await work({signal: controller.signal, check, progress, revision: id});} finally {options.signal?.removeEventListener('abort', abort); if (current === controller) current = null;}})();
    tail = task.catch(() => {}); return task;
  };
  const finish = async (context, values, job, counts) => {
    const projectionStarted = performance.now();
    // Useful sessions stay warm while they leave room for the requested result.
    // Segmented stores otherwise choose disk before calling Budget.room(), so
    // retire our idle ONNX helpers first instead of forcing large planes to disk.
    // This also applies to the single-lane hybrid worker: zone concurrency and
    // ownership of reclaimable sessions are independent capabilities.
    let releasedSessionBytes = 0;
    if (context.layout === 'segmented' && typeof inference.releaseIdle === 'function') {
      const resultAndStaging = context.width * context.height * (model.kind === 'softmax' ? 15 : 7) + 96 * 1024 ** 2;
      for (let i = lanes.length - 1; i >= 0 && budget.limit - budget.total() < resultAndStaging; i--) {
        const bytes = lanes[i].inference.residentBytes ?? 0;
        lanes[i].inference.releaseIdle?.(); releasedSessionBytes += bytes - (lanes[i].inference.residentBytes ?? 0);
      }
    }
    const result = await project.run({...context, side: model.side, kind: model.kind, zones: context.zones.map((zone, i) => ({...zone, raw: values[i].raw,...(sourceResolution?{rawWidth:values[i].rawWidth,rawHeight:values[i].rawHeight}:{})}))}, {signal: job.signal, onProgress: job.progress});
    try {
      job.check(); const resultId = prefix + job.revision, analysisId = context.analysisId ?? resultId;
      result.metadata = {...result.metadata, modelId: model.id, variant: model.variant, backend: inference.backend ?? 'cpu', execution: {...context.execution, projectionReleasedSessionBytes: releasedSessionBytes}, timings: {...counts.timings, projectionMs: performance.now() - projectionStarted}, pixelSha256: context.pixelSha256, resultId, analysisId, revision: job.revision, sourceProvenance: context.provenance, inferences: counts.inferences, cache_hits: counts.cacheHits, inference_performed: counts.inferences > 0, zones: result.metadata.zones.map((zone, i) => ({...zone, kind: context.zones[i].kind}))};
      if(values.some(value=>value.pipelineMetadata))result.metadata.nativePipelines=context.zones.map((zone,i)=>({zoneId:zone.id,...structuredClone(values[i].pipelineMetadata)}));
      last = {...context, allZones: context.allZones ?? context.zones, resultId, analysisId, resultMetadata: structuredClone(result.metadata)};if(context.analysisWindowIdentity)rememberWindow(last);return result;
    } catch (error) {await retireCompositeOwners([() => result.release()], {primary:error}); throw error;}
  };
  return {
    get idleInferenceBytes() {return lanes.reduce((sum,lane)=>sum+(lane.inference.residentBytes??0),0);},
    run({pixels, inputSource, zones, mode = 'regions', exclusions = [], compare = false, provenance = null, scientificScope,analysisWindowIdentity}, options) {
      requireValue(!disposed && !closing, 'Segmentation session disposed');
      requireValue(analysisWindowIdentity===undefined||/^[a-f0-9]{64}$/.test(analysisWindowIdentity),'Exact native window identity required');
      admitWindow(analysisWindowIdentity);
      const segmented=!!inputSource,width=segmented?inputSource.width:pixels?.width,height=segmented?inputSource.height:pixels?.height;
      requireValue(segmented ? pixels===undefined && typeof inputSource.region==='function' && typeof inputSource.sha256==='function' : pixels?.data instanceof Uint8Array && pixels.data.buffer instanceof ArrayBuffer && pixels.data.length === pixels.width * pixels.height * 3, 'Contiguous qualified RGB8 required');
      requireValue(Array.isArray(exclusions) && !exclusions.length && compare === false, 'Exclusions and Compare are unsupported by native CMSeg/MGCF');
      validate(width, height, zones, mode, segmented);
      requireValue(scientificScope===undefined||scientificScope?.sourceScope&&typeof scientificScope.identity==='string'&&scientificScope.metadata?.width===width&&scientificScope.metadata?.height===height,'Prepared segmentation scientific scope required');
      const context = {...(analysisWindowIdentity?{analysisWindowIdentity}:{}),width, height, layout:segmented?'segmented':'contiguous', mode, provenance: structuredClone(provenance), ...(scientificScope?{scientificScope:{scope:structuredClone(scientificScope.sourceScope),width,height,sourceSha256:scientificScope.metadata.sourceSha256,identity:scientificScope.identity,policy:'native-candidate-domain-v2'}}:{}), zones: zones.map(z => ({id: z.id, kind: z.kind, bounds: [...z.bounds]}))}; last = null;
      return start(async job => {
        const pinned = [], inserted = []; let sourceRelease, complete = false;
        try {
          const snapshotStarted = performance.now();
          const timings = {cropMs: 0, preparationMs: 0, neuralRpcMs: 0, modelLoadMs: 0, inferenceMs: 0, outputCopyMs: 0, gpuWriteBytes: 0, gpuReadBytes: 0, aggregation:'Per-task phase durations are summed across zones and pipeline graph stages; concurrent tasks can overlap. zoneWallMs, projectionMs and totalMs describe elapsed wall time.'};
          let source;if(segmented)context.pixelSha256=await inputSource.sha256({signal:job.signal,onProgress:job.progress});else{sourceRelease=budget.reserve(pixels.data.byteLength*3);source=pixels.data.slice();context.pixelSha256=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',source)),b=>b.toString(16).padStart(2,'0')).join('');}job.check();
          timings.snapshotAndHashMs = performance.now() - snapshotStarted;
          let inferences = 0, cacheHits = 0, completedZones = 0;const parameterRuns=[],sessionRuns=[],neuralRuns=[];
          const groups = [], byKey = new Map();
          for (let i = 0; i < context.zones.length; i++) {
            const zone = context.zones[i];
            zone.cacheKey = prefix + JSON.stringify([model.id, context.pixelSha256, context.width, context.height, zone.bounds,...(context.scientificScope?[context.scientificScope.policy,context.scientificScope.identity]:[])]);
            let group = byKey.get(zone.cacheKey);
            if (!group) {group = {index:i, indices:[]}; byKey.set(zone.cacheKey, group); groups.push(group);}
            group.indices.push(i);
          }
          // A prior downsizing failure may have retired only part of a lane.
          // Finish those ACKs before selecting or reusing any execution lane.
          for (const lane of [...retiringLanes.keys()]) await retireLane(lane);
          const wanted = createLane ? segmentationZoneConcurrency({budget,model,lanes,zones:groups.map(g=>context.zones[g.index]),segmented}) : 1;
          while (lanes.length > wanted) await retireLane(lanes.at(-1));
          while (lanes.length < wanted) lanes.push(createLane());
          const zoneStarted = performance.now(),analysisToken={},onnx=emptyOnnxLifecycle();
          const scheduled = await runSegmentationZones({count:groups.length,lanes,signal:job.signal,run:async (groupIndex,lane,signal) => {
            job.check(); const group=groups[groupIndex],i=group.index,zone = context.zones[i], [x0, y0, x1, y1] = zone.bounds, width = x1 - x0, height = y1 - y0;
            let value = budget.get(zone.cacheKey);
            if (value) {pinned.push(budget.reserve(value.raw.byteLength)); cacheHits++;}
            else {
              const cropRelease = segmented?null:budget.reserve(width * height * 3); let prepared, output;
              try {
                const cropStarted = performance.now();
                let input;if(segmented)input=inputSource.region(zone.bounds);else{const crop = new Uint8Array(width * height * 3); let stamp = performance.now();
                for (let y = 0; y < height; y++) {const offset = ((y + y0) * context.width + x0) * 3; crop.set(source.subarray(offset, offset + width * 3), y * width * 3); if (performance.now() - stamp >= 8) {await controlCheckpoint(signal); stamp = performance.now();}}
                input={data:crop,width,height};}
                const onProgress = event => job.progress({...event, zone: zone.id, zoneIndex: i, completedZones, totalZones: context.zones.length});
                timings.cropMs += performance.now() - cropStarted; const prepareStarted = performance.now();
                prepared = await lane.prepare.run({...input, side: model.side}, {signal, onProgress});
                timings.preparationMs += performance.now() - prepareStarted; const inferStarted = performance.now();
                output = await lane.inference.run(prepared.inferenceInput??prepared.tensor, {signal, onProgress, analysisToken, sourceKey:zone.cacheKey,...(context.scientificScope?{scientificScope:{...context.scientificScope,bounds:[...zone.bounds]}}:{})}); job.check();
                countOnnx(onnx,output.onnxLifecycle);
                if(output.parameterCache)parameterRuns.push(output.parameterCache);
                if(output.sessionCache)sessionRuns.push(output.sessionCache);
                if(model.family?.startsWith('selfdm'))neuralRuns.push({zoneIndex:i,zoneIds:group.indices.map(index=>context.zones[index].id),laneIndex:lanes.indexOf(lane),heapBytes:output.heapBytes,metrics:structuredClone(output.metrics??{})});
                timings.neuralRpcMs += performance.now() - inferStarted;
                for (const name of ['modelLoadMs', 'inferenceMs', 'outputCopyMs', 'gpuWriteBytes', 'gpuReadBytes', 'correlationMs', 'backboneMs', 'backboneSetupMs', 'parameterLoadMs', 'attentionMatmulMs', 'graphDistanceMs', 'correlationGpuMs']) timings[name] = (timings[name] ?? 0) + (output.timings?.[name] ?? 0);
                if(model.splitGraph)for(const name of ['encoderMs','headMs'])timings[name]=(timings[name]??0)+(output.timings?.[name]??0);
                requireValue(output.raw instanceof Float32Array && output.raw.byteLength === bytesForZone(zone), 'Actual model probability grid required');
                const actualRawBytes=bytesForZone(zone);pinned.push(budget.reserve(actualRawBytes)); value = {raw: output.raw, byteLength: actualRawBytes,...(sourceResolution?{rawWidth:zone.bounds[2]-zone.bounds[0],rawHeight:zone.bounds[3]-zone.bounds[1]}:{}), heapBytes: output.heapBytes, gpuPeakBufferBytes: output.gpu?.peakAccountedBytes ?? 0, parameterCache:output.parameterCache, sessionCache:output.sessionCache, correlationWorkers: output.workers ?? 0, correlationHeapBytes: output.correlationObservedHeapBytes ?? 0, ...(model.family?.startsWith('selfdm')?{neuralMemoryMaximumBytes:output.metrics?.memoryMaximumBytes}:{}),...(output.metadata?{pipelineMetadata:{...structuredClone(output.metadata),coordinateFrame:'input-rectangle-pixels',originalBounds:[...zone.bounds],originalOrigin:zone.bounds.slice(0,2)}}:{})}; budget.put(zone.cacheKey, value); if (budget.get(zone.cacheKey) === value) inserted.push(zone.cacheKey); inferences++;
              } finally {output?.release(); prepared?.release(); cropRelease?.();}
            }
            cacheHits += group.indices.length - 1; completedZones += group.indices.length;
            job.progress({phase: 'zone-complete', completed: completedZones, total: context.zones.length, inferences, cacheHits});
            return value;
          }});
          timings.zoneWallMs = performance.now() - zoneStarted;
          const values = new Array(context.zones.length);
          groups.forEach((group,i)=>group.indices.forEach(index=>{values[index]=scheduled.values[i];}));
          context.execution = {...measuredOnnx(onnx,inferences,model),...(model.splitGraph?{onnxStages:2,stageBackends:model.stageBackends.slice(),intermediateBytes:640*40*40*4+8}:{}),...(values.some(v=>v.sessionCache)?{sessionCache:{enabled:true,...Object.fromEntries(['creations','reuses','pressureEvictions'].map(key=>[key,sessionRuns.reduce((n,v)=>n+(v[key]??0),0)]))}}:{}),...(values.some(v=>v.parameterCache)?{parameterCache:{enabled:true,...Object.fromEntries(['hits','misses','hitBytes','fetchBytes','evictions'].map(key=>[key,parameterRuns.reduce((n,v)=>n+(v[key]??0),0)])),sessionPeakResidentBytes:Math.max(...values.map(v=>v.parameterCache?.sessionPeakResidentBytes??0))}}:{}),backend: inference.backend ?? 'cpu', independentZones: scheduled.concurrency, wasmMaximumBytes: 512 * 1024 ** 2, gpuMaximumBytes: inference.gpuMaximumBytes ?? (inference.backend === 'webgpu-cpu' ? 512 * 1024 ** 2 : 0), observedHeapBytes: Math.max(...values.map(v => v.heapBytes ?? 0)), gpuPeakBufferBytes: Math.max(...values.map(v => v.gpuPeakBufferBytes ?? 0)), ...(model.family === 'vig' ? {graphDistanceBackend:inference.graphDistanceBackend??'wasm-cpu',convolutionWorkerMaximumBytes:64*1024**2, observedConvolutionWorkers:Math.max(...values.map(v=>v.correlationWorkers??0))} : {}), ...(model.family === 'tnt' ? {attentionBackend:inference.attentionBackend??'wasm-cpu',linearWorkerMaximumBytes:64*1024**2, observedLinearWorkers:Math.max(...values.map(v=>v.correlationWorkers??0))} : {}), ...(model.family === 'cmseg' ? {correlationBackend:inference.correlationBackend??'wasm-cpu',correlationWorkerMaximumBytes: 64 * 1024 ** 2, observedCorrelationWorkers: Math.max(...values.map(v => v.correlationWorkers ?? 0)), observedCorrelationHeapBytes: Math.max(...values.map(v => v.correlationHeapBytes ?? 0))} : {})};
          if(model.family?.startsWith('selfdm'))Object.assign(context.execution,commonNeuralExecution(neuralRuns,values,scheduled.concurrency,budget));
          const result = await finish(context, values, job, {inferences, cacheHits, timings}); complete = true; return result;
        } finally {if (!complete) inserted.forEach(key => budget.remove(key)); pinned.forEach(free => free()); sourceRelease?.();}
      }, options);
    },
    reproject({analysisId, zoneIds,analysisWindowIdentity}, options) {
      const selected=analysisWindowIdentity?windowContext(analysisWindowIdentity):last;
      if(analysisWindowIdentity&&!selected)throw new EngineError('CACHE_MISS','Autonomous window context evicted; explicit analysis required');
      requireValue(!disposed && !closing && selected && analysisId === selected.analysisId && Array.isArray(zoneIds) && zoneIds.length > 0 && new Set(zoneIds).size === zoneIds.length, 'Current analysis and nonempty unique zone subset required');
      const context = structuredClone(selected), selectedIds = new Set(zoneIds); requireValue(zoneIds.every(id => context.allZones.some(zone => zone.id === id)), 'Only cached analysis zones may be requested');
      if(context.execution?.onnxLifecycle)context.execution.onnxLifecycle=emptyOnnxLifecycle();
      if(context.execution?.sessionCache)for(const key of ['creations','reuses','pressureEvictions'])context.execution.sessionCache[key]=0;
      if(context.execution?.parameterCache)for(const key of ['hits','misses','hitBytes','fetchBytes','evictions'])context.execution.parameterCache[key]=0;
      context.zones = context.allZones.filter(z => selectedIds.has(z.id)); validate(context.width, context.height, context.zones, context.mode, context.layout==='segmented');
      return start(async job => {
        const values = context.zones.map(z => budget.get(z.cacheKey)); if (values.some(v => !v)) throw new EngineError('CACHE_MISS', 'Model grids evicted; explicit analysis required');
        if(model.family?.startsWith('selfdm'))Object.assign(context.execution,commonNeuralExecution([],values,{requested:0,observed:0,memoryBackoffs:0},budget));
        const release = budget.reserve(values.reduce((sum,v)=>sum+v.raw.byteLength,0)); try {return await finish(context, values, job, {inferences: 0, cacheHits: values.length});} finally {release();}
      }, options);
    },
    readRaw(resultId,{analysisWindowIdentity}={}) {
      const context=analysisWindowIdentity?windowContext(analysisWindowIdentity):last;
      if(analysisWindowIdentity&&!context)throw new EngineError('CACHE_MISS','Autonomous window context evicted; explicit analysis required');
      requireValue(!disposed && !closing && !current && context?.resultId === resultId, 'Current completed result required');
      const values = context.zones.map(z => budget.get(z.cacheKey)); if (values.some(v => !v)) throw new EngineError('CACHE_MISS', 'Model grids evicted; explicit analysis required');
      const release = budget.reserve(values.reduce((sum,v)=>sum+v.raw.byteLength,0)*2);
      try {return {width: context.width, height: context.height, rawGrids: values.map((v, i) => ({id: context.zones[i].id, kind: context.zones[i].kind, bounds: [...context.zones[i].bounds], raw: v.raw.slice(),...(sourceResolution?{raw_shape:[1,v.rawHeight,v.rawWidth]}:{})})), metadata: {...structuredClone(context.resultMetadata), ...(sourceResolution?{raw_shapes:values.map(v=>[1,v.rawHeight,v.rawWidth])}:{raw_shape: [model.kind === 'softmax' ? 3 : 1, model.side, model.side]}), raw_filter_applied: false}, release};}
      catch (error) {release(); throw error;}
    },
    windowMetadata(identity){return windowContext(identity)?.windowMetadata;},
    retainWindowMetadata(identity,metadata){const context=windowContext(identity);if(!context)return false;return rememberWindow({...context,windowMetadata:structuredClone(metadata)});},
    cancel() {current?.abort(); revision++;},
    dispose() {
      if (closeTask) return closeTask; if (disposed) return Promise.resolve();
      closing = true; current?.abort(); revision++;
      const task = closeTask = Promise.resolve().then(async () => {
        await tail;
        const owned = new Set([...lanes.slice(1), ...retiringLanes.keys()]);
        await retireCompositeOwners([...owned].map(lane => () => retireLane(lane)).concat(() => {budget.clearPrefix(prefix);windowContexts.clear();windowIndexRelease?.();windowIndexRelease=undefined;last = null;}));
        disposed = true;
      });
      task.then(() => {}, () => {if (closeTask === task) closeTask = null;}); return task;
    }
  };
}
