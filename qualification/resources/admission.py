"""Offline inspection, with separate scopes for declarations and observed files."""
from __future__ import annotations

from collections import Counter
from pathlib import Path

from lab.codec import file_sha, need
from plans.catalog import resource_tasks
from .assets import locate, runner_digest, signature, case_key


def observed_names(trace, jobs, target):
    if target != trace['target'] or not jobs:
        return None
    selected = set(trace['common'])
    for job in jobs:
        item = trace['cases'].get(case_key(job))
        if not item or signature(job) != item['signature']:
            return None
        selected.update(item['additional'])
    need(trace['runner'] == runner_digest(), 'Browser scripts changed. Verify the smoke trace')
    return selected


def restore_plan(trace, paths, dependency):
    deferred = {name: spec for name, spec in trace['deferred'].items() if name in paths}
    chunks = {key: n for item in deferred.values() for key, n in item['chunks']}
    external = len(set(trace['external']) & paths)
    return dict(schema='sherloq.restore-plan/1', dependency=dependency, files=len(paths),
                outsideManifest=external, declaredLocal=len(paths) - external - len(deferred),
                deferred=deferred, distinctChunks=len(chunks), uniqueChunkBytes=sum(chunks.values()))


def matches(rule, row):
    """Match scalar parameters with the same boolean distinction as featureIdsForTask."""
    if rule['operation'] != row['operation']:
        return False
    for key, value in rule.get('params', {}).items():
        actual = row['params'].get(key)
        if value != actual or (type(value) is bool) != (type(actual) is bool):
            return False
    return True


def shared_runtime(features):
    """Runtime files fetched independently of the per-feature declarations."""
    # These runtime reads belong to the generic offline bundle, not to the
    # per-feature file lists. See tool-client.js, tool-models.js and
    # automatic-client.js in the pinned product.
    # m2ToolConfiguration reads the shared provider index even for custom
    # kernels. The DinoLizer and CFA bundles do not include the ONNX runtime.
    if features & {"m2.dinolizer","m2.dinolizer-mini","m2.cfa"}:
        yield "unified-assets/neural-runtime/manifest.json"
    if "composite" in features:
        # composite-client.js resolves both providers against its own runtimeBase.
        yield "composite-engine/vendor/d2prl/ort-wasm-simd-threaded.wasm"
        yield "composite-engine/vendor/m3-ort/ort-wasm-simd-threaded.asyncify.wasm"
    if "inspection.sherloq7c" in features:
        # The frozen 183 bridge selects a kernel according to the source palette.
        root = "unified-engine/vendor/frozen-sherloq7c183/experiments/"
        yield root+"target-memory-ringcert-general-kernel.wasm"
        yield root+"target-memory-ringcert-kernel.wasm"
    if features & {"m2.forgeryscope","resource.forgeryscope-panels"}:
        yield "unified-engine/.build/forgeryscope/prepare.wasm"
    if "m2.forgeryscope" in features:
        yield "unified-engine/.build/forgeryscope/sift.wasm"
    if features & {"analysis.complete","analysis.clones","clone.sift-g2nn-ransac-panels-text"}:
        yield "unified-assets/ocr/eng.traineddata"
    if "jpeg.quality" in features:
        yield "individual-assets/quality/model.json"
    if features & {"jpeg.quality","various.median"} or any(
            key.startswith(("ai.sources.","ai.localization.","segmentation.","clone.")) and
            not key.startswith(("clone.patchmatch-","clone.extended-patchmatch-")) for key in features):
        yield "individual-assets/individual-models.json"


def declared(assets, rows, *, include_core=True, extra_features=()):
    """Follow the most specific rules, then the feature dependencies, once each."""
    data = assets.metadata('feature-catalog.json')
    bundles = {item['id']: item for item in data['features']}
    recipes = {item['id']: item for item in assets.catalog['batch']}
    used, uncovered, standalone = set(), set(), set()

    def add(key):
        if key in used:
            return
        need(key in bundles, 'Unavailable asset feature: ' + key)
        used.add(key)
        for dependency in bundles[key]['dependsOn']:
            add(dependency)

    for key in extra_features:
        add(key)
    for row in resource_tasks(rows):
        add('core')
        # A selected equalization uses the same source-dependent native
        # kernels as the standalone tool. Ignore dormant 7C settings.
        equalization = row['params'].get('equalization')
        if isinstance(equalization, dict) and equalization.get('method') == 'sherloq7c':
            add('inspection.sherloq7c')
        recipe = recipes[row['config']]
        accepted = [(len(rule.get('params', {})), key) for key, item in bundles.items()
                    for rule in item['tasks'] if matches(rule, row)]
        if accepted:
            most = max(n for n, _ in accepted)
            for n, key in accepted:
                if n == most:
                    add(key)
        if recipe['gpuOnly']:
            standalone.add(row['operation'])
        elif not accepted:
            uncovered.add(row['config'])
        if recipe.get('kind') == 'automatic':
            add('ai.clones.d2prl')
            add('m2.forgeryscope')

    # The campaign already supplies its pinned common runtime. It needs
    # these additional runtime reads even when the offline core is omitted.
    paths = {name for key in used if include_core or key != 'core'
             for name in bundles[key]['resources']}
    paths.update(shared_runtime(used))
    unlisted = set(assets.files) - {name for item in bundles.values() for name in item['resources']}
    missing = paths - set(assets.files)
    standalone_specs = {}
    for model in assets.catalog['standalone']:
        if model['operation'] not in standalone:
            continue
        folder = model['operation'].removeprefix('m2.') + '/'
        standalone_specs[folder + 'model.json'] = (None, model['descriptorSha256'])
        # V3's descriptor and Mini2P's worker both use a digest-addressed graph.
        graph = model['graphSha256']
        standalone_specs[folder + 'graph/' + graph + '.onnx'] = (model['graphBytes'], graph)
        aux = folder + 'noiseprint/'
        for i, name in enumerate(('native.program.json', 'native.weights.f32')):
            item = model['auxiliary'][i] if i < len(model['auxiliary']) else {}
            standalone_specs[aux + name] = (item.get('bytes'), item.get('sha256'))
        if not model['auxiliary']:
            standalone_specs[aux + 'native-manifest.json'] = (None, None)

    info = dict(featureCount=len(used), declaredPaths=len(paths),
                features=sorted(used), unlistedManifestEntries=sorted(unlisted),
                missingManifestEntries=sorted(missing), unmatched=sorted(uncovered),
                standalone=sorted(standalone), manifestBytes=sum(
                    assets.files[n]['size'] for n in paths if n in assets.files))
    return paths, standalone_specs, info


