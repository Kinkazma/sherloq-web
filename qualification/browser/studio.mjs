// Real SHERLOQ Web controls in a disposable page. No screenshot or pixel readback.
import {hashFile,makeInputs} from './inputs.mjs';
import {fixtureShapes} from './fixtures.mjs';
import {watchDraws} from './views.mjs';
import {terminalUiCheck,validUiTimeout,trackPanel} from './proxy.mjs';

const root='/wp-content/plugins/sherloq-browser/assets/';
const lesson={
  edited:'6a9ccf18055dca0879f6f2aa03ce0c6ed21b18b9da1ca3b6e4cc9b17c0e9f840',
  original:'c3b956b65baa95b15b096d153d35b689a04519a6153366bd40b16262254f850d',
  outlines:'9aeebfae7f6e293d17da8c7dfa9f8f2c27a057d820f4b9d950cfa506618a95d3'
};
const steps=['1','2','3','4.1','4.2','5.1','5.2','6.1','6.2'];
const cases={
  resize:['inspection.histogram','color-chart',1],
  experimental:['ela.bitrate','color-chart',1],
  'pca-3d':['colors.pca','color-chart'],
  'tutorial-ela':['ela.classic','tutorial-ela',5284*3523/1e6]
};
const now=()=>performance.now();
const frame=()=>new Promise(resolve=>requestAnimationFrame(resolve));
const painted=async()=>{await frame();await frame();};
const size=element=>{
  const {width,height}=element.getBoundingClientRect();
  return [width,height];
};
const visible=element=>!!element?.isConnected && !element.hidden &&
  getComputedStyle(element).visibility==='visible' && size(element).every(n=>n>0);
const near=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=1;
const shape=(a,b)=>Array.isArray(a)&&a.length===2&&near(a[0],b[0])&&near(a[1],b[1]);
const nativeSize=(a,b)=>Array.isArray(a)&&a.length===2&&a[0]===b[0]&&a[1]===b[1];
class Check extends Error {}
function need(test,code){if(!test)throw new Check(code);}
function click(control){
  need(visible(control)&&!control.disabled&&!control.closest('[inert]'),'INACTIVE_CONTROL');
  control.click();
}
function key(control,key,shiftKey=false){
  const event=new KeyboardEvent('keydown',{key,shiftKey,bubbles:true,composed:true,cancelable:true});
  control.dispatchEvent(event);
  return event.defaultPrevented;
}

export function acceptsStudio({row,modes,sample,timeout,collect}={}){
  const scenario=row?.params?.scenario;
  if(row?.kind!=='studio'||row.runnable===false||typeof scenario!=='string'||
      !Object.hasOwn(cases,scenario)||Object.keys(row.params).length!==1||!Array.isArray(modes)||
      modes.length!==1||modes[0]!=='auto'||sample!=null||row.sample!==undefined||
      row.series!==undefined||row.seed!==undefined||row.portableControl||row.expectedReferences?.length||
      !validUiTimeout(timeout,collect))return false;
  const [config,fixture,mp]=cases[scenario];
  if(row.config!==config||row.operation!==config||row.fixture!==fixture)return false;
  if(scenario==='tutorial-ela')return row.sizeMP===mp&&nativeSize(row.native,[5284,3523])&&
    (row.inputHashes===undefined||Array.isArray(row.inputHashes)&&
      row.inputHashes.length===1&&row.inputHashes[0]===lesson.edited);
  return row.native===undefined&&row.inputHashes===undefined&&Number.isSafeInteger(row.sizeMP)&&
    (scenario==='pca-3d'?Object.hasOwn(fixtureShapes,row.sizeMP):row.sizeMP===mp);
}

