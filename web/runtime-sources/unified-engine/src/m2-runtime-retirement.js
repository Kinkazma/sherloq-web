import "../../runtime-context.js?v=0.33.3";
// Only an idle graph with a funded heap can cross a source boundary.
// Reusable graph feeds can contain a previous image's keys or context.
// Retire their workers instead of merely forgetting the local identity.
export function retireM2Inputs(pool){
 if(!pool)return;
 const b=pool.budget;
 if(!b||!Array.isArray(pool.slots)||pool.cpuOnly||pool.cpuGraphs?.size||
    b.recovering||b.total()>b.limit||['array-buffer','wasm','gpu'].some(k=>b.isBackingUnderPressure(k))){
  pool.clear();return;
 }
 for(const slot of [...pool.slots]){
  if(slot.busy||slot.retiring)continue;
  if(slot.reusableBytes||Object.keys(slot.reusableInputs??{}).length)pool.drop(slot);
 }
}
