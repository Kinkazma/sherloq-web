"""Small offline checks plus optional checks against locally built sources."""
from __future__ import annotations

from contextlib import redirect_stdout
from dataclasses import replace
from io import StringIO
import os
import re
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from bench import read_profile
from lab.codec import ROOT, Invalid, decode, file_sha, sha
from lab.plan import compile_plan
from resources.__main__ import main
from resources.admission import audit, declared, inspect, matches, observed_names, restore_plan
from resources.assets import RUNNER_FILES, runner_digest, scratch, Assets, locate, receipt, relative_name, roots


class AnalysisDependencies(unittest.TestCase):
    def test_digest_binds_static_imports_and_observer(self):
        pending={"port/image-extensions.json","resources/access.mjs","browser/worker.mjs","browser/engine.mjs"}
        visited={}
        imports=re.compile(r"""(?m)^\s*(?:import|export)\s+(?:[^;'"]*?\s+from\s*)?['"](\.[^'"]+\.mjs)['"]""")
        while pending:
            relative=pending.pop()
            path=ROOT/relative
            visited[relative]=file_sha(path)
            for imported in imports.findall(path.read_text(encoding="utf-8")):
                child=(path.parent/imported).resolve(strict=True).relative_to(ROOT).as_posix()
                if child not in visited:
                    pending.add(child)
        self.assertIn("science/traces.mjs",visited)
        self.assertCountEqual(RUNNER_FILES,visited.keys())
        self.assertEqual(runner_digest(),sha(visited))


class AdmissionTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.trace = receipt()
        cls.plan = compile_plan(read_profile('smoke'), source='test')

    def test_select_paths_before_restoring_any_asset(self):
        with patch.dict(os.environ, {}, clear=True), redirect_stdout(out := StringIO()):
            self.assertEqual(main(['smoke', '--paths']), 0)
        names = out.getvalue().splitlines()
        self.assertEqual(names, sorted(set(names)))
        self.assertEqual(len(names), 1346)
        self.assertNotIn('feature-catalog.json', names)
        self.assertIn('app.html', names)
        self.assertFalse(any(name.endswith('.onnx') for name in names))
        with patch.dict(os.environ, {}, clear=True), redirect_stdout(out := StringIO()):
            self.assertEqual(main(['smoke', '--restore-plan']), 0)
        report = decode(out.getvalue())
        self.assertEqual([report[k] for k in ('files', 'declaredLocal', 'outsideManifest',
                         'distinctChunks', 'uniqueChunkBytes')], [1346, 1145, 193, 8, 64065555])
        self.assertNotIn('://', out.getvalue())

    def test_paths_per_case_and_shard(self):
        names = {j.row['config']: observed_names(self.trace, [j], 'chromium') for j in self.plan.jobs}
        self.assertEqual(len(names['file.hex']), 1339)
        self.assertEqual(len(names['file.digest'] - names['file.hex']), 2)
        self.assertEqual(len(names['metadata.structure'] - names['file.hex']), 5)
        self.assertEqual(names['metadata.location'], names['metadata.structure'])
        for i in range(1, 5):
            jobs, _ = self.plan.shard(i, 4)
            self.assertEqual(observed_names(self.trace, jobs, 'chromium'), names[jobs[0].row['config']])

    def test_trace_does_not_cover_changes(self):
        job = self.plan.jobs[0]
        self.assertIsNone(observed_names(self.trace, [job], 'firefox'))
        for changed in [replace(job, modes=('auto',)), replace(job, row=dict(job.row, sizeMP=10)),
                        replace(job, row=dict(job.row, sample='custom'))]:
            self.assertIsNone(observed_names(self.trace, [changed], 'chromium'))
        with self.assertRaises(Invalid):
            observed_names(dict(self.trace, runner='x' * 64), [job], 'chromium')
        with self.assertRaises(Invalid):
            main(['night', '--paths'])

    def test_unique_chunk_accounting(self):
        data = {'deferred': {'first': {'chunks': [['a', 5], ['b', 3]]},
                             'second': {'chunks': [['b', 3]]}}, 'external': {'app.js': [4, 'x']}}
        result = restore_plan(data, {'first', 'second', 'app.js', 'lib'}, 'version')
        self.assertEqual(result['uniqueChunkBytes'], 8)
        self.assertEqual(result['declaredLocal'], 1)
        self.assertEqual(result['outsideManifest'], 1)

    def test_unsafe_names_are_not_local_assets(self):
        for name in ('../escape', 'x//y', '.dot', '/absolute', 'x/.build/a', 'engine/private/test',
                     'a%2fb', 'a?url', 'https://host/name', 'a\\b', 'C:/name', 'private-hook.js'):
            with self.assertRaises(Invalid, msg=name):
                relative_name(name)
        self.assertEqual(relative_name('unified-engine/.build/runtime.js'), 'unified-engine/.build/runtime.js')
        with self.assertRaises(Invalid):
            roots('relative-name')

    def test_layers_and_same_size_change(self):
        with TemporaryDirectory(dir=scratch()) as folder:
            high, low = [Path(folder) / key for key in ('high', 'low')]
            high.mkdir()
            low.mkdir()
            paths = roots(os.pathsep.join(map(str, (high, low))))
            (low / 'app.js').write_bytes(b'abc')
            digest = file_sha(low / 'app.js')
            self.assertEqual(inspect(paths, 'app.js', 3, digest, True), ('verified', 2, 3))
            (high / 'app.js').write_bytes(b'xyz')
            self.assertEqual(inspect(paths, 'app.js', 3, digest, True), ('wrong-digest', 1, 3))
            self.assertEqual(inspect(paths, 'app.js', 3, digest, False), ('size-only', 1, 3))
            self.assertEqual(inspect(paths, 'app.js', 4, digest, True), ('wrong-size', 1, 3))
            self.assertEqual(inspect(paths, 'missing.js', 3, digest, True), ('missing', None, 0))

    def test_do_not_follow_links_outside_roots(self):
        with TemporaryDirectory(dir=scratch()) as folder:
            base = Path(folder)
            high, low = base / 'high', base / 'low'
            high.mkdir()
            low.mkdir()
            (base / 'external').write_text('external')
            (low / 'file').write_text('fallback')
            try:
                (high / 'file').symlink_to(base / 'external')
            except OSError:
                self.skipTest('Creating local symbolic links unavailable')
            self.assertEqual(locate([high, low], 'file'), ('outside-roots', 1))

    def test_restricted_root_never_exposes_unselected_files_and_cleans_up(self):
        from resources.sparse import subset
        with TemporaryDirectory(dir=scratch()) as folder:
            base = Path(folder)
            original = base / 'selected.js'
            original.write_bytes(b'const n = 1;')
            (base / 'other.js').write_bytes(b'const n = 2;')
            fingerprint = file_sha(original)
            before = original.stat()
            from lab.plan import source_signature
            roots = (base,)
            signature_before = source_signature()
            try:
                with self.assertRaisesRegex(RuntimeError, 'simulated failure'):
                    with subset(roots, {'selected.js'}) as tree:
                        self.assertTrue((tree / 'selected.js').samefile(original))
                        self.assertEqual(source_signature(), signature_before)
                        self.assertEqual(locate((tree,), 'other.js'), ('missing', None))
                        raise RuntimeError('simulated failure')
            except OSError as err:
                if err.errno in (1, 13, 95):
                    self.skipTest('Creating local hard links unavailable')
                raise
            self.assertFalse(tree.exists())
            self.assertEqual(file_sha(original), fingerprint)
            for attr in ('st_mode', 'st_nlink', 'st_mtime_ns', 'st_size', 'st_ino'):
                self.assertEqual(getattr(original.stat(), attr), getattr(before, attr))
            with self.assertRaises(Invalid):
                with subset(roots, {'selected.js', 'unavailable.js'}):
                    self.fail('Should reject a missing file during staging')
            self.assertEqual(original.stat().st_nlink, before.st_nlink)

    def test_match_boolean_is_distinct_from_one(self):
        rule = {'operation': 'x', 'params': {'option': True}}
        self.assertFalse(matches(rule, {'operation': 'x', 'params': {'option': 1}}))
        self.assertTrue(matches(rule, {'operation': 'x', 'params': {'option': True}}))

    @unittest.skipUnless(os.environ.get('SHERLOQ_ASSETS'), 'Set SHERLOQ_ASSETS for local file verification')
    def test_local_smoke_integrity(self):
        assets = Assets(roots())
        result = audit(assets, self.trace, self.plan.jobs, 'chromium')
        self.assertEqual(result['exitCode'], 0)
        self.assertEqual(result['byState'], {'verified': 1346})
        self.assertEqual(result['verifiedBytes'], 91546504)
        self.assertEqual(result['origins'], {'manifest': 1153, 'outside-manifest': 193})
        self.assertEqual(result['entries'], [])

    @unittest.skipUnless(os.environ.get('SHERLOQ_ASSETS'), 'Set SHERLOQ_ASSETS for declaration checks')
    def test_product_resource_declarations(self):
        assets = Assets(roots())
        if not isinstance(locate(assets.paths, 'feature-catalog.json')[0], Path):
            self.skipTest('Only the observed subset was restored')
        from plans.catalog import cases
        smoke = declared(assets, [j.row for j in self.plan.jobs])[2]
        self.assertEqual(smoke['manifestBytes'], 558650062)
        self.assertEqual(len(smoke['missingManifestEntries']), 0)
        self.assertEqual(len(smoke['unlistedManifestEntries']), 0)
        batch = compile_plan(read_profile('batch'), source='test')
        scenario = declared(assets, [j.row for j in batch.jobs])[2]
        self.assertEqual(scenario['features'], ['core', 'file.digest', 'file.hex'])
        all_cases = declared(assets, [r for r in cases() if r['runnable']])[2]
        self.assertEqual(all_cases['manifestBytes'], 12204893383)
        self.assertEqual(all_cases['unmatched'], [])
        self.assertEqual(sorted(all_cases['standalone']), ['m2.trufor-mini2p', 'm2.trufor-v3'])


if __name__ == '__main__':
    unittest.main()
