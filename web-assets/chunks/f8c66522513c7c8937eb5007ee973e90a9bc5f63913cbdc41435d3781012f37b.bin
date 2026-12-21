// Global pooling with the same lane sums and reduction as ORT 1.30.0
// (webgpu/nn/pool.cc). A kernel shorter than 128 runs serially.
const pool=`
@group(0) @binding(0) var<storage,read> x:array<f32>;
@group(0) @binding(1) var<storage,read_write> partial:array<vec2f>;
@group(0) @binding(2) var<storage,read_write> result:array<f32>;
@group(0) @binding(3) var<uniform> p:vec4u; // start, count, total, modality
var<workgroup> tmp:array<vec2f,128>;
@compute @workgroup_size(128)
fn main(@builtin(local_invocation_index) l:u32,@builtin(workgroup_id) id:vec3u,
        @builtin(num_workgroups) groups:vec3u){
  let c=id.x;
  let k=c*128u+l;
  var value=vec2f(0.0,-3.4028234663852886e+38f);
  if(p.x>0u){value=partial[k];}
  let step=select(1u,128u,p.z>=128u);
  for(var i=(l+step-p.x%step)%step+select(0u,p.y,l>=step);i<p.y;i+=step){
    let a=x[i*groups.x+c];
    value=vec2f(value.x+a,max(value.y,a));
  }
  partial[k]=value;
  if(p.x+p.y!=p.z){return;}
  tmp[l]=value;
  workgroupBarrier();
  for(var s=64u;s>0u;s>>=1u){
    if(l<s){let a=tmp[l];let b=tmp[l+s];tmp[l]=vec2f(a.x+b.x,max(a.y,b.y));}
    workgroupBarrier();
  }
  if(l==0u){
    result[p.w*groups.x+c]=tmp[0].x/f32(p.z);
    result[(2u+p.w)*groups.x+c]=tmp[0].y;
  }
}`;

// K^T V, independently for each 64-wide head. The carried value is the
// running dot product, never a sum of independently rounded strip totals.
const outer=`
@group(0) @binding(0) var<storage,read> kv:array<vec4f>;
@group(0) @binding(1) var<storage,read_write> result:array<vec4f>;
@group(0) @binding(2) var<uniform> p:vec4u;
@compute @workgroup_size(16,8)
fn main(@builtin(global_invocation_id) id:vec3u){
  let out=(id.z*64u+id.y)*16u+id.x;
  var sum=result[out];
  let off=id.z*16u;
  for(var i=0u;i<p.x;i++){
    let base=i*p.y*2u+off;
    let a=kv[base+id.y/4u][id.y%4u];
    let b=kv[base+p.y+id.x];
    sum=b*a+sum;
  }
  result[out]=sum;
}`;

async function weights(ctx,i,inputs){
  const {gpu,rows}=ctx;
  const {h,w,c,stride}=inputs[0];
  const sum=gpu.tensor([c,128,2]),stats=gpu.tensor([1,4*c]);
  for(let m=0;m<2;m++){
    for(let y=0;y<h;){
      const batch=await rows(stride,{copies:5});
      const n=Math.min(h-y,batch),x=await inputs[m].upload(gpu,y,n);
      await gpu.compute('channel statistics',pool,[x,sum,stats],[y*w,n*w,h*w,m],c);
      gpu.drop(x);
      y+=n;
    }
  }
  const [value]=await gpu.run('channel.'+i,stats);
  gpu.drop(sum,stats);
  return value;
}

async function both(gpu,inputs,top,count){
  const x=await inputs[0].upload(gpu,top,count);
  return [x,await inputs[1].upload(gpu,top,count,false,1)];
}

