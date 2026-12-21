// Only small numerical arrays and transient PNG test vectors in memory.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {png} from '../../tests/vectors.mjs';
import {inspectPng,pngBands} from '../../scientific.mjs';
import {fillChart,auditGradient} from './gradients.mjs';

const catalogue=JSON.parse(await readFile(new URL('../../../plans/catalog.json',import.meta.url),'utf8'));
const paramsFor=method=>catalogue.variants.gradients.find(g=>g.params.method===method).params;
const bytes=(width,height,channels=3)=>new Uint8Array(width*height*channels);

// An independent test construction. Evaluate the 3x3 neighbourhood directly
// rather than using the oracle's decomposition into panel, axis and edge.
function vector(method,width=79,height=67,{channels=3,dropHalo=null,side=-1}={}) {
  const sobel=method==='sobel';
  const input=fillChart({width,height,channels:4,pixels:new Uint8ClampedArray(width*height*4)});
  const level=(x,y)=>input[(y*width+x)*4];
  const gradients=[];
  let peakX=0,peakY=0,peakL1=0;
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    let u=0,v=0;
    for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++){
      const missing=x+j<0||x+j>=width||y+i<0||y+i>=height;
      const cut=dropHalo!==null&&y===dropHalo&&i===side;
      if(!sobel&&(missing||cut))continue;
      const col=x+j<0||x+j>=width?x-j:x+j;
      const line=y+i<0||y+i>=height||cut?y-i:y+i;
      const weight=sobel ? (i&&j?1:2) : (i&&j?4:7);
      const vote=(level(col,line)-level(x,y))*weight;
      u+=j*vote;v+=i*vote;
    }
    gradients.push([u,v]);
    peakX=Math.max(peakX,Math.abs(u));
    peakY=Math.max(peakY,Math.abs(v));
    peakL1=Math.max(peakL1,Math.abs(u)+Math.abs(v));
  }
  if(sobel)assert.deepEqual([peakX,peakY,peakL1],[256,256,512]);
  const out=bytes(width,height,channels);
  const stretch=v=>Math.max(0,Math.min(255,(Math.trunc(v)-120)*17));
  let i=0;
  for (const [u,v] of gradients) {
    if(sobel) {
      out[i]=stretch(127+127*u/peakX);out[i+1]=stretch(127+127*v/peakY);
      out[i+2]=stretch(255*(Math.abs(u)+Math.abs(v))/peakL1);
    } else {
      const angle=Math.atan2(u,v);
      out[i]=u||v ? (1-Math.cos(angle))*127.5 : 127;
      out[i+1]=u||v ? (1-Math.sin(angle))*127.5 : 127;
      out[i+2]=Math.min(255,Math.sqrt(u*u+v*v)/9);
    }
    if(channels===4) out[i+3]=255;
    i+=channels;
  }
  const inputPng=()=>png(width,height,input,4,true);
  const outputPng=()=>png(width,height,out,channels);
  return {input,out,run:options=>auditGradient({width,height,params:paramsFor(method),
    inspectPng,pngBands,source:inputPng(),output:outputPng(),...options})};
}

test('global coordinates, exact input levels, both signs and staggered horizontal fronts',()=>{
  const width=67,height=37;
  const chart=fillChart({width,height,channels:3,pixels:bytes(width,height)});
  const grey=(x,y)=>chart[(y*width+x)*3];
  assert.deepEqual([[0,1],[4,1],[0,4],[4,4],[8,8]].map(([x,y])=>grey(x,y)),[32,96,96,160,32]);
  for(let cut=2;cut<=height-2;cut++) {
    const changes=[0,1,2,3].map(k=>Math.ceil(k*width/4)+1)
      .map(x=>grey(x,cut)-grey(x,cut-1));
    assert.deepEqual(changes.filter(Boolean).map(Math.abs),[64]);
  }
  for(const [w,h] of [[1000,1000],[4000,2500],[6000,5000]]) {
    const slice=(y,n)=>fillChart({width:w,height:h,y,channels:3,pixels:bytes(w,n)});
    const start=Math.floor(h/2)-1;
    const two=slice(start,2);
    assert.deepEqual(two.subarray(0,w*3),slice(start,1));
    assert.deepEqual(two.subarray(w*3),slice(start+1,1));
  }
  for(const bad of [{y:-1},{y:height},{height:15},{width:63},{channels:1},
                     {pixels:bytes(width,1).subarray(1)},{width:6000,height:5001}])
    assert.throws(()=>fillChart({width,height,channels:3,pixels:bytes(width,1),...bad}),RangeError);
});

