"""Use the real collection scheduler, instrument and journal, with a simulated NDJSON peer."""
from collections import deque
from copy import deepcopy
from pathlib import Path
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from capture import packet, selection
from lab.codec import ROOT, Invalid, decode, load, sha
from lab.runtime import Process
from probes.observed import Observations
from tests.support import FakeClock, ready
from . import MenuWindows, signature
from .driver import CONTEXT


def menu(n=5):
    raw=load(ROOT/"suites/observer-menu.json")
    profile=raw["steps"][0]["profile"]
    profile["scenarios"]=profile["scenarios"][:n]
    return raw


class MenuTests(unittest.TestCase):
    def setUp(self):
        private=tempfile.TemporaryDirectory(dir=Path(__file__).parent)
        self.addCleanup(private.cleanup)
        self.root=Path(private.name)
        self.clock=FakeClock()
        self.started=[]
        self.calls=[]
        self.closed=[]
        self.fault=None

        def boot(peer,command,env):
            self.assertEqual(command,["node","probes/menus/worker.mjs"])
            self.assertFalse(any(k in env for k in ("SHERLOQ_INPUTS","SHERLOQ_OBSERVE_DOWNLOAD","SHERLOQ_LAUNCH_GPU")))
            peer.allowed=decode(env["SHERLOQ_MENU_NAMES"])
            self.started.append((int(env["SHERLOQ_MENU_WINDOW"]),peer.allowed))
            peer.p=SimpleNamespace(returncode=0)
            peer.queue=deque()

        def send(peer,request,remaining):
            remaining()
            if request["type"]=="finish-series":
                self.closed.append(request)
                out=dict(request,type="series-closed",closed=True)
                if self.fault=="owner":
                    out.update(closed=False,refused="resources")
                if self.fault=="late":
                    out.update(closed=False,refused="late-event")
                if self.fault=="link":
                    out["link"]="f"*64
                peer.queue.append(out)
                return
            name,slot,attempt=request["interaction"],request["session"],request["attempt"]
            self.assertIn(name,peer.allowed)
            self.assertEqual(slot["family"],"interface")
            self.assertEqual(slot["id"],peer.journal.session)
            self.assertEqual(request["previous"],peer.previous)
            self.assertEqual(set(request),{"type","interaction","requested","attempt","previous","session"})
            self.calls.append(name)
            ack=dict(type="series-received",attempt=attempt,session=slot,previous=request["previous"],
                     requested="auto",sample=None,case="interaction."+name)
            if self.fault=="ack":
                ack["case"]="wrong"
            peer.queue.append(ack)
            guard=dict(session=slot,attemptClosed=True,continueSession=slot["index"]<peer.bound,
                       trace=dict(events=[dict(kind="close",code="page-shutdown")]),menuContext=dict(CONTEXT))
            if self.fault=="missing":
                del guard["menuContext"]
            if self.fault=="context":
                guard["menuContext"]["empty"]=False
            if self.fault=="page":
                guard["trace"]["events"]=[]
            if self.fault=="retire":
                guard.update(continueSession=False,errors=1)
            answer=dict(scenario=name,status="finished")
            if self.fault=="crossed":
                answer["scenario"]="panel-original"
            peer.queue.append(dict(type="observed",attempt=attempt,guard=guard,answer=answer))

        def receive(peer,remaining):
            remaining()
            self.clock.wait(.005)
            return peer.queue.popleft() if peer.queue else ready()

        for guard in (patch("subprocess.Popen",side_effect=AssertionError("No subprocess")),
                      patch.object(Process,"__init__",boot),patch.object(Process,"send",send),
                      patch.object(Process,"receive",receive),patch.object(Process,"close",lambda peer:None),
                      patch("probes.observed.driver.time",self.clock)):
            guard.start()
            self.addCleanup(guard.stop)

    def program(self,folder="main",window=2,raw=None,picked=None):
        if picked:
            raw=selection.suite(picked)
        return MenuWindows(self.root/folder,raw or menu(),window=window,clock=self.clock,selection=picked)

    def test_only_boundary_and_driver_change_in_the_observer_plan(self):
        ordinary=Observations(self.root/"isolated",menu())
        old=ordinary.plans["menus"]
        before=deepcopy(old.header)
        app=self.program()
        new=app.plans["menus"]
        self.assertEqual(new.header["harness"],signature(old.header["harness"]))
        self.assertEqual(old.profile["limits"]["jobsPerSession"],1)
        self.assertEqual(new.profile["limits"]["jobsPerSession"],2)
        self.assertEqual(new.profile["limits"]["caseSeconds"],60)
        before["profile"]["limits"]["jobsPerSession"]=2
        before["harness"]=new.header["harness"]
        del before["id"]
        self.assertEqual(sha(before),new.fingerprint)
        self.assertTrue(all(a.id!=b.id and a.row==b.row for a,b in zip(old.jobs,new.jobs)))
        self.assertEqual(app.header["steps"][0]["plan"],new.fingerprint)
        self.assertEqual(app.header["collection"]["instrument"],"menu-window")
        self.assertEqual(old.fingerprint,Observations(self.root/"after",menu()).plans["menus"].fingerprint)

    def test_windows_and_receipts(self):
        app=self.program()
        self.assertEqual(app.execute()["exitCode"],0)
        doc=packet.recover(app.root)
        self.assertEqual(packet.verify(doc)["sessions"],3)
        self.assertEqual([e["session"]["index"] for e in self.closed],[2,2,1])
        self.assertEqual(self.calls,app.plans["menus"].profile["scenarios"])
        events=doc["stages"]["menus"]["events"]
        marks=[e for e in events if e["kind"]=="pulse" and e["phase"]=="instrument-received"]
        self.assertEqual(len(marks),5)
        self.assertEqual([e["progress"]["observation"]["session"]["index"] for e in marks],[1,2,1,2,1])

    def test_resume_and_recall_one_menu_keep_the_bound(self):
        app=self.program(window=6)
        self.assertEqual(app.execute(max_jobs=2)["pending"],3)
        self.assertEqual(self.program(window=6).execute(resume=True)["exitCode"],0)
        packet1=packet.recover(app.root)
        self.assertEqual(packet.verify(packet1)["attempts"],5)
        target=packet1["stages"]["menus"]["requests"][3]
        for mode in (False,True):
            pick=selection.prepare(packet1,"menus",[target["id"]],candidate=mode)
            with self.assertRaises(Invalid):
                self.program(window=2,picked=pick)
            replay=self.program(str(mode),window=6,picked=pick)
            self.assertEqual(replay.execute()["exitCode"],0)
            current=packet.recover(replay.root)
            self.assertEqual(packet.verify(current)["attempts"],1)
            selection.parent(current,packet1)
            self.assertEqual(self.started[-1],(6,[target["fixture"]]))

    def test_invalid_profiles_are_rejected_without_a_worker(self):
        for n in (1,7,False,2.1,"2"):
            with self.assertRaises(Invalid):
                self.program(window=n)
        for change in (dict(scenarios=["download-tabs"]),dict(scenarios=["panel-file.hex"]),
            dict(scenarios=["menu-unknown"]),dict(scenarios=["menu-file.hex","chrome-ui"]),
            dict(gpuLaunch="enabled"),dict(target="webkit"),dict(sizes=[1]),dict(accelerated=False)):
            raw=menu()
            raw["steps"][0]["profile"].update(change)
            with self.subTest(change=change),self.assertRaises(Invalid):
                self.program(raw=raw)
        for change in (dict(useInputs=True),dict(target="chrome")):
            raw=menu()
            raw["steps"][0].update(change)
            with self.assertRaises(Invalid):
                self.program(raw=raw)
        self.assertEqual(self.started,[])

    def test_release_refusal_or_lost_ack_retains_a_failed_transport(self):
        for fault in ("missing","context","page","crossed","ack","owner","late","link"):
            with self.subTest(fault=fault):
                self.fault=fault
                app=self.program(fault)
                self.assertEqual(app.execute()["exitCode"],1)
                events=packet.recover(app.root)["stages"]["menus"]["events"]
                self.assertTrue(any(e["kind"]=="shutdown-error" for e in events))
                if fault in ("missing","context","page"):
                    self.assertEqual(sum(e["kind"]=="start" for e in events),1)
                    self.assertTrue(any(e["kind"]=="end" and e["status"]=="RECORDED" for e in events))

    def test_clean_context_with_page_error_retires_the_owner_without_losing_the_reply(self):
        self.fault="retire"
        app=self.program(window=4,raw=menu(3))
        self.assertEqual(app.execute()["exitCode"],0)
        packet1=packet.recover(app.root)
        self.assertEqual(packet.verify(packet1)["sessions"],3)
        self.assertEqual(len(self.calls),3)
