// Artificial scalar samples only. No product, network, weights or image content.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createOutputComparison, OUTPUT_CONTRACT, OUTPUT_REPORT} from './outputs/compare.mjs';

const sha = data => createHash('sha256').update(data).digest('hex');
const fp = values => Float32Array.from(values);
const fields = ['map','confidence'];
// Independent little-endian fixture encoder. The comparator hashes the bytes
// of the subviews directly, including negative zero and any NaN payload bits.
function fingerprint(typed) {
  const b = Buffer.alloc(4*typed.length);
  typed.forEach((v,i) => b.writeFloatLE(v,4*i));
  return sha(b);
}

function fixture() {
  const rule = () => ({range:'unit',tolerance:.001,thresholds:[.5,.75]});
  const contract = {schema:OUTPUT_CONTRACT,variantSha256:sha('method-v3'),variants:{},
    map:rule(),confidence:rule(),score:rule()};
  const spec = {contract}, values = {};
  for (const side of ['reference','candidate']) {
    const variant = {modelSha256:sha('weights-'+side),graphSha256:sha('graph-'+side)};
    contract.variants[side] = variant;
    spec[side] = {role:'current',runSha256:sha('run-'+side),...variant,
      variantSha256:contract.variantSha256, inputSha256:sha('source'),rgbSha256:sha('decoded'),
      domainSha256:sha('grid'),noiseprintPpSha256:sha('residual'),
      preprocessingSha256:sha('pre'),postprocessingSha256:sha('post'),
      width:3,height:2,hashes:{},score:.5};
    values[side] = {map:fp([0,.25,.5,.75,.9,1]),confidence:fp([1,.25,.375,.5,.875,.125])};
  }
  function bind() {
    for (const side in values) for (const k of fields) spec[side].hashes[k] = fingerprint(values[side][k]);
  }
  bind();
  return {spec,values,bind};
}

function feed(c, values, n=6) {
  for (let i=0;i<6;i+=n) for (const k of fields) {
    const a=values.reference[k].subarray(i,i+n), b=values.candidate[k].subarray(i,i+n);
    c.add(k,i,a,b);
  }
  return c.finish();
}
async function run({spec,values}, n=6) {
  return feed(await createOutputComparison(spec),values,n);
}

test('Both little-endian hashes, two grids and one FP64 score are accounted for separately',async()=>{
  const f = fixture();
  const r = await run(f);
  assert.equal(r.schema,OUTPUT_REPORT);
  assert.equal(r.summary.status,'AGREEMENT');
  assert.equal(r.summary.exitCode,0);
  assert.equal(r.summary.reviewRequired,false);
  assert.deepEqual(r.summary.issues,[]);
  for (const k of fields) {
    const o = r.outputs[k];
    assert.equal(o.used,6);
    assert.deepEqual(o.hashes,{reference:f.spec.reference.hashes[k],candidate:f.spec.candidate.hashes[k]});
    assert.equal(o.bitwiseEqual,true);
    assert.equal(o.metrics.type,'float32');
    assert.equal(o.metrics.maxULP,0);
    assert.equal(o.metrics.thresholds[.5].reference,null);
    assert.equal(o.metrics.thresholds[.5].candidate,null);
  }
  assert.equal(r.outputs.score.metrics.type,'float64');
  assert.equal(r.outputs.score.metrics.count,1);
  assert.equal(r.usage.deployment,'NOT_ASSESSED');
  assert.equal(r.usage.acceleration,'NOT_ASSESSED');
  assert.equal(r.usage.referenceIndependenceVerified,false);
  assert.deepEqual(JSON.parse(JSON.stringify(r)),r);
  for (const size of [1,2,4,5]) assert.deepEqual(await run(f,size),r);
});

