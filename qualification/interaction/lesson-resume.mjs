// Standalone port of parcours-suite/lesson-resume.mjs. Only the receiver
// interprets a return to the requested position as an automatic resume.
import {active,flow} from './flow.mjs';

const scenario='lesson-resume',course='tutorial.ela-2',other='tutorial.ela';
const local=/^http:\/\/127\.0\.0\.1:\d+\/lab\/(?:\?sherloqSession=[0-9a-f-]{36})?$/;
const source='4b717b1433db5a52e00f9f7d1b75dd642c7964a5d9273f185f8c86a4bca08dff';
const views=['2','3.1','3.2','4.1','4.2','5.1','5.2'];
const pause='3.2',last='5.2';
const fail=code=>{throw Object.assign(Error(),{code});};

// Runs in a fresh document. No URL, name, stored text, report or image leaves it.
function monitor({course,source,views}){
  const workspace=globalThis.labWorkspace,ids=new WeakMap();
  const labels=new Set(['1',...views]);
  const shown=el=>!!el?.isConnected&&!el.hidden&&el.getClientRects().length>0&&
    getComputedStyle(el).visibility==='visible';
  let created=0,auto=0,trusted=0;
  function observe(event){
    const target=workspace.state.documents.get(course)?.panel?.shadowRoot?.getElementById('task-run');
    if(target&&event.composedPath().includes(target)){
      if(event.isTrusted)trusted++;else auto++;
    }
  }
  document.addEventListener('click',observe,true);
  function read(id){
    if(globalThis.labWorkspace!==workspace)return null;
    const {state}=workspace,target=state.documents.get(course),record=state.documents.get(id);
    const menu=[...document.querySelectorAll('.tutorial-menu-lessons button')];
    let stored=null,position='unavailable';
    try{stored=JSON.parse(localStorage.getItem('sherloq.tutorial.progress')||'{}');}catch{}
    try{
      const value=sessionStorage.getItem('sherloq.tutorial.position.v1.ela-2');
      position=value===null||views.includes(value)?value:'invalid';
    }catch{}
    const marks={documents:state.documents.size,targetOpen:!!target,seen:menu.slice(0,2).map(el=>el.textContent.includes('✓')),
      complete:stored?.['ela-2']===true,firstComplete:stored?.ela===true,readable:stored!==null,position,auto,trusted};
    if(!id)return marks;
    if(!record?.course||record.closed||record.error||state.active!==id||record.kind!=='tutorial')return null;
    const root=record.panel?.shadowRoot;
    if(!root)return null;
    const get=name=>root.querySelector('.ela-course-'+name);
    const next=get('next'),step=get('progress')?.textContent?.split(' / ')[0];
    const retry=next?.getAttribute('aria-label')==='Réessayer';
    if(!shown(next)||!labels.has(step))return null;
    if(!retry&&(next.disabled||!get('status')?.hidden))return {waitingFor:'lesson-transition'};
    if(!ids.has(record))ids.set(record,++created);
    const item={...marks,owner:ids.get(record),step,retry};
    if(id!==course)return item;
    const controller=record.controller,status=controller.snapshot(),g=controller.tutorial.geometry();
    if(!g&&!retry)return null;
    const sample=get('sample'),before=shown(sample);
    const delta=before&&g?[g.x,g.y,g.width*g.scale,g.height*g.scale].map((v,i)=>{
      const d=parseFloat(sample.style[['left','top','width','height'][i]])-v;
      return Number.isFinite(d)?Math.round(d*10000)/10000:null;
    }):null;
    return {...item,hashMatches:controller.input()?.hash===source,
      painted:controller.tutorial.result({painted:true})===true,
      hasResult:status.hasResult===true,hasReport:status.hasReport===true,before,
      original:before&&sample.complete&&sample.naturalWidth>0&&sample.naturalHeight>0&&
        sample.currentSrc===location.origin+'/wp-content/plugins/sherloq-browser/assets/tutorial-ela-media/lion-original.jpg',
      frame:g?[g.viewportWidth,g.viewportHeight,g.scale,g.x,g.y].map(n=>Number.isFinite(n)?n:null):null,delta,
      finish:next.getAttribute('aria-label')==='Terminer'};
  }
  return {read,dispose(){document.removeEventListener('click',observe,true);}};
}

