import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {geometry, resizedRGB} from '../../engine-source/src/dinolizer/geometry.js';
import {paintDino} from '../../engine-source/src/dinolizer/display.js';
import {dinoLabel} from '../sherloq-browser/assets/dinolizer-evaluation.js';

const assets=new URL('../sherloq-browser/assets/',import.meta.url);
const file=name=>readFileSync(new URL(name,assets),'utf8');
const inventory=JSON.parse(file('__manifest.json'));
const digest=b=>createHash('sha256').update(b).digest('hex');
const views=['overlay','paper','mask','probability','intensity'];

test('DinoLizer uses the detected area as its initial view on both panels',()=>{
  const shell=JSON.parse(file('offline-shell.json')).files;
  const panel=name=>file(name).match(/opening-panel-[a-f0-9]+\.mjs/)[0];
  const loaded=panel('app.js');
  assert.equal(loaded,panel('phone-panel.js'));
  for(const name of [loaded,'tool-workspace.js']){
    const js=file(name);
    assert.ok(js.includes('dinoLabel(display.view,language())'));
    assert.equal(digest(js),shell[name].sha256);
  }
  assert.equal(digest(file('dinolizer-evaluation.js')),shell['dinolizer-evaluation.js'].sha256);
  assert.ok(file('tool-client.js').includes("views=dino?['"+views.join("','")+"']"));
  for(const lang of ['en','fr']){
    const labels=views.map(view=>dinoLabel(view,lang));
    assert.equal(new Set(labels).size,views.length);
    assert.ok(labels.every((label,i)=>label.length && label!==views[i]));
  }
});

test('The outline covers only positive pixels and crosses export strip boundaries',()=>{
  const width=10,height=8,size=width*height,mask=new Uint8Array(size);
  const probability=new Float32Array(size).fill(.5);
  for(let y=1;y<7;y++)for(let x=2;x<8;x++){
    mask[width*y+x]=1;probability[width*y+x]=x<5 ? .51 : .99;
  }
  const input={width,height,mask,probability,rgb:new Uint8Array(3*size).fill(64)};
  const original=structuredClone(input);
  const draw=(mode,y=0,h=height)=>paintDino(input,mode,{x:0,y,step:1,width,height:h}).data;
  for(const mode of views){
    const whole=draw(mode);
    assert.deepEqual([...whole],[...draw(mode,0,4),...draw(mode,4,4)]);
  }
  const yellow=draw('overlay'),redBlue=draw('paper'),mono=draw('mask');
  for(let n=0;n<size;n++){
    const color=p=>[...p.slice(n*3,n*3+3)];
    assert.deepEqual(color(redBlue),mask[n]?[127,0,0]:[0,0,127]);
    assert.deepEqual(color(mono),Array(3).fill(mask[n]*255));
    if(!mask[n])assert.deepEqual(color(yellow),[64,64,64]);
  }
  assert.ok(yellow[3*12+1]>yellow[3*44+1]);
  assert.equal(yellow[3*44],yellow[3*45]);
  assert.deepEqual(input,original);
});

test('DinoLizer keeps native inputs and expands shorter sides with bicubic filtering',()=>{
  const a=geometry(504,613),rgb=new Uint8Array(504*613*3);
  assert.strictEqual(resizedRGB(rgb,504,613,a),rgb);
  const b=geometry(243,191);
  assert.deepEqual([b.width,b.height],[1146,901]);
  const data=Uint8Array.from({length:3*243*191},(_,i)=>(i*31+Math.floor(i/71)*17+i%8)&255);
  assert.equal(digest(resizedRGB(data,243,191,b)),'aa2c626e496a4625f59f558d356592b878a855babd3d40e554306c2bcf786e74');
  assert.throws(()=>geometry(1,200000),{code:'MEMORY_LIMIT'});
});

test('Each variant selects its own verified weight index and thirteen files',()=>{
  const base='unified-engine/src/dinolizer/';
  const features=JSON.parse(file('feature-catalog.json')).features;
  for(const [name,id] of [['full','m2.dinolizer'],['mini','m2.dinolizer-mini']]){
    const feature=features.find(f=>f.id===id);
    const dir=base+name+'/';
    const index=JSON.parse(readFileSync(new URL('../../engine-source/src/dinolizer/'+name+'/weights.json',import.meta.url)));
    assert.equal(index.parts.length,13);
    assert.equal(feature.resources.filter(k=>k.endsWith('.bin')).length,13);
    for(const part of index.parts){
      const key=dir+part.file,entry=inventory.files[key];
      assert.ok(feature.resources.includes(key));
      assert.equal(entry.size,part.bytes);
      assert.equal(entry.sha256,part.sha256);
    }
  }
});
