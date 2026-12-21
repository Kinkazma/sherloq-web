import "../../runtime-context.js?v=0.33.3";
import {requireValue,normalizeResourceError} from './errors.js';
import {attachClassicSiftCleanup,classicSiftRetirement,classicSiftRetireAll} from './classic-sift-retirement.js';
let sequence=0;
// Same append/publication order as SiftPointPages, with acknowledged owners.
// Synchronous publication preserves the arrival order of the workers.
// A page owns either a share of the completed tile or a new reservation.
export class ClassicSiftPointPages {
 constructor(Type,width,account,{pageRows=16384}={}){
  Object.assign(this,{Type,width,account,pageRows});
  this.pages=[];this.orphans=[];this.length=0;
  this.transfers=0;this.transferredBytes=0;
 }
 nextPage(credit){
  let capacity=this.pageRows,release;
  for(;;){
   const bytes=capacity*this.width*this.Type.BYTES_PER_ELEMENT+128;
   const share=credit?.(bytes);
   if(share){release=share;this.transfers++;this.transferredBytes+=bytes;break;}
   try{release=this.account(bytes);break;}
   catch(error){
    if(error?.code!=='MEMORY_LIMIT'||capacity===1)throw error;
    capacity=Math.max(1,Math.floor(capacity/2));
   }
  }
  const page={data:null,capacity,used:0,start:this.length,release,backing:null};
  this.orphans.push(page);
  try{
   page.data=new this.Type(capacity*this.width);
   page.backing=this.account.backing?.(page.data,'sift-point-page');
  }catch(error){
   throw normalizeResourceError(error,{allocationKind:'array-buffer',
    requestedBytes:error?.details?.requestedBytes??capacity*this.width*this.Type.BYTES_PER_ELEMENT});
  }
  this.orphans.pop();this.pages.push(page);
  return page;
 }
 push(...row){
  requireValue(row.length===this.width,'Invalid SIFT point width');
  let page=this.pages.at(-1);
  if(!page||page.used===page.capacity)page=this.nextPage();
  page.data.set(row,page.used*this.width);
  page.used++;this.length++;
 }
 append(array,credit){
  requireValue(array instanceof this.Type&&array.length%this.width===0,'Invalid SIFT point page');
  const length=this.length,count=this.pages.length,used=this.pages.at(-1)?.used;
  try{
   for(let offset=0;offset<array.length;){
    let page=this.pages.at(-1);
    if(!page||page.used===page.capacity)page=this.nextPage(credit);
    const n=Math.min((array.length-offset)/this.width,page.capacity-page.used);
    const end=offset+n*this.width;
    page.data.set(array.subarray(offset,end),page.used*this.width);
    page.used+=n;this.length+=n;offset=end;
   }
  }catch(error){
   this.orphans.push(...this.pages.splice(count));
   if(count)this.pages[count-1].used=used;
   this.length=length;
   throw normalizeResourceError(error,{publicationBytes:array.byteLength});
  }
 }
 async finish(){
  if(!this.assembled){
   const bytes=this.length*this.width*this.Type.BYTES_PER_ELEMENT;
   const release=this.account(bytes);
   try{
    const output=new this.Type(this.length*this.width);
    for(const page of this.pages)output.set(page.data.subarray(0,page.used*this.width),page.start*this.width);
    this.account.backing?.(output,'sift-ranked-raw');
    this.assembled=output;
   }catch(error){
    try{await release?.();}catch(cleanup){attachClassicSiftCleanup(error,cleanup);}
    throw normalizeResourceError(error,{allocationKind:'array-buffer',
     requestedBytes:error?.details?.requestedBytes??bytes});
   }
  }
  // A partial retirement must never force a second copy from missing pages.
  await this.dispose();
  const output=this.assembled;this.assembled=null;
  return output;
 }
 async retire(pages){
  await classicSiftRetireAll(pages.map(page=>async()=>{
   await page.backing?.();page.backing=null;
   await page.release?.();page.release=null;page.data=null;
   const list=this.pages.includes(page)?this.pages:this.orphans;
   const i=list.indexOf(page);if(i>=0)list.splice(i,1);
  }));
 }
 // On a refused append, drain only rolled-back pages before retrying.
 // Do not yield on success, in particular during ordered continuations.
 async rollback(error){
  try{await this.retire(this.orphans.slice());}
  catch(cleanup){attachClassicSiftCleanup(error,cleanup);}
  throw error;
 }
 async dispose(){await this.retire([...this.orphans,...this.pages]);}
}

