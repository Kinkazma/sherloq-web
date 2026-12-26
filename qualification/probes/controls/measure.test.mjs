// Text-only doubles of the workspace and Playwright handles. The two packaged
// buffers are hashed at attachment time. No File, image decoder or browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {measure} from '../parameters/measure.mjs';
import {digests} from './prnu.mjs';

const {cases}=JSON.parse(readFileSync(new URL('./cases.json',import.meta.url)));
const url='http://127.0.0.1:39100/lab/';
const pair=['m2.dinolizer','m2.dinolizer-mini'];
const views=['overlay','paper','mask','probability','intensity'];
const dinoLabel=(view,language)=>'private-'+language+'-'+view;
const visible=props=>Object.assign(new EventTarget(),{disabled:false,getClientRects:()=>[{}],closest:()=>null},props);
const signal=(node,key)=>node.dispatchEvent(new Event(key));

async function exercise(tool,variant=''){
  const {field,widget,before,after}=cases.find(r=>r.tool===tool);
  const layer=widget==='layer',files=widget==='files';
  const docs=new Map(),state={documents:docs,language:'fr',layout:'tabs'},file={type:'image/jpeg'};
  const calls=[],markers=[],listeners=new Map();
  let published=layer&&!['manual','run-disabled','error','no-result'].includes(variant);
  let digest,disposed=0,invalid=false;
  const menu={open:false};
  const settings={click(){calls.push('settings');menu.open=!menu.open;}};
  const experimental={checked:variant==='enabled',disabled:variant==='locked',click(){
    calls.push('enable');if(variant!=='ignored')this.checked=true;
  }};
  const document={getElementById:id=>({'experimental-tools':experimental,'settings-menu':menu})[id],
    querySelector:q=>q==='#settings-menu > summary'?settings:null};
  const close={click(){calls.push('close');docs.get(tool).closed=true;docs.delete(tool);state.active='original';}};
  const run=visible({disabled:variant==='run-disabled',click(){calls.push('calculate');published=true;}});
  const label={textContent:variant==='stale-label'?'2 fichiers':''};
  const remove=visible({click(){calls.push('remove');control.files=[];label.textContent='';changed();}});
  const dino=pair.includes(tool);
  const values=dino?views.map((_,i)=>String(i)):layer?['7','3','0']:[before,after,'private'];
  const control=visible(files?{
    tagName:'INPUT',type:'file',multiple:true,dataset:{attachment:'training'},files:[],
    closest:q=>q==='label'?{querySelectorAll:()=>variant==='ambiguous-remove'?[remove,remove]:[remove]}:null,
    setInputFiles(entries){
      calls.push('attach');
      control.files=entries.map(({buffer,mimeType})=>({size:buffer.length,type:mimeType,
        hash:createHash('sha256').update(buffer).digest('hex')}));
      if(variant==='swapped')control.files.reverse();
      label.textContent='2 fichiers';changed();
    }
  }:{
    tagName:'SELECT',id:field,value:dino?'0':layer?'3':before,
    options:values.map(value=>({value,...(dino&&{textContent:dinoLabel(views[value],'fr')})})),
    selectOption({value}){
      calls.push('select:'+value);
      if(variant==='rejected'){signal(control,'invalid');throw Error('private');}
      control.value=value;
      if(variant==='reordered')control.options.reverse();
      if(variant==='lost-after')control.options.pop();
      changed();
    }
  });
  if(variant==='duplicate')control.options.push({...control.options[1]});
  if(variant==='single')control.options=[{value:'3'}];
  if(variant==='hidden')control.options[1].hidden=true;
  if(variant==='permuted')control.options.reverse();
  if(variant==='four')control.options.pop();
  if(variant==='foreign')control.options[4].textContent='private-unknown';
  if(variant==='swapped-labels')control.options[0].textContent=control.options[1].textContent;
  if(variant==='out-of-range')control.options[4].value='5';
  if(variant==='multiple')control.multiple=true;
  for(const [operation,add] of [['addEventListener',true],['removeEventListener',false]]){
    const original=control[operation].bind(control);
    control[operation]=(key,fn,capture)=>{
      if(!capture||(add?listeners.has(key):listeners.get(key)!==fn))invalid=true;
      if(add)listeners.set(key,fn);else listeners.delete(key);
      original(key,fn,capture);
    };
  }
  function changed(){signal(control,'input');signal(control,'change');}
  const root={
    getElementById(id){
      if(id===field&&variant!=='missing')return control;
      if(id==='task-run')return run;
      if(id==='provenance'&&published)return {textContent:JSON.stringify({id:'private',operation:tool,
        status:'ok',provenance:dino?{sourceSha256:digest}:{originalSha256:digest}})};
      return null;
    },
    querySelectorAll(q){
      if(q.includes('data-selection'))return [label];
      if(q.includes('database'))return [{files:variant==='database'?[{}]:[]}];
      return q.includes('training')?(variant==='ambiguous-training'?[control,control]:[control]):[];
    }
  };
  const ws={state,openImage(){
    calls.push('open');
    for(const id of ['original',tool])docs.set(id,{id,element:visible(),error:variant==='error',
      tab:{querySelector:q=>q==='.tab-close'?close:{getAttribute:()=>String(state.active===id)}},
      panel:{shadowRoot:root},controller:{
        input:()=>({file,imageId:'private',hash:digest,source:{width:1000,height:1000}}),
        snapshot:()=>({hasResult:published,hasReport:published,
          status:variant==='no-result'?'':published?'Terminé':'Cliquez sur Calculer'})
      }});
    state.active=tool;
  }};
  const globals={self:globalThis,top:globalThis,location:{href:url},document,labWorkspace:ws,
    getComputedStyle:()=>({visibility:'visible'})};
  const saved=Object.getOwnPropertyDescriptors(globalThis);
  const page={url:()=>url,async evaluateHandle(fn,args){
    digest=args.digest;
    const handle=await fn(args,{dinoLabel,makeInputs:async()=>({files:[file],hashes:[digest]}),
      hashFile:async f=>f===file?digest:f.hash});
    return {evaluate:(fn,a)=>fn(handle,a),dispose:()=>disposed++,evaluateHandle(fn,key){
      const el=fn(handle,key);
      if(el&&['calculate','change'].includes(key)&&fn(handle,key)!==null)invalid=true;
      if(el&&key==='change'&&variant==='lost-layer')control.value='0';
      if(el&&key==='change'&&variant==='late-hide')control.hidden=true;
      if(el&&key==='change'&&variant==='late-label')control.options[4].textContent='private-unknown';
      if(el&&key==='change'&&variant==='late-disabled')control.options[0].disabled=true;
      if(el&&key==='change'&&variant==='late-duplicate')control.options.push({...control.options[0]});
      if(el&&key==='change'&&variant==='late-result')published=false;
      if(el&&key==='change'&&variant==='late-attachment')control.files=[{}];
      if(el&&key==='change'&&variant==='late-tab')state.active='original';
      return {asElement:()=>el,dispose(){}};
    }};
  }};
  try{
    Object.assign(globalThis,globals);
    const doc=await measure(page,'parameter-'+tool,(step,values)=>{
      markers.push({step,values});
      if(step==='change-request'&&variant==='lost-control')state.active='original';
    });
    assert.equal(disposed,1);assert.equal(invalid,false);assert.equal(listeners.size,0);
    assert.deepEqual(doc.facts,markers);
    assert.ok(markers.every(m=>Buffer.byteLength(JSON.stringify(m.values))<=4096));
    assert.doesNotMatch(JSON.stringify(doc),/private|fixture-\d|39100|base64|buffer|\.png/);
    return {doc,calls,at:key=>doc.facts.find(m=>m.step===key)?.values};
  }finally{
    for(const k of Object.keys(globals))if(saved[k])Object.defineProperty(globalThis,k,saved[k]);else delete globalThis[k];
  }
}

