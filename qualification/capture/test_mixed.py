"""Single field orders must keep both transports independently replayable."""
from contextlib import contextmanager
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from uuid import uuid4

from lab.codec import Invalid,load,ROOT
from port.test_program import unit,suite
from probes.observed.test_observed import example
from tests.support import Factory,FakeClock,answer,checkpoint
from . import mixed,packet,selection
from .__main__ import arguments,program
from .receive import rows
from .test_packet import Wire


class MixedTests(unittest.TestCase):
    def setUp(self):
        temp=tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root=Path(temp.name).resolve()
        self.clock=FakeClock()
        self.calls=[]
        self.device=Factory(self.clock,example)
        self.device.unconfirmed=False
        self.sensors=[dict(id="interaction",after=["first"],profile=dict(schema="sherloq.observer/1",
                       name="interface",scenarios=["settings-ui","lesson-2"]))]
        for guard in (patch("lab.supervisor.classify",side_effect=AssertionError("Station classified a result")),
                      patch("subprocess.Popen",side_effect=AssertionError("Unexpected launch in dry run"))):
            guard.start()
            self.addCleanup(guard.stop)

    def build(self):
        return mixed.Mixed(self.root/"note",suite(unit("first")),name="field-example",sensors=self.sensors,
                           launch=self.launch,clock=self.clock,station="1"*32)

    @contextmanager
    def launch(self,state,*args,**kwargs):
        self.calls.append(state.plan.profile["name"])
        if mixed.isolated(state):
            with self.device(*args,**kwargs):
                yield self.device
        else:
            wire=Wire(state,self.clock)
            wire.handshake.update(session=uuid4().hex,page=uuid4().hex)
            def send(message,remaining):
                self.assertTrue(message["collect"])
                wire.events=iter([checkpoint(message),answer(message)])
            wire.send=send
            with wire(*args,**kwargs):
                yield wire

    def test_partial_to_complete_shared_return_with_both_transports(self):
        obj=self.build()
        first=obj.execute(max_jobs=2)
        self.assertEqual((first["exitCode"],first["pending"]),(3,1))
        prefix=packet.collect(obj)
        self.assertEqual(packet.verify(prefix)["reportedModes"],2)
        done=self.build().execute()
        self.assertEqual(done["exitCode"],0)
        final=packet.recover(obj.root,expected=obj.header["id"])
        self.assertEqual(packet.verify(final)["attempts"],3)
        self.assertEqual(self.calls,["first","interface","interface"])
        for k,v in prefix["stages"].items():
            self.assertEqual(final["stages"][k]["events"][:len(v["events"])],v["events"])
        report=list(rows(final))
        self.assertTrue(all(r["flags"]==["received"] for r in report))
        self.assertEqual([r["attempts"][0]["sessionRank"] for r in report],[1,1,1])
        self.assertIn("ackSeq",report[0]["attempts"][0])
        self.assertNotIn("ackSeq",report[1]["attempts"][0])
        self.assertEqual(self.build().execute()["attempts"],3)
        self.assertEqual(len(self.calls),3)
        # Recompile an observer independently even though the source also contained page steps.
        spec=selection.prepare(final,"interaction",[report[1]["request"]["id"]])
        replay=mixed.Observations(self.root/"seul",selection.suite(spec),selection=spec,clock=self.clock,launch=self.launch)
        self.assertEqual(replay.execute()["exitCode"],0)
        self.assertEqual(selection.parent(packet.collect(replay),final)["tasks"],1)

    def test_executable_suite_owns_the_observer_ids(self):
        for item in (dict(id="first"),dict(after=["future"]),dict(after=["first","first"]),dict(id="../test")):
            base=self.sensors[0]
            self.sensors=[dict(base,**item)]
            with self.assertRaises(Invalid):
                self.build()
            self.sensors=[base]
        with self.assertRaises(Invalid):
            mixed.packaged("../secret")

    def test_complete_reduced_and_constrained_plans_have_no_product_calls(self):
        station="5"*32
        for scope,opts,base,extra in (("field-sample",[],36,23),("field-full",[],1203,29),
                ("field-full",["--sampling","sample","--dense","representative","--slot","0"],385,29)):
            cmd=["plan",scope,"--station",station,"--target","firefox","--window","19:00-03:00",
                 "--timezone","Europe/Paris",*opts]
            app=program(arguments(cmd))
            self.assertEqual(app.header["total"],base+extra)
            self.assertEqual(len(app.header["collection"]["observedSteps"]),8)
            self.assertEqual(set(j.profile["target"] for j in app.plans.values()),{"firefox"})
            self.assertEqual(set(j.profile["schedule"]["timezone"] for j in app.plans.values()),{"Europe/Paris"})
            self.assertEqual(app.header["collection"]["station"],station)
            self.assertFalse(any(self.root.iterdir()))

    def test_programme_change_cannot_claim_old_receipts(self):
        a=self.build()
        a.execute(max_jobs=1)
        self.sensors[0]["profile"]["scenarios"].reverse()
        with self.assertRaises(Invalid):
            self.build().execute()
        self.assertEqual(packet.verify(packet.recover(a.root))["pending"],2)
