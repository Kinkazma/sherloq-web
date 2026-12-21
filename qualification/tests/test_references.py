"""Replay synthetic PNG receipts and manifests. No image, model or Web product is opened."""
from copy import deepcopy
import math
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch

from lab.codec import Invalid, ROOT, encode, load, sha
from lab.evidence import _verify_mode, mode_verdict
from lab.journal import State
from lab.plan import inputs_index
from lab.references import bind_refs, needs_model, parse_refs, reference_status
from lab.report import snapshot, verify
from lab.supervisor import Coordinator
from tests.support import answer, Factory, FakeClock, inventory, make, mode, ready
from tests.test_reports import as_png, resigned


CASE = "inspection.adjust-default-1mp"
REQUIREMENTS = {"axes": ["functional", "cleanup", "reference"]}


def binding(job, source, index=0, export=1, sample="neutral"):
    contract = dict(type="png-exact", version="sherloq.png-exact/1", referenceId=f"proof-{index}-{export}",
                    referenceRole="native", referenceSha256=sha("independent-encoding"),
                    operation=job.row["operation"], variant=job.row["config"], params=job.row["params"],
                    domain=f"{sha('domain')}:{index}-{export}-result", model=None,
                    inputSha256=source, auxiliarySha256=None, width=1000, height=1000, colorType=2,
                    bitDepth=8, provenance=dict(producer="fixture", revision="1", backend="node-cpu",
                                               independent=True, evidenceSha256=sha("record")))
    return dict(case=CASE, sample=sample, inputIndex=index, exportIndex=export,
                path="reference.png", contract=contract)


def receipt(c, f):
    return dict(status="exact-pixels", scientific="PASSED", role=c["referenceRole"],
                referenceId=c["referenceId"], candidateId="candidate-1",
                referenceBackend="node-cpu", candidateBackend="cpu", sameBackend=False,
                domain="decoded-png-samples", width=1000, height=1000, channels=3, colorType=2, bitDepth=8,
                referenceSha256=c["referenceSha256"], candidateSha256=f["hash"], contract=c["version"],
                provenance=deepcopy(c["provenance"]), referenceSampleSha256=f["sampleSha256"],
                candidateSampleSha256=f["sampleSha256"], changedPixels=0, alphaChanged=0,
                ssimMethod="8x8-box-population-colour", maxXY=[0,0], maxChannel=0,
                count=3000000, mae=0, rmse=0, ssim=1, maxAbs=0, p95Abs=0, p99Abs=0,
                changedFraction=0, bounds=None, psnrDb=None)


