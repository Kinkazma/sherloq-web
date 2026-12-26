import test from 'node:test';import assert from 'node:assert/strict';
import {createToolClient} from '../sherloq-browser/assets/tool-client.js';
import {createOriginalSourceRegionsState,compileOriginalSourceRegions} from '../sherloq-browser/assets/original-source-regions.js';
import {Budget} from '../../engine-source/src/cache.js';
import {receiveNativeSourceChannel} from '../../engine-source/src/native-source-channel.js';
import {receiveCfaStrictSourceInput} from '../../engine-source/src/cfa-strict-source-input.js';
import {receiveRitaStrictSourceInput} from '../../engine-source/src/rita-strict-source-input.js';
const turn=()=>new Promise(resolve=>setImmediate(resolve)),deferred=()=>{let resolve;return{promise:new Promise(done=>resolve=done),resolve:value=>resolve(value)};};
async function fixture(){const previousFetch=globalThis.fetch;globalThis.fetch=async url=>{
  const config=new URL(url);
  assert.match(config.search,/^\?v=\d+\.\d+\.\d+$/);
  config.search='';
  assert.equal(config.href,new URL('../sherloq-browser/assets/integrated-config.json',import.meta.url).href);
  return{json:async()=>({assetBase:'./'})};};const log=[],source={id:'original',sha256:'a'.repeat(64),surface:{id:'full',revision:1,width:12,height:10,format:'rgb8'}},budget=new Budget(128*1024**2),leases=new Map();let receiver,readGate=null,readCount=0,analyzes=0,alias=0,engineActive=false;
 const engine={capabilities:async()=>({sourceRegions:{},memory:{budgetBytes:128*1024**2,retainedBytes:0,cacheBytes:0,knownHeapCapacityBytes:0}}),loadBlob:async()=>source,deriveSourceRegionInput:async input=>{assert.equal(engineActive,false,'A previous source release must settle before deriving again');log.push(['derive',input]);const d=input.sourceRegionDomain;return{width:d.width,height:d.height,originalSha256:source.sha256,sourceRegionOrigin:d.origin,sourceRegionDomain:d,analysisContext:input.purpose==='analysis-native-contexts'?'native-'+input.scientificConsumer.slice(3)+'-contexts-only':'admitted-native-rectangle',sourceRegionContext:input.purpose==='analysis-native-contexts'?'native-'+input.scientificConsumer.slice(3)+'-contexts-only':'admitted-native-rectangle',sourceRegionSourceSurface:{id:'crop-'+(++alias),revision:1,width:d.width,height:d.height,format:'rgb8'}};},reserveExternalMemory:async({bytes})=>{const id=crypto.randomUUID();leases.set(id,budget.reserve(bytes));return{id,bytes};},releaseExternalMemory:async id=>{leases.get(id)?.();leases.delete(id);},readPixels:async input=>{readCount++;log.push(['read',input]);await readGate?.(readCount);return{pixels:{width:input.rect.width,height:input.rect.height,format:'rgb8',data:new Uint8Array(input.rect.width*input.rect.height*3).fill(73)}};},readDisplay:async input=>{log.push(['display',input]);return{pixels:{width:Math.ceil(input.tile.w/input.tile.step),height:Math.ceil(input.tile.h/input.tile.step),format:'rgb8',data:new Uint8Array(Math.ceil(input.tile.w/input.tile.step)*Math.ceil(input.tile.h/input.tile.step)*3).fill(73)}};},releaseSurface:async id=>{engineActive=true;log.push(['releaseSurface',id]);await turn();engineActive=false;},unload:async id=>log.push(['unload',id]),dispose:async()=>log.push(['dispose'])};
 const m2Factory=async()=>({ready:{windowBytes:4*1024**2},async analyzeBlob(method,blob){assert(blob instanceof Blob,'Full-source analysis retains the original encoded Blob');analyzes++;log.push(['blob',blob]);return{id:2,width:12,height:10,fields:{map:{type:'Float32Array',length:120}}};},async analyzeNativeSource(method,image,params,options){analyzes++;log.push(['m2',method,image,options.backend]);if(image.purpose==='analysis-native-contexts'){
  const rita=method==='rita';
  if(!rita)assert.equal(method,'cfa');
  const receive=rita?receiveRitaStrictSourceInput:receiveCfaStrictSourceInput;
  const strict=await receive(image,{budget:new Budget(16*1024**2)}),before=readCount;
  const refusal=rita?{code:'INVALID_INPUT',message:/unadmitted pixels/}:{code:'SOURCE_REGION_PARTIAL_WINDOW'};
  assert.throws(()=>strict.surface.readWindow({x:3,y:2,width:1,height:1}),refusal);
  assert.equal(readCount,before,'Excluded pixels rejected before channel transfer');const admitted=await strict.surface.readWindow({x:2,y:1,width:1,height:1});admitted.release();receiver={readWindow(rect){return strict.presentationSurface.readWindow({...rect,x:rect.x+image.origin[0],y:rect.y+image.origin[1]});},dispose(){strict.dispose();}};}else receiver=receiveNativeSourceChannel(image,{budget:new Budget(16*1024**2)});const first=await receiver.readWindow({x:0,y:0,width:2,height:2});assert(first.pixels.data.every(value=>value===73));first.release();return{id:1,width:image.width,height:image.height,fields:{map:{type:'Float32Array',length:image.width*image.height}}};},async metadata(){return{provenance:{originalSourceSha256:source.sha256},metrics:{modelCalls:1}};},async readArray(id,name,offset,count){return new Float32Array(count).fill(.75);},async readDisplay(id,view,tile){const w=await receiver.readWindow({x:tile.x,y:tile.y,width:tile.w,height:tile.h});try{return{pixels:w.pixels};}finally{w.release();}},async reserveExternalMemory(){return{id:1};},async releaseExternalMemory(){},async release(){receiver?.dispose();},async dispose(){receiver?.dispose();},
  async disposeGracefully(afterHostAcknowledged){
    receiver?.dispose();
    await turn();
    if(afterHostAcknowledged){
      await afterHostAcknowledged();
      log.push(['retired']);
    }
  }});
 const client=await createToolClient({engineFactory:()=>engine,m2Factory});const evidence=new Blob(['encoded-evidence']);await client.load({id:'original',blob:evidence});const state=await createOriginalSourceRegionsState({sourceSha256:source.sha256,width:12,height:10});await state.add('acquisition',{x0:2,y0:1,x1:8,y1:7});const domain=(await compileOriginalSourceRegions(state.snapshot())).descriptor;return{client,log,budget,state,domain,evidence,get analyzes(){return analyzes;},setReadGate:value=>readGate=value,async close(){try{await client.dispose();assert.equal(budget.snapshot().activeReservationBytes,0);}finally{globalThis.fetch=previousFetch;}}};}

