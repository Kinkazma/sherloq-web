import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {crc32} from 'node:zlib';
import {inspectNpz} from './npz-traces.mjs';
import {mpdnRegions} from './region-binding.mjs';
import {runMode} from '../browser/engine.mjs';

const schema='sherloq.plane-regions/1',operation='ai.clones.segmentation',config='segmentation-mgcfdn-mpdn';
const params={variant:'mgcfdn-mpdn'},sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const annotations=readFileSync(new URL('../photos/panels/regions.json',import.meta.url));
const rows=JSON.parse(annotations).annotations;
const find=id=>rows.find(a=>a.id==='lab35-coffee-'+id);
const pair=[find('control'),find('quarter')],{source,target}=pair[1];
const binding=a=>mpdnRegions({operation,config,sample:a.id},{operation,params},
  {width:a.width,height:a.height,sourceSha256:a.sha256},a.sha256);
const meta=a=>({sourceProvenance:{originalSha256:a.sha256},modelId:'mgcfdn-mpdn-16-d90097900a00',
  threshold:.5,threshold_rule:'probability>0.5',raw_filter_applied:false,channel_order:['union_probability'],
  probability_interpolation:'bilinear',mask_interpolation:'nearest',boxes:[[0,0,a.width,a.height]],
  zones:[{bounds:[0,0,a.width,a.height],kind:'whole-image',origin:[0,0],analysis_shape:[1,256,256]}]});

test('all 20 copies and 8 controls use their pinned native frames and exact annotation windows',async()=>{
  let copies=0,controls=0,skips=0;
  for(const a of rows){
    const r=await binding(a);
    // The full-size translate and the 17px copy share the same action name.
    const reference=a.source&&a.target?a:a.action==='control'&&
      rows.find(b=>b.control===a.id&&b.id.endsWith('-translate'));
    if(!reference){assert.equal(r,undefined,a.id);skips++;continue;}
    if(reference===a)copies++;else controls++;
    assert.deepEqual([r.width,r.height,r.source,r.target],
      [a.width,a.height,reference.source,reference.target],a.id);
    assert.equal(r.validate(meta(a)),undefined,a.id);
    assert.equal(r.validate({...meta(a),boxes:[[0,0,a.width-1,a.height]]}),'domain',a.id);
    assert.deepEqual(await binding({...a,width:a.height+1,height:a.width+1}),{omitted:'domain'},a.id);
    assert.deepEqual(await binding({...a,sha256:'f'.repeat(64)}),{omitted:'domain'},a.id);
  }
  assert.deepEqual([copies,controls,skips],[20,8,8]);
  assert.equal(await binding({...pair[0],id:'lab35-coffee-small'}),undefined);
});

// Small in-memory STORE writer. Keep payload boundaries independent of the
// parser so an accidental second read would be visible, even at a block split.
function sample({width=3,height=2,points=[],metadata='{}',missing,dtype='<f4'}={}){
  const n=width*height,shape=height+', '+width;
  const mask=Buffer.alloc(n),map=Buffer.alloc(n*Number(dtype.at(-1))),analyzed=Buffer.alloc(n,1);
  for(const [x,y,v,m,a=1] of points){
    const i=y*width+x;
    map.writeFloatLE(v,4*i);mask[i]=m;analyzed[i]=a;
  }
  const text=Buffer.alloc(4*metadata.length);
  for(let i=0;i<metadata.length;i++)text.writeUInt32LE(metadata.charCodeAt(i),4*i);
  const parts=[],directory=[],spans=[];
  let at=0;
  for(const [key,type,dims,bytes] of [['mask','|u1',shape,mask],['map',dtype,shape,map],['analyzed','|u1',shape,analyzed],
                                       ['metadata_json','<U'+metadata.length,'',text]]){
    if(key===missing)continue;
    const name=Buffer.from(key+'.npy'),npy=Buffer.alloc(128,32);
    npy.set([147,78,85,77,80,89,1,0,118,0]);
    npy.write("{'descr': '"+type+"', 'fortran_order': False, 'shape': ("+dims+")}",10);npy[127]=10;
    const size=npy.length+bytes.length,h=Buffer.alloc(30+name.length),c=Buffer.alloc(46+name.length);
    h.writeUInt32LE(0x04034b50);h.writeUInt16LE(20,4);h.writeUInt32LE(crc32(bytes,crc32(npy)),14);
    h.writeUInt32LE(size,18);h.writeUInt32LE(size,22);h.writeUInt16LE(name.length,26);h.set(name,30);
    c.writeUInt32LE(0x02014b50);c.writeUInt16LE(20,4);c.set(h.subarray(4,30),6);c.writeUInt32LE(at,42);c.set(name,46);
    spans.push({key,start:at+h.length+npy.length,end:at+h.length+size,read:0});
    parts.push(h,npy,bytes);directory.push(c);at+=h.length+size;
  }
  const end=Buffer.alloc(22),central=Buffer.concat(directory);
  end.writeUInt32LE(0x06054b50);end.writeUInt16LE(spans.length,8);end.writeUInt16LE(spans.length,10);
  end.writeUInt32LE(central.length,12);end.writeUInt32LE(at,16);
  return {raw:Buffer.concat([...parts,central,end]),spans};
}

