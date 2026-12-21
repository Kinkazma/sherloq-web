// Independent byte reader for the browser's own synthetic JPEG controls.
// Limited to 8-bit tables and baseline, interleaved, single-scan entropy.
// Other layouts are explicit coverage gaps, never detector failures.
import {need,expect} from './raster.mjs';

const zigzag=[];
for(let diagonal=0;diagonal<=14;diagonal++){
  const row=[];
  for(let y=0;y<8;y++){
    const x=diagonal-y;
    if(x>=0&&x<8)row.push(y*8+x);
  }
  zigzag.push(...(diagonal%2?row:row.reverse()));
}
const HEADER_LIMIT=1024**2;
const segment=(ok)=>need(ok,'unsupported-jpeg-structure');

function huffman(lengths,symbols){
  const bases=[],limits=[],offsets=[];
  let code=0,j=0;
  for(let i=0;i<16;i++){
    bases.push(code);
    offsets.push(j-code);
    code+=lengths[i];
    j+=lengths[i];
    segment(code<2**(i+1));
    limits.push(code);
    code*=2;
  }
  return read=>{
    let prefix=0;
    for(let i=0;i<16;i++){
      prefix=prefix*2+read(1);
      if(prefix>=bases[i]&&prefix<limits[i])return symbols[offsets[i]+prefix];
    }
    segment(false);
  };
}

export async function parseHeader(source,truth) {
  const b=new Uint8Array(await source.slice(0,HEADER_LIMIT).arrayBuffer());
  const word=i=>b[i]*256+b[i+1];
  segment(word(0)===0xffd8);
  const tables={},codes=new Map(),components=[];
  let pos=2,width,height,frame,exif=false,restart=0;
  while(pos<b.length){
    segment(b[pos++]===255);
    while(b[pos]===255)pos++;
    const tag=b[pos++],end=pos+word(pos);
    pos+=2;
    segment(end>=pos && end<=b.length);
    if(tag===0xe1&&end-pos>=6&&b.subarray(pos,pos+6).join(',')==='69,120,105,102,0,0')exif=true;
    if(tag===0xdd)restart=word(pos);
    if(tag===0xdb){
      while(pos<end){
        const id=b[pos++];
        segment(id<=3 && !tables[id] && pos+64<=end);
        const t=tables[id]=Array(64);
        for(const k of zigzag){t[k]=b[pos++];segment(t[k]>0);}
      }
    }else if(tag===0xc4){
      while(pos<end){
        const id=b[pos++],lengths=b.slice(pos,pos+16);
        pos+=16;
        const n=lengths.reduce((a,b)=>a+b,0);
        segment([0,1,2,3,16,17,18,19].includes(id)&&n>0&&n<=256&&pos+n<=end);
        codes.set(id,huffman(lengths,b.slice(pos,pos+n)));
        pos+=n;
      }
    }else if(tag===0xc0||tag===0xc2){
      frame=tag;
      height=word(pos+1);width=word(pos+3);
      const n=b[pos+5];
      segment(!components.length && b[pos]===8 && [1,3].includes(n) && pos+6+3*n===end &&
        width===truth.width && height===truth.height && width*height<=30e6);
      pos+=6;
      for(let i=0;i<n;i++){
        const id=b[pos++],f=b[pos++],qt=b[pos++];
        components.push({id,h:f>>4,v:f&15,qt});
      }
    }else if(tag===0xda){
      segment(components.length && components.every(c=>tables[c.qt]));
      const n=b[pos++],scan=[];
      segment(pos+2*n+3===end);
      for(let j=0;j<n;j++){
        const id=b[pos++],keys=b[pos++];
        const comp=components.find(c=>c.id===id);
        segment(comp);
        scan.push({...comp,dc:codes.get(keys>>4),ac:codes.get(16+(keys&15))});
      }
      return {width,height,components,tables,scan,exif,restart,frame,offset:end,
        sequential:b[pos]===0&&b[pos+1]===63&&b[pos+2]===0};
    }
    pos=end;
  }
  segment(false);
}

