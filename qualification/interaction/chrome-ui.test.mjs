import test from 'node:test';
import assert from 'node:assert/strict';
import {chromeUi,verifyChromeUi} from './chrome-ui.mjs';

// Each click mutates a small independent DOM. The observer itself runs unchanged.
// There is no browser, network, settings file or user content.
async function simulate(fault=''){
  const url=fault==='remote'?'https://example.invalid/lab/':'http://127.0.0.1:1234/lab/'+
    (fault==='session'?'?sherloqSession=00000000-0000-4000-8000-000000000001':'');
  const state={language:'fr',layout:'tabs',toolsVisible:true,documents:new Map(),favorites:new Set()};
  if(fault==='document')state.documents.set('private',1);
  const html={lang:'fr',dataset:{theme:'dark'}};
  const saved={};
  let active=null,highlight=false,clicks=0,reads=0;
  const ids={},pressed=on=>({getAttribute:()=>String(on)});
  const visible=on=>({getClientRects:()=>on?[1]:[]});
  const group={open:false,querySelector:()=>({textContent:ids['tool-organization'].value==='families'?
    'Fichier et provenance':'Général'})};
  const hitMarker={};
  const rows=()=>{
    const fr=state.language==='fr',marked=state.favorites.has('file.digest');
    const box=group.open||fault!=='no-box';
    const digest={...visible(box),nextElementSibling:pressed(marked),closest:()=>group,
      getBoundingClientRect:()=>({left:30,top:60,width:box?160:0,height:box?24:0}),
      contains:node=>node===hitMarker,
      checkVisibility:fault==='legacy'?undefined:()=>group.open||fault==='shown',
      textContent:fr?'Empreintes du fichier':fault==='translation'?'private text':'File Digest'};
    return marked?[{...digest,closest:()=>({querySelector:()=>({textContent:'Favoris'})})},digest]:[digest];
  };
  const selects={
    'compute-profile':['computeProfile','maximum','aggressive'],
    'navigation-mode':['navigationMode','auto','mouse','trackpad'],
    'tool-organization':['organization','historical','families']
  };
  for(const [id,[,value,...rest]] of Object.entries(selects)){
    ids[id]={value,options:[value,...rest].map(v=>({label:v,value:v})),
      getAttribute:k=>k==='aria-expanded'?String(active===id):'popup'};
  }
  const popup=()=>active&&({
    ...visible(true),closest:()=>({id:'popup'}),
    querySelectorAll:()=>ids[active].options.map(({value})=>({
      textContent:value,getAttribute:()=>String(ids[active].value===value)
    }))
  });
  const menu=(fr,en)=>({open:false,querySelector:()=>({textContent:state.language==='fr'?fr:en})});
  Object.assign(ids,{
    'file-menu':menu('Fichier','File'),'settings-menu':menu('Réglages','Settings'),
    'language-toggle':{textContent:'EN'},'workspace-desk':{dataset:{layout:'tabs'}},
    'workspace-app':{classList:{contains:c=>c==='tools-hidden'?!state.toolsVisible:highlight}},
    'toggle-tools':pressed(true),toolbox:visible(true),welcome:visible(true),
    'open-file-menu':{disabled:false},'restore-session':{disabled:false},'show-original':{hidden:true},
    'all-sliders':{checked:true},'highlight-tools':{checked:false}
  });
  for(const id of ['save-session','export-image','export-all-tabs','export-report','quick-export-image',
    'fit','zoom-in','zoom-out'])ids[id]={disabled:true};
  const doc={documentElement:html,getElementById:id=>ids[id],querySelectorAll:rows,querySelector:popup,
    elementFromPoint:(x,y)=>x===110&&y===72&&(group.open||fault==='hit')&&fault!=='blocked'?hitMarker:{}};
  const globals={self:doc,top:doc,document:doc,location:{href:url},labWorkspace:{state},
    localStorage:{getItem:k=>k==='sherloq.workspace.preferences'?JSON.stringify(saved):null},
    getComputedStyle:()=>({visibility:'visible',colorScheme:html.dataset.theme})};
  function click(selector,index){
    const id=selector.slice(1);
    clicks++;
    if(selector.includes('[role="option"]')){
      assert.ok(active);const select=ids[active];
      select.value=select.options[index].value;
      if(fault!=='lost-write'||active!=='navigation-mode'||index!==2)saved[selects[active][0]]=select.value;
      active=null;
    }else if(id in selects){
      assert.ok(ids['settings-menu'].open);active=id;
    }else if(selector.endsWith('.tool-star')){
      assert.equal(index,'last');assert.ok(group.open);
      if(state.favorites.size)state.favorites.clear();else state.favorites.add('file.digest');
      saved.favorites=[...state.favorites];
    }else if(selector.startsWith('#tool-tree details'))group.open=!group.open;
    else if(selector.endsWith('> summary')){
      const target=ids[id.split(' ')[0]];target.open=!target.open;
    }else if(id==='language-toggle'){
      saved.language=html.lang=state.language=state.language==='fr'?'en':'fr';
      ids[id].textContent=state.language==='fr'?'EN':'FR';
    }else if(id==='theme-toggle'){
      saved.theme=html.dataset.theme=html.dataset.theme==='dark'?'light':'dark';
    }else if(id.startsWith('layout-')){
      if(fault==='click'&&id==='layout-cascade')throw Error('private text');
      saved.layout=ids['workspace-desk'].dataset.layout=state.layout=id.slice(7);
      for(const mode of ['tabs','tile','cascade'])ids['layout-'+mode]=pressed(state.layout===mode);
    }else if(id==='toggle-tools'){
      saved.toolsVisible=state.toolsVisible=!state.toolsVisible;
      ids[id]=pressed(state.toolsVisible);ids.toolbox=visible(state.toolsVisible);
    }else if(id==='all-sliders')saved.allSliders=ids[id].checked=!ids[id].checked;
    else if(id==='highlight-tools')saved.highlight=highlight=ids[id].checked=!ids[id].checked;
    else throw Error('unexpected command');
  }
  const page={
    url:()=>url,locator(selector){let index;return {
      nth(i){index=i;return this},last(){index='last';return this},
      async click({timeout}){assert.ok(timeout>0&&timeout<=4000);click(selector,index)}
    }},
    async evaluate(fn,read){
      reads++;if(fault==='read'&&reads===10)throw Error('private text');
      return structuredClone(fn(structuredClone(read)));
    }
  };
  const previous=new Map(Object.keys(globals).map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
  try{
    for(const [key,value] of Object.entries(globals))Object.defineProperty(globalThis,key,{configurable:true,value});
    const result=await chromeUi(page);
    assert.doesNotMatch(JSON.stringify(result),/private|127\.0\.|example\.invalid/);
    return {result:JSON.parse(JSON.stringify(result)),clicks,reads};
  }finally{
    for(const [key,d] of previous)if(d)Object.defineProperty(globalThis,key,d);else delete globalThis[key];
  }
}

test('all changes, intermediate picker states, and a return to the initial controls',async()=>{
  const {result,clicks,reads}=await simulate();
  assert.equal(verifyChromeUi(result),true);
  assert.equal(result.facts.length,37);assert.equal(clicks,35);assert.equal(reads,37);
  const facts=Object.fromEntries(result.facts.map(f=>[f.step,f.values]));
  assert.equal(facts['file-open'].imageEnabled,false);assert.equal(facts['favorite-add'].rows,2);
  assert.equal(facts['navigation-auto-open'].selected,'trackpad');
  assert.equal(facts['organization-families'].digestGroup,'families');
  assert.equal(facts.finish.savedDefaults,true);
});

test('a different observation is retained with the following observations',async()=>{
  for(const fault of ['translation','lost-write']){
    const {result}=await simulate(fault);
    assert.equal(result.step,'finish');assert.equal(result.reason,'observations');
    assert.equal(result.facts.length,37);assert.equal(verifyChromeUi(result),false);
    const value=step=>result.facts.find(f=>f.step===step).values;
    if(fault==='translation')assert.equal(value('language-en').digest,null);
    else assert.deepEqual(value('navigation-trackpad'),{closed:true,current:'trackpad',saved:'mouse'});
  }
});

test('a folded details element can retain DOM client rectangles while its contents are hidden',async()=>{
  for(const fault of ['session','legacy','no-box','shown','hit','blocked']){
    const {result}=await simulate(fault);
    const folded=result.facts.find(f=>f.step==='digest-close').values;
    assert.deepEqual(folded,{open:false,digestVisible:fault!=='no-box',
      digestNative:fault==='legacy'?null:fault==='shown',digestHit:fault==='hit'});
    assert.equal(verifyChromeUi(result),['session','legacy','no-box'].includes(fault),fault);
    assert.doesNotMatch(JSON.stringify(result),/sherloqSession|00000000-/);
  }
});

test('the attempted step and previously observed facts survive an interruption',async()=>{
  for(const [fault,reason,step,last] of [
    ['click','click','layout-cascade','layout-tile'],['read','observe','layout-tabs','layout-cascade']
  ]){
    const {result}=await simulate(fault);
    assert.equal(result.status,'failed');assert.equal(result.reason,reason);assert.equal(result.step,step);
    assert.equal(result.facts.at(-1).step,last);assert.equal(verifyChromeUi(result),false);
  }
});

test('no clicks outside an empty local workspace',async()=>{
  for(const fault of ['remote','document']){
    const {result,clicks,reads}=await simulate(fault);
    assert.equal(clicks,0);assert.equal(reads,fault==='remote'?0:1);
    assert.equal(result.status,'excluded');assert.equal(verifyChromeUi(result),false);
  }
});

test('offline replay refuses incomplete, contradictory and unbounded receipts',async()=>{
  const {result}=await simulate();
  for(const change of [
    d=>d.step='start',d=>d.facts.reverse(),d=>d.facts.splice(14,1),d=>d.facts[3]=d.facts[2],
    d=>d.facts[1].values.reportEnabled=true,d=>d.facts.at(-1).values.extra=1,
    d=>d.facts.find(f=>f.step==='profile-aggressive-open').values.selected='aggressive',
    d=>delete d.facts.find(f=>f.step==='digest-close').values.digestHit,
    d=>d.facts.find(f=>f.step==='digest-close').values.digestVisible='true',
    d=>d.scenario='other',d=>d.status='excluded',d=>d.facts[0]=null,d=>d.path='private'
  ]){
    const copy=structuredClone(result);change(copy);assert.equal(verifyChromeUi(copy),false,change.toString());
  }
  assert.equal(verifyChromeUi(null),false);
});
