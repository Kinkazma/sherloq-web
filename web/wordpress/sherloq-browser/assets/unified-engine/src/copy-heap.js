import "../../runtime-context.js?v=0.33.3";
// The ceiling is charged before WebAssembly instantiation. It is not a
// measurement of committed RAM. Keep the existing drawing and fitting ABI.
const MiB=1024**2,page=65536,usual=256*MiB,overhead=8*MiB;
const align=n=>Math.ceil(n/page)*page;
const room=budget=>typeof budget?.total==='function'&&Number.isFinite(budget.limit)
  ?budget.limit-budget.total():Infinity;

// Pixels coexist with a native ROI. Point coordinates are widened to f64.
// The additional 32 MiB also cover page growth and contour scratch space.
// Never trim an input, a group or the estimated heap to the remaining quota.
export function copyRenderHeap(rgbBytes,result,budget,otherBytes=0){
  const required=align(2*rgbBytes+8*result.points.length+5*result.pairs.byteLength+
                       result.colors.byteLength+32*MiB);
  const preferred=Math.max(usual,required);
  return room(budget)<preferred+overhead+otherBytes?required:preferred;
}

// Geometry fits use one group at a time. Account the simultaneous JS
// reservations of verifyCopyGeometry and rejectSelfCopies separately.
export function fitHeapBound(pairCount){
  return Math.min(usual,align(16*MiB+pairCount*256+72));
}
export function copyFitHeap(budget,pairCount){
  const peers=pairCount*(256+128)+8192;
  return room(budget)<usual+overhead+peers?fitHeapBound(pairCount):usual;
}
