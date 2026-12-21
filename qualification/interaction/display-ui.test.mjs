import test from 'node:test';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
import {displayUi,verifyDisplayUi} from './display-ui.mjs';

// In-memory DOM double. No window manager, browser, file, screenshot or network.
async function trial(fault='',recordOnly=true){
  const url=fault==='remote'?'https://example.invalid/lab/':'http://127.0.0.1:1234/lab/'+
    (fault==='cookie'?'?sherloqSession=00000000-0000-4000-8000-000000000001':'');
  const state={documents:new Map(),language:'fr',toolsVisible:true};
  if(fault==='document')state.documents.set('private',1);
  const nodes={},notes=[],clicks=[],widths=[],listeners=new Map();
  let width=1440,height=900,exits=0,saved=null,disposed=false;
  const drawer=()=>width<=760;
  const panel=()=>state.toolsVisible?(drawer()?230:width<=950?205:235):0;
  const box=(left,top,w,h)=>({left,top,width:w,height:h,right:left+w,bottom:top+h});
  const node=(key,rect)=>nodes[key]={getBoundingClientRect:rect,
    getClientRects:()=>rect().width?[rect()]:[],getAttribute:()=>null,closest:()=>null,contains:x=>x===nodes[key]};
  const toolbar=node('toolbar',()=>box(0,0,width,width<820?108:72));
  toolbar.clientWidth=toolbar.scrollWidth=300;
  const tools=node('toolbox',()=>box(0,120,panel(),height-120)),root={};
  node('workspace-desk',()=>{const left=drawer()?0:panel();return box(left,120,width-left,height-140);});
  node('welcome-open',()=>box(Math.round(width/2)-20,240,40,22));
  node('workspace-app',()=>box(0,0,width,height));
  nodes['workspace-app'].querySelector=()=>toolbar;
  nodes['workspace-app'].classList={contains:()=>!state.toolsVisible};
  nodes['workspace-status']={textContent:''};
  node('toggle-tools',()=>box(125,4,35,28)).getAttribute=k=>k==='aria-pressed'?String(state.toolsVisible):null;
  node('open-image',()=>box(80,4,35,28));
  const button=node('fullscreen',()=>box(300,4,width>430?29:0,29));
  button.tagName='BUTTON';
  for(const [id,action,x] of [['file-menu','open-file-menu',4],['settings-menu','export-settings',180]]){
    const summary=node(id+'-summary',()=>box(x,4,70,25)),popup=node(id+'-popup',()=>box(6,40,230,110));
    node(action,()=>box(12,48,180,28));
    nodes[id]={open:false,querySelector:k=>k==='summary'?summary:popup};
  }
  const fire=(type,target=root)=>listeners.get(type)?.({type,target,isTrusted:fault!=='synthetic'});
  const document={documentElement:root,fullscreenEnabled:fault!=='denied',fullscreenElement:null,
    addEventListener:(type,fn)=>listeners.set(type,fn),
    removeEventListener(type,fn){assert.equal(listeners.get(type),fn);listeners.delete(type);},
    getElementById:id=>nodes[id],
    elementFromPoint(x,y){
      for(const [key,el] of Object.entries(nodes)){
        if(!el.getBoundingClientRect||['toolbar','workspace-desk','workspace-app','toolbox'].includes(key))continue;
        if(key==='open-file-menu'&&!nodes['file-menu'].open||key==='export-settings'&&!nodes['settings-menu'].open)continue;
        const r=el.getBoundingClientRect();
        if(r.width>0&&x===r.left+r.width/2&&y===r.top+r.height/2){
          if(key==='welcome-open'&&((drawer()&&x<panel())||fault==='covered'&&width===390))return tools;
          if(key==='export-settings'&&width===820&&fault==='popup')return null;
          return el;
        }
      }
      return null;
    },
    async exitFullscreen(){exits++;document.fullscreenElement=null;fire('fullscreenchange');}
  };
  if(fault==='already')document.fullscreenElement=root;
  root.requestFullscreen=()=>{
    if(fault==='denied'){
      nodes['workspace-status'].textContent='private browser detail';
      fire('fullscreenerror');return;
    }
    if(fault==='message'){nodes['workspace-status'].textContent='private browser detail';return;}
    document.fullscreenElement=root;fire('fullscreenchange');
  };
  const context={document,self:document,top:document,location:{href:url},labWorkspace:{state},
    get innerWidth(){return width;},get innerHeight(){return height;},
    localStorage:{getItem:k=>fault==='existing'?'{}':saved===null||k!=='sherloq.workspace.preferences'?null:
      JSON.stringify({toolsVisible:saved})},requestAnimationFrame:fn=>fn(),
    getComputedStyle:n=>({visibility:'visible',display:n.getClientRects().length?'block':'none',
      position:n===tools&&drawer()?'absolute':'static'})};
  const page={url:()=>url,viewportSize:()=>({width,height}),
    async setViewportSize(size){
      widths.push(size.width);width=size.width;height=size.height;
      if(width===761&&fault==='resize')throw Error('private');
    },
    async evaluateHandle(fn){
      const handle=runInNewContext('('+fn.toString()+')',context)();
      return {evaluate:async f=>f(handle),dispose:async()=>{disposed=true;}};
    },locator(s){
      assert.match(s,/^css:light=#(fullscreen|toggle-tools|(file|settings)-menu > summary)$/);
      return {async click(){
        const id=s.slice('css:light=#'.length).split(' ')[0];clicks.push(id);
        if(id==='fullscreen'){
          fire('click',button);
          if(document.fullscreenElement){
            if(fault==='exit-denied'){fire('fullscreenerror');return;}
            await document.exitFullscreen();
          }else root.requestFullscreen();
        }else if(id==='toggle-tools'){
          state.toolsVisible=!state.toolsVisible;
          if(fault!=='lost')saved=state.toolsVisible;
        }else nodes[id].open=!nodes[id].open;
      }};
    }};
  const report=await displayUi(page,(step,values)=>{
    assert.ok(JSON.stringify(values).length<4096);
    notes.push(step);
    if(fault==='progress'&&step==='enter')throw Error('private');
  },{recordOnly});
  const doc=JSON.parse(JSON.stringify(report));
  assert.equal(listeners.size,0);
  assert.equal(disposed,fault!=='remote');
  assert.equal(document.fullscreenElement,fault==='already'?root:null);
  assert.deepEqual(page.viewportSize(),{width:1440,height:900});
  assert.doesNotMatch(JSON.stringify(doc),/private|127\.0\.0\.1|https:|sherloqSession/);
  return {doc,exits,clicks,widths,notes};
}

for(const name of ['','cookie'])test('Trusted fullscreen and reversible width changes '+name,async()=>{
  const {doc,clicks,exits,widths,notes}=await trial(name,false);
  assert.equal(doc.reason,null);assert.equal(verifyDisplayUi(doc),true);
  assert.deepEqual(clicks.slice(0,2),['fullscreen','fullscreen']);assert.equal(exits,1);
  assert.deepEqual(widths,[1440,951,950,820,761,760,431,430,390,430,431,760,761,820,950,951,1440]);
  assert.deepEqual(notes,doc.facts.map(f=>f.step));assert.ok(notes.length<=180);
  const get=key=>doc.facts.find(f=>f.step===key).values;
  assert.equal(get('down-390').welcome,'covered');assert.equal(get('phone-fold').welcome,'hit');
  assert.equal(get('up-431').full,'hit');assert.equal(get('up-430').full,'hidden');
});
test('an idle interface does not inherit a wall clock limit across distinct actions',async t=>{
  let clock=0;
  t.mock.method(Date,'now',()=>clock+=3600000);
  const {doc}=await trial();
  assert.equal(doc.status,'passed',doc.reason);
});

test('A refusal or message leaves viewport observations and never triggers a second request',async()=>{
  for(const fault of ['denied','message']){
    const {doc,exits,clicks,widths}=await trial(fault);
    assert.equal(doc.status,'passed');assert.equal(verifyDisplayUi(doc),false);
    assert.equal(doc.facts[1].values.notice,true);assert.equal(doc.facts[1].values.owner,'none');
    assert.equal(doc.facts[1].values.errors,fault==='denied'?1:0);
    assert.equal(exits,0);assert.equal(clicks.filter(s=>s==='fullscreen').length,1);assert.ok(widths.includes(390));
  }
});
test('An exit rescued through the DOM or interrupted by the driver has no UI credit',async()=>{
  const refused=await trial('exit-denied');
  assert.equal(refused.exits,1);assert.ok(refused.doc.facts[3].values.rescue);
  assert.equal(verifyDisplayUi(refused.doc),false);
  const interrupted=await trial('progress');
  assert.equal(interrupted.exits,1);assert.equal(interrupted.doc.cleanup.owner,'none');
  assert.equal(interrupted.doc.status,'failed');
});
test('Preconditions prohibit touching any unrelated page, existing document or prior fullscreen',async()=>{
  for(const name of ['remote','document','already','existing']){
    const {doc,clicks,widths,exits}=await trial(name);
    assert.equal(doc.status,'excluded');assert.equal(clicks.length+widths.length+exits,0);
  }
});
test('Untrusted events, lost preference or inaccessible control cannot pass the reread',async()=>{
  for(const name of ['synthetic','lost','covered','popup']){
    const {doc}=await trial(name);assert.equal(doc.status,'passed');
    assert.equal(verifyDisplayUi(doc),false,name);
  }
  const interrupted=await trial('resize');
  assert.equal(interrupted.doc.reason,'resize');assert.equal(interrupted.widths.at(-1),1440);
});
test('Check order, target, transitions and return journey even for a completed run',async()=>{
  const {doc}=await trial();
  const popup=structuredClone(doc);
  const values=popup.facts.find(f=>f.step==='phone-file').values;
  values.open='covered';
  assert.equal(verifyDisplayUi(popup),true);
  values.file='covered';
  assert.equal(verifyDisplayUi(popup),false);
  for(const [step,key,value] of [['enter','owner','other'],['exit','changes',1],['settled','trusted',1],
    ['down-760','overlay',false],['tablet-fold','tools',true],['phone-show','saved',false],
    ['up-430','full','hit'],['up-951','toolsWidth',205],['up-1440','overflow',6],['finish','rescue',true]]){
    const changed=structuredClone(doc);
    changed.facts.find(f=>f.step===step).values[key]=value;
    assert.equal(verifyDisplayUi(changed),false,step);
  }
  assert.equal(verifyDisplayUi({...doc,facts:doc.facts.reverse()}),false);
  assert.equal(verifyDisplayUi(null),false);
});
