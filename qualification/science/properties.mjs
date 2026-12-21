// Independent properties of the reported result and the final raster.
// The oracle reads only the source and exports, never the active renderer.
import {inspectPng, pngBands, openHash} from './scientific.mjs';
import {expect, need, inspectOutput} from './raster.mjs';
import {parseHeader} from './jpeg.mjs';

async function rgbLayout(file,truth,output) {
  const shape=output ? await inspectOutput(file) : await inspectPng(file);
  const admit=output ? expect : need;
  admit(shape.width===truth.width && shape.height===truth.height,
    output ? 'wrong-output-dimensions' : 'unexpected-input-layout');
  admit([2,6].includes(shape.colorType),output ? 'non-rgb-output' : 'non-rgb-input');
}

async function *paired(source,target) {
  const output=pngBands(target);
  try {
    for await (const input of pngBands(source)) {
      const {done,value}=await output.next();
      expect(!done && value.y===input.y && value.height===input.height,'wrong-output-layout');
      yield [input,value];
    }
    expect((await output.next()).done,'extra-output-rows');
  } finally {await output.return();}
}

const vector=(v,n)=>Array.isArray(v) && v.length===n && v.every(Number.isFinite);
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const determinant=(a,b,c)=>a[0]*(b[1]*c[2]-b[2]*c[1])+
  a[1]*(b[2]*c[0]-b[0]*c[2])+a[2]*(b[0]*c[1]-b[1]*c[0]);

// Verify a spectral decomposition directly. An independent eigensolver
// might choose opposite signs or a different basis for repeated roots.
function verifyBasis(ctx,sums,products,n,V,mean,eigenvalues) {
  const mu=sums.map(v=>v/n);
  const cov=products.map((row,i)=>row.map((v,j)=>v/n-mu[i]*mu[j]));
  const trace=cov[0][0]+cov[1][1]+cov[2][2];
  const meanError=Math.max(...mean.map((v,i)=>Math.abs(v-mu[i])));
  const traceError=Math.abs(trace-eigenvalues.reduce((a,b)=>a+b,0));
  let residual=0,orthogonal=0;
  for(let i=0;i<3;i++)for(let j=0;j<3;j++){
    orthogonal=Math.max(orthogonal,Math.abs(dot(V[i],V[j])-Number(i===j)));
    residual=Math.max(residual,Math.abs(dot(cov[j],V[i])-eigenvalues[i]*V[i][j]));
  }
  // Exact integer moments on this side. Allow for ordered binary64 sums
  // of centered products on the other side, up to 30 million pixels.
  const tolerance=Math.max(1,trace)*Math.max(1e-11,4*n*Number.EPSILON);
  ctx.check('population-mean-bgr',meanError<=1e-10,{pixels:n,meanError,tolerance:1e-10});
  ctx.check('orthonormal',orthogonal<=1e-10,{orthogonal,tolerance:1e-10});
  ctx.check('ordered-spectrum',eigenvalues.every((x,i)=>x>=0 && (!i||x<=eigenvalues[i-1])));
  ctx.check('population-eigenpairs',residual<=tolerance && traceError<=tolerance,{traceError,residual,tolerance});
  return !ctx.checks.some(c=>!c.ok);
}

// In the orthonormal frame, distance to axis A is the length of the
// projection onto the other two axes. The signed vector uses a quarter
// turn in that plane, respecting the handedness of the reported basis.
function projector(V,mean,{component:i,mode}) {
  const a=V[i], b=V[(i+1)%3], c=V[(i+2)%3], sign=Math.sign(determinant(a,b,c));
  const centered=[0,0,0], value=new Float64Array(mode==='crossprod'?3:1);
  return (samples,k)=>{
    for(let j=0;j<3;j++)centered[j]=samples[k+2-j]-mean[j];
    if(mode==='project')value[0]=dot(a,centered);
    else {
      const u=dot(b,centered),v=dot(c,centered);
      if(mode==='distance')value[0]=Math.hypot(u,v);
      else for(let j=0;j<3;j++)value[2-j]=sign*(v*b[j]-u*c[j]);
    }
    return value;
  };
}

