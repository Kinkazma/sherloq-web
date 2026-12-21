// Independent byte-level oracles. All raw data are confined to this realm.
// Never substitute an RGB overlay for a mask or a score for a probability map.
import {classification} from './metrics.mjs';
import {createRasterDiff, inspectPng, pngBands} from './scientific.mjs';

export class Unavailable extends Error {}
export class InvalidResult extends Error {}
export function need(condition, reason) {
  if (!condition) throw new Unavailable(reason);
}
export function expect(condition, reason) {
  if (!condition) throw new InvalidResult(reason);
}

export async function inspectOutput(file) {
  try {
    return await inspectPng(file);
  } catch (error) {
    // Unsupported depths or decoders are a gap in our instrumentation.
    if (/^Unsupported PNG /.test(error.message) || !globalThis.DecompressionStream)
      throw new Unavailable('unsupported-png');
    if (error instanceof RangeError || error instanceof TypeError && /decompress|deflate/i.test(error.message))
      throw new InvalidResult('invalid-png');
    throw error;
  }
}

async function sourceShape(source, truth) {
  need(truth?.synthetic === true, 'requires-synthetic-png');
  const meta = await inspectPng(source);
  need([2,6].includes(meta.colorType) && meta.width === truth.width && meta.height === truth.height,
    'unexpected-input-layout');
  return meta;
}

// The integer luma definition is part of the tool contract. Round the
// weighted sum once (half upwards), including exact ties.
function luma(r,g,b) {
  return Math.round((r*9798 + g*19235 + b*3735) / 32768);
}

export async function histogramOracle(source, truth) {
  const {width,height} = await sourceShape(source, truth);
  const bins = new Uint32Array(4*256), cumulative = new Uint32Array(bins.length);
  const seen = new Uint32Array(2**19); // 2 MiB for all possible RGB8 triples
  let uniqueColors=0;
  for await (const {pixels,channels} of pngBands(source)) {
    for (let i=0; i<pixels.length; i+=channels) {
      need(channels === 3 || pixels[i+3] === 255, 'nonopaque-input');
      const r=pixels[i], g=pixels[i+1], b=pixels[i+2];
      bins[r]++;
      bins[256+g]++;
      bins[512+b]++;
      bins[768+luma(r,g,b)]++;
      const color = r + 256*g + 65536*b;
      const word = color >>> 5, bit = 1 << (color % 32);
      if (!(seen[word] & bit)) {
        seen[word] |= bit;
        uniqueColors++;
      }
    }
  }
  for (let j=0; j<bins.length; j++)
    cumulative[j] = bins[j] + (j % 256 ? cumulative[j-1] : 0);
  return {width,height,bins,cumulative,uniqueColors};
}

const neutral = {brightness:0, saturation:0, hue:0, gamma:10, shadows:0, highlights:0,
  sweep:127, width:255, sharpen:0, threshold:255, equalize:0, invert:false};

function bit(r,g,b,p) {
  const value = p.channel === 0 ? luma(r,g,b) : p.channel === 1 ? r : p.channel === 2 ? g :
    p.channel === 3 ? b : Math.floor(Math.sqrt(r*r + g*g + b*b)) % 256;
  return (value >> p.bit) & 1;
}

function planeAdmitted(p) {
  return [0,1,2,3,4].includes(p.channel) && Number.isInteger(p.bit) && p.bit>=0 && p.bit<8;
}

async function magnifier(source,truth,p) {
  need(p.bounds===null && ['equalize','contrast'].includes(p.mode) &&
    Number.isInteger(p.percent) && p.percent>=0 && p.percent<=100 && typeof p.channel==='boolean',
    'unsupported-magnifier');
  const {cumulative, width, height}=await histogramOracle(source,truth);
  const size=width*height;
  const tables=[0,1,2].map(channel=>{
    const offset=(p.channel || p.mode==='equalize' ? channel : 3)*256;
    const cdf=cumulative.subarray(offset,offset+256);
    if (p.mode==='equalize') {
      const base=cdf.find(v=>v>0);
      if (base===size) return Uint8Array.from(cdf,(_,i)=>i);
      const scale=Math.fround(255/Math.fround(size-base));
      // Clamped conversion uses ties-to-even after the prescribed FP32 step.
      return Uint8ClampedArray.from(cdf,n=>Math.fround(Math.fround(n-base)*scale));
    }
    const tail=Math.max(1,Math.ceil(size*p.percent/200));
    const low=cdf.findIndex(count=>count>=tail);
    const high=cdf.findIndex(count=>count>size-tail);
    need(high>=low && low>=0,'ambiguous-clip-range');
    return Uint8Array.from(cdf,(_,i)=>high===low ? 255 :
      Math.max(0,Math.min(255,Math.floor((i-low)*255/(high-low)))));
  });
  return (out,j,r,g,b) => {
    out[j]=tables[0][r];out[j+1]=tables[1][g];out[j+2]=tables[2][b];
  };
}