export function studioPassed(s){
  if(s?.schema!=='sherloq.studio/1'||s.driver!=='synthetic-dom'||s.trusted!==false||
     typeof s.sourceSha256!=='string'||!/^[a-f0-9]{64}$/.test(s.sourceSha256)||
     !Number.isSafeInteger(s.width)||s.width<=0||
     !Number.isSafeInteger(s.height)||s.height<=0||s.closed!==true)return false;
  if(s.scenario==='tutorial-ela')return s.sourceSha256===lesson.edited&&s.width===5284&&s.height===3523&&
    s.originalSha256===lesson.original&&s.outlinesSha256===lesson.outlines&&
    JSON.stringify(s.steps)===JSON.stringify(steps)&&s.runClicks===1&&s.painted===true&&
    s.settingsMatched===true&&s.comparisons===3&&s.maskToggled===true&&s.completed===true;
  if(s.sourceStable!==true||!Object.values(fixtureShapes).some(([w,h])=>w===s.width&&h===s.height))return false;
  if(s.scenario==='experimental'){
    const r=s.recompression;
    return s.width*s.height===1e6&&s.operation==='ela.bitrate'&&Number.isSafeInteger(s.draws)&&s.draws>0&&
      ['initialOff','enabled','available','finalOff','removed','restored'].every(k=>s[k]===true)&&
      r?.before===false&&r.during===true&&r.after===false&&
      Number.isSafeInteger(r.enabledChoices)&&r.enabledChoices>=2;
  }
  if(s.scenario==='resize')return s.width*s.height===1e6&&
    shape(s.minimum,[300,220])&&shape(s.grown,[350,270])&&
    s.availableWidth>350&&near(s.maximumWidth,s.availableWidth)&&s.tabsLocked===true&&
    shape(s.restored,s.grown)&&s.samples===1e6&&s.contentStable===true;
  if(s.scenario==='pca-3d')return ['webgl2','canvas2d'].includes(s.renderer)&&s.faces===6&&
    s.varianceTerms===3&&s.total===s.width*s.height&&s.returnedTo2D===true&&
    Array.isArray(s.canvas)&&s.canvas.length===2&&[...s.canvas].every(v=>Number.isSafeInteger(v)&&v>0)&&
    Array.isArray(s.drawCounts)&&s.drawCounts.length===3&&
    [...s.drawCounts].every(v=>Number.isSafeInteger(v)&&v>0&&v<=s.total)&&
    Number.isFinite(s.rotationDelta)&&s.rotationDelta>1&&
    Number.isFinite(s.returnDelta)&&s.returnDelta>=0&&s.returnDelta<1e-5;
  return false;
}

async function mount(){
  const shell=await fetch(root+'app.html');
  need(shell.ok,'SHELL_LOAD');
  const doc=new DOMParser().parseFromString(await shell.text(),'text/html');
  doc.querySelectorAll('script').forEach(el=>el.remove());
  document.documentElement.lang='fr';
  document.body.replaceWith(document.adoptNode(doc.body));
  await Promise.all([...doc.querySelectorAll('link[rel="stylesheet"]')].map(style=>new Promise((resolve,reject)=>{
    const link=document.createElement('link');
    link.rel='stylesheet';
    link.href=root+style.getAttribute('href');
    link.onload=resolve;
    link.onerror=()=>reject(new Check('STYLE_LOAD'));
    document.head.append(link);
  })));
  const {mountWorkspace}=await import(root+'workspace.js');
  const workspace=mountWorkspace(document);
  document.getElementById('workspace-app').inert=false;
  document.getElementById('startup-notice')?.remove();
  return workspace;
}

