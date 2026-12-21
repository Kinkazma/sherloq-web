"""Limits apply to an invocation, independently of the recording's identity."""
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from lab.codec import Invalid
from tests.support import answer
from . import packet,test_packet
from .space import contents


class HumanUnits(unittest.TestCase):
    """Keep long decimal byte counts distinct from job counts and durations."""
    def test_plausible_limits_and_largest_exact_count(self):
        from .__main__ import arguments
        cmd=["run","field-sample","--out","work"]
        largest=2**53-1
        for value in (1,1_000_000_000,16_000_000_000,16*2**30,largest):
            args=arguments(cmd+["--max-bytes",str(value),"--min-free-mib","0"])
            self.assertEqual((args.max_bytes,args.max_space_mib,args.min_free_mib),(value,None,0))
        large_mib=largest//2**20
        options=arguments(cmd+["--max-space-mib",str(large_mib),"--min-free-mib",str(large_mib)])
        self.assertEqual((options.max_space_mib,options.min_free_mib),(large_mib,large_mib))
        self.assertIsNone(arguments(cmd).max_bytes)

    def test_reject_unsafe_values_before_opening_anything(self):
        from contextlib import redirect_stderr
        from io import StringIO
        from .__main__ import arguments
        invalid=[["--max-bytes","1","--max-space-mib","1"],["--max-bytes","0"],
                 ["--max-space-mib","0"],["--min-free-mib","-1"],["--max-jobs","16000000000"],
                 ["--max-seconds","16000000000"],["--max-bytes",str(2**53)],
                 ["--min-free-mib",str(2**33)],["--max-space-mib",str(2**33)]]
        for opt in ("--max-space-mib","--max-bytes","--min-free-mib"):
            invalid.extend([[opt,n] for n in ("1e3","2.5","00","1_000","+1")])
        for extra in invalid:
            with self.subTest(extra=extra),redirect_stderr(StringIO()),self.assertRaises(SystemExit) as caught:
                arguments(["run","field-sample","--out","work",*extra])
            self.assertEqual(caught.exception.code,2)

    def test_matrix_forwards_exact_budget_without_changing_the_order(self):
        from pathlib import Path
        from . import matrix
        from lab.codec import ROOT,load
        from tempfile import TemporaryDirectory
        with TemporaryDirectory() as tmp,patch("subprocess.Popen",side_effect=AssertionError("Unexpected launch")):
            spec=load(ROOT/"capture/matrix.example.json")
            spec["stations"]=spec["stations"][:1]
            summary,orders=matrix.prepare(spec)
            folder=Path(tmp)/"orders"
            matrix.publish(folder,summary,orders)
            a=orders["a"]
            command=["run",str(folder/"order-a.json"),"--station","a"*32,"--expect-order",
                     a["sha256"],"--out",str(Path(tmp)/"work"),"--min-free-mib","0"]
            for key,amount in [("max-bytes",16_000_000_000),("max-space-mib",16384)]:
                with patch.object(matrix.collect,"main",return_value=0) as send:
                    self.assertEqual(matrix.main([*command,"--"+key,str(amount)]),0)
                    forwarded=matrix.collect.arguments(send.call_args.args[0])
                self.assertEqual(getattr(forwarded,key.replace("-","_")),amount)
                self.assertEqual((forwarded.min_free_mib,forwarded.expect_plan),(0,a["plan"]))
            self.assertFalse((Path(tmp)/"work").exists())


