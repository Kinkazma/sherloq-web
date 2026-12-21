// Streaming observations of decoded octets. No reference, threshold or pixel
// leaves this accumulator. The caller also keeps the independent full SHA-256.
const SCHEMA='sherloq.byte-trace/1', BUCKETS=128, MIN_PIXELS=4096;
function check(ok){if(!ok)throw new RangeError('Invalid raster trace');}

export function createTrace(width,height,channels) {
  check([width,height].every(n=>Number.isSafeInteger(n)&&n>=1&&n<=65535)&&
    [1,2,3,4].includes(channels));
  const size=width*height, stride=width*channels;
  const gx=Math.max(1,Math.min(8,width>>4)), gy=Math.max(1,Math.min(8,height>>4));
  const sum=new Float64Array(gx*gy), energy=new Float64Array(gx*gy);
  const local=new Uint32Array(gx*gy).fill(2166136261);
  const sketch=new Float64Array(BUCKETS);
  // A fixed hash of sample position assigns a single signed bucket per byte.
  // Position starts anew with a second salt after 2^32 samples.
  let line=0,closed=false;
  function add(bytes) {
    check(!closed);
    closed=true;
    check((bytes instanceof Uint8Array||bytes instanceof Uint8ClampedArray)&&
      bytes.length>0&&bytes.length%stride===0&&line+bytes.length/stride<=height);
    if(size<MIN_PIXELS){line+=bytes.length/stride;closed=false;return;}
    let pos=(line*stride)>>>0,salt=Math.imul(Math.floor(line*stride/4294967296)+1,0x9e3779b9);
    for(let i=0;i<bytes.length;line++){
      const group=Math.floor(line*gy/height)*gx;
      for(let x=0;x<gx;x++){
        const cell=group+x, end=i+channels*(Math.ceil((x+1)*width/gx)-Math.ceil(x*width/gx));
        let s=sum[cell], e=energy[cell], h=local[cell];
        for(;i<end;i++,pos++){
          const v=bytes[i];
          s+=v;e+=v*v;h=Math.imul(h^v,16777619);
          if(pos===4294967296){pos=0;salt=(salt+0x9e3779b9)|0;}
          let k=pos^salt;
          k=Math.imul(k^(k>>>16),0x7feb352d);
          k=Math.imul(k^(k>>>15),0x846ca68b);
          k^=k>>>16;
          sketch[k&(BUCKETS-1)]+=k<0?-v:v;
        }
        sum[cell]=s;energy[cell]=e;local[cell]=h;
      }
    }
    closed=false;
  }
  function finish() {
    check(!closed&&line===height);closed=true;
    const base={schema:SCHEMA,width,height,channels};
    if(size<MIN_PIXELS)return {...base,omitted:'small-raster'};
    return {...base,gx,gy,sum:[...sum],energy:[...energy],local:[...local],sketch:[...sketch]};
  }
  return {add,finish};
}

// Only bounding rectangles of paired hulls, in the unprojected source grid.
// No vertices, labels, image bytes, detector scores or decisions.
export function cloneBoxes(run,width,height) {
  const entries=run.entries;
  if(!Array.isArray(entries)||run.sourceRegionDomain||run.preparation||run.evidencePreparation||
    run.sourceRegionInputOrigin||run.provenance?.presentationCoordinateTransform||
    run.pairSelection)return {omitted:'unbound-geometry'};
  const pairs=[];
  let invalid=0,remaining=8192;
  function box(points){
    if(!Array.isArray(points)||points.length<3||(remaining-=points.length)<0)return null;
    let x0=width,y0=height,x1=0,y1=0;
    for(const p of points){
      if(!Array.isArray(p)||p.length!==2||!p.every(Number.isFinite)||
        p[0]<0||p[1]<0||p[0]>=width||p[1]>=height)return null;
      x0=Math.min(x0,p[0]);y0=Math.min(y0,p[1]);x1=Math.max(x1,p[0]);y1=Math.max(y1,p[1]);
    }
    if(x1===x0||y1===y0)return null;
    return [Math.floor(x0),Math.floor(y0),Math.floor(x1)+1,Math.floor(y1)+1];
  }
  const examined=Math.min(entries.length,64);
  for(let i=0;i<examined;i++){
    const p=entries[i]?.polygons;
    if(!Array.isArray(p)||p.length!==2){invalid++;continue;}
    const a=box(p[0]),b=box(p[1]);
    if(a&&b)pairs.push([a,b]);else invalid++;
  }
  return {schema:'sherloq.clone-boxes/1',pairs,invalid,omitted:entries.length-examined};
}

