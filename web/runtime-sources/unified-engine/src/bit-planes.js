import "../../runtime-context.js?v=0.33.3";
import {createCooperator,checkAbort} from './errors.js';
import {parameters,channelValue,reflect101,rgbPixels,binaryMask} from './pixel-utils.js';
const COOPERATE=Symbol('bit-plane useful-work cooperation');
// Preserve native row progress without forcing a timer for every small band.
async function rows(height,hooks,callback){
 const cooperate=hooks[COOPERATE];
 for(let y=0;y<height;y++){await cooperate();callback(y);if((y+1)%32===0||y===height-1)hooks.onProgress?.((y+1)/height);checkAbort(hooks.signal);}
}
export const planesParams=(p={})=>parameters(p,{channel:0,bit:0,filter:0},{channel:[0,4],bit:[0,7],filter:[0,2]});
export const BIT_PLANE_SEMANTICS='Unfiltered bit plane; filter changes display only.';
export async function renderBitPlane(plane,w,h,filter,hooks={}){
 if(!hooks[COOPERATE])hooks={...hooks,[COOPERATE]:createCooperator(hooks.signal)};
 const out=new Uint8Array(w*h*3);
 await rows(h,hooks,y=>{
  for(let x=0;x<w;x++){
   let value=plane[y*w+x]*255;
   if(filter===1){
    let ones=0;for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++)ones+=plane[Math.min(h-1,Math.max(0,y+dy))*w+Math.min(w-1,Math.max(0,x+dx))];
    value=ones>=5?255:0;
   }else if(filter===2){
    let sum=0;for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++)sum+=plane[reflect101(y+dy,h)*w+reflect101(x+dx,w)]*(dy===0?2:1)*(dx===0?2:1)*255;
    value=(sum+8)>>4;
   }
   const i=(y*w+x)*3;out[i]=out[i+1]=out[i+2]=value;
  }
 });
 return out;
}
export async function bitPlanes(image,p,hooks={},context){
 hooks={...hooks,[COOPERATE]:createCooperator(hooks.signal)};
 const {width:w,height:h,data:src}=image,plane=new Uint8Array(w*h);

 const simd=w*h>=65536&&image.format==='rgb8'&&src instanceof Uint8Array&&src.length===w*h*3?
   openPlaneSimd(w*h,p,context):null;
 if(simd?.run){try{await extractPlaneRows(simd,image,plane,hooks);}finally{simd.close();}}
 else await rows(h,hooks,y=>{for(let x=0;x<w;x++){const i=y*w+x;plane[i]=(channelValue(src,i*3,p.channel,true)>>p.bit)&1;}});
 const out=await renderBitPlane(plane,w,h,p.filter,hooks);
 return {...(simd?{engineMetrics:planeReport(simd)}:{}),pixels:rgbPixels(image,out),masks:{plane:binaryMask(image,plane,BIT_PLANE_SEMANTICS)},semantics:'Bit 0 is least significant; RGB norm is truncated then reduced modulo 256, as in the native engine.'};
}

