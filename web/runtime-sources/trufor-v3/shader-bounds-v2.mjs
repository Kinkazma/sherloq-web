/** V2 composition. The independently retained V1 LayerNorm module is unchanged.
 * Static imports keep the two transformations and their provenance separate.
 * No coefficients, graph, weights, valid rows or reduction order are changed.
 */
import {installLayerNormBoundsFix, stats as layerNormStats} from './layernorm-bounds-fix.mjs';
import {installSoftmaxBoundsFix, stats as softmaxStats} from './softmax-bounds-fix.mjs';

const version = 'ort-webgpu-1.30.0-layernorm-and-softmax-binding-bounds-v2';

export function installShaderBounds() {
  if (globalThis.__truforShaderBoundsV2) return globalThis.__truforShaderBoundsV2;
  const LayerNorm = installLayerNormBoundsFix();
  const Softmax = installSoftmaxBoundsFix();
  const status = {version, operators:{LayerNorm, Softmax}};
  globalThis.__truforShaderBoundsV2 = status;
  return status;
}

export async function stats() {
  if (!globalThis.__truforShaderBoundsV2) return {version, installed:false};
  const [LayerNorm, Softmax] = await Promise.all([layerNormStats(), softmaxStats()]);
  return {
    version,
    installed:true,
    patchedShaders:LayerNorm.patchedShaders + Softmax.patchedShaders,
    alreadyBoundedShaders:LayerNorm.alreadyBoundedShaders + Softmax.alreadyBoundedShaders,
    guardCount:LayerNorm.guardCount + 2*Softmax.patchedShaders,
    variants:[
      ...LayerNorm.variants.map(v=>({operator:'LayerNorm', ...v})),
      ...Softmax.variants.map(v=>({operator:'Softmax', insertedGuards:2, ...v})),
    ],
    operators:{LayerNorm, Softmax},
  };
}
