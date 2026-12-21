// Temporary synthetic byte strings, never an actual source image.
import {test} from 'node:test';
import {request} from 'node:http';
import assert from 'node:assert/strict';
import {mkdtemp, mkdir, writeFile, rm, symlink} from 'node:fs/promises';
import {dirname, join, delimiter} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseRoots,serve,prefix,inspectAsset} from './server.mjs';
import {hashFile,makeInputs} from './inputs.mjs';
import {insertExif} from './fixtures.mjs';

async function temp(t){
  // Temporary sources must never enter the runner signature of a concurrent plan.
  const root=await mkdtemp(join(dirname(fileURLToPath(import.meta.url)),'..','tests','.server-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  return root;
}

test('Loopback gates, priority, ranges and limited lab files',async t=>{
  const root=await temp(t);
  const a=join(root,'a'),b=join(root,'b');
  assert.throws(()=>parseRoots('relative'));
  await mkdir(join(a,'unified-engine','.build'),{recursive:true});
  await mkdir(b);
  await writeFile(join(b,'resource.js'),'low');
  await writeFile(join(a,'resource.js'),'higher');
  await writeFile(join(b,'other.js'),'other');
  await writeFile(join(a,'unified-engine','.build','kernel.wasm'),'wasm');
  await writeFile(join(a,'.hidden.js'),'private');
  await writeFile(join(a,'private-secret.js'),'private');
  const server=await serve(parseRoots([a,b].join(delimiter)));
  t.after(()=>server.close());
  assert.equal(new URL(server.origin).hostname,'127.0.0.1');
  const get=(path,headers={},method='GET')=>fetch(server.origin+path,{headers:{...server.headers,...headers},method});
  assert.equal((await fetch(server.origin+'/lab/')).status,403);
  assert.equal((await get('/lab/',{},'POST')).status,405);
  assert.equal((await get('/lab/browser/engine.mjs',{},'HEAD')).status,200);
  assert.equal((await get('/lab/browser/worker.mjs')).status,404);
  assert.equal(await (await get(prefix+'resource.js')).text(),'higher');
  assert.equal(await (await get(prefix+'other.js')).text(),'other');
  const kernel=await get(prefix+'unified-engine/.build/kernel.wasm',{},'HEAD');
  assert.equal(kernel.headers.get('Content-Type'),'application/wasm');
  assert.equal(kernel.headers.get('Cross-Origin-Embedder-Policy'),'require-corp');
  assert.equal(await kernel.text(),'');
  for (const name of ['%2ehidden.js','private-secret.js','%2e%2e%2foutside.js'])
    assert.equal((await get(prefix+name)).status,404,name);
  const span=await get(prefix+'resource.js',{range:'bytes=1-3'});
  assert.equal(span.status,206);
  assert.equal(span.headers.get('content-range'),'bytes 1-3/6');
  assert.equal(await span.text(),'igh');
  assert.equal(await (await get(prefix+'resource.js',{range:'bytes=-2'})).text(),'er');
  for(const range of ['bytes=6-','bytes=2-1','bytes=1-2,3-4','bytes=-0'])
    assert.equal((await get(prefix+'resource.js',{range})).status,416);
});

test('all local module imports reachable by the page are available on the gated server',async t=>{
  const server=await serve([await temp(t)]);
  t.after(()=>server.close());
  const queue=new Set(['engine','proxy','studio','views'].map(name=>'/lab/browser/'+name+'.mjs'));
  const sourceOf=new Map();
  // Follow literal local ESM imports, including lazy ones. Dynamic product
  // paths and model downloads are exercised separately in resource trials.
  const specifier=/\b(?:from\s*|import\s*(?:\(\s*)?)['"]((?:\.\.?\/|\/lab\/)[^'"\r\n]+\.mjs)['"]/g;
  for(const path of queue){
    const url=new URL(path,server.origin);
    const result=await fetch(url,{headers:server.headers});
    assert.equal(result.status,200,path+' from '+(sourceOf.get(path)??'entry'));
    for(const [,value] of (await result.text()).matchAll(specifier)){
      const child=new URL(value,url);
      assert.equal(child.origin,server.origin);
      assert.match(child.pathname,/^\/lab\//);
      queue.add(child.pathname);
      sourceOf.set(child.pathname,path);
    }
  }
  for(const name of ['plane-regions','region-binding','field-trace','npz-traces'])
    assert.ok(queue.has('/lab/science/'+name+'.mjs'),name);
  assert.equal((await fetch(server.origin+'/lab/science/plane-regions.mjs')).status,403);
  assert.equal((await fetch(server.origin+'/lab/science/plane-regions.test.mjs',{headers:server.headers})).status,404);
});

test('only the two statistical readers may request their specific Python text files',async t=>{
  const root=await temp(t);
  const safe=[...['unified-engine','composite-engine'].flatMap(engine=>
    ['','stream-','banked-'].map(mode=>engine+'/native/composite-'+mode+'runtime.py')),
    'extension-engine/comprint-statistics/kernel.py',
    'extension-engine/comprint-statistics/em_chunked.py'];
  const other=['unified-engine/scripts/generate-media-fixtures.py','unified-engine/native/other.py',
    'extension-engine/comprint-statistics/Kernel.py','kernel.py','composite-runtime.py','offline-server.py',
    'composite-engine/native/extra.py'];
  for(const name of [...safe,...other.filter(n=>!n.endsWith('/Kernel.py'))]){
    await mkdir(dirname(join(root,name)),{recursive:true});
    await writeFile(join(root,name),'# sample: '+name);
  }
  const server=await serve([root]);
  t.after(()=>server.close());
  for(const name of safe){
    const url=server.origin+prefix+name+'?v=1';
    assert.equal((await fetch(url)).status,403);
    const res=await fetch(url,{headers:server.headers});
    assert.equal(res.status,200);
    assert.equal(res.headers.get('Content-Type'),'text/x-python');
    assert.equal(await res.text(),'# sample: '+name);
    assert.equal((await fetch(server.origin+'/lab/'+name,{headers:server.headers})).status,404);
  }
  for(const name of other)assert.equal((await fetch(server.origin+prefix+name,{headers:server.headers})).status,404);
  await rm(join(root,safe[0]));
  try{await symlink(join(root,other[0]),join(root,safe[0]));}
  catch(e){if(!['EPERM','EACCES','ENOSYS'].includes(e.code))throw e;return;}
  await symlink(join(root,other[0]),join(root,'alias.js'));
  for(const key of [safe[0],'alias.js'])
    assert.equal((await fetch(server.origin+prefix+key,{headers:server.headers})).status,404);
});

test('the offline projection and the HTTP route agree on OCR data, sources and missing files',async t=>{
  const root=await temp(t),server=await serve([root]);
  t.after(()=>server.close());
  for(const [name,allowed] of [['ocr-assets/ppocrv6-medium/det/inference.yml',true],
    ['ocr-assets/ppocrv6-medium/rec/inference.yml',true],['ocr-assets/pp-lcnet-line-orientation/inference.yml',true],
    ['ocr-assets/other/inference.yml',false],['index.d.ts',false],['LICENSE',false],['private/data.json',false],
    ['unavailable.js',false]]){
    await mkdir(dirname(join(root,name)),{recursive:true});
    if(name!=='unavailable.js')await writeFile(join(root,name),'opaque');
    const observed=await inspectAsset([root],name);
    const response=await fetch(server.origin+prefix+name,{method:'HEAD',headers:server.headers});
    assert.equal(!!observed.type,allowed);
    assert.equal(response.status,allowed?200:404);
    assert.equal(response.headers.get('content-type'),observed.type);
    if(allowed)assert.equal(Number(response.headers.get('content-length')),observed.bytes);
  }
});

test('A symbolic link cannot serve a file outside the product',async t=>{
  const directory=await temp(t), root=join(directory,'assets');
  await mkdir(root);
  await writeFile(join(directory,'outside.js'),'outside');
  try {await symlink(join(directory,'outside.js'),join(root,'escape.js'));}
  catch(e) {
    if(['EPERM','EACCES','ENOSYS'].includes(e.code))return t.skip('Symbolic links unavailable');
    throw e;
  }
  const server=await serve([root]);
  t.after(()=>server.close());
  assert.equal((await fetch(server.origin+prefix+'escape.js',{headers:server.headers})).status,404);
});

test('Private inputs are scoped to one job, verified before use and never implicitly substituted',async t=>{
  const root=await temp(t),file=join(root,'inputs.json');
  const bytes='fixture bytes';
  const sha256=await hashFile(new Blob([bytes]));
  const asset={path:'secret-name.jpg',sha256};
  const item={id:'a',fixture:'photo',sizeMP:1,files:[asset]};
  const manifest=samples=>JSON.stringify({schema:'sherloq.inputs/1',samples});
  const row={...item,sample:'a'};
  await writeFile(join(root,asset.path),bytes);
  for(const samples of [[item,item],[{...item,files:[{...asset,path:'../bad.jpg'}]}],
      [{...item,regions:[{x0:1}]}],[{...item,files:[{...asset,sha256:'bad'}]}]]){
    await writeFile(file,manifest(samples));
    await assert.rejects(serve([],file));
  }
  const raw=manifest([item]);
  await writeFile(file,raw);
  const server=await serve([],file);
  t.after(()=>server.close());
  assert.equal(server.inputs,await hashFile(new Blob([raw])));
  await assert.rejects(server.select({...row,sizeMP:10}));
  await assert.rejects(server.select({...row,series:[1,2]}));
  await assert.rejects(makeInputs(row,null));
  const input=await server.select(row);
  assert(!JSON.stringify(input).includes('secret-name'));
  const url=server.origin+input.files[0].path;
  const response=await fetch(url,{headers:server.headers});
  assert.equal(await response.text(),bytes);
  // A local data URL supplies bytes directly to the independent digest check.
  const part={...input.files[0],path:'data:application/octet-stream,'+encodeURIComponent(bytes)};
  assert.deepEqual((await makeInputs(row,{files:[part]})).hashes,[sha256]);
  await assert.rejects(makeInputs(row,{files:[{...part,sha256:'a'.repeat(64)}]}),/digest/);
  await assert.rejects(makeInputs(row,{files:[part,part]}),/Duplicate/);
  server.clear();
  assert.equal((await fetch(url,{headers:server.headers})).status,404);
});

test('Only synthetic EXIF is replaced or removed, other JPEG segments remain byte-identical',async()=>{
  const soi=[255,216],xmp=[255,225,0,4,0,99],exif=[255,225,0,8,69,120,105,102,0,0];
  const scan=[255,218,0,2,0,255,217];
  const source=new Blob([Uint8Array.from([...soi,...xmp,...exif,...exif,...scan])]);
  for (const segment of [[],exif]) {
    const out=await insertExif(source,segment.length?Uint8Array.from(segment):null);
    assert.deepEqual([...new Uint8Array(await out.arrayBuffer())],[...soi,...segment,...xmp,...scan]);
  }
  await assert.rejects(insertExif(new Blob(['bad']),null),/JPEG/);
});

test('Firefox nested worker credential is per server, asset-only, first-party and read-only',async t=>{
  const root=await temp(t);
  await writeFile(join(root,'nested.js'),'/* test */');
  await writeFile(join(root,'data.json'),'{}');
  const launch=async enabled=>{
    const instance=await serve([root],null,{nestedWorkerCookie:enabled});
    t.after(()=>instance.close());
    return instance;
  };
  const server=await launch(true),other=await launch(true),plain=await launch(false);
  const issue=async s=> (await fetch(s.origin+'/lab/',{headers:s.headers})).headers.get('set-cookie');
  assert.equal(await issue(plain),null);
  const raw=await issue(server),cookie=raw.split(';',1)[0];
  assert(/^sherloq_worker_[a-f0-9]{24}=[a-f0-9]{48}$/.test(cookie));
  assert(raw.endsWith('; HttpOnly; SameSite=Strict; Path='+prefix));
  assert(cookie.split('=')[0] !== (await issue(other)).split('=')[0]);
  const worker={'sec-fetch-dest':'worker','sec-fetch-mode':'same-origin','sec-fetch-site':'same-origin'};
  const get=(path,headers,origin=server.origin,method='GET')=>new Promise((resolve,reject)=>{
    request(origin+path,{method,headers},res=>{
      res.resume();
      resolve(res.statusCode);
    }).on('error',reject).end();
  });
  const file=prefix+'nested.js?v=test';
  assert.equal(await get(file,{...worker,cookie}),200);
  assert.equal(await get(file,worker),403);
  assert.equal(await get(file,{cookie}),403);
  assert.equal(await get(file,{...worker,cookie},other.origin),403);
  assert.equal(await get(file,{...worker,cookie},server.origin,'POST'),403);
  for (const change of [{cookie:cookie+'0'},{'sec-fetch-site':'same-site'},{'sec-fetch-mode':'cors'},
      {'sec-fetch-dest':'script'},{'x-qualification':'invalid'},{host:'example.invalid'}])
    assert.equal(await get(file,{...worker,cookie,...change}),403);
  for(const path of ['/lab/','/lab/browser/engine.mjs','/samples/opaque.js',prefix+'data.json'])
    assert.equal(await get(path,{...worker,cookie}),403);
});