async function traverse({page,point,at,read,click}){
  if(!local.test(page.url()))fail('binding');
  const origin=new URL(page.url()).origin;
  await page.emulateMedia({reducedMotion:'reduce'});
  const watch=()=>page.evaluateHandle(monitor,{course,source,views});
  let watcher=await watch();
  async function release(){
    const current=watcher;watcher=null;
    if(!current)return;
    try{await current.evaluate(w=>w.dispose());}catch{}
    finally{await current.dispose().catch(()=>{});}
  }
  const snapshot=(id=null)=>watcher.evaluate((w,k)=>w.read(k),id);
  async function stable(label,id=course){
    const row=await read(label,async()=>await page.evaluate(active)||snapshot(id));
    if(row.retry)fail('retry');
    return row;
  }
  async function open(key,index=1){
    await click(key+'-menu',page.locator('#open-tutorials'));
    const group=page.locator('.tutorial-menu-group').first();
    if(!await group.evaluate(el=>el.open))await click(key+'-group',group.locator('summary'));
    await click(key+'-choose',group.locator('.tutorial-menu-lessons button').nth(index));
    return stable(key,index?course:other);
  }
  async function advance(key,target,row){
    // Re-evaluate the distance after each real click. A skipped view, lost
    // renderer or no-op must not be reported as a predicted click count.
    let commandedClicks=0;
    const visited=new Set();
    while(row.step!==target){
      if(!views.includes(row.step))fail('binding');
      if(visited.has(row.step))fail('no-change');
      visited.add(row.step);
      const direction=views.indexOf(target)<views.indexOf(row.step)?'back':'next';
      const index=commandedClicks;
      await click(key+'-advance-'+index,page.locator('.ela-course-'+direction+':visible'));
      commandedClicks++;
      await point(key+'-clicked-'+index,{from:row.step,direction,commandedClicks});
      row=await stable(key+'-step-'+index);
    }
    await point(key+'-position',{target,actual:row.step,commandedClicks});
    return row;
  }
  const closed=async()=>{
    const row=await snapshot();
    return row&&!row.targetOpen?row:null;
  };
  try{
    await point('initial',await snapshot());
    const first=await advance('pause',pause,await open('first'));
    await open('switch',0);
    const returned=await open('return');
    await point('reselected',{sameOwner:returned.owner===first.owner,step:returned.step,auto:returned.auto});
    await advance('reselect',pause,returned);
    await click('close-lesson',page.locator('.ela-course-close:visible'));
    await read('closed',closed);
    const reopened=await open('reopen');
    await point('reopened',{sameOwner:reopened.owner===first.owner,step:reopened.step,auto:reopened.auto});
    await advance('resume',pause,reopened);
    await release();
    const response=await at('reload',()=>page.reload({timeout:0,waitUntil:'domcontentloaded'}));
    await point('navigation',{http:response?.status()??null});
    if(!response?.ok()||!local.test(page.url())||new URL(page.url()).origin!==origin)fail('binding');
    await at('remount',()=>page.evaluate(async()=>{
      globalThis.labWorkspace=await (await import('./browser/proxy.mjs')).openWorkspace();
      await document.fonts.ready;
    }));
    watcher=await watch();
    await point('after-reload',await snapshot());
    const restored=await advance('restore',pause,await open('post-reload'));
    const final=await advance('finish',last,restored);
    if(!final.finish)fail('binding');
    await click('done',page.locator('.ela-course-next:visible'));
    await read('closed-done',closed);
  }finally{await release();}
}

export const lessonResume=(page,note=async()=>{})=>flow(page,note,scenario,traverse);

// Receiver only. A complete walk with recovery clicks remains a useful trace,
// but does not demonstrate that the course restored its own position.
const same=(a,b)=>Array.isArray(b)?Array.isArray(a)&&a.length===b.length&&b.every((v,i)=>a[i]===v):a===b;
const exact=(value,expected)=>!!value&&typeof value==='object'&&!Array.isArray(value)&&
  Object.keys(value).length===Object.keys(expected).length&&
  Object.keys(expected).every(key=>Object.hasOwn(value,key)&&same(value[key],expected[key]));

export function verifyLessonResume(doc){
  try{
    if(!['passed','finished'].includes(doc?.status)||!Array.isArray(doc.rows)||
       !Number.isSafeInteger(doc.samples)||doc.samples<0||
       !exact(doc,{schema:'sherloq.interface-flow/1',scenario,status:doc.status,step:'closed-done',
         samples:doc.samples,rows:doc.rows}))return false;
    let index=0,ms=0;
    function expect(step,expected){
      const row=doc.rows[index++];
      if(!Number.isSafeInteger(row?.ms)||row.ms<ms||!exact(row,{step,ms:row.ms,facts:row.facts})||
         !exact(row.facts,expected))fail('binding');
      ms=row.ms;
    }
    const marks=(documents,targetOpen,position,auto,complete=false)=>({
      documents,targetOpen,position,auto,complete,firstComplete:false,seen:[false,complete],trusted:0,readable:true
    });
    const position=(key,target,commandedClicks)=>expect(key+'-position',{target,actual:target,commandedClicks});
    const clicked=(key,i,from)=>expect(key+'-clicked-'+i,{from,direction:'next',commandedClicks:i+1});
    let previous;
    function view(name,step,owner=1,documents=1,auto=1){
      const {frame,delta}=doc.rows[index].facts,before=step.endsWith('.2');
      if(!Array.isArray(frame)||frame.length!==5||!frame.every(Number.isFinite)||
         frame.slice(0,3).some(n=>n<=0))fail('binding');
      if(before&&(!Array.isArray(delta)||delta.length!==4||!delta.every(n=>Number.isFinite(n)&&Math.abs(n)<.1)||
         !same(frame,previous)))fail('binding');
      expect(name,{...marks(documents,true,step,auto),step,owner,retry:false,hasResult:true,hasReport:true,
        hashMatches:true,painted:true,before,original:before,frame,delta:before?delta:null,finish:step===last});
      previous=frame;
    }
    expect('initial',marks(0,false,null,0));
    view('first','2');
    clicked('pause',0,'2');view('pause-step-0','3.1');
    clicked('pause',1,'3.1');view('pause-step-1',pause);position('pause',pause,2);
    expect('switch',{...marks(2,true,pause,1),owner:2,step:'1',retry:false});
    view('return',pause,1,2);
    expect('reselected',{sameOwner:true,step:pause,auto:1});position('reselect',pause,0);
    expect('closed',marks(1,false,pause,1));
    view('reopen',pause,3,2,2);
    expect('reopened',{sameOwner:false,step:pause,auto:2});position('resume',pause,0);
    expect('navigation',{http:200});
    expect('after-reload',marks(0,false,pause,0));
    view('post-reload',pause);position('restore',pause,0);
    for(let i=0;i<4;i++){
      clicked('finish',i,views[i+2]);view('finish-step-'+i,views[i+3]);
    }
    position('finish',last,4);
    expect('closed-done',marks(0,false,null,1,true));
    return index===doc.rows.length;
  }catch{return false;}
}
