import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,webcrypto} from 'node:crypto';
import {observeClones} from './clones.mjs';

if (!globalThis.crypto) globalThis.crypto=webcrypto;
import {SPARSE,DENSE,Z,S,recipes,copy,box,source,target,table,example,extendedExample,withReplay,chartExample}
  from '../tests/clones-doubles.mjs';

const summarize=async ex=>{
  const out=await observeClones(ex);
  assert.equal(out.schema,'sherloq.clone-observation/1');
  const json=JSON.stringify(out);
  assert.ok(json.length<(ex.row.config==='clone-19'?9216:2048));
  assert.doesNotMatch(json,/sensitive|polygons|methodKey|inliers|passed|accepted|scientificArrays/);
  assert.deepEqual(out,JSON.parse(json));
  return out;
};
async function issue(ex,status,reason) {
  const result=await summarize(ex);
  assert.deepEqual([result.status,result.reason],[status,reason]);
  return result;
}
const conflict=(ex,reason)=>issue(ex,'inconsistent',reason);
const unknown=(ex,reason)=>issue(ex,'inconclusive',reason);

test('extended translation counts eleven fields, two voting families and the linked pass',async()=>{
  const ex=extendedExample([0,1]);
  const out=await summarize(ex);
  assert.equal(out.status,'measured',out.reason);
  assert.equal(out.peakMethodVotes,2);
  assert.deepEqual(Object.keys(out.branches),['zernike','sift']);
  assert.equal(out.dense.fields,11);
  assert.equal(out.dense.basePairs,12);
  assert.equal(out.branches.sift.best.passId,1);
  assert.equal(out.branches.zernike.best.passId,0);
  assert.deepEqual(out.dense.passes.map(p=>p.linked),[1,1,0,0,0,0,0,0,0,0,0]);
  assert.deepEqual(out.dense.passes.map(p=>p.width),[1000,976,976,976,970,964,1000,976,976,970,964]);
  assert.deepEqual(out.dense.passes[3].turns,[0,0,0,0]);
  assert.deepEqual(ex.calls,['sensitive/example.json']);
});

test('extended ownership distinguishes normal, mirror, scale bins and fitted orientations',async()=>{
  const out=await summarize(extendedExample());
  assert.equal(out.status,'measured',out.reason);
  assert.equal(out.groups,11);
  assert.equal(out.peakMethodVotes,2);
  assert.equal(out.branches.zernike.groups,2);
  assert.equal(out.branches.sift.groups,9);
  assert.deepEqual(out.dense.passes.map(p=>p.linked),Array(11).fill(1));
  assert.deepEqual(out.dense.passes.map(p=>p.detailGroups),[0,0,...Array(9).fill(1)]);
  assert.deepEqual(out.dense.passes[3].turns,[0,1,0,0]);
  assert.deepEqual(out.dense.passes[8].turns,[1,0,0,0]);
  assert.equal(out.dense.passes[7].turns,undefined);
  const flipped=await summarize(extendedExample([6]));
  assert.equal(flipped.peakMethodVotes,1);
  assert.equal(flipped.branches.zernike.best.passId,6);
  assert.ok(flipped.branches.zernike.best.maxTranslationErrorPx>100);
});

test('turns follow the published matrix, including inverse scale and prior horizontal reflection',async()=>{
  for(const [id,scale,angle,bin] of [[2,8/6,0,0],[3,1,90,1],[3,1,180,2],[3,1,-90,3],
      [4,8/10,180,2],[5,1.5,104,1],[8,.75,90,1],[9,1.25,180,2],[10,8/12,270,3]]){
    const ex=extendedExample([id]),sign=id>=6?-1:1;
    const a=angle*Math.PI/180,c=scale*Math.cos(a),s=scale*Math.sin(a);
    ex.data.models[0].matrix=[[sign*c,-s,390],[sign*s,c,390],[0,0,1]];
    const out=await summarize(ex);
    assert.equal(out.status,'measured',out.reason);
    assert.deepEqual(out.dense.passes[id].turns,[0,1,2,3].map(k=>Number(k===bin)));
  }
  const outside=extendedExample([3]),a=106*Math.PI/180;
  outside.data.models[0].matrix=[[Math.cos(a),-Math.sin(a),390],[Math.sin(a),Math.cos(a),390],[0,0,1]];
  await conflict(outside,'dense-rotation');
  const sheared=extendedExample([4]);
  // The target area is right. Its two axes disagree sharply.
  sheared.data.models[0].matrix=[[2.5,0,390],[0,.625,390],[0,0,1]];
  await conflict(sheared,'dense-scale');
});

