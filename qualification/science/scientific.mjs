// Scientific evidence for one output. No backend, performance or overall verdict.
import {createDiff} from './metrics.mjs';
import {createTrace} from './traces.mjs';
const requireValue=(ok,message)=>{if(!ok)throw new RangeError(message)};
const text=s=>typeof s==='string' && !!s.trim();
const digest=s=>typeof s==='string' && /^[a-f0-9]{64}$/.test(s);
const positive=n=>Number.isSafeInteger(n)&&n>0;
const vector=a=>Array.isArray(a)||ArrayBuffer.isView(a)&&Number.isSafeInteger(a.length);
const inconclusive=reason=>({status:'inconclusive',scientific:'INCONCLUSIVE',reason});
function canonical(v){
  if(v===null||typeof v==='string'||typeof v==='boolean'||Number.isFinite(v))return JSON.stringify(v);
  if(Array.isArray(v))return '['+Array.from(v,canonical).join(',')+']';
  requireValue(v&&Object.getPrototypeOf(v)===Object.prototype,'Expected explicit JSON parameters');
  return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}';
}

// Different executions can share a backend (a determinism check). A current
// implementation is never an independent oracle, even on another machine.
export function pairEvidence(r,c){
  if(!r||!c||!text(r.id)||!text(c.id)||r.id===c.id||r.file&&r.file===c.file)
    return inconclusive('missing-or-reused-reference');
  const role=r.role??'current';
  if(!['current','qualified-web','native','truth'].includes(role)||(c.role??'current')!=='current')
    return inconclusive('reference-role');
  for(const d of [r,c]){
    if(d.partial||d.complete===false||d.error||d.stale)return inconclusive('incomplete-result');
    if(!digest(d.inputSha256)||!text(d.operation)||!text(d.variant)||!text(d.mode)||
       !text(d.actual)||d.params==null||typeof d.params!=='object'||d.domain==null||d.domain===''||
       d.model===undefined)return inconclusive('incomplete-identity');
  }
  for(const key of ['inputSha256','operation','variant','params','domain','model']){
    try { if(canonical(r[key])!==canonical(c[key]))return inconclusive('mismatch-'+key); }
    catch {return inconclusive('invalid-'+key);}
  }
  // Two photographs with an identical first input do not necessarily have
  // the same comparison target. The same applies to a PRNU database.
  if (r.operation === 'comparison.image' || r.operation === 'noise.prnu' ||
      r.auxiliarySha256 != null || c.auxiliarySha256 != null) {
    if (!digest(r.auxiliarySha256) || r.auxiliarySha256 !== c.auxiliarySha256)
      return inconclusive('mismatch-auxiliarySha256');
  }
  return {status:'comparable',role,referenceId:r.id,candidateId:c.id,
    referenceBackend:r.actual,candidateBackend:c.actual,
    sameBackend:r.actual==='unknown'||c.actual==='unknown'?null:r.actual===c.actual};
}

function enrich(m){
  if(!m)return;
  const {tp,tn,fp,fn}=m,den=Math.sqrt((tp+fp)*(tp+fn)*(tn+fp)*(tn+fn));
  m.mcc=den?(tp*tn-fp*fn)/den:null;
  m.dice=m.f1;
}
const finiteCount=()=>({nan:0,inf:0});
function countBad(values,stats){
  for(const x of values)if(!Number.isFinite(x)){
    if(Number.isNaN(x))stats.nan++;
    else if(x===Infinity||x===-Infinity)stats.inf++;
    else throw new RangeError('Expected numbers');
  }
}

