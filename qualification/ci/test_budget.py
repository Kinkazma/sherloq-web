"""Clock and receipt integration, without a browser, service, photo read or result directory."""
from contextlib import redirect_stderr, redirect_stdout
from copy import deepcopy
from io import StringIO
from pathlib import Path
import unittest
from unittest.mock import Mock, patch

from ci import artifacts, budget
from ci.collect import Execution
from ci.roles import PHOTOS, SMOKE, inputs
from lab.codec import Invalid, ROOT, decode, encode, load, sha
from lab.journal import State
from lab.plan import compile_plan
from lab.report import snapshot
from lab.supervisor import Coordinator
from tests.support import Factory, FakeClock, answer, inventory, ready


class Budget(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.plans = {name:compile_plan(load(ROOT/"profiles"/(name+".json")),input_path=inputs(name),
                                    source=sha("clock-test")) for name in (SMOKE,PHOTOS)}
        cls.matrices = {name:artifacts.assignments(plan)[0] for name,plan in cls.plans.items()}

    def setUp(self):
        self.clock=FakeClock()
        self.start=budget.stamp(self.clock)
        self.plan=self.plans[SMOKE]

    def quote(self, elapsed, role=SMOKE, **kwargs):
        self.clock.t=elapsed
        plan=self.plans[role]
        matrix=self.matrices[role]
        return budget.quote(plan,(1,len(matrix["include"])),matrix,plan.fingerprint,
                            self.start,clock=self.clock,**kwargs)

    def test_exact_matrices_and_cumulative_ceiling(self):
        for role,total in ((SMOKE,3000),(PHOTOS,6000)):
            with self.subTest(role=role):
                doc=self.quote(20,role)
                self.assertEqual(doc["cumulativeJobCeilingSeconds"],total)
                self.assertEqual((doc["tasks"],doc["minimumSeconds"],doc["reservedSeconds"]),(2,115,538))
                self.assertEqual((doc["status"],doc["maxSeconds"],doc["exitCode"]),("reserved",600,0))
                self.assertNotIn("sample",encode(doc).decode())
                self.assertNotIn("inputs",encode(doc).decode())

    def test_partial_and_sensitive_boundaries(self):
        self.assertEqual(self.quote(680)["maxSeconds"],600)
        self.assertEqual(self.quote(742)["maxSeconds"],538)
        self.assertEqual(self.quote(742.001)["exitCode"],3)
        after=self.quote(960)
        self.assertEqual((after["availableSeconds"],after["status"],after["maxSeconds"]),(320,"refused",None))
        limited=self.quote(960,allow_partial=True)
        self.assertEqual((limited["maxSeconds"],limited["status"]),(320,"limited"))
        self.assertEqual(self.quote(1164,allow_partial=True)["maxSeconds"],116)
        self.assertIsNone(self.quote(1165,allow_partial=True)["maxSeconds"])
        self.assertEqual(self.quote(1279,pending_only_if_short=True)["maxSeconds"],1)
        self.assertIsNone(self.quote(1280,pending_only_if_short=True)["maxSeconds"])
        self.assertIsNone(self.quote(1501,allow_partial=True,pending_only_if_short=True)["maxSeconds"])

    def test_budget_decreases_with_preparation_and_saturates(self):
        decisions=[self.quote(t,PHOTOS,allow_partial=True,pending_only_if_short=True)
                   for t in (0,59,700.1,900,930.9,960,1100,1150,1164,1165,1180,1279,1280,2000)]
        grants=[v["maxSeconds"] or 0 for v in decisions]
        self.assertEqual(grants,sorted(grants,reverse=True))
        for d in decisions:
            n=d["maxSeconds"]
            if n is not None:
                self.assertGreater(n,0)
                self.assertLessEqual(n,d["matrixSeconds"])
                self.assertLessEqual(n+d["handoffSeconds"]+d["collectSeconds"],d["remainingSeconds"])

    def test_external_ceiling_and_reserves_are_separate_from_matrix(self):
        opts=dict(job_seconds=510,lead_seconds=50,collect_seconds=90,handoff_seconds=20,
                  allow_partial=True,pending_only_if_short=True)
        value=self.quote(170,**opts)
        self.assertEqual(value["remainingSeconds"],290)
        self.assertEqual(value["maxSeconds"],180)
        self.assertEqual(value["reservedSeconds"],538)
        self.assertEqual(value["cumulativeJobCeilingSeconds"],1020)
        self.assertIsNone(self.quote(350,**opts)["maxSeconds"])
        self.assertIsNone(self.quote(0,job_seconds=30,pending_only_if_short=True)["maxSeconds"])

    def test_dual_clocks_and_invalid_origins(self):
        self.assertEqual(budget._elapsed([50,10],[55,20]),10)
        self.assertEqual(budget._elapsed([50,10],[70.01,11]),21)
        for anchor in ([49,21],[70,10],[True,10],[0,float("nan")],[],None):
            with self.subTest(anchor=anchor), self.assertRaises(Invalid):
                budget._elapsed(anchor,[60,20])
        for option in (dict(job_seconds=0),dict(collect_seconds=0),dict(handoff_seconds=0),
                       dict(lead_seconds=-1),dict(lead_seconds=True),dict(wait=1)):
            with self.subTest(option=option),self.assertRaises(Invalid):
                self.quote(0,**option)

    def test_real_calendar_and_overridden_case_cost(self):
        raw=load(ROOT/"profiles/smoke.json")
        raw["overrides"]={"file.digest":dict(caseSeconds=20)}
        raw["schedule"]=dict(notBefore="2026-12-15T00:01:00Z",until="2026-12-15T00:03:00Z")
        plan=compile_plan(raw,source=sha("window"))
        def test(t,wait=True,jobs=None):
            return budget._window(plan,plan.jobs if jobs is None else jobs,self.clock.epoch+t,10,wait)
        self.assertEqual(test(0),(75,60,120))
        self.assertEqual(test(0,False),(75,60,"outside-window"))
        self.assertEqual(test(65),(75,0,105))
        self.assertEqual(test(95),(75,0,"closing-window"))
        self.assertEqual(test(108),(75,None,"no-fitting-window"))
        self.assertEqual(test(0,jobs=[]),(None,None,"no-active-task"))

    def test_changed_plan_shard_or_matrix_fails_closed(self):
        matrix=self.matrices[SMOKE]
        bad=deepcopy(matrix)
        bad["include"][1]["reservedSeconds"]=1
        for part,doc,expected in [((1,2),bad,self.plan.fingerprint),
                                  ((1,1),matrix,self.plan.fingerprint),
                                  ((1,2),matrix,sha("other"))]:
            with self.assertRaises(Invalid):
                budget.quote(self.plan,part,doc,expected,self.start,clock=self.clock)

    def run_virtual(self,seconds):
        jobs,scope=self.plan.shard(1,2)
        state=State(Path("unused"),self.plan,scope,jobs,clock=self.clock.wall)
        state.stream=Mock()
        state.stream.write.side_effect=len
        factory=Factory(self.clock,initialization=lambda _: [(44.5,ready())],
                        steps=lambda job,_: [(20,answer(job))])
        runner=Coordinator(state,inventory(),max_seconds=seconds,launch=factory,clock=self.clock)
        with patch("lab.journal.os.fsync"),patch.object(runner,"_disk_ok",return_value=True):
            code=runner.run()
        execution=Execution("21",1)
        doc=artifacts.project(snapshot(state),self.plan,execution,(1,2))
        artifacts.verify_part(doc,self.plan,execution,(1,2))
        self.assertEqual(doc["summary"]["exitCode"],code)
        return factory.launches,doc["summary"]

    def test_pending_receipt_without_worker_and_partial_real_admission(self):
        for elapsed,launches,pending in ((960,1,0),(1164,1,1),(1165,0,2)):
            with self.subTest(elapsed=elapsed):
                grant=self.quote(elapsed,allow_partial=True,pending_only_if_short=True)
                observed,summary=self.run_virtual(grant["maxSeconds"])
                self.assertEqual((observed,summary["pending"],summary["accepted"]),(launches,pending,2-pending))
                self.assertEqual(summary["exitCode"],3 if pending else 0)

    def test_cli_writes_only_a_safe_positive_integer_or_nothing(self):
        def invoke(*args):
            output,errors=StringIO(),StringIO()
            with redirect_stdout(output),redirect_stderr(errors),patch.object(
                    budget,"compile_plan",return_value=self.plan):
                code=budget.main(list(args),clock=self.clock)
            return code,output.getvalue(),errors.getvalue()
        start=invoke("start")[1].strip()
        self.assertEqual(decode(start),self.start)
        cmd=["check","--profile",SMOKE,"--started",start,"--shard","1/2",
             "--matrix",encode(self.matrices[SMOKE]).decode(),"--expect-plan",self.plan.fingerprint]
        self.clock.wait(960)
        self.assertEqual(invoke(*cmd,"--seconds-only")[:2],(3,""))
        self.assertEqual(invoke(*cmd,"--seconds-only","--allow-partial"),(0,"320\n",""))
        self.assertEqual(invoke(*cmd,"--seconds-only","--pending-only-if-short"),(0,"1\n",""))
        self.assertEqual(decode(invoke(*cmd)[1])["reason"],"matrix-short")
        for bad in (["--unknown","PRIVATE"],["--matrix","PRIVATE"],["--shard","PRIVATE"]):
            result=invoke(*cmd,"--seconds-only",*bad)
            self.assertEqual(result[:2],(1,""))
            self.assertNotIn("PRIVATE",result[2])


if __name__=="__main__":
    unittest.main()
