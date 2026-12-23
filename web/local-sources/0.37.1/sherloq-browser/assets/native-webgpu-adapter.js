import { checkAbort, EngineError } from './unified-engine/src/errors.js';

/**
 * Ask for a hardware adapter in the worker that will use it. The browser may
 * offer an adapter through its default selection even if it cannot honor the
 * performance preference.
 */
export async function requestNativeWebGpuAdapter({ signal } = {}) {
  const gpu = globalThis.navigator?.gpu;
  const attempts = [];
  let cause;
  checkAbort(signal);

  if (typeof gpu?.requestAdapter === 'function') {
    for (const preference of ['high-performance', 'default']) {
      let adapter;
      try {
        adapter = await gpu.requestAdapter(preference === 'default' ? undefined : { powerPreference: preference });
      } catch (error) {
        cause = error;
        attempts.push({ preference, outcome: 'request-failed', message: error?.message ?? String(error) });
        checkAbort(signal);
        continue;
      }

      checkAbort(signal);
      if (adapter && !(adapter.info?.isFallbackAdapter ?? adapter.isFallbackAdapter)) return adapter;
      attempts.push({ preference, outcome: adapter ? 'software-adapter' : 'no-adapter' });
    }
  }

  throw new EngineError('GPU_UNAVAILABLE', 'The browser did not provide a native WebGPU adapter.', {
    cause,
    details: { webgpuAdapter: { available: typeof gpu?.requestAdapter === 'function', attempts } },
  });
}
