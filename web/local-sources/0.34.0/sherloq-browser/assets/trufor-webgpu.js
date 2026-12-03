import {createToolClient} from './tool-client.js?v=0.34.0';

export const isTruForWebGPU = operation =>
 operation === 'm2.trufor-v3' || operation === 'm2.trufor-mini2p';

export async function createTruForWorkspaceClient(operation, options, standardFactory = createToolClient) {
 if (!isTruForWebGPU(operation)) return standardFactory(options);
 const {createTruforProductClient} = await import('./trufor-product/tool-client.mjs');
 return createTruforProductClient({...options, operation});
}