// An ordinary Classic document remains open as a control. The only other
// tool opened by the scenario is the local bitrate operation.
async function experimental({workspace,record,shadow,s,phase,until,collect}){
  const operation='ela.bitrate',classic='ela.classic';
  const {state}=workspace;
  const toggle=document.getElementById('experimental-tools');
  const menu=document.getElementById('settings-menu');
  const option=()=>document.querySelector('#tool-tree .tool-open[data-tool-id="ela.bitrate"]');
  const preference=()=>JSON.parse(localStorage.getItem('sherloq.workspace.preferences'))?.experimentalTools;
  const recheck=()=>{
    const snap=record.controller.snapshot();
    return state.active===classic&&state.documents.get(classic)===record&&visible(record.element)&&
      snap.hasReport&&snap.hasResult&&!snap.busy&&!snap.previewPending&&
      record.controller.input().hash===s.sourceSha256;
  };
  function change(){
    const summary=menu.querySelector('summary');
    if(!menu.open)click(summary);
    click(toggle);
    if(menu.open)click(summary);
  }
  function recompression(expected){
    const select=shadow.getElementById('recompression'),label=select?.closest('label');
    if(collect){
      const options=[...(select?.options??[])].filter(o=>!o.disabled&&!o.hidden);
      return {present:!!select,connected:!!select?.isConnected,visible:visible(select),
        hidden:label?.hidden??null,disabled:select?.disabled??null,enabledChoices:options.length,
        jpeg:options.some(o=>o.value==='jpeg')};
    }
    need(label&&select.isConnected,'NO_RECOMPRESSION_CONTROL');
    if(!expected){
      need(label.hidden&&select.disabled&&!visible(select),'EXPOSED_RECOMPRESSION');
      return false;
    }
    const choices=new Set([...select.options].filter(o=>!o.disabled&&!o.hidden).map(o=>o.value));
    need(!label.hidden&&!select.disabled&&visible(select)&&choices.has('jpeg'),'NO_RECOMPRESSION_CHOICES');
    s.recompression.enabledChoices=choices.size;
    return true;
  }
  await phase('experimental-off');
  const stored=preference();
  if(collect)s.initial={checked:toggle?.checked??null,stored:typeof stored==='boolean'?stored:null,
    option:!!option(),open:state.documents.has(operation)};
  s.initialOff=toggle?.type==='checkbox'&&!toggle.checked&&(stored===undefined||stored===false)&&
    !option()&&!state.documents.has(operation)&&recheck();
  if(collect)need(toggle?.type==='checkbox'&&!toggle.checked&&!state.documents.has(operation)&&recheck(),
    'EXPERIMENTAL_ALREADY_ON');
  else need(s.initialOff,'EXPERIMENTAL_ALREADY_ON');
  s.recompression={before:recompression(false)};
  const originalCount=state.documents.size;
  try {
    await phase('experimental-enable');
    change();
    await painted();
    s.enabled=toggle.checked&&preference()===true;
    if(collect)s.afterEnable={checked:toggle.checked,stored:preference()===true};
    else need(s.enabled,'EXPERIMENTAL_NOT_ENABLED');
    await until(recheck);
    s.recompression.during=recompression(true);
    const group=option()?.closest('details');
    need(group,'BITRATE_UNAVAILABLE');
    if(!group.open)click(group.querySelector('summary'));
    await painted();
    const button=option();
    s.available=visible(button)&&!button.disabled;
    need(s.available,'BITRATE_HIDDEN');
    await phase('experimental-open');
    click(button);
    const active=await until(()=>state.documents.get(operation));
    const ctl=await active.ready;
    need(ctl&&state.active===operation&&!active.error,'BITRATE_OPEN');
    const get=id=>active.panel.shadowRoot.getElementById(id);
    const canvas=get('canvas'),ctx=canvas?.getContext('2d');
    need(ctx,'NO_BITRATE_CANVAS');
    const draw=watchDraws(ctx,()=>get('layer')?.value==='result'&&ctl.snapshot().hasResult);
    const check=collect?terminalUiCheck(active):null;
    try {
      await phase('experimental-result');
      await until(()=>{
        need(!active.closed&&state.active===operation,'BITRATE_LOST');
        const snap=ctl.snapshot();
        const failure=check?.(snap);
        if(failure)throw new Check(failure);
        if(snap.hasReport&&!snap.busy&&!snap.hasResult)throw new Check('BITRATE_FAILED');
        return !active.loading&&!snap.busy&&!snap.previewPending&&snap.hasReport&&snap.hasResult&&
          draw.count>0&&visible(canvas)&&!ctx.isContextLost?.();
      });
      await painted();
      const text=get('provenance')?.textContent;
      need(text&&text.length<=8*1024*1024,'BITRATE_REPORT_SIZE');
      const report=JSON.parse(text);
      const {hash,source}=ctl.input(),size=ctl.exportSize();
      if(collect){
        s.operation=safeLabel(report.operation);
        s.report={status:safeLabel(report.status),error:safeLabel(report.error?.code),
          input:[safeNumber(source?.width),safeNumber(source?.height)],output:[safeNumber(size?.width),safeNumber(size?.height)],
          layer:safeLabel(get('layer')?.value),source:report.provenance?.originalSha256===s.sourceSha256,
          bound:hash===s.sourceSha256};
      }else{
        need(report.operation===operation&&report.status==='ok'&&!report.error&&
          report.provenance?.originalSha256===s.sourceSha256&&hash===s.sourceSha256&&
          source.width===s.width&&source.height===s.height&&size?.width===s.width&&size.height===s.height&&
          get('layer').value==='result','BITRATE_REPORT');
        s.operation=report.operation;
      }
      s.draws=draw.count;
    } finally {
      if(collect)s.draws=draw.count;
      draw.restore();
    }
    await phase('experimental-disable');
    if(!collect||toggle.checked)change();
    await until(()=>!state.documents.has(operation)&&active.closed&&!active.element.isConnected);
    s.removed=true;
    s.finalOff=!toggle.checked&&preference()===false&&!option();
    await until(recheck);
    await painted();
    s.restored=recheck()&&state.documents.size===originalCount;
    s.recompression.after=recompression(false);
  } finally {
    if(toggle.checked)change();
  }
}

