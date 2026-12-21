#!/usr/bin/env python3
"""Check TruFor product identities offline, without executing JavaScript or inference.

The default runtime-sources tree contains only code and metadata. For an
assembled --assets tree, check local graph/weight bytes or their manifest
records when the application loads them on demand. This is a static contract
test for the current JS forms. Review the assertions when those forms change.
"""
import argparse
import hashlib
import json
from pathlib import Path
import re
import runpy
import sys

SCRIPTS = Path(__file__).absolute().parent
# RuntimeSnapshot also runs this file under python -IB, without a search path
# for sibling scripts. Bind the adjacent implementation in that same tree.
COMPOSITION = runpy.run_path(str(SCRIPTS / 'trufor_composition.py'))
DEFAULT = SCRIPTS.parent / 'runtime-sources'
PRODUCT = 'trufor-product'
MINI = 'trufor-mini2p'
V3 = 'trufor-v3'
PACKAGE = 'unified-engine/package.json'
TRANSPORT = ('qualifiedTransportSha256', 'workspaceClientSha256', 'productEntrySha256', 'codeIdentity')


def equal(field, actual, expected):
    if actual != expected:
        raise ValueError(f'{field}: found {actual!r}, expected {expected!r}')


def unique(pairs):
    result = dict(pairs)
    if len(result) != len(pairs):
        raise ValueError('Duplicate JSON member')
    return result


def read_json(path):
    return json.loads(path.read_bytes(), object_pairs_hook=unique)


