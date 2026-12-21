import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { inspect } from '../footprint/clients.mjs';

const names = ['v3','mini2p'].map(id =>
  'trufor-' + id + '/ort/ort-wasm-simd-threaded.asyncify.wasm');

async function small(corrupt=false) {
  const file = fileURLToPath(import.meta.url);
  const bytes = await readFile(file);
  const mtime = String((await stat(file,{bigint:true})).mtimeNs);
  const sha256 = corrupt ? '0'.repeat(64) : createHash('sha256').update(bytes).digest('hex');
  return {sha256, size:bytes.length, parts:[{file, size:bytes.length, mtime, sha256, verify:true}]};
}

test('Both logical ORT names share one content verification, no model', async () => {
  const a = await small(), b = await small();
  const answers = await inspect(names, name => name === names[0] ? a : b);
  assert.deepEqual(Object.values(answers),[a.sha256, b.sha256]);
  assert.equal(a.parts[0].verify,false);
  assert.equal(b.parts[0].verify,true);
});

test('A corrupt block or a different size never receives a successful proof', async () => {
  const bad = await small(true);
  assert.equal((await inspect([names[0]],()=>bad))[names[0]],null);
  await assert.rejects(inspect(names,()=>({...bad,size:1})),/identity/);
  await assert.rejects(inspect(names,()=>({...bad,parts:[]})),/single/);
  await assert.rejects(inspect(['other.wasm'],()=>bad),/Unexpected/);
});
