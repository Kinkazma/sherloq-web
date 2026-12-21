// Playwright host. The menu inventory, never CLI text, authorises the selectors.
// The menu route never requests computation. An explicit panel route can also
// follow auto-run, or click the visible "Calculer" button once if required.
import {catalog} from './menu-catalog.mjs';
import {isDeepStrictEqual} from 'node:util';
import {sampleHistory,reading,finishPending} from './sampling.mjs';
import {startOperation} from './open-ui.mjs';
import {panelView,validPanelView} from './panel-view.mjs';
const tools=new Set(catalog.tools.map(r=>r.id).filter(v=>/^[a-z][a-zA-Z0-9.-]{0,62}$/.test(v)));
const schema='sherloq.menu-panel/1',digest='988caec6008e07951122ba27682129b5bc9f596b3efd506fede02116be92e3ad';
const local=/^http:\/\/127\.0\.0\.1:\d+\/lab\/(?:\?sherloqSession=[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})?$/;
const other='#workspace-tabs .document-tab:not(.selected) .tab-label';
const close='#workspace-tabs .document-tab.selected .tab-close';

function parameters(id){
  const tool=catalog.tools.find(t=>t.id===id);
  const recipes=catalog.batch.filter(r=>tool.batch.includes(r.id));
  const fields=[...new Set(recipes.flatMap(r=>Object.keys(r.params??{})))];
  return {family:tool.family,operations:[...new Set([id,...recipes.flatMap(r=>[r.operation,r.effectiveOperation])])],
    controlIds:fields.filter(k=>/^[a-zA-Z][a-zA-Z0-9_-]{0,39}$/.test(k)).map(k=>'tool-param-'+k)};
}

