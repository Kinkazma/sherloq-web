import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,writeFile,rm,realpath,symlink,unlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {albumRegistry} from './album.mjs';
import {admitted} from './sources.mjs';
import {validJob} from './channel.mjs';
import {serve} from '../browser/server.mjs';

const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
async function example(t){
  const dir=await realpath(await mkdtemp(join(tmpdir(),'album-')));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const manifest=join(dir,'album.json');
  const bytes=Buffer.from('local test input'),sha256=hash(bytes),id='album-001';
  const file=join(dir,id+'.png');
  const part={path:id+'.png',sha256};
  const item={id,files:[part],native:[2,2],sizeMP:4e-6,fixture:'photograph'};
  const doc={schema:'sherloq.inputs/1',samples:[item]};
  const raw=JSON.stringify(doc);
  await writeFile(manifest,raw);
  await writeFile(file,bytes);
  const row={...item,id:'test',sample:id,kind:'analysis',runnable:true,fixtureSource:'provided',inputHashes:[sha256]};
  return {dir,manifest,file,digest:hash(raw),row,doc};
}

test('only the assigned registry admits the image, and its temporary URL expires',async t=>{
  const {dir,manifest,digest,row}=await example(t);
  const album=await albumRegistry(manifest,digest);
  const server=await serve([dir],manifest);
  try{
    const sample=await server.select(row);
    const job={row,sample,attempt:'a'.repeat(32),modes:['cpu'],timeout:1000};
    assert(!admitted(job));
    assert(!validJob(job));
    assert(validJob(job,album.registry));
    assert(!admitted({...job,row:{...row,native:[1,4]}},album.registry));
    assert(!admitted({...job,row:{...row,inputHashes:['1'.repeat(64)]}},album.registry));
    const get=()=>fetch(server.origin+sample.files[0].path,{headers:server.headers});
    const response=await get();
    assert.equal(response.headers.get('cache-control'),'no-store');
    assert.equal(hash(Buffer.from(await response.arrayBuffer())),row.inputHashes[0]);
    server.clear();
    assert.equal((await get()).status,404);
  }finally{await server.close();}
});

test('reject changed manifest, source aliases and user-defined names',async t=>{
  const {manifest,digest,file,doc}=await example(t);
  await assert.rejects(albumRegistry(manifest,'0'.repeat(64)));
  await unlink(file);
  await symlink(manifest,file);
  await assert.rejects(albumRegistry(manifest,digest));
  doc.samples[0].files[0].path='../private.png';
  const raw=JSON.stringify(doc);
  await writeFile(manifest,raw);
  await assert.rejects(albumRegistry(manifest,hash(raw)));
});
