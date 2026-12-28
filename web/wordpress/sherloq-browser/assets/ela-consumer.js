import {sourceRegionDomainShape} from './unified-engine/src/source-region-capabilities.js';

// Use only the domain the engine returned with the scientific owner. A
// rectangle must have its own retained comparison surface. Context sets,
// partial masks and any unverified alias keep the full allowance.
function knownDomain(owner,source,comparisonIds,pixels){
 const domain=owner.sourceRegionDomain;
 if(!domain)return true;
 const {snapshot,origin,rect,width,height}=domain;
 if(domain.schema!=='sherloq.source-region-domain/1'||!snapshot||!rect||!source?.surface?.id||
    snapshot.sourceSha256!==source.sha256||snapshot.width!==source.width||snapshot.height!==source.height||
    ![width,height,rect.x0,rect.y0].every(Number.isSafeInteger)||width<1||height<1||
    rect.x0<0||rect.y0<0||origin?.[0]!==rect.x0||origin?.[1]!==rect.y0||
    rect.x0+width!==rect.x1||rect.y0+height!==rect.y1||rect.x1>source.width||rect.y1>source.height)return false;
 const shape=sourceRegionDomainShape(domain);
 const alias=owner.sourceRegionSourceSurface;
 if(shape==='identity'){
  if(alias&&alias.id!==source.surface.id)return false;
 }else if(shape!=='rectangle'||!alias?.id||alias.id===source.surface.id||!comparisonIds?.includes(alias.id))return false;
 const grid=owner.surface??owner.data??pixels;
 return (!alias||alias.width===width&&alias.height===height)&&
  grid?.width===width&&grid.height===height&&
  (!owner.data||owner.data.width===width&&owner.data.height===height)&&
  (!pixels||pixels.height===height&&(pixels.width===width||owner.data&&pixels.width===2*width));
}

// The engine ledger owns native surfaces, caches and heaps. The consumer
// allowance is separate. Only its unused part can sleep. Keep the entire
// UI reserve (including display tiles, forks and the Original) untouched.
export const energyArrays=Object.freeze(['energy_planes','energy_low_score','energy_high_score','energy_scope','energy_labels']);
export function retainedElaConsumer({classic,energy,pixels,radical,extras,source,comparisonIds,backing}){
 const owner=energy??classic;
 if(!owner||classic&&energy||owner.synthesis||pixels?.preview||!knownDomain(owner,source,comparisonIds,pixels))return;
 if(!pixels&&!classic?.surface)return;
 const stores=new Set();
 function retain(view){
  if(!ArrayBuffer.isView(view)||!(view.buffer instanceof ArrayBuffer)||
     !view.byteLength||view.buffer.resizable)return false;
  stores.add(view.buffer);
  return true;
 }
 if(pixels&&!backing?.rgb(pixels)&&(!retain(pixels.data)||pixels.data.byteLength!==pixels.width*pixels.height*3))return;
 if(radical&&(!retain(radical.support)||radical.lut&&!retain(radical.lut)))return;
 if(energy){
  const {data}=energy;
  if(energy.operation!=='ela.energy'||!data||data.contextLayout)return;
  if(energy.layout==='surface'){
   if(!energy.surface||!energy.planeSurfaces)return;
  }else{
   // The resident analysis outlives the RGB rendering. Its scientific
   // planes do not travel to the UI, which gets only the presentation.
   if(energy.layout!==undefined)return;
   if(!backing?.energyCold(energy))for(const name of energyArrays)
    if(!retain(data[name]))return;
  }
 }
 // Fail closed on new binary fields or non-record owners. Stop inspecting
 // unusually large metadata instead of walking it on a tab transition.
 const seen=new Set(),pending=[owner,pixels,extras];
 let fields=0;
 while(pending.length){
  const item=pending.pop();
  if(!item||typeof item!=='object'||seen.has(item))continue;
  if(ArrayBuffer.isView(item)){
   if(!stores.has(item.buffer))return;
   continue;
  }
  const type=Object.getPrototypeOf(item);
  if(type!==Object.prototype&&type!==null&&type!==Array.prototype)return;
  seen.add(item);
  for(const key in item){
   if(++fields>16384)return;
   if(Object.hasOwn(item,key)&&typeof item[key]==='object')pending.push(item[key]);
  }
 }
 let total=0;
 for(const store of stores)total+=store.byteLength;
 if(Number.isSafeInteger(total))return total;
}

export function phoneConsumerPlan(engine,credit,uiBytes,capacityBytes,retainedBytes){
 if(![credit,uiBytes,capacityBytes,retainedBytes].every(n=>Number.isSafeInteger(n)&&n>=0)||
    capacityBytes>uiBytes||retainedBytes>=capacityBytes)return;
 const {ownedBytes}=engine.updateResourceHints({pageLedger:'snapshot'})??{};
 if(!Number.isSafeInteger(ownedBytes)||ownedBytes<0||ownedBytes+uiBytes>credit)return;
 const minimumBytes=uiBytes+Math.max(32*1024**2,ownedBytes);
 if(!Number.isSafeInteger(minimumBytes)||minimumBytes>credit)return;
 const ack=engine.updateResourceHints({pageLedger:'grant',bytes:ownedBytes});
 if(![ack?.ownedBytes,ack?.budgetBytes].every(n=>Number.isSafeInteger(n)&&n>=0&&n<=ownedBytes))return;
 const releasedBytes=capacityBytes-retainedBytes;
 return {held:ownedBytes+uiBytes-releasedBytes,receipt:{minimumBytes,capacityBytes,retainedBytes,releasedBytes}};
}
