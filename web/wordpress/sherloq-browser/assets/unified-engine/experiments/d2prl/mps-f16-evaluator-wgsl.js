import {D2PRL_EVALUATOR_WGSL,specializeEvaluatorShader} from './evaluator-gpu-kernel.js';
// Same portable transform already qualified by the development operator/PM
// witnesses. All reductions, f32 FMA, exp, order and tie-breaks remain shared.
export function mpsF16EvaluatorShader(channels,packed=false){
 if(channels!==36&&channels!==96)throw new TypeError('Native MPS descriptor channels');
 let source=D2PRL_EVALUATOR_WGSL;
 const replacements=[
  ['fn fromSource(index:u32)->f32 {','fn fromSourceHalf(index:u32)->f16 {return f16(fromSource(index));}\nfn fromSource(index:u32)->f32 {'],
  ['var values:array<f32,96>;','var values:array<f16,96>;'],
  ['values[c]=half(sum);','values[c]=f16(half(sum));'],
  ['let magnitude=abs(half(fromSource(c*n+index)-values[other]));','let magnitude=f32(abs(fromSourceHalf(c*n+index)-values[other]));']
 ];
 for(const[before,after]of replacements){if(source.split(before).length!==2)throw new TypeError('Pinned shared evaluator transform differs');source=source.replace(before,after);}
 if(packed)source=groupedScores(source,channels);
 return 'enable f16;\n'+specializeEvaluatorShader(source,{channels,arithmetic:'mps'}).replace('var values:array<f16,96>;','var values:array<f16,'+channels+'>;');
}
// Private 448 scorer. Only descriptor values previously checked as finite
// reach this path. Group four adjacent channels. Keep the MPS interpolation,
// half rounding, reduction lanes and candidate order.
function groupedScores(source,channels){
 const first=source.indexOf('  var location=-1;');
 const last=source.indexOf('slots[kept]=k;',first);
 if(first<0||last<0)throw new TypeError('Pinned descriptor loop required');
 const tile=channels===96?48:36,blocks=channels/4,groupSize=blocks/3;
 const functions=`
fn descriptor4(pixel:u32,c:u32)->vec4<f32>{
 let pair=${channels===96?'(c/12u)*4816896u+':''}pixel*${tile/2}u+(c%${tile/4}u)*2u;
 return vec4<f32>(unpack2x16float(source[pair]),unpack2x16float(source[pair+1u]));
}
fn sample4(x:i32,y:i32,c:u32)->vec4<f32>{
 if(x<0||y<0||x>=448||y>=448){return vec4<f32>(0.0);}
 return descriptor4(u32(y)*448u+u32(x),c);
}
fn round4(v:vec4<f32>)->vec4<f16>{
 return vec4<f16>(f16(half(v.x)),f16(half(v.y)),f16(half(v.z)),f16(half(v.w)));
}
`;
 const body=`
  let dx=px-f32(x0);let dy=py-f32(y0);let mx=f32(x1)-px;let my=f32(y1)-py;
  for(var c=0u;c<${blocks}u;c++){
   let top=fma(sample4(x1,y0,c),vec4<f32>(dx),sample4(x0,y0,c)*mx);
   let bottom=fma(sample4(x1,y1,c),vec4<f32>(dx),sample4(x0,y1,c)*mx);
   values[c]=round4(fma(bottom,vec4<f32>(dy),top*my));
  }
  var best=0.0;
  let unit=vec4<f32>(1.0);
  for(var shift=0u;shift<3u;shift++){for(var block=0u;block<3u;block++){
   var low=vec4<f32>(0.0);var high=vec4<f32>(0.0);
   let base=block*${groupSize}u;
   let other=((block+3u-shift)%3u)*${groupSize}u;
   for(var j=0u;j<${groupSize}u;j++){
    let v=reference[base+j];
    let magnitude=vec4<f32>(abs(v-values[other+j]));
    ${channels===96?'if(j%2u==1u){high=fma(unit,high,-magnitude);continue;}':''}
    low=fma(unit,low,-magnitude);
   }
   let lanes=${channels===96?'fma(unit,low,high)':'low'};
   let sum=fma(1.0,fma(1.0,lanes.x,lanes.z),fma(1.0,lanes.y,lanes.w));
   let mean=half(divide(sum,f32(group)));
   if(shift==0u&&block==0u){best=mean;}else{best=max(best,mean);}
  }}
  `;
 return functions+source.slice(0,first)
  .replace('var values:array<f16,96>;',`var values:array<vec4<f16>,${blocks}>;`)
  .replace('var kept=0u;',`var kept=0u;
   var reference:array<vec4<f16>,${blocks}>;
   for(var c=0u;c<${blocks}u;c++){ reference[c]=vec4<f16>(descriptor4(index,c)); }`)
  .replace('if(shape.validPresent!=0u&&metadata[positions+p]==0){continue;}','')+body+source.slice(last);
}