export function createClassicSiftCheckpoint(){
 const state={id:++sequence,stores:new Map(),frees:[],backings:[],units:new Set(),values:new Map(),pending:new Map(),metrics:null};
 let closing;state.dispose=()=>{state.retiring=true;if(closing)return closing;const task=(async()=>{await classicSiftRetireAll([...state.stores].map(([key,store])=>async()=>{await store.dispose();state.stores.delete(key);}));await state.pages?.dispose();state.pages=null;await classicSiftRetireAll(state.backings.map(free=>async()=>{await free();const i=state.backings.indexOf(free);if(i>=0)state.backings.splice(i,1);}));await classicSiftRetireAll(state.frees.map(free=>async()=>{await free();const i=state.frees.indexOf(free);if(i>=0)state.frees.splice(i,1);}));await classicSiftRetireAll([...state.pending].map(([key,owned])=>async()=>{await owned.release?.();state.pending.delete(key);}));await state.freeResult?.();state.freeResult=null;state.values.clear();state.units.clear();state.bases=[];state.raw=null;state.selected=null;state.descriptors=null;state.descriptorBacking=null;})();closing=task;void task.finally(()=>{if(closing===task)closing=null;}).catch(()=>{});return task;};return state;
}
export async function runClassicSiftCheckpointStage(state,pool,label,jobs,make,accept){
 const units=jobs.map((job,index)=>({job,key:label+':'+index})).filter(unit=>!state.units.has(unit.key));
 const publish=async(result,unit)=>{let owned=state.pending.get(unit.key);if(!owned){owned={result,release:result.retainOwnership?.(),accepted:false};state.pending.set(unit.key,owned);}if(!owned.accepted){await accept(result,unit.job);owned.accepted=true;}await owned.release?.();state.units.add(unit.key);state.pending.delete(unit.key);};
 for(const unit of units){const owned=state.pending.get(unit.key);if(owned)await publish(owned.result,unit);}
 await pool.run(units.filter(unit=>!state.units.has(unit.key)),(unit,hooks)=>make(unit.job,hooks),publish);
}
// The original continuation publication order is kept; only its releases await.
export async function acceptClassicSiftContinuationBatch(round,groupIndex,group,result,pages,frees){
 let record=round.groups.get(groupIndex);if(!record){requireValue(result.statuses.length===group.indices.length&&result.states.length===group.indices.length*4&&result.offsets.length===group.indices.length+1,'Invalid SIFT continuation shape');record={result,remaining:group.indices.length,release:result.retainOwnership?.()};round.groups.set(groupIndex,record);const retire=classicSiftRetirement([()=>record.release?.()],()=>{record.result=null;record.release=null;});record.retire=retire;frees.push(retire);for(let local=0;local<group.indices.length;local++)round.slots[group.indices[local]]={record,local};}
 if(record.remaining===0)await record.retire();
 while(round.published<round.count){const slot=round.slots[round.published];if(!slot)break;const{record,local}=slot,value=record.result,status=value.statuses[local];if(status===1)round.again.push({state:Array.from(value.states.subarray(local*4,local*4+4))});else try{const credit=value===result?value.pointCredit:bytes=>value.pointCredit?.(bytes)??result.pointCredit?.(bytes);pages.append(value.points.subarray(value.offsets[local],value.offsets[local+1]),credit);}catch(error){return pages.rollback(error);}round.slots[round.published++]=null;if(--record.remaining===0)await record.retire();}
}
