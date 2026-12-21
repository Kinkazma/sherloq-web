"""Validate the complete current runtime snapshot without replaying old layers.

Historical receipts retain their original meaning. The current snapshot pins
the canonical inputs, both locks and the complete resource catalogue separately.
No build derives new trusted identities from an unreviewed working directory.
"""
import hashlib
import json
import re
import runpy
from pathlib import Path, PurePosixPath


def digest(data):
    return hashlib.sha256(data).hexdigest()


def validate_companions(repository, manifest):
    """Check source-owned runtime companions independently of the inventory.

    Compiler sources and native oracle/build inputs are not browser resources.
    Browser modules, shader sources, model graphs and component notices are.
    A self-consistent lock cannot establish that those files were all included.
    """
    engine = repository / 'web/engine-source'
    runtime_suffixes = {'.js', '.mjs', '.json', '.wasm', '.wgsl', '.glsl',
                        '.vert', '.frag', '.onnx', '.bin', '.pack', '.icc',
                        '.data', '.mem', '.ts'}
    checked = 0
    for directory in ['src', 'vendor']:
        for path in sorted((engine / directory).rglob('*')):
            if not path.is_file():
                continue
            notice = (any(part in path.name.lower() for part in
                          ['license', 'notice', 'copyright']) or path.name == 'README.ijg')
            if path.suffix.lower() not in runtime_suffixes and not notice:
                continue
            name = 'unified-engine/' + path.relative_to(engine).as_posix()
            record = manifest['files'].get(name)
            if record is None:
                raise ValueError('Source-owned runtime companion missing: ' + name)
            # JS receives the reviewed transport wrapper. Other companions
            # must remain exactly the canonical source bytes.
            if path.suffix not in {'.js', '.mjs'}:
                data = path.read_bytes()
                if len(data) != record['size'] or digest(data) != record['sha256']:
                    raise ValueError('Runtime companion identity differs: ' + name)
            checked += 1
    # Content-addressed PDF bindings must resolve to that exact module, rather
    # than merely adding a revision query to a different PDF.js implementation.
    assets = repository / 'web/wordpress/sherloq-browser/assets'
    facade = assets / 'pdf-native-library.js'
    if facade.exists():
        bindings = re.findall(r"['\"]\./([^'\"]+\.mjs)(?:\?[^'\"]*)?['\"]", facade.read_text())
        for name in bindings:
            expected = re.search(r'(?<![a-f0-9])([a-f0-9]{64})(?![a-f0-9])', name)
            if expected and manifest['files'].get(name, {}).get('sha256') != expected[1]:
                raise ValueError('Native PDF display binding differs: ' + name)
        # Refuse the former query-only binding even when its old target exists.
        for name, identity in re.findall(r"['\"]\./([^'\"?]+)\?sherloq-display=1-([a-f0-9]{64})['\"]", facade.read_text()):
            if manifest['files'].get(name, {}).get('sha256') != identity:
                raise ValueError('Native PDF display binding differs: ' + name)
    return checked


def validate_model_identities(repository, manifest):
    """Check the final resource identities, without loading model weights."""
    files = manifest['files']
    # Small fixture manifests and older builds may have neither model family.
    if not any(k.startswith(('trufor-mini2p/', 'trufor-product/', 'trufor-v3/')) for k in files):
        return
    scripts = repository / 'web/scripts'
    runtime = repository / 'web/runtime-sources'
    verify = runpy.run_path(str(scripts / 'check-trufor-identities.py'))['verify']
    verify(runtime, manifest)
    audit = runpy.run_path(str(scripts / 'check-model-descriptors.py'))['verify']
    audit(repository, manifest)


