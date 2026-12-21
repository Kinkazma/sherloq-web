import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {interactionWait,startOperation,chooseOperation,openUi,verifyOpenUi} from './open-ui.mjs';

test('a change handler can outlive the selector trial, a missing or disabled option is never sent',async()=>{
  const calls=[];
  let disabled=true;
  const field={
    click:async options=>{assert.deepEqual(options,{trial:true,timeout:1400});},
    evaluate:async (fn,v)=>fn({tagName:'SELECT',options:[{value:'a',matches:()=>disabled}]},v),
    selectOption:async (...args)=>calls.push(args)
  };
  await assert.rejects(chooseOperation(field,'a',1400),/Missing option/);
  disabled=false;
  await assert.rejects(chooseOperation(field,'b',1400),/Missing option/);
  assert.deepEqual(calls,[]);
  await chooseOperation(field,'a',1400);
  assert.deepEqual(calls,[[{value:'a'},{timeout:0}]]);
});

test('only readiness has a click timeout, with no second dispatch or forced click',async()=>{
  const calls=[];
  await startOperation({click:async options=>calls.push(options)},2500);
  assert.deepEqual(calls,[{trial:true,timeout:2500},{timeout:0}]);
  const rejected=[];
  await assert.rejects(startOperation({async click(options){rejected.push(options);throw Error('disabled')}}));
  assert.deepEqual(rejected,[{trial:true,timeout:6000}]);
});

test('active work does not age the wait for a missing control, even without a progress delta',async()=>{
  let time=0,reads=0;
  const signals=[];
  const wait=interactionWait((key,data)=>signals.push([key,data]),{
    clock:()=>time,sleep:async()=>{time+=3600000;}
  });
  const done=await wait('results',async()=>++reads<=20?
    {waitingFor:'busy',sample:{progress:0.25}}:{ready:true},1);
  assert.deepEqual(done,{ready:true});
  assert.equal(time,20*3600000);
  assert.ok(signals.length>1&&signals.length<=64);
  assert.ok(signals.every(([key,row])=>key==='results-waiting'&&row.state==='busy'&&row.progress===0.25));
  const before=time;
  assert.deepEqual(await wait('selector',()=>({fault:'manual'})),{fault:'manual'});
  assert.equal(time,before);
});

test('the idle interval restarts after work and a missing UI element remains bounded',async()=>{
  let time=0,reads=0;
  const wait=interactionWait(undefined,{clock:()=>time,sleep:async ms=>{time+=ms;}});
  const result=await wait('panel',()=>++reads===2?{waitingFor:'preparing'}:null,200,100);
  assert.equal(result,null);
  assert.equal(time,400);
  assert.equal(reads,5);
  assert.equal(await wait('keyboard',()=>false),false);
  assert.equal(time,400);
});

test('multiple long waits keep the worker journal bounded without ending the scenario',async()=>{
  let time=0,signals=0;
  const wait=interactionWait(()=>{signals++;},{clock:()=>time,sleep:async()=>{time+=2000;}});
  for(let i=0;i<200;i++){
    let remaining=2;
    assert.equal(await wait('stage',()=>remaining--?{waitingFor:'rendering'}:true),true);
  }
  assert.equal(signals,64);
});

