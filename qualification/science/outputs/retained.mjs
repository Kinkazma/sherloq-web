// An opt-in extension at the live selectRetainedViews boundary. No provider,
// inference callback, renderer, model or private result is installed here.
import {finishViews,selectRetainedViews,wholeDomain} from '../../browser/views.mjs';
import {compareOutputResults} from './adapter.mjs';

export const retainedNames=Object.freeze(['map','map_alternative','neuron333']);
const operation='m2.trufor-v3';
const hex=h=>typeof h==='string'&&/^[0-9a-f]{64}$/.test(h);
const hash=async b=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',b))]
  .map(v=>v.toString(16).padStart(2,'0')).join('');
const same=(a,b)=>Array.isArray(a)&&a.length===b.length&&b.every((v,i)=>a[i]===v);

function canonical(v){
  if(v===null||typeof v==='string'||typeof v==='boolean'||Number.isFinite(v))return JSON.stringify(v);
  if(Array.isArray(v))return '['+v.map(canonical).join(',')+']';
  if(typeof v!=='object'||![null,Object.prototype].includes(Object.getPrototypeOf(v)))
    throw RangeError('Expected JSON evidence');
  return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}';
}

// Computed ONCE by the approver over a fixed contract and a known reference.
// The consumer must obtain the pin separately from the result under test.
export async function retainedPin(contract,reference){
  if(!['qualified-web','native'].includes(reference?.role)||!hex(reference?.evidenceSha256)||
      !Number.isFinite(reference.score))throw RangeError('External reference required');
  return hash(new TextEncoder().encode(canonical({schema:'sherloq.retained-pin/1',contract,reference})));
}

async function pinned(contract,d,pin,proof){
  return hex(pin)&&proof instanceof Uint8Array&&proof.buffer instanceof ArrayBuffer&&
    proof.byteLength>0&&proof.byteLength<=65536&&await hash(proof)===d?.evidenceSha256&&
    await retainedPin(contract,d)===pin;
}

function viewRecord(initial){
  return {schema:initial?.schema==='sherloq.views/1'?initial.schema:null,
    scenario:initial?.scenario==='trufor'?'trufor':null,
    driver:initial?.driver==='synthetic-dom'?initial.driver:null,trusted:initial?.trusted===false?false:null,
    width:Number.isSafeInteger(initial?.width)?initial.width:null,
    height:Number.isSafeInteger(initial?.height)?initial.height:null,
    sourceSha256:hex(initial?.sourceSha256)?initial.sourceSha256:null,
    requested:[...retainedNames],closed:false,passed:false,sourceStable:false};
}

function consistent(raw,d){
  if(!raw||!d)return false;
  const p=raw.provenance,v=p?.truforV3,m=raw.data?.metadata,e=raw.metrics?.execution;
  const fits=(value,...declared)=>declared.every(x=>x===undefined||x===value);
  return fits(operation,raw.operation,p?.operation)&&fits(d.inputSha256,p?.originalSha256)&&
    fits(d.runSha256,raw.runSha256,p?.runSha256,e?.runSha256)&&
    fits(d.modelSha256,v?.modelSha256,m?.modelSha256,e?.modelVerifiedSha256)&&
    fits(d.graphSha256,v?.graphSha256,m?.graphSha256,e?.graphVerifiedSha256)&&
    fits(d.rgbSha256,e?.rgb8Sha256)&&fits(true,e?.outputResidualBitwiseEqual);
}

