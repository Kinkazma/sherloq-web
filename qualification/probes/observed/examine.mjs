// This companion is served explicitly to a disposable local page. No product file
// is patched. readWindow is an extra read and disqualifies this trial as a timer.
const root='/wp-content/plugins/sherloq-browser/assets/';
class Check extends Error{}
const check=(condition,diagnostic)=>{if(!condition)throw new Check(diagnostic);};
const header=(w,h)=>new TextEncoder().encode(w+'x'+h+' rgba8\n');
const digest=async(api,w,h)=>{
  const d=await api.openHash();
  d.update(header(w,h));
  return d;
};

// On a failed run, the client can be the only source of useful-work counters.
// Keep the two declarations separate, even when a later export fails.
const observedLabels=new Set(('ok done partial cancelled skipped running error failed ready unsupported '+
  'cpu cpu-wasm wasm wasm-simd wasm-workers webgpu webgpu-cpu hybrid mixed auto unknown '+
  'memory opfs idb indexeddb disk temporary segmented surface none hit miss '+
  'inspection.histogram noise.planes detail.gradient krawetz sobel native reflect omit bt601 '+
  'sherloq.useful-operation/1').split(' '));
const label=x=>observedLabels.has(x)?x:'other';
function fields(value,names){
  const out={};
  if(value)for(const key of names.split(' ')){
    const x=value[key];
    if(typeof x==='boolean'||(Number.isFinite(x)&&Math.abs(x)<=Number.MAX_SAFE_INTEGER))out[key]=x;
    else if(typeof x==='string')out[key]=label(x);
  }
  return out;
}
const parameterNames={
  'noise.planes':'channel bit filter','inspection.histogram':'channel start end',
  'detail.gradient':'method mode view intensity border kernelSize diskFill equalize invert luma '+
    'preSigma preSize sampleStep sigma tensorSigma tensorSize'
};
const workKeys='schema operation cache actualCpuWork actualGpuWork actualBackend completedAfterAck numericAdmissible';
const stripKeys='rowsPerBlock blocks sourceReads analysisCacheHit gradientMethod derivativeBackend renderBackend storage';
function describe(value,operation){
  if(!value)return {};
  const out=fields(value,'status toolId operation backend partial reused');
  const params=parameterNames[operation],p=value.provenance,m=value.metrics;
  if(params)for(const k of ['params','effectiveParams'])if(value[k])out[k]=fields(value[k],params);
  if(p){
    out.provenance=fields(p,'backend operation layout');
    if(params&&p.params)out.provenance.params=fields(p.params,params);
  }
  if(m){
    const raw=out.metrics=fields(m,stripKeys+' totalMs workers workerJobs gpuJobs gpuCalls gpuRenderCalls '+
      'backend actualBackend actualCpuWork actualGpuWork temporaryStorageBytes wasmHeapBytes gpuBytes');
    if(m.usefulWork)raw.usefulWork=fields(m.usefulWork,workKeys);
    if(m.gpuExecution)raw.gpuExecution=fields(m.gpuExecution,'observed actualGpuWork dispatches submissions');
    if(m.cache)raw.cache=fields(m.cache,'result analysis');
    if(m.memory)raw.memory=fields(m.memory,'budgetBytes peakAccountedBytes retainedBytes cacheBytes');
    if(m.execution)raw.execution=fields(m.execution,'sessionRuns sessionReused');
  }
  return out;
}
const safeSite=/(?:^|\/)((?:observed|examine|inputs|oracles|gradients|scientific|batch-runner|batch-import|tool-client|index|errors|segmented-gradient|segmented-histogram|worker|storage|export)\.m?js)(?:\?[^:\s]{1,70})?:(\d{1,8}):(\d{1,8})(?=$|[\s)])/;
const errorToken=/^(?:(?:ABORT|BATCH|SOURCE|WORKER|EXPORT|STORAGE|QUOTA|RESOURCE|MEMORY|GPU|INVALID|UNSUPPORTED|COMPUTE|BACKEND|NUMERIC|FILE|IMPORT|OPFS|PNG|TASK|STRICT|PARTIAL)_[A-Z0-9_]{1,44}|INTERNAL|CANCELLED|(?:Abort|Data|Encoding|Engine|GPUOutOfMemory|InvalidState|NotAllowed|NotFound|QuotaExceeded|Range|Type|Security|Syntax|Timeout|Unknown)?Error)$/;
function issueOf(error,stage,cause=true){
  try{return readIssue(error,stage,cause);}
  catch{return {stage,code:'unknown'};}
}
function readIssue(error,stage,cause){
  // Never send the path, message, stack, extra details or a chain of causes.
  const allowed=x=>typeof x==='string'&&x.length<=64&&errorToken.test(x);
  const out={stage,code:allowed(error?.code)?error.code:allowed(error?.name)?error.name:'unknown'};
  const site=(typeof error?.site==='string'&&error.site.slice(0,512).match(safeSite))||
    (typeof error?.stack==='string'&&error.stack.slice(0,4096).split('\n').slice(1,10)
      .map(line=>line.match(safeSite)).find(Boolean));
  if(site)out.site=site.slice(1).join(':');
  if(cause&&error?.cause!=null){
    const {stage:_,...details}=issueOf(error.cause,stage,false);
    out.cause=details;
  }
  return out;
}
function identity(value,operation,imageId,source,taskId){
  // A missing optional field is distinct from an explicitly conflicting one.
  const matches={};
  for(const [name,actual,want] of [['operation',value?.operation,operation],
      ['image',value?.imageId,imageId],['provenance',value?.provenance?.operation,operation],
      ['source',value?.provenance?.originalSha256,source],['work',value?.metrics?.usefulWork?.operation,operation],
      ['task',value?.id,taskId]]){
    if(want!==undefined&&actual!==undefined)matches[name]=actual===want;
  }
  return matches;
}

