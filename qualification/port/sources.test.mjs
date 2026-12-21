import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {admitted,photoManifest,temporaryPath} from './sources.mjs';

test('admit all four registered sources solely on an opaque per-task path',async()=>{
  const data=await readFile(new URL('../photos/inputs.json',import.meta.url));
  assert.equal(createHash('sha256').update(data).digest('hex'),photoManifest);
  const items=JSON.parse(data).samples;
  assert.equal(items.length,4);
  for(const sample of items){
    const row={kind:'analysis',fixtureSource:'provided',fixture:'photograph',native:sample.native,
      sizeMP:sample.sizeMP,sample:sample.id,inputHashes:[sample.files[0].sha256],auxiliaryHashes:{}};
    const part={path:'/samples/'+'a'.repeat(36),sha256:row.inputHashes[0],ext:'.'+sample.files[0].path.split('.').at(-1)};
    const job={row,sample:{files:[part]}};
    assert.equal(admitted(job),true,sample.id);
    for(const delta of [{fixtureSource:'synthetic'},{native:[1,1]},{kind:'views'},{sample:'absent'},
      {expectedReferences:[{}]},{auxiliaryHashes:{reference:'x'}},{sizeMP:9},{inputHashes:[]}])
      assert.equal(admitted({...job,row:{...row,...delta}}),false);
    for(const delta of [{path:'/samples/file.jpg'},{path:'https://invalid.invalid/'},{ext:'.svg'},
      {name:'other'},{sha256:'f'.repeat(64)}])
      assert.equal(admitted({row,sample:{files:[{...part,...delta}]}}),false);
    assert.equal(admitted({...job,sample:{...job.sample,reference:part}}),false);
  }
});

test('reject near matches of sample paths',()=>{
  const p='/samples/'+'9'.repeat(36);
  assert.equal(temporaryPath(p),true);
  for(const path of [p+'?',p+'#',p+'0',p.slice(0,-1),null,{},'//invalid.invalid'+p])assert.equal(temporaryPath(path),false);
});
