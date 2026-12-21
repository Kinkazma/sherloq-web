import { requestNativeWebGpuAdapter } from '../native-webgpu-adapter.js';
import {installShaderBounds, stats as shaderBoundsStats} from './layernorm-bounds-fix.mjs';
installShaderBounds();
/** ONNX executor following the original M2 Noiseprint calculation within the worker. */
import * as ort from './ort/ort.webgpu.min.mjs';

const INPUTS = ['rgb', 'attested_npp'];
const OUTPUTS = ['map', 'confidence', 'score', 'noiseprint_pp'];
const sessions = new WeakSet();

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

export async function openSingleGraph({ provider = 'webgpu', strict = false, shape, graphURL, phone=false, budget, signal, onProgress } = {}) {
  if (!Array.isArray(shape) || shape.length !== 2 || !supportsNative(...shape) || !['webgpu','wasm'].includes(provider))
    throw new RangeError('invalid hybrid provider or native input geometry');
  globalThis.__m3MaximumWasmPages = 32768;
  const wasm = new URL('./ort/ort-wasm-simd-threaded.asyncify.wasm', import.meta.url).href;
  const mjs = new URL(phone?'./ort/factory.phone.mjs':'./ort/factory.asyncify.mjs', import.meta.url).href;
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
  if(!phone){
  const wasmAsset = await fetch(wasm);
  if (!wasmAsset.ok) throw new Error('required local ONNX WebAssembly missing');
  ort.env.wasm.wasmBinary = await wasmAsset.arrayBuffer();
  }
  const url = new URL(graphURL ?? './graph-dynamic.onnx', import.meta.url);
  if (url.origin !== new URL(import.meta.url).origin) throw new Error('the hybrid graph must be local');
  const settings = {executionProviders:[provider], graphOptimizationLevel:'all'};
  if (provider === 'webgpu' && strict) settings.extra = {session:{disable_cpu_ep_fallback:'1'}};
  const start = performance.now();
  let session,loader;
  if(phone){
    const {openPhone}=await import('./etapes/etapes.mjs');
    ({session,loader}=await openPhone({ort,url,settings,bytes:264912034,
      digest:'3e714a99de68800423631aa4ae72f905784caa079ac89341491b6f0ef4564733',budget,signal,onProgress}));
  }else{
  const graphResponse=await fetch(url);
  if(!graphResponse.ok)throw Error('Mini2-P graph unavailable');
  const graphBytes=await graphResponse.arrayBuffer();
  const graphDigest=[...new Uint8Array(await crypto.subtle.digest('SHA-256',graphBytes))].map(x=>x.toString(16).padStart(2,'0')).join('');
  if(graphDigest!=="3e714a99de68800423631aa4ae72f905784caa079ac89341491b6f0ef4564733")throw Error('Mini2-P graph digest mismatch');
  session = await ort.InferenceSession.create(graphBytes, settings);
  }
  if (session.inputNames.length !== INPUTS.length || INPUTS.some(name => !session.inputNames.includes(name))
      || session.outputNames.length !== OUTPUTS.length || OUTPUTS.some(name => !session.outputNames.includes(name))) {
    await session.release();
    throw new Error('unexpected hybrid graph I/O');
  }
  sessions.add(session);
  return {session, loader, adapterInfo, createMs:performance.now() - start, version:ort.env.versions.web};
}

function matches(value, shape) {
  return value?.type === 'float32' && value.dims.length === shape.length
    && value.dims.every((extent, i) => extent === shape[i]);
}

export async function runOnceWithNoise(session, rgb, npp, command) {
  const [, , h, w] = rgb.dims;
  if (!sessions.has(session) || !supportsNative(h,w) || !matches(rgb,[1,3,h,w]) || !matches(npp,[1,1,h,w]))
    throw new RangeError('input disagrees with the hybrid native geometry');
  const feeds={rgb,attested_npp:npp};
  const result = session.runParts?await session.runParts(feeds,command):await session.run(feeds);
  try {
    const output = {};
    for (const name of OUTPUTS) {
      const value = result[name];
      const array = await value.getData();
      if (!matches(value, name === 'score' ? [1] : [h,w]) || array.some(x => !Number.isFinite(x)))
        throw new Error('invalid native hybrid output '+name);
      output[name] = new Float32Array(array);
    }
    const source = new Uint32Array(npp.data.buffer, npp.data.byteOffset, npp.data.length);
    const returned = new Uint32Array(output.noiseprint_pp.buffer);
    if (returned.some((value, i) => value !== source[i]))
      throw new Error('hybrid result did not preserve the supplied Noiseprint bits');
    output.shaderBounds = await shaderBoundsStats();
    return output;
  } finally {
    for (const value of Object.values(result)) value.dispose();
  }
}