test('fixture design isolates rotation and mirroring from the full-frame search radius',()=>{
  const {minimum,radius}=extendedExample([]).row.params;
  const excluded=(dx,dy,a,b,c,d)=>{
    let n=0;
    for(let y=-99.5;y<=99.5;y++)for(let x=-99.5;x<=99.5;x++){
      const u=dx+a*x+b*y-x,v=dy+c*x+d*y-y,d2=u*u+v*v;
      if(d2<minimum*minimum||d2>radius*radius)n++;
    }
    return n;
  };
  // Only an analytical test of reachability on the support. No detector.
  assert.equal(excluded(390,390,1,0,0,1),0);
  assert.equal(excluded(390,390,-1,0,0,1),13400);
  assert.equal(excluded(390,390,0,-1,1,0),13946);
  for(const [a,b,c,d] of [[1,0,0,1],[-1,0,0,1],[0,-1,1,0],[-1,0,0,-1]]){
    for(const scale of [.75,1,1.25,1.5])
      assert.equal(excluded(280,0,a*scale,b*scale,c*scale,d*scale),0);
  }
});

for(const [variant,pass] of [['shift',1],['mirror-x',7],['rotate-90',3],['scale-125',4]]) {
  test('paired '+variant+' verifies both correspondence directions on the same physical centres',async()=>{
    for(const reverse of [false,true]){
      const out=await summarize(chartExample(variant,{reverse}));
      assert.equal(out.status,'measured',out.reason);
      assert.equal(out.fixture,variant);
      const b=out.branches.sift, best=b.best;
      assert.equal(b.target,variant==='scale-125'?62500:40000);
      assert.equal(b.source,40000);
      assert.equal(b.outside,0);
      assert.equal(best.passId,pass);
      assert.equal(best.balance,1);
      assert.equal(best.maxTransformErrorPx,0);
      assert.equal(best.maxTranslationErrorPx,undefined);
      assert.equal(best.direction,variant==='mirror-x'?'tie':reverse?'reverse':'forward');
      const byPass=out.dense.passes[pass].best;
      assert.deepEqual({...byPass,passId:pass},best);
      assert.equal(out.dense.passes[0].best,null);
    }
  });
}

test('a base support remains distinct from the aggregate and the best transformed match',async()=>{
  const ex=chartExample('mirror-x',{ids:[1,7]});
  ex.data.models[0].matrix=[[1,0,280],[0,1,0],[0,0,1]];
  ex.run.entries[0].polygons[1]=box(360,80,100);
  ex.sync();
  const out=await summarize(ex);
  const base=out.dense.passes[1], mirror=out.dense.passes[7], union=out.branches.sift;
  assert.equal(base.best.maxTransformErrorPx,199);
  assert.equal(base.best.balance,.25);
  assert.equal(base.target,10000);
  assert.equal(mirror.best.maxTransformErrorPx,0);
  assert.equal(union.best.passId,7);
  assert.equal(union.target,40000);
  assert.notEqual(base.hullSha256,union.hullSha256);
  assert.equal(out.peakMethodVotes,1);
  const active=await summarize(chartExample('scale-125',{ids:Array.from({length:11},(_,i)=>i)}));
  assert.equal(active.dense.passes.filter(p=>p.best).length,11);
});

