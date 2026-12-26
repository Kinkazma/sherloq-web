import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {catalog} from './menu-catalog.mjs';
import {menuPanel,verifyMenuPanel} from './menu-panel.mjs';

const origin='http://127.0.0.1:1800/lab/?sherloqSession=00000000-1234-abcd-0000-000000000000';
const hash='988caec6008e07951122ba27682129b5bc9f596b3efd506fede02116be92e3ad';
const {tools}=catalog;
const favorites=['colors.pca','ela.classic','detail.gradient','tampering.copyMove.sparse'];
const fact=(doc,step)=>doc.facts.find(f=>f.step===step).values;
const visible=(extras={})=>({hidden:false,disabled:false,getClientRects:()=>[1],...extras});

// Execute the serialized observer against controller and DOM doubles. No
// product code, image data, real downloads, persistence or browser runtime.
async function simulate(tool,mode='',followResult=false){
  const id=tool==='original'?'file.digest':tool;
  const experimental=tool.startsWith('ai.generation.')||['ela.bitrate','ai.text.doctamper'].includes(tool);
  const docs=new Map(),file={type:'image/jpeg'},actions=[],notes=[],page=new EventEmitter();
  const views=[];
  let url=origin,frames=0,disposals=0,revisited=false,accepted=0,dismissed=0,ran=false,simulated=0;
  let samples=0;
  const activeUntil=mode==='clock-busy'?700000:mode==='clock-output'?4500:0;
  const state={active:null,language:'fr',layout:'tabs',documents:docs,favorites:new Set(favorites)};
  const settings={open:false},toggle={disabled:false,checked:false},fileMenu={open:false},tree={};
  const summary={textContent:tools.find(t=>t.id===id).family};
  const group={open:mode==='expanded',parentElement:tree,querySelector:()=>summary};
  const shortcuts={open:true,parentElement:tree,querySelector:()=>({textContent:'Favoris'})};
  const item=visible({type:'button',closest:()=>group,classList:{contains:()=>state.active===id}});
  const shortcut=visible({type:'button',closest:()=>shortcuts,classList:{contains:()=>false}});
  const stray=visible({type:'button',closest:()=>null});
  const fixture={
    sha:async bytes=>{assert.equal(new TextDecoder().decode(bytes),'models/test.mjs');return 'asset-reference';},
    observeRoute:()=>({actual:'unknown',signals:{}}),
    isExperimentalTool:value=>value===id&&experimental,
    makeInputs:async row=>{
      assert.deepEqual(row,{fixture:'jpeg-edit',sizeMP:1,portableControl:true,jpegComponents:3});
      return {files:[file],hashes:[hash]};
    },hashFile:async f=>f===file&&mode!=='fixture'?hash:'wrong'
  };
  const dom={
    getElementById:name=>({'tool-tree':tree,'experimental-tools':toggle,'settings-menu':settings,'file-menu':fileMenu,
      'show-original':visible({hidden:!fileMenu.open})})[name],
    querySelectorAll:()=>{
      if(mode==='absent'||experimental&&!toggle.checked)return [];
      if(mode==='duplicate')return [item,item];
      if(mode==='stray')return [item,stray];
      if(mode==='fake-favorite')return [shortcut,item];
      if(mode==='shortcut-only')return [shortcut];
      if(mode==='two-shortcuts')return [shortcut,item,shortcut];
      if(mode==='changed'&&notes.includes('selection-click'))return [item,item];
      if(mode==='reversed')return [item,shortcut];
      return state.favorites.has(id)?[shortcut,item]:[item];
    }
  };
  const task=visible({id:'task-run',disabled:mode==='blocked-manual'});
  const controls=[visible({id:'tool-run'}),visible({id:'private-control',value:'private-value'})];
  if(id==='comparison.image')controls.push(visible({type:'file',dataset:{attachment:'reference'},files:[]}));
  const canvas=visible({isConnected:true,getRootNode:()=>({}),getBoundingClientRect:()=>({left:3,top:4,right:6,bottom:9})});
  const root={querySelector:()=>null,querySelectorAll:s=>s.includes('nav a')?Array(id==='file.similarity'?3:0):controls,
    getElementById:key=>key==='task-run'?task:key==='canvas'?canvas:({get textContent(){
      if(mode==='nested')return JSON.stringify({status:'error',context:{phase:'calculation'},
        error:{name:'TypeError',code:'FETCH_FAILED',message:'private-fault',
          stack:'TypeError: private\n at a (http://127.0.0.1:1800/wp-content/plugins/sherloq-browser/assets/models/test.mjs?s=private:18:93)\n at file:///private/module.js:1:2',
          cause:{code:'private',name:'private',cleanupErrors:[{message:'private'}],
            stack:'fn@http://127.0.0.1:1800/wp-content/plugins/sherloq-browser/assets/models/test.mjs:5:6'}}});
      if(mode==='error')return JSON.stringify({status:'ok',ui:{failedAttempt:{status:'error',error:{code:'private-code'}}}});
      if(mode==='large')return ' '.repeat(1024*1024+1);
      if(mode!=='report-only'&&(!['report','report-source','report-tool'].includes(mode)||!revisited))return '';
      return JSON.stringify({status:'ok',id:'private-record',operation:mode==='report-tool'?'private-tool':
        id==='ai.generation.dda'?'ai.generation.detect':id,
        provenance:{params:{a:'private-param'},backend:'cpu',originalSha256:mode==='report-source'?'private-hash':hash}});
    }})};
  function entry(name){
    const src=name==='original';
    const ctrl={input:()=>({file:mode==='owner'&&!src?{}:file,hash:mode==='source'&&!src?'private-hash':hash,
      source:{width:1000,height:1000},imageId:'private-id'}),
      snapshot:()=>({busy:simulated<activeUntil,
        hasReport:mode==='report-only'||mode.startsWith('report')&&revisited,
        hasResult:ran||mode==='auto'||activeUntil>0&&simulated>=activeUntil,status:mode.endsWith('manual')?'Cliquez sur Calculer.':
          ['failure','nested'].includes(mode)?'Erreur de calcul':'private-status'}),
      get previewPreparationBusy(){return mode==='preparing'&&!ran;}};
    const r={id:name,element:visible(),panel:visible({shadowRoot:root}),loading:!src&&mode==='loading',
      openingTrace:{events:['tool-selected','tool-adopt-start','tool-adopt-end'].map(phase=>({phase,operation:name}))},
      tab:{querySelector:()=>({getAttribute:()=>String(state.active===name)})},controller:ctrl};
    if(!src&&mode==='init'){r.error={message:'private-failure'};r.controller=null;r.panel.shadowRoot=null;}
    docs.set(name,r);state.active=name;
  }
  const ws={state,openImage:async f=>{assert.equal(f,file);entry('original');}};
  const globals={self:globalThis,top:globalThis,location:{href:url},document:dom,labWorkspace:ws,
    innerWidth:16,innerHeight:16,
    getComputedStyle:()=>({visibility:'visible'}),
    requestAnimationFrame(fn){frames++;docs.get(id).loading=false;return setImmediate(fn);},cancelAnimationFrame:clearImmediate};
  const prior=new Map(Object.keys(globals).map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
  if(mode==='driver')page.on('dialog',d=>d.dismiss());
  page.screenshot=async()=>{
    actions.push(revisited&&state.active===id?'capture-returned':'capture-other');
    throw Error('private capture error');
  };
  page.url=()=>url;
  page.evaluateHandle=async(fn,arg)=>{
    const reader=await fn(arg,fixture);
    return {evaluate:async(fn,a)=>{
        if(mode.startsWith('clock-')&&a?.sampleAfter){
          const previous={performance:globalThis.performance,setTimeout,clearTimeout};
          try{
            // Only the serialized function gets this clock. Its host retains
            // the normal timeout for transport. Run the actual event loop.
            Object.assign(globalThis,{performance:{now:()=>simulated},
              setTimeout:(next,delay)=>setImmediate(()=>{simulated+=delay;next();}),clearTimeout:clearImmediate});
            return await fn(reader,a);
          }finally{Object.assign(globalThis,previous);}
        }
        if(mode==='progress'&&a?.sampleAfter){
          const n=samples++;
          if(n<500){
            assert.equal(a.sampleAfter,[4000,11000,30000,60000][n]??90000);
            return {reason:'sample',busy:true,changes:[['busy',0]],ms:a.sampleAfter};
          }
          ran=true;
        }
        if(mode==='preparing'&&a?.visit)ran=true;
        return fn(reader,a);
      },dispose:async()=>{disposals++;},
      evaluateHandle:async(fn,key)=>{
        const target=fn(reader,key);
        return {asElement:()=>target?{async click(options){if(options?.trial)return;
          if(target===task){assert.equal(ran,false);actions.push('task-run');ran=true;return;}
          if(target===summary){group.open=true;actions.push('category');return;}
          assert.equal(target,item);assert.ok(group.open);
          actions.push('command');
          if(mode==='click')throw Error('private');
          entry(id);if(mode==='origin')url='https://invalid.invalid/';
        }}:null,dispose:async()=>{}};
      }};
  };
  page.locator=selector=>({async click({timeout,trial}){
    if(trial){assert.equal(timeout,3400);return;}
    assert.equal(timeout,0);assert.ok(selector.startsWith('css:light='));
    actions.push(selector);
    if(selector.includes('#settings-menu'))settings.open=!settings.open;
    else if(selector.endsWith('#experimental-tools')){assert.ok(settings.open);toggle.checked=!toggle.checked;}
    else if(selector.endsWith('#file-menu > summary'))fileMenu.open=true;
    else if(selector.endsWith('#show-original')){
      assert.ok(fileMenu.open);fileMenu.open=false;state.active='original';
    }else if(selector.endsWith('.tab-label')){
      if(state.active==='original'){state.active=id;revisited=true;}else state.active='original';
    }else if(selector.endsWith('.tab-close')){
      assert.ok(simulated>=activeUntil);
      if(['busy','driver','unexpected'].includes(mode)){
        page.emit('dialog',{type:()=> 'confirm',message:()=>mode==='unexpected'?'private':
          'Cet onglet calcule encore. Le fermer arrêtera son calcul. Continuer ?',
        accept:async()=>{accepted++;},dismiss:async()=>{dismissed++;}});
        if(!accepted)return;
      }
      docs.delete(state.active);state.active=docs.has('original')?'original':null;
    }else assert.fail(selector);
  }});
  Object.assign(globalThis,globals);
  try{
    const doc=await menuPanel(page,async(step,values)=>{
      assert.ok(JSON.stringify(values).length<4096);notes.push(step);
      if(step==='panel-view'||Object.hasOwn(values,'viewState')){
        views.push({step,values,captured:actions.includes('capture-returned'),
          closed:actions.some(a=>a.endsWith('.tab-close'))});
      }
    },{recordOnly:true,followResult},tool);
    assert.deepEqual(notes.filter(s=>s!=='panel-view'),doc.facts.map(f=>f.step));
    if(!doc.follow?.hasResult||doc.follow.stop!=='output')assert.deepEqual(views,[]);
    assert.equal(disposals,1);assert.equal(page.listenerCount('dialog'),mode==='driver'?1:0);
    assert.doesNotMatch(JSON.stringify(doc),/private|\.jpg|https?:|[a-f0-9]{64}/);
    return {doc,frames,actions,accepted,dismissed,simulated,views};
  }finally{
    for(const [key,value] of prior)if(value)Object.defineProperty(globalThis,key,value);else delete globalThis[key];
  }
}

test('following a panel leaves an automatic run untouched and clicks a visible manual action exactly once',async()=>{
  for(const mode of ['auto','manual']){
    const {doc,actions,views}=await simulate('detail.wavelets',mode,true);
    assert.equal(doc.follow.stop,'output');
    assert.equal(doc.follow.clicked,mode==='manual');
    assert.equal(actions.filter(k=>k==='task-run').length,Number(mode==='manual'));
    assert.deepEqual(doc.follow.view,{state:'capture-error'});
    assert.deepEqual(views,[
      {step:'panel-view',values:{viewExpected:true},captured:false,closed:false},
      {step:'closed-click',values:{viewState:'capture-error'},captured:true,closed:false}
    ]);
    assert.deepEqual(fact(doc,'closed-click'),{});
    assert.deepEqual(actions.filter(x=>x.startsWith('capture-')),['capture-returned']);
    assert.ok(actions.at(-1).endsWith('.tab-close'));
    assert.ok(verifyMenuPanel(doc,doc.tool,true));
    doc.follow.view.message='unexpected extension';
    assert.equal(verifyMenuPanel(doc,doc.tool,true),false);
    delete doc.follow.view; // Existing receipts remain readable.
    assert.ok(verifyMenuPanel(doc,doc.tool,true));
    assert.equal(verifyMenuPanel(doc,doc.tool),false);
    fact(doc,'panel-end').bound=false;
    assert.equal(verifyMenuPanel(doc,doc.tool,true),false);
  }
});
test('following retains missing inputs, refusals and errors without requesting calculation',async()=>{
  for(const [id,mode,reason] of [['comparison.image','manual','attachment'],
      ['analysis.clones','blocked-manual','command-unavailable'],['detail.wavelets','failure','error']]){
    const {doc,actions}=await simulate(id,mode,true);
    assert.equal(doc.follow.stop,reason);
    assert.equal(actions.some(x=>x.startsWith('capture-')),false);
    assert.equal(doc.follow.clicked,false);
    assert.equal(actions.includes('task-run'),false);
    assert.equal(verifyMenuPanel(doc,id,true),false);
    assert.equal(doc.step,'closed');
  }
});

test('a long computation has at most five intermediate checkpoints and no second click',async()=>{
  const {doc,actions}=await simulate('detail.echo','progress',true);
  assert.equal(doc.facts.filter(e=>e.step==='panel-sample').length,5);
  assert.equal(doc.follow.observations[0].samples.busy,500);
  assert.equal(actions.includes('task-run'),false);
  assert.equal(verifyMenuPanel(doc,doc.tool,true),true);
});

test('real monitor exits on idle or latest output, regardless of computation duration',async()=>{
  for(const [mode,stop,ms,n] of [['clock-idle','idle',0,0],['clock-busy','output',700000,5],
      ['clock-output','output',4500,1]]){
    const {doc,simulated}=await simulate('detail.echo',mode,true);
    assert.equal(doc.follow.stop,stop);
    assert.ok(simulated>=ms&&simulated<ms+150);
    assert.equal(doc.facts.filter(e=>e.step==='panel-sample').length,n);
    assert.equal(verifyMenuPanel(doc,doc.tool,true),stop==='output');
  }
});

test('a visit waits out an automatic calculation without issuing Calculate or confirming a cancellation',async()=>{
  const {doc,simulated,actions,accepted}=await simulate('detail.echo','clock-busy');
  assert.equal(verifyMenuPanel(doc,doc.tool),true);
  assert.equal(doc.follow,undefined);
  assert.equal(actions.some(x=>x.startsWith('capture-')),false);
  assert.ok(simulated>=700000);
  assert.equal(fact(doc,'panel').samples.count,69);
  assert.equal(fact(doc,'panel').settled.busy,true);
  assert.equal(actions.includes('task-run'),false);assert.equal(accepted,0);
});

test('receiver distinguishes a report without an image from absent or contradictory evidence',async()=>{
  const report=await simulate('detail.wavelets','report-only',true);
  assert.equal(report.doc.follow.stop,'output');
  assert.equal(report.doc.follow.hasResult,false);
  assert.deepEqual(report.views,[]);
  const {doc}=await simulate('detail.wavelets','auto',true);
  const end=fact(doc,'panel-end');
  for(const entry of [doc.follow,end]){
    entry.hasResult=false;entry.hasReport=true;
    entry.report={read:'json',status:'ok',error:false,source:true};
  }
  assert.equal(verifyMenuPanel(doc,doc.tool,true),true);
  doc.follow.report.error=true;
  assert.equal(verifyMenuPanel(doc,doc.tool,true),false);
  for(const report of [{read:'absent'},{read:'json',status:'failed'},{read:'limit'}]){
    doc.follow.report=end.report=report;
    assert.equal(verifyMenuPanel(doc,doc.tool,true),false);
  }
});

test('panel failures preserve stage, causes, a relative script digest and positions without free text',async()=>{
  const {doc}=await simulate('detail.echo','nested',true);
  assert.equal(doc.follow.stop,'error');
  assert.equal(doc.step,'closed');
  assert.deepEqual(doc.follow.failure,{phase:'calculation',chain:[
    {name:'TypeError',code:'FETCH_FAILED',cleanup:0,hasCause:true,
      frames:[{assetPathSha256:'asset-reference',line:18,column:93}]},
    {name:null,code:null,cleanup:1,hasCause:false,frames:[{assetPathSha256:'asset-reference',line:5,column:6}]}]});
  assert.deepEqual(fact(doc,'panel-failure'),doc.follow.failure);
});

test('all catalog selectors on doubles, including experimental, auxiliary and external-link panels',async()=>{
  assert.equal(tools.length,67);
  assert.equal(new Set(tools.map(t=>t.id)).size,67);
  for(const {id} of tools){
    const {doc,actions,frames}=await simulate(id);
    assert.equal(doc.status,'finished',id+' '+doc.reason);
    assert.equal(verifyMenuPanel(doc,id),true,id+' '+doc.state);
    assert.equal(frames,0);
    assert.equal(actions.includes('css:light=#experimental-tools'),fact(doc,'catalog').experimental);
    assert.equal(actions.includes('css:light=#show-original'),id==='original');
    assert.equal(actions.filter(s=>s.endsWith('.tab-close')).length,id==='original'?2:1);
    assert.ok(!actions.some(s=>s.includes('http')||s.includes('download')||s.includes('tool-run')));
    if(id==='file.similarity')assert.equal(doc.state,'links');
    if(id==='comparison.image')assert.equal(doc.state,'empty-attachment');
    if(id==='original')assert.equal(fact(doc,'start').id,'file.digest');
  }
});
test('DinoLizer and Mini follow distinct panels and reject each other’s receipts',async()=>{
  const pair=['m2.dinolizer','m2.dinolizer-mini'];
  for(const id of pair){
    const {doc}=await simulate(id,'auto',true);
    assert.equal(doc.scenario,'panel-'+id);
    assert.equal(doc.follow.stop,'output');
    for(const expected of pair)assert.equal(verifyMenuPanel(doc,expected,true),id===expected);
  }
});
test('adoption consumes a frame only when needed, and preparation settles before a visit leaves',async()=>{
  for(const [mode,state] of [['loading','idle'],['preparing','result'],['manual','manual'],['expanded','idle']]){
    const {doc,frames}=await simulate('detail.wavelets',mode);
    assert.equal(doc.state,state);assert.equal(frames,mode==='loading'?1:0);
    assert.equal(verifyMenuPanel(doc,doc.tool),true);
  }
});
test('a late aliased report is bounded, input and operation conflicts remain recorded',async()=>{
  for(const mode of ['report','report-source','report-tool','error','large']){
    const {doc}=await simulate('ai.generation.dda',mode);
    assert.equal(doc.status,'finished');assert.equal(doc.step,'closed');
    const r=fact(doc,'back').report;
    if(mode==='report'){assert.equal(r.operation,'ai.generation.detect');assert.equal(r.parameters,1);}
    if(mode==='error')assert.equal(doc.state,'report-error');
    if(mode==='large')assert.equal(r.read,'limit');
    assert.equal(verifyMenuPanel(doc,doc.tool),['report','large'].includes(mode));
  }
});
test('absence, duplication, failed initialization and changed ownership get no opening credit',async()=>{
  for(const [mode,state] of [['absent','unavailable'],['duplicate','ambiguous'],['init','panel-error'],
      ['owner','no-input'],['source','no-input']]){
    const {doc,actions}=await simulate('m2.trufor',mode);
    assert.equal(doc.status,'finished');assert.equal(doc.state,state);
    assert.equal(verifyMenuPanel(doc,doc.tool),false);
    if(mode==='owner')assert.ok(!actions.some(s=>s.includes('tab-close')));
  }
});
test('a cancellation prompt is never accepted and the driver retains its own handler',async()=>{
  for(const mode of ['busy','unexpected','driver']){
    const {doc,accepted,dismissed}=await simulate('tampering.copyMove.sparse',mode);
    assert.equal(accepted,0);assert.equal(dismissed,1);
    assert.equal(doc.state,'close-pending');
    assert.equal(verifyMenuPanel(doc,doc.tool),false);
  }
});
test('blocked fixture, lost origin and stuck click retain the last phase',async()=>{
  for(const [mode,reason,step] of [['fixture','fixture','start'],['origin','address','selection-click'],
    ['click','click','selection-click']]){
    const {doc}=await simulate('detail.wavelets',mode);
    assert.equal(doc.reason,reason);assert.equal(doc.step,step);assert.equal(verifyMenuPanel(doc,doc.tool),false);
  }
  assert.equal((await menuPanel({url:()=>origin},undefined,{},'evil"]')).reason,'tool');
  assert.equal((await menuPanel({url:()=> 'https://invalid.invalid/'},undefined,{},'original')).reason,'not-local');
});
test('a changed scenario, missing adoption, substituted tab or absent closure is detected after receipt',async()=>{
  const {doc}=await simulate('file.digest');
  assert.equal(verifyMenuPanel({...doc,status:'passed'},doc.tool),true);
  for(const change of [d=>d.scenario='menu-original',d=>fact(d,'panel').trace.pop(),
      d=>fact(d,'home').original=false,d=>fact(d,'back').same=false,d=>fact(d,'closed').present=true,
      d=>d.facts.splice(1,1)]){
    const copy=structuredClone(doc);change(copy);assert.equal(verifyMenuPanel(copy,doc.tool),false);
  }
});
test('one exact category command and one favourite, in either order, are one action',async()=>{
  for(const id of favorites)for(const mode of ['','reversed']){
    const {doc,actions}=await simulate(id,mode);
    const m=fact(doc,'menu');
    assert.deepEqual([m.count,m.canonical,m.shortcuts,m.favorite,m.family],
      [2,1,1,true,tools.find(t=>t.id===id).family]);
    assert.deepEqual(actions.slice(0,2),['category','command']);
    assert.equal(actions.filter(k=>k==='command').length,1);
    assert.equal(verifyMenuPanel(doc,id),true);
    for(const [key,value] of [['count',1],['canonical',2],['shortcuts',0],['family','Favoris'],['favorite',false]]){
      const bad=structuredClone(doc);fact(bad,'menu')[key]=value;
      assert.equal(verifyMenuPanel(bad,id),false);
    }
  }
});
test('ambiguous and substituted commands never fall back to a visible shortcut',async()=>{
  for(const [id,mode] of [['colors.pca','two-shortcuts'],['colors.pca','duplicate'],['colors.pca','changed'],
      ['colors.pca','shortcut-only'],['file.hex','fake-favorite'],['file.hex','stray']]){
    const {doc,actions}=await simulate(id,mode);
    assert.equal(actions.includes('command'),false);
    assert.equal(verifyMenuPanel(doc,id),false);
    if(mode==='changed')assert.equal(doc.reason,'command-changed');
    else assert.equal(doc.state,mode==='shortcut-only'?'unavailable':'ambiguous');
  }
  for(const id of ['m2.trufor','m2.trufor-mini']){
    const {doc,actions}=await simulate(id,'absent');
    assert.equal(doc.state,'unavailable');assert.deepEqual(actions,[]);
  }
});
test('historical singletons remain readable, historical duplicate counts do not imply an opening',async()=>{
  const {doc}=await simulate('file.hex');
  for(const {values} of doc.facts)for(const key of ['canonical','shortcuts','favorite','family'])delete values[key];
  assert.equal(verifyMenuPanel(doc,doc.tool),true);
  fact(doc,'menu').count=2;assert.equal(verifyMenuPanel(doc,doc.tool),false);
});
