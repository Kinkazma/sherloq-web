// Production batch importer, runner and exports. Executed inside an isolated
// browser page. Only compact measurements and digests can leave the page.
import {makeInputs,sha,hashFile,importAnalysis} from './inputs.mjs';
import {profile} from './profile.mjs';
import {qualify,observeRoute,batchSnapshot,noiseprintPlan} from './backend.mjs';
import {createLifecycle,workReporter,followDependencies} from './lifecycle.mjs';
import {comparePng,inspectPng,compareReferencePng} from '../science/scientific.mjs';
import {validateRun,measurePhoto} from '../science/oracles.mjs';
import {cloneBoxes,detectorScalars,auxiliaryValues,collectCloneWork} from '../science/traces.mjs';
import {inspectNpz} from '../science/npz-traces.mjs';
import {mpdnRegions} from '../science/region-binding.mjs';
import {standaloneIdentity,compositeIdentity,comprintFingerprint,dinolizerRecord} from '../science/model-identity.mjs';

const root='/wp-content/plugins/sherloq-browser/assets/';
const now=()=>performance.now();
const modules=['batch-catalog','batch-import','batch-runner','backend-mode-preferences','trufor-webgpu'];
const keyFiles=['app.html','app.js','workspace.js','tool-client.js','integrated-config.json',
  'dependency-config.json','unified-engine/src/index.js',...modules.map(x=>x+'.js')];
const hashJSON=value=>sha(new TextEncoder().encode(JSON.stringify(value)));
const coded=value=>typeof value==='string' && /^[a-zA-Z0-9._:-]{1,80}$/.test(value) ? value : 'unknown';
const safeMessage=value=>String(value??'').replace(/(?:(?:https?|wss?):\/\/|blob:|file:|data:|\/(?:Users|home|var|private|opt|tmp)\/|[A-Za-z]:[\\/])\S+/ig,'[resource]')
  .replace(/\s+/g,' ').slice(0,240);
const errorInfo=e=>({code:e?.name==='QuotaExceededError'?'STORAGE_QUOTA':coded(typeof e?.code==='string'?e.code:e?.name??'Error'),message:safeMessage(e?.message??e)});
const pick=(o,keys)=>Object.fromEntries(keys.flatMap(k=>['boolean','string','number'].includes(typeof o?.[k])?[[k,o[k]]]:[]));
// Keep progress counters even after a quota failure. No paths or raw payloads.
function storageEvidence(trace) {
  const keys=['requestedBytes','writtenBytes','closedBytes','patchBytes'];
  const result=Object.fromEntries(keys.flatMap(k=>Number.isSafeInteger(trace?.[k])&&trace[k]>=0?[[k,trace[k]]]:[]));
  for (const [k,allowed] of Object.entries({
    storage:['opfs','indexeddb'],route:['direct','stream'],
    phase:['create','open','produce','source-read','write','hash-read','flush','close','closed','verify','release','commit','committed'],
    cleanup:['not-created','removed','batch-owned','pending']
  })) if(allowed.includes(trace?.[k]))result[k]=trace[k];
  if(typeof trace?.committed==='boolean')result.committed=trace.committed;
  return result;
}
let api,hardware;

export async function initialize() {
  hardware=await profile();
  const assets={};
  async function fingerprint(file) {
    const response=await fetch(root+file);
    if (!response.ok) throw Error('Missing '+file);
    const bytes=await response.arrayBuffer();
    assets[file]=await sha(bytes);
    return new TextDecoder().decode(bytes);
  }
  const sources=Object.fromEntries(await Promise.all(keyFiles.map(async file=>[file,await fingerprint(file)])));
  const config=JSON.parse(sources['integrated-config.json']);
  const dependency=JSON.parse(sources['dependency-config.json']).manifest;
  if (!/^[0-9a-f]{64}$/.test(dependency)) throw Error('Unexpected dependency identifier');
  const manifest='dependency-manifest-'+dependency+'.json';
  await fingerprint(manifest);
  if (assets[manifest]!==dependency) throw Error('Dependency manifest digest mismatch');
  const appVersion=sources['app.html'].match(/id="app-version">([^<]+)/)?.[1];
  if (!appVersion || !config.engineVersion || !config.engineCommit || !config.runtimeSourceIncrementSha256)
    throw Error('Unknown application identity');
  api=Object.assign({},...await Promise.all(modules.map(name=>import(root+name+'.js'))));
  const catalog=api.batchCatalog.map(c=>({id:c.id,operation:c.operation,
    gpu:api.isTruForWebGPU(c.operation)||api.gpuBackendEligible(c.operation,c.params),
    gpuOnly:api.isTruForWebGPU(c.operation),external:!!c.notBatch}));
  return {hardware,assets,catalog,appVersion,dependency,
    engineVersion:config.engineVersion,commit:config.engineCommit,increment:config.runtimeSourceIncrementSha256};
}

