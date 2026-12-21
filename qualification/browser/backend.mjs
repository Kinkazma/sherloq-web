// Batch runner 0.35: run.backend is the RECIPE (batch-runner.js:111).
// Only auto/cpu/webgpu are selectable. Mixed and accelerated are observation targets.
// Classify useful computation, never cache transport or an adapter probe.
const result=(status,actual,...evidence)=>({status,actual,evidence});
const unknown=why=>result('unknown','unknown',why);
const positive=x=>Number.isSafeInteger(x)&&x>0;
const cpu=x=>['cpu','cpu-wasm','wasm','wasm-simd','wasm-workers','onnxruntime-wasm'].includes(x);
const stagesHit=stages=>Object.values(stages??{}).some(v=>v===true);
function cached(m) {
  // useful-owner-facts.js:10 + pixel-useful-operation.js:75. Do not confuse
  // a resident model/session or an inexpensive tone table with a cached result.
  const c=m.cache;
  return c==='hit'||c==='partial'||c?.result===true||c?.analysis===true||
    c?.coreAnalysis===true||c?.neural===true||c?.field===true||stagesHit(c?.stages)||
    (Array.isArray(c?.windowStages)&&c.windowStages.some(w=>stagesHit(w?.stages)))||
    ['analysisCacheHit','analysisCached','filterCacheHit','statisticsCached','coefficientsCached',
     'residualCached','displayCached','maskCached','baseCached','searchCached','flowCached',
     'grayCached','qualityCurveCached','promotedPreview'].some(k=>m[k]===true)||
    m.inferences===0||m.inferenceCalls===0||m.nativeInferenceCalls===0||m.nativeAnalysisCalls===0;
}
function dispatched(g) {
  return g?.observed===true && g.actualGpuWork===true && positive(g.dispatches) && positive(g.submissions);
}

// These CPU implementations omit usefulWork and metrics.backend. Require the
// current input and completion counters from those particular implementations.
function currentSegment(op,m,p,shape) {
  return p.operation===op && p.backend==='cpu' && p.layout==='segmented' &&
    m.cache?.result===false && m.actualCpuWork!==false && !m.actualGpuWork &&
    m.scheduling?.taskExecutions===1 && !m.scheduling?.retry &&
    positive(shape?.width) && positive(shape?.height) &&
    typeof shape.inputSha256==='string' && /^[a-f0-9]{64}$/.test(shape.inputSha256) &&
    p.originalSha256===shape.inputSha256 && positive(m.workers);
}

const storedPool='global-gray-jpeg-stored-worker-pool';
const storedSerial='global-gray-jpeg-stored-serial';
const paddedArea=({width,height})=>Math.ceil(width/8)*8*Math.ceil(height/8)*8;
const storedSize=shape=>positive(shape?.width)&&positive(shape?.height)&&paddedArea(shape)*6+8192>16*2**20;