test('one projection pass, real signed rectangles, exact 1 and independent raw mask',async()=>{
  assert.equal(sha(annotations),'32a99f7bcf15345c2c86c0d74b6b83dab34939b35e04ada9afae7df2365ec237');
  assert.equal(pair[1].control,pair[0].id);assert.equal(pair[1].origin,pair[0].origin);
  for(const a of pair){
    const regions=await binding(a);
    assert.deepEqual(regions.source,source);assert.deepEqual(regions.target,target);
    const {raw,spans}=sample({...a,metadata:JSON.stringify(meta(a)),points:[
      [0,0,.5,1],[90,64,.1,1],[178,64,.25,1],[378,248,1,1],[465,335,.5,1],[466,336,.99999,1],[90,152,1,0]
    ]});
    const map=spans.find(s=>s.key==='map');
    assert(map.start<2**20&&map.end>2**20&&(2**20-map.start)%4);
    class Once extends Blob{
      arrayBuffer(){throw Error('Whole archive read');}
      slice(a,b){
        for(const span of spans)span.read+=Math.max(0,Math.min(span.end,b)-Math.max(span.start,a));
        return super.slice(a,b);
      }
    }
    const quota={planes:4};
    const {planeRegions,...rest}=await inspectNpz(new Once([raw]),quota,{regions});
    for(const span of spans)assert.equal(span.read,span.end-span.start,span.key);
    assert.equal(quota.planes,1);assert.equal(rest.hash,sha(raw));
    assert.deepEqual(rest,await inspectNpz(new Blob([raw]),{planes:4}));
    assert.deepEqual(planeRegions,{schema,unit:'original-pixel',width:600,height:400,source,target,field:'map',
      binning:'floor-256-probability',analyzedOnes:240000,maskOnes:[3,1,2,0],
      counts:[[0,224508,7743,7742,0],[25,0,1,0,0],[64,1,0,0,0],[128,1,0,1,0],[255,1,0,0,0],[256,1,0,1,0]]});
  }
});

test('two overlapping half-open rectangles have four distinct populations',async()=>{
  const regions={width:3,height:2,source:[0,0,2,1],target:[1,0,3,1],validate:()=>{}};
  const {raw}=sample({points:[[1,0,1,1],[1,1,0,1]]});
  const {planeRegions:r}=await inspectNpz(new Blob([raw]),{planes:3},{regions});
  assert.deepEqual(r.counts,[[0,3,1,1,0],[256,0,0,0,1]]);
  assert.deepEqual(r.maskOnes,[1,0,0,1]);
});

