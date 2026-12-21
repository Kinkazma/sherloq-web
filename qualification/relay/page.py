"""Verify leased page journals before settling fractions. Local exercise only."""
from __future__ import annotations

from contextlib import contextmanager
from pathlib import Path
import re

from lab.codec import HEX, ROOT, json_equal, load, need, save, sha
from lab.evidence import device_info
from lab.journal import exclusive
from lab.report import publish, snapshot, verify
from lab.runtime import Fault
from port import LeasedPage, PageCoordinator, prepare
from port.verify import audit
from tests.support import FakeClock, inventory, ready
from . import Refused, Relay

STATIONS = (sha("relay-page-a")[:32], sha("relay-page-b")[:32])


def submit_page(relay, lease, work, *, station):
    """Settle an audited fraction, including a confirmed negative tool verdict."""
    root = Path(work)
    if not root.is_dir() or any(not (root / f).is_file() or (root / f).is_symlink()
            for f in ("owner.lock", "plan.json", "events.jsonl", "diagnostic.json", "summary.json")):
        raise Refused("bad-page-journal")
    try:
        # Pin the publication while replaying it and passing that same document
        # to SQLite. The authority evaluates contact AFTER verification.
        with exclusive(root):
            proof = audit(root, "none", relay.plan.fingerprint, lease=lease, station=station)
            doc = load(root / "diagnostic.json")
            if proof["diagnostic"] != doc["sha256"] or proof["head"] != doc["summary"]["head"]:
                raise Refused("changed-page-report")
            if proof["unconfirmedEnd"]:
                raise Refused("unconfirmed-page")
            if (proof["pending"] or proof["exitCode"] not in (0, 2) or proof["reason"] != "finished"
                    or not proof["sessions"] or proof["closed"] != proof["sessions"]):
                raise Refused("incomplete-page")
            # A recovered observation assembled solely from older checkpoints
            # has no terminal delivery. A storage retry may have two.
            rows = doc["records"]
            incidents = sum("storageIncident" in a for r in rows for a in r["attempts"])
            if (not rows or not all((r["result"] or {}).get("observation") for r in rows)
                    or proof["confirmedEnds"] != len(rows) + incidents):
                raise Refused("unconfirmed-page")
            return relay.submit(lease, doc, station=station)
    except Refused:
        raise
    except (OSError, ValueError, KeyError, TypeError, IndexError, AttributeError, ArithmeticError) as exc:
        raise Refused("bad-page-journal") from exc


def _simulated(plan, output, *, lease, station, clock):
    """Use the in-process page double and real journal, never a browser."""
    from port.test_port import Loop

    class Link(Loop):
        def receive(self, remaining):
            event = super().receive(remaining)
            if self.pending:
                self.pending["session"] = self.handshake["session"]
            return event

    with LeasedPage(output, plan, lease, station=station, clock=clock.wall, drill="none").writer() as state:
        @contextmanager
        def launch(target, inputs):
            peer = Link(state, clock)
            seed = [lease["id"], state.sessions]
            peer.handshake.update(session=sha(["session", seed])[:32], page=sha(["page", seed])[:32])
            with peer(target, inputs):
                yield peer
            if peer.unconfirmed or state.outstanding:
                raise Fault("HARNESS_ERROR", "unconfirmed-page-link")

        code = PageCoordinator(state, inventory(), launch=launch, clock=clock, publish=publish).run()
        return code, snapshot(state)


def rehearse(root, *, executor=None, capability=None, stations=STATIONS, target="chromium"):
    """Lose contact on fraction 2 after fraction 1 was acknowledged.

    The authority clock and loss of contact are always simulated. A supplied
    executor follows port.execute's interface and owns its own browser clock.
    """
    need(len(stations) == 2 and stations[0] != stations[1] and
         all(isinstance(s, str) and re.fullmatch("[a-f0-9]{32}", s) for s in stations),
         "Two distinct station pseudonyms required")
    a, b = stations
    clock = FakeClock()
    plan = prepare(load(ROOT / "profiles/smoke.json"), target=target)
    if executor is None:
        need(capability is None and target == "chromium", "Use the default simulated capability")
        capability = device_info(ready(), plan, inventory())["id"]
    else:
        need(callable(executor) and isinstance(capability, str) and HEX.fullmatch(capability),
             "Provide a page executor and its measured capability")
    root = Path(root)
    root.mkdir(mode=0o700)
    authority = root / "authority"
    relay = Relay.create(authority, plan, 2, clock=clock.wall)
    runs, refused = {}, []

    def run(name, index, station):
        lease = relay.issue(index, station=station, capability=capability, contact_seconds=10)
        save(root / (name + ".lease.json"), lease)
        options = dict(lease=lease, station=station)
        if executor is None:
            code, doc = _simulated(plan, root / name, clock=clock, **options)
        else:
            code, doc = executor(plan, root / name, index=index, parts=2, **options)
        need(code == verify(doc)["exitCode"] and json_equal(doc, load(root / name / "diagnostic.json")),
             "Executor result differs from the publication")
        runs[name] = dict(index=index, generation=lease["generation"], lease=lease["id"], station=station,
                          diagnostic=doc["sha256"], exitCode=code, finished=doc["summary"]["finished"])
        return lease

    def reject(expected):
        try:
            submit_page(relay, old, root / "late", station=a)
        except Refused as exc:
            if exc.code != expected:
                raise
            refused.append(expected)
            return
        raise Refused("unexpected-acceptance")

    first = run("first", 1, a)
    saved = submit_page(relay, first, root / "first", station=a)
    old = run("late", 2, a)
    # Hold a valid second result beyond the contact interval without sleeping.
    clock.wait(11)
    reject("lost-contact")
    witness = relay.witness()
    relay = Relay(authority, plan, clock=clock.wall, witness=witness)
    need(relay.inventory() == dict(due=[2], busy=[], settled=[1]), "Unexpected reassignment")
    new = run("replacement", 2, b)
    renewed = submit_page(relay, new, root / "replacement", station=b)
    before = relay.collect()
    reject("stale-lease")
    duplicate = submit_page(relay, first, root / "first", station=a)
    collected = relay.collect()
    summary = verify(collected)
    need(new["generation"] == old["generation"] + 1 and duplicate == saved and
         before == collected and list(collected["devices"]) == [capability] and
         [s["sha256"] for s in collected["shards"]] == [saved["diagnosticSha256"], renewed["diagnosticSha256"]]
         and all(runs[k]["diagnostic"] == receipt["diagnosticSha256"]
                 for k, receipt in (("first", saved), ("replacement", renewed))),
         "Late delivery changed settled evidence")
    report = dict(schema="sherloq.page-relay/1", profile="smoke", target=target, plan=plan.fingerprint,
                  executor="double" if executor is None else "provided", simulatedContactLoss=True,
                  simulatedAuthorityClock=True, capability=capability, runs=runs,
                  transport=dict(settled=relay.inventory()["settled"], refusals=refused,
                                 preservedFirst=True, duplicateAcknowledged=True,
                                 receipts=[saved, renewed]),
                  collection=dict(sha256=collected["sha256"], exitCode=summary["exitCode"],
                                  finished=summary["finished"], byStatus=summary["byStatus"]))
    report["sha256"] = sha(report)
    save(root / "report.json", report)
    return report
