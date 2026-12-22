// Fold the two rank-64 adapters into their transposed Q and V weight slices on the local GPU.
export async function foldAdapters(dev,part,buffer,original,cache){
  const read=(name,shape)=>{
    const f=part.fields['attn.qkv.'+name+'.weight'];
    if(String(f.shape)!==String(shape))throw Error('LoRA layout '+name);
    return f.offset;
  };
  const out=read('qkv',[768,2304]);
  const aq=read('linear_a_q',[768,64]),av=read('linear_a_v',[768,64]);
  const bq=read('linear_b_q',[64,768]),bv=read('linear_b_v',[64,768]);
  const key=[out,aq,av,bq,bv].join('-');
  let pipeline=cache.get(key);
  if(!pipeline){
    const code=`@group(0) @binding(0) var<storage,read_write> w:array<f32>;
    @compute @workgroup_size(8,8,1) fn main(@builtin(global_invocation_id) id:vec3u){
      let a=select(${aq}u,${av}u,id.z==1u)+id.y*64u;
      let b=select(${bq}u,${bv}u,id.z==1u)+id.x;
      let i=${out}u+id.y*2304u+id.z*1536u+id.x;
      var delta=0.0;
      for(var j=0u;j<64u;j++){delta=fma(w[a+j],w[b+j*768u],delta);}
      w[i]=w[i]+delta;
    }`;
    pipeline=await dev.createComputePipelineAsync({layout:'auto',compute:{module:dev.createShaderModule({code}),entryPoint:'main'}});
    cache.set(key,pipeline);
  }
  const encoder=dev.createCommandEncoder();
  const pass=encoder.beginComputePass();pass.setPipeline(pipeline);
  pass.setBindGroup(0,dev.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries:[{binding:0,resource:{buffer}}]}));
  pass.dispatchWorkgroups(96,96,2);pass.end();
  const sample=[[7,531,0],[221,50,1],[333,9,0],[752,666,1],[500,303,2]];
  const check=dev.createBuffer({size:sample.length*4,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST});
  try{
    const source=new Float32Array(original.buffer,original.byteOffset,original.byteLength/4);
    const targets=sample.map(([y,x,branch],j)=>{
      const offset=out+y*2304+(branch===2?768:branch*1536)+x;
      encoder.copyBufferToBuffer(buffer,offset*4,check,j*4,4);
      let value=source[offset];
      if(branch!==2)for(let k=0;k<64;k++)value+=source[(branch?av:aq)+y*64+k]*source[(branch?bv:bq)+k*768+x];
      return value;
    });
    dev.queue.submit([encoder.finish()]); await check.mapAsync(GPUMapMode.READ);
    const got=new Float32Array(check.getMappedRange());
    if(!targets.every((v,i)=>Math.abs(got[i]-v)<=2e-6*Math.max(1,Math.abs(v))))throw Error('Folded weight verification');
  }finally{check.destroy()}
}
