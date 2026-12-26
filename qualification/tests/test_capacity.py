from pathlib import Path
import tempfile
from unittest import TestCase
from unittest.mock import patch
from bench import main, read_profile
from lab.calendar import instant
from lab.capacity import capacity
from lab.codec import Invalid, ROOT, load, save, sha
from lab.report import merge
from lab.runtime import Fault
from lab.suite import execute, prepare
from tests.support import Factory, FakeClock, answer, raw, make, ready, simulate


START = instant("2026-12-15T00:00:00Z")


class Horizons(TestCase):
    def test_wait_and_reserve_real_time(self):
        plan = make(schedule={"notBefore":"2026-12-15T00:00:10Z"})
        d = capacity(plan,start=START,duration=56,assumed=2)
        a,b = d["scenarios"]
        self.assertEqual([x["jobsWithinHorizon"] for x in (a,b)],[2,2])
        self.assertEqual([x["elapsedToLastReleaseSeconds"] for x in (a,b)],[56,20])
        self.assertEqual(d["observedTasks"],0)

    def test_admit_ceiling_even_for_optimistic_assumption(self):
        p = make()
        for duration,expected in [(25,0),(26,1),(27,2)]:
            doc=capacity(p,start=START,duration=duration,assumed=1)
            self.assertEqual(doc["scenarios"][1]["jobsWithinHorizon"],expected)

    def test_use_short_jobs_as_a_window_closes(self):
        p=make(overrides={"file.hex":{"caseSeconds":2}})
        entry=capacity(p,start=START,duration=8)["scenarios"][0]
        self.assertEqual((entry["jobsWithinHorizon"],entry["estimatedWorkSeconds"]),(1,2))

    def test_no_launch_no_mixed_denominators(self):
        p=make(profile=read_profile("night"))
        with patch("subprocess.Popen",side_effect=AssertionError):
            doc=capacity(p,start=instant("2026-12-15T20:00:00+01:00"),duration=72000,
                         assumed=720,workers=[1,4,7])
        self.assertEqual(doc["executableByInputs"],92)
        self.assertEqual(sum(doc["blocked"].values()),9)
        self.assertEqual([s["jobsWithinHorizon"] for s in doc["scenarios"]],[13,38,46,92,79,92])
        for row in doc["scenarios"]:
            self.assertEqual(row["jobsWithinHorizon"]+row["remainingExecutable"],92)
            self.assertLessEqual(row["elapsedToLastReleaseSeconds"],72000)
            self.assertGreaterEqual(row["totalWorkerSpanSeconds"],row["elapsedToLastReleaseSeconds"])

    def test_session_and_invocation_caps(self):
        p=raw(repeat=3)
        p["limits"].update(maxCases=3,jobsPerSession=2,stopAfterSeconds=500)
        row=capacity(make(profile=p),start=START,duration=500)["scenarios"][0]
        self.assertEqual((row["jobsWithinHorizon"],row["sessions"],row["elapsedToLastReleaseSeconds"]),(3,2,72))
        self.assertEqual(row["lanes"][0]["reason"],"case-limit")

    def test_no_oversubscription_or_duplicate_scenarios(self):
        for workers in ([], [0], [1,1], [3], [True]):
            with self.assertRaises(Invalid):
                capacity(make(),start=START,duration=100,workers=workers)
        with self.assertRaises(Invalid):
            capacity(make(),start=START,duration=3600*24*15)


