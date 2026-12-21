"""Numerical panel on a protocol double and tiny text files. No images, browser or network."""
from contextlib import redirect_stdout, redirect_stderr
from io import StringIO
import os
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from lab.codec import Invalid, encode, load, need, save, sha
from lab.controls import JPEG_PHOTO, JPEG_NO_ICC
from lab.oracles import PHOTO_SCOPES, required_checks
from tests.support import answer, inventory, ready
from . import panel


def observation(job, diverge):
    row = job["row"]
    control, digest = row["nativeControl"], row["inputHashes"][0]
    reply = answer(job, fingerprint=digest)
    out = reply["result"]["results"][0]["outputs"][0]
    scope, field, params = PHOTO_SCOPES[row["operation"]]
    mismatch = digest == JPEG_PHOTO and diverge
    rgb = sha("other-decoder") if mismatch else control["pixelSha256"]
    client = dict(pixelSha256=rgb, histogram=control["histogram"], lowBit=control["lowBit"])
    sample = dict(schema="sherloq.photo-probe/1", inputSha256=digest, client=client, clientDisposed=True,
                  independentLoad=True, default=None, none=None)
    if digest == JPEG_PHOTO:
        sample["withoutICC"] = dict(sample, inputSha256=JPEG_NO_ICC)
        sample["clientProfileDifference"] = dict(changed=0, maxAbs=0, l1=0)
    sample["exportSha256"] = control[field]
    out.update(width=control["width"], height=control["height"], pixelSha256=rgb, photo=sample)
    if mismatch:
        out["science"].update(status="INCONCLUSIVE", reason="native-decoder-divergence", checks=[])
    else:
        checks = [dict(id=k, ok=True, stats=dict(observed=control[field]))
                  for k in sorted(required_checks(row["operation"],scope,params))]
        out["science"].update(status="PASSED", checks=checks)
    out["science"]["scope"] = scope
    return reply


class TinyAssets:
    def __init__(self, paths):
        self.paths = paths
        self.build = inventory()["identity"]
        self.dependency = self.build["dependency"]
        self.manifest_name = "dependency-manifest-" + self.dependency + ".json"
        self.files = {k:dict(size=2) for k in inventory()["sources"]}
        self.local = set(self.files)

    def deferred(self, names):
        return {}

    def pin(self, name):
        path,_ = panel.locate(self.paths, name)
        need(isinstance(path,Path) and path.read_bytes() == b"{}", "Unexpected test resource")
        return None if name in self.files else [2,sha({})]


