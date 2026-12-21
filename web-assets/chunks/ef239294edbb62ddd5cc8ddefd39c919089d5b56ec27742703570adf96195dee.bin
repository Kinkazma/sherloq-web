import {openDiagnosticGraph,diagnosticGraphBytes} from './channel333.mjs';
import { requestNativeWebGpuAdapter } from '../native-webgpu-adapter.js';
/** ONNX executor following the original M2 Noiseprint calculation within the worker. */
import * as ort from './ort/ort.webgpu.min.mjs';

const INPUTS = ['rgb', 'attested_npp'];
const OUTPUTS = ['map', 'confidence', 'score', 'noiseprint_pp', 'neuron333_activation'];
const sessions = new WeakSet();
const tabletRuns = new WeakMap();
const sessionBounds = new WeakMap();

export function supportsNative(height, width) {
  return Number.isInteger(height) && Number.isInteger(width)
    && height >= 29 && width >= 29 && Number.isSafeInteger(12 * height * width);
}

export function sessionKey(height, width) {
  return supportsNative(height, width) ? 'trufor-external-m2-noiseprint-v1' : null;
}

export function prepareRgb(rgb, height, width) {
  if (!supportsNative(height, width) || !(rgb instanceof Uint8Array) || rgb.length !== 3 * width * height)
    throw new RangeError('exact native RGB8 input required');
  const n = height * width;
  const packed = new Float32Array(rgb.length);
  for (let i = 0; i < n; ++i) {
    packed[i] = rgb[3 * i] / 256;
    packed[n + i] = rgb[3 * i + 1] / 256;
    packed[2 * n + i] = rgb[3 * i + 2] / 256;
  }
  return new ort.Tensor('float32', packed, [1, 3, height, width]);
}

export function prepareNoise(residual, height, width) {
  if (!supportsNative(height, width) || !(residual instanceof Float32Array)
      || residual.length !== width * height || residual.some(x => !Number.isFinite(x)))
    throw new RangeError('finite full-resolution Float32 Noiseprint++ required');
  return new ort.Tensor('float32', residual, [1, 1, height, width]);
}