const skip=(requested,reason)=>({requested,reason,functional:'not-run',acceleration:'unchecked',
  actual:'unknown',numerical:'unchecked',outputs:[]});

function resolveMode(requested,recipe) {
  const forced=api.isTruForWebGPU(recipe.operation);
  const dino=api.isBatchDino(recipe);
  const gpu=forced||dino||api.gpuBackendEligible(recipe.operation,recipe.params);
  if ((forced||dino) && requested==='cpu') return skip(requested,'gpu-only');
  const asksGpu=['webgpu','mixed','accelerated'].includes(requested);
  if (!gpu && asksGpu) return skip(requested,'no-registered-gpu-path');
  if (forced || dino || asksGpu) {
    if (hardware.software===true) return skip(requested,'software-adapter');
    if (!hardware.arithmetic) return skip(requested,'no-verified-dispatch');
    if (hardware.software!==false) return skip(requested,'unverified-adapter');
  }
  // The three GPU hypotheses are observations on a single product recipe.
  const backend=(forced||asksGpu)?'webgpu':requested;
  return {requested,backend};
}

function sameKeys(expected,actual) {
  if (expected===actual) return true;
  if (expected===null || actual===null || typeof expected!=='object' || typeof actual!=='object') return false;
  if (Array.isArray(expected)!==Array.isArray(actual) ||
      (Array.isArray(expected)&&expected.length!==actual.length)) return false;
  return Object.keys(expected).length===Object.keys(actual).length && Object.keys(expected).every(k=>Object.hasOwn(actual,k)&&sameKeys(expected[k],actual[k]));
}

// batch-runner.js supplies this exact whole-source polygon to automatic
// recipes when the bench uses no preparation or panel search. The source
// dimensions, not the megapixel class, define the final included pixels.
export function effectiveMatch(row,recipe,image,params) {
  let expected=row.params;
  if (recipe.kind==='automatic' && ['analysis.clones','analysis.complete'].includes(row.operation)) {
    const x=image.width-1,y=image.height-1;
    const envelope=[[0,0],[x,0],[x,y],[0,y]];
    const selection={regions:[envelope],envelope,disabled:[]};
    if (Object.hasOwn(expected,'selection') && !sameKeys(expected.selection,selection)) return false;
    expected={...expected,selection};
  }
  return sameKeys(expected,params);
}

function comparisonCache() {
  const refs=new Map();
  let bytes=0;
  return async function compare(key,descriptor,more) {
    const ref=refs.get(key);
    if (ref) {
      if (!ref.file) return {status:'inconclusive',scientific:'INCONCLUSIVE',reason:'retention-limit'};
      return comparePng(ref,descriptor);
    }
    const {file}=descriptor;
    const keep=more&&bytes+file.size<=32*1024**2;
    if (keep) bytes+=file.size;
    refs.set(key,{...descriptor,file:keep ? new Blob([await file.arrayBuffer()],{type:'image/png'}) : null});
    return {status:'baseline',scientific:'INCONCLUSIVE'};
  };
}

// This probe runs after the product and outside its batch timing. It
// separates JPEG import from an unencoded RGBA round trip. The product hash
// remains authoritative even if independent readback is unavailable.
export function withinFlatBlocks(bytes,width,height) {
  if(!(bytes instanceof Uint8Array)||!Number.isSafeInteger(width)||!Number.isSafeInteger(height)||
      width<8||height<8||width%8||height%8||bytes.length!==4*width*height)
    throw Error('Expected complete RGBA8 blocks');
  let unequalPairs=0,nonuniformBlocks=0,nonNeutralPixels=0,maxNeighborChange=0;
  function compare(a,b) {
    const delta=Math.max(Math.abs(bytes[a]-bytes[b]),Math.abs(bytes[a+1]-bytes[b+1]),
      Math.abs(bytes[a+2]-bytes[b+2]));
    if(delta)unequalPairs++;
    if(delta>maxNeighborChange)maxNeighborChange=delta;
  }
  for(let top=0;top<height;top+=8)for(let left=0;left<width;left+=8){
    const previous=unequalPairs;
    for(let y=0;y<8;y++)for(let x=0;x<8;x++){
      const i=4*((top+y)*width+left+x);
      if(bytes[i]!==bytes[i+1]||bytes[i]!==bytes[i+2])nonNeutralPixels++;
      if(x)compare(i,i-4);
      if(y)compare(i,i-4*width);
    }
    if(unequalPairs!==previous)nonuniformBlocks++;
  }
  const blocks=width*height/64;
  return {blocks,pairs:blocks*112,unequalPairs,nonuniformBlocks,nonNeutralPixels,maxNeighborChange};
}

