// Playwright host. The instrument owns the isolated page and the final close.
// The two Files, identifiers and unfiltered reports stay inside that page.
import {untilSignal,reading,finishPending} from './sampling.mjs';
import {startOperation,chooseOperation} from './open-ui.mjs';
const schema='sherloq.comparison-pair/1',scenario='comparison-pair';
const local=/^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}\/lab\/(?:\?sherloqSession=[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})?$/;

// Serialized by Playwright. Never read a product output, a path or a file chooser.
async function install(url,doubles){
  const ws=globalThis.labWorkspace,docs=ws?.state?.documents,id='comparison.image';
  const here=()=>self===top&&location.href===url&&globalThis.labWorkspace===ws&&ws.state.documents===docs;
  if(!ws||!here()||ws.state.language!=='fr'||ws.state.layout!=='tabs'||docs?.size!==0)
    return {reason:'workspace'};
  const {makeInputs,hashFile,sha}=doubles??await import('./browser/inputs.mjs');
  const {observeRoute}=doubles??await import('./browser/backend.mjs');
  const pair=await makeInputs({fixture:'aligned-edit',sizeMP:1,seed:112,config:id});
  const file=pair?.files?.[0],reference=pair?.reference;
  if(pair?.files?.length!==1||!pair.truth?.synthetic||[file,reference].some(f=>
      f?.type!=='image/png'||!f.size||f.size>8*1024**2))return {reason:'fixture'};
  const sourceSha256=pair.hashes[0],referenceSha256=await hashFile(reference);
  if(!here()||docs.size||sourceSha256===referenceSha256||sourceSha256!==await hashFile(file))
    return {reason:'fixture'};
  // Browsers need not encode an identical raster as identical PNG bytes.
  // This independent input read only describes what the canvas decoder saw.
  // The product may import with another decoder. Never inhibit the experiment.
  async function pixels(input){
    let bitmap,canvas;
    try{
      if(doubles)return await doubles.readPixels(input);
      if(typeof createImageBitmap!=='function')return {signal:'unavailable'};
      bitmap=await createImageBitmap(input);
      if(bitmap.width!==1000||bitmap.height!==1000)
        return {signal:'shape',width:bitmap.width,height:bitmap.height};
      canvas=document.createElement('canvas');
      canvas.width=bitmap.width;canvas.height=bitmap.height;
      const ctx=canvas.getContext('2d',{colorSpace:'srgb',willReadFrequently:true});
      if(!ctx)return {signal:'unavailable'};
      ctx.drawImage(bitmap,0,0);
      const rgba=ctx.getImageData(0,0,bitmap.width,bitmap.height);
      return {signal:'read',sha256:await sha(rgba.data),bytes:rgba.data.byteLength};
    }catch(error){
      return {signal:'error',name:['NotSupportedError','InvalidStateError','SecurityError',
        'TypeError','RangeError'].includes(error?.name)?error.name:'other'};
    }finally{
      bitmap?.close?.();
      if(canvas)canvas.width=canvas.height=1;
    }
  }
  const meta={sourceSha256,referenceSha256,fixture:'aligned-edit',seed:112,
    width:pair.truth.width,height:pair.truth.height,
    pixels:{format:'bitmap-canvas-srgb-rgba8',source:await pixels(file),reference:await pixels(reference)}};
  const shown=e=>!!e&&!e.hidden&&e.getClientRects().length>0&&getComputedStyle(e).visibility==='visible'&&
    (!e.checkVisibility||e.checkVisibility());
  const current=r=>!!r&&!r.closed&&ws.state.active===r.id&&shown(r.element)&&
    r.tab?.querySelector('[role="tab"]')?.getAttribute('aria-selected')==='true';
  const owner=r=>{
    const a=r?.controller?.input();
    return a?.file===file&&a.hash===sourceSha256&&a.source?.width===1000&&a.source?.height===1000;
  };
  const views=['normal','difference','ssim','butter'];
  const choice=value=>views.includes(value)?value:null;
  const selected=()=>views.find(v=>JSON.stringify(v)===selector?.value)??null;
  const member=v=>typeof v==='string'&&v.length>0&&v.length<256;
  const identity=h=>!member(h)?null:h===sourceSha256?'source':h===referenceSha256?'reference':'other';
  const num=n=>Number.isFinite(n)&&n>=0&&n<=Number.MAX_SAFE_INTEGER?n:null;
  let original,panel,ctrl,root,field,selector,attached,priorId,priorReference,cancel;
  const input='input[type="file"][data-attachment="reference"]';
  const bound=()=>here()&&docs.size===2&&docs.get('original')===original&&docs.get(id)===panel&&
    owner(original)&&owner(panel)&&current(panel)&&panel.controller===ctrl&&panel.panel.shadowRoot===root&&
    !!ctrl.input().imageId&&ctrl.input().imageId===original.controller.input().imageId;
  const control=()=>bound()&&root.querySelectorAll(input).length===1&&root.querySelector(input)===field;
  const paired=()=>control()&&!!attached&&field.files?.length===1&&field.files[0]===attached;
  const selectable=()=>paired()&&!!selector&&selector===root.getElementById('tool-param-view')&&
    selector.tagName==='SELECT'&&shown(selector)&&!selector.disabled;
  const active=s=>!!(s.busy||ctrl.busy||panel.loading||ctrl.importing||s.sherloqScheduling?.active||
    s.sherloqScheduling?.pending);
  const free=()=>!active(ctrl.snapshot())&&!ctrl.previewPreparationBusy&&!ctrl.snapshot().previewPending;
  let changes=0,attachmentEvents=0;
  const changed=()=>{changes++;},fileChanged=()=>{attachmentEvents++;};
  async function open(){
    if(!here()||docs.size)return {bound:false};
    await ws.openImage(file,{requestedTool:id});
    original=docs.get('original');panel=docs.get(id);ctrl=panel?.controller;root=panel?.panel?.shadowRoot;
    if(!ctrl||!root||!bound())return {bound:false,documents:docs.size,loading:!!panel?.loading,error:!!panel?.error};
    const controls=root.querySelectorAll(input);
    field=controls.length===1?controls[0]:null;
    selector=root.getElementById('tool-param-view');
    const options=Array.from(selector?.options??[],o=>o.value);
    return {bound:true,documents:docs.size,fields:controls.length,enabled:!!field&&!field.disabled,
      multiple:field?.multiple??null,files:field?.files?.length??null,view:selected(),
      ssim:options.filter(v=>v==='"ssim"').length,hasReport:ctrl.snapshot().hasReport===true};
  }
  async function attach(){
    if(!control()||!field||field.disabled||field.multiple||field.files?.length!==0)return {available:false};
    field.addEventListener('change',fileChanged);
    selector?.addEventListener('change',changed);
    const data=new DataTransfer();
    data.items.add(reference);
    field.files=data.files;
    attached=field.files[0];
    const role=attached?identity(await hashFile(attached)):null;
    if(!paired()||role!=='reference')return {available:true,role,attached:false};
    // The product reads input.files[0] in its own change handler and schedules
    // calculation. A separate task-run click could queue a duplicate prediction.
    field.dispatchEvent(new Event('input',{bubbles:true,composed:true}));
    if(!paired())return {available:true,role,attached:false};
    field.dispatchEvent(new Event('change',{bubbles:true}));
    return {available:true,role,attached:paired(),events:attachmentEvents,files:field.files.length};
  }
  function report(){
    const text=root.getElementById('provenance')?.textContent;
    if(!text)return {read:'absent'};
    if(text.length>1024*1024)return {read:'limit'};
    try{
      const data=JSON.parse(text);
      if(!data||typeof data!=='object'||Array.isArray(data))return {read:'unreadable'};
      return {read:'json',data};
    }catch{return {read:'unreadable'};}
  }
  function describe(view,body){
    const raw=body.data,run=raw?.ui?.failedAttempt??raw,p=run?.provenance,params=p?.params;
    const refs=p?.references,ref=Array.isArray(refs)&&refs.length===1?refs[0]:null;
    const rid=params?.referenceImageId;
    const error=run?.error;
    const info={read:body.read,failedAttempt:!!raw?.ui?.failedAttempt,error:!!error,
      code:typeof error?.code==='string'&&/^[A-Z][A-Z_0-9]{0,55}$/.test(error.code)?error.code:null,
      status:['ok','partial','error','failed','unsupported','cancelled'].includes(run?.status)?run.status:null,
      operation:run?.operation===id?id:null,source:identity(p?.originalSha256??run?.originalSha256),
      references:Array.isArray(refs)?refs.length:null,reference:identity(ref?.originalSha256),
      referenceBound:member(rid)&&ref?.imageId===rid,
      reusedReference:priorReference==null?null:member(rid)&&priorReference===rid,
      identified:member(run?.id),newTask:member(run?.id)&&run.id!==priorId,
      view:choice(params?.view),totalMs:num(run?.metrics?.totalMs),
      backend:['cpu','webgpu','mixed','wasm','auto'].includes(p?.backend)?p.backend:null};
    if(member(run?.id))priorId=run.id;
    if(member(rid))priorReference=rid;
    return {requested:view,report:info,route:run?observeRoute(run):null};
  }
  // Wait for a publication or an error. Re-evaluate the controller even if
  // only JS flags change. Each sample has an independent bounded lifetime.
  function watch({view,interval}){
    return new Promise((resolve,reject)=>{
      const start=performance.now();
      let timer,observer,busy=false,low=null,peak=null;
      function stop(){clearTimeout(timer);observer?.disconnect();cancel=null;}
      cancel=()=>{stop();reject(Error());};
      function check(){
        try{
          clearTimeout(timer);
          if(!paired()){stop();return resolve({signal:'ownership',paired:false});}
          const s=ctrl.snapshot(),run=active(s);
          busy||=run;
          if(Number.isFinite(s.progress)&&s.progress>=0&&s.progress<=1){
            low=Math.min(low??1,s.progress);peak=Math.max(peak??0,s.progress);
          }
          const remaining=interval-(performance.now()-start);
          let body,signal;
          if(!run&&!ctrl.previewPreparationBusy){
            body=report();
            const r=body.data;
            if(panel.error||/^(erreur\b|annul|échec|analyse suspendue)/i.test(s.status??'')||
               r?.error||r?.ui?.failedAttempt)signal='error';
            else if(/cliquez sur calculer/i.test(s.status??''))signal='manual';
            else if(!s.previewPending)signal=s.hasReport||s.hasResult?
              (priorId&&r?.id===priorId?'stale':'publication'):'idle';
          }
          if(!signal&&remaining>0){timer=setTimeout(check,Math.min(150,remaining));return;}
          signal??='sample';
          const observed={signal,paired:true,view:selected(),changes,attachmentEvents,busy,low,peak,
            progress:num(s.progress),
            running:run,preparing:!!ctrl.previewPreparationBusy,pending:!!s.previewPending,
            hasResult:s.hasResult===true,hasReport:s.hasReport===true};
          if(signal!=='sample')Object.assign(observed,describe(view,body??report()));
          stop();resolve(observed);
        }catch(error){stop();reject(error);}
      }
      observer=new MutationObserver(check);
      for(const key of ['status','progress','provenance']){
        const node=root?.getElementById(key);
        if(node)observer.observe(node,{subtree:true,childList:true,attributes:true,characterData:true});
      }
      check();
    });
  }
  function viewControl(){
    if(!selectable()||!free()||ctrl.previewPreparationBusy||ctrl.snapshot().previewPending)return null;
    const options=Array.from(selector.options).filter(o=>o.value==='"ssim"'&&!o.disabled);
    return options.length===1&&selected()!=='ssim'?selector:null;
  }
  function closing(){
    if(!bound()||!free()||ctrl.previewPreparationBusy)return false;
    return panel.tab?.querySelector('.tab-close')??null;
  }
  function after(){
    return {local:here(),documents:docs.size,present:docs.has(id),original:current(original),
      source:docs.get('original')===original&&owner(original),closed:panel?.closed===true};
  }
  function dispose(){
    cancel?.();field?.removeEventListener('change',fileChanged);selector?.removeEventListener('change',changed);
  }
  return {meta,open,attach,watch,viewControl,closing,after,dispose,ownedPanel:()=>bound()?panel:null};
}

