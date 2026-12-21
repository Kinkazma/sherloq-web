// One JPEG, one Classic calculation. Track draws on this panel only.
// The receiver interprets the observations. No raster is read or copied.
import {interactionWait,startOperation} from './open-ui.mjs';
import {finishPending} from './sampling.mjs';

const scenario='ela-radicalisation',schema='sherloq.ela-radicalisation/1';
const digest='988caec6008e07951122ba27682129b5bc9f596b3efd506fede02116be92e3ad';
const local=/^http:\/\/127\.0\.0\.1:\d+\/lab\/(?:\?sherloqSession=[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})?$/;
const button='#workspace-desk > .document-window.selected > .panel-host #ela-radicalisation';
const positions=[0.4,1.8,1.4];
const messages=['prepare-visible-preview','park-visible-preview','capabilities','read-window','cancel-preview','preview-classic','load','other'];

// Serialized in the isolated page. Enable the preference before opening the
// panel and restore it after closure to avoid restarting a live calculation.
async function install({origin,digest,messages},doubles){
  const ws=globalThis.labWorkspace,docs=ws?.state?.documents,id='ela.classic';
  const local=()=>self===top&&location.href===origin&&globalThis.labWorkspace===ws&&ws?.state?.documents===docs;
  if(!local()||docs?.size!==0||ws.state.language!=='fr'||ws.state.layout!=='tabs')return {reason:'workspace'};
  const {makeInputs}=doubles??await import('./browser/inputs.mjs');
  const {watchDraws}=doubles??await import('./browser/views.mjs');
  const input=await makeInputs({fixture:'jpeg-edit',sizeMP:1,portableControl:true,jpegComponents:3});
  const [file]=input.files;
  if(input.files.length!==1||file?.type!=='image/jpeg'||input.hashes[0]!==digest)return {reason:'fixture'};
  let original,panel,reportId,ctx,draw,previous,armed=false,dragging=false,runs=0,frames=0;
  const root=()=>panel?.panel?.shadowRoot;
  const get=key=>root()?.getElementById(key);
  const shown=el=>!!el?.isConnected&&!el.hidden&&el.getClientRects().length>0&&
    getComputedStyle(el).visibility==='visible'&&(!el.checkVisibility||el.checkVisibility({checkOpacity:true}));
  const ownedPanel=()=>{
    const r=local()&&docs.get(ws.state.active);
    return r&&r.controller?.input()?.file===file?r:null;
  };
  const owner=()=>!!panel&&ownedPanel()===panel&&docs.get(id)===panel&&docs.get('original')===original&&
    !panel.closed&&docs.size===2&&shown(panel.element);
  const visible=()=>owner()&&!document.hidden&&shown(ctx.canvas)&&ctx.canvas.width>0&&ctx.canvas.height>0&&
    !ctx.isContextLost?.()&&get('layer')?.value==='result';
  function preference(){
    if(!local()||docs.size!==0)return null;
    return {checked:document.getElementById('experimental-tools')?.checked===true,
      saved:JSON.parse(localStorage.getItem('sherloq.workspace.preferences'))?.experimentalTools===true,
      listed:!!document.querySelector('#tool-tree button.tool-open[data-tool-id="ela.bitrate"]')};
  }
  // The result controller does not mark its bounded radical-frame read as
  // busy. Hold only pending request numbers, never messages or image data.
  const proto=Worker.prototype,saved=Object.getOwnPropertyDescriptor(proto,'postMessage');
  const active=new Set(),workers=new WeakSet();
  const extra={};
  let tiles=0,displayBits;
  function observe(worker,key){
    // prepare() can synchronously paint a frozen copy of the previous view
    // before scheduling read-display in a microtask. Begin at actual send.
    draw?.reset();
    const clean=()=>{
      worker.removeEventListener('message',answer,true);
      worker.removeEventListener('error',clean);
      worker.removeEventListener('messageerror',clean);
      active.delete(clean);
    };
    const answer=e=>{
      if(e.data?.fatal||e.data?.id===key&&('result' in e.data||'error' in e.data))clean();
    };
    worker.addEventListener('message',answer,true);
    worker.addEventListener('error',clean);
    worker.addEventListener('messageerror',clean);
    active.add(clean);
  }
  function post(message){
    const answer=Reflect.apply(saved.value,this,arguments);
    if(message?.action==='run'&&message.payload?.operation===id){runs++;workers.add(this);}
    else if(message?.action==='radical-frame'){frames++;workers.add(this);observe(this,message.id);}
    else if(workers.has(this)){
      if(message?.action==='read-display'){
        tiles++;observe(this,message.id);
        const bits=message.payload?.display?.radicalisation?.removed;
        displayBits=bits==null?null:Number.isFinite(bits)&&bits>=0&&bits<=2?bits:-1;
      }else{
        const kind=messages.includes(message?.action)?message.action:'other';
        extra[kind]=(extra[kind]??0)+1;
      }
    }
    return answer;
  }
  async function open(){
    if(!local()||docs.size)return false;
    await ws.openImage(file);original=docs.get('original');
    if(!original||ownedPanel()!==original||docs.size!==1)return false;
    Object.defineProperty(proto,'postMessage',{...saved,value:post});armed=true;
    await ws.openTool(id);panel=docs.get(id);
    if(!owner())return false;
    ctx=get('canvas')?.getContext('2d');
    if(!ctx)return false;
    // Exclude the previously retained frame while the next tile is in flight.
    draw=watchDraws(ctx,()=>!active.size&&visible());
    return true;
  }
  function dispose(){
    if(armed&&proto.postMessage===post)Object.defineProperty(proto,'postMessage',saved);
    armed=false;
    for(const cancel of active)cancel();
    draw?.restore();draw=null;
  }
  function activity(){
    const ctrl=panel.controller,s=ctrl.snapshot();
    const busy=!!(s.busy||ctrl.busy||s.sherloqScheduling?.active||s.sherloqScheduling?.pending);
    const error=!!panel.error||/^(erreur\b|annul|échec|analyse suspendue)|cliquez sur calculer/i.test(s.status??'');
    // previewInputActive is held from pointerdown to pointerup by the panel.
    // During our drag, count actual in-flight work, not our own held pointer.
    const preparing=!!(ctrl.importing||!dragging&&ctrl.previewPreparationBusy||panel.loading||s.previewPending||active.size);
    return {busy,preparing,error,waiting:busy||!error&&preparing};
  }
  function arm(){
    if(!owner()||activity().waiting)return false;
    previous=draw.last;draw.reset();return true;
  }
  function slide(value,first){
    const el=get('ela-removed');
    if(!owner()||!shown(el)||el.disabled)return false;
    const send=(type,buttons)=>el.dispatchEvent(new PointerEvent(type,{bubbles:true,composed:true,
      pointerId:45,isPrimary:true,pointerType:'mouse',buttons,button:type==='pointermove'?-1:0}));
    if(first){dragging=true;send('pointerdown',1);}
    if(value===null){send('pointerup',0);dragging=false;}
    else{send('pointermove',1);el.value=String(value);}
    el.dispatchEvent(new Event(value===null?'change':'input',{bubbles:true,composed:true}));
    return true;
  }
  function read(phase){
    if(!owner())return {fault:'ownership'};
    const state=activity();
    if(state.waiting)return {waitingFor:state.busy?'calculation':'preparation',sample:{runs,frames}};
    const text=get('provenance')?.textContent;
    let report;
    if(text&&text.length<=2097152)try{report=JSON.parse(text);}catch{}
    if(phase==='classic'&&typeof report?.id==='string'&&report.id.length>0&&report.id.length<=256)reportId=report.id;
    const ref=panel.controller.input(),s=panel.controller.snapshot(),post=report?.ui?.postProcessing;
    const button=get('ela-radicalisation'),el=get('ela-removed'),tip=get('ela-radical-info');
    const changed=draw.last!==null&&draw.last!==previous;
    const num=x=>Number.isFinite(x)&&x>=0&&x<=2?x:-1;
    const values={runs,frames,tiles,extra:{...extra},displayBits,draws:draw.count,changed,visible:visible(),error:state.error,
      source:ref?.hash===digest&&ref.source?.width===1000&&ref.source.height===1000&&
        report?.ui?.sourceSha256===digest&&report?.provenance?.originalSha256===digest,
      same:!!reportId&&reportId===report?.id,valid:report?.operation===id&&report.status==='ok'&&!report.error,
      classic:get('ela-mode')?.value==='classic'&&get('ela-tab-classic')?.getAttribute('aria-selected')==='true',
      exact:s.hasResult===true,pressed:button?.getAttribute('aria-pressed')==='true',slider:shown(el),
      value:shown(el)?num(Number(el.value)):null,
      post:post==null?null:post.operation==='ela.bitrate'&&post.input==='ela.classic.rgb8'?num(post.params?.removed):-1};
    if(phase==='classic')Object.assign(values,{
      button:shown(button)&&!button.disabled&&button.textContent==='Radicalisation'&&
        button.previousElementSibling===get('ela-synthesis')&&button.closest('#classic-controls')!==null,
      tip:shown(tip)&&button?.getAttribute('aria-describedby')===tip.id&&tip.getAttribute('role')==='tooltip'&&
        tip.textContent.includes('dernier bit')});
    if(phase==='enabled')values.range=[el?.min,el?.max,el?.step].map(x=>num(Number(x)));
    const draft=phase.startsWith('drag-');
    return {values,pending:!state.error&&(!draw.count||draft===values.exact)};
  }
  async function close(){
    if(!owner()||activity().waiting)return null;
    dispose();
    const {pending,refused}=await ws.closeAll();
    return {pending,refused,documents:docs.size};
  }
  function release(){
    if(!dragging||!owner())return;
    get('ela-removed')?.dispatchEvent(new PointerEvent('pointercancel',{bubbles:true,composed:true,pointerId:45}));
    dragging=false;
  }
  return {preference,ownedPanel,open,arm,slide,read,close,dispose,release};
}

