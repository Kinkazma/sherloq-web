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

function liveNoiseprint({phoneGraph,batchModelReuse, noiseprint, budget, segments, computeProfile, resourceHints, spatialFma}) {
  if (!noiseprint?.asset?.program || noiseprint.runtime.executor !== 'noiseprint-plus') {
    throw new Error('The hybrid requires the verified original Web Noiseprint++ configuration');
  }
  const profile = resolveComputeProfile(computeProfile ?? 'aggressive', resourceHints);
  const lanes = phoneGraph ? {...profile, maxWorkers: 1} : profile;
  const pool = new NeuralGraphPool(budget, lanes, {
    assets: {'noiseprint-plus': noiseprint.asset},
    runtimes: {wasm: noiseprint.runtime, webgpu: noiseprint.runtime},
    ...(spatialFma ? {workerFactory(url) {
      return new Worker(new URL('./noiseprint-worker.mjs',import.meta.url), {type: 'module'});
    }} : {}),
  });
  return {
    assetSha256: noiseprint.asset.sha256,
    programSha256: noiseprint.asset.program.sha256,
    async run(surface, backend, signal, onProgress, paged=false) {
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
        // Fit the largest halo first on constrained phones. Otherwise a
        // small edge tile can force a new worker for the next interior tile.
        const {executions} = await noiseprintPlusSurface(surface, store, {
          budget, pool, backend, signal, onProgress, reuseIdleWorkers: phoneGraph === true,
        });
        if (phoneGraph) { await pool.clearGracefully(); poolCleared = true; }
        else if (!batchModelReuse) { pool.clear(); poolCleared = true; }
        const nppMs = performance.now() - start;
        if (paged) {
          const saved=store,owner=temporary;
          store=null;
          temporary=null;
          const release=async()=>{try{await saved.dispose();}finally{await owner?.dispose();}};
          return {store:saved,nppMs,executions,release};
        }
        lease = budget.reserve(4 * width * height);
        const values = await store.readInto(new Float32Array(width * height), 0, {signal});
        await store.dispose();
        store = null;
        await temporary?.dispose();
        temporary = null;
        const copyMs = performance.now() - start - nppMs;
        const readbackLease = lease;
        lease = null;
        poolCleared = true; // Keep successful batch workers until reclamation or disposal.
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
        return original.analyze(image, params, call);
      }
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
        const reused = Boolean(session && sessionKey === key);
        let data,execution,release;
        if(options.phoneGraph===true){
          if(!reused)await releaseSession();
          budget.v3Measured=true;
          live=await noiseprint.run(image.surface,'webgpu',signal,call.onProgress,true);
          checkAbort(signal);
          const {openMobile,analyzeMobile}=await import('./etapes/mobile.mjs');
          if(!reused){
            const url=new URL(options.hybridGraphURL,import.meta.url).href;
            session=await openMobile({url,signal,budget,onProgress:call.onProgress});
            sessionKey=key;
          }
          const result=await analyzeMobile(session,image,live,
            {budget,signal,onProgress:call.onProgress,reused,start});
          data=result.data;
          execution=result.execution;
          const residual=live;
          let closing;
          const close=async()=>{try{await result.release();}finally{await residual.release();}};
          release=()=>closing??=close();
        }else{
        scratch = budget.reserve(19 * native);
        retained = budget.reserve(8 * native + 8192);
        if (!reused) {
          await releaseSession();
          session = await runtime.openSingleGraph({provider: 'webgpu', strict: false, shape: [height, width],
            phone:options.phoneGraph===true,budget,signal,onProgress:call.onProgress,graphURL: options.hybridGraphURL});
          sessionKey = key;
        }
        checkAbort(signal);
        if (!live) live = await noiseprint.run(image.surface, call.backend ?? 'auto', signal, call.onProgress);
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
        const outputs = await runtime.runOnceWithNoise(session.session, rgbTensor, noiseTensor, {signal,onProgress:call.onProgress});
        const afterGraph = performance.now();
        checkAbort(signal);
        if (!Number.isFinite(outputs.score[0]) || outputs.noiseprint_pp.length !== live.values.length) {
          throw new Error('The hybrid emitted an invalid physical Noiseprint++ shape or score');
        }
        // The shared ORT helper has checked the returned residue bit for bit.
        let released = false;
        data = {width, height, score: outputs.score[0], segmented: true,
          metadata: {method: 'trufor', rgbDivisor: 256, imgsize: [height, width], coordinateSpace: 'source-pixels',
            attention: 'pooled-query-all-keys', threshold: null, executor: session.loader?'mini2p-paged-fp32':'private-live-web-noiseprint-then-single-session-fp32'},
          map: field(outputs.map, width, height, () => released),
          confidence: field(outputs.confidence, width, height, () => released),
          noiseprint_pp: field(live.values, width, height, () => released),
        };
        const releaseRetained = retained;
        const releaseLive = live.release;
        execution = {
          rgb8Sha256, rgbHashMs, shaderBounds: outputs.shaderBounds, ...(session.loader?{loader:{...session.loader},sourceReused:reused}:{}),
          sessionRuns: session.loader?.sessionRuns??1, sessionReused: !session.loader&&reused, sessionCreateMs: reused ? 0 : session.createMs,
          noiseprint: live.executions, liveNoiseprintMs: live.nppMs, residualReadbackMs: live.copyMs,
          tensorBridgeMs: beforeGraph - afterNoise, graphAndReturnMs: afterGraph - beforeGraph,
          totalMs: performance.now() - start, outputResidualBitwiseEqual: true,
        };
        release=()=>{if(!released){released=true;releaseLive();releaseRetained();}};
        }
        retained = null;
        live = null;
        return {
          data, provenance: {truforMini2P:{"id":"trufor-mini2p","operation":"m2.trufor-mini2p","graphSha256":"3e714a99de68800423631aa4ae72f905784caa079ac89341491b6f0ef4564733","guardProfile":"v1","codeIdentity":{"schema":"sherloq.useful-work-code/1","sha256":"fd194192544d8c9fae0ab4fc463c2b239a49c4cffc1b3e6a7303da9b34d7ded4"}},originalSourceSha256: image.sha256, checkpointSha256: segments.checkpointSha256,
            sourceSurfaceIdentity: desc.id + '/' + desc.revision, noiseprintAssetSha256: noiseprint.assetSha256,
            noiseprintProgramSha256: noiseprint.programSha256,
            provider: 'actual Web Noiseprint++ and ONNX Runtime WebGPU with CPU operators permitted'},
          metrics: {cache: {result: false}, execution, memory: budget.snapshot(), preflightExecutions: 0},
          release,
        };
      } finally {
        try {
          rgbTensor?.dispose();
          noiseTensor?.dispose();
          await rgb?.release();
        } finally {
          retained?.();
          if(live?.store)await live.release();else live?.release();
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
    async clearCache() {
      if(options.phoneGraph){await settled;await releaseSession();}
      noiseprint.clear(); await original.clearCache();
    },
    async dispose() {
      disposed = true;
      active?.abort();
      await settled;
      try { await releaseSession(); } finally { noiseprint.dispose(); await original.dispose(); }
    },
  };
}

export function createHybridTrufor(options) {
  return createTruforSourceRegionRouter({...options, nativeFactory: singleWithWebNoise});
}
