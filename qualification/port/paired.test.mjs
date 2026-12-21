import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile,access} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {serve} from '../browser/server.mjs';
import {pairedEntries,pairedManifest} from './paired.mjs';
import {gateway} from './gateway.mjs';
import {batch} from './panels.mjs';
import {admitted} from './sources.mjs';

const root=fileURLToPath(new URL('../photos/panels/',import.meta.url));
const file=root+'paired-inputs.json',raw=await readFile(file);
const manifest=JSON.parse(raw);
const row=({id,fixture,sizeMP,native,files})=>({sample:id,fixture,sizeMP,native,
  inputHashes:files.map(f=>f.sha256),fixtureSource:'provided',kind:'analysis'});
const hash=data=>createHash('sha256').update(data).digest('hex');
test('the private registry admits only pinned labels, one file, no local source',async()=>{
  assert.equal(hash(raw),pairedManifest);
  const items=JSON.parse(await readFile(root+'paired.json')).annotations;
  const entries=new Map(pairedEntries);
  assert.equal(entries.size,12);
  for(const sample of manifest.samples){
    const part=sample.files[0],ann=items.find(a=>a.id===sample.id);
    assert.deepEqual(entries.get(sample.id),[part.sha256,'.webp',...sample.native,ann.bytes]);
    const spec={files:[{path:'/samples/'+'a'.repeat(36),ext:'.webp',sha256:part.sha256}]};
    assert(admitted({row:row(sample),sample:spec}));
    assert(!admitted({row:{...row(sample),inputHashes:['a'.repeat(64)]},sample:spec}));
    assert(!admitted({row:row(sample),sample:{...spec,metadata:ann}}));
    await assert.rejects(batch(null)(row(sample),part,'irrelevant'));
    await assert.rejects(batch(null,{pairs:true})(row(sample),part,Buffer.alloc(ann.bytes).toString('base64')));
  }
  assert.throws(()=>batch(root,{pairs:true}));
});

test('loopback serves the paired registry only in its own session, never labels or source paths',async()=>{
  for(const inputs of [null,pairedManifest]){
    const front=await gateway({origin:'http://127.0.0.1:1',inputs},{});
    try{
      const ticket=await fetch(front.start,{redirect:'manual'});
      const headers={cookie:ticket.headers.get('set-cookie').split(';')[0]};
      const text=async name=>(await fetch(front.origin+'/lab/port/'+name+'.mjs',{headers})).text();
      const registry=await text('registry'),paired=await text('paired');
      assert.equal(registry.includes('pairedEntries as panelEntries'),inputs===pairedManifest);
      assert.equal(paired.includes(pairedManifest),inputs===pairedManifest);
      assert(!/reconstruction|artifacts|[\\/]Users[\\/]/.test(paired));
    }finally{await front.close();}
  }
});

test('a registered private input expires on failure and closure, leaving its source unchanged',async t=>{
  const sample=manifest.samples[0],source=root+'artifacts/mr/'+sample.id+'.webp';
  try{await access(source);}catch{return t.skip('No optional private image payload');}
  const original=await readFile(source);
  const stage=batch(null,{pairs:true}),active=[];
  const server=await serve([root],file,{stage:async(...args)=>{
    const data=await stage(...args);
    active.push(data);
    return data;
  }});
  try{
    assert.equal(server.inputs,pairedManifest);
    const spec=await server.select(row(sample),original.toString('base64'));
    assert(admitted({row:row(sample),sample:spec}));
    const path=server.origin+spec.files[0].path;
    const get=()=>fetch(path,{headers:server.headers});
    const response=await get();
    assert.equal(response.headers.get('cache-control'),'no-store');
    assert.equal(hash(Buffer.from(await response.arrayBuffer())),sample.files[0].sha256);
    await assert.rejects(server.select(row(sample),'bad'));
    assert(active[0].every(v=>v===0));
    assert.equal((await get()).status,404);
    await server.select(row(sample),original.toString('base64'));
  }finally{await server.close();}
  assert(active[1].every(v=>v===0));
  assert.equal(hash(await readFile(source)),sample.files[0].sha256);
});
