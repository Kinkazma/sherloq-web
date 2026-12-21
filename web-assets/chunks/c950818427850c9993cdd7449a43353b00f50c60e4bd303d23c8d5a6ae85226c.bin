import plan from './adaifl-tuiles-plan.mjs';
import {createSHA256} from '../unified-engine/vendor/hash-wasm/hashes.js';

// The caller already checked the original model and its ID. Fill ORT's input
// span directly and check the complete new byte stream before running it.
const data=plan.literals.map(v=>Uint8Array.from(atob(v),c=>c.charCodeAt(0)));
export async function tileBlock(ort,stage,source){
  const block=plan.blocks[stage];
  if(!block||source.byteLength!==block.bytes)throw Error('Unexpected AdaIFL stage');
  const hash=await createSHA256();
  return ort.spaiStream(block.extent,async dst=>{
    let read=0,write=0;
    for(const [offset,skip,index] of block.patches){
      if(offset<read||offset+skip>source.length)throw Error('Invalid AdaIFL span');
      dst.set(source.subarray(read,offset),write);
      write+=offset-read;
      read=offset+skip;
      dst.set(data[index],write);
      write+=data[index].length;
    }
    dst.set(source.subarray(read),write);
    if(write+source.length-read!==dst.length)throw Error('Truncated AdaIFL stage');
    hash.update(dst);
    if(hash.digest()!==block.output)throw Error('AdaIFL stage integrity check failed');
  });
}
