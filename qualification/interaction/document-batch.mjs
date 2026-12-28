// Only product vocabulary may leave the workspace. A filename or free-form
// error message is never a fallback reason, even when it resembles a code.
const codes=['MEMORY_LIMIT','GPU_UNAVAILABLE','GPU_FAILED','GPU_DEVICE_LOST',
  'DEVICE_LOST','GPU_MEMORY_LIMIT','OUT_OF_MEMORY','GPU_OUT_OF_MEMORY','GPU_ERROR',
  'WEBGPU_UNAVAILABLE','WEBGPU_FAILED','UNSUPPORTED','other'];
export const fallbackFields={
  from:['cpu','webgpu','wasm','mixed','auto','other'],
  to:['cpu','webgpu','wasm','mixed','other'],
  reason:codes,code:codes,
  policy:['complete-context-native-entropy-admission','native-scanlines-after-acknowledged-GPU-refusal','other']
};

// Playwright serializes this whole function into the isolated workspace.
// The normal UI owns import, selection, inference, rendering and disposal.
// Keep only ordinal provenance, counters and digests in the receipt.
export async function mountDocumentBatch(fields){
  const root='/wp-content/plugins/sherloq-browser/assets/';
  const {openWorkspace}=await import('./browser/proxy.mjs');
  const {observeRoute}=await import('./browser/backend.mjs');
  const {mountBatchUI}=await import(root+'batch-ui.js?v=0.35');
  const {createBatchRunner}=await import(root+'batch-runner.js?v=0.35');
  const {canReviewTextAmbiguity,scopeFingerprint,SCIENTIFIC_SCOPE_POLICY}=await import(root+'batch-scientific-preparation.js?v=0.33.2');
  const {rectanglePolygon,rectangleComplement,scientificScopeEnvelope}=await import(root+'batch-scope-geometry.js?v=0.33.2');
  const {assertBatchScientificScope}=await import(root+'batch-catalog.js?v=0.35');
  const imposed=new WeakMap();
  let ui,active,start;
  const times=new WeakMap(),retries=new WeakSet();
  function runnerFactory(options){
    return createBatchRunner({...options,onProgress(e){
      options.onProgress(e);
      if(e.phase==='tool'){active=e.run;start=performance.now();}
      if(e.phase==='cpu-retry'&&active)retries.add(active);
      if(e.phase==='pass-progress'&&active){
        times.set(active,Math.round(performance.now()-start));
        active=null;
      }
    }});
  }
  globalThis.labWorkspace=await openWorkspace({batchFactory:async options=>
    ui=await mountBatchUI({...options,runnerFactory})});
  const digest=async data=>Array.from(new Uint8Array(await crypto.subtle.digest(
    'SHA-256',new TextEncoder().encode(JSON.stringify(data)))),n=>n.toString(16).padStart(2,'0')).join('');
  const hash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v)?v:null;
  function reason(scope){
    if(!scope)return 'missing';
    if(scope.status==='ready')return 'ready';
    if(scope.status==='excluded')return 'excluded';
    if(canReviewTextAmbiguity(scope))return 'text-review';
    const warnings=scope.warnings??[];
    if(warnings.some(w=>w.code==='TEXT_ACQUISITION_AMBIGUITY'))return 'ambiguous';
    if(warnings.some(w=>w.code==='NO_IDENTIFIED_ACQUISITION'))return 'no-acquisition';
    if(warnings.some(w=>w.code==='TEXT_DETECTION_INCOMPLETE'))return 'text-incomplete';
    return 'review';
  }
  // Cloning tools receive polygon arrays in source-pixel coordinates. Compare
  // those arrays independently of detector metadata or the preparation ID.
  const geometry=(image,regions,excluded)=>Array.isArray(regions)&&Array.isArray(excluded)?
    digest([image.width,image.height,regions,excluded]):null;
  async function applyZones(files){
    // The host has already awaited import. A read-only thumbnail may start
    // between that check and this call, so guard processing and the actual
    // selection, without treating display work as a new import.
    if(ui.running)throw Error('Batch still preparing');
    const before=await inventory(files);
    const summary={requested:0,applied:0,automatic:before.selected,unmatched:[]};
    const byPixels=new Map();
    for(const [k,row] of before.records.entries()){
      if(!row.pixels||byPixels.has(row.pixels))throw Error('Ambiguous pixel identity');
      byPixels.set(row.pixels,k);
    }
    const prepared=[];
    for(const [d,file] of files.entries())for(const [i,z] of (file.zones??[]).entries()){
      const [page,pixels,width,height,x0,y0,x1,y1]=z;
      const document=d+1,index=i+1,k=byPixels.get(pixels),row=before.records[k];
      const refuse=reason=>summary.unmatched.push({document,index,reason});
      summary.requested++;
      if(!row||!row.places.some(([id,p])=>id===document&&p===page)){
        refuse('not-found');continue;
      }
      const image=ui.model.images[k],old=image.preparation,sourceSha256=image.sourceSha256;
      if(row.width!==width||row.height!==height){refuse('dimensions');continue;}
      if(!old||image.hash!==pixels||!hash(sourceSha256)||sourceSha256!==old.sourceSha256||
         (file.ext!=='pdf'&&file.sha256!==sourceSha256)||old.width!==width||old.height!==height||
         !hash(old.fingerprint)||old.fingerprint!==await scopeFingerprint(old)){
        refuse('source');continue;
      }
      // A test selection must never broaden an existing Original ceiling or
      // override an editorial decision. This route imports unmodified files.
      if(imposed.has(image)||old.manual||old.text?.review||old.sourceRegionDomain||old.sourceRegionCeiling||
         image.sourceRegionCeiling||image.originalSourceRegions||old.originalSourceRegions){
        refuse('protected-scope');continue;
      }
      const r={x0,y0,x1,y1},region={...r,polygon:rectanglePolygon(r),type:'unknown',label:'Qualification rectangle'};
      const regions=[region],excluded=rectangleComplement(regions,width,height);
      const envelope=scientificScopeEnvelope({regions,excluded,width,height,sourceSha256});
      if(!excluded.length||!envelope||envelope.countIncluded!==(x1-x0)*(y1-y0)){
        refuse('invalid-geometry');continue;
      }
      // Only the requested rectangle and its complement define this test.
      // No OCR proposal is silently treated as a human decision.
      const scope={...SCIENTIFIC_SCOPE_POLICY,version:'batch-qualification-rectangle-1',
        width,height,sourceSha256,status:'ready',family:'unknown',regions,searchRegions:[{...region}],
        excluded,envelope,models:{},warnings:[],text:{status:'complete',source:'qualification',
          detections:[],polygons:[],policy:'only-explicit-rectangle'},
        coverage:{acquisitions:'qualification',exhaustive:false},
        provenance:{actor:'qualification',previousFingerprint:old.fingerprint}};
      scope.fingerprint=await scopeFingerprint(scope);
      assertBatchScientificScope({...image,preparation:scope});
      prepared.push({image,scope,zone:{actor:'qualification',document,index,
        previousState:row.state,previousScope:row.scope}});
    }
    if(ui.running||JSON.stringify(before)!==JSON.stringify(await inventory(files))||ui.running)
      throw Error('Selection changed during annotation');
    for(const {image,scope,zone} of prepared){
      image.preparation=scope;image.family=scope.family;image.selected=true;
      imposed.set(image,zone);summary.applied++;
    }
    if(prepared.length)ui.refreshExperimentalTools();
    return summary;
  }
  async function inventory(files){
    const {images,studies,errors}=ui.model;
    // A decode error can leave an empty study. A PDF reader that could not
    // load can fail even before creating it. Never renumber later inputs.
    const failures=new Map(),ordinal=new Map(),refused=[];
    for(const {name} of errors)failures.set(name,(failures.get(name)??0)+1);
    const items=files.map((f,i)=>{
      const name=f.key+'.'+f.ext,s=studies[ordinal.size],missing=s?.name!==name;
      if(failures.has(name)){
        refused.push({document:i+1,errors:failures.get(name),missing});
        failures.delete(name);
      }else if(missing)throw Error('Missing document');
      if(missing)return [i+1,0,0];
      if(ordinal.has(s.id)||s.blob?.size!==f.size||s.kind!==(f.ext==='pdf'?'pdf':'image'))
        throw Error('Document order');
      ordinal.set(s.id,i+1);
      return [i+1,s.pages??0,0];
    });
    if(ordinal.size!==studies.length||failures.size)throw Error('Unbound document');
    const cards=new Map(Array.from(ui.dialog.querySelectorAll('.batch-image-card'),node=>
      [node.dataset.imageId,node.querySelector('label > input[type=checkbox]')]));
    const records=[];
    let selected=0,review=0,excluded=0,decodedPdf=0,embeddedJpeg=0;
    for(const image of images){
      const seen=new Set(),places=new Map(),scope=image.preparation;
      for(const o of image.occurrences){
        const id=ordinal.get(o.studyId),page=o.page??0,key=id+'/'+page;
        if(!seen.has(id)){items[id-1][2]++;seen.add(id);}
        if(!places.has(key))places.set(key,[id,page,0]);
        places.get(key)[2]++;
      }
      const state=reason(scope);
      if(scope?.text?.review?.actor==='human'||scope?.manual?.actor==='human'||
         cards.get(image.id)?.checked!==image.selected)throw Error('Unexpected selection');
      if(image.selected)selected++;
      if(state==='excluded')excluded++;
      else if(state!=='ready')review++;
      if(image.encoding==='embedded-jpeg')embeddedJpeg++;
      if(image.encoding==='pdf-decoded-png')decodedPdf++;
      // The digest covers the proposed zones, detections and original review
      // state. Do not copy polygons, OCR text, image bytes or display names.
      const polygons=(scope?.searchRegions??scope?.regions)?.map(r=>r.polygon??rectanglePolygon(r));
      if(image.selected&&(assertBatchScientificScope(image).fingerprint!==await scopeFingerprint(scope)||
         image.sourceSha256!==scope.sourceSha256))throw Error('Preparation identity changed');
      records.push({state,selected:image.selected,encoding:image.encoding,
        places:[...places.values()],width:image.width,height:image.height,
        pixels:hash(image.hash),scope:await digest(scope??null),
        preparation:hash(scope?.fingerprint),geometry:await geometry(image,polygons,scope?.excluded),
        ...(imposed.has(image)&&{zone:imposed.get(image)})});
    }
    return {items,records,images:images.length,selected,review,excluded,decodedPdf,embeddedJpeg,
      busy:ui.running,errors:errors.length,...(refused.length&&{refused})};
  }
  async function outputs(){
    const {images}=ui.model;
    const observed=images.flatMap((image,i)=>image.runs.map(async run=>{
      const route=observeRoute(run,image),signals=route.signals;
      // Sparse SIFT/ORB expose the completed pipeline's declared backend in
      // both metrics and provenance. Retain the source of the label. This
      // does not attest physical GPU activity.
      const label=signals.backend,match=label===signals.provenance?.backend;
      const confirmed=match&&['cpu','webgpu','hybrid','mixed'].includes(label);
      const reported=route.actual==='unknown'&&confirmed;
      const actual=reported?(label==='hybrid'?'mixed':label):route.actual;
      const source=reported?'metrics+provenance':route.source;
      const error=run.error?.code??run.exportError?.code;
      // observeRoute binds owner and field. Strip scalar copies of the reason
      // as well, so they cannot bypass the list used for structured details.
      for(const field of ['backendFallback','archiveFallback','archiveGpuFallback']){
        delete signals[field];
        if(signals.run)delete signals.run[field];
      }
      const fallbacks=(route.fallbacks??[]).map(({owner,field,...detail})=>{
        const record={owner,field};
        for(const [key,allowed] of Object.entries(fields)){
          if(key in detail)record[key]=allowed.includes(detail[key])?detail[key]:'other';
        }
        return record;
      });
      if(retries.has(run))fallbacks.push({owner:'runner',field:'cpu-retry',to:'cpu'});
      return {image:i+1,tool:run.toolId,status:run.status,actual,source,signals,
        fallback:fallbacks.length>0,...(fallbacks.length&&{fallbacks}),flagged:run.positive===true,
        preparation:hash(run.preparation?.fingerprint),
        geometry:await geometry(image,run.effectiveParams?.regions,run.effectiveParams?.excluded),
        ms:times.get(run)??null,
        ...(error&&{error:/^[A-Z0-9_]{1,72}$/.test(error)?error:'other'})};
    }));
    return Promise.all(observed);
  }
  // The result tab repeats import errors under each study. A tool error
  // with the same text must still count, even on a different study.
  function repeatedImportErrors(dialog){
    const cards=dialog.querySelectorAll('.batch-study-result > .batch-error');
    if(!cards.length)return 0;
    const pending=new Map(ui.model.studies.filter(s=>s.errors?.length).map(s=>[s.id,[...s.errors]]));
    let count=0;
    for(const node of cards){
      const messages=pending.get(node.parentElement.dataset.studyId);
      const index=messages?.indexOf(node.textContent)??-1;
      if(index<0)continue;
      messages.splice(index,1);
      count++;
    }
    return count;
  }
  globalThis.labDocuments={inventory,applyZones,outputs,repeatedImportErrors,busy:()=>ui.busy,
    ordinal:id=>ui.model.images.findIndex(i=>i.id===id)+1};
}

