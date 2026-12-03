import {assertAttentionSchedule} from './geometry.mjs';
/** The real segmented Web Noiseprint++ followed by the same native monograph body. */

import {createTruforAnalyzer} from '../unified-engine/src/trufor-analyzer.js';
import {createTruforSourceRegionRouter} from '../unified-engine/src/trufor-source-region-router.js';
import {checkAbort, EngineError} from '../unified-engine/src/errors.js';
import {NeuralGraphPool} from '../unified-engine/src/neural-graph-pool.js';
import {createTemporarySession} from '../unified-engine/src/temporary-storage.js';
import {createNeuralTensor} from '../unified-engine/src/neural-tensor-store.js';
import {noiseprintPlusSurface} from '../unified-engine/src/noiseprint-plus-surface.js';
import {resolveComputeProfile} from '../unified-engine/src/profiles.js';
import * as runtime from './runtime.mjs';

function field(data, width, height, released) {
  const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  const copy = (source, target, offset, Type, signal) => {
    checkAbort(signal);
    if (released() || !(target instanceof Type) || !Number.isSafeInteger(offset)
        || offset < 0 || offset + target.length > source.length) {
      throw new RangeError('Invalid or released hybrid scientific result window');
    }
    target.set(source.subarray(offset, offset + target.length));
    return target;
  };
  return Object.freeze({
    width, height, length: data.length, channels: 1, byteLength: data.byteLength,
    storage: 'memory', elementType: 'Float32Array',
    async readInto(target, offset = 0, {signal} = {}) { return copy(data, target, offset, Float32Array, signal); },
    async readBytes(target, offset = 0, {signal} = {}) { return copy(bytes, target, offset, Uint8Array, signal); },
  });
}

function liveNoiseprint({noiseprint, budget, segments, computeProfile, resourceHints, spatialFma}) {
  if (!noiseprint?.asset?.program || noiseprint.runtime.executor !== 'noiseprint-plus') {
    throw new Error('The hybrid requires the verified original Web Noiseprint++ configuration');
  }
  const profile = resolveComputeProfile(computeProfile ?? 'aggressive', resourceHints);
  const pool = new NeuralGraphPool(budget, profile, {
    assets: {'noiseprint-plus': noiseprint.asset},
    runtimes: {wasm: noiseprint.runtime, webgpu: noiseprint.runtime},
    ...(spatialFma ? {workerFactory(url) {
      return new Worker(new URL('./noiseprint-worker.mjs', import.meta.url), {type: 'module'});
    }} : {}),
  });
  return {
    assetSha256: noiseprint.asset.sha256,
    programSha256: noiseprint.asset.program.sha256,
    async run(surface, backend, signal, onProgress) {
      const {width, height} = surface.descriptor;
      const start = performance.now();
      let store;
      let temporary;
      let opening;
      let lease;
      let poolCleared = false;
      const getTemporarySession = () => {
        opening ??= createTemporarySession({budget, signal}).then((session) => { temporary = session; return session; });
        return opening;
      };
      try {
        store = await createNeuralTensor(1, height, width, {
          budget, signal, storage: segments.storage ?? (width * height * 4 > budget.limit / 12 ? 'temporary' : 'memory'),
          getTemporarySession,
        });
        const {executions} = await noiseprintPlusSurface(surface, store, {budget, pool, backend, signal, onProgress});
        pool.clear();
        poolCleared = true;
        const nppMs = performance.now() - start;
        lease = budget.reserve(4 * width * height);
        const values = await store.readInto(new Float32Array(width * height), 0, {signal});
        await store.dispose();
        store = null;
        await temporary?.dispose();
        temporary = null;
        const copyMs = performance.now() - start - nppMs;
        const readbackLease = lease;
        lease = null;
        return {values, nppMs, copyMs, executions, release: readbackLease};
      } finally {
        try { await store?.dispose(); } finally {
          try { await temporary?.dispose(); } finally {
            lease?.();
            if (!poolCleared) pool.clear();
          }
        }
      }
    },
    clear() { pool.clear(); },
    dispose() { pool.dispose(); },
  };
}

