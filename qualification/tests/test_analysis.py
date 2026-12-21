"""Synthetic protocol records only. No browser, model, or image is loaded."""
from copy import deepcopy
from pathlib import Path
import tempfile
import unittest

from lab.analysis import analyze
from lab.codec import Invalid, ROOT, load, sha
from lab.runtime import Fault
from tests.support import raw, answer, simulate
from tests.test_evidence import differential_case


def trial(edit=None, repeat=4, *, alternate=True, series=False, reply_edit=None, jobs_per_session=0, **options):
    case = "ela.classic-g20-l0-h0-1mp" if series else "detail.gradient-sobel-1mp"
    p=raw(select={"cases":[case]}, modes=["cpu","mixed"], repeat=repeat,alternate=alternate)
    if series:
        p["series"] = [42, 59]
    p["limits"]["jobsPerSession"] = jobs_per_session
    p["requirements"]["axes"].append("differential")
    def steps(job,i):
        reply=answer(job)
        if series:
            reply["result"]["inputs"].append(sha("second-source"))
        modes=reply["result"]["results"]
        files=[m["outputs"][0]["files"] for m in differential_case()["results"]]
        files[1][0]["comparison"].update(referenceBackend=modes[0]["actual"], candidateBackend=modes[1]["actual"])
        for j,m in enumerate(modes):
            m["backend"] = "cpu" if m["requested"] == "cpu" else "webgpu"
            m["outputs"][0]["requestedByEngine"] = m["backend"]
            m["outputs"][0]["files"]=files[j]
            if series:
                extra=deepcopy(m["outputs"][0])
                extra.update(inputSha256=sha("second-source"),pixelSha256=sha("decoded-second"))
                m["outputs"].append(extra)
                m["order"].append(1)
            m["batchMs"]=20 if m["requested"]=="cpu" else 10
            m["lifecycle"]["phases"]["cleaned"]["host"]={"heapUsedBytes":1000+i,"originUsageBytes":0}
            if edit:
                edit(m,i)
            m.setdefault("elapsedMs", m["batchMs"]+m["importMs"]+5)
        ms = sum(m["elapsedMs"] for m in modes) + 2
        reply["result"]["elapsedMs"] = ms
        if reply_edit:
            reply = reply_edit(reply,i)
        return [((ms+10)/1000,reply)]
    with tempfile.TemporaryDirectory(dir=ROOT/"tests") as directory:
        simulate(Path(directory),profile=p,steps=steps,**options)
        return load(Path(directory)/"diagnostic.json")


