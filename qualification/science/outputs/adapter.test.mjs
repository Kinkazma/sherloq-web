import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {compareOutputResults,createMemoryOutputResult} from './adapter.mjs';

const hash=value=>createHash('sha256').update(value).digest('hex');
function hashField(values){
  const bytes=new DataView(new ArrayBuffer(4*values.length));
  values.forEach((v,i)=>bytes.setFloat32(4*i,v,true));
  return hash(new Uint8Array(bytes.buffer));
}
const values=()=>({width:3,height:2,score:.6,
  map:Float32Array.of(.1,.4999,.6,.74,.1,.4999),
  confidence:Float32Array.of(.5,.2,.3,.4,.6,.7)});

function pair(left=values(),right=values()){
  const releases=[];
  const variantSha256=hash('joint definition');
  function side(kind,input){
    const graphSha256=hash(kind+' graph'),rgbSha256=hash('RGB');
    const descriptor={role:'current',variantSha256,graphSha256,modelSha256:hash(kind+' model'),
      runSha256:hash(kind+' run'),inputSha256:hash('source'),rgbSha256,
      noiseprintPpSha256:hash('attested residual'),domainSha256:hash('whole'),
      preprocessingSha256:hash('before'),postprocessingSha256:hash('after'),
      width:input.width,height:input.height,hashes:{map:hashField(input.map),confidence:hashField(input.confidence)}};
    const result=createMemoryOutputResult(input);
    result.data.metadata={imgsize:[input.height,input.width],model:'mock',modelVersion:1,graphSha256,
      coordinateSpace:'source-pixels',rgbDivisor:256};
    result.provenance={truforV3:{id:'mock',version:1,graphSha256}};
    result.metrics={execution:{rgb8Sha256:rgbSha256,graphVerifiedSha256:graphSha256,outputResidualBitwiseEqual:true}};
    const close=result.release;
    result.release=async()=>{await Promise.resolve();close();releases.push(kind)};
    return {descriptor,result};
  }
  const reference=side('reference',left),candidate=side('candidate',right);
  const identity=({descriptor:{graphSha256,modelSha256}})=>({graphSha256,modelSha256});
  const rule=()=>({tolerance:.001,thresholds:[.5,.75],range:'unit'});
  const contract={schema:'sherloq.trufor-v3-comparison/1',variantSha256,
    variants:{reference:identity(reference),candidate:identity(candidate)},
    map:rule(),confidence:rule(),score:rule()};
  return {contract,reference,candidate,blockElements:4,releases};
}

function observe(side,name,handler){
  const data=side.result.data,f=data[name];
  data[name]={...f,readInto:(...args)=>handler(f.readInto.bind(f),...args)};
}
const closed=p=>assert.deepEqual([...p.releases].sort(),['candidate','reference']);

test('Reads element offsets, reuses only two buffers and closes both asynchronous results',async()=>{
  const p=pair(),trace=[],buffers=new Set();
  for(const name of ['map','confidence'])for(const kind of ['reference','candidate']){
    observe(p[kind],name,(read,window,offset,options)=>{
      assert.ok(window instanceof Float32Array);
      trace.push([name,kind,offset,window.length]);
      buffers.add(window.buffer);
      return read(window,offset,options);
    });
  }
  const report=await compareOutputResults(p);
  assert.equal(report.summary.status,'AGREEMENT');
  assert.equal(report.summary.exitCode,0);
  assert.equal(report.outputs.map.hashes.reference,p.reference.descriptor.hashes.map);
  assert.equal(buffers.size,2);
  assert.deepEqual(trace,['map','confidence'].flatMap(name=>[[0,4],[4,2]].flatMap(([offset,n])=>
    ['reference','candidate'].map(kind=>[name,kind,offset,n]))));
  closed(p);
  await assert.rejects(p.reference.result.data.map.readInto(new Float32Array(1)),RangeError);
});

test('The actual score and fields can change decisions within tolerance',async()=>{
  const b=values();b.map[1]=.5001;b.score=.5001;
  const p=pair({...values(),score:.4999},b);
  const {summary,outputs}=await compareOutputResults(p);
  assert.equal(summary.fidelity,'PASSED');
  assert.equal(summary.status,'DIFFERENCE');
  assert.equal(outputs.map.decisions,'CHANGED');
  assert.equal(outputs.confidence.decisions,'UNCHANGED');
  assert.equal(outputs.score.decisions,'CHANGED');
  assert.equal(summary.exitCode,2);
  closed(p);
});

test('Discordant runs, native geometry or residuals skip field reads and leave no positive verdict',async()=>{
  const same=pair(),residual=pair(),domain=pair(),graph=pair();
  same.candidate.descriptor.runSha256=same.reference.descriptor.runSha256;
  residual.candidate.descriptor.noiseprintPpSha256=hash('other');
  domain.reference.descriptor.domainSha256=hash('other');
  graph.contract.variants.reference.graphSha256=hash('other');
  for(const p of [same,residual,domain,graph,pair(undefined,{...values(),width:2,height:3})]){
    for(const side of [p.reference,p.candidate])for(const field of ['map','confidence'])
      observe(side,field,()=>assert.fail('read before pairing'));
    const {summary}=await compareOutputResults(p);
    assert.equal(summary.status,'INCONCLUSIVE');assert.equal(summary.exitCode,2);
    closed(p);
  }
});

