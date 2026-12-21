from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from lab.codec import Invalid, ROOT, load, sha
from lab.journal import State, exclusive
from lab.runtime import Fault, Stop
from lab.report import status, verify
from lab.supervisor import Coordinator
from tests.support import raw, make, answer, checkpoint, ready, FakeClock, Factory, inventory, simulate


def beat(job, phase="heartbeat"):
    return {"type":"progress","attempt":job["attempt"],"detail":{"phase":phase}}


class Supervision(unittest.TestCase):
    def setUp(self):
        manager = tempfile.TemporaryDirectory(dir=ROOT/"tests")
        self.addCleanup(manager.cleanup)
        self.directory = Path(manager.name)

    def simulate(self, **opts):
        state, worker, code = simulate(self.directory, **opts)
        if state.reason != "disk-guard":
            doc = load(self.directory/"diagnostic.json")
            self.assertEqual(verify(doc)["exitCode"], code)
        self.assertEqual(worker.launches, worker.closed)
        return state, worker, code

    def test_completed_work_is_not_replayed(self):
        first, a, one = self.simulate(max_jobs=1)
        self.assertEqual((one, len(a.jobs), first.reason), (3, 1, "case-limit"))
        second, b, two = self.simulate()
        self.assertEqual((two, len(b.jobs)), (0, 1))
        self.assertNotEqual(a.jobs[0]["row"]["id"], b.jobs[0]["row"]["id"])
        last, c, three = self.simulate()
        self.assertEqual((three, c.launches), (0, 0))
        self.assertEqual(second.link, last.link)
        self.assertEqual(status(self.directory)["finished"], 2)

    def test_pause_between_cases(self):
        def steps(job, i):
            (self.directory/"pause").touch()
            return [(0.01, answer(job))]
        state, worker, code = self.simulate(steps=steps)
        self.assertEqual((code, len(worker.jobs), state.reason), (3, 1, "pause"))
        state, worker, code = self.simulate()
        self.assertEqual((code, worker.launches), (3, 0))
        (self.directory/"pause").unlink()
        self.assertEqual(self.simulate()[2], 0)

    def test_quarantine_can_close_an_interrupted_retry_with_pending_evidence(self):
        p = raw(select={"cases": ["file.hex-default-1mp"]}, repeat=2)
        p["limits"]["quarantineAfter"] = 1
        def steps(job, i):
            if i == 1:
                return [(0.01, checkpoint(job)), (0.01, Fault("CRASHED", "eof", retry=True))]
            def failed(result):
                result["results"][0].update(functional="failed", error={"code": "X"})
            return [(0.01, answer(job, changes=failed))]
        state, worker, code = self.simulate(profile=p, steps=steps)
        self.assertEqual((len(worker.jobs), code), (2, 2))
        self.assertEqual({row["status"] for row in state.done.values()}, {"QUARANTINED", "FAILED_FUNCTIONAL"})
        self.assertEqual(state.proofs, {})
        self.assertEqual(self.simulate(profile=p)[0].link, state.link)

    def test_unavailable_remaining_modes_after_crash(self):
        p = raw(select={"cases": ["file.hex-default-1mp"]}, modes=["cpu", "webgpu"])
        def steps(job, i):
            if i == 1:
                return [(0.01, checkpoint(job)), (0.01, Fault("CRASHED", "eof", retry=True))]
            def skip(result):
                result.pop("inputs")
                result["results"] = [{"requested": "webgpu", "functional": "not-run",
                                      "outputs": [], "reason": "no-registered-gpu-path"}]
            return [(0.01, answer(job, changes=skip))]
        state, worker, code = self.simulate(profile=p, steps=steps)
        result = next(iter(state.done.values()))
        self.assertEqual((code, result["status"]), (2, "UNSUPPORTED"))
        self.assertEqual(result["observation"]["restoredModes"], ["cpu"])
        self.assertEqual(worker.jobs[-1]["modes"], ["webgpu"])

    def test_no_start_outside_slot_then_wait_and_finish(self):
        p = raw(schedule={"timezone":"UTC","windows":[{"start":"00:01","end":"00:03"}]})
        clock = FakeClock()
        state, worker, code = self.simulate(profile=p, clock=clock)
        self.assertEqual((code, state.reason, worker.launches), (3, "outside-window", 0))
        state, worker, code = self.simulate(profile=p, clock=clock, wait=True)
        self.assertEqual((code, worker.launches, len(state.done)), (0, 1, 2))
        self.assertGreaterEqual(clock.t, 60)

    def test_wait_with_invocation_limit(self):
        p = raw(schedule={"notBefore":"2026-12-15T00:10Z"})
        state, worker, code = self.simulate(profile=p, wait=True, max_seconds=100)
        self.assertEqual((code, state.reason, worker.launches), (3, "invocation-limit", 0))

    def test_skip_storm_honors_invocation_limit(self):
        clock = FakeClock()
        p = raw(select={"cases": ["file.similarity-default-1mp"]}, repeat=50)
        original = State.append
        def append(state, kind, **data):
            if kind == "skip":
                clock.wait(0.05)
            return original(state, kind, **data)
        with patch.object(State, "append", append):
            first, worker, code = self.simulate(profile=p, clock=clock, max_seconds=1)
        self.assertEqual((code, first.reason, worker.launches), (3, "invocation-limit", 0))
        self.assertLessEqual(len(first.done), 21)
        last, _, code = self.simulate(profile=p, clock=clock)
        self.assertEqual((code, len(last.done)), (2, 50))

    def test_last_attempt_guard_blocks_publication(self):
        p = raw(select={"cases": ["file.hex-default-1mp"]})
        p["limits"]["attempts"] = 1
        clock = FakeClock()
        with patch.object(Coordinator, "_disk_ok", lambda self: clock.t < 5):
            state, worker, code = self.simulate(profile=p, clock=clock, steps=lambda j, n: [(5.1, answer(j))])
        self.assertEqual((code, state.reason, len(worker.jobs)), (3, "disk-guard", 1))
        self.assertFalse((self.directory/"diagnostic.json").exists())
        self.assertEqual(self.simulate(profile=p, clock=clock)[2], 2)

    def test_checkpoint_exception_cannot_vanish(self):
        def steps(job, i):
            ck = dict(checkpoint(job), failures=[{"kind": "exception"}])
            return [(0.01, ck), (0.01, answer(job))]
        state, _, code = self.simulate(steps=steps)
        self.assertEqual(code, 1)
        self.assertEqual({row["error"]["code"] for row in state.done.values()}, {"invalid-diagnostics"})

    def test_warnings_across_more_than_five_attempts(self):
        p = raw(select={"cases": ["file.hex-default-1mp"]}, modes=["cpu", "auto"])
        p["limits"]["attempts"] = 6
        def steps(job, i):
            errors = [{"kind": "exception", "attempt": i}] * 12
            message = dict(type="error", attempt=job["attempt"], message="page closed", failures=errors)
            replies = [(0.01, checkpoint(job))] if i == 1 else []
            if i == 6:
                message = dict(answer(job), failures=errors)
            return replies + [(0.01, message)]
        state, _, code = self.simulate(profile=p, steps=steps)
        self.assertEqual(code, 2)
        self.assertEqual(len(next(iter(state.done.values()))["browserEvents"]), 72)

    def test_deadline_and_resource_conditions(self):
        state, worker, code = self.simulate(profile=raw(schedule={"until":"2026-12-14T00:00Z"}))
        self.assertEqual((code,state.reason,worker.launches), (1,"schedule-expired",0))

    def test_must_fit_before_session_starts(self):
        state, worker, code = self.simulate(max_seconds=25)
        self.assertEqual((code, state.reason, worker.launches), (3, "invocation-limit", 0))
        state, worker, code = self.simulate(max_seconds=27)
        self.assertEqual((code, worker.launches), (0, 1))

    def test_shorter_case_runs_if_longer_does_not_fit(self):
        p = raw(overrides={"file.hex":{"caseSeconds":2}})
        state, worker, code = self.simulate(profile=p, max_seconds=10)
        self.assertEqual((code,len(worker.jobs)), (3,1))
        self.assertEqual(worker.jobs[0]["row"]["config"], "file.hex")

    def test_rotate_sessions_and_preserve_devices(self):
        p = raw()
        p["limits"]["jobsPerSession"] = 1
        state, worker, code = self.simulate(profile=p, initialization=lambda i: [(0.05,ready(version=str(i)))])
        self.assertEqual((code,state.reason,len(state.done)), (1,"startup-failed",1))
        self.assertEqual(len(state.failures), 1)
        state, worker, code = self.simulate(profile=p, initialization=lambda i: [(0.05,ready(version="1"))])
        self.assertEqual((code,worker.launches,state.sessions), (0,1,2))

    def test_device_prerequisite_can_be_satisfied_later(self):
        p = raw(requirements={"axes":["functional"], "capabilities":["hardwareWebGPU"]})
        state, worker, code = self.simulate(profile=p, initialization=lambda i: [(0.1, ready(hardware={"software":True}))])
        self.assertEqual((code,len(worker.jobs),state.device), (3,0,None))
        self.assertEqual(self.simulate(profile=p)[2], 0)

    def test_build_mismatch_never_dispatches(self):
        state, worker, code = self.simulate(initialization=lambda n:[(0.1,ready(commit="different"))])
        self.assertEqual((code,len(worker.jobs)),(1,0))

    def test_bad_launch_bounded(self):
        state, worker, code = self.simulate(initialization=lambda n:[(20,ready())])
        self.assertEqual((worker.launches, code, len(state.failures)), (2,1,2))

    def test_low_disk_blocks_even_static_skips(self):
        p = raw(select={"cases":["file.similarity-default-1mp"]})
        with patch.object(Coordinator,"_disk_ok",return_value=False):
            state, worker, code = self.simulate(profile=p)
        self.assertEqual((code, state.reason, worker.launches, len(state.done)), (3,"disk-guard",0,0))
        self.assertFalse((self.directory/"diagnostic.json").exists())
        self.assertEqual(self.simulate(profile=p)[2], 2)

    def test_clock_rolls_back_before_window(self):
        clock = FakeClock()
        p = raw(schedule={"notBefore":"2026-12-15T00:00Z","until":"2026-12-15T00:10Z"})
        def steps(job, i):
            clock.epoch -= 3600
            return [(0.1, answer(job))]
        state, worker, code = self.simulate(profile=p, clock=clock, steps=steps)
        self.assertEqual((code, state.reason, len(worker.jobs)), (3,"window-closed",1))
        self.assertEqual(len(state.done),0)

    def test_hold_time_includes_earlier_attempts(self):
        p = raw()
        p["limits"].update(caseSeconds=10,stallSeconds=0)
        def steps(job,i):
            if job["row"]["config"] == "file.digest":
                return [(2.5, beat(job))]*7
            return [(0.05,answer(job))]
        state, worker, code = self.simulate(steps=steps,profile=p)
        self.assertEqual((code, len(worker.jobs)), (2,2))
        self.assertIn("TIMEOUT",[r["status"] for r in state.done.values()])
        self.assertIn("PASSED",[r["status"] for r in state.done.values()])

    def test_duplicate_receipt_does_not_extend_stall(self):
        p = raw(modes=["cpu","auto"])
        def steps(job,i):
            if i==1:
                return [(1,checkpoint(job))]*13
            return [(0.1,answer(job))]
        state, worker, code = self.simulate(steps=steps,profile=p)
        self.assertEqual((code,worker.launches), (0,2))
        history = next(v for v in state.history.values() if len(v)>1)
        self.assertEqual(history[0]["error"]["code"], "no-progress")
        self.assertLessEqual(history[0]["elapsed"], 11.001)
        self.assertEqual(worker.jobs[-1]["modes"],["auto"])
        self.assertEqual(len({j["attempt"] for j in worker.jobs}),3)
        report = next(r for r in state.done.values() if r.get("status")=="PASSED_WITH_RECOVERY")
        self.assertTrue(report["observation"]["differentialGap"])

    def test_worker_dead_then_resume_and_preserve_first_cause(self):
        def steps(job,i):
            return [(7,beat(job))] if i==1 else [(0.1,answer(job))]
        state, worker, code = self.simulate(steps=steps)
        self.assertEqual((code,worker.launches), (0,2))
        self.assertEqual([j["row"]["config"] for j in worker.jobs], ["file.digest","file.hex","file.digest"])
        self.assertEqual(worker.jobs[-1]["timeout"],13999)
        history = next(v for v in state.history.values() if len(v)>1)
        self.assertEqual(history[0]["error"]["code"], "no-contact")

    def test_recovery_axis_without_contradiction(self):
        def steps(job,i):
            return [(0.1,Fault("CRASHED","synthetic",retry=True))] if i==1 else [(0.1,answer(job))]
        p = raw(select={"cases":["file.digest-default-1mp"]}, requirements={"axes":["functional","recovery"]})
        state, worker, code = self.simulate(profile=p,steps=steps)
        r = next(iter(state.done.values()))
        self.assertEqual((code,r["status"],r["axes"]["recovery"]),(0,"PASSED_WITH_RECOVERY","PASSED"))

    def test_unacknowledged_final_receipt_never_gets_a_pass(self):
        def steps(job,i):
            return [(0.1,checkpoint(job)),(0.1,Fault("CRASHED","test",retry=True))]
        p = raw(select={"cases":["file.hex-default-1mp"]})
        state, worker, code = self.simulate(profile=p,steps=steps)
        self.assertEqual((code,len(worker.jobs)),(2,1))
        r = next(iter(state.done.values()))
        self.assertEqual((r["status"],r["error"]["code"]),("INCONCLUSIVE","missing-final-ack"))

    def test_crash_after_checkpoint_preserves_browser_error(self):
        def steps(job,i):
            if i==1:
                return [(0.1,checkpoint(job)),(0.1,{"type":"error","message":"page closed","attempt":job["attempt"],
                         "failures":[{"kind":"exception","code":"TypeError"}]})]
            return [(0.1,answer(job))]
        state, worker, code = self.simulate(profile=raw(modes=["cpu","auto"]), steps=steps)
        self.assertEqual(code,2)
        r = next(r for r in state.done.values() if r["status"]!="PASSED")
        self.assertEqual(r["browserEvents"][0]["kind"], "exception")
        self.assertEqual(r["status"],"FAILED_FUNCTIONAL")

    def test_changed_input_after_restart_rejected(self):
        def steps(job,i):
            if i==1:
                return [(0.1,checkpoint(job)),(0.1,Fault("CRASHED","test",retry=True))]
            return [(0.1,answer(job,fingerprint=sha("changed")))]
        state, worker, code = self.simulate(profile=raw(modes=["cpu","auto"]), steps=steps)
        self.assertEqual((code,len(worker.jobs)),(1,3))
        self.assertIn("HARNESS_ERROR",[r["status"] for r in state.done.values()])

    def test_ill_formed_warnings_report_is_still_exportable(self):
        def steps(job,i):
            return [(0.1,dict(answer(job), warnings=["not a browser event"]))]
        state, worker, code = self.simulate(steps=steps)
        self.assertEqual((code,len(state.done)),(1,2))
        self.assertEqual(self.simulate()[2],1)

    def test_stale_attempt_rejected(self):
        state, worker, code = self.simulate(steps=lambda j,i:[(0.1,dict(answer(j),attempt="old"))])
        self.assertEqual((code,worker.launches), (1,2))

    def test_bad_but_well_formed_proof(self):
        def steps(job,i):
            ck = checkpoint(job)
            ck["detail"]["proof"] = "0"*64
            return [(0.1,ck)]
        state, worker, code = self.simulate(steps=steps)
        self.assertEqual((code,len(state.proofs)),(1,0))

    def test_bad_science_does_not_prevent_next(self):
        def steps(job,i):
            result = answer(job)
            if i==1:
                result["result"]["results"][0]["outputs"][0]["science"]["checks"][0]["ok"] = False
            return [(0.1,result)]
        state, worker, code = self.simulate(steps=steps)
        self.assertEqual((code,len(worker.jobs)),(2,2))
        self.assertEqual([r["status"] for r in state.done.values()],["FAILED_NUMERICAL","PASSED"])

    def test_circuit_only_for_the_failing_config(self):
        p = raw(repeat=5)
        p["limits"]["quarantineAfter"] = 2
        def steps(job,i):
            message = answer(job)
            if job["row"]["config"]=="file.digest":
                message["result"]["results"][0].update(functional="failed",error={"code":"X"})
            return [(0.1, message)]
        state, worker, code = self.simulate(profile=p, steps=steps)
        self.assertEqual((code,len(worker.jobs)),(2,7))
        self.assertEqual(sum(r["status"]=="QUARANTINED" for r in state.done.values()),3)

    def test_partial_tail_recovery_and_exclusive_writer(self):
        state, _, _ = self.simulate(max_jobs=1)
        with exclusive(self.directory), self.assertRaises(Invalid), exclusive(self.directory):
            self.fail()
        with state.log.open("ab") as stream:
            stream.write(b'{"seq":')
        state, worker, code = self.simulate()
        self.assertEqual((code,len(worker.jobs)),(0,1))
        self.assertEqual(next(self.directory.glob("torn-*.part")).read_bytes(),b'{"seq":')

    def test_damaged_complete_event_and_missing_end_fail_closed(self):
        state, _, _ = self.simulate()
        original = state.log.read_bytes()
        for bad in (original.replace(b'"kind":"start"',b'"kind":"fault"',1), b"".join(original.splitlines(True)[:-2])):
            state.log.write_bytes(bad)
            with self.assertRaises(Invalid):
                self.simulate()
            with self.assertRaises(Invalid):
                status(self.directory)

    def test_stale_writer_replay_after_abrupt_death(self):
        plan = make()
        jobs,scope=plan.shard(1,1)
        clock=FakeClock()
        with State(self.directory,plan,scope,jobs,clock=clock.wall).writer() as state:
            c=Coordinator(state,inventory(),launch=Factory(clock),clock=clock)
            with c.launch("chromium",None) as fake:
                c._session(fake)
            attempt=state.start(jobs[0])
            state.append("pulse",job=jobs[0].id,attempt=attempt,phase="output",elapsed=20.000001)
        clock.wait(42)
        state, worker, code = self.simulate(plan=plan,clock=clock)
        self.assertEqual((code,len(worker.jobs)),(2,1))
        self.assertEqual(self.simulate(plan=plan,clock=clock)[2],2)

    def test_drift_never_modifies_existing_state(self):
        state, _, _ = self.simulate(max_jobs=1)
        original = state.log.read_bytes()
        with self.assertRaises(Invalid):
            self.simulate(profile=raw(repeat=2))
        self.assertEqual(state.log.read_bytes(),original)