async function resize({workspace,record,shadow,s,phase,until,collect}){
  const panel=shadow.querySelector('.local-channel-histogram');
  const scope=shadow.getElementById('local-histogram-scope');
  need(panel&&scope,'NO_HISTOGRAM');
  if(scope.value!=='whole'){
    scope.value='whole';
    scope.dispatchEvent(new Event('change',{bubbles:true}));
  }
  const content=()=>{
    const canvas=panel.querySelector('canvas'),d=panel.dataset;
    const table=panel.querySelector('table');
    if(collect&&d.error)throw new Check('HISTOGRAM_ERROR');
    const measured=n=>typeof n==='string'&&n!==''&&Number.isSafeInteger(Number(n))&&Number(n)>=0;
    const counts=collect?measured(d.samples)&&measured(d.count):Number(d.samples)===1e6&&Number(d.count)===1e6;
    if(!visible(panel)||!visible(canvas)||d.error||d.scope!=='whole'||!counts||
        !d.means||!table?.rows.length||!record.controller.snapshot().hasResult)return null;
    return JSON.stringify([d.scope,d.count,d.samples,d.means,d.channel,d.space,d.depth,table.textContent]);
  };
  await phase('histogram');
  const initial=await until(content);
  s.samples=Number(panel.dataset.samples);
  if(collect)s.count=Number(panel.dataset.count);
  const win=record.element,desk=document.getElementById('workspace-desk');
  const handle=win.querySelector('.window-resize');
  async function layout(name){
    click(document.getElementById('layout-'+name));
    await painted();
    need(workspace.state.layout===name&&desk.dataset.layout===name&&visible(win),'LAYOUT_SWITCH');
  }
  await phase('resize-limits');
  await layout('cascade');
  need(visible(handle),'NO_RESIZER');
  const start=size(win);
  need(start[0]>350&&start[1]>270,'VIEWPORT_TOO_SMALL');
  s.availableWidth=desk.getBoundingClientRect().right-win.getBoundingClientRect().left;
  function reach(arrow,index){
    const limit=Math.min(200,Math.ceil(Math.max(s.availableWidth,start[1])/50)+4);
    for(let i=0;i<limit;i++){
      const before=size(win)[index];
      need(key(handle,arrow,true),'RESIZE_KEY');
      if(size(win)[index]===before)return;
    }
    throw new Check('UNBOUNDED_RESIZE');
  }
  reach('ArrowRight',0);
  s.maximumWidth=size(win)[0];
  reach('ArrowLeft',0);
  reach('ArrowUp',1);
  await painted();
  s.minimum=size(win);
  need(key(handle,'ArrowRight',true)&&key(handle,'ArrowDown',true),'RESIZE_KEY');
  await painted();
  s.grown=size(win);
  const retained=content()===initial;
  await phase('resize-restore');
  await layout('tabs');
  const tabs=size(win);
  s.tabsLocked=!visible(handle)&&!key(handle,'ArrowLeft',true)&&shape(size(win),tabs);
  await layout('cascade');
  s.restored=size(win);
  s.contentStable=retained&&content()===initial;
}

