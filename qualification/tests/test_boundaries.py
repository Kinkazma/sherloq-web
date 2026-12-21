"""Supervisor boundary regressions on synthetic protocol messages and virtual time."""
from contextlib import contextmanager
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import Mock, patch

from lab.codec import ROOT, Invalid, load, sha
from lab.journal import State
from lab.report import summarize, verify
from lab.runtime import Fault, Process, worker
from lab.suite import execute, prepare, verify_bundle
from lab.supervisor import Coordinator
from tests.support import Factory, FakeClock, answer, checkpoint, inventory, make, raw, ready, simulate


def single(**settings):
    return raw(select={"cases": ["file.hex-default-1mp"]}, **settings)


def timed(job):
    reply = answer(job)
    modes = reply["result"]["results"]
    for mode in modes:
        mode.update(importMs=3, batchMs=15, elapsedMs=20)
    reply["result"].update(inputMs=5, elapsedMs=5 + 20 * len(modes))
    return reply


def resign(doc):
    """Rebuild consistent totals to exercise semantic checks beyond the checksum."""
    doc["summary"].update(summarize(doc["records"], doc["plan"]["total"]))
    doc.pop("sha256")
    doc["sha256"] = sha(doc)
    return doc


class Boundaries(unittest.TestCase):
    def directory(self):
        manager = TemporaryDirectory(dir=ROOT / "tests")
        self.addCleanup(manager.cleanup)
        return Path(manager.name)

    def run_fake(self, **opts):
        folder = self.directory()
        _, transport, code = simulate(folder, **opts)
        doc = load(folder / "diagnostic.json")
        self.assertEqual(verify(doc)["exitCode"], code)
        self.assertEqual(transport.launches, transport.closed)
        return doc, transport, code

    def interrupted(self, durations, *, duplicate=False):
        # All first-attempt receipts arrive within 100 ms. The restart has
        # another 200 ms, which it cannot lend to the preceding attempt.
        def replies(job, index):
            if index != 1:
                return [(0.2, timed(job))]
            events = []
            for name, duration in zip(job["modes"], durations):
                event = checkpoint(job, name)
                event["detail"]["checkpoint"]["output"].update(
                    elapsedMs=duration, batchMs=duration - 3, importMs=3)
                events.append((0.1 if not events else 0, event))
                if duplicate:
                    events.append((0, event))
            return events + [(0.01, Fault("CRASHED", "simulated-disconnect", retry=True))]

        modes = ["cpu", "auto", "mixed"][:len(durations) + 1]
        profile = raw(select={"cases": ["detail.gradient-sobel-1mp"]}, modes=modes)
        return self.run_fake(profile=profile, steps=replies)

    def test_receipt_retransmission_does_not_consume_time_twice(self):
        doc, transport, code = self.interrupted([70], duplicate=True)
        self.assertEqual((code, transport.jobs[-1]["modes"]), (0, ["auto"]))
        self.assertEqual(doc["summary"]["recoveredJobs"], 1)

    def test_receipt_must_fit_the_attempt_that_delivered_it(self):
        doc, _, code = self.interrupted([90_000])
        self.assertIn(code, (1, 2))
        self.assertEqual(doc["summary"]["accepted"], 0)

    def test_distinct_receipts_share_one_interval(self):
        # Each mode fits separately. They ran sequentially in the browser.
        doc, _, code = self.interrupted([70, 70])
        self.assertIn(code, (1, 2))
        self.assertEqual(doc["summary"]["accepted"], 0)

    def test_verify_restored_times_against_prior_attempts(self):
        doc, transport, code = self.interrupted([70])
        self.assertEqual((code, transport.jobs[-1]["modes"]), (0, ["auto"]))
        row = doc["records"][0]
        self.assertEqual(row["result"]["status"], "PASSED_WITH_RECOVERY")
        # This fits the whole job but exceeds the first attempt (110 ms).
        row["result"]["observation"]["results"][0]["elapsedMs"] = 200
        with self.assertRaises(Invalid):
            verify(resign(doc))

    def test_consistent_totals_cannot_hide_a_success_over_budget(self):
        doc, _, code = self.run_fake(profile=single(), steps=lambda j, n: [(0.1, timed(j))])
        self.assertEqual(code, 0)
        row = doc["records"][0]
        self.assertEqual(row["request"]["budget"], 20)
        row["spentSeconds"] = row["attempts"][0]["elapsed"] = 90
        with self.assertRaises(Invalid):
            verify(resign(doc))

    def test_cleanup_failure_renews_session_even_with_numerical_failure(self):
        def replies(job, index):
            reply = timed(job)
            if index == 1:
                mode = reply["result"]["results"][0]
                mode["outputs"][0]["science"]["checks"][0]["ok"] = False
                mode["cleanupError"] = {"code": "unload"}
            return [(0.1, reply)]

        doc, transport, code = self.run_fake(steps=replies)
        first, second = sorted(doc["records"], key=lambda r: r["attempts"][0]["sequence"])
        self.assertEqual((code, len(transport.jobs)), (2, 2))
        self.assertEqual(first["result"]["axes"]["scientific"], "FAILED_NUMERICAL")
        self.assertEqual(first["result"]["axes"]["cleanup"], "FAILED_CLEANUP")
        self.assertEqual(second["result"]["status"], "PASSED")
        self.assertNotEqual(first["attempts"][0]["session"], second["attempts"][0]["session"])

    def test_launch_and_ready_share_the_startup_allowance(self):
        for launch_delay, ready_delay in ((7, 0.1), (3, 3)):
            with self.subTest(launch=launch_delay, ready=ready_delay):
                class SlowLaunch(Factory):
                    @contextmanager
                    def __call__(self, target, inputs):
                        with super().__call__(target, inputs) as protocol:
                            self.clock.wait(launch_delay)
                            yield protocol

                clock = FakeClock()
                transport = SlowLaunch(clock, initialization=lambda n: [(ready_delay, ready())])
                doc, _, code = self.run_fake(profile=single(), clock=clock, factory=transport)
                self.assertEqual(doc["plan"]["profile"]["limits"]["startupSeconds"], 5)
                self.assertEqual((code, len(transport.jobs)), (1, 0))

    def test_abnormal_exit_after_last_reply_is_not_a_clean_shutdown(self):
        # Exercise the actual close path. The pipes and the child are doubles.
        class ExitAfterReply(Factory):
            @contextmanager
            def __call__(self, target, inputs):
                child = Mock(stdin=BytesIO(), stdout=BytesIO(), returncode=7)
                child.wait.return_value = child.poll.return_value = 7
                with super().__call__(target, inputs) as protocol, \
                        patch("lab.runtime.subprocess.Popen", return_value=child), \
                        patch.object(Process, "_signal"), worker(target, inputs) as handle:
                    handle.send, handle.receive = protocol.send, protocol.receive
                    yield handle

        clock = FakeClock()
        transport = ExitAfterReply(clock, steps=lambda j, n: [(0.1, timed(j))])
        doc, _, code = self.run_fake(profile=single(), clock=clock, factory=transport)
        self.assertEqual(doc["summary"]["accepted"], 1)
        self.assertEqual(code, 1)
        self.assertTrue(any(event.get("stage") == "shutdown" for event in doc["infrastructure"]))

    def test_refused_closure_stops_even_after_lost_reply_or_preflight_failure(self):
        for startup in (True, False):
            clock = FakeClock()
            lost = Fault("CRASHED", "page-closed", retry=True)
            transport = Factory(clock, initialization=lambda n: [(0.01, lost if startup else ready())],
                                steps=lambda j, n: [(0.2, lost)])
            transport.returncode = 75
            doc, _, code = self.run_fake(profile=single(), clock=clock, factory=transport)
            self.assertEqual((code, transport.launches, doc["summary"]["reason"]), (1, 1, "shutdown-failed"))
            self.assertIn("closure-refused", str(doc["infrastructure"]))

    def test_preflight_fault_cannot_be_forgotten_by_first_job(self):
        event = {"kind": "blocked-request"}
        doc, transport, code = self.run_fake(profile=single(), initialization=lambda n:[
            (0.01, ready(failures=[event]))])
        self.assertEqual((code, len(transport.jobs)), (1, 0))
        self.assertIn(event["kind"], str(doc["infrastructure"]))

    def test_session_keeps_bounded_preflight_warnings(self):
        event = {"kind": "request", "status": 200}
        doc, _, code = self.run_fake(profile=single(), initialization=lambda n:[
            (0.01, ready(warnings=[event]))])
        self.assertEqual(code, 0)
        self.assertEqual(doc["sessions"][0]["sample"]["startupWarnings"], [event])

    def test_jump_past_close_after_handshake_waits_for_another_window(self):
        p = single(schedule={"timezone": "UTC", "until": "2026-12-15T00:03Z", "windows":[
            {"start": "00:00", "end":"00:01"}, {"start":"00:02", "end":"00:03"}]})
        clock = FakeClock()
        def jump(e):
            if e.get("session")==1:
                clock.epoch += 61
        doc, transport, code = self.run_fake(profile=p, clock=clock, notify=jump, wait=True, max_seconds=180)
        self.assertEqual((code, transport.launches, len(transport.jobs)), (0, 2, 1))

    def test_wait_preserves_the_only_viable_opening(self):
        # 26 s needed for admission. The urgent window lasts 27 s. Starting
        # an unrestricted 5 s task at t=0 would miss the last possible start.
        free = raw(select={"cases": ["file.digest-default-1mp"]})
        urgent = single(schedule={"notBefore": "2026-12-15T00:00:02Z",
                                  "until": "2026-12-15T00:00:29Z"})
        spec = {"schema": "sherloq.suite/1", "name": "urgent", "steps": [
            {"id": "free", "profile": free}, {"id": "urgent", "profile": urgent}]}
        folder, clock = self.directory(), FakeClock()
        transport = Factory(clock, steps=lambda j, n: [(5, timed(j))])
        result = execute(folder, *prepare(spec), clock=clock, launch=transport, wait=True, max_seconds=120)
        self.assertEqual(verify_bundle(load(folder / "suite.json")), result)
        self.assertEqual((result["exitCode"], result["accepted"]), (0, 2))

    def test_unconfirmed_intermediate_closure_is_visible_on_resume(self):
        folder, clock, plan = self.directory(), FakeClock(), make()
        jobs, scope = plan.shard(1, 1)
        with State(folder, plan, scope, jobs, clock=clock.wall).writer() as state:
            transport = Factory(clock, steps=lambda j, n: [(0.1, timed(j))])
            runner = Coordinator(state, inventory(), launch=transport, clock=clock)
            with transport("chromium", None) as fake:
                runner._session(fake)
                runner._execute(fake, jobs[0])
            # Lost supervisor between the first durable end and the closed marker.
            self.assertNotIn("closed", state.device_samples[0])
        _, transport, code = simulate(folder, plan=plan, clock=clock, steps=lambda j, n: [(0.1, timed(j))])
        doc = load(folder / "diagnostic.json")
        self.assertEqual(verify(doc)["exitCode"], code)
        self.assertLessEqual(len(transport.jobs), 1)
        self.assertFalse(doc["sessions"][0].get("closed"))
        self.assertTrue(doc["infrastructure"] or doc["summary"]["warningEvents"] or
                        doc["sessions"][0].get("warning"), "Missing closure was silently forgotten")

    def lagging_summary(self):
        folder, clock = self.directory(), FakeClock()
        opts = dict(clock=clock, steps=lambda j, n: [(0.1, timed(j))])
        simulate(folder, max_jobs=1, **opts)
        old_summary = (folder / "summary.json").read_bytes()
        current_log = folder / "events.jsonl"
        cut = current_log.stat().st_size
        simulate(folder, **opts)
        diagnostic = folder / "diagnostic.json"
        complete = load(diagnostic)
        self.assertEqual(verify(complete)["accepted"], 2)
        (folder / "summary.json").write_bytes(old_summary)
        return folder, opts, complete, cut

    def test_resume_republishes_lagging_summary_from_complete_journal(self):
        folder, opts, complete, _ = self.lagging_summary()
        _, transport, code = simulate(folder, **opts)
        self.assertEqual((code, transport.launches), (0, 0))
        self.assertEqual(load(folder / "summary.json"), complete["summary"])

    def test_diagnostic_anchors_journal_if_summary_lags(self):
        folder, opts, complete, cut = self.lagging_summary()
        # A partial restore kept the new diagnostic but rolled back its journal
        # and summary. Never replace that evidence by recomputing the last task.
        with (folder / "events.jsonl").open("rb+") as stream:
            stream.truncate(cut)
        transport = Factory(opts["clock"])
        with self.assertRaises(Invalid):
            simulate(folder, factory=transport, **opts)
        self.assertEqual(transport.launches, 0)
        self.assertEqual(load(folder / "diagnostic.json"), complete)
