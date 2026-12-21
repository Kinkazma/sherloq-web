import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {deflateSync} from 'node:zlib';
import {validateRun} from '../oracles.mjs';

// Tiny binary test vectors only. No rendered images, browser or disk I/O.
function word(n) {
  const b=Buffer.alloc(4);
  b.writeUInt32BE(n>>>0);
  return b;
}
function chunk(type,payload) {
  const body=Buffer.concat([Buffer.from(type),payload]);
  let crc=-1;
  for (const byte of body) {
    crc ^= byte;
    for (let k=0;k<8;k++) crc=(crc>>>1) ^ ((crc&1)?0xedb88320:0);
  }
  return Buffer.concat([word(payload.length),body,word(~crc)]);
}
function png(width,height,values,channels=3,sub=false) {
  const rows=[];
  const stride=width*channels;
  assert.equal(values.length,stride*height);
  for (let i=0;i<height;i++) {
    rows.push(sub?1:0);
    for(let j=0;j<stride;j++){
      const k=i*stride+j;
      rows.push(values[k]-(sub&&j>=channels?values[k-channels]:0));
    }
  }
  const head=Buffer.concat([word(width),word(height),Buffer.from([8,[0,0,4,2,6][channels],0,0,0])]);
  return new Blob([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',head),
    chunk('IDAT',deflateSync(Buffer.from(rows))),chunk('IEND',Buffer.alloc(0))],
    {type:'image/png'});
}
const hash=(bytes,algorithm='sha256')=>createHash(algorithm).update(bytes).digest('hex');
const OK='PASSED', BAD='FAILED_NUMERICAL', UNKNOWN='INCONCLUSIVE';
async function context(operation,{source=new Blob(['abc']),params={},data={},truth={},variant,output,mask,reference,codec}={}) {
  const inputSha256=hash(new Uint8Array(await source.arrayBuffer()));
  const doc={operation,status:'ok',data,provenance:{operation,params,originalSha256:inputSha256,codec},
    surface:output ? {width:truth.width,height:truth.height}:undefined};
  const artifacts=new Map();
  artifacts.set('out.json',new Blob([JSON.stringify(doc)]));
  if (output) artifacts.set('out.png',output);
  if (mask) artifacts.set('out-mask.png',mask);
  const run={operation,status:'done',toolId:operation,params,files:[...artifacts.keys()]};
  const row={operation,config:operation,params,variant};
  return {source,artifacts,run,row,truth,inputSha256,reference};
}
async function status(input,desired,reason) {
  const r=await validateRun(input);
  assert.equal(r.status,desired,JSON.stringify(r));
  if(reason) assert.equal(r.reason,reason,JSON.stringify(r));
  assert.equal(JSON.stringify(r).includes('secret'),false);
  return r;
}

export {png,hash,context,status,OK,BAD,UNKNOWN};

// Hand-coded baseline, one 8×8 MCU, no chroma subsampling. The two
// nonzero luminance AC coefficients are +1 (zigzag 1) and -2 (zigzag 3).
export function jpeg({exif=false,progressive=false,entropy=[0x5c,0x83],firstSize=1}={}) {
  const part=(tag,bytes)=>[255,tag,0,bytes.length+2,...bytes];
  const dqt=part(219,[0,...Array.from({length:64},(_,i)=>i+1)]);
  const sof=part(progressive?194:192,[8,0,8,0,8,3,1,17,0,2,17,0,3,17,0]);
  const dht=part(196,[0,1,...Array(15).fill(0),0,16,1,1,1,...Array(13).fill(0),0,firstSize,18]);
  const sos=part(218,[3,1,0,2,0,3,0,0,63,0]);
  const app1=exif?part(225,[69,120,105,102,0,0]):[];
  // Y: 0 10 1 110 01 0   Cb: 0 0   Cr: 0 0   padding: 1 1
  return new Blob([Uint8Array.of(255,216,...app1,...dqt,...sof,...dht,...sos,...entropy,255,217)]);
}