export async function comparisonPair(page,progress=async()=>{},options={}){
  const doc={schema,scenario,status:'failed',step:'start',reason:null,facts:[]};
  const url=page.url();
  if(!local.test(url)||Number(url.split(':')[2].split('/')[0])>65535)
    return {...doc,status:'excluded',reason:'not-local'};
  let handle,reason='setup';
  function guard(){
    if(page.isClosed?.()||page.url()!==url){reason='address';throw Error();}
  }
  async function note(step,values={}){
    doc.step=step;doc.facts.push({step,values});reason='progress';
    await progress(step,values);
  }
  async function act(key){
    guard();reason=key;
    const h=await handle.evaluateHandle((r,key)=>r[key](),key);
    try{
      const element=h.asElement();
      if(!element)return false;
      guard();
      if(key==='viewControl')await chooseOperation(element,'"ssim"',4200);
      else await startOperation(element,4200);
      return true;
    }finally{await h.dispose();}
  }
  async function observe(view){
    const start=performance.now();
    const event=await untilSignal(async()=>{
      guard();reason='watch';
      const state=await handle.evaluate((r,args)=>r.watch(args),{view,interval:10000});
      return {...state,ms:performance.now()-start};
    },info=>note(view+'-sample',info),4);
    if(event.route){doc.route=event.route;doc.routeView=view;}
    await note(view,event);
    return event;
  }
  try{
    await note('start');guard();reason='setup';
    handle=await page.evaluateHandle(install,url);
    const setup=await handle.evaluate(r=>({reason:r.reason,meta:r.meta}));
    if(setup.reason)return {...doc,status:'excluded',reason:setup.reason};
    Object.assign(doc,setup.meta);
    await note('open',setup.meta);guard();reason='open';
    const panel=await handle.evaluate(r=>r.open());
    await note('panel',panel);
    if(panel.bound&&panel.enabled&&panel.files===0){
      await note('attach');guard();reason='attach';
      const item=await handle.evaluate(r=>r.attach());
      await note('attached',item);
      if(item.attached){
        await note('normal-watch');
        const first=await observe('normal');
        if(first.paired&&!first.running&&['publication','error'].includes(first.signal)){
          await note('ssim-select');
          if(await act('viewControl')){await note('ssim-watch');await observe('ssim');}
          else await note('ssim-unavailable');
        }
      }
    }
    await note('close');
    if(await act('closing')){
      guard();reason='close';
      await note('closed',await handle.evaluate(r=>r.after()));
    }else await note('close-unavailable');
    doc.status='finished';
  }catch{doc.reason=reason;}
  finally{
    if(handle){
      await finishPending(handle,doc);
      try{await handle.evaluate(r=>r.dispose?.());}
      catch{doc.status='failed';doc.reason??='cleanup';}
      try{await handle.dispose();}
      catch{doc.status='failed';doc.reason??='dispose';}
    }
  }
  return doc;
}

