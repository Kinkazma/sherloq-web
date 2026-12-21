"""Simulated observations only. Triage must leave the verified diagnostic untouched."""
from pathlib import Path
import tempfile
import unittest

from lab.codec import Invalid, ROOT, encode, load, sha
from lab.report import merge
from lab.runtime import Fault
from lab.suite import execute, prepare
from lab.triage import triage
from tests.support import raw, answer, checkpoint, ready, simulate, FakeClock, Factory
from tests.test_reports import resigned
from tests.test_presentation import receipt


def causes(report):
    return {entry["reason"] for entry in report["groups"]}


class Triage(unittest.TestCase):
    def generate(self, **options):
        with tempfile.TemporaryDirectory(dir=ROOT/"tests") as root:
            simulate(Path(root), **options)
            return load(Path(root)/"diagnostic.json")

    def suite(self, **options):
        spec = {"name": "private-suite", "schema": "sherloq.suite/1", "steps": [
            {"id": "private-a", "profile": raw()},
            {"id": "private-b", "profile": raw(), "compareWith": "private-a"},
            {"id": "private-c", "profile": raw(), "after": ["private-b"]}]}
        clock = FakeClock()
        def step(job, n):
            value = sha("private-photo") if n == 4 else None
            return [(.1, answer(job, fingerprint=value))]
        with tempfile.TemporaryDirectory(dir=ROOT/"tests") as root:
            execute(Path(root), *prepare(spec), clock=clock, launch=Factory(clock, steps=step), **options)
            return load(Path(root)/"suite.json")

    def test_truncated_requests_keep_a_count_without_foreign_text(self):
        def replies(job,n):
            data=answer(job)
            data["warnings"]=[{"kind":"request","cause":"net::ERR_ABORTED","file":"private-file"},
                              {"kind":"omitted-requests","count":20}]
            return [(0.1,data)]
        doc=self.generate(steps=replies)
        self.assertEqual(doc["summary"]["warningEvents"],{"request":2,"omitted-requests":40})
        report=triage(doc)
        self.assertIn("omitted-requests",causes(report))
        self.assertEqual(sum(r["facts"]["observations"] for r in report["groups"] if r["kind"]=="warning"),42)
        self.assertNotIn(b"private-file",encode(report))

    def test_digest_repeatability_and_verification(self):
        doc = self.generate()
        old = encode(doc)
        result = triage(doc)
        self.assertEqual(result, triage(doc))
        self.assertEqual(encode(doc), old)
        self.assertEqual((result["groups"], result["replay"], result["summary"]["sourceExitCode"]), ([], [], 0))
        digest = result.pop("sha256")
        self.assertEqual(sha(result), digest)
        doc["summary"]["accepted"] = 0
        with self.assertRaises(Invalid):
            triage(resigned(doc))

    def test_recovered_first_attempt_is_visible(self):
        def step(job, n):
            return [(.1, Fault("CRASHED", "worker-eof", retry=True) if n == 1 else answer(job))]
        report = triage(self.generate(steps=step))
        self.assertEqual(report["summary"]["sourceExitCode"], 0)
        self.assertEqual(report["summary"]["priorAttempts"], 1)
        self.assertEqual(report["summary"]["recoveredJobs"], 1)
        first, = report["groups"]
        self.assertEqual((first["priority"], first["reason"]), (3, "worker-eof"))
        info, = first["facts"]["examples"]
        self.assertEqual((info["attempt"], info["attemptStatus"], info["status"]), (1, "CRASHED", "PASSED_WITH_RECOVERY"))

    def test_pending_receipt_and_missing_ack_are_distinct(self):
        def step(job, n):
            return [(.1, checkpoint(job)), (.1, Fault("CRASHED", "worker-eof", retry=True))]
        profile = raw(select={"cases": ["file.hex-default-1mp"]})
        partial = triage(self.generate(steps=step, profile=profile, max_jobs=1))
        self.assertIn("pending-receipts", causes(partial))
        self.assertNotIn("missing-final-ack", causes(partial))
        self.assertEqual(partial["replay"], [])
        terminal = triage(self.generate(steps=step, profile=profile))
        self.assertEqual(terminal["summary"]["sourceExitCode"], 2)
        self.assertIn("missing-final-ack", causes(terminal))
        self.assertEqual(len(terminal["replay"]), 1)

    def test_successful_function_is_distinct_from_failed_science(self):
        def step(job, n):
            data = answer(job)
            data["result"]["results"][0]["outputs"][0]["science"]["checks"][0]["ok"] = False
            return [(.1, data)]
        report = triage(self.generate(steps=step, profile=raw(repeat=3)))
        axis, = [g for g in report["groups"] if g["kind"] == "axis"]
        self.assertEqual((axis["axis"], axis["facts"]["tasks"]), ("scientific", 6))
        self.assertEqual(len(axis["facts"]["examples"]), 3)
        self.assertEqual(report["summary"]["tasksWithFindings"], 6)
        self.assertEqual(len(report["replay"]), 1)
        missing = triage(self.generate(profile=raw(requirements={"axes": ["functional", "recovery"]})))
        self.assertIn("required-axis-unproven", causes(missing))
        self.assertIn("recovery", {g["axis"] for g in missing["groups"]})

    def test_warning_groups_and_closed_vocabulary(self):
        def step(job, n):
            value = answer(job)
            value["warnings"] = [{"kind": "request", "cause": "net::ERR_ABORTED", "file": "/private/source.jpg"}]*2
            value["warnings"].append({"kind": "private-event", "message": "private command"})
            return [(.1, value)]
        doc = self.generate(steps=step)
        row = doc["records"][0]
        request = row["request"]
        request["sample"] = "private-photo"
        request["id"] = sha([doc["plan"]["id"], request["case"], request["sample"], request["repetition"]])
        row["attempts"][0]["job"] = request["id"]
        requests = [r["request"] for r in doc["records"]]
        ids = [r["id"] for r in requests]
        doc["partition"].update(jobs=ids, slices=[sha(ids)], requests=[sha(requests)])
        result = triage(resigned(doc))
        self.assertEqual(result["summary"]["warningReports"], 6)
        self.assertEqual(result["summary"]["tasksWithFindings"], 2)
        self.assertEqual(result["replay"], [])
        self.assertEqual(causes(result), {"cancelled-request", "other-event"})
        for value in ("private", "source.jpg", row["result"]["observation"]["inputs"][0], row["device"]):
            self.assertNotIn(value.encode(), encode(result))

    def test_collection_and_startup_failure(self):
        a = self.generate(split=(1, 2), initialization=lambda _: [(20, ready())])
        b = self.generate(split=(2, 2))
        self.assertEqual(triage(a)["summary"]["missingFromSelection"], 1)
        joined = merge([a, b])
        report = triage(joined)
        self.assertEqual(report["summary"]["sourceExitCode"], 1)
        self.assertIn("startup-timeout", causes(report))
        self.assertEqual(report["replay"], [])
        joined["shards"][0]["sha256"] = sha("edited")
        with self.assertRaises(Invalid):
            triage(resigned(joined))

    def test_disputed_pair_and_blocked_step(self):
        doc = self.suite()
        report = triage(doc)
        self.assertEqual(report["summary"]["sourceExitCode"], 2)
        self.assertEqual(report["steps"][2]["blockedBy"], [2])
        self.assertEqual(report["summary"]["blockedByStep"], 2)
        self.assertIn("encoded-inputs-changed", causes(report))
        candidate, = report["replay"]
        self.assertEqual((candidate["step"], candidate["case"]), (2, "file.hex-default-1mp"))
        self.assertEqual(candidate["baselineTask"], doc["reports"]["private-a"]["records"][1]["request"]["id"])
        self.assertNotIn(b"private", encode(report))
        self.assertNotIn(sha("private-photo").encode(), encode(report))
        doc["summary"]["comparisons"]["private-b"]["paired"] = 0
        with self.assertRaises(Invalid):
            triage(resigned(doc))

    def test_incomplete_pair_has_no_suggested_replay(self):
        result = triage(self.suite(max_jobs=3))
        self.assertEqual(result["summary"]["sourceExitCode"], 3)
        self.assertEqual(result["comparisons"][0]["state"], "pending")
        self.assertIn("comparison-pending", causes(result))
        self.assertEqual(result["replay"], [])

    def test_external_only_has_an_explanation_and_no_replay(self):
        report = triage(self.generate(profile=raw(select={"cases": ["file.similarity-default-1mp"]})))
        self.assertEqual(report["summary"]["skipped"], 1)
        self.assertIn("external-only", causes(report))
        self.assertEqual(report["replay"], [])

    def test_ela_projection_disagrees_despite_eight_accepted_results(self):
        def edit(n, pair, output, proof):
            if n == 1:
                proof["rgbSha256"] = sha("private-change")
        doc = self.generate(profile=load(ROOT/"profiles"/"ela.json"),
                            steps=lambda job, n: receipt(job, n, edit))
        result = triage(doc)
        self.assertEqual((result["summary"]["accepted"], result["summary"]["sourceExitCode"]), (8, 2))
        self.assertEqual(result["steps"][0]["elaPairs"]["failed"], 1)
        self.assertEqual(result["summary"]["tasksWithFindings"], 2)
        example, = result["replay"]
        self.assertEqual(example["reason"], "ela-rgb-changed")
        self.assertEqual(example["baselineStep"], example["step"])
        self.assertNotEqual(example["baselineTask"], example["task"])
        self.assertNotIn(sha("private-change").encode(), encode(result))

    def test_gap_between_modes_is_not_a_confirmed_comparison(self):
        def step(job, n):
            if n == 1:
                return [(.1, checkpoint(job)), (.1, Fault("CRASHED", "worker-eof", retry=True))]
            return [(.1, answer(job))]
        profile = raw(select={"cases": ["file.digest-default-1mp"]}, modes=["cpu", "auto"])
        report = triage(self.generate(profile=profile, steps=step))
        self.assertIn("interrupted-comparison", causes(report))
        self.assertNotIn("missing-final-ack", causes(report))
        self.assertEqual(report["summary"]["sourceExitCode"], 0)