def digest(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def json_digest(value, *, sort=False, newline=False):
    data = json.dumps(value, separators=(',', ':'), sort_keys=sort, ensure_ascii=False)
    return hashlib.sha256((data + ('\n' if newline else '')).encode()).hexdigest()


# Keep string literals intact, ignore formatting and comments. Only match the
# known declarations and expressions, never a digest somewhere else in a file.
TOKEN = re.compile(r'''//[^\n]*|/\*.*?\*/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|[\w$]+|\S''', re.S)


def tokens(source):
    return ' '.join(t for t in TOKEN.findall(source) if not t.startswith(('//', '/*')))


def script(path, *required, embedded=None, unique_field=None):
    text = ' ' + tokens(path.read_text(encoding='utf-8')) + ' '
    for snippet in required:
        if ' ' + tokens(snippet) + ' ' not in text:
            raise ValueError(f'{path.name}: missing JS contract {snippet!r}')
    if unique_field:
        equal(f'{path.name}: {unique_field} occurrences', text.count(f' {unique_field} : '), 1)
    if embedded:
        prefix = ' ' + tokens(embedded) + ' '
        equal(f'{path.name}: {embedded} occurrences', text.count(prefix), 1)
        tail = text.partition(prefix)[2]
        value, end = json.JSONDecoder(object_pairs_hook=unique).raw_decode(tail)
        if not tail[end:].lstrip().startswith((',', ';')):
            raise ValueError(f'{path.name}: unexpected expression for {embedded}')
        return value


def check_mini(folder, model, graph):
    provenance = script(folder / 'hybrid.mjs', "import * as runtime from './runtime.mjs';",
                        'graphURL:options.hybridGraphURL}',
                        embedded='provenance:{truforMini2P:')
    for key in ('id', 'operation', 'graphSha256', 'guardProfile'):
        equal(f'hybrid.mjs truforMini2P.{key}', provenance[key], model[key])
    for key in ('schema', 'sha256'):
        equal(f'hybrid.mjs truforMini2P.codeIdentity.{key}',
              provenance['codeIdentity'][key], model['codeIdentity'][key])
    script(folder / 'tool-client.mjs',
           f"const OPERATION='m2.{MINI}';", f"const GRAPH='{graph}';",
           "new URL('./model.json',import.meta.url)", "model.operation!==OPERATION",
           f"model.schema!=='{model['schema']}'",
           "model.graphSha256!==GRAPH", f"model.guardProfile!=='{model['guardProfile']}'",
           f"model.attention.kind!=='{model['attention']['kind']}'",
           'usefulWorkCodeIdentity:model.codeIdentity,',
           'const identity=result.provenance?.truforMini2P;',
           'identity?.graphSha256!==GRAPH', f"identity.guardProfile!=='{model['guardProfile']}'",
           '||identity.codeIdentity?.sha256!==model.codeIdentity.sha256||',
           unique_field='usefulWorkCodeIdentity')
    script(folder / 'worker.mjs', f"hybridGraphURL:new URL('./graph/{graph}.onnx',import.meta.url)")
    script(folder / 'runtime.mjs', f'if(graphDigest!=="{graph}")throw')


def check_v3(folder, model, graph):
    # The single and paged workers forward a configured identity dynamically.
    script(folder / 'configuration.mjs',
           f"const OPERATION='m2.{V3}';", f"const MODEL='{model['id']}';",
           "modelURL=new URL('./model.json',import.meta.url)",
           'const model=validateModel(await response.json());',
           'test(model.codeIdentity?.sha256)', 'v3:{...model,graph:{...model.graph,url:graphURL}}',
           *(f"model.noiseprint?.{key}?.sha256!=='{model['noiseprint'][key]['sha256']}'"
             for key in ('weights', 'program')))
    script(folder / 'tool-client.mjs', 'const configuration=await truforV3Configuration({modelURL});',
           'usefulWorkCodeIdentity:configuration.v3.codeIdentity,',
           'const v3=result.provenance?.truforV3;', 'v3?.id!==configuration.v3.id',
           'v3.graphSha256!==configuration.v3.graph.sha256',
           'v3.guardProfile!==configuration.v3.guardProfile',
           'v3.planSha256===configuration.v3.stream.planSha256', unique_field='usefulWorkCodeIdentity')
    script(folder / 'hybrid.mjs', "import * as runtime from './runtime.mjs';",
           "import('./flux/product.mjs')", 'openPaged({budget,model:options.v3,',
           'graphURL:options.v3.graph.url,graphSha256:options.v3.graph.sha256,',
           'provenance:{truforV3:{id:options.v3.id,version:options.v3.version,profile:options.v3.profile,'
           'guardProfile:options.v3.guardProfile,graphSha256:session.verifiedSha256,'
           'instrumentedGraphSha256:DIAGNOSTIC_GRAPH_SHA256,codeIdentity:options.v3.codeIdentity,',
           unique_field='codeIdentity')
    script(folder / 'runtime.mjs', 'openDiagnosticGraph(graphResponse,graphSha256,',
           'verifiedSha256=opened.verifiedSha256;')
    script(folder / 'channel333.mjs', f"const SOURCE_SHA256='{graph}';",
           f"const SOURCE_BYTES={model['graph']['bytes']};")
    flux = folder / 'flux'
    script(flux / 'product.mjs',
           'const identity={graphSha256:model.verifiedSha256,planSha256:model.planSha256,'
           'referenceDiagnosticGraphSha256:DIAGNOSTIC_GRAPH_SHA256,guardProfile:v3.guardProfile}',
           'const provenance={truforV3:{id:v3.id,version:v3.version,profile:v3.profile,...identity,'
           'codeIdentity:v3.codeIdentity,', unique_field='codeIdentity')
    script(flux / 'weights.mjs', 'graph.sha256!==sourceSha256',
           f"graph.bytes!=={model['graph']['bytes']})")
    script(flux / 'sessions.mjs', f"v3.guardProfile!=='{model['guardProfile']}'",
           'verifiedSha256:sourceSha256,', 'v3.stream.planSha256!==planSha256')
    stream = model['stream']
    fragments = script(flux / 'plan.mjs', f"const sourceSha256='{graph}';",
                       f"const planSha256='{stream['planSha256']}';", embedded='export const fragments=')
    equal('plan.mjs planSha256', json_digest(fragments, sort=True), stream['planSha256'])
    equal('plan.mjs sessions', len(fragments), stream['sessions'])


def source_names(root):
    # A staged tree may expose complete subdirectories (e.g. ort/) by link.
    # Path.rglob() on Python 3.11 would skip files inside those directories.
    pending = [(root / name, set()) for name in (MINI, V3, PRODUCT)]
    while pending:
        directory, ancestors = pending.pop()
        resolved = directory.resolve()
        if resolved in ancestors:
            raise ValueError(f'Cyclic TruFor source directory: {directory}')
        for path in directory.iterdir():
            if path.is_dir():
                pending.append((path, ancestors | {resolved}))
            elif path.suffix in {'.mjs', '.json'}:
                yield path.relative_to(root).as_posix()


def check_inventory(root, files):
    declared = {name for name in files if name.startswith((MINI + '/', V3 + '/', PRODUCT + '/'))
                and name.endswith(('.mjs', '.json'))}
    actual = set(source_names(root))
    if declared != actual:
        raise ValueError(f'TruFor inventory differs: missing source {sorted(declared - actual)}, '
                         f'missing manifest entry {sorted(actual - declared)}')
    # The receipt in hybrid.mjs is part of the raw delivery bytes. Never use
    # the normalized composition hash here. The shell has its own inventory.
    for name in sorted(actual | set(COMPOSITION['SHARED']) | {PACKAGE}):
        record = files.get(name)
        if not isinstance(record, dict):
            raise ValueError(f'{name}: missing manifest entry')
        path = root / name
        equal(name + ' manifest size', path.stat().st_size, record.get('size'))
        equal(name + ' manifest sha256', digest(path), record.get('sha256'))


def check_asset(root, files, name, sha256, size=None, *, binary=False, metadata_only=False):
    path = root / name
    if not re.fullmatch('[0-9a-f]{64}', sha256) or (size is not None and (type(size) is not int or size < 1)):
        raise ValueError(f'{name}: invalid asset descriptor')
    if files is not None:
        record = files.get(name)
        if not isinstance(record, dict):
            raise ValueError(f'{name}: missing manifest entry')
        equal(name + ' manifest sha256', record.get('sha256'), sha256)
        if size is not None:
            equal(name + ' manifest size', record.get('size'), size)
    if binary and (metadata_only or not path.exists()) and (files is not None or root.name == 'runtime-sources'):
        return 'manifest' if files is not None else 'source reference'
    equal(name + ' sha256', digest(path), sha256)
    if size is not None:
        equal(name + ' bytes', path.stat().st_size, size)
    return 'file'


def check_model(root, files, name, identity, metadata_only):
    folder = root / name
    model = read_json(folder / 'model.json')
    equal('model schema', model['schema'], f'sherloq.{name}/1')
    equal('operation', model['operation'], 'm2.' + name)
    equal('codeIdentity.schema', model['codeIdentity']['schema'], 'sherloq.useful-work-code/1')
    for key in (*TRANSPORT, 'baseCodeSha256', 'graphSha256', 'transportSha256'):
        if not re.fullmatch('[0-9a-f]{64}', identity[key]):
            raise ValueError(f'integration.json: malformed {key}')
    graph = identity['graphSha256']
    equal('model graph', model['graphSha256'] if name == MINI else model['graph']['sha256'], graph)
    equal('model guardProfile', model['guardProfile'], identity['guardProfile'])
    equal('model codeIdentity.sha256', model['codeIdentity']['sha256'], identity['codeIdentity'])
    script(folder / 'worker.mjs', "import('./hybrid.mjs')")
    script(folder / 'tool-client.mjs', "new URL('./worker.mjs',import.meta.url)")
    (check_mini if name == MINI else check_v3)(folder, model, graph)
    equal('workspaceClientSha256', digest(folder / 'tool-client.mjs'), identity['workspaceClientSha256'])
    transport = {key: identity[key] for key in TRANSPORT}
    equal('transportSha256', json_digest(transport, sort=True, newline=True), identity['transportSha256'])

    noise = read_json(folder / 'noiseprint/native-manifest.json')
    if name == V3:
        equal('graph.url', model['graph']['url'], f'./graph/{graph}.onnx')
        equal('noiseprint.url', model['noiseprint']['url'], './noiseprint/')
        for key in ('weights', 'program'):
            equal('noiseprint.' + key, model['noiseprint'][key], noise[key])
    for key, filename in [('weights', 'native.weights.f32'), ('program', 'native.program.json')]:
        spec = noise[key]
        equal('noiseprint.' + key + '.file', spec['file'], filename)
        mode = check_asset(root, files, f'{name}/noiseprint/{filename}', spec['sha256'],
                           spec['bytes'], binary=key == 'weights', metadata_only=metadata_only)
        if key == 'weights':
            weights = mode
    source = check_asset(root, files, f'{name}/graph/{graph}.onnx', graph,
                         model.get('graph', {}).get('bytes'), binary=True, metadata_only=metadata_only)
    return {'codeIdentity': identity['codeIdentity'], 'graph': source, 'noiseprintWeights': weights}


def verify(root, manifest=None):
    """Check delivered sources and binary references without opening snapshot blobs.

    All JS and JSON in scope are checked against the manifest and read from
    root. RuntimeSnapshot owns binary reconstruction and the shell inventory.
    """
    root = Path(root).absolute()
    metadata_only = manifest is not None
    if manifest is None and (root / '__manifest.json').exists():
        manifest = read_json(root / '__manifest.json')
    files = None
    if manifest is not None:
        if not isinstance(manifest, dict) or not isinstance(manifest.get('files'), dict):
            raise ValueError('Missing TruFor resource inventory')
        files = manifest['files']
    product = root / PRODUCT
    data = read_json(product / 'integration.json')
    equal('integration schema', data['schema'], 'sherloq.trufor-product/1')
    models = data['models']
    equal('integration models', sorted(models), sorted(('m2.' + MINI, 'm2.' + V3)))
    script(product / 'tool-client.mjs', "new URL('./integration.json',import.meta.url)",
           "TRUFOR_OPERATIONS=Object.freeze(['m2.trufor','m2.trufor-v3','m2.trufor-mini2p',])",
           'const identity=integration.models?.[operation];',
           "operation==='m2.trufor-v3'?await(await import('../trufor-v3/tool-client.mjs'))."
           "createTruforV3ToolClient(options):await(await import('../trufor-mini2p/tool-client.mjs'))."
           "createTruforMini2PToolClient(options)")
    entry = digest(product / 'tool-client.mjs')
    report = {}
    for operation, identity in models.items():
        try:
            equal('productEntrySha256', entry, identity['productEntrySha256'])
            report[operation] = check_model(root, files, operation[3:], identity, metadata_only)
        except (KeyError, TypeError, ValueError, OSError) as exc:
            raise ValueError(f'{operation}: {exc}') from exc
    package = root / PACKAGE
    equal('engine packageSha256', digest(package), data['engine']['packageSha256'])
    equal('engine version', read_json(package)['version'], data['engine']['version'])
    unsigned = {k: v for k, v in data.items() if k != 'sha256'}
    equal('integration sha256', json_digest(unsigned), data['sha256'])
    if files is not None:
        check_inventory(root, files)
    COMPOSITION['check_composition'](root, data)
    return report


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--assets', type=Path, default=DEFAULT, help='runtime-sources or assembled assets directory')
    args = parser.parse_args()
    try:
        print(json.dumps(verify(args.assets.absolute()), indent=2))
    except (OSError, KeyError, TypeError, ValueError) as error:
        sys.exit(f'TruFor identity check failed: {error}')
