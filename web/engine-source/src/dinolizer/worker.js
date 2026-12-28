import {dinoSize,geometry} from './geometry.js';
// One profile per worker. No WebGPU prototype changes reach the application or another model.
import {Budget} from '../cache.js';
let model,identity,operation;
const hash=async b=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),v=>v.toString(16).padStart(2,'0')).join('');
async function analyze({method,blob,expectedSourceSha256,budget,canonical,canReadOriginal},signal,id) {
  if(!['dinolizer','dinolizer-mini'].includes(method)||operation&&operation!==method)throw Error('Profil DinoLizer incompatible.');
  if(!navigator.gpu)throw Error('DinoLizer nécessite WebGPU.');
  const mini=method==='dinolizer-mini';
  let sha,rgb,width,height,size,inputPath;
  if(canonical){
    ({width,height,sha256:sha,rgb}=canonical);
    if(!/^[a-f0-9]{64}$/.test(sha)||sha!==expectedSourceSha256||blob)
      throw Object.assign(Error('La source a changé.'),{code:'SOURCE_CHANGED'});
    size=dinoSize(width,height,budget);
    if(!(rgb instanceof Uint8Array)||rgb.byteLength!==3*size||rgb.buffer.byteLength!==rgb.byteLength)
      throw Object.assign(Error('Source RGB de DinoLizer invalide.'),{code:'INVALID_INPUT'});
    inputPath={kind:'original-rgb8',sourceFormat:canonical.format,reason:canonical.reason,
      bands:canonical.bands,peakBandBytes:canonical.peakBandBytes};
  }else{
    if(!(blob instanceof Blob))throw Error('Fichier source manquant.');
    sha=await hash(await blob.arrayBuffer());
    if(expectedSourceSha256&&sha!==expectedSourceSha256)
      throw Object.assign(Error('La source a changé.'),{code:'SOURCE_CHANGED'});
    if(signal.aborted)throw cancellation();
    let bitmap;
    try{bitmap=await createImageBitmap(blob,{colorSpaceConversion:'none'});}
    catch(error){
      if(signal.aborted)throw cancellation();
      if(!['InvalidStateError','EncodingError','NotSupportedError'].includes(error?.name))throw error;
      if(!canReadOriginal||!expectedSourceSha256)
        throw Object.assign(Error('DinoLizer ne peut pas décoder le fichier et ne dispose pas de l’original RGB.'),{code:'SOURCE_DECODE_UNAVAILABLE'});
      // A request for pixels is a normal continuation, not a failed inference.
      postMessage({id,needsCanonical:true,sourceSha256:sha,decodeError:error.name,residentBytes:model?.budget.total()??0,
        result:{metrics:{phase:'original-request',method,decodeError:error.name}}});
      return;
    }
    try{
      ({width,height}=bitmap);
      size=dinoSize(width,height,budget);
      const canvas=new OffscreenCanvas(width,height);
      const ctx=canvas.getContext('2d',{willReadFrequently:true});
      ctx.drawImage(bitmap,0,0);
      const rgba=ctx.getImageData(0,0,width,height).data;
      canvas.width=canvas.height=1;
      rgb=new Uint8Array(size*3);
      for(let i=0,j=0;i<rgba.length;i+=4){rgb[j++]=rgba[i];rgb[j++]=rgba[i+1];rgb[j++]=rgba[i+2];}
      inputPath={kind:'bitmap',colorSpaceConversion:'none'};
    }finally{bitmap.close();}
  }
  if(signal.aborted)throw cancellation();
  const reused=!!model;
  if(!model){
    operation=method;
    const variant=mini?'mini':'full';
    ({identity}=await import('./'+variant+'/profile.js'));
    const {DinoLizer}=await import('./'+variant+'/dinolizer-runtime.js');
    model=new DinoLizer({budget:new Budget(budget),modelURL:new URL('./'+variant+'/weights.json',import.meta.url),variant:'auto'});
  }
  if(signal.aborted)throw cancellation();
  model.budget.setLimit(budget);
  const r=await model.run({rgb,width,height,signal,onProgress:({done,total})=>
    postMessage({id,progress:{phase:'inference',completed:done,total,groupSize:model.graph.batch}})});
  let payload;
  try{
    if(r.operation!=='m2.'+method||r.provenance.layout!==identity.weights||
       r.provenance.precision!==identity.precision||r.provenance.stride!==identity.stride||r.provenance.checkpointSha256!==identity.checkpoint||
       r.metrics.backend!=='webgpu'||r.metrics.modelBytes!==identity.bytes||mini&&r.metrics.cache?.stripesDecoded!==36)
      throw Error('Exécution DinoLizer inattendue.');
    const {probability,mask,low,high,positive,metrics}=r;
    const work=geometry(width,height);
    const sampling={width:work.width,height:work.height,
      input:work.resized?'bicubic-rgb8':'native',output:work.resized?'nearest-center':'native'};
    const provenance={...identity,sampling,inputPath,operation:'m2.'+method,sourceSha256:sha,rgbSha256:await hash(rgb),
      probabilitySha256:await hash(probability),window:504,threshold:'class2 > 0.5'};
    payload={rgb,probability,mask,width,height,info:{method,metadata:{minimum:low,maximum:high,positive,pixelCount:size},
      metrics:{...metrics,backend:'webgpu',
        ...(metrics.tiles>0&&metrics.dispatches>0&&metrics.readbackBytes>0?{
          actualBackend:'webgpu',gpuExecution:{observed:true,actualGpuWork:true,dispatches:metrics.dispatches}
        }:{}),budgetBytes:budget,modelReused:reused&&metrics.loadMs===0},provenance}};
  }finally{r.release();}
  if(signal.aborted)throw cancellation();
  const residentBytes=model.budget.total();
  const {probability,mask,info}=payload;
  const accountedBytes=residentBytes+rgb.byteLength+probability.byteLength+mask.byteLength;
  if(accountedBytes>budget)throw Object.assign(Error('Mémoire insuffisante pour restituer DinoLizer.'),{code:'MEMORY_LIMIT'});
  Object.assign(info.metrics,{residentBytes,accountedBytes});
  const summary={phase:'inference-complete',method,inputPath,backend:info.metrics.backend,
    actualBackend:info.metrics.actualBackend,dispatches:info.metrics.dispatches,readbackBytes:info.metrics.readbackBytes,
    tiles:info.metrics.tiles,computeMs:info.metrics.computeMs,accountedBytes,residentBytes,
    sourceSha256:sha,probabilitySha256:info.provenance.probabilitySha256};
  postMessage({...payload,residentBytes,id,result:{metrics:summary}},[rgb.buffer,probability.buffer,mask.buffer]);
}

