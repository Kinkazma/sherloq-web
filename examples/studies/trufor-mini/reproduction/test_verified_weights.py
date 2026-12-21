"""Local trust-boundary tests. No study images or pretrained weights required."""
import hashlib
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import torch

import rebuild_mini
import verified_weights as weights


class VerifiedWeightsTest(unittest.TestCase):
    def setUp(self):
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.path = Path(directory.name) / 'fixture.pt'
        self.data = b'known bytes'
        self.path.write_bytes(self.data)
        self.sha = hashlib.sha256(self.data).hexdigest()
        self.known = {len(self.data): self.sha}

    def test_refusal_precedes_deserialization(self):
        with patch.object(torch, 'load') as reader:
            for data in (b'', self.data[:-1], self.data + b'!', b'X' + self.data[1:]):
                self.path.write_bytes(data)
                with self.subTest(length=len(data)), self.assertRaises(ValueError):
                    weights.load_verified(self.path, self.known)
            with self.assertRaises(ValueError):
                rebuild_mini.load_original_state(self.path)
            with self.assertRaises(ValueError):
                rebuild_mini.load_mini_bundle(self.path)
            reader.assert_not_called()

    def test_explicit_pin_is_checked_and_bounded(self):
        with patch.object(torch, 'load') as reader:
            for pin in ('', '0' * 64, self.sha[:-1], self.sha + 'x'):
                with self.assertRaises(ValueError):
                    weights.load_verified(self.path, self.known, trusted_sha256=pin)
            with patch.object(weights, 'ORIGINAL', {1: self.sha}), self.assertRaises(ValueError):
                weights.load_verified(self.path, self.known, trusted_sha256=self.sha)
            reader.assert_not_called()

    def test_only_the_verified_snapshot_is_loaded(self):
        def read(snapshot, *, weights_only, map_location):
            self.path.write_bytes(b'changed')
            self.assertIsInstance(snapshot, BytesIO)
            self.assertIs(weights_only, True)
            self.assertEqual(map_location, 'cpu')
            return snapshot.read()

        with patch.object(torch, 'load', side_effect=read):
            self.assertEqual(weights.load_verified(self.path, self.known), (self.data, self.sha))

    def test_tensor_and_architecture_checks_survive_optimized_python(self):
        spec = dict(mini_state_tensors=1, config={}, selection={}, mini_state_sha256='wrong')
        bundle = dict(state={'x': torch.zeros(1)}, config={'changed': True}, selection={})
        with patch.object(rebuild_mini, 'load_verified', return_value=(bundle, self.sha)):
            with self.assertRaisesRegex(ValueError, 'tensor fingerprint'):
                rebuild_mini.load_mini_bundle(self.path, spec)
            spec['mini_state_sha256'] = rebuild_mini.state_fingerprint(bundle['state'])
            with self.assertRaisesRegex(ValueError, 'architecture'):
                rebuild_mini.load_mini_bundle(self.path, spec)
            bundle['config'] = spec['config']
            bundle['selection'] = {'extra': []}
            with self.assertRaisesRegex(ValueError, 'selection'):
                rebuild_mini.load_mini_bundle(self.path, spec)
            bundle['selection'] = spec['selection']
            self.assertEqual(rebuild_mini.load_mini_bundle(self.path, spec)[1], self.sha)

    def test_custom_compact_round_trip_with_pin_from_writer(self):
        from compact import CompactTruFor

        class TinyCompact(CompactTruFor):
            def __init__(self, config):
                torch.nn.Module.__init__(self)
                self.config = config
                self.register_buffer('value', torch.tensor([1.25, 2.5]))

        model = TinyCompact({'variant': 'fixture'})
        digest = model.save(self.path)
        self.assertEqual(digest, hashlib.sha256(self.path.read_bytes()).hexdigest())
        with self.assertRaises(ValueError):
            TinyCompact.load(self.path, 'cpu')
        restored = TinyCompact.load(self.path, 'cpu', trusted_sha256=digest)
        self.assertEqual(restored.config, model.config)
        self.assertFalse(restored.training)
        self.assertTrue(torch.equal(restored.value, model.value))


if __name__ == '__main__':
    unittest.main()
