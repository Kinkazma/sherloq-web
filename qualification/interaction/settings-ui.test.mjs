import test from 'node:test';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
import {webcrypto} from 'node:crypto';
import {settingsUi,verifySettingsUi} from './settings-ui.mjs';

// The page runs the observer itself. Only the module loader, the product and
// Playwright are doubled. No real browser, file, URL, clipboard or user storage.
const prefs='sherloq.workspace.preferences';
async function trial(fault='',recordOnly=false){
  const origin='http://127.0.0.1:1234',url=fault==='remote'?'https://example.invalid/lab/':origin+'/lab/'+
    (fault==='session'?'?sherloqSession=00000000-0000-4000-8000-000000000001':'');
  const log=[],notes=[],objectStore=new Map(),storage=new Map(),hooks=[];
  if(fault==='existing')storage.set(prefs,'private data');
  let serial=0,picker,ui,state,ids,shelf,context,reloaded=false,handled=0,guards=0;
  const dom=(fn,...args)=>runInNewContext('('+fn.toString()+')',context)(...args);
  const pretty=v=>new Blob([JSON.stringify(v,null,2)],{type:'application/json'});
  const filename=backup=>'SHERLOQ-'+(backup?'sauvegarde-':'')+'reglages-2026-12-15T00-00-00-000Z.json';
  const update=()=>{
    state.layout=ids['workspace-desk'].dataset.layout=ui.layout;
    ids['all-sliders'].checked=ui.allSliders;ids['highlight-tools'].checked=ui.highlight;
    storage.set(prefs,JSON.stringify(ui));
  };
  class LocalRequest {
    open(method,key){assert.equal(method,'GET');assert.ok(objectStore.has(key));this.key=key;}
    async send(){
      this.response=await objectStore.get(this.key).arrayBuffer();
      this.status=200;this.onload();
    }
  }
  function mount(){
    state={documents:new Map(),language:'fr'};
    if(fault==='busy')state.documents.set('private',1);
    ui={theme:'dark',layout:'tabs',highlight:false,allSliders:true};
    if(reloaded&&fault!=='lost')Object.assign(ui,JSON.parse(storage.get(prefs)));
    state.layout=ui.layout;
    const app={classList:{contains:()=>ui.highlight}};
    ids={'workspace-app':app,'workspace-desk':{dataset:{layout:ui.layout}},
      'settings-menu':{open:false},'settings-file':{type:'file',accept:'application/json,.json',files:[]},
      'highlight-tools':{checked:ui.highlight},'all-sliders':{checked:ui.allSliders},
      'workspace-status':{textContent:''}};
    const records=new Map(),manager={pendingCleanupCount:0,retainedMemoryBytes:0,
      get retainedFiles(){return records.size;},snapshot:()=>Array.from(records.values())};
    const original=async(blob,name,options)=>{
      assert.equal(options.autoDispatch,false);
      const id=++serial,key='blob:'+origin+'/00000000-0000-4000-8000-'+String(id).padStart(12,'0');
      if(fault==='bytes'&&id===1)blob=new Blob([(await blob.text()).replace('light','other')]);
      objectStore.set(key,blob);
      const record={id,size:blob.size,url:fault==='unsafe'?'https://example.invalid/payload':key,
        mime:'application/json',storage:fault==='opfs'?'opfs':'memory',attempts:0,state:'ready',filename:name};
      records.set(id,record);
      return {id,release:async()=>{
        log.push('release');
        if(fault==='release'&&id===2)throw Error('private data');
        records.delete(id);objectStore.delete(key);
      }};
    };
    shelf={manager,element:{get hidden(){return !records.size;},
      querySelectorAll:()=>[...records.keys()]},download:original};
    hooks.push(()=>shelf.download===original);
    const document={documentElement:{dataset:ui},getElementById:id=>ids[id],
      addEventListener:()=>guards++,removeEventListener:()=>guards--};
    context={self:document,top:document,document,location:{href:url,origin},crypto:webcrypto,
      labWorkspace:{state},Blob,TextDecoder,TextEncoder,XMLHttpRequest:LocalRequest,
      localStorage:{getItem:k=>storage.get(k)??null}};
  }
  mount();
  const handle=value=>{
    handled++;
    return {value,evaluate:async(fn,arg)=>dom(fn,value,arg),dispose:async()=>handled--};
  };
  const chooser={isMultiple:()=>false,element:()=>({evaluate:async fn=>
    dom(fn,fault==='wrong-picker'?{type:'file',accept:'',files:[]}:ids['settings-file'])}),
    async setFiles(payload){
      log.push('input');
      assert.equal(payload.mimeType,'application/json');
      const file=new Blob([payload.buffer]);
      ids['settings-file'].files=[file];
      const source=JSON.parse(await file.text());
      const status=ids['workspace-status'];
      if(source.schema!=='sherloq.workspace/1'){
        if(fault==='accepted'){ui.theme='light';update();}
        status.textContent='Expected sherloq.workspace/1';return;
      }
      const backup={schema:'sherloq.preference-backup/1',entries:{[prefs]:{raw:storage.get(prefs)}},
        importedSource:source,importedReport:[],origin:'private data'};
      if(fault==='rescue')backup.entries[prefs].raw='{}';
      if(fault==='issues')backup.importedReport.push({key:'unknown'});
      await shelf.download(pretty(backup),filename(true),{mime:'application/json'});
      Object.assign(ui,source.preferences);
      if(fault==='highlight')ui.highlight=false;
      update();
      status.textContent='Réglages rappelés.';
    }};
  const page={url:()=>reloaded&&fault==='new-id'?origin+'/lab/?sherloqSession=10000000-0000-4000-8000-000000000001':
    reloaded&&fault==='changed-origin'?'http://127.0.0.1:1235/lab/':url,async evaluateHandle(fn,arg){
    if(fn.name==='getShelf'){assert.equal(arg,reloaded);return handle(shelf);}
    return handle(dom(fn,{shelf:arg.shelf.value,reopen:arg.reopen}));
  },async reload(){
    assert.equal(objectStore.size,0);assert.equal(guards,0);assert.ok(hooks.every(truth=>truth()));
    assert.equal(handled,0);reloaded=true;mount();return {ok:()=>true};
  },async waitForEvent(name){
    assert.equal(name,'filechooser');return new Promise(resolve=>{picker=resolve;});
  },locator(selector){
    assert.ok(selector.startsWith('css:light=#'));
    return {async click(){
      const id=selector.slice('css:light=#'.length);
      log.push(id);
      const menu=ids['settings-menu'];
      if(id==='theme-toggle')ui.theme=ui.theme==='dark'?'light':'dark';
      else if(id.startsWith('layout-'))ui.layout=id.slice(7);
      else if(id==='settings-menu > summary'){menu.open=!menu.open;return;}
      else{
        assert.ok(menu.open);
        if(id==='all-sliders')ui.allSliders=!ui.allSliders;
        else if(id==='highlight-tools')ui.highlight=!ui.highlight;
        else if(id==='export-settings'){
          const preferences={...ui,extra:reloaded&&fault==='extra'?2:1};
          if(fault==='click')throw Error('private data');
          await shelf.download(pretty({schema:'sherloq.workspace/1',preferences,tools:{},adaptiveRuntime:{}}),filename(false));
          menu.open=false;return;
        }else if(id==='import-settings'){
          menu.open=false;ids['settings-file'].files=[];picker(chooser);return;
        }else throw Error('Invalid selector');
      }
      update();
    }};
  }};
  const result=await settingsUi(page,(step,v)=>{
    assert.ok(JSON.stringify(v).length<4096);notes.push(step);
  },{recordOnly});
  const doc=JSON.parse(JSON.stringify(result));
  assert.doesNotMatch(JSON.stringify(doc),/private data|SHERLOQ-|blob:|127\.0\.0\.1|https:|adaptiveRuntime/);
  assert.equal(guards,0);assert.equal(handled,0);
  if(fault!=='release')assert.equal(objectStore.size,0);
  return {doc,log,notes,reloaded};
}

