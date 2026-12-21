/** Guard excess dispatch groups in the pinned ORT WebGPU LayerNorm shader.
 * The WGSL workgroup index is uniform: the return occurs before every barrier.
 * No valid normalization row, coefficient or numerical operation is changed.
 */
export function installLayerNormBoundsFix() {
  if (globalThis.__truforLayerNormBoundsFix) return globalThis.__truforLayerNormBoundsFix;
  const status = {version:'ort-webgpu-1.30.0-layernorm-workgroup-bound-v1-single-row',patchedShaders:0,alreadyBoundedShaders:0,guardCount:0,variants:[]};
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
    let guarded;
    // ORT single-row kernel. Every workgroup reads the whole row. Group i
    // writes block i of the very same loop. Reject surplus blocks uniformly,
    // before any storage access and before all workgroup barriers.
    if (source.trim() === "enable subgroups;\nconst workgroup_size_x: u32 = 128;\nconst workgroup_size_y: u32 = 1;\nconst workgroup_size_z: u32 = 1;\n@group(0) @binding(0) var<storage, read> x: array<vec4<f32>>;\n@group(0) @binding(1) var<storage, read> scale: array<vec4<f32>>;\n@group(0) @binding(2) var<storage, read> bias: array<vec4<f32>>;\n@group(0) @binding(3) var<storage, read_write> y: array<vec4<f32>>;\nstruct Uniforms {\n  components: u32,\n  norm_count: u32,\n  norm_size: u32,\n  norm_size_vectorized: u32,\n  epsilon: f32\n};\n@group(0) @binding(4) var<uniform> uniforms: Uniforms;\n\nalias x_value_t = vec4<f32>;\nalias x_element_t = f32;\n\nvar<workgroup> sum_shared : array<f32, workgroup_size_x>;\nvar<workgroup> sum_squared_shared : array<f32, workgroup_size_x>;\n@compute @workgroup_size(workgroup_size_x, workgroup_size_y, workgroup_size_z)\nfn main(@builtin(global_invocation_id) global_id : vec3<u32>,\n        @builtin(workgroup_id) workgroup_id : vec3<u32>,\n        @builtin(local_invocation_index) local_idx : u32,\n        @builtin(local_invocation_id) local_id : vec3<u32>,\n        @builtin(subgroup_invocation_id) sg_id : u32,\n        @builtin(subgroup_size) sg_size : u32,\n        @builtin(num_workgroups) num_workgroups : vec3<u32>) {\n  let workgroup_idx = workgroup_id.z * num_workgroups[0] * num_workgroups[1] + workgroup_id.y * num_workgroups[0] + workgroup_id.x;\n  let global_idx = workgroup_idx * (workgroup_size_x * workgroup_size_y * workgroup_size_z) + local_idx;\n  var sum_vec4 = vec4<f32>(0);\n  var sum_squared_vec4 = vec4<f32>(0);\n  var cur_input = x_value_t(0);\n  for (var i: u32 = 0; i < uniforms.norm_size / (workgroup_size_x * 4); i++) {\n    let input_offset = i * workgroup_size_x + local_idx;\n    let input_value = x[input_offset];\n    if (i == workgroup_idx) {\n      cur_input = input_value;\n    }\n    let f32_value = vec4<f32>(input_value);\n    sum_vec4 += f32_value;\n    sum_squared_vec4 += f32_value * f32_value;\n  }\n  var sum = (sum_vec4.x + sum_vec4.y + sum_vec4.z + sum_vec4.w);\n  var sum_squared = (sum_squared_vec4.x + sum_squared_vec4.y + sum_squared_vec4.z + sum_squared_vec4.w);\n  sum_shared[local_idx] = sum;\n  sum_squared_shared[local_idx] = sum_squared;\n  workgroupBarrier();\n  var reduce_size : u32 = workgroup_size_x;\n  for (var curr_size = reduce_size >> 1;  curr_size > 0; curr_size = reduce_size >> 1) {\n    reduce_size = curr_size + (reduce_size & 1);\n    if (local_idx < curr_size) {\n      sum_shared[local_idx] += sum_shared[local_idx + reduce_size];\n      sum_squared_shared[local_idx] += sum_squared_shared[local_idx + reduce_size];\n    }\n    workgroupBarrier();\n  }\n  let mean = sum_shared[0] / f32(uniforms.norm_size);\n  let inv_std_dev = inverseSqrt(sum_squared_shared[0] / f32(uniforms.norm_size) - mean * mean + uniforms.epsilon);\n  let offset = workgroup_idx * workgroup_size_x + local_idx;\n  y[offset] = ((cur_input - x_element_t(mean) ) * x_element_t(inv_std_dev) * scale[offset] + bias[offset] );\n\n}") {
      guarded = source.replace("  var sum_vec4 = vec4<f32>(0);","  if (workgroup_idx >= uniforms.norm_size / (workgroup_size_x * 4)) { return; }\n  var sum_vec4 = vec4<f32>(0);");
    } else {
      const anchor = 'let iy = global_idx / workgroup_size_x;\n';
      if (source.split(anchor).length !== 2 || !source.includes('norm_count: u32,')
          || !source.includes('let offset = ix * stride + iy * norm_size_vectorized;')
          || source.split('norm_count').length !== 2) {
        throw Error('Unrecognized LayerNorm shader; bounds fix cannot be applied safely.');
      }
      guarded = source.replace(anchor,anchor+'if (workgroup_idx >= uniforms.norm_count) { return; }\n');
    }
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
