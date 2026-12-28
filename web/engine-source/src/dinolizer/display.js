// All views read the same native-resolution arrays, including tiled PNG/WebP exports.
// A paged window includes the native mask halo and retains global coordinates.
export const dinoThickness=(width,height)=>Math.min(8,Math.max(1,Math.round(Math.max(width,height)/580)));
export function paintDino({width:stride,rgb,probability,mask,sourceWidth=stride,sourceHeight=mask.length/stride,
    left=0,top=0},view,{width,height,x,y,step},data=new Uint8Array(3*width*height),offset=0,pitch=width) {
  const thickness = dinoThickness(sourceWidth,sourceHeight);
  let k = offset;
  for(let j=0;j<height;j++) for(let i=0;i<width;i++){
    if(i===0)k=offset+3*j*pitch;
    const u=x+i*step, n=(y+j*step-top)*stride+u-left, s=3*n;
    if(view==='paper'){
      data[k++]=mask[n]?127:0;
      data[k++]=0;
      data[k++]=mask[n]?0:127;
    }else if(view==='overlay'){
      if(!mask[n]){
        data[k++]=rgb[s]; data[k++]=rgb[s+1]; data[k++]=rgb[s+2];
        continue;
      }
      // A single outline for adjoining positive pixels, never for individual windows.
      // Consult the full mask, not the current export strip. No second bitmap is needed.
      const v=y+j*step;
      let edge=u<thickness||u>=sourceWidth-thickness||v<thickness||v>=sourceHeight-thickness;
      for(let d=1;d<=thickness&&!edge;d++){
        edge=!mask[n-d]||!mask[n+d]||!mask[n-stride*d]||!mask[n+stride*d];
      }
      const a=edge ? .97 : .13;
      data[k++]=Math.round(rgb[s]*(1-a)+255*a);
      data[k++]=Math.round(rgb[s+1]*(1-a)+(edge?208:226)*a);
      data[k++]=Math.round(rgb[s+2]*(1-a)+(edge?13:47)*a);
    }else if(view==='intensity'){
      // Original continuous heat overlay, including scores at or below 0.5.
      const a=.72*probability[n];
      data[k++]=Math.round(rgb[s]*(1-a)+255*a);
      data[k++]=Math.round(rgb[s+1]*(1-a)+50*a);
      data[k++]=Math.round(rgb[s+2]*(1-a)+12*a);
    }else if(view==='mask'||view==='probability'){
      const v=view==='mask'?255*mask[n]:Math.round(255*probability[n]);
      data[k++]=v; data[k++]=v; data[k++]=v;
    }else throw new RangeError('Unknown DinoLizer view.');
  }
  return {width,height,data,format:'rgb8'};
}
