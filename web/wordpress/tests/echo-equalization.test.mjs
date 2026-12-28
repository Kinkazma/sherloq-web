import test from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';
import {createEngine} from '../../engine-source/src/index.js';
import {initCvWasm} from '../../engine-source/src/opencv.js';import {initEchoWasm} from '../../engine-source/src/echo-math.js';
import {equalizationMethods,equalizationState,equalizationPlan} from '../../engine-source/src/equalization-settings.js';
import {equalizationPixels} from '../../engine-source/src/equalization-pixels.js';import {Budget} from '../../engine-source/src/cache.js';
import {createOriginalSourceRegionsState,compileOriginalSourceRegions} from '../../engine-source/src/source-region-geometry.js';
import {toolFields,toolCatalog} from '../sherloq-browser/assets/tool-catalog.js';import {parameterPreviewPolicy} from '../sherloq-browser/assets/parameter-preview-policy.js';
import {encodeParameterPreviewPng} from '../sherloq-browser/assets/tool-parameter-preview.js';
await initCvWasm({wasmBinary:await readFile(new URL('../../engine-source/vendor/opencv-color16/opencv.wasm',import.meta.url))});await initEchoWasm({wasmBinary:await readFile(new URL('../../engine-source/vendor/echo/echo-native16.wasm',import.meta.url))});
const width=31,height=27,pixels={width,height,format:'rgb8',data:Uint8Array.from({length:width*height*3},(_,i)=>(i*23+(i>>>2)*37)%256)},base={radius:3,contrast:73,grayscale:false};
const settings=method=>equalizationState({method,values:equalizationMethods.map(m=>m.default)});
let serial=0;async function read(engine,answer){return answer.pixels??(await engine.readPixels({surfaceId:answer.surface.id,revision:answer.surface.revision})).pixels;}
function handles(answer){
 return [answer.surface,...Object.values(answer.planeSurfaces??{})].filter(Boolean).map(({id,revision})=>({id,revision}));
}
async function release(engine,answer){
 for(const {id} of handles(answer))await engine.releaseSurface(id);
}
test('Echo preserves its 16 original equalizations and controls and adds SHERLOQ 7C',()=>{const fields=toolFields('detail.echo');assert.equal(fields.filter(f=>f.type==='equalization').length,1);assert.ok(fields.some(f=>f.key==='radius'));assert.ok(fields.some(f=>f.key==='contrast'));assert.equal(toolCatalog['detail.echo'].params.radius,2);assert.equal(toolCatalog['detail.echo'].params.contrast,85);
 const legacy=['histogram','clahe','ahe','bbhe','dsihe','mmbebhe','rmshe','rsihe',
  'rswhe-m','rswhe-d','dhe','bpdhe','wthe','esihe','cvc','agcwd'];
 assert.deepEqual(equalizationMethods.map(m=>m.id),[...legacy,'sherloq7c']);
 const oldValues=equalizationMethods.slice(0,16).map(m=>m.default);
 for(const method of legacy)assert.deepEqual(equalizationState({method,values:oldValues}),settings(method));
 const plan=equalizationPlan('detail.echo',{...base,equalization:settings('none')});assert.equal(plan.post,false);assert.deepEqual(plan.base,base);assert.equal(plan.channels,true);assert.equal(parameterPreviewPolicy('detail.echo','equalization').kind,'pixel-proxy');});
for(const mode of ['contiguous','segmented','observed-membership'])test('Echo preserves derivatives and enforces the equalization domain for '+mode,async()=>{
 const engine=createEngine({memoryBudgetBytes:256*1024**2,cpuKernel:'reference'}),budget=new Budget(128*1024**2);let domain;
 try{const loaded=mode==='segmented'?await engine.loadBlob({id:'original',layout:'segmented',blob:new Blob([encodeParameterPreviewPng(pixels)],{type:'image/png'})}):await engine.load({id:'original',bytes:Uint8Array.of(1,2,3),pixels});
 if(mode==='observed-membership'){const state=await createOriginalSourceRegionsState({width,height,sourceSha256:loaded.sha256});await state.add('acquisition',{x0:2,y0:1,x1:29,y1:26});await state.add('exclusion',{x0:10,y0:8,x1:17,y1:18});domain=await compileOriginalSourceRegions(state.snapshot());}
 const task=params=>({id:'echo-eq-'+(++serial),imageId:'original',operation:'detail.echo',params,backend:'cpu',...(domain?{sourceRegionDomain:domain.descriptor}:{})}),native=await engine.run(task(base)),nativePixels=await read(engine,native),before=nativePixels.data.slice(),none=await engine.run(task({...base,equalization:settings('none')}));assert.deepEqual((await read(engine,none)).data,before,'none preserves historical Echo pixels exactly');await release(engine,none);const activeBaseline=engine.capabilities().memory.activeReservationBytes;
 for(const method of equalizationMethods){const p={...base,equalization:settings(method.id)},plan=equalizationPlan('detail.echo',p),contains=domain?(x,y)=>domain.contains(x,y):()=>true;
  if(method.id==='sherloq7c'&&domain){
   // An exclusion cannot be applied as a presentation mask to a full-image graph.
   await assert.rejects(equalizationPixels(nativePixels,plan,{budget,contains}),{code:'SOURCE_SCOPE_UNSUPPORTED'});
   await assert.rejects(engine.run(task(p)),{code:'SOURCE_SCOPE_UNSUPPORTED'});
   assert.deepEqual(nativePixels.data,before);
   assert.equal(engine.capabilities().memory.activeReservationBytes,activeBaseline);
   assert.equal(budget.total(),0);
   continue;
  }
  const expected=await equalizationPixels(nativePixels,plan,{budget,contains}),answer=await engine.run(task(p)),actual=await read(engine,answer);assert.deepEqual(actual.data,expected.data,mode+'/'+method.id);assert.deepEqual(answer.provenance.params.equalization,p.equalization);assert.equal(answer.provenance.params.radius,base.radius);assert.equal(answer.provenance.params.contrast,base.contrast);if(domain)for(let y=0;y<actual.height;y++)for(let x=0;x<actual.width;x++)if(!contains(x,y)){const at=(y*actual.width+x)*3;assert.deepEqual(actual.data.slice(at,at+3),before.slice(at,at+3),'excluded display-only RGB unchanged');}assert.deepEqual(nativePixels.data,before);
  if(method.id==='sherloq7c'){
   // Retire the graph while all result planes are still owned by this test.
   const live=engine.capabilities().memory.activeReservationBytes;
   const report=await engine.coolResults({handles:handles(answer),targetBytes:1});
   assert.ok(report.cacheReleasedBytes>0);
   assert.equal(report.releasedBytes,0);
   assert.equal(report.moved,0);
   assert.equal(report.writtenBytes,0);
   assert.equal(report.cacheReleasedBytes,live-engine.capabilities().memory.activeReservationBytes);
   const view=await engine.readPixels({surfaceId:answer.surface.id,revision:answer.surface.revision});
   assert.deepEqual(view.pixels.data,expected.data);
  }
  await release(engine,answer);
  assert.equal(engine.capabilities().memory.activeReservationBytes,activeBaseline,mode+'/'+method.id+' leaves only the original source reservation');
  assert.equal(budget.total(),0,mode+'/'+method.id+' releases the comparison budget');
 }
 await release(engine,native);
 }finally{await engine.dispose();assert.equal(engine.capabilities().memory.retainedBytes,0);assert.equal(engine.capabilities().memory.activeReservationBytes,0);}
});