// Observe only the instance belonging to the point cloud. Never inspect a
// texture, canvas pixel, color or vertex. Restore the exact method descriptor.
async function rotation(canvas,host,s,collect){
  const gl=canvas.getContext('webgl2');
  const context=gl||canvas.getContext('2d');
  need(context,'NO_SCATTER_CONTEXT');
  s.renderer=gl?'webgl2':'canvas2d';
  const name=gl?'drawArrays':'fillRect';
  const saved=Object.getOwnPropertyDescriptor(context,name),native=context[name];
  let count=0;
  Object.defineProperty(context,name,{configurable:true,value:function(){
    const result=Reflect.apply(native,this,arguments);
    if(this===context){
      if(gl&&arguments[0]===gl.POINTS)count=Math.max(count,arguments[2]);
      if(!gl&&arguments[2]===1.5&&arguments[3]===1.5)count++;
    }
    return result;
  }});
  try {
    s.drawCounts=[];
    if(collect)s.orientations=[];
    async function move(action){
      count=0;
      need(key(canvas,action),'NO_CAMERA_KEY');
      await painted();
      if(collect)s.drawCounts.push(count);
      need((collect||count>0)&&visible(canvas)&&!gl?.isContextLost(),'NO_SCATTER_DRAW');
      if(!collect)s.drawCounts.push(count);
      const faces=[...host.querySelectorAll('.scatter-cube-face')].sort((a,b)=>
        a.dataset.cubeFace.localeCompare(b.dataset.cubeFace));
      const points=faces.flatMap(face=>(face.getAttribute('points')||'').trim().split(/[\s,]+/).map(Number));
      s.faces=new Set(faces.map(face=>face.dataset.cubeFace)).size;
      if(collect){
        const finite=points.filter(Number.isFinite).length;
        s.orientations.push({action,faces:s.faces,coordinates:points.length,finite});
        if(finite!==points.length||!points.length)return null;
      }else need(s.faces===6&&points.length===48&&points.every(Number.isFinite),'NO_ORIENTATION');
      return points;
    }
    // Home cancels the autonomous introduction before measuring both directions.
    const before=await move('Home');
    const delta=after=>before&&after&&before.length===after.length&&before.length<=1024?
      safeNumber(Math.max(...before.map((v,i)=>Math.abs(v-after[i])))):null;
    s.rotationDelta=delta(await move('ArrowRight'));
    s.returnDelta=delta(await move('ArrowLeft'));
  } finally {
    if(saved)Object.defineProperty(context,name,saved);
    else delete context[name];
  }
}