// Read a complete MCU at a time. At most ten baseline blocks, 64 symbols
// each with <=16 prefix and <=11 magnitude bits, even with byte stuffing
// fit in 8192 bytes. Keep the bit accumulator across window boundaries.
async function acHistograms(source,header) {
  const {width,height,components,scan,restart,frame,sequential}=header;
  const [luma]=components;
  need(frame===0xc0 && sequential && !restart && scan.length===components.length &&
    scan.every((c,i)=>c.id===components[i].id&&c.dc&&c.ac&&c.h>=1&&c.v>=1&&c.h<=luma.h&&c.v<=luma.v) &&
    new Set(scan.map(c=>c.id)).size===scan.length && scan.reduce((n,c)=>n+c.h*c.v,0)<=10 &&
    (components.length>1 || luma.h*luma.v===1),'unsupported-jpeg-scan');
  let base=header.offset,buf=new Uint8Array(),i=0,n=0,bits=0;
  function read(k){
    while(n<k){
      const byte=buf[i++];
      if(byte===undefined||byte===255&&buf[i++]!==0)segment(false);
      bits=bits*256+byte;
      n+=8;
    }
    n-=k;
    const value=bits>>>n;
    bits&=(1<<n)-1;
    return value;
  }
  const bins=Array.from({length:10},()=>new Uint32Array(257));
  const cols=Math.floor(width/8),rows=Math.floor(height/8);
  for(let j=1;j<=9;j++)bins[j][0]=rows*cols;
  for(let y=0;y<height/8;y+=luma.v)for(let x=0;x<width/8;x+=luma.h){
    if(buf.length-i<8192 && base+buf.length<source.size){
      base+=i;i=0;
      buf=new Uint8Array(await source.slice(base,base+256*1024).arrayBuffer());
    }
    for(const c of scan)for(let v=0;v<c.v;v++)for(let u=0;u<c.h;u++){
      const dc=c.dc(read);
      if(dc>11)segment(false);
      read(dc);
      const count=c.id===luma.id && x+u<cols && y+v<rows;
      for(let j=1;j<64;j++){
        const symbol=c.ac(read);
        if(symbol===0)break;
        if(symbol===240){j+=15;segment(j<64);continue;}
        j+=symbol>>4;
        const size=symbol&15;
        if(size<1||size>10||j>63)segment(false);
        const bits=read(size);
        if(count&&j<=9){
          const magnitude=bits>=1<<(size-1)?bits:(1<<size)-1-bits;
          bins[j][0]--;
          bins[j][Math.min(256,magnitude)]++;
        }
      }
    }
  }
  segment(bits===(1<<n)-1 && buf[i]===255 && buf[i+1]===217 && base+i+2===source.size);
  return bins;
}

const equal=(a,b)=>Array.isArray(a)&&a.length===b.length&&a.every((x,j)=>x===b[j]);
const unit=x=>Number.isFinite(x)&&x>=0&&x<=1;

async function multiple(ctx,header,data){
  const {check,source,inputSha256}=ctx;
  ctx.scope='jpeg/luminance-ac-histograms-and-votes';
  const bins=await acHistograms(source,header);
  const {width,height,components,tables}=header,table=tables[components[0].qt];
  const blocks=Math.floor(width/8)*Math.floor(height/8);
  check('jpeg-source',data.source_sha256===inputSha256 && equal(data.dimensions,[width,height]) &&
    data.progressive===false && data.complete_blocks===blocks,{blocks});
  expect(Array.isArray(data.records)&&data.records.length===9,'missing-jpeg-frequencies');
  const used=new Set();
  let votes=0,eligible=0,wrongBins=0,l1=0,stepErrors=0;
  for(const record of data.records){
    const freq=record?.frequency;
    expect(Array.isArray(freq)&&freq.length===2&&freq.every(k=>Number.isInteger(k)&&k>=0&&k<8),
      'invalid-dct-frequency');
    const k=8*freq[0]+freq[1],j=zigzag.indexOf(k);
    expect(j>=1&&j<=9&&!used.has(j),'missing-or-duplicate-dct-frequency');
    used.add(j);
    if(record.current_step!==table[k])stepErrors++;
    expect(Array.isArray(record.histogram)&&record.histogram.length===256,'invalid-dct-histogram');
    const values=[...record.histogram,record.ignored_tail];
    for(let i=0;i<values.length;i++){
      const v=values[i];
      expect(Number.isInteger(v)&&v>=0&&v<=blocks,'invalid-dct-bin');
      if(v!==bins[j][i]){wrongBins++;l1+=Math.abs(v-bins[j][i]);}
    }
    expect(typeof record.eligible==='boolean'&&unit(record.score)&&
      Number.isInteger(record.samples)&&record.samples>=0&&record.samples<=blocks,'invalid-dct-score');
    if(record.eligible){
      expect(unit(record.expected_gap_fraction)&&unit(record.observed_gap_fraction)&&
        record.expected_gap_fraction>0 && record.samples>0 && Number.isInteger(record.candidate_step) &&
        record.candidate_step>0,'invalid-dct-evidence');
      eligible++;
      if(record.score>=.8)votes++;
    }else expect(record.score===0 && record.samples===0,'inactive-dct-score');
  }
  check('dct-steps',!stepErrors,{stepErrors});
  check('dct-absolute-histograms',!wrongBins,{bins:9*257,wrongBins,l1});
  check('vote-accounting',data.tested_frequencies===9 && data.threshold===.8 &&
    data.required_frequencies===3 && data.eligible_frequencies===eligible &&
    data.supporting_frequencies===votes && data.verdict===(votes>=3?'compatible_traces':'inconclusive'),
    {votes,eligible,threshold:.8,required:3,encodings:ctx.truth.requestedQualities?.length??null,
      observed:['compatible_traces','inconclusive'].includes(data.verdict)?data.verdict:'invalid'});
}