// The display is histogram-equalized *after* truncating each channel.
// Accumulate both extremes of the admissible input histogram so a floating
// point tie never turns one changed raw level into a false global failure.
// Use monotonic binary32 operations on both corners of the enclosing box.
function level(count,denominator){
  const y=Math.fround(Math.fround(count)*Math.fround(255/Math.fround(denominator)));
  const even=y%1===.5 && Math.floor(y)%2===0;
  return Math.min(255,Math.max(0,even?Math.floor(y):Math.round(y)));
}

async function cdfEnvelope(source,project,count,low,high,tolerance,n) {
  const cdf=Array.from({length:count},()=>({lower:new Uint32Array(256),upper:new Uint32Array(256)}));
  for await (const {pixels,channels} of pngBands(source)) {
    for(let k=0;k<pixels.length;k+=channels) {
      const values=project(pixels,k);
      for(let i=0;i<count;i++){
        const x=255*(values[i]-low[i])/(high[i]-low[i]);
        cdf[i].lower[Math.min(255,Math.floor(x+tolerance))]++;
        cdf[i].upper[Math.max(0,Math.floor(x-tolerance))]++;
      }
    }
  }
  return cdf.map(({lower,upper})=>{
    for(let k=1;k<256;k++){lower[k]+=lower[k-1];upper[k]+=upper[k-1];}
    need(lower[0]>0 && upper[0]<n && lower[255]===n && upper[255]===n,'degenerate-pca-histogram');
    const min0=lower[0],max0=upper[0];
    for(let k=1;k<256;k++){
      lower[k]=level(Math.max(0,lower[k]-max0),n-min0);
      upper[k]=level(upper[k]-min0,n-max0);
    }
    lower[0]=upper[0]=0;
    return {lower,upper,min0,max0};
  });
}

// A class in the equalized output is the image of one or more adjacent
// input bins. Its upper cumulative rank must map to this very class.
function possibleRanks(hist,eq,n){
  let invalid=0,first=null;
  for(let i=0;i<3;i++){
    const h=hist[i],{min0,max0}=eq[i%eq.length],cap=Math.min(max0,h[0]);
    if(h[0]<min0||h[255]===0){
      invalid++;first??=[i,h[0]<min0?0:255];
    }
    let cdf=h[0];
    for(let k=1;k<256;k++)if(h[k]){
      cdf+=h[k];
      if(k<level(cdf-cap,n-min0)||k>level(cdf-min0,n-cap)){
        invalid++;first??=[i,k];
      }
    }
  }
  return {invalid,first};
}

// A whole pair provides a stronger check. Apply the empirical CDF to the
// actual raw raster. Only the digest of the expected RGB stream is retained.
async function pairedRendering(target,hist,n,equalized,basis){
  const hash=await openHash(),frame=await openHash();
  frame.update(new TextEncoder().encode(JSON.stringify(basis)));
  const maps=hist.map(h=>{
    const first=h.findIndex(v=>v>0);
    need(h[first]<n,'constant-pca-pair');
    let sum=0;
    return h.map((v,k)=>k<=first?0:level(sum+=v,n-h[first]));
  });
  let changed=0;
  for await (const {pixels,channels} of pngBands(target)){
    const buffer=new Uint8Array(3*pixels.length/channels);
    for(let k=0,j=0;k<pixels.length;k+=channels){
      let different=false;
      for(let i=0;i<3;i++){
        const x=pixels[k+i];
        const y=equalized?x:maps[i][x];
        buffer[j++]=y;
        if(y!==x)different=true;
      }
      if(different)changed++;
    }
    hash.update(buffer);
  }
  return {role:equalized?'equalized':'base',frameSha256:frame.digest('hex'),
    rgbSha256:hash.digest('hex'),changedPixels:equalized?null:changed};
}

