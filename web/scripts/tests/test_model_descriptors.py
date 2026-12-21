"""Small offline fixtures for the public model descriptor check."""
import hashlib
import json
from pathlib import Path
import runpy
import tempfile
import unittest

CHECK = runpy.run_path(str(Path(__file__).absolute().parents[1] / 'check-model-descriptors.py'))
Inventory = CHECK['Inventory']


class DescriptorTests(unittest.TestCase):
    def setUp(self):
        tree = tempfile.TemporaryDirectory()
        self.addCleanup(tree.cleanup)
        self.root = Path(tree.name)
        self.files = {}
        self.index = Inventory(self.root, {'files': self.files})

    def add(self, name, raw):
        digest = hashlib.sha256(raw).hexdigest()
        self.files[name] = dict(size=len(raw), sha256=digest, chunks=[digest])
        piece = self.root / 'web-assets/chunks' / (digest + '.bin')
        piece.parent.mkdir(parents=True, exist_ok=True)
        piece.write_bytes(raw)
        return piece

    def test_single_chunk_and_stale_mirror(self):
        name = 'example/manifest.json'
        piece = self.add(name, b'{"ok":1}')
        self.assertEqual(self.index.descriptor(name), {'ok': 1})
        mirror = self.root / CHECK['ASSETS'] / name
        mirror.parent.mkdir(parents=True)
        mirror.write_bytes(b'{"ok":2}')
        with self.assertRaisesRegex(ValueError, 'Metadata differs'):
            self.index.descriptor(name)
        mirror.write_bytes(piece.read_bytes())
        piece.unlink()
        self.assertEqual(self.index.descriptor(name), {'ok': 1})
        piece.write_bytes(b'{"ok":0}')
        with self.assertRaisesRegex(ValueError, 'Metadata differs'):
            self.index.descriptor(name)

    def test_ambiguous_descriptor_and_missing_inventory(self):
        self.add('duplicate.json', b'{"model":"a","model":"b"}')
        with self.assertRaisesRegex(ValueError, 'Duplicate JSON member'):
            self.index.descriptor('duplicate.json')
        with self.assertRaisesRegex(ValueError, 'Incomplete model descriptor inventory'):
            CHECK['verify'](self.root, {'files': {}})

    def test_two_references_need_no_model_file(self):
        target = 'example/model.onnx'
        self.files[target] = {'sha256': '1' * 64, 'size': 500_000_000}
        spec = {'sha256': '1' * 64, 'bytes': 500_000_000}
        for path in (target, 'other/../' + target):
            self.index.record('example', path, spec)
        self.assertEqual((self.index.groups['example'], len(self.index.paths)), (2, 1))
        for change in ({'sha256': '2' * 64}, {'bytes': 500_000_001}, {'bytes': True}):
            with self.assertRaises(ValueError):
                self.index.record('example', target, {**spec, **change})

    def test_batch_and_gpu_pins_are_independent(self):
        def spec(name, value):
            self.files[name] = {'sha256': value * 64, 'size': 10}
            return {'url': '../' + name, 'sha256': value * 64, 'bytes': 10}

        cpu, gpu = spec('cpu.onnx', '1'), spec('gpu.onnx', '2')
        data = {'m3': {'eloftr': cpu}, 'segmentation': {'example': {**cpu, 'gpu': gpu}}}
        self.add('individual-assets/individual-models.json', json.dumps(data).encode())
        first = "bytes:10,sha256:'" + cpu['sha256'] + "'"
        second = "bytes:10,sha256:'" + gpu['sha256'] + "'"
        self.add('unified-engine/src/efficient-loftr-assets.js',
                 f'export const EFFICIENT_LOFTR_ASSET=Object.freeze({{{first}}});'.encode())
        table = 'unified-engine/experiments/segmentation/models.js'
        self.add(table, f"  'example': Object.freeze({{{first},gpu:Object.freeze({{{second}}})}})".encode())
        batch = self.root / CHECK['ASSETS'] / 'batch-catalog.js'
        batch.parent.mkdir(parents=True)
        pins = "const neuralReceiptPins={\n 'example':{models:['%s','%s']},\n};"
        batch.write_text(pins % (cpu['sha256'], gpu['sha256']), encoding='utf-8')
        CHECK['individual'](self.index)
        batch.write_text(pins % (gpu['sha256'], cpu['sha256']), encoding='utf-8')
        with self.assertRaisesRegex(ValueError, 'Batch model receipt'):
            CHECK['individual'](self.index)
        self.add(table, f"  'example': Object.freeze({{{first},gpu:Object.freeze({{{first}}})}})".encode())
        with self.assertRaisesRegex(ValueError, 'example GPU'):
            CHECK['individual'](self.index)


if __name__ == '__main__':
    unittest.main()