export async function inspectSurface(owner,inputSha256,width,height,api,photo){
  const source=owner.source,surface=source?.surface;
  check(source?.sha256===inputSha256&&surface?.width===width&&surface.height===height,'source');
  check(Number.isSafeInteger(width)&&Number.isSafeInteger(height)&&width>0&&height>0&&
        width*height<=(photo?300000:30000000),'shape');
  const hash=await digest(api,width,height);
  const rgba=photo?new Uint8Array(4*width*height):null;
  let reads=0;
  for(let y=0;y<height;y+=32){
    const rows=Math.min(32,height-y);
    const frame=await owner.readWindow(surface,{x:0,y,width,height:rows});
    const bytes=frame.data;
    check(frame.width===width&&frame.height===rows&&
      (bytes instanceof Uint8Array||bytes instanceof Uint8ClampedArray)&&bytes.length===width*rows*3,'window');
    const strip=new Uint8Array(rows*width*4);
    for(let i=0,k=0;i<bytes.length;i+=3){
      strip[k++]=bytes[i];strip[k++]=bytes[i+1];strip[k++]=bytes[i+2];strip[k++]=255;
    }
    hash.update(strip);
    if(photo)rgba.set(strip,4*y*width);
    reads++;
  }
  check(owner.source?.surface===surface&&owner.source.sha256===inputSha256,'stale-source');
  const pixelSha256=hash.digest('hex');
  if(!photo)return {pixelSha256,reads};
  const signatures=await api.signatures(rgba,width,height);
  check(signatures.pixelSha256===pixelSha256,'hash-disagreement');
  return {...signatures,reads};
}

async function chartFile(api,width,height,chart){
  const bytes=Uint8Array.from(atob(chart.bytes),ch=>ch.charCodeAt(0));
  const file=new File([bytes],'chart.png',{type:'image/png',lastModified:0});
  check(await api.hashFile(file)===chart.sha256,'chart-file');
  const d=await digest(api,width,height);
  for(let y=0;y<height;y+=32){
    const pixels=new Uint8Array(4*width*Math.min(32,height-y));
    api.fillChart({width,height,y,pixels,channels:4});
    d.update(pixels);
  }
  check(d.digest('hex')===chart.rgba,'different-chart');
  return {file,expected:chart.rgba};
}

