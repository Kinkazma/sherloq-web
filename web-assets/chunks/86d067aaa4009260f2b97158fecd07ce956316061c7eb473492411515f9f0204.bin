// The only spatial operator in these MLPs is a 3x3 depthwise convolution.
// Keep one real row on either side. Outer boundaries use the model's padding.
export function rowLimit(width,channels,free,maxBinding){
  const row=width*channels*4;
  // Bound both the fourfold expansion and the combined live buffers.
  const window=Math.min(Math.floor(free/(6*32*row)),Math.floor(maxBinding/(4*row)));
  return Math.max(1,window-2);
}

// Only private CPU results returned by this ORT build and our stitched output.
// Never pass an input, a slice, a weight, a borrowed or a published tensor.
export function retireOutput(tensor){
  if(!tensor)return;
  const view=tensor.data;
  tensor.dispose();
  const buffer=view.buffer;
  if(view.byteOffset===0&&view.byteLength===buffer.byteLength&&buffer.byteLength>=65536
    &&typeof buffer.transfer==='function')buffer.transfer(0);
}

export async function byRows(ort,run,contract,args,budget,signal,counts){
  const [x,h,w,y]=contract;
  const input=args[x],height=Number(args[h].data[0]),width=Number(args[w].data[0]);
  const channels=input.dims[2],stride=width*channels;
  if(input.type!=='float32'||input.dims[0]!==1||input.dims[1]!==width*height||
     !Number.isSafeInteger(height)||!Number.isSafeInteger(width)||height<1||width<1||channels!==64)
    throw Error('Wrong Mini2-P MLP input');
  const reserve=budget.reserve(input.data.byteLength);
  try{
    const rows=rowLimit(width,channels,budget.limit-budget.total(),
      ort.env.webgpu.device.limits.maxStorageBufferBindingSize);
    if(height<=rows)return await run(args);
    const target=new Float32Array(input.size);
    for(let top=0;top<height;top+=rows){
      signal?.throwIfAborted();
      const until=Math.min(height,top+rows),start=Math.max(0,top-1),end=Math.min(height,until+1);
      const n=end-start;
      const slice=new ort.Tensor('float32',input.data.subarray(start*stride,end*stride),[1,n*width,channels]);
      const size=new ort.Tensor('int64',BigInt64Array.of(BigInt(n)),[]);
      let result;
      try{
        result=await run({[x]:slice,[h]:size,[w]:args[w]});
        const data=result[y];
        if(data.type!=='float32'||data.size!==stride*n)throw Error('Wrong Mini2-P MLP strip');
        target.set(data.data.subarray((top-start)*stride,(until-start)*stride),top*stride);
        counts.strips++;
      }finally{
        slice.dispose();
        size.dispose();
        retireOutput(result?.[y]);
      }
    }
    return {[y]:new ort.Tensor('float32',target,input.dims)};
  }finally{reserve();}
}
