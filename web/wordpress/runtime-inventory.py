"""Canonical browser companions for a complete local source assembly.

Retain declared predecessor resources, add every current src/vendor companion,
and select one separately verified worker artifact. No Git or external checkout
is consulted and no model is synthesized or implicitly downloaded.
"""
import hashlib
import json
from pathlib import Path
import re

SUFFIXES={'.js','.mjs','.json','.wasm','.wgsl','.glsl','.vert','.frag','.onnx','.bin','.pack','.icc','.data','.mem','.ts'}


def file_sha256(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def selected(engine, kind, entry):
    """Bind the literal selector, its generated bundle and their two build records."""
    root = Path(engine)
    selector = 'src/engine-' + kind + '-entry.js'
    path = root / selector
    if not path.is_file():
        return None
    code = re.sub(r'(?m)^\s*//[^\n]*', '', path.read_text()).strip()
    pattern = (r'export\s+const\s+engine' + kind.title()
               + r"""URL\s*=\s*base\s*=>\s*new\s+URL\(\s*(['"])\./([\w.-]+)\1\s*,\s*base\s*\)\s*;?""")
    match = re.fullmatch(pattern, code)
    if not match:
        raise ValueError('Expected one literal ' + kind + ' selector')
    filename = match[2]
    if filename == entry:
        return None
    prefix = 'worker' if kind == 'worker' else 'engine-library'
    if not re.fullmatch(prefix + r'-bundle-[a-f0-9]+\.mjs', filename):
        raise ValueError('Unknown ' + kind + ' bundle')
    build = json.loads((root / 'worker-bundle-build.json').read_text())
    target = 'src/' + filename
    if (build.get('schema') != 'sherloq.worker-build/1' or
            kind == 'library' and build.get('engineLibrary', {}).get('bundle') != target):
        raise ValueError('Selector and build inventory differ: ' + kind)
    records = {}
    for name in (target, selector):
        rows = [row for row in build['artifacts'] if row['path'] == name]
        if len(rows) != 1:
            raise ValueError('Selector and build inventory differ: ' + name)
        record = rows[0]
        source = root / name
        if (not source.is_file() or source.stat().st_size != record['bytes']
                or file_sha256(source) != record['sha256']):
            raise ValueError('Build artifact identity differs: ' + name)
        records[name] = record
    return dict(records[target])


def selected_worker(engine):
    return selected(engine, 'worker', 'worker.js')


def selected_library(engine):
    return selected(engine, 'library', 'index.js')


def runtime_paths(engine):
    engine = Path(engine)
    root = engine.resolve()
    worker = selected_worker(engine)
    library = selected_library(engine)
    active = {item['path'] for item in (worker, library) if item}
    names = set()
    pins = {}
    lock = engine.parent / 'wordpress/runtime-source-lock.json'
    if lock.is_file():
        for runtime in json.loads(lock.read_text())['runtimes']:
            if Path(runtime['destination']).name == 'unified-engine':
                pins = runtime['files']
                for name in pins:
                    if Path(name).is_absolute() or '..' in Path(name).parts:
                        raise ValueError('Runtime path escapes canonical root')
                    if (engine / name).is_file():
                        names.add(name)
    # A release has an explicit experiments list. Standalone source fixtures
    # can also exercise new modules without a WordPress lock.
    folders = ('src', 'vendor') if pins else ('src', 'vendor', 'experiments')
    for directory in folders:
        for path in (engine / directory).rglob('*'):
            if not path.is_file():
                continue
            rel = path.relative_to(engine)
            if any(part.startswith('.') or part in {'node_modules', '__pycache__'} for part in rel.parts):
                continue
            notice = any(w in path.name.lower() for w in ('license', 'notice', 'copyright')) or path.name == 'README.ijg'
            magick = rel.parts[:4] == ('vendor', 'media', 'magick-native', 'licenses') and path.suffix.lower() == '.txt'
            if path.suffix.lower() in SUFFIXES or notice or magick:
                names.add(rel.as_posix())
    metadata = ('CONTRACT.md', 'LICENSE', 'NOTICE.md', 'package.json', 'package-lock.json',
                'runtime-manifest.json', 'worker-bundle-build.json')
    names.update(name for name in metadata if (engine / name).is_file())
    result = []
    for name in sorted(names):
        path = engine / name
        if re.fullmatch(r'(?:worker|engine-library)-bundle-[a-f0-9]+\.mjs', path.name) and name not in active:
            continue
        # Sparse assemblies can reuse external resources, but only when
        # the source lock independently pins the exact bytes for this path.
        if not path.resolve().is_relative_to(root):
            if name not in pins or file_sha256(path) != pins[name]:
                raise ValueError('Runtime companion escapes canonical root: ' + name)
        result.append(path)
    return result
