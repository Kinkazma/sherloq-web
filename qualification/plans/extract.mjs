// Read trusted local SHERLOQ Web modules. No UI, device, model load or calculation.
// Only the asset layer order is installation-specific. Nothing in the snapshot
// identifies a host, and no server or executable from an attachment is used.
import {strict as assert} from 'node:assert';
import {createHash} from 'node:crypto';
import {readFileSync, realpathSync, statSync, writeFileSync} from 'node:fs';
import {registerHooks} from 'node:module';
import {delimiter, isAbsolute, relative, resolve, sep} from 'node:path';

const snapshotURL = new URL('./catalog.json', import.meta.url);
const digest = value => createHash('sha256').update(value).digest('hex');
const fingerprint = value => digest(JSON.stringify(value));
const ledger = new Map();
const rootNames = (process.env.SHERLOQ_ASSETS || '').split(delimiter);
if (!rootNames.every(isAbsolute)) throw Error('SHERLOQ_ASSETS requires absolute asset directories');
const roots = rootNames.map(path => realpathSync(path));
for (const root of roots) if (!statSync(root).isDirectory()) throw Error('Invalid assets directory');

function read(name) {
  if (!name || name.split('/').some(part => !part || part === '..' || part === '.') ||
      /[\\%?#:\x00-\x1f]/.test(name) || isAbsolute(name)) throw Error('Invalid asset name');
  for (const root of roots) {
    const path = resolve(root, name);
    if (!statSync(path, {throwIfNoEntry:false})?.isFile()) continue;
    const rel = relative(root, realpathSync(path));
    if (isAbsolute(rel) || rel === '..' || rel.startsWith('..' + sep))
      throw Error('Asset outside its declared root: ' + name);
    const bytes = readFileSync(path);
    const sha256 = digest(bytes);
    if (ledger.has(name) && ledger.get(name).sha256 !== sha256)
      throw Error('Asset changed during inventory: ' + name);
    ledger.set(name, {sha256});
    return bytes.toString('utf8');
  }
  throw Error('Missing local asset: ' + name);
}

const prefix = 'sherloq-local://web/';
registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL?.startsWith(prefix) || specifier.startsWith(prefix)) {
      const url = new URL(specifier, context.parentURL);
      if (!url.href.startsWith(prefix) || !/\.m?js$/.test(url.pathname))
        throw Error('Unexpected non-local module in asset declarations');
      return {url:url.href, format:'module', shortCircuit:true};
    }
    return next(specifier, context);
  },
  load(url, context, next) {
    if (!url.startsWith(prefix)) return next(url, context);
    return {format:'module', source:read(new URL(url).pathname.slice(1)), shortCircuit:true};
  }
});
const asset = name => import(prefix + name + '.js');
const engine = name => asset('unified-engine/src/' + name);
const json = name => JSON.parse(read(name + '.json'));
const list = set => [...set].sort();
function index(rows) {
  const found = new Map();
  for (const row of rows) {
    if (!row.id || found.has(row.id)) throw Error('Missing or duplicate id: ' + row.id);
    found.set(row.id, row);
  }
  return found;
}

