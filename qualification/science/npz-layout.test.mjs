import test from 'node:test';
import assert from 'node:assert/strict';
import {npzLayout} from './npz-layout.mjs';
import {inspectNpz} from './npz-traces.mjs';
import {runMode} from '../browser/engine.mjs';
import {hashFile} from '../browser/inputs.mjs';

// Tiny, in-memory NPY members with the same framing as writeNpz and the
// scientific ZIP streams. No product modules or datasets are required in CI.
function fixture(fields,{wide=false}={}){
  const local=[],central=[],spans=[];
  let at=0;
  for(const [name,type,shape,bytes] of fields){
    const key=Buffer.from(name+'.npy'),flags=key.length===name.length+4?0:0x800;
    const dict="{'descr': '"+type+"', 'fortran_order': False, 'shape': ("+shape+")}";
    const npy=Buffer.alloc(64*Math.ceil((dict.length+11)/64),32);
    npy.set([147,78,85,77,80,89,1,0]);
    npy.writeUInt16LE(npy.length-10,8);
    npy.write(dict,10);
    npy[npy.length-1]=10;
    const data=Buffer.alloc(bytes,0x55),size=npy.length+bytes;
    const h=Buffer.alloc(30+key.length+(wide?20:0));
    const c=Buffer.alloc(46+key.length+(wide?28:0));
    h.writeUInt32LE(0x04034b50);c.writeUInt32LE(0x02014b50);
    c.writeUInt16LE(wide?45:20,4);
    for(const [row,p,q] of [[h,4,30],[c,6,46]]){
      row.writeUInt16LE(wide?45:20,p);
      row.writeUInt16LE(flags,p+2);
      row.writeUInt16LE(33,p+8);
      row.writeUInt32LE(1234,p+10); // matching declarations, no CRC pass
      row.writeUInt32LE(wide?0xffffffff:size,p+14);
      row.writeUInt32LE(wide?0xffffffff:size,p+18);
      row.writeUInt16LE(key.length,p+22);
      row.set(key,q);
      if(wide){
        const x=q+key.length;
        row.writeUInt16LE(row.length-x,p+24);
        row.writeUInt16LE(1,x);row.writeUInt16LE(row.length-x-4,x+2);
        row.writeBigUInt64LE(BigInt(size),x+4);row.writeBigUInt64LE(BigInt(size),x+12);
      }
    }
    c.writeUInt32LE(wide?0xffffffff:at,42);
    if(wide)c.writeBigUInt64LE(BigInt(at),c.length-8);
    local.push(h,npy,data);central.push(c);
    spans.push({name,offset:at+h.length+npy.length,bytes});
    at+=h.length+size;
  }
  const directory=Buffer.concat(central),end=Buffer.alloc(wide?98:22),i=end.length-22;
  if(wide){
    end.writeUInt32LE(0x06064b50);end.writeBigUInt64LE(44n,4);
    end.writeUInt16LE(45,12);end.writeUInt16LE(45,14);
    for(const p of [24,32])end.writeBigUInt64LE(BigInt(fields.length),p);
    end.writeBigUInt64LE(BigInt(directory.length),40);end.writeBigUInt64LE(BigInt(at),48);
    end.writeUInt32LE(0x07064b50,56);end.writeBigUInt64LE(BigInt(at+directory.length),64);
    end.writeUInt32LE(1,72);
  }
  end.writeUInt32LE(0x06054b50,i);
  for(const p of [8,10])end.writeUInt16LE(wide?65535:fields.length,i+p);
  end.writeUInt32LE(wide?0xffffffff:directory.length,i+12);
  end.writeUInt32LE(wide?0xffffffff:at,i+16);
  return {raw:Buffer.concat([...local,directory,end]),directory:at,spans};
}