// Explicit zero-based element offsets. No implicit tolerance for float data.
// Mask labels accept 0/1 or 0/255. The summary describes agreement only.
export function createScientific({type,count,tolerance,thresholds=[],width}){
  const exact=['integer','mask','histogram'].includes(type);
  if(exact)tolerance??=0;
  if(type==='mask')thresholds=[.5];
  requireValue(positive(count)&&['integer','mask','histogram','probability','float32','float64','descriptor','phase'].includes(type)
    &&Number.isFinite(tolerance)&&tolerance>=0&&(!exact||tolerance===0),'Missing or invalid contract');
  requireValue(width===undefined||positive(width)&&count%width===0,'Invalid row width');
  requireValue(type!=='probability'||thresholds.every(t=>t>=0&&t<=1),'Invalid decision threshold');
  const diff=createDiff({width,tolerance,thresholds,normalized:type==='probability'||type==='mask'});
  const invalid={reference:finiteCount(),candidate:finiteCount()};
  const view=new DataView(new ArrayBuffer(4));
  const order=x=>{view.setFloat32(0,x);const i=view.getInt32(0);return i<0?-2147483648-i:i};
  let used=0,ended=false,failed=false,relative=0,zeroMismatches=0,ulp=0;
  let left=0,right=0,l1=0,xx=0,xy=0,yy=0;
  let loA=Infinity,hiA=-Infinity,loB=Infinity,hiB=-Infinity;
  function add(offset,a,b,truth){
    requireValue(!ended&&!failed,'Closed comparison');
    failed=true;
    requireValue(offset===used&&vector(a)&&vector(b)&&a.length>0&&a.length===b.length&&used+a.length<=count,'Incomplete or overlapping block');
    countBad(a,invalid.reference);countBad(b,invalid.candidate);
    used+=a.length;
    if(!Object.values(invalid).some(v=>v.nan||v.inf)){
      if(type==='mask'){
        const binary=v=>{requireValue(v===0||v===1||v===255,'Not binary');return Number(!!v)};
        a=Uint8Array.from(a,binary);b=Uint8Array.from(b,binary);
      }
      for (let i=0;i<a.length;i++) {
        loA=Math.min(loA,a[i]);hiA=Math.max(hiA,a[i]);
        loB=Math.min(loB,b[i]);hiB=Math.max(hiB,b[i]);
      }
      if(type==='phase'){
        // Signed circular differences, in radians.
        b=Float64Array.from(b,(v,i)=>Math.atan2(Math.sin(v-a[i]),Math.cos(v-a[i])));
        a=new Float64Array(b.length);
      }
      diff.add(a,b,truth);
      for(let i=0;i<a.length;i++){
        const x=a[i],y=b[i];
        if(exact)requireValue(Number.isSafeInteger(x)&&Number.isSafeInteger(y),'Not exact integers');
        if(type==='histogram'){
          requireValue(x>=0&&y>=0,'Negative bin');
          left+=x;right+=y;l1+=Math.abs(x-y);
          requireValue([left,right,l1].every(Number.isSafeInteger),'Histogram overflow');
        }
        if(type==='descriptor'){xx+=x*x;xy+=x*y;yy+=y*y;}
        if(type==='float32'){
          requireValue(Math.fround(x)===x&&Math.fround(y)===y,'Expected FP32 samples');
          ulp=Math.max(ulp,Math.abs(order(x)-order(y)));
        }
        if(x)relative=Math.max(relative,Math.abs(x-y)/Math.abs(x));
        else if(y)zeroMismatches++;
      }
    }
    failed=false;
  }
  function finish(){
    requireValue(!ended,'Already closed');ended=true;
    if(failed||used!==count)return {...inconclusive('incomplete-blocks'),used,count,invalid};
    if(invalid.reference.nan||invalid.reference.inf)return {...inconclusive('invalid-reference'),invalid};
    if(invalid.candidate.nan||invalid.candidate.inf)
      return {status:'different',scientific:'FAILED_NUMERICAL',reason:'non-finite',invalid};
    const m=diff.summary();
    for(const t of Object.values(m.thresholds))for(const k of ['agreement','reference','candidate'])enrich(t[k]);
    const decisionChanges=Object.values(m.thresholds).reduce((n,t)=>n+t.changed,0);
    const out={type,...m,invalid,decisionChanges,agrees:m.withinTolerance&&!decisionChanges,
      referenceRange:[loA,hiA],candidateRange:[loB,hiB],
      referenceConstant:count>1&&loA===hiA,candidateConstant:count>1&&loB===hiB};
    if(type==='histogram')Object.assign(out,{left,right,l1,totalVariation:left===right&&left?l1/(2*left):null});
    if(type==='descriptor'){
      const d=Math.sqrt(xx)*Math.sqrt(yy);
      out.cosine=d&&Number.isFinite(d)&&Number.isFinite(xy)?Math.min(1,Math.max(-1,xy/d)):null;
    }
    if(['float32','float64','probability'].includes(type)){
      out.maxRelative=Number.isFinite(relative)?relative:null;
      out.zeroMismatches=zeroMismatches;
    }
    if(type==='float32')out.maxULP=ulp;
    return out;
  }
  return {add,finish};
}

