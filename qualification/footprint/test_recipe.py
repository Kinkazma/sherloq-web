"""Sparse local panel contracts, using a few bytes of synthetic text only."""
from __future__ import annotations

from contextlib import redirect_stderr, redirect_stdout
from hashlib import sha256
from io import StringIO
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from ci import restore
from lab.codec import Invalid, encode, load, sha
from . import allowances, panel, recipe
from .phase import sample
from .stock import assets_volume, compact_index, read_index, volume


def key(raw):
    return sha256(raw).hexdigest()


class Tiny(recipe.Assets):
    def __init__(self):
        self.dependency = sha("tiny")
        self.manifest_name = "dependency-manifest-" + self.dependency + ".json"
        self.build = dict(version="0.36", engineVersion="1", engineCommit="tiny", increment=sha("v"),
                          sha256=sha("build"))
        self.direct = {"app.html": b"app", "dependency-config.json": b"{}",
                       self.manifest_name: b"{}", "integrated-config.json": b"{}"}
        self.local = set(self.direct)
        self.external = {"outside.js": b"abc"}
        self.parts = {"base.dat": [b"c"], "one.dat": [b"x", b"x", b"y"], "two.dat": [b"yyy", b"y"]}
        self.chunks = {key(v): v for seq in self.parts.values() for v in seq}
        self.manifest = {"chunks": {k: len(v) for k, v in self.chunks.items()}}
        self.keys = {name: key(data) for name, data in self.direct.items()}
        self.files = {name: dict(size=len(data), sha256=key(data)) for name,data in self.direct.items()}
        for name, parts in self.parts.items():
            data = b"".join(parts)
            self.files[name] = dict(size=len(data), sha256=key(data), chunks=list(map(key, parts)))

    def metadata(self, name):
        return dict(engineVersion="1", engineCommit="tiny", runtimeSourceIncrementSha256=sha("v"))


def trial(assets):
    common = set(assets.direct) | set(assets.external) | {"base.dat"}
    trace = dict(build=assets.build["sha256"], runner=recipe.runner_digest(),
                 observer=recipe.file_sha(recipe.ROOT / "resources/access.mjs"),
                 external={k:[len(v), key(v)] for k, v in assets.external.items()},
                 deferred=assets.deferred(assets.files), common=sorted(common),
                 cases={"1":{"additional":["one.dat"]}, "2":{"additional":["two.dat"]}})
    index = compact_index(trace, assets)
    files = read_index(trace, assets.dependency, index)
    costs = allowances(load(panel.HERE / "example.json"), "chromium")
    disk = dict(allowances=costs, photoPack=dict(files=volume([20],4096), metadata=volume([2],4096)),
                budgetBytes=16_000_000_000, effectiveBytes=16_000_000_000, runnerFloorBytes=1000,
                blocked={}, fractions=[])
    observations = []
    for i, name in enumerate(("one.dat","two.dat"), 1):
        names = common | {name}
        resources = dict(pathsSha256=sha(sorted(names)), outsideManifest=1, gaps={},
                         **assets_volume(names, files, 4096))
        disk["fractions"].append(dict(shard=f"{i}/2", jobs=4, requestsSha256=sha(i), resources=resources))
        rows = [dict(task=sha(method), method=method, status="FAILED_NUMERICAL",
                     decoding="FAILED_NUMERICAL", scientific="INCONCLUSIVE") for method in panel.METHODS]
        observations.append(dict(observed=dict(rows=rows if i == 2 else [],
            statuses={"PASSED": 4} if i == 1 else {"PASSED":2, "FAILED_NUMERICAL":2})))
    return dict(sha256=sha("record"), trace=trace, index=index, disk=disk, fractions=observations,
                summary=dict(fractions=2, identicalResultsAndFiles=True, exitCode=2))