// Serialized into the isolated page. Never return the File, status text, paths,
// links, report ids, hashes, values of controls or unrecognised identifiers.
async function install({origin,id,digest,family,operations,controlIds},doubles){
  const ws=globalThis.labWorkspace,docs=ws?.state?.documents;
  const local=()=>self===top&&location.href===origin&&globalThis.labWorkspace===ws&&ws.state.documents===docs;
  if(!ws||!local()||docs?.size!==0||ws.state.language!=='fr'||ws.state.layout!=='tabs')return {reason:'workspace'};
  const {makeInputs,hashFile,sha}=doubles??await import('./browser/inputs.mjs');
  const {isExperimentalTool}=doubles??await import('/wp-content/plugins/sherloq-browser/assets/extension-tools.js?v=0.33.3-51cef0bd');
  const input=await makeInputs({fixture:'jpeg-edit',sizeMP:1,portableControl:true,jpegComponents:3});
  const [file]=input.files;
  if(input.files.length!==1||file?.type!=='image/jpeg'||input.hashes[0]!==digest||
    await hashFile(file)!==digest)return {reason:'fixture'};
  const experimental=isExperimentalTool(id)===true;
  const number=v=>Number.isSafeInteger(v)&&v>=0&&v<=1000000?v:null;
  const shown=el=>!!el&&!el.hidden&&el.getClientRects().length>0&&getComputedStyle(el).visibility==='visible'&&
    (!el.checkVisibility||el.checkVisibility());
  const current=r=>!!r&&r.id===ws.state.active&&shown(r.element)&&
    r.tab?.querySelector('[role="tab"]')?.getAttribute('aria-selected')==='true';
  const selector='#tool-tree button.tool-open[data-tool-id="'+id+'"]';
  const by=k=>document.getElementById(k);
  let src,panel;
  const owned=r=>!!r&&r.controller?.input()?.file===file;
  function bound(r){
    const a=r?.controller?.input();
    return a?.file===file&&a.hash===digest&&a.source?.width===1000&&a.source?.height===1000;
  }
  function base(){
    const a=docs.get('original'),r=docs.get(id);
    return {documents:number(docs.size),source:!!src&&a===src&&bound(src),original:current(a),
      present:!!r,same:!!panel&&r===panel,active:current(r),owner:owned(r)};
  }
  // The historical tree repeats default favourites in a separate group.
  // Match the exact catalogue family, regardless of order, open state or star.
  function commands(){
    const items=document.querySelectorAll(selector),favorite=ws.state.favorites?.has(id)===true;
    let canonical=0,shortcuts=0,item,group,summary;
    for(const button of items){
      const owner=button.closest('details.tool-group');
      if(!owner||owner.parentElement!==by('tool-tree')||button.type!=='button')continue;
      const label=owner.querySelector(':scope > summary'),name=label?.textContent?.trim();
      if(name===family){canonical++;item=button;group=owner;summary=label;}
      else if(name==='Favoris')shortcuts++;
    }
    const unique=canonical===1&&items.length===1+shortcuts&&shortcuts<=Number(favorite);
    const facts={count:number(items.length),family,canonical:number(canonical),shortcuts:number(shortcuts),favorite};
    return unique?{facts,item,group,summary}:{facts};
  }
  function command(kind){
    if(!local()||docs.size!==1||docs.get('original')!==src||!current(src)||!bound(src))return null;
    const {item,group,summary}=commands();
    if(kind==='group')return group?.open===false?summary:null;
    return group?.open&&shown(item)&&item.disabled===false?item:null;
  }
  function menu(){
    const {facts,item,group}=commands(),toggle=by('experimental-tools');
    return {...base(),...facts,experimental,enabled:toggle?.checked===true,toggle:toggle?.disabled===false,
      settings:by('settings-menu')?.open===true,
      open:group?.open===true,visible:shown(item),available:item?.disabled===false};
  }
  function controls(root){
    const runs=['task-run','tool-run','automatic-run','composite-run','run','energy-run'];
    const ids=new Set([...runs,...controlIds]);
    const nodes=root?.querySelectorAll('button,select,input,textarea')??[];
    const values={total:number(nodes.length),examined:Math.min(nodes.length,384),visible:0,enabled:0,
      ids:[],run:[],attachments:[],links:number(root?.querySelectorAll('[data-similarity-panel] nav a').length)};
    for(let i=0;i<values.examined;i++){
      const n=nodes[i];
      if(!shown(n))continue;
      values.visible++;
      if(!n.disabled)values.enabled++;
      if(ids.has(n.id)&&values.ids.length<20&&!values.ids.includes(n.id))values.ids.push(n.id);
      if(runs.includes(n.id)&&values.run.length<5)values.run.push({id:n.id,enabled:n.disabled===false});
      const key=n.dataset?.attachment;
      if(n.type==='file'&&['reference','training','database'].includes(key)&&values.attachments.length<3)
        values.attachments.push({key,enabled:n.disabled===false,count:number(n.files?.length)});
    }
    return values;
  }
  const known=(v,options)=>options.includes(v)?v:null;
  const activeWork=(ctrl,s)=>!!(ctrl?.busy||s?.busy||ctrl?.importing||
    s?.sherloqScheduling?.active||s?.sherloqScheduling?.pending);
  const errorStatus=text=>/^(erreur\b|annul|échec|analyse suspendue)/i.test(text);
  function report(root){
    const text=root?.getElementById('provenance')?.textContent;
    if(!text)return {read:'absent'};
    if(text.length>1024*1024)return {read:'limit'};
    let r;
    try{r=JSON.parse(text);}catch{return {read:'unreadable'};}
    if(!r||typeof r!=='object'||Array.isArray(r))return {read:'unreadable'};
    const attempt=r.ui?.failedAttempt,proof=r.provenance,hash=proof?.originalSha256??r.originalSha256;
    const err=attempt?.error??r.error;
    return {read:'json',identified:typeof r.id==='string'&&r.id.length>0&&r.id.length<=256,
      operation:known(r.operation,operations),specified:typeof r.operation==='string',
      source:typeof hash==='string'?hash===digest:null,
      status:known(attempt?.status??r.status,['ok','error','failed','cancelled','partial','unsupported']),
      error:!!err,code:known(err?.code,['CANCELLED','BAD_INPUT','UNSUPPORTED','OUT_OF_MEMORY',
        'MODEL_UNAVAILABLE','UNAVAILABLE','MODEL_MISSING','DECODE_FAILED','BUSY','GPU_UNAVAILABLE']),
      backend:known(proof?.backend,['cpu','webgpu','mixed','auto','wasm']),
      parameters:number(proof?.params&&typeof proof.params==='object'?Object.keys(proof.params).length:null)};
  }
  function read(kind){
    if(!local())return null;
    const r=docs.get(id),ctrl=r?.controller;
    if(kind==='menu')return menu();
    if(kind==='source')return {...base(),ready:src?.loading===false,loading:src?.loading===true,
      error:!!src?.error,visible:shown(src?.panel),preview:!!src?.openingPreview};
    if(kind==='file')return {...base(),open:by('file-menu')?.open===true,
      available:by('show-original')?.disabled===false,visible:shown(by('show-original'))};
    if(kind==='selection'&&!panel)panel=r;
    if(kind==='selection')return {...base(),loading:r?.loading===true,error:!!r?.error};
    if(kind!=='panel')return base();
    const root=r?.panel?.shadowRoot,info=ctrl?.snapshot?.();
    const trace=r?.openingTrace?.events?.filter(e=>e.operation===id)??[];
    const phases=['tool-selected','tool-adopt-start','tool-adopt-end'];
    const status=typeof info?.status==='string'?info.status.slice(0,512):'';
    const source=src?.controller?.input(),adopted=ctrl?.input();
    return {...base(),loading:r?.loading===true,preview:!!r?.openingPreview,error:!!r?.error,
      visible:shown(r?.panel),controller:!!ctrl,shadow:!!root,selected:commands().item?.classList.contains('active')===true,
      bound:bound(r),sameImage:source?.imageId!=null&&adopted?.imageId===source.imageId,
      trace:phases.filter(p=>trace.some(e=>e.phase===p)),
      preparation:ctrl?.previewPreparationBusy===true,previewPending:info?.previewPending===true,
      busy:activeWork(ctrl,info),hasReport:info?.hasReport===true,hasResult:info?.hasResult===true,
      progress:Number.isFinite(info?.progress)&&info.progress>=0&&info.progress<=1?info.progress:null,
      manual:/cliquez sur calculer/i.test(status),errorNotice:errorStatus(status),
      controls:controls(root),report:report(root)};
  }
  async function observe({kind}){
    if(kind!=='panel'||!local()||!panel||docs.get(id)!==panel||!panel.loading||panel.error)return read(kind);
    // Adoption is asynchronous. Never turn a slow adoption into a close.
    return new Promise((resolve,reject)=>{
      let frame,timer;
      const check=()=>{
        try{
          clearTimeout(timer);cancelAnimationFrame(frame);
          if(local()&&docs.get(id)===panel&&!panel.closed&&panel.loading&&!panel.error){
            frame=requestAnimationFrame(check);timer=setTimeout(check,250);return;
          }
          resolve(read(kind));
        }catch(error){clearTimeout(timer);reject(error);}
      };
      check();
    });
  }
  function calculation(){
    if(!local()||docs.size!==2||docs.get(id)!==panel||!current(panel)||!bound(panel)||
       docs.get('original')!==src||!bound(src))return null;
    const root=panel.panel?.shadowRoot,button=root?.getElementById('task-run');
    const status=panel.controller?.snapshot?.();
    return button?.id==='task-run'&&shown(button)&&button.disabled===false&&
      !activeWork(panel.controller,status)&&!status?.hasResult&&!status?.hasReport&&
      !panel.controller?.previewPreparationBusy&&!status?.previewPending&&
      /cliquez sur calculer/i.test(status?.status??'')?button:null;
  }
  // Read only the active panel. DOM changes wake the observer immediately.
  // A low-frequency timer also sees controller flags without any DOM update.
  async function monitor({clicked,sampleAfter}){
    const root=panel?.panel?.shadowRoot,begin=performance.now();
    const changes=[];
    let omitted=0,last,peak=null,low=null;
    return new Promise((resolve,reject)=>{
      let timer,observer;
      function stop(){clearTimeout(timer);observer?.disconnect();}
      function sample(){
        try{
          clearTimeout(timer);
          const age=performance.now()-begin;
          if(!local()||docs.size!==2||docs.get(id)!==panel||!current(panel)||!bound(panel)||
              docs.get('original')!==src||!bound(src))return finish('binding',age);
          const ctrl=panel.controller,s=ctrl.snapshot(),message=typeof s.status==='string'?s.status.slice(0,512):'';
          const errors=root?.getElementById('task-errors'),count=/\(([0-9]{1,6})\)/.exec(errors?.textContent??'');
          const state=activeWork(ctrl,s)?'busy':ctrl.previewPreparationBusy||panel.loading?'preparing':
            panel.error||errorStatus(message)?'error':s.previewPending?'preparing':s.hasReport||s.hasResult?'output':
            /cliquez sur calculer/i.test(message)?'manual':'idle';
          if(Number.isFinite(s.progress)&&s.progress>=0&&s.progress<=1){
            low=Math.min(low??1,s.progress);peak=Math.max(peak??0,s.progress);
          }
          if(last!==state){
            last=state;
            if(changes.length<10)changes.push([state,Math.round(age)]);
            else omitted++;
          }
          if(['error','output','idle'].includes(state))return finish(state,age);
          if(state==='manual'&&!clicked)return finish(calculation()?'manual':'command-unavailable',age);
          if(state==='manual')return finish('manual',age);
          if(age>=sampleAfter)return finish('sample',age);
          timer=setTimeout(sample,Math.min(150,Math.max(1,sampleAfter-age)));
          function finish(reason,ms){
            stop();resolve({reason,ms,changes,omitted,low,peak,busy:last==='busy',preparing:last==='preparing',
              progress:reason==='binding'||!Number.isFinite(s.progress)?null:s.progress,
              errors:reason==='binding'||!count?null:Number(count[1])});
          }
        }catch(e){stop();reject(e);}
      }
      if(root&&typeof MutationObserver==='function'){
        observer=new MutationObserver(sample);
        for(const name of ['status','task-errors','provenance','progress']){
          const el=root.getElementById(name);
          if(el)observer.observe(el,{childList:true,subtree:true,characterData:true,attributes:true});
        }
      }
      sample();
    });
  }
  async function failureInfo(attempt){
    if(!attempt.error)return null;
    const phase=known(attempt.context?.phase??attempt.phase,['preparation','calculation','display',
      'execution','export','loading','import','cleanup','initialization','inference','analysis','render']);
    const prefix='/wp-content/plugins/sherloq-browser/assets/';
    const digest=s=>sha(new TextEncoder().encode(s));
    const chain=[];
    let error=attempt.error;
    for(let i=0;error&&i<3;i++,error=error.cause){
      const frames=[];
      for(const line of String(error.stack??'').slice(0,8192).split('\n')){
        const parts=line.match(/^(?:\s*at (?:[^()]*\()?|[^@\s]*@)(https?:\/\/[^\s()]+):(\d{1,8}):(\d{1,8})\)?\s*$/);
        if(!parts)continue;
        try{
          const url=new URL(parts[1]);
          if(url.origin!==new URL(origin).origin||url.username||url.password||!url.pathname.startsWith(prefix))continue;
          const name=decodeURIComponent(url.pathname.slice(prefix.length));
          if(name.length>1024||!/^[-a-zA-Z0-9._/]+\.m?js$/.test(name)||
            name.split('/').some(k=>!k||k.startsWith('.')||k==='private'||k.startsWith('private-')))continue;
          frames.push({assetPathSha256:await digest(name),line:Number(parts[2]),column:Number(parts[3])});
          if(frames.length===3)break;
        }catch{}
      }
      const name=known(error.name,['Error','EngineError','TypeError','RangeError','SyntaxError','ReferenceError',
        'GPUValidationError','GPUOutOfMemoryError','GPUInternalError','RuntimeError','CompileError','LinkError',
        'DOMException','QuotaExceededError','AbortError','TimeoutError','InvalidStateError','NotSupportedError']);
      const code=typeof error.code==='string'&&/^[A-Z][A-Z_0-9]{0,55}$/.test(error.code)?error.code:null;
      const cleanup=Number(!!error.cleanupError)+(Array.isArray(error.cleanupErrors)?error.cleanupErrors.length:0);
      chain.push({name,code,frames,cleanup,hasCause:!!error.cause});
    }
    return {phase,chain};
  }
  async function declaration(){
    if(!local()||docs.get(id)!==panel||!current(panel)||!bound(panel))return null;
    const text=panel.panel?.shadowRoot?.getElementById('provenance')?.textContent;
    if(!text||text.length>1024*1024)return null;
    let r;
    try{r=JSON.parse(text);}catch{return null;}
    if(!r||typeof r!=='object'||Array.isArray(r))return null;
    const {observeRoute}=doubles??await import('./browser/backend.mjs');
    const attempt=r.ui?.failedAttempt??r;
    const metrics=attempt.metrics??{},counts={};
    for(const k of ['elapsedMs','computeMs','loadMs','totalMs','durationMs','processedPixels','width','height']){
      const v=metrics[k];
      if(Number.isFinite(v)&&v>=0&&v<=Number.MAX_SAFE_INTEGER)counts[k]=v;
    }
    return {route:observeRoute(attempt),counts,failedAttempt:attempt!==r,failure:await failureInfo(attempt)};
  }
  return {observe,command,monitor,calculation,declaration,
    resultPanel(){
      if(!local()||docs.size!==2||docs.get(id)!==panel||docs.get('original')!==src||
         !current(panel)||!bound(panel)||!bound(src)||panel.loading||panel.error||panel.openingPreview)return null;
      const ctrl=panel.controller,s=ctrl.snapshot(),imageId=ctrl.input().imageId;
      return imageId!=null&&src.controller.input().imageId===imageId&&(s.hasResult||s.hasReport)&&
        !activeWork(ctrl,s)&&!ctrl.previewPreparationBusy&&!s.previewPending&&!s.openingPresentation&&
        !errorStatus(s.status)?panel:null;
    },
    ownedPanel:()=>local()&&owned(docs.get(id))&&(!panel||panel===docs.get(id))?docs.get(id):null,
    async open(){
    if(!local()||docs.size)return false;
    await ws.openImage(file);src=docs.get('original');return true;
  }};
}

