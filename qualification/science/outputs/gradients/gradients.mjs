// Analytical RGB8 witness for the two native gradient displays. No code from
// the product, no canvas or worker. Supply inspectPng and pngBands from
// ../../scientific.mjs so the same module also works in a restricted page.
const SCHEMA = 'sherloq.gradient-fronts/1';
const MAX_SIDE = 8192, MAX_AREA = 30_000_000;
const integer = Number.isSafeInteger;
const bytes = v => v instanceof Uint8Array || v instanceof Uint8ClampedArray;
const valid = (w,h) => integer(w) && integer(h) && w>=64 && h>=16 &&
  w<=MAX_SIDE && h<=MAX_SIDE && w*h<=MAX_AREA;
const fields = ['flat','xRise','xFall','yRise','yFall','crossing','junction','frame'];

function methodFor(params) {
  const method = params?.method;
  if (!['sobel','krawetz'].includes(method)) return null;
  const sobel = method==='sobel';
  const contract = {method,intensity:sobel?95:0,mode:2,invert:false,equalize:false,
    view:'native',kernelSize:3,sampleStep:1,sigma:1,diskFill:1,preSigma:0,preSize:9,
    tensorSigma:1.5,tensorSize:11,luma:'bt601',border:sobel?'reflect':'omit'};
  return Object.keys(params).length===Object.keys(contract).length &&
    Object.keys(contract).every(k=>Object.hasOwn(params,k) && params[k]===contract[k]) ? method : null;
}

// Grey = 32 + 64*(X + Y). Each of the four panels starts and ends with a
// flat X margin. Its Y wave is displaced by one row relative to its neighbour.
// Thus every cut between rows 1 and h-2 crosses a full-width panel step.
function columns(w) {
  const panel = new Uint8Array(w), level = new Uint8Array(w);
  for (let k=0;k<4;k++) {
    const left=Math.ceil(k*w/4), right=Math.ceil((k+1)*w/4);
    const span=8*Math.floor((right-left-4-k)/8);
    panel.fill(k,left,right);
    for(let i=4;i<span;i+=8) level.fill(1,left+k+i,left+k+i+4);
  }
  return {panel,level};
}
const wave = (y,k,h) => (Math.min(h-2,Math.max(1,y))+k)>>2 & 1;

// Borrow the caller's RGB or RGBA strip. A second strip starts at its true
// absolute row, even if its length differs from that of the previous one.
export function fillChart({width:w,height:h,y=0,pixels,channels=4}) {
  if (!valid(w,h) || !bytes(pixels) || ![3,4].includes(channels) ||
      !integer(y) || y<0 || !pixels.length || pixels.length%(w*channels) ||
      y+pixels.length/(w*channels)>h) throw new RangeError('Invalid gradient chart band');
  const {panel,level}=columns(w);
  for (let i=0;i<pixels.length;y++) {
    for(let x=0;x<w;x++,i+=channels) {
      pixels[i]=pixels[i+1]=pixels[i+2]=32+64*(level[x]+wave(y,panel[x],h));
      if(channels===4) pixels[i+3]=255;
    }
  }
  return pixels;
}

// Units are 64 grey codes. Across a constant-colour front the three
// contributions reduce to 4 (Sobel) or 15 (Krawetz). No convolution is
// necessary. The Sobel extrema are +/-4 per axis and 0..8 in L1. The
// native contrast of 95 maps integer code 127 to 119.
function render(rgb,i,x,y,sobel) {
  if (sobel) {
    const tone = n => Math.min(255,Math.max(0,17*(Math.floor(n)-120)));
    rgb[i]=tone(127*(1+x/4));
    rgb[i+1]=tone(127*(1+y/4));
    rgb[i+2]=tone(255*(Math.abs(x)+Math.abs(y))/8);
  } else {
    // Orthogonal projections of a unit vector, without atan2 or trigonometry.
    const n=Math.hypot(x,y);
    rgb[i]=n ? Math.floor(127.5*(1-y/n)) : 127;
    rgb[i+1]=n ? Math.floor(127.5*(1-x/n)) : 127;
    rgb[i+2]=Math.min(255,Math.floor(64*n/9));
  }
}

