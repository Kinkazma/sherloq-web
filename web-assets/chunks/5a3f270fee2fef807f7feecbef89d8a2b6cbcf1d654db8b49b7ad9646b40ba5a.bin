import {queryCount} from './banks.mjs';
import {writeMlp} from './mlp.mjs';

async function queries(ctx,tag,bank,stage,kv,x,slab,base,top,end){
  const {gpu,proof}=ctx,{w,c,h}=bank,count=(end-top)*w;
  const limit=ctx.pacing.limit(stage,count);
  let input,n=0,q=0,index=0,before,sliced,startQuery;
  try{
    for(;q<count;){
      index++;
      startQuery=top*w+q;
      n=queryCount(count-q,limit);
      before=gpu.ledger.cooperativeCalls??0;
      sliced=gpu.ledger.slicedCalls??0;
      if(input?.size!==n*c){
        gpu.drop(input);
        gpu.releaseScratch();
        input=gpu.stripTensor('query',[1,n,c]);
      }
      gpu.device.queue.writeBuffer(input.gpuBuffer,0,x.subarray(q*c,(q+n)*c));
      const start=performance.now();
      const [a]=await gpu.run('attn.'+tag,input,...kv);
      if(a.size!==n*c)throw Error('Unexpected V3 query result');
      const cmd=gpu.device.createCommandEncoder();
      cmd.copyBufferToBuffer(a.gpuBuffer,0,slab.gpuBuffer,((top-base)*w+q)*c*4,n*c*4);
      await gpu.submit(cmd);
      ctx.pacing.observe(stage,n,performance.now()-start);
      if(ctx.pacing.slow)gpu.ledger.slowAttention=true;
      gpu.drop(a);
      proof.queryCalls++;
      proof.pairs+=n*stage.keys*stage.heads;
      q+=n;
      ctx.progress('attention',tag,top*w+q,h*w);
    }
  }catch(error){
    if(error instanceof Error&&Object.isExtensible(error)){
      const kernel=gpu.ledger.cooperativeCalls>before?'cooperative':'unconfirmed';
      error.details={...error.details,stripTop:top,queryIndex:index,queryStart:startQuery,
        queryCount:n,keyCount:stage.keys,attentionKernel:kernel,
        currentSliceCount:gpu.ledger.slicedCalls>sliced?gpu.ledger.sliceCount:0};
    }
    throw error;
  }finally{
    gpu.returnTensor('query',input);
    gpu.releaseScratch();
  }
}

// The overlap is tiny compared with the source bank. Only the last two
// post-attention rows are needed to complete the delayed depthwise output.
async function overlap(ctx,slab,rows,stride){
  const count=rows*stride;
  const release=ctx.budget.reserve(count*4);
  try{
    const data=new Float32Array(count);
    await ctx.gpu.read(slab,a=>data.set(a),slab.size-count,count);
    return {data,release};
  }catch(e){release();throw e;}
}

export async function attentionStrip(ctx,tag,bank,stage,kv,state,end){
  const {gpu}=ctx,{w,c,h,stride}=bank,{written,top,carry}=state;
  const base=Math.max(0,top-2),until=end===h?end:end-1;
  const slab=gpu.stripTensor('attention',[1,end-base,w,c]);
  if(top>base){
    if(carry?.data.length!==(top-base)*stride)throw Error('Invalid V3 halo');
    gpu.device.queue.writeBuffer(slab.gpuBuffer,0,carry.data);
  }
  // The window owns a leased copy. After the last query, reuse it to stage
  // every MLP substrip. No source value changes before all readbacks succeed.
  const window=await bank.borrow(written,end-written,gpu.pool);
  let next;
  try{
    const x=window.data.subarray((top-written)*stride);
    if(kv.expand)await kv.expand(x,slab,base,top,end);
    else await queries(ctx,tag,bank,stage,kv,x,slab,base,top,end);
    const out=window.data.subarray(0,(until-written)*stride);
    if(out.length)await writeMlp(ctx,tag,bank,slab,base,end,written,until,out);
    if(end<h)next=await overlap(ctx,slab,Math.min(2,end),stride);
    gpu.returnTensor('attention',slab);
    await ctx.publish();
    if(out.length)await bank.write(written,out);
    carry?.release();
    Object.assign(state,{top:end,written:until,carry:next});
    next=undefined;
  }finally{
    next?.release();
    window.release();
  }
}
