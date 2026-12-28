import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {readFileSync} from 'node:fs';

// Exercise the published producer, model selection and both client checks.
// Numerical kernels, storage and GPU dispatch are doubles. No graph is loaded.
const runtime = new URL('../../runtime-sources/', import.meta.url);
const mini = 'trufor-mini2p/';
const operation = 'm2.trufor-mini2p';
const read = name => readFileSync(new URL(name, runtime), 'utf8');
const model = JSON.parse(read(mini + 'model.json'));
const product = JSON.parse(read('trufor-product/integration.json')).models[operation];
const base = 'https://mini2p.invalid/assets/';
const doubles = {
  'runtime-context.js': 'export {};',
  'tool-client.js': `export const createToolClient = ({runFixture,m2Factory,mobile}) => ({
    async run(task) {
      if(mobile)await m2Factory({method:'trufor', computeProfile:'phone'});
      return runFixture(task);
    }
  });`,
  'tool-models.js': `export const m2ToolConfiguration = () => ({
    segments: {}, noiseprint: {runtime: {executor: 'noiseprint-plus'}, asset: {
      sha256: 'fce01057bcd826dfaf962db12b8c900d71df14a6fe55baafe3284389da9196c1',
      program: {sha256: '7a49427a56f4e393fba6da2d6a30e8eae39df839428b78417ebc923455f73d8d'}
    }}
  });`,
  'unified-engine/src/m2-worker-client.js': 'export function createM2WorkerClient(options){if(!options.methods.trufor.phoneGraph)throw Error("wrong route");return {};}',
  'unified-engine/src/trufor-analyzer.js': 'export const createTruforAnalyzer = () => ({dispose(){}});',
  'unified-engine/src/trufor-source-region-router.js':
    'export const createTruforSourceRegionRouter = options => options.nativeFactory(options);',
  'unified-engine/src/errors.js': 'export function checkAbort(){} export function controlCheckpoint(){} export function requireValue(ok){if(!ok)throw Error("Invalid input");} export function createCooperator(){return async()=>{};} export class EngineError extends Error {}',
  'unified-engine/src/neural-graph-pool.js': 'export class NeuralGraphPool {clear(){} dispose(){}}',
  'unified-engine/src/temporary-storage.js': 'export function createTemporarySession(){throw Error("unexpected spill");}',
  'unified-engine/src/neural-tensor-store.js':
    'export const createNeuralTensor = () => ({readInto: x => x, dispose(){}});',
  'unified-engine/src/noiseprint-plus-surface.js': 'export const noiseprintPlusSurface = () => ({executions: []});',
  'unified-engine/src/profiles.js': 'export const resolveComputeProfile = p => ({workingSet:{form:p,uncertain:true}});',
  [mini + 'runtime.mjs']: `
    export const sessionKey = () => 'stub';
    export const openSingleGraph = () => ({session: {release(){}}});
    export const prepareRgb = () => ({dispose(){}});
    export const prepareNoise = data => ({data, dispose(){}});
    export const runOnceWithNoise = (_session, _rgb, noise) => ({
      neuron333_activation: new Float32Array(8 * 9),
      score: [0.25], map: noise.data, confidence: noise.data, noiseprint_pp: noise.data
    });`,
};

test('Mini 2P requires both product identity and GPU work for each execution route', async t => {
  const hooks = registerHooks({
    resolve(spec, ctx, next) {
      if (!spec.startsWith(base) && !ctx.parentURL?.startsWith(base)) return next(spec, ctx);
      const url = new URL(spec, ctx.parentURL).href;
      assert.ok(url.startsWith(base));
      return {url, format: 'module', shortCircuit: true};
    },
    load(url, ctx, next) {
      if (!url.startsWith(base)) return next(url, ctx);
      const name = new URL(url).pathname.slice('/assets/'.length);
      return {format: 'module', source: doubles[name] ?? read(name), shortCircuit: true};
    },
  });
  t.after(() => hooks.deregister());
  t.mock.method(globalThis, 'fetch', async url => {
    assert.ok(url.href.startsWith(base));
    return Response.json(JSON.parse(read(url.href.slice(base.length))));
  });
  const {createHybridTrufor} = await import(base + mini + 'hybrid.mjs');
  const {createTruforProductClient} = await import(base + 'trufor-product/tool-client.mjs');
  let reply;
  const client = await createTruforProductClient({operation, runFixture(task) {
    assert.equal(task.operation, 'm2.trufor');
    assert.equal(task.backend, 'webgpu');
    return reply;
  }});
  const budget = {limit: 1e6, reserve: () => () => {}, snapshot: () => ({})};
  const analyser = createHybridTrufor({...client.configuration, budget});
  t.after(() => analyser.dispose());
  const descriptor = {width: 32, height: 33, format: 'rgb8', id: 'fixture', revision: 1};
  const surface = {descriptor, readWindow: () => ({
    pixels: {data: new Uint8Array(3 * descriptor.width * descriptor.height)}, release(){},
  })};
  const result = await analyser.analyze({surface}, {}, {backend: 'webgpu'});
  t.after(() => result.release());
  assert.deepEqual(result.data.metadata.neuron333.grid, [9, 8]);
  const {provenance, metrics} = result;
  const task = {operation, params: {}, backend: 'webgpu'};
  const valid = {status: 'ok', provenance, metrics: {...metrics, qualificationGpu: {actualGpuWork: true}}};
  reply = valid;
  const accepted = await client.run(task);
  assert.equal(accepted.operation, operation);
  assert.deepEqual(accepted.provenance.productIntegration, product);
  assert.deepEqual(accepted.provenance.truforMini2P.codeIdentity, model.codeIdentity);
  assert.equal(model.codeIdentity.sha256, product.codeIdentity);
  assert.notEqual(product.codeIdentity, product.baseCodeSha256);

  for (const change of [
    r => { r.provenance.truforMini2P.codeIdentity.sha256 = product.baseCodeSha256; },
    r => { delete r.provenance.truforMini2P.codeIdentity; },
    r => { r.provenance.truforMini2P.graphSha256 = '0'.repeat(64); },
    r => { r.provenance.truforMini2P.guardProfile = 'v2'; },
    r => { r.metrics.execution.sessionRuns = 2; },
    r => { r.metrics.qualificationGpu.actualGpuWork = false; },
  ]) {
    reply = structuredClone(valid);
    change(reply);
    await assert.rejects(client.run(task), /Mini2-P execution identity was not attested/);
  }

  const {planSha256,fragments,sourceSha256}=await import(base+mini+'etapes/mobile-plan.mjs');
  const mobile=await createTruforProductClient({operation,mobile:true,runFixture:()=>reply});
  const phone=structuredClone(valid), count=Object.keys(fragments).length;
  phone.metrics.execution.sessionRuns=count;
  phone.metrics.execution.loader={planSha256,graphSha256:sourceSha256,blocks:32,fragments:count,
    submitted:900,confirmed:900,checkedPixels:32*33,pairs:150,sessionRuns:count};
  assert.equal(count,191);
  reply=phone;
  assert.equal((await mobile.run(task)).operation,operation);
  await assert.rejects(client.run(task),/identity was not attested/);
  reply=valid;
  await assert.rejects(mobile.run(task),/identity was not attested/);
  for(const [key,value] of Object.entries({planSha256:'0'.repeat(64),graphSha256:'0'.repeat(64),
      blocks:31,fragments:count-1,checkedPixels:0,sessionRuns:count-1,confirmed:899,pairs:0})){
    reply=structuredClone(phone);
    reply.metrics.execution.loader[key]=value;
    await assert.rejects(mobile.run(task),/identity was not attested/);
  }
});