test('a real native channel reads while client.run owns its outer queue, then RITA views use the crop without another analysis',{timeout:4000},async()=>{const h=await fixture();try{const result=await h.client.run({id:'run',operation:'m2.rita',params:{},view:{mode:'overlay',threshold:.5},backend:'cpu',sourceRegionDomain:h.domain});assert.equal(result.m2Result.width,6);assert.deepEqual(result.sourceRegionOrigin,[2,1]);assert.equal(result.sourceRegionSourceSurface.id,'crop-1');assert.equal(h.analyzes,1);assert.equal(h.log.find(item=>item[0]==='m2')[3],'cpu');const view=result.views.find(value=>value.view==='overlay');const base=await h.client.readTile({...view,ritaPresentation:{...view.ritaPresentation,threshold:1}},{x:0,y:0,w:6,h:6,step:1});assert(base.data.every(value=>value===73));assert.equal(h.log.filter(item=>item[0]==='display').at(-1)[1].surfaceId,'crop-1');await h.client.readTile(result.views.find(value=>value.view==='mask'),{x:0,y:0,w:6,h:6,step:1});assert.equal(h.analyzes,1);assert.equal(h.log.filter(item=>item[0]==='releaseSurface').length,0);}finally{await h.close();}});

test('new source adoption waits for a pending native result read before closing its original crop owner',{timeout:4000},async()=>{const h=await fixture(),begun=deferred(),resume=deferred();try{const result=await h.client.run({id:'run',operation:'m2.cfa',params:{},backend:'cpu',sourceRegionDomain:h.domain});h.setReadGate(async n=>{if(n===2){begun.resolve();await resume.promise;}});const frame=h.client.readTile(result.views[0],{x:0,y:0,w:6,h:6,step:1});await begun.promise;let loaded=false;const replacing=h.client.load({id:'next',blob:new Blob(['next'])}).then(()=>loaded=true);await turn();assert.equal(loaded,false);assert.equal(h.log.filter(item=>item[0]==='releaseSurface').length,0);resume.resolve();assert.equal((await frame).width,6);await replacing;assert.equal(loaded,true);assert.equal(h.log.filter(item=>item[0]==='releaseSurface').length,1);assert.equal(h.budget.snapshot().activeReservationBytes,0);}finally{resume.resolve();await h.close();}});