const cancellation=()=>Object.assign(Error('DinoLizer annulé.'),{code:'CANCELLED'});
let current,closed=false;
async function close(id){
  closed=true;
  const retiredBytes=model?.budget.total()??0;
  await model?.dispose();
  const residentBytes=model?.budget.total()??0;
  if(residentBytes)throw Object.assign(Error('Crédits DinoLizer en attente.'),{code:'RETIREMENT_PENDING'});
  postMessage({id,acknowledged:true,residentBytes,retiredBytes,device:model?.lastDeviceRetirement??'none',
    reason:model?.lastRetirementReason,
    result:{metrics:{phase:'disposed',method:operation,retiredBytes,residentBytes}}});
}
self.onmessage=async({data})=>{
  const {id,action}=data;
  if(action==='cancel'){
    if(current?.id===id)current.control.abort();
    return;
  }
  const fail=e=>postMessage({id,error:e?.message||'Erreur DinoLizer.',code:e?.code,residentBytes:model?.budget.total()??0});
  if(current||(closed&&action!=='dispose'))
    return fail(Object.assign(Error('DinoLizer indisponible.'),{code:closed?'DISPOSED':'BUSY'}));
  const control=new AbortController();
  current={control,id};
  try{
    if(action==='dispose')await close(id);
    else await analyze(data,control.signal,id);
  }catch(e){fail(e);}
  finally{current=undefined;}
};