async function pca(ctx,doc,target) {
  const {source,truth,check,row:{params:p}}=ctx;
  ctx.scope='pca/population-basis-and-'+p.mode+(p.equalize?'-histogram':'')+'-rgb8';
  await rgbLayout(source,truth,false);
  const n=truth.width*truth.height;
  need(n<=30e6,'pca-population-limit');
  const {mean,eigenvalues,eigenvectors,channelOrder}=doc.data??{};
  expect(channelOrder==='BGR' && vector(mean,3) && vector(eigenvalues,3) && vector(eigenvectors,9) &&
    mean.every(x=>x>=0&&x<=255) && eigenvectors.every(x=>Math.abs(x)<=1+1e-10) &&
    eigenvalues.every(x=>Math.abs(x)<=3*255**2),'invalid-pca-basis');
  const V=[0,3,6].map(k=>eigenvectors.slice(k,k+3));
  const project=projector(V,mean,p);
  const sums=[0,0,0],products=sums.map(()=>[0,0,0]);
  const low=[Infinity,Infinity,Infinity],high=[-Infinity,-Infinity,-Infinity];
  for await (const {pixels,channels} of pngBands(source)) {
    for(let k=0;k<pixels.length;k+=channels){
      need(channels===3 || pixels[k+3]===255,'nonopaque-input');
      for(let i=0;i<3;i++){
        const x=pixels[k+2-i];
        sums[i]+=x;
        for(let j=0;j<3;j++)products[i][j]+=x*pixels[k+2-j];
      }
      const values=project(pixels,k);
      for(let i=0;i<values.length;i++){
        low[i]=Math.min(low[i],values[i]); high[i]=Math.max(high[i],values[i]);
      }
    }
  }
  if(!verifyBasis(ctx,sums,products,n,V,mean,eigenvalues))return;
  const count=p.mode==='crossprod'?3:1;
  need(low.slice(0,count).every((x,i)=>high[i]-x>1),'degenerate-pca-display');
  // Quantization truncates. Values on integer boundaries may round to
  // either adjacent code before truncation, including the upper endpoint.
  const boundaryTolerance=1e-7;
  const eq=p.equalize?await cdfEnvelope(source,project,count,low,high,boundaryTolerance,n):null;
  const hist=eq||ctx.row.pcaPair?Array.from({length:3},()=>new Uint32Array(256)):null;
  let envelopeSamples=0,maxWidth=0;
  const ambiguous=new Map();
  let changedPixels=0,alphaChanged=0,boundarySamples=0,maxAbs=0,first=null,inconsistent=0;
  for await (const [left,right] of paired(source,target)) {
    for(let k=0,j=0;k<left.pixels.length;k+=left.channels,j+=right.channels){
      const values=project(left.pixels,k);
      const alpha=right.channels===4 && right.pixels[j+3]!==255;
      let wrong=alpha,nearBoundary=false;
      if(alpha)alphaChanged++;
      for(let channel=0;channel<3;channel++){
        const i=channel%count;
        const x=255*(values[i]-low[i])/(high[i]-low[i]);
        const actual=right.pixels[j+channel];
        if(hist)hist[channel][actual]++;
        const a=Math.max(0,Math.floor(x-boundaryTolerance)),b=Math.min(255,Math.floor(x+boundaryTolerance));
        if(a!==b){boundarySamples++;nearBoundary=true;}
        const lower=eq?eq[i].lower[a]:a,upper=eq?eq[i].upper[b]:b;
        if(eq && upper!==lower){
          envelopeSamples++;maxWidth=Math.max(maxWidth,upper-lower);nearBoundary=true;
        }
        const delta=Math.max(0,lower-actual,actual-upper);
        if(delta)wrong=true;
        maxAbs=Math.max(maxAbs,delta);
      }
      const rgb=right.pixels;
      if(count===1 && (rgb[j]!==rgb[j+1] || rgb[j]!==rgb[j+2]))wrong=true;
      if(nearBoundary){
        // Even at a truncation boundary, identical inputs must agree.
        // The chart has at most 256² ramp colours and eight swatches.
        const key=left.pixels[k]*65536+left.pixels[k+1]*256+left.pixels[k+2];
        const code=rgb[j]*65536+rgb[j+1]*256+rgb[j+2];
        if(ambiguous.has(key)){
          if(ambiguous.get(key)!==code){inconsistent++;wrong=true;}
        }else{
          need(ambiguous.size<65544,'unexpected-pca-chart');
          ambiguous.set(key,code);
        }
      }
      if(wrong){
        changedPixels++;
        first??=[k/left.channels%left.width,left.y+Math.floor(k/left.channels/left.width)];
      }
    }
  }
  if(eq){
    const ranks=possibleRanks(hist,eq,n);
    check('pca-cdf-envelope',envelopeSamples<3*n&&ranks.invalid===0,{
      channels:count,firstBinBounds:eq.map(({min0,max0})=>[min0,max0]),
      samples:3*n,envelopeSamples,maxWidth,...ranks});
  }
  check('pca-render-rgb8',!changedPixels,{component:p.component,pixels:n,changedPixels,alphaChanged,
    boundaryTolerance,boundarySamples,inconsistent,maxAbs,first});
  if(ctx.row.pcaPair&&!ctx.checks.some(c=>!c.ok)){
    const proof=await pairedRendering(target,hist,n,p.equalize,[mean,eigenvalues,eigenvectors,channelOrder]);
    check('pca-pair-rgb8',p.equalize||proof.changedPixels>0,proof);
  }
}