class HistoricalHorizons(TestCase):
    """Verified protocol simulations only. All timestamps come from a fake clock."""
    def setUp(self):
        manager=tempfile.TemporaryDirectory(dir=ROOT/"tests")
        self.addCleanup(manager.cleanup)
        self.root=Path(manager.name)
        self.plan=make(select={"cases":["file.hex-default-1mp"]},repeat=4)
        self.index=0

    def diagnostic(self, times=(3,.5,1.5,4), *, plan=None, steps=None, **options):
        self.index+=1
        directory=self.root/str(self.index)
        steps=steps or (lambda job,i:[(times[i-1],answer(job))])
        simulate(directory,plan=plan or self.plan,steps=steps,**options)
        return directory/"diagnostic.json"

    def estimate(self,*files,plan=None,duration=180,**options):
        with patch("subprocess.Popen",side_effect=AssertionError):
            doc=capacity(plan or self.plan,start=START,duration=duration,history=files,**options)
        self.assertEqual(doc["sha256"],sha({k:v for k,v in doc.items() if k!="sha256"}))
        return doc

    def test_serial_reference_uses_phase_and_tail_without_changing_parallel_scenarios(self):
        p=make(repeat=2)
        file=self.diagnostic(plan=p)
        prior=capacity(p,start=START,duration=180,workers=[2],assumed=2)
        doc=self.estimate(file,plan=p,workers=[2],assumed=2)
        self.assertEqual(doc["scenarios"][:2],prior["scenarios"])
        self.assertEqual([x["workers"] for x in doc["scenarios"]],[2,2,1,1])
        self.assertEqual(doc["observedTasks"],4)
        self.assertEqual(doc["history"]["workloads"],2)
        self.assertNotIn(str(file),str(doc))

    def test_dispersion_first_job_and_singletons(self):
        file=self.diagnostic()
        doc=self.estimate(file)
        ceiling,center,upper=doc["scenarios"]
        self.assertEqual([x["estimatedWorkSeconds"] for x in (ceiling,center,upper)],[80,7.5,32])
        self.assertEqual(center["elapsedToLastReleaseSeconds"],13.5)
        self.assertEqual(center["lanes"][0]["costSources"],{"single":1,"repeated":3})
        self.assertEqual(upper["lanes"][0]["costSources"],{"limited":1,"repeated":3})
        sample=doc["history"]["strata"][0]
        self.assertEqual(sample["sessionFirst"]["n"],1)
        self.assertEqual(sample["subsequent"],dict(n=3,min=.5,median=1.5,p95=4,max=4,sum=6))
        for duration,count in [(25,0),(26,1),(29,2),(31,3)]:
            window=self.estimate(file,duration=duration)
            self.assertEqual(window["scenarios"][1]["jobsWithinHorizon"],count)

    def test_session_reopens_on_first_case_cost(self):
        file=self.diagnostic()
        spec=raw(select={"cases":["file.hex-default-1mp"]},repeat=4)
        spec["limits"]["jobsPerSession"]=1
        center=self.estimate(file,plan=make(profile=spec))["scenarios"][1]
        self.assertEqual((center["sessions"],center["estimatedWorkSeconds"],
                          center["elapsedToLastReleaseSeconds"]),(4,12,36))

    def test_subsecond_charges_do_not_move_a_boundary(self):
        file=self.diagnostic(times=(.2,)*4)
        p=make(select={"cases":["file.hex-default-1mp"]},repeat=6)
        center=self.estimate(file,plan=p,duration=27)["scenarios"][1]
        self.assertEqual((center["jobsWithinHorizon"],center["estimatedWorkSeconds"]),(6,1.2))
        delayed=make(select={"cases":["file.hex-default-1mp"]},repeat=6,
                     schedule={"notBefore":"2026-12-15T00:00:10Z"})
        shifted=self.estimate(file,plan=delayed,duration=37)["scenarios"][1]
        self.assertEqual((shifted["jobsWithinHorizon"],shifted["elapsedToLastReleaseSeconds"]),(6,17.2))

    def test_distinct_workloads_and_assumptions(self):
        file=self.diagnostic()
        for plan in [make(select={"cases":["file.hex-default-10mp"]}),
                     make(select={"cases":["file.hex-default-1mp"]},modes=["auto"]),
                     make(select={"cases":["file.hex-default-1mp"]},series=[12,15])]:
            document=self.estimate(file,plan=plan,assumed=2)
            self.assertEqual(document["observedTasks"],0)
            self.assertEqual(document["history"]["ignored"]["other-workload"],4)
            center,upper=document["scenarios"][-2:]
            self.assertEqual(center["lanes"][0]["costSources"],{"assumed":1})
            self.assertEqual((center["estimatedWorkSeconds"],upper["estimatedWorkSeconds"]),(2,20))

    def test_multiple_devices_require_explicit_selection(self):
        a=self.diagnostic()
        b=self.diagnostic(times=(1,1,1,1),initialization=lambda i:[(.01,ready(version="another"))])
        with self.assertRaisesRegex(Invalid,"Multiple eligible devices"):
            self.estimate(a,b)
        device=load(b)["device"]["id"]
        d=self.estimate(a,b,device=device)
        self.assertEqual(d["history"]["device"],device)
        self.assertEqual(d["scenarios"][1]["estimatedWorkSeconds"],4)
        self.assertEqual(d["history"]["ignored"]["different-or-missing-device"],4)
        for args in [((),device),((a,),device),((b,),"fake")]:
            with self.assertRaises(Invalid):
                self.estimate(*args[0],device=args[1])
        stale=make()
        stale.header["harness"]=sha("another-harness")
        with self.assertRaisesRegex(Invalid,"No history"):
            self.estimate(a,plan=stale)
        with self.assertRaisesRegex(Invalid,"No history"):
            self.estimate(a,plan=make(target="webkit"))

    def test_duplicate_documents_shards_and_conflicting_attempts(self):
        file=self.diagnostic()
        original=load(file)
        collection=self.root/"collection.json"
        save(collection,merge([original]))
        doc=self.estimate(file,collection,file)
        self.assertEqual(doc["observedTasks"],4)
        self.assertEqual(doc["history"]["ignored"],{"duplicate-document":1,"duplicate-record":4})
        other=self.diagnostic(times=(2,2,2,2))
        data=load(other)
        data["records"][0]["attempts"][0]["attempt"]=original["records"][0]["attempts"][0]["attempt"]
        data["sha256"]=sha({k:v for k,v in data.items() if k!="sha256"})
        save(other,data)
        with self.assertRaisesRegex(Invalid,"conflicting historical attempts"):
            self.estimate(file,other)

    def test_no_survivorship_when_a_case_retried_or_failed(self):
        def replay(job,i):
            if i==1:
                return [(.35,Fault("CRASHED","test",retry=True))]
            return [(.25,answer(job))]
        def failure(job,i):
            reply=answer(job)
            if i==2:
                reply["result"]["results"][0].update(functional="failed",error={"code":"SIMULATED"})
            return [(.25,reply)]
        for steps,extra,reason in [(replay,1,"restarted"),(failure,0,"not-clean")]:
            doc=self.estimate(self.diagnostic(steps=steps),assumed=1)
            self.assertEqual(doc["observedTasks"],0)
            self.assertEqual(doc["history"]["extraAttempts"],extra)
            self.assertIn(reason,doc["history"]["strata"][0]["held"])
            for entry in doc["scenarios"][-2:]:
                self.assertEqual(entry["estimatedWorkSeconds"],80)
                self.assertEqual(entry["lanes"][0]["costSources"],{"held":4})

    def test_inconsistent_clock_or_source_cannot_improve_capacity(self):
        def drift(job,i):
            return [(.5,answer(job,fingerprint=sha(str(i))))]
        for file in [self.diagnostic(times=(.001,1,1,1)),self.diagnostic(steps=drift)]:
            doc=self.estimate(file)
            self.assertEqual(doc["history"]["heldWorkloads"],1)
            self.assertEqual(doc["scenarios"][1]["estimatedWorkSeconds"],80)

    def test_limit_cannot_turn_a_long_case_into_an_optimistic_estimate(self):
        file=self.diagnostic()
        spec=raw(select={"cases":["file.hex-default-1mp"]},repeat=4)
        spec["limits"]["caseSeconds"]=3
        doc=self.estimate(file,plan=make(profile=spec),assumed=1)
        for scenario in doc["scenarios"][-2:]:
            self.assertEqual(scenario["estimatedWorkSeconds"],12)
            self.assertEqual(scenario["lanes"][0]["costSources"],{"limited":4})

    def test_missing_domain_or_model_is_not_comparable(self):
        for key in ("domainSha256","modelRequired"):
            def missing(job,i):
                reply=answer(job)
                reply["result"]["results"][0]["outputs"][0][key]=(key=="modelRequired")
                return [(.35,reply)]
            report=self.estimate(self.diagnostic(steps=missing))
            self.assertEqual(report["mode"],"hypothetical")
            self.assertEqual(report["history"]["heldWorkloads"],1)

    def test_failed_pair_cannot_teach_a_cost_despite_individual_successes(self):
        from tests.test_presentation import receipt
        plan=make(profile=read_profile("ela"))
        def incorrect(n,equalized,output,proof):
            if not equalized:
                proof["rgbSha256"]=sha("different")
        file=self.diagnostic(plan=plan,steps=lambda job,i:receipt(job,i,incorrect))
        doc=self.estimate(file,plan=plan)
        self.assertEqual(doc["history"]["statuses"],{"PASSED":8})
        self.assertEqual(doc["observedTasks"],0)
        self.assertTrue(all("unconfirmed-pair" in s["held"] for s in doc["history"]["strata"]))

    def test_invalid_or_tampered_history_is_not_an_estimate(self):
        file=self.diagnostic()
        data=load(file)
        data["records"][0]["spentSeconds"]=1
        save(file,data)
        with self.assertRaisesRegex(Invalid,"digest"):
            self.estimate(file)
        save(file,None)
        for path in [file,self.root,self.root/"missing.json"]:
            with self.assertRaises(Invalid):
                self.estimate(path)

    def test_suite_and_direct_step_do_not_duplicate_history(self):
        spec={"schema":"sherloq.suite/1","name":"serial","steps":[{"id":"one","profile":raw()}]}
        with patch("lab.plan.source_signature",return_value=sha("protocol-tests")):
            header,plans=prepare(spec)
        clock=FakeClock()
        factory=Factory(clock,steps=lambda job,i:[(.1,answer(job))])
        execute(self.root,header,plans,clock=clock,launch=factory)
        result=self.estimate(self.root/"suite.json",self.root/"steps/one/diagnostic.json",plan=make())
        self.assertEqual(result["observedTasks"],2)
        self.assertEqual(result["history"]["ignored"],{"duplicate-record":2})

    def test_cli_wiring_uses_verified_inputs_offline(self):
        path=self.root/"profile.json"
        save(path,raw())
        file=self.diagnostic(plan=make())
        device=load(file)["device"]["id"]
        with patch("lab.plan.source_signature",return_value=sha("protocol-tests")), \
                patch("subprocess.Popen",side_effect=AssertionError), patch("bench.emit") as output:
            code=main(["capacity",str(path),"--seconds","180","--at","2026-12-15T00:00:00Z",
                       "--history",str(file),"--history",str(file),"--device",device])
        self.assertEqual(code,0)
        self.assertEqual(output.call_args.args[0]["observedTasks"],2)