class RuntimeSnapshot:
    snapshot = True

    def __init__(self, root):
        root = Path(root)
        repository = root.parents[1]
        receipt = json.loads((root / 'runtime-patches/current-snapshot.json').read_bytes())
        if receipt.get('schema') != 'sherloq.runtime-snapshot/1':
            raise ValueError('Unsupported complete runtime snapshot')

        def read(record):
            name = record['file']
            parts = PurePosixPath(name)
            if parts.is_absolute() or any(p in ('', '.', '..') for p in name.split('/')) or '\\' in name:
                raise ValueError('Unsafe runtime snapshot input')
            data = (repository / name).read_bytes()
            if len(data) != record['bytes'] or digest(data) != record['sha256']:
                raise ValueError('Runtime snapshot input differs: ' + name)
            return data

        manifest = json.loads(read(receipt['manifest']))
        for record in receipt['locks'].values():
            read(record)
        for record in receipt['canonicalFiles']:
            read(record)
        if manifest.get('schema') != 'sherloq.dependencies/1' or manifest.get('remoteBase') is not None:
            raise ValueError('A source snapshot must have an unconfigured resource origin')
        if any(sum(manifest['chunks'][h] for h in item['chunks']) != item['size']
               for item in manifest['files'].values()):
            raise ValueError('Runtime snapshot resource extents differ')
        referenced = {h for item in manifest['files'].values() for h in item['chunks']}
        if set(manifest['chunks']) != referenced:
            raise ValueError('Current runtime snapshot contains unreferenced chunks')
        self.companions_checked = validate_companions(repository, manifest)
        validate_model_identities(repository, manifest)
        self.files = {name: {'file': name, 'after': record}
                      for name, record in manifest['files'].items()}
        self.extra_resources = {}
        self.receipts = []
        self.predecessor = {}
        self.receipt = receipt
        self.root = root
        self.manifest = manifest

    def verify_finalized(self, plugin, origin, delivery_bytes, encode):
        """Check the final WordPress bytes after versioning and any private additions."""
        plugin = Path(plugin)
        assets = plugin / 'assets'
        version = self.receipt['uiVersion']
        header = re.search(r'Version:\s*([\d.]+)', (plugin / 'sherloq-browser.php').read_text())
        if not header or header[1] != version:
            raise ValueError('Final plugin version differs from the reviewed snapshot')
        # Only the configured origin may differ from the reviewed resource inventory.
        raw = encode(dict(self.manifest, remoteBase=origin))
        identity = digest(raw)
        for name in ('__manifest.json', 'dependency-manifest-' + identity + '.json'):
            if (assets / name).read_bytes() != raw:
                raise ValueError('Final resource inventory differs: ' + name)
        cfg = json.loads((assets / 'dependency-config.json').read_bytes())
        shell = json.loads((assets / 'offline-shell.json').read_bytes())
        if (cfg['manifest'] != identity or shell['manifest'] != identity or shell['version'] != version
                or cfg['enabled'] is not True):
            raise ValueError('Final manifest selection differs')
        self.verify_model_clients(assets, version, delivery_bytes)
        return identity

    def verify_model_clients(self, assets, version, delivery_bytes, *, overrides=None):
        """Check model-facing UI modules in both installers and local archives."""
        if overrides is not None:
            validate_model_identities(self.root.parents[1], overrides)
        shell = json.loads((assets / 'offline-shell.json').read_bytes())
        if shell['version'] != version:
            raise ValueError('Final shell version differs')
        # The source composition includes tool-client.js. The WP build rewrites
        # import URLs. Check the exact transformed bytes, never strip query strings.
        for name in ('tool-client.js', 'batch-catalog.js', 'ocr-assets.js'):
            source = self.root / 'sherloq-browser/assets' / name
            expected = delivery_bytes('assets/' + name, source, version)
            if (assets / name).read_bytes() != expected or shell['files'][name] != {
                    'size': len(expected), 'sha256': digest(expected)}:
                raise ValueError('Final model client differs: ' + name)
        # Deferred modules may be absent from the installer. Any bundled
        # overrides must still agree with the reviewed raw resource bytes.
        for path in assets.rglob('*'):
            if path.suffix not in ('.mjs', '.js', '.json') or not path.is_file():
                continue
            name = path.relative_to(assets).as_posix()
            if name in self.files:
                self.apply(name, path.read_bytes(), None)

    def apply(self, relative, source, adapted):
        record = self.files.get(relative)
        if record is None:
            raise ValueError('Unreviewed runtime snapshot resource: ' + relative)
        expected = record['after']
        if len(source) != expected['size'] or digest(source) != expected['sha256']:
            raise ValueError('Runtime snapshot delivery differs: ' + relative)
        # restore-dependencies materializes the reviewed delivered bytes. Keep
        # them exact rather than adding a second transport wrapper.
        return source