// The mutator writes one pixel in a short strip. Packed engine lookup tables,
// colour converters and display interpolation are intentionally not reused.
function transform(operation,p,truth) {
  switch (operation) {
    case 'comparison.image':
      // The unadjusted "normal" view shows the separately loaded reference.
      need(p.view==='normal' && p.metrics===false && p.grayscale===false && p.equalized===false,
        'requires-reference-view');
      return (out,j,r,g,b) => {out[j]=r;out[j+1]=g;out[j+2]=b;};
    case 'inspection.adjust':
      need(Object.keys(p).length === Object.keys(neutral).length &&
        Object.keys(neutral).every(k => p[k] === neutral[k]), 'non-neutral-adjustment');
      return (out,j,r,g,b) => {out[j]=r;out[j+1]=g;out[j+2]=b;};
    case 'colors.stats':
      need(['min','max','avg'].includes(p.mode) && typeof p.inclusive === 'boolean', 'unknown-channel-rank');
      return (out,j,r,g,b) => {
        const lo = Math.min(r,g,b), hi = Math.max(r,g,b);
        const rank = p.mode === 'min' ? lo : p.mode === 'max' ? hi : r+g+b-lo-hi;
        // Tied ranks are black in strict mode. Inclusive ranks prefer R,G,B.
        if (!p.inclusive && Number(r===rank)+Number(g===rank)+Number(b===rank) !== 1) return;
        out[j+(r===rank ? 0 : g===rank ? 1 : 2)] = 255;
      };
    case 'colors.space':
      need(p.space === 'rgb' && [0,1,2].includes(p.channel), 'unknown-color-operation');
      return (out,j,r,g,b) => {
        out[j]=out[j+1]=out[j+2]=p.channel===0 ? r : p.channel===1 ? g : b;
      };
    case 'noise.planes':
      need(p.filter === 0 && planeAdmitted(p), 'unsupported-bit-plane');
      return (out,j,r,g,b) => {
        out[j]=out[j+1]=out[j+2]=bit(r,g,b,p)*255;
      };
    case 'ela.bitrate': {
      // This ramp contains the full set of possible residues. Therefore its
      // global stretch is exactly 0..255, independent of the source size.
      need(truth.fixture === 'bit-ramp' && truth.width >= 256 && [.5,1,2].includes(p.removed),
        'unsupported-residual-domain');
      const step=2**p.removed;
      const residual=Array.from({length:256},(_,i)=>i%step);
      const maximum=Math.max(...residual);
      const level=Uint8Array.from(residual,x=>Math.round(x/maximum*255));
      return (out,j,r,g,b) => {
        out[j]=level[r];out[j+1]=level[g];out[j+2]=level[b];
      };
    }
    case 'pixels.defects': {
      // This fixture has two hot corners outside the valid 3×3 domain and
      // one isolated black pixel. Only the latter should be marked in blue.
      const x=truth.width/2, y=truth.height/2;
      need(truth.fixture === 'isolated-pixels' && Number.isInteger(x) && Number.isInteger(y) &&
        JSON.stringify(truth.defects) === JSON.stringify([[0,0,255],[x,y,0],[2*x-1,2*y-1,255]]) &&
        x>=3 && y>=3 && [1,2].includes(p.radius) && p.kind===0 && [0,1,2].includes(p.mode) &&
        p.threshold===32 && p.spread===32, 'unsupported-defect-pattern');
      return (out,j,r,g,b,i) => {
        const center=i===x+y*truth.width;
        if (p.mode===1 && !center) return;
        if (p.mode===2 && center) {
          out[j]=out[j+1]=out[j+2]=128;
          return;
        }
        out[j]=center ? 0 : r;
        out[j+1]=center ? 0 : g;
        out[j+2]=center ? 255 : b;
      };
    }
    default: throw new Unavailable('no-transform-oracle');
  }
}

