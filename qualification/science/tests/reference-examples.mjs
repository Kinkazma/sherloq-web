// Two synthetic, non-deployable examples. No browser, fixture file, live
// SHERLOQ run, user data or external model is involved in this check.
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {hash,png} from './vectors.mjs';
import {compareReferencePng,inspectPng} from '../scientific.mjs';

const fileHash=async file=>hash(new Uint8Array(await file.arrayBuffer()));

export async function witness({changed=false}={}){
  const width=4,height=33;
  const sourceRow=[17,191,202, 44,80,219, 123,255,1, 237,42,19];
  // Fixed known answers, independent of the candidate's projection.
  const expectedRow=[17,17,17, 44,44,44, 123,123,123, 237,237,237];
  const input=Array.from({length:height},()=>sourceRow).flat();
  const expected=Array.from({length:height},()=>expectedRow).flat();
  const source=png(width,height,input);
  const reference=png(width,height,expected);
  const inputSha256=await fileHash(source),referenceSha256=await fileHash(reference);
  const domain=hash(JSON.stringify([width,height,null,null,null,null,null]))+':0-1-result';
  const proof=JSON.stringify({method:'known-red-channel',sourceRow,expectedRow,
    inputSha256,referenceSha256,width,height,domain});
  const contract={
    type:'png-exact',version:'sherloq.png-exact/1',
    referenceRole:'native',referenceId:'synthetic-red-v1',referenceSha256,
    operation:'colors.space',variant:'colors.space',params:{space:'rgb',channel:0},
    domain,model:null,inputSha256,auxiliarySha256:null,width,height,colorType:2,bitDepth:8,
    provenance:{producer:'node-known-answers',revision:'1',backend:'cpu',independent:true,
      evidenceSha256:hash(proof)}
  };
  // Encode the candidate with a different PNG filter. The compressed
  // files differ even when their decoded red-channel samples agree.
  const pixels=input.map((_,i)=>input[i-i%3]);
  if(changed)pixels[3*(width*32+2)+1]++;
  const file=png(width,height,pixels,3,true);
  const candidate={
    id:'run-A',file,png:await inspectPng(file),role:'current',mode:'cpu',actual:'cpu',
    operation:'colors.space',variant:'colors.space',params:{channel:0,space:'rgb'},
    domain,model:null,inputSha256,auxiliarySha256:null
  };
  return {supplied:{file:reference,contract},candidate,proof};
}

export async function examples(){
  const reports=[];
  for(const changed of [false,true]){
    const {supplied,candidate}=await witness({changed});
    const result=await compareReferencePng(supplied,candidate);
    assert.equal(result.scientific,changed?'FAILED_NUMERICAL':'PASSED');
    assert.equal(result.status,changed?'different':'exact-pixels');
    assert.notEqual(result.referenceSha256,result.candidateSha256);
    assert.equal(result.referenceSampleSha256===result.candidateSampleSha256,!changed);
    assert.equal(result.changedPixels,Number(changed));
    assert.deepEqual(result.bounds,changed?[2,32,3,33]:null);
    const {referenceId,status,scientific,changedPixels,bounds}=result;
    reports.push({example:changed?'one-code-error':'known-answer',referenceId,status,
      scientific,changedPixels,bounds});
  }
  return reports;
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href)
  console.log(JSON.stringify(await examples(),null,2));
