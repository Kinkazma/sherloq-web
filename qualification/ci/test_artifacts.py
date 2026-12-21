"""Synthetic protocols only. Neither product files nor browser execution are needed."""
from copy import deepcopy
from pathlib import Path
import stat
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch

from bench import read_profile
from ci import artifacts as ci
from ci.disk_verdict import attach, verdict
from ci.collect import Execution
from lab.codec import Invalid, encode, sha
from lab.journal import State
from lab.report import snapshot, verify
from lab.runtime import Fault
from lab.supervisor import Coordinator
from tests.support import Factory, FakeClock, answer, inventory, make, ready

PRIVATE = "example-unapproved-value"


def resign(payload):
    payload.pop("sha256", None)
    payload["sha256"] = sha(payload)
    return payload


class SmokeReceipts(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.plan = make(profile=read_profile("smoke"))
        cls.matrix, cls.shards = ci.assignments(cls.plan)
        cls.run_id = Execution("321", 1)

    def simulate(self, index, *, steps=None, initialization=None, limit=0):
        clock = FakeClock()
        factory = Factory(clock, steps=steps, initialization=initialization)
        jobs, scope = self.plan.shard(index, 2)
        state = State(Path("unused"), self.plan, scope, jobs, clock=clock.wall)
        state.stream = Mock()
        state.stream.write.side_effect = len
        runner = Coordinator(state, inventory(), launch=factory, clock=clock, max_jobs=limit)
        with patch("lab.journal.os.fsync"), patch.object(runner, "_disk_ok", return_value=True):
            code = runner.run()
        doc = snapshot(state)
        self.assertEqual(verify(doc)["exitCode"], code)
        return doc

    def part(self, index, **options):
        return ci.project(self.simulate(index, **options), self.plan, self.run_id, (index, 2))

    def test_only_closed_fields_leave_runner(self):
        def start(_):
            return [(.05, ready(version="10.11.12.13", platform=PRIVATE, chromiumGPU={"renderer":PRIVATE}))]
        doc = self.simulate(1, initialization=start)
        doc["extra"] = {"path": "/tmp/" + PRIVATE}
        row = doc["records"][0]
        row["attempts"][0]["comment"] = PRIVATE
        row["result"]["observation"]["free"] = PRIVATE
        resign(doc)
        immutable = encode(doc)
        part = ci.project(doc, self.plan, self.run_id, (1, 2))
        self.assertEqual(immutable, encode(doc))
        payload = encode(part).decode()
        for value in (PRIVATE, "/tmp", "10.11.12.13", doc["device"]["id"], doc["sha256"],
                      row["attempts"][0]["attempt"], row["result"]["observation"]["inputs"][0]):
            self.assertNotIn(value, payload)
        self.assertEqual(part["chromium"], "different")
        self.assertEqual(set(part["cases"][0]), {"case", "status", "observed", "routeCheck", "errorFamily"})
        self.assertEqual(part["sourceReceiptSha256"],
                         self.run_id.receipt(self.plan.fingerprint, doc, 1, 2)["sha256"])
        self.assertEqual(ci.verify_part(part, self.plan, self.run_id, (1, 2)), part)

    def test_machine_and_error_text_stay_local_across_failures(self):
        for prefix, family in (("CPU_", "CPU"), ("WEBGPU_", "GPU"), ("GPU_", "GPU"),
                               ("STORAGE_", "STORAGE"), ("MEMORY_", "MEMORY"), ("", "OTHER")):
            def failed(job, n):
                return [(.1, Fault("HARNESS_ERROR", prefix+PRIVATE, PRIVATE))]
            part = self.part(1, steps=failed)
            self.assertEqual({row["errorFamily"] for row in part["cases"]}, {family})
            self.assertEqual({row["observed"] for row in part["cases"]}, {"unmeasured"})
            self.assertNotIn(PRIVATE, encode(part).decode())
            self.assertEqual(part["summary"]["exitCode"], 1)

    def test_independent_results_pending_failure_and_startup(self):
        def problem(job, n):
            return [(.1, dict(answer(job), failures=[{"kind":"exception", "detail":PRIVATE}]))]
        failed = self.part(1, steps=problem)
        self.assertNotIn(PRIVATE, encode(failed).decode())
        stopped = self.part(1, initialization=lambda n: [(.1, Fault("HARNESS_ERROR", PRIVATE))])
        self.assertTrue(stopped["infrastructureStop"])
        self.assertEqual(stopped["chromium"], "unavailable")
        other = self.part(2)
        for part, code in ((self.part(1), 0), (failed, 2), (self.part(1, limit=1), 3), (stopped, 1)):
            bundle = ci.combine([part, other], self.plan, self.run_id)
            self.assertEqual(bundle["receipts"][1], other)
            self.assertEqual(bundle["summary"]["exitCode"], code)
            self.assertEqual(bundle["summary"]["selected"], 4)
            self.assertLess(len(encode(bundle)), 16*1024)

    def test_recovery_keeps_the_earlier_error_family(self):
        def loss(job, n):
            return [(.1, Fault("CRASHED", "GPU_"+PRIVATE, PRIVATE, retry=True) if n == 1 else answer(job))]
        part = self.part(1, steps=loss)
        retried, = [c for c in part["cases"] if c["status"] == "PASSED_WITH_RECOVERY"]
        self.assertEqual((retried["observed"], retried["errorFamily"]), ("cpu", "GPU"))
        self.assertEqual(part["summary"]["exitCode"], 0)
        self.assertNotIn(PRIVATE, encode(part).decode())

    def test_final_disk_shortage_overrides_but_preserves_successful_calculation(self):
        raw=self.part(1)
        first=attach(raw,verdict("checkout","run","over-budget"))
        second=attach(self.part(2),verdict("checkout","run","within-model"))
        combined=ci.combine([first,second],self.plan,self.run_id)
        self.assertEqual(combined["diskIncidents"],[1])
        self.assertEqual((combined["summary"]["exitCode"],combined["computeExitCode"]),(1,0))
        self.assertEqual(raw["summary"]["exitCode"],0)
        self.assertEqual(raw["cases"],first["cases"])
        self.assertEqual(first["computeExitCode"],0)
        with self.assertRaises(Invalid):
            ci.combine([raw,second],self.plan,self.run_id)
        mixed=attach(raw,verdict("local-links","released","within-model"))
        with self.assertRaises(Invalid):
            ci.combine([mixed,second],self.plan,self.run_id)
        for mutate in (lambda p:p["disk"].update(path=PRIVATE),lambda p:p["disk"].update(measuredPeak=True),
                       lambda p:p.update(computeExitCode=1),lambda p:p["summary"].update(exitCode=0),
                       lambda p:p["disk"].update(exitCode=True)):
            doc=deepcopy(first)
            mutate(doc)
            with self.assertRaises(Invalid):
                ci.verify_part(resign(doc),self.plan,self.run_id,(1,2))
        with self.assertRaises(Invalid):
            verdict("checkout","before","within-model")

    def test_mixed_or_resealed_extra_fields_rejected(self):
        part = self.part(1)
        for mutate in (lambda p: p.update(extra=PRIVATE), lambda p: p.update(attempt=True),
                       lambda p: p.update(chromium=PRIVATE), lambda p: p.update(sourceReceiptSha256="bad"),
                       lambda p: p["cases"].reverse(), lambda p: p["cases"].pop(),
                       lambda p: p["cases"][0].update(path=PRIVATE),
                       lambda p: p["cases"][0].update(errorFamily=PRIVATE),
                       lambda p: p["cases"][0].update(observed="webgpu"),
                       lambda p: p["summary"].update(exitCode=2)):
            other = deepcopy(part)
            mutate(other)
            with self.assertRaises((Invalid, ValueError)):
                ci.verify_part(resign(other), self.plan, self.run_id, (1, 2))
        for execution in (Execution("321", 2), Execution("322", 1)):
            with self.assertRaises(Invalid):
                ci.verify_part(part, self.plan, execution, (1, 2))
        for parts in ([part], [part, part], [self.part(2), part], [part, self.part(2), part]):
            with self.assertRaises(ValueError):
                ci.combine(parts, self.plan, self.run_id)

    def test_only_pinned_source_accepted(self):
        doc = self.simulate(1)
        doc["summary"]["accepted"] = 0
        with self.assertRaises(Invalid):
            ci.project(doc, self.plan, self.run_id, (1, 2))
        with self.assertRaises(Invalid):
            ci.project(self.simulate(1), make(), self.run_id, (1, 2))
        with self.assertRaises(Invalid):
            ci.assignments(make())

    def test_noncanonical_files_and_links_rejected(self):
        path = Mock()
        path.lstat.return_value = SimpleNamespace(st_mode=stat.S_IFREG, st_size=16)
        path.read_bytes.return_value = b'{"ok":1}\n'
        self.assertEqual(ci.read_artifact(path), {"ok": 1})
        for raw in (b'{"ok":1}   \n', b'{"ok":1,"ok":2}\n'):
            path.read_bytes.return_value = raw
            with self.assertRaises(Invalid):
                ci.read_artifact(path)
        for mode, size in ((stat.S_IFLNK, 16), (stat.S_IFREG, 16385)):
            path.lstat.return_value = SimpleNamespace(st_mode=mode, st_size=size)
            with self.assertRaises(Invalid):
                ci.read_artifact(path)

    def test_collection_contains_exactly_two_expected_receipts(self):
        root = Path("received")
        names = [root/self.run_id.artifact(i) for i in (1, 2)]
        files = {path/"receipt.json": self.part(i) for i, path in enumerate(names, 1)}
        listing = {root: names, **{path: [path/"receipt.json"] for path in names}}
        with patch.object(Path, "iterdir", lambda path: iter(listing[path])), \
                patch.object(ci, "regular"), patch.object(ci, "read_artifact", side_effect=files.get):
            self.assertEqual(ci.gather(root, self.plan, self.run_id, self.matrix)["summary"]["accepted"], 4)
            with self.assertRaises(Invalid):
                ci.gather(root, self.plan, self.run_id, {"include":[]})
            listing[names[0]].append(names[0]/"diagnostic.json")
            with self.assertRaises(Invalid):
                ci.gather(root, self.plan, self.run_id, self.matrix)
            listing[root] = names[1:]
            with self.assertRaises(Invalid):
                ci.gather(root, self.plan, self.run_id, self.matrix)

    def test_cli_preserves_failure_while_checking_integrity(self):
        doc = self.simulate(1, limit=1)
        part = ci.project(doc, self.plan, self.run_id, (1, 2))
        combined = ci.combine([part, self.part(2)], self.plan, self.run_id)
        scope = ["--run-id", "321", "--attempt", "1"]
        files = {}
        def invoke(*args):
            return ci.main([*args, *scope])
        with patch.object(ci, "compile_plan", return_value=self.plan), patch.object(ci, "emit"), \
                patch.object(ci, "regular"), patch.object(ci, "load", return_value=doc), \
                patch.object(ci, "gather", return_value=combined), \
                patch.object(ci, "_write_new", side_effect=files.__setitem__), \
                patch.object(ci, "read_artifact", side_effect=files.__getitem__):
            ci.regular.return_value.st_size = 100
            self.assertEqual(invoke("project", "unread", "--out", "unused/receipt.json", "--shard", "1/2"), 0)
            self.assertEqual(invoke("check", "unused/receipt.json", "--shard", "1/2"), 0)
            self.assertEqual(invoke("gather", "unread", "--matrix", "{}", "--out", "unused/smoke.json"), 3)
            self.assertEqual(invoke("check", "unused/smoke.json"), 0)
            combined["extra"] = PRIVATE
            resign(combined)
            with self.assertRaises(Invalid):
                invoke("check", "unused/smoke.json")