function quality(ctx,header,data) {
  const {check}=ctx;
  ctx.scope='jpeg/quantization-and-curve-consistency';
  const {components,tables,width,height}=header,q=data.quantization;
  check('quantization-tables',data.metadataError===null && equal(q?.components,components.map(c=>c.qt)) &&
    Object.keys(q?.tables??{}).length===Object.keys(tables).length &&
    Object.keys(tables).every(k=>equal(q.tables[k],tables[k])),{tables:Object.keys(tables).length});
  const {qualities,raw,curve}=data;
  expect(equal(qualities,Array.from({length:100},(_,i)=>i+1)) &&
    [raw,curve].every(a=>Array.isArray(a)&&a.length===100&&a.every(Number.isFinite)) &&
    raw.every(x=>x>=0&&x<=255),'invalid-quality-samples');
  const min=Math.min(...raw),max=Math.max(...raw),pixels=width*height;
  const fraction=Math.max(...raw.map(v=>Math.abs(v*pixels-Math.round(v*pixels))));
  check('integer-sum-of-gray-errors',fraction<=1e-5,{fraction,pixels,tolerance:1e-5});
  need(max-min>1e-5,'degenerate-quality-curve');
  const maxAbs=Math.max(...curve.map((v,i)=>Math.abs(v-(raw[i]-min)/(max-min))));
  check('curve-normalization',maxAbs<=1e-10,{maxAbs,tolerance:1e-10});
  const first=raw.indexOf(Math.min(...raw.slice(0,95)))+1;
  check('minimum-convention',data.minimum===(first===95?100:first));
  const e=data.estimate;
  expect(e && Array.isArray(e.distance) && e.distance.length===101 &&
    e.distance.every(v=>Number.isFinite(v)&&v>=0),'invalid-table-estimate');
  check('table-minimum',Number.isInteger(e.quality)&&e.quality>=1&&e.quality<=100&&
    e.deviation===Math.min(...e.distance) && (e.deviation!==0||e.distance[e.quality]===0));
}

function noExif(ctx,header,data) {
  const op=ctx.row.operation;
  need(!header.exif,'exif-present-in-negative-control');
  ctx.scope='jpeg/absent-exif';
  if(op==='metadata.thumbnail'){
    ctx.check('no-embedded-thumbnail',data.available===false && data.bytes==null && data.embedded==null);
    return;
  }
  const meta=data.metadata;
  expect(meta && typeof meta==='object' && !Array.isArray(meta),'missing-metadata');
  ctx.check('no-gps',data.coordinates===null && data.mapUrl===null &&
    !Object.keys(meta).some(k=>/^(GPS|ExifIFD|IFD0|IFD1):|:GPS(Latitude|Longitude|Position)/i.test(k)));
  if(op==='metadata.location'){
    ctx.check('no-location-row',Array.isArray(data.rows) && !data.rows.length);
    if('networkRequested' in data)ctx.check('network-request-flag',data.networkRequested===false);
  }
  else ctx.check('file-headers',meta['File:ImageWidth']===header.width &&
    meta['File:ImageHeight']===header.height && meta['File:BitsPerSample']===8 &&
    meta['File:ColorComponents']===header.components.length && meta['File:FileType']==='JPEG');
}

export async function jpegProperties(ctx,doc) {
  const {truth,row}=ctx;
  need(truth?.synthetic===true && ['jpeg-single','jpeg-double'].includes(truth.fixture) &&
    !ctx.run.sourceRegionDomain && !ctx.run.preparation,'synthetic-jpeg-required');
  const header=await parseHeader(ctx.source,truth);
  expect(doc.data&&typeof doc.data==='object','missing-data');
  if(row.operation==='jpeg.multiple')return multiple(ctx,header,doc.data);
  if(row.operation==='jpeg.quality'){
    need(row.params?.modelId===null && !row.params.recompression,'unsupported-quality-settings');
    return quality(ctx,header,doc.data);
  }
  return noExif(ctx,header,doc.data);
}