// Exact integer errors and SSIM on disjoint 8x8 windows, per colour channel,
// population moments, weighted by pixel count for partial boundary windows.
// Alpha is independently exact. It never inflates RGB PSNR or SSIM.
export function createRasterDiff(width,height,channels=3){
  requireValue(positive(width)&&positive(height)&&[1,2,3,4].includes(channels)
    &&positive(width*height*channels)&&width<=65535,'Invalid raster');
  const colors=channels<=2?1:3, bins=new Float64Array(256);
  const moments=new Float64Array(Math.ceil(width/8)*colors*5);
  let rows=0,closed=false,sum=0,squares=0,maximum=-1,changedPixels=0,alphaChanged=0;
  let maxXY,maxChannel,ssim=0,x0=width,y0=height,x1=0,y1=0;
  function add(y,a,b){
    requireValue(!closed,'Closed comparison');closed=true;
    requireValue(y===rows&&a instanceof Uint8Array&&b instanceof Uint8Array&&a.length===b.length&&
      a.length>0&&a.length%(channels*width)===0&&rows+a.length/(channels*width)<=height,'Malformed raster band');
    for(let i=0;i<a.length;rows++){
      for(let x=0;x<width;x++){
        let changed=false;
        for(let c=0;c<colors;c++,i++){
          const u=a[i],v=b[i],d=Math.abs(u-v);
          bins[d]++;sum+=d;squares+=d*d;
          if(d>maximum){maximum=d;maxXY=[x,rows];maxChannel=c;}
          if(d)changed=true;
          const j=((x>>3)*colors+c)*5;
          moments[j]+=u;moments[j+1]+=v;moments[j+2]+=u*u;moments[j+3]+=v*v;moments[j+4]+=u*v;
        }
        if(colors<channels){if(a[i]!==b[i]){changed=true;alphaChanged++;}i++;}
        if(changed){
          changedPixels++;x0=Math.min(x,x0);y0=Math.min(rows,y0);
          x1=Math.max(x+1,x1);y1=rows+1;
        }
      }
      if(rows%8===7||rows===height-1){
        const c1=2.55**2,c2=7.65**2;
        for(let j=0;j<moments.length;j+=5){
          const n=(1+rows%8)*Math.min(8,width-8*Math.floor(j/(colors*5)));
          const u=moments[j]/n,v=moments[j+1]/n;
          const s=moments[j+2]/n-u*u+moments[j+3]/n-v*v,cov=moments[j+4]/n-u*v;
          ssim+=n*(2*u*v+c1)*(2*cov+c2)/((u*u+v*v+c1)*(s+c2));
        }
        moments.fill(0);
      }
    }
    closed=false;
  }
  function finish(){
    if(closed||rows!==height){closed=true;return inconclusive('incomplete-raster');}
    closed=true;
    const count=width*height*colors,rmse=Math.sqrt(squares/count);
    const q=v=>{let n=Math.ceil(v*count);for(let i=0;i<256;i++)if((n-=bins[i])<=0)return i};
    return {status:changedPixels?'different':'exact-pixels',width,height,channels,count,mae:sum/count,rmse,
      psnrDb:rmse?20*Math.log10(255/rmse):null,ssim:maximum?Math.min(1,ssim/count):1,
      ssimMethod:'8x8-box-population-colour',maxAbs:maximum,maxXY,maxChannel,
      p95Abs:q(.95),p99Abs:q(.99),changedPixels,alphaChanged,
      changedFraction:changedPixels/(width*height),bounds:changedPixels?[x0,y0,x1,y1]:null};
  }
  return {add,finish};
}

