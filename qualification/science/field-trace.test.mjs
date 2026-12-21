// In-memory scalar samples and STORE members only. No browser or product files.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {crc32} from 'node:zlib';
import {createFieldTrace} from './field-trace.mjs';
import {inspectNpz} from './npz-traces.mjs';

const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
function plane(dtype,width=64,height=64,value=()=>0,name='map'){
  const stride=Number(dtype.at(-1)),data=Buffer.alloc(width*height*stride+3).subarray(3);
  const writer={'<f4':'writeFloatLE','<f8':'writeDoubleLE','|u1':'writeUInt8',
    '|b1':'writeUInt8','<u4':'writeUInt32LE'}[dtype];
  for(let i=0;i<width*height;i++)data[writer](value(i),i*stride);
  return {dtype,width,height,name,data};
}

async function trace(field,step=field.data.length){
  const stream=await createFieldTrace(field);
  for(let i=0;i<field.data.length;i+=step)stream.add(field.data.subarray(i,i+step));
  const t=stream.finish();
  assert.equal(t.sha256,sha(field.data));
  return t;
}

for(const dtype of ['<f4','<f8','|u1'])test(dtype+' unaligned stream, one byte at a time',async()=>{
  const value=i=>dtype==='|u1'?i%251:((i%73)-36)/8;
  const f=plane(dtype,65,67,value),t=await trace(f);
  assert.deepEqual(await trace(f,1),t);
  assert.deepEqual(await trace(f,37),t);
  const bytes=Buffer.from(t.signature,'base64'),cells=16;
  assert.equal(bytes.length,cells*20+3*128*8);
  assert.deepEqual([t.min,t.max],dtype==='|u1'?[0,250]:[-4.5,4.5]);
  // Independent scalar oracle for irregular cell boundaries and token words.
  const sums=Array(cells).fill(0),energies=sums.slice(),tokens=Array(cells).fill(2166136261n);
  const stride=Number(dtype.at(-1));
  for(let i=0;i<65*67;i++){
    const cell=4*Math.floor(Math.floor(i/65)*4/67)+Math.floor(i%65*4/65);
    sums[cell]+=value(i);
    energies[cell]+=value(i)**2;
    for(let j=0;j<stride;j+=4){
      const word=stride===1?value(i):f.data.readUInt32LE(i*stride+j);
      tokens[cell]=BigInt.asUintN(32,(tokens[cell]^BigInt(word))*16777619n);
    }
  }
  for(let i=0;i<cells;i++){
    assert.equal(bytes.readDoubleLE(i*8),sums[i]);
    assert.equal(bytes.readDoubleLE((cells+i)*8),energies[i]);
    assert.equal(bytes.readUInt32LE((cells*2+3*128)*8+i*4),Number(tokens[i]));
  }
});

test('one change of 1e-8 reaches the digest, token and all three signed projections',async()=>{
  for(const dtype of ['<f4','<f8']){
    const zero=await trace(plane(dtype));
    const changed=await trace(plane(dtype,64,64,i=>i===1234?1e-8:0),13);
    assert.notEqual(changed.sha256,zero.sha256);
    const a=Buffer.from(zero.signature,'base64'),b=Buffer.from(changed.signature,'base64');
    const v=dtype==='<f4'?Math.fround(1e-8):1e-8;
    assert.equal(b.readDoubleLE(5*8),v);
    assert.notEqual(b.readUInt32LE(416*8+5*4),a.readUInt32LE(416*8+5*4));
    for(const [j,bin,expected] of [[0,10,v],[1,46,v],[2,30,-v]]){
      for(let k=0;k<128;k++)assert.equal(b.readDoubleLE((32+j*128+k)*8),k===bin?expected:0);
    }
    // At level one, the same delta vanishes before an FP32 export.
    const unit=await trace(plane(dtype,64,64,()=>1));
    const shifted=await trace(plane(dtype,64,64,i=>1+(i===0?1e-8:0)));
    assert.equal(unit.sha256===shifted.sha256,dtype==='<f4');
  }
});

test('small planes and invalid numbers keep only explicit omissions and exact hashes',async()=>{
  for(const [f,omitted,count] of [
    [plane('|u1',63,65),'small-plane',0],
    [plane('<f4',64,64,i=>[NaN,Infinity,-Infinity][i]??0),'non-finite',3],
    [plane('<f8',1,1,()=>NaN),'non-finite',1],
    [plane('<f8',64,64,()=>1e-200),'underflow',0],
    [plane('<f8',64,64,i=>i?0:Number.MAX_VALUE),'overflow',0]
  ]){
    const {data,...info}=f;
    assert.deepEqual(await trace(f,7),{...info,sha256:sha(data),nonFinite:count,omitted});
  }
});

