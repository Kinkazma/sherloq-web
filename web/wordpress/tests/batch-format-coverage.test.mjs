import assert from 'node:assert/strict';
import test from 'node:test';
import {IMAGE_IMPORT_FORMATS,isCameraRaw} from '../sherloq-browser/assets/unified-engine/src/media-format.js';
import {imageAccept,isImportImage} from '../sherloq-browser/assets/media-settings.js';
import {createBatchImporter,IMPORT_LIMITS,safeName} from '../sherloq-browser/assets/batch-import.js';
import {displayBlob} from '../sherloq-browser/assets/batch-runner.js';

const formats=new Set([...IMAGE_IMPORT_FORMATS.flatMap(f=>f.extensions),'pbm','pgm',
  'arw','cr2','cr3','dng','nef','orf','pef','raf','rw2']);
const file=(name,size=1)=>new File([new Uint8Array(size)],name);
const importer=overrides=>createBatchImporter({
  artifactStoreFactory:()=>new Map(),
  identify:async blob=>({width:1,height:1,thumbnail:new Blob(),hash:blob.name}),
  ...overrides
});

test('the picker and Batch route every registered suffix to the original file',async()=>{
  assert.deepEqual(new Set(imageAccept.split(',')),new Set(['image/*',...[...formats].map(x=>'.'+x)]));
  const batch=await importer({});
  const files=Array.from(formats,ext=>file('origin.'+ext.toUpperCase()));
  const {images,errors}=await batch.import(files);
  assert.deepEqual(errors,[]);
  assert.equal(images.length,formats.size);
  for(const [i,image] of images.entries()){
    assert.equal(image.blob,files[i]);
    assert(isImportImage(image.name));
    assert(!isImportImage(image.name+'.txt'));
  }
  assert(isCameraRaw(safeName('a'.repeat(160)+'.NEF')));
  await batch.clear();
});

test('a refused file does not consume the next file’s allowance',async()=>{
  const batch=await importer({limits:{...IMPORT_LIMITS,entries:2,expandedBytes:10}});
  const {images,errors}=await batch.import([file('a.png',6),file('b.tga',5),file('c.qoi',2)]);
  assert.deepEqual(images.map(i=>i.name),['a.png','c.qoi']);
  assert.deepEqual(errors.map(e=>e.name),['b.tga']);
  await batch.clear();
});

test('odd heights reuse a single RGBA band without copying stale rows',async t=>{
  const rows=[],buffers=new Set(),ctx={
    createImageData:(w,h)=>({data:new Uint8ClampedArray(4*w*h)}),
    putImageData(frame,x,y,dx,dy,w,h){
      buffers.add(frame);
      assert.deepEqual([x,y,dx,dy,w],[0,rows.length,0,0,2]);
      for(let i=0;i<h;i++){
        const rgb=[y+i,54,102,255];
        assert.deepEqual([...frame.data.slice(8*i,8*i+8)],[...rgb,...rgb]);
        rows.push(y+i);
      }
    }
  };
  const old=Object.getOwnPropertyDescriptor(globalThis,'OffscreenCanvas');
  t.after(()=>{if(old)Object.defineProperty(globalThis,'OffscreenCanvas',old);else delete globalThis.OffscreenCanvas;});
  globalThis.OffscreenCanvas=class {getContext(){return ctx;} async convertToBlob(){return new Blob();}};
  const client={async readWindow(surface,{width,height,y}){
    const data=new Uint8Array(width*height*3);
    for(let i=0;i<height;i++)data.set([y+i,54,102,y+i,54,102],i*6);
    return {width,height,data};
  }};
  await displayBlob(client,{width:2,height:67});
  assert.equal(rows.length,67);
  assert.equal(buffers.size,1);
});
