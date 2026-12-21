import test from 'node:test';
import assert from 'node:assert/strict';
import {panelView,region,statistics,validPanelView} from './panel-view.mjs';

// Numeric rows and protocol doubles only. No browser, image file or real wait.
const sha='a'.repeat(64);
const samples={width:3,height:2,colorType:6,sampleSha256:sha,samples:6,distinctRgb:3,min:0,max:255};
const clip={x:3,y:7,width:3,height:2};
const box={...clip,kind:'canvas',hits:8,tests:9};

test('whole decoded digest, grid diversity and luma stay independent of alpha and strip boundaries',async()=>{
  const band=(y,pixels)=>({y,pixels,channels:4,height:1});
  const rows=[band(0,[0,0,0,255,255,255,255,255,0,0,0,1]),band(1,[0,8,7,0,0,8,7,255,0,8,7,33])];
  assert.deepEqual(await statistics(samples,rows),samples);
  const constant=await statistics({width:64,height:64,colorType:2,sampleSha256:sha},
    [{y:0,height:64,channels:3,pixels:new Uint8Array(64*64*3).fill(17)}]);
  assert.deepEqual([constant.samples,constant.distinctRgb,constant.min,constant.max],[1024,1,17,17]);
});

test('one full second after confirmation, even with a slow capture and an early wake',async()=>{
  let t=0,shots=0;
  const waits=[],reads=[];
  const page={screenshot(options){shots++;t+=1500;
    assert.deepEqual(options,{clip,type:'png',scale:'css',caret:'initial',timeout:0});
    return 'opaque';}};
  const handle={evaluate(fn,after){assert.equal(fn,region);reads.push(after);t+=10;return box;}};
  const result=await panelView(page,handle,()=>{},{
    now:()=>t,read(token){assert.equal(token,'opaque');t+=3;return samples;},
    sleep(ms){waits.push(ms);t+=ms-(waits.length===1?2:0);},
  });
  assert.deepEqual(result,{state:'captured',kind:'canvas',hits:8,tests:9,...samples,captureMs:1513,heldMs:1000});
  assert.equal(validPanelView(result),true);
  for(const injection of [{heldMs:999},{sampleSha256:'URL'},{hits:10},{distinctRgb:7},{bytes:'raw'}])
    assert.equal(validPanelView({...result,...injection}),false);
  assert.deepEqual(reads,[false,true]);assert.equal(shots,1);assert.deepEqual(waits,[1000,2]);
});

test('unavailable, stale or corrupt reads remain compact incidents without retry',async()=>{
  for(const state of ['capture-error','decode-error','observe-error','hidden','changed','size-mismatch']){
    let shots=0,waits=0;
    const handle={evaluate(_,after){
      if(state==='hidden')return {state};
      if(state==='observe-error')throw Error('sensitive page');
      return state==='changed'&&after?{...box,y:8}:box;
    }};
    const page={screenshot(){shots++;if(state==='capture-error')throw Error('private');
      return new Uint8Array(0);}};
    const options={sleep(){waits++;throw Error('unexpected');}};
    if(state!=='decode-error')options.read=()=>state==='size-mismatch'?{...samples,width:2}:samples;
    const result=await panelView(page,handle,()=>{},options);
    assert.deepEqual(result,{state});
    assert.equal(validPanelView(result),true);
    assert.equal(shots,['hidden','observe-error'].includes(state)?0:1);
    assert.equal(waits,0);
  }
});

test('clip to the visual viewport and scrolling parent, reject a substituted result or source layer',()=>{
  let layer='result',chart,overlay,canvas;
  const parent={getRootNode:()=>({}),getBoundingClientRect:()=>({left:1,top:2,right:80.8,bottom:70.2})};
  const element=()=>({isConnected:true,getClientRects:()=>[1],parentElement:parent,contains:()=>true,
    getBoundingClientRect:()=>({left:-2,top:13.6,right:99,bottom:100})});
  const root={querySelector:()=>chart,elementFromPoint:()=>canvas,
    getElementById:name=>({canvas,layer:{value:layer},'tool-results':overlay})[name]};
  const panel={shadowRoot:root},probe={resultPanel:()=>({panel})};
  const globals={document:{elementFromPoint:()=>panel},visualViewport:{offsetLeft:3.4,offsetTop:2,width:50,height:80},
    getComputedStyle:()=>({visibility:'visible',overflowX:'hidden',overflowY:'auto'})};
  const prior=new Map(Object.keys(globals).map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
  Object.assign(globalThis,globals);
  try{
    canvas=element();
    assert.deepEqual(region(probe,false),{kind:'canvas',x:4,y:14,width:49,height:56,hits:9,tests:9});
    canvas=element();assert.deepEqual(region(probe,true),{state:'changed'});
    layer='source';assert.deepEqual(region(probe,false),{state:'source'});
    overlay={...element(),childElementCount:2};
    assert.equal(region(probe,false).kind,'dom');
    chart=element();assert.equal(region(probe,false).kind,'histogram');
    globals.document.elementFromPoint=()=>null;
    assert.equal(region(probe,false).hits,0);
  }finally{
    for(const [k,d]of prior)if(d)Object.defineProperty(globalThis,k,d);else delete globalThis[k];
  }
});
