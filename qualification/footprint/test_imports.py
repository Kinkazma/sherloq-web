"""Contract tests with tiny text fixtures and the actual offline route resolver."""
import hashlib
from pathlib import Path
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from lab.codec import ROOT, Invalid, encode, file_sha, sha
from footprint.imports import describe, overview


class Imports(unittest.TestCase):
    def setUp(self):
        area = tempfile.TemporaryDirectory(dir=ROOT/"footprint")
        self.addCleanup(area.cleanup)
        self.folder = Path(area.name).resolve()
        self.a, self.b, self.c = paths = tuple(self.folder/k for k in ("top", "middle", "base"))
        for root in paths:
            root.mkdir()
        self.assets = SimpleNamespace(
            paths=paths, keys={"entry.js": None}, files={"declared.mjs": {}}, build={"sha256": "a"*64},
            metadata=lambda name: {"features": [{"resources": ["feature.js"]}]})

    @staticmethod
    def put(root, name, content=""):
        path = root/name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content, encoding="utf-8")
        return path

    def test_module_graph_and_both_catalogues(self):
        self.put(self.c, "entry.js", "import './shadowed.mjs';")
        self.put(self.a, "entry.js", "export * from './worker/main.mjs';")
        worker = self.put(self.b, "worker/main.mjs", """
            // import './fake.js'
            const x = "import('./fake.js')";
            const rx = /import\\('fake'\\)/;
            import * as ort from './ort/ort.webgpu.min.mjs?auth=redact';
            export {abc} from '../entry.js';
            new URL('./wasm%20file.wasm?key=redact#fragment', import.meta.url);
            import(/* nested */ `./data.mjs`);
            import('./data.mjs');
            new URL('./other.wasm', document.baseURI);
            throw Error('this file must never execute');
        """)
        self.put(self.b, "worker/data.mjs", "export const abc=1")
        self.put(self.c, "worker/wasm file.wasm", "not read")
        self.put(self.c, "unlisted.js", "import './entry.js';")
        self.put(self.c, "unified-engine/.build/public.js")
        doc = overview(self.assets)
        self.assertEqual(doc["parser"]["name"], "node-bundled-acorn")
        self.assertEqual(sha({k:v for k,v in doc.items() if k != "sha256"}), doc["sha256"])
        self.assertEqual(doc["routes"]["feature.js"]["declared"], ["feature"])
        self.assertEqual(doc["routes"]["declared.mjs"]["declared"], ["manifest"])
        self.assertEqual(doc["routes"]["entry.js"]["layer"], 1)
        self.assertEqual(doc["routes"]["entry.js"]["incoming"], 2)
        self.assertEqual(doc["routes"]["worker/data.mjs"]["incoming"], 2)
        self.assertEqual(doc["routes"]["worker/wasm file.wasm"]["type"], "application/wasm")
        self.assertIn("unified-engine/.build/public.js", doc["modules"])
        self.assertNotIn("worker/wasm file.wasm", doc["modules"])
        target = "worker/ort/ort.webgpu.min.mjs"
        detail = describe(doc, target)
        self.assertEqual(detail["route"]["pathSha256"], hashlib.sha256(target.encode()).hexdigest())
        self.assertEqual(detail["route"]["declared"], [])
        self.assertEqual(detail["callers"], [dict(source="worker/main.mjs", sha256=file_sha(worker),
                                                   target=target, kind="import", line=5, column=13)])
        self.assertEqual(doc["summary"]["missing"], ["declared.mjs", "feature.js", target])
        self.assertEqual(doc["summary"]["kinds"], {"import": 2, "export": 2, "dynamic-import": 2, "url": 1})
        for token in ("redact", "fragment", "other.wasm", str(self.folder), "fake.js", "shadowed"):
            self.assertNotIn(token.encode(), encode(doc))

    def test_utf16_offsets_and_javascript_line_terminators(self):
        self.put(self.a, "line.js", "/*a*/\r\nimport './a.mjs';\r/*🍐*/import './b.mjs';\u2028import './c.mjs';\u2029import './d.mjs'")
        doc=overview(self.assets)
        positions=[(r["line"],r["column"]) for r in doc["modules"]["line.js"]["references"]]
        self.assertEqual(positions,[(2,1),(3,7),(4,1),(5,1)])

    def test_nonliteral_refused_and_malformed_are_not_reported_as_delivered(self):
        self.put(self.a, "entry.js", """
            import(expr); import(`./redact/${expr}.js`);
            new URL(base + '.js', import.meta.url);
            new URL('./', import.meta.url);
            import('https://redact.invalid/x'); import('redact');
            import('/redact/a.js'); import('./private/redact.js');
            import('./%2eprivate/redact.js'); import('./redact%zz');
            new URL('./file.unknown',import.meta.url);
        """)
        self.put(self.b, "file.unknown", "not read")
        self.put(self.c, "bad.mjs", "import 'broken")
        self.put(self.a, "classic.js", "with({}){import('./bad.mjs')}")
        self.put(self.c, "private/redact.js")
        self.put(self.a, "private-dir/redact.js")
        doc = overview(self.assets)
        self.assertEqual(doc["summary"]["unresolved"],
                         {"computed": 3, "directory": 1, "nonlocal": 1, "bare": 1, "excluded": 2,
                          "unsafe": 1, "outside-assets": 1})
        self.assertEqual(doc["summary"]["refused"], ["file.unknown"])
        self.assertEqual(doc["modules"]["bad.mjs"]["state"], "syntax-error")
        self.assertEqual(doc["modules"]["classic.js"]["state"], "script")
        self.assertNotIn(b"redact", encode(doc))
        with self.assertRaises(Invalid):
            describe(doc, "unknown.js")

    def test_links_and_active_aliases(self):
        self.put(self.a, "entry.js", "import './alias/main.mjs';import './escape.js';")
        self.put(self.b, "same/main.mjs", "import './other.js';")
        self.put(self.c, "escape.js", "import './must-not-fall-back.js';")
        foreign = self.put(self.folder, "outside.js", "import './redact.js'")
        private = self.put(self.c, "private/hidden.js", "import './redact.js'")
        try:
            (self.a/"escape.js").symlink_to(foreign)
            (self.a/"local-alias.js").symlink_to(private)
            (self.a/"alias").symlink_to(self.b/"same", target_is_directory=True)
        except OSError:
            self.skipTest("Links unavailable on this host")
        doc = overview(self.assets)
        self.assertEqual(doc["routes"]["escape.js"]["reason"], "outside-roots")
        self.assertNotIn("escape.js", doc["modules"])
        self.assertEqual(doc["modules"]["local-alias.js"]["state"], "excluded-target")
        self.assertEqual(doc["routes"]["alias/other.js"]["state"], "missing")
        self.assertEqual(doc["routes"]["same/other.js"]["state"], "missing")
        self.assertNotIn(b"redact", encode(doc))
        self.assertNotIn(b"must-not-fall-back", encode(doc))

    def test_size_cap_and_absent_parser_fail_explicitly(self):
        self.put(self.a, "entry.js", "import './missed.mjs';")
        with patch("footprint.imports.MAX_BYTES", 1):
            self.assertEqual(overview(self.assets)["modules"]["entry.js"]["state"], "size-limit")
        with patch("footprint.imports.READER", self.folder/"no-parser.mjs"):
            with self.assertRaisesRegex(Invalid, "Acorn"):
                overview(self.assets)