async function pca({record,shadow,s,phase,until,collect}){
  await phase('open-cloud');
  const toggle=shadow.querySelector('[data-pca-cloud="toggle"]');
  need(toggle?.getAttribute('aria-pressed')==='false'&&record.controller.snapshot().hasReport,'NO_PCA');
  click(toggle);
  const host=await until(()=>shadow.querySelector('.pca-cloud-panel'));
  const canvas=await until(()=>{
    const canvas=host.querySelector('.scatter-canvas');
    return visible(canvas)&&(collect||host.querySelectorAll('polygon[points]').length>=6)&&canvas;
  });
  if(collect)s.pressed=toggle.getAttribute('aria-pressed')==='true';
  else need(toggle.getAttribute('aria-pressed')==='true','CLOUD_NOT_PRESSED');
  const caption=host.querySelector('.pca-variance')?.textContent??'';
  s.varianceTerms=new Set(caption.match(/\bPC[123]\b/g)).size;
  const density=host.querySelector('.pca-cloud-controls select');
  s.total=safeNumber(Number(density?.title?.split('/')[1]?.replace(/\D/g,'')));
  await phase('rotate-cloud');
  if(collect)s.canvas=[canvas.width,canvas.height];
  await rotation(canvas,host,s,collect);
  s.canvas=[canvas.width,canvas.height];
  click(toggle);
  await painted();
  s.returnedTo2D=!host.isConnected&&toggle.getAttribute('aria-pressed')==='false'&&
    record.controller.snapshot().hasResult;
}

async function pinAsset(name,digest){
  const response=await fetch(root+'tutorial-ela-media/'+name);
  need(response.ok,'LESSON_RESOURCE');
  const hash=await hashFile(await response.blob());
  need(hash===digest,'LESSON_DIGEST');
  return hash;
}

const safeNumber=value=>Number.isFinite(value)?value:null;
const safeLabel=value=>typeof value==='string'&&/^[a-zA-Z0-9._-]{1,48}$/.test(value)?value:null;
function lessonSettings(p){
  return {quality:safeNumber(p?.quality),scale:safeNumber(p?.scale),
    contrast:safeNumber(p?.contrast),linear:typeof p?.linear==='boolean'?p.linear:null,
    equalization:safeLabel(p?.equalization?.method??p?.equalization)};
}