async function combine(ctx,i,inputs,sums){
  const {gpu,rows,stores}=ctx;
  const {h,w,c,stride}=inputs[0];
  const contexts=await gpu.run('softmax.'+i,...sums);
  gpu.drop(...sums);
  const out=await stores.create(h,w,c,{cold:ctx.coldFeature(i,h*w*c*4)});
  for(let y=0;y<h;){
    const batch=await rows(stride,{copies:48,halo:2});
    const base=Math.max(0,y-1),end=Math.min(y+batch,h);
    const x=await both(gpu,inputs,base,Math.min(end+1,h)-base);
    const [f]=await gpu.run('fuse.'+i,...x,...contexts);
    gpu.drop(...x);
    await gpu.read(f,a=>out.write(y,a),(y-base)*stride,(end-y)*stride);
    gpu.drop(f);
    ctx.progress('fusion',i,end,h);
    y=end;
  }
  gpu.drop(...contexts);
  await ctx.validate();
  return out;
}

// Keep the two small K^T V states and the channel weights independently
// of the device. Both rectified strips are committed together: otherwise
// recovery could rectify one modality twice or lose a strip of the sum.
async function snapshot(ctx,tensors,slot){
  const size=tensors.reduce((n,t)=>n+t.size,0);
  const lease=slot&&ctx.gpu.pool.host(slot,size);
  const release=lease?.release??ctx.budget.reserve(size*4);
  try{
    const values=[];
    let offset=0;
    for(const t of tensors){
      const data=lease?lease.data.subarray(offset,offset+t.size):new Float32Array(t.size);
      await ctx.gpu.read(t,a=>data.set(a));
      values.push({data,dims:t.dims});
      offset+=t.size;
    }
    return {release,values,async upload(){
      const out=[];
      for(const v of values)out.push(await ctx.gpu.upload(v.dims,a=>a.set(v.data)));
      return out;
    }};
  }catch(e){release();throw e;}
}

export async function fuse(ctx,i,inputs){
  const {h,w,c,stride}=inputs[0];
  let owner,channel,sums,scale,previous;
  try{
    for(let y=0;y<h;){
      await ctx.unit('rectify-'+i,y,async()=>{
        const {gpu}=ctx;
        if(owner!==gpu){
          gpu.pool.begin();
          if(scale)[channel]=await scale.upload();
          else{
            channel=await weights(ctx,i,inputs);
            // The broad pooling pass is over. Rectification needs smaller slots.
            gpu.pool.trim();
            scale=await snapshot(ctx,[channel]);
          }
          sums=previous?await previous.upload():inputs.map(()=>gpu.tensor([1,c/64,64,64]));
          owner=gpu;
        }
        const step=await ctx.rows(stride,{copies:38});
        const n=Math.min(step,h-y);
        const x=await both(gpu,inputs,y,n);
        const rect=await gpu.run('rectify.'+i,...x,channel);
        gpu.drop(...x);
        const pairs=await gpu.run('context.'+i,...rect);
        for(let m=0;m<2;m++){
          // Exactly one group covers the 16 vec4 columns on X.
          await gpu.compute('global cross attention',outer,[pairs[m],sums[m]],[n*w,c/4],1,8,c/64);
        }
        gpu.drop(...pairs);
        const staged=await snapshot(ctx,rect,'rectify');
        let next;
        try{
          gpu.drop(...rect);
          next=await snapshot(ctx,sums);
          await ctx.publish();
          for(let m=0;m<2;m++)await inputs[m].write(y,staged.values[m].data);
          previous?.release();
          previous=next;
          next=undefined;
          y+=n;
        }finally{next?.release();staged.release();}
      });
      ctx.progress('rectify',i,y,h);
    }
    owner.drop(channel);
    scale.release();
    scale=undefined;
    owner.pool.trim();
    return await ctx.unit('fusion-'+i,0,async()=>{
      ctx.gpu.pool.begin();
      const current=owner===ctx.gpu?sums:await previous.upload();
      return combine(ctx,i,inputs,current);
    });
  }finally{scale?.release();previous?.release();ctx.gpu.pool.end();}
}
