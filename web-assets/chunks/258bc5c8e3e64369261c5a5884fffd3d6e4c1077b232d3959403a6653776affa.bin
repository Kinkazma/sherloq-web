import {cooperative} from './collective.mjs';

// Bound work per threadgroup, independently of the outer query batch.
// The controlled tablet probe used 16 successive dispatches for 912 packets.
// A loss observed during cooperative attention halves that span once more.
export function sliceCount(length,limited,replay=false){
  if(!limited&&!replay)return 1;
  const target=replay?1024:2048;
  let count=1;
  while(count*target<length&&count<64)count*=2;
  return count;
}

export function attentionLost(d){
  return !!(d?.deviceLost&&d.attentionKernel==='cooperative'&&d.scopeOom!=='error'&&
    d.scopeValidation!=='error'&&!['GPUValidationError','GPUOutOfMemoryError'].includes(d.gpuUncaptured)&&
    !['memory','connection'].includes(d.gpuErrorKind));
}

export async function prepareSlices(gpu,inputs,count){
  const {device,ledger,pipelines,pool,alloc,retire}=gpu;
  const heads=inputs[1].dims[1],size=inputs[0].dims[1]*heads*8*8;
  const name='V3 attention '+heads+' x '+count;
  let pipeline=pipelines.get(name);
  if(!pipeline){
    const code=cooperative(heads===1?48:64,heads,8,true,count);
    const module=device.createShaderModule({label:name,code});
    pipeline=await device.createComputePipelineAsync({layout:'auto',label:name,compute:{module,entryPoint:'main'}});
    pipelines.set(name,pipeline);
  }
  // Reuse only after the provider's submission has returned. Each first
  // dispatch overwrites all valid elements before subsequent reads.
  const buffer=pool.take('scalars',size,'states',()=>alloc(size,GPUBufferUsage.STORAGE));
  ledger.slicePeakBytes=Math.max(ledger.slicePeakBytes??0,size);
  return {
    dispatch(pass,entries,x){
      const layout=pipeline.getBindGroupLayout(0);
      const group=device.createBindGroup({layout,entries:[...entries,{binding:5,resource:{buffer,size}}]});
      pass.setPipeline(pipeline);
      pass.setBindGroup(0,group);
      // The Z extent encodes the immutable part index. Extra workgroups
      // exit uniformly before any barrier. No per-part writes or fences.
      for(let part=0;part<count;part++)pass.dispatchWorkgroups(x,1,8+part);
      ledger.slicedCalls=(ledger.slicedCalls??0)+1;
      ledger.sliceDispatches=(ledger.sliceDispatches??0)+count;
      ledger.sliceCount=count;
    },
    release(){pool.give('scalars',buffer,buffer.size,'states',retire);}
  };
}
