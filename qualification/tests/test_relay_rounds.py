"""Two independent rotations of the actual PCA selection with simulated workers."""
from pathlib import Path
import sqlite3
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from lab.codec import ROOT, Invalid, encode, load, sha
from lab.evidence import device_info
from lab.experiments import options
from relay import Refused, Relay
from relay.__main__ import STATIONS, execute
from relay.rounds import simulate_rounds
from tests.support import FakeClock, inventory, make, ready


class Rotation(unittest.TestCase):
    def setUp(self):
        self.enterContext(patch("subprocess.Popen", side_effect=AssertionError))
        self.enterContext(patch("relay.rounds.source_signature", return_value=sha("protocol-tests")))

    def test_rounds_agree_with_the_four_explicit_plans(self):
        data = simulate_rounds(STATIONS, execute)
        self.assertEqual(data, simulate_rounds(STATIONS, execute))
        self.assertEqual(data.pop("sha256"),sha(data))
        self.assertTrue(data["simulated"])
        self.assertEqual(data["productOperationsExecuted"],0)
        self.assertNotIn(str(ROOT),encode(data).decode())
        raw = load(ROOT/"profiles/pca.json")
        planned, tasks = set(), set()
        for i, draw in enumerate(data["draws"]):
            slot, cycle = i % 2, i // 2
            known = make(options(raw,station=STATIONS[slot],slot=slot,cycle=cycle,stride=2))
            self.assertEqual((draw["position"],draw["slot"],draw["cycle"]),(i,slot,cycle))
            self.assertEqual(draw["plan"], known.fingerprint)
            self.assertEqual(draw["members"],[j.row["experiment"]["members"][0] for j in known.jobs])
            self.assertEqual(len(planned & set(draw["members"])), 5 if i==3 else 0)
            planned.update(draw["members"])
            tasks.update(j.id for j in known.jobs)
        self.assertEqual((len(tasks), len(planned)), (24,19))
        self.assertEqual((data["attempts"], data["repeatedSelections"], data["replayedRequests"]), (24,5,0))
        self.assertEqual([x["simulatedExitCode"] for x in data["draws"]], [0,0,2,0])
        self.assertEqual((data["distinctPlanned"],data["distinctAccepted"],data["pairedChecks"]), (19,18,0))

    def test_observed_dispatches_preserve_results_on_both_kinds_of_restart(self):
        a,b = reversed(STATIONS)
        dispatches = []
        def watch(path, plan, lease, clock, **kwargs):
            send = kwargs["steps"]
            def observed(job, i):
                dispatches.append((plan.fingerprint, job["row"]["id"], lease["station"]))
                return send(job,i)
            kwargs["steps"] = observed
            return execute(path, plan, lease, clock, **kwargs)
        data = simulate_rounds((a,b), watch)
        self.assertEqual(len({(p,c) for p,c,_ in dispatches}), len(dispatches))
        self.assertEqual([s for _,_,s in dispatches[:6]], [a,b,b,b,b,b])
        self.assertEqual((data["acknowledgedBeforeLoss"],data["transferredAfterLoss"],
                          data["preservedOnLocalResume"]),(1,5,1))
        self.assertEqual(data["attemptsByStation"],{a:7,b:17})
        self.assertEqual(data["byStatus"],{"PASSED":23,"CRASHED":1})
        self.assertFalse(data["earlierFragmentsRecounted"])
        with self.assertRaises(Invalid):
            simulate_rounds((a,a),execute)

    def test_inventory_rechecks_durable_evidence_and_never_grants_a_lease(self):
        a,b = STATIONS
        plan = make(load(ROOT/"profiles/smoke.json"))
        cap = device_info(ready(), plan, inventory())["id"]
        clock = FakeClock()
        with TemporaryDirectory(dir=ROOT/"relay") as work:
            path = Path(work)/"authority"
            relay = Relay.create(path, plan, 2, clock=clock.wall)
            self.assertEqual(relay.inventory(),dict(due=[1,2], busy=[], settled=[]))
            self.assertEqual(relay.witness()["leases"],[])
            first = relay.issue(1,station=a,capability=cap)
            doc = execute(Path(work)/"one",plan,first,clock,station=a,failure=True)
            relay.submit(first,doc,station=a)
            self.assertEqual(relay.inventory(),dict(due=[2], busy=[], settled=[1]))
            relay.issue(2,station=a,capability=cap,lease_seconds=3,contact_seconds=9)
            self.assertEqual(relay.inventory()["busy"],[2])
            clock.wait(3)
            self.assertEqual(relay.inventory()["due"],[2])
            relay.issue(2,station=b,capability=cap)
            self.assertEqual(relay.inventory(),dict(due=[],busy=[2],settled=[1]))
            with sqlite3.connect(path/"relay.sqlite") as db:
                db.execute("UPDATE leases SET receipt=? WHERE idx=1",(b"",))
            db.close()
            with self.assertRaisesRegex(Refused, "damaged-receipt"):
                relay.inventory()
            with sqlite3.connect(path/"relay.sqlite") as db:
                db.execute("UPDATE leases SET document=? WHERE idx=1",(b"{",))
            db.close()
            with self.assertRaisesRegex(Refused, "damaged-receipt"):
                relay.inventory()