test('invalid layouts, short reads, overflow, wrong type and use after finish',async()=>{
  const f=plane('<f8',2,1);
  for(const bad of [{dtype:'>f8'},{width:0},{height:65536},{width:1.5},{name:'../map'},{name:'a'.repeat(65)}])
    await assert.rejects(createFieldTrace({...f,...bad}),RangeError);
  for(const length of [0,8,15]){
    const t=await createFieldTrace(f);
    t.add(f.data.subarray(0,length));
    assert.throws(()=>t.finish(),RangeError);
  }
  const t=await createFieldTrace(f);
  assert.throws(()=>t.add(new Float32Array(2)),RangeError);
  assert.throws(()=>t.add(new Uint8Array(17)),RangeError);
  t.add(f.data);
  t.finish();
  assert.throws(()=>t.finish(),RangeError);
  assert.throws(()=>t.add(new Uint8Array()),RangeError);
});

// Small ZIP32 writer with valid CRCs. The payload spans are known independently
// of the archive parser. Header indexing may overlap the archive hashing pass.
function archive(fields){
  const local=[],central=[],spans=[];
  let at=0;
  for(const {name,width,height,dtype,data,shape=height+', '+width} of fields){
    const key=Buffer.from(name+'.npy'),npy=Buffer.alloc(128,32);
    npy.set([147,78,85,77,80,89,1,0,118,0]);
    npy.write("{'descr': '"+dtype+"', 'fortran_order': False, 'shape': ("+shape+")}",10);
    npy[127]=10;
    const size=npy.length+data.length,h=Buffer.alloc(30+key.length),c=Buffer.alloc(46+key.length);
    h.writeUInt32LE(0x04034b50);h.writeUInt16LE(20,4);
    h.writeUInt32LE(crc32(data,crc32(npy)),14);
    h.writeUInt32LE(size,18);h.writeUInt32LE(size,22);h.writeUInt16LE(key.length,26);h.set(key,30);
    c.writeUInt32LE(0x02014b50);c.writeUInt16LE(20,4);c.set(h.subarray(4,30),6);
    c.writeUInt32LE(at,42);c.set(key,46);
    local.push(h,npy,data);central.push(c);
    spans.push([at+h.length+npy.length,at+h.length+size]);
    at+=h.length+size;
  }
  const end=Buffer.alloc(22),directory=Buffer.concat(central);
  end.writeUInt32LE(0x06054b50);end.writeUInt16LE(fields.length,8);end.writeUInt16LE(fields.length,10);
  end.writeUInt32LE(directory.length,12);end.writeUInt32LE(at,16);
  return {raw:Buffer.concat([...local,directory,end]),spans};
}

test('batch evidence binds the residual, model and grid without rereading the payload',async()=>{
  const {runMode}=await import('../browser/engine.mjs');
  const noise=plane('<f4',64,64,()=>.125,'noise');
  const scalar=Buffer.alloc(8);scalar.writeBigInt64LE(100n);
  const {raw,spans}=archive([noise,{name:'model',shape:'',dtype:'<i8',data:scalar}]);
  let reads=0;
  class Once extends Blob {
    arrayBuffer(){throw Error('Whole archive read');}
    slice(a,b){
      if(a<spans[0][1]&&b>spans[0][0])reads++;
      return super.slice(a,b);
    }
  }
  const bytes=Buffer.from('source'),inputSha256=sha(bytes),blob=new Blob([bytes]);
  const operation='composite',params={quality:0},recovery={refusals:0,plannedSplits:0};
  const run={operation,toolId:operation,status:'done',params,files:['result.npz'],
    provenance:{modelSha256:'1'.repeat(64),checkpointSha256:'2'.repeat(64),
      statisticsSourceSha256:'3'.repeat(64),statisticsPolicy:'covariance-floor-v1',originalSourceSha256:inputSha256},
    metrics:{cache:{result:false},memory:{budgetBytes:1024},execution:{noiseprintStep:64,noiseprintWorkers:1,
      noiseprintRecovery:recovery,noiseprint:[{provider:'webgpu',name:'100',calls:1}]},
      providerExecutions:{observed:true,webgpu:1,wasm:0,unknown:0}}};
  const image={width:64,height:64,blob,sourceSha256:inputSha256,hash:'b'.repeat(64),runs:[run]};
  const client={createBatchImporter:()=>({images:[image],import:()=>({errors:[]}),clear(){},
    artifacts:{get:()=>new Once([raw]),dispose(){}}}),
    createBatchRunner:({onProgress})=>({clear(){},run(){onProgress({phase:'tool',image});}})};
  const result=await runMode({timeout:null,collect:true,progress:()=>{},
    row:{config:operation,operation,sizeMP:.004096,params},recipe:{operation},
    input:{files:[blob],hashes:[inputSha256],truths:[{}]},entry:{requested:'auto',backend:'auto'}},client);
  assert.equal(result.functional,'reported');
  const [out]=result.outputs;
  assert.equal(out.actual,'unknown');
  assert.equal(out.modelIdentity.quality,100);
  assert.equal(out.files[0].planes.fields[0].sha256,sha(noise.data));
  assert.deepEqual(out.execution.noiseprint,{quality:100,step:64,workers:1,calls:1,recovery});
  assert.equal(reads,1);
});

