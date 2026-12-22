// FP32 features. At fusion both branches and the new decoder input coexist.
// At projection the other branch and the old input still own their storage.
export function featurePeak(stages){
  let retained=0,previous=0,peak=0;
  for(const {queries,heads} of stages){
    const size=queries*heads*64*4;
    peak=Math.max(peak,retained+3*size,retained+2*previous+size,retained+previous+2*size);
    retained+=size;
    previous=size;
  }
  return peak;
}

// Retain the native hot path when the working set fits. An explicit pressure
// signal or a larger image can change policy on a later call in the same host.
export function needsWindow({budget,stages,scratch,pixels,graphBytes,largestFragment,reused=false}){
  const free=budget.limit-budget.total();
  const pending=reused?0:graphBytes;
  // Cold assembly also owns the Wasm heap and packed tensors. The pinned
  // provider peaked at 638,201,939 bytes with the resident R48 plan. Keep
  // assembly headroom distinct from the per-photo scheduling decision.
  const opening=reused?0:2*graphBytes+5*largestFragment;
  return budget.recovering||['gpu','wasm','array-buffer'].some(k=>budget.isBackingUnderPressure?.(k))||
    Math.max(opening,featurePeak(stages)+scratch+4*pixels+pending)>free;
}

// Keep short test images and late stages out of the one-row regime. For
// large images use the span of two K/V pairs; for small ones amortize the
// provider overhead within the workspace of its largest fragment.
export function stripBudget(free,scratch,largestFragment){
  return Math.max(scratch/2,Math.min(4*largestFragment,Math.floor(free/3)));
}

// Below 32 queries the native EP changes the reduction order. Redistribute
// an undersized tail across the last two strips whenever there is room.
export function stripRows(remaining,width,limit){
  const minimum=Math.ceil(32/width);
  if(remaining<=limit)return remaining;
  if(limit>=minimum&&remaining-limit<minimum&&remaining>=2*minimum)return remaining-minimum;
  return limit;
}

// On a replay only, checkpoint a complete prefix before revisiting the
// observed loss site. All values are recomputed from committed inputs.
// Never trust partial GPU contents or change a healthy strip's schedule.
export function replayRows(limit,width,top,loss){
  if(loss?.stripTop!==top||!Number.isSafeInteger(loss.queryStart))return limit;
  const prefix=Math.floor(loss.queryStart/width)-top;
  if(prefix<=0||prefix*width<32)return limit;
  return Math.min(limit,prefix);
}

// Use one buffer shape only when it divides a strip with the same number
// of calls and preserves the dense kernel. Never add padding or extra pairs.
export function tileSize(queries,limit){
  const calls=Math.ceil(queries/limit);
  const size=queries/calls;
  return size>=32&&Number.isInteger(size)?size:limit;
}

// Use the measured cost of useful, full-sized calls. Skip the first call
// (compilation), tiny images and undersized tails. No watchdog or waiting.
// The three-way split is applied to future strips only. A 64-query minimum
// lets queryCount leave a dense tail of at least 32 even on the last row.
export function attentionPacing(enabled){
  let parts=1,seen=0,slow=0;
  function limit(stage,count){
    const native=tileSize(count,stage.tileQueries);
    if(parts===1||native<=64||stage.queries<=stage.tileQueries)return native;
    return tileSize(count,Math.max(64,Math.ceil(native/parts)));
  }
  function observe(stage,n,ms){
    if(!enabled||parts>1||stage.queries<=stage.tileQueries||n<stage.tileQueries*0.75)return;
    if(seen++===0)return;
    // Two consecutive long calls avoid reacting to a single delayed reply.
    // 50 ms lies between full and shorter launches on the reference tablet.
    slow=ms>=50?slow+1:0;
    if(slow>=2)parts=3;
  }
  // An initially eager host switches to the windowed route on recovery.
  function lost(windowed=enabled){enabled=windowed;if(enabled)parts=3;}
  return {limit,observe,lost,get parts(){return parts;},get slow(){return slow>=2;}};
}

// Fragments in a group alternate for the entire strip loop. Never evict
// individual sessions inside that loop. Producers whose ORT outputs are
// still live in another fragment (channel, softmax, project) stay together.
export function group(name){
  const [op,...parts]=name.split('.');
  switch(op){
    case 'patch':case 'kv':return name;
    case 'pool':case 'attn':case 'mlp':return 'block.'+parts.join('.');
    case 'channel':case 'rectify':case 'context':return 'rectify.'+parts[0];
    case 'softmax':case 'fuse':return 'fuse.'+parts[0];
    case 'project':case 'readout':return 'decoder';
    case 'logconf':case 'maps':case 'score':return 'score';
    default:throw Error('Unknown V3 fragment '+name);
  }
}

// 'score' is a small, required graph. Keep it open until the host is retired
// so ORT never drops the shared GPUDevice between consecutive groups.
export async function retire(sessions,keep){
  let failure;
  for(const [name,session] of sessions){
    if(keep&&(name==='score'||group(name)===keep))continue;
    sessions.delete(name);
    try{await session.release();}catch(e){failure??=e;}
  }
  if(failure)throw failure;
}
