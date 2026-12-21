import {test} from 'node:test';
import assert from 'node:assert/strict';
import {crc32,deflateSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {elaPair,equalizedValues} from './ela-pair.mjs';
import {png} from './tests/vectors.mjs';

const hash = data => createHash('sha256').update(data).digest('hex');
const operation = 'ela.classic';
function request(h,{scale=20,linear=false,backend='cpu',sizeMP=1}={}) {
  const variant = 'g'+scale+'-l'+Number(linear)+'-h'+h;
  const params = {quality:75,scale,contrast:20,linear,grayscale:false};
  if (h) params.equalization = {method:'histogram',
    values:[100,5,8,100,100,100,2,2,2,2,0,1.0762,0.5,1,7,0.5,100]};
  const row = {operation,variant,sizeMP,id:operation+'-'+variant+'-'+sizeMP+'mp',
    config:operation,kind:'analysis',fixture:'jpeg-edit',fixtureSource:'synthetic',params,elaPair:true};
  const provenance = {operation,params:structuredClone(params),backend,originalSha256:hash('source'),
    codec:{id:'test-codec',options:{quality:75,subsampling:'4:2:0',dct:'ISLOW',
      baseline:true,progressive:false,optimize:false,smoothing:0,qualityDefault:75}}};
  const run = {operation,toolId:operation,status:'done',params:structuredClone(params),provenance,metrics:{}};
  if (h) {
    provenance.params.equalization.sherloq7c = {micro:0,backend:'cpu'};
    provenance.presentationEqualization = {method:'histogram',value:100,backend,
      domain:'admitted-native-pixels',channels:'HSV-V'};
    run.metrics.equalization = {...provenance.presentationEqualization};
  }
  return {row,run};
}

// Six non-black triplets span multiple 32-row strips including the last partial strip.
// The six ranks map to 42,85,128,170,212,255. The last two ratios on the last
// triplet round 76.5 and 25.5 up, unlike the even rounding of the ranks.
const locations = [0,31999,32000,32001,63999,999999];
const base = [[2,1,1],[3,1,2],[0,4,0],[0,3,6],[8,4,2],[10,3,1]];
const target = [[42,21,21],[85,28,57],[0,128,0],[0,85,170],[212,106,53],[255,77,26]];
function word(n) {
  const b=Buffer.alloc(4);
  b.writeUInt32BE(n);
  return b;
}
function chunk(tag,bytes) {
  const data = Buffer.concat([Buffer.from(tag),bytes]);
  return Buffer.concat([word(bytes.length),data,word(crc32(data))]);
}
// Make a sparse in-memory PNG without expanding millions of numbers into an array.
function sparse(triplets,{channels=3,transparent=false}={}) {
  const stride=1+channels*1000;
  const bytes=Buffer.alloc(stride*1000);
  if (channels===4) {
    for (let y=0;y<1000;y++) bytes.fill(Buffer.from([0,0,0,255]),y*stride+1,(y+1)*stride);
  }
  if (transparent) bytes[bytes.length-1]=254;
  triplets.forEach((v,i)=>bytes.set(v,1+locations[i]*channels+Math.floor(locations[i]/1000)));
  const header = Buffer.concat([word(1000),word(1000),Buffer.from([8,channels===3?2:6,0,0,0])]);
  return new Blob([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),
    chunk('IDAT',deflateSync(bytes)),chunk('IEND',Buffer.alloc(0))],{type:'image/png'});
}

test('Population arithmetic includes missing black, ties, holes, float32 and 30 MP counters',()=>{
  const levels = entries => {
    const h = new Uint32Array(256);
    for (const [v,n] of entries) h[v]=n;
    return equalizedValues(h);
  };
  assert.equal(levels([[44,150]])[44],44);
  const t = levels([[15,1],[16,1],[200,4],[223,1]]);
  assert.deepEqual([15,16,200,223].map(v=>t[v]),[0,42,212,255]);
  assert.equal(levels([[0,5],[1,7],[254,7]])[1],127);
  assert.equal(levels([[0,1],[1,1000000],[255,28999999]])[1],8);
  assert.equal(levels([[0,1],[1,4309442],[255,12467775]])[1],66);
});