test('all raw choices use literal option values, even on a manual-only panel',async()=>{
  for(const cfg of cases.filter(r=>r.widget==='choice')){
    const {calls,at,doc}=await exercise(cfg.tool);
    assert.equal(doc.status,'finished',cfg.tool);
    assert.deepEqual(calls,[...(cfg.experimental?['settings','enable','settings']:[]),
      'open','select:'+cfg.after,'close']);
    assert.equal(at('before').control.value,cfg.before);
    assert.equal(at('after').control.value,cfg.after);
    assert.equal(at('after').report.read,'absent');
    assert.deepEqual(at('after').events,{input:1,change:1,invalid:0});
  }
  for(const variant of ['hidden','duplicate']){
    const {calls,doc}=await exercise('composite',variant);
    assert.deepEqual(calls,['open','close']);assert.equal(doc.reason,'control-unavailable');
  }
});

test('experimental panels open only after an observed activation, without switching it off',async()=>{
  for(const variant of ['locked','ignored']){
    const {calls,doc}=await exercise('ai.generation.dda',variant);
    assert.equal(doc.reason,'experimental-unavailable');
    assert.equal(calls.includes('open'),false);
  }
  const {calls,at}=await exercise('ai.generation.dda','enabled');
  assert.deepEqual(calls,['open','select:cpu','close']);
  assert.deepEqual(at('before').control.modes,['auto','cpu']);
  assert.equal(at('after').backendChoice,'cpu');
});

