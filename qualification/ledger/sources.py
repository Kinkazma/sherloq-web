"""Verify, split and reconcile diagnostics before counting any evidence."""
from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

from lab.codec import Invalid, json_equal, load, need, sha
from lab.evidence import is_hash
from lab.plan import TARGETS
from lab.report import MERGED, verify
from lab.suite import BUNDLE, verify_bundle


def _read(path):
    try:
        source = Path(path)
        need(source.is_file(), "Missing diagnostic")
        doc = load(source)
        if doc.get("schema") == BUNDLE:
            verify_bundle(doc)
            return doc["reports"].values()
        verify(doc)
        return (doc,)
    except (OSError, ValueError, TypeError, KeyError, AttributeError, IndexError,
            ArithmeticError, RecursionError):
        # A malformed field, diagnostic or input path may be private.
        raise Invalid("Cannot verify a diagnostic, collection or suite") from None


def _parts(doc):
    if doc["schema"] != MERGED:
        yield doc, doc["partition"], doc["records"]
        return
    # verify(collection) has already reconstructed and verified every shard.
    # Use their original identities and per-shard ELA relations.
    start = 0
    for meta, size in zip(doc["shards"], doc["assignment"]["counts"]):
        yield meta, dict(doc["assignment"], index=meta["index"]), doc["records"][start:start+size]
        start += size


def _recipe(request, catalogue):
    item = catalogue.get(request["case"])
    need(item is not None, "Unknown catalogue entry")
    keys = ("operation","config","variant","kind","tier","catalogOperation","sizeMP","fixture",
            "gesture","runnable","requires","gpuOnly")
    need(all(json_equal(item.get(k),request.get(k)) for k in keys), "Catalogue entry differs from request")
    expected, actual = dict(item["params"]), dict(request["params"])
    if request.get("sample") is not None:
        need(request.get("fixtureSource") == "provided" and request.get("inputHashes"),
             "Missing supplied source binding")
        if request.get("paired"):
            # The compiler can bind two rectangles supplied by the sample.
            if "paired-regions" in item.get("requires",[]):
                expected.pop("regions",None)
                actual.pop("regions",None)
            if item["operation"] == "m2.forgeryscope" and "panels" in expected:
                actual["panels"] = [p[:2] for p in actual["panels"]]
                expected["panels"] = [p[:2] for p in expected["panels"]]
    else:
        need(request.get("fixtureSource") == item["fixtureSource"], "Source type differs from catalogue")
    need(json_equal(expected, actual), "Setting differs from catalogue")
    if request["kind"] == "batch":
        need(json_equal(item["series"],request.get("series")), "Unexpected batch scenario")


@dataclass
class _Fragment:
    digest: str
    target: str
    device: str | None
    selection: str
    events: int
    sessions: tuple
    records: dict
    attempts: dict
    pairs: list
    broken: bool

    def extends(self, old):
        """Only a provable prefix of the same session may be superseded."""
        need(self.selection == old.selection and self.events > old.events and
             self.sessions[:len(old.sessions)] == old.sessions and self.device == old.device,
             "Contradictory snapshots of one fragment")
        need(self.records.keys() == old.records.keys(), "Changed request population")
        for key, earlier in old.attempts.items():
            attempts, seal = self.attempts[key]
            need(attempts[:len(earlier[0])] == earlier[0] and (not earlier[1] or seal == earlier[1]),
                 "Contradictory receipts for the same execution")


def fragments(paths, static, catalogue, assets, summarize):
    """Reduce inputs to safe case facts and comparison digests, one report at a time."""
    harness = None
    known, seen = {}, set()
    for path in paths:
        for doc in _read(path):
            header = doc["plan"]
            target = header["profile"]["target"]
            need(target in TARGETS and is_hash(header["harness"]), "Unknown target or bench identity")
            harness = harness or header["harness"]
            need(harness == header["harness"], "Do not combine distinct bench editions")
            need(json_equal(header["build"],static["identity"]) and
                 json_equal(header["inventory"],static["catalogue"]), "Different product or catalogue")
            for meta, assignment, rows in _parts(doc):
                digest = meta["sha256"]
                if digest in seen:
                    continue
                seen.add(digest)
                device = meta.get("device")
                if device:
                    need(all(name in assets and assets[name]["sha256"] == value
                             for name,value in device["assets"].items()), "Inconsistent product assets")
                sessions = tuple(item["session"] for item in meta["sessions"])
                summary = meta["summary"]
                number = assignment["index"]
                # Plan IDs alone are deterministic across independent executions.
                # The first session distinguishes independent runs, even on one device.
                identity = (header["id"], number, sessions[0] if sessions else digest)
                selection = sha([assignment["requests"][number-1],assignment.get("parent")])
                records, attempts = {}, {}
                for row in rows:
                    request = row["request"]
                    _recipe(request,catalogue)
                    key = request["id"]
                    events = tuple((a["attempt"],sha(a)) for a in row["attempts"])
                    attempts[key] = (events,sha(row) if row["result"] else None)
                    records[key] = summarize(row)
                pairs = summary.get("elaPairs",{}).get("pairs",[])
                value = _Fragment(digest,target,device["id"] if device else None,
                                  selection,summary["events"],sessions,records,attempts,pairs,
                                  summary["exitCode"] == 1)
                if identity in known:
                    previous = known[identity]
                    if previous.events > value.events:
                        previous.extends(value)
                        continue
                    value.extends(previous)
                known[identity] = value
    need(known, "No diagnostic fragments to count")
    tokens = set()
    for part in known.values():
        for events, _ in part.attempts.values():
            for token, _ in events:
                need(token not in tokens, "Historical attempt reused across fragments")
                tokens.add(token)
    return harness, sorted(known.values(),key=lambda item:item.digest)
