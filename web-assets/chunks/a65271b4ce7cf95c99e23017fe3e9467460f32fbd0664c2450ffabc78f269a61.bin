// Mini 2P projects all keys, but computes its queries on a smaller grid.
// Pool aligned rows before attention. Restore only the message, then add
// the unmodified residual at the full native resolution.
import {keys} from '../../trufor-v3/flux/encoder.mjs';
import {attentionStrip} from '../../trufor-v3/flux/strip.mjs';
import {queryCount} from '../../trufor-v3/flux/banks.mjs';
import {sourceRows,sampler} from '../../trufor-v3/flux/resize.mjs';

export function grid(stage,branch,h,w){
  const single=stage>2&&branch===1;
  return {single,h:single?1:Math.ceil(h/2),w:single?1:Math.ceil(w/2)};
}

const expansion=(c,single)=>`
@group(0) @binding(3) var<uniform> p:array<vec4u,9>;
${single?'@group(0) @binding(0) var<storage,read> x0:array<f32>;':sampler(0,'f32',c,0)}
@group(0) @binding(1) var<storage,read> residual:array<f32>;
@group(0) @binding(2) var<storage,read_write> outputData:array<f32>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id:vec3u){
  let stride=p[0].x*${c}u;
  if(id.x>=stride){return;}
  let i=id.y*stride+id.x;
  let channel=id.x%${c}u;
  let xy=vec2u(id.x/${c}u,id.y+p[0].z);
  let message=${single?'x0[channel]':'sample0(xy,channel)'};
  outputData[i+stride*p[0].w]=residual[i]+message;
}`;

// Keep coordinates in the original grid, even for an odd-sized last strip.
async function expand(ctx,bank,source,x,slab,base,top,end){
  const {gpu}=ctx,{w,h,c}=bank;
  const {first,count}=sourceRows(source.h,h,top,end);
  const a=await source.upload(gpu,first,count,false,0);
  const b=await gpu.upload([1,end-top,w,c],v=>v.set(x),1);
  const p=new Uint32Array(36),f=new Float32Array(p.buffer);
  p.set([w,h,top,top-base,source.w,source.h]);
  f[6]=w/source.w;f[7]=h/source.h;p[20]=first;
  await gpu.compute('mini-expand-'+c+'-'+source.single,expansion(c,source.single),
    [a,b,slab],p,w*c/64,end-top);
  gpu.drop(a,b);
}

async function messages(ctx,tag,bank,stage){
  const {gpu,proof,stores}=ctx,{h,w,c}=bank;
  const size=grid(stage.stage,Number(tag.split('.')[1]),h,w);
  const output=await stores.create(size.h,size.w,c,{cold:ctx.spillFeatures});
  output.single=size.single;
  const kv=await keys(ctx,tag,bank,stage);
  let written=0;
  try{
    for(let top=0;top<h;){
      const limit=size.single?h:await ctx.rows(bank.stride,{copies:14,alignment:2});
      const n=Math.min(limit,h-top),rows=size.single?1:Math.ceil(n/2);
      const input=await bank.upload(gpu,top,n);
      const [pooled]=await gpu.run('pool.'+tag,input);
      gpu.drop(input);
      const count=rows*size.w;
      if(pooled.size!==count*c)throw Error('Mini2-P query shape mismatch');
      const target=gpu.tensor([1,count,c]);
      for(let pos=0;pos<count;){
        const q=queryCount(count-pos,ctx.pacing.limit(stage,count));
        const query=gpu.stripTensor('query',[1,q,c]);
        const copy=gpu.device.createCommandEncoder();
        copy.copyBufferToBuffer(pooled.gpuBuffer,pos*c*4,query.gpuBuffer,0,q*c*4);
        await gpu.submit(copy);
        const start=performance.now();
        const [message]=await gpu.run('attn.'+tag,query,...kv);
        if(message.size!==q*c)throw Error('Mini2-P projection shape mismatch');
        const cmd=gpu.device.createCommandEncoder();
        cmd.copyBufferToBuffer(message.gpuBuffer,0,target.gpuBuffer,pos*c*4,q*c*4);
        await gpu.submit(cmd);
        ctx.pacing.observe(stage,q,performance.now()-start);
        if(ctx.pacing.slow)gpu.ledger.slowAttention=true;
        gpu.drop(message);
        gpu.returnTensor('query',query);
        proof.queryCalls++;
        proof.pairs+=q*stage.keys*stage.heads;
        pos+=q;
        ctx.progress('attention',tag,written*size.w+pos,size.h*size.w);
      }
      gpu.drop(pooled);
      await gpu.read(target,data=>output.write(written,data));
      gpu.drop(target);
      written+=rows;top+=n;
    }
    if(written!==size.h)throw Error('Incomplete Mini2-P projection');
    await ctx.validate();
    gpu.drop(...kv);
    return output;
  }finally{gpu.pool.end();}
}

export async function pooledBlock(ctx,tag,bank,stage){
  const state={top:0,written:0};
  ctx.committedRows=0;
  // This bank belongs to the whole block and outlives device replacement.
  const source=await ctx.unit('messages-'+tag,0,()=>messages(ctx,tag,bank,stage));
  try{
    const projected={expand:(x,slab,base,top,end)=>expand(ctx,bank,source,x,slab,base,top,end)};
    while(state.top<bank.h){
      await ctx.unit('block-'+tag,state.top,async()=>{
        const n=await ctx.rows(bank.stride,{copies:42,halo:2});
        const end=Math.min(state.top+n,bank.h);
        ctx.gpu.pool.begin();
        try{
          await attentionStrip(ctx,tag,bank,stage,projected,state,end);
          ctx.committedRows=state.written;
          ctx.progress('projection',tag,state.written,bank.h);
        }finally{ctx.gpu.pool.end();}
      });
    }
    if(state.written!==bank.h)throw Error('Incomplete Mini2-P MLP');
    ctx.proof.blocks++;
  }finally{
    state.carry?.release();
    await source.release();
  }
}
