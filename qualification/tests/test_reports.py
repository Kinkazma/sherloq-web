"""Verification and comparison of independent simulated campaign documents."""
from copy import deepcopy
from pathlib import Path
import tempfile
import unittest

from lab.codec import Invalid, ROOT, load, sha
from lab.comparison import compare
from lab.report import merge, verify, summarize
from tests.support import raw, answer, ready, simulate


def resigned(doc):
    doc["sha256"] = sha({k:v for k,v in doc.items() if k != "sha256"})
    return doc


def as_png(value="same"):
    return {"role":"result", "ext":"png", "bytes":120, "hash":sha("png"+value), "width":1000,
            "height":1000, "bitDepth":8, "colorType":2, "sampleSha256":sha("samples"+value)}


def response(job, number, *, change=None, fingerprint=None, png=False):
    message = answer(job, fingerprint=fingerprint)
    for m in message["result"]["results"]:
        if png:
            m["outputs"][0]["files"] = [as_png()]
        if change:
            change(m)
    return [(0.01,message)]


class Reports(unittest.TestCase):
    def generate(self, *, change=None, fingerprint=None, png=False, version=None, **options):
        with tempfile.TemporaryDirectory(dir=ROOT/"tests") as d:
            if version:
                options["initialization"] = lambda n: [(0.01, ready(version=version))]
            simulate(Path(d), steps=lambda j,n: response(j,n,change=change, fingerprint=fingerprint,
                                                        png=png),**options)
            doc = load(Path(d)/"diagnostic.json")
            verify(doc)
            return doc

    def test_collection_exact_and_idempotent(self):
        a,b = (self.generate(split=(i,2)) for i in [1,2])
        c = merge([a,b])
        self.assertEqual(merge([b,a,b]),c)
        self.assertEqual(verify(c)["accepted"],2)
        with self.assertRaisesRegex(Invalid,"Missing shards"):
            merge([a])
        with self.assertRaisesRegex(Invalid,"Conflicting duplicate"):
            merge([a,b,self.generate(split=(1,2))])

    def test_cannot_mix_runs_across_plans(self):
        a,b = self.generate(split=(1,2)),self.generate(split=(2,2),profile=raw(name="other"))
        with self.assertRaisesRegex(Invalid,"Different plans"):
            merge([a,b])

    def test_collection_contains_original_fragments(self):
        d = merge([self.generate(split=(1,2)),self.generate(split=(2,2))])
        for mutate in [lambda c:c["shards"].pop(),
                       lambda c:c["shards"][0].update(sha256=sha("invented")),
                       lambda c:c["records"].reverse(),
                       lambda c:c["shards"][0]["summary"].update(exitCode=2)]:
            v = deepcopy(d)
            mutate(v)
            with self.assertRaises(Invalid):
                verify(resigned(v))

    def test_edited_or_reencoded_success_cannot_replace_evidence(self):
        d = self.generate()
        for change in (lambda r:r["result"].pop("observation"),
                       lambda r:r["result"]["observation"]["results"].clear(),
                       lambda r:r["attempts"].clear(),
                       lambda r:r["result"].update(browserEvents=[{"kind":"exception"}]),
                       lambda r:r["result"]["observation"]["results"][0]["outputs"][0].update(partial=True),
                       lambda r:r["request"].update(runnable=False),
                       lambda r:r["result"]["observation"]["results"][0].update(actual="mixed"),
                       lambda r:r["attempts"][0].update(status="TIMEOUT"),
                       lambda r:r.update(spentSeconds=90)):
            v = deepcopy(d)
            change(v["records"][0])
            with self.assertRaises(Invalid):
                verify(resigned(v))

    def test_totals_and_identity_are_rechecked(self):
        d = self.generate()
        for change in (lambda d:d["summary"].update(accepted=9),
                       lambda d:d["summary"].update(exitCode=3),
                       lambda d:d["sessions"][-1].pop("closed"),
                       lambda d:d["device"]["hardware"].update(threads=99),
                       lambda d:d["plan"]["profile"].update(repeat=12),
                       lambda d:d["records"].pop()):
            v = deepcopy(d)
            change(v)
            with self.assertRaises(Invalid):
                verify(resigned(v))

    def test_pause_is_visible_in_comparison_and_collection(self):
        d = self.generate(max_jobs=1)
        self.assertEqual(merge([d])["summary"]["exitCode"],3)
        issues = compare(self.generate(), d)["summary"]["issues"]
        self.assertIn("lost-success",issues)

    def test_counterexample_below_tolerance(self):
        def changed(val):
            return self.generate(change=lambda m: m["outputs"][0].update(score=val))
        issues = compare(changed(.4999),changed(.5001),tolerance=.001,threshold=.5)["summary"]["issues"]
        self.assertEqual(issues,{"decision-flip":2})
        self.assertEqual(compare(changed(.7),changed(.8),tolerance=.1)["summary"]["exitCode"],0)
        self.assertEqual(compare(changed(.7),changed(.8),tolerance=.09)["summary"]["exitCode"],2)
        self.assertEqual(compare(changed(.1),changed(.2),threshold=.5)["summary"]["scoresCompared"],2)

    def test_explicit_score_request_cannot_be_vacuous(self):
        d = self.generate()
        self.assertEqual(compare(d, self.generate(),threshold=.5)["summary"]["exitCode"],2)
        for kwargs in (dict(tolerance=-1),dict(slowdown=float("nan")),dict(threshold=2)):
            with self.assertRaises(Invalid):
                compare(d,d,**kwargs)

    def test_repeated_timing_samples(self):
        profile=raw(repeat=4)
        a,b = self.generate(profile=profile), self.generate(profile=profile,change=lambda m:m.update(batchMs=30))
        result = compare(a,b)
        self.assertEqual(result["summary"]["timingsCompared"],2)
        self.assertEqual(result["summary"]["issues"],{"median-slowdown":2})
        self.assertEqual(sum(m["phase"]=="session-first" for m in result["timings"]),1)
        new = self.generate(profile=profile,version="other")
        self.assertEqual(compare(a,new)["timings"],[])

    def test_comparison_requires_matching_sources_and_model(self):
        d = self.generate(png=True)
        for field in ("pixelSha256", "domainSha256", "modelSha256"):
            other = self.generate(png=True,change=lambda m:m["outputs"][0].update({field:sha("new")}))
            self.assertEqual(compare(d,other)["summary"]["exitCode"],2)
        other = self.generate(png=True,fingerprint=sha("unrelated"))
        self.assertEqual(compare(d,other)["summary"]["issues"],{"encoded-inputs-changed":2})

    def test_png_different_encoding_is_not_a_pixel_regression(self):
        a = self.generate(png=True)
        b = self.generate(png=True,change=lambda m:m["outputs"][0]["files"][0].update(hash=sha("encoding")))
        self.assertEqual(compare(a,b)["summary"]["exitCode"],0)
        c = self.generate(png=True,change=lambda m:m["outputs"][0].update(files=[as_png("other")]))
        self.assertIn("decoded-raster-changed",compare(a,c)["summary"]["issues"])

    def test_reusing_evidence_is_not_a_repeat(self):
        a = self.generate(profile=raw(repeat=4))
        self.assertIn("same-observation",compare(a,a)["summary"]["issues"])
        change = compare(a,merge([a]))
        self.assertIn("reused-attempt",change["summary"]["issues"])
        self.assertEqual(change["timings"],[])

    def test_scoped_json_decisions_are_not_file_hashes(self):
        def replay(observed):
            def adjust(m):
                oracle = m["outputs"][0]["science"]
                oracle["checks"].append({"id":"vote", "ok":True, "stats":{"observed":observed}})
            return self.generate(change=adjust)
        self.assertIn("structured-decision-changed", compare(replay("none"), replay("present"))["summary"]["issues"])
        self.assertIn("oracle-checks-changed", compare(replay("none"), self.generate())["summary"]["issues"])

    def test_weaker_requirements_are_flagged(self):
        strict = raw()
        strict["requirements"]["maxBatchMs"] = 20
        a = self.generate(profile=strict)
        b = self.generate(change=lambda m:m.update(batchMs=200))
        c = compare(a,b)
        self.assertIn("requirements-changed",c["summary"]["issues"])
        self.assertEqual(c["timings"],[])

    def test_timing_threshold_is_inclusive_in_decimal_units(self):
        def replay(duration):
            return self.generate(profile=raw(repeat=4),change=lambda m:m.update(batchMs=duration))
        a = replay(10.1)
        self.assertNotIn("median-slowdown",compare(a,replay(11.615))["summary"]["issues"])
        self.assertIn("median-slowdown",compare(a,replay(11.616))["summary"]["issues"])

    def test_fault_in_another_mode_always_excludes_the_pair(self):
        profile = raw(repeat=4, modes=["cpu","auto"])
        a = self.generate(profile=profile)
        for requested in ("cpu","auto"):
            def edit(m):
                if m["requested"] == requested:
                    m["outputs"][0]["score"] = .9
                else:
                    m["batchMs"] = 200
            c = compare(a,self.generate(profile=profile,change=edit))
            self.assertEqual(c["timings"],[])