const {batchCatalog, batchTask, catalogRecipe} = await asset('batch-catalog');
const {toolGroups} = await asset('tool-tree');
const {toolCatalog} = await asset('tool-catalog');
const {default:defaults} = await asset('tool-defaults');
const {isTruForWebGPU} = await asset('trufor-webgpu');
const {gpuBackendEligible} = await asset('backend-mode-preferences');
const {DEPRECATED_TOOLS} = await asset('deprecated-tools');
const {CLONE_ALGORITHMS} = await asset('clone-methods');
const {NEURAL_METHODS, neuralOperation, forgeryscopeParams} = await asset('neural-clone-ui');
const {D2PRL_INPUT_SIDES, d2prlInputSide} = await asset('d2prl-input-size');
const {validateFeatureCatalog, featureIdsForTask} = await asset('feature-catalog');
const {GRADIENT_METHODS, gradientDefaults} = await asset('gradient-methods');
const {equalizationMethods, equalizationState} = await engine('equalization-settings');
const {equalizationState:menuState} = await asset('equalization-menu');
const {VALIDATED_RECOMPRESSION_CHOICES} = await asset('recompression-controls');
const {parameterPreviewPolicy} = await asset('parameter-preview-policy');
const features = validateFeatureCatalog(json('feature-catalog'));
const bundles = index(features.features);
const config = json('integrated-config');
const {manifest:dependency} = json('dependency-config');
assert.match(dependency, /^[a-f0-9]{64}$/);
const manifestFile = 'dependency-manifest-' + dependency;
const manifest = json(manifestFile);
assert.equal(ledger.get(manifestFile + '.json').sha256, dependency, 'Invalid dependency manifest hash');
// Worker-only modules never enter the graph of imported panel declarations.
// Read the bytes when declared, without starting workers or running Wasm.
for(const name of [
  'unified-engine/vendor/d2prl/postprocess-32.js',
  ...['cmseg-messages','feature-pool-channel','feature-replies','inference-channel']
    .map(name=>'unified-engine/experiments/segmentation/'+name+'.js')
]){
  const file=manifest.files?.[name];
  if(file===undefined)continue;
  read(name);
  assert.equal(ledger.get(name).sha256,file.sha256,'Worker module: '+name);
}
const pair = [[80,80,280,280],[470,470,670,670]].map(([x0,y0,x1,y1]) => ({x0,y0,x1,y1}));
const capabilities = (op, params) => {
  const gpuOnly = isTruForWebGPU(op);
  return {gpuOnly, gpu:gpuOnly || gpuBackendEligible(op, params)};
};
const recipes = index(batchCatalog);
const tree = index(toolGroups.flatMap(g => g.items.map(({id, fr}) => ({id, fr, family:g.fr}))));
const batch = batchCatalog.map(recipe => {
  const {id, operation, fr, params, backend, requires, pairRequired, kind, inputScope,
         signal, experimental, group} = recipe;
  const external = !!recipe.notBatch;
  const regions = pairRequired ? pair : [];
  const task = external ? recipe : batchTask(catalogRecipe(id), {regions});
  const effectiveParams = operation === 'tampering.copyMove.sparse' ? task.params : undefined;
  return {id, operation, effectiveOperation:task.operation, fr, params, effectiveParams,
          backend, ...capabilities(operation, params), kind, group, requires, pairRequired,
          inputScope, experimental, external, signal,
          status:Object.hasOwn(DEPRECATED_TOOLS, id) ? 'deprecated' : 'declared',
          features:featureIdsForTask(task, features)};
});
const byId = index(batch);
const unlistedResources = new Set(Object.keys(manifest.files));
const missingResources = [];
for (const item of features.features) for (const path of item.resources) {
  unlistedResources.delete(path);
  if (!Object.hasOwn(manifest.files, path)) missingResources.push({id:item.id, path});
}
const standalone = batch.filter(r => r.gpuOnly).map(r => {
  const path = r.operation.replace(/^m2\./, '') + '/model';
  const descriptor = json(path);
  assert.equal(descriptor.operation, r.operation);
  const {id, operation, version, graph, noiseprint, runtime} = descriptor;
  return {id, operation, version, precision:descriptor.precision ?? runtime?.precision,
          descriptorSha256:ledger.get(path + '.json').sha256, graphSha256:graph?.sha256 ?? descriptor.graphSha256,
          graphBytes:graph?.bytes ?? null, auxiliary:[noiseprint?.program, noiseprint?.weights].filter(Boolean)
            .map(({bytes,sha256}) => ({bytes,sha256}))};
});

// These are selections visible in controls. A UI choice may need a custom
// recipe even when there is no corresponding preset.
const neural = NEURAL_METHODS.map(([id]) => {
  const operation = neuralOperation(id);
  const params = id.startsWith('forgeryscope-') ? forgeryscopeParams(id, 'whole', []) :
    id === 'd2prl' ? {} : {variant:id};
  const preset = batch.find(b => b.operation === operation &&
      Object.entries(params).every(([key, value]) => b.params[key] === value));
  return {id, operation, preset:preset?.id ?? null};
});
const activation = Object.fromEntries([...tree].map(([id]) => {
  const matches = batch.filter(r => r.id === id || r.operation === id);
  return [id, matches.map(r => r.id)];
}));
const tools = [...tree.values()].map(({id, fr, family}) => ({
  id, fr, family, batch:activation[id], inCatalog:Object.hasOwn(toolCatalog,id),
  status:id === 'original' ? 'viewer' : Object.hasOwn(DEPRECATED_TOOLS,id) ? 'deprecated' :
    byId.get(id)?.external ? 'external' : 'declared'
}));
const known = new Set([...tree.keys(), ...Object.keys(toolCatalog),
  ...batch.flatMap(r => [r.id, r.operation, r.effectiveOperation])]);
