import { requestNativeWebGpuAdapter } from '../native-webgpu-adapter.js';
import {installShaderBounds, stats as shaderBoundsStats} from './layernorm-bounds-fix.mjs';
installShaderBounds();
/** ONNX executor following the original M2 Noiseprint calculation within the worker. */
import * as ort from './ort/ort.webgpu.min.mjs';

const INPUTS = ['rgb', 'attested_npp'];
const OUTPUTS = ['map', 'confidence', 'score', 'noiseprint_pp'];
const sessions = new WeakSet();
const DIAGNOSTIC_OUTPUTS = [...OUTPUTS, 'neuron333_activation'];
export const diagnosticGraphSha256 = '1066a2cfc449ce1623ea84c914fcaa8c2f1314dbc198312108baa9ed97b461c0';

// Axis 1 of /localization/5/Relu_output_0. Band 5, lane 13 (zero-based).
// Bind a single Gather to the verified Mini 2P graph in the same allocation.
const BRANCH = Uint8Array.from(atob(
  'ClYKHS9sb2NhbGl6YXRpb24vNS9SZWx1X291dHB1dF8wCgpzcTMzM2luZGV4EhRuZXVyb24zMzNfYWN0aXZhdGlvbiIGR2F0aGVy' +
  'KgsKBGF4aXMYAaABAioTCAEQBzoBDUIKc3EzMzNpbmRleGIqChRuZXVyb24zMzNfYWN0aXZhdGlvbhISChAIARIMCgIIAQoCCAEKAAoA'
), c => c.charCodeAt(0));
const SOURCE_BYTES = 264912034;
async function openDiagnosticSession(url,settings,budget,signal){
  const release=budget?.reserve(SOURCE_BYTES+BRANCH.length);
  let verifier,incremental;
  try{
    if(budget&&budget.limit-budget.total()<SOURCE_BYTES){
      // The pinned mobile verifier uses two 64 KiB WASM pages. It avoids
      // a second model-sized allocation for the WebCrypto input snapshot.
      verifier=budget.reserve(2*65536);
      const {createSHA256}=await import('../unified-engine/vendor/hash-wasm/hashes.js');
      incremental=(await createSHA256()).init();
    }
    const graphBytes=new Uint8Array(SOURCE_BYTES+BRANCH.length);
    const response=await fetch(url,{signal});
    if(!response.ok||!response.body)throw Error('Mini2-P graph unavailable');
    const reader=response.body.getReader();
    let n=0,done=false;
    try{
      for(;;){
        signal?.throwIfAborted();
        const item=await reader.read();
        if(item.done){done=true;break;}
        if(item.value.byteLength>SOURCE_BYTES-n)throw Error('Oversized Mini2-P graph');
        graphBytes.set(item.value,n);
        incremental?.update(item.value);
        n+=item.value.byteLength;
      }
    }finally{
      if(!done)await reader.cancel().catch(()=>{});
      reader.releaseLock();
    }
    if(n!==SOURCE_BYTES)throw Error('Truncated Mini2-P graph');
    let graphDigest;
    if(incremental){
      graphDigest=incremental.digest('hex');
    }else{
      const copy=budget?.reserve(n);
      try{
        const source=graphBytes.subarray(0,n);
        graphDigest=[...new Uint8Array(await crypto.subtle.digest('SHA-256',source))].map(x=>x.toString(16).padStart(2,'0')).join('');
      }finally{copy?.();}
    }
    if(graphDigest!=="3e714a99de68800423631aa4ae72f905784caa079ac89341491b6f0ef4564733")throw Error('Mini2-P graph digest mismatch');
    signal?.throwIfAborted();
    const end=n-23; // ModelProto ends with two opsets after its GraphProto.
    graphBytes.copyWithin(end+BRANCH.length,end,n);
    graphBytes.set(BRANCH,end);
    graphBytes.set([0x8d,0xfa,0xa8,0x7e],19); // varint(264911988 + 153)
    return await ort.InferenceSession.create(graphBytes,settings);
  }finally{verifier?.();release?.();}
}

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
    session=await openDiagnosticSession(url,settings,budget,signal);
  }
  // The legacy direct runParts API retains its four-output contract.
  // The product's streamed mobile analysis uses etapes/mobile.mjs instead.
  const names=phone?OUTPUTS:DIAGNOSTIC_OUTPUTS;
  if (session.inputNames.length !== INPUTS.length || INPUTS.some(name => !session.inputNames.includes(name))
      || session.outputNames.length !== names.length || names.some(name => !session.outputNames.includes(name))) {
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
    for (const name of session.runParts?OUTPUTS:DIAGNOSTIC_OUTPUTS) {
      const value = result[name];
      const array = await value.getData();
      const diagnostic=name==='neuron333_activation';
      const shape=diagnostic?[1,1,Math.ceil(h/4),Math.ceil(w/4)]:name==='score'?[1]:[h,w];
      if(!matches(value,shape)||array.some(x=>!Number.isFinite(x)||(diagnostic&&x<0)))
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
