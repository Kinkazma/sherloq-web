import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile,access,mkdtemp,rmdir,unlink,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {serve} from '../browser/server.mjs';
import {batch,auxiliary} from './panels.mjs';
import {panelEntries,panelManifest} from './registry.mjs';
import {admitted} from './sources.mjs';

const root=fileURLToPath(new URL('../photos/panels/',import.meta.url));
const manifest=root+'inputs.json';
const raw=await readFile(manifest),pack=JSON.parse(raw);
const sha=data=>createHash('sha256').update(data).digest('hex');
const row=s=>({fixture:s.fixture,sizeMP:s.sizeMP,native:s.native,sample:s.id,kind:'analysis',
  fixtureSource:'provided',inputHashes:s.files.map(f=>f.sha256)});
const [first,second]=pack.samples;
test('all registered raw files bind to exactly one version and no annotation reaches the page',async()=>{
  assert.equal(sha(raw),panelManifest);
  const items=JSON.parse(await readFile(root+'regions.json')).annotations;
  const registry=new Map(panelEntries);
  assert.equal(registry.size,36);
  assert.equal(items.length,registry.size);
  for(const s of pack.samples){
    const a=items.find(a=>a.id===s.id),part=s.files[0];
    const expected=[part.sha256,'.'+a.format,...s.native,a.bytes,a.sourceKind];
    assert.deepEqual(registry.get(s.id),expected);
    assert.deepEqual(Object.keys(s).sort(),['files','fixture','id','native','sizeMP']);
    const sample={files:[{path:'/samples/'+'c'.repeat(36),ext:expected[1],sha256:expected[0]}]};
    assert(admitted({row:row(s),sample}));
    assert(!admitted({row:row(s),sample:{...sample,action:'control'}}));
    assert(!admitted({row:{...row(s),sample:second.id===s.id?first.id:second.id},sample}));
    assert(a.bytes<=700000);
  }
  assert.throws(()=>batch('relative'));
  await assert.rejects(batch(null)(row(first),first.files[0],'123'));
  await assert.rejects(batch(root)({...row(first),inputHashes:['bad']},first.files[0]));
});

test('one opaque URL per task, range handling, expiry, failure and shutdown zero working copies',async()=>{
  const copies=[];
  const stage=async r=>{
    if(r.sample===second.id)throw Error('interrupted');
    const bytes=Buffer.from('numeric-test');
    copies.push(bytes);
    return bytes;
  };
  const host=await serve([root],manifest,{stage});
  const get=(p,headers={})=>fetch(host.origin+p,{headers:{...host.headers,...headers}});
  try{
    const firstUrl=(await host.select(row(first))).files[0].path;
    const r=await get(firstUrl,{range:'bytes=2-4'});
    assert.equal(r.status,206);
    assert.equal(await r.text(),'mer');
    assert.equal(r.headers.get('cache-control'),'no-store');
    assert.equal((await get('/samples/'+first.id)).status,404);
    await assert.rejects(host.select(row(second)));
    assert(copies[0].every(v=>v===0));
    assert.equal((await get(firstUrl)).status,404);
    const next=(await host.select(row(first))).files[0].path;
    assert.notEqual(next,firstUrl);
    host.clear();
    assert(copies[1].every(v=>v===0));
    assert.equal((await get(next)).status,404);
    await host.select(row(first));
  }finally{await host.close();}
  assert(copies[2].every(v=>v===0));
  await assert.rejects(host.select(row(first)));
});

test('interruption during a read revokes the outstanding handoff',async()=>{
  let complete;
  const wait=new Promise(resolve=>{complete=resolve;});
  const host=await serve([root],manifest,{stage:async()=>wait});
  const incoming=host.select(row(first));
  host.clear();
  const bytes=Buffer.from('partial');
  complete(bytes);
  await assert.rejects(incoming);
  assert(bytes.every(v=>v===0));
  await host.close();
});

test('optional source and pipe admit the same encoded image while preserving the original',async t=>{
  const part=first.files[0],file=root+part.path;
  try{await access(file);}catch{return t.skip('Optional image pack absent');}
  const a=await batch(root+'artifacts')(row(first),part);
  const b=await batch(null)(row(first),part,a.toString('base64'));
  assert.equal(sha(a),part.sha256);
  assert.deepEqual(b,a);
  a.fill(0);
  await assert.rejects(batch(null)(row(first),part,a.toString('base64')));
  assert.equal(sha(await readFile(file)),part.sha256);
});

test('a pinned technical attachment is read only by its tool and closed on handoff',async()=>{
  const tmp=await mkdtemp(root+'fixture-'),source=tmp+'/test.h5';
  const bytes=Buffer.from('not a database, transport-only test');
  await writeFile(source,bytes,{flag:'wx'});
  const attached=auxiliary(source);
  let handle;
  const host=await serve([root],manifest,{stage:async()=>Buffer.from('input'),
    attach:async r=>{const item=await attached(r);handle=item.handle;return item;}});
  try{
    const r={...row(first),operation:'noise.prnu',config:'noise.prnu',auxiliaryHashes:{database:sha(bytes)}};
    await assert.rejects(attached({...r,auxiliaryHashes:{database:'0'.repeat(64)}}));
    await assert.rejects(attached({...r,operation:'various.median'}));
    await assert.rejects(attached({...r,auxiliaryHashes:{database:sha(bytes),median:sha(bytes)}}));
    const sample=await host.select(r);
    assert(admitted({row:r,sample}));
    assert(!admitted({row:r,sample:{...sample,database:{...sample.database,ext:'.json'}}}));
    assert(!admitted({row:r,sample:{files:sample.files}}));
    assert(!JSON.stringify(sample).includes('test.h5'));
    const res=await fetch(host.origin+sample.database.path,{headers:host.headers});
    assert.equal(res.status,200);
    assert.deepEqual(Buffer.from(await res.arrayBuffer()),bytes);
    host.clear();
    assert.equal((await fetch(host.origin+sample.database.path,{headers:host.headers})).status,404);
    assert.deepEqual(await readFile(source),bytes);
  }finally{
    await host.close();
    await unlink(source);
    await rmdir(tmp);
  }
  assert.equal(handle.fd,-1);
});
