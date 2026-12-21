// Only the owned, isolated, headless /lab/ page. Never use a system shortcut,
// window manager or synthesized fullscreen state. All dimensions are CSS px.
const schema='sherloq.display-ui/1',scenario='display-ui';
const local=/^http:\/\/127\.0\.0\.1:\d+\/lab\/(?:\?sherloqSession=[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})?$/;
const sizes=[[1440,900],[951,900],[950,900],[820,1180],[761,980],[760,980],[431,844],[430,844],[390,844]];
const actions=[];
for(const [i,[width,height]] of [...sizes,...sizes.slice(0,-1).reverse()].entries()){
  const step=(i<sizes.length?'down-':'up-')+width;
  actions.push({step,width,height,kind:'viewport'});
  if(i<sizes.length&&[820,390].includes(width)){
    const tag=width===820?'tablet':'phone';
    for(const [suffix,selector,kind] of [
      ['fold','#toggle-tools','fold'],['file','#file-menu > summary','file'],
      ['file-close','#file-menu > summary','fold'],['settings','#settings-menu > summary','settings'],
      ['settings-close','#settings-menu > summary','fold'],['show','#toggle-tools','show']
    ])actions.push({step:tag+'-'+suffix,width,height,selector,kind});
  }
}
const sequence=['start','enter','exit','settled',...actions.map(a=>a.step),'finish'];

// Serialized by Playwright. Keep raw browser messages and DOM identities local.
function install(){
  const here=location.href,ws=globalThis.labWorkspace,state=ws?.state;
  const by=id=>document.getElementById(id);
  const button=by('fullscreen'),root=document.documentElement;
  const owned=()=>self===top&&here===location.href&&globalThis.labWorkspace===ws&&ws?.state===state&&
    state?.documents?.size===0&&document.documentElement===root&&button===by('fullscreen');
  if(!/^http:\/\/127\.0\.0\.1:\d+\/lab\/(?:\?sherloqSession=[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})?$/.test(here)||
     !owned()||state.language!=='fr'||state.toolsVisible!==true||button?.tagName!=='BUTTON'||
     localStorage.getItem('sherloq.workspace.preferences')!==null||localStorage.getItem('sherloq.workspace.tools')!==null||
     document.fullscreenElement||by('file-menu')?.open||by('settings-menu')?.open)return null;
  const owner=()=>!('fullscreenElement' in document)?'unavailable':
    !document.fullscreenElement?'none':document.fullscreenElement===root?'root':'other';
  const message=()=>by('workspace-status')?.textContent??'';
  const initial=message(),events=[];
  let clicks=0,trusted=0,changes=0,errors=0,rescue=false;
  function click(event){
    if(event.target!==button&&!button.contains(event.target))return;
    clicks++;if(event.isTrusted)trusted++;
  }
  function event(e){
    if(e.type==='fullscreenchange')changes++;else errors++;
    if(events.length<8)events.push({type:e.type==='fullscreenchange'?'change':'error',owner:owner(),
      trusted:e.isTrusted===true,root:e.target===root});
  }
  document.addEventListener('click',click,true);
  document.addEventListener('fullscreenchange',event,true);
  document.addEventListener('fullscreenerror',event,true);
  const visible=node=>!!node&&!node.hidden&&node.getClientRects().length>0&&
    getComputedStyle(node).visibility==='visible'&&getComputedStyle(node).display!=='none';
  const inside=r=>r.width>0&&r.height>0&&r.left>=-0.5&&r.top>=-0.5&&
    r.right<=innerWidth+0.5&&r.bottom<=innerHeight+0.5;
  function access(node){
    if(!node)return 'missing';
    if(!visible(node))return 'hidden';
    if(node.disabled||node.closest('[inert]')||node.getAttribute('aria-disabled')==='true')return 'disabled';
    const rect=node.getBoundingClientRect();
    if(!inside(rect))return 'clipped';
    const hit=document.elementFromPoint(rect.left+rect.width/2,rect.top+rect.height/2);
    return hit&&node.contains(hit)?'hit':'covered';
  }
  function full(){
    if(!owned())throw Error();
    return {owner:owner(),enabled:typeof document.fullscreenEnabled==='boolean'?document.fullscreenEnabled:null,
      request:typeof root.requestFullscreen==='function',exit:typeof document.exitFullscreen==='function',
      button:access(button),clicks,trusted,changes,errors,events:events.slice(),rescue,
      notice:!!message()&&message()!==initial};
  }
  async function leave(){
    // Only undo a request initiated here. The primary exit is the second UI click.
    if(owned()&&clicks&&owner()==='root'&&!rescue){
      rescue=true;
      try{await document.exitFullscreen();}catch{}
    }
    return full();
  }
  async function close(){
    try{return await leave();}
    finally{
      document.removeEventListener('click',click,true);
      document.removeEventListener('fullscreenchange',event,true);
      document.removeEventListener('fullscreenerror',event,true);
    }
  }
  const n=v=>Number.isFinite(v)&&v>=0&&v<100000?Math.round(v):null;
  const frame=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  async function viewport(){
    await frame();
    if(!owned())throw Error();
    const tools=by('toolbox'),app=by('workspace-app'),toggle=by('toggle-tools');
    const bar=app.querySelector('.app-toolbar'),file=by('file-menu'),settings=by('settings-menu');
    const pressed=toggle.getAttribute('aria-pressed');
    let saved=null;
    try{const v=JSON.parse(localStorage.getItem('sherloq.workspace.preferences'))?.toolsVisible;
      if(typeof v==='boolean')saved=v;}catch{}
    function popup(details,id){
      if(!details.open)return null;
      const box=details.querySelector('div');
      return {within:visible(box)&&inside(box.getBoundingClientRect()),action:access(by(id))};
    }
    const box=tools.getBoundingClientRect(),desk=by('workspace-desk').getBoundingClientRect();
    return {width:n(innerWidth),height:n(innerHeight),owner:owner(),tools:state.toolsVisible===true,
      pressed:pressed==='true'?true:pressed==='false'?false:null,collapsed:app.classList.contains('tools-hidden'),
      displayed:visible(tools),saved,toolsWidth:n(box.width),overlay:getComputedStyle(tools).position==='absolute',
      overlaps:box.width>0&&box.right>desk.left+1&&box.left<desk.right&&box.bottom>desk.top&&box.top<desk.bottom,
      deskWidth:n(desk.width),deskHeight:n(desk.height),toolbarHeight:n(bar.getBoundingClientRect().height),
      overflow:n(Math.max(0,bar.scrollWidth-bar.clientWidth)),
      toggle:access(toggle),full:access(button),open:access(by('open-image')),welcome:access(by('welcome-open')),
      file:access(file.querySelector('summary')),settings:access(settings.querySelector('summary')),
      filePopup:popup(file,'open-file-menu'),settingsPopup:popup(settings,'export-settings')};
  }
  return {full,leave,viewport,close};
}