// segmented-recompression.js:59-65 routes large inputs to jpeg-gray-stream-pool.js.
// The wrapper overwrites recompressions on a serial retry. Never reconstruct
// completed work across that boundary or count a requeued worker quality.
function storedJpeg(m,p,shape) {
  if (!currentSegment('jpeg.quality',m,p,shape) || !storedSize(shape) ||
      shape.width>65500 || shape.height>65500 ||
      p.native!=='jpeg_quality.py + jpeg_curve.py' || ![null,'quality-model'].includes(p.params?.modelId) ||
      p.params.recompression!==undefined || m.experimentalRecompression || m.recompressionPlan ||
      m.qualityZeroAlias || m.rowsPerChunk!==undefined || m.cache.scalarHits!==0 ||
      m.recompressions!==100 || m.workers>100 || !positive(m.sourcePasses) || m.sourcePasses>200 ||
      m.scheduling.retry!==null || m.scheduling.preflightExecutions!==0 ||
      !positive(m.scheduling.ceiling) || m.scheduling.ceiling>100 || m.workers>m.scheduling.ceiling)
    return null;
  const {width,height}=shape;
  // rgbRecompressionPlan, grayPoolShape and createGrayStreamKernel. A pass
  // reads at most 32 RGB rows. WASM starts with 256 64 KiB pages per codec.
  const heap=Math.ceil((8*2**20+width*3*48)/2**24)*2**24;
  if (m.maxSourceWindowBytes!==3*width*Math.min(height,32) ||
      m.codecHeapMaximumBytes!==heap || !positive(m.codecHeapCapacityBytes) ||
      m.codecHeapCapacityBytes<2**24 || m.codecHeapCapacityBytes>heap || m.codecHeapCapacityBytes%65536 ||
      !['memory','temporary','mixed'].includes(m.encodedStorage) ||
      !positive(m.maximumEncodedBytes) || m.maximumEncodedBytes>paddedArea(shape)*2+2048) return null;
  const {kernel,workers,sourcePasses,recompressions,codecHeapCapacityBytes,codecHeapMaximumBytes,
    maxSourceWindowBytes,encodedStorage,maximumEncodedBytes,transportRecoveries,totalCodecHeapMaximumBytes}=m;
  const {taskExecutions,preflightExecutions,retry,ceiling}=m.scheduling;
  const receipt={schema:'sherloq.jpeg-stored/1',kernel,workers,sourcePasses,recompressions,width,height,
    originalSha256:p.originalSha256,native:p.native,layout:p.layout,modelId:p.params.modelId,
    resultCached:m.cache.result,scalarHits:m.cache.scalarHits,taskExecutions,preflightExecutions,retry,ceiling,
    codecHeapCapacityBytes,codecHeapMaximumBytes,maxSourceWindowBytes,encodedStorage,maximumEncodedBytes};
  if (kernel===storedSerial && ceiling===1 && workers===1 && sourcePasses===200 &&
      m.elastic===undefined && transportRecoveries===undefined && totalCodecHeapMaximumBytes===undefined)
    return receipt;
  const {batches,batchWorkers,peakWorkers}=m.elastic??{};
  if (kernel!==storedPool || ceiling<=1 || transportRecoveries!==0 || peakWorkers!==workers ||
      totalCodecHeapMaximumBytes!==workers*heap || !Array.isArray(batchWorkers) ||
      batchWorkers.length!==batches || 2*batches!==sourcePasses ||
      ![...batchWorkers].every(n=>positive(n)&&n<=workers) ||
      batchWorkers.reduce((a,b)=>a+b,0)!==100 || Math.max(...batchWorkers)!==workers) return null;
  return {...receipt,transportRecoveries,totalCodecHeapMaximumBytes,batches,peakWorkers,batchWorkers:[...batchWorkers]};
}

function segmentedCPU(op,m,p,shape) {
  if (!currentSegment(op,m,p,shape)) return null;
  // segmented-adjust.js, adjust-stage.js and adjust-workers.js. The loop
  // reads and commits one output block per row group. A cache hit skips it.
  if (op==='inspection.adjust' && p.native==='adjust.py' &&
      m.analysisCacheHit===false && m.cache.analysis===false &&
      positive(m.rowsPerBlock) && m.blocks===Math.ceil(shape.height/m.rowsPerBlock) &&
      m.sourceReads===m.blocks && m.workers<=m.blocks &&
      m.workerJobs===(m.workers===1?0:m.blocks) && positive(m.arithmeticHeapCapacityBytes) &&
      m.retainedResultBytes===3*shape.width*shape.height)
    return ['segmented-adjust', 'sourceReads='+m.sourceReads, 'blocks='+m.blocks,
      'rowsPerBlock='+m.rowsPerBlock,'workerJobs='+m.workerJobs,'rgbBytes='+m.retainedResultBytes];
  // segmented-recompression(-pool).js and jpeg-stream-worker.js. Each group
  // of qualities requires a write and a read through the CPU scanline codec.
  // tool-client.js assigns quality-model even with JPEG quantization tables.
  // Its optional prediction uses CPU tree traversal in numeric-tree-model.js.
  if (op==='jpeg.quality' && p.native==='jpeg_quality.py + jpeg_curve.py' &&
      [undefined,null,'quality-model'].includes(p.params?.modelId) &&
      !p.params?.recompression && !m.experimentalRecompression &&
      m.cache.scalarHits===0 && m.recompressions===100 && m.workers<=100 &&
      positive(m.codecHeapCapacityBytes) && positive(m.rowsPerChunk) &&
      positive(m.sourcePasses) && m.sourcePasses%2===0 &&
      m.sourcePasses>=2*Math.ceil(100/m.workers) && m.sourcePasses<=200 &&
      (m.kernel==='global-jpeg-scanlines-pool'||m.kernel==='global-jpeg-scanlines'&&m.workers===1))
    return [m.kernel,'recompressions='+m.recompressions,'sourcePasses='+m.sourcePasses,'workers='+m.workers];
  return null;
}

