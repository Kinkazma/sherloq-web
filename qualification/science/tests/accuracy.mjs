// Pure numeric controls. --cases emits individual compact traces to a test reader.
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {createTrace} from '../traces.mjs';

const hash=v=>createHash('sha256').update(v).digest('hex');
const cases=process.argv.includes('--cases');
const ratios=[],sizes=[];
function trace(w,h,c,bytes) {
  const sink=createTrace(w,h,c);
  sink.add(bytes);
  return sink.finish();
}
function pair(kind,w,h,c,a,b) {
  const left=trace(w,h,c,a),right=trace(w,h,c,b);
  let exact=0,pixels=0;
  for(let i=0;i<a.length;i+=c){
    let delta=0;
    for(let j=0;j<c;j++)delta+=(a[i+j]-b[i+j])**2;
    exact+=delta;
    if(delta)pixels++;
  }
  const estimate=left.sketch.reduce((s,v,i)=>s+(v-right.sketch[i])**2,0);
  assert.notEqual(hash(a),hash(b));
  if(cases){
    const raster=(v,t)=>({width:w,height:h,colorType:[0,0,4,2,6][c],bitDepth:8,role:'result',
      ext:'png',hash:hash(v),sampleSha256:hash(v),trace:t});
    console.log(JSON.stringify({kind,left:raster(a,left),right:raster(b,right),estimate,exact,pixels}));
  }else if(kind==='noise'){
    ratios.push(Math.sqrt(estimate/exact));
    sizes.push(JSON.stringify(left).length);
  }
  return {kind,exact,estimate,pixels};
}

// A collision in the sketch is deliberately easy. Full decoded SHA-256
// remains separate. Choose two locations with the same signed bucket.
function collision(){
  const seen=new Map();
  for(let y=0;y<16;y++)for(let x=0;x<16;x++){
    const a=new Uint8Array(4096);
    a[64*y+x]=1;
    const t=trace(64,64,1,a),id=t.sketch.findIndex(v=>v!==0);
    const key=(id+1)*t.sketch[id];
    if(seen.has(key))return pair('collision',64,64,1,seen.get(key),a);
    seen.set(key,a);
  }
  throw Error('Expected a deterministic bucket collision');
}
const hidden=collision();
assert(hidden.estimate===0&&hidden.exact===2);
const blank=new Uint8Array(64*64*4),one=blank.slice();one[3]=255;
const alpha=pair('alpha',64,64,4,blank,one);
assert(alpha.estimate===alpha.exact);
const other=new Uint8Array(blank.length).fill(255);
const level=pair('level',64,64,4,blank,other);
let state=92816;
const random=()=>{state^=state<<13;state^=state>>>17;state^=state<<5;return state>>>0;};
for(let i=0;i<96;i++){
  const w=143,h=145,c=i%4+1;
  const a=Uint8Array.from({length:w*h*c},()=>random()&255);
  const b=a.slice();
  for(let k=0;k<b.length;k++)if((random()%5)===0)b[k]^=1<<(random()%4);
  pair('noise',w,h,c,a,b);
}
if(!cases){
  ratios.sort((a,b)=>a-b);
  const errors=ratios.map(r=>Math.abs(1-r)).sort((a,b)=>a-b);
  const data=Uint8Array.from({length:3e6},()=>random()&255);
  trace(1000,1000,3,data);
  const ms=[];
  for(let i=0;i<7;i++){
    const start=performance.now();
    trace(1000,1000,3,data);
    ms.push(performance.now()-start);
  }
  console.log(JSON.stringify({node:process.version,platform:process.platform,arch:process.arch,
    cases:ratios.length,rmseRatioRange:[ratios[0],ratios.at(-1)],medianRelativeError:errors[47],
    p95RelativeError:errors[91],maxTraceBytes:Math.max(...sizes),alpha,hidden,level,
    oneMpxRgbMedianTraceMs:ms.sort((a,b)=>a-b)[3]}));
}