async function tutorial({workspace,s,base,phase,until,collect,doubles}){
  const pin=doubles?.pinAsset??pinAsset;
  await phase('lesson-menu');
  click(document.getElementById('open-tutorials'));
  click(document.querySelector('.tutorial-menu-group>summary'));
  const button=document.querySelector('.tutorial-menu-lessons button');
  if(collect){
    s.initialMark=!!button?.textContent?.includes('✓');
    s.overlays=[];
    s.samples=[];
  }else need(!button.textContent.includes('✓'),'LESSON_ALREADY_DONE');
  click(button);
  const id='tutorial.ela';
  const record=await until(()=>{
    const record=workspace.state.documents.get(id);
    need(!record?.error,'LESSON_OPEN');
    return record?.course&&record;
  });
  const shadow=record.panel.shadowRoot,ctl=record.controller;
  const read=selector=>shadow.querySelector('.ela-course-'+selector);
  const next=read('next'),run=shadow.getElementById('task-run');
  const sample=read('sample');
  s.steps=[];
  s.runClicks=0;
  s.comparisons=0;
  run.addEventListener('click',()=>s.runClicks++,{capture:true});
  for(const step of steps){
    await phase('lesson-'+step);
    await until(()=>{
      need(!record.closed&&workspace.state.active===id,'LESSON_LOST');
      need(!/^(Réessayer|Retry)$/.test(next.getAttribute('aria-label')),'LESSON_RETRY');
      return read('progress').textContent===step+' / 6'&&!next.disabled&&visible(next)&&
        read('status').hidden&&ctl.tutorial.geometry();
    });
    s.steps.push(step);
    if(step==='1'){
      const {file,hash,source}=ctl.input();
      const actual=await (doubles?.hashFile??hashFile)(file);
      need(actual===lesson.edited&&actual===hash,'LESSON_SOURCE');
      Object.assign(s,{sourceSha256:actual,width:source.width,height:source.height});
      base.inputs=[actual];
      base.truth={fixture:'tutorial-ela',synthetic:false};
      s.outlinesSha256=await pin('mask-outlines.json',lesson.outlines);
    }
    if(step==='2'){
      if(collect)s.beforeCalculation={runClicks:s.runClicks,hasResult:!!ctl.tutorial.result()};
      else need(s.runClicks===0&&!ctl.tutorial.result(),'PREEXISTING_MAP');
    }
    if(step==='3'){
      const painted=!!ctl.tutorial.result({painted:true}),hasReport=!!ctl.snapshot().hasReport;
      const p=ctl.settings()?.current;
      if(collect){
        Object.assign(s,{painted,hasReport,settings:lessonSettings(p),calculationClicks:s.runClicks});
      }else{
        s.painted=painted&&hasReport;
        s.settingsMatched=p?.quality===95&&p.scale===50&&p.contrast===77&&p.linear===true&&
          (p.equalization?.method??p.equalization)==='histogram';
        need(s.painted&&s.runClicks===1&&s.settingsMatched,'LESSON_RESULT');
      }
    }
    if(step.endsWith('.1')){
      const overlay=read('overlay');
      if(collect)s.overlays.push({step,visibility:safeLabel(overlay?.getAttribute('visibility')),
        children:safeNumber(overlay?.childElementCount),sampleHidden:sample?.hidden??null});
      else need(overlay.getAttribute('visibility')==='visible'&&
        overlay.childElementCount>0&&sample.hidden,'LESSON_OVERLAY');
    }
    if(step.endsWith('.2')){
      const url=sample?.currentSrc&&new URL(sample.currentSrc);
      const original=!!url&&url.origin===location.origin&&url.pathname===root+'tutorial-ela-media/lionesses-original.jpg';
      if(collect)s.samples.push({step,visible:visible(sample),complete:sample?.complete??null,
        width:safeNumber(sample?.naturalWidth),height:safeNumber(sample?.naturalHeight),original});
      else need(visible(sample)&&sample.complete&&sample.naturalWidth>0&&sample.naturalHeight>0&&
        original,'LESSON_COMPARISON');
      if(original)s.originalSha256??=await pin('lionesses-original.jpg',lesson.original);
      s.comparisons++;
    }
    if(step==='6.1'){
      const toggle=read('mask-toggle'),mask=()=>read('overlay')?.querySelector('path.ela-course-outline');
      if(collect){
        const state=()=>({pressed:safeLabel(toggle?.getAttribute('aria-pressed')),
          present:!!mask(),pathLength:mask()?.getAttribute('d')?.length??0});
        s.mask=[state()];
        for(let i=0;i<2&&visible(toggle)&&!toggle.disabled&&!toggle.closest('[inert]');i++){
          click(toggle);
          await frame();
          s.mask.push(state());
        }
      }else{
        need(!mask(),'PREEXISTING_MASK');
        click(toggle);
        await until(()=>mask()?.getAttribute('d')?.length>0&&toggle.getAttribute('aria-pressed')==='true');
        click(toggle);
        s.maskToggled=!mask()&&toggle.getAttribute('aria-pressed')==='false';
      }
    }
    click(next);
  }
  await phase('lesson-complete');
  await until(()=>!workspace.state.documents.has(id)&&!record.element.isConnected&&(collect||button.textContent.includes('✓')));
  if(collect)s.finalMark=button.textContent.includes('✓');
  s.completed=true;
}

