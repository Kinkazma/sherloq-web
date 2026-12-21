import "../../runtime-context.js?v=0.33.3";
import {requestNativeWebGpuAdapter} from '../../native-webgpu-adapter.js';

// Probe once before dividing Noiseprint into tiles. A browser can expose
// navigator.gpu without providing an adapter to the calculation workers.
export async function resolveCompositeBackend(backend,signal){
 if(backend!=='auto'&&backend!=='webgpu')return backend;
 try{await requestNativeWebGpuAdapter({signal});}
 catch(error){if(backend==='auto'&&error.code==='GPU_UNAVAILABLE')return 'cpu';throw error;}
 return backend;
}

// Scientific policy shared with the pinned native Python assets. No UI tuning.
export const COMPOSITE_STATISTICS_POLICY='covariance-floor-v1';
export const COMPOSITE_STATISTICS_REVISION='covariance-floor-v1/banked-global-scale-1';
export function compositePolicyMetadata(fields){
 return {statistics_policy:COMPOSITE_STATISTICS_POLICY,covariance_regularizations:Number(fields.covariance_regularizations?.[0]??0),pca_regularized_components:Number(fields.pca_regularized_components?.[0]??0),...(fields.covariance_reference_scale?{covariance_reference_scale:Number(fields.covariance_reference_scale[0])}:{})};
}
