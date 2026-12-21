// Fixed, local qualification cases for the production batch runner. Its
// method-level resume is independent of the outer supervisor's checkpoints.
import {makeInputs,hashFile} from './inputs.mjs';
import {createLifecycle,workReporter} from './lifecycle.mjs';
import {observeRoute} from './backend.mjs';
import {validateRun} from '../science/oracles.mjs';

const tools=['file.digest','file.hex'];
const schema='sherloq.batch-check/1';
const fault='QUALIFICATION_WRITE_FAILURE';
const all=[0,1,2,3,4,5];
const same=(a,b)=>Array.isArray(a)&&a.length===b.length&&a.every((v,i)=>v===b[i]);
const isSha=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const now=()=>performance.now();

// The two fixed CPU scenarios have no user-supplied files. Keep only a
// bounded message from the failing operation, never an exception or a path.
export const batchLabel=x=>typeof x==='string'&&/^[a-zA-Z0-9_.:-]{1,80}$/.test(x)?x:null;
export function batchError(e) {
  const text=typeof e==='string'?e:e?.message;
  const message=typeof text==='string'?text.slice(0,2048)
    .replace(/(?:[a-z]+:\/\/|blob:|file:|data:|[a-z]:[\\/]|[\\/])\S+/gi,'[resource]')
    .replace(/\b(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?\b/g,'[host]')
    .replace(/\S+@\S+/g,'[address]').replace(/\s+/g,' ').slice(0,240):'';
  return {code:batchLabel(e?.code)??batchLabel(e?.name)??'Error',...(message&&{message})};
}

export function batchMeasurements(life){
  const {phases,runs,cleanup,failures}=life.report();
  return {phases,runs,cleanup,failures};
}
export function summarizeDeclarations(mode,rows){
  const declarations=rows.map(r=>r.declaration).filter(Boolean);
  const routes=new Set(declarations.map(d=>d.actual));
  mode.actual=routes.size>1?'multiple':declarations[0]?.actual??'unknown';
  if(declarations.some(d=>d.reportedFallback))mode.reportedFallback=true;
  delete mode.acceleration;
  delete mode.numerical;
}

// Keep input preparation outside the elapsed time of the single CPU mode,
// just like the sequential analysis driver. The total already includes it.
export function batchTiming(total,input=0) {
  if (!Number.isFinite(total)||!Number.isFinite(input)||input<0||total<input)
    throw new RangeError('Invalid batch interval');
  return {total,mode:total-input};
}

export function validScenario({row,modes,sample}) {
  return row.kind==='batch' && row.config==='batch.resume' && row.operation==='batch.resume' &&
    row.runnable===true && row.fixture==='noise-chart' && row.sizeMP===1 && !sample &&
    row.sample===undefined && same(row.series,[112,113,114]) && same(modes,['cpu']) &&
    same(row.params?.tools,tools) && ['nominal','error-resume','cancel-resume'].includes(row.params.scenario) &&
    row.id==='batch.resume-'+row.params.scenario+'-1mp';
}

// Compare the trace, stored bytes and independent oracles. In particular,
// identical bytes alone do not rule out unnecessarily repeating a method.
export function checkBatch(b,hashes) {
  const checks=[];
  const check=(id,value)=>checks.push({id,ok:value===true});
  const error=b.scenario==='error-resume',cancel=b.scenario==='cancel-resume',resume=error||cancel;
  const first=cancel?[0,1,2,3]:all;
  const retried=error?[4]:cancel?[4,5]:[];
  const kept=first.filter(slot=>!retried.includes(slot));
  const signature=(x,i)=>x?.slot===i&&x.inputSha256===hashes[i%3]&&isSha(x.exportSha256)&&isSha(x.evidenceSha256);
  check('case',b.schema===schema&&same(b.tools,tools)&&(resume||b.scenario==='nominal')&&
    hashes.length===3&&hashes.every(isSha)&&new Set(hashes).size===3);
  check('first-order',same(b.initial,first)&&same(b.firstTicks,first.map(i=>i+1)));
  check('single-intervention',b.interventions===Number(resume)&&b.cancelled===cancel);
  check('first-status',same(b.failed,error?[4]:[])&&same(b.incomplete,error?[1]:cancel?[1,2]:[]));
  check('incident',error ? b.diagnostics.length===1 && b.diagnostics[0].slot===4&&
    b.diagnostics[0].code===fault : b.diagnostics.length===0);
  check('initial-artifacts',b.before.length===kept.length&&b.before.every((x,i)=>signature(x,kept[i])));
  check('plan-guard',!resume || (b.wrongPlan==='BATCH_RESUME_MISMATCH' && b.guardCalls===0));
  check('same-plan',!resume || b.samePlan===true);
  check('retry-order',same(b.retried,retried)&&same(b.resumeTicks,resume?all.map(i=>i+1):[]));
  check('reuse-events',same(b.retained,resume?kept:[]));
  check('final-status',b.complete===true && b.final.length===all.length && b.final.every(signature));
  check('preserved-bytes',b.before.every(x=>['exportSha256','evidenceSha256','inputSha256']
    .every(k=>x[k]===b.final[x.slot]?.[k])));
  check('final-oracles',b.final.length===all.length&&b.final.every(x=>x.oracle==='PASSED'));
  return checks;
}

function requireStep(ok,code) {
  if (!ok) throw Object.assign(Error(code),{code});
}

async function observeCells(model,input,recipes,final) {
  const cells=[];
  for(const slot of all){
    const i=slot%3,image=model.images[i],recipe=recipes[Math.floor(slot/3)];
    const matching=image.runs.filter(r=>r.toolId===recipe.id);
    requireStep(matching.length<=1,'DUPLICATE_METHOD');
    const [run]=matching;
    if (run?.status!=='done') continue;
    requireStep(run.operation===recipe.operation && run.backend==='cpu' && !run.partial &&
      !run.error&&!run.exportError&&image.sourceSha256===input.hashes[i],'WRONG_METHOD_RESULT');
    const proof=run.resumeEvidence?.files?.metadata;
    const paths=run.files.filter(path=>path!==proof);
    requireStep(proof && run.files.includes(proof) && paths.length===1 && paths[0].endsWith('.json'),
      'MISSING_METHOD_ARTIFACT');
    const primary=await model.artifacts.get(paths[0]),metadata=await model.artifacts.get(proof);
    requireStep(primary?.size>0 && metadata?.size>0,'EMPTY_METHOD_ARTIFACT');
    const cell={slot,inputSha256:input.hashes[i],exportSha256:await hashFile(primary),
      evidenceSha256:await hashFile(metadata)};
    if (final) {
      const row={operation:recipe.operation,config:recipe.id,params:recipe.params};
      const science=await validateRun({row,run,source:input.files[i],truth:input.truths[i],
        inputSha256:cell.inputSha256,artifacts:model.artifacts});
      cell.oracle=science.schema==='sherloq.oracle/1'&&science.scope&&science.scope!=='none'&&
        science.checks.length&&science.checks.every(c=>c.id&&c.ok===true)?science.status:
        science.status==='FAILED_NUMERICAL'?'FAILED_NUMERICAL':'INCONCLUSIVE';
    }
    cells.push(cell);
  }
  return cells;
}

// The final hexadecimal window is discarded with the store. Retain the
// offset, lengths and differences while both byte streams are available.
async function fileMeasurements(file,recipe,source){
  if(file.size>2*1024**2)return {readLimit:2*1024**2};
  let doc;
  const buffer=await file.arrayBuffer();
  try{doc=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(buffer));}
  catch(e){return {readError:{code:batchLabel(e?.name)}};} // parser messages may quote the input
  const data=doc?.data,sha=doc?.provenance?.originalSha256;
  const facts={operation:batchLabel(doc?.operation),state:batchLabel(doc?.status),
    originalSha256:isSha(sha)?sha:null,sourceBytes:source.size};
  const number=x=>Number.isSafeInteger(x)?x:null;
  if(recipe.id==='file.digest'){
    facts.bytes=number(data?.bytes);
    facts.physicalBytes=number(data?.physicalFile?.sizeBytes);
    facts.hashes={};
    for(const key of ['SHA-1','SHA2-256','SHA2-384','SHA2-512']){
      const v=data?.hashes?.[key];
      facts.hashes[key]=typeof v==='string'&&/^[a-f0-9]{1,128}$/i.test(v)?v:null;
    }
  }else{
    const {offset,length}=recipe.params;
    Object.assign(facts,{totalBytes:number(data?.totalBytes),offset:number(data?.offset),
      length:Array.isArray(data?.bytes)?data.bytes.length:null,
      sourceOffset:number(offset),requestedLength:number(length)});
    if(Number.isSafeInteger(offset)&&offset>=0&&offset<=source.size&&Number.isSafeInteger(length)&&
      length>0&&length<=65536&&facts.length!==null){
      const original=new Uint8Array(await source.slice(offset,offset+length).arrayBuffer());
      const compared=Math.min(original.length,data.bytes.length);
      let changed=0,first=null;
      for(let i=0;i<compared;i++)if(original[i]!==data.bytes[i]){changed++;first??=offset+i;}
      Object.assign(facts,{available:original.length,compared,changed,first});
    }
  }
  return facts;
}