// Immutable Blob keys only. Values have no references to files, decoded samples
// or the source. Keep byte ranges only while the caller owns the Blob.
const verified=new WeakMap();
const CRC=Uint32Array.from({length:256},(_,i)=>{
  for(let n=0;n<8;n++)i=(i>>>1)^((i&1)?0xedb88320:0);
  return i;
});
function crc(previous,bytes){
  for(const b of bytes)previous=CRC[(previous^b)&255]^(previous>>>8);
  return previous;
}
const u32=b=>new DataView(b.buffer,b.byteOffset,b.byteLength).getUint32(0);
const samples={0:1,2:3,4:2,6:4};
const chunkSize=256*1024;
export async function openHash(){
  if(globalThis.process?.versions?.node){
    const {createHash}=await import('node:crypto');
    return createHash('sha256');
  }
  const {createSHA256}=await import('/wp-content/plugins/sherloq-browser/assets/unified-engine/vendor/hash-wasm/hashes.js');
  return createSHA256();
}

// Decode original samples without colour conversion, resampling, or alpha
// premultiplication. Unsupported representations must not silently become RGB8.
export function unfilterRow(row,previous,channels,filter){
  requireValue(row instanceof Uint8Array && previous instanceof Uint8Array &&
    row.length===previous.length && positive(channels) && row.length>0 && row.length%channels===0 &&
    Number.isInteger(filter)&&filter>=0&&filter<=4,'Invalid PNG filter');
  if(!filter)return;
  for(let i=0;i<row.length;i++){
    const a=i>=channels?row[i-channels]:0,b=previous[i],c=i>=channels?previous[i-channels]:0;
    if(filter===1)row[i]+=a;
    else if(filter===2)row[i]+=b;
    else if(filter===3)row[i]+=(a+b)>>1;
    else {
      const pa=Math.abs(b-c),pb=Math.abs(a-c),pc=Math.abs(a+b-2*c);
      row[i]+=pa<=pb&&pa<=pc?a:pb<=pc?b:c;
    }
  }
}
async function* bands(file,{meta,ranges}){
  const {width,height,colorType}=meta,channels=samples[colorType],stride=width*channels;
  let span=0,pos=ranges[0][0];
  const source=new ReadableStream({async pull(controller){
    if(span===ranges.length){controller.close();return;}
    const end=Math.min(pos+chunkSize,ranges[span][1]);
    controller.enqueue(new Uint8Array(await file.slice(pos,end).arrayBuffer()));
    pos=end;
    if(pos===ranges[span][1]&&++span<ranges.length)pos=ranges[span][0];
  }});
  const reader=source.pipeThrough(new DecompressionStream('deflate')).getReader();
  const scan=new Uint8Array(stride+1),row=scan.subarray(1),previous=new Uint8Array(stride);
  const block=new Uint8Array(stride*Math.min(height,32));
  let fill=0,line=0,offset=0;
  try {
    for(;;){
      const {done,value}=await reader.read();
      if(done)break;
      for(let i=0;i<value.length;){
        requireValue(line<height,'Trailing filtered rows');
        const n=Math.min(value.length-i,scan.length-fill);
        scan.set(value.subarray(i,i+n),fill);i+=n;fill+=n;
        if(fill===scan.length){
          unfilterRow(row,previous,channels,scan[0]);
          previous.set(row);block.set(row,offset);offset+=stride;
          line++;fill=0;
          if(offset===block.length||line===height){
            yield block.subarray(0,offset);
            offset=0;
          }
        }
      }
    }
    requireValue(line===height&&!fill,'Incomplete PNG scanlines');
  } finally {try {await reader.cancel();} finally {reader.releaseLock();}}
}

