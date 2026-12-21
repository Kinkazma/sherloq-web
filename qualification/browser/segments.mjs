// Share the verified local chunk reader between collection and panel drivers.
// This module runs on the server. No path supplied by a web client reaches open().
import {readFile,open,stat,realpath} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {resolve,delimiter,isAbsolute} from 'node:path';
import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';

const indexPin='cfbdf9b9eb13d5f3993926f64d0bbbfcab8758a545bdcf49f9fe3c915525286d';
const indexBytes=3157726; // Size of this exact pinned index, checked before reading it.
const hex=/^[a-f0-9]{64}$/;
const allowed=/^trufor-(?:mini2p|v3)\/(?:graph\/[a-f0-9]{64}\.onnx|ort\/ort-wasm-simd-threaded\.asyncify\.wasm|noiseprint\/native(?:-manifest\.json|\.program\.json|\.weights\.f32))$/;

export async function fragments(resources,shared){
  if(![resources,shared].every(p=>typeof p==='string'&&isAbsolute(p)))throw Error('Missing local chunk source');
  const files=new Map(),partsByFile=new Map();
  const manifest=resolve(resources,'web/wordpress/sherloq-browser/assets/__manifest.json');
  if(await realpath(manifest)!==manifest)throw Error('Index TruFor redirigé');
  const info=await stat(manifest);
  if(!info.isFile()||info.size!==indexBytes)throw Error('Taille de l’index TruFor inattendue');
  const raw=await readFile(manifest);
  if(createHash('sha256').update(raw).digest('hex')!==indexPin)throw Error('Index TruFor inattendu');
  const index=JSON.parse(raw);
  for(const [name,item] of Object.entries(index.files)){
    if(!allowed.test(name))continue;
    const wasm=name.endsWith('.wasm'),parts=[];
    for(const sha256 of item.chunks){
      if(!hex.test(sha256))throw Error('Identité de bloc TruFor');
      const file=resolve(wasm?shared:resources,'web-assets/chunks',sha256+'.bin');
      if(partsByFile.has(file)){
        parts.push(partsByFile.get(file));
        continue;
      }
      const meta=await stat(file,{bigint:true}),size=index.chunks[sha256];
      if(await realpath(file)!==file||!meta.isFile()||meta.size!==BigInt(size))throw Error('Bloc TruFor invalide');
      const part={file,size,sha256,mtime:String(meta.mtimeNs),verify:true};
      partsByFile.set(file,part);
      parts.push(part);
    }
    if(parts.reduce((n,p)=>n+p.size,0)!==item.size)throw Error('Ressource TruFor incomplète');
    const type=wasm?'application/wasm':name.endsWith('.json')?'application/json':'application/octet-stream';
    files.set(name,{size:item.size,sha256:item.sha256,parts,type});
  }
  return files;
}

export function localFragments(source=process.env.SHERLOQ_MODEL_CHUNKS){
  // A checkout with complete files needs no supplement. Opening a photo or
  // a classical tool will never touch the model inventory.
  const paths=source?.split(delimiter);
  let opened;
  return async name=>{
    if(!paths||!allowed.test(name))return;
    if(paths.length!==2)throw Error('Invalid local chunk source');
    const map=await (opened??=fragments(...paths));
    return map.get(name);
  };
}

export function range(header,size){
  if(!header)return {start:0,end:size-1};
  const match=/^bytes=(\d*)-(\d*)$/.exec(header);
  if(!match||!(match[1]||match[2]))return null;
  const a=Number(match[1]),b=Number(match[2]);
  if(!Number.isSafeInteger(a)||!Number.isSafeInteger(b))return null;
  const start=match[1]?a:Math.max(0,size-b);
  const end=match[1]&&match[2]?Math.min(size-1,Number(match[2])):size-1;
  return Number.isSafeInteger(start)&&Number.isSafeInteger(end)&&start<=end?{start,end}:null;
}
// One verified part can serve several simultaneous ranges and model aliases.
// Retain the in-flight check only. Never cache the contents of a model here.
const pending=new WeakMap();
async function verifyPart(fd,part){
  if(pending.has(part))return pending.get(part);
  const task=(async()=>{
    const digest=createHash('sha256');
    for await(const buf of fd.createReadStream({start:0,autoClose:false}))digest.update(buf);
    if(digest.digest('hex')!==part.sha256){
      throw Object.assign(Error('Bloc TruFor divergent'),{code:'BLOCK_DIGEST_MISMATCH'});
    }
    part.verify=false;
  })();
  pending.set(part,task);
  try{await task;}finally{pending.delete(part);}
}

export async function* blocks({parts},range){
  let offset=0;
  for(const part of parts){
    const first=Math.max(0,range.start-offset);
    const last=Math.min(part.size-1,range.end-offset);
    offset+=part.size;
    if(last<first)continue;
    const fd=await open(part.file,'r');
    try{
      const meta=await fd.stat({bigint:true});
      if(meta.size!==BigInt(part.size)||String(meta.mtimeNs)!==part.mtime)throw Error('Ressource remplacée');
      if(part.verify)await verifyPart(fd,part);
      yield* fd.createReadStream({start:first,end:last,autoClose:false});
    }finally{await fd.close();}
    if(offset>range.end)return;
  }
}
export async function respond(req,res,item,headers){
  const window=range(req.headers.range,item.size);
  if(!window){res.writeHead(416,{...headers,'Content-Range':'bytes */'+item.size});res.end();return;}
  res.setHeader('Content-Length',window.end-window.start+1);
  if(req.headers.range)res.setHeader('Content-Range','bytes '+window.start+'-'+window.end+'/'+item.size);
  res.writeHead(req.headers.range?206:200,{...headers,'Content-Type':item.type??'application/octet-stream','Accept-Ranges':'bytes'});
  if(req.method==='HEAD'){res.end();return;}
  await pipeline(Readable.from(blocks(item,window),{objectMode:false}),res);
}