export async function displayUi(page,progress=async()=>{},{recordOnly=false}={}){
  const doc={schema,scenario,status:'failed',reason:null,step:'start',facts:[]};
  const here=page.url();
  if(!local.test(here))return {...doc,status:'excluded',reason:'not-local'};
  const initial=page.viewportSize();
  if(initial?.width!==1440||initial.height!==900)return {...doc,status:'excluded',reason:'viewport'};
  let phase='setup',handle,resized=false;
  function guard(){
    if(page.url()!==here){phase='address';throw Error();}
  }
  async function note(values){
    doc.facts.push({step:doc.step,values});
    phase='progress';await progress(doc.step,values);
  }
  async function click(selector){
    phase='click';guard();
    await page.locator('css:light='+selector).click({timeout:4000});
  }
  async function observe(){
    phase='observe';guard();
    return handle.evaluate(s=>s.full());
  }
  async function transition(previous){
    // This workspace has no document. Only the fullscreen transition is observed.
    const until=Date.now()+2200;
    let facts;
    do{
      facts=await observe();
      if(facts.errors>previous.errors||facts.changes>previous.changes||(!previous.notice&&facts.notice))break;
      await new Promise(resolve=>setTimeout(resolve,35));
    }while(Date.now()<until);
    return facts;
  }
  async function close(){
    const h=handle;handle=null;
    try{return await h.evaluate(s=>s?.close()??null);}finally{await h.dispose();}
  }
  try{
    handle=await page.evaluateHandle(install);
    if(!await handle.evaluate(s=>!!s)){doc.status='excluded';doc.reason='precondition';return doc;}
    const start=await observe();await note(start);
    doc.step='enter';await click('#fullscreen');
    const entered=await transition(start);await note(entered);
    doc.step='exit';
    const before=await observe();
    if(before.owner==='root'){
      await click('#fullscreen');await note(await transition(before));
    }else await note(before);
    doc.step='settled';phase='exit';
    const settled=await handle.evaluate(s=>s.leave());await note(settled);
    if(!['none','unavailable'].includes(settled.owner)){doc.reason='still-fullscreen';return doc;}
    for(const action of actions){
      doc.step=action.step;guard();
      if(action.selector)await click(action.selector);
      else{
        phase='resize';resized=true;
        await page.setViewportSize({width:action.width,height:action.height});
      }
      phase='observe';guard();
      await note(await handle.evaluate(s=>s.viewport()));
    }
    doc.step='finish';phase='cleanup';
    const finish=await close();
    await note(finish);
    doc.status='passed';
    if(!recordOnly&&!verifyDisplayUi(doc)){doc.status='failed';doc.reason='observations';}
  }catch{doc.reason=phase;}
  finally{
    if(handle)try{doc.cleanup=await close();}catch{doc.cleanup=null;}
    if(resized&&page.url()===here){
      const size=page.viewportSize();
      if(size?.width!==initial.width||size.height!==initial.height){
        try{await page.setViewportSize(initial);}catch{doc.status='failed';doc.reason??='viewport-restore';}
      }
    }
  }
  return doc;
}

