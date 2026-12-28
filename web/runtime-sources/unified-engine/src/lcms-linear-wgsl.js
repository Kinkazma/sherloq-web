import "../../runtime-context.js?v=0.33.3";
// Only for the validated LCMS linear RGB16 -> matrix -> IEC sRGB display model.
// An invocation owns four RGB triples and exactly three output words. Packing
// here avoids a fourth byte per pixel and a scalar unpack loop after readback.
export const linearRgb8Shader=`
@group(0) @binding(0) var<storage, read> base: array<u32>;
@group(0) @binding(2) var<storage, read> model: array<f32>;
@group(0) @binding(3) var<storage, read_write> output: array<u32>;
@group(0) @binding(4) var<uniform> shape: vec4<u32>;

fn code(v:f32)->u32 {
  let x=clamp(v,0.0,1.0)*65535.0;
  let i=u32(x);
  let at=u32(model[31]);
  let value=model[at+i]+(model[at+min(i+1u,65535u)]-model[at+i])*(x-f32(i));
  let word=u32(clamp(floor(value*65535.0+0.5),0.0,65535.0));
  // Same integer rounding as the 16-bit display reference.
  return (word*65281u+8388608u)>>24u;
}

fn rgb(u:vec3<u32>)->u32 {
  // The model builder verifies all 65,536 entries of all three input curves.
  let start=u32(model[29]);
  let v=vec3<f32>(model[start+u.x],model[start+u.y],model[start+u.z]);
  let r=code((model[5]*v.x+model[6]*v.y+model[7]*v.z)*model[u32(model[30])]-model[26]);
  let g=code((model[8]*v.x+model[9]*v.y+model[10]*v.z)*model[u32(model[30])]-model[27]);
  let b=code((model[11]*v.x+model[12]*v.y+model[13]*v.z)*model[u32(model[30])]-model[28]);
  return r|(g<<8u)|(b<<16u);
}

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id:vec3<u32>) {
  let p=id.x*4u;
  if(p>=shape.x){return;}
  let i=id.x*6u;
  let j=id.x*3u;
  let a=base[i];let b=base[i+1u];
  let p0=rgb(vec3<u32>(a&65535u,a>>16u,b&65535u));
  if(p+1u==shape.x){output[j]=p0;return;}
  let c=base[i+2u];
  let p1=rgb(vec3<u32>(b>>16u,c&65535u,c>>16u));
  output[j]=p0|(p1<<24u);
  if(p+2u==shape.x){output[j+1u]=p1>>8u;return;}
  let d=base[i+3u];let e=base[i+4u];
  let p2=rgb(vec3<u32>(d&65535u,d>>16u,e&65535u));
  output[j+1u]=(p1>>8u)|(p2<<16u);
  if(p+3u==shape.x){output[j+2u]=p2>>16u;return;}
  let f=base[i+5u];
  let p3=rgb(vec3<u32>(e>>16u,f&65535u,f>>16u));
  output[j+2u]=(p2>>16u)|(p3<<8u);
}`;
