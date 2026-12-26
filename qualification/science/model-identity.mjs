// The two standalone TruFor clients attest their own graph, independently of
// the generic usefulWork receipt. Report the executed code separately.
const specs=new Map([
  ['m2.trufor-mini2p',['truforMini2P','trufor-mini2p']],
  ['m2.trufor-v3',['truforV3','trufor-v3-r48']]
]);
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);

// The worker verifies its layout and checkpoint before returning a map.
// Preserve the observed counters without inventing a submission count.
export function dinolizerRecord(operation,run,inputSha256){
  const p=run?.provenance,m=run?.metrics,g=m?.gpuExecution;
  const mini=operation==='m2.dinolizer-mini';
  const size=mini?100758784:355550464;
  if((!mini&&operation!=='m2.dinolizer')||run?.operation!==operation||run.status!=='done'||
     run.partial||run.error||run.exportError||p?.operation!==operation||
     !digest(inputSha256)||p.sourceSha256!==inputSha256||!digest(p.probabilitySha256)||
     !digest(p.weights)||!digest(p.checkpoint)||p.stride!==(mini?256:128)||
     p.precision!==(mini?'FP8 E4M3 / FP16 / FP32':'FP32')||p.bytes!==size||
     m?.modelBytes!==size||m.actualBackend!=='webgpu'||g?.observed!==true||g.actualGpuWork!==true||
     !Number.isSafeInteger(g.dispatches)||g.dispatches<1||m.dispatches!==g.dispatches||
     !Number.isSafeInteger(m.readbackBytes)||m.readbackBytes<1)return;
  const {checkpoint,stride,precision,probabilitySha256}=p;
  return {weights:p.weights,record:{checkpoint,stride,precision,probabilitySha256,
          dispatches:g.dispatches,readbackBytes:m.readbackBytes}};
}

export async function standaloneIdentity(operation,run,hashJSON){
  const pair=specs.get(operation);
  if(!pair||run.operation!==operation||run.status!=='done'||run.partial)return;
  const [key,id]=pair,p=run.provenance,v=p?.[key],receipt=run.metrics?.execution;
  if(v?.id!==id||v.operation!=null&&v.operation!==operation||!Number.isSafeInteger(receipt?.sessionRuns)||
     receipt.sessionRuns<1||v.codeIdentity?.schema!=='sherloq.useful-work-code/1')return;
  const graph=v.graphSha256,weights=p.noiseprintAssetSha256,program=p.noiseprintProgramSha256;
  const code=v.codeIdentity.sha256;
  if(![graph,weights,program,code].every(digest)||
     receipt.graphVerifiedSha256!=null&&receipt.graphVerifiedSha256!==graph)return;
  const identity={schema:'sherloq.standalone-model/1',id,graph,weights,program,code};
  return {identity,hash:await hashJSON([id,graph,weights,program])};
}

// Composite reports flat model and statistics digests. Its NPZ records the
// actual quality even when the requested quality was automatic. The receiver
// checks the observed tuple against the pinned model inventory.
export async function compositeIdentity(run,quality,hashJSON){
  if(run?.operation!=='composite'||run.status!=='done'||run.partial||run.error||run.exportError||
      !Number.isInteger(quality)||quality<51||quality>101)return;
  const p=run.provenance,weights=p?.modelSha256,checkpoint=p?.checkpointSha256;
  const statistics=p?.statisticsSourceSha256,policy=p?.statisticsPolicy;
  if(![weights,checkpoint,statistics].every(digest)||typeof policy!=='string'||
     !/^[a-z0-9-]{1,64}$/.test(policy))return;
  const identity={schema:'sherloq.composite-model/1',quality,weights,checkpoint,statistics,policy};
  return {identity,hash:await hashJSON(['noiseprint',quality,weights,checkpoint,statistics,policy])};
}

// Keep the hashes already used by the Comprint statistics cache. Never retain
// a tensor, a list of arbitrary length, or a cache hit as a fresh inference.
export function comprintFingerprint(run,{width,height,inputSha256}){
  if(run?.operation!=='jpeg.comprint'||run.status!=='done'||run.partial||run.error||run.exportError)return;
  const m=run.metrics,direct=m?.comprintFingerprint,cached=m?.cachedComputation?.comprintFingerprint;
  if(direct===undefined&&cached===undefined)return; // historical product
  const schema='sherloq.comprint-fingerprint/1';
  if(direct!==undefined&&cached!==undefined)return {schema,omitted:'ambiguous-source'};
  const source=cached!==undefined||m.cache?.coreAnalysis===true||
    m.cache?.neural===true&&m.execution?.length===0
    ?'cachedComputation':'execution';
  const invalid={schema,source,omitted:'invalid-metadata'};
  const v=cached??direct;
  if(v?.schema!==schema||!['plane','contexts'].includes(v.scope)||!['f32le','f32be'].includes(v.dtype))
    return invalid;
  const p=run.provenance;
  if(!digest(inputSha256)||p?.originalSha256!==inputSha256||p.operation!==run.operation)
    return {schema,source,omitted:'unbound'};
  const pos=x=>Number.isSafeInteger(x)&&x>0;
  if(!pos(v.width)||!pos(v.height)||v.width>width||v.height>height||
     v.scope==='plane'&&(v.width!==width||v.height!==height))return invalid;
  const header={schema,source,scope:v.scope,dtype:v.dtype,width:v.width,height:v.height};
  if(v.omitted!==undefined){
    if(v.omitted!=='part-limit'||v.scope!=='contexts'||!pos(v.count)||v.count<=16||v.parts!==undefined)
      return invalid;
    return {...header,omitted:'part-limit',count:v.count};
  }
  if(!Array.isArray(v.parts)||!v.parts.length||v.parts.length>16||v.scope==='plane'&&v.parts.length!==1)
    return invalid;
  const parts=[];
  for(const item of v.parts){
    if(item?.index!==parts.length)return invalid;
    const {index,x,y,width:w,height:h,sha256}=item;
    if(!Number.isSafeInteger(x)||!Number.isSafeInteger(y)||x<0||y<0||!pos(w)||!pos(h)||
       w>v.width-x||h>v.height-y||!digest(sha256)||v.scope==='plane'&&(w!==v.width||h!==v.height))
      return invalid;
    parts.push({index,x,y,width:w,height:h,sha256});
  }
  return {...header,parts};
}