export function grayAt(fixture,x,y) {
  const shift=fixture==='jpeg-edit' && x>=472&&x<672&&y>=472&&y<672 ? 392:0;
  const u=(x-shift)>>3,v=(y-shift)>>3;
  return 16+(3*u+5*v+(u*v)%17)%224;
}

export async function inspectControl(source, row, productHash, conversion) {
  const options=conversion==='none'?{colorSpaceConversion:'none'}:undefined;
  const info={conversion};
  let bitmap,canvas;
  try {
    let direct;
    if(conversion==='rgba-direct'||conversion==='rgba-bitmap') {
      const pixels=new ImageData(1000,1000);
      for(let y=0,i=0;y<1000;y++)for(let x=0;x<1000;x++,i+=4) {
        pixels.data[i]=pixels.data[i+1]=pixels.data[i+2]=grayAt(row.fixture,x,y);
        pixels.data[i+3]=255;
      }
      if(conversion==='rgba-direct')direct=pixels;
      else bitmap=await createImageBitmap(pixels);
    } else bitmap=options?await createImageBitmap(source,options):await createImageBitmap(source);
    if(!direct&&(bitmap.width!==1000 || bitmap.height!==1000))throw Error('Control shape changed');
    canvas=new OffscreenCanvas(1000,64);
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    const prefix=new TextEncoder().encode('1000x1000 rgba8\n');
    const buf=new Uint8Array(prefix.length+4e6);
    buf.set(prefix);
    let changedPixels=0,alphaChanged=0,maxAbs=0,total=0,squares=0;
    for(let top=0;top<1000;top+=64) {
      const count=Math.min(64,1000-top);
      ctx.clearRect(0,0,1000,64);
      if(direct)ctx.putImageData(direct,0,-top,0,top,1000,count);
      else ctx.drawImage(bitmap,0,top,1000,count,0,0,1000,count);
      const data=ctx.getImageData(0,0,1000,count).data;
      buf.set(data,prefix.length+4000*top);
      for(let y=0;y<count;y++)for(let x=0;x<1000;x++){
        const i=(1000*y+x)*4;
        const expected=grayAt(row.fixture,x,y+top);
        let changed=data[i+3]!==255;
        if(changed)alphaChanged++;
        for(let c=0;c<3;c++){
          const d=Math.abs(data[i+c]-expected);
          if(d>0)changed=true;
          maxAbs=Math.max(d,maxAbs);total+=d;squares+=d*d;
        }
        if(changed)changedPixels++;
      }
    }
    const pixelSha256=await sha(buf);
    return {...info,status:'measured',pixelSha256,agreesWithProduct:pixelSha256===productHash,
      pixels:1e6,changedPixels,alphaChanged,maxAbs,mae:total/3e6,rmse:Math.sqrt(squares/3e6),
      flatBlocks:withinFlatBlocks(buf.subarray(prefix.length),1000,1000)};
  } catch(e) {
    return {...info,status:'unavailable',code:coded(e?.name)};
  } finally {
    bitmap?.close();
    if(canvas)canvas.width=canvas.height=1;
  }
}

