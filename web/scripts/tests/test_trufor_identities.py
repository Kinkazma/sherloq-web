#!/usr/bin/env python3
"""Exercise the delivery check on real sources and isolated negative controls."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import runpy
import subprocess
import sys
import tempfile
import unittest

SCRIPTS = Path(__file__).absolute().parents[1]
ASSETS = SCRIPTS.parent / 'runtime-sources'
CHECK = SCRIPTS / 'check-trufor-identities.py'
MINI = 'trufor-mini2p'
V3 = 'trufor-v3'
PRODUCT = 'trufor-product/integration.json'
CLIENT = '../wordpress/sherloq-browser/assets/tool-client.js'


def run_check(root):
    return subprocess.run([sys.executable, '-IB', str(CHECK), '--assets', str(root)],
                          capture_output=True, text=True)


def module_sources():
    for folder in (MINI, V3, 'trufor-product'):
        for parent, _, names in os.walk(ASSETS / folder, followlinks=True):
            for name in names:
                if name.endswith(('.mjs', '.json')):
                    path = Path(parent) / name
                    yield path.relative_to(ASSETS).as_posix(), path


def fixture_inventory():
    # A test-only inventory for a source checkout with no installed binaries.
    # Real builds always supply the separately reviewed snapshot manifest.
    sources = dict(module_sources())
    for name in ('m2-worker-client', 'm2-worker-host', 'neural-graph-pool',
                 'noiseprint-plus-surface', 'trufor-neuron333'):
        path = 'unified-engine/src/' + name + '.js'
        sources[path] = ASSETS / path
    sources['unified-engine/package.json'] = ASSETS / 'unified-engine/package.json'
    files = {}
    for name, path in sources.items():
        with path.open('rb') as stream:
            files[name] = dict(size=path.stat().st_size, sha256=hashlib.file_digest(stream, 'sha256').hexdigest())
    for folder in (MINI, V3):
        config = json.loads((ASSETS / folder / 'model.json').read_bytes())
        graph = config['graphSha256'] if folder == MINI else config['graph']['sha256']
        record = {'sha256': graph}
        if folder == V3:
            record['size'] = config['graph']['bytes']
        files[f'{folder}/graph/{graph}.onnx'] = record
        weights = json.loads((ASSETS / folder / 'noiseprint/native-manifest.json').read_bytes())['weights']
        files[folder + '/noiseprint/native.weights.f32'] = dict(size=weights['bytes'], sha256=weights['sha256'])
    return files


class TruForIdentities(unittest.TestCase):
    def test_delivery(self):
        result = run_check(ASSETS)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(set(json.loads(result.stdout)), {'m2.' + MINI, 'm2.' + V3})

    def test_snapshot_inventory(self):
        verify = runpy.run_path(str(CHECK))['verify']
        files = fixture_inventory()
        report = verify(ASSETS, manifest={'files': files})
        self.assertEqual(report['m2.' + MINI]['graph'], 'manifest')
        # Source and all JS contracts are consistent. A stale record for even
        # one byte of a deployed module must invalidate the assembled snapshot.
        for name in (MINI + '/hybrid.mjs', MINI + '/model.json', PRODUCT, V3 + '/flux/plan.mjs',
                     'unified-engine/src/m2-worker-host.js', 'unified-engine/package.json'):
            with self.subTest(name=name), self.assertRaisesRegex(ValueError, name + ' manifest sha256'):
                bad = {**files, name: {**files[name], 'sha256': '0' * 64}}
                verify(ASSETS, {'files': bad})
        name = V3 + '/flux/product.mjs'
        with self.assertRaisesRegex(ValueError, 'manifest size'):
            verify(ASSETS, {'files': {**files, name: {**files[name], 'size': 0}}})
        with self.assertRaisesRegex(ValueError, 'missing source .*absent.mjs'):
            verify(ASSETS, {'files': {**files, V3 + '/absent.mjs': files[name]}})
        with self.assertRaisesRegex(ValueError, 'missing manifest entry .*flux/product.mjs'):
            verify(ASSETS, {'files': {k: v for k, v in files.items() if k != name}})
        with self.assertRaisesRegex(ValueError, 'Missing TruFor resource inventory'):
            verify(ASSETS, {'files': None})

    def test_negative_controls(self):
        # Link only text modules. The file under test is always a new, private
        # file. The original source, weights and installed assets stay untouched.
        integration = json.loads((ASSETS / PRODUCT).read_bytes())
        mini = integration['models']['m2.' + MINI]
        v3 = integration['models']['m2.' + V3]
        other = '0' * 64
        sources = dict(module_sources())
        sources[CLIENT] = ASSETS / (CLIENT if ASSETS.name == 'runtime-sources' else 'tool-client.js')
        cases = [
            # A valid product receipt and a stale, base-only worker receipt.
            (MINI + '/hybrid.mjs', mini['codeIdentity'], mini['baseCodeSha256'],
             'truforMini2P.codeIdentity.sha256'),
            (MINI + '/tool-client.mjs', '!==model.codeIdentity.sha256', '===model.codeIdentity.sha256',
             'missing JS contract'),
            (MINI + '/worker.mjs', mini['graphSha256'], other, 'hybridGraphURL'),
            (MINI + '/model.json', mini['codeIdentity'], other, 'model codeIdentity.sha256'),
            # Keep all receipts intact and change just one byte of delivered code.
            (MINI + '/layernorm-bounds-fix.mjs', 'function installLayerNormBoundsFix',
             'function  installLayerNormBoundsFix', 'Mini 2P code identity differs'),
            (CLIENT, 'function createToolClient(', 'function  createToolClient(',
             'Mini 2P code identity differs'),
            (PRODUCT, mini['transportSha256'], other, 'transportSha256'),
            (PRODUCT, integration['sha256'], other, 'integration sha256'),
            (V3 + '/hybrid.mjs', 'codeIdentity:options.v3.codeIdentity',
             'codeIdentity:options.v3.baseCodeSha256', 'codeIdentity:options.v3.codeIdentity'),
            (V3 + '/flux/product.mjs', 'codeIdentity:v3.codeIdentity',
             'codeIdentity:v3.baseCodeSha256', 'codeIdentity:v3.codeIdentity'),
            (V3 + '/model.json', v3['codeIdentity'], other, 'model codeIdentity.sha256'),
            (V3 + '/channel333.mjs', v3['graphSha256'], other, 'SOURCE_SHA256'),
            (V3 + '/flux/plan.mjs', '"attn.1.0.0":', '"attn.1.0.0X":', 'plan.mjs planSha256'),
            (V3 + '/tool-client.mjs', 'configuration.v3.codeIdentity',
             'configuration.v3.baseCodeSha256', 'usefulWorkCodeIdentity'),
        ]
        for name, old, new, diagnostic in cases:
            with self.subTest(name=name, diagnostic=diagnostic), tempfile.TemporaryDirectory() as temp:
                root = Path(temp) / 'runtime-sources'
                for key, source in sources.items():
                    target = root / key
                    target.parent.mkdir(parents=True, exist_ok=True)
                    if key == name:
                        text = source.read_text(encoding='utf-8')
                        self.assertEqual(text.count(old), 1)
                        target.write_text(text.replace(old, new), encoding='utf-8')
                    else:
                        target.symlink_to(source.absolute())
                (root / 'unified-engine').symlink_to((ASSETS / 'unified-engine').absolute(), target_is_directory=True)
                result = run_check(root)
                self.assertEqual(result.returncode, 1, result.stdout)
                self.assertIn(diagnostic, result.stderr)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__, add_help=False)
    parser.add_argument('--assets', type=Path, default=ASSETS)
    args, rest = parser.parse_known_args()
    ASSETS = args.assets.absolute()
    unittest.main(argv=[sys.argv[0], *rest])
