// Only for the 448-grid worker. Reuse its signed loader and native instructions.
import {dependencyBytes} from '../../../runtime-dependency.js?v=0.33.3';
import factory from './postprocess.js';

const original={size:761025,sha256:'315fb6daaed9606bcf823f7298c98a981e22afdd8fcfd9331bb1452aaa8aff64'};
export const heapBytes=32*1024**2,loadBytes=original.size;

export async function bounded448Bytes(){
  const bytes=await dependencyBytes(new URL('postprocess.wasm',import.meta.url),original);
  // Section 5, one defined memory. LEB128 initial 256, maximum 8192 pages.
  const at=2900,header=[5,6,1,1,128,2,128,64];
  if(!header.every((v,i)=>bytes[at+i]===v))throw Error('D2PRL postprocess memory declaration changed');
  // This buffer belongs to this fetch alone. 0x80 0x04 encodes 512 pages.
  bytes[at+7]=4;
  return bytes;
}

export default async function bounded448(){
  return factory({wasmBinary:await bounded448Bytes()});
}