const defaultsWithoutPreset = Object.keys(defaults).filter(id => !known.has(id));
const gestures = {
  'ela.classic':'scale', 'detail.gradient':'intensity',
  'inspection.sherloq7c':'revelation', 'inspection.magnifier':'percent',
  'inspection.adjust':'brightness', 'detail.echo':'radius'
};
const gesturePolicies = Object.fromEntries(Object.entries(gestures).map(([id, field]) => {
  const {kind, final} = parameterPreviewPolicy(id, field, byId.get(id).params);
  return [id, {field, kind, final}];
}));
const variants = {
  d2Sides:D2PRL_INPUT_SIDES, denseAndSparse:CLONE_ALGORITHMS, neural,
  gradients:GRADIENT_METHODS.map(method => {
    const params = gradientDefaults(method);
    return {params, ...capabilities('detail.gradient', params)};
  }),
  equalization:equalizationMethods.map(({id},index) => ({id,value:menuState().values[index]})),
  sherloq7cDefaults:menuState().sherloq7c,
  codecs:VALIDATED_RECOMPRESSION_CHOICES,
  gestures:gesturePolicies
};
const version = read('app.html').match(/id="app-version">([^<]+)/)?.[1];
if (!version) throw Error('Missing app version');
for (const name of ['batch-runner','batch-import','tool-client','unified-engine/src/index',
                    'tool-workspace','app','workspace','automatic-client']) read(name + '.js');
// Preserve a compact list of direct checks and one digest of every input read.
// Paths are relative to the virtual asset root. Layer names never enter identity.
const keys = ['app.html','app.js','workspace.js','tool-workspace.js','tool-client.js',
  'integrated-config.json','batch-catalog.js','batch-import.js','batch-runner.js',
  'backend-mode-preferences.js','trufor-webgpu.js','tool-tree.js','tool-catalog.js',
  'tool-defaults.js','sparse-controls.js','neural-clone-ui.js','feature-catalog.json',
  'dependency-config.json',manifestFile + '.json','unified-engine/src/index.js',
  'gradient-methods.js','clone-methods.js','parameter-preview-policy.js',
  'trufor-v3/model.json','trufor-mini2p/model.json'];
const sources = Object.fromEntries(keys.map(name => {
  if (!ledger.has(name)) throw Error('Missing source: ' + name);
  return [name, ledger.get(name)];
}));
// The page only needs the metadata proof while opening an image. Keep the
// worker's native operations in the offline inventory independently of that
// import edge, so removing startup traffic cannot mask an engine change.
if (manifest.imageOpeningSha256) {
  const views = manifest.panelModules ? ['app.js', 'batch-catalog.js', 'workspace.js'] : [];
  for (const name of ['tool-client.js', 'batch-import.js', 'unified-engine/src/native16-parameter-contract.js', ...views])
    assert.equal(ledger.get(name)?.sha256, manifest.imageOpeningSha256[name], 'Opening contract: ' + name);
  await engine('native-useful-operation');
}
const declarations = Object.fromEntries([...ledger.entries()].sort(([a],[b]) => a < b ? -1 : a > b ? 1 : 0));
const identity = {version, engineVersion:config.engineVersion, engineCommit:config.engineCommit,
  increment:config.runtimeSourceIncrementSha256, dependency, sourceCount:ledger.size, sha256:fingerprint(declarations)};
