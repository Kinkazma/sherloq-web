"""Receipt integrity including partial returns, independent of Playwright and product assets."""
from contextlib import contextmanager
from copy import deepcopy
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from uuid import uuid4

from lab.codec import Invalid,load,save,sha,encode
from lab.runtime import Fault
from port.test_program import unit,suite
from port.test_port import Loop
from tests.support import FakeClock,answer,checkpoint,ready
from .station import Collection
from . import packet,selection
from .receive import rows


def reseal(doc):
    for entry in doc["stages"].values():
        previous=sha(entry["manifest"])
        for event in entry["events"]:
            event["previous"]=previous
            event["sha256"]=previous=selection.digest(event)
        entry["head"]=previous
    doc["sha256"]=selection.digest(doc)


class Destinations(unittest.TestCase):
    def test_return_cannot_collide_with_future_control_files_or_steps(self):
        with tempfile.TemporaryDirectory() as folder:
            root=Path(folder).resolve()/"run.json"
            for path in (root,root/"plan.json",root/"ORDERS.json",root/"progress.json",
                         root/"steps"/"demo"/"data.json.gz",root/"owner.lock"/"nested.json"):
                with self.subTest(path=path),self.assertRaises(Invalid):
                    packet.validate_destination(path,root)
            for path in (root.parent/"run.json.gz",root/"return.json.gz",root/"OUT"/"plan.json"):
                packet.validate_destination(path,root)
            self.assertFalse(root.exists())


class Wire(Loop):
    def receive(self,remaining):
        self.clock.wait(.050)
        event=next(self.events)
        if isinstance(event,Exception):
            raise event
        if event["type"]=="result" or event.get("detail",{}).get("receipt"):
            self.serial+=1
            self.pending=dict(session=self.handshake["session"],serial=self.serial,attempt=event["attempt"],
                              previousRetransmissions=0,kind="end" if event["type"]=="result" else "checkpoint")
        return event


