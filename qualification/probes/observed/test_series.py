"""Exercise the real Python scheduler and instrument with a simulated NDJSON peer."""
from collections import deque
from pathlib import Path
from types import SimpleNamespace
import tempfile
import unittest
from unittest.mock import patch

from capture import packet,selection
from capture.receive import rows
from lab.codec import ROOT,load,sha
from lab.runtime import Fault,Process
from tests.support import FakeClock,ready
from . import Observations,prepare_observation


def chart(size):
    return b"control",sha(size),sha(["decoded",size])


def synthetic_selection(profile,**options):
    # Do not open the photographic panel, even while compiling a test plan.
    jobs=[]
    if options.get("photos"):
        for op in ("inspection.histogram","noise.planes"):
            for n in range(4):
                jobs.append(dict(id=op,config=op,operation=op,kind="analysis",runnable=True,params={},
                                 native=[100,100],sizeMP=.01,fixture="photograph",fixtureSource="provided",
                                 sample=f"native-0{n+1}",inputHashes=[sha(n)]))
    else:
        for name in profile["select"]["cases"]:
            jobs.append(dict(id=name,config="detail.gradient",operation="detail.gradient",runnable=True,
                             fixtureSource="synthetic",kind="analysis",params={},gpu="sobel" in name,
                             sizeMP=int(name.split("-")[-1][:-2])))
    return SimpleNamespace(jobs=[SimpleNamespace(row=r) for r in jobs])


