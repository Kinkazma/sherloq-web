import "../../runtime-context.js?v=0.33.3";
// Resource policies only. They never alter image resolution or analysis thresholds.
const MiB=1024**2,GiB=1024**3;
export const COMPUTE_PROFILES=Object.freeze({
 aggressive:Object.freeze({id:'aggressive',label:'Agressif',ramFraction:.65,heapFraction:.75,unknownBudgetBytes:GiB,minimumBenefit:.05}),
 maximum:Object.freeze({id:'maximum',label:'Maximum utile',ramFraction:.80,heapFraction:.85,unknownBudgetBytes:2*GiB,minimumBenefit:.05})
});
function baselineProfile(id='aggressive',hints={}){
 const policy=COMPUTE_PROFILES[id];if(!policy)throw new TypeError('Unknown compute profile.');
 const navigatorHints=globalThis.navigator;
 const deviceMemoryGiB=hints.deviceMemoryGiB??navigatorHints?.deviceMemory;
 const heapLimitBytes=hints.heapLimitBytes??globalThis.performance?.memory?.jsHeapSizeLimit;
 const hardwareConcurrency=hints.hardwareConcurrency??navigatorHints?.hardwareConcurrency??1;
 // The JS object heap of one isolate is not the aggregate capacity of shared
 // byte banks and independent worker/Wasm heaps. Do not clamp the whole engine
 // to that isolate's limit. Its hint only bounds the unknown-RAM fallback.
 const hasRamHint=Number.isFinite(deviceMemoryGiB)&&deviceMemoryGiB>0;
 const hasHeapHint=Number.isFinite(heapLimitBytes)&&heapLimitBytes>0;
 const systemMemoryFresh=Number.isFinite(hints.systemMemoryObservedAt)&&Date.now()-hints.systemMemoryObservedAt>=0&&Date.now()-hints.systemMemoryObservedAt<=5000;
 const hasSystemHint=systemMemoryFresh&&Number.isSafeInteger(hints.systemMemoryAvailableBytes)&&hints.systemMemoryAvailableBytes>=0&&Number.isSafeInteger(hints.systemMemoryCapacityBytes)&&hints.systemMemoryCapacityBytes>0&&hints.systemMemoryAvailableBytes<=hints.systemMemoryCapacityBytes;
 const available=hasSystemHint?hints.systemMemoryAvailableBytes*policy.ramFraction:hasRamHint?deviceMemoryGiB*GiB*policy.ramFraction:Math.min(policy.unknownBudgetBytes,hasHeapHint?heapLimitBytes*policy.heapFraction:Infinity);
 const memoryBudgetBytes=Math.max(32*MiB,Math.floor(available/MiB)*MiB);
 return {id:policy.id,label:policy.label,memoryBudgetBytes,maxWorkers:Number.isFinite(hardwareConcurrency)?Math.max(1,Math.floor(hardwareConcurrency)):1,minimumBenefit:policy.minimumBenefit,enableDenseGpu:true,
  hints:{deviceMemoryGiB:deviceMemoryGiB??null,heapLimitBytes:heapLimitBytes??null,hardwareConcurrency,...(hasSystemHint?{systemMemoryCapacityBytes:hints.systemMemoryCapacityBytes,systemMemoryAvailableBytes:hints.systemMemoryAvailableBytes,systemMemoryObservedAt:hints.systemMemoryObservedAt}:{})},
  memoryBudgetSource:hasSystemHint?'system-available-snapshot':hasRamHint?'approximate-device-memory':'unknown-memory-fallback',
  memoryPolicy:'Shared policy budget from a fresh optional host availability snapshot, otherwise approximate device RAM or unknown-RAM fallback; not an allocation guarantee; per-allocation limits remain independent; no eager allocation',
  gpuPolicy:'High-performance adapter for offline-qualified kernels within API limits; no startup benchmark; CPU retained'};
}

const natural=value=>Number.isSafeInteger(value)&&value>0;
const clamp=(value,lo,hi)=>Math.max(lo,Math.min(value,hi));

function touchOnly(){
  try{return !!globalThis.matchMedia?.('(pointer:coarse) and (hover:none)').matches;}
  catch{return false;}
}
// Le petit côté de l'écran CSS est indépendant d'une fenêtre étroite.
// Dans un worker sans écran, réutiliser l'indice de la page, si elle l'a fourni.
function formHint(hints={},screen=globalThis.screen){
  const form=hints.form??'auto';
  if(!['auto','phone','tablet','desktop'].includes(form))throw RangeError('Unknown device policy');
  if(form!=='auto')return form;
  const coarse=hints.compactHint??touchOnly();
  const points=hints.touchPoints??globalThis.navigator?.maxTouchPoints??0;
  if(!coarse||points<1)return 'unspecified';
  const edge=hints.screenEdge??Math.min(screen?.width,screen?.height);
  if(!natural(edge))return 'unspecified';
  return edge<600?'phone':'tablet';
}

// Le plafond utilisateur, lorsqu'il existe, est contraignant. Les autres
// renseignements guident les quantités de travail en vol.
export const PHONE_LIMIT_BYTES=4_000_000_000;
export const mobileForm=form=>form==='tablet'||form==='phone';