test('new charts cannot change sampling, orientation, support or impersonate the historical case',async()=>{
  for(const mutate of [
    t=>t.sampling='exact',t=>t.affine[0][2]=235,t=>delete t.affine,t=>t.target[2]--,
    t=>t.transform='translate',t=>t.source[0]++
  ]){
    const ex=chartExample('scale-125');mutate(ex.truth);
    await conflict(ex,'wrong-truth');
    assert.deepEqual(ex.calls,[]);
  }
  const changed=chartExample('shift');
  Object.assign(changed.row,{id:'clone-19-default-1mp',variant:'default'});
  await conflict(changed,'wrong-truth');
  const summary=await unknown(withReplay(chartExample('scale-125')),'json-admission-limit');
  assert.equal(summary.fixture,'scale-125');
  assert.equal(summary.linkedEntries,1);
  assert.equal(summary.branches.sift.best,undefined);
});

test('extended fields missing from the record remain unknown',async()=>{
  for(const [mutate,reason] of [
    [e=>delete e.data.dense_fields[10].pass.requireDetail,'missing-dense-pass'],
    [e=>delete e.data.mirror_policy,'missing-mirror-policy'],
    [e=>delete e.run.metrics.fieldExecutions[4].descriptors,'missing-pass-execution'],
    [e=>delete e.data.models[2].detail_corroboration,'missing-detail'],
    [e=>delete e.data.group_frames,'missing-group-owner'],
    [e=>delete e.data.pair_algorithms,'missing-pair-owners'],
    [e=>Object.assign(e.row,{id:'clone-19-repeated-1mp',variant:'repeated',fixture:'repeated-pattern'}),'outside-scope']
  ]) {
    const ex=extendedExample();mutate(ex);
    const out=await unknown(ex,reason);
    assert.equal(out.dense,undefined);
  }
});

test('extended data contradictions reject a spurious field, sign, angle, scale or detail',async()=>{
  for(const [mutate,reason] of [
    [e=>e.data.dense_fields.pop(),'dense-field-count'],
    [e=>e.data.dense_fields[7].pass.id=6,'dense-pass'],
    [e=>e.data.dense_fields[10].shift=12,'dense-context'],
    [e=>e.data.dense_fields[3].pass.quarterTurn=false,'dense-pass'],
    [e=>e.data.pair_algorithms.length--,'dense-owner-tables'],
    [e=>e.data.mirror_policy.base_pair_count++,'dense-pair-split'],
    [e=>e.data.mirror_policy.detail.minimum_ncc=.2,'dense-mirror-policy'],
    [e=>e.data.models[7].matrix=e.data.models[0].matrix,'singular-projection'],
    [e=>e.data.models[3].matrix=e.data.models[0].matrix,'dense-rotation'],
    [e=>e.data.models[4].matrix=e.data.models[0].matrix,'dense-scale'],
    [e=>e.data.models[4].detail_corroboration.ncc=.7,'dense-detail'],
    [e=>e.data.models[8].detail_corroboration.samples=7,'dense-detail'],
    [e=>e.data.group_frames[9]='quarter_turn/bin=12','group-ownership'],
    [e=>e.data.group_variants[8]='normal','group-ownership'],
    [e=>e.run.metrics.fieldExecutions[10].pass=9,'execution-context'],
    [e=>e.run.cloneMaximum=11,'invalid-group-count'],
  ]){
    const ex=extendedExample();mutate(ex);
    await conflict(ex,reason);
  }
});

test('eleven declared searches never turn cache, no link or an aggregate into full evidence',async()=>{
  const ex=extendedExample([0]);
  ex.run.metrics.fieldExecutions[7].reusedField=true;
  ex.run.metrics.cache.field=ex.run.metrics.cache.refilter=true;
  const cached=await unknown(ex,'cache-observed');
  assert.equal(cached.dense.passes[7].reusedField,true);
  assert.equal(cached.dense.reusedFields,1);
  const lost=await unknown(extendedExample([]),'no-linked-entry');
  assert.equal(lost.linkedEntries,0);
  assert.equal(lost.dense.fields,11);
  const summary=await unknown(withReplay(extendedExample()),'json-admission-limit');
  assert.equal(summary.summaryOnly,true);
  assert.equal(summary.dense,undefined);
  assert.equal(summary.entries,11);
});

