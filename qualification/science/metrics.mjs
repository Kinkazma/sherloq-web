/** Pure JS, one comparator per aligned output pair. No retained tensor data. */
function requireValue(ok, message) {
  if (!ok) throw new RangeError(message);
}
const ratio = (a,b) => b ? a / b : null;
const vector = a => Array.isArray(a) || (ArrayBuffer.isView(a) && Number.isSafeInteger(a.length));

function metrics([tn,fp,fn,tp]) {
  const count = tp+fp+tn+fn;
  return {tp,fp,tn,fn,count,
    recall:ratio(tp,tp+fn), fpr:ratio(fp,tn+fp), precision:ratio(tp,tp+fp),
    accuracy:ratio(tp+tn,count), f1:ratio(2*tp,2*tp+fp+fn), iou:ratio(tp,tp+fp+fn)};
}

// Keep undefined rates explicit, especially for all-negative controls.
export function classification({tn,fp,fn,tp}) {
  requireValue([tn,fp,fn,tp].every(n=>Number.isSafeInteger(n)&&n>=0) &&
    Number.isSafeInteger(tn+fp+fn+tp) && tn+fp+fn+tp>0, 'Invalid population');
  const m=metrics([tn,fp,fn,tp]);
  const den=Math.sqrt((tp+fp)*(tp+fn)*(tn+fp)*(tn+fn));
  return {...m, dice:m.f1, mcc:ratio(tp*tn-fp*fn,den)};
}

/**
 * Flat values in raster order. All blocks must have matching optional truth
 * masks (0/1 or 0/255). Thresholds are inclusive. No implied verdict based
 * on numeric agreement. Use one unit per stream, e.g. pixels OR photos.
 * Quantiles use nearest ranks in a sparse histogram, 1024 bins per octave.
 * Report each selected bin's observed bounds and midpoint. Zero is exact.
 */
export function createDiff({thresholds=[0.5,0.75], tolerance=1e-3, normalized=true, width}={}) {
  requireValue(Number.isFinite(tolerance) && tolerance>=0, 'Invalid tolerance');
  requireValue(width===undefined || Number.isSafeInteger(width) && width>0, 'Invalid width');
  requireValue(typeof normalized==='boolean' && Array.isArray(thresholds) &&
    new Set(thresholds).size===thresholds.length &&
    thresholds.every(t=>Number.isFinite(t)&&(!normalized||t>=0&&t<=1)), 'Invalid thresholds');
  const cuts=thresholds.map(value=>({value,agreement:[0,0,0,0],reference:[0,0,0,0],candidate:[0,0,0,0]}));
  const histogram=new Map();
  let count=0, sum=0, squares=0, maxAbs=-1, maxIndex=-1, overTolerance=0, annotated;
  function add(reference,candidate,truth) {
    const labelled=truth!=null;
    requireValue(vector(reference) && vector(candidate) && reference.length>0 &&
      Number.isSafeInteger(count+reference.length) &&
      reference.length===candidate.length && (!labelled || vector(truth) && truth.length===reference.length),
      'Empty or misaligned block');
    requireValue(annotated===undefined || annotated===labelled, 'Inconsistent truth masks');
    // Reject malformed blocks before changing any accumulated metric.
    for(let i=0;i<reference.length;i++) {
      const a=reference[i], b=candidate[i];
      if(!Number.isFinite(a) || !Number.isFinite(b) ||
          (normalized ? a<0 || a>1 || b<0 || b>1 : !Number.isFinite((a-b)**2))) {
        throw new RangeError('Invalid numeric value at '+(count+i));
      }
      if(labelled && truth[i]!==0 && truth[i]!==1 && truth[i]!==255)
        throw new RangeError('Invalid truth mask at '+(count+i));
    }
    annotated=labelled;
    for(let i=0;i<reference.length;i++) {
      const a=reference[i], b=candidate[i], err=Math.abs(a-b);
      if(err>maxAbs) {maxAbs=err; maxIndex=count+i;}
      sum+=err;
      squares+=err*err;
      if(err>tolerance) overTolerance++;
      const key=err===0 ? -Infinity : Math.floor(1024*Math.log2(err));
      const bin=histogram.get(key);
      if(bin) {
        bin.n++;
        if(err<bin.lo) bin.lo=err;
        if(err>bin.hi) bin.hi=err;
      } else histogram.set(key,{n:1,lo:err,hi:err});
      for(const cut of cuts) {
        const r=+(a>=cut.value), c=+(b>=cut.value);
        cut.agreement[2*r+c]++;
        if(labelled) {
          const mask=truth[i] ? 2 : 0;
          cut.reference[mask+r]++;
          cut.candidate[mask+c]++;
        }
      }
    }
    count+=reference.length;
    return api;
  }
  function summary() {
    requireValue(count>0 && Number.isFinite(squares),'No values or numeric overflow');
    const bins=[...histogram.values()].sort((a,b)=>a.lo-b.lo);
    function quantile(q) {
      let rank=Math.ceil(q*count);
      for(const {n,lo,hi} of bins) if((rank-=n)<=0) return [lo,hi];
    }
    const p95=quantile(.95), p99=quantile(.99);
    return {count, tolerance, normalized, maxAbs, maxIndex,
      maxXY:width ? [maxIndex%width,Math.floor(maxIndex/width)] : null,
      mae:sum/count, rmse:Math.sqrt(squares/count),
      p95Abs:(p95[0]+p95[1])/2, p99Abs:(p99[0]+p99[1])/2,
      p95Bounds:p95, p99Bounds:p99,
      overTolerance, overFraction:overTolerance/count, withinTolerance:overTolerance===0,
      thresholds:Object.fromEntries(cuts.map(cut=>{
        const agreement=metrics(cut.agreement);
        return [cut.value,{changed:agreement.fp+agreement.fn,agreement,
          reference:annotated ? metrics(cut.reference) : null,
          candidate:annotated ? metrics(cut.candidate) : null}];
      }))};
  }
  const api={add,summary};
  return api;
}

