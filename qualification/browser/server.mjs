// Expose only selected assets from an already built checkout. Never execute
// server-side code or reveal listings. The browser has no Internet fallback.
import {createServer} from 'node:http';
import {randomBytes, createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {readFile, realpath, stat} from 'node:fs/promises';
import {isAbsolute, relative, dirname, resolve, extname, delimiter, sep} from 'node:path';
import {pipeline} from 'node:stream/promises';
import {fileURLToPath} from 'node:url';
import {localFragments,respond} from './segments.mjs';
import {imageExtension} from '../port/album.mjs';

const here = dirname(fileURLToPath(import.meta.url));
export const prefix = '/wp-content/plugins/sherloq-browser/assets/';
// Exceptional formats are data read by the product. A manifest can also
// contain build scripts, TypeScript, licences and documentation. Do not serve
// those implicitly. The offline inspection uses these very same decisions.
const additional=new Map();
for(const family of ['unified-engine','composite-engine'])
  for(const mode of ['','stream-','banked-'])
    additional.set(family+'/native/composite-'+mode+'runtime.py','text/x-python');
for(const name of ['kernel','em_chunked'])
  additional.set('extension-engine/comprint-statistics/'+name+'.py','text/x-python');
for(const model of ['pp-lcnet-line-orientation','ppocrv6-medium/det','ppocrv6-medium/rec'])
  additional.set('ocr-assets/'+model+'/inference.yml','application/octet-stream');
const mime = {
  '.mjs':'text/javascript', '.js':'text/javascript', '.wasm':'application/wasm',
  '.json':'application/json', '.html':'text/html', '.css':'text/css',
  '.txt':'text/plain', '.wgsl':'text/plain', '.svg':'image/svg+xml',
  '.jpg':'image/jpeg', '.jpeg':'image/jpeg', '.png':'image/png', '.webp':'image/webp',
  '.avif':'image/avif', '.tiff':'image/tiff', '.tif':'image/tiff', '.bmp':'image/bmp',
  '.gif':'image/gif', '.heic':'image/heic', '.jxl':'image/jxl', '.jp2':'image/jp2',
  '.woff2':'font/woff2', '.woff':'font/woff', '.ttf':'font/ttf', '.otf':'font/otf'
};
for (const ext of 'bin onnx ort f32 data pack params pdiparams traineddata npy npz icc dict dat zst gz br tflite model zip whl h5 hdf5'.split(' '))
  mime['.'+ext] = 'application/octet-stream';
const lab = new Set([
  'port/registry.mjs',
  'browser/engine.mjs','browser/lifecycle.mjs','browser/profile.mjs','browser/fixtures.mjs',
  'browser/backend.mjs','browser/proxy.mjs','browser/inputs.mjs','browser/batch.mjs','browser/clone-execution.mjs',
  'browser/studio.mjs','browser/archives.mjs','browser/views.mjs','browser/residence.mjs','browser/colour.mjs',
  'science/scientific.mjs','science/traces.mjs','science/metrics.mjs','science/oracles.mjs','science/raster.mjs',
  'science/npz-layout.mjs','science/field-trace.mjs','science/npz-traces.mjs','science/model-identity.mjs',
  'science/region-binding.mjs','science/plane-regions.mjs',
  'science/properties.mjs','science/jpeg.mjs','science/ela-pair.mjs','science/clones.mjs'
]);
const guard = {
  'Cross-Origin-Opener-Policy':'same-origin',
  'Cross-Origin-Embedder-Policy':'require-corp',
  'Cross-Origin-Resource-Policy':'same-origin',
  'X-Content-Type-Options':'nosniff',
  'Referrer-Policy':'no-referrer',
  'Cache-Control':'no-store',
  'Content-Security-Policy':"default-src 'self'; connect-src 'self' blob:; script-src 'self' 'wasm-unsafe-eval' blob:; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; frame-ancestors 'self'; object-src 'none'; base-uri 'none'; form-action 'none'"
};

function legal(name,asset=false) {
  return typeof name === 'string' && !/[\\:\u0000-\u001f]/.test(name)
    && name.split('/').every((part,index) => !!part && (!part.startsWith('.') ||
      (asset && index===1 && part==='.build' && name.startsWith('unified-engine/.build/'))));
}

export function parseRoots(value) {
  const paths = value?.split(delimiter) ?? [];
  if (!paths.length || !paths.every(isAbsolute)) throw Error('SHERLOQ_ASSETS requires absolute asset directories');
  return paths;
}

function inside(path,root) {
  const rel = relative(root,path);
  return !!rel && !isAbsolute(rel) && rel !== '..' && !rel.startsWith('..'+sep);
}

async function find(roots,name,asset=false) {
  if (!legal(name,asset)) return null;
  for (const root of roots) {
    try {
      const file = await realpath(resolve(root,name));
      if (!roots.some(base => inside(file,base))) return null;
      const meta = await stat(file);
      if (!meta.isFile()) return null;
      const special=asset&&additional.get(name);
      if(asset&&file!==resolve(root,name)&&(special||/\.(?:py|ya?ml)$/i.test(file)))return null;
      return {file,size:meta.size,type:special||mime[extname(name).toLowerCase()]};
    } catch (e) {
      if (!['ENOENT','ENOTDIR'].includes(e.code)) throw e;
    }
  }
  return null;
}

async function productFile(roots,name){
  if(name.split('/').some(s=>s==='private'||s.startsWith('private-')))return null;
  return find(roots,name,true);
}

// Operate on canonical roots, without exposing a URL or reading any content.
// The caller binds the names, expected bytes and hashes to the build.
export async function inspectAsset(roots,name,supplement=localFragments()){
  if(!legal(name,true))throw Error('Invalid asset name');
  const direct=await productFile(roots,name);
  const file=direct??await supplement(name);
  return {bytes:file?.size??null,type:file?.type??null,special:additional.has(name),
    ...(!direct&&file?{segmented:true}:{})};
}

// Pinned local sources are optional. Only opaque, short-lived URLs are sent
// to the page. Hashes are checked there before the application sees a file.
async function inputManifest(filename) {
  if (!filename) return {digest:null, entries:new Map(), references:new Map()};
  if (!isAbsolute(filename) || (await stat(filename)).size > 16*1024**2) throw Error('Invalid inputs manifest');
  const root = await realpath(dirname(filename));
  const raw = await readFile(filename);
  let input;
  try { input=JSON.parse(raw); } catch { throw Error('Invalid inputs JSON'); }
  if (input?.schema !== 'sherloq.inputs/1' || !Array.isArray(input.samples)) throw Error('Invalid inputs schema');
  const entries = new Map();
  for (const sample of input.samples) {
    if (!sample || typeof sample.id!=='string' || !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,119}$/.test(sample.id)
        || entries.has(sample.id) || typeof sample.fixture!=='string' || !sample.fixture
        || (sample.native===undefined?(!Number.isSafeInteger(sample.sizeMP)||sample.sizeMP<1):
          (sample.fixture!=='photograph'||!Array.isArray(sample.native)||sample.native.length!==2||
           !sample.native.every(v=>Number.isSafeInteger(v)&&v>0&&v<=65535)||
           sample.native[0]*sample.native[1]>150000000||sample.native[0]*sample.native[1]/1e6!==sample.sizeMP))
        || !Array.isArray(sample.files) || !sample.files.length || sample.files.length>16)
      throw Error('Invalid or duplicate input sample');
    const check = (v,photo) => {
      const format = legal(v?.path) ? extname(v.path).toLowerCase() : '';
      if (!/^[a-f0-9]{64}$/.test(v?.sha256) || (photo ?
          !imageExtension(format.slice(1)) :
          !['.json','.bin','.model','.h5','.hdf5','.npz'].includes(format)))
        throw Error('Invalid input format, path or digest');
    };
    for (const file of sample.files) check(file,true);
    for (const key of ['reference','median','database']) if (sample[key]) check(sample[key],key==='reference');
    if (sample.regions!==undefined && (!Array.isArray(sample.regions) || sample.regions.length!==2 ||
        sample.regions.some(r=>!r || ![r.x0,r.y0,r.x1,r.y1].every(v=>Number.isSafeInteger(v)&&v>=0)
          || r.x0>=r.x1 || r.y0>=r.y1))) throw Error('Invalid comparison rectangles');
    entries.set(sample.id,sample);
  }
  const references = new Map();
  for (const r of input.references ?? []) {
    if (!legal(r.path) || extname(r.path).toLowerCase() !== '.png' ||
        !/^[0-9a-f]{64}$/.test(r.contract?.referenceSha256) || typeof r.case !== 'string' ||
        (r.sample != null && !entries.has(r.sample)) || !Number.isInteger(r.inputIndex) ||
        r.inputIndex<0 || r.inputIndex>=16 || !Number.isInteger(r.exportIndex) ||
        r.exportIndex<0 || r.exportIndex>=64) throw Error('Invalid PNG reference');
    const key = JSON.stringify([r.case,r.sample??null,r.inputIndex,r.exportIndex]);
    if (references.has(key)) throw Error('Repeated reference');
    references.set(key,r);
  }
  return {digest:createHash('sha256').update(raw).digest('hex'), entries, references, root};
}