class References(unittest.TestCase):
    def setUp(self):
        self.base = make(select={"cases":[CASE]}).jobs[0]
        self.sample = dict(id="neutral", fixture="color-chart", sizeMP=1,
                           files=[dict(path="source.png", sha256=sha("source"))])
        self.link = binding(self.base, sha("source"))
        self.manifest = dict(schema="sherloq.inputs/1", samples=[self.sample], references=[self.link])
        self.job = self.plan().jobs[0]
        self.source = {"inputs":[sha("source")]}
        self.contract = self.job.row["expectedReferences"][0]["contract"]
        self.mode = mode(self.job.row, fingerprint=sha("source"))
        self.mode["expectedReferenceCount"] = 1
        self.out = self.mode["outputs"][0]
        self.file = as_png()
        self.out["files"].append(self.file)
        self.report = receipt(self.contract, self.file)
        self.file["reference"] = self.report

    def plan(self, required=True):
        payload = encode(self.manifest)
        fake = SimpleNamespace(is_file=lambda:True, stat=lambda:SimpleNamespace(st_size=len(payload)),
                               read_bytes=lambda:payload)
        with patch("lab.plan.Path", return_value=fake):
            index = inputs_index("in-memory")
        profile = load(ROOT/"profiles/reference.json")
        if not required:
            profile["requirements"] = {"axes":["functional"]}
        with patch("lab.plan.inputs_index", return_value=index):
            return make(profile=profile)

    def check(self):
        _verify_mode(self.job, self.mode, self.source)
        return mode_verdict(self.mode, ready()["hardware"], REQUIREMENTS)["status"]

    def test_external_binding_is_pinned_without_retaining_a_path(self):
        self.assertEqual(self.check(), "PASSED")
        self.assertNotIn(b"reference.png", encode(self.job.request()))
        self.assertIsNone(self.job.blocked())
        self.report["candidateId"] = "another-run"
        self.assertEqual(self.check(), "PASSED")
        self.contract["referenceRole"] = self.report["role"] = "qualified-web"
        self.contract["referenceSha256"] = self.report["referenceSha256"] = self.file["hash"]
        self.report["status"] = "identical-file"
        for field in ("ssimMethod", "maxXY", "maxChannel"):
            self.report.pop(field)
        self.assertEqual(self.check(), "PASSED")

    def test_duplicate_reference_or_mismatched_selection(self):
        for override in ({"sample":"unknown"}, {"path":"../outside.png"}, {"path":"wrong.jpg"},
                         {"inputIndex":True}, {"exportIndex":64}, {"inputIndex":1}, {"exportIndex":0}):
            with self.subTest(override=override), self.assertRaises(Invalid):
                parse_refs([{**self.link, **override}], {"neutral":self.sample})
        self.manifest["references"].append(deepcopy(self.link))
        with self.assertRaisesRegex(Invalid, "Duplicate"):
            self.plan()
        self.manifest["references"] = [dict(self.link, case="another-case")]
        self.assertEqual(self.plan().jobs[0].blocked()[1], "independent-reference-required")
        self.manifest["references"] = [dict(self.link, sample=None)]
        self.assertEqual(self.plan().jobs[0].blocked()[1], "independent-reference-required")

    def test_incompatible_inputs_and_unqualified_provenance(self):
        c = self.link["contract"]
        for change in ({"inputSha256":sha("other")}, {"variant":"other"}, {"operation":"other"},
                       {"referenceRole":"current"}, {"domain":sha("other")+":0-1-scope"},
                       {"auxiliarySha256":sha("other")}, {"colorType":False}):
            with self.subTest(change=change), patch.dict(c, change), self.assertRaises(Invalid):
                self.plan()
        for change in ({"independent":1}, {"backend":"auto"}, {"backend":"current"},
                       {"evidenceSha256":c["referenceSha256"]}, {"revision":""}):
            with self.subTest(change=change), patch.dict(c["provenance"], change), self.assertRaises(Invalid):
                self.plan()
        # A replayed contract must meet the same requirements as the original manifest.
        self.contract["provenance"]["independent"] = False
        self.report["provenance"]["independent"] = False
        with self.assertRaises(Invalid):
            self.check()

    def test_ambiguous_auxiliaries_are_refused_only_for_an_external_comparison(self):
        self.sample["reference"] = dict(path="aux.png", sha256=sha("aux"))
        self.link["contract"]["auxiliarySha256"] = sha("aux")
        self.assertIsNone(self.plan().jobs[0].blocked())
        self.sample["database"] = dict(path="db.bin", sha256=sha("db"))
        with self.assertRaisesRegex(Invalid, "Ambiguous"):
            self.plan()
        self.manifest["references"] = []
        self.assertIsNone(self.plan(required=False).jobs[0].blocked())
        self.source.update(reference=sha("aux"), database=sha("db"))
        with self.assertRaisesRegex(Invalid, "Ambiguous"):
            self.check()

    def test_learned_contract_cannot_suppress_required_model_identity(self):
        for operation in ("ai.generation.detect", "analysis.clones", "m2.trufor-v3",
                          "jpeg.comprint", "various.ocr", "various.median"):
            self.assertTrue(needs_model({"operation":operation, "modelRequired":False}))
        self.assertTrue(needs_model({"params":{"algorithm":"EfficientLoFTR"}}))
        self.assertTrue(needs_model({"operation":"example", "modelRequired":True}))
        self.assertFalse(needs_model(self.out))
        for record in (self.contract, self.out, self.job.row):
            record.update(operation="ai.generation.detect", params={"method":"dda"})
        self.out["receipt"]["operation"] = self.out["operation"]
        self.contract["variant"] = self.job.row["config"] = "ai.generation.dda"
        self.assertEqual(reference_status(self.mode), "INCONCLUSIVE")
        with self.assertRaises(Invalid):
            self.check()
        self.contract["model"] = self.out["modelSha256"] = sha("pins")
        with self.assertRaises(Invalid):
            self.check()
        self.out["modelRequired"] = True
        self.assertEqual(self.check(), "PASSED")
        self.out["modelSha256"] = None
        self.assertEqual(reference_status(self.mode), "INCONCLUSIVE")
        self.file.pop("reference")
        self.assertEqual(self.check(), "INCONCLUSIVE")

    def test_wrong_model_is_rejected_at_admission_before_execution(self):
        c = self.link["contract"]
        for changes in ({"operation":"ai.generation.detect"}, {"params":{"algorithm":"EfficientLoFTR"}}):
            with self.subTest(changes=changes), patch.dict(c, changes):
                with self.assertRaises(Invalid):
                    parse_refs([self.link], {"neutral":self.sample})
                c["model"] = sha("known")
                self.assertTrue(parse_refs([self.link], {"neutral":self.sample}))

    def test_one_export_per_image_and_all_bound_exports_are_required(self):
        self.sample["files"].append(dict(path="second.png", sha256=sha("second")))
        self.assertEqual(self.plan().jobs[0].blocked()[1], "independent-reference-required")
        self.job = self.plan(required=False).jobs[0]
        self.source["inputs"].append(sha("second"))
        self.mode["order"].append(1)
        second = deepcopy(self.out)
        second["inputSha256"] = sha("second")
        second["files"][1].pop("reference")
        self.mode["outputs"].append(second)
        self.assertEqual(self.check(), "INCONCLUSIVE")
        extra = binding(self.base, sha("second"), index=1)
        self.manifest["references"].append(extra)
        self.job = self.plan().jobs[0]
        self.mode["expectedReferenceCount"] = 2
        second["files"][1]["reference"] = receipt(extra["contract"], second["files"][1])
        second["files"][1]["reference"]["candidateId"] = "candidate-2"
        self.assertEqual(self.check(), "PASSED")
        self.manifest["references"].append(binding(self.base, sha("source"), export=2))
        self.job = self.plan().jobs[0]
        self.mode["expectedReferenceCount"] = 3
        self.assertEqual(self.check(), "INCONCLUSIVE")

    def test_synthetic_series_is_bound_by_case_and_order(self):
        entries = [binding(self.base, sha(str(i)), index=i, sample=None) for i in range(2)]
        refs = parse_refs(entries, {})
        row = dict(self.base.row, series=[112,113])
        self.assertFalse(bind_refs(row, refs, True)["missingReferences"])
        with self.assertRaises(Invalid):
            bind_refs(self.base.row, refs, True)
        row = dict(self.base.row, fixture="median-series")
        self.assertTrue(bind_refs(row, refs, True)["missingReferences"])

    def test_missing_or_unreadable_reference_is_inconclusive(self):
        self.file.pop("reference")
        self.assertEqual(self.check(), "INCONCLUSIVE")
        self.file["reference"] = dict(status="inconclusive", scientific="INCONCLUSIVE",
                                     reason="unreadable-reference-png")
        self.assertEqual(self.check(), "INCONCLUSIVE")
        self.assertEqual(reference_status(self.mode), "INCONCLUSIVE")

    def test_grayscale_count_and_unknown_backend_are_separate_from_pixel_agreement(self):
        self.contract["colorType"] = self.file["colorType"] = 0
        self.report.update(colorType=0, channels=1, count=1000000)
        self.assertEqual(self.check(), "PASSED")
        self.out["actual"] = self.mode["actual"] = "unknown"
        self.report.update(candidateBackend="unknown", sameBackend=None)
        self.assertEqual(self.check(), "INCONCLUSIVE")
        self.assertEqual(reference_status(self.mode), "PASSED")

    def test_diagnostic_replay_checks_receipts_even_after_recomputing_digest(self):
        plan = self.plan()
        jobs, scope = plan.shard(1,1)
        clock = FakeClock()
        state = State(".", plan, scope, jobs, clock=clock.wall)
        state.stream = Mock(write=len)

        def replies(job, i):
            reply = answer(job, fingerprint=sha("source"))
            reply["result"]["results"] = [self.mode]
            return [(.05,reply)]

        factory = Factory(clock, steps=replies, initialization=lambda n:[(.01,ready(inputs=plan.header["inputs"]))])
        coordinator = Coordinator(state, inventory(), launch=factory, clock=clock,
                                  stop=Mock(signalled=False, return_value=False))
        with patch("lab.journal.os.fsync"), patch.object(coordinator, "_disk_ok", return_value=True):
            self.assertEqual(coordinator.run(), 0)
        diagnostic = snapshot(state)
        self.assertEqual(verify(diagnostic)["byAxis"]["reference"], {"PASSED":1})
        observation = diagnostic["records"][0]["result"]["observation"]
        observation["results"][0]["outputs"][0]["files"][1]["reference"]["maxAbs"] = 255
        with self.assertRaises(Invalid):
            verify(resigned(diagnostic))

    def test_wrong_identity_or_false_positive_is_rejected(self):
        for change in ({"candidateId":self.contract["referenceId"]}, {"candidateBackend":"mixed"},
                       {"sameBackend":True}, {"referenceBackend":"current"}, {"role":"current"},
                       {"referenceId":"foreign"}, {"candidateSha256":sha("other")}, {"domain":"other"},
                       {"scientific":"FAILED_NUMERICAL"}, {"status":"identical-file"}, {"count":1},
                       {"changedPixels":False}, {"alphaChanged":False}, {"changedFraction":.5},
                       {"maxAbs":255}, {"mae":.5}, {"rmse":1}, {"p95Abs":1}, {"ssim":0},
                       {"bounds":[0,0,1,1]}, {"width":1}, {"referenceSampleSha256":sha("other")}):
            with self.subTest(change=change), patch.dict(self.report, change), self.assertRaises(Invalid):
                self.check()
        for change in ({"modelRequired":True}, {"domainSha256":sha("other")}, {"params":{"x":1}}):
            with self.subTest(change=change), patch.dict(self.out, change), self.assertRaises(Invalid):
                self.check()
        self.mode["expectedReferenceCount"] = True
        self.assertEqual(reference_status(self.mode), "INCONCLUSIVE")
        with self.assertRaises(Invalid):
            self.check()

    def difference(self):
        self.report.update(status="different", scientific="FAILED_NUMERICAL", referenceSampleSha256=sha("other"),
                           changedPixels=1, changedFraction=1/10**6, bounds=[2,32,3,33])

    def test_one_colour_sample_and_impossible_mismatch(self):
        self.difference()
        rmse = math.sqrt(1/3000000)
        self.report.update(maxAbs=1, mae=1/3000000, rmse=rmse, psnrDb=20*math.log10(255/rmse), maxXY=[2,32])
        self.assertEqual(self.check(), "FAILED_NUMERICAL")
        for change in ({"status":"exact-pixels"}, {"bounds":[0,0,0,0]}, {"changedPixels":0},
                       {"alphaChanged":1}, {"psnrDb":2}, {"referenceSampleSha256":self.file["sampleSha256"]},
                       {"maxXY":[1,32]}, {"p99Abs":1}, {"maxChannel":3}, {"ssimMethod":"invented"}):
            with self.subTest(change=change), patch.dict(self.report, change), self.assertRaises(Invalid):
                self.check()

    def test_only_alpha_changes_and_colour_metrics_remain_exact(self):
        self.difference()
        self.contract["colorType"] = self.file["colorType"] = 6
        self.report.update(colorType=6, channels=4, alphaChanged=1)
        self.assertEqual(self.check(), "FAILED_NUMERICAL")
        self.report["alphaChanged"] = 0
        with self.assertRaises(Invalid):
            self.check()

    def test_shape_and_type_failures_have_no_aligned_sample_count(self):
        for k in ("count", "alphaChanged", "changedPixels", "mae", "rmse", "ssim", "psnrDb",
                  "p95Abs", "p99Abs", "bounds", "changedFraction", "maxAbs", "ssimMethod", "maxXY", "maxChannel"):
            self.report.pop(k)
        # Reordering the same samples into a different shape can preserve the sample SHA.
        self.file.update(width=500, height=2000)
        self.report.update(status="wrong-shape", scientific="FAILED_NUMERICAL", candidateSize=[500,2000],
                           candidateBitDepth=8, candidateColorType=2)
        self.assertEqual(self.check(), "FAILED_NUMERICAL")
        with patch.dict(self.report, count=3000000), self.assertRaises(Invalid):
            self.check()
        self.file.update(width=1000, height=1000, colorType=6)
        self.report.update(status="different-png-type", candidateSize=[1000,1000], candidateColorType=6,
                           referenceSampleSha256=sha("other"))
        self.assertEqual(self.check(), "FAILED_NUMERICAL")
        self.report["candidateColorType"] = 2
        with self.assertRaises(Invalid):
            self.check()
