import "../../runtime-context.js?v=0.33.3";
import {TypedPages} from './m3-typed-pages.js';
import {normalizeResourceError} from './errors.js';

// An append is one publication: allocation failure cannot expose a prefix and
// duplicate it when the same already-computed native tile is consumed again.
// The LightGlue and ForgeryScope pool uses synchronous acknowledgement.
// Keep the original TypedPages capacity policy and its RangeError handling.
export class SiftPointPages extends TypedPages{
 transfers=0;
 transferredBytes=0;
 finish(){
  if(!this.assembled){
   const bytes=this.length*this.width*this.Type.BYTES_PER_ELEMENT,release=this.account(bytes);
   try{
    const output=new this.Type(this.length*this.width);
    for(const page of this.pages)output.set(page.data.subarray(0,page.used*this.width),page.start*this.width);
    this.account.backing?.(output,'sift-ranked-raw');
    this.assembled=output;
   }catch(error){
    release?.();
    throw normalizeResourceError(error,{allocationKind:'array-buffer',
     requestedBytes:error?.details?.requestedBytes??bytes});
   }
  }
  this.dispose();
  const output=this.assembled;this.assembled=null;
  return output;
 }
 dispose(){
  for(const page of this.pages){
   page.backing?.();page.backing=null;
   page.release?.();page.release=null;page.data=null;
  }
  this.pages=[];
 }
 append(array,credit){
  const length=this.length,count=this.pages.length,used=this.pages.at(-1)?.used;
  const account=this.account;
  let refusal;
  // Only super.append allocates new point pages. A final ranking is
  // a separate owner and never draws on a previous worker's credit.
  this.account=bytes=>{
   refusal=undefined;
   const share=credit?.(bytes);
   if(share){this.transfers++;this.transferredBytes+=bytes;return share;}
   try{return account(bytes);}catch(error){refusal=error;throw error;}
  };
  try{
   super.append(array);
   for(let i=count;i<this.pages.length;i++){
    const page=this.pages[i];
    page.backing=account.backing?.(page.data,'sift-point-page');
   }
  }catch(error){
   for(const page of this.pages.splice(count)){page.backing?.();page.release?.();page.data=null;}
   if(count)this.pages[count-1].used=used;
   this.length=length;
   // TypedPages can wrap the last policy refusal in a generic error.
   throw normalizeResourceError(refusal??error,{publicationBytes:array.byteLength});
  }finally{this.account=account;}
 }
}

let nextCheckpoint=0;
export function createSiftCheckpoint(){
 return {id:++nextCheckpoint,stores:new Map(),frees:[],units:new Set(),values:new Map(),pending:new Map(),metrics:null,
  async dispose(){for(const store of this.stores.values())await store.dispose();this.stores.clear();this.pages?.dispose();this.pages=null;for(const free of this.frees)free();this.frees=[];for(const value of this.pending.values())value.release?.();this.pending.clear();this.values.clear();this.units.clear();this.bases=[];this.raw=null;this.selected=null;this.descriptors=null;this.descriptorBacking=null;this.freeResult?.();this.freeResult=null;}
 };
}
export async function runSiftCheckpointStage(state,pool,label,jobs,make,accept){
 const units=jobs.map((job,index)=>({job,key:label+':'+index})).filter(unit=>!state.units.has(unit.key));
 const publish=async(result,unit)=>{if(!state.pending.has(unit.key))state.pending.set(unit.key,{result,release:result.retainOwnership?.()});await accept(result,unit.job);state.units.add(unit.key);const owned=state.pending.get(unit.key);state.pending.delete(unit.key);owned.release?.();};
 // A terminal publication refusal retains its already-computed native output.
 // An explicit resume consumes that owner before dispatching any new work.
 for(const unit of units){const owned=state.pending.get(unit.key);if(owned)await publish(owned.result,unit);}
 await pool.run(units.filter(unit=>!state.units.has(unit.key)),(unit,hooks)=>make(unit.job,hooks),publish);
}
