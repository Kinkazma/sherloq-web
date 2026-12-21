import test from 'node:test';
import assert from 'node:assert/strict';
import {colorPanels,verifyColorPanels} from './color-panels.mjs';

const origin='http://127.0.0.1:1234/lab/?sherloqSession=00000000-1234-abcd-1234-000000000000';
const hash='988caec6008e07951122ba27682129b5bc9f596b3efd506fede02116be92e3ad';
const visible=(props={})=>({hidden:false,disabled:false,getClientRects:()=>[1],...props});
const values=(doc,step)=>doc.facts.find(f=>f.step===step).values;

// Only a File identity, UI controls and reports. No pixels, browser or image source.
async function simulate(fault='',recordOnly=true){
  const file={type:'image/jpeg'},docs=new Map(),notes=[],actions=[];
  const state={active:null,language:'fr',layout:'tabs',documents:docs};
  let url=origin,op,serial=0,disposals=0,watcher,frames=0,busy=0,closed=0;
  let p={x:3,y:4,z:5,kind:'3d',space:'rgb',channel:0,mode:'min',inclusive:false};
  const legend=['Red','Green','Blue','Hue','Saturation','Value'];
  const labels={rgb:['Rouge','Vert','Bleu'],cmyk:['Cyan','Magenta','Jaune','Noir'],hsv:['Teinte','Saturation','Valeur']};
  function panel(){
    const params={...p};
    if(fault==='channel'&&p.space==='hsv')params.channel=3;
    if(fault==='inclusive')params.inclusive=false;
    const plot=op==='colors.plots',wrong=fault==='wrong-input'&&op==='colors.space';
    const report={id:'private-report-'+serial,operation:op,status:fault==='failure'&&plot?'error':'ok',
      provenance:{params,originalSha256:wrong?'private-hash':hash,backend:'cpu'}};
    const axes=[p.x,p.y,...(p.kind==='3d'?[p.z]:[])].map(i=>legend[i]);
    if(fault==='legend'&&p.x===0)axes[0]='private-label';
    const native=visible({querySelector:s=>s==='.scatter-label'?{textContent:axes.join(' × ')}:visible()});
    const body=visible({querySelector:s=>s.includes('.scatter-native')?native:fault==='draft'?visible():null});
    return {getElementById(id){
      if(id==='tool-results')return body;
      if(id==='provenance')return {textContent:JSON.stringify(report)};
      const key=id.replace('tool-param-','');
      let options=key==='mode'?[1,2,3]:labels[p.space].map(textContent=>({textContent}));
      if(fault==='name'&&p.channel===3)options[3]={textContent:'private-channel'};
      return visible({value:JSON.stringify(p[key]),checked:p[key],options});
    }};
  }
  function entry(id){
    const original=id==='original';
    const value={id,element:visible(),loading:false,panel:{get shadowRoot(){return panel()}},
      tab:{querySelector:()=>({getAttribute:()=>String(state.active===id)})},
      controller:{input:()=>({file:fault==='owner'&&!original?{}:file,source:{width:1000,height:1000},hash}),
        snapshot:()=>({busy:busy-->0,previewPending:false,hasReport:true,
          hasResult:op!=='colors.plots'&&!(fault==='result'&&op==='colors.stats')})}};
    docs.set(id,value);state.active=id;
  }
  const doc={querySelector:s=>({...visible(),classList:{contains:()=>s.includes('"'+state.active+'"')},
    closest:()=>({open:true})}),querySelectorAll:()=>[1]};
  const ws={state,openImage:async source=>{assert.equal(source,file);entry('original');}};
  const globals={document:doc,self:globalThis,top:globalThis,location:{href:origin},
    getComputedStyle:()=>({visibility:'visible'}),labWorkspace:ws,
    MutationObserver:class{
      constructor(fn){this.fn=fn}
      observe(){watcher=this.fn}
      disconnect(){watcher=null}
    },
    requestAnimationFrame:fn=>{frames++;return setImmediate(fn)},cancelAnimationFrame:clearImmediate};
  const prior=new Map(Object.keys(globals).map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
  function publish(){
    if(op==='colors.plots'&&fault!=='recalculated')return;
    if(fault!=='stale')serial++;
    watcher?.();
    if(fault==='busy')busy=1;
    if(fault==='long')busy=250;
  }
  const page={url:()=>url,async evaluateHandle(fn,arg){
    const reader=await fn(arg,{
      async makeInputs(row){
        assert.deepEqual(row,{fixture:'jpeg-edit',sizeMP:1,portableControl:true,jpegComponents:3});
        return {files:[file],hashes:[hash]};
      },hashFile:async f=>f===file&&fault!=='fixture'?hash:'wrong'
    });
    return {evaluate:(fn,a)=>fn(reader,fault==='long'&&a?.interval?{...a,interval:0}:a),
      dispose:async()=>{disposals++}};
  },locator(selector){
    return {count:async()=>1,evaluate:async()=>true,selectOption:async({value},options)=>{assert.equal(options.timeout,0);
      const key=selector.match(/select#tool-param-(\w+)$/)[1];
      assert.ok(key in p);
      if(fault==='missing'&&key==='y')throw Error('private-control');
      actions.push(key);p[key]=JSON.parse(value);
      if(key==='space'&&p.channel>=labels[p.space].length)p.channel=0;
      publish();
    },async click(options){if(options?.trial)return;
      if(selector.includes('details:not([open])'))return;
      if(selector.startsWith('css:light=#tool-tree button')){
        op=selector.match(/data-tool-id="([^"]+)"/)[1];serial++;entry(op);
        if(fault==='address')url='https://invalid.invalid/';
      }else if(selector.endsWith('input#tool-param-inclusive')){
        p.inclusive=!p.inclusive;actions.push('inclusive');publish();
      }else if(selector.endsWith('.tab-close')){
        assert.equal(state.active,op);
        assert.ok(busy<=0);
        docs.delete(op);state.active='original';closed++;
      }else assert.fail(selector);
    }};
  }};
  Object.assign(globalThis,globals);
  try{
    const result=await colorPanels(page,async(step,values)=>{
      assert.ok(JSON.stringify(values).length<4096);
      notes.push(step);
    },{recordOnly});
    assert.equal(disposals,1);assert.equal(watcher??null,null);
    assert.deepEqual(notes,result.facts.map(f=>f.step));
    assert.doesNotMatch(JSON.stringify(result),/private|\.jpg|https?:|[a-f0-9]{64}/);
    return {result,notes,actions,closed,frames};
  }finally{
    for(const [key,value] of prior)if(value)Object.defineProperty(globalThis,key,value);else delete globalThis[key];
  }
}

test('one source, a presentation-only scatter plot and two panels with fresh calculations',async()=>{
  const {result,closed,actions,frames}=await simulate();
  assert.equal(result.status,'passed',result.step+' '+result.reason);
  assert.equal(result.facts.length,21);assert.equal(closed,3);assert.equal(frames,0);
  assert.deepEqual(actions,['x','y','z','kind','kind','space','channel','space','mode','inclusive','mode']);
  assert.deepEqual(values(result,'plots-plane').detail.labels,['Red','Green']);
  assert.equal(values(result,'plots-open').report,values(result,'plots-volume').report);
  assert.equal(values(result,'space-black').detail.reportedChannel,3);
  assert.equal(values(result,'space-hsv').detail.reportedChannel,0);
  assert.equal(values(result,'stats-ties').detail.reportedInclusive,true);
  assert.equal(verifyColorPanels(result),true);
});

test('recording keeps later measurements when observations disagree or a report is stale',async()=>{
  for(const name of ['legend','draft','recalculated','name','channel','inclusive','stale','wrong-input','failure','result']){
    const {result,closed}=await simulate(name);
    assert.equal(result.status,'passed',name);assert.equal(closed,3,name);
    assert.equal(verifyColorPanels(result),false,name);
  }
  assert.equal((await simulate('wrong-input',false)).result.reason,'observations');
});

test('only an actual pending state schedules an observation on the next frame',async()=>{
  const {result,frames}=await simulate('busy');
  assert.equal(frames,6);
  assert.equal(verifyColorPanels(result),true);
});

test('one final counter set per long calculation, with no extra commands or frames',async()=>{
  const {result,frames,closed}=await simulate('long');
  assert.equal(verifyColorPanels(result),true);
  assert.equal(frames,0);assert.equal(closed,3);
  assert.equal(result.facts.length,21);
  assert.deepEqual(result.facts.filter(f=>f.values.samples).map(f=>f.values.samples.busy),Array(6).fill(250));
  values(result,'space-cmyk').samples.first.unrecognised='label';
  assert.equal(verifyColorPanels(result),false);
});

test('a failed control action leaves a compact marker and the next panels intact',async()=>{
  const {result,notes,closed}=await simulate('missing');
  assert.equal(result.status,'failed');assert.equal(result.reason,'choice');
  assert.ok(notes.includes('plots-green-interrupted'));assert.equal(notes.at(-1),'stats-close');
  assert.equal(closed,3);assert.equal(verifyColorPanels(result),false);
});

test('external address, unexpected source or changed owner cannot trigger further actions',async()=>{
  assert.equal((await colorPanels({url:()=> 'https://invalid.invalid/lab/'})).reason,'not-local');
  for(const [fault,reason] of [['fixture','fixture'],['owner','ownership'],['address','address']]){
    const {result,closed,actions}=await simulate(fault);
    assert.equal(result.reason,reason);assert.equal(closed,0);assert.equal(actions.length,0);
  }
});

test('receiver rejects changed ownership, extra labels, missing or reordered facts',async()=>{
  const {result}=await simulate();
  for(const change of [r=>r.facts.pop(),r=>r.facts.reverse(),r=>r.facts.push(r.facts[1]),
    r=>{values(r,'stats-maximum').report=values(r,'space-open').report},
    r=>{values(r,'plots-volume').extra=true},r=>{values(r,'stats-open').source=false},
    r=>{values(r,'space-cmyk').detail.labels.pop()}]){
    const edited=structuredClone(result);
    change(edited);
    assert.equal(verifyColorPanels(edited),false);
  }
  assert.equal(verifyColorPanels(null),false);
});
