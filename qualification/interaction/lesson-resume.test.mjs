import {test} from 'node:test';
import assert from 'node:assert/strict';
import {lessonResume,verifyLessonResume} from './lesson-resume.mjs';

// The same serialized monitor runs on this small document double. All clicks
// follow the public controls. No photos, stored preferences or browser needed.
const origin='http://127.0.0.1:51801',course='tutorial.ela-2';
const source='4b717b1433db5a52e00f9f7d1b75dd642c7964a5d9273f185f8c86a4bca08dff';
const sequence=['2','3.1','3.2','4.1','4.2','5.1','5.2'];
const visible={isConnected:true,getClientRects:()=>[1]};
async function trial(problem=''){
  let state,position=null,completed=false,listener,reloaded=false,opened=false,closed=false,lost=false;
  const journal=[],actions=[];
  const install=()=>{state={documents:new Map()};globalThis.labWorkspace={state};};
  function open(index){
    const id=index?course:'tutorial.ela';
    state.active=id;
    if(state.documents.has(id))return;
    const run={},isSecond=id===course;
    const entry={kind:'tutorial',course:{},step:isSecond?position??'2':'1'};
    if(isSecond&&closed&&['old','skip','loss','stuck'].includes(problem))entry.step='2';
    if(isSecond)position=entry.step;
    const camera=()=>({viewportWidth:problem==='geometry'?'PRIVATE':1100,viewportHeight:720,x:0,y:0,width:4988,height:3325,scale:1});
    const get=selector=>{
      const before=entry.step.endsWith('.2');
      switch(selector){
        case '.ela-course-status':return {hidden:true};
        case '.ela-course-progress':return {textContent:entry.step+' / 5'};
        case '.ela-course-sample':return {...visible,hidden:!before,complete:true,naturalWidth:4988,naturalHeight:3325,
          currentSrc:origin+'/wp-content/plugins/sherloq-browser/assets/tutorial-ela-media/lion-original.jpg',
          style:{left:'0px',top:'0px',width:'4988px',height:'3325px'}};
        case '.ela-course-next':return {...visible,getAttribute:()=>isSecond&&closed&&problem==='retry'?'Réessayer':
          entry.step==='5.2'?'Terminer':'Continuer'};
      }
    };
    entry.panel={shadowRoot:{getElementById:id=>id==='task-run'?run:null,querySelector:get}};
    entry.controller={snapshot:()=>({hasReport:true,hasResult:true}),input:()=>({hash:source}),
      tutorial:{geometry:camera,result:()=>true}};
    state.documents.set(id,entry);
    if(isSecond)listener({composedPath:()=>[run],isTrusted:false});
  }
  function advance(){
    const entry=state.documents.get(course);
    if(entry.step==='5.2'){
      completed=true;position=null;state.documents.delete(course);return;
    }
    if(closed&&problem==='stuck')return;
    if(closed&&problem==='loss')lost=true;
    const jump=closed&&entry.step==='2'&&problem==='skip'?2:1;
    position=entry.step=sequence[sequence.indexOf(entry.step)+jump];
  }
  function locator(selector){
    return {evaluate:()=>opened,first:()=>locator(selector),nth:i=>locator('lesson-'+i),locator,
      click:async({trial})=>{
        if(trial)return;
        actions.push(selector);
        if(selector==='summary')opened=true;
        else if(selector==='lesson-0'||selector==='lesson-1')open(Number(selector.at(-1)));
        else if(selector==='.ela-course-close:visible'){closed=true;state.documents.delete(course);}
        else if(selector==='.ela-course-next:visible')advance();
        else assert.equal(selector,'#open-tutorials');
      }};
  }
  const doc={querySelector:()=>null,querySelectorAll:()=>[{textContent:'PRIVATE'},{textContent:completed?'✓':''}],
    addEventListener:(_,fn)=>{listener=fn;},
    removeEventListener:(_,fn)=>{assert.equal(fn,listener);listener=null;}};
  const globals={document:doc,getComputedStyle:()=>({visibility:'visible'}),location:{origin},
    sessionStorage:{getItem:key=>{
      assert.equal(key,'sherloq.tutorial.position.v1.ela-2');
      return problem==='unknown'?'PRIVATE':position;
    }},
    localStorage:{getItem:()=>JSON.stringify({'ela-2':completed,extra:'PRIVATE'})},labWorkspace:null};
  const saved=Object.fromEntries(Object.keys(globals).map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
  const page={
    url:()=>origin+'/lab/'+(reloaded?'?sherloqSession=00000000-0000-4000-8000-000000000000':''),
    emulateMedia:async()=>{},locator,
    reload:async()=>{
      assert.equal(listener,null);
      reloaded=true;opened=false;
      return {ok:()=>problem!=='http',status:()=>problem==='http'?404:200};
    },
    evaluate:async fn=>{
      if(lost){lost=false;throw Error('PRIVATE');}
      return fn.name==='active'?fn():install();
    },
    evaluateHandle:async(fn,args)=>{
      const handle=fn(args);
      return {evaluate:async(f,data)=>f(handle,data),dispose:async()=>{}};
    }
  };
  try{
    Object.assign(globalThis,globals);install();
    const result=await lessonResume(page,async(step,facts={})=>{
      assert.match(step,/^[a-zA-Z0-9.-]{1,60}$/);
      assert.ok(JSON.stringify(facts).length<4000);
      journal.push({step,facts});
    });
    assert.equal(listener,null);
    assert.ok(journal.length<=180);
    assert.doesNotMatch(JSON.stringify({result,journal}),/PRIVATE|http:|sherloqSession|\.jpg/);
    const facts=Object.fromEntries(result.rows.map(row=>[row.step,row.facts]));
    return {result,actions,journal,facts};
  }finally{
    for(const [key,descriptor] of Object.entries(saved)){
      if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];
    }
  }
}