function transition(v,n){
  return v.request===true&&v.exit===true&&v.enabled===true&&v.button==='hit'&&
    v.owner===(n===1?'root':'none')&&v.clicks===n&&v.trusted===n&&v.changes===n&&v.errors===0&&
    v.rescue===false&&Array.isArray(v.events)&&v.events.length===n&&
    v.events.every((e,i)=>e.type==='change'&&e.trusted===true&&e.root===true&&e.owner===(i?'none':'root'));
}
function matchViewport(v,{width,height,kind}){
  const shown=kind==='viewport'||kind==='show',drawer=width<=760;
  const popup=(value,opened)=>opened?value?.within===true&&value.action==='hit':value===null;
  const inMenu=kind==='file'||kind==='settings';
  // An open menu may cover unrelated controls. Its summary and own action
  // must still be reachable, and all controls are probed again after closing.
  const control=key=>v[key]==='hit'||(inMenu&&kind!==key&&v[key]==='covered');
  return v.width===width&&v.height===height&&v.owner==='none'&&
    v.tools===shown&&v.pressed===shown&&v.collapsed===!shown&&v.displayed===shown&&
    v.overlay===drawer&&v.overlaps===(shown&&drawer)&&v.toolsWidth===(shown?(drawer?230:width<=950?205:235):0)&&
    (kind==='viewport'||v.saved===shown)&&Number.isSafeInteger(v.deskWidth)&&v.deskWidth>0&&v.deskWidth<=width&&
    Number.isSafeInteger(v.deskHeight)&&v.deskHeight>0&&v.deskHeight<=height&&
    Number.isSafeInteger(v.toolbarHeight)&&v.toolbarHeight>0&&v.toolbarHeight<height&&v.overflow===0&&
    control('toggle')&&control('file')&&control('settings')&&(width<=430?v.full==='hidden':control('full'))&&
    control('open')&&
    (inMenu||drawer&&shown?['hit','covered'].includes(v.welcome):v.welcome==='hit')&&
    popup(v.filePopup,kind==='file')&&popup(v.settingsPopup,kind==='settings');
}
export function verifyDisplayUi(doc){
  try{
    if(doc?.schema!==schema||doc.scenario!==scenario||doc.status!=='passed'||doc.reason!==null||
       doc.step!=='finish'||!Array.isArray(doc.facts)||doc.facts.length!==sequence.length||
       !sequence.every((step,i)=>doc.facts[i].step===step))return false;
    const rows=doc.facts.map(f=>f.values);
    return transition(rows[0],0)&&transition(rows[1],1)&&transition(rows[2],2)&&transition(rows[3],2)&&
      actions.every((a,i)=>matchViewport(rows[i+4],a))&&transition(rows.at(-1),2);
  }catch{return false;}
}
