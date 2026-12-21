"""Exercising only fake workers and disposable local state."""
from concurrent.futures import ThreadPoolExecutor
from copy import deepcopy
from pathlib import Path
import sqlite3
from tempfile import TemporaryDirectory
import unittest

from lab.codec import ROOT, Invalid, load, sha
from lab.evidence import device_info
from lab.report import verify
from relay import Refused, Relay
from relay.__main__ import STATIONS, execute, simulate
from tests.support import FakeClock, inventory, make, ready

A, B = STATIONS


class RelayTests(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory(dir=ROOT / "relay")
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.authority = self.root / "authority"
        self.plan = make(load(ROOT / "profiles/smoke.json"))
        self.clock = FakeClock()
        self.cap = device_info(ready(), self.plan, inventory())["id"]
        self.relay = Relay.create(self.authority, self.plan, 2, clock=self.clock.wall)

    def issue(self, index=1, station=A, **kw):
        return self.relay.issue(index, station=station, capability=self.cap, **kw)

    def execute(self, lease, path="a", **kw):
        kw.setdefault("station", lease["station"])
        return execute(self.root / path, self.plan, lease, self.clock, **kw)

    def refuses(self, code, call, *args, **kw):
        with self.assertRaises(Refused) as err:
            call(*args, **kw)
        self.assertEqual(err.exception.code, code)

    def test_summary_is_reproducible_without_replaying_ids(self):
        summary = simulate((B, A))
        self.assertEqual(summary, simulate((B, A)))
        self.assertEqual(summary["stations"], [B, A])
        self.assertEqual(summary["capabilities"], 1)
        self.assertEqual(summary["simulatedCollectionExitCode"], 2)
        self.assertEqual(summary["refusals"], ["lost-contact", "wrong-session", "stale-lease"])
        with self.assertRaises(Invalid):
            simulate((A, A))

    def test_one_live_holder_under_contention(self):
        def claim(station):
            try:
                self.issue(station=station)
                return "leased"
            except Refused as error:
                return error.code
        with ThreadPoolExecutor(max_workers=2) as pool:
            self.assertCountEqual(pool.map(claim, [A, B]), ["leased", "busy"])
        self.assertEqual(len(self.relay.witness()["leases"]), 1)

    def test_station_capability_and_duration(self):
        self.refuses("bad-station", self.issue, station=self.cap)
        self.refuses("bad-capability", self.relay.issue, 1, station=A, capability=A)
        self.refuses("wrong-index", self.issue, True)
        self.refuses("bad-duration", self.issue, contact_seconds=False)
        lease = self.issue(lease_seconds=10, contact_seconds=6)
        self.refuses("wrong-station", self.execute, lease, station=B)
        self.refuses("wrong-station", self.relay.heartbeat, lease, station=B)
        self.refuses("stale-lease", self.relay.heartbeat, dict(lease, station=B), station=B)
        self.clock.wait(5)
        self.assertEqual(self.relay.heartbeat(lease, station=A), lease["deadlineMs"])
        self.clock.wait(5)
        self.refuses("expired", self.relay.heartbeat, lease, station=A)
        self.clock.wait(-1)
        self.refuses("clock-regressed", self.relay.heartbeat, lease, station=A)
        self.clock.wait(1)
        self.assertEqual(self.issue()["generation"], 2)
        self.refuses("stale-lease", self.relay.heartbeat, lease, station=A)

    def test_reassignment_and_forged_bindings(self):
        lease = self.issue(contact_seconds=3)
        first = self.execute(lease)
        self.refuses("wrong-station", self.relay.submit, lease, first, station=B)
        self.clock.wait(3)
        self.refuses("lost-contact", self.relay.heartbeat, lease, station=A)
        new = self.issue(station=B)
        with self.assertRaises(Invalid):
            self.execute(new)  # Cannot adopt another generation's journal.
        self.refuses("wrong-session", self.relay.submit, new, first, station=B)
        self.refuses("stale-lease", self.relay.submit, lease, first, station=A)
        self.refuses("wrong-assignment", self.relay.submit, self.issue(2), first, station=A)
        altered = deepcopy(first)
        altered["device"] = device_info(ready(version="another"), self.plan, inventory())
        for row in altered["records"]:
            row["device"] = altered["device"]["id"]
        altered.pop("sha256")
        altered["sha256"] = sha(altered)
        verify(altered)
        self.refuses("wrong-capability", self.relay.submit, new, altered, station=B)

    def test_partial_resume_idempotence_and_conflict(self):
        lease = self.issue()
        partial = self.execute(lease, max_jobs=1)
        self.refuses("incomplete", self.relay.submit, lease, partial, station=A)
        self.refuses("missing-shard", self.relay.collect)
        result = self.execute(lease)
        self.assertEqual(len(result["sessions"]), 2)
        self.refuses("bad-diagnostic", self.relay.submit, lease, dict(result, sha256=sha(0)), station=A)
        receipt = self.relay.submit(lease, result, station=A)
        self.assertEqual(receipt["diagnosticSha256"], result["sha256"])
        other = self.execute(lease, path="different", failure=True)
        self.refuses("conflict", self.relay.submit, lease, other, station=A)
        self.refuses("already-settled", self.issue)
        two = self.issue(2, B)
        self.relay.submit(two, self.execute(two, path="b"), station=B)
        self.clock.wait(1200)
        reopened = Relay(self.authority, self.plan, clock=self.clock.wall, witness=self.relay.witness())
        self.assertEqual(reopened.submit(lease, result, station=A), receipt)
        self.assertEqual(verify(reopened.collect())["accepted"], 4)
        self.refuses("wrong-plan", Relay, self.authority, make(), clock=self.clock.wall)

    def test_transaction_rollback_and_external_witness(self):
        lease = self.issue()
        doc = self.execute(lease)
        with sqlite3.connect(self.authority / "relay.sqlite") as db:
            db.execute("""CREATE TRIGGER broken AFTER UPDATE OF receipt ON leases
                          BEGIN SELECT RAISE(ABORT, 'simulated failure'); END""")
            with self.assertRaises(sqlite3.IntegrityError):
                self.relay.submit(lease, doc, station=A)
            self.assertIsNone(self.relay.witness()["leases"][0]["settled"])
            db.execute("DROP TRIGGER broken")
            self.relay.submit(lease, doc, station=A)
            witness = self.relay.witness()
            db.execute("UPDATE leases SET document=NULL, receipt=NULL")
        db.close()
        self.refuses("regression", Relay, self.authority, self.plan, clock=self.clock.wall, witness=witness)

    def test_corruption_checked_again_at_collection(self):
        for i, station in enumerate(STATIONS, 1):
            lease = self.issue(i, station)
            self.relay.submit(lease, self.execute(lease, str(i)), station=station)
        with sqlite3.connect(self.authority / "relay.sqlite") as db:
            db.execute("UPDATE leases SET receipt=? WHERE idx=2", (b"{}",))
        db.close()
        self.refuses("damaged-receipt", self.relay.collect)