def inspect(paths, name, size, digest, verify):
    path, layer = locate(paths, name)
    if not isinstance(path, Path):
        return path, layer, 0
    try:
        actual = path.stat().st_size
        if not actual or (size is not None and actual != size):
            return 'wrong-size', layer, actual
        if not digest:
            return 'present-unpinned', layer, actual
        if verify:
            return ('verified' if file_sha(path) == digest else 'wrong-digest'), layer, actual
        return ('size-only' if size is not None else 'present'), layer, actual
    except OSError:
        return 'unreadable', layer, 0


def audit(assets, trace, jobs, target, *, force_declared=False, full_hash=False, listing=False):
    blocked = Counter(j.blocked()[1] for j in jobs if j.blocked())
    # Never let a final valid repetition mask an earlier unmatched mode.
    active = {j.id: j for j in jobs if not j.blocked()}
    exact = observed_names(trace, list(active.values()), target) if not force_declared else None
    details, counts, origins = [], Counter(), Counter()
    verified_bytes = known_bytes = aligned_bytes = 0
    missing_chunks = set()
    declarations = None
    pins = dict(trace['external'])
    if exact:
        scope = 'observed'
        paths = exact
        need(all(p in assets.files or p in pins for p in paths), 'Missing asset identity')
        need(assets.deferred(paths) == restore_plan(trace, paths, assets.dependency)['deferred'],
             'Restore metadata conflicts with dependency manifest')
    elif active:
        scope = 'declared'
        paths, extras, declarations = declared(assets, [j.row for j in active.values()])
        # Startup reads application scripts outside the feature catalogue. Include the
        # shared bootstrap observed on Chromium, without promoting other manifest entries.
        if trace['runner'] == runner_digest() and target == trace['target']:
            paths.update(trace['common'])
        paths.update(extras)
        paths.update(('feature-catalog.json', 'dependency-config.json', assets.manifest_name))
        pins.update(extras)
    else:
        scope, paths = 'no-executable-case', set()

    for name in sorted(paths):
        file = assets.files.get(name)
        if file:
            size, digest = file['size'], file['sha256']
            origin = 'local-only' if file.get('localOnly') else 'manifest'
        else:
            size, digest = pins.get(name, (None, assets.keys.get(name)))
            origin = 'outside-manifest'
        state, layer, actual = inspect(assets.paths, name, size, digest, bool(exact) or full_hash)
        counts[state] += 1
        origins[origin] += 1
        known_bytes += size or 0
        if state == 'verified':
            verified_bytes += actual
        if state in {'verified', 'size-only'}:
            aligned_bytes += actual
        if state not in {'verified', 'size-only', 'present', 'present-unpinned'} and origin == 'manifest':
            missing_chunks.update(file['chunks'])
        if listing or (state not in {'verified', 'size-only', 'present'} and len(details) < 40):
            details.append(dict(path=name, state=state, origin=origin, layer=layer,
                                bytes=actual, expectedBytes=size, sha256=digest, declaredLocal=name in assets.local))

    unresolved = bool(declarations and (declarations['missingManifestEntries'] or declarations['unmatched']))
    absent = sum(n for k, n in counts.items() if k not in
                 {'verified', 'size-only', 'present', 'present-unpinned'})
    if not active or absent or unresolved or counts['present-unpinned']:
        code = 2
    elif exact and counts['verified'] == len(paths) and not blocked:
        code = 0
    else:
        code = 3
    return dict(schema='sherloq.asset-admission/1', exitCode=code, scope=scope,
                target=target, browserReference=trace['version'] if exact else None,
                selected=len(jobs), activeCases=len(active), blockers=dict(blocked),
                files=len(paths), origins=dict(origins), byState=dict(counts),
                declaredLocal=len(paths & assets.local),
                declaredBytesKnown=known_bytes, verifiedBytes=verified_bytes,
                bytesMatchingSizeOrDigest=aligned_bytes, unavailableOrInvalid=absent,
                rebuildChunks=len(missing_chunks),
                rebuildChunkBytes=sum(assets.manifest['chunks'][c] for c in missing_chunks),
                dependency=assets.dependency, declaration=declarations, entries=details)
