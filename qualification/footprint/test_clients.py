"""Small non-model fixtures for the preflight of a sealed Web edition."""
import tempfile
from pathlib import Path
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from lab.codec import file_sha, sha
from . import clients, preflight


class ClientEvidence(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory(dir=Path(__file__).resolve().parent)
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve()
        self.layer = self.root / "layer"
        hashes = {}
        for name in sorted(clients.V3):
            file = self.layer / name
            file.parent.mkdir(parents=True, exist_ok=True)
            file.write_bytes(name.encode())
            hashes[name] = file_sha(file)
        self.expected = sha(hashes)
        self.assets = SimpleNamespace(paths=(self.layer,), manifest={"privateCodeSha256": self.expected})

    def test_group_integrity_uses_content_not_file_size(self):
        self.assertEqual(len(clients.sealed(self.assets.paths, self.expected)), len(clients.V3))
        name = "trufor-v3/flux/queue.mjs"
        (self.layer / name).write_bytes(b"x" * len(name))
        self.assertIsNone(clients.sealed(self.assets.paths, self.expected))
        _, states = clients.inspect(self.assets)
        self.assertEqual(states[name], "unverified-bundle")
        self.assertEqual(states["trufor-v3/runtime.mjs"], "unverified-bundle")

    def test_missing_and_external_link_do_not_admit_other_clients(self):
        file = self.layer / "trufor-v3/model.json"
        external = self.root / "external"
        file.replace(external)
        self.assertIsNone(clients.sealed(self.assets.paths, self.expected))
        try:
            file.symlink_to(external)
        except OSError:
            self.skipTest("local symlinks unavailable")
        self.assertIsNone(clients.sealed(self.assets.paths, self.expected))

    def test_historical_and_edition_hashes_are_not_interchangeable(self):
        name = "trufor-v3/runtime.mjs"
        tools, states = clients.inspect(self.assets)
        self.assertTrue(clients.V3 <= tools["m2.trufor-v3"])
        self.assertEqual(states[name], "verified-client")
        self.assets.manifest.clear()
        tools, states = clients.inspect(self.assets)
        self.assertEqual(states[name], "wrong-digest")
        self.assertNotIn("trufor-v3/flux/plan.mjs", tools["m2.trufor-v3"])

    def test_wasm_route_hidden_by_real_file_uses_its_own_bytes(self):
        name = "trufor-v3/ort/" + clients.addons.WASM
        (self.layer / name).write_bytes(b"corrupt")
        with patch.object(clients, "fragments", return_value={}) as read:
            _, states = clients.inspect(self.assets)
        self.assertEqual(states[name], "wrong-size")
        self.assertNotIn(name, read.call_args.args[0])

    def test_current_selector_is_scoped_to_one_read(self):
        from plans import catalog
        original = catalog.CATALOG
        with patch.object(preflight, "overview", side_effect=ValueError("test")) as survey, \
             patch.object(preflight, "roots", return_value=()), \
             patch.object(preflight, "Assets", side_effect=lambda paths: catalog.inventory()):
            with self.assertRaisesRegex(ValueError, "test"):
                preflight.main(["--current"])
        self.assertEqual(len(survey.call_args.args[0]["tools"]), 67)
        self.assertEqual(catalog.CATALOG, original)
        self.assertEqual(len(catalog.inventory()["tools"]), 67)

    def test_fragment_route_takes_precedence_over_refused_direct_source(self):
        name = "trufor-v3/ort/" + clients.addons.WASM
        size, digest = clients.addons.ORT[clients.addons.WASM]
        # A local path can be visible to Python but rejected by the server.
        (self.layer / name).write_bytes(b"not the served resource")
        route = dict(bytes=size, type="application/wasm", special=False, segmented=True)
        with patch.object(clients.delivery, "inspect", return_value={name: route}), \
             patch.object(clients, "fragments", return_value={name: digest}) as read:
            _, states = clients.inspect(self.assets)
            self.assertEqual(states[name], "verified-segment")
            read.assert_called_once_with({name})
            read.return_value = {name: None}
            self.assertEqual(clients.inspect(self.assets)[1][name], "wrong-digest")

    def test_route_size_is_checked_before_direct_digest(self):
        name = "trufor-v3/worker.mjs"
        (self.layer / name).write_bytes(b"unexpected data")
        route = dict(bytes=1, type="text/javascript", special=False)
        with patch.object(clients.delivery, "inspect", return_value={name: route}), \
             patch.object(clients, "file_sha") as hasher:
            _, state = clients.inspect(SimpleNamespace(paths=self.assets.paths, manifest={}))
            self.assertEqual(state[name], "wrong-size")
            hasher.assert_not_called()
