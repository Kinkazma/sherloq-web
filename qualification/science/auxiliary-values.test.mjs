import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {auxiliaryValues} from './traces.mjs';

const originalSha256='a'.repeat(64),aux='b'.repeat(64);
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const db='noise.prnu',model='various.median';
const scores=[{camera:'private-alpha',score:.05,rank:1},{camera:'private-beta',score:-.04,rank:2}];
async function read(operation,data,change=()=>{}){
  const provenance={operation,originalSha256,references:[{originalSha256:aux}]};
  const run={operation,provenance},doc={operation,data,provenance:structuredClone(provenance),status:'ok'};
  change(doc,run);
  return auxiliaryValues({operation},run,new Blob([JSON.stringify(doc)]),originalSha256,aux,hash);
}

test('PRNU transmits correlations by database-scoped key and no camera labels',async()=>{
  const values=await read(db,{scores,highestCandidate:'private-alpha',threshold:0});
  assert.equal(JSON.stringify(values).includes('private'),false);
  assert.deepEqual(values.entries,scores.map(({camera,score})=>({cameraKey:hash([aux,camera]),score})));
  assert.deepEqual(await read(db,{scores},(doc,run)=>{
    for(const o of [doc,run]){
      delete o.provenance.references;
      o.provenance.referenceDatabaseSha256=aux;
    }
  }),values);
});

test('missing scores, duplicates, rank errors and large databases report the limitation',async()=>{
  for(const rows of [[],[scores[1]],[scores[0],{...scores[0],rank:2}],[{...scores[0],score:NaN}]])
    assert.equal((await read(db,{scores:rows})).omitted,'incomplete');
  assert.equal((await read(db,{scores:Array(65).fill(scores[0])})).omitted,'count-limit');
});

test('only bound primary inputs and auxiliary provenance can produce numbers',async()=>{
  for(const mutate of [(d,r)=>r.provenance.originalSha256=aux,
     d=>d.provenance.references[0].originalSha256=originalSha256,
     d=>d.operation=model,d=>d.status='failed'])
    assert.equal((await read(db,{scores},mutate)).omitted,'unbound');
  const file={size:2**21,text(){throw Error('must not read');}};
  assert.equal((await auxiliaryValues({operation:db},{},file)).omitted,'size-limit');
  assert.equal(await auxiliaryValues({operation:'noise.planes'},{},file),undefined);
});

test('median reports existing block means for the full context and separate bounded fragments',async()=>{
  const cell={mean:.6,validBlocks:9},native={...cell,probabilities:[1],private:'hidden'};
  const bounds=[0,0,500,500];
  assert.deepEqual((await read(model,native)).entries,[cell]);
  assert.deepEqual((await read(model,{fragments:[{bounds,native}]})).entries,[{...cell,bounds}]);
  for(const data of [{...cell,validBlocks:0},{...cell,validBlocks:-1},{...cell,mean:2},
     {fragments:[]},{fragments:[{native}]}])
    assert.equal((await read(model,data)).omitted,'incomplete');
});