// The real in-memory fixture is delivered to a fake file input, without decoding it.
// The actual observer runs against a disposable DOM double with independent state.
async function simulate(fault=''){
  const url=fault==='remote'?'https://example.invalid/lab/':
    'http://127.0.0.1:24820/lab/?sherloqSession=00000000-0000-4000-8000-000000000001';
  const docs=new Map(),state={language:'fr',active:null,documents:docs};
  if(fault==='dirty')docs.set('already-open',{});
  const by={},events=[],picks=[];
  const on=live=>({getClientRects:()=>live()?[{}]:[]});
  const yes=()=>true;
  const chooser={type:'file',accept:'image/*,.bmp',files:[]};
  const menu={open:false},dialog={open:false},group={open:false};
  const item={...on(()=>group.open),disabled:false,closest:()=>group};
  const tabs={querySelectorAll:()=>[...docs.values()],get hidden(){return !docs.size}};
  let source,zoom=57,waiting=null,disposed=false,frames=0,alarms=0,updateAt;
  const panel={...on(yes),querySelectorAll:key=>key==='nav a'?
    Array.from({length:3},()=>({...on(yes),relList:{contains:()=>true},target:'_blank'})):[],
    querySelector:key=>({textContent:key==='h2'?'Recherche d’images similaires':'Aucun envoi automatique.'})};
  const view={clientWidth:960,clientHeight:600};
  function documentOwner(id,file,hash){
    const root={getElementById:name=>({
      viewport:view,canvas:{...on(yes),width:960,height:600},'tool-run':{disabled:true}
    })[name],querySelector:()=>panel};
    return {id,element:on(()=>state.active===id),loading:false,panel:{inert:false,shadowRoot:root},
      tab:{querySelector:()=>({getAttribute:()=>String(state.active===id)})},
      openingTrace:{events:[
        {operation:id,phase:'source-frame-drawn',elapsedMs:131,sourceSha256:hash},
        {operation:id,phase:'original-input-ready',elapsedMs:170}
      ]},controller:{snapshot:()=>({zoom}),input:()=>({file,hash,source:{width:1000,height:1000}})}};
  }
  Object.assign(by,{
    'welcome-open':on(()=>!docs.size),'workspace-tabs':tabs,'file-menu':menu,'open-file-menu':on(()=>menu.open),
    'image-file':chooser,'close-dialog':dialog,'show-original':{...on(()=>menu.open&&!!source),get hidden(){return !source}},
    'confirm-close':on(()=>dialog.open),'cancel-close':on(()=>dialog.open),
    zoom:{get value(){return Math.round(zoom)+'%'}}
  });
  for(const key of ['fit','zoom-in','zoom-out'])by[key]={get disabled(){return !docs.size}};
  const doc={getElementById:id=>by[id],querySelector:()=>item};
  const current=record=>{docs.set(record.id,record);state.active=record.id};
  const close=()=>{source=null;state.active=null;docs.clear()};
  const picker={
    element:()=>({evaluate:async fn=>fn(fault==='other-picker'?{}:chooser)}),
    isMultiple:()=>false,async setFiles(payload){
      assert.ok(Buffer.isBuffer(payload.buffer)&&payload.buffer.length<65536);
      const hash=createHash('sha256').update(payload.buffer).digest('hex');
      picks.push(hash);zoom=57;
      source=documentOwner('original',{size:payload.buffer.length},hash);current(source);
    }
  };
  function click(selector){
    events.push(selector);
    if(['#open-image','#open-file-menu','#welcome-open'].includes(selector)){
      assert.equal(docs.size,0);assert.equal(menu.open,selector==='#open-file-menu');
      menu.open=false;waiting(picker);waiting=null;
    }else if(selector==='#file-menu > summary')menu.open=true;
    else if(selector==='#fit')zoom=57;
    else if(selector==='#zoom-in'){
      if(fault==='click')throw Error('private data');
      if(fault==='late')updateAt=frames+2;
      else zoom=fault==='zoom'?57:Math.round(zoom*1.25);
    }else if(selector==='#zoom-out')zoom=Math.round(zoom*.8);
    else if(selector==='#close-all'){
      by['confirm-close'].textContent=docs.size===1?'Fermer l’image':'Fermer les autres onglets';
      dialog.open=true;
    }else if(selector==='#cancel-close')dialog.open=false;
    else if(selector==='#confirm-close'){
      dialog.open=false;
      if(docs.size===2){docs.delete('file.similarity');current(source)}
      else close();
    }else if(selector==='#workspace-tabs .tab-close')close();
    else if(selector==='#tool-tree details:has([data-tool-id="file.similarity"]) > summary')group.open=true;
    else if(selector==='#tool-tree button[data-tool-id="file.similarity"]'){
      const {file,hash}=source.controller.input();current(documentOwner('file.similarity',file,hash));
    }else if(selector==='#workspace-tabs .document-tab:not(.selected) .tab-close')docs.delete('original');
    else if(selector==='#show-original'){
      menu.open=false;
      if(fault==='replaced')source={...source};
      current(source);
    }else throw Error('unexpected command');
  }
  const page={
    url:()=>url,
    async evaluateHandle(fn,args){
      const ctx=fn(args);
      return {async evaluate(cb,key){return structuredClone(await cb(ctx,key))},async dispose(){disposed=true}};
    },
    waitForEvent(name){assert.equal(name,'filechooser');return new Promise(resolve=>{waiting=resolve})},
    locator:s=>({async click(options){if(options?.trial)return;assert.ok(s.startsWith('css:light='));click(s.slice('css:light='.length))}})
  };
  const timers=new Set();
  const globals={self:doc,top:doc,document:doc,location:{href:url},labWorkspace:{state},
    getComputedStyle:()=>({visibility:'visible'}),
    requestAnimationFrame(fn){
      const id=++frames;
      if(fault!=='suspended')queueMicrotask(()=>{
        if(id===updateAt)zoom=Math.round(zoom*1.25);
        fn();
      });
      return id;
    },cancelAnimationFrame(){},
    setTimeout(fn,ms){
      assert.equal(ms,75);
      timers.add(fn);
      if(fault==='suspended')queueMicrotask(()=>{alarms++;fn();});
      return fn;
    },clearTimeout(fn){timers.delete(fn);}
  };
  const previous=new Map(Object.keys(globals).map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
  try{
    for(const [k,value] of Object.entries(globals))Object.defineProperty(globalThis,k,{configurable:true,value});
    const result=await openUi(page);
    assert.equal(timers.size,0);
    assert.equal(disposed,fault!=='remote');
    assert.doesNotMatch(JSON.stringify(result),/private data|\.jpg|127\.0\.|sherloqSession|https?:/);
    return {result:JSON.parse(JSON.stringify(result)),events,picks,frames,alarms};
  }finally{
    for(const [k,d] of previous)if(d)Object.defineProperty(globalThis,k,d);else delete globalThis[k];
  }
}

test('three independent open paths with one pinned JPEG, reused original and no external action',async()=>{
  const {result,picks,events}=await simulate();
  assert.equal(result.status,'passed',result.step);assert.equal(result.facts.length,27);
  assert.equal(verifyOpenUi(result),true);
  assert.equal(picks.length,3);
  assert.deepEqual([...new Set(picks)],['50ea38908aff0250deb629e199313acde750382bb67d6269429ed592b3008d6f']);
  assert.ok(!events.some(s=>/nav |href|export|download/.test(s)));
  for(const fact of result.facts)for(const v of Object.values(fact.values))
    assert.ok(typeof v==='boolean'||Number.isSafeInteger(v));
});

test('unexpected zoom or replaced owner leaves every later observation available',async()=>{
  for(const fault of ['zoom','replaced']){
    const {result}=await simulate(fault);
    assert.equal(result.status,'passed');assert.equal(result.step,'finish');assert.equal(result.facts.length,27);
    assert.equal(verifyOpenUi(result),false);
  }
});

test('stable frames short-circuit fixed waits, changes require a fresh pair and suspended frames stay bounded',async()=>{
  for(const [fault,frames,alarms] of [['',26,0],['late',27,0],['suspended',13,13]]){
    const observed=await simulate(fault);
    assert.equal(observed.frames,frames);
    assert.equal(observed.alarms,alarms);
    assert.equal(verifyOpenUi(observed.result),true);
  }
});

test('an interrupted action retains all previous records and no payload goes to an unknown input',async()=>{
  const {result}=await simulate('click');
  assert.equal(result.step,'larger');assert.equal(result.reason,'click');assert.equal(result.facts.at(-1).step,'fit');
  assert.equal(verifyOpenUi(result),false);
  const wrong=await simulate('other-picker');
  assert.equal(wrong.picks.length,0);assert.equal(wrong.result.reason,'picker-target');
  assert.equal(wrong.result.facts.at(-1).values.target,false);
});

test('non-local or occupied workspace is excluded before any click',async()=>{
  for(const fault of ['dirty','remote']){
    const {result,events}=await simulate(fault);
    assert.equal(result.status,'excluded');assert.equal(events.length,0);assert.equal(verifyOpenUi(result),false);
  }
});

test('offline replay checks control states, handoff, identity, drawing and framing',async()=>{
  const {result}=await simulate();
  for(const [step,key,value] of [
    ['menu-picker','acceptsImage',false],['welcome-original','drawnMs',-1],['welcome-original','hash',false],
    ['menu-original','drawnHash',false],['toolbar-original','preview',true],['fit','vw',12],
    ['larger','toolbarZoom',0],['cancel','owner',88],['close-others','others',false],
    ['show-original','input',98],['keep-original','readyMs',999],['similarity','links',2],
    ['hide-original','runDisabled',false],['similarity','forms',1],['finish','documents',1],['finish','free',0]
  ]){
    const copy=structuredClone(result);
    copy.facts.find(f=>f.step===step).values[key]=value;
    assert.equal(verifyOpenUi(copy),false,step+' '+key);
  }
  const cut=structuredClone(result);cut.facts.splice(14,1);
  assert.equal(verifyOpenUi(cut),false);assert.equal(verifyOpenUi(null),false);
});
