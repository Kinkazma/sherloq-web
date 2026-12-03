/** Guard excess dispatch groups in the pinned ORT WebGPU LayerNorm shader.
 * The WGSL workgroup index is uniform: the return occurs before every barrier.
 * No valid normalization row, coefficient or numerical operation is changed.
 */
export function installLayerNormBoundsFix() {
  if (globalThis.__truforLayerNormBoundsFix) return globalThis.__truforLayerNormBoundsFix;
  const status = {version:'ort-webgpu-1.30.0-layernorm-workgroup-bound-v1',patchedShaders:0,alreadyBoundedShaders:0,guardCount:0,variants:[]};
  const pending=[];
  globalThis.__truforLayerNormBoundsPending=pending;
  const digest=async source=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(source))),x=>x.toString(16).padStart(2,'0')).join('');
  const prototype = GPUDevice.prototype;
  const original = prototype.createShaderModule;
  prototype.createShaderModule = function (descriptor) {
    if (descriptor.label !== 'LayerNorm') return original.call(this, descriptor);
    const source = descriptor.code;
    if (source.includes('if (workgroup_idx >= uniforms.norm_count)')) {
      status.alreadyBoundedShaders++;
      return original.call(this,descriptor);
    }
    const anchor = 'let iy = global_idx / workgroup_size_x;\n';
    if (source.split(anchor).length !== 2 || !source.includes('norm_count: u32,')
        || !source.includes('let offset = ix * stride + iy * norm_size_vectorized;')
        || source.split('norm_count').length !== 2) {
      throw Error('Unrecognized LayerNorm shader; bounds fix cannot be applied safely.');
    }
    const guarded = source.replace(anchor,anchor+'if (workgroup_idx >= uniforms.norm_count) { return; }\n');
    status.patchedShaders++;
    status.guardCount++;
    pending.push(Promise.all([digest(source),digest(guarded)]).then(([sha256Before,sha256After])=>{
      const previous=status.variants.find(x=>x.sha256Before===sha256Before);
      if(previous)previous.compilations++;
      else status.variants.push({label:'LayerNorm',sha256Before,sha256After,insertedGuards:1,compilations:1});
    }));
    return original.call(this,{...descriptor,code:guarded});
  };
  globalThis.__truforLayerNormBoundsFix=status;
  return status;
}

export const installShaderBounds=installLayerNormBoundsFix;
export async function stats() {
  await Promise.all(globalThis.__truforLayerNormBoundsPending??[]);
  return structuredClone(globalThis.__truforLayerNormBoundsFix??{installed:false});
}

export const layerNormBoundsInstallerSource = '('+installLayerNormBoundsFix.toString()+')();';
