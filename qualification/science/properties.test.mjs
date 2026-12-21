import {test} from 'node:test';
import assert from 'node:assert/strict';
import {png,jpeg,context,status,OK,BAD,UNKNOWN} from './tests/vectors.mjs';

const q=Math.SQRT1_2;
const eigen={mean:[128,128,128],eigenvectors:[q,q,0,-q,q,0,0,0,1],eigenvalues:[24,32/3,4/3],channelOrder:'BGR'};
const corners=[0,6,6,0,-6,-6,0,4,-4,0,-4,4,2,0,0,-2,0,0].map(v=>128+v);
const mono=arr=>arr.flatMap(v=>[v,v,v]);
const projections={
  project:mono([255,0,127,127,127,127]),
  distance:mono([0,0,255,255,90,90]),
  crossprod:[127,127,127, 127,127,127, 0,127,127, 255,127,127, 127,255,0, 127,0,255]
};
async function pca(mode,{data=eigen,pixels=projections[mode],component=0,equalize=false}={}) {
  const truth={synthetic:true,fixture:'color-chart',width:6,height:2};
  return context('colors.pca',{source:png(6,2,[...corners,...corners]),truth,
    data,params:{mode,component,invert:false,equalize},
    output:png(6,2,[...pixels,...(equalize?pixels:projections[mode])])});
}

test('PCA equalization checks the population CDF after quantization, on each channel',async()=>{
  const views={
    project:mono([255,0,204,204,204,204]),
    distance:mono([0,0,255,255,128,128]),
    crossprod:[204,204,204, 204,204,204, 0,204,204, 255,204,204, 204,255,0, 204,0,255]
  };
  for(const [mode,pixels] of Object.entries(views)){
    const r=await status(await pca(mode,{equalize:true,pixels}),OK);
    assert.equal(r.checks.at(-2).id,'pca-cdf-envelope');
    assert.match(r.scope,/-histogram-rgb8$/);
    await status(await pca(mode,{equalize:true}),BAD);
    const mutated=pixels.slice();
    mutated[2]^=16;
    await status(await pca(mode,{equalize:true,pixels:mutated}),BAD);
  }
  for(const peak of [204,217,254])
    await status(await pca('project',{equalize:true,pixels:mono([peak,0,204,204,204,204])}),
      BAD,'pca-cdf-envelope');
});

test('PCA recovers each view on a rotated orthogonal frame and respects valid sign choices',async()=>{
  for(const mode of Object.keys(projections)){
    await status(await pca(mode),OK);
    const pixels=projections[mode].slice();
    pixels[7]+=2;
    const r=await status(await pca(mode,{pixels}),BAD,'pca-render-rgb8');
    assert.deepEqual(r.checks.at(-1).stats.first,[2,0]);
  }
  const signed={...eigen,eigenvectors:[-q,-q,0,-q,q,0,0,0,1]};
  await status(await pca('distance',{data:signed}),OK);
  await status(await pca('project',{data:signed}),BAD,'pca-render-rgb8');
  await status(await pca('project',{component:1}),BAD,'pca-render-rgb8');
});

test('A trace-preserving swap, stale mean, non-finite entry and nonorthogonal rows all fail',async()=>{
  const make=fields=>pca('distance',{data:{...eigen,...fields}});
  await status(await make({eigenvalues:[23,35/3,4/3]}),BAD,'population-eigenpairs');
  await status(await make({mean:[128,128,129]}),BAD,'population-mean-bgr');
  await status(await make({eigenvectors:[q,q,0,q,q,0,0,0,1]}),BAD,'orthonormal');
  await status(await make({eigenvalues:[24,NaN,4/3]}),BAD,'invalid-pca-basis');
  const pixels=projections.project.slice();
  pixels.fill(254,0,3);
  const r=await status(await pca('project',{pixels}),BAD,'pca-render-rgb8');
  assert.equal(r.checks.at(-1).stats.inconsistent,1);
});

