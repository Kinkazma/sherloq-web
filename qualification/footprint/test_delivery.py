"""Cross-language checks of the local asset resolver. No product calls."""
from pathlib import Path
import os
import tempfile
import unittest

from footprint.delivery import Assets,assess,exclusion,inspect,overview,roots
from lab.codec import Invalid,ROOT,encode,file_sha


class Formats(unittest.TestCase):
    def test_precedence_and_filter_do_not_need_a_browser(self):
        with tempfile.TemporaryDirectory(dir=ROOT/"tests") as tmp:
            a,b=[Path(tmp).resolve()/k for k in ("a","b")]
            key="composite-engine/native/composite-stream-runtime.py"
            for root in (a,b):
                (root/key).parent.mkdir(parents=True)
                (root/key).write_bytes(root.name.encode())
            others=["file.onnx","LICENSE","random.new","unified-engine/scripts/example.py"]
            for name in others:
                (b/name).parent.mkdir(exist_ok=True,parents=True)
                (b/name).write_bytes(b"test")
            result=inspect([a,b],[key,*others,"missing.js"])
            match=lambda n,spec=(None,None):assess([a,b],n,result[n],spec)
            self.assertEqual(match(key,(1,file_sha(a/key))),"verified-special")
            self.assertEqual(match(key,(1,file_sha(b/key))),"wrong-digest")
            self.assertEqual(match(key,(17,file_sha(a/key))),"wrong-size")
            self.assertEqual([match(k) for k in others],["typed","documentation","unclassified","build-script"])
            self.assertEqual(match("missing.js"),"missing")
            self.assertNotIn(str(a).encode(),encode(result))
            for n in ("../x","private/x.py","x?token=bad","a/../b"):
                with self.assertRaises(Invalid):
                    inspect([a,b],[n])

    def test_new_runtime_format_has_not_been_tacitly_excluded(self):
        for n in ("new-engine/worker.py","unified-engine/scripts-other/a.py","model.cfg",
                  "data/media.weights","path/to/unknown"):
            self.assertEqual(exclusion(n),"unclassified")

    @unittest.skipUnless(os.environ.get("SHERLOQ_ASSETS"),"Full local product not selected")
    def test_local_declarations_and_exceptions(self):
        assets=Assets(roots())
        result=overview(assets)
        self.assertEqual(result["unknownRoutes"],[])
        self.assertFalse(result["unbound"] or result["emptyRules"])
        self.assertEqual(set(result["tools"]),{t["id"] for t in assets.catalog["tools"]})
        self.assertCountEqual([k for group in result["groups"].values() for k in group["recipes"]],
                              [r["id"] for r in assets.catalog["batch"]])
        self.assertEqual(result["manifest"]["size"],len(assets.files))
        self.assertEqual(result["manifest"]["states"]["build-script"],6)
        self.assertEqual(len(result["special"]),11)
        self.assertTrue(all(v["state"]=="verified-special" for v in result["special"].values()))
        self.assertTrue(set(result["localFiles"]["states"])<=set(("typed","verified-special")))
        self.assertTrue(all(str(p).encode() not in encode(result) for p in assets.paths))