for(const id of [0,4,5,6,14]) for(const periodic of [false,true]) {
  test('recipe '+id+(periodic?' periodic':' translation')+' admits only its native branches',async()=>{
    const ex=example(id,periodic);
    const out=await summarize(ex);
    assert.equal(out.status,'measured',out.reason);
    assert.deepEqual(ex.calls,['sensitive/example.json']);
    assert.equal(out.candidateComparisons,'9007199254740993');
    assert.equal(out.entries,recipes[id].length);
    assert.equal(out.groupsWithoutEntry,0);
    assert.equal(out.peakMethodVotes,out.entries);
    if(id>=5)assert.equal(out.dense.fields,recipes[id].length);
    else assert.equal(out.sparse.ownerCounts.matchings,1);
    assert.deepEqual(Object.keys(out.branches),id===14?['zernike','sift']:
      [id===6?'sift':id===5?'zernike':'sparse']);
    for(const branch of Object.values(out.branches)){
      assert.equal(branch.pixels,80000);
      assert.match(branch.hullSha256,/^[a-f0-9]{64}$/);
      if(periodic){
        assert.equal(out.alertWithoutPaste,true);
        assert.equal(branch.source,undefined);
        assert.equal(branch.best,undefined);
        assert.equal(out.linkedEntries,undefined);
      }else{
        assert.equal(branch.source,40000);
        assert.equal(branch.target,40000);
        assert.equal(branch.outside,0);
        assert.equal(branch.best.balance,1);
        assert.equal(branch.best.maxTranslationErrorPx,0);
        assert.equal(out.linkedEntries,out.entries);
        assert.equal(out.alertWithoutPaste,undefined);
      }
    }
  });
}

test('rejects unsupported rows, private samples and prepared selections before reading',async()=>{
  for(const delta of [{config:'clone-1'},{sizeMP:12},{variant:'intact'},{seed:11},{sample:0},
    {series:[112,113]},{kind:'proxy'},{fixtureSource:'provided'},{id:'sensitive'}]){
    const ex=example();Object.assign(ex.row,delta);
    await unknown(ex,'outside-scope');assert.equal(ex.calls.length,0);
  }
  const ex=example();ex.run.preparation={};
  await unknown(ex,'unsupported-domain');assert.equal(ex.calls.length,0);
});

test('rejects changed source, truth, dimensions, stage and periodicity',async()=>{
  for(const delta of [{source:[80,80,279,279]},{target:[471,470,671,670]},{transform:'rotate'},
    {width:1024},{annotationStage:'after encoding'}]){
    const ex=example();Object.assign(ex.truth,delta);await conflict(ex,'wrong-truth');
  }
  const repeat=example(4,true);repeat.truth.period=[32,32];await conflict(repeat,'wrong-truth');
  const ex=example();ex.truth.synthetic=false;await unknown(ex,'missing-synthetic-domain');
  const hash=example();hash.inputSha256='b'.repeat(64);await conflict(hash,'wrong-provenance');
});

test('checks recipe, effective operation, input, and native settings separately',async()=>{
  for(const [mutate,reason] of [
    [e=>e.run.operation=DENSE,'wrong-recipe'],[e=>e.row.operation=SPARSE,'wrong-recipe'],
    [e=>e.doc.operation=DENSE,'export-identity'],[e=>e.run.params.minimum=8,'wrong-request-settings'],
    [e=>e.run.provenance.operation=SPARSE,'wrong-provenance'],
    [e=>e.doc.provenance.originalSha256='a'.repeat(64),'wrong-provenance'],
    [e=>e.doc.provenance.coordinates='window','wrong-provenance'],
    [e=>e.row.params.model='Affine','wrong-effective-settings'],
    [e=>e.run.effectiveParams.iterations=7,'wrong-effective-settings'],
    [e=>e.doc.metadata.params.patch=7,'export-identity'],[e=>e.doc.effectiveParams.flip=true,'export-identity'],
    [e=>e.doc.scientificArrays='sensitive.npz','archive-link'],
    [e=>e.data.metadata.method='sparse','method-or-domain'],
    [e=>e.doc.derivedEntries[0].polygons[0][0][0]++,'batch-disagreement'],
    [e=>e.run.positive=false,'batch-disagreement']
  ]){const ex=example(5);mutate(ex);await conflict(ex,reason);}
});