class Limits(unittest.TestCase):
    def setUp(self):
        self.case=test_packet.Case()
        self.case.setUp()
        self.addCleanup(self.case.doCleanups)
        self.obj=self.case.program

    def test_optional_limits_independent(self):
        expected=self.obj.header["id"]
        for i,options in enumerate(({},dict(max_seconds=300),dict(max_bytes=1000000),
                                    dict(max_seconds=300,max_bytes=1000000,min_free_mib=0))):
            obj=self.case.build(str(i))
            report=obj.execute(**options)
            self.assertEqual((obj.header["id"],report["exitCode"]),(expected,0))
            returned=packet.collect(obj)
            self.assertEqual(packet.verify(returned)["pending"],0)
            for data in returned["stages"].values():
                self.assertEqual([e["status"] for e in data["events"] if e["kind"]=="end"],["RECORDED"])
            self.assertEqual(contents(obj.root),sum(p.stat().st_size for p in obj.root.rglob('*') if p.is_file()))

    def test_little_space_never_waits_or_loads(self):
        report=self.obj.execute(max_bytes=75,wait=True)
        self.assertEqual((report["reason"],report["exitCode"]),("space-limit",3))
        self.assertEqual(contents(self.obj.root),0)
        self.assertEqual(self.case.clock.t,0)
        with patch("capture.space.shutil.disk_usage",return_value=SimpleNamespace(free=2**20)):
            report=self.case.build().execute(min_free_mib=12,wait=True)
            self.assertEqual(report["reason"],"disk-guard")
            self.assertEqual(self.case.calls,[])
            self.assertEqual(self.case.build().execute(min_free_mib=0)["exitCode"],0)

    def test_resume_only_unfinished_stage(self):
        report=self.obj.execute(max_bytes=32000)
        self.assertEqual((report["reason"],len(self.case.calls)),("space-limit",1))
        doc=packet.collect(self.obj)
        self.assertEqual(packet.verify(doc)["pending"],1)
        self.assertLessEqual(contents(self.obj.root),32000)
        self.assertEqual(self.case.build().execute(max_bytes=90000)["exitCode"],0)
        current=packet.collect(self.obj)
        self.assertEqual(packet.verify(current)["attempts"],2)
        self.assertEqual(doc["stages"]["first"]["events"],current["stages"]["first"]["events"])

    def test_too_large_event_not_acknowledged_and_never_accepted(self):
        def large(message):
            fact=answer(message)
            fact["result"]["large"]="x"*60000
            return [fact]
        self.case.events=large
        result=self.obj.execute(max_bytes=47000)
        self.assertEqual((result["reason"],result["exitCode"]),("space-limit",3))
        self.assertLessEqual(contents(self.obj.root),47000)
        data=packet.collect(self.obj)
        self.assertEqual(packet.verify(data)["pending"],2)
        events=data["stages"]["first"]["events"]
        ends=[e for e in events if e["kind"]=="end"]
        self.assertEqual([(e["status"],e["error"]["code"],e["final"]) for e in ends],
                         [("INTERRUPTED","space-limit",False)])
        self.assertTrue(ends[0]["error"]["omittedBytes"]>60000)
        self.assertFalse(any(e["kind"]=="page-ack" for e in events))
        self.case.events=lambda m:[answer(m)]
        self.assertEqual(self.case.build().execute()["exitCode"],0)
        self.assertEqual(packet.verify(packet.collect(self.obj))["attempts"],3)

    def test_parent_closed_just_before_volume_guard(self):
        from .station import Recorder
        def permitted(driver):
            return not (driver.state.done and driver.state.device_samples and
                        "closed" in driver.state.device_samples[-1])
        with patch.object(Recorder,"_disk_ok",permitted):
            stopped=self.obj.execute()
            self.assertEqual((stopped["reason"],len(self.case.calls)),("disk-guard",1))
        prefix=packet.collect(self.obj)
        self.assertEqual(packet.verify(prefix)["pending"],1)
        self.assertEqual(self.case.build().execute()["exitCode"],0)
        doc=packet.collect(self.obj)
        old=prefix["stages"]["first"]["events"]
        new=doc["stages"]["first"]["events"]
        self.assertEqual((new[:-1],new[-1]["reason"]),(old,"finished"))
        self.assertEqual((packet.verify(doc)["pending"],len(self.case.calls)),(0,2))

    def test_deferred_package_and_existing_receipt(self):
        report=self.obj.execute()
        doc=packet.collect(self.obj)
        target=self.obj.root/"sample.json.gz"
        denied=packet.finish(doc,dict(report,space=dict(remainingBytes=10)),target)
        self.assertEqual((denied["exitCode"],denied["deferredReturn"]["sha256"]),(3,doc["sha256"]))
        self.assertFalse(target.exists())
        saved=packet.write(target,doc)
        with patch("capture.packet.shutil.disk_usage",side_effect=AssertionError("Unnecessary recheck")):
            self.assertEqual(packet.write(target,doc,remaining=0),saved)
        self.assertEqual(packet.read(target),doc)

    def test_no_follow_of_symlink(self):
        self.obj.root.mkdir()
        (self.obj.root/"unexpected").symlink_to(self.case.root)
        with self.assertRaises(Invalid):
            self.obj.execute(max_bytes=100000)
        self.assertEqual(self.case.calls,[])

    def test_existing_completed_program_needs_no_startup_headroom(self):
        size=41000
        path=self.obj.root/"return.json.gz"
        first=self.obj.execute(max_bytes=size)
        report=packet.finish(packet.collect(self.obj),first,path)
        self.assertEqual(report["exitCode"],0)
        self.assertEqual(report["space"]["remainingBytes"],size-contents(self.obj.root))
        self.assertLess(report["space"]["remainingBytes"],18432)
        again=self.case.build().execute(max_bytes=size)
        saved=packet.finish(packet.collect(self.obj),again,path)
        self.assertEqual(saved["exitCode"],0)
        self.assertEqual(saved["packet"],report["packet"])
        self.assertEqual(saved["space"]["remainingBytes"],size-contents(self.obj.root))
        self.assertEqual(len(self.case.calls),2)

    def test_plan_cannot_spend_the_reserved_bytes(self):
        with patch("capture.space.shutil.disk_usage",return_value=SimpleNamespace(free=2**20+5)):
            waiting=self.obj.execute(min_free_mib=1)
        self.assertEqual((waiting["exitCode"],waiting["reason"]),(3,"disk-guard"))
        self.assertEqual(contents(self.obj.root),0)

    def test_same_refused_invocation_does_not_grow_the_journal(self):
        measurements=[]
        for i in range(4):
            report=self.case.build().execute(max_seconds=1,max_bytes=100000)
            doc=packet.collect(self.obj)
            path=self.obj.root/("return-"+doc["sha256"][:20]+".json.gz")
            saved=packet.finish(doc,report,path)
            self.assertEqual((saved["exitCode"],saved["attempts"]),(3,0))
            measurements.append((doc["sha256"],contents(self.obj.root)))
        self.assertEqual(len(set(measurements)),1)
        self.assertFalse(self.case.calls)
        self.assertEqual(self.case.build().execute()["exitCode"],0)

    def test_intermediate_copies_are_opt_in_and_the_last_return_is_unique(self):
        from . import __main__ as collect
        from contextlib import redirect_stdout
        from io import StringIO
        from lab.codec import decode
        def invoke():
            buf=StringIO()
            with patch.object(collect,"program",return_value=self.case.build()),redirect_stdout(buf):
                rc=collect.main(["run","example","--out",str(self.obj.root),"--max-jobs","1"])
            return rc,decode(buf.getvalue())
        first,prefix=invoke()
        self.assertEqual((first,prefix["pending"],prefix["journalOnly"]),(3,1,True))
        self.assertEqual(prefix["sha256"],packet.recover(self.obj.root)["sha256"])
        self.assertFalse(list(self.obj.root.glob("*.gz")))
        final,out=invoke()
        self.assertEqual((final,out["pending"],out["attempts"]),(0,0,2))
        self.assertEqual(packet.read(self.obj.root/out["file"]),packet.recover(self.obj.root))
        self.assertEqual(invoke()[1]["packet"],out["packet"])
        self.assertEqual(len(list(self.obj.root.glob("*.gz"))),1)

    def test_negative_budget_refused_before_any_launch(self):
        for opt in (dict(min_free_mib=-1),dict(max_bytes=-1),dict(max_bytes=True)):
            with self.assertRaises(Invalid):
                self.obj.execute(**opt)
        self.assertFalse(self.case.calls)