function percentile95(values) {
  return values.length ? values.sort((a,b)=>a-b)[Math.ceil(.95*values.length)-1] : null;
}

/**
 * Chronological events on one monotonic ms clock. Each request has a unique
 * id. Record a frame only on presentation, never at render completion.
 * Repaints of an id do not improve coverage. Mark the full-resolution frame
 * final:true. Requests at endMs belong to release, outside [startMs,endMs).
 */
export function summarizeGesture({startMs,endMs,requests,frames}) {
  requireValue(Number.isFinite(startMs) && Number.isFinite(endMs) && endMs>startMs &&
    Array.isArray(requests) && Array.isArray(frames), 'Invalid gesture');
  const index=new Map(), seen=new Set(), latency=[], intervals=[];
  let during=0, previous=startMs, lastPresented=null, latest=-1, staleDuring=0;
  let firstMs=null, lastRequestMs=null, finalMs=null, longestGapMs=0;
  for(const {id,atMs} of requests) {
    requireValue((typeof id==='string' || Number.isFinite(id)) && !index.has(id) &&
      Number.isFinite(atMs) && atMs>=previous && atMs<=endMs,'Invalid request');
    index.set(id,index.size);
    if(atMs<endMs) during++;
    previous=atMs;
  }
  previous=startMs;
  for(const {id,atMs,final} of frames) {
    const number=index.get(id);
    requireValue(number!==undefined && Number.isFinite(atMs) && atMs>=previous &&
      atMs>=requests[number].atMs, 'Unmatched or out-of-order frame');
    previous=atMs;
    firstMs??=atMs-startMs;
    if(number===requests.length-1) {
      lastRequestMs??=Math.max(0,atMs-endMs);
      if(final===true) finalMs??=Math.max(0,atMs-endMs);
    }
    if(seen.has(id)) continue;
    seen.add(id);
    if(atMs>=endMs) continue;
    while(latest+1<requests.length && requests[latest+1].atMs<=atMs) latest++;
    if(number<latest) staleDuring++;
    latency.push(atMs-requests[number].atMs);
    if(lastPresented!==null) intervals.push(atMs-lastPresented);
    longestGapMs=Math.max(longestGapMs,atMs-(lastPresented??startMs));
    lastPresented=atMs;
  }
  return {requested:requests.length, displayed:seen.size, notDisplayed:requests.length-seen.size,
    frameCount:frames.length, requestedDuring:during, displayedDuring:latency.length,
    coverage:ratio(latency.length,during), staleDuring,
    firstMs,lastRequestMs,finalMs,latencyP95Ms:percentile95(latency),
    intervalP95Ms:percentile95(intervals),longestGapMs:Math.max(longestGapMs,endMs-(lastPresented??startMs))};
}