for(const wide of [false,true])test('STORE '+(wide?'ZIP64':'ZIP32')+' reads headers only',async()=>{
  const {raw,spans}=fixture([
    ['map','<f4','2, 3',24],['conf','<f4','2, 3',24],['np++','<f4','2, 3',24],
    ['neuron333_activation','<f4','1, 1',4],['anomaly','<f8','2, 1',16],
    ['valid','|u1','1, 2',2],['grille_é','|u1','3, 1',3],
    ['score','<f8','',8],['imgsize','<i8','2,',16],['map_rgb','|u1','2, 3, 3',18],
    ['indices','<i4','2, 1',8],['metadata_json','<U3','',12]
  ],{wide});
  class HeadersOnly extends Blob {
    arrayBuffer(){throw Error('Whole archive read');}
    slice(start,end){
      assert.ok(end-start<=1024);
      for(const {offset,bytes} of spans)assert.ok(end<=offset||start>=offset+bytes);
      return super.slice(start,end);
    }
  }
  const layout=await npzLayout(new HeadersOnly([raw]));
  const wanted=[[3,2,'<f4'],[3,2,'<f4'],[3,2,'<f4'],[1,1,'<f4'],[1,2,'<f8'],[2,1,'|u1'],[1,3,'|u1']];
  assert.deepEqual(layout,wanted.map(([width,height,dtype],i)=>({...spans[i],width,height,dtype})));
});

const one=['map','<f4','2, 3',24];
function rejects(raw,code){return assert.rejects(npzLayout(new Blob([raw])),{code});}
test('Reject incompatible NPY types, order, dimensions and lengths',async()=>{
  for(const [type,shape,size,code] of [
    ['>f4','2, 3',24,'NPZ_NPY'],['|O8','2, 3',48,'NPZ_NPY'],
    ['<f4','2,, 3',24,'NPZ_SHAPE'],['<f4','3',12,'NPZ_SHAPE'],
    ['<f4','2, 3',23,'NPZ_SIZE'],['<f8','9007199254740991, 2',0,'NPZ_SIZE']
  ])await rejects(fixture([['map',type,shape,size]]).raw,code);
  const {raw}=fixture([one]);
  raw.write('True ',raw.indexOf('False'));
  await rejects(raw,'NPZ_NPY');
});

test('Reject malformed or ambiguous ZIP members and names',async()=>{
  const {raw,directory}=fixture([one]);
  for(const [p,code] of [[directory+10,'NPZ_STORE'],[directory+8,'NPZ_STORE'],
    [directory+42,'NPZ_OFFSET'],[14,'NPZ_LOCAL'],[30,'NPZ_LOCAL'],[37,'NPZ_NPY']]){
    const bad=Buffer.from(raw);bad[p]^=1;
    await rejects(bad,code);
  }
  await rejects(fixture([one,one]).raw,'NPZ_NAME');
  await rejects(fixture([['../map',...one.slice(1)]]).raw,'NPZ_NAME');
  await rejects(raw.subarray(0,20),'NPZ_RANGE');
  await rejects(raw.subarray(0,-1),'NPZ_END');
  await assert.rejects(npzLayout(raw),{code:'NPZ_BLOB'});
});

test('Reject unsafe ZIP64 positions and inconsistent local sizes',async()=>{
  const {raw}=fixture([one],{wide:true});
  raw.writeBigUInt64LE(2n**53n,raw.length-98+48);
  await rejects(raw,'NPZ_RANGE');
  const bad=fixture([one],{wide:true}).raw;
  bad[30+7+4]^=1;
  await rejects(bad,'NPZ_SIZE');
});

const strict={schema:'sherloq.d2prl-strict-projection/1',originalGrid:[12,10],origin:[9,8],
  sourceSha256:'a'.repeat(64),candidateFingerprint:'f'.repeat(64),
  strictProjection:{candidatesMeaning:'Exact Original/ceiling/scientific candidate membership; gate supplements the already strict upstream model'}};
