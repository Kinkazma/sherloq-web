"""Reconcile the static programme with actual Web presets, dispatch and job eligibility."""
import json
import re
import unittest
from unittest.mock import patch
from collections import Counter

from lab.codec import ROOT, encode, load, sha
from lab.plan import compile_plan
from lab.corpus import audit
from plans import coverage


class Coverage(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        with patch("subprocess.Popen", side_effect=AssertionError):
            cls.report = coverage.build()
        cls.rows = {r["id"]: r for r in cls.report["cases"]}
        cls.methods = {item["operation"]: item for f in cls.report["families"] for item in f["operations"]}
        cls.profile = compile_plan(load(ROOT/"profiles/coverage.json"), source=sha("unit"))

    def test_dinolizer_population_has_no_automatic_scientific_verdict(self):
        for name in ("m2.dinolizer", "m2.dinolizer-mini"):
            for variant in ("default","intact"):
                for size in (1,10,30):
                    case=self.rows[f"{name}-{variant}-{size}mp"]
                    self.assertEqual((case["operation"],case["scope"]), (name,"unregistered"))
                    self.assertEqual((case["route"], case["modes"]), ("gpuOnly", ["auto"]))

    def test_dinolizer_never_substitutes_auto_for_an_explicit_mode(self):
        names = ("m2.dinolizer", "m2.dinolizer-mini")
        raw = load(ROOT/"profiles/coverage.json")
        raw["select"] = {"cases": [f"{name}-default-1mp" for name in names]}
        for eligible in (False, True):
            raw["select"]["eligibleOnly"] = eligible
            for modes in (["cpu"], ["accelerated"], ["webgpu"], ["mixed"], ["cpu", "auto", "accelerated"]):
                with self.subTest(eligible=eligible, modes=modes):
                    plan = compile_plan(dict(raw, modes=modes), source=sha("unit"))
                    self.assertCountEqual([j.row["operation"] for j in plan.jobs], names)
                    for job in plan.jobs:
                        expected = (("auto",) if eligible and "auto" in modes else
                                    tuple(m for m in modes if m not in ("cpu","mixed")))
                        self.assertEqual(job.modes, expected)
                        self.assertEqual(job.excluded, tuple(m for m in modes if m not in expected))
                        self.assertEqual(job.blocked(), None if expected else ("UNSUPPORTED", "no-eligible-mode"))
                        self.assertEqual(job.row["backend"], "webgpu")
                        self.assertFalse(job.row["gpuOnly"])
                        self.assertFalse(job.row["gpu"])
        spec = dict(raw, modes=["auto"], overrides={names[0]: {"modes": ["cpu"]}})
        jobs = {j.row["operation"]: j for j in compile_plan(spec, source=sha("unit")).jobs}
        self.assertEqual(jobs[names[0]].blocked(), ("UNSUPPORTED", "no-eligible-mode"))
        self.assertIsNone(jobs[names[1]].blocked())

    def test_dinolizer_routes_are_registered_separately_from_acceleration_evidence(self):
        raw = load(ROOT/"profiles/coverage.json")
        raw["select"] = {"cases": ["m2.dinolizer-default-1mp", "m2.dinolizer-mini-default-1mp"]}
        for request in ("auto", "webgpu", "accelerated"):
            for axes in (["functional"], ["functional", "acceleration"]):
                with self.subTest(mode=request, axes=axes):
                    plan = compile_plan(dict(raw, modes=[request], requirements={"axes": axes}), source=sha("unit"))
                    limits = coverage.assessability(plan, plan.jobs)
                    self.assertEqual(len(plan.jobs), 2)
                    self.assertFalse(any(j.blocked() for j in plan.jobs))
                    expected = {}
                    if request != "auto":
                        expected["explicit-webgpu-without-mode-proof"] = 2
                    elif "acceleration" in axes:
                        expected["auto-webgpu-without-mode-proof"] = 2
                    self.assertEqual(limits["concerns"], expected)

    def test_population_and_unique_assignment(self):
        d = self.report
        s = d["summary"]
        self.assertEqual((s["uiEntries"], s["families"], s["configurations"], s["recipes"], s["routed"]),
                         (67, 11, 101, 67, 68))
        self.assertEqual((s["directlyMapped"], s["additional"]), (87, 14))
        self.assertEqual((len(self.rows), len(self.methods), s["analysis"]), (957, 68, 936))
        self.assertEqual(s["tiers"], {"core": 651, "extended": 306})
        ids = [c["id"] for m in self.methods.values() for c in m["configurations"]]
        self.assertEqual(len(ids), len(set(ids)))
        self.assertEqual(set(ids), {r["config"] for r in self.rows.values()})
        for field in ("analysis", "total", "configurations", "routed", "blocked"):
            self.assertEqual(sum(f["counts"][field] for f in d["families"]), s[field])
        self.assertEqual(Counter(r["scope"] for r in self.rows.values()),
                         Counter(s["scope"]))

    def test_every_handler_reviewed_against_the_current_sources(self):
        registry = load(coverage.CONTRACTS)["operations"]
        self.assertTrue(self.report["selectorsReviewed"])
        self.assertEqual({name: item["handler"] for name, item in registry.items() if "handler" in item},
                         coverage._handlers())
        self.assertEqual((self.report["summary"]["propertyOperations"],
                          self.report["summary"]["measurementOperations"]), (22, 2))
        for op, method in self.methods.items():
            self.assertEqual(method["applicableVariants"], sorted(registry[op].get("variants", [])))
            self.assertTrue(method["next"])
        self.assertEqual(self.report["summary"]["scope"], {
            "property": 165, "measurement": 81, "outside": 189, "unregistered": 501,
            "review": 0, "external": 3, "gesture": 18})

    def test_changed_rules_need_a_new_review_not_a_pass(self):
        with patch.object(coverage, "_coverage_key", return_value=sha("changed")):
            doc = coverage.build()
        self.assertFalse(doc["selectorsReviewed"])
        self.assertEqual(doc["summary"]["scope"]["property"], 0)
        self.assertEqual(doc["summary"]["scope"]["measurement"], 0)
        self.assertEqual(doc["summary"]["scope"]["review"], 435)
        self.assertIn("Correspondance à réexaminer", coverage.markdown(doc))

    def test_compiler_route_and_corpus_agree(self):
        data = audit(self.profile)["summary"]
        s = self.report["summary"]
        self.assertEqual(s["blocked"], data["blocked"])
        self.assertEqual(s["routes"], {"cpu": 240, "cpuOrGpu": 672, "gpuOnly": 24})
        self.assertEqual(s["sources"], {"synthetic": 747, "provided": 189})
        self.assertEqual(s["bySize"], {"1": 312, "10": 312, "30": 312})
        for job in self.profile.jobs:
            row = self.rows[job.row["id"]]
            self.assertEqual(row["blocker"], job.blocked()[1] if job.blocked() else None)
            if row["route"] == "excluded":
                self.assertEqual(row["operation"], "file.similarity")
                continue
            expected = {"cpu": {"cpu", "auto"}, "cpuOrGpu": {"cpu", "auto", "accelerated"},
                        "gpuOnly": {"accelerated"}, "ui": {"auto"}}
            if row["operation"] in ("m2.dinolizer", "m2.dinolizer-mini"):
                expected["gpuOnly"] = {"auto"}
            self.assertEqual(set(job.modes), expected[row["route"]])
            self.assertEqual(row["modes"], list(job.modes))

    def test_restricted_variants_and_gestures(self):
        for size in (1, 10, 30):
            for case, scope in (("ela.classic-g100-l1-h0", "property"), ("ela.classic-g100-l1-h1", "outside"),
                                ("ela.classic-codec-png", "outside"), ("ela.classic-lossless-png", "property"),
                                ("detail.gradient-sobel", "property"), ("detail.gradient-angle", "outside"),
                                ("metadata.c2pa-default", "outside"), ("metadata.c2pa-unsigned", "property"),
                                ("comparison.image-ssim", "outside"), ("ai.clones.d2prl-side1792", "measurement"),
                                ("ai.clones.d2prl-intact", "outside"), ("m2.trufor-v3-default", "unregistered")):
                self.assertEqual(self.rows[f"{case}-{size}mp"]["scope"], scope)
        self.assertEqual(len(self.report["gestures"]), 6)
        self.assertEqual(sum(len(x["sizes"])*len(x["values"]) for x in self.report["gestures"]), 90)
        self.assertEqual(len(self.methods["tampering.copyMove.sparse"]["configurations"]), 16)
        self.assertEqual(len(self.methods["tampering.copyMove.dense"]["configurations"]), 6)
        self.assertEqual(self.report["exceptions"]["noBatch"], ["original"])

    def test_analytical_complement_is_a_real_selection(self):
        data = self.report["analytical"]
        self.assertEqual((data["selection"], data["eligibleAt1MP"], data["needsReview"]), (30, 55, []))
        spec = load(ROOT/"profiles/analytical.json")
        original = set(spec["select"]["cases"])
        spec["select"]["cases"] = data["additionalAt1MP"]
        plan = compile_plan(spec, source=sha("unit"))
        self.assertEqual(len(plan.jobs), 25)
        self.assertTrue(all(not j.blocked() and j.row["id"] not in original and
                            self.rows[j.row["id"]]["scope"] == "property" for j in plan.jobs))

    def test_document_and_fingerprint_are_reproducible(self):
        data = json.loads(encode(self.report))
        self.assertEqual(data["productOperationsExecuted"], 0)
        self.assertEqual(sha({k: v for k, v in data.items() if k != "sha256"}), data["sha256"])
        text = coverage.markdown(data)
        self.assertIn(data["sha256"], text)
        for op in self.methods:
            self.assertIn(f"`{op}`", text)
        for link in re.findall(r"\]\(([^)]+)\)", text):
            self.assertTrue(link.startswith("qualification/"))
            self.assertTrue((ROOT/link.removeprefix("qualification/")).is_file())
        self.assertNotIn(str(ROOT), text)
        self.assertNotIn(str(ROOT).encode(), encode(data))

    def test_exact_analytical_sweep_and_exploration_routes(self):
        selected=[]
        for profile in ("analytical","analytical-plus","analytical-10","analytical-30"):
            spec=load(ROOT/f"profiles/{profile}.json")
            plan=compile_plan(spec,source=sha("unit"))
            self.assertIn("scientific",plan.profile["requirements"]["axes"])
            self.assertTrue(all(not j.blocked() for j in plan.jobs))
            selected.extend(j.row["id"] for j in plan.jobs)
        expected=[k for k,v in self.rows.items() if v["scope"]=="property"]
        self.assertCountEqual(expected,selected)
        self.assertEqual(len(selected),165)
        self.assertEqual(Counter(m for job in self.profile.jobs if not job.blocked() for m in job.modes),
                         {"cpu":732,"accelerated":534,"auto":756})

    def test_planning_warns_before_redundant_or_inconclusive_requests(self):
        readiness=coverage.assessability(self.profile,self.profile.jobs)
        self.assertEqual(readiness["repeatedProductRecipesPerTaskSummed"],0)
        self.assertEqual(readiness["tasksWithKnownLimits"],762-165)
        self.assertEqual(readiness["concerns"]["auto-webgpu-without-mode-proof"],6)
        self.assertEqual(readiness["byIndividualOracle"]["unregistered"],348)
        duplicate=load(ROOT/"profiles/differential.json")
        duplicate["modes"]=["cpu","webgpu","mixed"]
        plan=compile_plan(duplicate,source=sha("unit"))
        data=coverage.assessability(plan,plan.jobs)
        self.assertEqual(data["concerns"]["incompatible-targets-if-route-is-stable"],6)
        self.assertEqual(data["repeatedProductRecipesPerTaskSummed"],6)
        for name in ("differential","interaction","batch","analytical","ela-scale"):
            plan=compile_plan(load(ROOT/f"profiles/{name}.json"),source=sha("unit"))
            self.assertEqual(coverage.assessability(plan,plan.jobs)["tasksWithKnownLimits"],0)
