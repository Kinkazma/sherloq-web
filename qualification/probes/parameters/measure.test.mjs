// Playwright transport, controls and controller are doubles. No application import.
import test from 'node:test';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {isLocalSession,measure} from './measure.mjs';
const {cases,jpegSha256:digest}=JSON.parse(readFileSync(new URL('./cases.json',import.meta.url)));
const url='http://127.0.0.1:39100/lab/?sherloqSession=676908c0-79a4-4a63-9b01-f1cb588a60bf';
const privateText='not-for-the-journal';
const visible=props=>Object.assign(new EventTarget(),{disabled:false,getClientRects:()=>[{}],closest:()=>null},props);
const read=(doc,key)=>doc.facts.find(e=>e.step===key)?.values;

async function simulate(cfg,mode='ordinary'){
  const {tool,field,widget,before,after}=cfg;
  const docs=new Map(),file={type:'image/jpeg'},calls=[],steps=[];
  const state={language:'fr',layout:'tabs',documents:docs},loc={href:url};
  let message,busy=false,observer,binding,retired=0,pending=false,observers=0,liveAtDisposal=false;
  const close=visible(),el=visible({type:widget,tagName:widget==='select'?'SELECT':'INPUT',
    options:[before,after].map(v=>({value:JSON.stringify(v)})),dataset:{parameter:field},validity:{valid:true}});
  function set(v){if(widget==='checkbox')el.checked=v;else el.value=JSON.stringify(v);}
  set(mode==='other'?after:before);
  if(mode==='unknown')el.value=privateText;
  if(mode==='wrong')el.dataset.parameter='unexpected';
  if(mode==='hidden')el.hidden=true;
  if(mode==='inert')el.closest=()=>({});
  if(mode==='disabled')el.disabled=true;
  if(mode==='duplicate')el.options.push(el.options[1]);
  if(mode==='unlisted')el.options.pop();
  if(mode==='occupied')docs.set('original',{});
  const provenance={get textContent(){return message?JSON.stringify(message):'';}};
  const root={getElementById:id=>id==='provenance'?provenance:
    id==='tool-param-'+field&&mode!=='missing'?el:null};
  function publish(v){
    message={id:privateText+'-'+v,operation:tool,status:'ok',extra:privateText,
      metrics:{totalMs:83,actualGpuWork:true,gpu:{dispatches:5,submissions:1}},
      provenance:{backend:'webgpu',originalSha256:digest,params:{[field]:v,unused:privateText}}};
    if(v===after&&mode==='failed')message.ui={failedAttempt:{id:privateText,operation:tool,
      status:'failed',error:{code:'OP_FAILED',message:privateText},context:{phase:'execution'}}};
  }
  function record(id){
    const original=id==='original';
    const ctrl={input:()=>({file:original||mode!=='foreign'?file:{},imageId:privateText,
      hash:digest,source:{width:1000,height:1000}}),get busy(){return busy;},
      get previewPreparationBusy(){return pending;},
      snapshot:()=>({status:message?.ui?'Erreur '+privateText:message?'Terminé':'Cliquez sur Calculer',
        hasResult:!!message&&!message.ui,hasReport:!!message,busy,progress:busy?0.25:1})};
    docs.set(id,{id,controller:ctrl,panel:{shadowRoot:root},element:visible(),
      tab:{querySelector:q=>q==='.tab-close'?(mode==='close-missing'?null:close):
        {getAttribute:()=>String(state.active===id)}}});
  }
  const ws={state,openImage:async(f,o)=>{
    assert.equal(f,file);assert.deepEqual(o,{requestedTool:tool});
    calls.push('open');record('original');record(tool);state.active=tool;
    if(mode!=='manual')publish(before);
  }};
  const globals={self:globalThis,top:globalThis,location:loc,labWorkspace:ws,getComputedStyle:()=>({visibility:'visible'}),
    MutationObserver:class{
      constructor(fn){assert.equal(observer,undefined);observer=fn;observers++;}
      observe(o){assert.equal(o,provenance);}
      disconnect(){observer=undefined;}
    }};
  const prior=new Map(Object.keys(globals).map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
  const doubles={makeInputs:async row=>{
    assert.deepEqual(row,{fixture:'jpeg-edit',sizeMP:1,portableControl:true,jpegComponents:3});
    return {files:[file],hashes:[digest]};
  },hashFile:async f=>f===file&&mode!=='mutated'?digest:'1'.repeat(64)};
  function late(){
    busy=true;
    setImmediate(()=>{
      if(mode==='replaced-after-error'){state.active='original';observer?.();return;}
      // The calculation stops first, the preparation queue drains later.
      busy=false;pending=true;observer?.();
      setImmediate(()=>{pending=false;observer?.();});
    });
  }
  function changed(){
    if(mode==='fail-click')throw Error(privateText);
    if(mode==='unchanged')return;
    set(after);
    for(const key of ['input','change'])el.dispatchEvent(new Event(key));
    if(mode==='manual'||mode==='presentation')return;
    if(mode==='rebound'){state.active='original';return;}
    if(['sent-error','fill-error','replaced-after-error','unreadable-release'].includes(mode)){
      late();
      throw Error(privateText);
    }
    pending=true;busy=true;
    setImmediate(()=>{pending=false;busy=false;publish(after);observer?.();});
  }
  function wrap(node){
    if(node===close)return {click:async()=>{
      calls.push('close');if(mode==='refused')return;
      docs.get(tool).closed=true;docs.delete(tool);state.active='original';
    }};
    if(node!==el)return null;
    return {
      async fill(value){
        assert.equal(value,String(after));calls.push('fill');
        if(mode==='fill-error')changed();
      },
      async press(k){assert.equal(k,'Tab');calls.push('Tab');changed();},
      async click(){calls.push('click');changed();},
      async selectOption(o){assert.deepEqual(o,{value:JSON.stringify(after)});calls.push('select');changed();}
    };
  }
  const page={url:()=>loc.href,async evaluateHandle(fn,args){
    const o=binding=await fn(args,doubles);
    if(mode==='unreadable-release')o.release=()=>{throw Error(privateText);};
    if(mode==='hours'){
      const read=o.watch;
      let n=0;
      o.watch=ms=>{
        assert.equal(ms,9000);
        if(++n<=10000)return {signal:'sample',seenBusy:true,peak:0.25,state:{busy:true,progress:0.25}};
        return read(ms);
      };
    }
    return {evaluate:(fn,a)=>fn(o,a),evaluateHandle:(fn,arg)=>{
      const result=fn(o,arg);
      if(result===el)assert.equal(fn(o,arg),null,'second change forbidden');
      return {asElement:()=>wrap(result),dispose:()=>{}};
    },dispose:()=>{retired++;liveAtDisposal=busy||pending;}};
  }};
  try{
    Object.assign(globalThis,globals);
    const doc=await measure(page,'parameter-'+tool,async(k,v)=>{
      steps.push(k);assert.ok(Buffer.byteLength(JSON.stringify(v))<4096);
      if(k==='change-request'&&mode==='moved')loc.href=url+'#unknown';
      if(k==='change-request'&&mode==='late'||k==='close-request'&&mode==='late-close')late();
      if(k==='immediate'&&mode==='progress-failure')throw Error(privateText);
    });
    assert.equal(retired,1);assert.equal(observer,undefined);
    assert.deepEqual(steps,doc.facts.map(f=>f.step));
    assert.doesNotMatch(JSON.stringify(doc),/not-for-the-journal|sherloqSession|39100|base64/);
    if(binding.command&&calls.includes('close'))assert.equal(binding.command('change'),null);
    return {doc,calls,liveAtDisposal,observers};
  }finally{
    for(const [k,d] of prior)if(d)Object.defineProperty(globalThis,k,d);else delete globalThis[k];
  }
}

test('loopback bindings, unknown commands, and exact workspace session',async()=>{
  for(const name of ['file.similarity','original','m2.trufor','m2.trufor-mini','unknown'])
    await assert.rejects(measure({url:()=>url},'parameter-'+name),/Unknown panel gesture/);
  const origin='http://127.0.0.1:39100';
  assert.ok(isLocalSession(url,origin));
  assert.ok(isLocalSession(origin+'/lab/'));
  assert.ok(!isLocalSession(url,origin+'0'));
  for(const href of ['file:///lab/',url.replace('39100','0'),url.replace('39100','65536'),
    url.replace('127.0.0.1','localhost'),url+'#x',url+'&x=1',url.replace('691','x')+'?bad']){
    assert.equal((await measure({url:()=>href},'parameter-'+cases[0].tool)).reason,'not-local');
  }
});

test('one known number, checkbox or select gesture for each of the 18 cases',async()=>{
  assert.equal(cases.length,18);
  for(const cfg of cases){
    const {doc,calls}=await simulate(cfg);
    assert.equal(doc.status,'finished');
    assert.equal(doc.sourceSha256,digest);
    assert.deepEqual(calls,['open',...({select:['select'],number:['fill','Tab'],checkbox:['click']})[cfg.widget],'close']);
    assert.equal(read(doc,'before').control.value,cfg.before);
    assert.equal(read(doc,'after').control.value,cfg.after);
    assert.equal(read(doc,'immediate').pending,true);
    assert.ok(read(doc,'after-idle').seenBusy);
    assert.equal(read(doc,'after').report.changed,true);
    assert.equal(read(doc,'after').report.parameter,cfg.after);
    assert.equal(read(doc,'after').report.dispatches,5);
    assert.equal(read(doc,'after').report.source,true);
    assert.equal(doc.route,undefined);
    assert.deepEqual(read(doc,'after').events,{input:1,change:1,invalid:0});
    assert.equal(read(doc,'closed').documents,1);
  }
});

test('unavailable, ambiguous, stale or rebound controls do not receive a gesture',async()=>{
  for(const mode of ['wrong','hidden','disabled','inert','missing','other','unknown','duplicate','unlisted','late']){
    const {doc,calls}=await simulate(cases[1],mode);
    assert.deepEqual(calls,mode==='late'?['open']:['open','close']);
    assert.equal(doc.reason,'control-unavailable');
    if(mode==='unknown')assert.equal(read(doc,'before').control.value,null);
    if(mode==='late')assert.equal(read(doc,'closed').sent,false);
  }
  for(const [mode,reason] of [['occupied','workspace'],['mutated','fixture'],['foreign','panel-unavailable'],
      ['moved','address'],['rebound','binding'],['fail-click','change']]){
    const {doc,calls}=await simulate(cases[1],mode);
    assert.equal(doc.reason,reason);assert.ok(!calls.includes('close'));
  }
});

test('a level progress gauge never closes an active panel and does not flood the journal',async()=>{
  const {doc,calls}=await simulate(cases[1],'hours');
  assert.equal(doc.status,'finished');
  assert.ok(calls.includes('close'));
  assert.ok(doc.facts.length<32);
  assert.equal(read(doc,'before-idle').samples,10000);
  assert.equal(read(doc,'before-idle').moves,0);
  assert.equal(read(doc,'before-sample').peak,0.25);
  assert.equal(read(doc,'before-idle').peak,1);
});

test('a gesture rejection keeps its cause and never replays input while the owned queue drains',async()=>{
  for(const [mode,recipe,method] of [['fill-error',cases[0],'fill'],['sent-error',cases[1],'select'],
    ['sent-error',cases[3],'click'],['progress-failure',cases[1],'select']]){
    const {doc,calls,liveAtDisposal}=await simulate(recipe,mode);
    assert.deepEqual(calls,['open',method]);
    assert.equal(doc.status,'failed');
    assert.equal(doc.reason,mode==='progress-failure'?'progress':'change');
    assert.equal(doc.step,mode==='progress-failure'?'immediate':'change-request');
    assert.equal(doc.release.signal,'idle');
    assert.equal(doc.release.issued,true);
    assert.equal(doc.release.seenBusy,true);
    assert.equal(doc.release.seenPending,true);
    assert.equal(doc.release.events.change,1);
    assert.equal(liveAtDisposal,false);
  }
});

test('late work before a change or close does not cause a second command or early teardown',async()=>{
  for(const mode of ['late','late-close']){
    const {doc,calls,liveAtDisposal}=await simulate(cases[1],mode);
    assert.deepEqual(calls,mode==='late'?['open']:['open','select']);
    assert.equal(read(doc,'closed').sent,false);
    assert.equal(doc.release.issued,mode==='late-close');
    assert.equal(doc.release.signal,'idle');
    assert.equal(doc.release.seenBusy,true);
    assert.equal(doc.release.seenPending,true);
    assert.equal(liveAtDisposal,false);
  }
});

test('no wait on an idle or foreign panel, and no fabricated release on a lost reading',async()=>{
  const idle=await simulate(cases[1],'fail-click');
  assert.equal(idle.observers,0);
  assert.equal(idle.doc.release.signal,'idle');
  assert.equal(idle.doc.release.seenBusy,false);
  assert.equal(idle.doc.release.events.change,0);
  const replaced=await simulate(cases[1],'replaced-after-error');
  assert.equal(replaced.liveAtDisposal,true);
  assert.equal(replaced.doc.release.signal,'binding');
  assert.equal(replaced.doc.release.seenBusy,true);
  const failed=await simulate(cases[1],'unreadable-release');
  assert.equal(failed.doc.reason,'change');
  assert.equal(failed.doc.releaseUnconfirmed,true);
  assert.equal(failed.doc.release,undefined);
});

test('changed controls, missing report, retained result and failed attempt stay distinct',async()=>{
  for(const mode of ['manual','presentation','unchanged','failed']){
    const {doc}=await simulate(cases[1],mode);
    const after=read(doc,'after');
    assert.equal(doc.status,'finished');
    if(mode==='manual'){
      assert.ok(after.manual);assert.equal(after.report.read,'absent');assert.equal(after.hasResult,false);
    }else if(mode==='failed'){
      assert.ok(after.error);assert.equal(after.report.code,'OP_FAILED');assert.equal(after.report.phase,'execution');
    }else{
      assert.equal(after.report.changed,false);
      assert.equal(after.report.parameter,0);
      assert.equal(after.control.value,Number(mode==='presentation'));
    }
    assert.equal(after.events.change,Number(mode!=='unchanged'));
  }
});

test('a closure refusal and a missing close command remain visible after the gesture',async()=>{
  for(const mode of ['refused','close-missing']){
    const {doc}=await simulate(cases[1],mode);
    const c=read(doc,'closed');
    assert.equal(doc.status,'finished');assert.equal(c.closed,false);
    assert.equal(c.present,true);assert.equal(c.sent,mode==='refused');
  }
});

// Model the native details/summary relationship, nested field names, DOM
// events and an independent fresh publication for each real control gesture.
async function exerciseField(cfg,mode='ordinary'){
  const {tool}=cfg,stages=[...(cfg.setup??[]),cfg],docs=new Map(),file={type:'image/jpeg'};
  const state={language:'fr',layout:'tabs',documents:docs},items=new Map(),actions=[];
  const close=visible(),open=visible(),params={},eq=cfg.widget==='equalization';
  const sparse=tool==='tampering.copyMove.sparse',advanced=sparse?'details#sparse-parameters':
    tool==='detail.gradient'?'details.gradient-advanced':tool==='various.ocr'?'details.ocr-detection-settings':null;
  const host='#tool-controls > form#tool-form > .tool-fields > .tool-equalization';
  const group=eq?host+' > details.eq-menu[data-equalization]':advanced;
  const details={open:false,querySelector:selector=>selector===':scope > summary'?open:null,
    querySelectorAll(q){
      if(q===':scope > summary')return [open];
      if(q!==':scope > .eq-popover')return [];
      if(details.open&&mode==='swap')return [replacement];
      return box.parentNode===details?[box]:[];
    }};
  if(mode==='hidden-menu')open.hidden=true;
  const set=(field,v)=>{
    const keys=field.split('.'),key=keys.pop();
    const dst=keys.reduce((obj,k)=>obj[k]??={},params);
    dst[key]=field==='equalization'?{method:v}:v;
  };
  for(const s of stages){
    const {widget,field,before,after}=s;
    const grouped=!!group&&s===cfg;
    const el=visible({type:widget==='equalization'?'button':widget,tagName:widget==='equalization'?'BUTTON':
      widget==='select'?'SELECT':'INPUT',dataset:{parameter:field,method:after},
      options:[before,after].map(v=>({value:JSON.stringify(v)})),selectedIndex:0,
      validity:{valid:true},step:'any',cloneNode:()=>({validity:{valid:mode!=='invalid'}}),
      readOnly:mode==='readonly',hidden:mode==='hidden'&&s===cfg,required:mode==='required',
      getClientRects:()=>!grouped||details.open?[{}]:[],
      closest:q=>grouped&&!details.open&&q==='details:not([open])'?details:null,
      checked:before,value:before===null?'':JSON.stringify(before)});
    el.s=s;
    items.set(field,el);
    set(field,before);
  }
  const main=items.get(cfg.field);
  const ela=visible({type:'button',tagName:'BUTTON',dataset:{method:'histogram'},hidden:mode!=='visible-ela'});
  const old={dataset:{method:cfg.before}};
  const box={parentNode:details,querySelectorAll(q){
    if(q==='.eq-methods')return [{}];
    if(q.startsWith('.eq-methods button')){
      if(q.includes('aria-checked'))return mode==='tie'?[old,main]:[main.checked===cfg.before?old:main];
      if(q.includes('[data-method="'))return mode==='duplicate-button'?[main,main]:[main];
      return [old,main];
    }
    return [];
  }};
  if(!['portal','detached'].includes(mode))box.showPopover=()=>{};
  const replacement={...box};
  const root={
    querySelectorAll(q){
      if(eq&&q===host)return mode==='ela-only'?[]:[{}];
      if(q===group)return mode==='duplicate-menu'?[details,details]:mode==='ela-only'?[]:[details];
      if(sparse&&q.startsWith('button#sparse-parameters-toggle'))return [open];
      if(eq&&q.startsWith('.ela-equalization '))return [ela];
      if(eq&&q.startsWith('.eq-methods button'))return mode==='ela-only'?[ela]:[ela,...box.querySelectorAll(q)];
      for(const [name,node] of items){
        if(q==='#tool-param-'+name.replaceAll('.','-')||q==='[data-parameter="'+name+'"]')
          return mode==='duplicate'?[node,node]:[node];
      }
      return [];
    },
    getElementById:k=>k==='provenance'?{textContent:JSON.stringify({id:'run'+actions.length,
      status:'ok',operation:tool,provenance:{originalSha256:digest,params}})}:null
  };
  function record(id){
    const controller={input:()=>({file,imageId:privateText,hash:digest,source:{width:1000,height:1000}}),
      snapshot:()=>({hasReport:true,status:'Terminé'})};
    docs.set(id,{id,controller,element:visible(),panel:{shadowRoot:root},
      tab:{querySelector:q=>q==='.tab-close'?close:{getAttribute:()=>String(id===state.active)}}});
  }
  const ws={state,openImage:async()=>{record('original');record(tool);state.active=tool;}};
  const doubles={hashFile:async()=>digest,makeInputs:async()=>({files:[file],hashes:[digest]})};
  const fake={self:globalThis,top:globalThis,location:{href:url},labWorkspace:ws,
    document:{getElementById:k=>k==='experimental-tools'?{checked:true,disabled:false}:null},
    getComputedStyle:()=>({visibility:'visible'})};
  const prior=new Map(Object.keys(fake).map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
  const wrap=node=>{
    if(!node)return null;
    if(node===close)return {click:async()=>{
      docs.get(tool).closed=true;docs.delete(tool);state.active='original';
    }};
    if(node===ela)assert.fail('never select ELA, even when it is first and visible');
    if(node===open)return {click:async()=>{
      details.open=true;
      if(mode==='portal')box.parentNode=root;
      if(mode==='detached')box.parentNode={};
    }};
    const {field,widget,after}=node.s;
    function change(){
      actions.push(field);
      if(mode==='stale')return;
      node.value=JSON.stringify(after);node.checked=after;node.selectedIndex=1;set(field,after);
      for(const kind of widget==='equalization'?['click']:['input','change'])node.dispatchEvent(new Event(kind));
      if(mode==='post-swap')box.parentNode=root;
    }
    return {click:async()=>change(),selectOption:async option=>{
      assert.equal(option.value,JSON.stringify(after));change();
    },fill:async value=>{assert.equal(value,String(after));node.value=value;},
    press:async key=>{assert.equal(key,'Tab');change();}};
  };
  const page={url:()=>url,evaluate:async()=>{},evaluateHandle:async(fn,args)=>{
    const session=await fn(args,doubles);
    return {evaluate:(fn,a)=>fn(session,a),evaluateHandle:(fn,arg)=>{
      const el=fn(session,arg);return {asElement:()=>wrap(el),dispose:()=>{}};
    },dispose:()=>{}};
  }};
  try{
    Object.assign(globalThis,fake);
    const doc=await measure(page,'parameter-'+tool+'--'+cfg.field,async(k,v)=>{
      assert.ok(Buffer.byteLength(JSON.stringify(v))<4096);
      if(k==='change-request'&&mode==='late')main.disabled=true;
      if(k==='change-request'&&mode==='reverted'){
        const first=stages[0];
        items.get(first.field).value=JSON.stringify(first.before);
      }
    });
    assert.doesNotMatch(JSON.stringify(doc),/not-for-the-journal|sherloqSession|39100|base64/);
    assert.ok(doc.facts.length<178);
    return {doc,actions};
  }finally{
    for(const [key,descriptor] of prior)
      if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];
  }
}

const recipes=()=>JSON.parse(readFileSync(new URL('../fields/cases.json',import.meta.url))).cases;
test('explicit field recipes isolate prerequisites, decimal inputs, nested settings and menu clicks',async()=>{
  const selected=recipes();
  assert.ok(selected.some(c=>c.setup?.length)&&selected.some(c=>c.widget==='equalization'));
  assert.ok(selected.some(c=>c.field.includes('.'))&&selected.some(c=>c.before===null));
  for(const cfg of selected){
    const {doc,actions}=await exerciseField(cfg);
    const name=cfg.tool+'--'+cfg.field;
    assert.equal(doc.status,'finished',name);
    assert.deepEqual(actions,[...(cfg.setup??[]),cfg].map(s=>s.field),name);
    assert.equal(read(doc,'before').control.value,cfg.before,name);
    assert.deepEqual(read(doc,'before').events,{input:0,change:0,invalid:0,click:0},name);
    assert.equal(read(doc,'after').control.value,cfg.after,name);
    assert.equal(read(doc,'after').report.parameter,cfg.after,name);
    assert.equal(read(doc,'after').events[cfg.widget==='equalization'?'click':'change'],1,name);
    if(cfg.setup)assert.equal(read(doc,'setup-1-advance').advanced,true);
    assert.ok(read(doc,'closed').closed,name);
  }
});

test('no change for invalid decimals, stale prerequisites, wrong null or ambiguous menu state',async()=>{
  const selected=recipes();
  const number=selected.find(c=>c.widget==='number'&&c.before===null&&!c.setup);
  for(const mode of ['duplicate','invalid','readonly','required','hidden','late']){
    const {doc,actions}=await exerciseField(number,mode);
    assert.deepEqual(actions,[],mode);assert.equal(doc.reason,'control-unavailable',mode);
    assert.equal(read(doc,'closed').closed,true);
  }
  const eq=selected.find(c=>c.widget==='equalization'&&!c.setup);
  const {doc,actions}=await exerciseField(eq,'tie');
  assert.deepEqual(actions,[]);assert.equal(read(doc,'before').control.checked,2);
  const stale=selected.find(c=>c.setup?.length);
  const result=await exerciseField(stale,'stale');
  assert.deepEqual(result.actions,[stale.setup[0].field]);
  assert.equal(result.doc.reason,'setup-unavailable');
  assert.equal(read(result.doc,'before'),undefined);
  assert.equal(read(result.doc,'setup-1-advance').advanced,false);
  const reset=await exerciseField(stale,'reverted');
  assert.deepEqual(reset.actions,[stale.setup[0].field]);
  assert.equal(read(reset.doc,'before').prerequisites,true);
  assert.equal(read(reset.doc,'unavailable').prerequisites,false);
});

test('tool and ELA menus stay distinct before and after the native or portaled button click',async()=>{
  const eq=recipes().find(c=>c.widget==='equalization'&&c.tool==='colors.pca');
  for(const mode of ['ordinary','visible-ela','portal']){
    const {doc,actions}=await exerciseField(eq,mode);
    assert.deepEqual(actions,['equalization']);
    assert.equal(doc.status,'finished');
    assert.equal(read(doc,'reveal-equalization').sent,true);
    for(const phase of ['before','after']){
      const {control}=read(doc,phase);
      assert.equal(control.globalMatches,2);
      assert.equal(control.elaMatches,1);
      assert.equal(control.matches,1);
      assert.equal(control.menus,1);
      assert.equal(control.linked,true);
      assert.equal(control.moved,mode==='portal');
      assert.equal(control.value,phase==='before'?'none':'histogram');
    }
    assert.equal(read(doc,'after').sameControl,true);
    assert.equal(read(doc,'after').events.click,1);
    assert.equal(read(doc,'closed').closed,true);
  }
});

test('ambiguous or hidden owners, replaced boxes and unrelated portals retain their evidence',async()=>{
  const eq=recipes().find(c=>c.widget==='equalization'&&c.tool==='colors.pca');
  for(const mode of ['duplicate-button','duplicate-menu','hidden-menu','hidden','ela-only','swap','detached','post-swap']){
    const {doc,actions}=await exerciseField(eq,mode);
    const lost=['swap','detached','post-swap'].includes(mode);
    assert.equal(doc.status,'excluded',mode);
    assert.equal(doc.reason,lost?'equalization-link':'control-unavailable',mode);
    assert.deepEqual(actions,mode==='post-swap'?['equalization']:[],mode);
    const info=read(doc,mode==='post-swap'?'after':'unavailable');
    const c=info.control;
    assert.equal(c.elaMatches,1);
    if(mode==='duplicate-button')assert.equal(c.matches,2);
    if(mode==='duplicate-menu')assert.equal(c.menus,2);
    if(mode==='hidden-menu')assert.equal(c.menuVisible,false);
    if(mode==='hidden')assert.equal(c.visible,false);
    if(mode==='ela-only')assert.equal(c.hosts,0);
    if(lost){assert.equal(c.linked,false);assert.equal(c.linkLost,true);}
    assert.equal(info.events.click,Number(mode==='post-swap'));
    assert.equal(read(doc,'closed').closed,true);
  }
});
