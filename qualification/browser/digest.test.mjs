import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {hashFile} from './inputs.mjs';

test('Large files are identified over their full length with a bounded read',async()=>{
  class Probe extends Blob {
    calls=0;
    largest=0;
    arrayBuffer(){throw Error('whole-file read');}
    slice(a,b){
      this.calls++;
      this.largest=Math.max(this.largest,b-a);
      return super.slice(a,b);
    }
  }
  const block=Uint8Array.from({length:65535},(_,i)=>(i*31)%251);
  const parts=[...Array(68).fill(block),Uint8Array.of(42)];
  const expected=createHash('sha256');
  for (const part of parts)expected.update(part);
  const file=new Probe(parts);
  assert.equal(await hashFile(file),expected.digest('hex'));
  assert.equal(file.calls,5);
  assert(file.largest<=1024**2);
  const changed=new Probe([...parts,Uint8Array.of(43)]);
  assert.notEqual(await hashFile(changed),await hashFile(file));
  class Short extends Probe {
    slice(a,b){return super.slice(a,b-1);}
  }
  await assert.rejects(hashFile(new Short(parts)),/Incomplete file/);
});