// Inclus dans bit-planes.js, partagé avec segmented-planes.js.
const tilePlanes=16128,reservePlanes=2*65536;
export function openPlaneSimd(n,p,context,workspace=0){
  if(!context||!['single','auto'].includes(context.cpuKernel)||context.backend==='webgpu'||
     !Number.isSafeInteger(n)||n<16||!Number.isInteger(p.channel)||p.channel<0||p.channel>4||
     !Number.isInteger(p.bit)||p.bit<0||p.bit>7||!Number.isSafeInteger(workspace)||workspace<0)return null;
  const {budget}=context;
  if(!budget)return null;
  const metrics={blocks:0,groups:0,simdPixels:0,reservedBytes:0,heapBytes:0,fallback:null};
  function skip(reason){metrics.fallback=reason;return {metrics};}
  if(typeof WebAssembly!=='object'||typeof atob!=='function')return skip('unavailable');
  if(budget.limit-budget.total()<workspace+reservePlanes)return skip('budget');
  const release=budget.reserve(reservePlanes);
  metrics.reservedBytes=reservePlanes;
  let heap,wasm;
  function close(){heap=wasm=null;release();}
  try{
    const raw=atob('AGFzbQEAAAABCgFgBX9/f39/AX8DAgEABQQBAQEBBgcBfwBBgAgLByIDBm1lbW9yeQIAB2V4dHJhY3QAAAtfX2hlYXBfYmFzZQMACsoLAccLCAN/AXsBfwF7BH8GewF/B3tBACEFAkAgAkEQSA0AIARBD3EhBiAEQR9xIgf9ESEIIARBD2pBH3EiCf0RIQpBACELIANBf2oiDEECSyENIAAhDgNAIA5BIGr9AAAAIQ8gDkEQav0AAAAhECAO/QAAACERAkACQCANDQACQAJAAkACQCAMDgIAAQILIBEgEP0NAAMGCQwPEhUYGx4AAAAAACAP/Q0AAQIDBAUGBwgJChEUFxodIQ8MAgsgESAQ/Q0BBAcKDRATFhkcHwAAAAAAIA/9DQABAgMEBQYHCAkKEhUYGx4hDwwBCyARIBD9DQIFCAsOERQXGh0AAAAAAAAgD/0NAAECAwQFBgcICRATFhkcHyEPCyAPIAb9jQH9DAEBAQEBAQEBAQEBAQEBAQH9TiEPDAELIBEgEP0NAQQHCg0QExYZHB8AAAAAACAP/Q0AAQIDBAUGBwgJChIVGBseIhL9iQEiE/0MI0sjSyNLI0sjSyNLI0sjSyIUIANBBEYiFRsiFiAT/b8BIBEgEP0NAgUICw4RFBcaHQAAAAAAACAP/Q0AAQIDBAUGBwgJEBMWGRwfIhf9iQEiGP0Mlw6XDpcOlw6XDpcOlw6XDiIZIBUbIhogGP2/Af2uASARIBD9DQADBgkMDxIVGBseAAAAAAAgD/0NAAECAwQFBgcICQoRFBcaHSIb/YkBIg/9DEYmRiZGJkYmRiZGJkYmRiYiHCAVGyIQIA/9vwH9rgEhESAWIBP9vgEgGiAY/b4B/a4BIBAgD/2+Af2uASEQAkACQCADQQRHIgUNACAQ/foB/eMB/fgBIAf9rQEhFiAR/foB/eMB/fgBIQ8gCCEQDAELIBH9DABAAAAAQAAAAEAAAABAAAAiE/2uASEPIBAgE/2uASAJ/a0BIRYgCiEQCyAS/YoBIhEgFCAVGyISIBH9vwEgF/2KASITIBkgFRsiFCAT/b8B/a4BIBv9igEiGCAcIBUbIhcgGP2/Af2uASEZIBIgEf2+ASAUIBP9vgH9rgEgFyAY/b4B/a4BIRMgFv0MAQAAAAEAAAABAAAAAQAAACIR/U4gD/0bACAQ/RsAdv0RIA/9GwEgEP0bAXb9HAEgD/0bAiAQ/RsCdv0cAiAP/RsDIBD9GwN2/RwDIBH9Tv2FASEYAkACQCAFDQAgE/36Af3jAf34ASAH/a0BIRMgGf36Af3jAf34ASEPIAghEAwBCyAZ/QwAQAAAAEAAAABAAAAAQAAAIhD9rgEhDyATIBD9rgEgCf2tASETIAohEAsgGCATIBH9TiAP/RsAIBD9GwB2/REgD/0bASAQ/RsBdv0cASAP/RsCIBD9GwJ2/RwCIA/9GwMgEP0bA3b9HAMgEf1O/YUB/WUhDwsgASALaiAP/QsAACAOQTBqIQ4gC0EgaiEVIAtBEGoiBSELIBUgAkwNAAsLAkAgAiAFTA0AAkACQAJAIAMOBQACAgIBAgsgASAFaiELIAIgBWshFSAAIAVBA2xqIQ4DQCALIA4tAABBxswAbCAOQQFqLQAAQaOWAWxqIA5BAmotAABBlx1sakGAgAFqQQ92IAR2QQFxOgAAIA5BA2ohDiALQQFqIQsgFUF/aiIVDQAMAwsLIAEgBWohCyACIAVrIRUgACAFQQNsaiEOA0AgCyAOQQFqLQAAIgUgBWwgDi0AACIFIAVsaiAOQQJqLQAAIgUgBWxquJ/8AiAEdkEBcToAACAOQQNqIQ4gC0EBaiELIBVBf2oiFQ0ADAILCyAFQQFyIQ4CQCACQQFxRQ0AIAEgBWogACADaiAFQQNsakF/ai0AACAEdkEBcToAACAOIQULIAIgDkYNACABIAVqIQ4gAiAFayEVIAMgBUEDbGogAGpBAmohCwNAIA4gC0F9ai0AACAEdkEBcToAACAOQQFqIAstAAAgBHZBAXE6AAAgC0EGaiELIA5BAmohDiAVQX5qIhUNAAsLIAJBEG0L'),binary=new Uint8Array(raw.length);
    for(let i=0;i<raw.length;i++)binary[i]=raw.charCodeAt(i);
    wasm=new WebAssembly.Instance(new WebAssembly.Module(binary)).exports;
    heap=new Uint8Array(wasm.memory.buffer);
    if(Number(wasm.__heap_base)!==1024||heap.length!==65536)throw Error('Plane layout');
    metrics.heapBytes=heap.length;
  }catch(error){
    close();
    if(error instanceof WebAssembly.CompileError)return skip('compile');
    if(error instanceof RangeError)return skip('capacity');
    throw error;
  }
  const start=1024,dest=start+tilePlanes*3;
  function run(src,values,offset=0,length=values.length-offset){
    if(!Number.isSafeInteger(offset)||offset<0||!Number.isSafeInteger(length)||length<1||
       values.length*3!==src.length||offset+length>values.length)throw RangeError('Plane extent');
    for(let at=offset;at<offset+length;at+=tilePlanes){
      const count=Math.min(offset+length-at,tilePlanes);
      heap.set(src.subarray(at*3,(at+count)*3),start);
      const groups=wasm.extract(start,dest,count,p.channel,p.bit);
      metrics.groups+=groups;
      metrics.simdPixels+=groups*16;
      metrics.blocks++;
      values.set(heap.subarray(dest,dest+count),at);
    }
  }
  return {run,close,metrics};
}

export function planeReport(simd){
  return simd?{planeSimd:simd.metrics,...(simd.metrics.groups?{kernel:'cpu-wasm-simd128-plane'}:{})}:{};
}

async function extractPlaneRows(simd,image,plane,hooks){
  const {width:w,height:h,data}=image;
  let first=0;
  // La progression et les points d'annulation restent ceux de rows().
  await rows(h,hooks,y=>{
    const end=y+1;
    if(end===h||end%32===0||(end-first)*w>=tilePlanes){
      simd.run(data,plane,first*w,(end-first)*w);
      first=end;
    }
  });
}
