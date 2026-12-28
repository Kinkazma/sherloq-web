import "../../runtime-context.js?v=0.33.3";
import {EngineError,requireValue,checkAbort} from './errors.js';
import {readVerifiedColorResource} from './color-managed-resource.js';
import {withRetirementOwner} from './owner-retirement-error.js';
const MiB=1024**2,PAGE=65536,INPUTS=Object.freeze({rgb16:{code:1,channels:3,icc:'RGB ',bytes:2},cmyk16:{code:2,channels:4,icc:'CMYK',bytes:2},gray16:{code:3,channels:1,icc:'GRAY',bytes:2},rgbFloat32:{code:4,channels:3,icc:'RGB ',bytes:4},cmykFloat32:{code:5,channels:4,icc:'CMYK',bytes:4},grayFloat32:{code:6,channels:1,icc:'GRAY',bytes:4}}),OUTPUTS=Object.freeze({rgb16:{code:1,bytes:2},rgb8:{code:2,bytes:1},xyzFloat32:{code:3,bytes:4}});
export const COLOR_OUTPUT_PROFILE_MAX_BYTES=MiB;
// Description of the existing native ABI, not evidence of Original bit depth.
// Copies keep the private numerical tables immutable to their consumers.
export const COLOR_TRANSFORM_LAYOUTS=Object.freeze({
 inputs:Object.freeze(Object.fromEntries(Object.entries(INPUTS).map(([name,v])=>[name,Object.freeze({
  code:v.code,channels:v.channels,bytesPerSample:v.bytes,bytesPerPixel:v.channels*v.bytes,
  sampleType:v.bytes===4?'float32':'uint16',iccSignature:v.icc})]))),
 outputs:Object.freeze(Object.fromEntries(Object.entries(OUTPUTS).map(([name,v])=>[name,Object.freeze({
  code:v.code,channels:3,bytesPerSample:v.bytes,bytesPerPixel:3*v.bytes,
  sampleType:name==='rgb8'?'uint8':name==='rgb16'?'uint16':'float32'})])))
});
// Canonical Float32 RGB -> RGB8 is pointwise. Only identical finite input
// words may share one LCMS result. Keep the table, indices and palette in
// the admitted input block itself. At most 16*capacity + 2*pixels bytes
// are used, less than the dense 12*pixels. No state survives this call.
function convertRepeatedRgb(m,memory,handle,samples,source,target,pixels){
 if(pixels<4096||!(samples.buffer instanceof ArrayBuffer)||samples.buffer===memory.buffer)return false;
 const capacity=1<<Math.min(15,Math.floor(Math.log2(pixels/4))),mask=2*capacity-1;
 const words=new Uint32Array(samples.buffer,samples.byteOffset,samples.length);
 const palette=new Uint32Array(memory.buffer,source,3*capacity);
 const slots=new Uint16Array(memory.buffer,source+12*capacity,2*capacity);
 const offset=source+16*capacity;
 let indices=new Uint16Array(memory.buffer,offset,pixels);
 slots.fill(0);
 let count=0,probes=0;
 for(let i=0,k=0;i<pixels;i++,k+=3){
  // Abandon an unpromising prefix or long chains early. A dense conversion
  // overwrites this scratch space with the original samples in either case.
  if(i===512&&count>448)return false;
  const r=words[k],g=words[k+1],b=words[k+2];
  const hash=Math.imul(Math.imul(r,0x9e3779b1)^g,0x85ebca6b)^b;
  let slot=(hash^(hash>>>16))&mask;
  for(;;){
   const code=slots[slot];
   if(!code){
    if(count===capacity)return false;
    const at=count*3;palette[at]=r;palette[at+1]=g;palette[at+2]=b;
    indices[i]=count++;slots[slot]=count;break;
   }
   const at=(code-1)*3;
   if(palette[at]===r&&palette[at+1]===g&&palette[at+2]===b){indices[i]=code-1;break;}
   if(++probes>2*pixels)return false;
   slot=(slot+1)&mask;
  }
 }
 m._color_native_convert(handle,source,target,count);
 // LCMS may have grown memory. Recreate both views before expanding the
 // output in-place. First-use numbering guarantees indices[i] <= i.
 indices=new Uint16Array(memory.buffer,offset,pixels);
 const rgb=new Uint8Array(memory.buffer,target,3*pixels);
 for(let i=pixels-1;i>=0;i--){
  const at=indices[i]*3,to=i*3;
  rgb[to]=rgb[at];rgb[to+1]=rgb[at+1];rgb[to+2]=rgb[at+2];
 }
 return true;
}
async function defaultFactory(){return(await import('../vendor/color-managed-native/color-managed-native.js')).default;}
const digest=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('');
function profileBytes(bytes,inputFormat){
 requireValue(Object.hasOwn(INPUTS,inputFormat),'An explicit RGB, CMYK or Gray sample/profile contract is required.');requireValue(bytes instanceof Uint8Array&&bytes.length>=128,'An explicit ICC input profile is required.');const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.length),signature=offset=>String.fromCharCode(...bytes.subarray(offset,offset+4));requireValue(view.getUint32(0,false)>=128&&view.getUint32(0,false)<=bytes.length&&signature(36)==='acsp','Malformed ICC input profile.');if(signature(16)!==INPUTS[inputFormat].icc)throw new EngineError('COLOR_PROFILE_MISMATCH','The embedded ICC profile does not describe the native sample channels.');return bytes;
}
export function colorTransformOptions(options={}){
 const {inputProfileBytes,inputFormat='rgb16',outputFormat='rgb16',intent=1,blackPointCompensation=false}=options;requireValue(Object.hasOwn(INPUTS,inputFormat)&&Object.hasOwn(OUTPUTS,outputFormat)&&Number.isInteger(intent)&&intent>=0&&intent<=3&&typeof blackPointCompensation==='boolean','Invalid color transform contract.');const floating=INPUTS[inputFormat].bytes===4,inputUnits=options.inputUnits,extendedPolicy=options.extendedPolicy;if(floating)requireValue((inputFormat==='cmykFloat32'?['percent-ink','normalized-ink'].includes(inputUnits):inputUnits==='relative')&&extendedPolicy==='lcms-defined','Explicit float units and LCMS numerical extended-domain policy are required.');return{inputProfileBytes:profileBytes(inputProfileBytes,inputFormat),inputFormat,outputFormat,intent,blackPointCompensation,...(floating?{inputUnits,extendedPolicy}:{})};
}
/** Each cache belongs to one central resource owner. It never borrows memory
 * from a global cache. Call dispose at owner retirement, not after every band. */
