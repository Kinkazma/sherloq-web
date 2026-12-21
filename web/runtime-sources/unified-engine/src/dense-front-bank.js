import "../../runtime-context.js?v=0.33.3";
import {checkAbort,requireValue} from './errors.js';
import {normalizedBankLoop} from './dense-pm-validation.js';
import {createDensePmGeometryCoordinates} from './dense-pm-geometry.js';

// Per group of 32 native indices: eligibility, pool 0 and pool 1.
// Prefix ranks preserve the native enumeration, even when valid != pool 0.
export function fillDirectory(dst,plan,mask,axes){
  const {words,width,height,coordinateBytes}=plan;
  if(words){
    const ranks=[0,0,0];
    for(let w=0;w<words;w++){
      let a=0,b=0,c=0;
      const end=Math.min(mask.length,(w+1)*32);
      for(let i=w*32;i<end;i++){
        const bit=1<<(i&31),v=mask[i];
        if(v){a|=bit;ranks[0]++;}
        if(v&1){b|=bit;ranks[1]++;}
        if(v&2){c|=bit;ranks[2]++;}
      }
      const start=w*6;
      dst[start]=a;dst[start+1]=ranks[0];
      dst[start+2]=b;dst[start+3]=ranks[1];
      dst[start+4]=c;dst[start+5]=ranks[2];
    }
    requireValue(ranks[0]===plan.count&&ranks[1]===plan.count0&&ranks[2]===plan.count1,
      'PatchMatch directory and mask disagree');
  }
  if(coordinateBytes)dst.set(createDensePmGeometryCoordinates(width,height,axes),words*6);
}

// Copy only a bounded window. A partial page is padded to the WebGPU row
// pitch. Each retained word keeps its exact IEEE-754 representation.
export async function uploadFrontBank(io,source,mask,plan,textures,scratch){
  const {n,count,dimensions,pageSlots,pageBytes,pages,rowSlots,texels,rows,layers}=plan;
  const {signal,metrics}=io,slotBytes=dimensions*4;
  requireValue(source.byteLength===n*slotBytes&&scratch.byteLength>=pageBytes,
    'Invalid PatchMatch descriptor extent');
  let next=0,uploaded=0;
  for(let page=0;page<pages;page++){
    const length=Math.min(count-uploaded,pageSlots);
    let used=0;
    while(used<length){
      checkAbort(signal);
      while(next<n&&!mask[next])next++;
      const start=next,end=Math.min(n,start+length-used);
      requireValue(end>start,'Unexpected end of dense descriptor bank');
      const offset=used*slotBytes;
      const bytes=scratch.subarray(offset,offset+(end-start)*slotBytes);
      await source.readInto(bytes,start*slotBytes);
      metrics.sourceStoreReadBytes+=bytes.length;metrics.sourceStoreReadCalls++;
      checkAbort(signal);
      if(count===n){used+=end-start;next=end;continue;}
      while(next<end){
        while(next<end&&!mask[next])next++;
        const begin=next;
        while(next<end&&mask[next])next++;
        if(next>begin){
          const from=offset+(begin-start)*slotBytes;
          if(from!==used*slotBytes)scratch.copyWithin(used*slotBytes,from,from+(next-begin)*slotBytes);
          used+=next-begin;
        }
      }
    }
    const words=new Float32Array(scratch.buffer,scratch.byteOffset,length*dimensions);
    if(!normalizedBankLoop(words))return false;
    const size=length*slotBytes;
    if(size<pageBytes)scratch.fill(0,size,pageBytes);
    await io.uploadLayer(textures[Math.floor(page/layers)],page%layers,
      scratch.subarray(0,pageBytes),rowSlots*texels,rows);
    metrics.bankUploads++;metrics.bankUploadBytes+=size;
    uploaded+=length;
  }
  return uploaded===count;
}