test('partial, malformed, incompatible and non-binary data retain their previous digest and omit regions',async()=>{
  const base={width:3,height:2,source:[0,0,2,1],target:[1,0,3,1],validate:m=>m?undefined:'metadata'};
  for(const [reason,args,change={},quota=3] of [
    ['layout',{missing:'mask'}],['layout',{dtype:'<f8'}],['domain',{}, {source:[0,0,4,1]}],
    ['domain',{}, {height:3}],['mode-limit',{}, {},2],['mode-limit',{}, {},0],
    ['partial',{points:[[1,0,.5,1,0]]}],['non-binary',{points:[[2,1,.5,255]]}],
    ['non-binary',{points:[[2,1,.5,0,2]]}],['non-probability',{points:[[2,1,NaN,0]]}],
    ['non-probability',{points:[[2,1,1.05,0]]}],['non-probability',{points:[[2,1,-1,0]]}],
    ['metadata',{metadata:'{"b":0,"b":1}'}],['metadata',{missing:'metadata_json'}],
    ['metadata',{metadata:' '.repeat(65537)}],['archive',null]
  ]){
    const raw=args?sample(args).raw:Buffer.from('bad archive'),file=new Blob([raw]);
    const {planeRegions,...unchanged}=await inspectNpz(file,{planes:quota},{regions:{...base,...change}});
    assert.deepEqual(planeRegions,{schema,omitted:reason});
    assert.deepEqual(unchanged,await inspectNpz(file,{planes:quota}));
  }
});

test('the source, grid, variant and projection metadata are all required',async()=>{
  const a=pair[1],regions=await binding(a),m=meta(a),row={operation,config,sample:a.id};
  assert.equal(regions.validate(m),undefined);
  assert.equal(regions.validate({...m,modelId:'mgcfdn-mpdn-gpu-concat-179a4275466a'}),undefined);
  for(const x of [{threshold_rule:'probability>=0.5'},{mask_interpolation:'bilinear'},
    {probability_interpolation:'none'},{modelId:'other'},{channel_order:['background']}]){
    assert.equal(regions.validate({...m,...x}),'metadata');
  }
  for(const x of [{sourceProvenance:{originalSha256:pair[0].sha256}},{scientificScope:{}},{zones:[]},
    {boxes:[[0,0,600,399]]},{zones:[{...m.zones[0],origin:[1,0]}]}]){
    assert.equal(regions.validate({...m,...x}),'domain');
  }
  const image={...a,sourceSha256:a.sha256},run={operation,params};
  assert.equal((await mpdnRegions(row,run,image,pair[0].sha256)).omitted,'domain');
  assert.equal((await mpdnRegions(row,{...run,scientificWindows:[]},image,a.sha256)).omitted,'domain');
  assert.equal(await mpdnRegions({...row,sample:'other'},run,image,a.sha256),undefined);
  assert.equal(await mpdnRegions(row,{...run,params:{variant:'other'}},image,a.sha256),undefined);
});

test('browser binding never trusts the sample name alone or treats a resume archive as a projection',async()=>{
  const blob=new Blob(['stub']),sourceSha256=sha('stub'),file=new Blob([sample().raw]);
  const image={width:600,height:400,blob,sourceSha256,hash:'c'.repeat(64),runs:[]};
  const client={createBatchImporter:()=>({images:[image],import:()=>({errors:[]}),clear(){},
      artifacts:{get:()=>file,dispose(){}}}),createBatchRunner:({onProgress})=>({clear(){},run(){
        onProgress({phase:'tool',image});
        image.runs.push({operation,toolId:config,status:'done',effectiveParams:params,
          files:['result.npz','result-reprise.npz'],metrics:{}});
      }})};
  const mode=await runMode({timeout:null,collect:true,progress:()=>{},
    row:{operation,config,params,sample:pair[1].id,sizeMP:.24},recipe:{operation},
    input:{files:[blob],hashes:[sourceSha256],truths:[{}]},entry:{requested:'auto',backend:'auto'}},client);
  assert.equal(mode.functional,'reported');
  const [main,resume]=mode.outputs[0].files;
  assert.deepEqual(main.planeRegions,{schema,omitted:'domain'});
  assert.equal(resume.planeRegions,undefined);
});
