// Input: little-endian scalar planes from an existing SHERLOQ Web export.
// No normalization or palette. Keep 3 signed projections and <= 64 local
// summaries, irrespective of the area of the plane.
import {openHash} from './scientific.mjs';

export const MIN_AREA=4096;
const WIDTH=128,SEEDS=[0x243f6a88,0x85a308d3,0x13198a2e];
const requireTrace=ok=>{if(!ok)throw new RangeError('Invalid numeric plane stream');};

function project(bins,pos,v){
  let k=Math.imul(pos^(pos>>>16),0x7feb352d);
  k=Math.imul(k^(k>>>15),0x846ca68b);
  k^=k>>>16;
  bins[k&(WIDTH-1)]+=k<0?-v:v;
}

// The width, three seeds, projection order, sum/energy in binary64, and
// token encoding are part of version 1. No platform-dependent typed casts.
function encode(sums,energies,local,bins){
  const view=new DataView(new ArrayBuffer(sums.length*20+WIDTH*8*SEEDS.length));
  let offset=0;
  for(const vector of [sums,energies,...bins]){
    for(const x of vector){
      if(!Number.isFinite(x))return null;
      view.setFloat64(offset,x,true);offset+=8;
    }
  }
  for(const x of local){view.setUint32(offset,x,true);offset+=4;}
  return btoa(String.fromCharCode(...new Uint8Array(view.buffer)));
}

export async function createFieldTrace({width,height,dtype,name},observe=undefined){
  const labels=name==='source_labels';
  const table=['points','pairs','root_result_points','root_result_pairs'].includes(name);
  const binary=/^root_result_dense_maps_[01]_consistent_mask$/.test(name);
  const stride=labels?(dtype==='<u4'?4:dtype==='|u1'?1:0):
    dtype==='<f4'?4:dtype==='<f8'?8:dtype==='|u1'||binary&&dtype==='|b1'?1:0;
  if(table)requireTrace((stride===4||stride===8)&&width===(name.endsWith('pairs')?4:7));
  if(binary)requireTrace(dtype==='|b1');
  const n=width*height;
  requireTrace(stride&&Number.isInteger(width)&&Number.isInteger(height)&&width>0&&height>0&&
    width<=65535&&height<=65535&&typeof name==='string'&&/^[a-zA-Z0-9_+.-]{1,64}$/.test(name));
  // Source IDs are categories. A permutation can change their byte identity
  // without changing the partition. Never measure distances between IDs.
  if(labels){
    const digest=await openHash();
    let remaining=n*stride;
    return {
      add(bytes){
        requireTrace(bytes instanceof Uint8Array&&remaining>=bytes.length);
        digest.update(bytes);
        remaining-=bytes.length;
      },
      finish(){
        requireTrace(remaining===0);
        remaining=-1;
        return {name,width,height,dtype,sha256:digest.digest('hex'),nonFinite:0,omitted:'categorical'};
      }
    };
  }
  const gx=Math.max(1,Math.min(8,Math.floor(width/16))),gy=Math.max(1,Math.min(8,Math.floor(height/16)));
  const sum=new Float64Array(gx*gy),energy=new Float64Array(gx*gy);
  const local=new Uint32Array(gx*gy).fill(2166136261);
  const sketch=SEEDS.map(()=>new Float64Array(WIDTH));
  const digest=await openHash(),tail=new Uint8Array(stride);
  let length=0,pending=0,pos=0,closed=false,nonFinite=0,min=Infinity,max=-Infinity,underflow=false;

  function consume(bytes){
    const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    const end=pos+bytes.length/stride;
    let offset=0;
    // Locations, indices, distances and scales are heterogeneous columns.
    // Compare the ordered table exactly, never as a rectangular raster.
    if(table){
      for(;pos<end;pos++,offset+=stride){
        const n=stride===4?view.getFloat32(offset,true):view.getFloat64(offset,true);
        if(!Number.isFinite(n))nonFinite++;
      }
      return;
    }
    while(pos<end){
      const y=Math.floor(pos/width),cx=Math.floor((pos-y*width)*gx/width);
      const cell=Math.floor(y*gy/height)*gx+cx;
      const until=Math.min(end,y*width+Math.ceil((cx+1)*width/gx));
      let s=sum[cell],e=energy[cell],token=local[cell];
      for(;pos<until;pos++,offset+=stride){
        const value=stride===4?view.getFloat32(offset,true):stride===8?view.getFloat64(offset,true):bytes[offset];
        if(observe)observe(pos-y*width,y,value);
        if(!Number.isFinite(value)){nonFinite++;continue;}
        if(value<min)min=value;
        if(value>max)max=value;
        s+=value;
        const square=value*value;
        if(stride===8&&value!==0&&square<2.2250738585072014e-308)underflow=true;
        e+=square;
        const word=stride===1?value:view.getUint32(offset,true);
        token=Math.imul(token^word,16777619);
        if(stride===8)token=Math.imul(token^view.getUint32(offset+4,true),16777619);
        project(sketch[0],pos^SEEDS[0],value);
        project(sketch[1],pos^SEEDS[1],value);
        project(sketch[2],pos^SEEDS[2],value);
      }
      sum[cell]=s;energy[cell]=e;local[cell]=token;
    }
  }

  function add(bytes){
    requireTrace(!closed&&bytes instanceof Uint8Array&&length+bytes.length<=n*stride);
    digest.update(bytes);
    length+=bytes.length;
    // At most seven carry bytes, even if an archive block bisects a float.
    if(pending){
      const take=Math.min(stride-pending,bytes.length);
      tail.set(bytes.subarray(0,take),pending);
      pending+=take;
      if(pending<stride)return;
      consume(tail);
      pending=0;
      bytes=bytes.subarray(take);
    }
    const stop=bytes.length-bytes.length%stride;
    if(stop)consume(bytes.subarray(0,stop));
    if(stop!==bytes.length){tail.set(bytes.subarray(stop));pending=bytes.length-stop;}
  }

  function finish(){
    requireTrace(!closed&&!pending&&length===n*stride&&pos===n);
    closed=true;
    const base={name,width,height,dtype,sha256:digest.digest('hex'),nonFinite};
    if(binary)requireTrace(max<=1);
    if(table)return {...base,omitted:'table'};
    if(nonFinite)return {...base,omitted:'non-finite'};
    if(n<MIN_AREA)return {...base,omitted:'small-plane'};
    if(underflow)return {...base,omitted:'underflow'};
    const signature=encode(sum,energy,local,sketch);
    if(!signature)return {...base,omitted:'overflow'};
    return {...base,min,max,signature};
  }
  return {add,finish};
}