export async function inspectPng(file,{trace=false}={}){
  requireValue(file instanceof Blob&&file.size>=45,'Expected PNG Blob');
  const cached=verified.get(file);
  if(cached&&(!trace||cached.trace))return trace?{...cached.meta,trace:cached.trace}:cached.meta;
  const hash=await openHash(),ranges=[];
  let offset=0,header,closed=false,end=false;
  async function read(length){
    requireValue(length<=file.size-offset,'Truncated PNG');
    const bytes=new Uint8Array(await file.slice(offset,offset+length).arrayBuffer());
    requireValue(bytes.length===length,'Short PNG read');
    hash.update(bytes);offset+=length;return bytes;
  }
  requireValue((await read(8)).join(',')==='137,80,78,71,13,10,26,10','Wrong PNG signature');
  while(offset<file.size){
    const prefix=await read(8),size=u32(prefix),tag=prefix.subarray(4);
    const name=String.fromCharCode(...tag);
    requireValue(!end&&/^[a-zA-Z]{2}[A-Z][a-zA-Z]$/.test(name)&&size<=0x7fffffff&&size+4<=file.size-offset,'Invalid PNG chunk');
    let check=crc(0xffffffff,tag);
    if(name==='IHDR'){
      requireValue(!header&&size===13,'Invalid IHDR');
      const h=await read(size);
      check=crc(check,h);
      const width=u32(h),height=u32(h.subarray(4)),bitDepth=h[8],colorType=h[9];
      requireValue(width&&height&&width<=65535&&height<=65535&&bitDepth===8&&samples[colorType]&&
        h[10]===0&&h[11]===0&&h[12]===0,'Unsupported PNG layout');
      header={width,height,bitDepth,colorType};
    }else{
      requireValue(header,'Missing PNG header');
      if(name==='IDAT'){
        requireValue(!closed,'Nonconsecutive IDAT');
        if(size)ranges.push([offset,offset+size]);
      }else{
        if(ranges.length)closed=true;
        if(name==='IEND'){
          requireValue(!size&&ranges.length,'Incomplete PNG');
          end=true;
        }else requireValue(/^[a-z]/.test(name)&&!['acTL','fcTL','fdAT','tRNS'].includes(name),'Unsupported PNG chunk');
      }
      for(let left=size;left>0;left-=chunkSize)check=crc(check,await read(Math.min(left,chunkSize)));
    }
    requireValue(((check^0xffffffff)>>>0)===u32(await read(4)),'PNG CRC mismatch');
  }
  requireValue(end,'Missing IEND');
  const record={meta:header,ranges};
  // Even a baseline or an identical encoded file must be fully decodable.
  // A second digest of decoded samples allows a cross-run exact check even
  // when compression or chunking differs. Geometry is checked separately.
  const decoded=await openHash();
  const summary=trace&&createTrace(header.width,header.height,samples[header.colorType]);
  for await(const strip of bands(file,record)){
    decoded.update(strip);
    if(summary)summary.add(strip);
  }
  const meta=Object.freeze({...header,hash:hash.digest('hex'),sampleSha256:decoded.digest('hex')});
  record.meta=meta;
  if(summary)record.trace=summary.finish();
  verified.set(file,record);
  return trace?{...meta,trace:record.trace}:meta;
}

// Bands are borrowed and reused on next(). Never retain the typed array.
export async function* pngBands(file) {
  const meta=await inspectPng(file);
  const channels=samples[meta.colorType];
  let y=0;
  for await (const pixels of bands(file,verified.get(file))) {
    const height=pixels.length/(meta.width*channels);
    yield {width:meta.width, height, y, channels, pixels};
    y+=height;
  }
}

// Contracts apply to the decoded export only. Unknown references, absent
// contracts and incomplete measurements cannot grant qualification.
function pinned(pair,descriptor,meta,contract){
  if(pair.status!=='comparable'||!['native','qualified-web'].includes(pair.role)||
     !text(contract?.version)||contract.referenceRole!==pair.role||
     contract.type!=='png-exact'||contract.referenceId!==pair.referenceId||
     !digest(meta.hash)||contract.referenceSha256!==meta.hash||
     contract.width!==meta.width||contract.height!==meta.height||
     contract.bitDepth!==meta.bitDepth||contract.colorType!==meta.colorType)return false;
  for(const key of ['operation','variant','params','domain','model','inputSha256']){
    try {if(canonical(contract[key])!==canonical(descriptor[key]))return false;}
    catch{return false;}
  }
  return (descriptor.auxiliarySha256??null)===(contract.auxiliarySha256??null);
}
export function judgeExport(pair,descriptor,meta,result,contract){
  if(!pinned(pair,descriptor,meta,contract)||
     !['identical-file','exact-pixels','different'].includes(result.status)||
     result.count!==meta.width*meta.height*(samples[meta.colorType]>2?3:1)||
     !Number.isSafeInteger(result.changedPixels)||result.changedPixels<0||
     result.changedPixels>meta.width*meta.height||
     (result.changedPixels>0)!==(result.status==='different'))return 'INCONCLUSIVE';
  return result.status==='different'?'FAILED_NUMERICAL':'PASSED';
}