export async function serve(paths, inputs, {nestedWorkerCookie=false,stage=null,attach=null}={}) {
  const roots = await Promise.all(paths.map(async p => {
    const root = await realpath(p);
    if (!(await stat(root)).isDirectory()) throw Error('Invalid asset directory');
    return root;
  }));
  const corpus = await inputManifest(inputs);
  const supplement=localFragments();
  const samples = new Map();
  let generation=0,closed=false,releaseFailed=false;
  const pending=new Set();
  function clear(){
    generation++;
    for(const file of samples.values()){
      file.bytes?.fill(0);
      if(file.handle){
        const retired=file.handle.close().catch(()=>{releaseFailed=true;}).finally(()=>pending.delete(retired));
        pending.add(retired);
      }
    }
    samples.clear();
  }
  const token = randomBytes(24).toString('hex');
  const header = 'x-qualification';
  // Firefox can omit Playwright's extra header on nested worker entry scripts.
  // This independent capability is never accepted for inputs or the lab.
  const workerCookie=nestedWorkerCookie ?
    'sherloq_worker_'+randomBytes(12).toString('hex')+'='+randomBytes(24).toString('hex') : null;
  let origin;
  async function select(row,encoded) {
    clear();
    if(closed)throw Error('Closed input session');
    if(!stage&&encoded!==undefined)throw Error('Unexpected input');
    const active=generation;
    const expose = async part => {
      const bytes=stage?await stage(row,part,encoded):null;
      if(stage&&!Buffer.isBuffer(bytes))throw Error('Invalid staged input');
      const file = stage?{bytes,size:bytes.length,type:mime[extname(part.path).toLowerCase()]}:
        await find([corpus.root],part.path);
      if(generation!==active){bytes?.fill(0);throw Error('Expired input session');}
      if (!file?.size) throw Error('Missing input or link outside manifest directory');
      // Only a checked, opaque sample URL can serve an extra image codec.
      // Keep the product asset MIME allowlist unchanged.
      const suffix=extname(part.path).toLowerCase().slice(1);
      if(!file.type&&imageExtension(suffix))file.type='image/x-'+suffix;
      const path = '/samples/'+randomBytes(18).toString('hex');
      samples.set(path,file);
      return {path,ext:extname(part.path).toLowerCase(),sha256:part.sha256};
    };
    const input = {};
    if (row.expectedReferences?.length) {
      input.expected = [];
      for (const {inputIndex,exportIndex,contract} of row.expectedReferences) {
        const key = JSON.stringify([row.id,row.sample??null,inputIndex,exportIndex]);
        const part = corpus.references.get(key);
        if (!part || part.contract.referenceSha256 !== contract.referenceSha256)
          throw Error('Reference not bound to this task');
        input.expected.push({inputIndex,exportIndex,contract,
          source:await expose({path:part.path,sha256:contract.referenceSha256})});
      }
    }
    if (row.sample === undefined) return input.expected ? input : null;
    const s = corpus.entries.get(row.sample);
    if (!s || s.fixture!==row.fixture || s.sizeMP!==row.sizeMP || row.series!==undefined ||
        JSON.stringify(s.native)!==JSON.stringify(row.native))
      throw Error('Input sample does not match the case');
    input.files=await Promise.all(s.files.map(expose));
    if(stage&&Object.keys(row.auxiliaryHashes??{}).length){
      try{
        if(!attach)throw Error('Missing local attachment');
        const item=await attach(row);
        if(generation!==active){await item.handle.close();throw Error('Expired attachment');}
        const path='/samples/'+randomBytes(18).toString('hex');
        samples.set(path,{handle:item.handle,size:item.size,type:'application/octet-stream'});
        input[item.key]={path,ext:item.ext,sha256:item.sha256};
      }catch(e){
        if(active===generation)clear();
        throw e;
      }
    }
    for (const key of ['reference','median','database']) if (s[key]) input[key]=await expose(s[key]);
    if (s.regions) input.regions=s.regions.map(({x0,y0,x1,y1})=>({x0,y0,x1,y1}));
    return input;
  }
  async function handle(request,response) {
    const reject = code => {response.writeHead(code,guard); response.end();};
    if ('http://'+request.headers.host!==origin) return reject(403);
    const workerAccess=workerCookie && request.headers[header]===undefined && request.method==='GET' &&
      request.url.startsWith(prefix) && /\.m?js$/.test(request.url.split('?',1)[0]) &&
      request.headers['sec-fetch-dest']==='worker' && request.headers['sec-fetch-site']==='same-origin' &&
      request.headers['sec-fetch-mode']==='same-origin' &&
      request.headers.cookie?.split(/;\s*/).includes(workerCookie);
    if (request.headers[header] !== token && !workerAccess) return reject(403);
    if (!['GET','HEAD'].includes(request.method)) return reject(405);
    let path;
    try { path=decodeURIComponent(request.url.split('?',1)[0]); } catch { return reject(400); }
    if (path === '/lab/') {
      response.writeHead(200,{...guard,'Content-Type':'text/html',
        ...(workerCookie&&request.method==='GET'&&{
          'Set-Cookie':workerCookie+'; HttpOnly; SameSite=Strict; Path='+prefix
        })});
      response.end('<!doctype html><meta charset="utf-8"><title>SHERLOQ qualification</title><link rel="icon" href="data:,">');
      return;
    }
    let file;
    if (path.startsWith('/lab/') && lab.has(path.slice(5))) file=await find([resolve(here,'..')],path.slice(5));
    if (path.startsWith(prefix)) {
      const name = path.slice(prefix.length);
      file=await productFile(roots,name);
      if(!file&&legal(name,true)){
        const item=await supplement(name);
        if(item)return respond(request,response,item,guard);
      }
    }
    if (path.startsWith('/samples/')) file=samples.get(path);
    if (!file?.type) return reject(404);
    const headers = {...guard,'Content-Type':file.type,'Content-Length':file.size,'Accept-Ranges':'bytes'};
    const range = request.headers.range;
    let span;
    if (range) {
      const m = /^bytes=(\d*)-(\d*)$/.exec(range);
      if (!m || (!m[1]&&!m[2])) return reject(416);
      const start = m[1] ? Number(m[1]) : Math.max(0,file.size-Number(m[2]));
      const end = m[1] && m[2] ? Math.min(file.size-1,Number(m[2])) : file.size-1;
      if (start>end) return reject(416);
      headers['Content-Length']=end-start+1;
      headers['Content-Range']='bytes '+start+'-'+end+'/'+file.size;
      span={start,end};
    }
    response.writeHead(span?206:200,headers);
    if (request.method==='HEAD' || file.size===0) return response.end();
    if(file.bytes)return response.end(span?file.bytes.subarray(span.start,span.end+1):file.bytes);
    if(file.handle)return pipeline(file.handle.createReadStream({start:0,end:file.size-1,...span,autoClose:false}),response);
    await pipeline(createReadStream(file.file,span),response);
  }
  const server=createServer((req,res)=>handle(req,res).catch(()=>{
    if (res.headersSent) res.destroy(); else {res.writeHead(500,guard); res.end();}
  }));
  await new Promise((ok,fail)=>server.once('error',fail).listen(0,'127.0.0.1',ok));
  origin='http://127.0.0.1:'+server.address().port;
  return {origin,headers:{[header]:token},inputs:corpus.digest,select,clear,
    close:async()=>{
      closed=true;clear();
      await new Promise(ok=>{server.close(ok);server.closeAllConnections();});
      await Promise.all([...pending]);
      if(releaseFailed)throw Error('Failed to release attachment');
    }};
}
