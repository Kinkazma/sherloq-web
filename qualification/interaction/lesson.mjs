// Playwright on an already mounted, isolated French SHERLOQ workspace.
// Only numeric/boolean witnesses and known identifiers leave the page.
import {interactionWait,startOperation} from './open-ui.mjs';
const schema='sherloq.lesson-2/1';
const shaEdited='4b717b1433db5a52e00f9f7d1b75dd642c7964a5d9273f185f8c86a4bca08dff';
const shaOriginal='24889b5a83201b0dc9d2bb74cef6a5faa1254a5433aac1fa11c1e05b20c7b2dc';
const sequence=['2','3.1','3.2','4.1','4.2','5.1','5.2'];
const boxes={
 3:[['witness',3400,1490,4370,2260]],
 4:[['outline',210,850,930,1510]],
 5:[['witness',522,2504,651,2587],['outline',697,2465,825,2549]]
};
const fields=(value,list)=>!!value&&typeof value==='object'&&!Array.isArray(value)&&
 Object.keys(value).length===list.split(' ').length&&list.split(' ').every(k=>Object.hasOwn(value,k));
const same=(a,b)=>Array.isArray(a)&&a.length===b.length&&b.every((v,i)=>Array.isArray(v)?same(a[i],v):v===a[i]);

export function verifySecondLesson(doc){
 try{
  if(!fields(doc,'schema status reason sourceSha256 originalSha256 width height steps launch settings held completion')||
    doc.schema!==schema||doc.status!=='passed'||doc.reason!==null||doc.sourceSha256!==shaEdited||
    doc.originalSha256!==shaOriginal||doc.width!==4988||doc.height!==3325)return false;
  const {launch,steps,completion}=doc;
  if(!fields(launch,'selected fresh autoClicks atStep trustedRun priorResult')||
    launch.selected!==true||launch.fresh!==true||launch.autoClicks!==1||
    launch.atStep!=='1'||launch.trustedRun!==false||launch.priorResult!==false||
    !same(doc.settings,[95,50,77,true,'histogram'])||!same(doc.held,[true,false,true]))return false;
  if(!Array.isArray(steps)||steps.length!==sequence.length)return false;
  for(const [i,id] of sequence.entries()){
   const step=steps[i];
   const base='id painted report overlay original ready frame';
   if(Object.hasOwn(step,'sample')){
    const s=step.sample;
    if(!fields(step,base+' sample')||!fields(s,'visible deltaCssPx')||s.visible!==id.endsWith('.2'))return false;
    if(s.visible?(!Array.isArray(s.deltaCssPx)||s.deltaCssPx.length!==4||
        !s.deltaCssPx.every(n=>Number.isFinite(n)&&Math.abs(n)<0.1)):s.deltaCssPx!==null)return false;
   }else if(!fields(step,base))return false;
   if(step.id!==id||
      step.painted!==true||step.report!==true||step.ready!==true||
      step.original!==id.endsWith('.2')||!same(step.overlay,boxes[id[0]]??[])||
      !Array.isArray(step.frame)||step.frame.length!==5||!step.frame.every(Number.isFinite))return false;
   const [w,h,scale,x,y]=step.frame;
   if(!Number.isSafeInteger(w)||!Number.isSafeInteger(h)||w<=0||h<=0||scale<=0)return false;
   if(step.original&&!same(step.frame,steps[i-1].frame))return false;
   // A correctly labelled guide outside the viewport is not a successful comparison.
   for(const [,left,top,right,bottom] of step.overlay){
    if(x+left*scale<0||y+top*scale<0||x+right*scale>w||y+bottom*scale>h)return false;
   }
  }
  return fields(completion,'closed marked stored firstUnchanged nextClicks')&&
   completion.closed===true&&completion.marked===true&&completion.stored===true&&
   completion.firstUnchanged===true&&completion.nextClicks===sequence.length;
 }catch{return false}
}

