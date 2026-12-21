import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createDiff, summarizeGesture} from './metrics.mjs';

test('Threshold flips are independent of numeric tolerance',()=>{
  const result=createDiff().add([.4996,.75],[.5004,.7499]).summary();
  assert.equal(result.withinTolerance,true);
  assert.equal(result.thresholds['0.5'].agreement.fp,1);
  assert.equal(result.thresholds['0.75'].agreement.fn,1);
  assert.equal(result.thresholds['0.75'].candidate,null);
  assert.equal(result.thresholds['0.75'].changed,1);
  assert.equal(createDiff().add([0],[.001]).summary().overTolerance,0);
});

test('Variably sized blocks reproduce one-shot metrics, including truth and first maximum',()=>{
  const a=new Float32Array([0,.5,1,1,0,1]), b=new Float32Array([0,.5,1,0,1,1]);
  const mask=new Uint8Array([0,255,0,255,1,1]);
  const d=createDiff({width:3});
  for(const [i,j] of [[0,2],[2,3],[3,6]])d.add(...[a,b,mask].map(x=>x.subarray(i,j)));
  const result=d.summary();
  assert.deepEqual(result,createDiff({width:3}).add(a,b,mask).summary());
  const m=result.thresholds['0.5'].candidate;
  assert.deepEqual(m,{tp:3,fp:1,tn:1,fn:1,count:6,precision:.75,recall:.75,fpr:.5,
    accuracy:4/6,f1:.75,iou:.6});
  assert.equal(result.mae,2/6);
  assert.equal(result.rmse,Math.sqrt(2/6));
  assert.deepEqual(result.maxXY,[0,1]);
  assert.equal(result.overTolerance,2);
  assert.equal(result.thresholds['0.5'].agreement.fn,1);
  assert.equal(result.thresholds['0.5'].agreement.fp,1);
  assert.equal(createDiff().add([0],[0],[0]).summary().thresholds['0.5'].reference.iou,null);
});

test('Nearest-rank histogram quantiles bound the true errors',()=>{
  const b=Array.from({length:100},(_,i)=>i<90 ? 0 : .50000+i/1e6);
  const x=createDiff().add(new Float64Array(100),b).summary();
  for(const p of [95,99]){
    const [lo,hi]=x['p'+p+'Bounds'];
    assert.ok(lo<=b[p-1] && hi>=b[p-1]);
    assert.ok(hi/lo<=2**(1/1024));
  }
});

test('Bad blocks cannot alter existing counts',()=>{
  const d=createDiff();
  assert.throws(()=>d.summary());
  d.add([1],[1],[1]);
  for(const args of [[[0],[0]],[[1],[1],[2]],[[1],[1,1],[1]],[[1],[NaN],[1]],
    [[0,1],[1,-.01],[0,0]]]) assert.throws(()=>d.add(...args));
  assert.equal(d.summary().count,1);
  assert.equal(d.summary().maxAbs,0);
  assert.equal(createDiff({normalized:false,thresholds:[]}).add([255],[0]).summary().maxAbs,255);
});

const requests=[0,20,40,60,100].map((atMs,id)=>({id,atMs}));
const gesture=frames=>summarizeGesture({startMs:0,endMs:100,requests,frames});
test('Count only observable changes during the drag, including stale presentations',()=>{
  const m=gesture([{id:0,atMs:10},{id:0,atMs:11},{id:1,atMs:45},{id:3,atMs:96},
    {id:4,atMs:114},{id:4,atMs:130,final:true}]);
  assert.deepEqual(m,{requested:5,displayed:4,notDisplayed:1,frameCount:6,
    requestedDuring:4,displayedDuring:3,coverage:.75,staleDuring:1,
    firstMs:10,lastRequestMs:14,finalMs:30,latencyP95Ms:36,intervalP95Ms:51,longestGapMs:51});
});
test('No proxy during a drag is distinguishable from quick settlement',()=>{
  const m=gesture([{id:4,atMs:100,final:true}]);
  assert.equal(m.finalMs,0);
  assert.equal(m.firstMs,100);
  assert.equal(m.coverage,0);
  assert.equal(m.longestGapMs,100);
  assert.equal(m.latencyP95Ms,null);
  assert.equal(gesture([]).finalMs,null);
  assert.throws(()=>gesture([{id:5,atMs:1}]));
  assert.throws(()=>gesture([{id:2,atMs:5}]));
  assert.throws(()=>gesture([{id:1,atMs:25},{id:0,atMs:18}]));
});
