import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {deflateSync} from 'node:zlib';
import {createScientific,createRasterDiff,pairEvidence,inspectPng,comparePng,unfilterRow} from './scientific.mjs';

const ref={id:'a',mode:'cpu',actual:'cpu',inputSha256:'7'.repeat(64),operation:'test',
  variant:'one',domain:{scope:'full',index:0},params:{x:1,y:[2]},model:null};
const out={...ref,id:'b',mode:'webgpu',actual:'webgpu',params:{y:[2],x:1}};
test('Pair only distinct runs over the same source, model, parameters, variant and domain',()=>{
  assert.equal(pairEvidence(ref,out).status,'comparable');
  assert.equal(pairEvidence(ref,{...out,actual:'cpu'}).sameBackend,true);
  for(const delta of [{partial:true},{stale:true},{id:'a'},{actual:null},{params:{x:1}},
    {operation:'other'},{variant:'two'},{inputSha256:'4'.repeat(64)},{domain:{scope:'roi'}},
    {model:'v1'},{model:undefined},{params:{x:NaN}},{params:undefined},{complete:false}])
    assert.equal(pairEvidence(ref,{...out,...delta}).scientific,'INCONCLUSIVE');
});

test('Cannot drop a failed, repeated, incomplete or misaligned block',()=>{
  const c=createScientific({type:'integer',count:3});
  c.add(0,[1],[1]);
  assert.throws(()=>c.add(0,[1],[1]));
  assert.throws(()=>c.add(1,[2,3],[2,3]));
  assert.equal(c.finish().scientific,'INCONCLUSIVE');
  const d=createScientific({type:'mask',count:2});d.add(0,[1],[255]);
  assert.equal(d.finish().scientific,'INCONCLUSIVE');
  assert.throws(()=>d.add(1,[0],[0]));
  assert.throws(()=>createScientific({type:'mask',count:1}).add(0,[2],[0]));
  assert.throws(()=>createScientific({type:'probability',count:1}));
  assert.throws(()=>createScientific({type:'integer',count:1,tolerance:1}));
});

function summary(type,a,b,opts={}){
  const c=createScientific({type,count:a.length,tolerance:0,...opts});
  c.add(0,a,b);return c.finish();
}
test('Non-finite samples are counted separately and cannot disappear from the verdict',()=>{
  const c=createScientific({type:'float64',count:4,tolerance:0});
  c.add(0,[1,2],[Infinity,0]);c.add(2,[1,1],[NaN,-Infinity]);
  const m=c.finish();
  assert.equal(m.scientific,'FAILED_NUMERICAL');
  assert.deepEqual(m.invalid.candidate,{nan:1,inf:2});
  assert.equal(summary('float64',[NaN],[1]).scientific,'INCONCLUSIVE');
});
test('Decisions, ULP, masks and ground truth remain distinct',()=>{
  const c=createScientific({type:'probability',count:4,tolerance:1e-3,thresholds:[.5]});
  c.add(0,[.1,.4999],[.1,.5001],[0,1]);c.add(2,[.7,.3],[.7,.3],[1,0]);
  const v=c.finish();
  assert.ok(v.withinTolerance&&!v.agrees);
  assert.equal(v.decisionChanges,1);
  assert.equal(v.thresholds[.5].candidate.mcc,1);
  assert.equal(v.thresholds[.5].reference.fn,1);
  const m=summary('mask',[0,255,1,1],[0,1,0,1]).thresholds[.5].agreement;
  assert.equal(m.dice,.8);assert.equal(m.iou,2/3);
  assert.equal(summary('float32',[-1,0],[-1-2**-23,2**-149]).maxULP,1);
  assert.equal(summary('float32',[0],[2**-149]).zeroMismatches,1);
  assert.throws(()=>summary('float32',[.1],[0]));
});
test('Histogram mass, circular phase and cosine use their own scales',()=>{
  assert.equal(summary('histogram',[0,2],[1,1]).totalVariation,.5);
  assert.equal(summary('histogram',[1,2],[1,1]).totalVariation,null);
  assert.equal(summary('descriptor',[1,0],[0,1]).cosine,0);
  assert.equal(summary('descriptor',[0,0],[0,1]).cosine,null);
  assert.ok(Math.abs(summary('phase',[Math.PI-.01],[-Math.PI+.01]).maxAbs-.02)<1e-12);
});
test('SSIM and exact pixel counters are invariant to strip boundaries, including alpha',()=>{
  const n=9*10*4,a=Uint8Array.from({length:n},(_,i)=>i),b=a.slice();
  b[8*4]++;b[n-1]--;
  const all=createRasterDiff(9,10,4);all.add(0,a,b);
  const d=createRasterDiff(9,10,4);
  for(let y=0;y<10;y++)d.add(y,a.subarray(36*y,36*y+36),b.subarray(36*y,36*y+36));
  const m=d.finish();assert.deepEqual(m,all.finish());
  assert.equal(m.changedPixels,2);assert.equal(m.alphaChanged,1);
  assert.deepEqual(m.bounds,[8,0,9,10]);assert.deepEqual(m.maxXY,[8,0]);
  assert.equal(m.mae,1/270);assert.equal(m.rmse,Math.sqrt(1/270));
  assert.ok(m.ssim<1&&m.ssim>.99);
  const mono=createRasterDiff(1,1,1);mono.add(0,Uint8Array.of(0),Uint8Array.of(255));
  const x=mono.finish();assert.equal(x.psnrDb,0);assert.ok(Math.abs(x.ssim-1/10001)<1e-12);
  assert.equal(createRasterDiff(1,1).finish().scientific,'INCONCLUSIVE');
});
test('All PNG predictors handle row starts and use the reconstructed left sample',()=>{
  for(const [filter,input] of [[0,[10,20,30]],[1,[10,10,10]],[2,[9,8,7]],[3,[10,9,9]],[4,[9,8,7]]]){
    const row=Uint8Array.from(input);
    unfilterRow(row,Uint8Array.of(1,12,23),1,filter);
    assert.deepEqual(Array.from(row),[10,20,30]);
  }
  assert.throws(()=>unfilterRow(new Uint8Array(1),new Uint8Array(1),1,5));
});