class Recipe(unittest.TestCase):
    def setUp(self):
        work = TemporaryDirectory(dir=panel.HERE)
        self.addCleanup(work.cleanup)
        self.root = Path(work.name).resolve()
        self.assets = Tiny()
        self.record = trial(self.assets)
        self.web = self.root / restore.WEB
        for name, data in {**self.assets.direct, **self.assets.external}.items():
            self.put(restore.WEB + "/" + name, data)
        for digest, data in self.assets.chunks.items():
            self.put(restore.chunk_name(digest), data)
        for path in restore.NPM:
            self.put(path, b"{}")
        for mock in (patch("subprocess.Popen", side_effect=AssertionError),
                     patch.object(recipe, "Assets", return_value=self.assets),
                     patch.object(recipe, "roots", return_value=(self.web,)),
                     patch.object(recipe, "_read", return_value=self.record)):
            mock.start()
            self.addCleanup(mock.stop)

    def put(self, rel, raw):
        path = self.root / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(raw)
        return path

    def check(self, **kw):
        return recipe.review(self.root, checkout=self.root, **kw)

    def favorable_trial(self):
        self.record["summary"]["exitCode"] = 0
        self.record["fractions"][1]["observed"] = dict(rows=[], statuses={"PASSED":4})

    def test_exact_paths_shared_chunks_and_two_scientific_failures(self):
        report, union = self.check()
        first, second = [self.check(shard=(i,2))[1] for i in (1,2)]
        self.assertEqual(union, sorted(set(first + second)))
        self.assertEqual(len(union), 5 + 4 + 2)
        self.assertNotIn("/" + restore.chunk_name(key(b"yyy")), first)
        self.assertNotIn("/" + restore.WEB + "/one.dat", union)
        self.assertEqual(report["repeatedBytesAcrossIndependentJobs"]["chunks"], 2)
        self.assertEqual(report["distinct"]["chunks"]["bytes"], 6)
        self.assertEqual(report["checkout"]["files"], 8)
        self.assertEqual(report["checkout"]["status"], "verified-engine-bytes")
        self.assertEqual(report["fractions"][0]["patternsSha256"], sha(first))
        self.assertEqual([len(x["issues"]) for x in report["fractions"]], [0,2])
        self.assertEqual((report["decision"], report["exitCode"]), ("within-model", 2))
        self.assertFalse(report["publicReconstructionVerified"] or report["peakMeasured"])
        self.assertNotIn(str(self.root).encode(), encode(report))
        self.assertEqual(report, self.check()[0])

    def test_missing_block_even_with_full_file(self):
        self.put(restore.WEB + "/one.dat", b"xxy")
        (self.root / restore.chunk_name(key(b"x"))).unlink()
        self.check(shard=(2,2))
        with self.assertRaisesRegex(Invalid, "Missing chunk"):
            self.check(shard=(1,2))

    def test_missing_source_outside_manifest_and_package_file(self):
        source = self.web / "outside.js"
        source.unlink()
        with self.assertRaisesRegex(Invalid, "Missing outside-manifest source"):
            self.check()
        source.write_bytes(b"bad")
        with self.assertRaisesRegex(Invalid, "digest mismatch"):
            self.check()
        source.write_bytes(b"abc")
        (self.root / restore.NPM[1]).unlink()
        with self.assertRaisesRegex(Invalid, "Missing source"):
            self.check()

    def test_corruption_and_reordered_chunks(self):
        self.put(restore.chunk_name(key(b"x")), b"z")
        with self.assertRaisesRegex(Invalid, "digest mismatch"):
            self.check()
        self.put(restore.chunk_name(key(b"x")), b"x")
        self.record["trace"]["deferred"]["one.dat"]["chunks"].reverse()
        with self.assertRaisesRegex(Invalid, "Unexpected restore rules"):
            self.check()
        self.assets.files["one.dat"]["chunks"].reverse()
        with self.assertRaisesRegex(Invalid, "Assembled file identity"):
            self.check()

    def test_one_extra_byte_only_during_observation(self):
        self.favorable_trial()
        model = self.check()[0]
        baseline = model["fractions"][0]
        reserve = baseline["requiredBytes"] - baseline["peakBytes"]
        extra = 16_000_000_000 - reserve - baseline["phaseAllocatedBytes"]["run"]
        self.assertEqual(extra, baseline["runHeadroomBytes"])
        exact = self.check(extra_run_bytes=extra)[0]
        excess = self.check(extra_run_bytes=extra+1)[0]
        self.assertEqual((baseline["peakPhase"], exact["decision"]), ("install", "within-model"))
        self.assertEqual((excess["decision"],excess["exitCode"]), ("over-budget",2))
        self.assertEqual(excess["highestRequiredBytes"], 16_000_000_001)
        self.assertEqual(excess["fractions"][0]["peakPhase"], "run")
        self.assertEqual(excess["fractions"][0]["phaseAllocatedBytes"]["install"],
                         baseline["phaseAllocatedBytes"]["install"])
        self.assertEqual(self.check()[0], model)

        # Alternate samples from the same boundary. A temporary allocation disappears
        # before the end reading, so the two boundary checks alone can both pass.
        total = model["effectiveBytes"]
        run = baseline["phaseAllocatedBytes"]["run"]
        installed = run - baseline["textReportsBytes"] - model["assumptions"]["additionalBytes"]["observationTransient"]
        binding = dict(sha256=sha("simulated"), budgetBytes=total, assumedAlreadyPresentBytes=installed,
                       protectedBytes=reserve, futureAdditionalBytes=dict(install=run-installed, run=0))
        before = sample(binding, "install", total-installed, [])
        during = sample(binding, "run", total-run-extra-1, [before])
        after = sample(binding, "run", total-run, [before])
        self.assertEqual([d["decision"] for d in (before, during, after)],
                         ["within-model", "over-budget", "within-model"])
        self.assertEqual(during["headroomBytes"], -1)

    def test_unknowns_and_drift_do_not_grant_admission(self):
        self.favorable_trial()
        self.record["trace"]["runner"] = sha("other")
        report, _ = recipe.review(self.root)
        self.assertEqual((report["decision"],report["exitCode"]), ("unknown",3))
        self.assertEqual(report["checkout"]["status"], "not-supplied")
        self.record["trace"]["runner"] = recipe.runner_digest()
        self.record["disk"]["allowances"]["unknown"] = ["additionalBytes.chromium"]
        self.assertEqual(self.check()[0]["decision"], "unknown")

    def test_package_allowance_is_raised_only_when_observed(self):
        self.record["disk"]["allowances"]["additionalBytes"]["packageFiles"] = 1
        estimated = recipe.review(self.root)[0]
        measured = self.check()[0]
        self.assertEqual(measured["checkout"]["packageFiles"]["allocatedBytes"], 8192)
        self.assertEqual(measured["highestRequiredBytes"] - estimated["highestRequiredBytes"], 8191)
        self.assertEqual(measured["assumptions"]["additionalBytes"]["packageFiles"], 1)

    def test_paths_cannot_escape_or_introduce_a_pattern(self):
        name = "unsafe*.js"
        self.record["trace"]["external"][name] = [3, key(b"abc")]
        self.record["trace"]["common"].append(name)
        with self.assertRaisesRegex(Invalid, "sparse pattern"):
            self.check()
        del self.record["trace"]["external"][name]
        self.record["trace"]["common"].remove(name)
        path = self.web / "outside.js"
        path.unlink()
        try:
            path.symlink_to(self.web / "app.html")
        except OSError:
            self.skipTest("Links unavailable on this volume")
        with self.assertRaisesRegex(Invalid, "linked source"):
            self.check()

    def test_membership_and_guardrails(self):
        with self.assertRaisesRegex(Invalid, "Unobserved fraction"):
            self.check(shard=(1,3))
        with self.assertRaises(Invalid):
            self.check(extra_run_bytes=-1)
        self.assets.files["app.html"]["localOnly"] = True
        with self.assertRaisesRegex(Invalid, "Invalid public selection"):
            self.check()
        del self.assets.files["app.html"]["localOnly"]
        self.record["trace"]["cases"]["1"]["additional"] = ["two.dat"]
        with self.assertRaises(Invalid):
            self.check()

    def test_cli_separates_listing_from_verdict(self):
        out = StringIO()
        root = str(self.root)
        with redirect_stdout(out), redirect_stderr(StringIO()):
            self.assertEqual(recipe.main([root,"--patterns"]), 1)
            self.assertEqual(recipe.main([root,"--patterns","--shard","1/2"]), 0)
            self.assertEqual(out.getvalue().splitlines(), self.check(shard=(1,2))[1])
            self.assertEqual(recipe.main([root,"--checkout",root]), 2)


if __name__ == "__main__":
    unittest.main()