// Composite can reuse the residual when computing the map for the first time.
// The result cache alone does not establish a fresh Noiseprint invocation.
function noNoiseprintCall(m){
  const n=m.providerExecutions;
  return n?.observed===true&&n.webgpu===0&&n.wasm===0&&n.unknown===0;
}

// Attach only the plan of the graph selected in this result's NPZ. Counts
// concern completed calls, not elapsed time or the backend of the statistics.
export function noiseprintPlan(run,quality,{inputSha256}){
  const m=run?.metrics,e=m?.execution,rows=e?.noiseprint,p=run?.provenance;
  if(run?.operation!=='composite'||!rows||run.status!=='done'||run.partial||run.error||run.exportError)return;
  if(typeof inputSha256!=='string'||!/^[a-f0-9]{64}$/.test(inputSha256)||
     p?.originalSourceSha256!==inputSha256||run.sourceRegionDomain||p.sourceRegionDomain||
     !Number.isInteger(quality)||quality<51||quality>101||
     ![0,quality].includes((run.effectiveParams??run.params)?.quality))return {omitted:'unbound'};
  if(run.reused===true||m.cache?.result===true||m.cache?.neural===true)return {omitted:'reused'};
  if(noNoiseprintCall(m))return {omitted:'no-current-inference'};
  const n=m.providerExecutions,count=x=>Number.isSafeInteger(x)&&x>=0;
  if(m.cache?.result!==false||n?.observed!==true||![n.webgpu,n.wasm,n.unknown].every(count))
    return {omitted:'missing-counters'};
  if(!Array.isArray(rows)||!rows.length||rows.length>2||rows.some(item=>
      item?.name!==String(quality)||!['webgpu','wasm'].includes(item.provider)||!positive(item.calls))||
      rows.length===2&&rows[0].provider===rows[1].provider)return {omitted:'unbound'};
  const calls=rows.reduce((sum,item)=>sum+item.calls,0);
  if(!positive(calls)||calls!==n.webgpu+n.wasm+n.unknown)return {omitted:'different-counts'};
  const {noiseprintStep:step,noiseprintWorkers:workers,noiseprintRecovery:r}=e;
  if(!positive(step)||!positive(workers)||!count(r?.refusals)||!count(r.plannedSplits))
    return {omitted:'missing-grid'};
  const recovery={refusals:r.refusals,plannedSplits:r.plannedSplits};
  const f=r.first;
  if(r.refusals&&['MEMORY_LIMIT','GPU_OUT_OF_MEMORY','MEMORY_ALLOCATION'].includes(f?.code)&&
     positive(f.width)&&positive(f.height)&&count(f.completed)&&typeof f.poolCalled==='boolean')
    recovery.first={code:f.code,width:f.width,height:f.height,completed:f.completed,poolCalled:f.poolCalled};
  if(positive(r.minThreads)&&positive(r.maxThreads)&&r.minThreads<=r.maxThreads&&count(r.threadChanges))
    Object.assign(recovery,{minThreads:r.minThreads,maxThreads:r.maxThreads,threadChanges:r.threadChanges});
  return {quality,step,workers,calls,recovery};
}