function singleWithWebNoise(options) {
  const original = createTruforAnalyzer(options);
  const {budget, segments} = options;
  const noiseprint = liveNoiseprint(options);
  let session;
  let sessionKey;
  let active;
  let settled;
  let disposed = false;
  async function releaseSession() {
    const old = session;
    session = sessionKey = undefined;
    await old?.session.release();
  }
  return {
    async analyze(image, params = {}, call = {}) {
      const desc = image.surface?.descriptor;
      const {width, height} = desc ?? {};
      const key = runtime.sessionKey(height, width);
      if (!key || !desc || desc.format !== 'rgb8' || Object.keys(params).length || call.backend === 'wasm'
          || image.strictTruforContexts || desc.id?.startsWith('trufor-strict/')) {
        throw new EngineError('UNSUPPORTED_INPUT', 'TruFor V3 requires the full native RGB image and its dedicated WebGPU route.');
      }
      assertAttentionSchedule(height, width, options.v3);
      if (disposed || active) throw new EngineError('BUSY', 'Hybrid TruFor analyzer unavailable.');
      const control = new AbortController();
      active = control;
      let done;
      settled = new Promise((finish) => { done = finish; });
      const relay = () => control.abort();
      call.signal?.addEventListener('abort', relay, {once: true});
      if (call.signal?.aborted) relay();
      const {signal} = control;
      const start = performance.now();
      let rgb;
      let rgbTensor;
      let noiseTensor;
      let live;
      let retained;
      let scratch;
      try {
        checkAbort(signal);
        const native = width * height;
        scratch = budget.reserve(19 * native);
        retained = budget.reserve(8 * native + 8192);
        const reused = Boolean(session && sessionKey === key);
        if (!reused) {
          await releaseSession();
          session = await runtime.openSingleGraph({provider: 'webgpu', strict: false, shape: [height, width],
            graphURL: options.v3.graph.url, graphSha256: options.v3.graph.sha256, guardProfile: options.v3.guardProfile});
          sessionKey = key;
        }
        checkAbort(signal);
        live = await noiseprint.run(image.surface, call.backend ?? 'auto', signal, call.onProgress);
        checkAbort(signal);
        const afterNoise = performance.now();
        rgb = await image.surface.readWindow({x: 0, y: 0, width, height}, {signal});
        const rgbHashStart = performance.now();
        const rgb8Sha256 = [...new Uint8Array(await crypto.subtle.digest('SHA-256', rgb.pixels.data))].map(x=>x.toString(16).padStart(2,'0')).join('');
        const rgbHashMs = performance.now()-rgbHashStart;
        rgbTensor = runtime.prepareRgb(rgb.pixels.data, height, width);
        noiseTensor = runtime.prepareNoise(live.values, height, width);
        await rgb.release();
        rgb = null;
        const beforeGraph = performance.now();
        const outputs = await runtime.runOnceWithNoise(session.session, rgbTensor, noiseTensor);
        const afterGraph = performance.now();
        checkAbort(signal);
        if (!Number.isFinite(outputs.score[0]) || outputs.noiseprint_pp.length !== live.values.length) {
          throw new Error('The hybrid emitted an invalid physical Noiseprint++ shape or score');
        }
        // The shared ORT helper has checked the returned residue bit for bit.
        let released = false;
        const data = {width, height, score: outputs.score[0], segmented: true,
          metadata: {method: 'trufor', rgbDivisor: 256, imgsize: [height, width], coordinateSpace: 'source-pixels',
            attention: 'global', threshold: null, executor: 'sherloq-trufor-v3-r48-webgpu', model: options.v3.id, modelVersion: options.v3.version, graphSha256: session.verifiedSha256, guardProfile: options.v3.guardProfile},
          map: field(outputs.map, width, height, () => released),
          confidence: field(outputs.confidence, width, height, () => released),
          noiseprint_pp: field(live.values, width, height, () => released),
        };
        const releaseRetained = retained;
        const releaseLive = live.release;
        const execution = {
          rgb8Sha256, rgbHashMs, shaderBounds: outputs.shaderBounds, graphVerifiedSha256: session.verifiedSha256, sessionRuns: 1, sessionReused: reused, sessionCreateMs: reused ? 0 : session.createMs,
          noiseprint: live.executions, liveNoiseprintMs: live.nppMs, residualReadbackMs: live.copyMs,
          tensorBridgeMs: beforeGraph - afterNoise, graphAndReturnMs: afterGraph - beforeGraph,
          totalMs: performance.now() - start, outputResidualBitwiseEqual: true,
        };
        retained = null;
        live = null;
        return {
          data, provenance: {truforV3:{id:options.v3.id, version:options.v3.version, profile:options.v3.profile, guardProfile:options.v3.guardProfile, graphSha256:session.verifiedSha256, codeIdentity:options.v3.codeIdentity, attention:'all-key global attention with R48 projections'}, originalSourceSha256: image.sha256, checkpointSha256: segments.checkpointSha256,
            sourceSurfaceIdentity: desc.id + '/' + desc.revision, noiseprintAssetSha256: noiseprint.assetSha256,
            noiseprintProgramSha256: noiseprint.programSha256,
            provider: 'actual Web Noiseprint++ and ONNX Runtime WebGPU with CPU operators permitted'},
          metrics: {cache: {result: false}, execution, memory: budget.snapshot(), preflightExecutions: 0},
          release() { if (!released) { released = true; releaseLive(); releaseRetained(); } },
        };
      } finally {
        try {
          rgbTensor?.dispose();
          noiseTensor?.dispose();
          await rgb?.release();
        } finally {
          retained?.();
          live?.release();
          scratch?.();
          active = null;
          call.signal?.removeEventListener('abort', relay);
          done();
        }
      }
    },
    render: (...args) => original.render(...args),
    renderWindow: (...args) => original.renderWindow(...args),
    exportNpz: (...args) => original.exportNpz(...args),
    memory: () => original.memory(),
    async clearCache() { noiseprint.clear(); await original.clearCache(); },
    async dispose() {
      disposed = true;
      active?.abort();
      await settled;
      try { await releaseSession(); } finally { noiseprint.dispose(); await original.dispose(); }
    },
  };
}

export function createHybridTrufor(options) {
  if (!options.v3 || options.noiseprint?.asset?.sha256 !== 'cd1bd5c4a6b759d539e85146577731e9eab4ac90098c7e7883cedb0200cddc56') throw Error('Dedicated V3 model configuration required');
  return singleWithWebNoise({...options, spatialFma:true});
}
