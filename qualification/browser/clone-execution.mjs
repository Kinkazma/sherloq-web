// Capture compact counters even when individual model layers also use CPU.
// Worker and session reuse cannot establish a hardware backend by themselves.
export function cloneExecution(run,image){
  if(!['ai.clones.segmentation','ai.clones.d2prl'].includes(run?.operation))return;
  const m=run.metrics??{},counts=m.execution?.onnxLifecycle;
  if(image?.reused===true||run.reused===true||m.cache?.result===true)return {resultReused:true};
  const row={};
  if(m.execution?.onnxScope==='cpu-tail')row.onnxScope='cpu-tail';
  for(const key of ['batchAdapterReused','batchPipelineReused','batchModelReused']){
    // Older versions reported model reuse from a surviving adapter alone.
    if(key==='batchModelReused'&&(counts==null||row.onnxScope))continue;
    if(typeof m[key]==='boolean')row[key]=m[key];
  }
  const record=(key,n)=>{if(Number.isSafeInteger(n)&&n>=0)row[key]=n;};
  record('inferences',m.inferences);
  record('rawGrids',m.cache?.rawGrids);
  record('projectionReleasedSessionBytes',m.execution?.projectionReleasedSessionBytes);
  if(counts)for(const key of ['sessionCreates','sessionReuses','priorSessionReuses','workerCreates','workerReuses'])
    record(key,counts[key]);
  return Object.keys(row).length?row:undefined;
}