// Sliding three-line halo survives every 32-row decoder boundary. The first
// and last rows are duplicated for the median but excluded for extrema.
async function compareNeighborhood(source,actual,row,width,height,channels) {
  const p=row.params, median=row.operation==='noise.planes';
  need(median ? planeAdmitted(p) && p.filter===1 :
    p.channel===0 && p.filter===0 && p.minimum===1 && p.maximum===0,
    'unsupported-neighborhood');
  const diff=createRasterDiff(width,height,channels);
  const expected=new Uint8Array(width*channels);
  let prev=new Uint8Array(width),cur=new Uint8Array(width),next=new Uint8Array(width);
  let at=0,strip;
  async function checkRow(y) {
    if (!strip || at===strip.pixels.length) {
      strip=(await actual.next()).value;
      expect(strip?.y===y,'missing-output-row');
      at=0;
    }
    expected.fill(0);
    for (let x=0,j=0;x<width;x++,j+=channels) {
      if (channels===4) expected[j+3]=255;
      if (!median && (x===0 || x===width-1 || y===0 || y===height-1)) continue;
      const a=Math.max(0,x-1),b=Math.min(x+1,width-1);
      if (median) {
        const n=prev[a]+prev[x]+prev[b]+cur[a]+cur[x]+cur[b]+next[a]+next[x]+next[b];
        if (n>=5) expected[j]=expected[j+1]=expected[j+2]=255;
      } else {
        if (cur[x]>Math.max(prev[a],prev[x],prev[b],cur[a],cur[b],next[a],next[x],next[b]))
          expected[j]=255;
        if (cur[x]<Math.min(prev[a],prev[x],prev[b],cur[a],cur[b],next[a],next[x],next[b]))
          expected[j+1]=255;
      }
    }
    diff.add(y,expected,strip.pixels.subarray(at,at+expected.length));
    at+=expected.length;
  }
  try {
    for await (const band of pngBands(source)) {
      const {pixels,channels:c}=band;
      let i=0;
      for (let y=band.y;y<band.y+band.height;y++) {
        for (let x=0;x<width;x++,i+=c) {
          need(c===3 || pixels[i+3]===255,'nonopaque-input');
          next[x]=median ? bit(pixels[i],pixels[i+1],pixels[i+2],p) : luma(pixels[i],pixels[i+1],pixels[i+2]);
        }
        if (y===0) cur.set(next);
        else await checkRow(y-1);
        [prev,cur,next]=[cur,next,prev];
      }
    }
    next.set(cur);
    await checkRow(height-1);
    expect(at===strip.pixels.length && (await actual.next()).done,'extra-output-rows');
    return diff.finish();
  } finally {
    await actual.return();
  }
}