test('missing, ambiguous, malformed, oversized or inaccessible evidence never approves a run',async()=>{
  const ex=example();ex.run.files.push('second.json');await unknown(ex,'missing-or-ambiguous-json');
  assert.equal(ex.calls.length,0);
  const bad=example();bad.artifacts.get=()=>new Blob(['{']);await conflict(bad,'malformed-json');
  const missing=example();missing.artifacts.get=()=>null;await unknown(missing,'unavailable-json');
  const denied=example();denied.artifacts.get=()=>{throw Error('sensitive');};
  await unknown(denied,'unavailable-evidence');
  const large=example();
  let read=false;
  class TooLarge extends Blob{
    get size(){return 16*1024**2+1;}
    async arrayBuffer(){read=true;}
  }
  large.artifacts.get=()=>new TooLarge();
  await unknown(large,'json-admission-limit');assert.equal(read,false);
});

test('one entry must touch both regions, two unrelated groups are insufficient',async()=>{
  const ex=example(0,false,['SIFT','SIFT']);
  ex.run.entries[0].polygons=[source(),box(700,20,20)];
  ex.run.entries[1].polygons=[box(40,700,20),target()];ex.sync();
  const out=await unknown(ex,'no-linked-entry');
  assert.equal(out.linkedEntries,0);
  assert.equal(out.branches.sparse.source,40000);
  assert.equal(out.branches.sparse.target,40000);
  assert.equal(out.branches.sparse.outside,800);
  assert.equal(out.branches.sparse.best,null);
});

test('inverting sides preserves support and recognizes the reverse matrix',async()=>{
  const ex=example(6);ex.run.entries[0].polygons=[target().reverse(),source().reverse()];ex.sync();
  ex.data.models[0].matrix=[[1,0,-390],[0,1,-390],[0,0,1]];
  const out=await summarize(ex);
  assert.equal(out.branches.sift.best.maxTranslationErrorPx,0);
  const bits=Buffer.alloc(125000);
  for(const origin of [80,470])for(let y=origin;y<origin+200;y++)for(let x=origin;x<origin+200;x++){
    const i=1000*y+x;bits[Math.floor(i/8)]|=2**(i%8);
  }
  assert.equal(out.branches.sift.hullSha256,createHash('sha256').update(bits).digest('hex'));
});

test('a centered but mis-scaled fit and an oversized envelope show distinct defects',async()=>{
  const ex=example(5);
  ex.data.models[0].matrix=[[2,0,210.5],[0,2,210.5],[0,0,1]];
  ex.run.entries[0].polygons=[box(30,30,300),target()];ex.sync();
  const {best}= (await summarize(ex)).branches.zernike;
  assert.equal(best.maxTranslationErrorPx,+Math.hypot(99.5,99.5).toFixed(6));
  assert.equal(best.balance,0.44444444);
  assert.equal(best.sourceHull,90000);
  assert.equal(best.sourceIntersection,40000);
});

test('two supports in one branch do not double count centres or create a vote',async()=>{
  const ex=example(14,false,[Z,Z]);
  const out=await summarize(ex);
  assert.equal(out.peakMethodVotes,1);
  assert.equal(out.branches.zernike.pixels,80000);
  assert.equal(out.branches.zernike.linked,2);
  assert.equal(out.branches.sift.pixels,0);
  ex.run.cloneMaximum=2;await conflict(ex,'unsupported-vote');
});

test('retained groups, empty exports and empty computation have separate outcomes',async()=>{
  const ex=example(4);ex.run.entries=[];ex.run.positive=false;ex.run.cloneMaximum=0;ex.sync();
  const out=await unknown(ex,'no-linked-entry');assert.equal(out.groupsWithoutEntry,1);
  const empty=example(5,true,[]);
  const periodic=await summarize(empty);
  assert.equal(periodic.status,'measured');
  assert.equal(periodic.alertWithoutPaste,false);
  empty.data.candidate_comparisons=0;await unknown(empty,'no-observable-comparisons');
  const noVote=example(4,true);noVote.run.positive=false;noVote.run.cloneMaximum=0;noVote.sync();
  await unknown(noVote,'entries-without-vote');
});

