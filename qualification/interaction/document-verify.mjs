import {createHash} from 'node:crypto';
import {fallbackFields} from './document-batch.mjs';

export function binding(files){
  return createHash('sha256').update(JSON.stringify(files.map(f=>[f.key,f.sha256,f.size,f.ext]))).digest('hex');
}
const natural=n=>Number.isSafeInteger(n)&&n>=0;
const positive=n=>natural(n)&&n>0;
const digest=h=>typeof h==='string'&&/^[a-f0-9]{64}$/.test(h);

function validFallbacks(run){
  if(!('fallbacks' in run))return true; // Earlier receipts have only the flag.
  const list=run.fallbacks,seen=new Set();
  if(!run.fallback||!Array.isArray(list)||!list.length||list.length>7)return false;
  for(const item of list){
    if(!item||typeof item!=='object'||Array.isArray(item))return false;
    const {owner,field,...rest}=item;
    if(owner==='runner'){
      if(field!=='cpu-retry'||rest.to!=='cpu'||Object.keys(rest).length!==1)return false;
    }else if(!['metrics','run'].includes(owner)||
      !['backendFallback','archiveFallback','archiveGpuFallback'].includes(field)||
      !Object.entries(rest).every(([k,v])=>Object.hasOwn(fallbackFields,k)&&fallbackFields[k].includes(v)))return false;
    const id=owner+'/'+field;
    if(seen.has(id))return false;
    seen.add(id);
  }
  return true;
}