// A vertical step between two constant patches gives zero vertical
// derivative. The three horizontal weights reduce to a single factor 15.
// Only interior rows of the eight swatches are in this exact contract.
async function gradient(ctx,target) {
  const {truth,source,check,row:{params:p}}=ctx;
  const {width:w,height:h,palette}=truth;
  need(truth.fixture==='color-chart' && w>=32 && w%8===0 && h>=8 && h%2===0 &&
    Array.isArray(palette) && palette.length===8 && palette.every(rgb=>vector(rgb,3)),
    'missing-gradient-chart');
  const krawetz=p.method==='krawetz';
  await rgbLayout(source,truth,false);
  ctx.scope=krawetz ? 'gradient/krawetz-vertical-steps-rgb8' : 'gradient/sobel-vertical-step-directions';
  const levels=palette.map(([r,g,b])=>Math.floor((299*r+587*g+114*b)/1000));
  const col=x=>Math.floor(8*x/w);
  const edges=levels.slice(1).map((v,i)=>v-levels[i]);
  need(edges.every(d=>Math.abs(d)>16) && edges.includes(255),'insufficient-gradient-contrast');
  let edgePixels=0,plateauPixels=0,changedPixels=0,first=null;
  for await (const [left,right] of paired(source,target)) {
    for(let k=0,j=0;k<left.pixels.length;k+=left.channels,j+=right.channels){
      const x=k/left.channels%w,y=left.y+Math.floor(k/left.channels/w);
      if(y>=h/2)continue;
      const swatch=palette[col(x)];
      need(left.pixels[k]===swatch[0] && left.pixels[k+1]===swatch[1] &&
        left.pixels[k+2]===swatch[2] && (left.channels===3||left.pixels[k+3]===255),
        'unexpected-gradient-source');
      if(y===0||y===h/2-1)continue;
      const d=levels[col(Math.min(w-1,x+1))]-levels[col(Math.max(0,x-1))];
      d ? edgePixels++ : plateauPixels++;
      const r=right.pixels[j], g=right.pixels[j+1], b=right.pixels[j+2];
      // With the fixed Sobel contrast setting, neutral 127 truncates to
      // 119. Every selected contrast saturates the signed horizontal code.
      const ok=krawetz ? r===127 && g===(d>0?0:d<0?255:127) && b===Math.min(255,Math.floor(5*Math.abs(d)/3)) :
        r===(d>0?255:d<0?0:119) && g===119 && (!d?b===0:Math.abs(d)!==255||b===255);
      if(!ok||right.channels===4&&right.pixels[j+3]!==255){
        changedPixels++;
        first??=[x,y];
      }
    }
  }
  check('vertical-steps',!changedPixels,{edgePixels,plateauPixels,changedPixels,first,
    excludedPixels:w*h-edgePixels-plateauPixels});
}

// Invert the transfer curve. Each unclipped output byte has to admit
// an integer residual in [0,255] through both quantizers. No JPEG decoder
// or lookup table is shared with the engine.
function admissibleLevels({scale,linear}) {
  const levels=new Uint8Array(256);
  levels[0]=levels[255]=1;
  for(let y=1;y<255;y++){
    // The contrast slider is fixed to 20 here. Input codes 25 and 230
    // are black and white. Interior codes are truncated after stretching.
    const x=25+Math.ceil(y*205/255);
    if((x-25)*255>=(y+1)*205)continue;
    const invert=z=>linear ? z/scale : (20*z/scale)**2/255;
    // Outward tolerance for normalized binary32 subtraction and sqrt.
    const lo=invert(x-.5)-.0001, hi=invert(x+.5)+.0001;
    if(Math.ceil(lo)<=Math.min(255,Math.floor(hi)))levels[y]=1;
  }
  return levels;
}

