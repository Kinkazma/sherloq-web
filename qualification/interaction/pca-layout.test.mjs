import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pcaLayout,verifyPcaLayout} from './pca-layout.mjs';

const origin='http://127.0.0.1:51801/lab/?sherloqSession=00000000-1234-abcd-1234-000000000000';
const visible=(x=0,y=0,width=1,height=1)=>({isConnected:true,getClientRects:()=>[1],
  getBoundingClientRect:()=>({x,y,width,height}),clientWidth:width,clientHeight:height,width,height,scrollWidth:width});

// No files or canvas context. The stub implements the same pointer and key
// semantics as the split grid, independently of the product's planner.
async function run(fault=''){
  const file={type:'image/jpeg'},hash='988caec6008e07951122ba27682129b5bc9f596b3efd506fede02116be92e3ad';
  const state={language:'fr',layout:'tabs',documents:new Map()};
  let tools=235,on=false,top=true,split=289,manual=false,mouse,down,busy=0,runs=0,closes=0,disposed=0;
  const reset=()=>{manual=false;top=!!tools;split=top?289:240;};
  function grid(){
    const w=1024-tools,h=939,x=1024-split;
    const sep=top?visible(tools,113+split,w,6):visible(x-6,113,6,h);
    sep.getAttribute=k=>k==='aria-orientation'?(top?'horizontal':'vertical'):String(Math.round(split));
    const nodes={'.pca-splitter':sep,
      '.scatter-stage':top?visible(tools,142,w,split-48.5):visible(x,206,split,730),
      '.pca-image-pane':top?visible(tools,119+split,w,h-split-6):visible(tools,113,w-split-6,h),
      '.pca-cloud-controls':visible(),'.scatter-canvas':visible(),'.pca-raster-canvas':visible()};
    return {...visible(tools,113,w,h),dataset:{layout:top?'stacked':'side'},querySelector:key=>nodes[key]};
  }
  const root={
    querySelector:key=>key==='.pca-cloud-panel'?(on?grid():null):{getAttribute:()=>String(on)},
    getElementById:()=>({textContent:JSON.stringify({id:'sensitive',status:'ok',operation:'colors.pca',
      provenance:{originalSha256:hash}})})
  };
  function add(id){
    state.active=id;
    state.documents.set(id,{element:visible(),panel:{shadowRoot:root},controller:{
      input:()=>({hash,file:fault==='ownership'&&id!=='original'?{}:file,source:{width:1000,height:1000}}),
      snapshot:()=>({busy:busy-->0,hasResult:true,hasReport:true})}});
  }
  const ws={state,openImage:f=>{assert.equal(f,file);add('original');},
    openTool:id=>{assert.equal(id,'colors.pca');runs++;add(id);if(fault==='long')busy=200;},
    closeAll:()=>{assert.ok(busy<=0);closes++;state.documents.clear();return {pending:0,refused:0};}};
  const globals={self:globalThis,top:globalThis,labWorkspace:ws,location:{href:origin},
    document:{getElementById:()=>tools?visible(0,0,tools,1080):null},
    getComputedStyle:()=>({visibility:'visible'}),requestAnimationFrame:setImmediate,cancelAnimationFrame:clearImmediate};
  const previous=new Map(Object.keys(globals).map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
  const page={url:()=>origin,setViewportSize:r=>assert.deepEqual(r,{width:1024,height:1080}),evaluate:f=>f(),
    async evaluateHandle(fn,args){
      const reader=await fn(args,{makeInputs:async()=>({files:[file],hashes:[fault==='fixture'?'wrong':hash]})});
      return {evaluate:(fn,a)=>fn(reader,fault==='long'&&a?.interval?{...a,interval:0}:a),dispose:()=>disposed++};
    },
    locator(selector){
      return {
        click(opts){
          if(opts.trial)return;
          assert.ok(busy<=0);assert.equal(opts.timeout,0);
          if(selector.endsWith('#toggle-tools')){tools=235-tools;if(!manual||fault==='forgot')reset();}
          else{assert.ok(selector.endsWith('[data-pca-cloud="toggle"]'));on=!on;}
        },
        boundingBox:()=>grid().querySelector('.pca-splitter').getBoundingClientRect(),
        press:key=>{if(key==='Home')reset();else if(key==='ArrowLeft')split+=(1024-tools)*.05;else assert.fail(key);}
      };
    },
    mouse:{
      move(x,y){if(down){manual=true;split+=top?y-mouse.y:mouse.x-x;}mouse={x,y};},
      down(){down=true;},up(){down=false;}
    }};
  Object.assign(globalThis,globals);
  try{
    const doc=await pcaLayout(page,async(_,v)=>assert.ok(JSON.stringify(v).length<4096));
    assert.ok(!JSON.stringify(doc).includes('sensitive'));assert.equal(disposed,1);
    return {doc,runs,closes};
  }finally{for(const [k,d] of previous)if(d)Object.defineProperty(globalThis,k,d);else delete globalThis[k];}
}

test('one PCA, two drags, keyboard, one release, no arbitrary computation deadline',async()=>{
  const {doc,runs,closes}=await run('long');
  assert.equal(runs,1);assert.equal(closes,1);
  assert.equal(doc.status,'finished');assert.equal(doc.facts[1].values.samples.count,200);
  assert.equal(verifyPcaLayout(doc),true);
  assert.equal(verifyPcaLayout({...doc,status:'passed'}),true);
  for(const [step,field,bad] of [
    ['open','stage',[235,142,789,239]],['open','root',[0,113,789,939]],
    ['drag-open','split',289],['closed','axis','horizontal'],['drag-closed','surfaces',false],
    ['kept','same',false],['keyboard','controls',false],['auto','photo',[0,408,1024,644]],
    ['flat','cloud',true],['finish','refused',1],['finish','pending',1],['finish','documents',1]
  ]){
    const copy=structuredClone(doc);
    copy.facts.find(p=>p.step===step).values[field]=bad;
    assert.equal(verifyPcaLayout(copy),false,step+' '+field);
  }
});
test('a completed traversal can record a bad manual split for offline interpretation',async()=>{
  const {doc}=await run('forgot');
  assert.equal(doc.status,'finished');assert.equal(verifyPcaLayout(doc),false);
});
test('never open an unpinned fixture or close an unrelated workspace',async()=>{
  assert.equal((await pcaLayout({url:()=>origin.replace('127.0.0.1','localhost')})).status,'excluded');
  const bad=await run('fixture');assert.equal(bad.doc.reason,'fixture');assert.equal(bad.runs,0);
  const changed=await run('ownership');assert.equal(changed.doc.reason,'ownership');assert.equal(changed.closes,0);
});
