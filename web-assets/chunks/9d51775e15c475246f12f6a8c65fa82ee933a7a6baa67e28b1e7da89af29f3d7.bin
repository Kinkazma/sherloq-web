import {DIAGNOSTIC_GRAPH_SHA256} from './channel333.mjs';
import {truforNeuron333Field, TRUFOR_NEURON333} from '../unified-engine/src/trufor-neuron333.js';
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

// This estimate concerns only *optional* residence between requests. The
// dynamically shaped ORT graph has its own allocator outside the M2 ledger.
// Allow for source, Wasm and GPU weights, one attention tile and the bridge.
// A failed estimate drops idle workers. It cannot refuse the computation.
function canKeepNoiseprint(budget, model, pixels, pending = 0) {
  if (budget.recovering || ['gpu', 'wasm', 'array-buffer'].some(k => budget.isBackingUnderPressure?.(k))) return false;
  const bytes = model?.graph?.bytes, scores = model?.attention?.scoresPerTile;
  if (![bytes, scores, pixels].every(n => Number.isSafeInteger(n) && n > 0)) return false;
  const estimate = budget.v3Measured ? 0 : bytes * 3 + scores * 4 + pixels * 16;
  return budget.total() + estimate + pending <= budget.limit;
}

// Resolve all independent owners, including when a native release fails.
// No retry of a partial, non-idempotent release.
async function finishAll(actions) {
  const outcomes = await Promise.allSettled(actions.map(f => Promise.resolve().then(f)));
  const errors = outcomes.filter(r => r.status === 'rejected').map(r => r.reason);
  if (errors.length > 1) throw new AggregateError(errors, 'Multiple TruFor release failures');
  if (errors.length) throw errors[0];
}

function modelLifetime({wait, closeGraph, clearNoise, clearOriginal, disposeNoise, disposeOriginal}) {
  let clearing, disposal, failed, releasing, graphFailure;
  function remember(error) {
    if (failed && error instanceof AggregateError && error.errors.includes(failed)) failed = error;
    failed ??= error || new Error('Unconfirmed TruFor release');
    return failed;
  }
  function assertReady() {
    if (failed) throw failed;
  }
  // The graph is detached before release() can settle. A detached session
  // is not a receipt. Keep failures even when release preceded clearCache.
  function releaseGraph() {
    if (graphFailure) return Promise.reject(graphFailure);
    if (!releasing) {
      releasing = Promise.resolve().then(closeGraph).catch(error => {
        graphFailure = remember(error);
        throw graphFailure;
      }).finally(() => { releasing = undefined; });
    }
    return releasing;
  }
  function clear() {
    if (disposal) return disposal;
    if (clearing) return clearing;
    const run = async () => {
      await wait();
      assertReady();
      await finishAll([releaseGraph, clearNoise, clearOriginal]);
    };
    clearing = run().catch(error => {
      throw remember(error);
    }).finally(() => { clearing = undefined; });
    return clearing;
  }
  function dispose() {
    if (!disposal) {
      const current = clearing;
      disposal = (async () => {
        await wait();
        // If a concurrent clear failed, still dispose the other analyzers.
        if (current) { try { await current; } catch {} }
        await finishAll([() => {
          if (failed) throw failed;
          return releaseGraph();
        }, disposeNoise, disposeOriginal]);
      })();
    }
    return disposal;
  }
  return {clear, dispose, releaseGraph, remember, assertReady,
    unavailable: () => Boolean(disposal || clearing || releasing || failed)};
}

