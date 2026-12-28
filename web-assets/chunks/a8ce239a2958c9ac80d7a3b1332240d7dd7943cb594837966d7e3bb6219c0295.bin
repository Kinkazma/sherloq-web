import "../../runtime-context.js?v=0.33.3";
import {linkResultStores} from './result-residency.js';
import {retireM2Inputs} from './m2-runtime-retirement.js';
import {resolveNativeGpuBackend} from './gpu-native-boundary.js';
import {truforNeuron333Field,TRUFOR_NEURON333} from './trufor-neuron333.js';
import {NeuralGraphPool} from './neural-graph-pool.js';import {createTemporarySession} from './temporary-storage.js';import {createNeuralTensor} from './neural-tensor-store.js';
import {noiseprintPlusSurface} from './noiseprint-plus-surface.js';import {truforRgbSource,truforNoiseSource} from './trufor-source-tensors.js';
import {truforSegmentedBackbone} from './trufor-segmented-backbone.js';import {truforSegmentedDecode} from './trufor-segmented-decoder.js';
import {EngineError,requireValue,checkAbort} from './errors.js';
const readonly=t=>linkResultStores(Object.freeze({channels:t.channels,width:t.width,height:t.height,length:t.length,byteLength:t.byteLength,get storage(){return t.storage;},readInto:t.readInto.bind(t),readBytes:t.readBytes.bind(t)}),t);
export function createTruforSegmentedAnalyzer({manifest,runtimes,nppPool,budget,profile}){
 const pool=new NeuralGraphPool(budget,profile,{assets:manifest.assets,runtimes});let active,disposed=false,cached;
 async function unpin(item){if(--item.refs===0){try{await item.decoded.release();}finally{try{await item.noise.dispose();}finally{await item.session?.dispose();}}}}
 async function releaseResultCache(reuse=false){const old=cached;cached=null;if(old)await unpin(old);if(reuse)retireM2Inputs(pool);}
 function retireResultsForReuse(){return releaseResultCache(true);}
 async function clearCache(){const old=cached;cached=null;if(old)await unpin(old);pool.clear();}
 function acquire(item,hit,image){item.refs++;let released=false;return {data:{...item.data,metadata:structuredClone(item.data.metadata)},provenance:{...structuredClone(item.provenance),sourceSurfaceIdentity:image.surface.descriptor.id+'/'+image.surface.descriptor.revision},metrics:{cache:{result:hit},execution:structuredClone(item.execution),memory:budget.snapshot(),preflightExecutions:0},release:async()=>{if(!released){released=true;await unpin(item);}}};}
 return {
  async analyze(image,params={},options={}){
   if(disposed)throw new EngineError('DISPOSED','Segmented TruFor disposed.');if(active)throw new EngineError('BUSY','Segmented TruFor already running.');
   requireValue(Object.keys(params).length===0&&image.surface?.descriptor.format==='rgb8'&&nppPool,'Full-resolution RGB surface and native Noiseprint++ are required.');
   const {width,height,id,revision}=image.surface.descriptor;requireValue(width>=29&&height>=29,'TruFor source is too small.');
   const controller=new AbortController(),abort=()=>controller.abort();active=controller;options.signal?.addEventListener('abort',abort,{once:true});if(options.signal?.aborted)abort();const signal=controller.signal;
   const immutable=options.immutableSource===true&&image.segmented&&/^[a-f0-9]{64}$/.test(image.sha256)&&!image.provenance?.sourceRegionDomain,identity=immutable?['original-blob',image.sha256,width,height,image.surface.descriptor.format]:[image.sha256??null,id,revision,width,height],key=JSON.stringify([...identity,options.backend??'auto',manifest.checkpointSha256,manifest.assets[manifest.decoderWindow?.graph??manifest.heads?.[0]?.fuse]?.sha256]);let session,sessionPending,noise,encoded,decoded,committed=false;
   const getTemporarySession=async({signal:caller=signal}={})=>{
    if(session)return session;
    if(!sessionPending)sessionPending=createTemporarySession({budget,signal:caller}).then(value=>session=value,error=>{sessionPending=null;throw error;});
    return sessionPending;
   };
   try{
    checkAbort(signal);if(cached?.key===key)return acquire(cached,true,image);await retireResultsForReuse();
    const hints={manifest,pool,budget,getTemporarySession,signal,onProgress:options.onProgress,backend:await resolveNativeGpuBackend(options.backend??'auto',signal),storage:manifest.storage??'auto'};
    noise=await createNeuralTensor(1,height,width,{budget,signal,storage:manifest.storage??(width*height*4>budget.limit/12?'temporary':'memory'),getTemporarySession});
    const residual=await noiseprintPlusSurface(image.surface,noise,{...hints,pool:nppPool,reuseIdleWorkers:nppPool.slots?.some(slot=>slot.provider==="webgpu"&&slot.name==="noiseprint-plus")});retireM2Inputs(nppPool);
    encoded=await truforSegmentedBackbone(truforRgbSource(image.surface,{budget}),truforNoiseSource(noise,{budget}),hints);
    decoded=await truforSegmentedDecode(encoded.features,width,height,hints);const encoderExecution=encoded.executions;await encoded.release();encoded=null;retireM2Inputs(pool);checkAbort(signal);
    const fields={width,height,segmented:true,...(decoded.neuron333Activation?{neuron333_activation:readonly(decoded.neuron333Activation),neuron333:truforNeuron333Field(decoded.neuron333Activation,width,height,{budget})}:{}),map:readonly(decoded.map),confidence:readonly(decoded.confidence),noiseprint_pp:readonly(noise),score:decoded.score,metadata:{method:'trufor',...(decoded.neuron333Activation?{neuron333:{...TRUFOR_NEURON333,grid:[decoded.neuron333Activation.height,decoded.neuron333Activation.width],capturedDuringFullInference:true}}:{}),rgbDivisor:256,imgsize:[height,width],coordinateSpace:'source-pixels',attention:'global',threshold:null,storage:'lossless segmented float32',statisticsPooling:'complete image; float64 reduction accumulator'}};
    const item={key,refs:1,decoded,noise,get session(){return session;},data:fields,provenance:{originalSourceSha256:image.sha256??null,sourceSurfaceIdentity:id+'/'+revision,checkpointSha256:manifest.checkpointSha256,provider:[...new Set([...residual.executions,...encoderExecution,...decoded.executions].map(e=>e.provider))].join('+'),qualification:'segmented native graph; see dimension-specific proof'},execution:{noiseprint:residual.executions,encoder:encoderExecution,decoder:decoded.executions,storage:session?{backend:session.backend,...session.snapshot()}:null}};
    cached=item;committed=true;decoded=null;noise=null;return acquire(item,false,image);
   }finally{
    try{await encoded?.release();await decoded?.release();await noise?.dispose();if(!committed)await session?.dispose();}finally{active=null;options.signal?.removeEventListener('abort',abort);}
   }
  },
  releaseResultCache,retireResultsForReuse,clearCache,
  async dispose(){if(disposed)return;disposed=true;active?.abort();await clearCache();pool.dispose();}
 };
}
