import "../../runtime-context.js?v=0.33.3";
// Preserve each of the three float32 quotients in compactView(). A regular
// shader division can differ by one or more units in the last place. Use a
// reciprocal only to predict the integer significand, then round the exact
// signed remainder. All normalizers must be finite positive normal numbers.
export const siftQuotient=`
var<private> badSift:bool;
struct ScaleSift{mant:i32, power:i32, approx:f32};
fn divisorSift(d:f32)->ScaleSift{
 let bits=bitcast<u32>(d);
 let m=i32((bits&8388607u)|8388608u);
 return ScaleSift(m,i32(bits>>23u),1.0/f32(m));
}
fn divideSift(x:vec4f,scale:ScaleSift,verify:bool)->vec4f{
 let bits=bitcast<vec4u>(x);
 let absBits=bits&vec4u(0x7fffffffu);
 let m=(absBits&vec4u(8388607u))|vec4u(8388608u);
 let d=vec4i(scale.mant);
 let small=m<vec4u(d);
 let shift=select(vec4u(23u),vec4u(24u),small);
 let approx=vec4i(vec4f(m)*scale.approx*vec4f(vec4u(1u)<<shift));
 // Both 48-bit products wrap by the same multiple of 2^32 apart from
 // a possible carry. Their difference fits i32 (a few units times d).
 let r=bitcast<vec4i>((m<<shift)-vec4u(approx)*vec4u(d));
 let step=vec4i(round(vec4f(r)*scale.approx));
 let q=approx+step;
 let twice=(r-step*d)*2;
 let bound=d-(q&vec4i(1));
 let rounded=q+select(vec4i(0),vec4i(1),twice>bound)
              -select(vec4i(0),vec4i(1),twice< -bound);
 let power=vec4i(absBits>>vec4u(23u))-vec4i(scale.power)+vec4i(126)
           -select(vec4i(0),vec4i(1),small);
 if(verify){
  let valid=(power>=vec4i(0))&(power<=vec4i(252));
  if(!all(valid|(absBits==vec4u(0)))){badSift=true;}
 }
 let result=vec4u(rounded)+(vec4u(power)<<vec4u(23u));
 return bitcast<vec4f>((bits&vec4u(0x80000000u))|
                         select(result,vec4u(0),absBits==vec4u(0)));
}
`;