// Binary format unit vectors only. No fixture files, rendering or external I/O.
function bytes32(x){return Uint8Array.of(x>>>24,x>>>16,x>>>8,x)}
function chunk(name,payload=[]){
  const raw=Uint8Array.from([...Buffer.from(name),...payload]);
  let state=-1;
  for(const b of raw){
    state^=b;
    for(let i=0;i<8;i++)state=(state>>>1)^((state&1)?0xedb88320:0);
  }
  return [bytes32(payload.length),raw,bytes32(~state)];
}
function packet(data,depth=8,width=2){
  const stream=deflateSync(Uint8Array.from(data));
  return new Blob([Uint8Array.of(137,80,78,71,13,10,26,10),
    ...chunk('IHDR',[...bytes32(width),...bytes32(1),depth,0,0,0,0]),
    ...chunk('IDAT',stream.subarray(0,3)),...chunk('IDAT',stream.subarray(3)),...chunk('IEND')]);
}
test('Reject truncated, malformed, excess, invalid CRC and overprecision packets',async()=>{
  const bytes=new Uint8Array(await packet([0,5,7]).arrayBuffer());bytes[30]^=1;
  for(const file of [new Blob([bytes]),packet([0,5]),packet([0,5,7,9]),packet([5,5,7]),
    packet([0,5,7],16),packet([0,5,7]).slice(0,-1)])
    await assert.rejects(inspectPng(file));
});
test('An identical file from the current build cannot qualify a result',async()=>{
  const file=packet([0,5,7]),png=await inspectPng(file);
  assert.equal(png.hash,createHash('sha256').update(new Uint8Array(await file.arrayBuffer())).digest('hex'));
  assert.equal(png.sampleSha256,createHash('sha256').update(Uint8Array.of(5,7)).digest('hex'));
  assert.equal((await inspectPng(packet([1,5,2]))).sampleSha256,png.sampleSha256);
  const r={...ref,file,png},c={...out,file:packet([0,5,7])};
  const a=await comparePng(r,c);
  assert.equal(a.status,'identical-file');assert.equal(a.scientific,'INCONCLUSIVE');
  assert.equal((await comparePng(r,{...c,file})).status,'inconclusive');
  assert.equal((await comparePng(r,{...c,hash:'0'.repeat(64)})).reason,'stale-export');
  const independent={...r,role:'qualified-web'};
  const contract={...ref,...png,type:'png-exact',version:'1',referenceId:ref.id,
    referenceSha256:png.hash,referenceRole:'qualified-web'};
  const cmp=(v,policy=contract)=>comparePng(independent,{...c,file:packet(v)},policy);
  assert.equal((await cmp([1,5,2])).status,'exact-pixels');
  assert.equal((await cmp([1,5,2])).scientific,'PASSED');
  assert.equal((await cmp([1,5,1])).scientific,'FAILED_NUMERICAL');
  assert.equal((await cmp([1,5,2],{...contract,model:'other'})).scientific,'INCONCLUSIVE');
  assert.equal((await cmp([1,5,2],{...contract,version:''})).scientific,'INCONCLUSIVE');
  const narrow={...out,file:packet([0,1],8,1)};
  assert.equal((await comparePng(independent,narrow,contract)).scientific,'FAILED_NUMERICAL');
  assert.equal((await comparePng(r,narrow)).scientific,'INCONCLUSIVE');
});

test('Different auxiliary sources never form a comparable pair',()=>{
  const a={...ref,operation:'comparison.image'}, b={...out,operation:a.operation};
  assert.equal(pairEvidence(a,b).scientific,'INCONCLUSIVE');
  const auxiliarySha256='a'.repeat(64);
  assert.equal(pairEvidence({...a,auxiliarySha256},{...b,auxiliarySha256}).status,'comparable');
  assert.equal(pairEvidence({...a,auxiliarySha256},{...b,auxiliarySha256:'b'.repeat(64)}).scientific,'INCONCLUSIVE');
});

test('Constant-map evidence is separate from tolerance and decision counts',()=>{
  const v=summary('probability',[.4,.4001],[.4,.4],{thresholds:[.5],tolerance:.001});
  assert.equal(v.agrees,true);
  assert.deepEqual(v.referenceRange,[.4,.4001]);
  assert.equal(v.referenceConstant,false);
  assert.equal(v.candidateConstant,true);
  assert.equal(summary('probability',[.2],[.2]).candidateConstant,false);
});
