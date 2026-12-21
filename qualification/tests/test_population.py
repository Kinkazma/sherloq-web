"""Synthetic diagnostics and opaque byte strings only. No detector, image or browser."""
from copy import deepcopy
import unittest
from unittest.mock import Mock, patch

from lab.codec import Invalid, encode, sha
from lab.corpus import PROVENANCE
from lab.journal import State
from lab.plan import compile_plan
from lab.population import CONTRACT, evaluate
from lab.report import merge, snapshot, verify
from lab.runtime import Fault
from lab.supervisor import Coordinator
from tests.support import Factory, FakeClock, answer, cases, inventory, mode, raw, ready
from tests.test_corpus import Memory, h, memory_path
from tests.test_reports import resigned


MODEL = sha("simulated-weights")
PAIR = {"positive": "ai.generation.dda-generated-1mp", "negative": "ai.generation.dda-default-1mp"}


def output(doc, i=0, j=0):
    return doc["records"][i]["result"]["observation"]["results"][0]["outputs"][j]


class Population(unittest.TestCase):
    def setUp(self):
        for module in ("lab.plan.Path", "lab.corpus.Path"):
            p = patch(module, memory_path)
            p.start()
            self.addCleanup(p.stop)
        self.fs = Memory()
        self.inputs = self.fs/"manifest.json"
        self.provenance = self.fs/"provenance.json"
        self.contract = self.fs/"contract.json"
        self.rule = dict(schema=CONTRACT, case=PAIR, role="validation", unit="photo", score="outputs[].score",
                         orientation="higher-positive", modelSha256=MODEL, evidenceSha256=sha("definition"),
                         thresholds=[.5, .8, .2])
        self.samples, self.items, self.scores = [], [], {}

    def add(self, label, *scores, role="validation", origins=None, duplicate=None, fixture=None):
        i = len(self.samples)
        key = f"private-{i}"
        files = []
        for j, score in enumerate(scores):
            path = f"{key}-{j}.JPG"
            payload = (self.fs.data[self.samples[duplicate]["files"][j]["path"]]
                       if duplicate is not None else f"opaque-{i}-{j}".encode())
            self.fs.data[path] = payload
            digest = h(payload)
            files.append(dict(path=path, sha256=digest))
            self.items.append(dict(sampleIndex=i, fileIndex=j, sha256=digest,
                                   origins=origins or [digest], width=1000, height=1000, bitDepth=8,
                                   role=role, label=label, evidenceSha256=sha(["private-record", i, j])))
        fixture = fixture or ("generated" if label == "positive" else "photo")
        self.samples.append(dict(id=key, fixture=fixture, sizeMP=1, files=files))
        self.scores[key] = scores

    def registry(self):
        self.fs.data[self.provenance.path] = encode(dict(schema=PROVENANCE, items=self.items,
                                                   manifestSha256=h(self.inputs.read_bytes())))

    def simulate(self, *, split=(1, 1), max_jobs=0, fault=None, select=None, arch="test", alter=None, **changes):
        self.fs.data[self.inputs.path] = encode(dict(schema="sherloq.inputs/1", samples=self.samples))
        self.registry()
        ids = self.rule["case"]
        options = dict(cases=[ids] if isinstance(ids, str) else list(ids.values()),
                       samples=[self.samples[i]["id"] for i in
                                (select if select is not None else range(len(self.samples)))])
        changes.setdefault("requirements",dict(axes=["functional","cleanup","acceleration"]))
        plan = compile_plan(raw(select=options, **changes), input_path=self.inputs, source=sha("simulated"),
                            catalog=cases(), inventory=inventory())
        jobs, scope = plan.shard(*split)
        clock = FakeClock()
        state = State(".", plan, scope, jobs, clock=clock.wall)
        state.stream = Mock(write=len)

        def replies(job, i):
            if fault and i == 1:
                return [(.05, fault)]
            row = job["row"]
            sources = row["inputHashes"]
            reply = answer(job, fingerprint=sources[0])
            reply["result"]["inputs"] = sources
            for result in reply["result"]["results"]:
                result["outputs"] = [
                    dict(mode(row, result["requested"], fingerprint=digest)["outputs"][0],
                         score=score, modelRequired=True, modelSha256=MODEL, pixelSha256=sha(["pixels", digest]))
                    for digest, score in zip(sources, self.scores[row["sample"]])]
                result["order"] = list(range(len(sources)))
                if alter:
                    alter(result, i)
            return [(.05, reply)]

        factory = Factory(clock, steps=replies, initialization=lambda n: [
            (.01, ready(arch=arch, inputs=plan.header["inputs"]))])
        run = Coordinator(state, inventory(), launch=factory, clock=clock, max_jobs=max_jobs,
                          stop=Mock(signalled=False, return_value=False))
        with patch("lab.journal.os.fsync"), patch.object(run, "_disk_ok", return_value=True):
            code = run.run()
        diagnostic = snapshot(state)
        self.assertEqual(verify(diagnostic)["exitCode"], code)
        return diagnostic

    def report(self, doc):
        self.fs.data[self.contract.path] = encode(self.rule)
        return evaluate(doc, self.inputs, self.provenance, self.contract)

    def test_denominators_baseline_losses_and_privacy(self):
        self.add("negative", .75, .1, .2)
        self.add("positive", .5, .91, .21, origins=[sha("family")])
        self.add("positive", .83, role="calibration")
        self.add("negative", .71, role="exploration")
        self.add("negative", .31)
        doc = self.simulate(select=[0, 1, 2, 3])
        data = self.report(doc)
        self.assertEqual(data, self.report(doc))
        self.assertEqual(data["sha256"], sha({k:v for k,v in data.items() if k != "sha256"}))
        s = data["summary"]
        self.assertEqual((s["sourceExitCode"], s["exitCode"], s["coverage"]), (0, 0, "COMPLETE"))
        self.assertEqual((s["photos"], s["origins"], s["sharedOrigins"]), (6, 4, 1))
        self.assertEqual(data["positionsByRole"]["validation"], dict(registry=7, selected=6))
        self.assertEqual(data["positionsByRole"]["calibration"], dict(registry=1, selected=1))
        a, b, c = data["thresholds"]
        self.assertEqual(a["matrix"], dict(TP=2, FP=1, TN=2, FN=1))
        self.assertEqual({k:v["value"] for k,v in a["rates"].items()},
                         dict(recall=2/3, FPR=1/3, precision=2/3, accuracy=4/6, F1=4/6, IoU=2/4))
        self.assertEqual(a["events"]["falseNegatives"]["examples"], [dict(sampleIndex=1, fileIndex=2)])
        self.assertEqual(b["events"]["lostSinceFirst"], dict(count=1, examples=[dict(sampleIndex=1, fileIndex=0)]))
        self.assertEqual(c["events"]["newFalsePositivesSinceFirst"]["count"], 1)
        self.assertFalse(any(data["limits"].values()))
        text = encode(data).decode()
        for value in ["private-", ".JPG", "protocol-tests", "test-platform", sha("family"),
                      *[r[k] for r in self.items for k in ("sha256", "evidenceSha256")]]:
            self.assertNotIn(value, text)

    def test_lower_is_positive_and_endpoints_are_inclusive(self):
        self.add("positive", 0, .5)
        self.add("negative", 1)
        self.rule.update(orientation="lower-positive", thresholds=[.5, 0, 1])
        a, b, c = self.report(self.simulate())["thresholds"]
        self.assertEqual(a["matrix"], dict(TP=2, FP=0, TN=1, FN=0))
        self.assertEqual(b["events"]["lostSinceFirst"]["count"], 1)
        self.assertEqual(c["matrix"]["FP"], 1)

    def test_absence_is_not_a_negative_or_a_miss(self):
        self.add("negative", .81, None)
        self.add("positive", None, .75, origins=[sha("same-origin")])
        self.add("unknown", .95)
        self.add("technical", .66)
        data = self.report(self.simulate())
        s = data["summary"]
        self.assertEqual((s["exitCode"], s["sourceExitCode"], s["scoredPhotos"]), (2, 0, 2))
        self.assertEqual((s["originsWithAnyScore"], s["originsFullyCovered"]), (2, 1))
        self.assertEqual(data["exclusions"]["reasons"],
                         {"missing-score":2, "unknown-label":1, "technical-label":1})
        t = data["thresholds"][0]
        self.assertEqual(t["matrix"], dict(TP=1, FP=1, TN=0, FN=0))
        for k in ("FPR", "recall"):
            self.assertEqual(t["boundsIncludingUnscored"][k], dict(missing=1, denominator=2, minimum=.5, maximum=1))

    def test_single_class_and_empty_denominators(self):
        self.rule["case"] = PAIR["negative"]
        self.add("negative", .1, .2)
        data = self.report(self.simulate())
        self.assertFalse(data["summary"]["bothClassesObserved"])
        rates = data["thresholds"][0]["rates"]
        for k in ("recall", "precision", "F1", "IoU"):
            self.assertEqual(rates[k], dict(value=None, numerator=0, denominator=0))
        self.assertEqual(rates["FPR"]["value"], 0)
        self.assertEqual(rates["accuracy"]["value"], 1)

    def test_shard_uses_whole_plan_reunited_shards_and_device_collision(self):
        self.add("positive", .6)
        self.add("negative", .4)
        one = self.simulate(split=(1,2))
        two = self.simulate(split=(2,2))
        part = self.report(one)
        self.assertEqual(part["exclusions"]["reasons"], {"outside-diagnostic":1})
        self.assertEqual(part["summary"]["exitCode"], 2)
        full = self.report(merge([two, one]))
        self.assertEqual(full["summary"]["exitCode"], 0)
        self.assertEqual(full["thresholds"][0]["matrix"], dict(TP=1, FP=0, TN=1, FN=0))
        with self.assertRaises(Invalid):
            self.report(merge([one, self.simulate(split=(2,2), arch="other")]))
        two["device"]["assets"]["batch-runner.js"] = sha("other-runner")
        with self.assertRaises(Invalid):
            self.report(merge([one, resigned(two)]))

    def test_retries_are_not_photos_and_multiple_successes_are_ambiguous(self):
        self.add("negative", .2)
        self.add("positive", .88)
        doc = self.simulate(fault=Fault("CRASHED", "simulated", retry=True))
        data = self.report(doc)
        self.assertEqual((data["run"]["attempts"], data["run"]["retries"], data["run"]["recoveredJobs"]), (3,1,1))
        self.assertEqual(data["summary"]["photos"], 2)
        doc["records"][0]["attempts"][0]["status"] = "PASSED"
        with self.assertRaises(Invalid):
            self.report(resigned(doc))

    def test_failed_or_pending_result_keeps_source_exit_code(self):
        self.add("negative", .95)
        self.add("positive", .66)
        for kwargs, status, reason in (({"max_jobs":1}, 3, "pending"),
                                       ({"fault":Fault("TIMEOUT", "simulated")}, 2, "unsuccessful-job")):
            data = self.report(self.simulate(**kwargs))
            self.assertEqual((data["summary"]["exitCode"], data["summary"]["sourceExitCode"]), (status,status))
            self.assertEqual(data["exclusions"]["reasons"], {reason:1})
            self.assertEqual(sum(data["thresholds"][0]["matrix"].values()), 1)

    def test_duplicate_encoded_photos_require_identical_outcomes(self):
        self.add("negative", .2)
        self.add("negative", .2, duplicate=0)
        self.add("positive", .89)
        doc = self.simulate()
        s = self.report(doc)["summary"]
        self.assertEqual((s["photos"], s["validationPositions"], s["duplicatePositions"]), (2,3,1))
        output(doc,1)["score"] = .1
        with self.assertRaises(Invalid):
            self.report(resigned(doc))

    def test_registry_leaks_even_outside_plan_and_cross_role_pixels(self):
        self.add("positive", .94)
        self.add("negative", .1)
        self.add("negative", .2, role="selection")
        doc = self.simulate(select=[0,1])
        self.items[2]["origins"] = [self.items[0]["sha256"]]
        self.registry()
        with self.assertRaises(Invalid):
            self.report(doc)
        self.items[2]["origins"] = [sha("family")]
        doc = self.simulate()
        output(doc,1)["pixelSha256"] = output(doc,0)["pixelSha256"]
        with self.assertRaises(Invalid):
            self.report(resigned(doc))

    def test_conflicting_annotation_beyond_selected_sample(self):
        self.add("negative", .15)
        self.add("positive", .66)
        self.add("negative", .15, duplicate=0)
        self.items[2]["annotationSha256"] = sha("contradiction")
        with self.assertRaises(Invalid):
            self.report(self.simulate(select=[0,1]))

    def test_decoded_leak_is_visible_even_when_timing_excludes_the_output(self):
        self.add("negative", .15, role="selection")
        self.add("positive", .66)

        def delayed(result, index):
            if index == 1:
                result["batchMs"] = 25

        doc = self.simulate(alter=delayed, requirements=dict(axes=["functional","performance"], maxBatchMs=20))
        self.assertEqual(doc["records"][0]["result"]["status"], "FAILED_PERFORMANCE")
        output(doc,1)["pixelSha256"] = output(doc,0)["pixelSha256"]
        with self.assertRaises(Invalid):
            self.report(resigned(doc))

    def test_files_labels_and_shapes_must_correspond(self):
        self.add("negative", .25)
        self.add("positive", .6)
        doc = self.simulate()
        for changes in (dict(label="positive"), dict(width=500,height=2000)):
            with self.subTest(changes=changes), patch.dict(self.items[0], changes), self.assertRaises(Invalid):
                self.registry()
                self.report(doc)
        self.registry()
        self.fs.data[self.samples[0]["files"][0]["path"]] = b"changed"
        with self.assertRaises(Invalid):
            self.report(doc)

    def test_mixed_and_repeated_execution_rejected(self):
        self.add("negative", .1)
        self.add("positive", .6)
        for changes in (dict(repeat=2), dict(modes=["cpu", "auto"])):
            with self.subTest(changes=changes), self.assertRaises(Invalid):
                self.report(self.simulate(**changes))

        def gpu_on_second(result, index):
            if index == 2:
                result["actual"] = "webgpu"
                result["outputs"][0].update(actual="webgpu", hardwareGPU=True,
                                           evidence=["usefulWork.webgpu","hardware-arithmetic"])
                result["outputs"][0]["receipt"].update(actualBackend="webgpu",actualGpuWork=True,actualCpuWork=False)
        with self.assertRaises(Invalid):
            self.report(self.simulate(modes=["auto"], alter=gpu_on_second))

    def test_unverified_model_and_missing_domains_are_excluded(self):
        self.add("positive", .8)
        self.add("negative", .2)
        doc = self.simulate()
        output(doc)["modelSha256"] = None
        output(doc,1).pop("domainSha256")
        data = self.report(resigned(doc))
        self.assertEqual(data["summary"]["coverage"], "NONE")
        self.assertEqual(data["exclusions"]["reasons"], {"unverified-model":1, "unverified-input-domain":1})
        self.assertIsNone(data["thresholds"][0]["rates"]["accuracy"]["value"])

    def test_contract_is_mandatory_and_closed(self):
        self.add("positive", .8)
        self.add("negative", .1)
        doc = self.simulate()
        with self.assertRaises(Invalid):
            evaluate(doc, self.inputs, self.provenance, self.contract)
        for change in (dict(unit="pixel"), dict(role="calibration"), dict(score="other"), dict(schema="v2"),
                       dict(evidenceSha256=MODEL), dict(orientation="guess"), dict(note="free text"),
                       dict(thresholds=[]), dict(thresholds=[True]), dict(thresholds=[0, 0.0]),
                       dict(thresholds=[1.0001]), dict(case=PAIR["negative"]),
                       dict(case={k:PAIR["negative"] for k in PAIR}), dict(case={"unknown":"private"})):
            with self.subTest(change=change), patch.dict(self.rule, change), self.assertRaises(Invalid):
                self.report(doc)

    def test_incompatible_scores_model_views_and_diagnostic_drift(self):
        self.add("positive", .8)
        self.add("negative", .1)
        original = self.simulate()
        for change in (dict(score=-.1), dict(score=1.1), dict(score=True),
                       dict(modelSha256=sha("other")), dict(effectiveView="custom"),
                       dict(pixelSha256=output(original,1)["pixelSha256"])):
            with self.subTest(change=change), self.assertRaises(Invalid):
                doc = deepcopy(original)
                output(doc).update(change)
                self.report(resigned(doc))
        output(original)["score"] = .41
        with self.assertRaises(Invalid):
            self.report(original)
        resigned(original)
        original["records"][0]["request"]["budget"] += 1
        original["partition"]["requests"][0] = sha([r["request"] for r in original["records"]])
        verify(resigned(original))
        with self.assertRaises(Invalid):
            self.report(original)

    def test_constant_scores_and_capped_examples_preserve_totals(self):
        self.add("negative", .3)
        self.add("positive", *([.3]*16))
        self.add("positive", .3)
        data = self.report(self.simulate())
        self.assertEqual(data["summary"]["distinctScores"], 1)
        group = data["thresholds"][0]["events"]["falseNegatives"]
        self.assertEqual((group["count"], len(group["examples"])), (17,16))

    def test_roles_cannot_mix_in_one_batch_or_replace_the_validation_population(self):
        self.rule["case"] = PAIR["negative"]
        self.add("negative", .28, .84, role="calibration")
        self.add("negative", .34)
        with self.assertRaises(Invalid):
            self.report(self.simulate(select=[0]))
        self.items[0]["role"] = "validation"
        with self.assertRaises(Invalid):
            self.report(self.simulate())

    def test_no_model_pin_can_be_a_source_digest(self):
        self.add("negative", .21)
        self.add("positive", .63)
        doc = self.simulate()
        for digest in (self.items[0]["sha256"], output(doc)["pixelSha256"]):
            self.rule["modelSha256"] = digest
            for i in range(2):
                output(doc,i)["modelSha256"] = digest
            with self.assertRaises(Invalid):
                self.report(resigned(doc))

    def test_cli_uses_coverage_exit_code_and_no_product_worker(self):
        import bench
        self.add("positive", None)
        self.add("negative", .35)
        doc = self.simulate()
        expected = self.report(doc)
        flags = ["population", "diagnostic.json", "--inputs", self.inputs.path,
                 "--contract", self.contract.path, "--provenance", self.provenance.path, "--out", "summary.json"]
        with patch("bench.Path", lambda name:self.fs/name), patch("bench.load", return_value=doc), \
                patch("bench._write_new") as save, patch("bench.emit") as emit, \
                patch("subprocess.Popen", side_effect=AssertionError):
            self.assertEqual(bench.main(flags), 2)
            self.assertEqual(save.call_args.args[1], expected)
            emit.assert_called_once_with(expected["summary"])
