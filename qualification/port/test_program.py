"""Adversarial scheduling, evidence and power cuts. No browser, image or device."""
from __future__ import annotations

from contextlib import contextmanager
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import uuid

from lab.codec import Invalid,decode,encode,load,save,sha
from lab.suite import read_suite,verify_bundle
from port import program
from port.campaign import review
from port.test_port import Loop
from tests.support import raw,FakeClock


def unit(label,gate=(),*,schedule=None):
    spec=raw(name=label,select=dict(cases=["file.digest-default-1mp"]))
    spec["limits"].update(contactSeconds=18,stallSeconds=18)
    if schedule:
        spec["schedule"]=schedule
    v=dict(id=label,profile=spec)
    if gate:
        v["after"]=list(gate)
    return v


def suite(*steps):
    return dict(schema="sherloq.suite/1",name="protocol",steps=list(steps))


class Trials(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root=Path(tmp.name).resolve()
        self.clock=FakeClock()
        self.seen=[]
        self.delay={}
        self.serial=0
        guard=patch("subprocess.Popen",side_effect=AssertionError)
        guard.start()
        self.addCleanup(guard.stop)

    @contextmanager
    def launch(self,state,target,inputs,**kwargs):
        self.assertLess(self.serial,20)
        self.serial+=1
        name=state.plan.profile["name"]
        self.seen.append((name,self.clock.t))
        if state.plan.header["inputs"]:
            with program.local_page(state,target,inputs,**kwargs) as obj:
                yield obj
            return
        link=Loop(state,self.clock)
        link.handshake.update(session=uuid.uuid4().hex,page=uuid.uuid4().hex)
        def wait(message,remaining):
            self.clock.wait(self.delay.get(name,0))
            Loop.send(link,message,remaining)
        link.send=wait
        with link(target,inputs):
            yield link

    def setup_program(self,spec,folder="live"):
        return program.Program(self.root/folder,spec,clock=self.clock,launch=self.launch)

    def test_existing_suites_and_fixed_pack(self):
        h,p=program.compile_program(read_suite("page-full"))
        self.assertEqual(h["total"],1203)
        self.assertEqual(len(p["catalogue"].jobs),945)
        self.assertEqual(sum(not j.blocked() for j in p["catalogue"].jobs),756)
        self.assertEqual(p["photos"].header["inputs"],program.PANEL_HASH)
        self.assertTrue(all(not v.header["inputs"] for k,v in p.items() if k!="photos"))
        for key,n in (("pca",19),("ela",49),("vues",1)):
            self.assertEqual([sum(j.row["sizeMP"]==size for j in p[key].jobs) for size in (1,10,30)],[n]*3)
        self.assertTrue(all(len(j.row["experiment"]["members"])==3 for j in p["vues"].jobs))
        hs,s=program.compile_program(read_suite("page-full"),dict(sampling="sample"))
        self.assertEqual((hs["total"],len(s["catalogue"].jobs)),(401,315))
        def sets(job):
            return (job.row["kind"],job.row["config"],job.row["sizeMP"])
        self.assertEqual(set(map(sets,p["catalogue"].jobs)),set(map(sets,s["catalogue"].jobs)))
        self.assertEqual(len(set(map(sets,s["catalogue"].jobs))),315)
        self.assertTrue(all(len(j.row["experiment"]["members"])==1 for j in s["vues"].jobs))
        hv,ps=program.compile_program(read_suite("page-sample"),dict(slot=1,cycle=3,stride=2))
        self.assertEqual(hv["total"],36)
        self.assertNotEqual(hv["id"],program.compile_program(read_suite("page-sample"))[0]["id"])

    def test_station_changes_members_without_slot_and_does_not_override_an_explicit_slot(self):
        def members(**position):
            h,p=program.compile_program(read_suite("page-sample"),position)
            return [j.row["id"] for j in p["atelier"].jobs if j.row["experiment"]["family"]=="pca"]
        a,b="a"*32,"b"*32
        self.assertNotEqual(members(station=a),members(station=b))
        self.assertEqual(members(station=a,slot=1),members(station=b,slot=1))
        seen=set()
        for i,count in enumerate((6,12,18,19)):
            group=members(slot=i%2,stride=2,cycle=i//2)
            self.assertEqual(len(group),6)
            seen.update(group)
            self.assertEqual(len(seen),count)

    def test_same_civil_closing_orders_by_latest_start_even_before_a_step_opens(self):
        for start in (0,1):
            self.clock=FakeClock()
            self.seen=[]
            shared=dict(until="2026-12-15T00:00:32Z")
            first=unit("small",schedule=shared)
            other=unit("large",schedule=dict(shared,notBefore=f"2026-12-15T00:00:0{start}Z"))
            first["profile"]["limits"]["caseSeconds"]=8
            other["profile"]["limits"]["caseSeconds"]=24
            obj=self.setup_program(suite(first,other),folder="trial"+str(start))
            self.delay=dict(small=5,large=1)
            verdict=obj.execute(wait=True,max_seconds=32)
            self.assertEqual(verdict["accepted"],2)
            self.assertEqual([x[0] for x in self.seen],["large","small"])
            self.assertGreaterEqual(self.seen[0][1],start)
            self.assertLess(self.clock.t,32)

    def test_max_jobs_resume_pause_and_idempotence(self):
        spec=suite(unit("first"),unit("second",["first"]),unit("third"))
        obj=self.setup_program(spec)
        first=obj.execute(max_jobs=1)
        self.assertEqual((first["accepted"],first["pending"],first["exitCode"]),(1,2,3))
        self.assertEqual(review(obj)["summary"],first)
        save(obj.root/"pause",dict(pause=obj.header["id"]))
        self.assertEqual(self.setup_program(spec).execute(),first)
        self.assertEqual(len(self.seen),1)
        last=self.setup_program(spec).execute(resume=True)
        self.assertEqual((last["accepted"],last["exitCode"]),(3,0))
        receipt=review(obj)
        self.assertEqual(receipt["pages"],3)
        self.assertEqual(self.setup_program(spec).execute(),last)
        self.assertEqual(review(obj),receipt)
        self.assertEqual(len(self.seen),3)

    def test_empty_expected_plan_and_changed_evidence(self):
        spec=suite(unit("first"))
        obj=self.setup_program(spec)
        self.assertRaises(Invalid,obj.execute,expected="")
        self.assertFalse(obj.root.exists())
        self.assertEqual(obj.execute(expected=obj.header["id"])["exitCode"],0)
        self.assertRaises(Invalid,self.setup_program(suite(unit("other"))).execute)
        src=obj.root/"steps/first/events.jsonl"
        src.write_bytes(b"".join(src.read_bytes().splitlines(keepends=True)[:-1]))
        self.assertRaises(Invalid,review,obj)
        self.assertRaises(Invalid,obj.execute)

    def test_shorter_future_window_survives_equal_effective_deadlines(self):
        spec=suite(unit("slow"),unit("narrow",schedule=dict(notBefore="2026-12-15T00:00:04Z",
                                                           until="2026-12-15T00:00:32Z")))
        obj=self.setup_program(spec)
        self.delay=dict(slow=10,narrow=1)
        verdict=obj.execute(wait=True,max_seconds=32)
        self.assertEqual(verdict["accepted"],2)
        self.assertEqual([x[0] for x in self.seen],["narrow","slow"])
        self.assertGreaterEqual(self.seen[0][1],4)
        self.assertLess(self.clock.t,32)

    def test_future_only_never_opens_without_wait_or_room(self):
        obj=self.setup_program(suite(unit("future",schedule=dict(notBefore="2026-12-15T00:00:12Z"))))
        self.assertEqual(obj.execute()["exitCode"],3)
        self.assertEqual(review(obj)["pages"],0)
        self.assertEqual(obj.execute(wait=True,max_seconds=25)["exitCode"],3)
        self.assertEqual(self.clock.t,0)
        self.assertEqual(obj.execute(wait=True,max_seconds=50)["exitCode"],0)
        self.assertEqual(self.seen,[("future",12)])

    def test_photo_missing_does_not_prevent_independent_work(self):
        obj=self.setup_program(suite(dict(id="photos",profile="photos-light",useInputs=True),
                                 unit("dependent",["photos"]),unit("other")))
        with patch.object(program,"panel_check",side_effect=OSError("private name")):
            result=obj.execute()
        self.assertEqual(result["exitCode"],1)
        self.assertEqual(result["steps"]["dependent"]["blockedBy"],["photos"])
        self.assertEqual(result["steps"]["other"]["accepted"],1)
        self.assertNotIn(b"private name",(obj.root/"suite.json").read_bytes())
        self.assertEqual(review(obj)["summary"],result)

    def test_power_loss_after_end_or_after_ack_preserves_receipts_and_freezes_the_fault(self):
        spec=suite(unit("first"),unit("child",["first"]),unit("independent"))
        original=self.setup_program(spec)
        original.execute(max_jobs=1)
        logs=[decode(line) for line in (original.root/"steps/first/events.jsonl").read_bytes().splitlines()]
        for last in ("end","page-ack"):
            obj=self.setup_program(spec,last)
            save(obj.root/"plan.json",load(original.root/"plan.json"))
            where=obj.root/"steps/first"
            save(where/"plan.json",load(original.root/"steps/first/plan.json"))
            prefix=logs[:next(i for i,e in enumerate(logs) if e["kind"]==last)+1]
            (where/"events.jsonl").write_bytes(b"".join(encode(e)+b"\n" for e in prefix))
            self.seen=[]
            verdict=obj.execute()
            self.assertEqual(verdict["exitCode"],1)
            self.assertEqual(verdict["steps"]["first"]["accepted"],1)
            self.assertEqual(verdict["steps"]["first"]["reason"],"shutdown-failed")
            self.assertEqual(verdict["steps"]["child"]["blockedBy"],["first"])
            self.assertEqual([k for k,_ in self.seen],["independent"])
            before=review(obj)
            for _ in range(2):
                self.assertEqual(obj.execute(),verdict)
                self.assertEqual(review(obj),before)

    def test_review_requires_unpublished_work_to_be_reconciled(self):
        spec=suite(unit("first"),unit("second"))
        obj=self.setup_program(spec)
        obj.execute(max_jobs=1)
        first=load(obj.root/"suite.json")
        obj.execute()
        later=load(obj.root/"suite.json")
        save(obj.root/"suite.json",first)
        save(obj.root/"summary.json",first["summary"])
        self.assertRaises(Invalid,review,obj)
        self.assertEqual(obj.execute(),verify_bundle(later))
        self.assertEqual(len(self.seen),2)
        self.assertEqual(review(obj)["source"],later["sha256"])
