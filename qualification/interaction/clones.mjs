// Isolated /lab/ page. One manual PatchMatch invocation at most.
// The Extended + Mirror profile is inspected, never deliberately run here.
import {untilSignal,reading,finishPending} from './sampling.mjs';
import {startOperation,chooseOperation} from './open-ui.mjs';
const schema='sherloq.clone-controls/1',scenario='clone-controls';
const local=/^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}\/lab\/(?:\?sherloqSession=[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})?$/;
const target='PatchMatch Zernike',extended='Extended: PatchMatch Zernike + PatchMatch SIFT + Mirror';

// Serialized by Playwright. Keep the File, task ids, report and free text here.
async function install({url,target,extended},doubles){
  const id='tampering.copyMove.sparse',dense='tampering.copyMove.dense';
  const ws=globalThis.labWorkspace,docs=ws?.state?.documents;
  const here=()=>self===top&&location.href===url&&globalThis.labWorkspace===ws&&ws.state.documents===docs;
  if(!ws||!here()||ws.state.language!=='fr'||ws.state.layout!=='tabs'||docs?.size!==0)return {reason:'workspace'};
  const {makeInputs,hashFile}=doubles??await import('./browser/inputs.mjs');
  const {observeRoute}=doubles??await import('./browser/backend.mjs');
  // clone-19 selects the existing transform generator only. The method is set
  // independently through the UI and read back from provenance.
  const input=await makeInputs({fixture:'copy-move',sizeMP:1,config:'clone-19',seed:112,variant:'mirror-x'});
  const file=input?.files?.[0],truth=input?.truth;
  if(input?.files?.length!==1||file?.type!=='image/png'||!truth?.synthetic||truth.transform!=='mirror-x'||
     truth.width!==1000||truth.height!==1000||input.hashes[0]!==await hashFile(file))return {reason:'fixture'};
  const meta={sourceSha256:input.hashes[0],width:truth.width,height:truth.height,
    fixture:'copy-move',transform:truth.transform,seed:112};
  const known=(v,list)=>list.includes(v)?v:null;
  const profiles=[target,'PatchMatch SIFT','PatchMatch Zernike + PatchMatch SIFT',
    'Extended: PatchMatch Zernike + PatchMatch SIFT','PatchMatch Zernike + PatchMatch SIFT + Mirror',extended];
  const models=['None','Similarity','Affine','Homography'];
  const num=n=>Number.isFinite(n)&&Math.abs(n)<=Number.MAX_SAFE_INTEGER?n:null;
  const number=v=>typeof v==='string'&&v.trim()!==''?num(Number(v)):null;
  const bool=v=>typeof v==='boolean'?v:null;
  const shown=el=>!!el&&!el.hidden&&el.getClientRects().length>0&&getComputedStyle(el).visibility==='visible'&&
    (!el.checkVisibility||el.checkVisibility());
  const current=r=>!!r&&!r.closed&&ws.state.active===r.id&&shown(r.element)&&
    r.tab?.querySelector('[role="tab"]')?.getAttribute('aria-selected')==='true';
  const owner=r=>{
    const a=r?.controller?.input();
    return a?.file===file&&a.hash===meta.sourceSha256&&a.source?.width===1000&&a.source?.height===1000;
  };
  let original,panel,ctrl,root,cancel;
  const bound=()=>here()&&docs.size===2&&!!ctrl&&!!root&&docs.get(id)===panel&&docs.get('original')===original&&
    current(panel)&&panel.controller===ctrl&&panel.panel.shadowRoot===root&&owner(panel)&&owner(original)&&
    !!ctrl.input().imageId&&ctrl.input().imageId===original.controller.input().imageId;
  const by=k=>root.getElementById(k);
  const control=k=>by('tool-param-'+k);
  const readChoice=(key,list)=>list.find(v=>JSON.stringify(v)===control(key)?.value)??null;
  const counts={algorithm:0,iterations:0,reflections:0,run:0};
  const events=[];
  function listen(el,key,type='change'){
    if(!el)return;
    const fn=()=>counts[key]++;
    el.addEventListener(type,fn);events.push(()=>el.removeEventListener(type,fn));
  }
  async function open(){
    if(!here()||docs.size)return {bound:false};
    await ws.openImage(file,{requestedTool:id});
    original=docs.get('original');panel=docs.get(id);ctrl=panel?.controller;root=panel?.panel?.shadowRoot;
    if(bound()){
      for(const key of ['algorithm','iterations','reflections'])listen(control(key),key);
      listen(by('task-run'),'run','click');
    }
    return {bound:bound(),documents:docs.size,loading:!!panel?.loading,error:!!panel?.error};
  }
  function state(){
    const s=ctrl.snapshot(),message=typeof s.status==='string'?s.status.slice(0,512):'';
    const preparing=!!ctrl.previewPreparationBusy,preview=!!s.previewPending;
    const error=!!panel.error||/^(erreur\b|annul|échec|analyse suspendue)/i.test(message);
    return {manual:/cliquez sur calculer/i.test(message),error,
      busy:!!(ctrl.busy||s.busy||panel.loading||ctrl.importing||s.sherloqScheduling?.active||
        s.sherloqScheduling?.pending),pending:preparing||preview&&!error,preparing,preview,
      hasReport:s.hasReport===true,hasResult:s.hasResult===true,progress:num(s.progress)};
  }
  const enabled=el=>shown(el)&&!el.disabled;
  function field(key){
    const c=control(key);
    if(!c)return {present:false};
    const out={present:true,visible:shown(c),disabled:c.disabled===true};
    if(c.type==='checkbox')out.value=bool(c.checked);
    else if(c.type==='number')Object.assign(out,{value:number(c.value),min:number(c.min),max:number(c.max)});
    else if(key==='rotationMode')out.value=readChoice(key,['none','quarter-turns']);
    else if(key==='model')out.value=readChoice(key,models);
    return out;
  }
  function settings(){
    if(!bound())return {bound:false};
    const options=Array.from(control('algorithm')?.options??[]);
    const offers=profiles.filter(name=>options.some(o=>o.value===JSON.stringify(name)&&!o.disabled));
    const section=by('sparse-parameters'),toggle=by('sparse-parameters-toggle');
    const fields={};
    for(const k of ['patch','texture','iterations','reflections','compare','model','rotationMode',
      'scale','normalizationLongEdge'])fields[k]=field(k);
    return {bound:true,...state(),method:readChoice('algorithm',profiles),
      available:enabled(control('algorithm')),offered:offers,open:!!section?.open,
      expanded:toggle?.getAttribute('aria-expanded')==='true',toggle:enabled(toggle),
      run:enabled(by('task-run')),events:{...counts},fields};
  }
  function command(action){
    if(!bound())return null;
    const s=state();
    if(s.busy||s.pending)return null;
    if(action==='close')return panel.tab?.querySelector('.tab-close')??null;
    if(s.hasReport||s.hasResult||s.error||counts.run)return null;
    if(action==='expand'){
      const b=by('sparse-parameters-toggle');
      return !by('sparse-parameters')?.open&&enabled(b)?b:null;
    }
    if(!by('sparse-parameters')?.open)return null;
    const method=control('algorithm');
    if(action==='algorithm')return enabled(method)&&Array.from(method.options).filter(
      o=>o.value===JSON.stringify(target)&&!o.disabled).length===1?method:null;
    if(readChoice('algorithm',profiles)!==target)return null;
    const iterations=control('iterations'),flip=control('reflections');
    if(action==='iterations')return enabled(iterations)&&iterations.type==='number'?iterations:null;
    if(action==='reflections')return enabled(flip)&&flip.type==='checkbox'&&!flip.checked?flip:null;
    // Do not launch an expensive default, an automatic job or a second job.
    const patch=number(control('patch')?.value);
    if(action==='run'&&s.manual&&enabled(by('task-run'))&&number(iterations?.value)===1&&
      flip?.checked===true&&control('compare')?.checked===false&&Number.isInteger(patch)&&patch>=2&&patch<=8)
      return by('task-run');
    return null;
  }
  function params(p){
    if(!p||typeof p!=='object')return null;
    const out={profile:known(p.profile,profiles),model:known(p.model,models)};
    for(const k of ['patch','iterations','texture','limit','radius','minimum','threshold',
      'tolerance','geometricThreshold','geometricMinimum'])out[k]=num(p[k]);
    for(const k of ['flip','compare','auto','compact'])out[k]=bool(p[k]);
    for(const k of ['regions','guides','excluded'])out[k]=Array.isArray(p[k])?p[k].length:null;
    return out;
  }
  function declaration(){
    const text=by('provenance')?.textContent;
    if(!text)return {read:'absent'};
    if(text.length>1024*1024)return {read:'limit'};
    let r;
    try{r=JSON.parse(text);}catch{return {read:'unreadable'};}
    if(!r||typeof r!=='object'||Array.isArray(r))return {read:'unreadable'};
    const a=r.ui?.failedAttempt??r,p=a.provenance,code=a.error?.code;
    const source=p?.originalSha256??a.originalSha256;
    return {read:'json',operation:known(a.operation,[dense,id]),failedAttempt:a!==r,
      identified:typeof a.id==='string'&&a.id.length>0&&a.id.length<256,
      status:known(a.status,['ok','cancelled','error','unsupported','failed','partial']),
      source:typeof source==='string'?source===meta.sourceSha256:null,params:params(p?.params),
      submitted:params(p?.sourceRegionOriginalParams),backend:known(p?.backend,['webgpu','cpu','mixed','auto']),
      error:!!a.error,code:typeof code==='string'&&/^[A-Z][A-Z_0-9]{0,55}$/.test(code)?code:null,
      phase:known(a.context?.phase,['calculation','preparation','execution','display','loading','cleanup']),
      totalMs:num(a.metrics?.totalMs),route:observeRoute(a)};
  }
  // The controller may change without a DOM mutation. Sampling is bounded
  // and a completed publication wakes us immediately.
  function watch({stage,interval}){
    return new Promise((resolve,reject)=>{
      let timer,observer,low=null,peak=null,seenBusy=false;
      const start=performance.now();
      const stop=()=>{clearTimeout(timer);observer?.disconnect();cancel=null;};
      cancel=()=>{stop();reject(Error());};
      function check(){
        try{
          clearTimeout(timer);
          if(!bound()){stop();return resolve({bound:false,signal:'ownership'});}
          const s=state(),remaining=interval-(performance.now()-start);
          seenBusy||=s.busy;
          if(s.progress!==null){peak=Math.max(peak??0,s.progress);low=Math.min(low??1,s.progress);}
          let signal=null;
          if(!s.busy&&!s.pending){
            if(s.error)signal='error';
            else if(s.hasReport||s.hasResult)signal='publication';
            else if(stage==='settle')signal='settled';
            else if(s.manual)signal='manual';
            else signal='idle';
          }
          if(!signal&&remaining>0){timer=setTimeout(check,Math.min(150,remaining));return;}
          stop();
          resolve({bound:true,signal:signal??'sample',...s,seenBusy,low,peak,events:{...counts},
            ...(signal==='error'||signal==='publication'||signal&&stage==='result'?{report:declaration()}:{})});
        }catch(error){stop();reject(error);}
      }
      observer=new MutationObserver(check);
      for(const key of ['status','progress','provenance']){
        const node=by(key);
        if(node)observer.observe(node,{subtree:true,childList:true,attributes:true,characterData:true});
      }
      check();
    });
  }
  function closed(){
    return {local:here(),documents:docs.size,present:docs.has(id),original:current(original),
      source:docs.get('original')===original&&owner(original),closed:panel?.closed===true};
  }
  return {meta,open,command,watch,settings,closed,ownedPanel:()=>bound()?panel:null,
    dispose(){cancel?.();for(const off of events)off();}};
}

