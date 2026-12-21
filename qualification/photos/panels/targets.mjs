// Reproducible numeric fixtures. Pixel centres and half-open rectangles are
// in the native source, before its final JPEG/WebP/PNG coding.
import assert from 'node:assert/strict';

function rng(seed) {
  let s=seed;
  return ()=>{s^=s<<13;s^=s>>>17;s^=s<<5;return s>>>0;};
}
const byte=n=>Math.min(255,Math.max(0,Math.round(n)));
function gray(width,height,fn) {
  const data=Buffer.alloc(width*height*3);
  for(let y=0,k=0;y<height;y++)for(let x=0;x<width;x++,k+=3)
    data[k]=data[k+1]=data[k+2]=byte(fn(x,y));
  return {width,height,data};
}

export function cells(seed=112,width=1000,height=1000) {
  const rnd=rng(seed);
  const scene=gray(width,height,(x,y)=>26+(rnd()%18)+x*.018+y*.012);
  for(let n=0;n<860*width*height/1e6;n++){
    const cx=rnd()%width,cy=rnd()%height,rx=5+rnd()%22,ry=4+rnd()%17;
    for(let y=Math.max(0,cy-ry);y<=Math.min(cy+ry,height-1);y++)
      for(let x=Math.max(0,cx-rx);x<=Math.min(cx+rx,width-1);x++){
        const d=((x-cx)/rx)**2+((y-cy)/ry)**2;
        if(d>1)continue;
        const k=(y*width+x)*3;
        const intensity=d<.18?122:d>.78?80:36;
        for(let c=0;c<3;c++)scene.data[k+c]=byte(scene.data[k+c]+intensity*(c===1?1:.6)+rnd()%16);
      }
  }
  return scene;
}

export function blot(seed=117) {
  const rnd=rng(seed);
  const bands=Array.from({length:96},()=>({y:rnd()%14-7,d:55+rnd()%130,w:28+rnd()%12}));
  return gray(1000,1000,(x,y)=>{
    const lane=Math.floor(x/100),row=Math.floor(y/110);
    const spot=bands[lane*9+Math.min(row,8)];
    const dx=Math.abs((x%100-50)/spot.w),dy=(y%110-51-spot.y)/9;
    return 222+(rnd()%24)-spot.d*Math.max(0,1-dx**4)*Math.max(0,1-dy*dy*.42);
  });
}

// A deliberately simulated fixed multiplicative signal. Pairs share the scene
// and read noise, only the seed of the gain field changes from A to B.
export function sensor(scene,device) {
  const noise=rng(scene+12),gain=rng(device);
  return gray(384,288,(x,y)=>{
    const light=62+((x*(scene+1)+y*2)%143);
    return light*(1+(gain()%31-15)/512)+(noise()%5)-2;
  });
}

export function median(image) {
  const {width:w,height:h,data}=image, result=Buffer.from(data);
  const values=new Uint8Array(9);
  for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++)for(let c=0;c<3;c++){
    const p=(y*w+x)*3+c;
    let j=0;
    for(let v=-1;v<=1;v++)for(let u=-1;u<=1;u++)values[j++]=data[p+(v*w+u)*3];
    result[p]=values.sort()[4];
  }
  return {data:result,annotation:{action:'median-3x3',target:[1,1,w-1,h-1]}};
}

export function edit(image,action,small=false) {
  if(action==='median')return median(image);
  if(action==='control')return {data:image.data,annotation:{action:'control'}};
  const {width:w,height:h,data}=image, result=Buffer.from(data);
  const size=small?17:Math.floor(Math.min(w,h)/4.5);
  const a=Math.floor(.15*w),b=Math.floor(.16*h),x=Math.floor(.63*w),y=Math.floor(.62*h);
  const source=[a,b,a+size,b+size],target=[x,y,x+size,y+size];
  assert(source[2]<=x&&target[2]<=w&&target[3]<=h);
  const matrix={
    translate:[1,0,x-a,0,1,y-b],
    mirror:[-1,0,x+a+size-1,0,1,y-b],
    quarter:[0,-1,x+b+size-1,1,0,y-a]
  }[action];
  assert(matrix);
  const [m,n,o,p,q,r]=matrix;
  for(let v=b;v<b+size;v++)for(let u=a;u<a+size;u++){
    const z=((p*u+q*v+r)*w+(m*u+n*v+o))*3;
    const k=(v*w+u)*3;
    result[z]=data[k];result[z+1]=data[k+1];result[z+2]=data[k+2];
  }
  return {data:result,annotation:{action,source,target,affine:matrix}};
}
