import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {disagreement,signatures,survey} from './colour.mjs';
import {validateRun} from '../science/oracles.mjs';

const hash=x=>createHash('sha256').update(x).digest('hex');
const pixels=Uint8Array.of(0,0,0,255,255,255,255,255);
const samples=await signatures(pixels,2,1);
const pins={...samples,width:2,height:1};
const tag=hash('file');

test('independent counting, per-channel cumulative resets and exact low bit',()=>{
  const counts=Array(256).fill(0);
  counts[0]=counts[255]=1;
  const cumulative=Array(256).fill(1);cumulative[255]=2;
  const timesFour=x=>[x,x,x,x].flat();
  assert.equal(samples.lowBit,hash(Uint8Array.of(0,0,0,255,255,255)));
  assert.equal(samples.histogram,hash(JSON.stringify([timesFour(counts),timesFour(cumulative),2])));
  assert.equal(samples.pixelSha256,hash(Buffer.concat([Buffer.from('2x1 rgba8\n'),pixels])));
  assert.deepEqual(disagreement(pixels,pixels),{changed:0,maxAbs:0,l1:0});
  assert.deepEqual(disagreement(pixels,Uint8Array.of(33,22,44,255,155,255,255,255)),
    {changed:2,maxAbs:100,l1:199});
});

test('one independent client is closed even when a window is incomplete',async()=>{
  let closed=0;
  const open=async()=>({source:{sha256:tag,surface:{width:2,height:1}},
    load:async()=>{},readWindow:async()=>({width:2,height:1,data:[0,1]}),
    dispose:async()=>{closed++;}});
  await assert.rejects(survey(new Blob(),{native:[2,1],nativeControl:pins,inputHashes:[tag]},tag,open),/Window/);
  assert.equal(closed,1);
});

function trial(differences={}) {
  const operation='noise.planes';
  const ctx={row:{operation,native:[2,1],params:{channel:0,bit:0,filter:0},nativeControl:pins,inputHashes:[tag]},
    run:{status:'done',operation,files:['single.json']},source:new Blob(['file']),inputSha256:tag,
    pixelSha256:samples.pixelSha256,photo:{client:samples},
    artifacts:{get:async()=>new Blob([JSON.stringify({status:'ok',operation,provenance:{originalSha256:tag},
      pixels:{width:2,height:1,format:'rgb8',data:[0,0,0,255,255,255]}})])},...differences};
  return validateRun(ctx);
}
test('byte-accurate product input supports testing a numerical property despite a separate import discrepancy',async()=>{
  assert.equal((await trial()).status,'PASSED');
  assert.equal((await trial({pixelSha256:hash('canvas')})).status,'PASSED');
  const data=await trial({photo:{client:{...samples,pixelSha256:hash('other')}}});
  assert.equal(data.reason,'native-decoder-divergence');
  assert.equal(data.status,'INCONCLUSIVE');
  const bad=await trial({row:{operation:'noise.planes',native:[2,1],params:{channel:0,bit:0,filter:0},
    nativeControl:{...pins,lowBit:hash('unexpected')},inputHashes:[tag]}});
  assert.equal(bad.status,'FAILED_NUMERICAL');
});
