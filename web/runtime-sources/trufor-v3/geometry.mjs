/** Admission check for the pinned four-stage R48 graph; this is scheduling arithmetic, not model qualification. */
export function attentionSchedule(height,width,attention) {
  if(!Number.isInteger(height)||!Number.isInteger(width)||height<29||width<29||!Number.isSafeInteger(12*height*width))throw RangeError('Invalid V3 native geometry');
  const budget=attention?.scoresPerTile, cap=attention?.maximumSoftmaxRows;
  if(!Number.isSafeInteger(budget)||budget<1||cap!==undefined&&(!Number.isSafeInteger(cap)||cap<8))throw Error('Missing V3 attention schedule identity');
  let h=Math.ceil(height/4),w=Math.ceil(width/4);
  return [1,2,5,8].map((heads,i)=>{
    if(i){h=Math.ceil(h/2);w=Math.ceil(w/2);}
    const sr=[8,4,2,1][i],q=h*w,k=Math.floor(h/sr)*Math.floor(w/sr);
    const queries=Math.min(q,Math.max(1,Math.floor(budget/(k*heads))),cap===undefined?Infinity:Math.floor(cap/heads));
    return {stage:i+1,queries:q,keys:k,heads,tileQueries:queries,maxSoftmaxRows:heads*queries};
  });
}
export function assertAttentionSchedule(height,width,model) {
  const stages=attentionSchedule(height,width,model.attention);
  if(model.guardProfile==='v1'&&stages.some(s=>s.maxSoftmaxRows>65535)) {
    throw Error('V3 v1 refuses this geometry: the selected unbounded attention schedule exceeds 65535 Softmax rows; choose an explicitly bounded graph or a validated Softmax guard. No fallback was performed.');
  }
  return stages;
}