// Only the primary result of these six scalar detectors. The batch resumption
// document is a different export. Never forward report text or a decision.
export async function detectorScalars(row,run,file,inputSha256){
  const operation=row.operation,common=operation==='ai.generation.detect';
  const method=common?row.params?.method:
    operation==='ai.generation.spai'?'spai':operation==='ai.generation.bfree'?'bfree':null;
  if(!method||common&&!['dda','gapl','prl','community-forensics'].includes(method)||
     row.config!=='ai.generation.'+method)return;
  const header={schema:'sherloq.detector-scalars/1',method};
  const missing=omitted=>({...header,omitted});
  if(file.size>65536)return missing('size-limit');
  let doc;
  try{doc=JSON.parse(await file.text());}catch{return missing('unreadable');}
  const p=doc?.provenance,data=doc?.data,expected=run.provenance;
  if(doc?.status!=='ok'||doc.operation!==operation||run.operation!==operation||
     p?.operation!==operation||data?.method!==method||p.originalSha256!==inputSha256||
     expected?.originalSha256!==inputSha256||!(/^[a-f0-9]{64}$/).test(inputSha256)||
     common&&(p.params?.method!==method||p.modelManifestSha256!==expected.modelManifestSha256||
       !(/^[a-f0-9]{64}$/).test(p.modelManifestSha256)))return missing('unbound');
  const score=common?data.score:data.scores?.sigmoid_score_uncalibrated;
  const logit=common?data.logit:data.scores?.global_logit;
  if(!Number.isFinite(score)||!Number.isFinite(logit))return missing('missing-or-nonfinite');
  return {...header,score,logit};
}

// Keep only the figures already computed by the product. A camera's rank
// may change between machines. Its key is scoped to the supplied database.
export async function auxiliaryValues(row,run,file,input,auxiliary,hashJSON){
  const operation=row.operation;
  if(!['noise.prnu','various.median'].includes(operation))return;
  const header={schema:'sherloq.auxiliary-values/1',operation};
  const omit=omitted=>({...header,omitted});
  if(file.size>1024*1024)return omit('size-limit');
  let doc;
  try{doc=JSON.parse(await file.text());}catch{return omit('unreadable');}
  const {provenance:p,data}=doc??{};
  const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
  const linked=source=>{
    if(!source||source.operation!==operation||source.originalSha256!==input)return false;
    const list=source.references;
    if(source.referenceDatabaseSha256!==undefined)
      return operation==='noise.prnu'&&source.referenceDatabaseSha256===auxiliary;
    return Array.isArray(list)&&list.length===1&&list[0]?.originalSha256===auxiliary;
  };
  if(!digest(input)||!digest(auxiliary)||doc?.status!=='ok'||doc.operation!==operation||
     run.operation!==operation||!linked(p)||!linked(run.provenance))return omit('unbound');
  if(operation==='noise.prnu'){
    const scores=data?.scores;
    if(!Array.isArray(scores)||!scores.length)return omit('incomplete');
    if(scores.length>64)return omit('count-limit');
    const entries=[],seen=new Set();
    for(const entry of scores){
      const {camera,rank,score}=entry??{};
      if(typeof camera!=='string'||!camera.length||camera.length>1024||seen.has(camera)||
         rank!==entries.length+1||!Number.isFinite(score))return omit('incomplete');
      seen.add(camera);
      entries.push({cameraKey:await hashJSON([auxiliary,camera]),score});
    }
    return {...header,entries};
  }
  const list=data?.fragments;
  if(list!==undefined&&(!Array.isArray(list)||!list.length))return omit('incomplete');
  if(list?.length>32)return omit('count-limit');
  const entries=[];
  for(const item of list??[{native:data}]){
    const {mean,validBlocks}=item?.native??{};
    if(!Number.isFinite(mean)||mean<0||mean>1||!Number.isSafeInteger(validBlocks)||validBlocks<0||
       (!validBlocks&&mean!==0))return omit('incomplete');
    if(list&&(!Array.isArray(item.bounds)||item.bounds.length!==4||
       !item.bounds.every(x=>Number.isSafeInteger(x)&&x>=0)))return omit('incomplete');
    entries.push({mean,validBlocks,...(list?{bounds:item.bounds}:{})});
  }
  return {...header,entries};
}