export async function elaRadicalisation(page,progress=async()=>{}){
  const doc={schema,scenario,status:'failed',step:'initial',reason:null,facts:[]};
  const origin=page.url();
  if(!local.test(origin))return {...doc,status:'excluded',reason:'not-local'};
  const wait=interactionWait(progress);
  let handle,reason='setup';
  const check=(v,code)=>{if(!v||page.url()!==origin||page.isClosed?.()){reason=code;throw Error();}};
  async function record(values){
    check(values,'ownership');
    doc.facts.push({step:doc.step,values});reason='progress';await progress(doc.step,values);
    return values;
  }
  async function preference(step){
    doc.step=step;reason='settings';
    const box=page.locator('css:light=#experimental-tools'),menu=page.locator('css:light=#settings-menu > summary');
    if(!await box.isVisible())await startOperation(menu);
    await startOperation(box);
    if(await box.isVisible())await startOperation(menu);
    return record(await handle.evaluate(s=>s.preference()));
  }
  async function observe(){
    reason='observe';
    const answer=await wait(doc.step,()=>handle.evaluate(async(s,phase)=>{
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      return s.read(phase);
    },doc.step),5000,32);
    check(!answer.fault,'ownership');
    await record(answer.values);
    check(!answer.pending,'display-unavailable');
  }
  async function arm(step){
    doc.step=step;reason='control';check(await handle.evaluate(s=>s.arm()),'ownership');
  }
  try{
    handle=await page.evaluateHandle(install,{origin,digest,messages});
    const issue=await handle.evaluate(s=>s.reason??null);
    if(issue)return Object.assign(doc,{status:'excluded',reason:issue});
    const initial=await record(await handle.evaluate(s=>s.preference()));
    if(initial.checked)return Object.assign(doc,{status:'excluded',reason:'preference'});
    await preference('experimental');
    doc.step='classic';reason='open';check(await handle.evaluate(s=>s.open()),'attachment');
    await wait('ready',()=>handle.evaluate(s=>s.read('classic'))).then(v=>check(!v.fault,'ownership'));
    reason='tooltip';await page.locator(button).hover();await observe();
    await arm('enabled');await startOperation(page.locator(button));await observe();
    for(const [i,value] of [...positions,null].entries()){
      await arm(value===null?'commit':'drag-'+i);
      check(await handle.evaluate((s,a)=>s.slide(a.value,a.first),{value,first:i===0}),'slider');
      await observe();
    }
    await arm('back');await startOperation(page.locator(button));await observe();
    doc.step='close';reason='closure';await record(await handle.evaluate(s=>s.close()));
    await preference('restored');doc.status='finished';
  }catch{doc.reason=reason;}
  finally{
    if(handle&&doc.status==='failed')try{await handle.evaluate(s=>s.release?.());}catch{doc.releaseUnconfirmed=true;}
    await finishPending(handle,doc);
    if(handle){
      try{await handle.evaluate(s=>s.dispose?.());}catch{doc.status='failed';doc.reason??='release';}
      try{await handle.dispose();}catch{doc.status='failed';doc.reason??='dispose';}
    }
  }
  return doc;
}

