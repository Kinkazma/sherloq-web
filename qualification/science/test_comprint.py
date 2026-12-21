"""Comprint comparisons use only corresponding local FP32 fields."""
from copy import deepcopy
from unittest import TestCase
from unittest.mock import patch
from lab.codec import Invalid
from .compare import compare, compare_output
from .comprint import OPERATION, SCHEMA
from .observations import admit
from .series import summarize
from .test_compare import fixture, packet


def example(contexts=False):
    row = fixture()
    request, mode = row["request"], row["modes"][0]
    out = mode["output"]["outputs"][0]
    request["config"] = OPERATION
    for entry in (request, out):
        entry.update(operation=OPERATION, catalogOperation=OPERATION)
    parts = [dict(index=0, x=0, y=0, width=100, height=100, sha256="d"*64)]
    if contexts:
        parts = [dict(index=i, x=20*i, y=15, width=10, height=25, sha256=str(i)*64) for i in range(3)]
    raw = dict(source="execution", schema=SCHEMA, dtype="f32le", width=100, height=100,
               scope="contexts" if contexts else "plane", parts=parts)
    out.update(modelRequired=True, modelSha256="a"*64, comprintFingerprint=raw)
    return row, mode, out, raw


def pair(left, right):
    with patch("science.observations.rows", side_effect=lambda d, **k: [d["row"]]):
        return compare(packet(left, "a"), packet(right, "b"))


class Comprint(TestCase):
    def test_cpu_and_auto_in_a_single_return(self):
        row, m, out, raw = example()
        second = deepcopy(m)
        second.update(requested="auto", actual="mixed")
        second["output"]["requested"] = "auto"
        second["output"]["outputs"][0]["actual"] = "mixed"
        out["actual"] = "cpu"
        row["modes"].append(second)
        doc = packet(row, "a")
        with patch("science.observations.rows", side_effect=lambda d, **k: [d["row"]]):
            result = compare(doc, doc, left_mode="cpu", right_mode="auto")
        read = result["rows"][0]["outputs"][0]
        self.assertEqual(read["comprintFingerprint"]["state"], "identical")
        self.assertEqual(read["actual"], ["cpu", "mixed"])
        self.assertEqual(summarize(result, 2)["comprintFingerprints"], {"identical": 1})

    def test_a_raw_difference_is_independent_of_the_display_and_of_cache_reuse(self):
        a = example(True)[0]
        b, mode, out, raw = example(True)
        raw["source"] = "cachedComputation"
        raw["parts"][2]["sha256"] = "e"*64
        comparison = pair(a, b)
        item = comparison["rows"][0]["outputs"][0]
        self.assertEqual(item["files"][0]["state"], "identical-samples")
        self.assertEqual(item["comprintFingerprint"]["changedIndices"], [2])
        self.assertEqual(item["comprintFingerprint"]["sources"], ["execution", "cachedComputation"])
        result = summarize(comparison, 2)
        self.assertEqual(result["observations"], {"comprint-different": 1, "comprint-source-changed": 1})
        self.assertEqual(result["comprintFingerprints"], {"different": 1})
        self.assertNotIn("rmse", item["comprintFingerprint"])

    def test_different_frames_are_incompatible_even_when_all_hashes_match(self):
        a = example(True)[2]
        for conflict in ("geometry", "part-count", "width", "dtype"):
            b = deepcopy(a)
            data = b["comprintFingerprint"]
            if conflict == "geometry":
                data["parts"][1]["x"] += 1
            elif conflict == "part-count":
                data["parts"].pop()
            elif conflict == "width":
                data["width"] = 90
            else:
                data["dtype"] = "f32be"
            row = compare_output(a, b)["comprintFingerprint"]
            self.assertEqual((row["state"], row["reason"]), ("incompatible", conflict))
            self.assertNotIn("changedIndices", row)
        self.assertEqual(compare_output(a, example()[2])["comprintFingerprint"]["reason"], "scope")
        for key in ("modelSha256", "inputSha256", "pixelSha256", "domainSha256"):
            self.assertNotIn("comprintFingerprint", compare_output(a, dict(a, **{key: "9"*64})))

    def test_older_and_size_limited_results_still_compare_the_renders(self):
        left, _, old, _ = example()
        del old["comprintFingerprint"]
        limited, _, _, raw = example(True)
        del raw["parts"]
        raw.update(omitted="part-limit", count=19)
        for other, reason in ((left, "not-recorded"), (limited, "part-limit")):
            result = pair(left, other)
            self.assertEqual(result["exports"], {"identical-samples": 1})
            field = result["rows"][0]["outputs"][0]["comprintFingerprint"]
            self.assertEqual(field["omitted"], ["not-recorded", reason])
            self.assertEqual(summarize(result, 2)["metricGaps"]["comprint-" + reason], 1)

    def test_invalid_fingerprint_cannot_pose_as_an_observation(self):
        for delta in (dict(index=False), dict(index=2), dict(width=30), dict(height=99), dict(y=-1),
                      dict(x=1), dict(sha256="invalid"), dict(data=[])):
            row, mode, out, raw = example()
            raw["parts"][0].update(delta)
            with self.subTest(delta=delta), self.assertRaises(Invalid):
                admit(row["request"], mode)
        for delta in (dict(source="gpu"), dict(dtype="float"), dict(width=True), dict(parts=[]),
                      dict(omitted="part-limit", count=17), dict(scope="private")):
            row, mode, out, raw = example()
            raw.update(delta)
            with self.subTest(delta=delta), self.assertRaises(Invalid):
                admit(row["request"], mode)
        other = fixture()
        mode = other["modes"][0]
        mode["output"]["outputs"][0]["comprintFingerprint"] = example()[3]
        with self.assertRaisesRegex(Invalid, "unbound-comprint-fingerprint"):
            admit(other["request"], mode)
