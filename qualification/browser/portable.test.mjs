import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from './fixtures.mjs';
import {makeInputs} from './inputs.mjs';
import {parseHeader} from '../science/jpeg.mjs';

const control=fixture=>({fixture,sizeMP:1,portableControl:true});
const expected={
  'exif-jpeg':'8759524e88170afb7fa30d0ffd587d2ae9fda136bd836088202ca066e31f66e4',
  'jpeg-edit':'50ea38908aff0250deb629e199313acde750382bb67d6269429ed592b3008d6f'
};

// Read the emitted tables with the independent scientific parser. A valid
// DC-only scan has exactly one DC difference and one EOB per 8x8 block.
async function scan(file,side,exif=false,components=1) {
  const h=await parseHeader(file,{width:side,height:side});
  assert.equal(h.exif,exif);
  assert.equal(h.frame,0xc0);
  assert.ok(h.sequential);
  assert.equal(h.scan.length,components);
  const [component]=h.scan;
  assert.equal(component.h*component.v,1);
  assert.ok(h.tables[component.qt].every(x=>x===8));
  const b=new Uint8Array(await file.arrayBuffer());
  let index=h.offset,left=0,byte=0;
  function read(k) {
    let n=0;
    while(k-->0) {
      if(!left) {
        byte=b[index++];
        if(byte===255)assert.equal(b[index++],0);
        left=8;
      }
      n=2*n+((byte>>--left)&1);
    }
    return n;
  }
  const values=new Uint8Array((side/8)**2);
  let dc=0;
  for(let i=0;i<values.length;i++) {
    const k=component.dc(read);
    assert.ok(k<=8);
    const amplitude=read(k);
    dc+=k && amplitude<2**(k-1)?amplitude+1-2**k:amplitude;
    assert.ok(dc>=-128 && dc<=127);
    assert.equal(component.ac(read),0);
    values[i]=dc+128;
    for(const channel of h.scan.slice(1)) {
      assert.equal(channel.dc(read),0);
      assert.equal(channel.ac(read),0);
    }
  }
  const padding=left;
  assert.equal(read(padding), (1<<padding)-1);
  assert.equal(index+2,b.length);
  assert.equal(b[index]*256+b[index+1],0xffd9);
  return values;
}

test('Both JPEG controls have pinned source bytes, distinct identities and a single encoding',async()=>{
  for(const [code,digest] of Object.entries(expected)) {
    const row=control(code);
    for(const config of ['file.hex','file.digest']) {
      const input=await makeInputs({...row,config});
      const {files:[file],truth}=input;
      assert.equal(input.files.length,1);
      assert.equal(file.type,'image/jpeg');
      assert.equal(file.lastModified,0);
      assert.ok(file.size<18*1024);
      assert.equal(input.hashes[0],digest);
      assert.equal(truth.fixture,code);
      assert.equal(truth.portableControl,'sherloq.portable-jpeg/1');
      assert.equal(truth.jpegPasses,1);
      assert.equal(truth.blockSize,8);
      assert.ok(!('seed' in truth || 'requestedQualities' in truth));
    }
  }
});

test('The edit changes precisely 625 aligned blocks and copies the declared source',async()=>{
  const base=await fixture(control('exif-jpeg'));
  const edited=await fixture(control('jpeg-edit'));
  const before=await scan(base.files[0],1000,true);
  const after=await scan(edited.files[0],1000);
  const {source,target,transform,coordinates}=edited.truth;
  assert.equal(transform,'translate');
  assert.equal(coordinates,'xyxy-exclusive');
  assert.deepEqual(source,[80,80,280,280]);
  assert.deepEqual(target,[472,472,672,672]);
  let changes=0,errors=0;
  for(let i=0;i<before.length;i++) {
    const x=(i%125)*8,y=Math.floor(i/125)*8;
    const inside=x>=472 && x<672 && y>=472 && y<672;
    if(before[i]!==after[i])changes++;
    if(after[i]!==before[inside?i-49*125-49:i])errors++;
  }
  assert.equal(changes,625);
  assert.equal(errors,0);
});

test('Neutral YCbCr holds exactly the original luminance in all blocks', async()=>{
  const hashes = {'exif-jpeg':'26ae9ff70798d09874dfe2934990d5eeb0eab172faf08836d7f2a71e621516b0',
    'jpeg-edit':'988caec6008e07951122ba27682129b5bc9f596b3efd506fede02116be92e3ad'};
  for (const [code,digest] of Object.entries(hashes)) {
    const original=await fixture(control(code));
    const color=await makeInputs({...control(code),jpegComponents:3});
    assert.equal(color.hashes[0],digest);
    const exif=code==='exif-jpeg';
    const first=await scan(original.files[0],1000,exif);
    const second=await scan(color.files[0],1000,exif,3);
    assert.deepEqual(first,second);
  }
});

test('First APP1 binds orientation, GPS and a complete 128x128 JPEG thumbnail',async()=>{
  const {files:[file],truth}=await fixture(control('exif-jpeg'));
  const v=new DataView(await file.arrayBuffer());
  assert.equal(v.getUint32(0),0xffd8ffe1);
  assert.equal(v.getUint32(6),0x45786966);
  assert.equal(v.getUint16(10),0);
  assert.equal(v.getUint16(12),0x4949);
  const u16=i=>v.getUint16(12+i,true),u32=i=>v.getUint32(12+i,true);
  assert.equal(u16(2),42);
  function directory(at) {
    const count=u16(at),tags=new Map();
    for(let i=0;i<count;i++) {
      const p=at+2+12*i;
      tags.set(u16(p),u32(p+8));
    }
    return {get:id=>tags.get(id),next:u32(at+2+count*12)};
  }
  const first=directory(u32(4)),gps=directory(first.get(0x8825)),thumb=directory(first.next);
  assert.equal(first.get(0x112),truth.orientation);
  assert.equal(truth.orientation,1);
  assert.equal(gps.get(1),78);
  assert.equal(gps.get(3),69);
  const dms=p=>[0,8,16].reduce((n,k,i)=>n+u32(p+k)/u32(p+k+4)/60**i,0);
  assert.deepEqual([dms(gps.get(2)),dms(gps.get(4))],truth.gps);
  assert.deepEqual(truth.gps,[12.5,34.25]);
  assert.equal(thumb.get(0x103),6);
  const start=12+thumb.get(0x201),end=start+thumb.get(0x202);
  assert.equal(end,4+v.getUint16(4));
  assert.deepEqual(truth.thumbnail,[128,128]);
  await scan(file.slice(start,end),128);
});

test('Only explicit unseeded 1 MP controls bypass the regular canvas path',async()=>{
  const row=control('jpeg-edit');
  for(const change of [{seed:0},{series:[1,2]},{sizeMP:10},{fixture:'jpeg-single'}])
    await assert.rejects(fixture({...row,...change}),/Unsupported portable JPEG control/);
  const previous=Object.getOwnPropertyDescriptor(globalThis,'OffscreenCanvas');
  try {
    globalThis.OffscreenCanvas=class {constructor(){throw Error('regular canvas');}};
    for(const portableControl of [false,undefined,'true',1])
      await assert.rejects(fixture({...row,portableControl}),/regular canvas/);
  } finally {
    if(previous)Object.defineProperty(globalThis,'OffscreenCanvas',previous);
    else delete globalThis.OffscreenCanvas;
  }
});
