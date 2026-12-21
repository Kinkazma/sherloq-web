"""Synthetic, sealed return streams. No files are created and no station is contacted."""
from contextlib import contextmanager, redirect_stdout
from copy import deepcopy
import gzip
import io
from pathlib import Path
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from lab.codec import decode, encode, sha
from port.receipts import PROTOCOL
from . import fleet, packet


def _id(data):
    return dict(data, id=sha(data))


def example(lengths=(7, 7), *, station="a"*32, campaign="b"*32, branch="main",
            fork_at=0, duplicate_session=False, altered_request=False):
    """Two independent stages, one request each. None denotes a deferred stage."""
    plan = _id(dict(schema="sherloq.plan/1", profile={"target": "chromium"}, total=1))
    steps = [dict(id=name, after=[], plan=plan["id"], target="chromium", jobs=1)
             for name in ("alpha", "beta")]
    header = _id(dict(schema="sherloq.suite-plan/1", steps=steps, total=2, transport=PROTOCOL,
                      collection=dict(schema="sherloq.recording/1", driver="d"*64, station=station)))
    stages = {}
    for i, step in enumerate(steps):
        name, limit = step["id"], lengths[i]
        key = sha([plan["id"], name, None, 1])
        request = dict(id=key, case=name, config="file.digest", sample=None, repetition=1, modes=["cpu"],
                       budget=45 if altered_request and i == 0 else 30, params={}, paramsSha256=sha({}))
        shard = dict(index=1, total=1, counts=[1], jobs=[key], slices=[sha([key])], requests=[sha([request])])
        if limit is not None:
            shard["parent"] = dict(suite=header["id"], step=name, campaign=campaign, prerequisites={})
        manifest = dict(plan=plan, shard=shard)
        head = sha(manifest)
        events = []

        def append(kind, **kwargs):
            nonlocal head
            if limit is None or len(events) >= limit:
                return
            seq = len(events)+1
            data = dict(seq=seq, kind=kind, at=f"2026-12-01T10:00:{seq:02}Z", previous=head, **kwargs)
            if i == 0 and fork_at == seq:
                data["marker"] = branch
            event = packet.seal(data)
            head = event["sha256"]
            events.append(event)

        session = ("1" if duplicate_session or i == 0 else "2")*32
        token = ("4" if i == 0 else "5")*32
        page = dict(schema=PROTOCOL, session=session, page="6"*32, drill="none")
        delivery = dict(attempt=token, session=session, serial=1, previousRetransmissions=0, kind="end")
        append("resume")
        append("session", session=session, deviceId="0"*64, device={"id": "0"*64}, sample={"pageChannel": page})
        append("start", job=key, attempt=token)
        output = dict(requested="cpu", actual="cpu", functional="passed")
        result = dict(status="INCONCLUSIVE", collection="received", observation={"results": [output]})
        append("end", job=key, attempt=token, status="INCONCLUSIVE", final=True, error=None, phase="complete",
               elapsed=.5, result=result, delivery=delivery)
        append("page-ack", ack=dict(token=delivery, link=head))
        append("closed", session=session)
        append("stop", reason="finished")
        stages[name] = dict(manifest=manifest, requests=[request], opened=limit is not None,
                            events=events, head=head, unfinishedLine=None)
    return packet.seal(dict(schema=packet.FORMAT, campaign=campaign, plan=header, stages=stages))


def expected(*packages, pinned=False):
    return dict(schema=fleet.EXPECTED, expected=[
        dict(station=p["plan"]["collection"]["station"], plan=p["plan"]["id"],
             **({"campaign": p["campaign"]} if pinned else {})) for p in packages])


@contextmanager
def streams(values):
    class Memory(io.BytesIO):
        def __init__(self, path):
            path = Path(path)
            self.name = path.name
            self.suffix = path.suffix
            p = values[self.name]
            raw = p if isinstance(p, bytes) else encode(p)
            super().__init__(gzip.compress(raw, mtime=0) if self.suffix == ".gz" else raw)

        def is_file(self):
            return True

        def stat(self):
            return SimpleNamespace(st_size=len(self.getvalue()))

        def open(self, mode):
            return self

    with patch.object(packet, "Path", side_effect=lambda p: Path(p) if str(p) == "." else Memory(p)):
        yield