export async function testStudio(job,doubles){
  if(!acceptsStudio(job))throw RangeError('Unsupported studio request');
  const {attempt,row,timeout}=job;
  const collect=job.collect===true;
  const start=now(),deadline=timeout===null?null:start+timeout;
  const base={id:row.id,config:row.config,operation:row.operation,sizeMP:row.sizeMP,fixture:row.fixture};
  const s={schema:'sherloq.studio/1',scenario:row.params.scenario,driver:'synthetic-dom',trusted:false,
    ...(!collect&&{passed:false}),closed:false};
  const mode={requested:'auto',functional:'failed',actual:'unknown',acceleration:'unchecked',
    numerical:'unchecked',outputs:[],studio:s};
  let workspace,tracking,stage='starting';
  const phase=async value=>{
    stage=value;
    await globalThis.labProgress(attempt,{requested:'auto',phase:value});
  };
  const until=async predicate=>{
    while(deadline===null||now()<deadline){
      const value=predicate();
      if(value)return value;
      await new Promise(resolve=>setTimeout(resolve,25));
    }
    throw new Check('TIMEOUT');
  };
  async function run(){
    await phase('starting');
    workspace=await (doubles?.mount??mount)();
    if(collect)tracking=trackPanel(attempt);
    const context={workspace,s,base,phase,until,collect,doubles};
    if(s.scenario==='tutorial-ela')return tutorial(context);
    await phase('open');
    const input=await (doubles?.makeInputs??makeInputs)(row);
    need(input?.files?.length===1,'NO_TEST_INPUT');
    base.inputs=input.hashes;
    base.truth=input.truth;
    const requestedTool=s.scenario==='experimental'?'ela.classic':row.config;
    await workspace.openImage(input.files[0],{requestedTool});
    const record=workspace.state.documents.get(requestedTool);
    const ctl=record?.controller;
    need(ctl&&workspace.state.active===requestedTool,'TOOL_NOT_OPEN');
    const {hash,source}=ctl.input();
    need(hash===base.inputs[0]&&nativeSize([source.width,source.height],fixtureShapes[row.sizeMP]),'WRONG_INPUT');
    Object.assign(s,{sourceSha256:hash,width:source.width,height:source.height});
    await phase('initial-result');
    const check=collect?terminalUiCheck(record):null;
    await until(()=>{
      const view=ctl.snapshot();
      tracking?.sample(stage,view);
      const failure=check?.(view);
      if(failure)throw new Check(failure);
      return view.hasResult&&!view.busy&&!view.previewPending;
    });
    const mounted={...context,record,shadow:record.panel.shadowRoot};
    if(s.scenario==='resize')await resize(mounted);
    else if(s.scenario==='experimental')await experimental(mounted);
    else await pca(mounted);
    const state=ctl.snapshot();
    s.sourceStable=workspace.state.active===requestedTool&&workspace.state.documents.get(requestedTool)===record&&
      ctl.input().hash===hash&&state.hasResult&&!state.busy&&!state.previewPending;
  }
  try {
    await run();
  } catch(error) {
    mode.error={phase:stage,code:error instanceof Check?error.message:'STUDIO_ERROR'};
  } finally {
    tracking?.stop?.();
    try {
      await workspace?.closeAll();
      s.closed=workspace?.state.documents.size===0;
    } catch {mode.cleanupError={code:'STUDIO_CLOSE'};}
    mode.elapsedMs=now()-start;
  }
  if(timeout!==null&&mode.elapsedMs>=timeout)mode.error={phase:stage,code:'TIMEOUT'};
  if(collect){
    if(workspace&&!s.closed)mode.cleanupError??={code:'STUDIO_NOT_CLOSED'};
    if(mode.cleanupError)mode.error??={phase:'cleanup',code:mode.cleanupError.code};
    mode.functional=mode.error?'failed':'reported';
  }else{
    s.passed=!mode.error&&!mode.cleanupError&&studioPassed(s);
    if(s.passed)mode.functional='passed';
    else mode.error??={phase:stage,code:'STUDIO_EVIDENCE'};
  }
  return {...base,results:[mode],elapsedMs:now()-start};
}
