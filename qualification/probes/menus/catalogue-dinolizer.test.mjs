import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {panelCatalogue} from './catalogue-dinolizer.mjs';
test('only the published catalogue is admitted',()=>{
  delete process.env.SQ_DINOLIZER_EDITION;
  delete process.env.SQ_DINOLIZER;
  assert.throws(panelCatalogue);
  process.env.SQ_DINOLIZER='1';
  const base=panelCatalogue();
  const raw=readFileSync(new URL('../../plans/catalog.json',import.meta.url));
  assert.equal(createHash('sha256').update(raw).digest('hex'),base.base);
  const catalogue=JSON.parse(raw);
  for(const field of ['identity','counts','tools','sources','gaps'])assert.deepEqual(base[field],catalogue[field]);
  assert.deepEqual(base.addedDeclarations,[]);
  assert.equal(base.tools.length,67);
  const pair=['m2.dinolizer','m2.dinolizer-mini'];
  assert.deepEqual(base.tools.filter(t=>pair.includes(t.id)).map(t=>[t.id,t.batch]),pair.map(id=>[id,[id]]));
  assert.deepEqual(catalogue.batch.filter(t=>pair.includes(t.id)).map(t=>[t.id,t.operation,t.effectiveOperation]),
    pair.map(id=>[id,id,id]));
  process.env.SQ_DINOLIZER_EDITION=base.identity.dependency;
  assert.deepEqual(panelCatalogue(),base);
  process.env.SQ_DINOLIZER_EDITION='0'.repeat(64);
  assert.throws(panelCatalogue);
});
