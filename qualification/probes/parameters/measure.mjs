// A parameter is changed once on its own panel. Use a known source and real
// input events. Never persist the File, control labels, task ids or report text.
import {readFileSync} from 'node:fs';
import {digests,files} from '../controls/prnu.mjs';
import {frames,readView} from './presentation.mjs';
import {trackRequests} from './requests.mjs';

const plan=JSON.parse(readFileSync(new URL('./cases.json',import.meta.url),'utf8'));
const extra=JSON.parse(readFileSync(new URL('../controls/cases.json',import.meta.url),'utf8'));
const actions=new Map([...plan.cases,...extra.cases].map(item=>['parameter-'+item.tool,item]));
if(JSON.stringify(actions.get('parameter-noise.prnu')?.attachments)!==JSON.stringify(digests))
  throw Error('Attachment recipes changed');
// runtime-context.js attaches one UUID with history.replaceState during
// initialization. Bind that exact address across the whole interaction.
const local=/^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}\/lab\/(?:\?sherloqSession=[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})?$/;
export function isLocalSession(url,origin){
  return typeof url==='string'&&local.test(url)&&Number(url.split(':')[2].split('/')[0])<=65535&&
    (origin===undefined||url.startsWith(origin+'/lab/'));
}

// This function is serialized into the Playwright page. It returns an opaque
// handle. Only explicit observations and the guarded control leave this closure.
export async function install({url,cfg,digest,extended=false},doubles){
  const ws=globalThis.labWorkspace,docs=ws?.state?.documents;
  const here=()=>self===top&&location.href===url&&globalThis.labWorkspace===ws&&ws.state.documents===docs;
  if(!ws||!here()||ws.state.language!=='fr'||ws.state.layout!=='tabs'||docs?.size!==0)return {reason:'workspace'};
  const {makeInputs,hashFile}=doubles??await import('./browser/inputs.mjs');
  const {observeRoute}=doubles??await import('./browser/backend.mjs');
  const input=await makeInputs({fixture:'jpeg-edit',sizeMP:1,portableControl:true,jpegComponents:3});
  const file=input?.files?.[0];
  if(input?.files?.length!==1||file?.type!=='image/jpeg'||input.hashes?.[0]!==digest||
      await hashFile(file)!==digest)return {reason:'fixture'};
  const {tool}=cfg,stages=extended?[...(cfg.setup??[]),cfg]:[cfg];
  let stage=0,{field,widget,before,after}=stages[0];
  let original,panel,ctrl,root,control,initialId,initialPublished,cancel,issued=false,ran=false;
  let firstLayer,nextLayer;
  // The result selector numbers the views in tool-client.js order. Check
  // the localised names in the page without copying them into the receipt.
  let dinoLayers;
  if(tool==='m2.dinolizer'||tool==='m2.dinolizer-mini'){
    const {dinoLabel}=doubles??await import('/wp-content/plugins/sherloq-browser/assets/dinolizer-evaluation.js');
    dinoLayers=['overlay','paper','mask','probability','intensity'].map(view=>dinoLabel(view,'fr'));
  }
  const shown=el=>!!el&&!el.hidden&&el.getClientRects().length>0&&getComputedStyle(el).visibility==='visible'&&
    (!el.checkVisibility||el.checkVisibility());
  const current=r=>!!r&&!r.closed&&r.id===ws.state.active&&shown(r.element)&&
    r.tab?.querySelector('[role="tab"]')?.getAttribute('aria-selected')==='true';
  const owner=r=>{
    const a=r?.controller?.input();
    return a?.file===file&&a.hash===digest&&a.source?.width===1000&&a.source?.height===1000;
  };
  const bound=()=>here()&&docs.size===2&&!!ctrl&&!!root&&docs.get(tool)===panel&&docs.get('original')===original&&
    current(panel)&&panel.controller===ctrl&&panel.panel.shadowRoot===root&&owner(panel)&&owner(original)&&
    !!ctrl.input().imageId&&ctrl.input().imageId===original.controller.input().imageId;
  const by=k=>root.getElementById(k);
  const one=selector=>{
    const items=root.querySelectorAll(selector);
    return items.length===1?items[0]:null;
  };
  // app.js mounts a separate ELA menu in the same shadow root. Ownership,
  // not document order or visibility alone, selects the tool's menu.
  const method='.eq-methods button[role="menuitemradio"][data-method]';
  const host='#tool-controls > form#tool-form > .tool-fields > .tool-equalization';
  const menu=host+' > details.eq-menu[data-equalization]';
  let pinned;
  function equalization(){
    const selector=method+'[data-method="'+after+'"]';
    const hosts=root.querySelectorAll(host),menus=root.querySelectorAll(menu);
    const details=hosts.length===1&&menus.length===1?menus[0]:null;
    const boxes=details?.querySelectorAll(':scope > .eq-popover')??[];
    if(!pinned&&boxes.length===1)pinned={details,box:boxes[0]};
    // Without native popovers the product moves this particular box to
    // the root. Only its original object identity can preserve the link.
    const moved=details&&pinned?.details===details&&boxes.length===0&&
      typeof pinned.box.showPopover!=='function'&&pinned.box.parentNode===root;
    const box=details&&pinned?.details===details&&(moved||boxes.length===1&&boxes[0]===pinned.box)?pinned.box:null;
    const controls=box?.querySelectorAll(selector)??[],el=controls.length===1?controls[0]:null;
    const checked=box?.querySelectorAll(method+'[aria-checked="true"]')??[];
    const summaries=details?.querySelectorAll(':scope > summary')??[];
    const summary=summaries.length===1?summaries[0]:null;
    const info={present:controls.length>0,correct:!!el&&el.tagName==='BUTTON'&&el.type==='button'&&
      el.dataset.method===after&&!!summary&&box.querySelectorAll('.eq-methods').length===1,
      visible:shown(el),disabled:!!el&&(el.disabled===true||!!el.matches?.(':disabled')),
      inert:!!el?.closest('[inert]'),valid:bool(el?.validity?.valid),matches:controls.length,
      globalMatches:root.querySelectorAll(selector).length,elaMatches:root.querySelectorAll('.ela-equalization '+selector).length,
      hosts:hosts.length,menus:menus.length,linked:!!box,linkLost:!!pinned&&!box,moved:!!moved,menuVisible:shown(summary),
      expanded:details?.open===true,options:box?.querySelectorAll(method).length??0,
      checked:checked.length,value:checked.length===1?value(checked[0].dataset.method):null};
    return {el,info};
  }
  const id=()=> 'tool-param-'+field.replaceAll('.','-');
  const matches=()=>root.querySelectorAll('#'+id());
  const target=()=>widget==='equalization'?equalization().el:
    extended?matches()[0]:widget==='files'?one('input[type="file"][multiple][data-attachment="training"]'):
    widget==='choice'||widget==='layer'?by(field):by('tool-param-'+field);
  const enabled=o=>!o.disabled&&!o.hidden&&!o.parentElement?.disabled;
  const layers=el=>Array.from(el.options).filter(o=>enabled(o)&&/^(0|[1-9]\d{0,2})$/.test(o.value));
  const num=n=>Number.isFinite(n)&&n>=0&&n<=Number.MAX_SAFE_INTEGER?n:null;
  const bool=x=>typeof x==='boolean'?x:null;
  const allow=(v,list)=>list.includes(v)?v:null;
  const value=v=>extended&&widget==='number'&&Number.isFinite(v)&&Math.abs(v)<=Number.MAX_SAFE_INTEGER?
    v:allow(v,[before,after]);
  const counts={input:0,change:0,invalid:0,...(extended?{click:0}:{})};
  const visual={doubles};
  const count=e=>{
    if(e.target!==control)return;
    counts[e.type]++;
    if(e.type!=='invalid')visual.begin?.(e.type);
  };
  function clear(){
    visual.release?.();
    for(const type of Object.keys(counts)){
      control?.removeEventListener(type,count,true);
      counts[type]=0;
    }
    control=undefined;issued=false;initialId=initialPublished=undefined;
  }
  function numberFacts(el){
    const number=x=>typeof x==='string'&&x.trim()&&Number.isFinite(Number(x))&&
      Math.abs(Number(x))<=Number.MAX_SAFE_INTEGER?Number(x):null;
    // Let the browser evaluate native decimal step, range and validity on a
    // detached control. Never write a trial value into the application.
    const trial=el.cloneNode(false);
    trial.value=String(after);
    return {empty:el.value==='',required:!!el.required,min:number(el.min),max:number(el.max),
      step:el.step==='any'?'any':number(el.step),readOnly:!!el.readOnly,
      acceptsAfter:trial.validity.valid&&trial.value!==''&&Number(trial.value)===after,
      value:number(el.value)};
  }
  function shape(el){
    if(widget==='equalization')return equalization().info;
    if(!el)return {present:false};
    const correct=widget==='files'?el.tagName==='INPUT'&&el.type==='file'&&el.multiple&&el.dataset.attachment==='training':
      widget==='choice'||widget==='layer'?el.tagName==='SELECT'&&el.id===field:
      el.dataset.parameter===field&&(widget==='select'?el.tagName==='SELECT':el.tagName==='INPUT'&&el.type===widget);
    const out={present:true,correct,visible:shown(el),disabled:el.disabled===true,
      inert:!!el.closest('[inert]')};
    if(extended){
      out.matches=matches().length;
      out.disabled||=!!el.matches?.(':disabled');
      out.parameters=root.querySelectorAll('[data-parameter="'+field+'"]').length;
    }
    if(correct){
      if(extended&&widget==='number')Object.assign(out,numberFacts(el));
      else if(widget==='files'){
        out.value=value(el.files?.length);
        out.database=one('input[type="file"][data-attachment="database"]')?.files?.length??null;
        const label=one('[data-selection="training"]')?.textContent;
        out.announced=label===''?0:label==='2 fichiers'?2:null;
      }else if(widget==='layer'){
        const options=layers(el),index=options.findIndex(o=>o.value===el.value);
        out.index=index<0?null:Number(el.value);
        out.available=options.length;
        out.unique=new Set(options.map(o=>o.value)).size===options.length;
        if(dinoLayers){
          out.correct=!el.multiple&&out.unique&&el.options.length===dinoLayers.length&&
            options.length===dinoLayers.length&&options.every(o=>!o.parentElement?.hidden&&
              Number(o.value)<dinoLayers.length&&o.textContent===dinoLayers[Number(o.value)]);
        }
        out.value=!out.correct||index<0?null:!issued||el.value===firstLayer?before:el.value===nextLayer?after:null;
      }else if(widget==='choice'){
        out.value=value(el.value);
        out.options=Array.from(el.options).filter(o=>enabled(o)&&o.value===after).length;
        if(field==='tool-backend')out.modes=['auto','cpu','webgpu'].filter(
          option=>Array.from(el.options).some(o=>enabled(o)&&o.value===option));
      }else out.value=widget==='checkbox'?value(el.checked):widget==='number'?
        (el.value.trim()?value(Number(el.value)):null):[before,after].find(v=>el.value===JSON.stringify(v))??null;
      out.valid=bool(el.validity?.valid);
      if(widget==='select')out.options=Array.from(el.options).filter(
        o=>!o.disabled&&!o.parentElement?.disabled&&o.value===JSON.stringify(after)).length;
      if(extended&&widget==='select'){
        const options=Array.from(el.options);
        out.index=el.selectedIndex;
        out.available=options.length;
        out.multiple=!!el.multiple;
        out.options=options.filter(o=>enabled(o)&&!o.parentElement?.hidden&&o.value===JSON.stringify(after)).length;
        out.candidates=options.filter(o=>o.value===JSON.stringify(after)).length;
        out.current=options.filter((o,i)=>i===el.selectedIndex&&o.value===el.value&&enabled(o)&&!o.parentElement?.hidden).length;
      }
    }
    return out;
  }
  function suitable(info,changing){
    return info.correct&&info.matches===1&&(widget==='equalization'||info.parameters===1)&&
      info.value===(changing?before:after)&&(!changing||info.visible&&!info.disabled&&!info.inert)&&
      (widget!=='select'||!info.multiple&&info.current===1&&info.candidates===1&&info.options===1)&&
      (widget!=='number'||info.valid===true&&(!changing||info.acceptsAfter&&!info.readOnly)&&
       (changing&&before===null?info.empty&&!info.required:!info.empty))&&
      (widget!=='equalization'||info.checked===1&&(!changing||info.expanded&&info.menuVisible));
  }
  function prerequisites(){
    // Re-read the scoped controls even after an idle notification. A change
    // of method can replace a control and restore a different set of defaults.
    try{
      for(let i=0;i<stage;i++){
        ({field,widget,before,after}=stages[i]);
        if(!suitable(shape(target()),false))return false;
      }
      return true;
    }finally{({field,widget,before,after}=stages[stage]);}
  }
  function advance(){
    if(!extended||!issued||stage+1>=stages.length||!bound()||status().busy||status().pending||
        !prerequisites()||!suitable(shape(target()),false))return false;
    clear();
    ({field,widget,before,after}=stages[++stage]);
    return true;
  }
  function status(){
    const s=ctrl.snapshot(),message=typeof s.status==='string'?s.status.slice(0,512):'';
    const preparing=!!ctrl.previewPreparationBusy,preview=!!s.previewPending;
    const active=!!s.sherloqScheduling?.active,queued=!!s.sherloqScheduling?.pending;
    const errors=/\(([0-9]{1,6})\)/.exec(by('task-errors')?.textContent??'');
    return {busy:!!(ctrl.busy||s.busy||panel.loading||active),
      pending:preparing||preview||queued||!!ctrl.importing||!!s.openingPresentation||!!visual.requests?.pending(),
      preparing,preview,active,queued,loading:!!panel.loading,
      hasResult:s.hasResult===true,hasReport:s.hasReport===true,progress:num(s.progress),
      manual:/cliquez sur calculer/i.test(message),error:!!panel.error||/^erreur\b/i.test(message),
      errors:errors?Number(errors[1]):null};
  }
  const codeOf=v=>typeof v==='string'&&/^[A-Z][A-Z_0-9]{0,55}$/.test(v)?v:null;
  const phases=['calculation','preparation','execution','display','loading','cleanup','init','preprocess',
    'inference','postprocess','decode','encode','gpu','compute','prepare','analysis','render','progress','prediction',
    'worker','demosaic','cfa','jpeg','normalization','import','export','startup','shutdown','tile','model-load'];
  const states=['ok','cancelled','error','unsupported','failed','partial'];
  const routes=['webgpu','cpu','mixed','auto','wasm'];
  function reported(params){
    if(!extended)return value(params?.[field]);
    let v=params;
    for(const key of field.split('.'))v=v!=null&&Object.hasOwn(v,key)?v[key]:undefined;
    return value(widget==='equalization'?v?.method:v);
  }
  function cfa(info){
    if(tool!=='m2.cfa'||!info||typeof info!=='object')return {};
    const data={firstCode:codeOf(info.firstCode)};
    for(const k of ['firstJob','firstWorker','selectedWorker','workers','total','completed','rejected','cancelled'])
      data[k]=Number.isSafeInteger(info[k])?num(info[k]):null;
    for(const k of ['abortedBeforeFirst','externalAtFirst','externalAtEnd'])data[k]=bool(info[k]);
    return {cfaJobs:data};
  }
  function report(initial){
    const text=by('provenance')?.textContent;
    if(!text)return {read:'absent'};
    if(text.length>1024*1024)return {read:'limit'};
    let r;
    try{r=JSON.parse(text);}catch{return {read:'unreadable'};}
    if(!r||typeof r!=='object'||Array.isArray(r))return {read:'unreadable'};
    const a=r.ui?.failedAttempt??r,p=a.provenance,err=a.error;
    const identity=v=>typeof v==='string'&&v.length>0&&v.length<256?v:null;
    const id=identity(a.id),published=identity(r.id);
    if(initial){initialId=id;initialPublished=published;}
    const src=p?.originalSha256??a.originalSha256??(dinoLayers?p?.sourceSha256:undefined);
    const m=a.metrics,g=m?.gpuExecution??m?.gpu;
    const route=observeRoute?.(a);
    const facts=route&&JSON.stringify(route).length<1760?{route}:route?{routeLimited:true}:{};
    const causeCodes=[err?.cause?.code,err?.details?.cause?.code,err?.details?.code,
      err?.details?.causeCode].map(codeOf).filter(Boolean);
    return {read:'json',identified:!!id,changed:initial||!id?null:initialId?initialId!==id:null,
      operation:allow(a.operation,[tool,...(tool.startsWith('ai.generation.')?['ai.generation.detect']:[])]),
      source:typeof src==='string'?src===digest:null,
      parameter:reported(p?.params),submitted:reported(p?.sourceRegionOriginalParams),
      status:allow(a.status,states),failedAttempt:a!==r,error:!!err,code:codeOf(err?.code),
      ...(a!==r?{published:{status:allow(r.status,states),identified:!!published,code:codeOf(r.error?.code),
        changed:!initial&&initialPublished&&published?initialPublished!==published:null,
        backend:allow(r.provenance?.backend,routes)}}:{}),
      phase:allow(a.context?.phase,phases),progressPhase:allow(a.context?.progress?.phase,phases),
      ...(causeCodes.length?{causeCodes:[...new Set(causeCodes)]}:{}),
      ...(tool==='various.stereogram'?{stereogram:{detected:bool(a.data?.detected??m?.detected),
        offset:num(a.data?.offset??m?.offset),layout:allow(p?.layout,['none','segmented','global','full'])}}:{}),
      ...cfa(err?.details?.cfaJobs),...facts,
      requested:allow(a.context?.backend??a.backend,routes),
      backend:allow(p?.backend,routes),totalMs:num(m?.totalMs),
      actualCpuWork:bool(m?.actualCpuWork),actualGpuWork:bool(m?.actualGpuWork),dispatches:num(g?.dispatches),
      submissions:num(g?.submissions),reportedFallback:bool(m?.reportedFallback)};
  }
  async function open(){
    if(!here()||docs.size)return {bound:false};
    await ws.openImage(file,{requestedTool:tool});
    original=docs.get('original');panel=docs.get(tool);ctrl=panel?.controller;root=panel?.panel?.shadowRoot;
    return {bound:bound(),documents:docs.size,original:owner(original),panel:!!panel,
      visible:current(panel),loading:!!panel?.loading,error:!!panel?.error};
  }
  function preferences(){
    if(!here()||docs.size||!cfg.experimental)return {bound:false};
    const node=document.getElementById('experimental-tools');
    return {bound:true,enabled:node?.checked===true,available:node?.disabled===false,
      expanded:document.getElementById('settings-menu')?.open===true};
  }
  async function attachmentFacts(){
    if(widget!=='files'||!issued||!bound()||target()!==control)return {bound:false};
    const selected=Array.from(control.files??[]);
    if(selected.length!==2||selected.some(f=>f.type!=='image/png'||f.size<=0||f.size>500000))
      return {bound:true,count:selected.length};
    const hashes=await Promise.all(selected.map(f=>hashFile(f)));
    return {bound:bound()&&target()===control&&control.files?.length===selected.length&&
        selected.every((f,i)=>f===control.files[i]),count:selected.length,
      matching:hashes.map((v,i)=>v===cfg.attachments[i]),sameSource:hashes.some(v=>v===digest)};
  }
  function stillReady(kind){
    if(widget!==kind||!issued||!bound()||control!==target())return false;
    const s=status(),info=shape(control);
    if(s.busy||s.pending||!info.correct||!info.visible||info.disabled||info.inert||info.value!==before)return false;
    return kind==='files'?info.database===0&&info.announced===0:
      s.hasResult&&info.unique&&info.available>=2&&control.value===firstLayer&&
      layers(control).filter(o=>o.value===nextLayer).length===1;
  }
  const layerValue=()=>stillReady('layer')?nextLayer:null;
  const canAttach=()=>stillReady('files');
  function snapshot(kind){
    if(!bound())return {bound:false,events:{...counts}};
    const el=target();
    const backend=by('tool-backend');
    return {bound:true,...status(),control:shape(el),events:{...counts},
      ...(stage?{prerequisites:prerequisites()}:{}),
      ...(extended&&tool==='comparison.image'?{
        referenceFiles:one('input[type="file"][data-attachment="reference"]')?.files?.length??null}:{}),
      ...(backend?{backendChoice:allow(backend.value,routes)}:{}),
      ...(issued?{sameControl:control===el}:{}),...(kind==='immediate'?{}:{report:report(kind==='before')})};
  }
  // Follow only known product disclosures that contain this exact control.
  // Sparse settings use a separate button because the summary is hidden.
  function disclosure(){
    if(!extended||issued||!bound()||status().busy||status().pending||!prerequisites())return null;
    const el=target(),info=shape(el);
    if(!el||info.matches!==1||!info.correct)return null;
    let details=el.closest('details:not([open])');
    if(!details)return null;
    for(let ancestor=details.parentElement?.closest('details:not([open])');ancestor;
        ancestor=ancestor.parentElement?.closest('details:not([open])'))details=ancestor;
    let name='unknown',button;
    if(tool==='tampering.copyMove.sparse'&&details===one('details#sparse-parameters')){
      name='sparse';
      button=one('button#sparse-parameters-toggle[aria-expanded="false"][aria-controls="sparse-parameters"]');
    }else{
      if(widget==='equalization'&&details===one(menu))name='equalization';
      if(tool==='detail.gradient'&&details===one('details.gradient-advanced'))name='gradient';
      if(tool==='various.ocr'&&details===one('details.ocr-detection-settings'))name='ocr';
      if(name!=='unknown')button=details.querySelector(':scope > summary');
    }
    return {name,button:button&&shown(button)&&!button.disabled&&!button.closest('[inert]')?button:null};
  }
  function reveal(){
    const candidate=disclosure();
    return candidate?{group:candidate.name,available:!!candidate.button}:null;
  }
  const canCommit=()=>extended&&bound()&&target()===control&&widget==='number'&&
    control.value!==''&&Number(control.value)===after&&control.validity.valid&&!control.disabled&&
    !control.readOnly&&shown(control)&&!control.closest('[inert]');
  function command(kind){
    if(cfg.experimental&&['settings','enable','collapse'].includes(kind)){
      const state=preferences();
      if(!state.bound||!state.available)return null;
      if(kind==='enable')return state.expanded&&!state.enabled?document.getElementById('experimental-tools'):null;
      return (kind==='settings'?!state.expanded&&!state.enabled:state.expanded&&state.enabled)?
        document.querySelector('#settings-menu > summary'):null;
    }
    if(!bound())return null;
    const active=status();
    if(active.busy||active.pending)return null;
    if(extended&&kind.startsWith('reveal-')){
      const current=disclosure();
      return current&&kind==='reveal-'+current.name?current.button:null;
    }
    if(kind==='close')return panel.tab?.querySelector('.tab-close')??null;
    if(kind==='calculate'&&widget==='layer'&&!ran&&!issued&&active.manual&&!active.error&&!active.hasResult){
      const run=by('task-run');
      if(shown(run)&&run.disabled===false){ran=true;return run;}
    }
    if(kind==='remove'&&widget==='files'&&issued&&target()===control&&control.files?.length===2){
      const list=control.closest('label')?.querySelectorAll('button');
      return list?.length===1&&shown(list[0])&&list[0].disabled===false?list[0]:null;
    }
    if(kind!=='change'||issued)return null;
    const el=target(),info=shape(el);
    if(extended&&(!prerequisites()||!suitable(info,true)))return null;
    if(!info.correct||!info.visible||info.disabled||info.inert||info.value!==before||
       (['select','choice'].includes(widget)&&info.options!==1))return null;
    if(widget==='layer'){
      if(!active.hasResult||info.available<2||!info.unique||info.index===null)return null;
      firstLayer=el.value;
      nextLayer=layers(el).find(o=>o.value!==firstLayer)?.value;
      if(nextLayer===undefined)return null;
    }
    if(widget==='files'&&(info.database!==0||info.announced!==0))return null;
    control=el;issued=true;
    for(const type of Object.keys(counts))control.addEventListener(type,count,true);
    return control;
  }
  // The controller advertises queued previews, auto-run timers and uncommitted
  // gestures. A local change may leave the publication untouched. Do not invent
  // a mandatory second calculation, or stall on a manual-only tool.
  function watch(budget){
    const start=performance.now();
    let seenBusy=false,seenPending=false,peak=null,timer,observer;
    return new Promise((resolve,reject)=>{
      function stop(){clearTimeout(timer);observer?.disconnect();cancel=null;visual.wake=null;}
      cancel=()=>{stop();reject(Error());};
      function check(){
        try{
          clearTimeout(timer);
          if(!bound()){stop();return resolve({signal:'binding',seenBusy,seenPending,peak});}
          const s=status(),remaining=budget===null?null:budget-(performance.now()-start);
          seenBusy||=s.busy;seenPending||=s.pending;
          if(s.progress!==null)peak=Math.max(peak??0,s.progress);
          if(!s.busy&&!s.pending||remaining!==null&&remaining<=0){
            stop();
            return resolve({signal:s.busy||s.pending?'sample':'idle',seenBusy,seenPending,peak,
              ...(s.busy||s.pending?{state:s}:{})});
          }
          timer=setTimeout(check,remaining===null?120:Math.min(120,remaining));
        }catch(e){stop();reject(e);}
      }
      const wake=()=>queueMicrotask(()=>{if(visual.wake===wake)check();});
      visual.wake=wake;
      check();
      if(timer!==undefined&&cancel&&typeof MutationObserver==='function'){
        observer=new MutationObserver(check);
        for(const key of ['status','progress','provenance']){
          const node=by(key);
          if(node)observer.observe(node,{attributes:true,childList:true,subtree:true,characterData:true});
        }
      }
    });
  }
  // A rejected automation promise need not mean the input event was lost.
  // The host can also find fresh work just when it asks for the close button.
  // Read only the original live panel. No gesture, progress write or deadline.
  async function release(){
    return {...await watch(null),issued,events:{...counts}};
  }
  function closed(){
    return {local:here(),documents:docs.size,present:docs.has(tool),original:current(original),
      source:docs.get('original')===original&&owner(original),closed:panel?.closed===true};
  }
  return {open,preferences,snapshot,command,attachmentFacts,layerValue,canAttach,watch,release,closed,
    resultPanel:()=>bound()?panel:null,visual,
    advance,reveal,canCommit,dispose(){
    cancel?.();
    visual.requests?.stop();
    clear();
  }};
}