const counts = {
  tree:tree.size, catalog:Object.keys(toolCatalog).length, batch:batch.length,
  operations:new Set(batch.map(r=>r.operation)).size,
  dispatches:new Set(batch.map(r=>r.effectiveOperation)).size,
  localBatch:batch.filter(r=>!r.external).length,
  localOperations:new Set(batch.filter(r=>!r.external).map(r=>r.operation)).size,
  localDispatches:new Set(batch.filter(r=>!r.external).map(r=>r.effectiveOperation)).size,
  gpuPreferences:batch.filter(r=>r.gpu).length, gpuOnly:standalone.length,
  deprecated:batch.filter(r=>r.status==='deprecated').length,
  experimental:batch.filter(r=>r.experimental).length, bundles:bundles.size
};
const gaps = {
  noBatch:tools.filter(t=>!t.batch.length).map(t=>t.id),
  external:batch.filter(r=>r.external).map(r=>r.id),
  defaultsWithoutPreset,
  variantWithoutPreset:neural.filter(v=>!v.preset).map(v=>v.id),
  noFeature:batch.filter(r=>!r.features.length).map(r=>r.id),
  missingResources, unlistedResources:list(unlistedResources)
};
const snapshot = {
  schema:'sherloq.qualification.catalog/1', identity, counts, batch, tools, variants, standalone,
  gaps, sources
};

function checkSnapshot() {
  const saved = JSON.parse(readFileSync(snapshotURL, 'utf8'));
  const current = JSON.parse(JSON.stringify(snapshot));
  if (JSON.stringify(saved) === JSON.stringify(current)) return;
  const keys = new Set([...Object.keys(current), ...Object.keys(saved)]);
  const changed = list(keys).filter(k => JSON.stringify(saved[k]) !== JSON.stringify(current[k]));
  const files = Object.keys(sources).filter(k => sources[k].sha256 !== saved.sources?.[k]?.sha256);
  throw Error('Catalogue drift in ' + changed.join(', ') +
              (files.length ? '. Source changes: ' + files.join(', ') : ''));
}