test('same supports in the combined profile may hide a different transformation',async()=>{
  const z=(await summarize(example(5))).branches.zernike;
  const s=(await summarize(example(6))).branches.sift;
  const ex=example(14);ex.data.models[1].matrix[0][2]=388;
  let combined=(await summarize(ex)).branches;
  assert.deepEqual(combined.zernike,z);
  assert.equal(combined.sift.hullSha256,s.hullSha256);
  assert.equal(combined.sift.best.maxTranslationErrorPx,2);
  ex.run.entries[1].polygons[1]=box(471,470);ex.sync();
  combined=(await summarize(ex)).branches;
  assert.notEqual(combined.sift.hullSha256,s.hullSha256);
  assert.equal(combined.sift.target,39800);
});

test('dense declarations, native counts and executed jobs must agree',async()=>{
  for(const [mutate,reason] of [
    [e=>e.data.dense_fields.pop(),'dense-field-count'],
    [e=>e.data.dense_fields[1].pass.id=0,'dense-pass'],
    [e=>e.data.dense_fields[1].pass.quarterTurn=true,'dense-pass'],
    [e=>e.data.dense_fields[1].pass.method=0,'dense-pass'],
    [e=>e.data.dense_fields[0].width=976,'dense-context'],
    [e=>e.data.dense_fields[1].shift=0,'dense-context'],
    [e=>e.data.metadata.profile=S,'dense-profile'],
    [e=>e.data.models[1].algorithm=Z,'group-ownership'],
    [e=>e.data.group_algorithms[0]=S,'group-ownership'],
    [e=>e.run.metrics.completedJobs=1,'execution-count'],
    [e=>e.run.metrics.fieldExecutions[1].pass=0,'execution-context'],
    [e=>e.run.metrics.fieldExecutions[0].matching.backend='webgpu','execution-route-count'],
    [e=>e.data.dense_consistent_count=0,'dense-counters'],
    [e=>e.data.metadata.result_reused=true,'dense-cache-disagreement']
  ]){const ex=example(14);mutate(ex);await conflict(ex,reason);}
  const missing=example(6);delete missing.run.metrics.fieldExecutions;
  const out=await unknown(missing,'missing-pass-execution');assert.equal(out.linkedEntries,1);
});

test('reported GPU jobs remain evidence of a declared matching route only',async()=>{
  const ex=example(14);ex.run.metrics.fieldExecutions[0].matching.backend='webgpu';
  ex.run.metrics.completedGpuJobs=1;
  const out=await summarize(ex);assert.equal(out.dense.reportedGpuJobs,1);
  assert.equal(out.hardwareGPU,undefined);
});

test('cached geometry is observable, without credit for fresh work',async()=>{
  const dense=example(6);dense.run.metrics.cache.field=dense.run.metrics.cache.refilter=true;
  dense.run.metrics.fieldExecutions[0].reusedField=true;
  assert.equal((await unknown(dense,'cache-observed')).dense.reusedFields,1);
  const result=example(14);result.run.metrics.cache.result=result.data.metadata.result_reused=true;
  assert.equal((await unknown(result,'cache-observed')).dense.cached,true);
  const sparse=example();sparse.data.metadata.stageCache.matches=true;
  await conflict(sparse,'sparse-cache-disagreement');
  sparse.run.metrics.cache.stages.matches=true;
  assert.equal((await unknown(sparse,'cache-observed')).sparse.stageHits,1);
});