// Local assets are pinned by the 0.34 shell manifest used in 0.35.
// The browser checks integrity without exporting any media or reading pixels.
async function install({edited,original,recordOnly}){
 const workspace=globalThis.labWorkspace,id='tutorial.ela-2';
 const media='/wp-content/plugins/sherloq-browser/assets/tutorial-ela-media/';
 const progress=()=>{
  try{return JSON.parse(localStorage.getItem('sherloq.tutorial.progress')||'{}')}
  catch{return null}
 };
 const buttons=()=>[...document.querySelectorAll('.tutorial-menu-lessons button')];
 const fresh=()=>buttons().length===2&&buttons().every(b=>!b.textContent.includes('✓'))&&
  progress()!=null&&!progress()['ela-2']&&!progress().ela;
 const excluded=reason=>({reason,dispose(){}});
 if(!/^http:\/\/127\.0\.0\.1:\d+$/.test(location.origin)||location.pathname!=='/lab/')
  return excluded('not-local');
 if(workspace?.state?.language!=='fr'||workspace.state.documents.size!==0||!fresh())return excluded('precondition');
 for(const [name,bytes] of [['lion-edited.jpg',13269205],['lion-original.jpg',6381504]]){
  const res=await fetch(media+name,{method:'HEAD',mode:'same-origin',redirect:'error',signal:AbortSignal.timeout(8000)});
  if(res.status===404)return excluded('media-missing');
  if(!res.ok||Number(res.headers.get('content-length'))!==bytes)return excluded('media-size');
 }
 const integrity='sha256-'+btoa(String.fromCharCode(...original.match(/../g).map(s=>parseInt(s,16))));
 const proof=await fetch(media+'lion-original.jpg',{mode:'same-origin',redirect:'error',integrity,
  signal:AbortSignal.timeout(12000)}).catch(()=>null);
 if(!proof?.ok)return excluded('media-integrity');
 await proof.body?.cancel();
 const launch={selected:false,fresh:fresh(),autoClicks:0,atStep:null,trustedRun:null,priorResult:null};
 let nextClicks=0,watched;
 const dispose=new AbortController();
 const record=()=>workspace.state.documents.get(id);
 function clicked(e){
  const path=e.composedPath(),r=record();
  if(path.includes(buttons()[1])&&e.isTrusted)launch.selected=true;
  const shadow=r?.panel?.shadowRoot;
  if(!shadow)return;
  if(path.includes(shadow.querySelector('.ela-course-next'))&&e.isTrusted)nextClicks++;
  if(!path.includes(shadow.getElementById('task-run')))return;
  launch.autoClicks++;
  launch.atStep=shadow.querySelector('.ela-course-progress')?.textContent==='1 / 5'?'1':null;
  launch.trustedRun=e.isTrusted;
  launch.priorResult=!!r.controller.tutorial.result();
 }
 document.addEventListener('click',clicked,{capture:true,signal:dispose.signal});
 const visible=node=>node&&!node.hidden&&node.getClientRects().length>0&&getComputedStyle(node).visibility==='visible';
 function observe(step){
  const r=record();
  const c=r?.controller,s=c?.snapshot?.();
  if(c?.busy||s?.busy)return {waitingFor:'busy',sample:{progress:Number.isFinite(s?.progress)?s.progress:null}};
  if(c?.importing)return {waitingFor:'importing'};
  if(c?.previewPreparationBusy||s?.sherloqScheduling?.pending)return {waitingFor:'preparing'};
  if(r?.error||r?.closed)return {fault:'interrupted'};
  if(s?.previewPending||s?.openingPresentation)return {waitingFor:'preview'};
  if(!step){
   if(r||!watched||watched.isConnected||workspace.state.documents.size)return null;
   const [first,second]=buttons();
   return {launch,completion:{closed:true,nextClicks,
    marked:second?.textContent.includes('✓')===true,stored:progress()?.['ela-2']===true,
    firstUnchanged:first?.textContent.includes('✓')===false&&progress()?.ela!==true}};
  }
  if(!recordOnly&&launch.autoClicks>1)return {fault:'interrupted'};
  if(!r?.course)return watched?{fault:'lost'}:null;
  if(r.kind!=='tutorial'||r.lessonKey!=='ela-2'||workspace.state.active!==id||
     workspace.state.documents.size!==1)return {fault:'wrong-lesson'};
  if((watched&&watched!==r.element)||!r.element.isConnected)return {fault:'replaced'};
  watched=r.element;
  const root=r.panel.shadowRoot,read=s=>root.querySelector('.ela-course-'+s);
  const next=read('next'),sample=read('sample'),overlay=read('overlay'),ctl=r.controller;
  if(next.getAttribute('aria-label')==='Réessayer')return {fault:'retry'};
  if(read('progress').textContent!==step+' / 5'||next.disabled||!visible(next)||!read('status').hidden)return null;
  const g=ctl.tutorial.geometry();
  if(!g||!(g.scale>0)||overlay.getAttribute('visibility')!=='visible')return null;
  if(g.width!==4988||g.height!==3325||g.comparingOriginal)return {fault:'wrong-frame'};
  if(step==='5.2'&&next.getAttribute('aria-label')!=='Terminer')return {fault:'finish-label'};
  const before=step.endsWith('.2');
  const shown=!!visible(sample);
  let deltaCssPx=null;
  if(before){
   if(!sample.complete||!sample.naturalWidth||!sample.naturalHeight||!recordOnly&&!shown)return null;
   if(sample.currentSrc!==location.origin+media+'lion-original.jpg')return {fault:'wrong-original'};
   deltaCssPx=[g.x,g.y,g.width*g.scale,g.height*g.scale].map((v,i)=>{
    const delta=parseFloat(sample.style[['left','top','width','height'][i]])-v;
    return Number.isFinite(delta)?delta:null;
   });
   if(!recordOnly&&!deltaCssPx.every(n=>Number.isFinite(n)&&Math.abs(n)<0.1))return {fault:'misaligned'};
  }else if(!recordOnly&&!sample.hidden)return {fault:'wrong-layer'};
  const bounds=[...overlay.querySelectorAll('rect')].map(rect=>{
   const n=k=>Number(rect.getAttribute(k)),x=n('x')-g.x,y=n('y')-g.y;
   const type=rect.classList.contains('ela-course-witness')?'witness':
              rect.classList.contains('ela-course-outline')?'outline':'other';
   return [type,...[x,y,x+n('width'),y+n('height')].map(t=>Math.round(t/g.scale))];
  });
  const result={step:{id:step,painted:ctl.tutorial.result({painted:true})===true,
   report:ctl.snapshot().hasReport===true,ready:true,overlay:bounds,original:before,
   frame:[g.viewportWidth,g.viewportHeight,g.scale,g.x,g.y],
   ...(recordOnly&&{sample:{visible:shown,deltaCssPx}})}};
  if(step==='2'){
   const {source,file,hash}=ctl.input(),p=ctl.settings().current;
   if(hash!==edited||file?.size!==13269205)return {fault:'source-changed'};
   const eq=p.equalization?.method??p.equalization;
   Object.assign(result,{width:source.width,height:source.height,sourceSha256:hash,originalSha256:original,
    settings:[p.quality,p.scale,p.contrast,p.linear,eq==='histogram'?eq:null]});
  }
  return result;
 }
 return {observe,dispose:()=>dispose.abort(),originalVisible(){
  const root=record()?.panel.shadowRoot;
  if(root?.querySelector('.ela-course-progress')?.textContent!=='3.2 / 5')return null;
  const sample=root.querySelector('.ela-course-sample');
  if(!sample||sample.hidden||!sample.complete)return null;
  const shown=!!visible(sample);
  return root.querySelector('.ela-course-next').disabled===!shown?shown:null;
 }};
}