test('Rejects stale metadata, unsupported forms and invalid block sizes before reading',async()=>{
  for(const change of [
    p=>{p.contract.schema='sherloq.trufor-v3-comparison/2'},
    p=>{p.candidate.result.partial=true},
    p=>{p.candidate.descriptor.score=.4},
    p=>{p.candidate.descriptor.width=2},
    p=>{p.reference.result.data.metadata.imgsize=[3,2]},
    p=>{p.reference.result.data.metadata.rgbDivisor=255},
    p=>{p.candidate.result.data.metadata.coordinateSpace='crop'},
    p=>{p.reference.result.data.metadata.modelVersion=2},
    p=>{p.reference.result.provenance.truforV3.graphSha256=hash('other')},
    p=>{p.candidate.result.metrics.execution.rgb8Sha256=hash('other')},
    p=>{p.candidate.result.metrics.execution.outputResidualBitwiseEqual=false},
    ...[0,-1,.5,NaN,262145].map(n=>p=>{p.blockElements=n}),
    ...[{byteLength:6},{length:4},{channels:2},{elementType:'Float64Array'},{readInto:null}]
      .map(delta=>p=>{const d=p.reference.result.data;d.confidence={...d.confidence,...delta}})
  ]){
    const p=pair();change(p);
    observe(p.candidate,'map',()=>assert.fail('unexpected read'));
    await assert.rejects(compareOutputResults(p),RangeError);
    closed(p);
  }
});

test('Rejects reused results, aliased fields and overlapping memory, permits disjoint views',async()=>{
  const a=pair();
  await assert.rejects(compareOutputResults({...a,candidate:a.reference}),RangeError);
  assert.deepEqual(a.releases,['reference']);
  await a.candidate.result.release();
  const b=pair();b.candidate.result.data.map=b.reference.result.data.map;
  await assert.rejects(compareOutputResults(b),RangeError);closed(b);
  const buffer=new Float32Array(12);
  for(const offset of [2,6]){
    buffer.set(values().map,0);buffer.set(values().map,offset);
    const p=pair({...values(),map:buffer.subarray(0,6)},{...values(),map:buffer.subarray(offset,offset+6)});
    if(offset===2)await assert.rejects(compareOutputResults(p),RangeError);
    else assert.equal((await compareOutputResults(p)).summary.exitCode,0);
    closed(p);
  }
});

test('Missing last write cannot inherit matching previous values, and reordered bytes cannot pass',async()=>{
  for(const fault of ['short','stale','wrong-window']){
    const p=pair();
    observe(p.candidate,'map',async(read,target,offset,options)=>{
      if(offset===0)return read(target,offset,options);
      if(fault==='short')return target;
      if(fault==='stale')return read(target,2,options);
      return new Float32Array(target.length);
    });
    if(fault==='wrong-window')await assert.rejects(compareOutputResults(p),RangeError);
    else assert.equal((await compareOutputResults(p)).summary.exitCode,2);
    closed(p);
  }
});

test('Aborts before initiation and directly after a reader that ignores cancellation',async()=>{
  for(const early of [true,false]){
    const p=pair(),control=new AbortController(),reason=Error('cancelled');
    let reads=0;
    observe(p.reference,'map',async(read,target,offset,{signal})=>{
      assert.equal(signal,control.signal);reads++;
      control.abort(reason);
      return read(target,offset);
    });
    observe(p.candidate,'map',()=>assert.fail('read after cancellation'));
    if(early)control.abort(reason);
    await assert.rejects(compareOutputResults({...p,signal:control.signal}),error=>error===reason);
    assert.equal(reads,early?0:1);closed(p);
  }
});

test('A virtual field larger than a default block requests two windows of at most 1 MiB',async()=>{
  const p=pair(),calls=[],control=new AbortController(),reason=Error('end of memory probe');
  delete p.blockElements;
  const width=513,height=512;
  for(const side of [p.reference,p.candidate]){
    const data=side.result.data;
    Object.assign(side.descriptor,{width,height});Object.assign(data,{width,height});
    data.metadata.imgsize=[height,width];
    for(const name of ['map','confidence'])data[name]={...data[name],width,height,
      length:width*height,byteLength:4*width*height,async readInto(window,offset){
        calls.push([name,window.byteLength,offset]);
        if(side===p.candidate)control.abort(reason);
        return window;
      }};
  }
  await assert.rejects(compareOutputResults({...p,signal:control.signal}),error=>error===reason);
  assert.deepEqual(calls,[['map',1048576,0],['map',1048576,0]]);closed(p);
});

test('A read failure or release rejection never masks the other side or a previous failure',async()=>{
  for(const [readFails,releaseFails] of [[true,false],[false,true],[true,true]]){
    const p=pair(),failure=Error('read');
    if(readFails)observe(p.candidate,'confidence',()=>{throw failure});
    if(releaseFails)for(const side of [p.reference,p.candidate]){
      const close=side.result.release;
      side.result.release=async()=>{await close();throw Error('cleanup')};
    }
    await assert.rejects(compareOutputResults(p),error=>{
      if(!releaseFails)return error===failure;
      assert.ok(error instanceof AggregateError);
      assert.equal(error.errors.length,readFails?3:2);
      if(readFails)assert.equal(error.errors[0],failure);
      return true;
    });
    closed(p);
  }
});

test('The memory reader obeys the Web readInto contract and release leaves the source intact',async()=>{
  const input=values(),out=createMemoryOutputResult(input),field=out.data.map;
  const target=new Float32Array(2);
  assert.equal(await field.readInto(target,2),target);
  assert.deepEqual(target,input.map.slice(2,4));
  for(const offset of [-1,1.5,5])await assert.rejects(field.readInto(target,offset),RangeError);
  await assert.rejects(field.readInto(new Uint8Array(2)),RangeError);
  out.release();
  await assert.rejects(field.readInto(target),RangeError);
  assert.deepEqual(input.map,values().map);
  assert.throws(()=>createMemoryOutputResult({...input,height:Number.MAX_SAFE_INTEGER}),RangeError);
  assert.throws(()=>createMemoryOutputResult({...input,map:new Float32Array(5)}),RangeError);
});