test('Historical maximum, mean, strict exceedances and inclusive cut counts match direct sums',async()=>{
  const f=fixture(), n=37*11;
  for (const side of ['reference','candidate']) {
    Object.assign(f.spec[side],{width:37,height:11});
    for (const k of fields) {
      const shift=k==='map'?0:5, changed=side==='candidate'?1:0;
      f.values[side][k]=Float32Array.from({length:n},(_,i)=>
        ((i*113+shift)%1023 + changed*((i%13===0)?1:0))/1024);
    }
  }
  f.values.reference.map[53]=.5;
  f.values.candidate.map[53]=.5-2**-10;
  f.values.reference.confidence[100]=.75;
  f.values.candidate.confidence[100]=.74;
  f.bind();
  let baseline;
  for (const size of [n,1,7,37,127]) {
    const c=await createOutputComparison(f.spec);
    for (const k of fields) for (let i=0;i<n;i+=size) {
      c.add(k,i,f.values.reference[k].subarray(i,i+size),f.values.candidate[k].subarray(i,i+size));
    }
    const r=c.finish();
    if (!baseline) baseline=r;
    else assert.deepEqual(r,baseline);
    for (const k of fields) {
      const x=f.values.reference[k],y=f.values.candidate[k], m=r.outputs[k].metrics;
      const errors=Array.from(x,(a,i)=>Math.abs(a-y[i]));
      assert.equal(m.maxAbs,Math.max(...errors));
      assert.equal(m.mae,errors.reduce((s,v)=>s+v,0)/n);
      assert.equal(m.overTolerance,errors.filter(v=>v>.001).length);
      for (const t of [.5,.75]) {
        assert.equal(m.thresholds[t].changed,x.filter((a,i)=>(a>=t)!==(y[i]>=t)).length);
      }
      errors.sort((a,b)=>a-b);
      for(const q of [95,99]) {
        const [lo,hi]=m['p'+q+'Bounds'],exact=errors[Math.ceil(n*q/100)-1];
        assert.ok(lo<=exact && exact<=hi);
      }
    }
  }
});

test('ULP and sub-tolerance decision changes survive between blocks and at the FP64 photo boundary',async()=>{
  const f=fixture();
  f.values.candidate.map[2] = .5-2**-25;
  f.values.candidate.confidence[3] = .5-2**-25;
  f.spec.candidate.score = .5-2**-54;
  assert.equal(Math.fround(f.spec.candidate.score),.5);
  f.bind();
  const r=await run(f,2), m=r.outputs.map.metrics;
  assert.equal(r.summary.status,'DIFFERENCE');
  assert.equal(r.summary.fidelity,'PASSED');
  assert.equal(r.summary.decisions,'CHANGED');
  assert.equal(r.summary.exitCode,2);
  assert.equal(m.maxULP,1);
  assert.deepEqual(m.maxXY,[2,0]);
  assert.equal(m.overTolerance,0);
  assert.equal(m.thresholds[.5].agreement.fn,1);
  assert.equal(m.thresholds[.5].withinToleranceChanges,1);
  assert.deepEqual(m.thresholds[.5].firstChanged,{index:2,xy:[2,0],reference:true,candidate:false});
  assert.deepEqual(r.outputs.confidence.metrics.thresholds[.5].firstChanged.xy,[0,1]);
  assert.equal(r.outputs.score.metrics.maxAbs,2**-54);
  assert.equal(r.outputs.score.metrics.thresholds[.5].firstChanged.xy,null);
  assert.equal(r.outputs.score.metrics.decisionChanges,1);
});

test('A strict error and inclusive thresholds count different units',async()=>{
  const f=fixture();
  f.values.candidate.map[3]=0;
  f.values.candidate.map[4]=.875;
  f.spec.contract.map.tolerance=.75;
  f.bind();
  let r=await run(f,2), m=r.outputs.map.metrics;
  assert.equal(m.withinTolerance,true);
  assert.equal(m.decisionChanges,2);
  assert.equal(m.changedSamples,1);
  assert.equal(m.thresholds[.75].changed,1);
  assert.equal(m.thresholds[.5].changed,1);
  assert.equal(m.thresholds[.75].agreement.iou,2/3);
  assert.equal(m.firstOverTolerance,null);
  f.spec.contract.map.tolerance=.125;
  r=await run(f,3);
  assert.equal(r.summary.fidelity,'FAILED_NUMERICAL');
  assert.deepEqual(r.outputs.map.metrics.firstOverTolerance,{index:3,xy:[0,1]});
  assert.equal(r.outputs.map.metrics.thresholds[.5].withinToleranceChanges,0);
  f.values.candidate.map[3]=.9375;
  f.bind();
  r=await run(f,2);
  assert.equal(r.summary.fidelity,'FAILED_NUMERICAL');
  assert.equal(r.summary.decisions,'UNCHANGED');
  assert.equal(r.summary.status,'DIFFERENCE');
});

