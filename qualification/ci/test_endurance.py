"""Two disposable journals suffice for the positive, negative and reproducibility checks."""
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from ci.check_endurance import (ROOT, CUT, STALL, HORIZON, ControlError, _Transport,
                                _audit, _exercise, _plan, check)
from lab.codec import Invalid, encode, sha
from lab.journal import State
from lab.runtime import Fault, Watch
from tests.support import FakeClock


class Endurance(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        manager = tempfile.TemporaryDirectory(dir=ROOT/"ci", prefix=".endurance-test-")
        cls.addClassCleanup(manager.cleanup)
        with patch("subprocess.Popen", side_effect=AssertionError("Unexpected subprocess")), \
                patch("lab.runtime.Clock.wait", side_effect=AssertionError("Unexpected real wait")):
            cls.trial = _exercise(Path(manager.name), 2400)
        cls.path, cls.plan, _, cls.first, cls.final, cls.transports = cls.trial
        cls.summary = _audit(*cls.trial)

    def test_control_and_findings_have_distinct_codes(self):
        doc = self.summary
        self.assertTrue(doc["simulated"])
        self.assertEqual((doc["exitCode"], doc["first"]["exitCode"], doc["resumed"]["exitCode"]), (0, 3, 2))
        self.assertEqual((doc["tasks"], doc["distinctCases"], doc["repeat"]), (100, 2, 50))
        self.assertEqual(doc["resumed"]["byStatus"], {
            "PASSED": 97, "PASSED_WITH_RECOVERY": 1, "TIMEOUT": 1, "FAILED_NUMERICAL": 1})
        self.assertEqual(doc["resumed"]["attempts"], 101)
        self.assertEqual((doc["first"]["pending"], doc["resumed"]["pending"]), (51, 0))
        self.assertEqual((doc["acknowledgedModes"], doc["closedSessions"]), (198, 12))
        self.assertEqual(doc["recovery"]["settledUnchanged"], 49)
        self.assertEqual(doc["recovery"]["remainingSeconds"], 1740)
        self.assertEqual(doc["deadline"]["heartbeats"], 19)
        self.assertEqual(doc["horizonSeconds"], 72000)
        self.assertLess(len(encode(doc)), 2048)
        self.assertNotIn(str(self.path).encode(), encode(doc))
        self.assertNotIn(b"batchMs", encode(doc))
        self.assertFalse((self.path/"diagnostic.json").exists())

    def test_same_summary_with_fresh_sessions_and_attempts(self):
        replay = check()
        self.assertEqual(replay.pop("sha256"), sha(replay))
        self.assertEqual(encode(self.summary), encode(replay))

    def test_neither_a_second_cpu_call_nor_a_fresh_budget_is_permitted(self):
        retry, = [request for request in self.transports[1].jobs if request["modes"] == ["auto"]]
        self.assertEqual(retry["timeout"], 1740000)
        for changes in (dict(modes=["cpu", "auto"]), dict(timeout=2400000)):
            with patch.dict(retry, changes), self.assertRaises(ControlError):
                _audit(*self.trial)

    def test_stale_witness_and_rewritten_prefix_rejected(self):
        jobs, scope = self.plan.shard(1, 1)
        witness = dict(self.first["summary"], head="0"*64)
        with self.assertRaises(Invalid):
            State(self.path, self.plan, scope, jobs, witness=witness).replay()
        with patch.dict(self.first["summary"], head=witness["head"]), self.assertRaises(ControlError):
            _audit(*self.trial)
        item = next(r for r in self.first["records"] if r["result"])
        with patch.dict(item, spentSeconds=0), self.assertRaises(ControlError):
            _audit(*self.trial)

    def test_transport_must_have_delivered_the_heartbeats(self):
        with patch.dict(self.transports[0].beats, clear=True), self.assertRaises(ControlError):
            _audit(*self.trial)

    def test_missing_acknowledgement_and_false_green_rejected(self):
        partial, = [r for r in self.first["records"] if r.get("pendingReceipts")]
        self.assertEqual(self.first["summary"]["attempts"], CUT)
        with patch.dict(partial, pendingReceipts={}), self.assertRaises(ControlError):
            _audit(*self.trial)
        with patch.dict(self.final["summary"], exitCode=0), self.assertRaises(ControlError):
            _audit(*self.trial)

    def test_shorter_deadline_and_separate_no_progress_limit(self):
        # Exercise the actual Watch with the same heartbeat stream without writing another journal.
        for cap, stall, reason, stopped in [(1200, 0, "case-deadline", 1200),
                                             (1200, 300, "no-progress", 300)]:
            clock = FakeClock()
            plan, _, step = _plan(clock, cap)
            self.assertEqual(plan.jobs[0].budget, cap)
            worker = _Transport(clock, step, cap, STALL-1)
            watch = Watch(clock, cap, 360, stall, lambda: HORIZON)
            worker.send(dict(attempt="1"*32), watch.left)
            with self.assertRaises(Fault) as caught:
                while True:
                    watch.touch(worker.receive(watch.left)["detail"]["phase"])
            self.assertEqual(caught.exception.code, reason)
            self.assertAlmostEqual(watch.elapsed(), stopped, places=5)

    def test_invalid_or_infeasible_deadlines_rejected_before_launch(self):
        for cap in (0, -1, True, 2.5, HORIZON, 10**400):
            with self.assertRaises(ControlError):
                _plan(FakeClock(), cap)


if __name__ == "__main__":
    unittest.main()