async function observeOutput({row,recipe,run,image,index,input,model,requested,compare,more,auxiliarySha256,collect,quota}) {
  const source=input.files[index], inputSha256=input.hashes[index];
  if (image.sourceSha256!==inputSha256 || await hashFile(image.blob)!==inputSha256)
    throw Error('Input changed or reordered');
  const metrics=run.metrics??{};
  const operation=row.operation;
  const observedRun={...run,operation};
  const shape={width:image.width,height:image.height,inputSha256};
  const route=collect?observeRoute(run,image):qualify(requested,observedRun,hardware,shape);
  const observed=collect?null:qualify('auto',observedRun,hardware,shape);
  const verified=observed?.status==='proven';
  const params=run.effectiveParams??run.params;
  const effectiveView=run.effectiveView??run.view??null;
  const domainSha256=await hashJSON([image.width,image.height,effectiveView,run.sourceRegionDomain??null,
    run.sourceRegionInputOrigin??null,image.preparation??null,run.pairSelection?.regions??null]);
  const composite=collect&&operation==='composite';
  const modelRequired=composite||/^(?:ai\.|analysis\.|m2\.|jpeg\.comprint|various\.(?:ocr|median))/.test(operation)
    || /EfficientLoFTR|XFeat|ALIKED|LightGlue/.test(params?.algorithm)
    || !!run.provenance?.model || !!metrics.usefulWork?.requiresModels;
  const models=metrics.usefulWork?.modelShas;
  const standalone=collect&&await standaloneIdentity(operation,run,hashJSON);
  const dino=operation==='m2.dinolizer'||operation==='m2.dinolizer-mini';
  const observedDino=dino&&dinolizerRecord(operation,run,inputSha256);
  const modelSha256=dino?(observedDino?.weights??null):composite?null:standalone?standalone.hash:Array.isArray(models) && models.length && models.every(v=>/^[a-f0-9]{64}$/.test(v))
    ? await hashJSON(models) : /^[a-f0-9]{64}$/.test(run.provenance?.model?.sha256) ? run.provenance.model.sha256 :
      operation==='various.median'&&input.median?auxiliarySha256??null:null;
  const info={
    inputSha256,pixelSha256:image.hash,width:image.width,height:image.height,
    effectiveView,domainSha256,modelSha256,modelRequired,partial:!!run.partial,
    ...(standalone&&{modelIdentity:standalone.identity}),
    ...(observedDino&&{dinolizer:observedDino.record}),
    state:run.status,requestedByEngine:run.backend,actual:route.actual,acceleration:route.status,
    ...(route.jpegReceipt && {jpegReceipt:route.jpegReceipt}),
    ...(collect?{declaration:route}:{evidence:route.evidence,hardwareGPU:verified&&['webgpu','mixed'].includes(observed.actual),
      mixed:verified&&observed.actual==='mixed'}),operation,catalogOperation:run.operation,params,
    ...(metrics.actualCpuWork===true?{cpuRole:true}:{}),
    receipt:metrics.usefulWork ? pick(metrics.usefulWork,['schema','operation','actualBackend','actualCpuWork',
      'actualGpuWork','completedAfterAck','cache','numericAdmissible']) : null,
    providerExecutions:metrics.providerExecutions ? pick(metrics.providerExecutions,['observed','webgpu','wasm','unknown']) : null,
    execution:collect&&run.operation==='ai.generation.detect'?(route.signals.execution??{}):
      pick(metrics.execution,['sessionRuns','sessionReused','modelLoadMs','loadMs','inferenceMs']),
    ms:metrics.totalMs,route:metrics.backend,provenance:run.provenance?.backend,
    score:run.score??metrics.score??undefined,files:[]
  };
  if (run.error||run.exportError) info.error=errorInfo(run.error||run.exportError);
  if(collect){
    info.auxiliarySha256=auxiliarySha256??null;
    if(Array.isArray(run.scientificExports)&&run.scientificExports.length)
      info.scientificExports=run.scientificExports.slice(0,64).map(storageEvidence);
    if(run.error)info.runError=errorInfo(run.error);
    if(run.exportError)info.exportError=errorInfo(run.exportError);
    if(run.errorReportError)info.errorReportError=errorInfo(run.errorReportError);
    info.fileCount=run.files?.length??0;
  }
  if ((run.status!=='done'||run.partial||info.error)&&(!collect||!run.files?.length)) return info;
  if (run.operation!==recipe.operation || !effectiveMatch(row,recipe,image,params)) {
    if(collect)info.parameterMatch=false;
    else {
      info.error={code:'TASK_MISMATCH',message:'Effective parameters or operation differ from request'};
      return info;
    }
  }
  if ([run.score,metrics.score].some(v=>v!=null&&!Number.isFinite(v))) {
    if(collect){
      info.nonFiniteScore=[run.score,metrics.score].map(v=>typeof v==='number'&&!Number.isFinite(v)?String(v):null);
      delete info.score;
    }else{
      info.error={code:'INVALID_SCORE',message:'Score is not a finite scalar'};
      return info;
    }
  }
  if (!run.files?.length || run.files.length>64) {
    info.error={code:'EXPORT_COUNT',message:'No export or too many output entries'};
    return info;
  }
  if(collect&&operation==='jpeg.comprint'&&info.parameterMatch!==false){
    const evidence=comprintFingerprint(run,shape);
    if(evidence)info.comprintFingerprint=evidence;
  }
  let sparseEvidence;
  for (const [n,path] of run.files.entries()) {
    let file;
    try {file=await model.artifacts.get(path);}
    catch(e){
      if(!collect)throw e;
      (info.readErrors??=[]).push({index:n,...errorInfo(e)});
      continue;
    }
    if (!(file instanceof Blob) || !file.size) {
      info.error={code:'MISSING_OUTPUT',message:'Missing or empty artifact'};
      continue;
    }
    const ext=path.split('.').pop().toLowerCase();
    const f={ext,bytes:file.size,role:path.endsWith('-mask.png')?'mask':path.endsWith('-input-scope.json')?'scope':'result'};
    if(collect)f.exportIndex=n;
    info.files.push(f);
    if (ext!=='png') {
      try{
        if(collect&&ext==='npz'&&run.status==='done'&&!run.partial&&!info.error&&info.parameterMatch!==false){
          const d2prl=operation==='ai.clones.d2prl'&&run.operation===operation&&f.role==='result';
          const regions=operation==='ai.clones.segmentation'&&f.role==='result'&&!path.endsWith('-reprise.npz')
            ?await mpdnRegions(row,run,image,inputSha256):undefined;
          Object.assign(f,await inspectNpz(file,quota,{composite,d2prl,regions}));
          if(composite&&f.role==='result'){
            const model=await compositeIdentity(run,f.noiseprintQuality,hashJSON);
            if(model){
              Object.assign(info,{modelSha256:model.hash,modelIdentity:model.identity});
              const plan=noiseprintPlan(run,model.identity.quality,shape);
              if(plan)info.execution.noiseprint=plan;
            }
          }
        }else f.hash=await hashFile(file);
      }
      catch(e){
        if(!collect)throw e;
        f.readError=errorInfo(e);
      }
      if(collect&&n===0&&ext==='json'&&f.role==='result'&&f.hash&&run.status==='done'&&
          !run.partial&&!info.error&&info.parameterMatch!==false){
        if(operation==='tampering.copyMove.sparse')sparseEvidence=file;
        const reading=await detectorScalars(row,run,file,inputSha256);
        if(reading)f.detector=reading;
        const values=await auxiliaryValues(row,run,file,inputSha256,auxiliarySha256,hashJSON);
        if(values)f.auxiliaryValues=values;
      }
      continue;
    }
    try {
      const trace=collect&&quota.remaining>0;
      if(trace)quota.remaining--;
      const png=await inspectPng(file,{trace});
      Object.assign(f,png);
      if (row.elaPair === true && f.role === 'result' && operation === 'ela.classic') {
        const {elaPair}=await import('../science/ela-pair.mjs');
        f.elaPair=await elaPair({row,run,file});
      }
      if(collect){
        if(!trace)f.traceOmitted='mode-limit';
        continue;
      }
      if (modelRequired && !modelSha256) {
        f.comparison={status:'inconclusive',scientific:'INCONCLUSIVE',reason:'unverified-model'};
        continue;
      }
      const key=[index,n,f.role].join('-');
      const out={id:crypto.randomUUID(),file,png,role:'current',operation,inputSha256,params,
        variant:row.config,mode:requested,actual:route.actual,model:modelSha256,
        auxiliarySha256,domain:domainSha256+':'+key};
      f.comparison=await compare(key,out,more);
      const expected=input.expected?.find(r=>r.inputIndex===index&&r.exportIndex===n);
      if (expected&&!collect) {
        // Keep only one independent reference in scope. It is not a result of another current mode.
        try {
          const response=await fetch(expected.source.path);
          if (!response.ok) throw Error('unavailable-reference');
          f.reference=await compareReferencePng({
            file:await response.blob(),contract:expected.contract
          },{...out,modelRequired});
        } catch {
          f.reference={status:'inconclusive',scientific:'INCONCLUSIVE',reason:'unavailable-reference'};
        }
      }
    } catch (e) {
      if(collect){
        f.readError=errorInfo(e);
        if(!f.hash)try{f.hash=await hashFile(file);}catch(failure){f.hashError=errorInfo(failure);}
        continue;
      }
      f.comparison={status:'inconclusive',scientific:'INCONCLUSIVE',reason:errorInfo(e).message};
      if (!/^Unsupported PNG/.test(e?.message??'')) info.error={code:'INVALID_OUTPUT',message:'PNG verification failed'};
    }
  }
  if (!info.files.some(f=>f.role!=='scope')) info.error={code:'MISSING_RESULT',message:'No primary output'};
  // Echo the product's own summary. Do not apply a second threshold on this station.
  if(collect&&['ai.localization.focal','ai.localization.adaifl'].includes(operation)&&
      run.status==='done'&&!run.partial&&!run.error&&!image.preparation&&info.parameterMatch!==false){
    const box=run.regions?.[0]?.bbox;
    info.localization=pick(run,['positive','pixels','maximum','threshold','minimumPixels']);
    if(Array.isArray(box)&&box.length===4&&box.every(Number.isSafeInteger))
      info.localization.bbox=box.slice();
  }
  if(collect&&['tampering.copyMove.sparse','tampering.copyMove.dense'].includes(operation)){
    await collectCloneWork(info,run,image,sparseEvidence,sameKeys);
    info.clones={...pick(run,['positive','cloneMaximum','reused']),entries:run.entries?.length,
      boxes:image.preparation?{omitted:'unbound-geometry'}:cloneBoxes(run,image.width,image.height),
      ...pick(metrics,['candidateComparisons','pairs','groups','matches','keypoints','inliers','workers','searchCached'])};
  }
  if (!collect&&['tampering.copyMove.sparse','tampering.copyMove.dense'].includes(operation)
      && row.sizeMP===1 && row.fixtureSource==='synthetic' && !row.sample
      && (['clone-0','clone-4','clone-5','clone-6','clone-14'].includes(row.config)
        || row.config==='clone-19'&&row.fixture==='copy-move'&&
           ['default','shift','mirror-x','rotate-90','scale-125'].includes(row.variant))) {
    const {observeClones}=await import('../science/clones.mjs');
    info.clones=await observeClones({row,run,truth:input.truths[index],artifacts:model.artifacts,...shape});
  }
  if(row.nativeControl){
    const {survey}=await import('./colour.mjs');
    const {createToolClient}=await import(root+'tool-client.js');
    try{info.photo=await survey(source,row,inputSha256,createToolClient);}
    catch(e){
      if(!collect)throw e;
      info.photo={readError:errorInfo(e)};
    }
    if(collect)await measurePhoto({row,run,inputSha256,pixelSha256:image.hash,photo:info.photo,artifacts:model.artifacts});
  }
  if(!collect)info.science=await validateRun({row,run,source,truth:input.truths[index],inputSha256,pixelSha256:image.hash,
    photo:info.photo,
    artifacts:model.artifacts,reference:input.reference});
  if(row.portableControl===true && !row.sample) {
    info.decodeProbes=[];
    for (const conversion of ['default','none']) {
      info.decodeProbes.push(await inspectControl(source,row,image.hash,conversion));
    }
    if(row.canvasControl===true) {
      info.canvasProbes=[];
      for(const path of ['rgba-direct','rgba-bitmap'])
        info.canvasProbes.push(await inspectControl(null,row,image.hash,path));
    }
  }
  return info;
}

