"""Stand-alone, offline admission and comparison of Noiseprint identities."""
import unittest
from unittest.mock import patch
from lab.codec import Invalid, sha
from .compare import compare, compare_output
from .observations import admit
from .series import summarize
from .test_compare import fixture, packet


MODELS = {
    95: ("6907283055a94431f77fbabd5c75f0f297b48818314ceed57cb5bf1df225ca18",
         "4ba8c539f954abfb3e96fb26f0a4cb4a8cf35f12a666dc4cb7b8f06fb7a9b2f4"),
    100: ("129bafe4f968948b81d7d7cf038f75e3b0d872eee3c309578c4c8b87ec95bbdf",
          "746408f6c2b5a197c4a52caea2b978148b7553a41cf4012be388f43995616e11"),
}


def identity(d):
    return sha(["noiseprint", d["quality"], d["weights"], d["checkpoint"], d["statistics"], d["policy"]])


def example(q=100, requested=0):
    record = fixture()
    params = {"quality": requested}
    request, mode = record["request"], record["modes"][0]
    request.update(config="composite", operation="composite", catalogOperation="composite",
                   params=params, paramsSha256=sha(params))
    out = mode["output"]["outputs"][0]
    weights, checkpoint = MODELS[q]
    data = dict(schema="sherloq.composite-model/1", quality=q, weights=weights, checkpoint=checkpoint,
                statistics="d3f5386ec00efb11cb27d1a7be1b78b6a35b1399341f95f76f9bd5bcd7250899",
                policy="covariance-floor-v1")
    archive = dict(exportIndex=1, role="result", ext="npz", hash="f"*64, noiseprintQuality=q)
    out.update(operation="composite", catalogOperation="composite", params=params, modelRequired=True,
               modelSha256=identity(data), modelIdentity=data, fileCount=2)
    out["files"].append(archive)
    return record, out


class Composite(unittest.TestCase):
    def test_short_plan_uses_one_native_photo_for_both_operations(self):
        from .feed import selected_files
        from lab.suite import read_suite
        from port.program import compile_program
        suite = "science-compression"
        header, plans = compile_program(read_suite(suite))
        jobs = plans["compression"].jobs
        self.assertEqual(header["total"], 2)
        self.assertEqual([j.row["operation"] for j in jobs], ["jpeg.comprint", "composite"])
        self.assertEqual(jobs[1].row["params"], {"quality": 0})
        photo, = selected_files(suite)["files"]
        self.assertEqual((photo["bytes"], photo["requests"]), (33010, 2))
        for job in jobs:
            self.assertFalse(job.blocked())
            self.assertEqual(job.row["sample"], "lab35-camera-control")
            self.assertEqual(job.row["native"], [512, 512])
            self.assertEqual(job.row["inputHashes"], [photo["sha256"]])

    def test_auto_and_explicit_models(self):
        for q in MODELS:
            for requested in (0, q):
                row, out = example(q, requested)
                self.assertEqual(admit(row["request"], row["modes"][0]), [out])
                a = compare_output(out, example(q, requested)[1])
                self.assertEqual(a["state"], "paired")
                self.assertEqual(a["noiseprintQuality"], q)
                self.assertEqual(a["statisticsPolicy"], "covariance-floor-v1")

    def test_unknown_tuple_even_with_a_matching_declared_digest(self):
        for key in ("weights", "checkpoint", "statistics", "policy"):
            row, out = example()
            out["modelIdentity"][key] = "5"*64
            out["modelSha256"] = identity(out["modelIdentity"])
            with self.subTest(key=key), self.assertRaises(Invalid):
                admit(row["request"], row["modes"][0])

    def test_model_selection_must_match_the_npz_and_requested_quality(self):
        for requested in (True, "100", 95, 102, None):
            row, out = example(requested=requested)
            with self.subTest(requested=requested), self.assertRaisesRegex(Invalid, "inconsistent-noiseprint"):
                admit(row["request"], row["modes"][0])
        for edit in (lambda f: f[1].pop("noiseprintQuality"), lambda f: f[0].update(noiseprintQuality=100),
                     lambda f: f[1].update(noiseprintQuality=95), lambda f: f[1].update(role="mask"),
                     lambda f: f[1].update(noiseprintQuality=100.0), lambda f: f[0].update(ext="npz")):
            row, out = example()
            edit(out["files"])
            with self.assertRaisesRegex(Invalid, "unbound-composite-archive"):
                admit(row["request"], row["modes"][0])

    @patch("science.observations.rows", side_effect=lambda d, **k: [d["row"]])
    def test_auto_selected_a_different_model(self, rows):
        a = packet(example(95)[0], "a")
        b = packet(example(100)[0], "b")
        result = compare(a, b)
        self.assertEqual(result["exports"], {})
        self.assertEqual(result["positions"], {"different-input-or-contract": 1})
        note = summarize(result, 2)["examples"][0]
        self.assertEqual((note["reason"], note["qualities"]), ("noiseprint-quality", [95, 100]))

    @patch("science.observations.rows", side_effect=lambda d, **k: [d["row"]])
    def test_historical_pair_stays_visible_without_fabricating_a_match(self, rows):
        old, out = example()
        del out["modelIdentity"], out["modelSha256"], out["files"][1]["noiseprintQuality"]
        out["modelRequired"] = False
        self.assertEqual(compare_output(out, out)["state"], "missing-composite-identity")
        result = compare(packet(old, "a"), packet(old, "b"))
        self.assertEqual(result["positions"], {"missing-evidence": 1})
        self.assertEqual(result["rows"][0]["right"]["unavailable"], "missing-composite-identity")
        self.assertEqual(result["exports"], {})

    def test_npz_quality_cannot_be_attached_to_a_different_tool(self):
        other = fixture()
        m = other["modes"][0]
        m["output"]["outputs"][0]["files"][0]["noiseprintQuality"] = 100
        with self.assertRaisesRegex(Invalid, "unexpected-noiseprint-quality"):
            admit(other["request"], m)