test('Borrowed subviews can be reused immediately. Bitwise equality is stronger than numerical agreement',async()=>{
  const f=fixture();
  f.values.candidate.map[0]=-0;
  f.bind();
  const c=await createOutputComparison(f.spec);
  const buffer=new Float32Array(10).fill(777);
  const x=buffer.subarray(2,4),y=buffer.subarray(6,8);
  for (const field of fields) for (let i=0;i<6;i+=2) {
    x.set(f.values.reference[field].subarray(i,i+2));
    y.set(f.values.candidate[field].subarray(i,i+2));
    c.add(field,i,x,y);
    buffer.fill(NaN);
  }
  const r=c.finish();
  assert.equal(r.summary.status,'AGREEMENT');
  assert.equal(r.outputs.map.bitwiseEqual,false);
  assert.equal(r.outputs.map.metrics.maxAbs,0);
  assert.equal(r.outputs.map.hashes.candidate,f.spec.candidate.hashes.map);
  assert.throws(()=>c.finish(),/closed/);
  assert.throws(()=>c.add('map',0,x,y),/closed/);
});

test('Invalid values retain both sides and native coordinates, never a partial average',async()=>{
  const f=fixture();
  f.values.reference.map[1]=NaN;
  f.values.reference.map[3]=Infinity;
  f.values.candidate.map[2]=-Infinity;
  f.values.candidate.map[5]=1.25;
  f.spec.candidate.score=NaN;
  f.bind();
  const r=await run(f,2), m=r.outputs.map;
  assert.equal(r.summary.status,'INCONCLUSIVE');
  assert.equal(m.fidelity,'INCONCLUSIVE');
  assert.equal(m.metrics,null);
  assert.equal(m.invalid.reference.nan,1);
  assert.equal(m.invalid.reference.positiveInfinity,1);
  assert.equal(m.invalid.candidate.negativeInfinity,1);
  assert.equal(m.invalid.candidate.outOfRange,1);
  assert.deepEqual(m.invalid.candidate.first.xy,[2,0]);
  assert.equal(r.outputs.score.fidelity,'FAILED_NUMERICAL');
  assert.equal(r.candidate.score,null);
  assert.deepEqual(r,JSON.parse(JSON.stringify(r)));
});

test('A verified invalid candidate fails. An invalid reference never proves a difference',async()=>{
  for (const side of ['reference','candidate']) for (const key of ['score',...fields]) {
    const f=fixture();
    if (key==='score') f.spec[side].score=-Infinity;
    else f.values[side][key][4]=NaN;
    f.bind();
    const r=await run(f,1);
    assert.equal(r.summary.fidelity,side==='reference'?'INCONCLUSIVE':'FAILED_NUMERICAL');
    assert.equal(r.summary.decisions,'INCONCLUSIVE');
    assert.equal(r.summary.exitCode,2);
  }
  const f=fixture();
  f.values.candidate.confidence[3]=-.2;
  f.bind();
  assert.equal((await run(f)).summary.fidelity,'FAILED_NUMERICAL');
  f.spec.contract.confidence.range='finite';
  assert.equal((await run(f)).outputs.confidence.metrics.normalized,false);
  f.spec.reference.score=0;
  f.spec.candidate.score=Number.MIN_VALUE;
  assert.equal((await run(f)).outputs.score.metrics.rmse,Number.MIN_VALUE);
});

test('Constant maps require review without inventing a detection policy',async()=>{
  const f=fixture();
  for (const side of ['reference','candidate']) f.values[side].confidence.fill(.25);
  f.bind();
  const r=await run(f);
  assert.deepEqual(r.summary.constantMaps,['confidence.reference','confidence.candidate']);
  assert.equal(r.summary.reviewRequired,true);
  assert.equal(r.summary.status,'AGREEMENT');
  assert.equal(r.outputs.confidence.metrics.thresholds[.5].agreement.iou,null);
});

test('A stream that does not match its pin cannot establish a numerical verdict',async()=>{
  const f=fixture();
  f.values.candidate.map[4]=.25;
  const r=await run(f,3);
  assert.equal(r.summary.status,'INCONCLUSIVE');
  assert.equal(r.outputs.map.metrics,null);
  assert.deepEqual(r.summary.issues,['map.candidate.hash-mismatch']);
  assert.equal(r.outputs.confidence.fidelity,'PASSED');
  assert.equal(r.summary.exitCode,2);
});

test('Unmatched dimensions, encodings, domains, residuals or undeclared executables need no stream reads',async()=>{
  const noHash=()=>{throw Error('unexpected stream')};
  for (const key of ['width','height','inputSha256','rgbSha256','domainSha256','variantSha256',
                    'noiseprintPpSha256','preprocessingSha256','postprocessingSha256',
                    'modelSha256','graphSha256','runSha256']) {
    const {spec}=fixture();
    spec.candidate[key]=key==='runSha256'?spec.reference.runSha256:
      ['width','height'].includes(key)?10:sha('other');
    const c=await createOutputComparison(spec,{hashFactory:noHash});
    assert.equal(c.comparable,false,key);
    assert.ok(c.issues.length);
    assert.throws(()=>c.add('map',0,fp([1]),fp([2])),/unmatched/);
    const r=c.finish();
    assert.equal(r.summary.status,'INCONCLUSIVE');
    assert.equal(r.outputs.score,null);
  }
});

