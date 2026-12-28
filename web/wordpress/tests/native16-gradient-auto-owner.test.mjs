import test from'node:test';import assert from'node:assert/strict';
import{pixelUsefulOwner}from'../../engine-source/src/pixel-useful-operation.js';
import{USEFUL_WORK_CODE_IDENTITY}from'../../engine-source/src/useful-work-code-identity.js';
import{AdaptiveRuntimeHistory,backendScope}from'../../engine-source/src/adaptive-runtime.js';
import{getGradientFieldGpu,disposeGradientFieldGpu}from'../../engine-source/src/gradient-field-gpu.js';
import {getGradientRenderGpu,disposeGradientRenderGpu} from '../../engine-source/src/gradient-render-gpu.js';
import {gradientFieldCostIdentity} from '../../engine-source/src/gradient-field-parameters.js';
import {native16GradientParams} from '../../engine-source/src/native16-gradient.js';
import {native16GradientRegionRequested} from '../../engine-source/src/native16-gradient-region-contract.js';
import {createOriginalSourceRegionsState,compileOriginalSourceRegions} from '../../engine-source/src/source-region-geometry.js';
import {sourceRegionDomainShape} from '../../engine-source/src/source-region-capabilities.js';
import{Budget}from'../../engine-source/src/cache.js';
import{createUsefulOperationRuntime}from'../sherloq-browser/assets/useful-operation-runtime.js';
import{requestedBackend}from'../sherloq-browser/assets/backend-mode-preferences.js';
const sha='a'.repeat(64),params={method:'krawetz',intensity:0,mode:2,invert:false,equalize:false},base={id:'actual-ui-task',operation:'detail.gradient',params,backend:'auto',workingDepth:16},image={nativeSurface:{descriptor:{format:'rgb16',depth:16}},workingDepth:16,width:6861,height:4574,segmented:true,sha256:sha,provenance:{decoder:'libavif'},surface:{descriptor:{storage:'memory'}}},source={sha256:sha,width:6861,height:4574,identityVerified:true};
function environment(gpu=true){return{userAgent:'routing-unit-test',hardwareConcurrency:10,deviceMemory:32,gpuApi:gpu,crossOriginIsolated:true};}
async function fixture({task=base,nativeImage=image,cpuKernel='auto',gpu=true,mode}={}){
 const previous=Object.getOwnPropertyDescriptor(globalThis,'navigator');
 let probes=0;
 Object.defineProperty(globalThis,'navigator',{configurable:true,value:{...environment(gpu),...(gpu?{gpu:{requestAdapter(){probes++;throw Error('Routing must not probe a device.');}}}:{})}});
 const budget=new Budget(256*1024**2),store=new AdaptiveRuntimeHistory({machineId:'actual-native16-routing-test'});
 if(mode)store.setMode(backendScope('detail.gradient',task.params.method),mode);
 const initial=structuredClone(task.params);
 try{
  const owner=pixelUsefulOwner(task,{version:'test-runtime',profile:{id:'maximum',maxWorkers:10},budget,cpuKernel,image:nativeImage});
  const runtime=createUsefulOperationRuntime({store,codeIdentity:USEFUL_WORK_CODE_IDENTITY,environment:()=>environment(gpu)});
  const observation=await runtime.prepareWithOwner(task,source,{owner,method:task.params.method});
  const {backend,params:p}=observation.task;
  assert.deepEqual(p,initial);
  assert.deepEqual(task.params,initial);
  assert.equal(probes,0);
  // Segmented RGB8 Sobel has a separate rendering policy. Its first render
  // is CPU even when the owner delegates the backend choice to Auto.
  if(task.workingDepth===8&&p.method==='sobel'){
   const renderer=getGradientRenderGpu(budget),token=nativeImage.surface;
   const key=JSON.stringify([p.mode,p.equalize,p.invert]);
   const first=renderer.shouldRun(token,backend,key);
   renderer.observeCpu(token,120,key);
   const second=renderer.shouldRun(token,backend,key);
   renderer.observeCpu(token,110,key);
   const third=renderer.shouldRun(token,backend,key);
   return {owner,observation,probes,renders:[first,second,third]};
  }
  const field=getGradientFieldGpu(budget),key=gradientFieldCostIdentity(native16GradientParams(p));
  const kernelWouldUseGpu=field.shouldRun(nativeImage,backend,key);
  field.observeGpuFailure(nativeImage,key,{code:'GPU_UNAVAILABLE'});
  const retryWouldUseGpu=field.shouldRun(nativeImage,'auto',key);
  return {owner,observation,probes,paramsUnchanged:JSON.stringify(p)===JSON.stringify(initial),kernelWouldUseGpu,retryWouldUseGpu};
 }finally{
  try{
   await disposeGradientRenderGpu(budget);
   await disposeGradientFieldGpu(budget);
   assert.equal(budget.total(),0);
  }finally{
   if(previous)Object.defineProperty(globalThis,'navigator',previous);
   else delete globalThis.navigator;
  }
 }
}

