from pathlib import Path
from contextlib import contextmanager
from copy import deepcopy
from unittest.mock import patch
import subprocess
import shutil
import tempfile
import unittest

from lab.codec import Invalid, ROOT, load, save, sha
from lab.suite import bundle, execute, prepare, preview, progress, read_suite, verify_bundle
from tests.support import raw, Factory, FakeClock, answer, ready


def sample(**changes):
    spec={"schema":"sherloq.suite/1","name":"smoke-before-batch","steps":[
        {"id":"first","profile":raw()},
        {"id":"dependent","profile":raw(),"after":["first"]},
        {"id":"independent","profile":raw()}]}
    spec.update(changes)
    return spec


class Orchestration(unittest.TestCase):
    def setUp(self):
        manager=tempfile.TemporaryDirectory(dir=ROOT/"tests")
        self.addCleanup(manager.cleanup)
        self.root=Path(manager.name)
        self.clock=FakeClock()

    def run_scenario(self,spec=None,factory=None,**opts):
        header,plans = prepare(spec or sample())
        factory=factory or Factory(self.clock)
        summary=execute(self.root,header,plans,clock=self.clock,launch=factory,**opts)
        if summary.get("reason")!="disk-guard":
            self.assertEqual(verify_bundle(load(self.root/"suite.json")),summary)
        self.assertEqual(factory.closed,factory.launches)
        return summary,factory

    def test_only_the_remaining_cases_run(self):
        a,x=self.run_scenario(max_jobs=3)
        self.assertEqual((a["exitCode"],a["accepted"],a["pending"],len(x.jobs)),(3,3,3,3))
        b,y=self.run_scenario()
        self.assertEqual((b["exitCode"],b["accepted"],len(y.jobs)),(0,6,3))
        self.assertEqual(progress(self.root)["finished"],6)
        c,z=self.run_scenario()
        self.assertEqual((c,z.launches),(b,0))

    def test_never_start_dependent_steps_when_precondition_fails(self):
        def steps(job,i):
            def fault(results):
                results["results"][0].update(functional="failed",error={"code":"X"})
            return [(0.01,answer(job,changes=fault if i==1 else None))]
        result,worker=self.run_scenario(factory=Factory(self.clock,steps=steps))
        self.assertEqual((result["exitCode"],len(worker.jobs)),(2,4))
        self.assertEqual(result["byStatus"],{"FAILED_FUNCTIONAL":1,"PASSED":3,"BLOCKED":2})
        self.assertEqual(result["steps"]["dependent"]["blockedBy"],["first"])
        self.assertEqual(result["steps"]["independent"]["exitCode"],0)

    def test_invocation_budget_is_shared(self):
        clock=self.clock
        result,worker=self.run_scenario(factory=Factory(clock,steps=lambda j,i:[(5,answer(j))]),max_seconds=32)
        self.assertEqual(result["exitCode"],3)
        self.assertLess(clock.t,32)
        self.assertGreater(len(worker.jobs),0)
        self.assertLess(len(worker.jobs),6)
        self.assertEqual(self.run_scenario()[0]["exitCode"],0)

    def test_gate_admission_precedes_every_worker(self):
        later=sample(schedule={"windows":[{"start":"00:01","end":"00:03"}]})
        s,worker=self.run_scenario(later)
        self.assertEqual((s["exitCode"],worker.launches),(3,0))
        s,worker=self.run_scenario(later,wait=True)
        self.assertGreaterEqual(self.clock.t,60)
        self.assertEqual((s["exitCode"],len(worker.jobs)),(0,6))

    def test_pause_resume_and_plan_changes(self):
        def steps(j,i):
            header=load(self.root/"plan.json")
            save(self.root/"pause",{"pause":header["plan"]["id"]})
            return [(0.01,answer(j))]
        s,w=self.run_scenario(factory=Factory(self.clock,steps=steps))
        self.assertEqual((s["exitCode"],len(w.jobs)),(3,1))
        self.assertEqual(self.run_scenario()[1].launches,0)
        self.assertEqual(self.run_scenario(resume=True)[0]["exitCode"],0)
        with self.assertRaises(Invalid):
            self.run_scenario(sample(name="different"))

    def test_missing_browser_does_not_cancel_other_steps(self):
        def start(i):
            return [(0.05,{"type":"error","message":"not installed"} if i==1 else ready())]
        s,w=self.run_scenario(factory=Factory(self.clock,initialization=start))
        self.assertEqual(s["exitCode"],1)
        self.assertEqual(s["steps"]["independent"]["accepted"],2)
        self.assertEqual(len(w.jobs),2)
        self.assertEqual(self.run_scenario()[0]["accepted"],6)

    def test_comparison_is_evaluated(self):
        spec=sample(steps=[{"id":"a","profile":raw()},{"id":"b","profile":raw(),"compareWith":"a"}])
        result,worker=self.run_scenario(spec)
        self.assertEqual(result["comparisons"]["b"]["paired"],2)
        self.assertEqual(result["exitCode"],0)
        data=load(self.root/"suite.json")
        data["summary"]["accepted"]=0
        data.pop("sha256")
        data["sha256"]=sha(data)
        with self.assertRaises(Invalid):
            verify_bundle(data)

    def test_reject_ambiguous_gates(self):
        for fault in ({"after":["other"]},{"compareWith":"unknown"},{"profile":"../outside"},{"id":"../unsafe"}):
            with self.assertRaises(Invalid):
                prepare(sample(steps=[{"id":"a","profile":raw(),**fault}]))

    def test_embedded_suites(self):
        self.assertEqual(preview(*prepare(read_suite("portability")))["total"],16)
        self.assertEqual(preview(*prepare(read_suite("pilot")))["total"],51)
        self.assertGreater(preview(*prepare(read_suite("window")))["total"],30)

    def test_wait_does_not_expire_another_step(self):
        later = raw(schedule={"notBefore":"2026-12-15T00:02:00Z"})
        now = raw(schedule={"until":"2026-12-15T00:01:00Z"})
        result,worker = self.run_scenario(sample(steps=[{"id":"a","profile":later},
            {"id":"b","profile":now}]),wait=True,max_seconds=180)
        self.assertEqual((result["exitCode"],result["accepted"],len(worker.jobs)),(0,4,4))
        self.assertGreaterEqual(self.clock.t,120)

    def test_expiring_step_takes_precedence(self):
        early = raw(schedule={"until":"2026-12-15T00:00:28Z"})
        result,_ = self.run_scenario(sample(steps=[{"id":"a","profile":raw()},
            {"id":"b","profile":early}]),factory=Factory(self.clock,steps=lambda j,i:[(4,answer(j))]))
        self.assertEqual(result["accepted"],4)

    def test_inventory_cost_is_included_in_budget(self):
        from plans import catalog
        header,plans = prepare(sample())
        data = catalog.inventory()
        def delayed():
            self.clock.wait(30)
            return data
        factory = Factory(self.clock)
        with patch("lab.suite.catalog.inventory",delayed):
            s = execute(self.root,header,plans,clock=self.clock,launch=factory,max_seconds=27)
        self.assertEqual((s["exitCode"],factory.launches),(3,0))

    def test_no_fitting_window_is_visible_at_preparation(self):
        profile = raw(schedule={"until":"2026-12-15T00:00:20Z"})
        step = preview(*prepare(sample(steps=[{"id":"a","profile":profile}])),
                       now=self.clock.wall())["steps"][0]
        self.assertTrue(step["slot"]["open"])
        self.assertEqual(step["admission"]["noFittingWindow"],2)
        self.assertIsNone(step["admission"]["firstFittingSlot"])

    def test_child_cannot_be_controlled_independently(self):
        import bench
        self.run_scenario(max_jobs=1)
        directory = self.root / "steps" / "first"
        with self.assertRaisesRegex(Invalid,"suite"):
            bench.main(["pause",str(directory)])
        with self.assertRaisesRegex(Invalid,"suite"):
            bench.main(["run","smoke","--out",str(directory)])

    def test_missing_or_reused_step_rejected_before_launch(self):
        self.run_scenario(max_jobs=1)
        source = self.root/"steps"/"first"
        copy = self.root/"steps"/"dependent"
        shutil.copytree(source,copy)
        factory = Factory(self.clock)
        with self.assertRaises(Invalid):
            self.run_scenario(factory=factory)
        source.rename(self.root/"saved")
        with self.assertRaises(Invalid):
            self.run_scenario(factory=factory)
        self.assertEqual(factory.launches,0)

    def test_parent_pins_previous_journal_prefix(self):
        self.run_scenario(max_jobs=1)
        folder = self.root/"steps"/"first"
        (folder/"summary.json").rename(self.root/"saved-summary.json")
        events = folder/"events.jsonl"
        events.write_bytes(b"".join(events.read_bytes().splitlines(True)[:-1]))
        with self.assertRaisesRegex(Invalid,"truncated"):
            self.run_scenario()

    def test_cannot_multiply_a_proof(self):
        self.run_scenario()
        previous = load(self.root/"suite.json")
        reports = previous["reports"]
        forged = deepcopy(reports["first"])
        forged["partition"]["parent"] = reports["dependent"]["partition"]["parent"]
        forged.pop("sha256")
        forged["sha256"] = sha(forged)
        reports["dependent"] = forged
        with self.assertRaisesRegex(Invalid,"reused"):
            verify_bundle(bundle(previous["plan"],reports))

    def test_incomplete_comparison_stays_pending(self):
        profile = sample(steps=[{"id":"a","profile":raw()},
                                {"id":"b","profile":raw(),"compareWith":"a"}])
        s,_ = self.run_scenario(profile,max_jobs=3)
        b = s["comparisons"]["b"]
        self.assertEqual((b["state"],b["paired"],b["issues"],s["exitCode"]),("pending",0,{},3))
        self.assertEqual(self.run_scenario(profile)[0]["exitCode"],0)

    def test_second_execution_of_same_plan_is_not_interchangeable(self):
        self.run_scenario()
        a = load(self.root / "suite.json")
        self.root = self.root / "repeat"
        self.run_scenario()
        b = load(self.root / "suite.json")
        self.assertEqual(a["plan"], b["plan"])
        self.assertNotEqual(a["summary"]["campaign"], b["summary"]["campaign"])
        a["reports"]["independent"] = b["reports"]["independent"]
        with self.assertRaises(Invalid):
            bundle(a["plan"],a["reports"])

    def test_last_durable_result_republishes_before_following_step(self):
        def unexpected_shutdown(event):
            if event.get("done")==2:
                raise RuntimeError("interrupt after final result")
        with self.assertRaises(RuntimeError):
            self.run_scenario(notify=unexpected_shutdown)
        first = self.root/"steps"/"first"
        self.assertFalse((first/"diagnostic.json").exists())
        s,w=self.run_scenario()
        self.assertEqual((s["exitCode"],w.launches,len(w.jobs)),(0,2,4))
        self.assertEqual(s["steps"]["first"]["reason"],"finished")
        self.assertTrue(all((first/name).exists() for name in ("diagnostic.json","summary.json","bilan.md")))

    def test_deferred_baseline_does_not_open_chain(self):
        profile=sample(steps=[{"id":"a","profile":raw(schedule={"notBefore":"2026-12-15T00:02Z"})},
                              {"id":"b","profile":raw(),"compareWith":"a"},
                              {"id":"c","profile":raw(),"compareWith":"b"},
                              {"id":"d","profile":raw(),"after":["c"]}])
        s,w=self.run_scenario(profile)
        self.assertEqual((s["exitCode"],len(w.jobs),s["steps"]["d"]["blockedBy"]),(3,4,["c"]))
        self.assertEqual(self.run_scenario(profile,wait=True)[0]["exitCode"],0)

    def test_step_yields_between_jobs_to_urgent_opening(self):
        short = raw(schedule={"notBefore":"2026-12-15T00:00:10Z","until":"2026-12-15T00:00:42Z"})
        # Six seconds per ordinary job fit before the urgent step's last
        # possible start. Its dispatch still takes precedence once open.
        ordinary = raw(repeat=3)
        ordinary["limits"]["caseSeconds"]=6
        profile=sample(steps=[{"id":"long","profile":ordinary},{"id":"short","profile":short}])
        s,w=self.run_scenario(profile,wait=True,max_seconds=120,
                factory=Factory(self.clock,steps=lambda j,i:[(5,answer(j))]))
        self.assertEqual((s["exitCode"],s["accepted"],w.launches),(0,8,3))

    def test_urgent_reservation_allows_a_shorter_job(self):
        urgent=raw(schedule={"notBefore":"2026-12-15T00:00:10Z","until":"2026-12-15T00:00:38Z"},
                   select={"cases":["metadata.location-default-1mp"]})
        ordinary=raw(overrides={"file.hex":{"caseSeconds":3}})
        result,worker=self.run_scenario(sample(steps=[{"id":"a","profile":ordinary},
                    {"id":"b","profile":urgent}]),wait=True,max_seconds=120)
        self.assertEqual((result["exitCode"],result["accepted"]),(0,3))
        self.assertEqual([j["row"]["config"] for j in worker.jobs],
                         ["file.hex","metadata.location","file.digest"])

    def test_no_wait_for_an_impossible_reservation(self):
        impossible=raw(schedule={"notBefore":"2026-12-15T00:00:10Z","until":"2026-12-15T00:00:24Z"})
        result,worker=self.run_scenario(sample(steps=[{"id":"a","profile":raw()},
                    {"id":"b","profile":impossible}]),wait=True,max_seconds=120)
        self.assertEqual((result["exitCode"],result["accepted"],worker.launches),(1,2,1))
        self.assertLess(self.clock.t,1)

    def test_expiring_tail_does_not_hide_the_next_admissible_window(self):
        self.clock=FakeClock("2026-12-15T00:00:50Z")
        # Ten seconds remain in the open window, but the next one admits the job.
        urgent=raw(select={"cases":["file.hex-default-1mp"]},
                   schedule={"windows":[{"start":"00:00","end":"00:01"},
                                        {"start":"00:02","end":"00:04"}],
                             "until":"2026-12-15T00:04Z"})
        ordinary=raw(select={"cases":["file.digest-default-1mp"]})
        for profile,seconds in ((urgent,100),(ordinary,220)):
            profile["limits"].update(caseSeconds=seconds,contactSeconds=360,stallSeconds=0)
        def replies(job,index):
            return [(200 if job["row"]["config"]=="file.digest" else 1,answer(job))]
        result,worker=self.run_scenario(sample(steps=[{"id":"a","profile":ordinary},
                    {"id":"b","profile":urgent}]),wait=True,max_seconds=360,
                    factory=Factory(self.clock,steps=replies))
        self.assertEqual((result["exitCode"],worker.launches,result["accepted"]),(0,2,2))
        self.assertEqual([j["row"]["config"] for j in worker.jobs],["file.hex","file.digest"])
        self.assertGreaterEqual(self.clock.t,271)

    def test_rearm_after_clock_jumps_beyond_window(self):
        class Leap(FakeClock):
            def wall(self):
                return super().wall() + (61 if self.t >= .1 else 0)
        self.clock=Leap()
        limits=raw(schedule={"windows":[{"start":"00:00","end":"00:01"},
                                         {"start":"00:02","end":"00:03"}]})
        s,w=self.run_scenario(sample(steps=[{"id":"jump","profile":limits}]),wait=True,max_seconds=180,
                factory=Factory(self.clock,steps=lambda j,i:[(.1,answer(j))]))
        self.assertEqual((s["exitCode"],len(w.jobs),s["accepted"]),(0,3,2))
        self.assertGreater(self.clock.t,59)

    def test_rearm_if_wall_clock_jumps_after_ready_before_first_dispatch(self):
        profile=raw(select={"cases":["file.hex-default-1mp"]},
                    schedule={"windows":[{"start":"00:00","end":"00:01"},
                                         {"start":"00:02","end":"00:03"}],
                              "until":"2026-12-15T00:03Z"})
        def jump(event):
            if event.get("session")==1:
                self.clock.epoch+=61
        dispatched=[]
        def replies(job,index):
            dispatched.append(self.clock.wall())
            return [(0.1,answer(job))]
        opened=self.clock.wall()
        result,worker=self.run_scenario(sample(steps=[{"id":"jump","profile":profile}]),
                    wait=True,max_seconds=180,notify=jump,factory=Factory(self.clock,steps=replies))
        self.assertEqual((result["exitCode"],worker.launches,result["accepted"]),(0,2,1))
        self.assertEqual(len(dispatched),1)
        self.assertTrue(opened+120 <= dispatched[0] < opened+180)

    def test_empty_expected_digest_cannot_disable_lock(self):
        import bench
        for args in (["suite","pilot"],["run","smoke"]):
            with self.assertRaisesRegex(Invalid,"changed"):
                bench.main(args+["--out",str(self.root),"--expect-plan",""])
            self.assertFalse((self.root/"plan.json").exists())

    def test_comparison_divergence_closes_downstream_gate(self):
        def step(job,i):
            return [(0.01,answer(job,fingerprint=sha("changed") if i>2 else None))]
        profile = sample(steps=[{"id":"a","profile":raw()},
                                {"id":"b","profile":raw(),"compareWith":"a"},
                                {"id":"c","profile":raw(),"after":["b"]}])
        s,w = self.run_scenario(profile,factory=Factory(self.clock,steps=step))
        self.assertEqual((s["exitCode"],s["steps"]["b"]["reason"],len(w.jobs)),(2,"comparison-failed",4))
        self.assertEqual(s["steps"]["c"]["blockedBy"],["b"])

    def test_invalid_falsy_targets_are_rejected(self):
        for value in (False,0,None,[],"",{}):
            with self.assertRaises(Invalid):
                prepare(sample(steps=[{"id":"a","profile":raw(),"target":value}]))

    def test_worker_shutdown_failure_cannot_disappear_on_resume(self):
        class BadCleanup(Factory):
            @contextmanager
            def __call__(self,target,inputs):
                with super().__call__(target,inputs) as process:
                    yield process
                raise subprocess.TimeoutExpired("worker",3)
        profile=sample(steps=[{"id":"a","profile":raw()},{"id":"b","profile":raw(),"after":["a"]}])
        s,w=self.run_scenario(profile,factory=BadCleanup(self.clock))
        self.assertEqual((s["exitCode"],s["steps"]["a"]["reason"],w.launches),(1,"shutdown-failed",1))
        s,w=self.run_scenario(profile)
        self.assertEqual((s["exitCode"],w.launches,s["steps"]["b"]["blockedBy"]),(1,0,["a"]))
