import "../../runtime-context.js?v=0.33.3";
import {attachMicroGraphs} from './micro-cache.mjs';
// Seuls les graphes de microscopie épinglés partagent des sessions inactives.
// Un seul slot de comparaison par fournisseur. Le budget réserve séparément le
// tas WASM, le modèle actif et, pour WebGPU, les tampons d'exécution.
function planMicroSessions(budget,pins,form){
 if(!Number.isSafeInteger(budget.limit)||budget.limit<=0||budget.recovering)return null;
 const page=16*1024**2;
 const mobile=form==='tablet'||form==='phone';
 const ordinary=Math.min(10,Math.floor(budget.limit/(20*page)))*page;
 // Les neuf couches alternent avec dix graphes annexes. Une session libérée
 // peut laisser ses tampons dans l'arène ORT. Admettre toute la succession
 // seulement si le budget commun couvre ses deux réservations et sa marge.
 // Le pool porte la même réserve dans le tas WASM et dans le crédit GPU.
 // Les trois copies restent financées par ces deux enveloppes distinctes.
 // Chacune garde son plafond effectif, y compris à l'appel suivant.
 const perDomain=bytes=>Math.ceil(3*bytes/2);
 const models=mobile?Object.values(pins):[];
 const full=models.reduce((n,a)=>n+3*a.bytes,0);
 const domainBytes=models.reduce((n,a)=>n+perDomain(a.bytes),0);
 const packed=page*Math.ceil(domainBytes/page);
 // Pour le palier compact, chiffrer le plus gros modèle au repos. Chaque
 // tâche finance encore ses entrées, sa sortie et son espace de travail.
 const largest=models.reduce((n,a)=>Math.max(n,a.bytes),0);
 const minimum=page*Math.ceil((4*page+packed+2*largest)/page)+packed+3*largest+4*1024**2;
 const fits=(amount,cost)=>mobile&&ordinary<amount&&amount<=10*page&&8*amount<=budget.limit&&
   typeof budget.total==='function'&&cost<=budget.limit-budget.total()&&
   !['gpu','wasm','array-buffer'].some(k=>budget.isBackingUnderPressure?.(k));
 const allowance=fits(full,4*full)?full:fits(packed,minimum)?packed:ordinary;
 if(allowance<2*page)return null;
 const charges=new Set();
 const cost=name=>pins[name].bytes*3;
 const names=Object.keys(pins).filter(key=>!key.startsWith('micro/layer-'));
 let held=names.reduce((size,k)=>size+cost(k),0);
 if(held>allowance)return null;
 for(const name of names)charges.add(name);
 for(let i=0;i<9;i++){
  const name='micro/layer-'+i;
  if(held+cost(name)>allowance)break;
  held+=cost(name);charges.add(name);
 }
 if(!charges.has('micro/layer-0'))return null;
 // On mobile, fund the verified graphs actually used by this pool. A
 // theoretical assignment depth must not evict a repeatedly loaded layer.
 const selected={webgpu:new Map(),wasm:new Map()};
 return Object.freeze({
  bytes:allowance,ordinary,domainBytes,
  // La forme et la précision de la session restent celles du modèle livré.
  select(name,asset,provider,limit){
   const pin=Object.hasOwn(pins,name)&&pins[name];
   if(!pin||!asset||asset.bytes!==pin.bytes||asset.sha256!==pin.sha256||
      asset.graphTransform!==undefined||asset.graphOptimizationLevel!==undefined||
      asset.preferredLayout!==undefined||asset.preferredOutputLocation!==undefined||
      asset.alikedNativeRuntimePolicy!==undefined)return;
   if(mobile&&(provider==='webgpu'||provider==='wasm')){
    // Never carry the full plan's retention decisions into a smaller worker.
    const gpu=provider==='webgpu';
    const ceiling=limit??(gpu?allowance:Math.floor(2*ordinary/3));
    const tiers=selected[provider];
    if(!tiers.has(ceiling))tiers.set(ceiling,{seen:new Set(),used:0});
    const tier=tiers.get(ceiling);
    const bytes=gpu?perDomain(pin.bytes):pin.bytes*2;
    if(!tier.seen.has(name)&&tier.used+bytes<=ceiling){
     tier.used+=bytes;tier.seen.add(name);
    }
    return {keep:tier.seen.has(name),charge:bytes};
   }
   return {keep:charges.has(name)};
  }
 });
}