test('a change of active tab prevents selection, a rejected gesture preserves the last marker',async()=>{
  const lost=await exercise('composite','lost-control');
  assert.deepEqual(lost.calls,['open']);
  assert.equal(lost.at('unavailable').bound,false);
  assert.equal(lost.at('closed').sent,false);
  const refused=await exercise('composite','rejected');
  assert.equal(refused.doc.status,'failed');
  assert.equal(refused.doc.reason,'change');
  assert.equal(refused.doc.step,'change-request');
  assert.equal(refused.at('after'),undefined);
  assert.deepEqual(refused.calls,['open','select:noise']);
});

test('a late change of owner, layer, result or file selection invalidates the handle',async()=>{
  for(const name of ['late-hide','late-disabled','late-duplicate','late-result','late-tab']){
    const {calls,doc}=await exercise('m2.catnet',name);
    assert.equal(doc.reason,'control-unavailable');
    assert.ok(!calls.some(k=>k.startsWith('select:')));
  }
  for(const name of ['late-attachment','late-hide','late-tab']){
    const {calls,doc}=await exercise('noise.prnu',name);
    assert.equal(doc.reason,'control-unavailable');
    assert.ok(!calls.includes('attach'));
  }
});

test('published layer changes by its actual option number and does not trigger another calculation',async()=>{
  for(const cfg of cases.filter(r=>r.widget==='layer')){
    const {calls,at,doc}=await exercise(cfg.tool,'reordered');
    assert.equal(doc.status,'finished');
    assert.equal(calls.includes('calculate'),false);
    const dino=pair.includes(cfg.tool);
    assert.equal(at('before').control.index,dino?0:3);
    assert.equal(at('after').control.index,dino?1:7);
    assert.equal(at('after').control.value,'alternative');
    assert.equal(at('after').report.changed,false);
    assert.equal(at('after').events.change,1);
  }
  const {calls}=await exercise('m2.catnet','permuted');
  assert.deepEqual(calls,['open','select:0','close']);
});

test('DinoLizer requires five live layers and changes one without a second run',async()=>{
  for(const tool of pair){
    const {calls,at,doc}=await exercise(tool,'manual');
    assert.equal(doc.status,'finished');
    assert.deepEqual(calls,['open','calculate','select:1','close']);
    assert.equal(at('before').control.available,5);
    assert.equal(at('after').control.value,'alternative');
    assert.equal(at('after').report.source,true);
    assert.equal(at('after').report.changed,false);
    for(const variant of ['four','foreign','swapped-labels','out-of-range','duplicate','multiple',
      'hidden','late-label','late-disabled','late-result','error','no-result']){
      const trial=await exercise(tool,variant);
      assert.equal(trial.doc.reason,'control-unavailable',variant);
      assert.deepEqual(trial.calls,['open','close'],variant);
    }
    const lost=await exercise(tool,'lost-after');
    assert.equal(lost.at('after').control.correct,false);
    assert.equal(lost.at('after').control.value,null);
  }
});

test('only an eligible manual layer can request one calculation before the change',async()=>{
  const {calls,at}=await exercise('m2.rita','manual');
  assert.deepEqual(calls,['open','calculate','select:7','close']);
  assert.equal(at('initial').hasResult,false);
  assert.equal(at('calculate').sent,true);
  assert.equal(at('before').report.read,'json');
  for(const variant of ['run-disabled','no-result','error','single','duplicate','missing','lost-layer']){
    const trial=await exercise('m2.rita',variant);
    assert.equal(trial.doc.reason,'control-unavailable',variant);
    assert.deepEqual(trial.calls,['open','close']);
  }
});

test('two pinned PRNU attachments are checked in order and removed, without invoking Calculate',async()=>{
  for(const variant of ['ordinary','swapped']){
    const {doc,calls,at}=await exercise('noise.prnu',variant);
    assert.deepEqual(calls,['open','attach','remove','close']);
    assert.deepEqual(doc.attachments,digests);
    assert.deepEqual(at('attachments').matching,[variant!=='swapped',variant!=='swapped']);
    assert.equal(at('attachments').sameSource,false);
    assert.deepEqual(['before','after','removed'].map(k=>at(k).control.announced),[0,2,0]);
    assert.deepEqual(['before','after','removed'].map(k=>at(k).control.value),[0,2,0]);
    assert.deepEqual(at('after').events,{input:1,change:1,invalid:0});
    assert.deepEqual(at('removed').events,{input:2,change:2,invalid:0});
    assert.equal(at('remove').sent,true);
    assert.equal(at('closed').closed,true);
  }
});

test('PRNU selection and removal each require a unique available control',async()=>{
  for(const variant of ['database','ambiguous-training','stale-label']){
    const {doc,calls}=await exercise('noise.prnu',variant);
    assert.deepEqual(calls,['open','close']);
    assert.equal(doc.reason,'control-unavailable');
  }
  const {calls,at}=await exercise('noise.prnu','ambiguous-remove');
  assert.deepEqual(calls,['open','attach','close']);
  assert.equal(at('remove').sent,false);
  assert.equal(at('removed'),undefined);
});
