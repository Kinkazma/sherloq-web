import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validateFeatureCatalog,selectActiveFiles,requiredFeatureChunks,featureDeletionPlan}
  from '../sherloq-browser/assets/feature-catalog.js';

const read=path=>JSON.parse(readFileSync(new URL(path,import.meta.url),'utf8'));
const manifest=read('../../../web-assets/manifest-template.json');
const catalog=read('../sherloq-browser/assets/feature-catalog.json');
const mini='m2.trufor-mini2p',v3='m2.trufor-v3';
const mobile='trufor-mini2p/etapes/mobile.mjs';
const selected=(...disabledFeatures)=>selectActiveFiles(catalog,{disabledFeatures});

test('Mini 2P alone keeps the shared mobile graph runner without V3 weights',()=>{
  validateFeatureCatalog(catalog,manifest);
  const paths=selected(v3);
  assert.ok(paths.has(mobile));
  assert.ok([...paths].some(p=>p.startsWith('trufor-mini2p/graph/')));
  assert.ok(![...paths].some(p=>/^trufor-v3\/(graph|noiseprint)\//.test(p)));
  const plan=featureDeletionPlan(catalog,manifest,{},[v3]);
  const keep=requiredFeatureChunks(catalog,manifest,{disabledFeatures:[v3]});
  for(const name of ['geometry.mjs','channel333.mjs','shader-bounds-v2.mjs',
      'layernorm-bounds-fix.mjs','softmax-bounds-fix.mjs','flux/sessions.mjs','flux/run.mjs',
      'flux/plan.mjs','flux/strip.mjs','ort/ort-tablet.asyncify.mjs','ort/ort-wasm-simd-threaded.asyncify.wasm']){
    const key='trufor-v3/'+name;
    assert.ok(paths.has(key),key);
    assert.ok(!plan.paths.includes(key),key);
    for(const chunk of manifest.files[key].chunks){
      assert.ok(keep.has(chunk)&&!plan.chunks.includes(chunk),key);
    }
  }
});

test('V3 works independently and disabling both releases both sets of files',()=>{
  const alone=selected(mini),neither=selected(v3,mini);
  assert.ok(!alone.has(mobile));
  assert.ok([...alone].some(p=>p.startsWith('trufor-v3/graph/')));
  assert.ok(![...alone].some(p=>p.startsWith('trufor-mini2p/')));
  assert.ok(![...neither].some(p=>/^trufor-(v3|mini2p)\//.test(p)));
});