const exact=(v,w)=>v&&typeof v==='object'&&Object.keys(v).length===Object.keys(w).length&&
  Object.entries(w).every(([k,x])=>Object.hasOwn(v,k)&&v[k]===x);
export function verifyElaRadicalisation(doc){
  try{
    const steps=['initial','experimental','classic','enabled',...positions.map((_,i)=>'drag-'+i),'commit','back','close','restored'];
    const {facts,status}=doc;
    if(!['finished','passed'].includes(status)||!Array.isArray(facts)||facts.length!==steps.length||
      !exact(doc,{schema,scenario,status,step:'restored',reason:null,facts}))return false;
    for(const [i,step] of steps.entries()){
      const item=facts[i],v=item.values;
      if(!exact(item,{step,values:v}))return false;
      if(['initial','experimental','restored'].includes(step)){
        const on=step==='experimental';
        if(!exact(v,{checked:on,saved:on,listed:on}))return false;
        continue;
      }
      if(step==='close'){if(!exact(v,{pending:0,refused:0,documents:0}))return false;continue;}
      const draft=step.startsWith('drag-'),pressed=!['classic','back'].includes(step);
      const extra={};
      if(step==='classic')Object.assign(extra,{button:true,tip:true});
      if(step==='enabled'){
        if(!Array.isArray(v.range)||JSON.stringify(v.range)!=='[0,2,0.1]')return false;
        extra.range=v.range;
      }
      const expectedBits=step==='commit'?positions.at(-1):pressed?1:null;
      if(![v.draws,v.tiles].every(x=>Number.isSafeInteger(x)&&x>0)||
        draft&&v.tiles!==facts[3].values.tiles||
        !v.extra||typeof v.extra!=='object'||Array.isArray(v.extra)||Object.entries(v.extra).some(
          ([k,n])=>!messages.includes(k)||!Number.isSafeInteger(n)||n<1)||
        i>2&&(v.tiles<facts[i-1].values.tiles||Object.entries(facts[i-1].values.extra).some(([k,n])=>!(v.extra[k]>=n)))||
        !exact(v,{...extra,tiles:v.tiles,extra:v.extra,displayBits:expectedBits,
        runs:1,frames:i>=4?1:0,draws:v.draws,changed:true,visible:true,error:false,source:true,same:true,
        valid:true,classic:true,exact:!draft,pressed,slider:pressed,
        value:draft?positions[i-4]:step==='commit'?positions.at(-1):pressed?1:null,
        post:expectedBits}))return false;
    }
    return true;
  }catch{return false;}
}
