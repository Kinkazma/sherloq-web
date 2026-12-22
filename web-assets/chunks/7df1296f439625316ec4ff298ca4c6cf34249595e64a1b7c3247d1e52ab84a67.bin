// Half-pixel interpolation uses absolute coordinates and the true image
// bounds. The resident strip starts one row earlier for rounding at edges.
export function sourceRows(from,to,top,end){
  const first=Math.max(0,Math.floor((top+.5)*from/to-.5)-1);
  const last=Math.min(from,Math.floor((end-.5)*from/to-.5)+3);
  return {first,count:last-first};
}

export function sampler(i,type,lanes,binding=lanes===64?i-1:i){
  return `
@group(0) @binding(${binding}) var<storage,read> x${i}:array<${type}>;
fn sample${i}(xy:vec2u,channel:u32)->${type}{
  let input=p[${i+1}];
  let scale=bitcast<vec2f>(input.zw);
  let limit=vec2u(input.x,input.y)-vec2u(1u);
  let coord=clamp((vec2f(xy)+0.5)/scale-0.5,vec2f(0),vec2f(limit));
  let a=vec2u(coord);
  let b=min(a+1u,limit);
  let t=select(coord-vec2f(a),vec2f(0.5),a==limit);
  let rowOffset=p[${i+1+4}].x;
  let d=vec2u(a.y-rowOffset,b.y-rowOffset)*input.x;
  let x00=x${i}[(d.x+a.x)*${lanes}u+channel];
  // Keep ORT's explicit edge selections even with clamped read indices.
  // The choice affects floating point contraction in the Metal compiler.
  let x10=select(x${i}[(d.x+b.x)*${lanes}u+channel],x00,a.x==limit.x);
  let x01=select(x${i}[(d.y+a.x)*${lanes}u+channel],x00,a.y==limit.y);
  let x11=select(select(x${i}[(d.y+b.x)*${lanes}u+channel],x10,a.y==limit.y),x01,a.x==limit.x);
  let ny=1.0-t.y;
  let nx=1.0-t.x;
  return x00*ny*nx+x01*t.y*nx+x10*ny*t.x+x11*t.y*t.x;
}`;
}

function shader(channels){
  const multi=channels===64;
  const type='f32';
  const lanes=channels,indices=multi?[1,2,3]:[0];
  const code=indices.map((i,j)=>`
@group(0) @binding(${indices.length+j}) var<storage,read_write> out${i}:array<${type}>;
${sampler(i,type,lanes)}`).join('\n');
  return `
@group(0) @binding(${2*indices.length}) var<uniform> p:array<vec4u,9>;
${code}
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id:vec3u) {
  if(id.x>=p[0].x*${lanes}u){return;}
  let pixel=vec2u(id.x/${lanes}u,id.y+p[0].z);
  let index=id.y*p[0].x*${lanes}u+id.x;
  let c=id.x%${lanes}u;
  ${indices.map(i=>`out${i}[index]=sample${i}(pixel,c);`).join('\n')}
}`;
}
const programs=new Map([1,2,64].map(n=>[n,shader(n)]));
export async function resize(gpu,inputs,sources,tops,w,h,y,n,channels){
  const params=new Uint32Array(36),f=new Float32Array(params.buffer);
  params.set([w,h,y,n]);
  for(const [i,src] of sources.entries()){
    const p=4*(1+i);
    params[p]=src.w;params[p+1]=src.h;
    f[p+2]=w/src.w;f[p+3]=h/src.h;
    params[p+16]=tops[i];
  }
  const source=channels===64?inputs.slice(1):inputs;
  const targets=source.map((_,i)=>gpu.fullOutput('resize:'+channels+':'+i,[1,n,w,channels]));
  await gpu.compute('resize '+channels,programs.get(channels),[...source,...targets],params,
    Math.ceil(w*channels/64),n);
  return targets;
}
