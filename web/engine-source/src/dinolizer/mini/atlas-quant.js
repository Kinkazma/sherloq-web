export function packedReader(kind) {
  if(kind==='fp8') return `fn readW(i:u32)->V{
    let u=unpack4xU8(b[1u+i]);let mag=u&vec4u(127);
    let normal=bitcast<vec4f>((mag<<vec4u(20))+vec4u(120u<<23u));
    let x=select(normal,vec4f(mag)*(1.0/512.0),mag<vec4u(8));
    return select(x,-x,u>=vec4u(128))*bitcast<f32>(b[0]);}`;
  throw new Error('DinoLizer Mini requires FP8 weights.');
}