// Capture the product's declarations verbatim (plus separate counters). The
// recipe, provider preference and adapter are never evidence of execution.
// 'actual' is an index into a reported label, not a hardware attestation.
// A provider call is not a classification of the whole pipeline. In particular
// an ONNX provider can run individual operators on a different processor.
function calls(metrics){
  if(metrics.cache?.result===true||metrics.cache?.neural===true)return {};
  const grouped=metrics.execution?.noiseprint;
  if(Array.isArray(grouped)&&noNoiseprintCall(metrics))return {};
  const items=Array.isArray(grouped)?grouped:metrics.execution;
  if(!Array.isArray(items)||!items.length)return {};
  const totals={webgpu:0,wasm:0,cpu:0,unknown:0};
  let observed=0;
  for(const item of items){
    if(!item||typeof item.provider!=='string')continue;
    const n=items===grouped?item.calls:1;
    if(!positive(n)||!Number.isSafeInteger(observed+n))return {};
    observed+=n;
    const key=['webgpu','wasm','cpu'].includes(item.provider)?item.provider:'unknown';
    totals[key]+=n;
    if(items===grouped){
      for(const field of ['workerReuses','retries','reusedInputBytes']){
        const x=item[field];
        if(Number.isSafeInteger(x)&&x>=0&&Number.isSafeInteger((totals[field]??0)+x))
          totals[field]=(totals[field]??0)+x;
      }
    }else if(item.gpuExecution?.observed===true){
      for(const field of ['dispatches','submissions']){
        const x=item.gpuExecution[field];
        if(Number.isSafeInteger(x)&&x>=0&&Number.isSafeInteger((totals[field]??0)+x))
          totals[field]=(totals[field]??0)+x;
      }
    }
  }
  return observed?totals:{};
}

// Both ai-detectors workers append one timing only after session.run() and
// tensor checks. A WebGPU session also permits WASM operators. Count the
// completed sessions in the returned path, never physical GPU dispatches.
function detectorExecution(run,image){
  if(run?.operation!=='ai.generation.detect')return;
  const m=run.metrics??{},stages=m.stages;
  if(image?.reused===true||run.reused===true)
    return {detectorSource:image?.reused?'image.reused':'run.reused',resultReused:true,sessionRuns:0};
  if(!Array.isArray(stages)||typeof m.cache?.hit!=='boolean')return;
  if(m.cache.hit)return stages.length?{detectorOmitted:'cache-conflict'}:
    {detectorSource:'cache.hit',resultReused:true,sessionRuns:0};
  // ai-detectors-runtime validates 2..32 stages for each supported detector.
  if(stages.length<2||stages.length>32)return {detectorOmitted:'stage-count'};
  let wasmOnlyRuns=0,webgpuWithWasmRuns=0;
  for(const item of stages){
    if(!Number.isFinite(item?.computeMs)||item.computeMs<0)return {detectorOmitted:'stage-timing'};
    if(item.backend==='cpu')wasmOnlyRuns++;
    else if(item.backend==='webgpu')webgpuWithWasmRuns++;
    else return {detectorOmitted:'stage-backend'};
  }
  return {detectorSource:'metrics.stages',resultReused:false,sessionRuns:stages.length,
    wasmOnlyRuns,webgpuWithWasmRuns,
    ...(typeof m.modelCache?.hit==='boolean'&&{modelCacheHit:m.modelCache.hit}),
    ...(Number.isFinite(m.inferenceMs)&&m.inferenceMs>=0&&{inferenceMs:m.inferenceMs})};
}

import {cloneExecution} from './clone-execution.mjs';