class SeriesTests(unittest.TestCase):
    def setUp(self):
        private=tempfile.TemporaryDirectory(dir=Path(__file__).parent)
        self.addCleanup(private.cleanup)
        self.root=Path(private.name)
        self.clock=FakeClock()
        self.started=[]
        self.commands=[]
        self.responses=[]
        self.closed=[]
        self.fault=None

        def boot(peer,command,env):
            peer.p=SimpleNamespace(returncode=0)
            self.started.append(env.get("SHERLOQ_OBSERVE_SERIES"))
            self.queue=deque()

        def send(peer,request,remaining):
            remaining()
            if request["type"]=="finish-series":
                self.commands.append(request)
                out=dict(request,type="series-closed",closed=self.fault!="refusal")
                if self.fault in ("resources","late-event"):
                    out.update(closed=False,refused=self.fault)
                elif self.fault=="changed-link":
                    out["link"]="f"*64
                elif self.fault=="nonzero":
                    peer.p.returncode=1
                elif self.fault=="eof":
                    out=Fault("CRASHED","series-eof")
                elif self.fault=="timeout":
                    # The deadline check, not a real sleep, must interrupt the wait.
                    self.clock.wait(4.1)
                self.queue.append(out)
                return
            attempt=request["attempt"]
            n=len(self.responses)
            session=request.get("session")
            guard=dict(closed=True)
            if not session and self.fault in ("isolated-refusal","isolated-75","isolated-missing"):
                guard={} if self.fault=="isolated-missing" else dict(closed=False)
                if self.fault=="isolated-75":
                    peer.p.returncode=75
            if session:
                self.assertEqual(session["id"],peer.journal.session)
                self.assertEqual(request["previous"],peer.previous)
                guard=dict(session=session,attemptClosed=True,continueSession=session["index"]<peer.bound)
                ack=dict(type="series-received",attempt=attempt,session=session,previous=request["previous"],
                         case=request["row"]["id"],sample=request["row"].get("sample"),requested=request["requested"])
                if self.fault=="wrong-ack" and n==0:
                    ack["case"]="other"
                self.queue.append(ack)
            answer=dict(requested=request["requested"],phase="finished",route=dict(actual="cpu",
                        status="fallback",reportedFallback=True))
            if self.fault=="release" and n==0:
                guard.update(attemptClosed=False,continueSession=False)
                answer.update(cleanupFault="release")
            out=dict(type="observed",answer=answer,attempt=attempt,guard=guard)
            self.responses.append(out)
            if self.fault=="timeout-late" and n==0:
                self.queue.append(Fault("TIMEOUT","no-contact",retry=True))
                self.queue.append(dict(type="progress",attempt=attempt))
            if self.fault=="stamp" and n==0:
                guard["session"]=dict(session,index=2)
            self.queue.append(out)

        def receive(peer,remaining):
            remaining()
            self.clock.wait(.005)
            if not self.queue:
                return ready(inputs=peer.journal.plan.header["inputs"])
            if self.fault=="late" and len(self.responses)==1 and self.queue[0]["type"]=="series-received":
                self.clock.wait(6)
                remaining()
            if self.fault=="long-work" and self.queue[0]["type"]=="observed":
                self.clock.wait(43200)
                remaining()
            event=self.queue.popleft()
            if isinstance(event,Fault):
                raise event
            return event

        for guard in (patch("subprocess.Popen",side_effect=AssertionError("No subprocess")),
                      patch.object(Process,"__init__",boot),patch.object(Process,"send",send),
                      patch.object(Process,"receive",receive),patch.object(Process,"close",lambda p:self.closed.append(p)),
                      patch("probes.observed.driver.time",self.clock),
                      patch("probes.observed.driver.panel_check"),patch("probes.observed.prepare",synthetic_selection),
                      patch("probes.observed.generate",chart),patch("probes.observed.driver.generate",chart)):
            guard.start()
            self.addCleanup(guard.stop)

    def program(self,kind="gradients",name="main",selection_doc=None,short=False):
        raw=selection.suite(selection_doc) if selection_doc else load(ROOT/"suites"/f"observer-{kind}.json")
        if short:
            raw["steps"][0]["profile"]["sizes"]=[1]
        return Observations(self.root/name,raw,clock=self.clock,selection=selection_doc)

    def test_one_session_per_family_and_no_change_to_interface_isolation(self):
        for name,total,windows in (("photos",8,1),("gradients",9,1),("interface",5,5)):
            with self.subTest(name=name):
                app=self.program(name,name)
                self.assertEqual(app.execute()["exitCode"],0)
                doc=packet.recover(app.root)
                self.assertEqual((packet.verify(doc)["sessions"],packet.verify(doc)["attempts"]),(windows,total))
                results=list(rows(doc))
                self.assertEqual(len(results),total)
                for i,row in enumerate(results,1):
                    out=row["modes"][0]["output"]
                    self.assertIs(out["reportedFallback"],True)
                    self.assertEqual(out["acceleration"],"fallback")
                    guard=out["witness"]["guard"]
                    if windows==1:
                        self.assertNotIn("closed",guard)
                        self.assertTrue(guard["attemptClosed"])
                        attempt=row["attempts"][0]
                        self.assertEqual(guard["session"]["index"],i)
                        self.assertEqual(guard["session"],attempt["pulses"][0]["progress"]["observation"]["session"])
                        self.assertEqual(attempt["pulses"][1]["phase"],"instrument-received")
                        self.assertEqual(guard["session"],attempt["pulses"][1]["progress"]["observation"]["session"])
                    else:
                        self.assertTrue(guard["closed"])
                self.assertEqual(len(self.closed),len(self.started))
        self.assertEqual(self.started,["photos","gradients"]+[None]*5)
        self.assertEqual(len(self.commands),2)

    def test_pause_resume_and_strict_or_candidate_recall_preserve_session_policy(self):
        for isolated in (True,False):
            root="old" if isolated else "new"
            def policy(*args,**kwargs):
                return prepare_observation(*args,isolated=isolated)
            with patch("probes.observed.prepare_observation",policy):
                app=self.program(name=root,short=True)
                self.assertEqual(app.execute(max_jobs=2)["pending"],1)
                self.assertEqual(self.program(name=root,short=True).execute()["exitCode"],0)
            original=packet.recover(app.root)
            self.assertEqual(packet.verify(original)["sessions"],3 if isolated else 2)
            ids=[r["id"] for r in original["stages"]["gradients"]["requests"][:2]]
            for candidate in (False,True):
                doc=selection.prepare(original,"gradients",ids,candidate=candidate)
                replay=self.program(name=root+str(candidate),selection_doc=doc)
                self.assertEqual(replay.execute()["exitCode"],0)
                returned=packet.recover(replay.root)
                self.assertEqual(selection.parent(returned,original)["tasks"],2)
                self.assertEqual(packet.verify(returned)["sessions"],2 if isolated else 1)

    def test_retire_after_release_error_and_do_not_credit_a_late_answer(self):
        for fault in ("release","timeout-late","stamp"):
            self.fault=fault
            self.responses.clear()
            app=self.program(name=fault,short=True)
            self.assertEqual(app.execute()["exitCode"],0)
            doc=packet.recover(app.root)
            summary=packet.verify(doc)
            self.assertEqual(summary["sessions"],2)
            self.assertEqual(summary["attempts"],4 if fault=="timeout-late" else 3)
            self.assertEqual(summary["reportedModes"],2 if fault=="stamp" else 3)
            self.assertEqual(self.responses[1]["guard"]["session"]["index"],1)

    def test_delayed_ack_keeps_its_identity_and_never_reissues_the_command(self):
        for fault in ("late","wrong-ack","long-work"):
            self.fault=fault
            self.responses.clear()
            app=self.program(name=fault,short=True)
            self.assertEqual(app.execute()["exitCode"],0)
            doc=packet.recover(app.root)
            events=doc["stages"]["gradients"]["events"]
            first=next(e for e in events if e["kind"]=="end")
            summary=packet.verify(doc)
            if fault!="wrong-ack":
                self.assertGreaterEqual(first["elapsed"],43200 if fault=="long-work" else 6)
                self.assertEqual(summary["sessions"],1)
                self.assertEqual(summary["attempts"],len(self.responses))
                self.assertTrue(any(e.get("phase")=="instrument-received" and e.get("attempt")==first["attempt"]
                                    for e in events))
            else:
                self.assertEqual(summary["sessions"],2)
                self.assertFalse(any(e.get("phase")=="instrument-received" and e.get("attempt")==first["attempt"]
                                     for e in events))
                self.assertIn("series-ack-unbound",str(first))

    def test_last_result_is_durable_but_cannot_hide_missing_or_invalid_shutdown_ack(self):
        for fault in ("refusal","resources","late-event","changed-link","eof","timeout","nonzero"):
            self.fault=fault
            app=self.program(name=fault,short=True)
            self.assertEqual(app.execute()["exitCode"],1)
            doc=packet.recover(app.root)
            events=doc["stages"]["gradients"]["events"]
            self.assertEqual(packet.verify(doc)["settled"],3)
            self.assertFalse(any(e["kind"]=="closed" for e in events))
            issue=next(e["error"] for e in events if e["kind"]=="shutdown-error")
            if fault in ("resources","late-event"):
                self.assertIn("series-close-"+fault,issue["detail"])
            last=next(e for e in reversed(events) if e["kind"]=="end")
            self.assertIn(self.commands[-1]["session"]["id"],issue["detail"])
            self.assertEqual(self.commands[-1]["link"],last["sha256"])
            self.assertEqual(self.commands[-1]["attempt"],last["attempt"])
            self.assertEqual(self.commands[-1]["session"]["index"],3)
        self.assertEqual(len(self.closed),len(self.started))

    def test_isolated_measurement_precedes_closure_refusal_even_if_process_exits_zero(self):
        for fault in ("isolated-refusal","isolated-75","isolated-missing"):
            with self.subTest(fault=fault):
                self.fault=fault
                app=self.program("interface",fault)
                self.assertEqual(app.execute()["exitCode"],1)
                doc=packet.recover(app.root)
                self.assertEqual(packet.verify(doc)["settled"],1)
                row=next(rows(doc))
                code="resource-close-unconfirmed" if fault=="isolated-missing" else "resource-close-refused"
                self.assertIn(code,row["flags"])
                self.assertIn("shutdown-error",row["flags"])
                self.assertEqual(row["collection"],"received")
                self.assertEqual(row["modes"][0]["output"]["functional"],"reported")
                events=doc["stages"][row["stage"]]["events"]
                self.assertNotIn("closed",[e["kind"] for e in events])
                refusal=next(e for e in events if e["kind"]=="shutdown-error")
                self.assertGreater(refusal["seq"],row["endSeq"])
                self.assertIn(code,refusal["error"]["detail"])
        self.assertEqual(len(self.closed),len(self.started))