function checkTiming(timeout,collect){
  if(typeof collect!=='boolean'||(timeout===null?!collect:
      !Number.isSafeInteger(timeout)||timeout<1||timeout>2147483647))throw RangeError('Invalid calculation timeout');
}

// Like exerciseArchives, the isolated runner accepts an in-memory client in
// unit tests. No object from the wire is used as the client.
export async function runMode({progress,row,recipe,input,entry,timeout,compare,more,auxiliarySha256,collect=false},client=api) {
  checkTiming(timeout,collect);
  const {requested,backend}=entry;
  const result={requested,backend,functional:'failed',actual:'unknown',acceleration:'unchecked',numerical:'unchecked',outputs:[]};
  const life=createLifecycle();
  const begin=now();
  let runner,model,timer,phase='import',timeoutHit=false,lastUpdate=-Infinity;
  const calls=[];
  const work=workReporter(detail=>progress({requested,...detail}));
  await progress({requested,phase:'starting',backend});
  try {
    await life.snapshot('before');
    if(collect)await progress({requested,phase:'import',backend});
    model=await client.createBatchImporter();
    const imported=await importAnalysis(model,row,input,async options=>{
      const {createOriginalSourceRegionsState}=await import(root+'original-source-regions.js?v=0.33.2');
      return createOriginalSourceRegionsState(options);
    },()=>import(root+'media-settings.js?v=0.33.2'));
    if (imported.errors.length || model.images.length!==input.files.length)
      throw Error(imported.errors[0]?.message??'Missing or merged images');
    for (const [i,image] of model.images.entries()) {
      if (image.width*image.height/1e6!==row.sizeMP ||
          (row.native && (image.width!==row.native[0] || image.height!==row.native[1])) ||
          (input.truths[i].width && (image.width!==input.truths[i].width||image.height!==input.truths[i].height)))
        throw Error('Unexpected image dimensions');
      if (input.regions) image.pairSelection=api.batchPairSelection(image,input.regions);
    }
    if(collect&&imported.automaticOriginal)result.sourceImport='automatic-full-original';
    result.importMs=now()-begin;
    if(collect)await progress({requested,phase:'imported',backend,importMs:result.importMs,images:model.images.length});
    runner=client.createBatchRunner({scientificFiltering:false,onProgress:e=>{
      phase=coded(e.detail?.phase||e.phase);
      if (e.phase==='tool') calls.push(model.images.indexOf(e.image));
      if(collect&&e.phase==='kernel'&&e.detail){
        work(e.detail,calls.length,e);
        if(e.detail.phase==='resource-wait'||['completed','fraction'].some(k=>
          Number.isFinite(e.detail[k]??e.detail.detail?.[k])))return;
      }
      if (now()-lastUpdate>1000 || e.phase!=='kernel') {
        lastUpdate=now();
        void progress({requested,phase,...pick(e,['completed','total','index'])});
      }
    }});
    if(timeout!==null)timer=setTimeout(()=>{timeoutHit=true;runner.cancel();},timeout);
    const launched=now();
    phase='run';
    if(collect)await progress({requested,phase,backend});
    const {reference,median,database}=input;
    try{
      await runner.run(model,[{...recipe,backend}],{reference,median,database,pairSelections:{}});
    }finally{
      result.batchMs=now()-launched;
      clearTimeout(timer);
      if(collect)await progress({requested,phase:'output',backend,batchMs:result.batchMs,
        batch:batchSnapshot(model.images,row.config)});
    }
    result.order=calls;
    if (model.cancelled&&timeout===null) throw Object.assign(Error('Batch cancelled'),{code:'CANCELLED'});
    if (timeoutHit||model.cancelled) throw Object.assign(Error('Browser calculation timeout'),{code:'TIMEOUT'});
    phase='output';
    const quota={remaining:8,planes:4};
    for (const [index,image] of model.images.entries()) {
      const runs=image.runs.filter(r=>r.toolId===row.config);
      if (runs.length!==1) throw Error('Missing or duplicate batch result');
      const [run]=runs;
      life.observe(run);
      result.outputs.push(await observeOutput({row,recipe,run,image,index,input,model,requested,compare,more,auxiliarySha256,collect,quota}));
    }
    await life.snapshot('after',{runner,model});
    const outs=result.outputs;
    if (calls.length!==outs.length || calls.some((value,i)=>value!==i))
      throw Error('Unexpected batch order or interruption');
    const aggregate=values=>new Set(values).size===1?values[0]:'multiple';
    if(collect){
      result.functional=outs.length&&outs.every(o=>o.state==='done'&&!o.error&&!o.partial&&o.files.length)?'reported':'failed';
      result.actual=aggregate(outs.map(o=>o.actual));
      if(outs.some(o=>o.declaration?.reportedFallback))result.reportedFallback=true;
      delete result.acceleration;
      delete result.numerical;
      return result;
    }
    result.functional=outs.length && outs.every(o=>o.state==='done'&&!o.error&&o.files.length)?'passed':'failed';
    const statuses=outs.map(o=>o.acceleration);
    result.acceleration=['failed','software','fallback','mixed-target','unknown'].find(s=>statuses.includes(s))??aggregate(statuses);
    result.actual=aggregate(outs.map(o=>o.actual));
    result.hardwareGPU=outs.every(o=>o.hardwareGPU);
    result.mixed=outs.every(o=>o.mixed);
    const comparisons=outs.flatMap(o=>o.files.map(f=>f.comparison?.status).filter(Boolean));
    result.numerical=comparisons.length?aggregate(comparisons):'unchecked';
  } catch(e) { result.error={phase,...errorInfo(e)}; }
  finally {
    clearTimeout(timer);
    try { await life.cleanup(runner,model); }
    catch (e) { result.cleanupError=errorInfo(e); }
    finally { result.lifecycle=life.report(); }
    result.elapsedMs=now()-begin;
  }
  return result;
}