export function declaredRows(metrics,params,height){
  const {rowsPerBlock:n,analysisCacheHit,blocks,sourceReads,gradientMethod}=metrics;
  if(analysisCacheHit!==false||gradientMethod!==params.method||!Number.isSafeInteger(n)||n<=0||
     blocks!==Math.ceil(height/n)||blocks!==sourceReads)return undefined;
  return n;
}

// Only this attempt owns the callbacks. Beats have no effect on the lifetime
// of the measurement, and never consume the observer's milestone allowance.
function activity(api,emit){
  if(!emit||!api.workReporter)return;
  const pending=new Set(),waiting=[];
  function send(detail){
    if(pending.size>=4){
      // Preserve wait edges even when ordinary samples fill all four calls.
      // Each reporter can open 32 waits and then release them together.
      const resource=detail.phase==='resource-wait';
      const transition=resource?['waiting','resumed','cleared'].includes(detail.waitStage):
          ['dependency-wait','dependency-resumed','dependency-cleared'].includes(detail.phase);
      if(!transition)return;
      const same=d=>(d.phase==='resource-wait')===resource;
      if(waiting.length>=64&&waiting.filter(same).length>=64)waiting.splice(waiting.findIndex(same),1);
      waiting.push(detail);
      return;
    }
    const task=emit('tool-activity',detail);
    pending.add(task);
    const done=()=>{
      pending.delete(task);
      if(waiting.length)send(waiting.shift());
    };
    Promise.resolve(task).then(done,done);
  }
  const work=api.workReporter(send),stop=api.followDependencies?.(send);
  const beat=setInterval(()=>{if(!pending.size)send({phase:'heartbeat'});},2500);
  return {onProgress(e){if(e.phase==='kernel')work(e.detail,undefined,e);},
    async close(){clearInterval(beat);stop?.();while(pending.size)await Promise.allSettled(pending);}};
}