test('only Composite reads the one signed int64 model scalar during the NPZ pass',async()=>{
  const noise=plane('<f4',64,64,()=>.125,'noise');
  const model={name:'model',shape:'',dtype:'<i8',data:Buffer.alloc(8)};
  const inspect=async(raw,composite=true)=>inspectNpz(new Blob([raw]),{planes:4},{composite});
  for(const quality of [-2,0,50,51,95,101,102,2**40+95]){
    model.data.writeBigInt64LE(BigInt(quality));
    const {raw}=archive([noise,model]);
    const observation=await inspect(raw);
    assert.equal(observation.noiseprintQuality,quality>=51&&quality<=101?quality:undefined);
    assert.equal(observation.hash,sha(raw));
    assert.deepEqual(observation.planes.fields.map(x=>x.name),['noise']);
  }
  model.data.writeBigInt64LE(95n);
  assert.equal((await inspect(archive([model,noise]).raw,false)).noiseprintQuality,undefined);
  for(const change of [{name:'private'},{shape:'1,'},{dtype:'<f8'},{dtype:'<u8'}])
    assert.equal((await inspect(archive([noise,{...model,...change}]).raw)).noiseprintQuality,undefined);
  // Deliberately split the quality at the block boundary and forbid any
  // second payload read, including a separate scalar fetch.
  const pad=plane('|u1',1,1,()=>0,'padding');
  const header=archive([pad,model,noise]).spans[1][0]-1;
  const width=1024**2-header-3;
  const {raw,spans:[,[start,end]]}=archive([{...pad,width,data:Buffer.alloc(width)},model,noise]);
  let next=start;
  class Once extends Blob {
    slice(a,b){
      const x=Math.max(start,a),y=Math.min(end,b);
      if(x<y){assert.equal(x,next);next=y;}
      return super.slice(a,b);
    }
  }
  assert.equal((await inspectNpz(new Once([raw]),{planes:4},{composite:true})).noiseprintQuality,95);
  assert.equal(next,end);
});

test('one NPZ payload pass including a split float, original archive hash and bounded output',async()=>{
  const fields=[plane('<f8',512,256,i=>i/128,'conf'),plane('|u1',64,64,i=>i%251,'unknown'),
    ...['anomaly','valid','map','mask'].map(name=>plane('|u1',128,128,i=>i%253,name))];
  const {raw,spans}=archive(fields),next=spans.map(([start])=>start);
  assert.notEqual((1024**2-spans[0][0])%8,0);
  class Once extends Blob {
    arrayBuffer(){throw Error('Whole archive read');}
    slice(a,b){
      spans.forEach(([start,stop],i)=>{
        const x=Math.max(start,a),y=Math.min(b,stop);
        if(x<y){assert.equal(x,next[i]);next[i]=y;}
      });
      return super.slice(a,b);
    }
  }
  const quota={planes:4},result=await inspectNpz(new Once([raw]),quota);
  assert.deepEqual(next,spans.map(([,stop])=>stop));
  assert.equal(result.hash,sha(raw));
  assert.equal(quota.planes,0);
  assert.deepEqual(result.planes,{schema:'sherloq.numeric-planes/1',eligible:5,unselected:2,
    fields:await Promise.all([4,0,2,3].map(i=>trace(fields[i])))});
  for(const t of result.planes.fields)assert.equal(Buffer.from(t.signature,'base64').length,4352);
  assert.ok(Buffer.byteLength(JSON.stringify(result))<24*1024);
  assert.equal((await inspectNpz(new Blob([raw]),quota)).planes.omitted,'mode-limit');
});