// Collect current work only. A catalog "sparse" entry can run a dense method.
const denseOp='tampering.copyMove.dense',sparseOp='tampering.copyMove.sparse';
const counted=v=>Number.isSafeInteger(v)&&v>=0;
const missing=omitted=>({state:'unknown',omitted});

function denseWork(m){
  const jobs=m.fieldExecutions;
  if(!Array.isArray(jobs)||!jobs.length||jobs.length>4096||m.completedJobs!==jobs.length||
     !counted(m.completedGpuJobs))return missing('field-counts');
  let cpuFields=0,gpuFields=0,reusedFields=0,dispatches=0;
  for(const field of jobs){
    if(field?.reusedField===true){reusedFields++;continue;}
    const x=field?.matching;
    if(field?.reusedField!==false||!x)return missing('field-execution');
    if(['native-cpu','native-paged','cpu','wasm'].includes(x.backend)){
      if(x.dispatches!=null&&x.dispatches!==0)return missing('field-conflict');
      cpuFields++;
    }else if(x.backend?.startsWith?.('webgpu-')&&counted(x.dispatches)&&x.dispatches>0&&
        x.propagation==='webgpu'&&field.coherence==='native-cpu'){
      dispatches+=x.dispatches;
      gpuFields++;
    }else return missing('field-backend');
  }
  if(gpuFields!==m.completedGpuJobs||!counted(dispatches)||
     (m.cache.field===true&&reusedFields!==jobs.length))return missing('field-conflict');
  return {state:reusedFields?'cached':'observed',cpuFields,gpuFields,reusedFields,dispatches};
}

function extractionMode(x){
  if(x?.family!=='SIFT'||!counted(x.executions)||!x.executions||!counted(x.workers)||!x.workers)return;
  if(x.inputLayout==='source-rows-gray'){
    // The fallback into a paged extractor does not report its final provider.
    if(x.retries!==0||!Array.isArray(x.recovery)||x.recovery.length||
       !Array.isArray(x.arithmeticModes)||!x.arithmeticModes.length||
       !x.arithmeticModes.every(a=>['scalar-reference','exact-f32-fused-simd-qualified'].includes(a)))return;
    if(x.provider===undefined||x.provider==='cpu')return 'wasm';
  }
  if(x.inputLayout!=='global-octave-bases'||!Array.isArray(x.jobs)||!x.jobs.length||x.retries!==0)return;
  let gpu=false,calls=0;
  for(const job of x.jobs){
    if(!Array.isArray(job?.stages)||!job.stages.length)return;
    for(const s of job.stages){
      if(!counted(s?.executions))return;
      if(!s.executions)continue;
      calls+=s.executions;
      if(s.gaussianProvider==='webgpu'&&counted(s.pyramidBuilds)&&s.pyramidBuilds>0)gpu=true;
      else if(s.gaussianProvider!=='cpu')return;
    }
  }
  if(calls===x.executions&&x.provider===(gpu?'webgpu':'cpu'))return gpu?'webgpu-gaussian':'wasm-paged';
}

