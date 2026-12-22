import {geometry,resizedRGB,SIDE} from './geometry.js';
import {requireValue} from '../errors.js';
const STEP=128, f=Math.fround;
export function starts(n) {
  requireValue(Number.isSafeInteger(n)&&n>=SIDE,'DinoLizer requires at least 504 pixels per side.');
  const out=[];
  for(let i=0;i<n-SIDE;i+=(globalThis.panelStride||STEP))out.push(i);
  out.push(n-SIDE);
  return out;
}
const cubic=(t,a)=>t<=1?((a+2)*t-(a+3))*t*t+1:t<2?a*(((t-5)*t+8)*t-4):0;
function coefficients(from,to,torch){
  const indices=new Int32Array(to*4),weights=new Float32Array(to*4);
  for(let j=0;j<to;j++){
    const u=torch?f(f(f(from/to)*(j+.5))-.5):(j+.5)*from/to-.5;
    const start=Math.floor(u)-1, raw=[];
    let sum=0;
    for(let i=0;i<4;i++){
      const p=start+i;
      indices[4*j+i]=Math.min(from-1,Math.max(0,p));
      const v=(!torch&&(p<0||p>=from))?0:cubic(Math.abs(u-p),torch?-.75:-.5);
      sum+=v;raw.push(v);
    }
    for(let i=0;i<4;i++)weights[4*j+i]=torch?raw[i]:Math.round(raw[i]/sum*4194304);
  }
  return {indices,weights};
}
const norms=[.485,.456,.406].map((mu,c)=>Float32Array.from({length:256},(_,b)=>
 f(f(f(b/255)-f(mu))/f([.229,.224,.225][c]))));
export function patches(rgb,w,x,y,out){
  let j=0;
  for(let by=0;by<36;by++)for(let bx=0;bx<36;bx++){
    const pos=((y+14*by)*w+x+14*bx)*3;
    for(let c=0;c<3;c++){
      const lut=norms[c];
      for(let dy=0;dy<14;dy++){
        const row=pos+c+dy*w*3;
        for(let dx=0;dx<14;dx++)out[j++]=lut[rgb[row+3*dx]];
      }
    }
  }
}
// Interpolate logits before overlap averaging and final softmax, never probabilities.
// Only 504 columns can be live between two x starts. Retire completed columns in order.
const {indices:I,weights:W}=coefficients(36,504,true);
export function integrate(logits,hor,band,h,x,y){
  for(let u=0;u<SIDE;u++){
    const j=u*4;
    const a=I[j]*3,b=I[j+1]*3,c=I[j+2]*3,d=I[j+3]*3;
    const A=W[j],B=W[j+1],C=W[j+2],D=W[j+3];
    for(let row=0;row<36;row++)for(let k=0;k<3;k++){
      const s=row*108+k;
      hor[(row*SIDE+u)*3+k]=A*logits[s+a]+B*logits[s+b]+C*logits[s+c]+D*logits[s+d];
    }
  }
  for(let v=0;v<SIDE;v++){
    const j=v*4;
    const a=I[j]*1512,b=I[j+1]*1512,c=I[j+2]*1512,d=I[j+3]*1512;
    const A=W[j],B=W[j+1],C=W[j+2],D=W[j+3];
    const off=(v+y)*1512;
    let pos=x%SIDE*3;
    for(let s=0;s<1512;s++){
      if(pos===1512)pos=0;
      band[off+pos++]+=A*hor[a+s]+B*hor[b+s]+C*hor[c+s]+D*hor[d+s];
    }
  }
}
function coverage(n,offsets){
  const result=new Uint8Array(n);
  for(const start of offsets)for(let i=start;i<start+SIDE;i++)result[i]++;
  return result;
}
// Reduce only the samples needed at the original image size. In both paths,
// normalization and softmax happen after all windows covering a pixel have voted.
const samples = (from, to) => Uint32Array.from({length:from}, (_,i) => Math.floor((i+.5)*to/from));
function bound(a, v) {
  let lo=0, hi=a.length;
  while (lo<hi) {
    const m=(lo+hi)>>>1;
    if (a[m]<v) lo=m+1; else hi=m;
  }
  return lo;
}

export function tiler(source,w,h,cpuPatches) {
  const shape=geometry(w,h), {width,height,resized}=shape;
  const X=starts(width), Y=starts(height);
  const rgb=resizedRGB(source,w,h,shape);
  const xs=resized?samples(w,width):null, ys=resized?samples(h,height):null;
  const band=new Float32Array(h*1512), hor=new Float32Array(36*1512);
  const nx=coverage(width,X), ny=coverage(height,Y);
  const probability=new Float32Array(w*h), input=cpuPatches?new Float32Array(1296*588):null;

  // Horizontal scratch is indexed by the output column within the ring.
  // No two kept coordinates of a single 504-pixel window share a slot.
  function addScaled(z,x,y) {
    const left=bound(xs,x), right=bound(xs,x+SIDE);
    const top=bound(ys,y), bottom=bound(ys,y+SIDE);
    for(let px=left;px<right;px++){
      const j=(xs[px]-x)*4;
      const a=I[j]*3,b=I[j+1]*3,c=I[j+2]*3,d=I[j+3]*3;
      const A=W[j],B=W[j+1],C=W[j+2],D=W[j+3];
      for(let row=0;row<36;row++)for(let k=0;k<3;k++){
        const s=row*108+k;
        hor[(row*SIDE+px%SIDE)*3+k]=A*z[s+a]+B*z[s+b]+C*z[s+c]+D*z[s+d];
      }
    }
    for(let py=top;py<bottom;py++){
      const j=(ys[py]-y)*4;
      const a=I[j]*1512,b=I[j+1]*1512,c=I[j+2]*1512,d=I[j+3]*1512;
      const A=W[j],B=W[j+1],C=W[j+2],D=W[j+3];
      const off=py*1512;
      let s=left%SIDE*3;
      for(let i=left*3;i<right*3;i++){
        if(s===1512)s=0;
        band[off+s]+=A*hor[a+s]+B*hor[b+s]+C*hor[c+s]+D*hor[d+s];
        ++s;
      }
    }
  }
  return {X,Y,input,rgb,width,height,
    prepare(x,y){patches(rgb,width,x,y,input);return input;},
    add(x,y,z){if(resized)addScaled(z,x,y);else integrate(z,hor,band,height,x,y);},
    flush(x,end){
      const first=resized?bound(xs,x):x, last=resized?bound(xs,end):end;
      for(let y=0;y<h;y++){
        const vertical=ny[resized?ys[y]:y];
        for(let i=first;i<last;i++){
          const u=(y*SIDE+i%SIDE)*3,n=nx[resized?xs[i]:i]*vertical;
          const a=f(band[u]/n),b=f(band[u+1]/n),c=f(band[u+2]/n);
          const m=Math.max(a,b,c),p=Math.exp(c-m);
          probability[y*w+i]=p/(Math.exp(a-m)+Math.exp(b-m)+p);
          band[u]=band[u+1]=band[u+2]=0;
        }
      }
    },
    finish(){
      const mask=new Uint8Array(w*h);
      let low=1,high=0,positive=0;
      for(let i=0;i<mask.length;i++){
        const p=probability[i];
        if(!(p>=0&&p<=1))throw Error('Non-finite or out-of-range DinoLizer result');
        if(p<low)low=p;if(p>high)high=p;
        if(p>.5){mask[i]=1;positive++;}
      }
      return {probability,mask,low,high,positive};
    }};
}
export {norms,geometry};