test('independent settings interactions do not share an elapsed-time deadline',async t=>{
  let clock=0;
  t.mock.method(Date,'now',()=>clock+=3600000);
  const {doc}=await trial();
  assert.equal(doc.status,'passed',doc.reason);
});

for(const name of ['','session','opfs'])test('Round trip and rescue '+(name||'memory'),async()=>{
  const {doc,log,notes,reloaded}=await trial(name);
  assert.equal(doc.reason,null);
  assert.equal(verifySettingsUi(doc),true);
  assert.ok(reloaded);
  assert.equal(log.filter(v=>v==='export-settings').length,2);
  assert.equal(log.filter(v=>v==='input').length,2);
  assert.equal(log.filter(v=>v==='release').length,3);
  assert.deepEqual(notes,doc.facts.map(f=>f.step));
});

test('Reject unsafe origins and existing workspace data before any click',async()=>{
  for(const name of ['remote','busy','existing']){
    const {doc,log}=await trial(name);
    assert.equal(doc.status,'excluded');assert.equal(log.length,0);
  }
});
test('A remount may update only the private session identifier at the original origin',async()=>{
  assert.equal(verifySettingsUi((await trial('new-id')).doc),true);
  assert.equal((await trial('changed-origin')).doc.reason,'address');
});
test('No handoff to a wrong file chooser, foreign blob or failing command',async()=>{
  for(const name of ['unsafe','wrong-picker','click']){
    const {doc,log}=await trial(name);
    assert.equal(doc.status,'failed');assert.ok(!log.includes('input'));
    assert.equal(verifySettingsUi(doc),false);
  }
});
test('Receiver detects export, rejection, restore, rescue and persistence failures',async()=>{
  for(const name of ['bytes','accepted','highlight','lost','rescue','issues','extra','release']){
    const {doc}=await trial(name,true);
    assert.equal(verifySettingsUi(doc),false,name);
    if(name!=='release')assert.equal(doc.status,'passed',name);
    else assert.equal(doc.reason,'cleanup');
  }
});
test('Cross-check hash, order, applied controls and resource release on receipt',async()=>{
  const {doc}=await trial('',true);
  for(const [step,key,value] of [['export','attempts',1],['changed','layoutApplied',false],
    ['restore-picker','sha256','3'.repeat(64)],['rejected','fileSha256',null],['backup','importedSha256',null],
    ['reopened','highlightApplied',false],['finish','pending',1]]){
    const copy=structuredClone(doc);
    copy.facts.find(f=>f.step===step).values[key]=value;
    assert.equal(verifySettingsUi(copy),false,step);
  }
  assert.ok(!verifySettingsUi({...doc,facts:doc.facts.reverse()}));
  assert.ok(!verifySettingsUi(null));
});
