import "../../runtime-context.js?v=0.33.3";
import {attachGpuCleanup} from './gpu-ack-retirement.js';
import {acknowledgeDenseRetirement,onceDenseRetirement,retireDenseOwners,countedDenseOwner,createDenseRetirementLedger,denseConstructionOwner,cleanupDenseOwners} from './dense-owner-retirement.js';
import {strictDenseSource,filterStrictDenseCandidateMask} from './dense-strict-source.js';
import {denseImageParams} from './dense-image.js';
import {densePassPlan,denseSearchContexts} from './dense-profiles.js';
import {denseDistancePolicy,denseCompactAxes,denseCropAxes} from './dense-regions.js';
import {compactStrictSift} from './dense-sift-strict.js';
import {prepareStrictDenseBanks} from './dense-strict-banks.js';
import {createPagedRegionsMask} from './dense-paged-regions.js';
import {DensePagedFieldPool} from './dense-paged-field-pool.js';
import {runPagedDenseField} from './dense-paged.js';
import {withStoredDensePmSequence,trackDenseField} from './dense-pm-stored.js';
import {runPagedDenseCoherence,createPagedDenseCoherenceRuntime} from './dense-paged-coherence.js';
import {samplePagedDenseLinks} from './dense-paged-links.js';
import {sourceRegionTransportBytes} from './source-region-transport.js';
import {createSegmentedBytes} from './segmented-bytes.js';
import {checkAbort,requireValue,createCooperator} from './errors.js';
const analysisKey=p=>JSON.stringify(Object.fromEntries(Object.entries(p).filter(([k])=>!['threshold','coherence','errorThreshold','minimumComponent','limit'].includes(k))));
const plane=a=>({byteLength:a.byteLength,readInto(out,offset){out.set(new Uint8Array(a.buffer,a.byteOffset+offset,out.byteLength));}});
async function thresholdField(field,threshold,options){const cooperate=createCooperator(options.signal);const n=field.width*field.height;let selected,ok=false,failed=false,primary;const owner=denseConstructionOwner([],{onRetirementOwner:options.onRetirementOwner},()=>selected?.dispose()),release=options.budget.reserve(8192*9);try{selected=await createSegmentedBytes(n,options);const t=new Int32Array(8192),d=new Float32Array(8192),out=new Uint8Array(8192),limit=Math.fround(threshold*threshold);for(let i=0;i<n;i+=8192){await cooperate();const len=Math.min(8192,n-i);await field.targets.readInto(new Uint8Array(t.buffer,0,len*4),i*4);await field.distancesSquared.readInto(new Uint8Array(d.buffer,0,len*4),i*4);for(let j=0;j<len;j++)out[j]=t[j]>=0&&d[j]<=limit?1:0;await selected.write(out.subarray(0,len),i);}await selected.flush();owner.publish();ok=true;return{selected,dispose:owner.dispose};}catch(error){failed=true;primary=error;throw error;}finally{release();if(!ok)await cleanupDenseOwners(()=>owner.dispose(),{failed,primary});}}
const retainCharge=(budget,bytes)=>{budget.reserve(bytes);budget.active-=bytes;budget.retained+=bytes;let closed=false;return()=>{if(closed)return;closed=true;budget.retained-=bytes;};};
const retire=retireDenseOwners;
// A source getter only exists during the active adapter request. Cached banks,
// fields and selections never retain a request reader or its AbortSignal.
export class StrictDenseImageEngine{
 constructor(getSource,budget,profile={}){this.getSource=getSource;this.budget=budget;this.profile=profile;this.cached=null;this.selection=null;this.retirements=createDenseRetirementLedger(budget);this.busy=false;this.disposed=false;this.running=Promise.resolve();this.sourceRetirement=null;}
 async clear(){this.stop?.abort();await this.running;const source=this.sourceRetirement;await acknowledgeDenseRetirement(()=>source?.dispose());if(this.sourceRetirement===source)this.sourceRetirement=null;await this.retirements.drain();const selection=this.selection;await acknowledgeDenseRetirement(()=>selection?.releaseCache());if(this.selection===selection)this.selection=null;const raw=this.cached;await acknowledgeDenseRetirement(()=>raw?.releaseCache());if(this.cached===raw)this.cached=null;this.retirements.release();}
 async clearCheckpoint(){await this.clear();}
 async dispose(){this.disposed=true;await this.clear();}
 async analyze(input={},hooks={}){
  requireValue(!this.busy&&!this.disposed,'Strict Dense engine unavailable or busy.');const source=this.getSource();requireValue(source?.view?.domain?.fingerprint===source?.domain?.fingerprint,'Strict Dense active source required.');this.busy=true;let finish;this.running=new Promise(r=>{finish=r;});this.stop=new AbortController();const signal=hooks.signal?AbortSignal.any([hooks.signal,this.stop.signal]):this.stop.signal;
  const cooperate=createCooperator(signal);
  let coherenceRuntime,pendingRaw,pendingSelection,deliveryMetadata,effectiveSource,sourceBoundaryAttempted=false,delivered=false,failed=false,primary;const retire=owners=>this.retirements.retire(owners),onRetirementOwner=owner=>this.retirements.hold(owner);
  try{checkAbort(signal);if(this.sourceRetirement){const prior=this.sourceRetirement;await acknowledgeDenseRetirement(()=>prior.dispose());if(this.sourceRetirement===prior)this.sourceRetirement=null;checkAbort(signal);requireValue(!this.disposed,'Strict Dense disposed during source retirement');}await this.retirements.drain();checkAbort(signal);requireValue(!this.disposed,'Strict Dense disposed during prior owner retirement');const p=denseImageParams(input);effectiveSource=await strictDenseSource(source,p.excluded,{budget:this.budget,signal});const childSource=effectiveSource;this.sourceRetirement={dispose:onceDenseRetirement(()=>childSource.dispose())};const domain=effectiveSource.view.domain,width=domain.width,height=domain.height,key=JSON.stringify([effectiveSource.analysisFingerprint??domain.fingerprint,analysisKey(p),hooks.backend??null]),plan=densePassPlan(p.profile,{...p,width,height}),contexts=denseSearchContexts(p.regions,p.compare),policy=denseDistancePolicy(p,p.regions,p.compare),axes=p.compact&&!p.compare?denseCompactAxes(width,height,p.guides):null,options={budget:this.budget,signal,temporarySession:source.original?.session,getTemporarySession:source.original?.ensureTemporarySession,storage:'auto',maxWorkers:this.profile.maxWorkers??globalThis.navigator?.hardwareConcurrency??1,onProgress:hooks.onProgress,onRetirementOwner};this.retirements.prepare(32+plan.passes.length*(16+16*contexts.length));
   let raw=this.cached,hit=raw?.key===key;
   if(!hit){const fields=[],fragmentPlans=[],metadataOwners=[];let ready=false;const counted=this.retirements.counted(async()=>{await retire(fields);await retire(metadataOwners);});pendingRaw={key,fields,fragmentPlans,retain:()=>counted.retain(),release:()=>counted.release(),releaseCache:onceDenseRetirement(()=>counted.release())};
    try{await withStoredDensePmSequence(options,this.profile.enableDenseGpu===true&&hooks.backend!=='cpu'&&plan.passes.length*contexts.length>1,async runStoredField=>{
     for(const pass of plan.passes){let bank,pool,passFailed=false,passPrimary;const built=[];try{
      const request={...effectiveSource,pass,regions:[],texture:p.texture};
      const preparation={...options,streamDenseDescriptors:this.profile.enableDenseGpu===true&&hooks.backend!=='cpu',...(this.profile.descriptorWorkerFactory?{workerFactory:this.profile.descriptorWorkerFactory}:{})};
      bank=await compactStrictSift(request,preparation)??await prepareStrictDenseBanks(request,preparation);
      const fragmentPlan={pass,fragments:bank.fragments,metrics:bank.metrics};metadataOwners.push(retainCharge(this.budget,4096+sourceRegionTransportBytes(fragmentPlan)*4));fragmentPlans.push(structuredClone(fragmentPlan));
      if(typeof Worker==='function'||this.profile.fieldWorkerFactory)pool=new DensePagedFieldPool(this.budget,{...this.profile,onRetirementOwner,...(this.profile.fieldWorkerFactory?{workerFactory:this.profile.fieldWorkerFactory}:{})});
      for(const[index,context]of contexts.entries()){checkAbort(signal);let eligibility,field,contextFailed=false,contextPrimary;try{
        eligibility=await createPagedRegionsMask(width,height,{...options,method:pass.method,patch:pass.patch,targetPatch:pass.targetPatch,regions:context.regions,excluded:p.excluded});const n=bank.width*bank.height,scratch=this.budget.reserve(16384);try{const originalMask=new Uint8Array(8192),mask=new Uint8Array(8192);for(let offset=0;offset<n;offset+=8192){await cooperate();const len=Math.min(8192,n-offset);await bank.mask.readInto(originalMask.subarray(0,len),offset);await eligibility.mask.readInto(mask.subarray(0,len),offset);for(let i=0;i<len;i++)if(!originalMask[i])mask[i]=0;filterStrictDenseCandidateMask(effectiveSource,mask.subarray(0,len),offset,bank);await eligibility.mask.write(mask.subarray(0,len),offset);}}finally{scratch();}await eligibility.mask.flush();
        const coordinateAxes=denseCropAxes(axes,{x:0,y:0},bank.width,bank.height,bank.shift),settings={...options,iterations:p.iterations,radius:p.compare?policy.radius:policy.radii[index],minimum:p.minimum,compare:p.compare,gap:policy.gap,backend:hooks.backend??'auto',denseForm:this.profile.workingSet?.form,enableDenseGpu:this.profile.enableDenseGpu===true&&hooks.backend!=='cpu'},fieldInput={first:bank.first,second:bank.second,mask:eligibility.mask,width:bank.width,height:bank.height,dimensions:bank.dimensions,axes:coordinateAxes?.map(plane)};
        trackDenseField(settings,pass,pass.id*contexts.length+index,plan.passes.length*contexts.length,bank.first);
        field=await runStoredField(fieldInput,settings);if(!field)field=await(pool?.start(fieldInput,settings)??runPagedDenseField(fieldInput,settings));checkAbort(signal);const owner=field,maskOwner=eligibility;built.push({...owner,paged:true,shift:bank.shift,pass,context:{...context,origin:[0,0]},dispose:onceDenseRetirement(async()=>{await acknowledgeDenseRetirement(()=>owner.dispose());await acknowledgeDenseRetirement(()=>maskOwner.dispose());})});eligibility=null;field=null;
        hooks.onProgress?.({phase:'strict-dense-field',completed:built.length,total:contexts.length,pass,context});
       }catch(error){contextFailed=true;contextPrimary=error;throw error;}finally{await cleanupDenseOwners(()=>retire([field,eligibility]),{failed:contextFailed,primary:contextPrimary});}}
      fields.push(...built);built.length=0;
     }catch(error){passFailed=true;passPrimary=error;throw error;}finally{const passOwner={dispose:onceDenseRetirement(async()=>{await acknowledgeDenseRetirement(()=>pool?.drain());await retire(built);await retire([bank]);})};await cleanupDenseOwners(()=>retire([passOwner]),{failed:passFailed,primary:passPrimary});}}
     });
     checkAbort(signal);ready=true;
    }catch(error){const failedRaw=pendingRaw;await cleanupDenseOwners(()=>retire([()=>failedRaw?.release()]),{failed:true,primary:error});pendingRaw=null;throw error;}finally{if(!ready&&pendingRaw){await retire([()=>pendingRaw.release()]);pendingRaw=null;}}
    // Completed native fields are a reusable checkpoint even when coherence,
    // rendering or a later request fails. Partial passes never enter this cache.
    const old=this.cached;await acknowledgeDenseRetirement(()=>old?.releaseCache());
    this.cached=pendingRaw;raw=this.cached;pendingRaw=null;
   }
   const selectionKey=JSON.stringify([p,hooks.backend??null]);let selection=this.selection;
   if(selection?.key!==selectionKey||selection.raw!==raw){raw.retain();const owned=[],retireOwned=onceDenseRetirement(()=>retire(owned)),retireRaw=onceDenseRetirement(()=>raw.release()),counted=this.retirements.counted(async()=>{await retireOwned();await retireRaw();});pendingSelection={raw,key:selectionKey,fields:[],retain:()=>counted.retain(),release:()=>counted.release(),releaseCache:onceDenseRetirement(()=>counted.release())};const cap=Math.max(1,Math.floor(p.limit/contexts.length));
    for(const field of raw.fields){let selected,links,releaseRows,selectionFailed=false,selectionPrimary;try{selected=p.coherence?await runPagedDenseCoherence(field,{...options,runtime:coherenceRuntime??=(createPagedDenseCoherenceRuntime(this.budget)),threshold:p.threshold,errorThreshold:p.errorThreshold,radius:Math.min(6,p.patch),minimum:p.minimumComponent}):await thresholdField(field,p.threshold,options);links=await samplePagedDenseLinks({...field,selected:selected.selected},cap,{...options,threshold:p.threshold});const rowBytes=links.count*4;this.budget.reserve(rowBytes);this.budget.active-=rowBytes;this.budget.retained+=rowBytes;let retiredRows=false;releaseRows=()=>{if(retiredRows)return;retiredRows=true;this.budget.retained-=rowBytes;};const rows=new Int32Array(links.count);await links.rows.readInto(new Uint8Array(rows.buffer));pendingSelection.fields.push({...field,selected:selected.selected,errors:selected.errors,displayRows:rows,uniqueLinks:links.total,denseCount:links.denseCount});owned.push(selected,releaseRows);selected=null;releaseRows=null;}catch(error){selectionFailed=true;selectionPrimary=error;throw error;}finally{await cleanupDenseOwners(()=>retire([selected,links,releaseRows]),{failed:selectionFailed,primary:selectionPrimary});}}
    selection=pendingSelection;
   }
   checkAbort(signal);if(pendingRaw){const old=this.cached;await acknowledgeDenseRetirement(()=>old?.releaseCache());this.cached=pendingRaw;pendingRaw=null;}if(pendingSelection){const old=this.selection;await acknowledgeDenseRetirement(()=>old?.releaseCache());this.selection=pendingSelection;pendingSelection=null;}
   // Retire the request reader before borrowing a published output. A failed
   // source ACK must not orphan a result already retained for the caller.
   sourceBoundaryAttempted=true;const completedSource=this.sourceRetirement;
   await acknowledgeDenseRetirement(()=>completedSource?.dispose());if(this.sourceRetirement===completedSource)this.sourceRetirement=null;effectiveSource=null;checkAbort(signal);
   deliveryMetadata=retainCharge(this.budget,4096+sourceRegionTransportBytes(raw.fragmentPlans)*4);const strictContexts=structuredClone(raw.fragmentPlans),dropMetadata=deliveryMetadata;selection.retain();const dropSelection=onceDenseRetirement(()=>selection.release()),dropDelivery=onceDenseRetirement(dropMetadata);delivered=true;
   return{status:'raw-dense-evidence',fields:selection.fields,params:p,profile:plan,searchContexts:contexts,distancePolicy:policy,coordinates:'original-source-pixels',strictContexts,semantics:'Native descriptors/texture on exact admitted RGB contexts, common native source-coordinate matching, native coherence and candidate polygons. Strict supplementary detail remains required before biome claims.',metrics:{preflightExecutions:0,completedJobs:raw.fields.length,completedGpuJobs:hit?0:raw.fields.filter(field=>field.metrics?.execution?.backend?.startsWith('webgpu')).length,fieldExecutions:raw.fields.map(field=>({pass:field.pass.id,context:field.context,reusedField:hit,descriptors:'native-cpu-exact-contexts',coherence:'native-cpu',matching:field.metrics?.execution??{backend:'native-paged'}})),cache:{field:hit,refilter:hit},memory:this.budget.snapshot()},release:onceDenseRetirement(async()=>{await dropSelection();await dropDelivery();})};
  }catch(error){failed=true;primary=error;throw error;}finally{
   let cleanupFailed=false,cleanupPrimary;const attempt=async action=>{try{await action();}catch(error){if(!cleanupFailed){cleanupFailed=true;cleanupPrimary=error;}else attachGpuCleanup(cleanupPrimary,error);}};
   try{
    await attempt(()=>coherenceRuntime?.dispose());
    if(!delivered){const selection=pendingSelection,raw=pendingRaw;await attempt(()=>cleanupDenseOwners(()=>retire([()=>selection?.release(),()=>raw?.release(),deliveryMetadata]),{failed,primary}));}
    if(effectiveSource&&!sourceBoundaryAttempted){const owner=this.sourceRetirement;await attempt(async()=>{await acknowledgeDenseRetirement(()=>owner?.dispose());if(this.sourceRetirement===owner)this.sourceRetirement=null;effectiveSource=null;});}
   }finally{this.stop=null;this.busy=false;finish();}
   if(cleanupFailed){if(failed)attachGpuCleanup(primary,cleanupPrimary);else throw cleanupPrimary;}
  }
 }
}