export async function cloneControls(page,progress=async()=>{},options={}){
  const doc={schema,scenario,status:'failed',step:'start',reason:null,facts:[]};
  const url=page.url();
  if(!local.test(url)||Number(url.split(':')[2].split('/')[0])>65535)return {...doc,status:'excluded',reason:'not-local'};
  let handle,reason='setup';
  function guard(){
    if(page.isClosed?.()||page.url()!==url){reason='address';throw Error();}
  }
  async function note(step,values={}){
    doc.step=step;doc.facts.push({step,values});reason='progress';
    await progress(step,values);
  }
  async function snapshot(step){
    guard();reason='settings';
    const values=await handle.evaluate(r=>r.settings());
    await note(step,values);
    return values;
  }
  // A change can leave enabled controls in a transient preparation state.
  // Keep the immediate read, wait only while necessary, then bind the next
  // action again. Sample boundaries never authorize a click on a busy panel.
  async function settled(step){
    const first=await snapshot(step);
    if(!first.bound||!first.pending&&!first.busy)return first;
    guard();reason='settle';
    const start=performance.now();
    const signal=await poll('settle',start);
    guard();
    const next=await handle.evaluate(r=>r.settings());
    await note(step+'-wait',{...next,signal:signal.signal,ms:performance.now()-start,seenBusy:signal.seenBusy,
      ...(signal.report?{report:signal.report}:{}),...(signal.samples?{samples:signal.samples}:{})});
    return signal.signal==='settled'?next:null;
  }
  async function act(key){
    await note(key+'-request');guard();reason=key;
    const h=await handle.evaluateHandle((r,key)=>r.command(key),key);
    try{
      const el=h.asElement(),options={timeout:0};
      if(!el){await snapshot(key+'-unavailable');return false;}
      guard();
      if(key==='algorithm')await chooseOperation(el,JSON.stringify(target),4000);
      else if(key==='iterations'){
        await el.click({trial:true,timeout:4000});
        await el.fill('1',options);guard();
        await el.press('Tab',options);
      }else await startOperation(el,4000);
      return true;
    }finally{await h.dispose();}
  }
  function poll(stage,start){
    return untilSignal(async()=>{
      guard();reason='observe';
      const event=await handle.evaluate((r,args)=>r.watch(args),{stage,interval:10000});
      event.ms=performance.now()-start;
      return event;
    },stage==='result'?event=>note('result-sample',event):null,4);
  }
  async function observe(stage){
    const event=await poll(stage,performance.now());
    if(event.report?.route)doc.route=event.report.route;
    await note(stage,event);return event;
  }
  async function configure(){
    const ready=await observe('ready');
    const original=await settled('initial');
    if(ready.signal!=='manual'||!original?.bound)return;
    if(!original.open&&!await act('expand'))return;
    if(!(await settled('expanded'))?.bound)return;
    if(!await act('algorithm'))return;
    const selected=await settled('zernike');
    if(!selected?.bound||selected.method!==target)return;
    if(!await act('iterations'))return;
    const adjusted=await settled('short');
    if(!adjusted?.bound)return;
    if(adjusted.fields.reflections.value!==true&&!await act('reflections'))return;
    if(!(await settled('configured'))?.bound)return;
    if(!await act('run'))return;
    await note('watch');
    await observe('result');
  }
  try{
    await note('start');guard();reason='setup';
    handle=await page.evaluateHandle(install,{url,target,extended});
    const setup=await handle.evaluate(r=>({reason:r.reason,meta:r.meta}));
    if(setup.reason){doc.reason=setup.reason;doc.status='excluded';return doc;}
    Object.assign(doc,setup.meta);
    await note('open',setup.meta);guard();reason='open';
    const panel=await handle.evaluate(r=>r.open());
    await note('panel',panel);
    if(panel.bound){
      await configure();
      if(await act('close')){
        guard();reason='close';
        await note('closed',await handle.evaluate(r=>r.closed()));
      }
    }
    doc.status='finished';
  }catch{doc.reason=reason;}
  finally{
    if(handle){
      await finishPending(handle,doc);
      try{await handle.evaluate(r=>r.dispose?.());}catch{doc.status='failed';doc.reason??='cleanup';}
      try{await handle.dispose();}catch{doc.status='failed';doc.reason??='dispose';}
    }
  }
  return doc;
}

