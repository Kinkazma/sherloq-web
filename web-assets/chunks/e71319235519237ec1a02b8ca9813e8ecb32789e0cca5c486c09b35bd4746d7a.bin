import "../../runtime-context.js?v=0.33.3";
// The caller already owns 9*n bytes for the mask and two CPU planes.
// One global descriptor atlas, one reusable strip of the ordered field.
import {checkAbort,requireValue} from './errors.js';

const MiB=1024**2;
export const PIPELINE_FEE=6*MiB;
export const HALO=6;  // max(abs(dx+2*dy)) of all first/second-order parents
export const FRONTS=16;
export const ROWS=64-FRONTS;

export function chooseFronts({options,count,n,bankBytes,nativeBytes,dimensions,stream,compact}){
  if(options.streamSift===false&&dimensions===128)return false;
  if(options.denseTransport==='fronts')return true;
  const {budget}=options;
  // Never send a complete field past the baseline 1D dispatch range.
  if(count>65535*64)return true;
  // Preserve the established SIFT texture route on its original domain.
  if(stream)return false;
  if(compact)return true;
  const direct=3*bankBytes+nativeBytes+48*count;
  return nativeBytes>=2**31||direct>budget.limit-budget.total();
}

export function frontLayout({width,height,count,dimensions,same,mask,geometry,compare=false}){
  const n=width*height;
  requireValue([12,128].includes(dimensions)&&mask.length===n&&count>=2&&count<=n,
    'Invalid dense strip layout');
  let count0=0,count1=0;
  for(let i=0;i<n;++i){count0+=mask[i]&1;count1+=mask[i]>>1;}
  const simple=!compare&&count0===n;
  const symmetric=same&&(!compare||(!geometry.gapX2&&!geometry.gapY2));
  // No descriptor crosses a row or a layer. Keep each texture below 256 MiB.
  const rowSlots=dimensions===12?1024:128;
  const rows=Math.min(64,Math.ceil(count/rowSlots));
  const pageSlots=rows*rowSlots,pageBytes=pageSlots*dimensions*4;
  const pages=Math.ceil(count/pageSlots),layers=Math.min(64,pages);
  const perBank=Math.ceil(pages/layers),banks=same?1:2;
  const textures=perBank*banks,textureBytes=pages*pageBytes*banks;
  const words=simple?0:Math.ceil(n/32);
  const directoryBytes=Math.max(4,words*24+geometry.coordinateBytes);
  const reverseBytes=symmetric?0:n*4;
  const key=[dimensions,'front',geometry.mode,+simple,+symmetric,+same,perBank,rows].join('/');
  return {key,n,count,width,height,dimensions,same,simple,symmetric,count0,count1,words,
    rowSlots,rows,pageSlots,pageBytes,pages,layers,perBank,banks,textures,textureBytes,
    directoryBytes,reverseBytes,texels:dimensions/4,coordinateBytes:geometry.coordinateBytes};
}

export function frontStrip(plan,fronts){
  const {height,symmetric,textureBytes,directoryBytes,reverseBytes,coordinateBytes,pageBytes}=plan;
  const blocks=fronts/FRONTS,groups=Math.ceil(height/ROWS),stride=symmetric?2:3;
  const inputBytes=(fronts+HALO)*height*8;
  const outputBytes=(fronts*height*stride+blocks*groups*3)*4;
  const uniforms=blocks*256;
  // Output + readback + mapping, input + CPU staging + upload, uniforms and
  // directory (host, GPU, queue). Descriptor upload uses the same host window.
  const scratch=Math.max(inputBytes,pageBytes);
  const extra=(plan.turnBytes??0)+textureBytes+reverseBytes+3*directoryBytes+coordinateBytes+
    scratch+inputBytes+Math.max(pageBytes,inputBytes)+3*outputBytes+3*uniforms+MiB;
  return {fronts,blocks,groups,stride,inputBytes,outputBytes,uniforms,scratch,extra};
}

export function fitStrip(plan,room,limits,requested=Infinity){
  const binding=Math.min(limits.maxStorageBufferBindingSize,limits.maxBufferSize);
  if(plan.textures>limits.maxSampledTexturesPerShaderStage||
     plan.layers>limits.maxTextureArrayLayers||
     Math.max(plan.rowSlots*plan.texels,plan.rows)>limits.maxTextureDimension2D||
     plan.directoryBytes>binding)return null;
  const waves=plan.width+2*plan.height-2;
  const cap=plan.dimensions===128?64:256;
  for(let fronts=cap;fronts>=FRONTS;fronts/=2){
    if(fronts>requested||fronts/2>=waves)continue;
    const strip=frontStrip(plan,fronts);
    if(strip.extra<=room&&strip.groups<=limits.maxComputeWorkgroupsPerDimension&&
       Math.max(strip.inputBytes,strip.outputBytes,strip.uniforms)<=binding)return strip;
  }
  return null;
}

export async function makeFrontRoom(plan,stores,{budget,signal},limits,requested,fee=0){
  const room=()=>budget.limit-budget.total()-fee;
  const fit=bytes=>fitStrip(plan,bytes,limits,requested);
  if(!fit(budget.limit-fee))return null;
  const minimum=frontStrip(plan,FRONTS).extra;
  checkAbort(signal);
  if(minimum>room()&&budget.reclaim)await budget.reclaim(minimum+fee,{signal,owner:'patchmatch'});
  const movable=[...new Set(stores)].filter(s=>s?.storage==='memory'&&s.spill);
  if(!fit(room()+movable.reduce((total,s)=>total+s.byteLength,0)))return null;
  for(const store of movable){
    if(minimum<=room())break;
    checkAbort(signal);
    try{await store.spill({signal});}
    catch(error){
      if(error?.details?.temporaryArrayRetirementPending||error?.cleanupErrors?.length||
        error?.details?.cleanupErrors?.length||store.storage!=='memory'||
        !['STORAGE_UNAVAILABLE','STORAGE_LIMIT','STORAGE_QUOTA','BUSY',
        'MEMORY_LIMIT','MEMORY_ALLOCATION'].includes(error?.code))throw error;
    }
  }
  checkAbort(signal);
  return fit(room());
}