test('malformed group evidence cannot create a geometrically convincing result',async()=>{
  for(const [mutate,reason] of [
    [e=>e.data.points.length++,'table-shape'],[e=>e.data.groups[0].length=5,'invalid-group-size'],
    [e=>e.data.models[0].source_point_indices[1]=12,'invalid-group-model'],
    [e=>e.data.models[0].matrix[0][0]=0,'singular-projection'],
    [e=>e.data.models[0].maximum_error_px=4,'invalid-fit-counters'],
    [e=>e.run.entries.push(copy(e.run.entries[0])),'entry-group'],
    [e=>e.run.entries[0].methodKey='ORB','invalid-entry'],
    [e=>e.run.entries[0].polygons[0][0][0]=NaN,'invalid-polygon'],
    [e=>e.run.entries[0].polygons[0][0][0]=-1,'invalid-polygon'],
    [e=>e.run.entries[0].polygons[0]=[[100,100],[200,100],[110,110],[200,200],[100,200]],'invalid-hull'],
    [e=>e.run.entries[0].polygons[0]=[[50,0],[80,100],[0,40],[100,40],[20,100]],'degenerate-hull'],
    [e=>e.data.candidate_comparisons='18446744073709551616','invalid-comparisons']
  ]){
    const ex=example();mutate(ex);ex.sync();
    if(Number.isNaN(ex.run.entries[0].polygons[0][0][0]))ex.run.entries[0].polygons[0][0][0]=null;
    await conflict(ex,reason);
  }
});

test('fractional convex support counts integer centres inside the hull, not the bounding box',async()=>{
  const ex=example(4);
  ex.run.entries[0].polygons[0]=[[80.25,80.25],[83.75,80.25],[80.25,83.75]];
  ex.sync();const measured=(await summarize(ex)).branches.sparse;
  assert.equal(measured.source,6);
  assert.equal(measured.best.sourceHull,6);
  assert.equal(measured.best.balance,0.00015);
});

test('limits work before walking an unbounded group set',async()=>{
  const ex=example(5);ex.data.groups=Array(2049).fill(table('Uint32Array',6));
  await unknown(ex,'geometry-work-limit');
});

test('separates retained pairs from displayed pairs without inferring the cause',async()=>{
  const ex=example(14);
  ex.data.dense_count=10000;
  ex.data.dense_consistent_count=7000;
  ex.data.pairs.length=6006*4;
  ex.run.entries.pop();ex.run.cloneMaximum=1;ex.sync();
  const out=await summarize(ex);
  assert.equal(out.status,'measured');
  assert.equal(out.dense.unsampledLinks,994);
  assert.equal(out.pairsOutsideGroups,5994);
  assert.equal(out.groupedPairsWithoutEntry,6);
  assert.equal(out.branches.sift.groupedPairs,6);
  assert.equal(out.branches.sift.entryPairs,0);
  ex.data.pairs.length=6*4;
  await conflict(ex,'overcommitted-groups');
});

test('missing declarations and contradictory owner counters stay distinct',async()=>{
  const ex=example();ex.data.total_features=32;
  const out=await summarize(ex);
  assert.equal(out.sparse.featuresOutsideTable,20);
  ex.data.total_features=11;
  await conflict(ex,'invalid-feature-count');
  delete ex.data.total_features;
  ex.data.metadata.counts.detections=0;
  await conflict(ex,'invalid-stage-counters');
  delete ex.data.metadata.stageCache;
  await unknown(ex,'missing-stage-counters');
  delete ex.run.effectiveParams;await unknown(ex,'missing-recipe');
  const other=example(5);delete other.doc.scientificArrays;
  await unknown(other,'missing-archive-link');
});

// The large file is a size-only stub. Reading its contents or a NPZ is a bug.
test('oversized periodic ORB retains a reported alert separately from technical failure',async()=>{
  const ex=withReplay(example(4,true,['ORB','ORB']));
  ex.run.metrics.cache.stages.features=true;
  const out=await unknown(ex,'json-admission-limit');
  assert.equal(out.summaryOnly,true);
  assert.equal(out.summarySource,'resume-entries');
  assert.equal(out.alertWithoutPaste,true);
  assert.equal(out.entries,2);
  assert.equal(out.peakMethodVotes,1);
  assert.deepEqual(out.branches.sparse,{entries:2,entryPairs:12});
  assert.equal(out.reportedCache.stageHits,1);
  assert.deepEqual(ex.calls,[ex.run.files[0],ex.run.files[3]]);
  assert.equal(ex.largeReads,0);
  for(const key of ['groups','points','pairs','candidateComparisons','linkedEntries'])
    assert.equal(out[key],undefined);
  ex.run.status='error';
  assert.equal((await unknown(ex,'unfinished-run')).alertWithoutPaste,undefined);
});