export function createColorTransformCache({maximumMemoryBytes,maxEntries=4,maximumBandBytes=MiB}={},hooks={}){
 requireValue(Number.isSafeInteger(maximumMemoryBytes)&&maximumMemoryBytes>=16*MiB&&maximumMemoryBytes<=2**32&&maximumMemoryBytes%PAGE===0,'An admitted page-aligned color memory maximum is required.');requireValue(Number.isSafeInteger(maxEntries)&&maxEntries>=1&&maxEntries<=64&&Number.isSafeInteger(maximumBandBytes)&&maximumBandBytes>=8&&maximumBandBytes<=maximumMemoryBytes/4,'Invalid color cache capacity.');
 let m,memory,readyPromise,initializing=false,closing=false,disposed=false,closePromise,inputPointer=0,outputPointer=0,inputCapacity=0,outputCapacity=0,clock=0,creates=0,hits=0;const entries=new Map(),retiringPointers=new Set();let owner;
 const requireOpen=()=>{if(disposed||closing)throw new EngineError('CLOSED','The color-management owner is closed.');};
 const heap=()=>new Uint8Array(memory.buffer);
 const refused=error=>{closing=true;return withRetirementOwner(error,owner,error);};
 const freePointer=pointer=>{try{m._free(pointer);}catch(error){throw refused(error);}retiringPointers.delete(pointer);};
 const allocate=(bytes,kind)=>{let pointer=kind==='input'?inputPointer:outputPointer,capacity=kind==='input'?inputCapacity:outputCapacity;if(bytes<=capacity)return pointer;const next=m._malloc(bytes);if(!next)throw new EngineError('MEMORY_ALLOCATION','Color-management band allocation failed.');if(kind==='input'){inputPointer=next;inputCapacity=bytes;}else{outputPointer=next;outputCapacity=bytes;}if(pointer){retiringPointers.add(pointer);freePointer(pointer);}return next;};
 async function ready(signal){requireOpen();checkAbort(signal);if(!readyPromise){initializing=true;const task=(async()=>{const create=hooks.moduleFactory??await defaultFactory(),wasmBinary=await(hooks.readResource??readVerifiedColorResource)({signal:hooks.signal});requireOpen();memory=new WebAssembly.Memory({initial:256,maximum:maximumMemoryBytes/PAGE});const loaded=await create({wasmMemory:memory,wasmBinary});m=loaded;})();readyPromise=task;void task.finally(()=>{initializing=false;}).catch(()=>{});}await readyPromise;requireOpen();checkAbort(signal);}
 function destroyEntry(entry){if(entry.handle)try{m._color_native_delete(entry.handle);}catch(error){throw refused(error);}entry.handle=0;entries.delete(entry.key);}
 function prune(){while(entries.size>maxEntries){const idle=[...entries.values()].filter(e=>e.refs===0).sort((a,b)=>a.used-b.used);if(!idle.length)break;destroyEntry(idle[0]);}}
 function outputProfile(format){const save=format==='xyzFloat32'?m._color_native_xyz_profile:m._color_native_srgb_profile,size=save(0,0);requireValue(size>=128&&size<=COLOR_OUTPUT_PROFILE_MAX_BYTES,'Invalid generated sRGB profile.');const p=allocate(size,'output');requireValue(save(p,size)===size,'sRGB profile size changed.');return heap().slice(p,p+size);}
 async function acquire(options={},callHooks={}){
  const p=colorTransformOptions(options),signal=callHooks.signal??hooks.signal;checkAbort(signal);const ownProfile=p.inputProfileBytes.slice(),hash=await digest(ownProfile),key=[hash,p.inputFormat,p.outputFormat,p.intent,Number(p.blackPointCompensation),...(p.inputUnits?[p.inputUnits,p.extendedPolicy]:[])].join('/');await ready(signal);let entry=entries.get(key);
  let outputProfileBytes;try{if(entry){hits++;entry.refs++;entry.used=++clock;}else{const ptr=allocate(ownProfile.length,'input');heap().set(ownProfile,ptr);const handle=m._color_native_create(ptr,ownProfile.length,INPUTS[p.inputFormat].code,OUTPUTS[p.outputFormat].code,p.intent,Number(p.blackPointCompensation));if(!handle)throw new EngineError('COLOR_TRANSFORM_FAILED',m.UTF8ToString(m._color_native_error())||'The ICC color transform could not be created.');entry={key,handle,refs:1,used:++clock};entries.set(key,entry);creates++;prune();}outputProfileBytes=outputProfile(p.outputFormat);}catch(error){if(entry){entry.refs--;if(!closing)try{prune();}catch(cleanup){throw withRetirementOwner(error,owner,cleanup);}}throw error;}
  let released=false,referenceReleased=false;const metadata=Object.freeze({inputFormat:p.inputFormat,inputProfileSha256:hash,outputFormat:p.outputFormat,outputColorSpace:p.outputFormat==='xyzFloat32'?'xyz-d50':'srgb',intent:p.intent,blackPointCompensation:p.blackPointCompensation,sourceSamplesPreserved:true,profileAssumed:false,...(p.inputUnits?{inputUnits:p.inputUnits,lcmsInputUnits:p.inputFormat==='cmykFloat32'?'percent-ink':'relative',extendedPolicy:p.extendedPolicy,projectionVersion:'lcms-float32-canonical-v1',physicalCharacterizationBeyondProfile:false}:{})});
  const describeDisplayPipeline=({signal:currentSignal=signal}={})=>{requireOpen();if(referenceReleased||!entry.handle)throw new EngineError('CLOSED','The color transform is released.');checkAbort(currentSignal);if(typeof m._color_native_pipeline_metadata!=='function')return null;const description=JSON.parse(m.UTF8ToString(m._color_native_pipeline_metadata(entry.handle)));checkAbort(currentSignal);if(!description.eligible)return null;description.inputProfileSha256=hash;description.intent=p.intent;description.blackPointCompensation=p.blackPointCompensation;return description;};
  return{metadata,outputProfileBytes,maximumBandPixels:Math.floor(maximumBandBytes/(INPUTS[p.inputFormat].channels*INPUTS[p.inputFormat].bytes)),describeDisplayPipeline,
   convert(samples,{signal:currentSignal=signal}={}){requireOpen();if(referenceReleased||!entry.handle)throw new EngineError('CLOSED','The color transform is released.');checkAbort(currentSignal);const floating=INPUTS[p.inputFormat].bytes===4;requireValue(samples instanceof (floating?Float32Array:Uint16Array)&&samples.length>0&&samples.length%INPUTS[p.inputFormat].channels===0&&samples.byteLength<=maximumBandBytes,'An exact interleaved band within the admitted type and extent is required.');if(floating)for(let i=0;i<samples.length;i++)if(!Number.isFinite(samples[i]))throw new EngineError('COLOR_DOMAIN_UNSUPPORTED','Stored NaN/Inf words have no admitted ICC projection.');const pixels=samples.length/INPUTS[p.inputFormat].channels,length=pixels*3*OUTPUTS[p.outputFormat].bytes,source=allocate(samples.byteLength,'input'),target=allocate(length,'output');
    if(!(p.inputFormat==='rgbFloat32'&&p.outputFormat==='rgb8'&&convertRepeatedRgb(m,memory,entry.handle,samples,source,target,pixels))){
     if(floating&&p.inputUnits==='normalized-ink'){const staging=new Float32Array(memory.buffer,source,samples.length);for(let i=0;i<samples.length;i++){staging[i]=samples[i]*100;if(!Number.isFinite(staging[i]))throw new EngineError('COLOR_DOMAIN_UNSUPPORTED','CMYK unit conversion overflows float32.');}}else heap().set(new Uint8Array(samples.buffer,samples.byteOffset,samples.byteLength),source);m._color_native_convert(entry.handle,source,target,pixels);
    }
    checkAbort(currentSignal);entry.used=++clock;const bytes=heap().slice(target,target+length);if(floating&&p.outputFormat==='xyzFloat32'&&new Float32Array(bytes.buffer,bytes.byteOffset,bytes.length/4).some(value=>!Number.isFinite(value)))throw new EngineError('COLOR_DOMAIN_UNSUPPORTED','The ICC projection returned non-finite XYZ.');return p.outputFormat==='rgb16'?new Uint16Array(bytes.buffer,bytes.byteOffset,bytes.length/2):p.outputFormat==='xyzFloat32'?new Float32Array(bytes.buffer,bytes.byteOffset,bytes.length/4):bytes;},
   exportDisplayPipeline({maximumBytes,signal:currentSignal=signal}={}){requireOpen();if(referenceReleased||!entry.handle)throw new EngineError('CLOSED','The color transform is released.');checkAbort(currentSignal);requireValue(Number.isSafeInteger(maximumBytes)&&maximumBytes>0&&maximumBytes<=maximumMemoryBytes,'An admitted display-pipeline extent is required.');const description=describeDisplayPipeline({signal:currentSignal});if(!description)return null;let total=0;const sizes=description.stages.map((stage,index)=>{const size=m._color_native_pipeline_stage_size(entry.handle,index);requireValue(Number.isSafeInteger(size)&&size>=0,'Invalid exported color stage extent.');total+=size;requireValue(Number.isSafeInteger(total)&&total<=maximumBytes,'The exported color pipeline exceeds its admitted extent.');return size;});for(let index=0;index<sizes.length;index++){checkAbort(currentSignal);const size=sizes[index];if(!size)continue;const pointer=allocate(size,'output');requireValue(m._color_native_pipeline_stage_copy(entry.handle,index,pointer,size)===size,'The effective color pipeline changed during export.');const bytes=heap().slice(pointer,pointer+size),stage=description.stages[index];if(stage.precision===32)stage.floatData=new Float32Array(bytes.buffer,bytes.byteOffset,size/4);else stage.data=new Uint16Array(bytes.buffer,bytes.byteOffset,size/2);}checkAbort(currentSignal);description.byteLength=total;description.inputProfileSha256=hash;description.intent=p.intent;description.blackPointCompensation=p.blackPointCompensation;return description;},
   dispose(){if(released)return;if(!referenceReleased){referenceReleased=true;if(entry.refs>0)entry.refs--;entry.used=++clock;}if(!disposed)prune();released=true;}
  };
 }
 async function createNominalProfile({colorPrimaries,transferCharacteristics}={},callHooks={}){const signal=callHooks.signal??hooks.signal;requireValue(Number.isInteger(colorPrimaries)&&Number.isInteger(transferCharacteristics),'CICP primaries and transfer characteristics are required.');await ready(signal);const size=m._color_native_nominal_profile(colorPrimaries,transferCharacteristics,0,0);if(!size)throw new EngineError('COLOR_PROFILE_REQUIRED','These CICP values require an explicit color/HDR adapter.');const p=allocate(size,'output');requireValue(m._color_native_nominal_profile(colorPrimaries,transferCharacteristics,p,size)===size,'Nominal ICC profile size changed.');checkAbort(signal);return heap().slice(p,p+size);}
 async function createRgbProfile({chromaticities=[.3127,.3290,.64,.33,.30,.60,.15,.06],gamma=1}={},callHooks={}){const signal=callHooks.signal??hooks.signal;requireValue(Array.isArray(chromaticities)&&chromaticities.length===8&&chromaticities.every(n=>Number.isFinite(n)&&n>=0&&n<=1)&&gamma>0&&gamma<=16,'Valid RGB white/primary chromaticities and decoding gamma required.');await ready(signal);const values=new Float64Array(chromaticities),source=allocate(values.byteLength,'input');heap().set(new Uint8Array(values.buffer),source);const size=m._color_native_rgb_profile(source,gamma,0,0);if(!size)throw new EngineError('COLOR_PROFILE_REQUIRED','The declared RGB colorimetry cannot form an ICC profile.');const out=allocate(size,'output');requireValue(m._color_native_rgb_profile(source,gamma,out,size)===size,'Declared RGB profile extent changed.');checkAbort(signal);return heap().slice(out,out+size);}
 async function inspectProfile({inputProfileBytes,inputFormat='rgb16'}={},callHooks={}){const signal=callHooks.signal??hooks.signal,profile=profileBytes(inputProfileBytes,inputFormat).slice();await ready(signal);const p=allocate(profile.length,'input');heap().set(profile,p);const result=JSON.parse(m.UTF8ToString(m._color_native_profile_metadata(p,profile.length)));requireValue(typeof result.matrixShaper==='boolean','The ICC profile metadata cannot be read.');checkAbort(signal);return result;}
 async function sampleProfileTrc({inputProfileBytes,entryCount}={},callHooks={}){const signal=callHooks.signal??hooks.signal,profile=profileBytes(inputProfileBytes,'rgb16').slice();requireValue(Number.isInteger(entryCount)&&entryCount>=2&&entryCount<=65536,'TRC sample count must match an admitted 2..65536-code domain.');await ready(signal);const p=allocate(profile.length,'input'),size=entryCount*3*4,out=allocate(size,'output');heap().set(profile,p);if(!m._color_native_profile_trc(p,profile.length,entryCount,out))throw new EngineError('COLOR_PROFILE_REQUIRED','The ICC has no complete RGB matrix-shaper/TRC domain.');checkAbort(signal);const bytes=heap().slice(out,out+size);return new Float32Array(bytes.buffer,bytes.byteOffset,bytes.byteLength/4);}
 function disposeReady(){
  if(disposed)return;closing=true;let failed=false,primary;
  const attempt=action=>{try{action();}catch(error){if(!failed){failed=true;primary=error;}else primary=withRetirementOwner(primary,owner,error);}};
  if(m){for(const e of [...entries.values()])attempt(()=>destroyEntry(e));
   if(inputPointer)attempt(()=>{m._free(inputPointer);inputPointer=0;inputCapacity=0;});
   if(outputPointer)attempt(()=>{m._free(outputPointer);outputPointer=0;outputCapacity=0;});
   for(const pointer of [...retiringPointers])attempt(()=>{m._free(pointer);retiringPointers.delete(pointer);});}
  if(failed)throw withRetirementOwner(primary,owner,primary);
  inputPointer=outputPointer=0;inputCapacity=outputCapacity=0;m=null;memory=null;disposed=true;
 }
 owner={acquire,createNominalProfile,createRgbProfile,inspectProfile,sampleProfileTrc,snapshot(){return{disposed,closing,initializing,entries:entries.size,activeHandles:[...entries.values()].reduce((n,e)=>n+e.refs,0),creates,hits,heapCapacityBytes:memory?.buffer.byteLength??0,heapMaximumBytes:maximumMemoryBytes,bandCapacityBytes:inputCapacity+outputCapacity,retiringPointers:retiringPointers.size};},clearIdle(){requireOpen();for(const e of [...entries.values()])if(e.refs===0)destroyEntry(e);},dispose(){
  if(disposed)return;if(closePromise)return closePromise;closing=true;
  if(!initializing)return disposeReady();
  const task=readyPromise.then(disposeReady,disposeReady);closePromise=task;void task.finally(()=>{if(closePromise===task)closePromise=null;}).catch(()=>{});return task;
 }};return owner;
}
export async function createColorTransform(options={},hooks={}){
 const owner=createColorTransformCache({maximumMemoryBytes:options.maximumMemoryBytes,maxEntries:1,maximumBandBytes:options.maximumBandBytes},hooks);try{const transform=await owner.acquire(options,hooks),release=transform.dispose;transform.dispose=()=>{release();return owner.dispose();};return transform;}catch(error){if(error?.cleanupOwner===owner)throw error;try{await owner.dispose();}catch(cleanup){throw withRetirementOwner(error,owner,cleanup);}throw error;}
}