// A child may spend only an actual grant. Never invent capacity from a
// ceiling. An absent grant uses the current plan, including unknown RAM.
export function workerAllowance(profile,grant=profile.memoryBudgetBytes){
  if(!natural(grant))throw RangeError('Invalid worker allowance');
  return Math.min(grant,profile.workingSet?.requestedLimit??Infinity);
}

function adapt(base,hints={},ceiling=null){
  const supplied=[ceiling,hints.workerLimitBytes].filter(v=>v!=null);
  if(supplied.some(v=>!natural(v)))throw RangeError('Invalid worker allowance');

  const uncertain=base.memoryBudgetSource==='unknown-memory-fallback';
  const compactHint=typeof hints.compactHint==='boolean'?hints.compactHint:touchOnly();
  const form=formHint({...hints,compactHint});
  const requested=hints.form??'auto';
  const manual=requested!=='auto';
  // The actual device kind stays visible to the UI and diagnostics.
  // Phone and tablet share the same planning, learning and rollback rules.
  if(form==='phone')supplied.push(PHONE_LIMIT_BYTES);
  const bound=supplied.length?Math.min(...supplied):null;
  const narrow=(mobileForm(form)&&(manual||uncertain))||
    (form==='unspecified'&&uncertain&&compactHint);
  const bytes=Math.min(base.memoryBudgetBytes,bound??Infinity);
  if(!natural(bytes)||!natural(base.maxWorkers))throw RangeError('Invalid compute profile');
  const lanes=Math.min(base.maxWorkers,Math.max(1,Math.floor(bytes/((narrow?512:192)*MiB))));
  return {...base,memoryBudgetBytes:bytes,maxWorkers:lanes,
    hints:{...base.hints,compactHint,form:requested,
      ...(!manual&&['phone','tablet'].includes(form)?{screenEdge:hints.screenEdge??Math.min(globalThis.screen?.width,globalThis.screen?.height),
        touchPoints:hints.touchPoints??globalThis.navigator?.maxTouchPoints}:{}),
      ...(bound!=null?{workerLimitBytes:bound}:{})},
    workingSet:{form,manual,small:false,narrow,uncertain,requestedLimit:bound,processors:base.maxWorkers,
      gpuJobs:base.id==='maximum'&&!narrow&&bytes>=2048*MiB?2:1}};
}

export function resolveComputeProfile(id='aggressive',hints={},ceiling=null) {
  hints??={};
  const base=baselineProfile(id,hints);
  // A trackpad can change the primary pointer on iPadOS. Touch support
  // plus the platform and physical screen still distinguish the tablet.
  const nav=globalThis.navigator;
  const tabletTouch=(hints.touchPoints??nav?.maxTouchPoints??0)>1&&
    (nav?.platform==='iPad'||nav?.platform==='MacIntel');
  if(tabletTouch&&hints.compactHint==null)hints={...hints,compactHint:true};
  const form=formHint(hints);
  if(form!=='phone'&&form!=='tablet')return base;
  return adapt(base,hints,ceiling);
}

// A caller may still own a fixed-width Wasm team. Keep its known capacity
// valid while changing the preferred width for new work only.
export function planTabletWork(profile,live,execution,single){
  const set=profile.workingSet;
  if(!mobileForm(set?.form)||live.budget.limit===0||!execution||execution.closed||execution.running||live.budget.recovering||
     execution.handoffs||execution.pumping||execution.queue.length||
     execution.leases.size||execution.used.cpu||execution.used.gpu)return false;
  const state=set.memory;
  const bytes=live.budget.limit,known=state.confirmedHost||!set.uncertain;
  // An idle shrink can discard ordinary LRU values. Borrowed buffers are
  // outside this map. Let real demand decide whether to retire a model.
  if(live.budget.cacheBytes&&live.budget.total()>bytes){
    const b=live.budget;
    for(const key of b.cache.keys()){
      if(b.total()<=bytes)break;
      const before=b.cacheBytes;
      b.remove(key);
      state.trimmedBytes=(state.trimmedBytes??0)+Math.max(0,before-b.cacheBytes);
    }
  }
  if(state.plannedBytes===bytes&&state.known===known)return false;
  const next=adapt({...profile,maxWorkers:set.processors,memoryBudgetBytes:bytes,
    memoryBudgetSource:known?'system-available-live':'unknown-memory-fallback'},
    profile.hints,set.requestedLimit);
  const target={cpu:single?1:next.maxWorkers,gpu:next.workingSet.gpuJobs};
  profile.maxWorkers=next.maxWorkers;
  set.gpuJobs=target.gpu;
  set.narrow=next.workingSet.narrow;
  set.uncertain=next.workingSet.uncertain;
  execution.capacity.cpu=Math.max(target.cpu,execution.capacity.cpu);
  execution.capacity.gpu=Math.max(target.gpu,execution.capacity.gpu);
  execution.liveTarget=target;
  Object.assign(state,{plannedBytes:bytes,known,cpu:target.cpu,gpu:target.gpu});
  return true;
}