class Analysis(unittest.TestCase):
    def test_stratified_pairs_qualify_for_a_retest_only(self):
        d=analyze(trial())
        self.assertEqual(d["summary"]["retest"],1)
        self.assertFalse(d["rules"]["automaticSelection"])
        s=d["screening"][0]
        self.assertEqual(s["decision"],"RETEST_CANDIDATE")
        self.assertEqual(s["medianRelativeSavings"],.5)
        self.assertEqual(s["order"],{"accelerator-first":2,"cpu-first":2})
        self.assertEqual(s["productBackend"],"webgpu")
        self.assertEqual(s["candidate"],"mixed")
        self.assertEqual(s["checkedPairs"],4)
        self.assertEqual(s["distinctEncodedInputs"],1)
        self.assertEqual(s["pairsWithIndependentReference"],0)
        self.assertEqual(s["oracleScopes"],["gradient/sobel-vertical-step-directions"])
        self.assertEqual(s["memorySignals"],["heapAfterBytes"])
        self.assertEqual(d["summary"]["memorySignals"],2)
        for series in d["memoryTrends"]:
            self.assertEqual(series["investigate"],["heapAfterBytes"])
        self.assertEqual({x["phase"] for x in d["observations"]},{"session-first","session-subsequent"})
        self.assertEqual({x["positionInJob"] for x in d["observations"]},{1,2})
        self.assertEqual({x["session"] for x in d["observations"]},{s["session"]})
        self.assertTrue(all(x["sessionStateByImage"]==["not-applicable"] for x in d["observations"]))

    def test_missing_pairs_cannot_pass(self):
        for d in (trial(repeat=3),trial(alternate=False),trial(repeat=5,max_jobs=4)):
            self.assertEqual(analyze(d)["summary"]["retest"],0)

    def test_memory_unknown_never_becomes_zero(self):
        def remove(m,i):
            m["lifecycle"]["phases"]["cleaned"].pop("host")
        report=analyze(trial(remove))
        self.assertTrue(all(set(s["series"])=={"artifactBytes"} for s in report["memoryTrends"]))
        self.assertTrue(all(s["accountedPeakBytes"]=={"n":0} for s in report["observations"]))

    def test_receipt_or_reuse_does_not_prove_quicker_execution(self):
        def cached(m,i):
            m["outputs"][0]["execution"]={"sessionReused":True}
        def unknown(m,i):
            if i==4:
                m["acceleration"]="unknown"
        for edit in (cached,unknown):
            self.assertEqual(analyze(trial(edit))["summary"]["retest"],0)

    def test_score_or_tail_latency_can_block(self):
        def shift(m,i):
            if i==1:
                m["outputs"][0]["score"]=.51
        def tail(m,i):
            if i==4 and m["requested"]=="mixed":
                m["batchMs"]=21
        for edit,issue in ((shift,"varying-source-score-or-output"),(tail,"p95-increase")):
            result=analyze(trial(edit))["screening"][0]
            self.assertEqual(result["decision"],"HOLD")
            self.assertIn(issue,result["reasons"])

    def test_gain_required_in_both_orders(self):
        def order(m,i):
            if i%2==0 and m["requested"]=="mixed":
                m["batchMs"]=19
        result=analyze(trial(order))["screening"][0]
        self.assertIn("gain-not-repeated-in-each-order",result["reasons"])
        with self.assertRaises(Invalid):
            analyze(trial(),min_pairs=1)

    def test_equal_or_slower_typical_timings_are_never_preselected(self):
        def irregular(m,i):
            times=[(10,1),(10,1),(600,1000),(1000,1000)]
            m["batchMs"]=times[i-1][int(m["requested"]=="mixed")]
        s=analyze(trial(irregular))["screening"][0]
        self.assertEqual(s["decision"],"HOLD")
        self.assertIn("no-total-improvement",s["reasons"])
        self.assertIn("no-median-improvement",s["reasons"])
        self.assertLess(s["worstRelativeSavings"],0)
        self.assertEqual(analyze(trial(lambda m,i:m.update(batchMs=12)),min_gain=0)["summary"]["retest"],0)

    def test_missing_receipt_and_pending_modes_stay_in_denominator(self):
        def timeout(reply, i):
            return Fault("TIMEOUT", "simulation") if i == 4 else reply
        for doc, status in ((trial(reply_edit=timeout), "TIMEOUT"), (trial(max_jobs=3), "PENDING")):
            data = analyze(doc)
            self.assertEqual(data["summary"]["requestedModes"], 8)
            self.assertEqual(data["summary"]["unobservedModes"], 2)
            self.assertEqual(sum(r["requestedCount"] for r in data["routes"]), 8)
            absent = [r for r in data["routes"] if r["proof"] == "unobserved"]
            self.assertEqual({r["requested"] for r in absent}, {"cpu", "mixed"})
            for r in absent:
                self.assertEqual(r["actual"], "unknown")
                self.assertEqual(r["jobStatus"], {status:1})
                self.assertEqual(r["modeStatus"], {"UNOBSERVED":1})
            self.assertEqual(data["summary"]["retest"], 0)

    def test_unsupported_mode_is_not_a_lost_receipt_or_a_cpu_failure(self):
        def unavailable(reply, i):
            modes = reply["result"]["results"]
            for j, mode in enumerate(modes):
                if mode["requested"] == "mixed":
                    modes[j] = dict(requested="mixed", functional="not-run", outputs=[],
                                    reason="no-verified-dispatch")
            return reply
        data = analyze(trial(reply_edit=unavailable))
        self.assertEqual(data["summary"]["unobservedModes"], 0)
        self.assertEqual(data["summary"]["notRunModes"], 4)
        rows = {r["requested"]:r for r in data["routes"]}
        self.assertEqual(rows["mixed"]["modeStatus"], {"UNSUPPORTED":4})
        self.assertEqual(rows["cpu"]["modeStatus"], {"PASSED":4})
        self.assertEqual(data["summary"]["retest"], 0)

    def test_model_loads_are_stratified_and_unknown_reuse_blocks(self):
        def model(m, i):
            out = m["outputs"][0]
            out.update(modelRequired=True, modelSha256=sha("model"),
                       execution={"sessionReused":False, "modelLoadMs":2, "inferenceMs":4})
            if m["requested"] == "mixed" and i == 4:
                out["execution"] = {"sessionRuns":3, "loadMs":0}
        data = analyze(trial(model))
        self.assertIn("model-session-reused-or-unknown", data["screening"][0]["reasons"])
        self.assertTrue(all(len(item["modelSession"]) == 1 for item in data["observations"]))
        unknown = [x for x in data["observations"] if "unknown" in x["modelSession"]]
        self.assertEqual(len(unknown), 1)
        self.assertEqual(unknown[0]["executionMs"]["loadMs"]["median"], 0)
        self.assertEqual(unknown[0]["executionMs"]["modelLoadMs"]["n"], 0)
        self.assertEqual(sum(x["n"] for x in data["observations"]), 8)

    def test_changed_export_contract_or_structured_decision_blocks(self):
        def export(m, i):
            if m["requested"] == "cpu":
                m["outputs"][0]["files"].append(dict(ext="json", role="result", bytes=40, hash=sha("meta")))
        def decision(m, i):
            m["outputs"][0]["science"]["checks"][0]["stats"] = {"decision":i == 3}
        for edit in (export, decision):
            s = analyze(trial(edit))["screening"][0]
            self.assertIn("varying-source-score-or-output", s["reasons"])
            self.assertEqual(s["decision"], "HOLD")

    def test_batch_times_must_fit_the_observed_job(self):
        def short_wall(reply, i):
            reply["result"]["elapsedMs"] = 1
            return reply
        for doc in (trial(reply_edit=short_wall), trial(lambda m,i:m.update(batchMs=0))):
            self.assertEqual(analyze(doc)["summary"]["retest"], 0)

    def test_p95_does_not_hide_a_paired_slowdown(self):
        def rare(m, i):
            m["batchMs"] = 100 if m["requested"] == "cpu" else 900 if i == 20 else 50
        s = analyze(trial(rare, repeat=20))["screening"][0]
        self.assertEqual(s["candidateBatchMs"]["p95"], 50)
        self.assertEqual(s["wins"], 19)
        self.assertIn("paired-slowdown", s["reasons"])
        self.assertEqual(s["worstRegression"]["repetition"], 20)
        self.assertEqual(s["worstRegression"]["extraMs"], 800)
        self.assertEqual(s["worstRegression"]["relativeSlowdown"], 8)

    def test_paired_allowance_is_explicit_and_inclusive(self):
        def one_loss(m, i):
            times = [(1000,790), (100,80), (100,80), (100,80), (100,110), (100,80)]
            m["batchMs"] = times[i-1][int(m["requested"] == "mixed")]
        doc = trial(one_loss, repeat=6)
        self.assertIn("paired-slowdown", analyze(doc)["screening"][0]["reasons"])
        self.assertEqual(analyze(doc, max_paired_slowdown=.099)["summary"]["retest"], 0)
        d = analyze(doc, max_paired_slowdown=.1)
        self.assertEqual(d["rules"]["maximumPairedSlowdown"], .1)
        self.assertEqual(d["screening"][0]["regressions"], 1)
        self.assertEqual(d["screening"][0]["regressionsBeyondLimit"], 0)
        self.assertEqual(d["summary"]["retest"], 1)
        for bad in (True, -.1, float("inf"), float("nan")):
            with self.assertRaises(Invalid):
                analyze(doc, max_paired_slowdown=bad)

    def test_actual_execution_order_and_session_boundaries_matter(self):
        doc = trial()
        for seq, row in zip((1,3,2,4), doc["records"]):
            row["attempts"][0]["sequence"] = seq
        doc.pop("sha256")
        doc["sha256"] = sha(doc)
        self.assertIn("non-alternating-order", analyze(doc)["screening"][0]["reasons"])
        d = analyze(trial(jobs_per_session=2))
        self.assertIn("mixed-route-or-session", d["screening"][0]["reasons"])
        self.assertEqual(len({x["session"] for x in d["observations"]}), 2)
        self.assertFalse(d["memoryTrends"])

    def test_two_sources_repeated_four_times_and_partial_memory_peak(self):
        def partial(m,i):
            m["lifecycle"]["runs"] = [{"policy":{"peakAccountedBytes":1000}}]
        data = analyze(trial(partial, series=True))
        self.assertEqual(data["screening"][0]["distinctEncodedInputs"], 2)
        self.assertEqual(data["screening"][0]["checkedPairs"], 4)
        self.assertEqual(data["screening"][0]["sourceSets"], 1)
        self.assertTrue(all(o["accountedPeakBytes"]["n"] == 0 for o in data["observations"]))

    def test_memory_plateau_is_a_signal_not_a_leak_verdict(self):
        def plateau(m,i):
            host = m["lifecycle"]["phases"]["cleaned"]["host"]
            host["heapUsedBytes"] = (i+1)//2 * 2**20
            if i == 2:
                host.pop("originUsageBytes")
        data = analyze(trial(plateau, repeat=6))
        self.assertEqual(data["summary"]["memorySignals"], 2)
        self.assertEqual(data["summary"]["retest"], 1)
        for item in data["memoryTrends"]:
            self.assertTrue(item["multiModeJobs"])
            self.assertEqual(item["investigate"], ["heapAfterBytes"])
            self.assertEqual(item["series"]["heapAfterBytes"]["increases"], 2)
            self.assertFalse(item["series"]["heapAfterBytes"]["strictlyIncreasing"])
            self.assertEqual(item["coverage"]["originAfterBytes"], 5)
            self.assertNotIn("originAfterBytes", item["series"])
