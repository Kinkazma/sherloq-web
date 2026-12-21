"""A clean worker only receives a resource order. Test without a browser or source credentials."""
from __future__ import annotations

from contextlib import redirect_stdout,redirect_stderr
from io import StringIO
import os
from unittest.mock import patch

from capture.selection import digest
from lab.codec import Invalid,decode,encode
from . import worker
from .test_field import OrderFixture


class WorkerTests(OrderFixture):
    def setUp(self):
        super().setUp()
        self.file("order/assets.json",encode(self.record))
        self.file("order/scope.json",encode(self.order))
        self.assets=self.file("staged/app.js").parent
        self.base=[str(self.root/"order"),"--expect",self.order["sha256"],"--station","3"*32]

    def arguments(self,*options):
        return worker.options(["run",*self.base,"--assets",str(self.assets),"--out",str(self.root/"steps"),*options])

    def test_no_survey_packet_or_assets_needed_for_scheduling(self):
        first=worker.invoke(worker.options(["plan",*self.base]))
        self.assertEqual((first["exitCode"],first["requested"],first["productCalls"]),(0,61,0))
        self.assertEqual(first["basePlan"],first["calendarPlan"])
        self.assertNotEqual(first["calendarPlan"],first["plan"])
        schedule=["--window","19:00-03:00","--timezone","Europe/Paris"]
        second=worker.invoke(worker.options(["plan",*self.base,*schedule]))
        self.assertEqual(first["selectionSha256"],second["selectionSha256"])
        self.assertNotEqual(first["plan"],second["plan"])
        args=self.arguments(*schedule,"--expect-plan",second["plan"])
        doc,obj,record=worker.programme(args)
        self.assertEqual(doc["plan"],second["plan"])
        self.assertTrue(all(p.profile["schedule"]["timezone"]=="Europe/Paris" for p in obj.plans.values()))
        self.assertFalse((self.root/"steps").exists())
        self.assertEqual(record,self.record)

    def test_orders_with_identical_requests_cannot_resume_each_other(self):
        opts=self.arguments()
        a,first,_=worker.programme(opts)
        other=dict(self.record,access="b"*64)
        other["sha256"]=digest(other)
        order=dict(self.order,assets=other["sha256"])
        order["sha256"]=digest(order)
        self.file("order/assets.json",encode(other))
        self.file("order/scope.json",encode(order))
        opts=self.arguments()
        opts.expect=order["sha256"]
        b,second,_=worker.programme(opts)
        self.assertEqual(a["selectionSha256"],b["selectionSha256"])
        self.assertEqual(a["basePlan"],b["basePlan"])
        self.assertNotEqual(a["plan"],b["plan"])
        self.assertEqual(first.header["collection"]["resourceOrder"],a["order"])
        self.assertEqual(second.header["collection"]["assetSet"],other["sha256"])
        # A future window provides a real durable prefix without opening any browser.
        original=self.arguments("--not-before","2099-01-01T00:00:00Z")
        self.file("order/assets.json",encode(self.record))
        self.file("order/scope.json",encode(self.order))
        _,last,_=worker.programme(original)
        self.assertEqual(last.execute()["exitCode"],3)
        self.file("order/assets.json",encode(other))
        self.file("order/scope.json",encode(order))
        mismatch=self.arguments("--not-before","2099-01-01T00:00:00Z")
        mismatch.expect=order["sha256"]
        _,next_one,_=worker.programme(mismatch)
        with self.assertRaises(Invalid):
            next_one.execute()

    def test_binding_fails_before_a_browser_can_start(self):
        with patch.object(worker.collect,"recording",side_effect=AssertionError("Unbound run")):
            for args in (self.arguments("--expect-plan","4"*64),self.arguments("--timezone","UTC"),
                         *[self.arguments(k,"") for k in ("--timezone","--window","--until","--not-before")]):
                self.assertEqual(worker.invoke(args)["phase"],"order")
            args=self.arguments()
            args.expect="4"*64
            self.assertEqual(worker.invoke(args)["phase"],"order")
            with patch.dict(os.environ,SHERLOQ_INPUTS="external"):
                self.assertEqual(worker.invoke(self.arguments())["phase"],"order")
            self.assertEqual(worker.invoke(self.arguments())["phase"],"before")

    def test_work_and_return_cannot_write_into_resources_or_order(self):
        for name in (self.assets,self.root/"order",self.root):
            for key in ("--out","--return-file"):
                p=(name/"new.json") if name!=self.root else name
                with self.subTest(p=p,key=key),self.assertRaises(Invalid):
                    worker.destinations(self.arguments(key,str(p)))
        for key in ("plan.json","orders.json","progress.json","steps/test/new.json","result.json.gz"):
            with self.subTest(key=key),self.assertRaises(Invalid):
                worker.destinations(self.arguments("--return-file",str(self.root/"steps"/key)))

    def test_only_the_provisioned_tree_is_exposed_and_any_old_environment_is_restored(self):
        args=self.arguments("--max-seconds","27","--max-space-mib","42","--max-jobs","3","--wait")
        def record(options,obj):
            self.assertEqual(os.environ["SHERLOQ_ASSETS"],str(self.assets))
            self.assertEqual((options.max_seconds,options.max_space_mib,options.max_jobs,options.wait),(27,42,3,True))
            self.assertEqual(obj.header["id"],options.expect_plan)
            return dict(exitCode=3,pending=58,journalOnly=True)
        with patch.dict(os.environ,SHERLOQ_ASSETS="old"),patch.object(worker.field,"verify_tree",
                return_value="b"*64) as check,patch.object(worker.collect,"recording",side_effect=record):
            result=worker.invoke(args)
            self.assertEqual(os.environ["SHERLOQ_ASSETS"],"old")
            self.assertEqual(check.call_count,2)
        self.assertEqual(result["exitCode"],3)
        self.assertTrue(result["recording"]["journalOnly"])

    def test_no_global_limit_needed_and_a_changed_tree_does_not_erase_the_return(self):
        args=self.arguments()
        self.assertEqual((args.max_seconds,args.max_bytes,args.max_space_mib,args.max_jobs),(0,None,None,0))
        body=dict(exitCode=0,packet={"sha256":"7"*64})
        with patch.object(worker.field,"verify_tree",side_effect=["b"*64,"a"*64]),\
             patch.object(worker.collect,"recording",return_value=dict(body,file="sensitive.json.gz")):
            result=worker.invoke(args)
        self.assertEqual((result["exitCode"],result["phase"]),(1,"after"))
        self.assertEqual(result["recording"],body)
        self.assertEqual(result["resourceIncident"]["exception"],"Invalid")

    def test_first_and_second_incidents_both_survive_without_raw_paths(self):
        secret="/private/documents/DO_NOT_EXPOSE"
        with patch.object(worker.field,"verify_tree",side_effect=["b"*64,OSError(2,secret)]),\
             patch.object(worker.collect,"recording",side_effect=Invalid(secret)):
            result=worker.invoke(self.arguments())
        self.assertEqual((result["exitCode"],result["phase"]),(1,"recording"))
        self.assertEqual(result["incident"]["exception"],"Invalid")
        self.assertEqual(result["resourceIncident"]["errno"],2)
        self.assertNotIn(secret,encode(result).decode())

    def test_cli_writes_one_sealed_json_without_reading_work(self):
        out=StringIO()
        with redirect_stdout(out):
            self.assertEqual(worker.main(["plan",*self.base]),0)
        data=decode(out.getvalue())
        self.assertEqual(digest(data),data["sha256"])
        with self.assertRaises(SystemExit),redirect_stderr(StringIO()):
            worker.options(["plan",*self.base,"--target","webkit"])