function expected({panel,level},y,h,sobel) {
  const w=panel.length, a=sobel?1:4, b=sobel?2:7, scale=2*a+b;
  const rgb=new Uint8Array(3*w), region=new Uint8Array(w), cut=new Uint8Array(w);
  const Y=k=>wave(y,k,h), rise=k=>wave(y+1,k,h)-wave(y-1,k,h);
  const topBottom=y===0||y===h-1;
  for(let x=0;x<w;x++){
    const k=panel[x], leftRight=x===0||x===w-1;
    const dx=leftRight?0:level[x+1]-level[x-1], dy=rise(k);
    const side=leftRight ? 0 : panel[x+1]!==k ? 1 : panel[x-1]!==k ? -1 : 0;
    let u=scale*dx, v=scale*dy;
    if (side) {
      // Only Y varies across a panel junction. Its one-row phase shift
      // produces a train of single-row pulses, with a triangular response.
      const d=j=>wave(j,k+side,h)-wave(j,k,h);
      u=side*(b*d(y)+a*(d(y-1)+d(y+1)));
      v=(a+b)*dy+a*rise(k+side);
    }
    // A physical edge duplicates the adjacent value on this chart. Reflect
    // leaves it unchanged. Omitting taps reduces the axial weight to 11 and
    // adds a normal component from the remaining diagonal of a transition.
    if (!sobel && topBottom && !leftRight) {
      const delta=j=>level[j]+Y(panel[j])-level[x]-Y(k);
      u=(a+b)*(delta(x+1)-delta(x-1));
      v=a*(y===0?1:-1)*(delta(x+1)+delta(x-1));
    } else if (!sobel && leftRight) {
      u=a*(x===0?1:-1)*(wave(y-1,k,h)+wave(y+1,k,h)-2*Y(k));
      v=(a+b)*dy;
    }
    const group=leftRight||topBottom ? 7 : side ? 6 : dx&&dy ? 5 :
      dx ? (dx>0?1:2) : dy ? (dy>0?3:4) : 0;
    region[x]=group;
    // Seam witnesses are confined to pure Y steps traversing the actual
    // cut, away from frame edges, panel junctions and X transitions.
    if (group===3||group===4) cut[x]=wave(y-1,k,h)!==Y(k) ? 1 : 2;
    render(rgb,3*x,u,v,sobel);
  }
  return {rgb,region,cut};
}

function totals() { return {checkedPixels:0,changedPixels:0}; }
function seamsFor(rows,h) {
  if (rows==null) return null;
  const boundaries=Math.floor((h-1)/rows);
  const excitedBoundaries=boundaries-Number(rows===1)-Number((h-1)%rows===0);
  return {rowsPerStrip:rows,boundaries,excitedBoundaries,upper:totals(),lower:totals()};
}

// Bound the dimensions before inflate and the number of ranges retained by
// inspectPng. The shared reader validates the framing, CRCs and zlib stream.
async function bounded(file) {
  if (!(file instanceof Blob) || file.size<45 || file.size>32*1024**2) return false;
  let start=0, end=0, view, offset=8;
  for(let count=0;offset<file.size;count++){
    if(count>=4096 || offset+12>file.size)return false;
    if(offset+8>end){
      start=offset;
      view=new DataView(await file.slice(start,start+32768).arrayBuffer());
      end=start+view.byteLength;
    }
    const at=offset-start, n=view.getUint32(at);
    if(!count){
      if(n!==13 || view.getUint32(at+4)!==0x49484452)return false;
      const w=view.getUint32(at+8), h=view.getUint32(at+12);
      if(!w||!h||w>MAX_SIDE||h>MAX_SIDE||w*h>MAX_AREA)return false;
    }
    offset+=n+12;
  }
  return offset===file.size;
}

async function scan(blob,meta,reader,visit) {
  const channels=meta.colorType===2?3:4;
  let row=0;
  for await (const strip of reader(blob)) {
    if(strip.y!==row || strip.width!==meta.width || strip.channels!==channels ||
        !integer(strip.height) || strip.height<1 || strip.height>32 || row+strip.height>meta.height ||
        !bytes(strip.pixels) || strip.pixels.length!==strip.height*strip.width*channels)
      return false;
    for(let j=0;j<strip.height;j++,row++) {
      if(!visit(strip.pixels,j*channels*strip.width,row,channels))return false;
    }
  }
  return row===meta.height;
}