export async function comparePng(reference,candidate,contract,collect=false){
  const pair=pairEvidence(reference,candidate);
  const missing=reason=>collect?{reason}:inconclusive(reason);
  if(pair.status!=='comparable')return collect?{reason:pair.reason}:pair;
  const a=await inspectPng(reference.file),b=await inspectPng(candidate.file);
  for(const [d,m] of [[reference,a],[candidate,b]]){
    if((d.png&&canonical(d.png)!==canonical(m))||(d.hash&&d.hash!==m.hash))return missing('stale-export');
  }
  const {width,height,colorType,bitDepth}=a,channels=samples[colorType];
  const base={...pair,domain:'decoded-png-samples',width,height,channels,colorType,bitDepth,
    referenceSha256:a.hash,candidateSha256:b.hash,contract:contract?.version??null};
  if(collect){
    for(const k of ['status','contract','referenceId','candidateId'])delete base[k];
    Object.assign(base,{referenceMode:reference.mode,candidateMode:candidate.mode});
  }
  if(width!==b.width||height!==b.height||colorType!==b.colorType||bitDepth!==b.bitDepth){
    if(collect)return {...base,candidateSize:[b.width,b.height],candidateColorType:b.colorType,
      candidateBitDepth:b.bitDepth,reason:'different-layout'};
    return {...base,status:width!==b.width||height!==b.height?'wrong-shape':'different-png-type',
      scientific:pinned(pair,reference,a,contract)?'FAILED_NUMERICAL':'INCONCLUSIVE',
      candidateSize:[b.width,b.height],candidateColorType:b.colorType,candidateBitDepth:b.bitDepth};
  }
  let result;
  if(a.hash===b.hash){
    result={status:'identical-file',maxAbs:0,mae:0,rmse:0,psnrDb:null,ssim:1,p95Abs:0,p99Abs:0,
      count:width*height*(channels>2?3:1),changedPixels:0,changedFraction:0,alphaChanged:0,bounds:null};
  }else{
    const acc=createRasterDiff(width,height,channels);
    const other=bands(candidate.file,verified.get(candidate.file));
    let y=0;
    try{
      for await(const left of bands(reference.file,verified.get(reference.file))){
        const right=await other.next();
        requireValue(!right.done,'Missing output rows');
        acc.add(y,left,right.value);y+=left.length/(width*channels);
      }
      requireValue((await other.next()).done,'Trailing output rows');
      result=acc.finish();
    }finally{await other.return();}
  }
  if(collect){
    const {status,...values}=result;
    return {...base,...values};
  }
  const scientific=judgeExport(pair,reference,a,result,contract);
  return {...base,...result,scientific};
}

// Admission of an external reference is deliberately separate from the
// in-memory comparison of two current renderings. No descriptor field is
// inherited from the candidate when constructing the reference.
const REFERENCE_VERSION='sherloq.png-exact/1';
const referenceKeys=['type','version','referenceId','referenceRole','referenceSha256',
  'operation','variant','params','domain','model','inputSha256','auxiliarySha256',
  'width','height','colorType','bitDepth','provenance'];
