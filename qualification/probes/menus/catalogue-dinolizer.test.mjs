import test from 'node:test';
import assert from 'node:assert/strict';
import {panelCatalogue} from './catalogue-dinolizer.mjs';
test('only the published catalogue is admitted',()=>{
  delete process.env.SQ_DINOLIZER_EDITION;
  process.env.SQ_DINOLIZER='1';
  const base=panelCatalogue();
  assert.equal(base.tools.length,65);
  process.env.SQ_DINOLIZER_EDITION=base.identity.dependency;
  assert.deepEqual(panelCatalogue(),base);
  process.env.SQ_DINOLIZER_EDITION='0'.repeat(64);
  assert.throws(panelCatalogue);
});