export async function examine({row,sample,requested,width,height,hardware,chart:sourceChart},dependencies){
  const photo=!!row.nativeControl;
  const api=dependencies??Object.assign({},...await Promise.all([
    import('./browser/inputs.mjs'),import('./browser/engine.mjs'),import('./browser/colour.mjs'),
    import('./browser/backend.mjs'),import('./browser/lifecycle.mjs'),
    import('./science/oracles.mjs'),import('./science/scientific.mjs'),
    import(root+'batch-import.js'),import(root+'batch-runner.js'),
    import(root+'batch-catalog.js?v=0.36'),import(root+'tool-client.js?v=0.33.3-51cef0bd'),
    ...(photo?[]:[import('./chart.mjs')])
  ]));
  const timing={scope:'batch-with-source-readback',importMs:null,batchMs:null,readbackMs:null,
    forwardedMs:null,elapsedMs:null};
  const result={requested,operation:row.operation,width,height,phase:'input',closed:{},timing};
  const life=api.createLifecycle();
  const now=()=>performance.now();
  let start,imageId;
  const declared=result.declaration={status:'unverified'};
  const stage=async p=>{
    result.phase=p;
    await globalThis.instrumentMilestone?.(p,{
      source:result.input,imported:result.imported?.pixelSha256,client:result.client?.pixelSha256,
      actual:result.route?.actual,raw:result.work?.actualBackend,exported:result.export??result.photo?.exportSha256,
      importMs:timing.importMs,batchMs:timing.batchMs,readbackMs:timing.readbackMs,forwardedMs:timing.forwardedMs
    });
  };
  let runner,model,file,image,recipe,inputSha256,seen=0,identities=0,forwarded=0;
  const backend=requested==='accelerated'?'webgpu':requested;
  async function identify(blob,options){
    check(++identities===1&&blob===file,'identity-input');
    const value=await api.pixelIdentity(blob,options);
    check(value.width===width&&value.height===height,'import-shape');
    result.imported={pixelSha256:value.hash,decoder:Object.hasOwn(value,'decoder')};
    return value;
  }
  async function toolFactory(options){
    const owner=await api.createToolClient(options);
    async function observed(task,extras){
      await stage('dispatch');
      declared.task=describe(task,row.operation);
      declared.task.sameImage=task.imageId===imageId;
      declared.task.sameFile=extras?.file===file;
      check(++seen===1&&task.operation===row.operation&&task.backend===backend&&task.imageId===imageId&&
        api.effectiveMatch(row,recipe,image,task.params)&&!task.sourceRegionDomain&&!task.scientificScope&&
        extras?.file===file,'different-task');
      await stage('readback');
      const read=now();
      try{result.client=await inspectSurface(owner,inputSha256,width,height,api,photo);}
      finally{timing.readbackMs=now()-read;}
      await stage('kernel');
      forwarded++;
      const dispatched=now();
      let output;
      try{output=await owner.run(task,extras);}
      catch(error){declared.kernelError=issueOf(error,'kernel');throw error;}
      finally{timing.forwardedMs=now()-dispatched;}
      // Batch writes its JSON and PNG before copying the metrics onto a run.
      // Snapshot scalar fields now, even when a later export never completes.
      declared.kernel=describe(output,row.operation);
      declared.kernel.present=!!output;
      declared.kernel.matches=identity(output,row.operation,imageId,inputSha256,task.id);
      return output;
    }
    async function exporting(...args){
      try{return await owner.export(...args);}
      catch(error){declared.exportError=issueOf(error,'export');throw error;}
    }
    return new Proxy({}, {get(_,key){
      if(key==='run')return observed;
      if(key==='export'&&typeof owner.export==='function')return exporting;
      const v=Reflect.get(owner,key,owner);
      return typeof v==='function'?v.bind(owner):v;
    }});
  }
  function captureReceipt(){
    const runs=image?.runs;
    if(!Array.isArray(runs))return;
    declared.runCount=runs.length;
    if(runs.length!==1||!runs[0])return;
    const run=runs[0], receipt=declared.receipt=describe(run,row.operation);
    receipt.matches=identity(run,row.operation,imageId,inputSha256);
    receipt.matches.input=image.sourceSha256===inputSha256;
    receipt.matches.import=image.hash===result.imported?.pixelSha256;
    receipt.matches.dimensions=image.width===width&&image.height===height;
    receipt.matches.imageObject=image.id===imageId&&image.blob===file&&model?.images?.[0]===image;
    result.reported=fields(run,'status operation backend partial');
    if(run.error)receipt.error=issueOf(run.error,'analysis');
    if(run.exportError)receipt.exportError=issueOf(run.exportError,'export');
    if(run.errorReportError)receipt.reportError=issueOf(run.errorReportError,'export');
    const issue=receipt.exportError??declared.exportError??receipt.reportError??receipt.error??declared.kernelError;
    if(issue)result.issue=issue;
    return run;
  }
  const tracking=activity(api,globalThis.instrumentMilestone);
  try{
    await stage('input');
    if(requested==='accelerated'){
      if(!row.gpu){result.unsupported='no-registered-gpu-path';return result;}
      if(hardware.adapter!==true||hardware.arithmetic!==true||hardware.software!==false||hardware.fallback===true){
        result.unsupported='no-verified-dispatch';return result;
      }
    }
    if(photo){
      const input=await api.makeInputs(row,sample);
      [file]=input.files;
      check(input.files.length===1&&input.hashes[0]===row.inputHashes[0],'input-drift');
      result.expected=row.nativeControl.pixelSha256;
    }else{
      const chart=await chartFile(api,width,height,sourceChart);
      file=chart.file;result.expected=chart.expected;
    }
    result.input=inputSha256=await api.hashFile(file);
    start=now();
    await life.snapshot('before');
    await stage('import');
    try{
      model=await api.createBatchImporter({identify});
      const delivered=await model.import([file]);
      [image]=model.images;
      declared.importErrors=delivered.errors.length;
      if(delivered.errors.length)declared.importError=issueOf(delivered.errors[0],'import');
      check(identities===1&&model.images.length===1&&!delivered.errors.length&&image.blob===file&&
        image.hash===result.imported.pixelSha256&&image.width===width&&image.height===height,'import');
      imageId=image.id;
    }finally{timing.importMs=now()-start;}
    await stage('recipe');
    recipe=structuredClone(api.catalogRecipe(row.config));
    check(recipe.operation===row.operation&&recipe.id===row.config&&!recipe.notBatch,'operation');
    recipe.params=structuredClone(row.params);
    runner=api.createBatchRunner({scientificFiltering:false,toolFactory,
      ...(tracking&&{onProgress:tracking.onProgress})});
    const launched=now();
    await stage('run');
    try{await runner.run(model,[{...recipe,backend}],{pairSelections:{}});}
    catch(error){declared.batchError=issueOf(error,'batch');throw error;}
    finally{timing.batchMs=now()-launched;}
    const run=captureReceipt();
    check(!model.cancelled&&run&&forwarded===1&&seen===1&&model.images.length===1&&
      !Object.values(declared.receipt.matches).includes(false),'run');
    await stage('receipt');
    check(declared.kernel?.present&&!Object.values(declared.kernel.matches).includes(false)&&
      !['partial','error','failed','cancelled','skipped','running'].includes(declared.kernel.status)&&!declared.kernel.partial&&
      run.status==='done'&&run.toolId===row.config&&run.operation===row.operation&&run.backend===backend&&
      api.effectiveMatch(row,recipe,image,run.params)&&api.effectiveMatch(row,recipe,image,run.effectiveParams)&&
      !result.issue&&!run.partial&&!run.reused&&!run.sourceRegionDomain&&!run.preparation,'receipt');
    // Only records with confirmed task binding may enter the lifecycle and route.
    life.observe({operation:run.operation,status:run.status,
      metrics:{...run.metrics,storage:declared.receipt.metrics?.storage}});
    result.resumeBound=image.resumeState?.pixelHash===image.hash&&image.resumeState.sourceSha256===inputSha256;
    result.parameters=run.effectiveParams;
    result.work=fields(run.metrics?.usefulWork,workKeys);
    result.route=api.observeRoute(run);
    result.backend=run.backend;
    await stage('export');
    if(photo){
      const probe={client:result.client};
      const {client,...photo}=await api.measurePhoto({row,run,source:file,artifacts:model.artifacts,
        inputSha256,pixelSha256:image.hash,photo:probe});
      result.photo=photo;
    }else{
      const all=run.files.filter(path=>path.endsWith('.png')&&!path.endsWith('-mask.png'));
      check(all.length===1,'png-count');
      const output=await model.artifacts.get(all[0]);
      result.export=await api.hashFile(output);
      result.segmentation=fields(run.metrics,stripKeys);
      await stage('geometry');
      const rowsPerStrip=declaredRows(result.segmentation,row.params,height);
      result.gradient=await api.auditGradient({width,height,params:row.params,source:file,output,
        inspectPng:api.inspectPng,pngBands:api.pngBands,rowsPerStrip,collect:true});
    }
    await life.snapshot('after',{runner,model});
    await stage('finished');
  }catch(error){
    if(!declared.receipt&&image)captureReceipt();
    result.fault=error instanceof Check?error.message:'unavailable';
    if(!(error instanceof Check)&&!declared.batchError)declared.exception=issueOf(error,result.phase);
    const issue=result.issue??declared.exportError??declared.kernelError??declared.importError??declared.batchError??declared.exception;
    if(issue)result.issue=issue;
  }
  finally{
    await tracking?.close();
    if(start!==undefined){
      try{await life.cleanup(runner,model);}
      catch{result.cleanupFault='release';}
      result.lifecycle=life.report();
      for(const {action,ok} of result.lifecycle.cleanup){
        const key={unload:'runner',clear:'importer',dispose:'artifacts'}[action];
        if(key)result.closed[key]=ok&&(action!=='clear'||model?.images?.length===0);
      }
      timing.elapsedMs=now()-start;
    }
  }
  return result;
}