export async function secondLesson(page,note=async()=>{},{recordOnly=false}={}){
 const observe=interactionWait(note);
 let handle,reason='preparation',held=false;
 const doc={schema,status:'failed',reason:null,steps:[],held:[]};
 async function wait(fn,idleMs=15000){
  const value=await observe(reason,fn,idleMs,65);
  if(value?.fault){reason=value.fault;throw Error()}
  if(value==null)throw Error();
  return value;
 }
 const click=async locator=>locator.click({timeout:8000});
 try{
  handle=await page.evaluateHandle(install,{edited:shaEdited,original:shaOriginal,recordOnly});
  const issue=await handle.evaluate(s=>s.reason??null);
  if(issue){
   if(['not-local','media-missing'].includes(issue))doc.status='excluded';
   reason=issue;throw Error();
  }
  reason='menu';
  await note(reason);
  await click(page.locator('#open-tutorials'));
  await click(page.locator('.tutorial-menu-group>summary').first());
  await startOperation(page.locator('.tutorial-menu-lessons button').nth(1),8000);
  for(const step of sequence){
   reason='step-'+step;
   const {step:row,...identity}=await wait(()=>handle.evaluate((s,id)=>s.observe(id),step));
   doc.steps.push(row);Object.assign(doc,identity);
   await note(reason,row);
   if(step==='3.2'){
    reason='hold-original';
    const sample=()=>handle.evaluate(s=>s.originalVisible());
    doc.held.push(await sample());
    held=true;
    await page.keyboard.down('o');
    doc.held.push(await wait(async()=>await sample()===false?false:null,2500));
    await page.keyboard.up('o');held=false;
    doc.held.push(await wait(async()=>await sample()===true?true:null,2500));
   }
   reason='advance-'+step;
   await startOperation(page.locator('.ela-course-next'),8000);
  }
  reason='completion';
  Object.assign(doc,await wait(()=>handle.evaluate(s=>s.observe(null))));
  doc.status='passed';
  if(!recordOnly&&!verifySecondLesson(doc)){doc.status='failed';doc.reason='evidence'}
 }catch{doc.reason=reason}
 finally{
  if(held)await page.keyboard.up('o').catch(()=>{});
  if(handle){
   try{await handle.evaluate(s=>s.dispose());await handle.dispose()}
   catch{doc.status='failed';doc.reason='cleanup'}
  }
 }
 return doc;
}
