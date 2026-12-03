/** Bounds-only intervention for the captured native ORT WebGPU Softmax kernel.
 * Array lengths count packed elements, as does packedCols. The minimum covers
 * both input and output bindings. If bindings include allocation padding, the
 * bound may include extra complete rows in that padding; it never admits a row
 * extending outside either binding. Valid rows and numerical operations remain
 * unchanged. The condition is workgroup-uniform before every barrier.
 */
export function installSoftmaxBoundsFix() {
  if(globalThis.__truforSoftmaxBoundsFix)return globalThis.__truforSoftmaxBoundsFix;
  const status={version:'ort-webgpu-1.30.0-softmax-binding-bound-v1',patchedShaders:0,alreadyBoundedShaders:0,variants:[]};
  const pending=[];
  globalThis.__truforSoftmaxBoundsPending=pending;
  const digest=async source=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(source))),x=>x.toString(16).padStart(2,'0')).join('');
  const original=GPUDevice.prototype.createShaderModule;
  GPUDevice.prototype.createShaderModule=function(descriptor){
    if(descriptor.label!=='Softmax')return original.call(this,descriptor);
    const source=descriptor.code;
    if(source.includes('let trufor_softmax_safe_rows = ')){
      status.alreadyBoundedShaders++;return original.call(this,descriptor);
    }
    const anchor='  let row = gindex / wg;\n';
    const wg=source.match(/const workgroup_size_x: u32 = (\d+);/);
    const division=source.match(/const wg = (\d+);/);
    const input=source.match(/@group\(0\) @binding\(0\) var<storage, read> x: array<(f32|vec[24]<f32>)>;/);
    const output=source.match(/@group\(0\) @binding\(1\) var<storage, read_write> result: array<(f32|vec[24]<f32>)>;/);
    if(source.split(anchor).length!==2 || !wg || !division || wg[1]!==division[1]
      || !source.includes('const workgroup_size_y: u32 = 1;')
      || !source.includes('const workgroup_size_z: u32 = 1;')
      || !source.includes('packedCols: i32') || !input || !output || input[1]!==output[1]
      || !source.includes('let index = row * row_stride + col;')
      || !source.includes('return x[index];') || !source.includes('result[index] = value;')
      || !source.includes('let cols = uniforms.packedCols;')
      || !source.includes('let row_stride : i32 = uniforms.packedCols;')
      || source.indexOf('workgroupBarrier();')<source.indexOf(anchor)){
      throw Error('Unrecognized native Softmax shader; bounds intervention refused.');
    }
    const guard='  if (uniforms.packedCols <= 0) { return; }\n'
      +'  let trufor_softmax_safe_rows = min(arrayLength(&x), arrayLength(&result)) / u32(uniforms.packedCols);\n'
      +'  if (workgroup_idx >= trufor_softmax_safe_rows) { return; }\n';
    const guarded=source.replace(anchor,anchor+guard);
    status.patchedShaders++;
    pending.push(Promise.all([digest(source),digest(guarded)]).then(([sha256Before,sha256After])=>{
      const previous=status.variants.find(v=>v.sha256Before===sha256Before);
      if(previous)previous.compilations++;
      else status.variants.push({label:'Softmax',sha256Before,sha256After,packedType:input[1],workgroupSize:Number(wg[1]),compilations:1});
    }));
    return original.call(this,{...descriptor,code:guarded});
  };
  globalThis.__truforSoftmaxBoundsFix=status;
  return status;
}

export async function stats(){
  await Promise.all(globalThis.__truforSoftmaxBoundsPending??[]);
  return structuredClone(globalThis.__truforSoftmaxBoundsFix??{installed:false});
}

export const softmaxBoundsInstallerSource='('+installSoftmaxBoundsFix.toString()+')();';