async function validateRows(rows) {
  // Native, non-computational parameter checks where the product exports one.
  // A dispatch check is still possible where a native validator is unavailable.
  const table = {
    'file.digest':['digest','digestParams'], 'file.hex':['metadata','hexParams'],
    'metadata.exiftool':['exiftool','exiftoolParams'], 'metadata.c2pa':['c2pa-report','c2paParams'],
    'metadata.structure':['metadata','metadataParams'],
    'inspection.magnifier':['magnifier','magnifierParams'],
    'inspection.histogram':['histogram','histogramParams'],
    'inspection.sherloq7c':['sherloq7c-adapter','sherloq7cParams'],
    'comparison.image':['comparison','comparisonParams'],
    'detail.wavelets':['wavelets','waveletParams'], 'detail.frequency':['frequency','frequencyParams'],
    'colors.plots':['plots','plotsParams'], 'colors.stats':['pixel-stats','statsParams'],
    'noise.minmax':['minmax','minmaxParams'], 'noise.planes':['bit-planes','planesParams'],
    'noise.blocking':['wavelet-blocking','blockingParams'], 'noise.prnu':['prnu','prnuParams'],
    'noise.noisesniffer':['noisesniffer','noisesnifferParams'],
    'ela.bitrate':['elabitrate','elabitrateParams'], 'ela.classic':['ela','validateParams'],
    'ela.biomes':['ela-cell-pipeline','elaCellParams'], 'ela.energy':['energy-pipeline','energyParams'],
    'jpeg.multiple':['double-jpeg','doubleJpegParams'], 'jpeg.quality':['jpeg-quality','qualityParams'],
    'jpeg.ghosts':['ghost-maps','ghostParams'], 'jpeg.zero':['zero','zeroParams'],
    'tampering.contrast':['contrast','contrastParams'],
    'tampering.resampling':['resampling-analysis','resamplingAnalysisParams'],
    'm2.cfa':['cfa-strict-contexts','cfaStrictParameters'],
    'ai.sources.safire':['safire','safireParams'],
    'various.ocr':['ocr-structure','ocrParameters'], 'various.median':['median','medianParams'],
    'various.illuminant':['illuminant','illuminantParams'],
    'various.stereogram':['stereogram','stereoParams'], 'pixels.defects':['defect-pixels','defectParams']
  };
  const {OPENCV_OPERATIONS} = await engine('opencv-operations');
  const validators = new Map(Object.entries(OPENCV_OPERATIONS).map(([k, v]) => [k, v.validate]));
  for (const [id, [mod, fn]] of Object.entries(table)) {
    const validate = (await engine(mod))[fn];
    assert.equal(typeof validate, 'function', 'Missing validator: ' + id);
    validators.set(id, validate);
  }
  const ids = new Set(), configured = new Set(), native = new Set(), controls = new Set();
  const skipped = [], other = new Set();
  const counts = {dispatches:0, nativeParameterRows:0, selectorRows:0, gesturePositions:0};
  const dimensions = {1:[1000,1000],10:[4000,2500],30:[6000,5000]};
  for (const row of rows) {
    const {id, operation, catalogOperation, config, params, gesture} = row;
    assert.ok(!ids.has(id), 'Duplicate case: ' + id);
    ids.add(id);
    configured.add(config);
    const recipe = catalogRecipe(config);
    assert.equal(recipe.operation, catalogOperation, id);
    assert.equal(!recipe.notBatch, row.runnable, id);
    if (!row.runnable) {
      assert.equal(row.skipReason, 'external-only', id);
      skipped.push(config);
      continue;
    }
    const [width,height] = dimensions[row.sizeMP];
    const regions = recipe.pairRequired ? pair :
        recipe.params.algorithm?.endsWith('Panels + Text') ? [{x0:0,y0:0,x1:width,y1:height}] : [];
    if (catalogOperation !== 'tampering.copyMove.sparse') recipe.params = structuredClone(params);
    const task = batchTask(recipe, {regions});
    assert.equal(task.operation, operation, id);
    assert.equal(task.backend, row.backend, id);
    assert.deepEqual(task.params, params, 'Changed dispatch parameters for ' + id);
    assert.deepEqual(capabilities(catalogOperation, recipe.params),
                     {gpu:row.gpu,gpuOnly:row.gpuOnly}, 'GPU registry mismatch for ' + id);
    counts.dispatches++;
    if (gesture) {
      const expected = parameterPreviewPolicy(config, gesture.field, params);
      assert.equal(gesture.policy, expected.kind, id);
      assert.equal(gesture.final, expected.final, id);
      counts.gesturePositions += gesture.values.length;
    }
    const check = validators.get(operation);
    if (check) {
      const positions = gesture ? gesture.values.map(x => ({...params, [gesture.field]:x})) : [params];
      for (const p of positions) {
        try {
          check(p);
          if (p.equalization) assert.deepEqual(equalizationState(p.equalization).values, p.equalization.values);
        } catch (error) { throw Error('Invalid settings for ' + id + ': ' + error.message); }
      }
      native.add(operation);
      counts.nativeParameterRows++;
    } else if (['m2.forgeryscope','ai.clones.d2prl','ai.clones.segmentation',
                'tampering.copyMove.dense','tampering.copyMove.sparse'].includes(operation)) {
      if (operation === 'ai.clones.d2prl') d2prlInputSide(params.inputSide);
      if (operation === 'ai.clones.segmentation') assert.ok(neural.some(n => n.id===params.variant && n.preset===config));
      if (operation.startsWith('tampering.copyMove.')) assert.ok(CLONE_ALGORITHMS.includes(recipe.params.algorithm));
      if (operation === 'm2.forgeryscope') {
        const method = 'forgeryscope-' + params.profile;
        assert.ok(neural.some(n => n.id === method));
        assert.deepEqual(forgeryscopeParams(method, params.panels ? 'compare' : 'whole', pair), params, id);
      }
      controls.add(operation);
      counts.selectorRows++;
    } else other.add(operation);
  }
  assert.deepEqual(list(configured),list(recipes.keys()),'All presets must be represented');
  return {rows:rows.length, configurations:configured.size, ...counts,
          nativeOperations:native.size, selectorOperations:controls.size,
          dispatchOnly:list(other), excludedRows:skipped.length};
}