class FleetTests(unittest.TestCase):
    def setUp(self):
        self.full = example()
        self.roster = expected(self.full)

    def review(self, *files, roster=None):
        mapping = {f"opaque-{i}.json" + (".gz" if i % 2 else ""): value for i, value in enumerate(files)}
        with streams(mapping):
            result = fleet.inventory(roster or self.roster, mapping)
        self.assertNotIn("opaque-", str(result))
        self.assertEqual(result["sha256"], sha({k: v for k, v in result.items() if k != "sha256"}))
        return result

    def test_absence_partial_and_active_assignment_on_different_stations(self):
        second, third = example((7, None), station="3"*32), example(station="4"*32)
        result = self.review(second, self.full, roster=expected(self.full, second, third))
        self.assertEqual([r["status"] for r in result["assignments"]], ["complete", "partial", "absent"])
        s = result["summary"]
        self.assertEqual((s["stations"], s["talliedAssignments"], s["exitCode"]), (3, 2, 3))
        self.assertEqual((s["tallied"]["requested"], s["tallied"]["received"]), (4, 3))
        self.assertEqual(self.review()["summary"]["absent"], 1)

    def test_shutdown_refusal_is_not_a_complete_transport(self):
        data=deepcopy(self.full)
        item=data["stages"]["beta"]
        events=item["events"]
        previous=events[-3]["sha256"]
        for i,event in enumerate((dict(kind="shutdown-error",error={"code":"closure-refused"}),
                                  dict(kind="stop",reason="shutdown-failed")),6):
            events[i-1]=packet.seal(dict(event,at=events[i-1]["at"],previous=previous,seq=i))
            previous=events[i-1]["sha256"]
        item["head"]=previous
        data=packet.seal({k:v for k,v in data.items() if k!="sha256"})
        result=self.review(data)
        self.assertEqual(result["summary"]["exitCode"],1)
        self.assertEqual(result["summary"]["partial"],1)
        self.assertEqual(result["summary"]["rejected"],0)
        self.assertEqual(result["summary"]["tallied"]["settled"],2)
        s=result["assignments"][0]["stages"]["beta"]
        self.assertEqual((s["transportExitCode"],s["counts"]["unclosedSessions"]),(1,1))
        self.assertEqual(s["counts"]["shutdownIncidents"],1)
        self.assertFalse(s["complete"])

    def test_duplicate_decoded_envelopes_do_not_credit_twice(self):
        r = self.review(self.full, self.full, self.full)
        self.assertEqual([f["status"] for f in r["files"]], ["selected", "duplicate", "duplicate"])
        self.assertEqual(r["files"][2]["duplicateOf"], 1)
        self.assertEqual(r["summary"]["tallied"]["settled"], 2)
        self.assertEqual(r["summary"]["exitCode"], 0)

    def test_longest_consistent_return_in_any_order(self):
        short, mid = example((2, None)), example((7, 0))
        a = self.review(short, self.full, mid)
        b = self.review(self.full, mid, short)
        self.assertEqual(a["assignments"], b["assignments"])
        row = a["assignments"][0]
        self.assertEqual(row["wholePacket"], self.full["sha256"])
        self.assertEqual(row["relation"], "continued")
        self.assertEqual(a["summary"]["coveredFiles"], 2)
        self.assertEqual(a["summary"]["tallied"]["events"], 14)

    def test_complementary_compatible_stages_keep_their_own_sources(self):
        first, second = example((7, 1)), example((3, 7))
        result = self.review(first, second)
        row = result["assignments"][0]
        self.assertIsNone(row["wholePacket"])
        self.assertEqual(row["relation"], "complementary")
        self.assertEqual([s["packet"] for s in row["stages"].values()], [first["sha256"], second["sha256"]])
        self.assertEqual((row["counts"]["received"], row["counts"]["attempts"]), (2, 2))
        observed = self.review(first, second, self.full)
        self.assertEqual(observed["summary"]["selectedFiles"], 1)
        self.assertEqual(observed["summary"]["tallied"], result["summary"]["tallied"])

    def test_longer_incompatible_journal_cannot_win(self):
        for length in (4, 7):
            fork = example((length, 7), fork_at=3, branch="different")
            r = self.review(self.full, fork)
            self.assertEqual(r["summary"]["conflicts"], 1)
            self.assertEqual(r["summary"]["exitCode"], 1)
            self.assertEqual(r["summary"]["talliedAssignments"], 0)
            issue = r["assignments"][0]["reasons"][0]
            self.assertEqual(issue["code"], "journal-fork")
            self.assertEqual(issue["firstDifferentSeq"], 3)
            self.assertEqual(issue["commonHead"], fork["stages"]["alpha"]["events"][1]["sha256"])
            self.assertEqual(set(issue["packets"]), {self.full["sha256"], fork["sha256"]})
            self.assertTrue(all(f["status"] == "conflict" for f in r["files"]))

    def test_changed_request_even_before_opening_is_not_a_continuation(self):
        r = self.review(example((None, None), altered_request=True), self.full)
        self.assertEqual(r["assignments"][0]["reasons"][0]["code"], "different-shard")

    def test_different_campaigns_never_merge_even_with_same_plan(self):
        second = example(campaign="e"*32)
        conflict = self.review(self.full, second)
        self.assertEqual(conflict["assignments"][0]["reasons"][0]["code"], "ambiguous-campaign")
        pinned = self.review(second, self.full, roster=expected(self.full, pinned=True))
        self.assertEqual(pinned["files"][0]["reason"], "unexpected-campaign")
        self.assertEqual(pinned["summary"]["complete"], 1)
        self.assertEqual(pinned["summary"]["exitCode"], 1)
        both = self.review(self.full, second, roster=expected(self.full, second, pinned=True))
        self.assertEqual(both["summary"]["complete"], 2)

    def test_bad_file_wrong_plan_and_wrong_station_stay_visible(self):
        altered = deepcopy(self.full)
        altered["stages"]["alpha"]["events"][0]["kind"] = "stop"
        other = example(station="3"*32)
        r = self.review(altered, other, b"private plaintext", self.full)
        self.assertEqual(r["summary"]["rejected"], 3)
        self.assertEqual(r["files"][1]["reason"], "unexpected-station")
        self.assertNotIn("private plaintext", str(r))
        self.roster["expected"][0]["plan"] = "f"*64
        mismatch = self.review(self.full)
        self.assertEqual(mismatch["files"][0]["reason"], "unexpected-plan")
        self.assertEqual(mismatch["summary"]["absent"], 1)

    def test_open_delivery_missing_stop_and_uncommitted_tail(self):
        for n in (4, 5, 6):
            row = self.review(example((7, n)))["assignments"][0]
            self.assertEqual(row["status"], "partial")
            self.assertEqual(row["counts"]["missingAcks"], int(n == 4))
        torn = deepcopy(self.full)
        torn["stages"]["alpha"]["unfinishedLine"] = dict(bytes=17, sha256="d"*64)
        torn["sha256"] = sha({k:v for k,v in torn.items() if k != "sha256"})
        self.assertEqual(self.review(torn)["summary"]["partial"], 1)
        self.assertEqual(self.review(torn, self.full)["summary"]["conflicts"], 1)

    def test_two_individually_valid_pieces_cannot_reuse_a_session(self):
        a, b = example((7, None)), example((None, 7), duplicate_session=True)
        r = self.review(a, b)
        self.assertEqual(r["assignments"][0]["reasons"][0]["code"], "reused-event-identity")

    def test_ambiguous_rosters_and_nonopaque_names_are_refused(self):
        for patch_item in ({}, {"campaign": "a"*32}):
            roster = deepcopy(self.roster)
            roster["expected"].append(dict(roster["expected"][0], **patch_item))
            with self.assertRaises(ValueError):
                fleet.inventory(roster, [])
        self.roster["expected"][0]["station"] = "uncontrolled hostname"
        with self.assertRaises(ValueError):
            fleet.inventory(self.roster, [])

    def test_cli_writes_an_inventory_to_stdout_and_hides_unverified_names(self):
        for expected_doc, paths, code in ((self.roster, ["a.json"], 0), (self.roster, [], 3),
                                          (self.roster, ["hidden.bin"], 1), ({}, [], 2)):
            text = io.StringIO()
            with streams({"a.json": self.full}), patch.object(fleet, "load", return_value=expected_doc), redirect_stdout(text):
                self.assertEqual(fleet.main([__file__, *paths]), code)
            self.assertEqual(decode(text.getvalue())["summary"]["exitCode"], code)
            self.assertNotIn("hidden.bin", text.getvalue())


if __name__ == "__main__":
    unittest.main()