export async function measure(page,scenario,progress=async()=>{}){
  const extended=typeof scenario==='string'&&scenario.startsWith('parameter-')&&scenario.includes('--');
  const cfg=extended?(await import('../fields/recipes.mjs')).fieldCase(scenario):actions.get(scenario);
  if(!cfg)throw Error('Unknown panel gesture');
  const doc={schema:'sherloq.panel-gesture/1',scenario,...cfg,status:'failed',reason:null,step:'start',facts:[]};
  const url=page.url();
  if(!isLocalSession(url))return {...doc,status:'excluded',reason:'not-local'};
  const start=performance.now();
  let handle,reason='setup',prefix='',stage=cfg,linked=false,closed=false;
  function guard(){
    if(page.url()!==url){reason='address';throw Error();}
  }
  async function note(step,facts={}){
    step=prefix+step;
    doc.step=step;reason='progress';
    const values={ms:Math.round((performance.now()-start)*10)/10,...facts};
    doc.facts.push({step,values});
    await progress(step,values);
  }
  async function read(key){
    guard();reason=key;
    const info=await handle.evaluate((r,k)=>r.snapshot(k),key);
    if(info.report?.route&&Buffer.byteLength(JSON.stringify(info))>3650){
      delete info.report.route;info.report.routeLimited=true;
    }
    await note(key,info);return info;
  }
  async function settle(key){
    // Sample, never expire. The journal grows logarithmically while the page
    // remains busy, even if its progress indicator stays on the same number.
    let samples=0,peak=null,moves=0,prior=null;
    for(;;){
      guard();reason=key;
      const event=await handle.evaluate(r=>r.watch(9000));
      if(event.signal==='binding'){await note(key+'-binding',event);return null;}
      if(event.peak!=null)peak=Math.max(peak??0,event.peak);
      if(event.state?.progress!=null){
        if(prior!==null&&prior!==event.state.progress)moves++;
        prior=event.state.progress;
      }
      if(event.signal==='idle'){
        if(event.seenBusy||event.seenPending||samples)await note(key+'-idle',{...event,samples,peak,moves});
        if(extended&&key==='before')await reveal();
        if(!prefix&&stage.widget!=='files'&&(key==='before'||key==='after')){
          // Allow a paint after the last gesture or scheduled job. Re-read
          // activity below in case the frame queued further preparation.
          try{await handle.evaluate(frames);}catch{}
        }
        const info=await read(key);
        if(!info.bound)return null;
        if(!info.busy&&!info.pending)return info;
      }else{
        samples++;
        if(samples<=65536&&!(samples&(samples-1)))
          await note(key+'-sample',{...event,samples,peak,moves});
      }
    }
  }
  async function reveal(){
    const seen=new Set();
    for(;;){
      guard();reason='reveal';
      const state=await handle.evaluate(r=>r.reveal());
      if(!state||seen.has(state.group))return;
      seen.add(state.group);
      const key='reveal-'+state.group;
      const sent=state.available&&await act(key);
      if(sent){
        // The native details toggle is asynchronous. Let the menu mount its
        // popover, including its non-top-layer fallback, before sampling.
        await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
      }
      await note(key,{...state,sent});
      if(!sent)return;
    }
  }
  async function act(key){
    await note(key+'-request');guard();reason=key;
    const h=await handle.evaluateHandle((r,k)=>r.command(k),key);
    try{
      const el=h.asElement(),options={timeout:0};
      if(!el)return false;
      guard();
      if(key!=='change'||['checkbox','equalization'].includes(stage.widget))await el.click(options);
      else if(stage.widget==='select')await el.selectOption({value:JSON.stringify(stage.after)},options);
      else if(cfg.widget==='choice')await el.selectOption({value:cfg.after},options);
      else if(cfg.widget==='layer'){
        const value=await handle.evaluate(r=>r.layerValue());
        if(value==null)return false;
        guard();await el.selectOption({value},options);
      }else if(cfg.widget==='files'){
        reason='attachments';
        const entries=await files();
        if(!await handle.evaluate(r=>r.canAttach()))return false;
        guard();await el.setInputFiles(entries,options);
      }
      else{
        await el.fill(String(stage.after),options);
        guard();
        if(extended&&!await handle.evaluate(r=>r.canCommit())){
          await note('tab-unavailable');
          return true;
        }
        await el.press('Tab',options);
      }
      return true;
    }finally{await h.dispose();}
  }
  function unavailable(reason){doc.status='excluded';doc.reason=reason;return doc;}
  try{
    await note('start',{tool:cfg.tool,field:cfg.field});guard();reason='setup';
    handle=await page.evaluateHandle(install,{url,cfg,digest:plan.jpegSha256,extended});
    const setup=await handle.evaluate(r=>r.reason??null);
    if(setup)return unavailable(setup);
    if(cfg.widget!=='files')await handle.evaluate(trackRequests);
    doc.sourceSha256=plan.jpegSha256;
    if(cfg.experimental){
      const prefs=async()=>handle.evaluate(r=>r.preferences());
      const state=await prefs();
      await note('preferences',state);
      if(!state.enabled){
        if(!state.available||!state.expanded&&!await act('settings')||!await act('enable'))
          return unavailable('experimental-unavailable');
        const changed=await prefs();
        await note('enabled',changed);
        if(!changed.enabled)return unavailable('experimental-unavailable');
        if(changed.expanded&&!await act('collapse'))return unavailable('settings-unavailable');
      }
    }
    await note('open',{sourceSha256:doc.sourceSha256});guard();reason='open';
    const panel=await handle.evaluate(r=>r.open());
    linked=panel.bound===true;
    await note('panel',panel);
    if(!panel.bound)return unavailable('panel-unavailable');
    if(cfg.widget==='layer'){
      const initial=await settle('initial');
      if(!initial)return unavailable('binding');
      if(initial.manual&&!initial.hasResult&&!initial.error)await note('calculate',{sent:await act('calculate')});
    }
    let issued=false,lostMenu=false;
    for(const [index,current] of [...(cfg.setup??[]),cfg].entries()){
      stage=current;
      prefix=stage===cfg?'':'setup-'+(index+1)+'-';
      if(prefix)await note('start',{field:stage.field,widget:stage.widget});
      const before=await settle('before');
      if(!before)return unavailable('binding');
      const observe=!prefix&&stage.widget!=='files';
      if(observe)await note('view-before',await readView(handle,guard,'before'));
      issued=await act('change');
      if(!issued){
        const info=await read('unavailable');
        lostMenu=info.control?.linkLost===true;
        break;
      }
      const immediate=await read('immediate');
      if(stage.widget==='files')await note('attachments',await handle.evaluate(r=>r.attachmentFacts()));
      const after=await settle('after');
      if(!after)return unavailable('binding');
      if(observe)await note('view-after',await readView(handle,guard,'after'));
      if(immediate.control?.linkLost||after.control?.linkLost){lostMenu=true;break;}
      if(stage.widget==='files'){
        const removed=await act('remove');
        await note('remove',{sent:removed});
        if(removed&&!await settle('removed'))return unavailable('binding');
      }
      if(prefix){
        guard();reason='advance';
        const advanced=await handle.evaluate(r=>r.advance());
        await note('advance',{advanced});
        if(!advanced)break;
      }
    }
    const prepared=!prefix;
    prefix='';
    const sent=await act('close');
    guard();reason='closed';
    const end=await handle.evaluate(r=>r.closed());
    closed=end.closed===true;
    await note('closed',{sent,...end});
    if(lostMenu)return unavailable('equalization-link');
    if(!prepared)return unavailable('setup-unavailable');
    if(!issued)return unavailable('control-unavailable');
    doc.status='finished';
    return doc;
  }catch{doc.reason=reason;return doc;}
  finally{
    if(handle){
      if(linked&&!closed){
        try{
          if(page.isClosed?.()||page.url()!==url)doc.releaseUnconfirmed=true;
          else doc.release=await handle.evaluate(r=>r.release());
        }catch{doc.releaseUnconfirmed=true;}
      }
      try{await handle.evaluate(r=>r.dispose?.());await handle.dispose();}
      catch{doc.cleanupFault=true;}
    }
  }
}
