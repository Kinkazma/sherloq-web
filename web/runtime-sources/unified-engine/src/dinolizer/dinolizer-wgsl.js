// Q/K/V use 12 heads of 64. Padding is storage only. No padded token participates in a reduction.
export const TOKENS=1301, PAD=1344, CHANNELS=768, HEADS=12;
const lines=(n,f)=>Array.from({length:n},(_,i)=>f(i)).join('\n');
export const bindings=(...names)=>names.map((n,i)=>{
 const [name,type='V']=n.replace('+','').split(':');
 return `@group(0) @binding(${i}) var<storage, ${n.startsWith('+')?'read_write':'read'}> ${name}:array<${type}>;`;
}).join('\n');
const alias='alias V=vec4<f32>;\n';
export const activation=`
fn gelu(x:V)->V{
 let a=abs(x)*0.7071067811865476;
 let t=1.0/(1.0+0.3275911*a);
 let g=(((((1.061405429*t-1.453152027)*t+1.421413741)*t-0.284496736)*t+0.254829592)*t)*exp(-a*a);
 return (0.5*x)*(1.0+sign(x)*(1.0-g));
}`;
// A[P,K] × B[K,N]. Workgroup tiles are read coalesced, then reused in registers.
// B is transposed offline from PyTorch's [out,in] with all float32 bits preserved.
export function matrix({k,n,kind='',rows=4,cols=4,w=8,h=8,bk=16,plain=false}){
 const R=h*rows, C=w*cols, J=cols/4, P=PAD, heads=kind==='attn'||kind==='values';
 if(P%R||n%C||k%4||C%4||bk%4)throw Error('Non-integral matrix tile');
 const layout=['a','b','+c'];
 if(['bias','residual','gelu'].includes(kind))layout.push('bias');
 if(kind==='residual')layout.push('scale','skip');
 if(kind==='qkv')layout.push('bias','lq','lv');
 // Write scores' two inputs and V directly from the projection's register tile.
 // Q and V are [head,token,channel], K is transposed in 4 × 4 register blocks.
 function splitQKV(){
  if(rows!==4||J!==1)throw Error('4 by 4 register tile required');
  const line=lines(4,r=>'let v'+r+'=select(V(0.0),acc'+r+'_0+bias[col],row+'+r+'u<1301u);');
  const emit=(res)=>lines(4,r=>'if(row+'+r+'u<1301u){c[dst+'+r+'u*16u]=v'+r+'+'+res+'[aux+'+r+'u*192u];}');
  return line+`
    let head=col/16u;
    let lane=col%16u;
    let dst=(head*1344u+row)*16u+lane;
    let aux=row*192u+col%192u;
    if(col<192u){
      ${emit('lq')}
    }else if(col<384u){
      let t=transpose(mat4x4<f32>(v0,v1,v2,v3));
      let offset=(head*64u+lane*4u)*336u+row/4u;
      c[offset]=t[0];c[offset+336u]=t[1];c[offset+672u]=t[2];c[offset+1008u]=t[3];
    }else{
      ${emit('lv')}
    }
  `;
 }
 const body=(r,j)=>{
  let v=`acc${r}_${j}`;
  if(layout.includes('bias'))v=`(${v}+bias[col+${j}u])`;
  if(kind==='gelu') v=`gelu(${v})`;
  const linear=kind==='values'?`(row+${r}u)*192u+group.z*16u+col+${j}u`:
    `baseC+(row+${r}u)*${n/4}u+col+${j}u`;
  if(kind==='residual')v=`skip[${linear}]+${v}*scale[col+${j}u]`;
  return `c[${linear}]=${v};`;
 };
 const code=alias+bindings(...layout)+(kind==='gelu'?activation:'')+`
var<workgroup> sa:array<V,${R*bk/4}>;
var<workgroup> sb:array<V,${bk*C/4}>;
@compute @workgroup_size(${w},${h},1)
fn main(@builtin(workgroup_id) group:vec3u, @builtin(local_invocation_id) local:vec3u,
        @builtin(local_invocation_index) tid:u32){
 let row=group.y*${R}u+local.y*${rows}u;
 let col=group.x*${C/4}u+local.x*${J}u;
 let baseA=group.z*${P*k/4}u;
 let baseB=group.z*${k*n/4}u;
 let baseC=group.z*${P*n/4}u;
 ${lines(rows,r=>lines(J,j=>`var acc${r}_${j}=V(0.0);`))}
 for(var tile=0u; tile<${k}u;tile+=${bk}u){
  for(var i=tid;i<${R*bk/4}u;i+=${w*h}u){
   let u=i%${bk/4}u+tile/4u;
   let ar=group.y*${R}u+i/${bk/4}u;
   ${k%bk?`if(u<${k/4}u){sa[i]=a[baseA+ar*${k/4}u+u];}else{sa[i]=V(0.0);}`:`sa[i]=a[baseA+ar*${k/4}u+u];`}
  }
  for(var i=tid;i<${bk*C/4}u;i+=${w*h}u){
   let v=i/${C/4}u+tile;
   let bc=group.x*${C/4}u+i%${C/4}u;
   ${k%bk?`if(v<${k}u){sb[i]=b[baseB+v*${n/4}u+bc];}else{sb[i]=V(0.0);}`:`sb[i]=b[baseB+v*${n/4}u+bc];`}
  }
  workgroupBarrier();
  for(var t=0u;t<${bk/4}u;t++){
   ${lines(rows,r=>`let va${r}=sa[(local.y*${rows}u+${r}u)*${bk/4}u+t];`)}
   ${lines(4,l=>lines(J,j=>`let vb${l}_${j}=sb[(t*4u+${l}u)*${C/4}u+local.x*${J}u+${j}u];\n`+
     lines(rows,r=>`acc${r}_${j}=fma(V(va${r}.${'xyzw'[l]}),vb${l}_${j},acc${r}_${j});`)))}
  }
  workgroupBarrier();
 }
 ${kind==='qkv'?splitQKV():lines(rows,r=>lines(J,j=>body(r,j)))}
}`;
 return {code:plain?code.replace(/(acc\d+_\d+)=fma\(V\((va\d+\.\w)\),(vb\d+_\d+),\1\);/g,'$1=$1+$2*$3;'):code,dispatch:[n/C,P/R,heads?12:1]};
}
function kernel(args,body,...dispatch){return {code:alias+bindings(...args)+'\n'+body,dispatch}}
const reduce=(size,fn)=>lines(Math.log2(size),i=>{
 const d=size>>(i+1);
 return `workgroupBarrier();if(l<${d}u){buf[l]=${fn('buf[l]',`buf[l+${d}u]`)};}`
})+'\nworkgroupBarrier();';
const sum=(a,b)=>a+'+'+b;
export const embed=kernel(['patches','pos','cls','reg','+outp'],`
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id:vec3u){
 let i=id.x;
 if(i<192u){outp[i]=cls[i];}
 else if(i<960u){outp[i]=reg[i-192u];}
 else {outp[i]=patches[i-960u]+pos[i-960u];}
}`,TOKENS*3);
const normalization=batched=>kernel(['x','scale','bias','+outp'],`
var<workgroup> buf:array<f32,64>;
@compute @workgroup_size(64)
fn main(@builtin(workgroup_id) id:vec3u,@builtin(local_invocation_index) l:u32){
 let base=${batched?'(id.x/1301u*1344u+id.x%1301u)':'id.x'}*192u+l;
 let a=x[base]; let b=x[base+64u]; let c=x[base+128u];
 buf[l]=dot(a+b+c,V(1.0));
 ${reduce(64,sum)}
 let m=V(buf[0]*(1.0/768.0));
 let u=a-m; let v=b-m; let w=c-m;
 workgroupBarrier();buf[l]=dot(u,u)+dot(v,v)+dot(w,w);
 ${reduce(64,sum)}
 let s=inverseSqrt(buf[0]*(1.0/768.0)+0.000001);
 outp[base]=u*s*scale[l]+bias[l];
 outp[base+64u]=v*s*scale[l+64u]+bias[l+64u];
 outp[base+128u]=w*s*scale[l+128u]+bias[l+128u];
}`,TOKENS);
export const split=kernel(['packed','lq','lv','+q','+k:f32','+v'],`
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id:vec3u){
 let r=id.x/192u;let c=id.x%192u;let head=c/16u;let off=c%16u;
 let src=r*576u+c;let dst=(head*1344u+r)*16u+off;
 q[dst]=packed[src]+lq[id.x];v[dst]=packed[src+384u]+lv[id.x];
 let kv=packed[src+192u];
 let ko=(head*64u+off*4u)*1344u+r;
 k[ko]=kv.x;k[ko+1344u]=kv.y;k[ko+2688u]=kv.z;k[ko+4032u]=kv.w;
}`,TOKENS*3);
export const softmax=kernel(['+score'],`
var<workgroup> buf:array<f32,128>;
@compute @workgroup_size(128)
fn main(@builtin(workgroup_id) id:vec3u,@builtin(local_invocation_index) l:u32){
 let base=(id.y*1344u+id.x)*336u;
 var val:array<V,3>;var high=V(-1.0e30);
 for(var i=0u;i<3u;i++){
  let j=i*128u+l;
  var x=V(-1.0e30);
  if(j<326u){x=score[base+j]*0.125;if(j==325u){x=V(x.x,-1e30,-1e30,-1e30);}}
  val[i]=x;high=max(high,x);
 }
 buf[l]=max(max(high.x,high.y),max(high.z,high.w));
 ${reduce(128,(a,b)=>'max('+a+','+b+')')}
 let peak=V(buf[0]);workgroupBarrier();
 var s=V(0.0);
 for(var i=0u;i<3u;i++){val[i]=exp(val[i]-peak);s+=val[i];}
 buf[l]=dot(s,V(1.0));
 ${reduce(128,sum)}
 let inv=1.0/buf[0];
 for(var i=0u;i<3u;i++){let j=i*128u+l;if(j<336u){score[base+j]=val[i]*inv;}}
}`,TOKENS,12);
const classification=batched=>kernel(['x','w:f32','bias:f32','+outp:f32'],`
var<workgroup> buf:array<f32,64>;
@compute @workgroup_size(64)
fn main(@builtin(workgroup_id) id:vec3u,@builtin(local_invocation_index) l:u32){
 let start=(${batched?'id.x/1296u*1344u+id.x%1296u':'id.x'}+5u)*192u;var acc=V(0.0);
 for(var j=l;j<192u;j+=64u){
  let b=j*12u+id.y;
  acc=fma(x[start+j],V(w[b],w[b+3u],w[b+6u],w[b+9u]),acc);
 }
 buf[l]=dot(acc,V(1.0));
 ${reduce(64,sum)}
 if(l==0u){outp[id.x*3u+id.y]=buf[0]+bias[id.y];}
}`,1296,3);

// Batched grids exclude padding in the same places as the single-grid shaders.
// 249792 = 1301 * 192 live vec4s, 258048 = 1344 * 192 stored vec4s.
export const batchEmbed=kernel(['patches','pos','cls','reg','+outp'],`
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id:vec3u){
 let i=id.x%249792u;
 let base=(id.x/249792u)*258048u;
 if(i<192u){outp[base+i]=cls[i];}
 else if(i<960u){outp[base+i]=reg[i-192u];}
 else {outp[base+i]=patches[base+i-960u]+pos[i-960u];}
}`,TOKENS*3);

export const norm=normalization(false),batchNorm=normalization(true);
export const classify=classification(false),batchHead=classification(true);