test('a tiny field never displaces a full plane that has a signature',async()=>{
  const {raw}=archive([plane('<f4',2,2,()=>1,'map'),plane('<f4',64,64,()=>2,'conf')]);
  const {planes}=await inspectNpz(new Blob([raw]),{planes:1});
  assert.equal(planes.eligible,2);
  assert.equal(planes.unselected,1);
  assert.equal(planes.fields[0].name,'conf');
  assert.ok(planes.fields[0].signature);
});

test('ordered point and pair tables use a digest and finite count instead of raster statistics',async()=>{
  const points=plane('<f4',7,600,i=>i===1024?NaN:i,'points');
  const pairs=plane('<f8',4,164,i=>i,'pairs');
  const selected=plane('|u1',100,100,i=>i%2,'field_0_selected');
  const {raw}=archive([points,pairs,selected]);
  const seen=await inspectNpz(new Blob([raw]),{planes:4});
  for(const field of [points,pairs]){
    const proof=await trace(field,7);
    assert.equal(proof.omitted,'table');
    assert.equal(proof.nonFinite,field===points?1:0);
    assert.deepEqual(seen.planes.fields.find(t=>t.name===field.name),proof);
  }
  assert.ok(seen.planes.fields.find(t=>t.name===selected.name).signature);
});

test('packed dense arrays and their named boolean masks stay distinct',async()=>{
  const fields=[plane('<f8',7,700,i=>i,'root_result_points'),plane('<f8',4,175,i=>i,'root_result_pairs'),
    ...[0,1].map(n=>plane('|b1',64,64,i=>(i+n)%2,'root_result_dense_maps_'+n+'_consistent_mask'))];
  const {raw}=archive(fields);
  const proof=await inspectNpz(new Blob([raw]),{planes:4});
  assert.equal(proof.planes.fields.length,4);
  for(const field of fields)
    assert.deepEqual(proof.planes.fields.find(t=>t.name===field.name),await trace(field,7));
  await assert.rejects(trace(plane('|b1',64,64,()=>2,fields[2].name)));
});

test('SAFIRE labels retain byte identity but never numeric distances',async()=>{
  for(const kind of ['<u4','|u1']){
    const labels=plane(kind,64,64,i=>i%4,'source_labels');
    const field=await trace(labels,3);
    assert.equal(field.omitted,'categorical');
    assert.equal(field.signature,undefined);
    const {raw}=archive([labels,plane('<f4')]);
    const seen=await inspectNpz(new Blob([raw]),{planes:3});
    assert.deepEqual(seen.planes.fields[1],field);
  }
  await assert.rejects(createFieldTrace(plane('<u4')));
  await assert.rejects(createFieldTrace(plane('<f4',64,64,()=>1,'source_labels')));
});

test('unsupported or broken archives retain their digest without exhausting the quota',async()=>{
  const {raw}=archive([plane('|u1',64,64,()=>3,'unlisted')]),quota={planes:1};
  for(const [bytes,omitted] of [[raw,'no-supported-plane'],[raw.subarray(0,12),'NPZ_RANGE']]){
    assert.deepEqual(await inspectNpz(new Blob([bytes]),quota),
      {hash:sha(bytes),planes:{schema:'sherloq.numeric-planes/1',omitted}});
    assert.equal(quota.planes,1);
  }
});

test('a failed optional signature preserves the file hash, a short payload read rejects it',async t=>{
  const {raw}=archive([plane('<f4')]);
  const encoder=t.mock.method(globalThis,'btoa',()=>{throw Error('Signature unavailable');});
  try{
    assert.deepEqual(await inspectNpz(new Blob([raw]),{planes:1}),
      {hash:sha(raw),planes:{schema:'sherloq.numeric-planes/1',omitted:'trace-unavailable'}});
  }finally{encoder.mock.restore();}
  class ShortRead extends Blob {
    slice(a,b){return super.slice(a,a===0&&b>=this.size?this.size-1:b);}
  }
  await assert.rejects(inspectNpz(new ShortRead([raw]),{planes:1}),/Incomplete file during hashing/);
});
