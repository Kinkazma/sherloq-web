"""Offline and small. No checkout, network, browser or installed product required."""
from __future__ import annotations

import hashlib
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
from ci import restore
from lab.codec import Invalid


def digest(data):
    return hashlib.sha256(data).hexdigest()


class RestoreTests(unittest.TestCase):
    def setUp(self):
        work = tempfile.TemporaryDirectory(dir=HERE)
        self.addCleanup(work.cleanup)
        self.root = Path(work.name).resolve()
        self.out = self.root / 'out'
        self.web = self.root / restore.WEB
        self.web.mkdir(parents=True)
        self.name = 'engine/feature.js'
        self.a, self.b = b'first', b'second'
        self.key = digest(self.a + self.b)
        self.deferred = {self.name: {'chunks': [[digest(x), len(x)] for x in (self.a, self.b)]}}

    def put(self, rel, data):
        file = self.root / rel
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_bytes(data)
        return file

    def chunks(self):
        for chunk in (self.a, self.b):
            self.put(restore.chunk_name(digest(chunk)), chunk)

    def file(self):
        return restore.resolve_file(self.root, self.name, len(self.a + self.b), self.key, self.deferred)

    def test_patterns_are_shard_specific_and_exact(self):
        full = restore.patterns(restore.selection((1, 1)))
        self.assertEqual(full, sorted(set(full)))
        self.assertEqual(len(full), 1348)
        self.assertEqual(sum(p.startswith('/' + restore.WEB + '/') for p in full), 1338)
        self.assertEqual(sum(p.startswith('/' + restore.CHUNKS + '/') for p in full), 8)
        self.assertTrue(all('/' + p in full for p in restore.NPM))
        self.assertTrue(all(p.startswith('/') and p[1:] == restore.exact_name(p[1:]) for p in full))
        self.assertFalse(any('selfdm-proposal/' in p or p.endswith('.onnx') for p in full))
        parts = [set(restore.patterns(restore.selection((i, 4)))) for i in range(1, 5)]
        self.assertEqual(set.union(*parts), set(full))
        self.assertTrue(all(p < set(full) for p in parts))

    def test_staged_bytes_and_chunks_are_independently_verified(self):
        self.chunks()
        file = self.file()
        self.assertTrue(file.from_chunks)
        restore.write_new(self.out, [file], lambda folder: None)
        staged = self.out / self.name
        self.assertEqual(staged.read_bytes(), self.a + self.b)
        self.assertFalse(staged.is_symlink())
        self.assertEqual((self.root / restore.chunk_name(digest(self.a))).read_bytes(), self.a)

    def test_missing_corrupt_or_permuted_chunk(self):
        with self.assertRaisesRegex(Invalid, 'Missing chunk'):
            self.file()
        self.chunks()
        self.put(restore.chunk_name(digest(self.a)), b'other')
        with self.assertRaisesRegex(Invalid, 'digest mismatch'):
            restore.write_new(self.out, [self.file()], lambda folder: None)
        self.assertFalse(self.out.exists())
        self.chunks()
        self.deferred[self.name]['chunks'].reverse()
        with self.assertRaisesRegex(Invalid, 'Assembled file identity'):
            restore.write_new(self.out, [self.file()], lambda folder: None)
        self.assertFalse(self.out.exists())

    def test_stale_source_never_falls_back_to_matching_chunks(self):
        self.chunks()
        original = self.put(restore.WEB + '/' + self.name, self.b + self.a)
        self.assertFalse(self.file().from_chunks)
        with self.assertRaisesRegex(Invalid, 'digest mismatch'):
            restore.write_new(self.out, [self.file()], lambda folder: None)
        self.assertFalse(self.out.exists())
        self.assertEqual(original.read_bytes(), self.b + self.a)

    def test_source_has_own_identity_and_no_overwrite(self):
        original = self.put(restore.WEB + '/' + self.name, self.a + self.b)
        restore.write_new(self.out, [self.file()], lambda folder: None)
        staged = self.out / self.name
        self.assertFalse(original.samefile(staged))
        with self.assertRaisesRegex(Invalid, 'already exists'):
            restore.write_new(self.out, [self.file()], lambda folder: None)
        self.assertEqual(original.read_bytes(), self.a + self.b)
        self.assertEqual(staged.read_bytes(), self.a + self.b)

    def test_final_audit_error_removes_only_new_staging_files(self):
        original = self.put(restore.WEB + '/' + self.name, self.a + self.b)
        def fail(_):
            raise Invalid('Rejected diagnostic')
        with self.assertRaisesRegex(Invalid, 'Rejected diagnostic'):
            restore.write_new(self.out, [self.file()], fail)
        self.assertFalse(self.out.exists())
        self.assertEqual(original.read_bytes(), self.a + self.b)

    def test_reject_unsafe_paths_and_source_links(self):
        for name in ('*', 'folder/*.js', 'a[0]', 'a?file', 'a/b\nx', '/a', '../outside', 'x/.git/config'):
            with self.assertRaises(Invalid):
                restore.exact_name(name)
        with self.assertRaises(Invalid):
            restore.chunk_name('bad')
        with self.assertRaises(Invalid):
            restore.local_path('//host/path')
        outside = self.put('unrelated.js', b'x')
        try:
            (self.web / 'linked.js').symlink_to(outside)
        except OSError:
            self.skipTest('Creating local symbolic links unavailable')
        with self.assertRaises(Invalid):
            restore.source(self.root, restore.WEB + '/linked.js')

    def test_authorised_build_directory_with_checkout_prefix(self):
        relative = restore.WEB + "/unified-engine/.build/forgeryscope/prepare.mjs"
        script = self.root / relative
        script.parent.mkdir(parents=True, exist_ok=True)
        script.write_bytes(b"fixture")
        self.assertEqual(restore.source(self.root, relative), script)
        for bad in (".build/file.mjs", "a/.build/file.mjs", "unified-engine/.build/../x",
                    "unified-engine/.other/file.mjs", "unified-engine/.build/.private/m.mjs"):
            with self.subTest(path=bad), self.assertRaises(ValueError):
                restore.source(self.root,restore.WEB+"/"+bad)

    def test_missing_or_unrecognized_build(self):
        selected = restore.selection((1, 1))
        with self.assertRaisesRegex(Invalid, 'Missing 0.36 source'):
            restore.stage(selected, self.root, self.out)
        for name in ('dependency-config.json', 'dependency-manifest-' + selected.build['dependency'] + '.json',
                     'integrated-config.json', 'app.html'):
            self.put(restore.WEB + '/' + name, b'{}')
        with self.assertRaisesRegex(Invalid, 'metadata digest'):
            restore.stage(selected, self.root, self.out)
        self.assertFalse(self.out.exists())

    def test_local_only_file_is_never_an_input(self):
        selected = restore.selection((1, 1))
        for name in ('dependency-config.json', 'dependency-manifest-' + selected.build['dependency'] + '.json',
                     'integrated-config.json', 'app.html'):
            self.put(restore.WEB + '/' + name, b'{}')
        with patch.object(restore, 'Assets') as factory:
            assets = factory.return_value
            assets.build = selected.build
            assets.metadata.return_value = dict(engineVersion=assets.build['engineVersion'],
                                                engineCommit=assets.build['engineCommit'],
                                                runtimeSourceIncrementSha256=assets.build['increment'])
            assets.deferred.return_value = selected.deferred
            assets.files = {min(selected.names): {'localOnly': True}}
            with self.assertRaisesRegex(Invalid, 'Forbidden resource'):
                restore.stage(selected, self.root, self.out)
        self.assertFalse(self.out.exists())


if __name__ == '__main__':
    unittest.main()