class Panel(unittest.TestCase):
    def setUp(self):
        work = TemporaryDirectory(dir=panel.HERE)
        self.addCleanup(work.cleanup)
        self.base = Path(work.name)
        self.assets = self.base / "tiny"
        self.out = self.base / "out"
        self.calls = []
        self.diverge = "both"
        self.drop_extra = False
        self.files = sorted(inventory()["sources"]) + ["toy.extra"]
        for name in self.files + ["unused"]:
            f = self.assets / name
            f.parent.mkdir(exist_ok=True, parents=True)
            f.write_bytes(b"{}")
        for mock in (patch("subprocess.Popen", side_effect=AssertionError),
                     patch.object(panel, "Process", self.transport()),
                     patch.object(panel, "Assets", TinyAssets),
                     patch.dict(os.environ, {"SHERLOQ_ASSETS":str(self.assets)})):
            mock.start()
            self.addCleanup(mock.stop)

    def transport(test):
        class FakeProcess:
            returncode = 0

            def __init__(self, cmd, *, env):
                test.assertEqual(cmd, ["node", "--import", "./resources/access.mjs", "browser/worker.mjs", "chromium"])
                test.assertEqual(env["SHERLOQ_INPUTS"], str(panel.MANIFEST))
                tree = Path(env["SHERLOQ_ASSETS"])
                self.restricted = tree != test.assets
                test.calls.append(self.restricted)
                if self.restricted:
                    test.assertFalse((tree/"unused").exists())
                    test.assertTrue((tree/"toy.extra").samefile(test.assets/"toy.extra"))
                keys = test.files[:-1] if self.restricted and test.drop_extra else test.files
                Path(env["SHERLOQ_ACCESS"]).write_bytes(b"".join(encode([200, k])+b"\n" for k in keys))
                self.message = ready(inputs=panel.pack()[0])

            def receive(self, remaining):
                return self.message

            def send(self, body, remaining):
                self.message = observation(body, test.diverge == "both" or test.diverge == "full" and not self.restricted)

            def close(self):
                pass

        return FakeProcess

    def test_scientific_divergence_survives_matching_access(self):
        summary = panel.run(self.out)
        self.assertEqual(self.calls, [False,True,False,True])
        self.assertEqual(summary, panel.review(self.out))
        self.assertEqual(summary["statuses"]["observed"], {"PASSED":6,"FAILED_NUMERICAL":2})
        self.assertEqual(summary["statuses"]["observed"], summary["statuses"]["restricted"])
        self.assertEqual((summary["identicalResultsAndFiles"],summary["exitCode"]), (True,2))
        self.assertEqual((summary["diskDecision"],summary["peakMeasured"]), ("within-model",False))
        data = load(self.out / "panel.json")
        self.assertEqual(data["disk"]["budgetBytes"], 16_000_000_000)
        self.assertEqual(data["disk"]["photoPack"]["files"]["files"], 4)
        self.assertEqual(data["disk"]["fractions"][0]["resources"]["restored"]["files"], len(self.files))
        self.assertFalse(any(f.name.startswith(("assets-","worker-")) for f in self.out.iterdir()))
        self.assertEqual((self.assets/"toy.extra").stat().st_nlink, 1)
        self.assertNotIn(str(self.base).encode(), encode(data))
        self.assertNotIn(b"native-01", encode(data))

    def test_sparse_success_cannot_replace_a_failed_control(self):
        self.diverge = "full"
        s = panel.run(self.out, parts=1)
        self.assertEqual(s["statuses"]["restricted"], {"PASSED":8})
        self.assertEqual((s["identicalResultsAndFiles"],s["diskDecision"],s["exitCode"]), (False,"unknown",2))

    def test_changed_access_and_unknown_allowances(self):
        self.diverge = False
        self.drop_extra = True
        summary = panel.run(self.out, parts=1)
        self.assertEqual((summary["identicalResultsAndFiles"],summary["diskDecision"]), (False,"unknown"))
        spec = self.base / "assumptions.json"
        save(spec, dict(schema="sherloq.disk-allowances/1"))
        self.drop_extra = False
        s = panel.run(self.base / "unknown", parts=1, assumptions=spec)
        self.assertEqual((s["identicalResultsAndFiles"],s["diskDecision"],s["exitCode"]), (True,"unknown",3))

    def test_tampering_and_missing_diagnostics(self):
        self.diverge = False
        self.assertEqual(panel.run(self.out, parts=1)["exitCode"], 0)
        record = load(self.out / "panel.json")
        altered = load(self.out / "panel.json")
        altered["trace"]["cases"]["1"]["requests"] = sha("different")
        altered.pop("sha256")
        save(self.out / "panel.json", dict(altered, sha256=sha(altered)))
        with self.assertRaises(Invalid):
            panel.review(self.out)
        save(self.out / "panel.json", record)
        (self.out / "restricted-1" / "diagnostic.json").rename(self.out / "held.json")
        with self.assertRaises(FileNotFoundError):
            panel.review(self.out)

    def test_trace_and_source_guards(self):
        local = self.base / "access"
        for entry in ([404,"missing.js"], [200,"../escape"], [206,"https://invalid"]):
            save(local, entry)
            with self.assertRaises(Invalid):
                panel._requests(local)
        with self.assertRaises(Invalid):
            with panel._links(self.base, (self.assets,), {"toy.extra","zzz/missing"}):
                self.fail("An incomplete selection cannot be served")
        self.assertEqual((self.assets/"toy.extra").stat().st_nlink, 1)
        self.assertFalse(self.calls)

    def test_new_output_and_review_without_asset_tree(self):
        self.diverge = False
        with redirect_stdout(StringIO()), redirect_stderr(StringIO()):
            self.assertEqual(panel.main(["--out",str(self.out),"--shards","1","--budget","128"]), 2)
            self.assertEqual(panel.main(["--out",str(self.out)]), 1)
            self.assertEqual(panel.main(["--verify",str(self.out),"--shards","1"]), 1)
            with patch.dict(os.environ, {"SHERLOQ_ASSETS":""}):
                self.assertEqual(panel.main(["--verify",str(self.out)]), 2)
        self.assertEqual(self.calls, [False,True])


if __name__ == "__main__":
    unittest.main()