async function sparseWork(run,file,sha,equal){
  const path=run.files?.[0],archives=run.files?.filter(p=>p.endsWith('.npz'));
  if(!(file instanceof Blob)||!file.size||!path?.endsWith('.json')||
     archives?.length!==1||path.slice(0,-5)!==archives[0].slice(0,-4))return missing('missing-evidence');
  if(file.size>1024*1024)return missing('evidence-size');
  let doc;
  try{doc=JSON.parse(await file.text());}catch{return missing('evidence-read');}
  const m=run.metrics,d=doc?.metadata,meta=d?.metadata,p=doc?.provenance;
  if(doc?.schema!=='sherloq.batch-evidence/1'||doc.operation!==sparseOp||doc.scientificArrays!==archives[0]||
     p?.operation!==sparseOp||p.originalSha256!==sha||meta?.method!=='sparse'||
     doc.preparation||doc.scientificWindows||doc.evidencePreparation||
     ![doc.effectiveParams,d.params,p.params,run.provenance.params].every(v=>equal(v,run.effectiveParams))||
     !equal(doc.params,run.params)||!equal(doc.effectiveView,run.effectiveView))return missing('evidence-binding');
  const hits=meta.stageCache;
  if(!hits||!equal(hits,m.cache.stages)||
     !['features','normalized','matches','groups'].every(k=>typeof hits[k]==='boolean')||
     Object.values(hits).some(x=>typeof x!=='boolean'))return missing('stage-cache');
  if(Object.values(hits).some(Boolean))return {state:'cached',stageHits:Object.values(hits).filter(Boolean).length};
  const x=meta.extraction,match=meta.matching,t=match?.transport,g=match?.gpu;
  const extraction=extractionMode(x);
  if(!extraction)return missing('extraction');
  if(!counted(t?.cpuPairs)||!counted(t.gpuPairs)||!counted(d.candidate_comparisons)||
     t.cpuPairs+t.gpuPairs!==d.candidate_comparisons)return missing('pair-counts');
  if(t.gpuPairs>0?(!counted(g?.calls)||!g.calls||g.pairs!==t.gpuPairs||g.readbackBytes!==4*t.gpuPairs):
     g!=null&&(g.calls!==0||g.pairs!==0||g.readbackBytes!==0))return missing('gpu-counts');
  const gpu=extraction==='webgpu-gaussian'||t.gpuPairs>0;
  if(![m.backend,d.backend,p.backend,run.provenance.backend].every(b=>b===(gpu?'hybrid':'cpu')))
    return missing('backend-conflict');
  return {state:'observed',extraction,executions:x.executions,workers:x.workers,
    cpuPairs:t.cpuPairs,gpuPairs:t.gpuPairs,gpuCalls:g?.calls??0,readbackBytes:g?.readbackBytes??0};
}

export async function collectCloneWork(info,run,image,file,equal){
  const dense=info.operation===denseOp,sparse=info.operation===sparseOp;
  if(!dense&&(!sparse||!['SIFT','RootSIFT'].includes(run.effectiveParams?.algorithm)))return;
  const m=run.metrics??{},route=info.declaration,p=run.provenance,u=m.usefulWork;
  let work;
  if(image?.reused||run.reused||m.cache?.result===true)work={state:'cached',result:true};
  else if(run.status!=='done'||run.partial||run.error||run.exportError||info.error||
      info.parameterMatch===false||m.cache?.result!==false||p?.operation!==info.operation||
      !/^[a-f0-9]{64}$/.test(info.inputSha256??'')||p.originalSha256!==info.inputSha256||
      !equal(p.params,run.effectiveParams)||run.sourceRegionDomain||run.preparation||image?.preparation)
    work=missing('unbound');
  else work=dense?denseWork(m):await sparseWork(run,file,info.inputSha256,equal);
  const mixed=work.gpuFields>0||work.gpuPairs>0||work.extraction==='webgpu-gaussian';
  const actual=mixed?'mixed':'cpu';
  if(work.state==='observed'&&((route.actual!=='unknown'&&route.actual!==actual)||
     u&&(u.schema!=='sherloq.useful-operation/1'||u.operation!==info.operation||u.cache!=='miss'||
       u.completedAfterAck!==true||u.actualCpuWork!==true||u.actualGpuWork!==mixed||
       u.actualBackend!==(mixed?'hybrid':'cpu'))))work=missing('receipt-conflict');
  route.signals.cloneExecution=work;
  if(work.state==='unknown'&&work.omitted!=='receipt-conflict'&&
     route.source==='usefulWork.actualBackend'&&u?.cache==='miss'&&u.completedAfterAck===true&&
     run.status==='done'&&!run.reused&&!image?.reused&&m.cache?.result===false&&
     !run.partial&&!run.error&&!run.exportError&&!info.error&&info.parameterMatch!==false&&
     !['field-conflict','backend-conflict','pair-counts','gpu-counts'].includes(work.omitted))return;
  info.actual=route.actual=work.state==='observed'?actual:'unknown';
  route.source=work.state==='observed'?(dense?'metrics.fieldExecutions':'batch-evidence.sift'):null;
}