for (const method of ['sobel','krawetz']) {
  test(method+': two axes, intersections, panel joins, physical edges and variable final strip',async()=>{
    for(const [w,h,c] of [[64,16,3],[79,67,4],[101,34,3]]) {
      const row=await vector(method,w,h,{channels:c}).run({rowsPerStrip:7});
      assert.equal(row.status,'PASSED',JSON.stringify(row));
      assert.equal(row.changedPixels,0);
      assert.equal(row.checkedPixels,w*h);
      assert.equal(row.excludedPixels,0);
      assert.equal(row.first,null);
      assert.deepEqual(row.channelChanges,[0,0,0,0]);
      const counters=Object.values(row.regions);
      assert.ok(counters.every(v=>v.checkedPixels>0&&v.changedPixels===0));
      assert.equal(counters.reduce((n,r)=>n+r.checkedPixels,0),w*h);
      assert.equal(row.regions.frame.checkedPixels,2*(w+h)-4);
      assert.equal(row.seams.boundaries,Math.floor((h-1)/7));
      assert.ok(row.seams.upper.checkedPixels>0);
      assert.deepEqual(row.seams.upper,row.seams.lower);
      assert.ok(JSON.stringify(row).length<1600);
    }
  });

  test(method+': one missing halo above row 32 corrupts the lower side only',async()=>{
    const row=await vector(method,79,67,{dropHalo:32}).run({rowsPerStrip:16});
    assert.equal(row.status,'FAILED_NUMERICAL');
    assert.equal(row.first[1],32);
    assert.ok(row.seams.lower.changedPixels>0);
    assert.equal(row.seams.upper.changedPixels,0);
    assert.ok(row.regions.yRise.changedPixels+row.regions.yFall.changedPixels>0);
    assert.ok(row.maxAbs>0);
    assert.equal(row.seams.excitedBoundaries,4);
  });

  test(method+': missing look-ahead at row 20, independently of PNG band boundaries',async()=>{
    const row=await vector(method,79,67,{dropHalo:20,side:1}).run({rowsPerStrip:7});
    assert.equal(row.status,'FAILED_NUMERICAL');
    assert.equal(row.first[1],20);
    assert.equal(row.seams.lower.changedPixels,0);
    assert.ok(row.seams.upper.changedPixels>0);
    assert.equal(row.seams.excitedBoundaries,9);
  });
}

test('one numerical error, one alpha error, explicit localization and no guessed seams',async()=>{
  const {out,run}=vector('sobel',79,67,{channels:4});
  out[4*(33*79+12)+1]^=1;
  out[out.length-1]=250;
  const row=await run();
  assert.equal(row.status,'FAILED_NUMERICAL');
  assert.equal(row.seams,null);
  assert.deepEqual(row.first,[12,33,1]);
  assert.equal(row.changedPixels,2);
  assert.equal(row.maxAbs,5);
  assert.deepEqual(row.channelChanges,[0,1,0,1]);
  assert.equal(row.regions.frame.changedPixels,1);
});

test('the first and last replicated lines cannot prove a halo was fetched',async()=>{
  const {run}=vector('krawetz');
  const each=await run({rowsPerStrip:1});
  assert.equal(each.seams.excitedBoundaries,64);
  assert.equal(each.seams.boundaries,66);
  const edgeOnly=await run({rowsPerStrip:66});
  assert.equal(edgeOnly.seams.boundaries,1);
  assert.equal(edgeOnly.seams.excitedBoundaries,0);
  assert.equal(edgeOnly.seams.lower.checkedPixels,0);
  assert.equal((await run({rowsPerStrip:67})).seams.boundaries,0);
});

test('no verdict for changed inputs, methods or views, no silent layout conversion',async()=>{
  const {input,run}=vector('sobel');
  const params=paramsFor('sobel');
  for(const override of [{mode:1},{view:'field'},{border:'omit'},{intensity:94},{extra:1},
                         {sampleStep:2},{equalize:true},{toneBeforeEqualize:true},{method:'disk'}])
    assert.equal((await run({params:{...params,...override}})).status,'INCONCLUSIVE');
  for(const bad of [false,0,1.5,68])assert.equal((await run({rowsPerStrip:bad})).status,'INCONCLUSIVE');
  assert.equal((await run({output:png(79,67,bytes(79,67,1),1)})).status,'INCONCLUSIVE');
  const wrong=await run({output:png(78,67,bytes(78,67))});
  assert.equal(wrong.status,'FAILED_NUMERICAL');
  assert.equal(wrong.reason,'output-dimensions');
  assert.equal(wrong.changedPixels,null);
  input[3]=0;
  assert.equal((await run()).status,'INCONCLUSIVE');
  input[3]=255;input[input.length-2]^=1;
  assert.equal((await run()).status,'INCONCLUSIVE');
});

test('gaps, duplicate bands, borrowed width, unreadable or oversized PNG cannot pass',async()=>{
  const {run}=vector('sobel');
  for(const mutate of [s=>({...s,y:s.y+1}),s=>({...s,width:80}),s=>({...s,channels:4}),
                       s=>({...s,pixels:s.pixels.subarray(3)}),s=>({...s,height:0}),s=>null,s=>[s,s]]) {
    async function* faulty(file){
      for await(const strip of pngBands(file)){
        if(strip.channels===4||strip.y!==32)yield strip;
        else {
          const value=mutate(strip);
          if(Array.isArray(value))yield*value;
          else if(value)yield value;
        }
      }
    }
    const row=await run({pngBands:faulty});
    assert.equal(row.status,'INCONCLUSIVE');
    assert.equal(row.checkedPixels,0);
    assert.equal(row.changedPixels,null);
  }
  const invalid=new Uint8Array(await png(64,16,bytes(64,16)).arrayBuffer());
  invalid[invalid.length-1]^=1;
  assert.equal((await run({output:new Blob([invalid])})).status,'INCONCLUSIVE');
  new DataView(invalid.buffer).setUint32(16,8200);
  assert.equal((await run({output:new Blob([invalid])})).reason,'output-png-limits');
  const result=await run({inspectPng:()=>{throw Error('private-example');}});
  assert.equal(result.status,'INCONCLUSIVE');
  assert.ok(!JSON.stringify(result).includes('private-example'));
});