// Independent values for the same encoded bytes. Some browsers generate
// different PNG encodings from the same synthetic source pixels.
async function importedFile(image){
  const {blob}=image;
  const item={width:image.width,height:image.height,bytes:blob.size,sha256:await hashFile(blob),
    sourceSha256:isSha(image.sourceSha256)?image.sourceSha256:null};
  if(blob.size<=16*1024**2){
    const bytes=await blob.arrayBuffer();
    item.hashes={'SHA2-256':item.sha256};
    for(const [algorithm,key] of [['SHA-1','SHA-1'],['SHA-384','SHA2-384'],['SHA-512','SHA2-512']]){
      try{
        const digest=await crypto.subtle.digest(algorithm,bytes);
        item.hashes[key]=Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
      }catch(e){(item.hashErrors??={})[key]=batchError(e);}
    }
  }
  return item;
}

// Capture the actual runs in their original order, including duplicates and
// unfinished cells. No file name, exported content or synthetic verdict.
async function batchCells(model,recipes,cells,timely) {
  for(const [imageIndex,image] of model.images.entries()){
    for(const run of image.runs.slice(0,12)){
      timely();
      const method=tools.indexOf(run.toolId);
      const paths=Array.isArray(run.files)?run.files:[];
      const evidence=run.resumeEvidence?.files?.metadata;
      const cell={slot:method<0?null:method*3+imageIndex,imageIndex,
        toolId:batchLabel(run.toolId),operation:batchLabel(run.operation),state:batchLabel(run.status),
        backend:batchLabel(run.backend),declaration:observeRoute(run),
        inputSha256:isSha(image.sourceSha256)?image.sourceSha256:null,
        originalSha256:isSha(run.provenance?.originalSha256)?run.provenance.originalSha256:null,
        partial:!!run.partial,reused:!!run.reused,files:paths.length,artifacts:[]};
      cells.push(cell);
      if(run.error)cell.error=batchError(run.error);
      if(run.exportError)cell.exportError=batchError(run.exportError);
      for(const path of paths.slice(0,8)){
        timely();
        const role=path===evidence?'evidence':typeof path==='string'&&path.endsWith('.json')?'json':'other';
        const f={role};
        cell.artifacts.push(f);
        try{
          const blob=await model.artifacts.get(path);
          f.bytes=blob instanceof Blob?blob.size:null;
          if(f.bytes!==null)f.sha256=await hashFile(blob);
          if(f.bytes&&role==='json'&&method>=0)
            f.measurements=await fileMeasurements(blob,recipes[method],image.blob);
        }catch(e){f.error=batchError(e);}
      }
      for(const [role,key] of [['json','exportSha256'],['evidence','evidenceSha256']]){
        const matches=cell.artifacts.filter(a=>a.role===role);
        if(matches.length===1&&matches[0].sha256&&paths.length===cell.artifacts.length)
          cell[key]=matches[0].sha256;
      }
    }
  }
}