export function observeRoute(run,image) {
  const m=run?.metrics??{},u=m.usefulWork??{},p=run?.provenance??{};
  const scalar=(o,names)=>Object.fromEntries(names.split(' ').flatMap(k=>{
    const v=o?.[k];
    return typeof v==='boolean'||Number.isFinite(v)||
      typeof v==='string'&&/^[a-zA-Z0-9._:-]{1,112}$/.test(v)?[[k,v]]:[];
  }));
  const signals={
    ...scalar(m,'backend actualBackend actualCpuWork actualGpuWork backendFallback archiveFallback archiveGpuFallback kernel workers workerJobs sourceReads rowsPerBlock blocks recompressions sourcePasses transportRecoveries gpuJobs gpuRenderCalls gpuCalls gpuForwardCalls gpuDctCalls fourierFftGpuCalls gpuLookupCalls gpuUploadedBytes inferences inferenceCalls nativeInferenceCalls nativeAnalysisCalls'),
    ...scalar(m,'gpuBaseCalls gpuDctNativeFallbackBlocks gpuPairedStrips stripRows workerStarts energyCurrentGpuBands'),
    usefulWork:scalar(u,'actualBackend actualCpuWork actualGpuWork completedAfterAck cache'),
    providerExecutions:scalar(m.providerExecutions,'observed webgpu wasm unknown'),
    inferenceCallsByProvider:calls(m),
    execution:detectorExecution(run,image)??scalar(m.execution,'sessionRuns sessionReused modelLoadMs loadMs inferenceMs'),
    // These are cumulative provider counts, not a simultaneous footprint.
    // intermediateReuses is a subset of bufferReuses.
    v3Queue:scalar(m.execution?.v3Queue,'submitted confirmed failedSubmitted failedConfirmed gpuStartBytes gpuPeakBytes gpuEndBytes wasmHeapBytes bufferReuses reusedBytes intermediateReuses intermediateReusedBytes providerBufferCreates providerBufferBytes directKeyPairs directKeyBytes skippedClearBytes slicedCalls'),
    provenance:scalar(p,'backend layout'),
    run:scalar(run,'reused backendFallback archiveFallback'),
    gpuExecution:scalar(m.gpuExecution,'observed actualGpuWork dispatches submissions'),
    gpu:scalar(m.gpu,'calls blocks'),
    cache:scalar(m.cache,'result analysis coreAnalysis neural field scalarHits'),
    memory:scalar(m.memory,'budgetBytes peakAccountedBytes retainedBytes cacheBytes'),
    scheduling:scalar(m.scheduling,'taskExecutions preflightExecutions retry ceiling')
  };
  for(const [k,v] of Object.entries(signals))
    if(typeof v==='object'&&!Object.keys(v).length)delete signals[k];
  const lifecycle=cloneExecution(run,image);
  if(lifecycle)signals.cloneExecution=lifecycle;
  const declared=u.actualBackend??m.actualBackend;
  const source=u.actualBackend!=null?'usefulWork.actualBackend':m.actualBackend!=null?'metrics.actualBackend':null;
  const actual=cpu(declared)?'cpu':['mixed','hybrid','webgpu-cpu'].includes(declared)?'mixed':
    declared==='webgpu'?'webgpu':'unknown';
  // The detector and the JPEG path both emit structured fallback details.
  // A failed GPU *stage* need not imply that the entire operation ran on CPU.
  const fallbacks=[];
  for(const [owner,entry] of [['metrics',m],['run',run]]){
    for(const field of ['backendFallback','archiveFallback','archiveGpuFallback']){
      const value=entry?.[field];
      if(value===true)fallbacks.push({owner,field});
      else if(typeof value==='string'&&value.length)
        fallbacks.push({owner,field,...scalar({reason:value},'reason')});
      else if(value&&typeof value==='object'){
        const detail=scalar(value,'from to reason code policy');
        if(Object.keys(detail).length)fallbacks.push({owner,field,...detail});
      }
    }
  }
  return {actual,source,signals,...(fallbacks.length>0&&{reportedFallback:true,fallbacks})};
}

