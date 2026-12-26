"""Protocol rehearsal with no browser and a synthetic clock."""
from __future__ import annotations

from contextlib import contextmanager
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from bench import read_profile
from lab.codec import Invalid, load, save, sha, decode, encode
from lab.journal import read_log
from lab.report import publish
from port import PageCoordinator, Journal, prepare, execute
from port.receipts import PROTOCOL, delivery, greeting
from port.rehearse import scenario, STAGES
from port.verify import audit
from tests.support import raw, inventory, answer, checkpoint, ready, FakeClock


class Loop:
    def __init__(self,state,clock):
        self.state=state
        self.clock=clock
        self.pending=None
        self.unconfirmed=False
        self.handshake=dict(schema=PROTOCOL,session="d"*32,page="c"*32,drill="none")
        self.serial=0
        self.confirmed=[]

    @contextmanager
    def __call__(self,target,inputs):
        self.state.agent=self
        self.events=iter([ready()])
        try:
            yield self
        finally:
            self.state.agent=None

    def send(self,message,remaining):
        self.events=iter([checkpoint(message),answer(message)])

    def receive(self,remaining):
        self.clock.wait(.050)
        event=next(self.events)
        if event["type"]!="ready":
            self.serial+=1
            self.pending=dict(session=self.handshake["session"],serial=self.serial,attempt=event["attempt"],
                              previousRetransmissions=0,kind="end" if event["type"]=="result" else "checkpoint")
        return event

    def confirm(self,link):
        token,self.pending=self.pending,None
        # The receipt is already on disk when the endpoint sees the link.
        latest=list(read_log(self.state.log,sha(self.state.manifest)))[-1]
        assert latest["delivery"]==token and latest["sha256"]==link
        self.confirmed.append((token,link))
        if token["kind"]=="end":
            return {"token":token,"link":link}