export function verifyReceipt(scenario,r,files,allowed){
  if(!Array.isArray(files)||!positive(files.length)||files.length>512||
     r?.schema!=='sherloq.original-files/1'||r.scenario!==scenario||r.status!=='finished'||
     !natural(r.elapsedMs)||r.intact!==true||r.count!==files.length||'reason' in r||'error' in r||'fault' in r)return false;
  const batch=scenario==='private-batch';
  const seen=new Set();
  let total=0;
  for(const [index,f] of files.entries()){
    if(!f||f.key!==(batch?'document-'+String(index+1).padStart(3,'0'):scenario.slice(8))||
       !digest(f.sha256)||seen.has(f.sha256)||!positive(f.size)||(total+=f.size)>200*2**20||
       typeof f.ext!=='string'||!allowed(f.ext))return false;
    seen.add(f.sha256);
  }
  if(r.binding!==binding(files))return false;
  if(!batch){
    const o=r.original;
    return files.length===1&&r.step==='original'&&r.sourceSha256===files[0].sha256&&
      o?.sameSource===true&&o.visible===true&&!o.fault&&positive(o.width)&&positive(o.height);
  }
  const i=r.imported,o=r.results;
  if(r.closed!==true||r.closeUnconfirmed||r.step!=='close'||r.unchanged!==true||r.declinedExport||r.gpuUnavailable||
     i?.errors!==0||'refused' in i||i.busy!==false||o?.errors!==0||!positive(r.selected)||
     !Array.isArray(r.pdf)||!Array.isArray(i.items)||i.items.length!==files.length||
     !Array.isArray(i.records)||i.records.length!==i.images||i.images>2000||
     !Array.isArray(r.backends)||r.backends.length!==2||
     !r.backends.every((b,j)=>b?.id===['clone-0','clone-4'][j]&&b.requested==='auto'))return false;
  const pdf=files.flatMap((f,j)=>f.ext==='pdf'?[j+1]:[]);
  if(r.pdf.length!==pdf.length||!pdf.every((v,j)=>r.pdf[j]===v))return false;
  const distinct=files.map(()=>new Set()),pixels=new Set(),selected=new Set();
  let review=0,excluded=0,jpeg=0,png=0;
  for(const [k,row] of i.records.entries()){
    if(!row||!digest(row.scope)||!digest(row.pixels)||pixels.has(row.pixels)||
       !positive(row.width)||!positive(row.height)||row.selected!==(row.state==='ready')||
       !Array.isArray(row.places)||!row.places.length)return false;
    pixels.add(row.pixels);
    if(row.selected)selected.add(k+1);
    else if(row.state==='excluded')excluded++;
    else if(['review','ambiguous','no-acquisition','text-review','text-incomplete'].includes(row.state))review++;
    else return false;
    const visited=new Set();
    for(const place of row.places){
      if(!Array.isArray(place)||place.length!==3)return false;
      const [id,p,n]=place,key=id+'/'+p,item=i.items[id-1];
      if(!positive(id)||id>files.length||!Array.isArray(item)||!positive(n)||!natural(p)||p>item[1]||
         (files[id-1].ext==='pdf'?p<1:p!==0||n!==1)||visited.has(key))return false;
      distinct[id-1].add(k);
      visited.add(key);
    }
    const fromPdf=row.places[0][1]!==0;
    if(!fromPdf){if(row.encoding!=='original')return false;}
    else if(row.encoding==='embedded-jpeg')jpeg++;
    else if(row.encoding==='pdf-decoded-png')png++;
    else return false;
  }
  if(!i.items.every((item,j)=>Array.isArray(item)&&item.length===3&&item[0]===j+1&&
     item[2]===distinct[j].size&&(files[j].ext==='pdf'?positive(item[1]):item[1]===0&&item[2]===1))||
     jpeg!==i.embeddedJpeg||png!==i.decodedPdf||review!==i.review||excluded!==i.excluded||
     selected.size!==r.selected||i.selected!==r.selected||
     o.studies!==files.length||o.sift!==r.selected||o.orb!==r.selected||
     o.outputs!==r.selected*2||o.completed!==o.outputs||!Array.isArray(r.runs)||
     r.runs.length!==o.outputs||!Array.isArray(r.views)||r.views.length!==r.selected)return false;
  const runs=new Set();
  let flags=0;
  for(const run of r.runs){
    if(!run||typeof run!=='object'||!selected.has(run.image)||!['clone-0','clone-4'].includes(run.tool)||
       run.status!=='done'||'error' in run||typeof run.flagged!=='boolean'||!natural(run.ms)||
       !['cpu','webgpu','mixed','unknown'].includes(run.actual)||typeof run.fallback!=='boolean'||
       !validFallbacks(run))return false;
    const s=run.signals;
    if(!s||typeof s!=='object'||Array.isArray(s))return false;
    const label=s.usefulWork?.actualBackend??s.actualBackend;
    const corroborated=s.backend===s.provenance?.backend&&['cpu','webgpu','hybrid','mixed'].includes(s.backend);
    // The recorder consults matching declarations when the direct label
    // cannot identify a route, including an explicit "unknown".
    const direct=['cpu','cpu-wasm','wasm','wasm-simd','wasm-workers','onnxruntime-wasm'].includes(label)?'cpu':
      ['mixed','hybrid','webgpu-cpu'].includes(label)?'mixed':label==='webgpu'?'webgpu':'unknown';
    const inferred=direct==='unknown'&&corroborated;
    const indexed=inferred?(s.backend==='hybrid'?'mixed':s.backend):direct;
    const source=inferred?'metrics+provenance':s.usefulWork?.actualBackend!=null?'usefulWork.actualBackend':
      s.actualBackend!=null?'metrics.actualBackend':null;
    if(indexed!==run.actual||('source' in run&&run.source!==source))return false;
    runs.add(run.image+'/'+run.tool);
    if(run.flagged)flags++;
  }
  if(runs.size!==o.outputs||flags!==o.flagged)return false;
  let dwell=0;
  for(const v of r.views){
    if(!v||!selected.delete(v.image)||'error' in v||!natural(v.visibleMs)||v.visibleMs<1000||
       !natural(v.decodeMs)||v.width!==i.records[v.image-1].width||
       v.height!==i.records[v.image-1].height)return false;
    dwell+=v.visibleMs;
  }
  return !selected.size&&dwell<=r.elapsedMs;
}
