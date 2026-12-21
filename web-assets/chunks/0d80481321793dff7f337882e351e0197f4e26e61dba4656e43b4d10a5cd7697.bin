import "../../runtime-context.js?v=0.33.3";
// One rgba32uint texel holds four consecutive binary32 components. A row
// contains 128 complete descriptors, including any padding in the last row.
const loads=String.raw`
fn siftFour(bank:texture_2d<u32>,slot:u32,k:u32)->vec4f{
 let x=((slot&127u)<<5u)+(k>>2u);
 return bitcast<vec4f>(textureLoad(bank,vec2i(i32(x),i32(slot>>7u)),0));
}
`;

function reverse(active,symmetric){
 const invocation=active
   ? 'if(id.x>=p.e.y){return;}let i=packed[p.e.x+id.x];'
   : 'if(id.x>=n){return;}let i=id.x;';
 const score=symmetric?'score=field[id.x].y;':`
  let sourceSlot=${active?'fieldSlot(j)':'j'};
  var distance=0.0;
  for(var k=0u;k<DIM;k+=4u){
   let delta=siftFour(first,sourceSlot,k)-siftFour(second,id.x,k);
   let square=delta*delta;
   distance=fma(1.0,distance,square.x);
   distance=fma(1.0,distance,square.y);
   distance=fma(1.0,distance,square.z);
   distance=fma(1.0,distance,square.w);
  }
  score=bitcast<u32>(distance);`;
 return `
@compute @workgroup_size(64)
fn ${symmetric?'reverseSymmetric':'reverseScores'}(@builtin(global_invocation_id) id:vec3u){
 let n=p.a.x*p.a.y;
 ${invocation}
 let j=field[id.x].x;
 var score=0x7f800000u;
 if(j<n&&permitted(j,i32(i))){${score}}
 field[id.x].w=score;
}
`;
}

export function textureShader(code,paged=false){
 if(!code.includes('const DIM:u32=128u;')||!code.includes('let dimensions=128u;'))
   throw Error('Expected native SIFT 128');
 const active=code.includes('fn fieldSlot(');
 const first=active?'fieldSlot(i)':'i',second=active?'fieldSlot(u32(j))':'u32(j)';
 function change(before,after){
   if(code.indexOf(before)<0||code.indexOf(before)!==code.lastIndexOf(before))
     throw Error('Unexpected SIFT shader access: '+before);
   code=code.replace(before,after);
 }
 for(const [binding,bank,slot] of [[0,'first',first],[1,'second',second]]){
   const prefix='@group(0) @binding('+binding+') var';
   change(prefix+'<storage,read> '+bank+':array<f32>;',prefix+' '+bank+':texture_2d<u32>;');
   const read=(stride,k)=>change(bank+'['+slot+'*'+stride+'+'+k+']',
     'siftFour('+bank+','+slot+','+k+')['+k+'&3u]');
   read('dimensions','k');
   read('DIM','k');
   if(active&&binding===1)read('DIM','component');
 }
 if(/\b(first|second)\s*\[/.test(code))throw Error('Unconverted SIFT access');
 const generated=code+loads+reverse(active,false)+reverse(active,true);
 // 128 descriptors per row, 64 rows per page. The arithmetic on the
 // descriptor components remains identical across the page boundary.
 return paged?generated.replaceAll('texture_2d<u32>','texture_2d_array<u32>')
  .replace('i32(slot>>7u)),0)','i32((slot>>7u)&63u)),i32(slot>>13u),0)'):generated;
}