// Receiver only. Verify the control transitions and bound publication, not
// localization, correctness of the mirror detection or hardware acceleration.
export function verifyCloneControls(doc){
  try{
    const require=ok=>{if(!ok)throw Error();};
    require(doc?.schema===schema&&doc.scenario===scenario&&['finished','passed'].includes(doc.status)&&
      doc.step==='closed'&&doc.reason===null&&Array.isArray(doc.facts)&&doc.facts.length<=46);
    let i=0;
    function take(step){
      const fact=doc.facts[i++];require(fact?.step===step&&fact.values&&typeof fact.values==='object');return reading(fact.values);
    }
    take('start');
    const meta=take('open');
    for(const key of ['sourceSha256','fixture','transform','width','height','seed'])require(meta[key]===doc[key]);
    require(typeof meta.sourceSha256==='string'&&/^[a-f0-9]{64}$/.test(meta.sourceSha256)&&meta.seed===112&&
      meta.fixture==='copy-move'&&meta.transform==='mirror-x'&&meta.width===1000&&meta.height===1000);
    const panel=take('panel'),ready=take('ready');
    require(panel.documents===2&&panel.bound===true&&panel.error===false&&ready.bound===true&&
      ready.signal==='manual'&&ready.hasReport===false&&ready.hasResult===false&&ready.busy===false);
    function stable(step){
      let s=take(step);
      if(s.pending||s.busy){
        require(s.bound===true&&s.events.run===0);
        s=take(step+'-wait');
        require(s.signal==='settled'&&Number.isFinite(s.ms)&&s.ms>=0);
      }
      require(s.pending===false&&s.busy===false&&s.hasReport===false&&s.hasResult===false);
      return s;
    }
    const initial=stable('initial');
    require(initial.bound===true&&initial.method===extended&&initial.open===false&&initial.toggle===true);
    function controls(step,method){
      const s=stable(step),f=s.fields;
      require(s.bound===true&&s.busy===false&&s.error===false&&s.available===true&&
        s.open===true&&s.expanded===true&&s.method===method&&s.events.run===0&&
        s.offered.includes(target)&&s.offered.includes(extended)&&
        f.rotationMode.present&&f.rotationMode.disabled&&f.rotationMode.visible===false&&
        f.compare.value===false&&f.reflections.present&&f.reflections.visible);
      for(const key of ['iterations','patch','texture'])require(f[key].visible&&f[key].disabled===false);
      return s;
    }
    take('expand-request');
    const before=controls('expanded',extended);
    require(before.fields.reflections.disabled&&before.fields.reflections.value===true&&before.fields.patch.min===3);
    take('algorithm-request');
    const selected=controls('zernike',target);
    require(selected.events.algorithm===1&&selected.fields.patch.min===2&&selected.fields.reflections.disabled===false&&
      selected.fields.reflections.value===false);
    take('iterations-request');
    const short=controls('short',target);
    require(short.fields.iterations.value===1&&short.events.iterations===1&&short.fields.reflections.value===false);
    take('reflections-request');
    const settings=controls('configured',target),f=settings.fields;
    require(settings.run===true&&settings.manual===true&&f.reflections.value===true&&f.iterations.value===1&&
      settings.events.reflections===1&&settings.events.algorithm===1&&settings.events.iterations===1);
    take('run-request');take('watch');
    let elapsed=0;
    while(doc.facts[i]?.step==='result-sample'){
      const sample=take('result-sample');require(sample.signal==='sample'&&sample.bound===true&&
        sample.events.run===1&&Number.isFinite(sample.ms)&&sample.ms>=elapsed);elapsed=sample.ms;
    }
    const result=take('result'),r=result.report,p=r.params;
    require(result.bound===true&&result.signal==='publication'&&result.busy===false&&result.pending===false&&
      result.hasReport===true&&result.hasResult===true&&result.error===false&&result.events.run===1&&
      result.events.algorithm===1&&result.events.iterations===1&&result.events.reflections===1&&
      Number.isFinite(result.ms)&&result.ms>=elapsed&&r.read==='json'&&r.status==='ok'&&r.identified===true&&
      r.operation==='tampering.copyMove.dense'&&r.error===false&&r.failedAttempt===false&&r.source===true);
    require(p.profile===target&&p.iterations===1&&p.flip===true&&p.compare===false&&p.patch===f.patch.value&&
      Number.isInteger(p.patch)&&p.patch>=2&&p.patch<=8&&p.texture===f.texture.value&&p.model===f.model.value);
    if(r.submitted)for(const k of ['profile','patch','iterations','flip','compare'])require(r.submitted[k]===p[k]);
    require(['cpu','mixed','webgpu','unknown'].includes(r.route?.actual)&&doc.route?.actual===r.route.actual);
    take('close-request');const end=take('closed');
    return i===doc.facts.length&&end.local===true&&end.closed===true&&end.documents===1&&
      end.present===false&&end.original===true&&end.source===true;
  }catch{return false;}
}