export function configureForgeryscopePool(pool,budget,assets){
 const graphs=attachMicroGraphs(budget,{"micro/layer-0":{"sha256":"ea31e5dd4930ceec4e39fe2a05d8b20aca770d74b2aa1bee39c113425c745875","bytes":5317069},"micro/layer-1":{"sha256":"4211606975952c558acf6a12cb09273dbf63c02e2e89b3f95806c9769f7e0cc5","bytes":5317069},"micro/layer-2":{"sha256":"4b9221a122d8868db1ba213f610c4c42e66a7898cf3dcdbd5e2e572c1f8c04cd","bytes":5317069},"micro/layer-3":{"sha256":"67fcf7a8fcfad10b95be5a77c7d3f8aa806855334ff7267083f8009226b884e9","bytes":5317069},"micro/layer-4":{"sha256":"cdb997f059836ead9b80a03759b1f23a7c845648d02032ba5fca286161084ec4","bytes":5317069},"micro/layer-5":{"sha256":"a92758e6aee41ae8e18137095c04134d8d0fba0bd3b9992c19755222b58ed659","bytes":5317069},"micro/layer-6":{"sha256":"4b7525bb586ab7b56c5778689c0328f6c2b1c7fcad264a3cc9255fb1b99f866b","bytes":5317069},"micro/layer-7":{"sha256":"ac925cc32dc8d28248d068c7a6079514c669fd70ac02ee14135f52494540e11e","bytes":5317069},"micro/layer-8":{"sha256":"0913632cc3d2ccdbeef4601994685b6397841b107f6b5a9c13e09f5705e4d3a3","bytes":5296197}},9);
 pool.microGraphs=graphs;
 
 const policy=planMicroSessions(budget,{"micro/initial":{"bytes":180836,"sha256":"d5bad5570575256f14d319fb22d0239921c03e0dc490299d13817d3a2f8c4b11"},"micro/layer-0":{"bytes":5317069,"sha256":"ea31e5dd4930ceec4e39fe2a05d8b20aca770d74b2aa1bee39c113425c745875"},"micro/assignment-0":{"bytes":304731,"sha256":"593bcb4df3685cb8300771a34530d2d1db5fc56fba9b5aa2d473cca5c7db8329"},"micro/layer-1":{"bytes":5317069,"sha256":"4211606975952c558acf6a12cb09273dbf63c02e2e89b3f95806c9769f7e0cc5"},"micro/assignment-1":{"bytes":304731,"sha256":"27c2e8283c31aa54921a6bd19999eb5ad474568ac02ca87e17611fe81303f138"},"micro/layer-2":{"bytes":5317069,"sha256":"4b9221a122d8868db1ba213f610c4c42e66a7898cf3dcdbd5e2e572c1f8c04cd"},"micro/assignment-2":{"bytes":304731,"sha256":"0aef8167e2e8cf79a2e4303d9748b6cbb776c64d5cc83db269e5fa3f60f48345"},"micro/layer-3":{"bytes":5317069,"sha256":"67fcf7a8fcfad10b95be5a77c7d3f8aa806855334ff7267083f8009226b884e9"},"micro/assignment-3":{"bytes":304731,"sha256":"3811ce82a817b5ac7f1f32c52dc9033ea6cfe30b89e4accf9df32a8039cda8d0"},"micro/layer-4":{"bytes":5317069,"sha256":"cdb997f059836ead9b80a03759b1f23a7c845648d02032ba5fca286161084ec4"},"micro/assignment-4":{"bytes":304731,"sha256":"d99d4fa75d6de8ad69dbe8509b44e42e6ee2c357c966f3465b6c4998ca187374"},"micro/layer-5":{"bytes":5317069,"sha256":"a92758e6aee41ae8e18137095c04134d8d0fba0bd3b9992c19755222b58ed659"},"micro/assignment-5":{"bytes":304731,"sha256":"12fac3a82b96085684a97f2f708e54f5f72d2a0f0536bad80b7046c72f096a60"},"micro/layer-6":{"bytes":5317069,"sha256":"4b7525bb586ab7b56c5778689c0328f6c2b1c7fcad264a3cc9255fb1b99f866b"},"micro/assignment-6":{"bytes":304731,"sha256":"6afdee4c26c66850f434542c65a865264316f3ebb2aa32412ea3e6b93fd8129c"},"micro/layer-7":{"bytes":5317069,"sha256":"ac925cc32dc8d28248d068c7a6079514c669fd70ac02ee14135f52494540e11e"},"micro/assignment-7":{"bytes":304731,"sha256":"c0c973a9d90757fd298477f3c530d38a78c75fd4ce9364e2c7eb6669c47f7ef7"},"micro/layer-8":{"bytes":5296197,"sha256":"0913632cc3d2ccdbeef4601994685b6397841b107f6b5a9c13e09f5705e4d3a3"},"micro/assignment-8":{"bytes":304731,"sha256":"393c5a84cb40b381e1fc2003db984c354ac9887326930a702919eb48204048ef"}},pool.profile?.workingSet?.form);
 if(policy){pool.microSessionPlan=policy;pool.modelCacheBytes=policy.bytes;}

 return graphs;
}
import {createForgeryscopeSourceAnalyzer,retireForgeryscopeOwners} from './forgeryscope-source-analyzer.js';
import {Budget} from './cache.js';
import {resolveComputeProfile} from './profiles.js';
import {NeuralGraphPool} from './neural-graph-pool.js';
import {ForgeryscopePreparation} from './forgeryscope-preparation.js';
import {ForgeryscopeNetworks} from './forgeryscope-networks.js';
import {analyzeForgeryscope} from './forgeryscope-pipeline.js';
import {createForgeryscopeSift} from './forgeryscope-sift.js';
import {forgeryscopeNpz} from './npz.js';
import {EngineError,checkAbort,requireValue} from './errors.js';
const sizeOf=value=>ArrayBuffer.isView(value)?value.byteLength:Array.isArray(value)?value.reduce((n,v)=>n+sizeOf(v),0):value&&typeof value==='object'?Object.entries(value).reduce((n,[k,v])=>n+k.length*2+sizeOf(v),0):typeof value==='string'?value.length*2:8;