// Inspect the product's combined result in its own modal. A thumbnail, a
// hidden details row or a pending preview is not a displayed result.
export async function inspectResults(page,dialog,wait,ordinals,report){
  const cards=dialog.locator('.batch-image-result');
  const ids=await cards.evaluateAll(nodes=>nodes.map(n=>globalThis.labDocuments.ordinal(n.dataset.resultImage)));
  const panel=page.locator('dialog.batch-result-inspection[open]');
  report.views=[];
  const order=new Map(ids.map((id,i)=>[id,i]));
  for(const image of ordinals){
    const card=cards.nth(order.get(image)??-1);
    const show=card.locator('.batch-final-preview button.batch-primary');
    if(!order.has(image)||await show.count()!==1){
      report.views.push({image,error:'missing-view'});
      continue;
    }
    try{
      await show.click({timeout:8000});
      const ready=await wait('view',()=>page.evaluate(()=>{
        const panel=document.querySelector('dialog.batch-result-inspection[open]');
        const img=panel?.querySelector('img');
        if(panel?.querySelector('.batch-error'))return {error:'render-error'};
        if(!img?.src||!img.complete)return globalThis.labDocuments.busy()?
          {waitingFor:'rendering'}:{pending:true};
        return img.naturalWidth&&img.naturalHeight?{ready:true}:{error:'decode-error'};
      }));
      if(!ready.ready)report.views.push({image,error:ready.error??'view-unavailable'});
      else report.views.push({image,...await panel.evaluate(async panel=>{
        const img=panel.querySelector('img'),url=img.currentSrc;
        const frame=()=>new Promise(resolve=>requestAnimationFrame(resolve));
        const start=performance.now();
        try{await img.decode();}catch{return {error:'decode-error'};}
        await frame();await frame();
        const painted=performance.now();
        for(;;){
          const rect=img.getBoundingClientRect();
          const onTop=document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2);
          if(document.visibilityState!=='visible'||!panel.open||!img.isConnected||
             !img.complete||img.currentSrc!==url||!rect.width||!rect.height||
             !onTop?.closest('.batch-result-plane')?.contains(img)||
             (img.checkVisibility&&!img.checkVisibility({opacityProperty:true,visibilityProperty:true})))
            return {error:'not-visible'};
          const visibleMs=Math.floor(performance.now()-painted);
          if(visibleMs>=1000)return {width:img.naturalWidth,height:img.naturalHeight,
            visibleMs,decodeMs:Math.round(painted-start)};
          await frame();
        }
      })});
    }catch{
      report.views.push({image,error:'inspection-error'});
    }finally{
      if(await panel.count())await panel.locator('.batch-close').click({timeout:8000});
    }
  }
}