test('a replay without entries reports no alert and never qualifies the detector',async()=>{
  const ex=withReplay(example(4,true,[]));delete ex.run.metrics;
  const out=await unknown(ex,'json-admission-limit');
  assert.equal(out.alertWithoutPaste,false);
  assert.equal(out.reportedCache.result,null);
  assert.equal(out.reportedCache.stageHits,undefined);
  ex.run.cloneMaximum=1;ex.run.positive=true;
  await conflict(ex,'unsupported-vote');
});

test('summary checks the recipe, source, replay, group ownership and completeness',async()=>{
  for(const [mutate,why] of [
    [e=>e.run.provenance.operation=DENSE,'wrong-provenance'],
    [e=>e.run.backend='auto','replay-identity'],
    [e=>e.replay.sourceSha256='b'.repeat(64),'replay-identity'],
    [e=>e.replay.pixelHash='c'.repeat(64),'replay-identity'],
    [e=>e.replay.entries[0].count++,'replay-disagreement'],
    [e=>e.run.positive=false,'replay-disagreement'],
    [e=>e.run.files.push('second-reprise.json'),'replay-link'],
    [e=>e.replay.entries[0].methodKey=e.run.entries[0].methodKey='SIFT','invalid-replay-entry'],
    [e=>e.replay.entries.push(e.run.entries[0])&&e.run.entries.push(e.run.entries[0]),'invalid-replay-entry'],
    [e=>e.run.cloneMaximum=2,'unsupported-vote']
  ]){
    const ex=withReplay(example(4,true));mutate(ex);
    const out=await conflict(ex,why);
    assert.equal(out.alertWithoutPaste,undefined);
  }
  const ex=withReplay(example(4,true));ex.artifacts.get=async path=>{
    if(path===ex.run.files[0])return new class extends Blob{get size(){return 42195948;}}();
    return new class extends Blob{get size(){return 8*1024**2+1;}}();
  };
  assert.equal((await unknown(ex,'unavailable-replay')).alertWithoutPaste,undefined);
});

test('dense replay links only within a single entry and never reconstructs native passes',async()=>{
  const ex=example(14);
  ex.run.entries[0].polygons[0]=box(10,700,25);
  ex.run.entries[1].polygons[1]=box(700,20,25);
  ex.run.metrics.cache.field=true;
  ex.run.metrics.fieldExecutions[1].reusedField=true;
  let out=await unknown(withReplay(ex),'json-admission-limit');
  assert.equal(out.linkedEntries,0);
  assert.equal(out.reportedCache.reusedFields,1);
  assert.equal(out.dense,undefined);
  assert.equal(out.branches.sift.best,undefined);
  assert.equal(out.branches.zernike.hullSha256,undefined);
  ex.replay.entries[1].polygons[1]=ex.run.entries[1].polygons[1]=target();
  out=await unknown(ex,'json-admission-limit');
  assert.equal(out.linkedEntries,1);
  assert.equal(out.branches.sift.linked,1);
});

test('geometry work limit never turns a partial contact count into zero',async()=>{
  const ex=example(4,false,Array(9).fill('ORB'));
  for(const e of ex.run.entries)e.polygons=[box(0,0,1000),target()];
  ex.sync();
  const out=await unknown(withReplay(ex,0),'geometry-work-limit');
  assert.equal(out.contact,'work-limit');
  assert.equal(out.positive,true);
  assert.equal(out.entries,9);
  assert.equal(out.linkedEntries,undefined);
  assert.equal(out.branches.sparse.linked,undefined);
});

test('normal-sized evidence keeps full checks even when the replay is available',async()=>{
  const ex=withReplay(example(14),0);
  const out=await summarize(ex);
  assert.equal(out.status,'measured');
  assert.equal(out.summaryOnly,undefined);
  assert.deepEqual(ex.calls,[ex.run.files[0]]);
  ex.doc.effectiveParams.flip=true;
  await conflict(ex,'export-identity');
});
