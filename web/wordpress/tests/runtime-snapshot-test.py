"""Complete snapshots reject changed sources, locks and executable bytes."""
from pathlib import Path
import hashlib
import importlib.util
import json
import tempfile
import unittest

spec = importlib.util.spec_from_file_location('snapshot', Path(__file__).resolve().parents[1]/'runtime-snapshot.py')
snapshot = importlib.util.module_from_spec(spec)
spec.loader.exec_module(snapshot)


class SnapshotIntegrity(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.repo = Path(self.temporary.name)
        self.root = self.repo/'web/wordpress'
        self.data = b'export const value = 1;\n'
        self.source = self.write('web/engine-source/src/example.js', self.data)
        lock = self.write('web/wordpress/runtime-lock.json', b'{}\n')
        manifest = {'schema':'sherloq.dependencies/1','remoteBase':None,
            'files':{'unified-engine/src/example.js':{'size':len(self.data),
                'sha256':self.source['sha256'],'chunks':[self.source['sha256']]}},
            'chunks':{self.source['sha256']:len(self.data)}}
        m = self.write('web-assets/manifest-template.json', json.dumps(manifest).encode())
        self.receipt = {'schema':'sherloq.runtime-snapshot/1','manifest':m,
                        'locks':{'delivered':lock},'canonicalFiles':[self.source]}
        self.save()

    def write(self, name, data):
        path = self.repo/name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
        return {'file':name,'bytes':len(data),'sha256':hashlib.sha256(data).hexdigest()}

    def save(self):
        self.write('web/wordpress/runtime-patches/current-snapshot.json',json.dumps(self.receipt).encode())

    def test_finalized_versioned_clients_and_deferred_resources(self):
        self.receipt['uiVersion'] = '1.2.3'
        self.save()
        overlay = snapshot.RuntimeSnapshot(self.root)
        plugin = self.repo / 'private/sherloq-browser'
        assets = plugin / 'assets'
        assets.mkdir(parents=True)
        (plugin / 'sherloq-browser.php').write_text(' * Version: 1.2.3\n')
        encode = lambda obj: json.dumps(obj, sort_keys=True).encode()
        delivered = lambda name, path, version: path.read_bytes() + b'?v=' + version.encode()
        raw = encode(overlay.manifest)
        identity = snapshot.digest(raw)
        for name in ('__manifest.json', 'dependency-manifest-' + identity + '.json'):
            (assets / name).write_bytes(raw)
        config = assets / 'dependency-config.json'
        config.write_bytes(encode(dict(enabled=True, manifest=identity)))
        shell = dict(version='1.2.3', manifest=identity, files={})
        for name in ('tool-client.js', 'batch-catalog.js', 'ocr-assets.js'):
            source = self.root / 'sherloq-browser/assets' / name
            source.parent.mkdir(parents=True, exist_ok=True)
            source.write_bytes(name.encode())
            data = delivered(name, source, '1.2.3')
            (assets / name).write_bytes(data)
            shell['files'][name] = dict(size=len(data), sha256=snapshot.digest(data))
        (assets / 'offline-shell.json').write_bytes(encode(shell))
        verify = lambda: overlay.verify_finalized(plugin, None, delivered, encode)
        self.assertEqual(verify(), identity)
        with self.assertRaisesRegex(ValueError, 'resource inventory'):
            overlay.verify_finalized(plugin, 'different', delivered, encode)
        extra = assets / 'unified-engine/src/example.js'
        extra.parent.mkdir(parents=True)
        extra.write_bytes(b'stale')
        with self.assertRaisesRegex(ValueError, 'delivery differs'):
            verify()
        extra.write_bytes(self.data)
        self.assertEqual(verify(), identity)
        client = assets / 'tool-client.js'
        client.write_bytes(b'tool-client.js?v=1.2.2')
        shell['files'][client.name]['sha256'] = snapshot.digest(client.read_bytes())
        (assets / 'offline-shell.json').write_bytes(encode(shell))
        with self.assertRaisesRegex(ValueError, 'tool-client.js'):
            verify()
        config.write_bytes(encode(dict(enabled=True, manifest='stale')))
        with self.assertRaisesRegex(ValueError, 'manifest selection'):
            verify()

    def test_exact_sources_and_delivery(self):
        value = snapshot.RuntimeSnapshot(self.root)
        self.assertEqual(value.apply('unified-engine/src/example.js', self.data, b'other wrapper'),self.data)

    def test_changed_canonical_source(self):
        self.write(self.source['file'], b'changed')
        with self.assertRaises(ValueError):
            snapshot.RuntimeSnapshot(self.root)

    def test_changed_lock(self):
        self.write('web/wordpress/runtime-lock.json',b'changed')
        with self.assertRaises(ValueError):
            snapshot.RuntimeSnapshot(self.root)

    def test_changed_delivery(self):
        value = snapshot.RuntimeSnapshot(self.root)
        with self.assertRaises(ValueError):
            value.apply('unified-engine/src/example.js',self.data+b'changed',self.data)

    def test_unknown_delivery(self):
        with self.assertRaises(ValueError):
            snapshot.RuntimeSnapshot(self.root).apply('unreviewed.js',self.data,self.data)

    def test_parent_path_refused(self):
        self.receipt['canonicalFiles'][0]['file']='../outside.js'
        self.save()
        with self.assertRaises(ValueError):
            snapshot.RuntimeSnapshot(self.root)

    def test_unlisted_shader_refused_despite_consistent_locks(self):
        self.write('web/engine-source/vendor/ela-gpu/ela-jpeg.wgsl', b'@compute @workgroup_size(1) fn main() {}')
        with self.assertRaisesRegex(ValueError, 'companion missing'):
            snapshot.RuntimeSnapshot(self.root)

    def test_unreferenced_chunk_cannot_change_the_deployed_identity(self):
        path = self.repo / self.receipt['manifest']['file']
        value = json.loads(path.read_bytes())
        value['chunks']['0' * 64] = 1
        self.receipt['manifest'] = self.write(self.receipt['manifest']['file'], json.dumps(value).encode())
        self.save()
        with self.assertRaisesRegex(ValueError, 'unreferenced chunks'):
            snapshot.RuntimeSnapshot(self.root)

    def test_unlisted_model_refused_despite_consistent_locks(self):
        self.write('web/engine-source/vendor/model/graph.onnx', b'model')
        with self.assertRaisesRegex(ValueError, 'companion missing'):
            snapshot.RuntimeSnapshot(self.root)

    def test_unlisted_notice_refused(self):
        self.write('web/engine-source/vendor/native/NOTICE.txt', b'Component notice')
        with self.assertRaisesRegex(ValueError, 'companion missing'):
            snapshot.RuntimeSnapshot(self.root)

    def test_build_source_is_not_a_browser_resource(self):
        self.write('web/engine-source/vendor/native/build.cpp', b'// compiler input')
        snapshot.RuntimeSnapshot(self.root)

    def test_pdf_query_does_not_replace_the_required_module(self):
        self.write('web/wordpress/sherloq-browser/assets/pdf-native-library.js',
                   ("export * from './batch-vendor/pdf.mjs?sherloq-display=1-"+'0'*64+"';").encode())
        with self.assertRaisesRegex(ValueError, 'PDF display binding differs'):
            snapshot.RuntimeSnapshot(self.root)


if __name__=='__main__':
    unittest.main()