class PageTests(unittest.TestCase):
    def setUp(self):
        temp=tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root=Path(temp.name)
        self.plan=prepare(raw())
        self.jobs,self.scope=self.plan.shard(1,1)

    def simulate(self):
        clock=FakeClock()
        with Journal(self.root,self.plan,self.scope,self.jobs,clock=clock.wall).writer() as state:
            link=Loop(state,clock)
            code=PageCoordinator(state,inventory(),launch=link,clock=clock,publish=publish).run()
        self.assertEqual(code,0)
        self.assertEqual(len(link.confirmed),4)
        return link

    def test_delivery_binding(self):
        self.assertTrue(greeting(dict(schema=PROTOCOL,session="1"*32,page="0"*32)))
        self.assertFalse(greeting(dict(schema=PROTOCOL,session=0,page="0"*32)))
        token=dict(session="a"*32,attempt="b"*32,serial=2,kind="end",previousRetransmissions=1)
        def ok(t):
            return delivery(t,"a"*32,"b"*32,"end",1,1)
        self.assertTrue(ok(token))
        for bad in (dict(serial=1),dict(serial=True),dict(previousRetransmissions=0),dict(previousRetransmissions=True),
                    dict(attempt="c"*32),dict(kind="checkpoint"),dict(session="b"*32),dict(extra="extra")):
            self.assertFalse(ok(dict(token,**bad)))

    def test_replay_does_not_compute(self):
        self.simulate()
        with patch("port.Peer",side_effect=AssertionError):
            for _ in range(2):
                review=audit(self.root)
                self.assertEqual((review["checkpoints"],review["confirmedEnds"]),(2,2))
                self.assertEqual(review["productOperationsExecuted"],0)
            code,_=execute(self.plan,self.root)
            self.assertEqual(code,0)

    def test_fsync_before_link(self):
        events=[]
        from lab import journal
        sync=os.fsync
        original=Loop.confirm
        def written(fd):
            sync(fd)
            events.append("sync")
        def ack(self,link):
            assert events and events[-1]=="sync"
            events.append("commit")
            return original(self,link)
        with patch.object(journal.os,"fsync",written),patch.object(Loop,"confirm",ack):
            self.simulate()
        self.assertEqual(events.count("commit"),4)

    def test_resigned_summary_cannot_invent_a_page(self):
        self.simulate()
        doc=load(self.root/"diagnostic.json")
        doc["sessions"][0]["sample"]["pageChannel"]["page"]="f"*32
        del doc["sha256"]
        doc["sha256"]=sha(doc)
        save(self.root/"diagnostic.json",doc)
        with self.assertRaises(Invalid):
            audit(self.root)

    def test_reconstructed_chain_with_wrong_page_receipt(self):
        self.simulate()
        events=list(map(decode,(self.root/"events.jsonl").read_bytes().splitlines()))
        for kind,change in (
            ("page-ack",lambda e:e["ack"].update(link="1"*64)),
            ("session",lambda e:e["sample"]["pageChannel"].update(page="bad")),
            ("checkpoint",lambda e:e["delivery"].update(serial=True)),
            ("checkpoint",lambda e:e["delivery"].update(attempt="9"*32)),
            ("end",lambda e:e.pop("delivery"))):
            clone=decode(encode(events))
            change(next(e for e in clone if e["kind"]==kind))
            state=Journal(self.root,self.plan,self.scope,self.jobs)
            with self.assertRaises(Invalid,msg=kind):
                for event in clone:
                    event["previous"]=state.link
                    del event["sha256"]
                    event["sha256"]=sha(event)
                    state._apply(event)

    def test_unknown_profile_and_disruption_are_not_accepted(self):
        with self.assertRaises(Invalid):
            prepare(read_profile("studio"),drill="lost-reply")
        with self.assertRaises(Invalid):
            prepare(raw(),drill="invented")
        with self.assertRaises(Invalid):
            prepare(read_profile("photos"))
        with self.assertRaises(Invalid):
            execute(self.plan,self.root,drill="before-commit")
        with self.assertRaises(Invalid):
            execute(self.plan,self.root,max_jobs=-1)
        self.plan.jobs[0].row["id"]="different"
        with self.assertRaises(Invalid):
            execute(self.plan,self.root)
        self.assertFalse((self.root/"events.jsonl").exists())

    def test_all_rehearsals_are_reproducible_without_a_browser(self):
        for stage in STAGES:
            p,drill=scenario(stage)
            self.assertEqual(prepare(p.profile,drill=drill,photos=bool(p.header["inputs"])).fingerprint,p.fingerprint,stage)
            self.assertGreater(len(p.jobs),0)
        p,_=scenario("workspace")
        self.assertEqual(len(p.jobs),17)
        self.assertEqual({j.row["kind"] for j in p.jobs},{"studio","analysis","views"})

    def test_no_retry_under_a_different_plan_or_shard(self):
        self.simulate()
        with self.assertRaises(Invalid):
            audit(self.root,expected="a"*64)
        with self.assertRaises(Invalid):
            audit(self.root,drill="silent")
        with self.assertRaises(Invalid):
            execute(self.plan,self.root,parts=2)

    def test_panel_is_explicit_and_bound_to_the_manifest(self):
        from port import PANEL_HASH
        p=prepare(read_profile("photos-numeric"),photos=True)
        self.assertEqual(p.header["inputs"],PANEL_HASH)
        self.assertEqual(len(p.jobs),16)
        self.assertEqual(len({j.row["sample"] for j in p.jobs}),4)
        with self.assertRaises(Invalid):
            prepare(raw(),photos=True)
        with self.assertRaises(Invalid):
            prepare(read_profile("photos-numeric"),photos="supplied")

    def test_postpone_unavailable_cases_without_losing_admissible_work(self):
        from lab.experiments import options
        full=prepare(read_profile("coverage"))
        self.assertEqual((len(full.jobs),sum(not j.blocked() for j in full.jobs)),(957,762))
        p=prepare(options(read_profile("coverage"),per_configuration=1,cycle=3))
        self.assertEqual(len(p.jobs),321)
        self.assertTrue(any(j.blocked() for j in p.jobs))
        self.assertTrue(any(not j.blocked() for j in p.jobs))

    def test_wrong_pause_marker_is_preserved(self):
        path=self.root/"pause"
        save(path,{"pause":"0"*64})
        with self.assertRaises(Invalid):
            execute(self.plan,self.root,resume=True)
        self.assertEqual(load(path),{"pause":"0"*64})


if __name__=="__main__":
    unittest.main()