function observed(p){
  if(p.error||p.errorNotice)return 'panel-error';
  if(!p.present)return 'absent';
  if(p.loading)return 'loading';
  if(!p.bound||!p.controller)return 'no-input';
  const r=p.report;
  if(r.error||['error','failed','cancelled','unsupported'].includes(r.status))return 'report-error';
  if(p.busy)return 'busy';
  if(p.controls.attachments.length&&p.controls.attachments.every(a=>a.count===0))return 'empty-attachment';
  if(p.manual)return 'manual';
  if(p.controls.links>0)return 'links';
  if(p.hasReport)return 'report';
  if(p.hasResult)return 'result';
  if(p.preparation||p.previewPending)return 'preparing';
  return 'idle';
}

function canonicalMenu(m){
  return m.canonical===1&&typeof m.favorite==='boolean'&&
    (m.shortcuts===0||m.shortcuts===1&&m.favorite)&&m.count===1+m.shortcuts;
}

export async function menuPanel(page,progress=async()=>{},options={},tool){
  const follow=options.followResult===true;
  const valid=tools.has(tool)&&(!follow||!['original','file.similarity'].includes(tool));
  const doc={schema,scenario:(follow?'panel-':'menu-')+(valid?tool:'unknown'),tool:valid?tool:null,status:'failed',reason:null,
    step:'start',state:null,facts:[]};
  const origin=page.url();
  if(!valid||!local.test(origin))return {...doc,status:'excluded',reason:valid?'not-local':'tool'};
  const viewer=tool==='original',id=viewer?'file.digest':tool;
  let handle,reason='setup';
  const require=(ok,code)=>{if(!ok){reason=code;throw Error();}};
  function guard(){
    require(!page.isClosed?.()&&page.url()===origin,'address');
  }
  async function note(step,values={},milestone=values){
    doc.step=step;doc.facts.push({step,values});
    reason='progress';
    await progress(step,milestone);
  }
  async function read(kind){
    guard();reason='observe';
    const result=await handle.evaluate((r,args)=>r.observe(args),{kind});
    require(result,'address');return result;
  }
  async function click(selector){
    guard();reason='click';
    const item=page.locator('css:light='+selector);
    await startOperation(item,3400);
  }
  async function action(step,selector,kind){
    await note(step+'-click');
    if(selector)await click(selector);
    else{
      // Re-resolve after the milestone. Bind the click to that exact element,
      // so a re-render cannot silently retarget it to the other occurrence.
      guard();reason='command';
      const target=await handle.evaluateHandle((r,key)=>r.command(key),step);
      try{
        const element=target.asElement();
        require(element,'command-changed');
        guard();reason='click';
        await startOperation(element,3400);
      }finally{await target.dispose();}
    }
    const values=kind==='panel'?await quietPanel(await read(kind)):await read(kind);
    await note(step,values);
    return values;
  }
  const done=state=>{doc.state=state;doc.status='finished';return doc;};
  const pending=p=>p.loading||p.busy||p.preparation||p.previewPending&&!p.error&&!p.errorNotice;
  // A visit never clicks Calculate. It still lets an automatic operation
  // settle before leaving the tab. Do the same on return and before closing.
  async function quietPanel(first){
    if(!first.same||!first.active||!first.bound||!pending(first))return first;
    const history=sampleHistory(),start=performance.now();
    for(;;){
      guard();reason='panel-observe';
      const event=await handle.evaluate((r,args)=>r.monitor(args),{clicked:true,sampleAfter:10000,visit:true});
      if(event.reason==='sample'){history.add({...event,ms:performance.now()-start});continue;}
      const last=await read('panel');
      if(event.reason!=='binding'&&last.same&&last.active&&last.bound&&pending(last))continue;
      return history.attach({...last,settled:{reason:event.reason,ms:performance.now()-start,
        busy:first.busy,preparation:first.preparation,previewPending:first.previewPending}});
    }
  }
  async function followPanel(first){
    const started=performance.now();
    const f=doc.follow={clicked:false,observations:[],stop:null};
    const gaps=[4000,11000,30000,60000,90000];
    let noted=false,samples=0,history=sampleHistory();
    if(!first.bound||!first.sameImage)f.stop='binding';
    else if(first.controls.attachments.length&&first.controls.attachments.every(a=>a.count===0))
      f.stop='attachment';
    while(!f.stop){
      if(!noted)await note(f.clicked?'panel-after-click':'panel-watch');
      noted=true;
      guard();reason='panel-observe';
      const sampleAfter=gaps[samples]??gaps.at(-1);
      const data=await handle.evaluate((r,args)=>r.monitor(args),{clicked:f.clicked,sampleAfter});
      if(data.reason==='sample'){
        const sinceStartMs=performance.now()-started;
        history.add({...data,ms:sinceStartMs});
        if(samples++<gaps.length)await note('panel-sample',{...data,sinceStartMs});
        continue;
      }
      const signal=history.attach(data);
      history=sampleHistory();
      f.observations.push(signal);
      await note('panel-signal',signal);
      if(signal.reason!=='manual'||f.clicked){f.stop=signal.reason;break;}
      await note('task-click');
      guard();reason='task-command';
      const target=await handle.evaluateHandle(r=>r.calculation());
      try{
        const element=target.asElement();
        if(!element){f.stop='command-changed';break;}
        reason='task-click';
        await startOperation(element,3400);
        f.clicked=true;
        noted=false;
      }finally{await target.dispose();}
    }
    const result=await quietPanel(await read('panel'));
    f.ms=performance.now()-started;
    f.report=result.report;
    f.hasResult=result.hasResult;f.hasReport=result.hasReport;
    f.bound=result.same&&result.active&&result.bound&&result.sameImage;
    await note('panel-end',{stop:f.stop,ms:f.ms,clicked:f.clicked,bound:f.bound,
      hasResult:f.hasResult,hasReport:f.hasReport,report:f.report});
    if(f.bound&&result.report.read==='json'){
      const data=await handle.evaluate(r=>r.declaration());
      if(data){
        doc.route=data.route;f.counts=data.counts;f.failedAttempt=data.failedAttempt;
        if(data.failure){
          f.failure=data.failure;
          await note('panel-failure',data.failure);
        }
      }
    }
    return result;
  }
  async function retire(step,original=false){
    // Measure the returned tab, never the source tab or a menu-only visit.
    // A picture is ancillary. Always re-read ownership and activity before the click.
    let milestone;
    if(follow&&!original&&doc.follow.stop==='output'&&doc.follow.bound){
      // The progress channel survives loss of the tab. Preserve the existing
      // receipt shape and never duplicate pixel statistics or the digest here.
      const expected=doc.follow.hasResult===true;
      if(expected){
        doc.step='panel-view';reason='progress';
        await progress(doc.step,{viewExpected:true});
      }
      doc.follow.view=await panelView(page,handle,guard);
      if(expected)milestone={viewState:validPanelView(doc.follow.view)?doc.follow.view.state:'unconfirmed'};
    }
    await note(step+'-click',{},milestone);
    const before=original?await read('tabs'):await quietPanel(await read('panel'));
    require(original?before.documents===1&&before.original&&before.source:
      before.documents===2&&before.same&&before.active&&before.owner&&before.source&&!pending(before),'binding');
    // Never compete with a dialog handler owned by the driver. If present,
    // its decision will be visible through the state after the close click.
    let answer='none',dismissal;
    const listen=!original&&page.listenerCount('dialog')===0;
    function handleDialog(dialog){
      answer='dismissed';
      dismissal=dialog.dismiss().catch(()=>{answer='error';});
    }
    if(listen)page.on('dialog',handleDialog);
    try{await click(close);if(dismissal)await dismissal;}
    finally{if(listen)page.off('dialog',handleDialog);}
    const after=await read('tabs');
    if(!original&&after.present&&after.same&&after.active)await quietPanel(await read('panel'));
    await note(step,{...after,dialog:answer,listener:listen,checkedIdle:true});
    return after;
  }
  try{
    await note('start',{id,viewer});
    guard();reason='setup';
    handle=await page.evaluateHandle(install,{origin,id,digest,...parameters(id)});
    const issue=await handle.evaluate(s=>s.reason??null);
    if(issue){
      doc.status='excluded';doc.reason=issue==='fixture'?'fixture':'workspace';return doc;
    }
    await note('import');
    guard();reason='import';
    require(await handle.evaluate(s=>s.open()),'workspace');
    const source=await read('source');await note('source',source);
    if(!source.source||!source.original||source.documents!==1||source.loading||source.error)return done('source-unavailable');
    const initial=await read('menu');await note('catalog',initial);
    if(initial.experimental&&!initial.enabled){
      if(!initial.toggle)return done('unavailable');
      if(!initial.settings)await action('settings','#settings-menu > summary','menu');
      const changed=await action('enabled','#experimental-tools','menu');
      if(changed.settings)await action('collapsed','#settings-menu > summary','menu');
    }
    let menu=await read('menu');
    if(canonicalMenu(menu)&&!menu.open)menu=await action('group',null,'menu');
    await note('menu',menu);
    if(!canonicalMenu(menu))return done(menu.count>1?'ambiguous':'unavailable');
    if(!menu.visible||!menu.available||!menu.open)return done('unavailable');
    require(menu.original&&menu.source&&menu.documents===1,'binding');
    await action('selection',null,'selection');
    const selected=await read('panel');
    const panel=follow?selected:await quietPanel(selected);await note('panel',panel);
    doc.state=observed(panel);
    if(!panel.active||!panel.same||!panel.owner||!panel.source||panel.documents!==2||panel.loading)return done(doc.state);
    if(follow){
      const result=await followPanel(panel);
      doc.state=observed(result);
      if(!doc.follow.bound||pending(result))return done('no-input');
    }
    let home;
    if(viewer){
      const file=await action('file','#file-menu > summary','file');
      if(!file.visible||!file.available||!file.open)return done('unavailable');
      home=await action('home','#show-original','tabs');
    }else home=await action('home',other,'tabs');
    if(!home.original||!home.same||!home.owner||!home.source||home.documents!==2)return done('home-missing');
    const back=await action('back',other,'panel');
    if(!back.active||!back.same||!back.owner||back.documents!==2||!back.source)return done('return-missing');
    doc.state=observed(back);
    const closed=await retire('closed');
    if(closed.present||!closed.source||!closed.original||closed.documents!==1)return done('close-pending');
    if(viewer){
      const empty=await retire('empty',true);
      return done(empty.documents?'close-pending':'original');
    }
    return done(doc.state);
  }catch{doc.reason=reason;}
  finally{
    await finishPending(handle,doc);
    if(handle)try{await handle.dispose();}
    catch{doc.status='failed';doc.reason??='dispose';}
  }
  return doc;
}