function liveNoiseprint({v3, v3Windowed, batchModelReuse, noiseprint, budget, segments, computeProfile, resourceHints, spatialFma}) {
  if (!noiseprint?.asset?.program || noiseprint.runtime.executor !== 'noiseprint-plus') {
    throw new Error('The hybrid requires the verified original Web Noiseprint++ configuration');
  }
  const profile = resolveComputeProfile(computeProfile ?? 'aggressive', resourceHints);
  // Every concurrent residual worker owns a separate GPU device,
  // weights and workspace. Avoid overlapping them on unmetered phones.
  const lanes = v3Windowed && resourceHints?.form === 'phone'
    ? {...profile, maxWorkers: 1} : profile;
  const pool = new NeuralGraphPool(budget, lanes, {
    assets: {'noiseprint-plus': noiseprint.asset},
    runtimes: {wasm: noiseprint.runtime, webgpu: noiseprint.runtime},
    ...(spatialFma ? {workerFactory(url) {
      return new Worker(new URL('./noiseprint-worker.mjs', import.meta.url), {type: 'module'});
    }} : {}),
  });
  return {
    assetSha256: noiseprint.asset.sha256,
    programSha256: noiseprint.asset.program.sha256,
    async prepare(pixels, pending) {
      if (!batchModelReuse && pool.slots.length && !canKeepNoiseprint(budget, v3, pixels, pending))
        await pool.clearGracefully();
    },
    async run(surface, backend, signal, onProgress, pending=0, keepStore=false) {
      const {width, height} = surface.descriptor;
      const start = performance.now();
      let store;
      let temporary;
      let opening;
      let lease;
      let poolCleared = false, handed=false;
      const getTemporarySession = () => {
        opening ??= createTemporarySession({budget, signal}).then((session) => { temporary = session; return session; });
        return opening;
      };
      try {
        store = await createNeuralTensor(1, height, width, {
          budget, signal, storage: keepStore
            ? (segments.storage==='temporary'||budget.limit-budget.total()<pending+width*height*4
                ? 'temporary':'auto')
            : segments.storage ?? (width * height * 4 > budget.limit / 12 ? 'temporary' : 'memory'),
          getTemporarySession,
        });
        const before = pool.clock;
        const {executions} = await noiseprintPlusSurface(surface, store, {
          budget, pool, backend, signal, onProgress, reuseIdleWorkers: !batchModelReuse,
        });
        // A windowed phone has no reliable native memory estimate.
        // Keep the completed residual, retire its devices before opening ORT.
        if (keepStore && v3Windowed && resourceHints?.form === 'phone') {
          await pool.clearGracefully();
          poolCleared = true;
        } else if (!batchModelReuse) {
          const unused = pool.slots.filter(s => !s.busy && s.lastUsed <= before);
          if (unused.length) await finishAll(unused.map(s => () => pool.dropGracefully(s)));
          if (!canKeepNoiseprint(budget, v3, width * height, 4 * width * height + pending)) {
            await pool.clearGracefully();
            poolCleared = true;
          }
        }
        const nppMs = performance.now() - start;
        if(keepStore){
          if(pool.slots.length&&!canKeepNoiseprint(budget,v3,width*height,pending))
            await pool.clearGracefully();
          const tensor=store;
          let closing;
          async function close(){
            try{await tensor.dispose();}finally{await temporary?.dispose();}
          }
          poolCleared=true;
          handed=true;
          store=null;
          return {store:tensor,nppMs,copyMs:0,executions,release:()=>closing??=close()};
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
        poolCleared = true; // Keep admitted workers until reclamation or disposal.
        return {values, nppMs, copyMs, executions, release: readbackLease};
      } finally {
        try { await store?.dispose(); } finally {
          try { if(!handed)await temporary?.dispose(); } finally {
            lease?.();
            if (!poolCleared) pool.clear();
          }
        }
      }
    },
    clear() { return pool.clearGracefully(); },
    dispose() { return pool.disposeGracefully(); },
  };
}

function singleWithWebNoise(options) {
  const original = createTruforAnalyzer(options);
  const {budget, segments} = options;
  const noiseprint = liveNoiseprint(options);
  const tablet=['phone','tablet'].includes(options.resourceHints?.form);
  let session;
  let sessionKey;
  let active;
  let settled;
  const lifetime = modelLifetime({
    wait: () => settled, closeGraph: releaseSession,
    clearNoise: () => noiseprint.clear(), clearOriginal: () => original.clearCache(),
    disposeNoise: () => noiseprint.dispose(), disposeOriginal: () => original.dispose(),
  });
  async function releaseSession() {
    const old = session;
    session = sessionKey = undefined;
    if(tablet||old?.planSha256)budget.v3Measured=false;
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
      lifetime.assertReady();
      if (lifetime.unavailable() || active) throw new EngineError('BUSY', 'Hybrid TruFor analyzer unavailable.');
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
        const gridWidth = Math.ceil(width / 4), gridHeight = Math.ceil(height / 4);
        const diagnosticBytes = gridWidth * gridHeight * Float32Array.BYTES_PER_ELEMENT;
        if(options.v3Route==='stream'){
          const {openPaged,analyzePaged,windowRequired}=await import('./flux/product.mjs');
          const reused=Boolean(session);
          const windowed=options.v3Windowed===true||windowRequired(desc,budget,options.v3,reused);
          if(!reused){
            session=await openPaged({budget,model:options.v3,signal,onProgress:call.onProgress,windowed,
              phone:options.v3Windowed===true && options.resourceHints?.form==='phone'});
            sessionKey='stream';
          }else if(windowed)await session.constrain(signal);
          return await analyzePaged(session,image,options,noiseprint,{signal,onProgress:call.onProgress},start,reused);
        }
        if(tablet&&session&&sessionKey!==key)await lifetime.releaseGraph();
        await noiseprint.prepare(native, 27 * native + diagnosticBytes + 8192);
        checkAbort(signal);
        const resultBytes=8*native+diagnosticBytes+8192;
        // The small warm path already fits. Keep its original reservation
        // order so the pool will not fill those credits with an extra worker.
        const phased=tablet&&demandV3(desc,options.v3)>budget.limit;
        if(!phased){
          scratch=budget.reserve(19*native);
          retained=budget.reserve(resultBytes);
        }
        const reused = Boolean(session && sessionKey === key);
        if (!reused) {
          if (session) await lifetime.releaseGraph();
          session = await runtime.openSingleGraph({tablet, budget, provider: 'webgpu', strict: false, shape: [height, width],
            graphURL: options.v3.graph.url, graphSha256: options.v3.graph.sha256, guardProfile: options.v3.guardProfile});
          sessionKey = key;
        }
        checkAbort(signal);
        // Weights and loader copies need no image-sized input or output leases.
        // Keep the original estimate for retiring idle Noiseprint workers.
        const pending=phased?19*native+resultBytes:0;
        live = await noiseprint.run(image.surface, call.backend ?? 'auto', signal, call.onProgress,pending);
        if(phased){
          checkAbort(signal);
          if(budget.total()+pending>budget.limit)await noiseprint.clear();
          checkAbort(signal);
          scratch=budget.reserve(19*native);
        }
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
        if(phased){
          // The RGB8 read and hash have finished. Keep the planar float input.
          const releaseRgb=scratch;
          scratch=null;
          releaseRgb();
          scratch=budget.reserve(12*native);
        }
        const beforeGraph = performance.now();
        const outputs = await runtime.runOnceWithNoise(session.session, rgbTensor, noiseTensor, phased?()=>{
          // ORT has finished consuming RGB. Return the input before reserving
          // the independent output copies. Keep the supplied residual live
          // for the original bit-for-bit check and the result's full lifetime.
          rgbTensor.dispose();
          rgbTensor=null;
          const releaseInput=scratch;
          scratch=null;
          releaseInput();
          retained=budget.reserve(resultBytes);
          scratch=budget.reserve(4*native);
        }:undefined);
        const afterGraph = performance.now();
        checkAbort(signal);
        if (!Number.isFinite(outputs.score[0]) || outputs.noiseprint_pp.length !== live.values.length) {
          throw new Error('The hybrid emitted an invalid physical Noiseprint++ shape or score');
        }
        // The shared ORT helper has checked the returned residue bit for bit.
        let released = false;
        const activation = field(outputs.neuron333_activation, gridWidth, gridHeight, () => released);
        const data = {width, height, score: outputs.score[0], segmented: true,
          neuron333_activation: activation,
          neuron333: truforNeuron333Field(activation, width, height, {budget}),
          metadata: {method: 'trufor',
            neuron333: {...TRUFOR_NEURON333, grid: [gridHeight, gridWidth], capturedDuringFullInference: true},
            instrumentedGraphSha256: DIAGNOSTIC_GRAPH_SHA256, rgbDivisor: 256, imgsize: [height, width], coordinateSpace: 'source-pixels',
            attention: 'global', threshold: null, executor: 'sherloq-trufor-v3-r48-webgpu', model: options.v3.id, modelVersion: options.v3.version, graphSha256: session.verifiedSha256, guardProfile: options.v3.guardProfile},
          map: field(outputs.map, width, height, () => released),
          confidence: field(outputs.confidence, width, height, () => released),
          noiseprint_pp: field(live.values, width, height, () => released),
        };
        const releaseRetained = retained;
        const releaseLive = live.release;
        const execution = {
          ...(outputs.v3Queue?{v3Queue:outputs.v3Queue}:{}),
          rgb8Sha256, rgbHashMs, shaderBounds: outputs.shaderBounds, graphVerifiedSha256: session.verifiedSha256, instrumentedGraphSha256: DIAGNOSTIC_GRAPH_SHA256, sessionRuns: 1, sessionReused: reused, sessionCreateMs: reused ? 0 : session.createMs,
          noiseprint: live.executions, liveNoiseprintMs: live.nppMs, residualReadbackMs: live.copyMs,
          tensorBridgeMs: beforeGraph - afterNoise, graphAndReturnMs: afterGraph - beforeGraph,
          totalMs: performance.now() - start, outputResidualBitwiseEqual: true,
        };
        retained = null;
        live = null;
        return {
          data, provenance: {truforV3:{id:options.v3.id, version:options.v3.version, profile:options.v3.profile, guardProfile:options.v3.guardProfile, graphSha256:session.verifiedSha256, instrumentedGraphSha256:DIAGNOSTIC_GRAPH_SHA256, codeIdentity:options.v3.codeIdentity, attention:'all-key global attention with R48 projections'}, originalSourceSha256: image.sha256, checkpointSha256: segments.checkpointSha256,
            sourceSurfaceIdentity: desc.id + '/' + desc.revision, noiseprintAssetSha256: noiseprint.assetSha256,
            noiseprintProgramSha256: noiseprint.programSha256,
            provider: 'actual Web Noiseprint++ and ONNX Runtime WebGPU with CPU operators permitted'},
          metrics: {cache: {result: false}, execution, memory: budget.snapshot(), preflightExecutions: 0},
          release() { if (!released) { released = true; releaseLive(); releaseRetained(); } },
        };
      } catch (primary) {
        try { await finishAll([lifetime.releaseGraph, () => noiseprint.clear()]); }
        catch (cleanup) {
          lifetime.remember(cleanup);
          if (primary && primary !== cleanup && typeof primary === 'object' && Object.isExtensible(primary))
            primary.cleanup = cleanup;
        }
        throw primary;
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
    clearCache: lifetime.clear,
    dispose() {
      active?.abort();
      return lifetime.dispose();
    },
  };
}

export function createHybridTrufor(options) {
  if (!options.v3 || options.noiseprint?.asset?.sha256 !== 'cd1bd5c4a6b759d539e85146577731e9eab4ac90098c7e7883cedb0200cddc56') throw Error('Dedicated V3 model configuration required');
  return singleWithWebNoise({...options, spatialFma:true});
}

function demandV3(surface,model){
  // Warm high-water mark of this graph on a 1000 x 1000 control. A trigger
  // for idle reclaim, never an allocation limit or a memory guarantee.
  const width=surface?.width,height=surface?.height;
  const pixels=width*height,grid=Math.ceil(width/4)*Math.ceil(height/4);
  // f51f, two consecutive calls, same graph and tensor layout. Only the
  // known scratch and result terms are extrapolated beyond the control.
  if(model.graph?.sha256!=='078016b5d6efeae0eb5dd0a5e2d63513eab2ff340ba9c8f62823e081c9f85bc1')
    return 0; // different graph: rely on available parent credits
  return 1992421213+(Number.isSafeInteger(pixels)?
    27*Math.max(0,pixels-1e6)+4*Math.max(0,grid-62500):0);
}