test('reprise native de 3.2, changement de contrôleur, rechargement et Terminer',async()=>{
  const {result,facts,actions}=await trial();
  assert.equal(verifyLessonResume(result),true);
  assert.equal(verifyLessonResume({...result,status:'passed'}),true);
  assert.equal(facts.reselected.sameOwner,true);
  assert.equal(facts.reopened.sameOwner,false);
  assert.equal(facts['resume-position'].commandedClicks,0);
  assert.equal(facts['restore-position'].commandedClicks,0);
  assert.equal(actions.filter(s=>s==='.ela-course-next:visible').length,7);
  assert.equal(facts['closed-done'].position,null);
});

test('les clics de récupération ne valent pas une reprise automatique',async()=>{
  for(const [problem,count] of [['old',2],['skip',1]]){
    const {result,facts}=await trial(problem);
    assert.equal(result.status,'finished');
    assert.equal(facts.reopened.step,'2');
    assert.equal(facts['post-reload'].step,'2');
    assert.equal(facts['resume-position'].commandedClicks,count);
    assert.equal(facts['restore-position'].commandedClicks,count);
    assert.equal(facts['closed-done'].complete,true);
    assert.equal(verifyLessonResume(result),false);
  }
});

test('perte après un clic, absence d’avance, demande de réessai et HTTP 404',async()=>{
  for(const [problem,reason,last] of [['loss','driver','resume-clicked-0'],['stuck','no-change','resume-step-0'],
    ['retry','retry','reopen'],['http','binding','navigation']]){
    const {result,journal}=await trial(problem);
    assert.equal(result.status,'failed');
    assert.equal(result.reason,reason);
    assert.equal(result.rows.at(-1).step,last);
    assert.ok(journal.some(row=>row.step===last));
    assert.equal(verifyLessonResume(result),false);
  }
});

test('la relecture refuse une photo absente, des compteurs contradictoires ou un reçu incomplet',async()=>{
  const {result}=await trial();
  for(const [step,change] of [['return',{owner:2}],['reopen',{original:false}],['post-reload',{painted:false}],
    ['reopen',{frame:[1100,720,1,1,0]}],['post-reload',{delta:[1,0,0,0]}],['post-reload',{hashMatches:false}],
    ['resume-position',{commandedClicks:1}],['after-reload',{position:null}],['closed-done',{complete:false}],
    ['closed-done',{unexpected:'PRIVATE'}]]){
    const copy=structuredClone(result);
    Object.assign(copy.rows.find(row=>row.step===step).facts,change);
    assert.equal(verifyLessonResume(copy),false,step);
  }
  assert.equal(verifyLessonResume({...result,rows:result.rows.slice(1)}),false);
  assert.equal(verifyLessonResume((await trial('unknown')).result),false);
  assert.equal(verifyLessonResume((await trial('geometry')).result),false);
});