const proofKeys=['producer','revision','backend','independent','evidenceSha256'];
const plain=v=>v!==null&&typeof v==='object'&&Object.getPrototypeOf(v)===Object.prototype;
const exactKeys=(v,keys)=>plain(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const named=v=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/.test(v);
const nullableHash=v=>v===null||digest(v);
const snapshot=v=>JSON.parse(canonical(v));

function referenceIssue(c){
  if(!exactKeys(c,referenceKeys)||c.type!=='png-exact'||c.version!==REFERENCE_VERSION||
     !named(c.referenceId)||!['native','qualified-web'].includes(c.referenceRole)||
     !digest(c.referenceSha256))return 'invalid-reference-contract';
  if(!named(c.operation)||!named(c.variant)||!plain(c.params)||!digest(c.inputSha256)||
     !nullableHash(c.auxiliarySha256)||!nullableHash(c.model))return 'invalid-reference-identity';
  const slot=typeof c.domain==='string'&&
    /^([0-9a-f]{64}):(0|[1-9][0-9]?)-(0|[1-9][0-9]?)-(result|mask)$/.exec(c.domain);
  if(!slot||Number(slot[2])>=16||Number(slot[3])>=64)return 'invalid-reference-domain';
  if(!positive(c.width)||!positive(c.height)||c.width>65535||c.height>65535||
     c.bitDepth!==8||![0,2,4,6].includes(c.colorType))return 'invalid-reference-geometry';
  const p=c.provenance;
  if(!exactKeys(p,proofKeys)||p.independent!==true||!named(p.producer)||!named(p.revision)||
     !named(p.backend)||['unknown','auto','current'].includes(p.backend.toLowerCase())||
     !digest(p.evidenceSha256)||p.evidenceSha256===c.referenceSha256)return 'invalid-reference-provenance';
  return null;
}

/**
 * Compare an external PNG with one current batch export in the browser.
 * The caller resolves the manifest slot and pins the supplied file. This
 * adapter checks its bytes again and binds all declared properties to the
 * observation before comparing. The evidence digest is an audit anchor,
 * not an authentication mechanism or a proof of independence by itself.
 *
 * Return the flat comparePng report. An unreadable or unverifiable pair
 * cannot qualify, and cannot be treated as an observed numerical mismatch.
 */
export async function compareReferencePng(supplied,candidate){
  let c,out,reference;
  try {
    if(!supplied||!(supplied.file instanceof Blob))return inconclusive('missing-reference');
    if(supplied.role!==undefined&&supplied.role!==supplied.contract?.referenceRole)
      return inconclusive('conflicting-reference-role');
    const issue=referenceIssue(supplied.contract);
    if(issue)return inconclusive(issue);
    c=snapshot(supplied.contract);
    if(!candidate||candidate.role!=='current'||!(candidate.file instanceof Blob)||
       !named(candidate.id)||!named(candidate.mode)||!named(candidate.actual)||!plain(candidate.params))
      return inconclusive('invalid-candidate');
    if(candidate.modelRequired===true&&!digest(candidate.model))return inconclusive('unverified-model');
    if(!Object.hasOwn(candidate,'auxiliarySha256')||!nullableHash(candidate.auxiliarySha256))
      return inconclusive('invalid-auxiliarySha256');
    // Keep only small, detached metadata across asynchronous reads. Blobs
    // are immutable and may refer to a large externally backed file.
    out={...candidate,params:snapshot(candidate.params),png:candidate.png&&snapshot(candidate.png)};
    reference={id:c.referenceId,role:c.referenceRole,file:supplied.file,
      operation:c.operation,variant:c.variant,params:c.params,domain:c.domain,
      inputSha256:c.inputSha256,auxiliarySha256:c.auxiliarySha256,model:c.model,
      mode:c.provenance.backend,actual:c.provenance.backend};
    const pair=pairEvidence(reference,out);
    if(pair.status!=='comparable')return pair;
  }catch{return inconclusive('invalid-reference-binding');}
  const identity={role:c.referenceRole,referenceId:c.referenceId,
    contract:c.version,provenance:c.provenance};
  const gap=reason=>({...identity,...inconclusive(reason)});
  let a,b;
  try {
    a=await inspectPng(reference.file);
    if(a.hash!==c.referenceSha256)return gap('reference-sha256-mismatch');
    if(['width','height','colorType','bitDepth'].some(k=>a[k]!==c[k]))
      return gap('reference-layout-mismatch');
  }catch{return gap('unreadable-reference-png');}
  try {
    b=await inspectPng(out.file);
  }catch{return gap('unreadable-candidate-png');}
  try {
    const result=await comparePng(reference,out,c);
    if(result.scientific==='INCONCLUSIVE')return gap(result.reason??'unverified-comparison');
    return {...result,...identity,referenceSampleSha256:a.sampleSha256,candidateSampleSha256:b.sampleSha256};
  }catch{return gap('reference-comparison-error');}
}