async function ela(ctx,doc,target) {
  const {truth,check,row:{params:p}}=ctx;
  const lossless=p.recompression?.lossless===true;
  ctx.scope=lossless ? 'ela/lossless-png-zero-residual' : 'ela/jpeg-admissible-levels';
  const codec=doc.provenance?.codec;
  if(lossless){
    await rgbLayout(ctx.source,truth,false);
    check('lossless-codec',codec?.codec==='png' && codec.lossless===true &&
      codec.losslessVerification?.comparedSamples===3*truth.width*truth.height &&
      codec.losslessVerification?.maximumAbsoluteError===0);
  } else {
    const header=await parseHeader(ctx.source,truth);
    need(header.components.length===3,'unsupported-jpeg-colors');
    check('jpeg-quality',codec?.options?.quality===p.quality);
  }
  const allowed=lossless ? Uint8Array.of(1) : admissibleLevels(p);
  const seen=new Uint8Array(256);
  let invalid=0,first=null,alphaChanged=0;
  for await(const {pixels,channels,width,y} of pngBands(target)){
    for(let i=0;i<pixels.length;i+=channels){
      if(channels===4 && pixels[i+3]!==255)alphaChanged++;
      for(let c=0;c<3;c++){
        const value=pixels[i+c];
        seen[value]=1;
        if(!allowed[value]){
          invalid++;
          first??=[i/channels%width,y+Math.floor(i/channels/width),c];
        }
      }
    }
  }
  const distinct=seen.reduce((a,b)=>a+b);
  check('residual-codes',!invalid&&!alphaChanged,{samples:3*truth.width*truth.height,
    distinct,invalid,alphaChanged,first,admitted:allowed.reduce((a,b)=>a+b)});
  if(!lossless)need(distinct>2 && seen[0]===1,'uninformative-jpeg-residual');
}

// Check the contract before interpreting the export. An alternate view
// may legitimately use a different JSON schema or not produce a PNG.
export function admitProperties({truth,row,run}) {
  need(truth?.synthetic===true && !run.sourceRegionDomain && !run.preparation,
    'full-synthetic-frame-required');
  const p=row.params??{};
  if(row.operation==='colors.pca'){
    need(truth.fixture==='color-chart' && ['distance','project','crossprod'].includes(p.mode) &&
      [0,1,2].includes(p.component) && p.invert===false && typeof p.equalize==='boolean','unsupported-pca-view');
  }else if(row.operation==='detail.gradient'){
    const krawetz=p.method==='krawetz'&&p.intensity===0;
    const sobel=p.method==='sobel'&&p.intensity===95;
    need((krawetz||sobel) && p.view==='native' && p.luma==='bt601' && p.mode===2 && !p.recompression &&
      p.invert===false && p.equalize===false && p.kernelSize===3 && p.sampleStep===1 && p.preSigma===0 &&
      p.border===(krawetz?'omit':'reflect'),'unsupported-gradient');
  }else if(row.operation==='ela.classic'){
    const lossless=p.recompression?.codec==='png' && p.recompression.lossless===true;
    need(p.grayscale===false && typeof p.linear==='boolean' && !p.equalization && p.contrast===20 &&
      [20,50,100].includes(p.scale) && p.quality===75 && (lossless ? truth.fixture==='color-chart' :
        !p.recompression && truth.fixture==='jpeg-edit'),'unsupported-ela-transfer');
  }else need(false,'unsupported-render');
}

export async function renderProperties(ctx,doc,target) {
  const {truth,row}=ctx;
  expect(doc.surface?.width===truth.width && doc.surface?.height===truth.height,'wrong-surface-size');
  const fields=row.operation==='detail.gradient' ? ['method','intensity','mode','invert','equalize'] :
    row.operation==='colors.pca' ? ['mode','component','invert','equalize'] :
    ['quality','scale','linear','contrast','grayscale'];
  expect(fields.every(k=>Object.hasOwn(row.params,k) && doc.provenance?.params?.[k]===row.params[k]),
    'wrong-render-parameters');
  await rgbLayout(target,truth,true);
  switch(row.operation){
    case 'colors.pca': return pca(ctx,doc,target);
    case 'detail.gradient': return gradient(ctx,target);
    case 'ela.classic': return ela(ctx,doc,target);
    default: need(false,'unsupported-render');
  }
}