// Receiver only. Verify a menu navigation and a bound round trip, never an
// algorithm, a completed calculation, a scientific result or an external link.
export function verifyMenuPanel(answer,tool,follow=false){
  try{
    if(!tools.has(tool)||answer?.tool!==tool||answer.scenario!==(follow?'panel-':'menu-')+tool||answer.schema!==schema||
       !['finished','passed'].includes(answer.status)||answer.reason!==null||!Array.isArray(answer.facts))return false;
    const viewer=tool==='original',id=viewer?'file.digest':tool;
    const recipes=catalog.tools.find(t=>t.id===id).batch;
    const experimental=catalog.batch.some(r=>recipes.includes(r.id)&&r.experimental===true);
    const {operations:ops,family}=parameters(id);
    let index=0;
    const check=ok=>{if(!ok)throw Error();};
    function take(step){
      const fact=answer.facts[index++];
      check(fact?.step===step&&fact.values&&typeof fact.values==='object');reading(fact.values);return fact.values;
    }
    function clicked(step){check(!Object.keys(take(step+'-click')).length);return take(step);}
    const home=v=>v.documents===1&&v.source===true&&v.original===true&&v.present===false&&v.active===false;
    const pair=v=>v.documents===2&&v.source===true&&v.present===true&&v.same===true&&v.owner===true;
    const active=v=>pair(v)&&v.active===true&&v.original===false;
    function inspect(p){
      check(active(p)&&p.loading===false&&p.error===false&&p.visible===true&&p.controller===true&&p.shadow===true&&
        p.bound===true&&p.sameImage===true&&p.selected===true&&p.errorNotice===false&&
        p.trace.join('|')==='tool-selected|tool-adopt-start|tool-adopt-end');
      const c=p.controls,r=p.report;
      check(Number.isSafeInteger(c.total)&&c.total>0&&c.examined===Math.min(c.total,384)&&
        Number.isSafeInteger(c.visible)&&c.visible>=0&&c.visible<=c.examined&&
        Number.isSafeInteger(c.enabled)&&c.enabled>=0&&c.enabled<=c.visible&&
        Array.isArray(c.ids)&&c.ids.length<=20&&Array.isArray(c.attachments)&&Array.isArray(c.run));
      check(['json','absent','limit'].includes(r.read)&&r.source!==false&&!r.error&&
        (!r.specified||ops.includes(r.operation))&&observed(p)!=='report-error');
    }
    const start=take('start');check(start.id===id&&start.viewer===viewer);
    take('import');
    const src=take('source');check(home(src)&&src.ready===true&&src.loading===false&&src.error===false&&src.visible===true);
    const first=take('catalog');check(home(first)&&first.experimental===experimental);
    if(experimental&&!first.enabled){
      check(first.toggle===true);
      if(!first.settings)check(clicked('settings').settings===true);
      const changed=clicked('enabled');check(changed.enabled===true);
      if(changed.settings)check(clicked('collapsed').settings===false);
    }
    const group=answer.facts[index]?.step==='group-click'?clicked('group'):null;
    if(group)check(group.open===true);
    const menu=take('menu');
    const identity=['canonical','shortcuts','favorite','family'];
    const observations=[first,...(group?[group]:[]),menu];
    if(observations.some(m=>identity.some(k=>Object.hasOwn(m,k)))){
      check(canonicalMenu(menu)&&menu.family===family);
      for(const m of observations){
        if(m===first&&experimental&&!first.enabled&&first.count===0)continue;
        check(m.count===menu.count&&identity.every(k=>m[k]===menu[k]));
      }
    }else{
      // Earlier returns could demonstrate a click only with one occurrence.
      check(menu.count===1);
    }
    check(home(menu)&&menu.open===true&&menu.visible===true&&
      menu.available===true&&menu.experimental===experimental&&(!experimental||menu.enabled===true));
    const selected=clicked('selection');check(selected.present===true&&selected.same===true&&selected.error===false);
    inspect(take('panel'));
    if(follow){
      const f=answer.follow;
      if(f&&Object.hasOwn(f,'view'))check(validPanelView(f.view));
      check(f&&f.stop==='output'&&f.bound===true&&(f.hasReport===true||f.hasResult===true)&&
        !f.failure&&!f.failedAttempt&&typeof f.hasResult==='boolean'&&typeof f.hasReport==='boolean'&&
        Number.isFinite(f.ms)&&f.ms>=0&&typeof f.clicked==='boolean'&&f.observations.length===(f.clicked?2:1));
      let totalSamples=0;
      const samples=()=>{
        while(answer.facts[index]?.step==='panel-sample'){
          const sample=take('panel-sample');
          check(++totalSamples<=5&&sample.reason==='sample'&&sample.sinceStartMs>=0&&sample.sinceStartMs<=f.ms);
        }
      };
      take('panel-watch');samples();
      if(f.clicked){
        check(isDeepStrictEqual(take('panel-signal'),f.observations[0])&&f.observations[0].reason==='manual');
        take('task-click');take('panel-after-click');samples();
      }
      check(isDeepStrictEqual(take('panel-signal'),f.observations.at(-1))&&f.observations.at(-1).reason==='output');
      const end=take('panel-end');
      check(end.stop===f.stop&&end.clicked===f.clicked&&end.bound&&end.hasReport===f.hasReport&&
        end.hasResult===f.hasResult&&end.ms===f.ms&&isDeepStrictEqual(end.report,f.report)&&
        (!end.hasReport||end.report.read==='json'&&end.report.status==='ok')&&
        !['error','failed','cancelled','unsupported','partial'].includes(end.report.status)&&
        end.report.source!==false&&!end.report.error&&
        (!end.report.specified||ops.includes(end.report.operation)));
    }else check(!answer.follow);
    if(viewer){
      const file=clicked('file');check(active(file)&&file.open===true&&file.visible===true&&file.available===true);
    }
    const original=clicked('home');check(pair(original)&&original.original===true&&original.active===false);
    const back=clicked('back');inspect(back);
    const closed=clicked('closed');check(home(closed)&&(!Object.hasOwn(closed,'checkedIdle')?
      closed.dialog==='none'||closed.listener===true&&closed.dialog==='accepted':
      closed.checkedIdle===true&&closed.dialog==='none'&&!back.busy&&!back.preparation&&!back.previewPending));
    if(viewer){
      const empty=clicked('empty');check(empty.documents===0&&empty.original===false&&empty.source===false&&
        empty.present===false&&empty.dialog==='none');
    }
    return answer.step===(viewer?'empty':'closed')&&answer.state===(viewer?'original':observed(back))&&
      index===answer.facts.length;
  }catch{return false;}
}