const chart=[0,255,125,75,165,25,90,180];
function steps(method,change) {
  const width=32,height=8;
  const truth={synthetic:true,fixture:'color-chart',width,height,palette:chart.map(x=>[x,x,x])};
  const source=[],output=[];
  const sobel=method==='sobel';
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    source.push(...truth.palette[x>>2]);
    // Analytic step heights here are 255,130,50,90,140,65,90.
    const magnitudes=[0,255,216,83,150,233,108,150,0];
    const signed=[0,1,-1,-1,1,-1,1,1,0];
    const i=((x+1)%4<2)?Math.floor((x+1)/4):0;
    const color=sobel ? [signed[i]>0?255:signed[i]<0?0:119,119,i===1?255:0] :
      [127,signed[i]>0?0:signed[i]<0?255:127,magnitudes[i]];
    output.push(...color);
  }
  change?.(output,source);
  const params={method,view:'native',luma:'bt601',mode:2,intensity:sobel?95:0,kernelSize:3,
    invert:false,equalize:false,sampleStep:1,preSigma:0,border:sobel?'reflect':'omit'};
  return context('detail.gradient',{truth,params,source:png(width,height,source),output:png(width,height,output)});
}
test('Gradient tests discriminate orientation, a missing edge and a one-pixel error',async()=>{
  for(const method of ['krawetz','sobel']){
    const r=await status(await steps(method),OK);
    assert.deepEqual(r.checks.at(-1).stats,{edgePixels:28,plateauPixels:36,changedPixels:0,first:null,excludedPixels:192});
    await status(await steps(method,o=>o.fill(0)),BAD,'vertical-steps');
    await status(await steps(method,o=>o[(32+3)*3]=10),BAD,'vertical-steps');
    await status(await steps(method,(o,s)=>s[0]=3),UNKNOWN,'unexpected-gradient-source');
  }
  await status(await steps('krawetz',o=>o[(32+4)*3+1]=255),BAD,'vertical-steps');
  // The lower half is outside the swatch contract.
  await status(await steps('krawetz',o=>o.fill(0,32*4*3)),OK);
});

async function ela(lossless,levels,{linear=true,scale=100,off=false,equalize=false}={}) {
  const truth={width:8,height:8,synthetic:true,fixture:lossless?'color-chart':'jpeg-edit'};
  const params={linear,scale,quality:75,grayscale:false,contrast:20};
  if(lossless)params.recompression={codec:'png',lossless:true};
  if(equalize)params.equalization={method:'histogram'};
  const codec=lossless ? {codec:'png',lossless:true,losslessVerification:{
    comparedSamples:192,maximumAbsoluteError:off?1:0}} : {options:{quality:off?74:75}};
  const out=Array.from({length:192},(_,i)=>levels[i%levels.length]);
  return context('ela.classic',{truth,params,codec,source:lossless?png(8,8,Array.from(out.keys())):jpeg(),
    output:png(8,8,out)});
}
test('Lossless recompression constrains every output code independently of the reported error',async()=>{
  await status(await ela(true,[0]),OK);
  await status(await ela(true,[0,0,1]),BAD,'residual-codes');
  await status(await ela(true,[0],{off:true}),BAD,'lossless-codec');
});
test('ELA inverse transfer rejects impossible levels, flags flat JPEG output and excludes equalization',async()=>{
  const r=await status(await ela(false,[0,93,217,255]),OK);
  assert.equal(r.checks.at(-1).stats.admitted,4);
  await status(await ela(false,[0,93,216,255]),BAD,'residual-codes');
  await status(await ela(false,[0,93,217],{off:true}),BAD,'jpeg-quality');
  await status(await ela(false,[0]),UNKNOWN,'uninformative-jpeg-residual');
  await status(await ela(false,[0,93,217],{equalize:true}),UNKNOWN,'unsupported-ela-transfer');
  await status(await ela(false,[0,18,38,54],{linear:false,scale:50}),OK);
  await status(await ela(false,[0,19,38,54],{linear:false,scale:50}),BAD,'residual-codes');
});

test('Inverting the ELA transfer accepts the full integer range and no other levels',async()=>{
  for(const linear of [true,false])for(const scale of [20,50,100]){
    const seen=new Set();
    for(let d=0;d<256;d++){
      const x=Math.round(scale*(linear?d:Math.sqrt(d*255)/20));
      seen.add(Math.min(255,Math.max(0,Math.floor(255*(x-25)/205))));
    }
    const r=await status(await ela(false,[...seen],{linear,scale}),OK);
    const {admitted,distinct}=r.checks.at(-1).stats;
    assert.equal(admitted,seen.size);
    assert.equal(distinct,seen.size);
  }
});

test('Unsupported views remain open, while wrong raster shape or stale parameters fail on supported views',async()=>{
  const gradient=await steps('krawetz');
  gradient.row.params.view='coherence';
  gradient.artifacts.clear();
  await status(gradient,UNKNOWN,'unsupported-gradient');
  const fields=await pca('distance');
  fields.row.params.component=1;
  await status(fields,BAD,'wrong-render-parameters');
  const ctx=await ela(true,[0]);
  ctx.artifacts.set('out.png',png(4,16,Array(192).fill(0)));
  await status(ctx,BAD,'wrong-output-dimensions');
  ctx.truth.synthetic=false;
  await status(ctx,UNKNOWN,'full-synthetic-frame-required');
});