test('RITA refuses a rectangle with holes and independent coordinates before deriving, then accepts strict contexts',{timeout:4000},async()=>{
 const h=await fixture();
 try{
  await h.state.add('exclusion',{x0:3,y0:2,x1:4,y1:3});
  const domain=(await compileOriginalSourceRegions(h.state.snapshot())).descriptor;
  const task={id:'rita',operation:'m2.rita',params:{},sourceRegionDomain:domain};
  await assert.rejects(h.client.acquireSourceRegionReader({sourceRegionDomain:domain,purpose:'analysis-rectangle',scientificConsumer:'m2.rita'}),{code:'SOURCE_SCOPE_UNSUPPORTED'});
  await assert.rejects(h.client.run({...task,params:{maskImageId:'independent'}}),{code:'SOURCE_SCOPE_UNSUPPORTED'});
  assert.equal(h.log.filter(item=>item[0]==='derive').length,0);
  assert.equal(h.analyzes,0);
  const result=await h.client.run(task);
  const call=h.log.find(item=>item[0]==='m2');
  assert.equal(call[1],'rita');
  assert.equal(call[2].analysisContext,'native-rita-contexts-only');
  assert.equal(result.sourceRegionDomain.fingerprint,domain.fingerprint);
  assert.equal(h.analyzes,1);
 }finally{await h.close();}
});


test('successive M2 crop runs wait for the previous provider and engine alias release before deriving again',{timeout:4000},async()=>{const h=await fixture();try{for(let i=0;i<3;i++){const result=await h.client.run({id:'next-'+i,operation:'m2.cfa',params:{},backend:'cpu',sourceRegionDomain:h.domain});assert.equal(result.sourceRegionSourceSurface.id,'crop-'+(i+1));}assert.equal(h.analyzes,3);assert.equal(h.log.filter(item=>item[0]==='releaseSurface').length,2);}finally{await h.close();}});


test('disabling inherited regions after an M2 crop restores the full original comparison and domain on every layer',{timeout:4000},async()=>{const h=await fixture();try{const scoped=await h.client.run({id:'crop',operation:'m2.rita',params:{},view:{mode:'overlay'},backend:'cpu',sourceRegionDomain:h.domain});assert.equal(scoped.sourceRegionSourceSurface.id,'crop-1');await h.state.toggle(false);const domain=(await compileOriginalSourceRegions(h.state.snapshot())).descriptor,whole=await h.client.run({id:'whole',operation:'m2.rita',params:{},view:{mode:'overlay'},backend:'cpu',sourceRegionDomain:domain},{file:h.evidence});assert.equal(whole.sourceRegionSourceSurface.id,'full');assert.deepEqual(whole.sourceRegionOrigin,[0,0]);assert.equal(whole.m2Result.width,12);assert.equal(whole.m2Result.height,10);assert.equal(whole.sourceRegionDomain.countIncluded,120);assert(whole.views.every(view=>view.sourceRegionDomain.fingerprint===domain.fingerprint&&view.sourceRegionOrigin[0]===0));assert.equal(h.log.find(item=>item[0]==='blob')[1],h.evidence);const view=whole.views.find(view=>view.view==='overlay');const rendered=await h.client.readTile({...view,ritaPresentation:{...view.ritaPresentation,threshold:1}},{x:0,y:0,w:12,h:10,step:1});assert.equal(rendered.width,12);assert.equal(h.log.filter(item=>item[0]==='display').at(-1)[1].surfaceId,'full');await h.state.toggle(true);const again=await h.client.run({id:'crop-again',operation:'m2.rita',params:{},backend:'cpu',sourceRegionDomain:(await compileOriginalSourceRegions(h.state.snapshot())).descriptor});assert.equal(again.sourceRegionSourceSurface.width,6);assert.notEqual(again.views[0].id,whole.views[0].id);}finally{await h.close();}});


test('CFA multi-zone UI client uses the distinct strict consumer and retains Original presentation until views retire',{timeout:4000},async()=>{const h=await fixture();try{await h.state.add('acquisition',{x0:9,y0:1,x1:11,y1:5});await h.state.add('exclusion',{x0:3,y0:2,x1:4,y1:3});const domain=(await compileOriginalSourceRegions(h.state.snapshot())).descriptor,result=await h.client.run({id:'contexts',operation:'m2.cfa',params:{block:32},backend:'cpu',sourceRegionDomain:domain});const call=h.log.find(x=>x[0]==='m2');assert.equal(call[2].purpose,'analysis-native-contexts');assert.equal(call[2].analysisContext,'native-cfa-contexts-only');assert.equal(h.log.find(x=>x[0]==='derive')[1].scientificConsumer,'m2.cfa');assert.equal(result.sourceRegionDomain.fingerprint,domain.fingerprint);assert.deepEqual(result.sourceRegionOrigin,[2,1]);assert.equal(result.views.length,3);for(const v of result.views)assert.equal((await h.client.readTile(v,{x:0,y:0,w:9,h:6,step:1})).width,9);assert.equal(h.analyzes,1);assert.equal(h.log.filter(x=>x[0]==='releaseSurface').length,0);await h.client.release();assert.equal(h.log.filter(x=>x[0]==='releaseSurface').length,1);assert.equal(h.budget.total(),0);}finally{await h.close();}
 assert.equal(h.log.filter(item=>item[0]==='retired').length,1);
});