// At this instant the product has returned, but output readback and cleanup
// can still crash or stall. Never treat this pulse as a completed result.
export function batchSnapshot(images,toolId){
  const outputs=[];
  let runs=0;
  const token=v=>typeof v==='string'&&/^[a-zA-Z0-9._:-]{1,112}$/.test(v)?v:'unknown';
  for(const [index,image] of images.entries()){
    for(const run of image?.runs??[]){
      if(run?.toolId!==toolId)continue;
      runs++;
      if(outputs.length>=8)continue;
      const route=observeRoute(run);
      const row={index,state:token(run.status),files:run.files?.length??0,partial:!!run.partial,
        actual:route.actual,source:route.source,command:token(run.backend)};
      if(route.reportedFallback)row.fallbacks=route.fallbacks;
      for(const field of ['error','exportError','errorReportError']){
        if(run[field])row[field]=token(run[field].code??run[field].name);
      }
      outputs.push(row);
    }
  }
  return {images:images.length,runs,limited:runs>outputs.length,outputs};
}

export function qualify(requested,run,hardware,shape) {
  if(!['cpu','webgpu','mixed','accelerated','auto'].includes(requested))return unknown('invalid-request');
  if(!run||run.status!=='done'||run.partial||run.error||run.exportError)return result('failed','unknown','incomplete-run');
  const m=run.metrics??{}, p=run.provenance??{}, op=run.operation;
  if(typeof op!=='string' || !op || (p.operation && p.operation!==op))return unknown('operation-mismatch');
  if(run.reused||cached(m))return unknown('cached-result-or-stage');
  const u=m.usefulWork, counts=m.providerExecutions;
  const gpuWork=dispatched(m.gpuExecution)||positive(m.gpuRenderCalls)||positive(m.gpuJobs)||
    positive(m.gpuCalls)||positive(m.gpuForwardCalls)||positive(m.gpuDctCalls)||
    positive(m.fourierFftGpuCalls)||positive(m.gpu?.calls)||
    (op==='ela.bitrate'&&m.gpuArithmetic==='integer-byte-lookup'&&positive(m.gpuLookupCalls)&&positive(m.gpuUploadedBytes))||
    (m.kernel==='native-ISLOW420-GPU-and-native-coefficient-entropy'&&positive(m.gpu?.blocks));
  const evidence=[];
  let actual,jpegReceipt;
  if(counts!=null && (counts.observed!==true||counts.unknown!==0||
      ![counts.webgpu,counts.wasm].every(n=>Number.isSafeInteger(n)&&n>=0)))
    return unknown('unresolved-provider-executions');

  if (counts && counts.webgpu+counts.wasm===0) return unknown('empty-provider-executions');
  if (m.actualGpuWork===false && (gpuWork || counts?.webgpu>0 || u?.actualGpuWork===true))
    return unknown('conflicting-gpu-work');
  if (m.actualCpuWork===false && (counts?.wasm>0 || u?.actualCpuWork===true))
    return unknown('conflicting-cpu-work');

  if(op==='jpeg.quality' && ([storedPool,storedSerial].includes(m.kernel) ||
      (storedSize(shape) && p.layout==='segmented' && p.backend==='cpu' && !p.params?.recompression))){
    // Neither a provider label nor unrelated counters may rescue a partial stored curve.
    if(u!=null || counts!=null || m.execution?.sessionRuns || gpuWork || m.gpuExecution?.actualGpuWork ||
        ![undefined,true].includes(m.actualCpuWork) || ![undefined,false].includes(m.actualGpuWork) ||
        [m.backend,m.actualBackend].some(k=>k!==undefined && k!=='cpu'))
      return unknown('conflicting-jpeg-work');
    jpegReceipt=storedJpeg(m,p,shape);
    if(!jpegReceipt)return unknown('unverified-jpeg-stored-work');
    actual='cpu';
    evidence.push(m.kernel,'recompressions='+m.recompressions,'sourcePasses='+m.sourcePasses,'workers='+m.workers);
  }else if(u!=null){
    // Native useful-work evidence is emitted by index.js:1597 after ACK.
    if(u.schema!=='sherloq.useful-operation/1'||u.operation!==op||
      u.cache!=='miss'||u.completedAfterAck!==true||u.numericAdmissible!==true||
      typeof u.actualCpuWork!=='boolean'||typeof u.actualGpuWork!=='boolean')
      return unknown('unverified-useful-work');
    const cpuWork=u.actualCpuWork, gpu=u.actualGpuWork;
    if(!['cpu','hybrid','webgpu'].includes(u.actualBackend)||
      (u.actualBackend==='cpu' ? !cpuWork||gpu : !gpu||u.actualBackend==='hybrid'&&!cpuWork))
      return unknown('contradictory-receipt');
    actual=gpu?(cpuWork?'mixed':'webgpu'):'cpu';
    evidence.push('usefulWork.'+u.actualBackend);
  }else if(counts?.webgpu>0){
    // external-useful-operation.js attributes a CPU role to M2 as well.
    if (!(counts.wasm>0 || m.actualCpuWork===true || op.startsWith('m2.')))
      return unknown('provider-count-without-cpu-role');
    actual='mixed';
    evidence.push('providerExecutions.webgpu='+counts.webgpu);
  }else if(m.execution?.sessionRuns || p.truforV3 || p.truforMini2P){
    // A WebGPU provider permits CPU operators. Noiseprint dispatches alone
    // do not certify the main graph. Never infer it from its provider label.
    return unknown('unobserved-main-graph');
  }else if(gpuWork){
    // pixel-useful-operation.js:85-87 counts the CPU side of pixel pipelines.
    if (m.actualCpuWork===false ||
        (!(m.actualCpuWork===true || counts?.wasm>0) && !/^(?:ela|detail|inspection|noise|colors|pixels)\./.test(op)))
      return unknown('gpu-work-without-cpu-role');
    actual='mixed';
    evidence.push('committed-gpu-work-with-cpu');
  }else if(counts?.wasm>0){
    actual='cpu';
    evidence.push('providerExecutions.wasm='+counts.wasm);
  }else if((cpu(m.backend)&&cpu(p.backend))||
      (cpu(m.backend)&&Array.isArray(m.stages)&&m.stages.length&&m.stages.every(s=>cpu(s.backend)))){
    actual='cpu';
    evidence.push('cpu-result-and-provider');
  }else {
    const counters=segmentedCPU(op,m,p,shape);
    if (!counters) return unknown('no-execution-receipt');
    actual='cpu';
    evidence.push(...counters);
  }

  if((actual==='cpu'||actual==='mixed')&&m.actualCpuWork===false)
    return unknown('conflicting-cpu-work');
  if(actual==='cpu'&&(gpuWork||counts?.webgpu>0||m.actualGpuWork===true||
      [m.backend,p.backend,m.actualBackend].some(k=>['webgpu','hybrid','webgpu-cpu'].includes(k))))
    return unknown('conflicting-gpu-work');
  if(actual==='webgpu'&&(counts?.wasm>0||m.actualCpuWork===true))
    return unknown('conflicting-cpu-work');
  if(actual!=='cpu'){
    if(hardware?.software===true||hardware?.fallback===true)return result('software',actual,...evidence,'software-adapter');
    if(hardware?.adapter!==true||hardware.software!==false||hardware.arithmetic!==true)
      return result('unknown',actual,...evidence,'hardware-unconfirmed');
    evidence.push('hardware-arithmetic');
  }
  if(m.backendFallback||m.archiveFallback||
     (actual==='cpu'&&(['webgpu','mixed','accelerated'].includes(requested)||run.backend==='webgpu')))
    return result('fallback',actual,...evidence,'provider-fallback');
  const matches=requested==='accelerated'?['mixed','webgpu'].includes(actual):actual===requested;
  if(requested!=='auto'&&!matches)
    return result(actual==='mixed'?'mixed-target':'failed',actual,...evidence,'target-not-met');
  const verified=result('proven',actual,...evidence);
  if(jpegReceipt)verified.jpegReceipt=jpegReceipt;
  return verified;
}