// Receiver only. Check both provenance identities and the effective view.
// Neither a route label nor a structural receipt qualifies SSIM numerically.
export function verifyComparisonPair(doc){
  try{
    if(doc?.schema!==schema||doc.scenario!==scenario||!['passed','finished'].includes(doc.status)||
      doc.reason!==null||doc.step!=='closed'||!Array.isArray(doc.facts)||doc.facts.length>48)return false;
    let i=0;
    const take=step=>{
      const item=doc.facts[i++];
      if(item?.step!==step||typeof item.values!=='object'||!item.values)throw Error();
      return reading(item.values);
    };
    const ensure=ok=>{if(!ok)throw Error();};
    take('start');
    const meta=take('open');
    for(const k of ['sourceSha256','referenceSha256'])ensure(typeof doc[k]==='string'&&/^[a-f0-9]{64}$/.test(doc[k])&&meta[k]===doc[k]);
    // Older reports have only the hashes of the encoded files.
    if('pixels' in doc||'pixels' in meta){
      ensure(doc.pixels?.format==='bitmap-canvas-srgb-rgba8'&&meta.pixels?.format===doc.pixels.format);
      for(const k of ['source','reference']){
        const a=doc.pixels[k],b=meta.pixels[k];
        ensure(a&&b&&['read','unavailable','shape','error'].includes(a.signal)&&
          ['signal','name','width','height','bytes','sha256'].every(field=>a[field]===b[field]));
        if(a.signal==='read')ensure(a.bytes===4000000&&typeof a.sha256==='string'&&/^[a-f0-9]{64}$/.test(a.sha256));
        else ensure(a.bytes===undefined&&a.sha256===undefined);
      }
    }
    ensure(doc.sourceSha256!==doc.referenceSha256&&doc.fixture==='aligned-edit'&&doc.seed===112&&doc.width===1000&&doc.height===1000);
    for(const k of ['fixture','seed','width','height'])ensure(meta[k]===doc[k]);
    const panel=take('panel');
    ensure(panel.bound&&panel.enabled&&panel.fields===1&&panel.documents===2&&panel.files===0&&
      panel.multiple===false&&panel.ssim===1&&panel.view==='normal'&&panel.hasReport===false);
    take('attach');const item=take('attached');
    ensure(item.attached===true&&item.available===true&&item.files===1&&item.events===1&&item.role==='reference');
    let last;
    for(const [changes,view] of ['normal','ssim'].entries()){
      if(changes)take('ssim-select');
      take(view+'-watch');
      let elapsed=0;
      while(doc.facts[i]?.step===view+'-sample'){
        const s=take(view+'-sample');
        ensure(s.paired===true&&s.signal==='sample'&&Number.isFinite(s.ms)&&s.ms>=elapsed);elapsed=s.ms;
      }
      const record=take(view),r=record.report;
      ensure(record.signal==='publication'&&record.paired===true&&record.view===view&&record.requested===view&&
        record.changes===changes&&record.attachmentEvents===1&&Number.isFinite(record.ms)&&record.ms>=elapsed&&
        record.running===false&&record.preparing===false&&record.pending===false&&record.hasReport===true&&
        record.hasResult===true&&r.read==='json'&&r.status==='ok'&&!r.error&&!r.failedAttempt&&
        r.operation==='comparison.image'&&r.source==='source'&&r.references===1&&r.reference==='reference'&&
        r.referenceBound===true&&r.reusedReference===(changes?true:null)&&r.identified===true&&r.newTask===true&&r.view===view);
      last=record.route;
    }
    take('close');const closed=take('closed');
    ensure(closed.local===true&&closed.documents===1&&closed.present===false&&closed.original===true&&
      closed.source===true&&closed.closed===true&&i===doc.facts.length);
    return doc.routeView==='ssim'&&['cpu','mixed','webgpu','unknown'].includes(last?.actual)&&
      doc.route?.actual===last.actual&&doc.route?.source===last.source;
  }catch{return false;}
}
