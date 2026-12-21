// Schedule only. The worker still admits every allocation against the
// shared credit. No device name, form factor or pixel ceiling is involved.
export function projection({width,height},demand){
  const grid=Math.ceil(width/4)*Math.ceil(height/4);
  const expansion=grid*64*4*4; // stage one MLP, FP32
  // demand already covers the warm 1000² control, native I/O and fields.
  // At least the input and output of the expanded depthwise convolution
  // coexist. Count only the increase since the control.
  const extra=2*Math.max(0,expansion-62500*64*4*4);
  return {expansion,workingBytes:demand+extra};
}

export function routing(demand,adapter){
  let binding;
  return async function select(surface,credit){
    const {expansion,workingBytes}=projection(surface,demand(surface));
    if(workingBytes>credit)return 'stream';
    // The guaranteed WebGPU storage binding size already covers small
    // inputs. Only query the adapter if its actual limit can change policy.
    if(expansion>128*1024**2){
      if(binding===undefined){
        const {limits}=await adapter();
        binding=Math.min(limits.maxStorageBufferBindingSize,limits.maxBufferSize);
      }
      if(expansion>binding)return 'stream';
    }
    return 'single';
  };
}

// Only a failed inference invalidates the native host. A display, source
// admission or unrelated client error must not retire a valid result.
export function protectSession(worker){
  const failed=new WeakSet();
  return {...worker,
    async analyzeBlob(...args){
      try{return await worker.analyzeBlob(...args);}
      catch(error){
        if(error instanceof Error)failed.add(error);
        throw error;
      }
    },
    retireFailedRun:error=>failed.has(error)
  };
}
