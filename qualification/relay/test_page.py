"""Short-lived local journals, simulated page and clock, no browser."""
from contextlib import contextmanager
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from lab.codec import Invalid, ROOT, load, sha
from lab.evidence import device_info
from lab.journal import exclusive
from lab.report import verify
from lab.runtime import Fault
from port import prepare
from port.test_port import Loop
from port.verify import audit
from tests.support import FakeClock, answer, checkpoint, inventory, ready
from . import Refused, Relay
from .page import STATIONS, _simulated, rehearse, submit_page


class PageRelayTests(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory(dir=ROOT / "relay")
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.clock = FakeClock()
        self.plan = prepare(load(ROOT / "profiles/smoke.json"))
        self.capability = device_info(ready(), self.plan, inventory())["id"]
        guard = patch("port.Peer", side_effect=AssertionError("Unexpected browser launch"))
        guard.start()
        self.addCleanup(guard.stop)

    def produce(self):
        self.relay = Relay.create(self.root / "authority", self.plan, 2, clock=self.clock.wall)
        self.work = self.root / "work"
        self.lease = self.relay.issue(1, station=STATIONS[0], capability=self.capability)
        return _simulated(self.plan, self.work, lease=self.lease, station=STATIONS[0], clock=self.clock)

    def refuse_before_settlement(self, code, station=STATIONS[0]):
        with patch.object(self.relay, "submit", wraps=self.relay.submit) as submit:
            with self.assertRaises(Refused) as exc:
                submit_page(self.relay, self.lease, self.work, station=station)
            self.assertEqual(exc.exception.code, code)
            submit.assert_not_called()
        self.assertEqual(self.relay.inventory()["settled"], [])

    def test_loss_then_reassignment_does_not_replace_the_first_receipt(self):
        folder = self.root / "run"
        result = rehearse(folder)
        self.assertEqual(result, load(folder / "report.json"))
        self.assertEqual(result["sha256"], sha({k:v for k,v in result.items() if k != "sha256"}))
        runs, transport = result["runs"], result["transport"]
        self.assertEqual([runs[n]["generation"] for n in ("first", "late", "replacement")], [1, 1, 2])
        self.assertEqual([runs[n]["station"] for n in ("first", "late", "replacement")],
                         [STATIONS[0], STATIONS[0], STATIONS[1]])
        self.assertEqual(transport["refusals"], ["lost-contact", "stale-lease"])
        self.assertEqual(transport["settled"], [1, 2])
        self.assertTrue(transport["preservedFirst"] and transport["duplicateAcknowledged"])
        self.assertEqual([r["diagnosticSha256"] for r in transport["receipts"]],
                         [runs[n]["diagnostic"] for n in ("first", "replacement")])
        self.assertEqual(sum(r["finished"] for r in runs.values()), 6)
        self.assertEqual(result["collection"]["byStatus"], {"PASSED": 4})
        self.assertEqual(result["collection"]["exitCode"], 0)
        for name, run in runs.items():
            lease = load(folder / (name + ".lease.json"))
            proof = audit(folder / name, "none", result["plan"], lease=lease, station=run["station"])
            self.assertEqual(proof["diagnostic"], run["diagnostic"])
            self.assertEqual((proof["closed"], proof["confirmedEnds"], proof["checkpoints"]), (1, 2, 2))
        with self.assertRaises(FileExistsError):
            rehearse(folder)

    def test_executor_injection_preserves_an_acknowledged_negative_verdict(self):
        calls = []

        def incorrect(peer, message, remaining):
            ck, response = checkpoint(message), answer(message)
            if not peer.confirmed:
                output = response["result"]["results"][0]
                science = output["outputs"][0]["science"]
                science.update(status="FAILED_NUMERICAL")
                science["checks"][0]["ok"] = False
                ck["detail"]["checkpoint"]["output"] = output
            peer.events = iter([ck, response])

        def execute(plan, path, *, lease, station, index, parts):
            calls.append((index, parts, station))
            args = dict(lease=lease, station=station, clock=self.clock)
            if lease["generation"] == 2:
                with patch.object(Loop, "send", incorrect):
                    return _simulated(plan, path, **args)
            return _simulated(plan, path, **args)

        with self.assertRaises(Invalid):
            rehearse(self.root / "invalid", executor=execute)
        result = rehearse(self.root / "injected", executor=execute, capability=self.capability)
        self.assertEqual(calls, [(1, 2, STATIONS[0]), (2, 2, STATIONS[0]), (2, 2, STATIONS[1])])
        self.assertEqual(result["transport"]["settled"], [1, 2])
        self.assertEqual(result["collection"]["byStatus"], {"PASSED": 3, "FAILED_NUMERICAL": 1})
        self.assertEqual(result["collection"]["exitCode"], 2)

    def test_missing_last_ack_refuses_an_otherwise_green_completed_fraction(self):
        confirm = Loop.confirm

        def lose_final(peer, link):
            reply = confirm(peer, link)
            if reply and len(peer.state.done) == 2:
                peer.unconfirmed = True
                return None
            return reply

        with patch.object(Loop, "confirm", lose_final):
            code, doc = self.produce()
        self.assertEqual(code, 1)
        self.assertEqual(verify(doc)["byStatus"], {"PASSED": 2})
        proof = audit(self.work, "none", self.plan.fingerprint, lease=self.lease, station=STATIONS[0])
        self.assertEqual((proof["reason"], proof["pending"]), ("shutdown-failed", 0))
        self.assertTrue(proof["unconfirmedEnd"])
        self.assertEqual(proof["confirmedEnds"], 1)
        self.refuse_before_settlement("unconfirmed-page")

    def test_shutdown_error_after_both_acknowledgements_is_also_refused(self):
        open_link = Loop.__call__

        @contextmanager
        def broken(peer, target, inputs):
            with open_link(peer, target, inputs) as link:
                yield link
            raise Fault("HARNESS_ERROR", "closure-refused")

        with patch.object(Loop, "__call__", broken):
            code, doc = self.produce()
        self.assertEqual((code, verify(doc)["reason"]), (1, "shutdown-failed"))
        self.assertEqual(doc["sessions"][0]["sample"]["pageChannel"]["confirmed"], 2)
        self.refuse_before_settlement("incomplete-page")

    def test_valid_summary_cannot_mask_a_damaged_journal_or_another_writer(self):
        code, doc = self.produce()
        self.assertEqual(code, 0)
        self.refuse_before_settlement("wrong-station", STATIONS[1])
        with exclusive(self.work):
            self.refuse_before_settlement("bad-page-journal")
        path = self.work / "events.jsonl"
        events = path.read_bytes()
        self.assertIn(b'"page-ack"', events)
        path.write_bytes(events.replace(b'"page-ack"', b'"bad-ack!"', 1))
        self.assertEqual(verify(doc)["exitCode"], 0)
        self.refuse_before_settlement("bad-page-journal")


if __name__ == "__main__":
    unittest.main()