test('Both external roles require independent documentation. A current pair does not verify its source',async()=>{
  for (const role of ['qualified-web','native']) {
    const f=fixture();
    f.spec.reference.role=role;
    await assert.rejects(createOutputComparison(f.spec),RangeError);
    f.spec.reference.evidenceSha256=f.spec.candidate.hashes.map;
    assert.equal((await createOutputComparison(f.spec)).comparable,false);
    f.spec.reference.evidenceSha256=sha('independent-record');
    const r=await run(f);
    assert.equal(r.summary.status,'AGREEMENT');
    assert.equal(r.usage.referenceIndependenceVerified,false);
    assert.equal(r.reference.role,role);
  }
});

test('Fixed tolerances and provenance are detached before asynchronous hash initialization',async()=>{
  const f=fixture();
  f.values.candidate.map[1]=.375;
  f.bind();
  let hashCount=0;
  const promise=createOutputComparison(f.spec,{hashFactory:async()=>{hashCount++; return createHash('sha256')}});
  f.spec.contract.map.tolerance=1;
  f.spec.contract.map.thresholds[0]=.9;
  f.spec.candidate.hashes.map=sha('stale');
  const r=feed(await promise,f.values);
  assert.equal(hashCount,4);
  assert.equal(r.summary.fidelity,'FAILED_NUMERICAL');
  assert.equal(r.contract.map.tolerance,.001);
  assert.equal(r.contract.map.thresholds[0],.5);
  const reused=createHash('sha256');
  await assert.rejects(createOutputComparison(f.spec,{hashFactory:()=>reused}),/hash-provider/);
});

test('Missing, duplicate, reordered, wrong-type or aliased blocks cannot be patched over',async()=>{
  const f=fixture();
  const partial=await createOutputComparison(f.spec);
  partial.add('map',0,fp([0,.25,.5]),fp([0,.25,.5]));
  const short=partial.finish();
  assert.equal(short.summary.status,'INCONCLUSIVE');
  assert.deepEqual(short.outputs.map.firstMissing,{index:3,xy:[0,1]});
  for (const args of [
    ['map',0,fp([1]),fp([1])],['map',2,fp([1]),fp([1])],['map',1,fp([]),fp([])],
    ['confidence',1,fp([1]),fp([1])],['map',1,fp([1]),fp([1,2])],
    ['map',1,fp([1]),Float64Array.of(1)],['map',1,f.values.reference.map,f.values.reference.map],
    ['map',1,new Float32Array(6),new Float32Array(6)],['score',0,fp([0]),fp([0])]
  ]) {
    const c=await createOutputComparison(f.spec);
    c.add('map',0,fp([0]),fp([0]));
    assert.throws(()=>c.add(...args),RangeError);
    assert.throws(()=>c.add('map',1,fp([.25]),fp([.25])),/closed/);
    const result=c.finish();
    assert.equal(result.summary.status,'INCONCLUSIVE');
    if(args[0]==='map')assert.equal(result.summary.blockFault.expected.index,1);
  }
});

test('No fallback for an absent score, unidentified program, implicit threshold, units or extra settings',async()=>{
  const edits=[
    v=>delete v.reference.score, v=>v.reference.score='0.5', v=>v.contract.map.tolerance=Infinity,
    v=>v.contract.confidence.thresholds=[], v=>v.contract.score.thresholds=[.5,.5],
    v=>v.contract.score.thresholds=[-1], v=>delete v.contract.map.range,
    v=>v.candidate.backend='webgpu', v=>v.reference.inputSha256='name',
    v=>delete v.contract.variants.reference.graphSha256, v=>v.candidate.width=1.5,
    v=>v.candidate.role='native', v=>v.contract.variantSha256='x',
    v=>v.reference.height=Number.MAX_SAFE_INTEGER, v=>v.contract.score.thresholds=[NaN],
    v=>v.contract.confidence.thresholds=new Array(1)
  ];
  for (const edit of edits) {
    const {spec}=fixture(); edit(spec);
    await assert.rejects(createOutputComparison(spec),RangeError);
  }
});
