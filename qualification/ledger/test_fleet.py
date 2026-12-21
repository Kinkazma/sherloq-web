"""Only virtual clocks, fabricated worker replies and sealed plans."""
from copy import deepcopy
from tempfile import TemporaryDirectory
from pathlib import Path
import unittest
from unittest.mock import patch

from bench import read_profile
from lab.codec import Invalid,ROOT,load,sha
from lab.experiments import options
from lab.suite import prepare,execute
from tests.support import Factory, FakeClock
from tests.test_experiment_ledger import pair
from .fleet import plan, audit, forecast, _time_report


def fixed():
    return load(ROOT/"ledger/destinations.example.json")


def base():
    settings = fixed()
    settings.update(at="2026-12-15T00:00:00Z",imperatives=[],paddingSeconds=0)
    settings["stations"][0].pop("schedule")
    settings["stations"][1]["survey"]=deepcopy(settings["stations"][0]["survey"])
    return settings


class Dispatch(unittest.TestCase):
    def setUp(self):
        manager=TemporaryDirectory(dir=ROOT/"tests")
        self.addCleanup(manager.cleanup)
        self.root=Path(manager.name)
        mock=patch("subprocess.Popen",side_effect=AssertionError)
        mock.start()
        self.addCleanup(mock.stop)

    def test_two_destinations_night_and_twenty_hours(self):
        profile=read_profile("rotation")
        profile["select"]["sizes"]=[1,10,30]
        result=plan(profile,fixed())
        stat=result["summary"]
        self.assertEqual((stat["requested"],stat["tasks"],stat["unassigned"]),(240,35,205))
        self.assertEqual((stat["requiredUnassigned"],stat["selectedMembers"],stat["deferredMembers"]),(0,246,15))
        self.assertEqual([x["tasks"] for x in result["usage"]],[10,25])
        self.assertEqual([x["allowedSeconds"] for x in result["usage"]],[28800,72000])
        for station in result["usage"]:
            self.assertEqual(station["reservedSeconds"]+station["remainingSeconds"]+station["marginSeconds"],
                             station["allowedSeconds"])
        for lane in result["lanes"]:
            header,plans=prepare(lane["suite"])
            self.assertEqual(header["id"],lane["plan"])
            for p in plans.values():
                for j in p.jobs:
                    self.assertTrue(p.profile["schedule"]["until"])
                    if j.row["gpuOnly"]:
                        self.assertIn("hardwareWebGPU",p.profile["requirements"]["capabilities"])
                    if j.row["gpuOnly"] or j.row["sizeMP"]==30:
                        self.assertEqual(lane["destination"],"b"*32)
        report=audit(result,[])
        self.assertEqual(report["summary"]["byStatus"],{"ABSENT":35,"UNASSIGNED":205})
        self.assertEqual(report["summary"]["requiredUnaccepted"],6)

    def test_gpu_and_resource_blockers_cannot_be_traded(self):
        rules=base()
        rules["imperatives"]=[dict(family="trufor",size=1,member="neuron333")]
        a,b=rules["stations"]
        a["survey"]["capabilities"].append("hardwareWebGPU")
        doc=plan(read_profile("maps"),rules)
        self.assertEqual(doc["lanes"],[])
        self.assertEqual(doc["summary"]["requiredUnassigned"],1)
        self.assertEqual(doc["backlog"][0]["reasons"],{a["id"]:["resources"],b["id"]:["hardwareWebGPU"]})
        self.assertEqual(audit(doc,[])["summary"]["exitCode"],3)
        b["survey"]["capabilities"].append("hardwareWebGPU")
        admitted=plan(read_profile("maps"),rules)
        self.assertEqual(admitted["lanes"][0]["destination"],b["id"])
        self.assertEqual((admitted["summary"]["tasks"],admitted["summary"]["assignedMembers"]),(1,3))

    def test_clip_windows_and_refuse_to_break_pair(self):
        p=options(read_profile("pca"),picks=["pca=distance-0,distance-0-eq"])
        p["limits"]["caseSeconds"]=171
        rules=base()
        p["schedule"]={"windows":[dict(start="00:02",end="08:00")]}
        for station in rules["stations"]:
            station["schedule"]=dict(windows=[dict(start="00:01",end="00:20")])
        rules["paddingSeconds"]=1
        self.assertEqual(plan(p,rules)["summary"]["tasks"],0)
        rules["paddingSeconds"]=0
        exact=plan(p,rules)
        self.assertEqual(exact["summary"]["tasks"],2)
        profile=exact["lanes"][0]["suite"]["steps"][0]["profile"]
        self.assertEqual(profile["schedule"],dict(notBefore="2026-12-15T00:02:00.000Z",
                                                  until="2026-12-15T00:20:00.000Z"))

    def test_failed_launch_then_failed_attempt_needs_two_fresh_launches(self):
        from .fleet import _construct
        from lab.plan import source_signature
        from lab.runtime import Fault
        from tests.support import ready, answer
        from bench import bounded_matrix
        r=base()
        r["seconds"]=2640
        p=read_profile("rotation")
        p["select"]["families"]=["last-bit"]
        def replay(doc,root):
            lane=doc["lanes"][0]
            head,plans=prepare(lane["suite"])
            clock=FakeClock()
            restart=Fault("CRASHED","worker-eof",retry=True)
            fake=Factory(clock,initialization=lambda i:[(74,restart if i%2 else ready())],
                         steps=lambda j,i:[(10,restart if i==1 else answer(j))])
            value=execute(self.root/root,head,plans,clock=clock,launch=fake,wait=True,max_seconds=r["seconds"])
            return value["finished"],fake.launches,len(fake.jobs),next(iter(plans.values()))
        old=_construct(p,r,False,source_signature(),historic=True)
        self.assertEqual(replay(old,"before")[:3],(0,2,1))
        self.assertEqual(plan(p,r)["summary"]["tasks"],0)
        r["seconds"]=2769
        doc=plan(p,r)
        self.assertEqual(doc["summary"]["tasks"],1)
        finished,launches,jobs,selection=replay(doc,"after")
        self.assertEqual((finished,launches,jobs),(1,4,2))
        self.assertEqual(bounded_matrix(selection,2769,1)["include"][0]["reservedSeconds"],2769)

    def test_move_flexible_analyses_to_free_the_only_eligible_station(self):
        r=base()
        r["seconds"]=2769
        r["stations"][1]["available"]=["last-bit"]
        r["imperatives"]=[dict(family="last-bit",size=1,member="removed-1"),
                          dict(family="gradient",size=1,member="sobel")]
        p=read_profile("rotation")
        p["select"]["families"]=["last-bit","gradient"]
        p=options(p,picks=["gradient=sobel"])
        for stations in (r["stations"],r["stations"][::-1]):
            doc=plan(p,dict(r,stations=stations))
            self.assertEqual(doc["summary"]["exitCode"],0)
            self.assertEqual(doc["summary"]["requiredUnassigned"],0)
            picked={l["destination"]:l["suite"]["steps"][0]["profile"]["select"]["families"]
                    for l in doc["lanes"]}
            self.assertEqual(picked,{"a"*32:["gradient"],"b"*32:["last-bit"]})

    def test_gpu_presence_alone_does_not_add_a_registered_route(self):
        p=options(read_profile("rotation"),picks=["gradient=krawetz"])
        p["select"]["families"]=["gradient"]
        p["modes"]=["webgpu"]
        fallback=fixed()
        fallback["imperatives"]=[]
        doc=plan(p,fallback)
        self.assertEqual(doc["summary"]["tasks"],0)
        self.assertEqual(doc["backlog"][0]["reasons"]["b"*32],["mode"])

    def test_last_bit_has_a_registered_gpu_route(self):
        p=read_profile("rotation")
        p["select"]["families"]=["last-bit"]
        p["modes"]=["webgpu"]
        r=fixed()
        r["imperatives"]=[]
        self.assertEqual(plan(p,r)["summary"]["tasks"],1)

    def test_case_budget_applied_before_session_and_clock_admission(self):
        p=options(read_profile("pca"),picks=["pca=distance-0"])
        p["limits"].update(stopAfterSeconds=399,sessionSeconds=160)
        r=base()
        r["caseSeconds"]={"pca":30}
        doc=plan(p,r)
        self.assertEqual(doc["summary"]["tasks"],1)
        p["limits"]["sessionSeconds"]=149
        doc=plan(p,r)
        self.assertEqual(doc["summary"]["tasks"],0)
        self.assertIn("session",doc["backlog"][0]["reasons"]["a"*32])

    def test_absolute_anchor_waited_out_with_live_suite_clock(self):
        p=options(read_profile("pca"),picks=["pca=distance-0"])
        p["limits"]["stopAfterSeconds"]=900
        r=base()
        r["at"]="2026-12-15T00:10:00Z"
        doc=plan(p,r)
        lane=doc["lanes"][0]
        header,plans=prepare(lane["suite"])
        clock=FakeClock()
        target=self.root/"time"
        result=execute(target,header,plans,clock=clock,launch=Factory(clock),wait=True,max_seconds=1800)
        self.assertEqual(result["finished"],1)
        proof=load(target/"suite.json")
        timing=audit(doc,[proof])["summary"]["timing"]
        self.assertEqual(timing["issues"],{})
        self.assertLess(timing["cumulativeAttemptSeconds"],10)
        report=next(iter(proof["reports"].values()))
        self.assertEqual(report["sessions"][0]["at"][:16],"2026-12-15T00:10")
        report["records"][0]["attempts"][0]["start"]="2026-12-15T00:00:10Z"
        self.assertIn("attempt-start-outside",_time_report(doc,[proof])["issues"])

    def test_winter_folds_spring_gap_and_nonoverlapping_calendars(self):
        r=base()
        r["stations"]=r["stations"][:1]
        r["stations"][0]["schedule"]=dict(timezone="Europe/Paris",windows=[dict(start="02:15",end="03:30")])
        r["at"]="2026-10-25T00:00:00Z"
        self.assertEqual(plan(read_profile("pca"),r)["usage"][0]["allowedSeconds"],4500)
        r["at"]="2026-03-29T00:00:00Z"
        self.assertEqual(plan(read_profile("pca"),r)["usage"][0]["allowedSeconds"],1800)
        p=read_profile("pca")
        p["schedule"]=dict(windows=[dict(start="07:00",end="09:00")])
        self.assertEqual(plan(p,r)["summary"]["tasks"],0)

    def test_stricter_maximum_and_real_step_budget(self):
        r=base()
        r["seconds"]=1200
        r["caseSeconds"]=dict(pca=60)
        p=read_profile("pca")
        p["limits"].update(maxCases=2,stopAfterSeconds=900)
        value=plan(p,r)
        self.assertEqual(value["summary"]["tasks"],4)
        self.assertEqual(value["summary"]["until"],"2026-12-15T00:15:00.000Z")
        for lane in value["lanes"]:
            self.assertEqual(lane["tasks"],2)
            for pp in prepare(lane["suite"])[1].values():
                self.assertEqual(pp.profile["limits"]["caseSeconds"],60)
        self.assertIn("limit",str(value["backlog"]))

    def test_requirements_limits_tutorial_native_size(self):
        r=base()
        p=read_profile("studio")
        p["requirements"].update(minBufferMiB=100,minThreads=4)
        a,b=r["stations"]
        a.update(available=["workspace"])
        b.update(available=["workspace"],freeMiB=2000)
        b["survey"].update(threads=4,bufferMiB=100)
        doc=plan(p,r)
        self.assertEqual(doc["summary"]["tasks"],0)
        lesson=next(u for u in doc["backlog"] if "tutorial-ela" in u["members"])
        self.assertEqual(lesson["reasons"][a["id"]],["dimensions","threads","buffer"])
        self.assertEqual(lesson["reasons"][b["id"]],["disk"])

    def test_large_campaign_split_and_redigest_cannot_change_hours(self):
        p=read_profile("rotation")
        p["select"]["sizes"]=[1,10,30]
        r=fixed()
        r["stations"]=r["stations"][1:]
        r["seconds"]=10*86400
        doc=plan(p,r,all_clones=True)
        self.assertEqual(doc["summary"]["tasks"],255)
        self.assertGreater(len(doc["lanes"]),1)
        self.assertTrue(all(lane["steps"]<=64 for lane in doc["lanes"]))
        doc["lanes"][0]["suite"]["steps"][0]["profile"]["schedule"]["until"]="2026-12-18T19:00:00.000Z"
        doc["sha256"]=sha({k:v for k,v in doc.items() if k!="sha256"})
        with self.assertRaises(Invalid):
            audit(doc,[])

    def test_one_missing_suite_and_contradiction_can_coexist(self):
        profile=options(read_profile("pca"),picks=["pca=distance-0,distance-0-eq,distance-1,distance-1-eq"])
        r=base()
        doc=plan(profile,r)
        docs=[]
        for i,lane in enumerate(doc["lanes"]):
            sub=self.root/lane["id"]
            header,plans=prepare(lane["suite"])
            clock=FakeClock()
            execute(sub,header,plans,clock=clock,launch=Factory(clock,steps=lambda j,k:pair(j,k,i==0)))
            docs.append(load(sub/"suite.json"))
        self.assertEqual(len(docs),2)
        early=audit(doc,docs[:1])["summary"]
        self.assertEqual((early["exitCode"],early["missingDestinations"]),(2,1))
        aggregate=audit(doc,docs)
        self.assertEqual(aggregate,audit(doc,docs+docs))
        self.assertEqual(aggregate["pcaPairs"]["statuses"],{"FAILED_NUMERICAL":1,"PASSED":1})
        self.assertEqual(aggregate["summary"]["membersAccepted"],4)
        record=next(iter(docs[0]["reports"].values()))
        observed=forecast(record)
        self.assertEqual(observed["device"],record["device"]["id"])
        for station in r["stations"]:
            station["survey"]=dict(observed,device="e"*64)
        with self.assertRaises(Invalid):
            audit(plan(profile,r),docs)
        record["device"]["hardware"]["arithmetic"]=False
        with self.assertRaises(Invalid):
            forecast(record)

    def test_invalid_assignments(self):
        r=base()
        for case in (dict(r,seconds=0),dict(r,stations=r["stations"]*2),
                     dict(r,imperatives=[dict(family="pca",size=1,member="misspelled")]),
                     dict(r,caseSeconds=dict(pca=True)),dict(r,extra=True),
                     dict(r,stations=[dict(r["stations"][0],id="private-name")])):
            with self.assertRaises(Invalid):
                plan(read_profile("pca"),case)
