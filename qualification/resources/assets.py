"""Resolve a layered asset tree as the browser server sees it. Never follow a remote URL."""
from __future__ import annotations

import hashlib
import os
from pathlib import Path
import re

from lab.codec import HEX, ROOT, decode, file_sha, load, need, sha
from plans.catalog import inventory

HERE = Path(__file__).resolve().parent
RECEIPT = HERE / 'smoke.json'
FORMAT = 'sherloq.asset-trace/1'


def scratch():
    """Exclude temporary browser data and links from the harness source fingerprint."""
    folder = HERE / 'artifacts'
    folder.mkdir(exist_ok=True)
    need(not folder.is_symlink() and folder.is_dir(), 'Invalid temporary work area')
    return folder


def relative_name(name):
    need(isinstance(name, str) and name and not re.search(r'[\\:%?#\x00-\x1f]', name),
         'Invalid asset path')
    for i, part in enumerate(name.split('/')):
        internal = i == 1 and part == '.build' and name.startswith('unified-engine/.build/')
        need(part and (not part.startswith('.') or internal)
             and part != 'private' and not part.startswith('private-'), 'Invalid asset component')
    return name


def roots(value=None):
    raw = value if value is not None else os.environ.get('SHERLOQ_ASSETS', '')
    names = raw.split(os.pathsep)
    need(names and all(Path(name).is_absolute() and not name.startswith(('//', '\\\\'))
                       for name in names), 'Set SHERLOQ_ASSETS to absolute local asset directories')
    try:
        paths = tuple(Path(name).resolve(strict=True) for name in names)
        need(all(p.is_dir() for p in paths), 'Invalid asset directory')
    except OSError as exc:
        raise ValueError('Asset directory unavailable') from exc
    return paths


def locate(paths, name):
    """First existing entry wins. An escaping link masks every lower layer."""
    relative_name(name)
    for index, base in enumerate(paths, 1):
        try:
            file = (base / name).resolve(strict=True)
            if not any(file.is_relative_to(root) for root in paths):
                return 'outside-roots', index
            if not file.is_file():
                return 'not-file', index
            return file, index
        except (FileNotFoundError, NotADirectoryError):
            continue
        except (OSError, RuntimeError):
            return 'unreadable', index
    return 'missing', None


class Assets:
    def __init__(self, paths):
        self.paths = paths
        self.catalog = inventory()
        self.build = self.catalog['identity']
        self.keys = {k: v['sha256'] for k, v in self.catalog['sources'].items()}
        self.dependency = self.build['dependency']
        self.manifest_name = 'dependency-manifest-' + self.dependency + '.json'
        config = self.metadata('dependency-config.json')
        need(config['manifest'] == self.dependency, 'Unexpected dependency version')
        self.manifest = self.metadata(self.manifest_name)
        need(self.manifest['schema'] == 'sherloq.dependencies/1', 'Unsupported manifest')
        self.files = self.manifest['files']
        self.local = set(self.manifest.get('localFiles', []))

    def metadata(self, name):
        path, _ = locate(self.paths, name)
        need(isinstance(path, Path) and path.stat().st_size <= 8_000_000,
             'Unavailable application metadata: ' + name)
        raw = path.read_bytes()
        need(hashlib.sha256(raw).hexdigest() == self.keys[name], 'Wrong metadata digest: ' + name)
        return decode(raw)

    def deferred(self, names):
        # localFiles is a declaration, not a local filesystem observation.
        relevant = (set(names) & set(self.files)) - self.local
        need(not any(self.files[n].get('localOnly') for n in relevant),
             'Local-only data cannot enter a chunk restore plan')
        chunks = self.manifest['chunks']
        return {name: dict(bytes=self.files[name]['size'], sha256=self.files[name]['sha256'],
                           chunks=[[c, chunks[c]] for c in self.files[name]['chunks']])
                for name in sorted(relevant)}

    def pin(self, name):
        path, _ = locate(self.paths, name)
        need(isinstance(path, Path), 'Missing requested file: ' + name)
        digest = file_sha(path)
        if name in self.keys:
            need(digest == self.keys[name], 'Unexpected entry point: ' + name)
        if name in self.files:
            spec = self.files[name]
            need(digest == spec['sha256'] and path.stat().st_size == spec['size'],
                 'Observed source conflicts with the dependency manifest: ' + name)
            return None
        return [path.stat().st_size, digest]


def signature(job):
    return sha([job.row, list(job.modes)])


def case_key(job):
    """A template on several input files represents several traces."""
    ident = job.row["id"]
    sample = job.row.get("sample")
    return ident if sample is None else ident+":"+sample


# The twelve access observations use the worker, the dynamically opened
# analysis entry point and the HTTP observer. Include their local static
# imports: scientific.mjs can itself load a product-side hashing module.
RUNNER_FILES = (
    "resources/access.mjs", "port/album.mjs", "port/image-extensions.json",
    *(f"browser/{name}.mjs" for name in (
        "worker", "guardian", "server", "segments", "engine", "inputs", "fixtures",
        "profile", "backend", "lifecycle", "clone-execution")),
    *(f"science/{name}.mjs" for name in (
        "scientific", "traces", "metrics", "oracles", "raster", "properties", "jpeg",
        "field-trace", "npz-layout", "npz-traces", "model-identity", "plane-regions", "region-binding")),
)


def runner_digest():
    return sha({name: file_sha(ROOT / name) for name in RUNNER_FILES})


def receipt():
    raw = load(RECEIPT)
    checksum = raw.pop('sha256')
    need(raw['schema'] == FORMAT and checksum == sha(raw), 'Inconsistent workload trace')
    need(raw['build'] == inventory()['identity']['sha256'], 'Trace is for another build')
    need(raw['target'] == 'chromium' and raw['cases'] and raw['common'], 'Invalid trace')
    paths = set(raw['common'])
    for item in raw['cases'].values():
        paths.update(item['additional'])
    for name in paths:
        relative_name(name)
    need(set(raw['external']) <= paths, 'Unknown trace entry')
    for size, digest in raw['external'].values():
        need(type(size) is int and size > 0 and HEX.fullmatch(digest), 'Invalid external asset')
    need(set(raw['deferred']) <= paths - set(raw['external']), 'Invalid chunk selection')
    for item in raw['deferred'].values():
        need(HEX.fullmatch(item['sha256']) and item['bytes'] > 0 and
             all(HEX.fullmatch(c) and type(n) is int and n > 0 for c, n in item['chunks'])
             and sum(n for _, n in item['chunks']) == item['bytes'], 'Invalid chunk declaration')
    return raw
