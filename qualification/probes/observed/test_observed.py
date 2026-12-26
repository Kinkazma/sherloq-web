"""Observer protocol, receipt recovery and deterministic input tests. No browser."""
from hashlib import sha256
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import zlib

from capture import packet,selection
from capture.receive import rows
from lab.codec import Invalid,ROOT,load
from lab.runtime import Fault,Process
from tests.support import Factory,FakeClock,inventory

from . import Observations,prepare_observation
from .chart import generate
from .driver import Instrument


def preset(name):
    return load(ROOT/"suites"/("observer-"+name+".json"))


def example(message,index):
    source=message["row"]
    mode,=message["modes"]
    reply={k:source[k] for k in ("id","config","operation","sizeMP","fixture")}
    reply.update(results=[dict(requested=mode,actual="unknown",functional="reported",outputs=[],
                witness=dict(measurement=dict(step="finished"),guard=dict(closed=True)))])
    return [(.1,dict(type="progress",attempt=message["attempt"],
                     detail=dict(requested=mode,phase="initial",observation=dict(size=54)))),
            (.1,dict(type="result",attempt=message["attempt"],result=reply))]


class ObserverTests(unittest.TestCase):
    def test_trufor_and_dinolizer_panels_require_a_matching_catalogue(self):
        from capture.edition import declared
        from probes.menus.catalogue_dinolizer import registry
        available=declared(registry()["selected"])
        for prefix in ("menu-","panel-"):
            for name in ("m2.trufor-v3","m2.trufor-mini2p","m2.dinolizer","m2.dinolizer-mini"):
                spec=dict(schema="sherloq.observer/1",name="interface",scenarios=[prefix+name])
                missing=dict(available,tools=[t for t in available["tools"] if t["id"]!=name])
                with self.subTest(scenario=prefix+name), self.assertRaisesRegex(Invalid,"Tool absent"):
                    prepare_observation(spec,None,None,missing)
                plan=prepare_observation(spec,None,None,available)
                self.assertEqual([j.row["fixture"] for j in plan.jobs],[prefix+name])
                self.assertEqual(plan.header["build"],available["identity"])

    def setUp(self):
        temp=tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root=Path(temp.name).resolve()
        self.clock=FakeClock()
        self.factory=Factory(self.clock,example)
        self.factory.unconfirmed=False
        for guard in (patch("lab.supervisor.classify",side_effect=AssertionError("Station classified an observation")),
                      patch("subprocess.Popen",side_effect=AssertionError("No subprocess in protocol tests"))):
            guard.start()
            self.addCleanup(guard.stop)

    def build(self,raw=None,path="observed",**kwargs):
        return Observations(self.root/path,raw or preset("interface"),clock=self.clock,station="1"*32,
                            launch=lambda state,*a,**kw:self.factory(*a,**kw),**kwargs)

    def test_scopes_and_deterministic_selection(self):
        for name,n in (("photos",8),("gradients",9),("interface",5),("comparison",1),("clones",1),
                       ("batch",1),("batch-export",1),("batch-resume",1)):
            with self.subTest(name=name):
                obj=self.build(preset(name))
                self.assertEqual(obj.header["total"],n)
                self.assertEqual(obj.header,self.build(preset(name)).header)
                self.assertFalse(obj.root.exists())
        self.assertEqual(self.factory.launches,0)

    def test_batch_export_is_independent_of_the_original_dialog(self):
        for preset_name,step,scenario in (("batch","lot","batch-ui"),("batch-export","lot-export","batch-export"),
                                          ("batch-resume","lot-reprise","batch-resume")):
            doc=preset(preset_name)
            self.assertEqual(doc["name"],"observer-"+preset_name)
            item,=doc["steps"]
            self.assertEqual(item["id"],step)
            plan=prepare_observation(item["profile"],None,None,inventory())
            self.assertEqual([j.row["fixture"] for j in plan.jobs],[scenario])
            self.assertEqual([j.row["operation"] for j in plan.jobs],["ui."+scenario])
            params=plan.jobs[0].row["params"]
            if scenario=="batch-resume":
                self.assertEqual(params["samples"],["native-01","native-02"])
                self.assertEqual(params["hashes"],[s["files"][0]["sha256"]
                                 for s in load(ROOT/"photos"/"inputs.json")["samples"][:2]])
            else:
                self.assertEqual(params,dict(scenario=scenario))
        self.assertEqual(self.factory.launches,0)

    def test_invalid_sensor_configuration_never_reaches_a_browser(self):
        raw=preset("interface")["steps"][0]["profile"]
        for delta in (dict(sizes=[1]),dict(scenarios=[]),dict(scenarios=["open-ui","open-ui"]),
                      dict(scenarios=["unknown"]),dict(target="webkit",gpuLaunch="enabled"),
                      dict(accelerated=True),dict(target="other")):
            with self.subTest(delta=delta),self.assertRaises(Invalid):
                prepare_observation(dict(raw,**delta),None,None,inventory())
        gradients=preset("gradients")["steps"][0]["profile"]
        for values in ([],[True],[2],[30,30]):
            with self.assertRaises(Invalid):
                prepare_observation(dict(gradients,sizes=values),None,None,inventory())
        with self.assertRaises(Invalid):
            self.build(positions=dict(slot=4))

    def test_resume_without_page_transport_and_replay_one_selection(self):
        plan=self.build()
        state=plan.execute(max_jobs=1)
        self.assertEqual((state["exitCode"],state["pending"]),(3,4))
        first=packet.recover(plan.root)
        self.assertEqual(packet.verify(first)["pending"],4)
        one=next(rows(first))
        self.assertEqual(one["attempts"][0]["pulses"][0]["progress"]["observation"]["size"],54)
        self.assertEqual(self.build().execute()["exitCode"],0)
        complete=packet.recover(plan.root)
        self.assertEqual(packet.verify(complete)["sessions"],5)
        self.assertNotIn("transport",complete["plan"])
        self.assertEqual(len(self.factory.jobs),5)
        ref=selection.prepare(complete,"interface",[one["request"]["id"]])
        replay=self.build(selection.suite(ref),"cible",selection=ref)
        self.assertEqual(replay.execute()["exitCode"],0)
        returned=packet.recover(replay.root)
        self.assertEqual(selection.parent(returned,complete)["tasks"],1)
        self.assertEqual(len(self.factory.jobs),6)
        self.assertEqual(self.factory.launches,self.factory.closed)

    def test_observer_scheduler_does_not_open_a_window_if_it_cannot_finish(self):
        obj=self.build()
        state=obj.execute(max_seconds=20)
        self.assertEqual(state["exitCode"],3)
        self.assertEqual(self.factory.launches,0)
        partial=packet.recover(obj.root)
        self.assertEqual(packet.verify(partial)["pending"],5)
        self.assertEqual(len(list(rows(partial,flag=["no-start"]))),5)

    def test_short_menu_admission_keeps_calculation_deadlines_and_historical_recall(self):
        raw=preset("menu")
        raw["steps"][0]["profile"]["scenarios"]=["menu-detail.wavelets"]
        obj=self.build(raw)
        limits=obj.plans["menus"].profile["limits"]
        self.assertEqual([limits[k] for k in ("caseSeconds","contactSeconds")],[60,60])
        self.assertEqual(obj.execute(max_seconds=130)["pending"],1)
        self.assertFalse(self.factory.launches)
        self.assertEqual(self.build(raw).execute(max_seconds=300)["pending"],0)
        self.assertEqual(self.factory.launches,1)
        raw["steps"][0]["profile"]["scenarios"]=["panel-detail.wavelets"]
        long=self.build(raw,"follow")
        self.assertEqual(long.plans["menus"].profile["limits"]["caseSeconds"],360)
        self.assertEqual(long.execute(max_seconds=300)["pending"],1)
        self.assertEqual(self.factory.launches,1)
        raw["steps"][0]["profile"]["scenarios"]=["menu-detail.wavelets"]
        def historical(*args,**kwargs):
            return prepare_observation(*args,prior_menu=True)
        with patch("probes.observed.prepare_observation",historical):
            old=self.build(raw,"initial")
            self.assertEqual(old.execute()["pending"],0)
        first=packet.recover(old.root)
        spec=selection.prepare(first,"menus",[next(rows(first))["request"]["id"]],candidate=True)
        replay=self.build(selection.suite(spec),"again",selection=spec)
        self.assertEqual(replay.plans["menus"].profile["limits"]["caseSeconds"],360)
        self.assertEqual(replay.execute()["pending"],0)
        self.assertEqual(selection.parent(packet.recover(replay.root),first)["tasks"],1)

    def test_fault_keeps_the_last_measurement_step_on_retry(self):
        def sequence(msg,i):
            if i==1:
                return [example(msg,i)[0],(.1,Fault("CRASHED","test-renderer",retry=True))]
            return example(msg,i)
        self.factory.steps=sequence
        obj=self.build()
        state=obj.execute()
        self.assertEqual(state["exitCode"],0)
        doc=packet.recover(obj.root)
        failed=next(rows(doc,flag=["previous-crashed"]))
        self.assertEqual(failed["attempts"][0]["phase"],"initial")
        self.assertEqual(failed["collection"],"received")
        self.assertEqual(packet.verify(doc)["attempts"],6)

    def test_driver_preserves_measures_and_unavailable_route(self):
        row=next(iter(self.build().plans.values())).jobs[0].row
        worker=Instrument.__new__(Instrument)
        with patch.object(Process,"send") as send:
            worker.send(dict(row=row,attempt="token",modes=["auto"]),lambda:5)
            self.assertEqual(send.call_args.args[0]["interaction"],row["params"]["scenario"])
        self.assertEqual(worker.receive(lambda:5)["detail"]["phase"],"instrument")
        answer=dict(status="failed",reason="selector",step="load")
        report=dict(type="observed",answer=answer,attempt="token",guard=dict(closed=True))
        with patch.object(Process,"receive",return_value=report):
            out=worker.receive(lambda:5)["result"]["results"][0]
            self.assertEqual((out["functional"],out["actual"],out["error"]["phase"]),("failed","unknown","load"))
            self.assertEqual(out["witness"]["measurement"],answer)
            report["answer"]=dict(unsupported="no-verified-dispatch")
            self.assertEqual(worker.receive(lambda:5)["result"]["results"][0]["functional"],"not-run")
            report["attempt"]="not-this-job"
            with self.assertRaises(Fault):
                worker.receive(lambda:5)

    def test_1mp_deterministic_png_bytes_and_decoded_samples(self):
        raw,file_hash,pixel_hash=generate(1)
        self.assertEqual(sha256(raw).hexdigest(),file_hash)
        self.assertEqual(raw[:8],b"\x89PNG\r\n\x1a\n")
        i=raw.index(b"IDAT")
        stream=zlib.decompress(raw[i+4:i+4+int.from_bytes(raw[i-4:i],"big")])
        self.assertEqual(len(stream),3001000)
        digest=sha256(b"1000x1000 rgba8\n")
        row=bytearray(b"\xff"*4000)
        for start in range(0,len(stream),3001):
            self.assertEqual(stream[start],0)
            for c in range(3):
                row[c::4]=stream[start+1+c:start+3001:3]
            digest.update(row)
        self.assertEqual(digest.hexdigest(),pixel_hash)
        with self.assertRaises(Invalid):
            generate(2)