export async function openSingleGraph({ tablet=false, budget, provider = 'webgpu', strict = false, shape, graphURL, graphSha256, guardProfile } = {}) {
  if (!Array.isArray(shape) || shape.length !== 2 || !supportsNative(...shape) || provider !== 'webgpu')
    throw new RangeError('invalid hybrid provider or native input geometry');
  if (!['v1','v2'].includes(guardProfile) || !/^[a-f0-9]{64}$/.test(graphSha256)) throw Error('V3 runtime identity missing');
  const bounds = await import(guardProfile === 'v1' ? './layernorm-bounds-fix.mjs' : './shader-bounds-v2.mjs');
  bounds.installShaderBounds();
  globalThis.__m3MaximumWasmPages = 32768;
  const wasm = new URL('./ort/ort-wasm-simd-threaded.asyncify.wasm', import.meta.url).href;
  const mjs = new URL(tablet?'./ort/factory.tablet.mjs':'./ort/factory.asyncify.mjs', import.meta.url).href;
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.proxy = false;
  ort.env.wasm.wasmPaths = {mjs, wasm};
  let adapterInfo = null;
  if (provider === 'webgpu') {
    const adapter = await requestNativeWebGpuAdapter();
    ort.env.webgpu.adapter = adapter;
    adapterInfo = {vendor:adapter.info?.vendor, architecture:adapter.info?.architecture,
      isFallbackAdapter:adapter.info?.isFallbackAdapter ?? adapter.isFallbackAdapter,
      maxBufferSize:adapter.limits.maxBufferSize,
      maxStorageBufferBindingSize:adapter.limits.maxStorageBufferBindingSize};
  }
  const wasmAsset = await fetch(wasm);
  if (!wasmAsset.ok) throw new Error('required local ONNX WebAssembly missing');
  ort.env.wasm.wasmBinary = await wasmAsset.arrayBuffer();
  const url = new URL(graphURL ?? './graph-dynamic.onnx', import.meta.url);
  if (url.origin !== new URL(import.meta.url).origin) throw new Error('the hybrid graph must be local');
  const settings = {executionProviders:[provider], graphOptimizationLevel:'all'};
  if (provider === 'webgpu' && strict) settings.extra = {session:{disable_cpu_ep_fallback:'1'}};
  const start = performance.now();
  const source=tablet?budget.reserve(diagnosticGraphBytes):null;
  let session,verifiedSha256;
  try {
  const graphResponse = await fetch(url);
  if (!graphResponse.ok) throw Error('The pinned V3 graph is unavailable');
  const opened = await openDiagnosticGraph(graphResponse, graphSha256,tablet?budget:undefined);
  const graphBytes=opened.graphBytes;
  verifiedSha256=opened.verifiedSha256;
  const flow=tablet?await import('./ort/file.mjs'):null;
  const factory=tablet?await import('./ort/factory.tablet.mjs'):null;
  if(flow){
    try{
      flow.attach(budget,factory.heapBytes);
      session=await ort.InferenceSession.create(graphBytes,settings);
      flow.syncHeap();
    }catch(error){
      await session?.release();
      throw flow.refusal()??error;
    }
  }else session=await ort.InferenceSession.create(graphBytes, settings);
  if (session.inputNames.length !== INPUTS.length || INPUTS.some(name => !session.inputNames.includes(name))
      || session.outputNames.length !== OUTPUTS.length || OUTPUTS.some(name => !session.outputNames.includes(name))) {
    await session.release();
    throw new Error('unexpected hybrid graph I/O');
  }
  if(tablet){
    tabletRuns.set(session,{run:flow.pacedRun,heap:factory.heapBytes});
    budget.v3Measured=true;
  }
  }finally{source?.();}
  sessions.add(session);
  sessionBounds.set(session, bounds);
  return {session, adapterInfo, verifiedSha256, guardProfile, createMs:performance.now() - start, version:ort.env.versions.web};
}

function matches(value, shape) {
  return value?.type === 'float32' && value.dims.length === shape.length
    && value.dims.every((extent, i) => extent === shape[i]);
}

export async function runOnceWithNoise(session, rgb, npp, reserveCopies) {
  const [, , h, w] = rgb.dims;
  if (!sessions.has(session) || !supportsNative(h,w) || !matches(rgb,[1,3,h,w]) || !matches(npp,[1,1,h,w]))
    throw new RangeError('input disagrees with the hybrid native geometry');
  const route=tabletRuns.get(session);
  const v3Queue=route?{}:null;
  const result = route
    ? await route.run(session,{rgb,attested_npp:npp},ort.env.webgpu.device,v3Queue)
    : await session.run({rgb, attested_npp:npp});
  try {
    reserveCopies?.();
    const output = {};
    for (const name of OUTPUTS) {
      const value = result[name];
      const array = await value.getData();
      const diagnostic = name === 'neuron333_activation';
      const shape = diagnostic ? [1, 1, Math.ceil(h / 4), Math.ceil(w / 4)] : name === 'score' ? [1] : [h,w];
      if (!matches(value, shape) || array.some(x => !Number.isFinite(x) || (diagnostic && x < 0)))
        throw new Error('invalid native hybrid output '+name);
      output[name] = new Float32Array(array);
    }
    const source = new Uint32Array(npp.data.buffer, npp.data.byteOffset, npp.data.length);
    const returned = new Uint32Array(output.noiseprint_pp.buffer);
    if (returned.some((value, i) => value !== source[i]))
      throw new Error('hybrid result did not preserve the supplied Noiseprint bits');
    if(route)output.v3Queue={...v3Queue,wasmHeapBytes:route.heap()};
    output.shaderBounds = await sessionBounds.get(session).stats();
    return output;
  } finally {
    for (const value of Object.values(result)) value.dispose();
  }
}
