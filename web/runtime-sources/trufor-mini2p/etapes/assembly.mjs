// ORT Web 1.30.0 uses the input pointer directly when the model is a view
// of HEAPU8. It frees that pointer in finally. See the pinned JS runtime in
// recette_flux.py. All fragment creations in this dedicated host are serial.
export async function assemble(heap,bytes,budget,stats,fill,create){
  if(!heap){
    // Bootstrap: the first session initializes the Wasm module.
    const release=budget.reserve(bytes);
    try{
      const data=new Uint8Array(bytes);
      await fill(data);
      stats.stagedFragmentBytes+=bytes;
      return await create(data);
    }finally{release();}
  }

  // heap growth is budgeted by initialV3/growV3. _malloc may grow and
  // replace the view, so obtain it afterwards. No full-size JS staging.
  const ptr=heap._malloc(bytes);
  if(!ptr)throw Error('V3 fragment allocation failed');
  const free=heap._free;
  let owned=true;
  try{
    const view=heap.HEAPU8.subarray(ptr,ptr+bytes);
    if(view.byteLength!==bytes)throw Error('Invalid V3 heap range');
    await fill(view);
    if(view.buffer!==heap.HEAPU8.buffer)throw Error('V3 heap changed while reading a fragment');
    // Release locally only on a failure before ORT takes ownership. Observe
    // this instance for the duration of create, never the global prototype.
    heap._free=p=>{
      if(p===ptr)owned=false;
      return free(p);
    };
    const session=await create(view);
    if(owned){
      await session.release();
      throw Error('V3 model ownership contract changed');
    }
    stats.directFragments++;
    stats.directFragmentBytes+=bytes;
    return session;
  }finally{
    heap._free=free;
    if(owned)free(ptr);
  }
}