// A complete measurement refers to this chart and native RGB8 display only.
// Bind source, output, effective parameters and routing to the real run in
// the caller. Never infer strip boundaries from the PNG reader's own bands.
export async function auditGradient({width:w,height:h,params,source,output,inspectPng,pngBands,rowsPerStrip,collect=false}={}) {
  const method=methodFor(params), geometry=valid(w,h);
  const base={schema:SCHEMA,method,width:geometry?w:null,height:geometry?h:null};
  const empty=(reason,status='INCONCLUSIVE')=>({...base,...(!collect&&{status}),reason,checkedPixels:0,
    excludedPixels:geometry?w*h:null,changedPixels:null,maxAbs:null,first:null,regions:null,seams:null});
  if(!method||!geometry)return empty('outside-contract');
  if(rowsPerStrip!=null&&(!integer(rowsPerStrip)||rowsPerStrip<1||rowsPerStrip>h))
    return empty('invalid-strip-height');
  if(typeof inspectPng!=='function'||typeof pngBands!=='function')return empty('missing-reader');
  const chart=columns(w), layout=m=>m.bitDepth===8&&[2,6].includes(m.colorType);
  let stage='source';
  try {
    if(!await bounded(source))return empty('source-png-limits');
    const input=await inspectPng(source);
    if(!layout(input)||input.width!==w||input.height!==h)return empty('wrong-source-layout');
    const validSource=await scan(source,input,pngBands,(data,i,y,c)=>{
      for(let x=0;x<w;x++,i+=c){
        const code=32+64*(chart.level[x]+wave(y,chart.panel[x],h));
        if(data[i]!==code||data[i+1]!==code||data[i+2]!==code||c===4&&data[i+3]!==255)return false;
      }
      return true;
    });
    if(!validSource)return empty('unexpected-chart-or-bands');
    stage='output';
    if(!await bounded(output))return empty('output-png-limits');
    const meta=await inspectPng(output);
    if(meta.width!==w||meta.height!==h)return empty('output-dimensions','FAILED_NUMERICAL');
    if(!layout(meta))return empty('unsupported-output-layout');
    const counts=fields.map(totals), seams=seamsFor(rowsPerStrip,h);
    const channels=[0,0,0,0], rows=new Map();
    let changedPixels=0,maxAbs=0,first=null;
    const complete=await scan(output,meta,pngBands,(data,i,y,c)=>{
      // Eight periodic rows plus the top/bottom rows and their neighbours.
      const key=y<2||y>=h-2?-1-y:y%8;
      if(!rows.has(key))rows.set(key,expected(chart,y,h,method==='sobel'));
      const {rgb,region,cut}=rows.get(key);
      const above=seams && y>0 && y%rowsPerStrip===0;
      const below=seams && y<h-1 && (y+1)%rowsPerStrip===0;
      for(let x=0;x<w;x++,i+=c){
        const j=x*3;
        const dr=Math.abs(data[i]-rgb[j]), dg=Math.abs(data[i+1]-rgb[j+1]);
        const db=Math.abs(data[i+2]-rgb[j+2]), da=c===4?255-data[i+3]:0;
        const delta=Math.max(dr,dg,db,da), group=counts[region[x]];
        group.checkedPixels++;
        const witness=above&&cut[x]===1 ? seams.lower : below&&cut[x]===2 ? seams.upper : null;
        if(witness)witness.checkedPixels++;
        if(!delta)continue;
        if(witness)witness.changedPixels++;
        group.changedPixels++;
        changedPixels++;
        channels[0]+=Number(dr>0);channels[1]+=Number(dg>0);
        channels[2]+=Number(db>0);channels[3]+=Number(da>0);
        first??=[x,y,dr?0:dg?1:db?2:3];
        maxAbs=Math.max(maxAbs,delta);
      }
      return true;
    });
    if(!complete)return empty('incomplete-output-bands');
    if(counts.some(v=>!v.checkedPixels) || seams?.excitedBoundaries &&
      (!seams.upper.checkedPixels||seams.upper.checkedPixels!==seams.lower.checkedPixels))
      return empty('uninformative-chart');
    return {...base,...(!collect&&{status:changedPixels?'FAILED_NUMERICAL':'PASSED',reason:changedPixels?'sample-mismatch':null}),
      sourceSha256:input.hash,outputSha256:meta.hash,checkedPixels:w*h,excludedPixels:0,changedPixels,
      maxAbs,first,channelChanges:channels,regions:Object.fromEntries(fields.map((k,i)=>[k,counts[i]])),seams};
  } catch {
    return empty(stage+'-read-unavailable');
  }
}