const imageStates=model=>model.images.map(image=>({
  state:batchLabel(image.state),reused:!!image.reused,runs:image.runs.length,
  incomplete:typeof image.score?.incomplete==='boolean'?image.score.incomplete:null
}));
const incidents=model=>(model.batchErrorReport?.events??[]).slice(0,12).map(e=>({
  slot:tools.includes(e.toolId)&&[1,2,3].includes(e.imageNumber)?tools.indexOf(e.toolId)*3+e.imageNumber-1:null,
  toolId:batchLabel(e.toolId),imageNumber:Number.isSafeInteger(e.imageNumber)?e.imageNumber:null,
  ...batchError(e.error)
}));

export async function testBatch({row,modes,sample,timeout,api,root,progress,collect:raw},doubles) {
  const collect=raw===true;
  requireStep(validScenario({row,modes,sample}),'UNSUPPORTED_BATCH_CASE');
  requireStep(timeout===null?collect:Number.isSafeInteger(timeout)&&timeout>0&&timeout<=2147483647,'BATCH_TIMEOUT');
  const scenario=row.params.scenario;
  const b={schema,scenario,tools:[...tools],initial:[],retried:[],retained:[],failed:[],cancelled:false,
    diagnostics:[],interventions:0,firstTicks:[],resumeTicks:[],incomplete:[],guardCalls:0,
    before:[],final:[],...(!collect&&{checks:[]})};
  const mode={requested:'cpu',backend:'cpu',actual:'unknown',acceleration:'unchecked',
    functional:'failed',numerical:'unchecked',outputs:[],batch:b};
  const base={id:row.id,config:row.config,operation:row.operation,sizeMP:row.sizeMP,
    fixture:row.fixture,results:[mode]};
  const life=createLifecycle(),start=now();
  let model,runner,timedOut=false,phase='input';
  const timer=timeout===null?undefined:setTimeout(()=>{timedOut=true;runner?.cancel();},timeout);
  const inTime=()=>!timedOut&&(timeout===null||now()-start<timeout);
  const timely=()=>requireStep(inTime(),'TIMEOUT');
  const signal=detail=>progress({requested:'cpu',...detail});
  const work=workReporter(signal);
  try {
    await signal({phase:'starting'});
    await life.snapshot('before');
    const input=await (doubles?.makeInputs??makeInputs)(row,null);
    if(collect&&!input){
      Object.assign(mode,{functional:'not-run',phase,reason:'missing-input'});
      return base;
    }
    base.inputs=input.hashes;
    base.truth=input.truths;
    base.inputMs=now()-start;
    phase='import';
    if(collect)await signal({phase:'input-ready',inputs:input.hashes,inputMs:base.inputMs});
    const recipes=tools.map(id=>({...structuredClone(api.catalogRecipe(id)),backend:'cpu'}));
    if(collect)requireStep(recipes.every((r,i)=>r.id===tools[i]&&r.operation===tools[i]),'UNSUPPORTED_RECIPE');
    model=await api.createBatchImporter();
    const imported=await model.import(input.files);
    if(collect){
      b.importErrors=imported.errors.slice(0,12).map(batchError);
      b.images=model.images.length;
      b.imported=[];
      if(!b.images||b.images>3){
        Object.assign(mode,{functional:'not-run',phase,reason:!b.images?'no-imported-input':'batch-size-limit'});
        return base;
      }
    }else requireStep(!imported.errors.length&&model.images.length===3,'INPUT_COUNT');
    for (const [i,image] of model.images.entries()) {
      if(collect){timely();b.imported.push(await importedFile(image));}
      else requireStep(image.width===1000&&image.height===1000&&await hashFile(image.blob)===input.hashes[i],
        'INPUT_ORDER');
    }
    mode.importMs=now()-start-base.inputMs;
    if(collect)await signal({phase:'imported',images:b.images,importMs:mode.importMs});
    const index=image=>model.images.findIndex(i=>i.id===image.id);
    const slot=(image,id)=>tools.indexOf(id)*3+index(image);
    const options={scientificFiltering:false,onProgress:e=>{
      if (phase==='guard') {
        if (e.phase==='tool') b.guardCalls++;
        return;
      }
      const initial=phase==='initial';
      if(collect&&e.phase==='kernel')work(e.detail,phase+'-'+(initial?b.initial:b.retried).length,e);
      if (e.phase==='tool') (initial?b.initial:b.retried).push(slot(e.image,e.recipe.id));
      if (e.phase==='tool-reused') b.retained.push(slot(e.image,e.recipe.id));
      if (e.phase==='image-done'&&e.reused) b.retained.push(index(e.image),3+index(e.image));
      if (e.phase==='pass-progress') {
        (initial?b.firstTicks:b.resumeTicks).push(e.completed);
        void signal({phase:'batch-'+phase,completed:e.completed,total:e.total});
        if (initial&&scenario==='cancel-resume'&&e.completed===4) {
          b.interventions++;
          runner.cancel();
        }
      }
    }};
    if (scenario==='error-resume') {
      // Only this instance's evidence saver is decorated. All normal writes
      // and the subsequent retry delegate to the production implementation.
      const {saveBatchRunEvidence}=doubles??await import(root+'batch-run-resume.js');
      options.evidenceSaver=(image,run,...args)=>{
        if (phase==='initial' && slot(image,run.toolId)===4 && !b.interventions) {
          b.interventions++;
          throw Object.assign(Error('Simulated evidence write failure'),{code:fault});
        }
        return saveBatchRunEvidence(image,run,...args);
      };
    }
    runner=api.createBatchRunner(options);
    const launch=async(resume=false)=>{
      timely();
      const t=now();
      try{await runner.run(model,recipes,{resume});}
      catch(e){
        if(collect){
          mode.batchMs=(mode.batchMs??0)+(now()-t);
          if(inTime()){
            // A runner exception can follow successful writes. Record the
            // surviving cells before clearing the store, without a retry.
            try{
              b.interrupted={phase,images:imageStates(model),diagnostics:incidents(model),cells:[]};
              await batchCells(model,recipes,b.interrupted.cells,timely);
            }catch(readError){b.readError=batchError(readError);}
          }
        }
        throw e;
      }
      mode.batchMs=(mode.batchMs??0)+(now()-t);
      timely();
    };
    phase='initial';
    if(collect)await signal({phase:'batch-initial'});
    await launch();
    b.cancelled=model.cancelled===true;
    for (const [i,image] of model.images.entries()) {
      if (image.score?.incomplete) b.incomplete.push(i);
      for (const run of image.runs) {
        life.observe(run);
        if (run.status!=='done') b.failed.push(slot(image,run.toolId));
      }
    }
    if(collect){
      b.diagnostics=incidents(model);
      b.firstImages=imageStates(model);
      phase='before';
      await signal({phase:'batch-before',batchMs:mode.batchMs});
      await batchCells(model,recipes,b.before,timely);
    }else{
      b.diagnostics=(model.batchErrorReport?.events??[]).slice(0,12).map(e=>({
        slot:tools.indexOf(e.toolId)*3+e.imageNumber-1,code:e.error?.code
      }));
      b.before=await observeCells(model,input,recipes,false);
    }
    if (scenario!=='nominal') {
      phase='guard';
      const plan=model.resumePlan?.runId,wrong=recipes.slice(0,1);
      if(collect){
        await signal({phase:'batch-guard'});
        timely();
        b.guard={planPresent:!!plan,canResume:runner.canResume(model,recipes),
          canResumeOther:runner.canResume(model,wrong),attempted:false};
        b.resumeAttempted=false;
      }else requireStep(plan&&runner.canResume(model,recipes)&&!runner.canResume(model,wrong),'RESUME_ELIGIBILITY');
      // Do not execute a different plan if the runner already claims that
      // plan can be resumed. Keep the eligibility answers in the report.
      if(!collect||plan&&b.guard.canResume===true&&b.guard.canResumeOther===false){
        if(collect)b.guard.attempted=true;
        try {
          await runner.run(model,wrong,{resume:true});
          if(collect)b.guard.returned=true;
        }catch(e) {
          if(collect){b.guard.error=batchError(e);b.wrongPlan=b.guard.error.code;}
          else{if(e.code!=='BATCH_RESUME_MISMATCH')throw e;b.wrongPlan=e.code;}
        }
      }
      if(!collect)requireStep(b.wrongPlan==='BATCH_RESUME_MISMATCH'&&!b.guardCalls,'WRONG_PLAN_ACCEPTED');
      if(!collect||plan&&b.guard.canResume===true&&!b.guardCalls&&
        (!b.guard.attempted||b.wrongPlan==='BATCH_RESUME_MISMATCH')&&model.resumePlan?.runId===plan){
        phase='resume';
        if(collect){await signal({phase:'batch-resume'});b.resumeAttempted=true;}
        await launch(true);
        if(!collect)b.samePlan=model.resumePlan?.runId===plan&&model.resumeEvents?.length===1;
        for(const image of model.images)for(const run of image.runs)
          if (!image.reused&&!run.reused) life.observe(run);
      }
      if(collect){
        b.resumeEvents=model.resumeEvents?.length??null;
        b.runIdUnchanged=plan?model.resumePlan?.runId===plan:null;
      }
    }
    if(collect){
      phase='output';
      await signal({phase,batchMs:mode.batchMs});
      b.finalImages=imageStates(model);
      b.finalCancelled=model.cancelled===true;
      b.finalDiagnostics=incidents(model);
      await batchCells(model,recipes,b.final,timely);
      timely();
      mode.functional=model.cancelled||!b.final.length||
        b.final.some(r=>r.state!=='done'||r.partial||r.error||r.exportError||!r.files)?'failed':'reported';
      return base;
    }
    phase='verify';
    b.retained.sort((a,b)=>a-b);
    b.complete=!model.cancelled&&!model.batchErrorReport&&model.images.every((image,i)=>
      image.state==='done'&&image.score?.incomplete===false&&image.sourceSha256===input.hashes[i]&&
      same(image.runs.map(r=>r.toolId),tools)&&image.runs.every(r=>r.status==='done'));
    b.final=await observeCells(model,input,recipes,true);
    b.checks=checkBatch(b,input.hashes);
    timely();
    requireStep(b.checks.every(c=>c.ok),'BATCH_CHECK');
    mode.functional='passed';
  } catch(e) {
    mode.error=collect?{phase,...batchError(e),...(timedOut&&{code:'TIMEOUT'})}:
      {phase,code:timedOut?'TIMEOUT':/^[A-Z][A-Z_0-9]{1,63}$/.test(e?.code)?e.code:'BATCH_CHECK'};
  } finally {
    clearTimeout(timer);
    try { await life.cleanup(runner,model); }
    catch(e){mode.cleanupError=collect?batchError(e):{code:'BATCH_CLEANUP'};}
    mode.lifecycle=collect?batchMeasurements(life):life.report();
    if(collect)summarizeDeclarations(mode,[...b.before,...b.final,...(b.interrupted?.cells??[])]);
    const time=batchTiming(now()-start,base.inputMs);
    base.elapsedMs=time.total;
    mode.elapsedMs=time.mode;
    if(collect&&(mode.cleanupError||(timeout!==null&&time.total>=timeout))){
      mode.functional='failed';
      mode.error??=mode.cleanupError?{phase:'cleanup',...mode.cleanupError}:{phase,code:'TIMEOUT'};
    }
  }
  return base;
}
