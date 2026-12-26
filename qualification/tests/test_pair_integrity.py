"""Replay compact current-mode receipts without decoding files or opening the product."""
from copy import deepcopy
import math
import unittest
from unittest.mock import patch

from lab.codec import sha
from lab.evidence import differential
from tests.test_evidence import altered, differential_case

PASS, FAIL, GAP = "PASSED", "FAILED_NUMERICAL", "INCONCLUSIVE"


class CurrentPairs(unittest.TestCase):
    def setUp(self):
        self.result = differential_case()
        self.a, self.b = self.result["results"]
        self.first = self.a["outputs"][0]
        self.second = self.b["outputs"][0]
        self.left = self.first["files"][0]
        self.right = self.second["files"][0]
        self.proof = self.right["comparison"]

    def check(self, expected):
        self.assertEqual(differential(self.result), expected)

    def layout(self, colour, channels):
        self.left["colorType"] = self.right["colorType"] = colour
        self.proof.update(colorType=colour, channels=channels, count=10**6*(3 if channels > 2 else 1))

    def reencoded(self):
        self.right["hash"] = sha("other-encoding")
        self.proof.update(status="exact-pixels", candidateSha256=self.right["hash"],
                          ssimMethod="8x8-box-population-colour", maxXY=[0,0], maxChannel=0)

    def test_exact_or_reencoded_all_colour_layouts(self):
        for colour, channels in ((0,1), (2,3), (4,2), (6,4)):
            self.layout(colour, channels)
            self.check(PASS)
        self.reencoded()
        for colour, channels in ((0,1), (2,3), (4,2), (6,4)):
            self.layout(colour, channels)
            self.check(PASS)
        for key in ("ssimMethod", "maxChannel", "maxXY"):
            with self.subTest(key=key), patch.dict(self.proof):
                del self.proof[key]
                self.check(GAP)

    def test_each_measurement_and_the_baseline_are_required(self):
        for record in (self.proof, self.left["comparison"]):
            for key in list(record):
                with self.subTest(key=key), patch.dict(record):
                    del record[key]
                    self.check(GAP)
        for change in (dict(changedFraction=.5), dict(ssim=.2), dict(channels=4), dict(candidateBackend="webgpu"),
                       dict(referenceBackend="other"), dict(sameBackend=0), dict(role="native"),
                       dict(psnrDb=0), dict(p95Abs=3), dict(p99Abs=2), dict(mae=False),
                       dict(domain="unrelated"), dict(scientific="PASSED"), dict(contract="current"),
                       dict(referenceSampleSha256=sha("foreign")), dict(candidateSize=[1,1])):
            with self.subTest(change=change), patch.dict(self.proof, change):
                self.check(GAP)

    def test_different_pixels_require_consistent_counts_and_extrema(self):
        altered(self.right, pixels=3)
        self.check(FAIL)
        for change in (dict(maxXY=[3,0]), dict(maxChannel=3), dict(alphaChanged=1),
                       dict(bounds=[0,0,1,1]), dict(p99Abs=1), dict(mae=0), dict(mae=1e-4),
                       dict(psnrDb=None), dict(rmse=.1, psnrDb=20*math.log10(255/.1))):
            with self.subTest(change=change), patch.dict(self.proof, change):
                self.check(GAP)
        for key in list(self.proof):
            with self.subTest(key=key), patch.dict(self.proof):
                del self.proof[key]
                self.check(GAP)

    def test_saturated_channels_and_rounded_quantiles(self):
        self.reencoded()
        self.right["sampleSha256"] = sha("all-white")
        self.proof.update(status="different", mae=255, rmse=255, maxAbs=255, psnrDb=0, p95Abs=255,
                          p99Abs=255, ssim=.0001, changedPixels=10**6, changedFraction=1, bounds=[0,0,1000,1000])
        self.check(FAIL)
        self.proof.update(p95Abs=0)
        self.check(GAP)

    def test_only_alpha_changes_preserve_colour_metrics(self):
        self.reencoded()
        self.right["sampleSha256"] = sha("one-transparent")
        self.proof.update(status="different", changedPixels=1, changedFraction=1e-6,
                          alphaChanged=1, bounds=[8,18,9,19])
        for colour, channels in ((4,2), (6,4)):
            self.layout(colour, channels)
            self.check(FAIL)
        for colour, channels in ((0,1), (2,3)):
            self.layout(colour, channels)
            self.check(GAP)

    def test_unaligned_geometry_needs_both_layouts_and_no_fake_metrics(self):
        common = ("width", "height", "channels", "colorType", "bitDepth", "role", "referenceId", "candidateId",
                  "referenceSha256", "referenceBackend", "candidateBackend", "domain", "sameBackend",
                  "scientific", "contract")
        proof = {k:self.proof[k] for k in common}
        self.right["comparison"] = proof
        self.right.update(width=500,height=2000,hash=sha("reordered"))
        proof.update(status="wrong-shape", candidateSize=[500,2000], candidateBitDepth=8,
                     candidateColorType=2, candidateSha256=self.right["hash"])
        # Same sample sequence, different native geometry.
        self.check(FAIL)
        for key in ("candidateSize", "candidateBitDepth", "candidateColorType"):
            with self.subTest(key=key), patch.dict(proof):
                del proof[key]
                self.check(GAP)
        self.right.update(width=1000,height=1000,colorType=6)
        proof.update(status="different-png-type", candidateColorType=6, candidateSize=[1000,1000])
        self.check(GAP)  # Identical samples cannot be both RGB and RGBA of equal size.
        self.right.update(sampleSha256=sha("rgba"))
        self.check(FAIL)
        proof.update(count=3000000)
        self.check(GAP)

    def test_unknown_backend_preserves_only_pixel_equality(self):
        self.second["actual"] = "unknown"
        self.proof.update(candidateBackend="unknown", sameBackend=None)
        self.check(PASS)
        self.proof.update(sameBackend=False)
        self.check(GAP)

    def test_learned_models_and_algorithm_cannot_hide_behind_false_flags(self):
        algorithms = ("EfficientLoFTR", "XFeat", "XFeat + LighterGlue", "ALIKED", "ALIKED rotation",
                      "ALIKED + LightGlue", "ALIKED rotation + LightGlue", "SIFT + LightGlue")
        sparse = [dict(operation="tampering.copyMove.sparse", params={"algorithm":name}) for name in algorithms]
        for declaration in (dict(operation="ai.generation.detect"), dict(params={"algorithm":"EfficientLoFTR"}), *sparse):
            with self.subTest(declaration=declaration), patch.dict(self.first, declaration), patch.dict(self.second, declaration):
                self.check(GAP)
                self.first.update(modelRequired=True, modelSha256=sha("known"))
                self.second.update(modelRequired=True, modelSha256=sha("known"))
                self.check(PASS)
                self.second["modelSha256"] = sha("other-model")
                self.check(GAP)
        classical = dict(operation="tampering.copyMove.sparse", params={"algorithm":"SIFT"})
        with patch.dict(self.first, classical), patch.dict(self.second, classical):
            self.check(PASS)
        for field in ("modelRequired", "modelSha256", "domainSha256", "pixelSha256"):
            with self.subTest(field=field), patch.dict(self.first), patch.dict(self.second):
                del self.first[field], self.second[field]
                self.check(GAP)

    def test_ambiguous_second_inputs_do_not_establish_a_comparison(self):
        for out in (self.first, self.second):
            out["operation"] = "comparison.image"
        self.check(GAP)
        self.result["reference"] = sha("other-image")
        self.check(PASS)
        self.result["database"] = sha("third")
        self.check(GAP)

    def test_missing_export_does_not_establish_or_hide_a_difference(self):
        self.first["files"].append(dict(ext="png", role="mask", comparison=dict(status="baseline")))
        self.check(GAP)
        altered(self.right, pixels=1)
        self.check(FAIL)

    def test_new_mode_must_reuse_the_reference_but_not_the_candidate(self):
        third = deepcopy(self.b)
        third["requested"] = "auto"
        self.result["results"].append(third)
        self.check(GAP)
        extra = third["outputs"][0]["files"][0]["comparison"]
        extra["candidateId"] = "new-candidate"
        self.check(PASS)
        extra["referenceId"] = "other-reference"
        self.check(GAP)
        extra["referenceId"] = self.proof["referenceId"]
        self.result["restoredModes"] = [self.a["requested"], self.b["requested"]]
        self.check(GAP)