class Case(unittest.TestCase):
    def setUp(self):
        temp=tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root=Path(temp.name).resolve()
        self.clock=FakeClock()
        self.calls=[]
        self.events=lambda m:[checkpoint(m),answer(m)]
        self.spec=suite(unit("first"),unit("second",["first"]))
        self.program=self.build()
        guard=patch("lab.supervisor.classify",side_effect=AssertionError("Station invoked a verdict"))
        spawn=patch("subprocess.Popen",side_effect=AssertionError("No subprocess in protocol tests"))
        for g in (guard,spawn):
            g.start()
            self.addCleanup(g.stop)

    def build(self,name="work",spec=None,**kwargs):
        return Collection(self.root/name,spec or self.spec,clock=self.clock,launch=self.launch,
                          station="e"*32,**kwargs)

    @contextmanager
    def launch(self,state,*args,**unused):
        wire=Wire(state,self.clock)
        wire.handshake.update(session=uuid4().hex,page=uuid4().hex)
        def send(message,remaining):
            self.assertTrue(message["collect"])
            self.calls.append(message)
            wire.events=iter(self.events(message))
        wire.send=send
        with wire(*args):
            yield wire

    def test_only_admission_closes_while_a_silent_or_talking_calculation_continues(self):
        def delayed(job):
            self.assertIsNone(job["timeout"])
            self.clock.wait(5400)
            yield dict(type="progress",attempt=job["attempt"],detail={"phase":"run"})
            for _ in range(600):
                self.clock.wait(1)
                yield dict(type="progress",attempt=job["attempt"],detail={"phase":"heartbeat"})
            yield checkpoint(job)
            yield answer(job)
        self.events=delayed
        summary=self.program.execute(max_seconds=30)
        self.assertEqual((summary["answered"],len(self.calls)),(1,1))
        doc=packet.collect(self.program)
        self.assertEqual(packet.verify(doc)["pending"],1)
        events=doc["stages"]["first"]["events"]
        end=next(e for e in events if e["kind"]=="end")
        self.assertEqual(end["status"],"RECORDED")
        live=end["result"]["activity"]
        self.assertTrue(live["admissionClosed"])
        self.assertEqual(live["heartbeats"],600)
        self.assertGreaterEqual(live["longestGap"],5400)
        self.assertEqual(live["receipts"],1)
        self.assertLess(len(events),20)
        self.assertEqual(self.build().execute()["exitCode"],0)
        self.assertEqual(len(self.calls),2)

    def test_recovered_transport_and_transition_share_the_receipt_timestamp(self):
        # A frozen test clock used to hide a second, later sample emitted
        # immediately before the progress event that triggered it.
        def tick():
            self.clock.wait(.0001)
            return self.clock.t
        self.clock.monotonic=tick
        def delayed(job):
            for missing,phase in ((1,"import"),(2,"output")):
                yield dict(type="progress",attempt=job["attempt"],detail={
                    "phase":phase,"requested":"cpu","deferredOmitted":missing})
            yield checkpoint(job)
            yield answer(job)
        self.events=delayed
        self.assertEqual(self.program.execute(max_jobs=1)["answered"],1)
        events=packet.collect(self.program)["stages"]["first"]["events"]
        elapsed=[e["elapsed"] for e in events if "elapsed" in e]
        self.assertEqual(elapsed,sorted(elapsed))
        for phase in ("import","output"):
            pulses=[e for e in events if e["kind"]=="pulse" and e["phase"]==phase]
            self.assertEqual(len(pulses),2)
            self.assertEqual(pulses[0]["elapsed"],pulses[1]["elapsed"])
        self.assertEqual(self.build().execute()["exitCode"],0)
        self.assertEqual(len(self.calls),2)

    def test_transport_counters_survive_a_short_recovery_without_repeating_the_heartbeat(self):
        def delayed(job):
            for misses,omitted in [(1,0),(2,3),(1,3),(True,-1),(None,2**60)]+[(2,3)]*50:
                yield dict(type="progress",attempt=job["attempt"],detail={
                    "phase":"heartbeat","heartbeatMisses":misses,"deferredOmitted":omitted})
            yield checkpoint(job)
            yield answer(job)
        self.events=delayed
        self.assertEqual(self.program.execute(max_jobs=1)["answered"],1)
        doc=packet.collect(self.program)
        events=doc["stages"]["first"]["events"]
        end=next(e for e in events if e["kind"]=="end")
        counters=end["result"]["activity"]
        self.assertEqual((counters["heartbeatMisses"],counters["deferredOmitted"],counters["clockSamples"]),(2,3,0))
        self.assertEqual(len([e for e in events if "activity" in e.get("progress",{})]),2)
        self.assertEqual(packet.status(self.program.root)["steps"][0]["activity"],counters)
        tracking=packet.status(self.program.root)["steps"][0]["tracking"]
        self.assertEqual((tracking["receipt"],tracking["contactIncident"]),("received","missed-ack"))

    def test_same_phase_counters_waits_and_delivery_remain_independent(self):
        readings=[]
        def delayed(job):
            def pulse(phase,**detail):
                return dict(type="progress",attempt=job["attempt"],detail=dict(phase=phase,**detail))
            for message in (
                pulse("run",completed=1,total=4),pulse("run",completed=2,total=4),
                pulse("run",completed=2,total=4),pulse("heartbeat",source="driver"),
                pulse("heartbeat",source="page"),pulse("resource-wait",waitStage="waiting"),
                pulse("heartbeat",source="page"),pulse("resource-wait",waitStage="resumed"),
                pulse("dependency-wait",pending=1),pulse("dependency-resumed",pending=0),
                pulse("run",completed=3,total=4),checkpoint(job)):
                yield message
                readings.append(packet.status(self.program.root)["steps"][0]["tracking"])
            yield answer(job)
        self.events=delayed
        self.program.execute(max_jobs=1)
        self.assertEqual([r["state"] for r in readings],[
            "indeterminate","advance","indeterminate","indeterminate","indeterminate",
            "resource-wait","resource-wait","indeterminate","dependency-wait","indeterminate",
            "advance","checkpoint"])
        self.assertEqual(readings[4]["heartbeats"],dict(driver=1,page=1))
        self.assertEqual(readings[10]["lastAdvance"]["before"],2)
        end=packet.status(self.program.root)["steps"][0]["tracking"]
        self.assertEqual((end["state"],end["advances"]),("received",2))
        self.assertEqual(end["confirmation"],"confirmed")

    def test_overlapping_declared_waits_do_not_cancel_each_other(self):
        from .tracking import reading
        events=[dict(kind="pulse",phase="resource-wait",progress=dict(waitStage="waiting")),
                dict(kind="pulse",phase="dependency-wait",progress=dict(pending=1))]
        self.assertEqual(reading(events)["waits"],["dependency","resource"])
        events.append(dict(kind="pulse",phase="dependency-cleared",progress=dict(pending=0)))
        self.assertEqual(reading(events)["state"],"resource-wait")
        events.append(dict(kind="pulse",phase="resource-wait",progress=dict(waitStage="resumed")))
        self.assertEqual(reading(events)["state"],"indeterminate")

    def test_panel_progress_needs_a_comparable_scale_and_active_work(self):
        from .tracking import reading
        def panel(n,**state):
            return dict(kind="pulse",phase="waiting",progress=dict(observation=dict(progress=n,**state)))
        events=[panel(.1,state="busy"),panel(.2,state="busy"),panel(.9,busy=False)]
        self.assertEqual((reading(events)["uiAdvances"],reading(events)["advances"]),(1,0))
        events.append(panel(300,busy=True,busySeen=True,updates=3))
        self.assertEqual(reading(events)["uiAdvances"],1)
        events.append(panel(450,busy=True,busySeen=True,updates=4))
        tracking=reading(events)
        self.assertEqual(tracking["lastUiAdvance"]["total"],1000)
        self.assertEqual((tracking["state"],tracking["uiAdvances"],tracking["advances"]),("ui-advance",2,0))
        self.assertNotIn("lastAdvance",tracking)

    def test_interleaved_groups_attempts_and_parallel_waits_remain_separate(self):
        from .tracking import reading
        def pulse(group,attempt,n):
            return dict(kind="pulse",phase="work",progress=dict(group=group,groupAttempt=attempt,completed=n))
        def wait(group,stage,request=1):
            return dict(kind="pulse",phase="resource-wait",progress=dict(
                group=group,requestId=request,waitStage=stage,resource="private/path"))
        events=[pulse("private-a",1,2),pulse("private-b",1,9),pulse("private-a",2,5)]
        self.assertEqual(reading(events)["advances"],0)
        events.extend([pulse("private-a",1,3),pulse("private-b",1,12),pulse("private-a",2,6),
                       wait("a","waiting"),wait("b","waiting"),wait("b","waiting",2)])
        self.assertEqual(reading(events)["waitCounts"],{"resource":3})
        events.extend([wait("a","resumed"),wait("b","resumed"),wait("b","resumed")])
        tracking=reading(events)
        self.assertEqual(tracking["state"],"resource-wait")
        self.assertEqual(tracking["waitCounts"],{"resource":1})
        self.assertEqual((tracking["advances"],tracking["lastAdvance"]["before"]),(3,5))
        self.assertNotIn("private",str(tracking))
        events.append(wait("b","resumed",2))
        self.assertEqual(reading(events)["state"],"indeterminate")
        for slot,stage in [(1,"waiting"),(2,"waiting"),(1,"resumed")]:
            events.append(dict(kind="pulse",phase="resource-wait",progress=dict(
                stage=stage,slot=slot,groupSlot=slot,groupAttempt=3)))
        self.assertEqual(reading(events)["waitSlots"],[dict(kind="resource",slot=2,groupSlot=2,groupAttempt=3)])

    def test_panel_and_work_counters_stay_distinct_through_recording_and_delivery(self):
        def delayed(job):
            for slot,group,n in [(1,1,3),(2,2,9),(1,1,4),(2,2,10)]:
                yield dict(type="progress",attempt=job["attempt"],detail=dict(
                    phase="work",slot=slot,groupSlot=group,groupAttempt=2,attempt=1,completed=n,total=12))
            for n in (.15,.45):
                yield dict(type="progress",attempt=job["attempt"],detail=dict(phase="panel-sample",panel=n))
            yield answer(job)
        self.events=delayed
        self.program.execute(max_jobs=1)
        row=packet.status(self.program.root)["steps"][0]
        self.assertEqual((row["activity"]["advances"],row["activity"]["uiAdvances"]),(2,1))
        last=row["tracking"]["lastAdvance"]
        self.assertEqual([last[k] for k in ("before","after","slot","groupSlot","groupAttempt","attempt")],
                         [9,10,2,2,2,1])
        self.assertEqual(row["tracking"]["lastUiAdvance"]["counter"],"panel")

    def test_repeated_graph_interval_and_its_first_crossing_survive_delivery(self):
        readings=[]
        def delayed(job):
            for attempt,n in [(1,1),(1,888),(2,1),(2,888),(2,None),(2,889),(2,892)]:
                details=dict(requested="cpu",phase="kernel",slot=attempt,seriesSlot=1,groupSlot=2,
                             groupAttempt=attempt,attempt=attempt,completed=n,total=892)
                if n is None:
                    self.clock.wait(5400)
                    details=dict(phase="heartbeat",source="page")
                yield dict(type="progress",attempt=job["attempt"],detail=details)
                readings.append(packet.status(self.program.root)["steps"][0]["tracking"])
            yield answer(job)
        self.events=delayed
        self.assertEqual(self.program.execute(max_jobs=1)["answered"],1)
        self.assertNotIn("seriesCrossings",readings[1])
        first,repeated,alive,crossing=readings[2:6]
        self.assertEqual(first["lastSeriesComparison"]["observed"],1)
        self.assertEqual((repeated["advances"],repeated["seriesCrossings"]),(2,0))
        self.assertEqual((alive["signal"],alive["seriesCrossings"]),("heartbeat",0))
        self.assertEqual(alive["lastSeriesComparison"],repeated["lastSeriesComparison"])
        self.assertFalse(repeated["lastSeriesComparison"]["abovePrior"])
        last=crossing["lastSeriesComparison"]
        self.assertEqual((last["priorHigh"],last["observed"],last["abovePrior"]),(888,889,True))
        self.assertEqual((last["priorAttempt"],last["groupAttempt"]),(1,2))
        row=packet.status(self.program.root)["steps"][0]
        self.assertEqual((row["tracking"]["seriesCrossings"],row["tracking"]["receipt"]),(1,"received"))
        raw=packet.collect(self.program)["stages"]["first"]["events"]
        self.assertTrue(any(p.get("seriesSlot")==1 and p.get("completed")==889 for p in
                            (event.get("progress",{}) for event in raw)))

    def test_only_identified_graph_counts_can_cross_a_prior_bound(self):
        from .tracking import reading
        def pulse(attempt,value,mode="auto",phase="kernel",**overrides):
            data=dict(slot=attempt,groupSlot=1,seriesSlot=2,groupAttempt=attempt,attempt=attempt,
                      completed=value,total=892)
            data.update(overrides)
            return dict(kind="pulse",phase=phase,requested=mode,progress=data)
        first=pulse(1,888)
        for change in (dict(mode="cpu"),dict(phase="other"),dict(seriesSlot=3),
                       dict(total=900),dict(groupSlot=2),dict(groupAttempt=1),
                       dict(seriesSlot=True),dict(seriesSlot=33),dict(seriesSlot=None)):
            self.assertNotIn("seriesCrossings",reading([first,pulse(2,889,**change)]))
        legacy=[pulse(i,v) for i,v in [(1,888),(2,1),(2,888)]]
        for e in legacy:
            del e["progress"]["seriesSlot"]
        self.assertNotIn("lastSeriesComparison",reading(legacy))
        self.assertEqual(reading(legacy)["advances"],1)
        chain=[first,pulse(2,12),pulse(1,890),pulse(3,889)]
        result=reading(chain)
        self.assertEqual((result["seriesCrossings"],result["lastSeriesComparison"]["priorHigh"]),(1,888))
        self.assertEqual(result["lastSeriesComparison"]["priorAttempt"],1)
        self.assertEqual(result["state"],"indeterminate") # first observation of attempt 3
        chain.append(dict(kind="pulse",phase="page-loss"))
        self.assertEqual(reading(chain)["state"],"contact-incident")
        self.assertEqual(reading(chain)["seriesCrossings"],1)
        self.assertNotIn("seriesCrossings",reading([first,dict(kind="checkpoint"),pulse(2,892)]))

    def test_v3_reopen_and_actual_work_stay_distinct_even_after_sampling_limits(self):
        samples=[("recover",0,1,1,0,0),("recover",1,1,2,0,0),("work",38250,1875000,2,17,1),
                 ("recover",0,1,2,29,1),("recover",1,1,3,29,1)]
        def delayed(job):
            def pulse(**fields):
                return dict(type="progress",attempt=job["attempt"],detail=dict(requested="cpu",**fields))
            for i in range(120):
                yield pulse(phase="unit"+str(i),completed=1,total=1)
            for slot,(step,value,total,attempt,rows,units) in enumerate(samples,1):
                yield pulse(phase="kernel",v3Slot=1,slot=slot,v3Step=step,completed=value,total=total,
                            attempt=attempt,rowsDone=rows,restoredUnits=units,recoveryStage="private")
            yield pulse(phase="heartbeat",source="page")
            yield answer(job)
        self.events=delayed
        self.assertEqual(self.program.execute(max_jobs=1)["answered"],1)
        doc=packet.collect(self.program)
        raw=[e["progress"] for e in doc["stages"]["first"]["events"] if "v3Slot" in e.get("progress",{})]
        fields=("v3Step","completed","total","attempt","rowsDone","restoredUnits")
        self.assertEqual([tuple(p[k] for k in fields) for p in raw],samples)
        self.assertNotIn("private",str(raw))
        end=packet.status(self.program.root)["steps"][0]["tracking"]
        self.assertEqual(tuple(end["lastV3"][k] for k in fields),samples[-1])
        self.assertEqual(end["heartbeats"],dict(page=1))
        path=self.root/"v3.json.gz"
        packet.write(path,doc)
        self.assertEqual(packet.read(path),doc)

    def test_v3_counter_scope_and_interrupted_replay(self):
        from .tracking import reading
        def pulse(**overrides):
            counters=dict(v3Step="recover",v3Slot=1,attempt=2,completed=1,total=1,rowsDone=0,restoredUnits=0)
            counters.update(overrides)
            return dict(kind="pulse",phase="kernel",requested="auto",progress=counters)
        for bad in (dict(v3Slot=33),dict(attempt=True),dict(rowsDone=-1),dict(restoredUnits=2**53),
                    dict(v3Step="private"),dict(total=None),dict(completed=2)):
            self.assertNotIn("lastV3",reading([pulse(**bad)]))
        loss=dict(kind="pulse",phase="page-loss")
        failed=reading([pulse(),loss])
        self.assertEqual((failed["state"],failed["lastV3"]["restoredUnits"]),("contact-incident",0))
        resumed=reading([pulse(),pulse(v3Step="resumed",rowsDone=12,restoredUnits=1),loss])
        self.assertEqual((resumed["lastV3"]["rowsDone"],resumed["lastV3"]["restoredUnits"]),(12,1))
        self.assertEqual(resumed["state"],"contact-incident")

    def test_only_a_comparable_increase_is_evidence_even_in_a_legacy_journal(self):
        from .tracking import reading
        def sample(n,mode="auto",slot=1,total=8):
            return dict(kind="pulse",phase="inference",requested=mode,
                        progress=dict(completed=n,total=total,slot=slot))
        chain=[sample(4),sample(3),sample(4),sample(5,"cpu"),sample(6,slot=2),sample(7,total=12)]
        self.assertNotEqual(reading(chain)["state"],"advance")
        chain.append(sample(8,total=12))
        self.assertEqual(reading(chain)["advances"],1)
        chain.extend([dict(kind="pulse",phase="inference",progress={"activity":{"heartbeats":15}}),
                      dict(kind="pulse",phase="after-sample",progress={"observation":{
                          "moves":200,"busy":True,"progress":.4,"samples":500}})])
        self.assertEqual(reading(chain)["state"],"indeterminate")
        chain.append(dict(kind="end",error={"code":"page-closed"}))
        self.assertEqual(reading(chain)["state"],"contact-incident")

    def test_repeated_values_stay_compact_and_the_clock_cannot_cancel_silent_work(self):
        def delayed(job):
            for i in range(600):
                self.clock.wait(100)
                yield dict(type="progress",attempt=job["attempt"],detail={
                    "phase":"kernel","completed":3,"total":8,"index":i})
            yield answer(job)
        self.events=delayed
        self.assertEqual(self.program.execute(max_seconds=30)["answered"],1)
        live=packet.status(self.program.root)["steps"][0]
        self.assertEqual(live["tracking"]["advances"],0)
        self.assertEqual(live["tracking"]["receipt"],"received")
        self.assertLess(live["events"],24)

    def test_transport_returned_only_on_checkpoint_or_only_on_result(self):
        for via in ("checkpoint","result"):
            def short(job):
                ack=checkpoint(job)
                reply=answer(job)
                if via=="checkpoint":
                    ack["detail"].update(heartbeatMisses=2,progressMisses=5,deferredOmitted=1)
                    yield ack
                else:
                    reply["result"]["pageTransport"]=dict(heartbeatMisses=2,progressMisses=5,deferredOmitted=1)
                yield reply
            self.events=short
            program=self.build(via)
            self.assertEqual(program.execute(max_jobs=1)["answered"],1)
            latest=packet.status(program.root)["steps"][0]
            self.assertEqual(latest["record"],"RECORDED")
            self.assertEqual(latest["receipts"],int(via=="checkpoint"))
            self.assertEqual(latest["activity"]["heartbeatMisses"],2)
            self.assertEqual(latest["activity"]["progressMisses"],5)
            self.assertEqual(latest["activity"]["deferredOmitted"],1)

    def test_main_loop_stop_is_neither_a_silence_nor_a_browser_crash(self):
        from lab.runtime import unpack
        for phase in ("startup","next","task","result","confirm"):
            for kind in ("heartbeat","progress","heartbeat and progress"):
                with self.assertRaises(Fault) as caught:
                    unpack(dict(type="error",message="Page loop stopped "+phase+" after missed "+kind))
                self.assertEqual(caught.exception.code,"page-loop-"+phase)
                self.assertEqual(caught.exception.retry,phase=="next")
        with self.assertRaises(Fault) as other:
            unpack(dict(type="error",message="Page closed"))
        self.assertEqual(other.exception.code,"page-closed")

    def test_lost_process_after_estimate_is_still_replayable(self):
        def delayed(job):
            if len(self.calls)==1:
                self.clock.wait(5000)
                yield Fault("CRASHED","worker-eof",retry=True)
            else:
                yield checkpoint(job)
                yield answer(job)
        self.events=delayed
        self.assertEqual(self.program.execute(max_seconds=30)["exitCode"],3)
        self.assertEqual(len(self.calls),1)
        tracking=packet.status(self.program.root)["steps"][0]["tracking"]
        self.assertEqual((tracking["state"],tracking["contactIncident"]),("contact-incident","worker-eof"))
        # A retry cannot start with just the startup and reserve time left.
        self.assertEqual(self.build().execute(max_seconds=10)["exitCode"],3)
        self.assertEqual(len(self.calls),1)
        self.assertEqual(self.build().execute()["exitCode"],0)
        d=packet.collect(self.program)
        self.assertEqual(packet.verify(d)["attempts"],3)
        ends=[e for e in d["stages"]["first"]["events"] if e["kind"]=="end"]
        self.assertEqual([e["status"] for e in ends],["CRASHED","RECORDED"])

    def test_partial_and_resume(self):
        x=self.program.execute(max_jobs=1)
        self.assertEqual((x["exitCode"],x["answered"],len(self.calls)),(3,1,1))
        first=packet.collect(self.program)
        self.assertEqual(packet.verify(first)["pending"],1)
        self.assertEqual(self.build().execute()["exitCode"],0)
        data=packet.collect(self.program)
        self.assertEqual(data["stages"]["first"],first["stages"]["first"])
        self.assertEqual(packet.verify(data)["requested"],2)
        self.assertEqual(self.build().execute()["exitCode"],0)
        self.assertEqual(packet.collect(self.program),data)
        self.assertEqual(len(self.calls),2)
        for suffix in ("json","json.gz"):
            path=self.root/("returned."+suffix)
            self.assertEqual(packet.write(path,data),packet.write(path,data))
            self.assertEqual(packet.read(path),data)
            with self.assertRaises(Invalid):
                packet.write(path,first)

    def test_status_uses_committed_records_even_under_a_live_lock(self):
        readings=[]
        def delayed(job):
            self.clock.wait(5400)
            yield dict(type="progress",attempt=job["attempt"],detail={"phase":"compute"})
            readings.append(packet.status(self.program.root))
            yield checkpoint(job)
            readings.append(packet.status(self.program.root))
            yield answer(job)
        self.events=delayed
        self.assertEqual(self.program.execute(max_seconds=30)["exitCode"],3)
        a,b=[r["steps"][0] for r in readings]
        self.assertIsNone(a["end"])
        self.assertEqual(a["marker"],"compute")
        self.assertEqual(a["receipts"],0)
        self.assertTrue(a["activity"]["admissionClosed"])
        self.assertEqual(b["receipts"],1)
        self.assertEqual(packet.status(self.program.root)["steps"][0]["record"],"RECORDED")
        with self.assertRaises(Invalid):
            packet.status(self.program.root,expected="0"*64)

    def test_status_changes_are_between_verified_samples_of_one_attempt(self):
        baseline=self.root/"first-read.json"
        current=[]
        def delayed(job):
            self.clock.wait(16)
            for step in range(5):
                yield dict(type="progress",attempt=job["attempt"],detail={"phase":"heartbeat"})
                if step==0:
                    save(baseline,packet.status(self.program.root))
                    current.append(packet.status(self.program.root,since=baseline))
            self.clock.wait(31)
            yield dict(type="progress",attempt=job["attempt"],detail={"phase":"compute"})
            yield checkpoint(job)
            current.append(packet.status(self.program.root,since=baseline))
            yield answer(job)
        self.events=delayed
        self.program.execute(max_seconds=30)
        quiet,active=[r["since"] for r in current]
        self.assertEqual((quiet["events"],quiet["steps"]),(0,[]))
        change,=active["steps"]
        self.assertEqual((change["checkpoints"],change["starts"],change["ends"]),(1,0,0))
        self.assertGreaterEqual(change["clockRecords"],1)
        self.assertEqual(change["sampleIncreases"]["counts"]["heartbeats"],5)
        self.assertEqual(packet.status(self.program.root,since=baseline)["since"]["steps"][0]["ends"],1)

    def test_status_since_partial_return_checks_identity_and_chain(self):
        self.program.execute(max_jobs=1)
        before=self.root/"partial.json.gz"
        packet.write(before,packet.collect(self.program))
        old=packet.status(self.program.root)
        self.build().execute()
        delta=packet.status(self.program.root,since=before)["since"]
        change,=delta["steps"]
        self.assertEqual((change["step"],change["starts"],change["ends"],change["checkpoints"]),
                         ("second",1,1,1))
        self.assertNotIn("sampleIncreases",change)
        path=self.root/"prior.json"
        for what in ("modified","wrong-campaign","bad-head","beyond","duplicate"):
            d=deepcopy(old)
            if what=="modified":
                d["pending"]+=1
            else:
                if what=="wrong-campaign":
                    d["campaign"]="0"*32
                elif what=="bad-head":
                    d["steps"][0]["head"]="0"*64
                elif what=="beyond":
                    d["steps"][0]["events"]+=500
                else:
                    d["steps"]*=2
                d["sha256"]=packet.digest(d)
            save(path,d)
            with self.subTest(what=what),self.assertRaises(Invalid):
                packet.status(self.program.root,since=path)

    def test_counter_comparison_stops_at_the_end_of_the_original_attempt(self):
        anchor=self.root/"anchor.json"
        first=unit("first")
        first["profile"]["select"]["cases"].append("file.hex-default-1mp")
        self.program=self.build(spec=suite(first))
        def delayed(job):
            self.clock.wait(16)
            for step in range(6 if len(self.calls)==1 else 2):
                yield dict(type="progress",attempt=job["attempt"],detail={"phase":"heartbeat"})
                if step==0 and len(self.calls)==1:
                    save(anchor,packet.status(self.program.root))
            yield answer(job)
        self.events=delayed
        self.program.execute()
        delta=packet.status(self.program.root,since=anchor)["since"]
        self.assertEqual(len(self.calls),2)
        self.assertEqual(delta["steps"][0]["ends"],2)
        self.assertEqual(delta["steps"][0]["sampleIncreases"]["attempt"],self.calls[0]["attempt"])
        self.assertEqual(delta["steps"][0]["sampleIncreases"]["counts"]["heartbeats"],6)

    def test_ack_and_prerequisite_even_if_resealed(self):
        self.program.execute()
        source=packet.collect(self.program)
        for key in ("link","token","prior","missing"):
            with self.subTest(key=key):
                data=deepcopy(source)
                part=data["stages"]["second"]
                ack=next(e["ack"] for e in part["events"] if e["kind"]=="page-ack")
                if key=="link":
                    ack["link"]="f"*64
                elif key=="token":
                    ack["token"]["session"]="e"*32
                elif key=="prior":
                    part["manifest"]["shard"]["parent"]["prerequisites"]["first"]="e"*64
                else:
                    data["stages"]["first"]["events"]=[]
                reseal(data)
                with self.assertRaises(Invalid):
                    packet.verify(data)

    def test_cut_before_ack(self):
        self.program.execute(max_jobs=1)
        path=self.root/"work"/"steps"/"first"/"events.jsonl"
        events=path.read_bytes().splitlines(keepends=True)
        i=next(i for i,e in enumerate(events) if b'"kind":"page-ack"' in e)
        path.write_bytes(b"".join(events[:i])+events[i][:17])
        with self.assertRaises(Invalid):
            packet.collect(self.program)
        # Simulate the cut before first publication by removing the *test copy's* witness.
        (self.root/"work"/"progress.json").unlink()
        doc=packet.collect(self.program)
        self.assertEqual(packet.verify(doc)["fragments"],1)
        self.assertIn("page-ack-missing",next(rows(doc))["flags"])
        tracking=packet.status(self.program.root)["steps"][0]["tracking"]
        self.assertEqual((tracking["receipt"],tracking["confirmation"]),("received","pending"))
        self.assertIsNone(tracking["contactIncident"])
        self.assertEqual(path.read_bytes(),b"".join(events[:i])+events[i][:17])

    def test_closed_cpu_then_silent_gpu_then_no_auto(self):
        step=unit("a")
        step["profile"].update(modes=["cpu","accelerated","auto"],select=dict(cases=["detail.gradient-sobel-1mp"]))
        obj=self.build("break",suite(step))
        def events(job):
            return [checkpoint(job),dict(type="progress",attempt=job["attempt"],detail=dict(
                        requested="accelerated",phase="run",backend="webgpu")),Fault("TIMEOUT","case-deadline")]
        self.events=events
        self.assertEqual(obj.execute()["exitCode"],0)
        packet1=packet.collect(obj)
        self.assertEqual(packet.verify(packet1)["reportedModes"],1)
        row=next(rows(packet1))
        self.assertEqual(row["status"],"TIMEOUT")
        cpu,gpu,auto=row["modes"]
        self.assertEqual((cpu["actual"],cpu["output"]["batchMs"]),("cpu",15))
        self.assertIn("checkpoint-only",cpu["flags"])
        self.assertIn("pulse-without-output",gpu["flags"])
        self.assertEqual(auto["pulseSeqs"],[])
        self.assertEqual(gpu["output"],None)

    def test_record_product_declaration_before_page_loss_without_a_result(self):
        from .receive import compact
        step=unit("a")
        step["profile"].update(modes=["accelerated"],select=dict(cases=["detail.gradient-sobel-1mp"]))
        obj=self.build("batch-lost",suite(step))
        observed=dict(index=0,state="done",files=1,actual="cpu",command="webgpu",
                      fallbacks=[dict(owner="metrics",field="backendFallback",reason="MEMORY_LIMIT",message="a path")],
                      exportError="OPFS",error="not a code",url="private")
        self.events=lambda job:[dict(type="progress",attempt=job["attempt"],detail=dict(
            requested="accelerated",phase="output",backend="webgpu",
            batch=dict(images=1,runs=1,outputs=[observed]))),Fault("TIMEOUT","case-deadline")]
        obj.execute()
        doc=packet.collect(obj)
        self.assertEqual(packet.verify(doc)["reportedModes"],0)
        line=compact(next(rows(doc,flag=["batch-reported-fallback"])))
        self.assertIn("batch-error",line["flags"])
        self.assertIn("batch-cpu-for-gpu-request",line["flags"])
        self.assertIn("missing-mode",line["flags"])
        self.assertIsNone(line["modes"][0]["actual"])
        snapshot=line["batches"][0]["batch"]["outputs"][0]
        self.assertEqual(snapshot["fallbacks"],[dict(owner="metrics",field="backendFallback",reason="MEMORY_LIMIT")])
        self.assertEqual(snapshot["exportError"],"OPFS")
        self.assertTrue({"url","error"}.isdisjoint(snapshot))

    def test_two_successive_replays(self):
        obj=self.program
        obj.execute()
        for i in range(2):
            data=packet.collect(obj)
            orig=next(rows(data))["request"]["id"]
            spec=selection.prepare(data,"first",[orig])
            obj=self.build("replay"+str(i),selection.suite(spec),selection=spec)
            self.assertEqual(obj.execute()["exitCode"],0)
            child=packet.collect(obj)
            packet.verify(child)
            trace=child["stages"]["first"]["manifest"]["plan"]["targeted"]
            self.assertEqual(trace["sourceTasks"],[orig])
            self.assertEqual(trace["packet"],data["sha256"])
            self.assertNotEqual(data["campaign"],child["campaign"])
            self.assertNotEqual(orig,next(rows(child))["request"]["id"])
            self.assertEqual(selection.parent(child,data)["tasks"],1)
            with self.assertRaises(Invalid):
                selection.parent(child,child)

    def test_two_returned_steps_keep_omissions_and_attempts(self):
        from .pair import join
        self.program.execute(max_jobs=1)
        first=packet.collect(self.program)
        late=self.build("late")
        late.execute()
        second=packet.collect(late)
        with self.assertRaises(Invalid):
            join(first,second)
        with self.assertRaises(Invalid):
            join(first,first,stages=["first","first"])
        receipt=join(first,second,stages=["second","second"])
        self.assertEqual(receipt["matched"],1)
        line=receipt["pairs"][0]
        self.assertIsNone(receipt["parent"])
        self.assertFalse(line["left"]["modes"][0]["reported"])
        self.assertIsNone(line["left"]["modes"][0]["measures"])
        self.assertEqual(line["left"]["attempts"],[])
        self.assertEqual(line["right"]["attempts"][0]["rank"],1)
        self.assertEqual(line["right"]["modes"][0]["measures"]["batchMs"],15)
        orig=next(rows(first))["request"]["id"]
        pick=selection.prepare(first,"first",[orig],candidate=True)
        replay=self.build("other",selection.suite(pick),selection=pick)
        replay.execute()
        other=packet.collect(replay)
        pair=join(first,other)
        self.assertTrue(pair["parent"]["candidate"])
        self.assertTrue(pair["pairs"][0]["explicit"])
        self.assertEqual(pair["pairs"][0]["left"]["task"],orig)
        with self.assertRaises(Invalid):
            join(second,other)

    def test_changed_candidate_parent_id_and_resealed_recipe(self):
        self.program.execute()
        doc=packet.collect(self.program)
        task=next(rows(doc))["request"]["id"]
        pick=selection.prepare(doc,"first",[task],candidate=True)
        broken=deepcopy(pick)
        broken["origin"]["tasks"]=broken["origin"]["explicit"]=["b"*64]
        broken["sha256"]=selection.digest(broken)
        with self.assertRaisesRegex(Invalid,"Task id changed"):
            self.build("bad",selection.suite(broken),selection=broken)
        obj=self.build("good",selection.suite(pick),selection=pick)
        obj.execute()
        child=packet.collect(obj)
        self.assertEqual(selection.parent(child,doc)["explicit"],1)
        entry=child["stages"]["first"]
        for field in ("signatures","sourceTasks","explicit"):
            changed=deepcopy(entry["manifest"]["plan"])
            changed["targeted"][field]=["a"*64]
            with self.assertRaises(Invalid):
                selection.verify_trace(changed,"first",entry["requests"])

    def test_mismatched_captured_input_or_task_remains_available_to_investigate(self):
        self.program.execute(max_jobs=1)
        doc=packet.collect(self.program)
        self.assertEqual(packet.verify(doc)["tasksWithBindingConflicts"],0)
        for field,value in (("id","another"),("config","wrong"),("sizeMP",False),
                            ("operation","other"),("inputs",["e"*64])):
            broken=deepcopy(doc)
            series=broken["stages"]["first"]["events"]
            end=next(i for i,e in enumerate(series) if e["kind"]=="end")
            series[end]["result"]["observation"][field]=value
            # The acknowledgement references the original, legitimate chain. This is a new prefix.
            del series[end+1:]
            reseal(broken)
            self.assertEqual(packet.verify(broken)["tasksWithBindingConflicts"],1)
            row=next(rows(broken,flag=["binding-conflict"]))
            self.assertEqual(row["bindingConflicts"][0]["field"],field)
            self.assertEqual(row["attempts"][0]["observation"][field],value)

    def test_refusal_before_last_message_does_not_vanish(self):
        step=unit("a")
        step["profile"].update(modes=["accelerated"],select=dict(cases=["detail.gradient-sobel-1mp"]))
        obj=self.build("refusal",suite(step))
        def events(job):
            output=dict(requested="accelerated",actual="unknown",functional="not-run",reason="no-verified-dispatch",
                        outputs=[],acceleration="unchecked")
            return [dict(type="progress",attempt=job["attempt"],detail=dict(
                phase="not-run",requested="accelerated",partial=dict(inputs=[],output=output))),
                Fault("CRASHED","page-closed")]
        self.events=events
        obj.execute()
        data=packet.collect(obj)
        packet.verify(data)
        row=next(rows(data))
        self.assertEqual(row["status"],"CRASHED")
        self.assertIn("partial-only",row["flags"])
        self.assertIn("not-run",row["flags"])
        self.assertEqual(row["modes"][0]["output"]["reason"],"no-verified-dispatch")

    def test_worker_mismatch_is_preserved_in_a_bounded_fragment(self):
        def events(job):
            reply=answer(job)
            reply["result"].update(config="wrong",extra="/unknown/private/file")
            reply["result"]["results"][0]["error"]=dict(phase="test",code="DIFFERENT",message="sensitive text")
            return [reply]
        self.events=events
        self.program.execute(max_jobs=1)
        data=packet.collect(self.program)
        packet.verify(data)
        row=next(rows(data,flag=["rejected-reply"]))
        fragment=row["rejected"][0]
        self.assertEqual(fragment["reason"],"invalid-evidence")
        self.assertEqual(fragment["projection"]["results"][0]["error"]["code"],"DIFFERENT")
        self.assertNotIn(b"sensitive text",encode(data))
        self.assertNotIn(b"/unknown/private",encode(data))
        self.assertIsNone(row["modes"][0]["output"])

    def test_fallback_is_not_silently_admitted_as_gpu(self):
        step=unit("a")
        step["profile"].update(modes=["accelerated"],select=dict(cases=["detail.gradient-sobel-1mp"]))
        obj=self.build("fallback",suite(step))
        def events(job):
            reply=answer(job)
            mode=reply["result"]["results"][0]
            mode.update(actual="cpu",acceleration="fallback")
            mode["outputs"][0].update(actual="cpu",acceleration="fallback",hardwareGPU=False)
            return [reply]
        self.events=events
        self.assertEqual(obj.execute()["answered"],1)
        doc=packet.collect(obj)
        packet.verify(doc)
        row=next(rows(doc,requested="accelerated",actual="cpu"))
        self.assertIn("cpu-for-gpu-request",row["flags"])
        self.assertIn("reported-fallback",row["flags"])
        self.assertEqual(row["collection"],"received")
        self.assertNotIn("axes",row["attempts"][0]["report"])

    def test_receiving_a_product_disagreement_does_not_prevent_later_steps(self):
        def events(job):
            reply=answer(job)
            mode=reply["result"]["results"][0]
            mode["order"]=[4,7]
            mode["outputs"][0]["science"].update(status="FAILED_NUMERICAL",reason="mismatch")
            return [reply]
        self.events=events
        self.assertEqual(self.program.execute()["answered"],2)
        doc=packet.collect(self.program)
        packet.verify(doc)
        changed=list(rows(doc,flag=["difference"]))
        self.assertEqual(len(changed),2)
        self.assertEqual(changed[0]["modes"][0]["output"]["order"],[4,7])

    def test_progress_snapshot_blocks_truncation(self):
        self.program.execute(max_jobs=1)
        path=self.root/"work"/"steps"/"first"/"events.jsonl"
        path.write_bytes(b"".join(path.read_bytes().splitlines(keepends=True)[:-1]))
        with self.assertRaises(Invalid):
            self.build().execute()
        self.assertEqual(len(self.calls),1)