// Some batch tools produce only JSON with a dense pixels.data array. The
// current Web encoder writes unsigned decimal bytes separated by commas.
// Check the complete array by strips and parse the small envelope only.
// An unsupported serialization is a coverage gap, not an engine failure.
export async function* jsonBands(file,width,height,operation,inputSha256) {
  const first=new TextDecoder().decode(await file.slice(0,4096).arrayBuffer());
  const marker=/"pixels":\{"width":\d+,"height":\d+,"format":"rgb8","data":\[/.exec(first);
  need(marker,'unsupported-json-raster');
  const prefix=first.slice(0,marker.index+marker[0].length);
  const offset=new TextEncoder().encode(prefix).length;
  const strip=new Uint8Array(width*3*Math.min(32,height));
  const count=width*height*3;
  let number=0,digits=0,used=0,n=0,y=0;
  const blockBytes=256*1024;
  for (let pos=offset;pos<file.size;pos+=blockBytes) {
    const bytes=new Uint8Array(await file.slice(pos,pos+blockBytes).arrayBuffer());
    for (let i=0;i<bytes.length;i++) {
      const b=bytes[i];
      if (b>=48 && b<=57) {
        expect(!digits || number!==0,'leading-zero');
        number=10*number+b-48;
        digits++;
        expect(number<=255,'non-byte-sample');
        continue;
      }
      expect((b===44 || b===93) && digits>0 && n<count,'invalid-pixel-array');
      strip[used++]=number;
      digits=number=0;
      n++;
      if (used===strip.length || n===count) {
        const rows=used/(width*3);
        yield {y,pixels:strip.subarray(0,used),channels:3,width,height:rows};
        y+=rows;
        used=0;
      }
      if (b===93) {
        expect(n===count,'wrong-pixel-count');
        need(file.size-pos-i<=2*1024**2,'json-envelope-admission-limit');
        const tail=await file.slice(pos+i).arrayBuffer();
        let doc;
        try {
          doc=JSON.parse(prefix+new TextDecoder('utf-8',{fatal:true}).decode(tail));
        } catch {throw new InvalidResult('malformed-json');}
        expect(doc.operation===operation && doc.status==='ok' &&
          doc.provenance?.originalSha256===inputSha256,'wrong-export-identity');
        expect(doc.pixels?.width===width && doc.pixels?.height===height &&
          doc.pixels?.format==='rgb8' && Array.isArray(doc.pixels.data) &&
          doc.pixels.data.length===0,'wrong-output-layout');
        return;
      }
    }
  }
  throw new InvalidResult('truncated-pixel-array');
}

export async function compareTransform(source, target, row, truth, jsonSourceSha256) {
  const {width,height} = await sourceShape(source,truth);
  const meta = jsonSourceSha256 ? {width,height,colorType:2} : await inspectOutput(target);
  expect(meta.width === width && meta.height === height, 'wrong-output-dimensions');
  expect([2,6].includes(meta.colorType), 'non-rgb-output');
  const channels = meta.colorType === 2 ? 3 : 4;
  const actual = jsonSourceSha256 ? jsonBands(target,width,height,row.operation,jsonSourceSha256) : pngBands(target);
  if (row.operation==='noise.minmax' || row.operation==='noise.planes' && row.params.filter===1)
    return compareNeighborhood(source,actual,row,width,height,channels);
  const apply = row.operation==='inspection.magnifier' ?
    await magnifier(source,truth,row.params) : transform(row.operation,row.params,truth);
  const diff = createRasterDiff(width,height,channels);
  let minResidue=255,maxResidue=0;
  try {
    for await (const strip of pngBands(source)) {
      const expected = new Uint8Array(strip.width*strip.height*channels);
      const {pixels, y} = strip;
      for (let i=0,j=0,index=y*width; i<pixels.length; i+=strip.channels,j+=channels,index++) {
        need(strip.channels === 3 || pixels[i+3] === 255, 'nonopaque-input');
        apply(expected,j,pixels[i],pixels[i+1],pixels[i+2],index);
        if (row.operation === 'ela.bitrate') {
          minResidue=Math.min(minResidue,expected[j],expected[j+1],expected[j+2]);
          maxResidue=Math.max(maxResidue,expected[j],expected[j+1],expected[j+2]);
        }
        if (channels === 4) expected[j+3] = 255;
      }
      const {done,value} = await actual.next();
      expect(!done && value.y === y && value.pixels.length === expected.length,'wrong-output-layout');
      diff.add(y,expected,value.pixels);
    }
    expect((await actual.next()).done,'extra-output-rows');
    if (row.operation === 'ela.bitrate')
      need(minResidue===0 && maxResidue===255,'incomplete-residual-ramp');
    return diff.finish();
  } finally {
    await actual.return();
  }
}

function inside(x,y,[x0,y0,x1,y1]) {
  return x>=x0 && x<x1 && y>=y0 && y<y1;
}
function validBox(box,w,h) {
  return Array.isArray(box) && box.length===4 && box.every(Number.isSafeInteger) &&
    box[0]>=0 && box[1]>=0 && box[0]<box[2] && box[1]<box[3] && box[2]<=w && box[3]<=h;
}

// A predicted background is not a harness failure. Preserve both misses and
// the size of each annotated region, even if agreement is near 100 percent.
export async function measureCloneMask(file,truth) {
  const {width:w, height:h} = await inspectOutput(file);
  need(truth?.synthetic === true && ['copy-move','repeated-pattern'].includes(truth.fixture) &&
    truth.coordinates === 'xyxy-exclusive', 'missing-mask-truth');
  // Never resample a model grid silently.
  need(truth.width===w && truth.height===h,'unqualified-mask-projection');
  const boxes = truth.fixture === 'copy-move' ?
    [{role:'source',box:truth.source}, {role:'target',box:truth.target}] : [];
  need(boxes.every(b => validBox(b.box,w,h)), 'invalid-annotation');
  const regions = boxes.map(({role,box}) => ({
    role, pixels:(box[2]-box[0])*(box[3]-box[1]), hits:0
  }));
  let tp=0,fp=0,tn=0,fn=0;
  for await (const {pixels,channels,y} of pngBands(file)) {
    for (let at=0,idx=0; at<pixels.length; at+=channels,idx++) {
      const value=pixels[at];
      expect((value===0 || value===255) &&
        (channels<3 || pixels[at+1]===value && pixels[at+2]===value) &&
        (channels%2 || pixels[at+channels-1]===255), 'non-binary-export-mask');
      const x=idx%w, row=y+Math.floor(idx/w);
      let positive=false;
      for (let k=0;k<boxes.length;k++) {
        if (inside(x,row,boxes[k].box)) {
          positive=true;
          if (value) regions[k].hits++;
        }
      }
      if (positive) value ? tp++ : fn++;
      else value ? fp++ : tn++;
    }
  }
  return {domain:'source-union-target',unit:'pixel',width:w,height:h,
    threshold:'exported-binary-255', ...classification({tp,fp,tn,fn}),
    constant:tp+fp===0 || tn+fn===0,
    regions:regions.map(v => ({...v,recall:v.hits/v.pixels,missed:v.hits===0}))};
}
