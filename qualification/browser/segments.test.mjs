// From qualification/ on the installed checkout, without opening a browser:
// python3 -B -c 'from capture import edition; from lab.runtime import worker_env; import subprocess; edition.installed(edition.dinolizer.panels.registry()["selected"]); subprocess.run(["node","--test","browser/segments.test.mjs"],env=worker_env(None),check=True)'
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {open,readFile,stat} from 'node:fs/promises';
import {resolve} from 'node:path';
import {blocks,localFragments,range} from './segments.mjs';
import {inspectAsset,parseRoots,prefix,serve} from './server.mjs';

test('Single ranges, clipping, suffixes and refusals',async()=>{
  assert.deepEqual(range(undefined,9),{start:0,end:8});
  assert.deepEqual(range('bytes=5-99',9),{start:5,end:8});
  assert.deepEqual(range('bytes=6-',9),{start:6,end:8});
  assert.deepEqual(range('bytes=-2',9),{start:7,end:8});
  assert.deepEqual(range('bytes=-17',9),{start:0,end:8});
  for(const s of ['bytes=-','bytes=-0','bytes=9-','bytes=4-3','bytes=0-1,4-5',
    'bytes=-9007199254740992','items=0-1'])assert.equal(range(s,9),null);
  const unavailable=localFragments('invalid');
  assert.equal(await unavailable('trufor-v3/model.json'),undefined);
  await assert.rejects(unavailable('trufor-v3/noiseprint/native.program.json'),/Invalid local/);
});

test('A requested byte requires verification of the full block before delivery',async()=>{
  // Reuse a short source file. Do not edit any block on disk.
  const file=new URL('./segments.mjs',import.meta.url);
  const bytes=await readFile(file),meta=await stat(file,{bigint:true});
  const part={file,size:bytes.length,mtime:String(meta.mtimeNs),verify:true,
    sha256:createHash('sha256').update(bytes).digest('hex')};
  const first=p=>blocks({parts:[p]},{start:1,end:1});
  await assert.rejects(first({...part,sha256:'0'.repeat(64)}).next(),/divergent/);
  const data=[];
  for await(const buf of first(part))data.push(buf);
  assert.deepEqual(Buffer.concat(data),bytes.subarray(1,2));
  assert.equal(part.verify,false);
  await assert.rejects(first({...part,mtime:'0'}).next(),/remplacée/);
});

async function slice(part,start,size){
  const fd=await open(part.file,'r');
  try{
    const buf=Buffer.alloc(size);
    assert.equal((await fd.read(buf,0,size,start)).bytesRead,size);
    return buf;
  }finally{await fd.close();}
}

test('Simultaneous ranges share one check, failed checks can be retried',async()=>{
  const file=new URL('./segments.mjs',import.meta.url);
  const bytes=await readFile(file),meta=await stat(file,{bigint:true});
  let verify=true,checked=0;
  const part={file,size:bytes.length,mtime:String(meta.mtimeNs),sha256:'0'.repeat(64),
    get verify(){return verify;},set verify(value){verify=value;checked++;}};
  async function sample(pos){
    const data=[];
    for await(const buf of blocks({parts:[part]},{start:pos,end:pos}))data.push(buf);
    return Buffer.concat(data)[0];
  }
  const failures=await Promise.allSettled([sample(0),sample(1)]);
  assert.ok(failures.every(r=>r.reason?.code==='BLOCK_DIGEST_MISMATCH'));
  assert.equal(checked,0);
  part.sha256=createHash('sha256').update(bytes).digest('hex');
  assert.deepEqual(await Promise.all([sample(0),sample(2),sample(3)]),[bytes[0],bytes[2],bytes[3]]);
  assert.equal(checked,1);
});

const mounted=process.env.SHERLOQ_MODEL_CHUNKS&&process.env.SHERLOQ_ASSETS;
test('Installed TruFor graphs via the qualification worker loopback server',
  {skip:mounted?false:'Requires the local edition and model chunk inventory'},async t=>{
  const roots=parseRoots(process.env.SHERLOQ_ASSETS);
  const server=await serve(roots);
  t.after(()=>server.close());
  const get=(name,method='GET',extra={})=>fetch(server.origin+prefix+name,
    {method,headers:{...server.headers,...extra}});
  const lookup=localFragments();
  const wasm=family=>family+'/ort/ort-wasm-simd-threaded.asyncify.wasm';
  const [a,b]=await Promise.all(['trufor-v3','trufor-mini2p'].map(f=>lookup(wasm(f))));
  assert.equal(a.parts.length,1);
  assert.equal(a.parts[0],b.parts[0]);
  for(const family of ['trufor-v3','trufor-mini2p']){
    const model=await (await get(family+'/model.json')).json();
    const digest=model.graph?.sha256??model.graphSha256;
    const name=family+'/graph/'+digest+'.onnx';
    const item=await lookup(name);
    assert.equal(item?.sha256,digest);
    if(model.graph)assert.equal(item.size,model.graph.bytes);
    // A passing range on a complete ordinary file would not exercise segments.
    for(const root of roots)await assert.rejects(stat(resolve(root,name)),{code:'ENOENT'});
    const route=await inspectAsset(roots,name);
    assert.equal(route.bytes,item.size);
    assert.equal(route.segmented,true);
    const head=await get(name,'HEAD');
    assert.equal(head.status,200);
    assert.equal(head.headers.get('accept-ranges'),'bytes');
    assert.equal(head.headers.get('content-type'),'application/octet-stream');
    assert.equal(Number(head.headers.get('content-length')),item.size);
    assert.equal(head.body,null);
    const [left,right]=item.parts;
    const start=left.size-9,end=left.size+10;
    const res=await get(name,'GET',{Range:'bytes='+start+'-'+end});
    assert.equal(res.status,206);
    assert.equal(res.headers.get('content-range'),`bytes ${start}-${end}/${item.size}`);
    assert.equal(res.headers.get('content-length'),'20');
    const expected=Buffer.concat([await slice(left,start,9),await slice(right,0,11)]);
    assert.ok(Buffer.from(await res.arrayBuffer()).equals(expected));
    const warm=await get(name,'GET',{Range:'bytes='+start+'-'+start});
    assert.equal(warm.status,206);
    assert.equal(warm.headers.get('content-length'),'1');
    assert.ok(Buffer.from(await warm.arrayBuffer()).equals(expected.subarray(0,1)));
    const refused=await get(name,'GET',{Range:'bytes='+item.size+'-'});
    assert.equal(refused.status,416);
    assert.equal(refused.headers.get('content-range'),'bytes */'+item.size);
    assert.equal(await refused.text(),'');
    assert.equal((await fetch(server.origin+prefix+name,{method:'HEAD'})).status,403);
    assert.equal((await get(name,'POST')).status,405);
    assert.equal((await get(name.replace(digest,'0'.repeat(64)),'HEAD')).status,404);
    t.diagnostic(`${family} ${item.size} bytes, ${item.parts.length} blocks, boundary ${left.size}`);
  }
});