test('Each of the four scale and linearity settings yields comparable ordered RGB measurements',async()=>{
  const file0=sparse(base),file1=sparse(target);
  const expected=Buffer.alloc(3000000);
  target.forEach((v,i)=>expected.set(v,3*locations[i]));
  const digest=hash(expected);
  for (const scale of [20,100]) for (const linear of [false,true]) {
    const options={scale,linear,backend:linear?'webgpu':'cpu'};
    const a=await elaPair({...request(0,options),file:file0});
    const b=await elaPair({...request(1,options),file:file1});
    assert.equal(a.status,'measured',JSON.stringify(a));
    assert.equal(b.status,'measured',JSON.stringify(b));
    assert.equal(a.schema,'sherloq.ela-pair/1');
    assert.equal(a.role,'base');
    assert.equal(b.role,'equalized');
    assert.equal(a.equalizationBackend,null);
    assert.equal(b.equalizationBackend,options.backend);
    assert.equal(a.baseBackend,b.baseBackend);
    assert.equal(a.codecSha256,b.codecSha256);
    assert.equal(a.inputSha256,hash('source'));
    assert.equal(a.changedPixels,6);
    assert.equal(b.changedPixels,null);
    assert.equal(a.rgbSha256,digest);
    assert.equal(b.rgbSha256,digest);
    assert.equal(b.sampleSha256,digest);
    assert.notEqual(a.sampleSha256,a.rgbSha256);
    assert.equal(a.pngSha256,hash(new Uint8Array(await file0.arrayBuffer())));
    assert.deepEqual([a.width,a.height],[1000,1000]);
  }
});

test('Opaque RGBA ignores only alpha, retaining colour order, pixel order and codec identity',async()=>{
  const ref = await elaPair({...request(0),file:sparse(base,{channels:4})});
  const measured=async values=>elaPair({...request(1),file:sparse(values,{channels:4})});
  const value = await measured(target);
  assert.equal(ref.status,'measured');
  assert.equal(value.status,'measured');
  assert.equal(value.rgbSha256,ref.rgbSha256);
  assert.notEqual(value.sampleSha256,ref.rgbSha256);
  const swapped=target.slice();
  [swapped[1],swapped[4]]=[swapped[4],swapped[1]];
  const byPosition=await measured(swapped);
  const byChannel=await measured([[21,42,21],...target.slice(1)]);
  for (const changed of [byPosition,byChannel]) {
    assert.equal(changed.status,'measured');
    assert.notEqual(value.rgbSha256,changed.rgbSha256);
  }
  const r=request(1);
  r.run.provenance.codec.id='second-codec';
  const another=await elaPair({...r,file:sparse(target)});
  assert.equal(another.status,'measured');
  assert.notEqual(value.codecSha256,another.codecSha256);
});

test('Missing contrast, alpha, incomplete streams, wrong geometry and alternate sizes cannot pass',async()=>{
  const blank=sparse([]);
  const alpha=sparse(target,{channels:4,transparent:true});
  for(const [h,file,reason] of [[0,blank,'identity-projection'],[1,alpha,'non-opaque-alpha'],
    [0,alpha,'non-opaque-alpha'],[1,blank.slice(0,-1),'unreadable-evidence'],
    [0,png(1,1,[3,4,5]),'wrong-layout']]) {
    const result=await elaPair({...request(h),file});
    assert.equal(result.status,'unavailable');
    assert.equal(result.reason,reason);
    assert.equal(result.rgbSha256,undefined);
  }
  for(const sizeMP of [10,30]) {
    const result=await elaPair({...request(1,{sizeMP}),file:blank});
    assert.equal(result.reason,'wrong-layout');
  }
});

test('A receipt cannot silently switch recipes, provenance or working domains',async()=>{
  const file=sparse(target);
  for(const edit of [
    ({row})=>row.elaPair=false, ({row})=>row.id+='-other', ({row})=>row.sample='secret',
    ({row})=>row.fixtureSource='provided', ({row})=>row.params.scale=100,
    ({run})=>run.partial=true, ({run})=>run.toolId='secret', ({run})=>run.preparation={},
    ({run})=>run.sourceRegionDomain={}, ({run})=>run.provenance.originalSha256='secret',
    ({run})=>run.provenance.presentationCoordinateTransform={}, ({run})=>run.params.linear=true,
    ({run})=>run.provenance.params.equalization.method='clahe',
    ({run})=>run.provenance.params.equalization.values[0]=50,
    ({run})=>run.provenance.params.recompression={codec:'png'},
    ({run})=>run.provenance.codec.options.quality=80, ({run})=>run.provenance.codec.id='',
    ({run})=>delete run.provenance.presentationEqualization, ({run})=>delete run.metrics.equalization,
    ({run})=>run.provenance.presentationEqualization.value=50,
    ({run})=>run.metrics.equalization.channels='RGB',
    ({run})=>run.metrics.equalization.domain='crop', ({run})=>run.metrics.equalization.backend='webgpu'
  ]) {
    const subject=request(1);
    edit(subject);
    const result=await elaPair({...subject,file});
    assert.equal(result.status,'unavailable',String(edit));
    assert.equal(JSON.stringify(result).includes('secret'),false);
  }
  const subject=request(0);
  subject.run.provenance.presentationEqualization=request(1).run.provenance.presentationEqualization;
  assert.equal((await elaPair({...subject,file})).reason,'wrong-presentation');
});