// This function takes ownership of both output leases and the workspace.
// ui extends the live context of selectRetainedViews. current() synchronously
// attests the same result object and the prediction count for this input.
export async function checkRetainedOutputs({contract,reference,candidate,referencePin,referenceEvidence,
    ui,blockElements,signal}={}){
  const v=viewRecord(ui?.v),mode={views:v},issues=new Set();
  const binding={referencePin:hex(referencePin)?referencePin:null,candidateRunSha256:null};
  const cleanup={reference:'UNCONFIRMED',candidate:'UNCONFIRMED',workspace:'UNCONFIRMED'};
  const owners=new Map(),settling=new Map(),fault=code=>issues.add(code);
  let report=null,approved=false,viewsComplete=false,linked=true,checkpoints=0,afterRead;
  const failLink=()=>{linked=false;fault('UNBOUND_PREDICTION')};
  function own(name,side){
    let value,close;
    try{
      value=side?.result;
      close=value?.release?.bind(value);
    }catch{}
    if(typeof close!=='function'){fault('OUTPUT_LEASE_MISSING');return null;}
    if(owners.has(value)){fault('SAME_OWNER');return null;}
    function release(){
      if(!settling.has(value))settling.set(value,Promise.resolve().then(async()=>{
        if(name==='candidate'&&afterRead)try{afterRead()}catch{failLink()}
        try{
          const answer=await close();
          if(answer===false||answer===0)throw Error();
          cleanup[name]='RELEASED';
        }catch{cleanup[name]='FAILED';fault('RELEASE_'+name.toUpperCase());}
      }));
      return settling.get(value);
    }
    owners.set(value,release);
    return {value,release};
  }
  const left=own('reference',reference),right=own('candidate',candidate);
  // Retain the adapter's field identities and return types. Record cleanup
  // failures separately so its completed numerical report remains available.
  function side(lease,descriptor){
    const {value:r,release}=lease;
    return {descriptor,result:{data:r.data,provenance:r.provenance,metrics:r.metrics,
      complete:r.complete,stale:r.stale,error:r.error,partial:r.partial,release}};
  }
  try{
    const c=structuredClone(contract),a=structuredClone(reference?.descriptor),b=structuredClone(candidate?.descriptor);
    binding.candidateRunSha256=hex(b?.runSha256)?b.runSha256:null;
    const raw=right?.value,data=raw?.data,score=data?.score,map=data?.map,confidence=data?.confidence;
    const id=ui?.initial?.id;
    const witness=report=>{
      try{
        const owner=ui.current();
        if(!right||!raw||!data||!hex(b?.runSha256)||owner.runSha256!==b.runSha256||
          owner.result!==raw||owner.predictions!==1||owner.reportId!==id||
          typeof id!=='string'||!id||report?.id!==id||report.operation!==operation||report.status!=='ok'||
          report.error||report.ui?.failedAttempt||report.provenance?.originalSha256!==b.inputSha256||
          v.sourceSha256!==b.inputSha256||v.width!==b.width||v.height!==b.height||
          raw.data!==data||raw.stale||raw.partial||raw.error||raw.complete===false||
          data.width!==b.width||data.height!==b.height||!Object.is(data.score,score)||
          data.map!==map||data.confidence!==confidence||
          [report.sourceRegionDomain,report.provenance?.sourceRegionDomain].some(d=>d!=null&&
            (!wholeDomain(d,b.inputSha256,b.width,b.height)||d.fingerprint!==b.domainSha256))||
          !consistent(raw,b)||!consistent(report,b))return failLink();
        checkpoints++;
      }catch{failLink();}
    };
    const recheck=()=>{try{witness(ui.report())}catch{failLink()}};
    try{approved=consistent(left?.value,a)&&await pinned(c,a,referencePin,referenceEvidence)}catch{}
    if(!approved)fault('UNVERIFIED_REFERENCE');
    try{
      signal?.throwIfAborted();
      if(v.scenario!=='trufor'||!same(ui.v.requested,retainedNames))throw Error();
      witness(ui.initial);
      // The public selector checks the active choice, draw and stable report
      // itself. Bind each transition on both sides to the live output owner.
      await selectRetainedViews({...ui,v,
        async phase(name){signal?.throwIfAborted();await ui.phase(name);recheck();},
        report(){const r=ui.report();witness(r);return r;}
      });
      v.sourceStable=ui.sourceStable()===true;
      viewsComplete=true;
    }catch{fault(signal?.aborted?'INTERRUPTED':'VIEWS_ERROR');}
    if(!viewsComplete||!v.sourceStable||!checkpoints)failLink();
    if(approved&&linked&&left&&right){
      afterRead=()=>{recheck();try{if(ui.sourceStable()!==true)failLink()}catch{failLink()}};
      try{
        report=await compareOutputResults({contract:c,reference:side(left,a),candidate:side(right,b),
          blockElements,signal});
      }catch{fault(signal?.aborted?'INTERRUPTED':'OUTPUT_ERROR');}
    }
  }catch{failLink();fault('INVALID_REQUEST');}
  finally{
    await Promise.allSettled([...owners.values()].map(release=>release()));
    try{
      if(await ui.close()!==true)throw Error();
      v.closed=true;cleanup.workspace='RELEASED';
    }catch{cleanup.workspace='FAILED';fault('WORKSPACE_CLOSE');}
  }
  if(!viewsComplete)mode.error={code:'INCOMPLETE'};
  finishViews(mode,'views');
  const functional=v.passed===true&&same(v.observed,retainedNames);
  if(!functional)fault('VIEWS_INCOMPLETE');
  // Initial report, before and after each of three selections, final UI
  // report, then the candidate lease just before the actual release.
  if(functional&&report&&checkpoints!==1+2*retainedNames.length+2)failLink();
  if(signal?.aborted)fault('INTERRUPTED');
  const numerical=report?.summary.status??'INCONCLUSIVE';
  if(report?.summary.constantMaps.length)fault('CONSTANT_MAP_REVIEW');
  const clean=Object.values(cleanup).every(x=>x==='RELEASED');
  const accepted=functional&&approved&&linked&&clean&&!issues.size&&
    numerical==='AGREEMENT'&&report.summary.reviewRequired===false;
  return {schema:'sherloq.retained-outputs/1',views:v,binding,comparison:report,cleanup,
    summary:{functional:mode.functional,approved,linked,checkpoints,numerical,clean,
      outputIssues:report?.summary.issues??[],
      accepted,exitCode:accepted?0:2,issues:[...issues]},
    limits:{renderedPixelsVerified:false,modelExecutionVerified:false,accelerationVerified:false,
      referenceIndependenceVerified:false,neuralChannelValuesVerified:false}};
}