// A declared file envelope is different from working RAM, files on disk,
// browser transfer, or a runnable distribution. Never fetch the manifest URLs.
function resources(tasks) {
  if (!Array.isArray(tasks) || !tasks.length) throw Error('Expected at least one selection');
  const selected = new Set(), excluded = new Set(), used = new Set(), implicit = new Set();
  const standaloneRequested = new Set(), unmatched = new Set();
  const add = id => {
    if (used.has(id)) return;
    if (!bundles.has(id)) throw Error('Unknown feature: ' + id);
    used.add(id);
    for (const dep of bundles.get(id).dependsOn) add(dep);
  };
  for (const task of tasks) {
    const recipe = byId.get(task.config);
    if (!recipe || recipe.effectiveOperation !== task.operation)
      throw Error('Unknown configuration or dispatch: ' + task.config);
    if (recipe.external) { excluded.add(task.config); continue; }
    selected.add(task.config);
    add('core');
    const matches = featureIdsForTask(task,features);
    for (const match of matches) add(match);
    if (recipe.gpuOnly) standaloneRequested.add(task.operation);
    else if (!matches.length) unmatched.add(task.config);
    // The automatic client loads both models outside feature.dependsOn.
    if (recipe.kind === 'automatic') for (const dep of ['ai.clones.d2prl','m2.forgeryscope']) {
      add(dep);
      implicit.add(dep);
    }
  }
  const paths = new Set(), chunks = new Set();
  for (const id of used) for (const name of bundles.get(id).resources) paths.add(name);
  const missing = [], unresolved = [];
  let filesBytes = 0, uniqueChunksBytes = 0;
  for (const name of paths) {
    const file = manifest.files[name];
    if (!file) { missing.push(name); continue; }
    assert.ok(Number.isSafeInteger(file.size) && file.size >= 0);
    filesBytes += file.size;
    for (const chunk of file.chunks) chunks.add(chunk);
  }
  for (const chunk of chunks) {
    const size = manifest.chunks[chunk];
    if (!Number.isSafeInteger(size) || size < 0) unresolved.push(chunk);
    else uniqueChunksBytes += size;
  }
  const additional = used.has('core') ? list(unlistedResources) : [];
  const models = standalone.filter(m => standaloneRequested.has(m.operation));
  const standaloneKnown = new Map();
  for (const m of models) {
    if (Number.isSafeInteger(m.graphBytes)) standaloneKnown.set(m.graphSha256,m.graphBytes);
    for (const entry of m.auxiliary) if (Number.isSafeInteger(entry.bytes))
      standaloneKnown.set(entry.sha256,entry.bytes);
  }
  const gaps = {
    missingManifestEntries:missing.sort(), unlistedManifestEntries:additional,
    unresolvedChunks:unresolved, noFeature:list(unmatched),
    outsideManifest:list(standaloneRequested),
    unknownGraphSizes:models.filter(m=>m.graphBytes==null).map(m=>m.operation)
  };
  return {
    schema:'sherloq.declared-resources/1', dependency,
    counts:{selected:selected.size, excluded:excluded.size, features:used.size,
      declaredPaths:paths.size, resolvedPaths:paths.size - missing.length, chunks:chunks.size},
    configurations:list(selected), excluded:list(excluded), features:list(used),
    inferredDependencies:list(implicit), filesBytes, uniqueChunksBytes,
    standaloneBytes:[...standaloneKnown.values()].reduce((a,b) => a+b, 0),
    unlistedBytes:additional.reduce((total, key) => total + manifest.files[key].size, 0),
    complete:!Object.values(gaps).some(entries => entries.length), gaps
  };
}

const [command = '--check', ...args] = process.argv.slice(2);
if (command === '--write' && !args.length) {
  writeFileSync(snapshotURL, JSON.stringify(snapshot, null, 2) + '\n');
  console.log(JSON.stringify({identity,counts,gaps}));
} else {
  checkSnapshot();
  if (command === '--check' && !args.length) console.log(JSON.stringify({identity,counts,gaps}));
  else if (command === '--verify-rows' && !args.length)
    console.log(JSON.stringify(await validateRows(JSON.parse(readFileSync(0,'utf8')))));
  else if (command === '--resources-rows' && !args.length)
    console.log(JSON.stringify(resources(JSON.parse(readFileSync(0,'utf8')))));
  else if (command === '--resources' && args.length)
    console.log(JSON.stringify(resources(args.map(config => {
      const r = byId.get(config);
      if (!r) throw Error('Unknown configuration: ' + config);
      return {config, operation:r.effectiveOperation, params:r.effectiveParams ?? r.params};
    }))));
  else throw Error('Expected --check, --write or --resources CONFIG ...');
}