/** Explicit component API. Numerical qualification stays separate from model
 * availability; the common public operation registry is not changed here.
 */
export function createForgeryscopeAnalyzer({assets,alikedSegments,runtimes,preparationFactory,sift,siftFactory,siftIdentity,budget,computeProfile='aggressive',resourceHints}={}){
  runtimes=structuredClone(runtimes);assets=structuredClone({...assets,...alikedSegments?.assets});const configuration=JSON.stringify([assets,runtimes]);
  const profile=resolveComputeProfile(computeProfile,resourceHints);budget??=new Budget(profile.memoryBudgetBytes);
  let microGraphs,pool,preparation,ownSift;
  try{
  pool=new NeuralGraphPool(budget,profile,{assets,runtimes,resourceOwner:'forgeryscope'}),preparation=new ForgeryscopePreparation(budget,preparationFactory);
  microGraphs=configureForgeryscopePool(pool,budget,assets);
  ownSift=!sift&&!!siftFactory;if(ownSift)sift=createForgeryscopeSift({budget,pool,factory:siftFactory,identity:siftIdentity,profile});
  const networks=new ForgeryscopeNetworks({pool,preparation,budget,assets,sift,alikedSegments:!!alikedSegments});
  const identities=Object.entries(assets).map(([k,v])=>[k,v.sha256]).sort((a,b)=>a[0].localeCompare(b[0]));let busy=false,disposed=false,activeAbort,analysisDone,disposal;const keys=new Set();
  const sourceAnalyzer=createForgeryscopeSourceAnalyzer({networks,budget,pool,identities});
  async function preparePanels(image,options){
    let window,hashLease,resultLease,failure,digest=image.sha256;const segmented=!!image.surface;
    try{
      const dimensions=segmented?image.surface.descriptor:image,{width,height}=dimensions;
      requireValue([width,height].every(x=>Number.isSafeInteger(x)&&x>0),'Invalid panel preparation dimensions.');
      if(segmented)window=await image.surface.readWindow({x:0,y:0,width,height},{signal:options.signal});
      const pixels=segmented?window.pixels:image;
      requireValue(pixels.data instanceof Uint8Array&&pixels.data.length===width*height*3,'Panel preparation requires original RGB8.');
      if(!segmented){hashLease=budget.reserve(pixels.data.byteLength);try{digest=[...new Uint8Array(await crypto.subtle.digest('SHA-256',pixels.data))].map(x=>x.toString(16).padStart(2,'0')).join('');}finally{hashLease();hashLease=null;}}
      checkAbort(options.signal);options.onProgress?.({phase:'classifying-panels',completed:0,total:1,fraction:0});
      const detected=await networks.classifyPanels({...pixels,sha256:digest},options),asset=assets.yolo_panel_extractor;
      const preparation={schema:'sherloq.scientific-preparation/panels/1',stage:'forgeryscope-yolo-panels',coordinates:'original-pixels',rectangleFormat:'x-y-right-bottom',width,height,status:detected.panels.length?'detected-panels':'needs-review',uncertain:!detected.panels.length||detected.panels.some(panel=>panel.policyHint==='needs-review'),panels:detected.panels,classes:structuredClone(asset.classes),unknown:{exhaustive:false,remainderPolicy:'needs-review',reason:'The panel detector is limited to its trained classes; undetected areas are not classified.'},detector:{model:'yolo_panel_extractor',sha256:asset.sha256,checkpointSha256:asset.checkpointSha256??null,confidenceThreshold:.7,iouThreshold:.4,side:640,stride:32,provider:'wasm',cpuRequired:true,requestedBackend:options.backend??'auto'},cache:{detection:detected.cacheHit},fullAnalysisExecuted:false};
      const metadata={prepareOnly:true,preparation},provenance={...(segmented?{originalSourceSha256:digest}:{sourceRGBSha256:digest}),models:[['yolo_panel_extractor',asset.sha256]],coordinates:'original-pixels',detectorOnly:true};
      options.onProgress?.({phase:'classifying-panels',completed:1,total:1,fraction:1});checkAbort(options.signal);
      const ownedWindow=window;window=null;await ownedWindow?.release();checkAbort(options.signal);
      resultLease=budget.reserve(sizeOf(metadata)+sizeOf(provenance));
      let released=false;return {width,height,metadata,provenance,metrics:{cache:{panelDetection:detected.cacheHit},memory:budget.snapshot(),preflightExecutions:0,detectorOnly:true},release(){if(released)return;released=true;resultLease();}};
    }catch(error){failure=error;await retireForgeryscopeOwners([()=>resultLease?.()],{primary:error});throw error;}finally{await retireForgeryscopeOwners([()=>window?.release(),()=>hashLease?.()],failure?{primary:failure}:{});}
  }
  let retirementFailed=false;
  const api={
    async analyze(image,params={},options={}){
      if(disposed)throw new EngineError('DISPOSED','Forgeryscope analyzer disposed.');
      if(busy)throw new EngineError('BUSY','Forgeryscope analysis is already running.');busy=true;let finish;analysisDone=new Promise(resolve=>finish=resolve);
      let internal,release,cacheLease,failure;const controller=new AbortController(),abort=()=>controller.abort();activeAbort=controller;
      const userSignal=options.signal;userSignal?.addEventListener('abort',abort,{once:true});if(userSignal?.aborted)controller.abort();options={...options,signal:controller.signal,onProgress:microGraphs.observe(options.onProgress)};
      try{
        checkAbort(options.signal);
        if(params.prepareOnly===true)return await preparePanels(image,options);
        if(image.surface)return await sourceAnalyzer.analyze(image,params,options);
        const hashLease=budget.reserve(image.data.byteLength);let digest;
        try{digest=[...new Uint8Array(await crypto.subtle.digest('SHA-256',image.data))].map(x=>x.toString(16).padStart(2,'0')).join('');}finally{hashLease();}
        const key='m2/forgeryscope/'+JSON.stringify([image.width,image.height,digest,params,options.backend??params.backend??'auto',identities,sift?.identity??null,configuration]);
        checkAbort(options.signal);let stored=budget.get(key)?.value,cached=!!stored;if(cached)cacheLease=budget.reserve(sizeOf(stored));
        if(!stored){
          internal=await analyzeForgeryscope({...image,sha256:digest},{...params,...options,networks,budget,pool});
          const {release:_,...value}=internal;stored=value;
        }
        const bytes=sizeOf(stored);release=budget.reserve(bytes);
        const result=structuredClone(stored);checkAbort(options.signal);
        if(!cached){internal.release();internal=null;budget.put(key,{value:stored,byteLength:bytes});keys.add(key);}
        return {...result,width:image.width,height:image.height,provenance:{sourceRGBSha256:digest,models:identities,publicPipeline:true,competitionEnsemble:false},metrics:{cache:{result:cached,microGraphs:microGraphs.snapshot()},memory:budget.snapshot(),preflightExecutions:0},release};
      }catch(e){failure=e;await retireForgeryscopeOwners([()=>release?.()],{primary:e});throw e;}finally{try{await retireForgeryscopeOwners([()=>cacheLease?.(),()=>internal?.release()],failure?{primary:failure}:{});}finally{busy=false;activeAbort=null;analysisDone=null;userSignal?.removeEventListener('abort',abort);finish();}}
    },
    exportNpz(result){const bound=Object.values(result).reduce((n,v)=>n+(ArrayBuffer.isView(v)?v.byteLength:0),65536)+16*(sizeOf(result.metadata)+sizeOf(result.provenance)),release=budget.reserve(bound);try{return {...forgeryscopeNpz(result,bound),release};}catch(e){release();throw e;}},
    // Called by the M2 host only after all published owners have retired.
    // Preserve funded instances, never external extractors or reusable feeds.
    async retireResultsForReuse(){
      if(disposed||busy||retirementFailed||networks.disposed||preparation.disposed||
         preparation.busy||preparation.pending||preparation.controller||
         networks.alikedOwners.size||networks.failedAlikedOwners.size||
         microGraphs.snapshot().pendingBytes||pool.disposed||pool.slots.some(s=>s.busy||s.retiring||s.retirementState||s.operation))
        return {reusable:false,reason:'retained-work'};
      if(sift&&!ownSift)return {reusable:false,reason:'unverified-owner'};
      busy=true;let finish;analysisDone=new Promise(resolve=>finish=resolve);
      try{
        const pressure=pool.cpuOnly||pool.cpuGraphs?.size||budget.recovering||budget.total()>budget.limit||
          ['array-buffer','wasm','gpu'].some(k=>budget.isBackingUnderPressure(k));
        const stale=pool.slots.filter(s=>s.reusableBytes||Object.keys(s.reusableInputs??{}).length);
        await retireForgeryscopeOwners([
          ()=>sourceAnalyzer.clearCache(),()=>networks.clearDetectionCache(),
          ...Array.from(keys,key=>()=>budget.remove(key)),()=>keys.clear(),()=>microGraphs.clear(),
          ...pressure?[()=>pool.clearGracefully()]:stale.map(slot=>()=>pool.dropGracefully(slot))
        ]);
        return {reusable:!disposed&&!microGraphs.snapshot().residentBytes};
      }catch(error){retirementFailed=true;throw error;}
      finally{busy=false;analysisDone=null;finish();}
    },
    async releaseIdleGpu(){
      if(busy||disposed||!['tablet','phone'].includes(profile.workingSet?.form))return;
      const idle=pool.slots.filter(s=>!s.busy&&s.provider==='webgpu');
      await retireForgeryscopeOwners(idle.map(s=>()=>pool.dropGracefully(s)));
    },
    async clearCache(){await retireForgeryscopeOwners([()=>microGraphs.clear(),()=>sourceAnalyzer.clearCache(),()=>networks.clearDetectionCache(),...Array.from(keys,key=>()=>budget.remove(key)),()=>keys.clear(),()=>pool.clearGracefully(),()=>preparation.clear(),()=>ownSift?sift.clearCache?.():undefined]);},
    dispose(){if(disposal)return disposal;disposed=true;activeAbort?.abort();const done=analysisDone;const task=(async()=>{await done;await networks.dispose();await retireForgeryscopeOwners([()=>api.clearCache(),()=>microGraphs.dispose(),()=>pool.disposeGracefully(),()=>preparation.dispose(),()=>ownSift?sift.dispose():undefined]);})();disposal=task;void task.catch(()=>{if(disposal===task)disposal=null;});return task;},
    memory(){return budget.snapshot();}
  };return api;
  }catch(error){
   if(ownSift)sift?.dispose?.();
   preparation?.dispose();pool?.dispose();microGraphs?.dispose();throw error;
  }
}