export async function testCase(job){
  const stop=job.collect===true&&followDependencies(detail=>globalThis.labProgress(job.attempt,detail));
  try{return await exerciseCase(job);}
  finally{if(stop)stop();}
}

async function exerciseCase({row,modes,timeout,sample,attempt,collect=false}) {
  checkTiming(timeout,collect);
  const expected=sample?.expected??[];
  if (expected.length&&!sample.files) sample=null;
  const progress=detail=>globalThis.labProgress(attempt,detail);
  if (row.kind==='batch') {
    const {testBatch}=await import('./batch.mjs');
    return testBatch({row,modes,timeout,sample,api,root,progress,collect});
  }
  if(row.kind==='archive'){
    const {testArchives}=await import('./archives.mjs');
    return testArchives({row,modes,attempt,timeout,sample,progress,collect},api);
  }
  if(row.kind==='residence'){
    const {testResidence}=await import('./residence.mjs');
    return testResidence({row,modes,attempt,timeout,sample,progress,collect},api);
  }
  const start=now(),results=[];
  const base={id:row.id,config:row.config,operation:row.operation,sizeMP:row.sizeMP,fixture:row.fixture,results};
  const excluded=async reason=>{
    const records=reason?modes.map(m=>skip(m,reason)):plan;
    if(collect)for(const output of records)await progress({phase:'not-run',requested:output.requested,
      partial:{output,inputs:[]}});
    return {...base,results:records};
  };
  if (!row.runnable || row.config==='file.similarity') return excluded('external-only');
  const recipe=structuredClone(api.catalogRecipe(row.config));
  if (recipe.operation!==row.catalogOperation || recipe.notBatch) throw Error('Configuration changed');
  if (row.kind!=='analysis') return excluded('needs-UI');
  if (recipe.requires && !sample?.[recipe.requires] &&
      !(recipe.requires==='reference'&&!sample&&row.fixture==='aligned-edit'))
    return excluded('missing-'+recipe.requires);
  if (recipe.params?.algorithm==='EfficientLoFTR' && sample && !sample.regions) return excluded('missing-paired-regions');
  if (recipe.operation!=='tampering.copyMove.sparse') recipe.params=structuredClone(row.params);
  const plan=modes.map(requested=>resolveMode(requested,recipe));
  if (plan.every(p=>p.reason)) return excluded(null);
  if(collect)await progress({phase:'prepare-input'});
  const input=await makeInputs(row,sample);
  if (!input) return excluded('missing-fixture:'+row.fixture);
  input.expected=expected;
  base.inputs=input.hashes;
  base.truth=input.truth??input.truths;
  for (const name of ['reference','median','database']) if (input[name]) base[name]=await hashFile(input[name]);
  const auxiliarySha256=base.reference??base.database??base.median??null;
  base.inputMs=now()-start;
  if(collect)await progress({phase:'input-ready',inputs:input.hashes,inputMs:base.inputMs});
  const compare=collect?null:comparisonCache();
  for (const [i,entry] of plan.entries()) {
    if (entry.reason) {
      results.push(entry);
      if(collect)await progress({phase:'not-run',requested:entry.requested,
        partial:{output:entry,inputs:input.hashes}});
      continue;
    }
    const more=plan.slice(i+1).some(p=>!p.reason);
    const output=await runMode({progress,row,recipe,input,entry,timeout,compare,more,auxiliarySha256,collect});
    if (expected.length) output.expectedReferenceCount=expected.length;
    results.push(output);
    if (output.functional===(collect?'reported':'passed') && !output.cleanupError && !output.lifecycle.failures.length) {
      const proof=await hashJSON([row.id,entry.requested,input.hashes,auxiliarySha256,
        output.outputs.map(o=>o.files.map(f=>f.hash??null))]);
      await progress({phase:'complete',requested:entry.requested,receipt:'completed:'+entry.requested,
        proof,checkpoint:{output,inputs:input.hashes,truth:base.truth,reference:base.reference,median:base.median,database:base.database}});
    }else if(collect){
      await progress({phase:'mode-finished',requested:entry.requested,partial:{output,inputs:input.hashes}});
    }
  }
  return {...base,elapsedMs:now()-start};
}
