// Each group works on a slice of the native 128-query group. Cooperating
// lanes evaluate independent dot products and columns. The ordered reductions
// still visit 32 keys at a time, in their original FP32 order.
export function cooperative(width,heads,lanes=8,staticDot=false,parts=1){
  const columns=width/4, slots=Math.ceil(columns/lanes);
  const rows=128/lanes;
  if(![4,8,16,32].includes(lanes)||![1,2,5,8].includes(heads)||width!==(heads===1?48:64)||
     ![1,2,4,8,16,32,64].includes(parts)||(parts>1&&lanes!==8))
    throw Error('Unexpected V3 attention vectorization');
  // Keep the same ordered packets, including the last partial one. Between
  // dispatches each lane owns its own maximum, denominator and FP32 output.
  // Never read from padded rows, which share q with the last valid row.
  const cut=parts>1;
  const resume=cut?`
  let slot=(pos*heads+head)*lanes+lane;
  if(part!=0u && pos<p.queries){
    let state=scalars[slot];
    previous=state.x;
    denom=state.y;
    for(var i=lane;i<columns;i+=lanes){out[i/lanes]=output[q+i];}
  }
  let startKey=(part*packets/${parts}u)*32u;
  let endKey=min(((part+1u)*packets/${parts}u)*32u,p.length);
  for(var s=startKey;s<endKey;s+=32u){`:'for(var s=0u;s<p.length;s+=32u){';
  // Keep the FP32 additions sequential. Only replace variable indices
  // into the 12-vector private array, never expand the key reductions.
  const fixed=staticDot&&width===48;
  const list=f=>Array.from({length:columns},(_,i)=>f(i)).join('\n');
  const load=fixed?list(i=>`let x${i}=query[q+${i}u]*p.alpha;`):
    'for(var i=0u;i<columns;i++){x[i]=query[q+i]*p.alpha;}';
  const dot=fixed?list(i=>`a+=dot(x${i},key[k+${i}u]);`):
    'for(var i=0u;i<columns;i++){a+=dot(x[i],key[k+i]);}';
  return `
@group(0) @binding(0) var<storage,read> query:array<vec4f>;
@group(0) @binding(1) var<storage,read> key:array<vec4f>;
@group(0) @binding(2) var<storage,read> value:array<vec4f>;
@group(0) @binding(3) var<storage,read_write> output:array<vec4f>;
${cut?'@group(0) @binding(5) var<storage,read_write> scalars:array<vec2f>;\n':''}struct Params {
  queries:u32, length:u32, pitch:u32, batches:u32, repeats:u32, alpha:f32,
  groups:u32, dim0:u32, dim1:u32, dim3:u32, window:u32
}
@group(0) @binding(4) var<uniform> p:Params;
const lanes=${lanes}u;
const columns=${columns}u;
const heads=${heads}u;
const lowest=-3.4028234663852886e+38f;
var<workgroup> vals:array<vec4f,${32*columns}>;
var<workgroup> scores:array<f32,${32*rows}>;
var<workgroup> weights:array<f32,${32*rows}>;

@compute @workgroup_size(128)
fn main(${cut?'@builtin(num_workgroups) grid:vec3u,':''}@builtin(workgroup_id) id:vec3u,@builtin(local_invocation_index) index:u32){
  ${cut?`if(id.z>=lanes){return;}
  let part=grid.z-lanes;
  let packets=(p.length+31u)/32u;
  `:''}let start=(id.x%p.groups)*128u+id.z*${rows}u;
  let head=id.x/p.groups;
  if(start>=p.queries || head>=heads){return;}
  let row=index/lanes;
  let lane=index%lanes;
  let pos=start+row;
  let q=(min(pos,p.queries-1u)*heads+head)*columns;
  let kv=head*p.pitch;
  let base=row*32u;
  ${fixed?'':`var x:array<vec4f,${columns}>;`}
  var out:array<vec4f,${slots}>;
  ${load}
  var previous=lowest;
  var denom=0.0;
  ${resume}
    for(var j=lane;j<32u;j+=lanes){
      var a=lowest;
      if(s+j<p.length){
        let k=(kv+s+j)*columns;
        a=0.0;
        ${dot}
      }
      scores[base+j]=a;
    }
    workgroupBarrier();
    // The preceding barrier also protects the previous use of vals. Every
    // slot, including the last short tile, is initialized before consumption.
    for(var e=index;e<32u*columns;e+=128u){
      var v=vec4f(0);
      if(s+e/columns<p.length){v=value[(kv+s)*columns+e];}
      vals[e]=v;
    }
    var high=lowest;
    for(var j=0u;j<32u;j++){high=max(high,scores[base+j]);}
    high=max(previous,high);
    for(var j=lane;j<32u;j+=lanes){weights[base+j]=exp(scores[base+j]-high);}
    workgroupBarrier();
    var sum=0.0;
    for(var j=0u;j<32u;j++){sum+=weights[base+j];}
    let left=denom*exp(previous-high);
    let d=select(left+sum,0.0000001f,left+sum==0.0);
    previous=high;
    denom=d;
    for(var i=lane;i<columns;i+=lanes){
      var acc=vec4f(0);
      for(var j=0u;j<32u;j++){
        let v=vals[j*columns+i];
        acc+=v*(weights[base+j]/d);
      }
      out[i/lanes]=out[i/lanes]*(left/d)+acc;
    }
  }
  if(pos<p.queries){${cut?`
    if(part!=${parts-1}u){scalars[slot]=vec2f(previous,denom);}
    `:''}for(var i=lane;i<columns;i+=lanes){output[q+i]=out[i/lanes];}}
}`;
}
