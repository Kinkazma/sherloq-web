// A long attention pass can outlive the credit used to size its first strip.
// Recheck at the FFN boundary. Allow 16C for storage and C for headroom.
// On Chromium the observed requests include 3 x 4C and 4 x C. Other
// providers can differ. The allocator checks each actual reservation.
export async function writeMlp(ctx,tag,bank,slab,base,end,first,until,staging){
  const {gpu,stores}=ctx,{stride,w,c}=bank;
  await gpu.prepare('mlp.'+tag);
  const required=17*slab.size*4;
  // Avoid migrating an entire bank for an oversized transient. ctx.rows()
  // will request a spill only if even the minimal substrip cannot fit.
  async function apply(input,top,start,stop){
    const [out]=await gpu.run('mlp.'+tag,input);
    if(out.size!==input.size)throw Error('Invalid V3 MLP shape');
    await gpu.read(out,a=>staging.set(a,(start-first)*stride),(start-top)*stride,(stop-start)*stride);
    gpu.drop(out);
  }
  if(stores.free()>=required)return apply(slab,base,first,until);
  if(gpu.trimAttention){
    // The charge of a warm, matching set is already included in free().
    // Count only idle, confirmed storage of the matching extent. Never
    // release the very buffers we are about to request to pass this check.
    const ready=gpu.layerReady(slab.size);
    if(stores.free()+ready>=required)return apply(slab,base,first,until);
    gpu.trimAttention();
    if(stores.free()+ready>=required)return apply(slab,base,first,until);
    gpu.trimIntermediates();
    if(stores.free()>=required)return apply(slab,base,first,until);
  }

  // Keep the completed attention values. Each smaller depthwise convolution
  // sees the neighbouring real rows; only its interior is committed.
  for(let y=first;y<until;){
    let n;
    try{n=await ctx.rows(stride,{copies:18,halo:2});}
    catch(error){
      if(error?.code==='MEMORY_LIMIT')error.details={...error.details,
        stage:'trufor-mlp-admission',allocationKind:'gpu'};
      throw error;
    }
    const stop=Math.min(until,y+n),top=Math.max(y-1,base),bottom=Math.min(end,stop+1);
    const part=gpu.tensor([1,bottom-top,w,c]);
    try{
      const cmd=gpu.device.createCommandEncoder();
      cmd.copyBufferToBuffer(slab.gpuBuffer,(top-base)*stride*4,part.gpuBuffer,0,part.size*4);
      await gpu.submit(cmd);
      await apply(part,top,y,stop);
      ctx.proof.mlpSubstrips=(ctx.proof.mlpSubstrips??0)+1;
    }finally{gpu.drop(part);}
    y=stop;
  }
}