const ordinary={exclusion_policy:'output-only-native-d2prl'};
function d2(metadata,values=[0,0,0,0,0,0],split=false){
  const fields=['map','target','source'].map(name=>[name,'<f4','2, 3',24]);
  for(const name of ['mask','analyzed','candidates'])fields.push([name,'|u1','2, 3',6]);
  const text=typeof metadata==='string'?metadata:JSON.stringify(metadata);
  if(text)fields.push(['metadata_json','<U'+Array.from(text).length,'',4*Array.from(text).length]);
  if(split){
    const pad=1024**2-2048;
    fields.unshift(['padding','|u1',pad+',',pad]);
  }
  const {raw,spans}=fixture(fields);
  raw.set(values,spans.find(s=>s.name==='candidates').offset);
  if(text){
    let at=spans.find(s=>s.name==='metadata_json').offset;
    for(const c of text){raw.writeUInt32LE(c.codePointAt(0),at);at+=4;}
    if(split)assert.ok(at>1024**2&&at-Array.from(text).length*4<1024**2);
  }
  return new Blob([raw]);
}

test('D2PRL labels come from metadata, never from empty or nonempty candidate bytes',async()=>{
  const trace=file=>inspectNpz(file,{planes:4},{d2prl:true});
  const one=d2({...strict,private:'forbidden 🔎'.repeat(32)},undefined,true);
  const report=await trace(one),base=await inspectNpz(one,{planes:4});
  const {d2prlCandidates:tag,...rest}=report;
  assert.deepEqual(rest,base);
  assert.equal(tag.convention,'strict-membership');
  assert.equal(tag.ones,0);
  assert.equal(tag.nonBinary,0);
  assert.doesNotMatch(JSON.stringify(report),/forbidden|candidatesMeaning/);
  assert.equal((await trace(d2(ordinary))).d2prlCandidates.convention,'legacy-placeholder');
  const raw=(await trace(d2(ordinary,[0,1,1,2,0,255]))).d2prlCandidates;
  assert.deepEqual([raw.convention,raw.ones,raw.nonBinary],['legacy-placeholder',2,2]);
  assert.equal((await inspectNpz(one,{planes:0},{d2prl:true})).d2prlCandidates.convention,'unknown');
  for(const m of [undefined,'{',{},' '.repeat(65537),{...strict,...ordinary},
    '{"exclusion_policy":"other","exclusion_policy":"output-only-native-d2prl"}',
    {...strict,origin:[9,9]},{...strict,strictProjection:{}},{...ordinary,strictSourceContext:{}}]){
    const reading=(await trace(d2(m))).d2prlCandidates;
    assert.equal(reading.convention,'unknown');
    assert.equal(reading.sha256,tag.sha256);
  }
});

test('D2PRL result NPZ is bound to the operation through runMode, with no image or model',async()=>{
  const blob=new Blob(['stub']),sourceSha256=await hashFile(blob);
  for(const op of ['ai.clones.d2prl','ai.clones.segmentation']){
    const params={minimum:500,inputSide:448},file=d2(strict,[0,1,1,1,0,1]);
    const image={width:3,height:2,blob,sourceSha256,hash:'d'.repeat(64),runs:[]};
    const client={
      createBatchImporter:()=>({images:[image],import:()=>({errors:[]}),clear(){this.images.length=0;},
        artifacts:{get:()=>file,dispose(){}}}),
      createBatchRunner:({onProgress})=>({clear(){},run(){
        onProgress({phase:'tool',image});
        image.runs.push({operation:op,toolId:op,status:'done',effectiveParams:params,files:['result.npz'],
          provenance:{model:{sha256:'c'.repeat(64)}},metrics:{}});
      }})
    };
    const mode=await runMode({timeout:null,collect:true,progress:()=>{},row:{operation:op,config:op,params,sizeMP:6/1e6},
      input:{files:[blob],hashes:[sourceSha256],truths:[{}]},recipe:{operation:op},entry:{requested:'cpu',backend:'cpu'}},client);
    assert.equal(mode.functional,'reported');
    const result=mode.outputs[0].files[0];
    assert.equal(result.hash,await hashFile(file));
    assert.equal(result.planes.fields.length,4);
    assert.equal(result.d2prlCandidates?.ones,op==='ai.clones.d2prl'?4:undefined);
  }
});