test('the real native16 owner lets fresh UI Auto reach its qualified first-run kernel',async()=>{assert.equal(requestedBackend({operation:'detail.gradient',params}),'auto');const{owner,observation,probes,paramsUnchanged,kernelWouldUseGpu}=await fixture();assert.equal(owner.admission.webgpu,true);assert.equal(owner.numericAdmissible.webgpu,true);assert.equal(owner.parameters.nativeTask.workingDepth,16);assert.equal(owner.historicalBackend,'auto');assert.equal(observation.task.backend,'auto');assert.equal(observation.decision.basis,'no-comparable-local-pair');assert.equal(kernelWouldUseGpu,true);assert.equal(paramsUnchanged,true);assert.equal(probes,0);});
for(const mode of['cpu','webgpu'])test('explicit saved human '+mode+' remains strict at the real owner',async()=>{const{observation,probes}=await fixture({mode});assert.equal(observation.task.backend,mode);assert.equal(observation.decision.basis,'human-preference');assert.equal(observation.decision.blocked,false);assert.equal(probes,0);});
test('an explicit CPU task remains CPU without changing scientific parameters',async()=>{const{observation,paramsUnchanged}=await fixture({task:{...base,backend:'cpu'}});assert.equal(observation.task.backend,'cpu');assert.equal(paramsUnchanged,true);});
for(const [name,patch]of[
 ['requested8',{task:{...base,workingDepth:8}}],
 ['no native16 bank',{nativeImage:{...image,nativeSurface:undefined}}],
 ['recompression',{task:{...base,params:{...params,recompression:{codec:'jpeg',lossless:false,quality:85}}}}],
 ['native reference arithmetic',{cpuKernel:'reference'}],
])test(name+' preserves the historical admission/fallback',async()=>{const{owner,observation,paramsUnchanged}=await fixture(patch);assert.equal(owner.historicalBackend,'cpu');assert.equal(owner.admission.webgpu,false);assert.equal(observation.task.backend,'cpu');assert.equal(paramsUnchanged,true);});
test('native16 Auto without a GPU keeps the admitted CPU route',async()=>{const{owner,observation,kernelWouldUseGpu}=await fixture({gpu:false});assert.equal(owner.admission.webgpu,false);assert.equal(observation.task.backend,'cpu');assert.equal(kernelWouldUseGpu,false);});

test('a native16 rectangle delegates to the field owner and keeps a recorded GPU refusal on CPU',async()=>{
 const state=await createOriginalSourceRegionsState({width:source.width,height:source.height,sourceSha256:sha});
 await state.add('acquisition',{x0:1,y0:1,x1:3,y1:3});
 const {descriptor}=await compileOriginalSourceRegions(state.snapshot());
 const task={...base,sourceRegionDomain:descriptor};
 const shape=sourceRegionDomainShape(descriptor);
 assert.equal(shape,'rectangle');
 assert.equal(descriptor.countIncluded,4);
 assert.equal(native16GradientRegionRequested(task,image,shape),true);
 const {owner,observation,probes,paramsUnchanged,kernelWouldUseGpu,retryWouldUseGpu}=await fixture({task});
 assert.equal(owner.resourceContext.sourceDomainClass,'rectangle');
 assert.equal(owner.parameters.nativeTask.workingDepth,16);
 assert.equal(owner.historicalBackend,'auto');
 assert.equal(owner.admission.webgpu,true);
 assert.equal(owner.numericAdmissible.webgpu,true);
 assert.equal(observation.decision.basis,'no-comparable-local-pair');
 assert.equal(observation.task.backend,'auto');
 assert.deepEqual(observation.task.sourceRegionDomain,descriptor);
 assert.equal(kernelWouldUseGpu,true);
 assert.equal(retryWouldUseGpu,false);
 assert.equal(paramsUnchanged,true);
 assert.equal(probes,0);
 for(const options of [{gpu:false},{cpuKernel:'reference'}]){
  const fallback=await fixture({task,...options});
  assert.equal(fallback.owner.admission.webgpu,false);
  assert.equal(fallback.observation.task.backend,'cpu');
  assert.equal(fallback.kernelWouldUseGpu,false);
  assert.deepEqual(fallback.observation.task.sourceRegionDomain,descriptor);
 }
});

test('legacy8 Sobel keeps CPU first and admits Auto rendering after two slow CPU samples',async()=>{
 const task={...base,workingDepth:8,params:{...params,method:'sobel'}};
 const {owner,observation,probes,renders}=await fixture({task});
 assert.equal(owner.parameters.nativeTask.workingDepth,8);
 assert.equal(owner.admission.webgpu,true);
 assert.equal(owner.numericAdmissible.webgpu,true);
 assert.equal(owner.historicalBackend,'auto');
 assert.equal(observation.decision.basis,'no-comparable-local-pair');
 assert.equal(observation.task.backend,'auto');
 assert.deepEqual(renders,[false,false,true]);
 assert.equal(probes,0);
 const strict=await fixture({task,mode:'webgpu'});
 assert.equal(strict.observation.task.backend,'webgpu');
 assert.deepEqual(strict.renders,[true,true,true]);
 for(const options of [{gpu:false},{mode:'cpu'},{cpuKernel:'reference'}]){
  const fallback=await fixture({task,...options});
  assert.equal(fallback.observation.task.backend,'cpu');
  assert.deepEqual(fallback.renders,[false,false,false]);
 }
});
test('a legacy task.regions payload unsupported by native16 keeps its previous fallback',async()=>{const{owner,observation}=await fixture({task:{...base,regions:[{x:0,y:0,width:2,height:2}]}});assert.equal(owner.historicalBackend,'cpu');assert.equal(observation.task.backend,'cpu');});
