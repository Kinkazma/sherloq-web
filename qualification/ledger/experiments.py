"""Reconcile sampled experiments and native photographs without opening the product."""
from __future__ import annotations

import argparse
from collections import Counter, defaultdict
from dataclasses import dataclass
from pathlib import Path
import sys

from lab import experiments
from lab.comparison import station as _station
from lab.codec import ROOT, Invalid, encode, json_equal, load, need, sha
from lab.evidence import is_hash
from lab.plan import TARGETS, compile_plan, inputs_index
from lab.replay import signature
from lab.report import verify
from lab.suite import BUNDLE, verify_bundle
from plans import catalog
from . import _facts
from .sources import _Fragment, _parts


@dataclass(frozen=True)
class Population:
    family: str
    requested_mp: int | None
    deck: str
    members: tuple
    gradient: str | None = None


def _population(header, cases, inventory):
    profile = header["profile"]
    native = "nativePhotos" in profile["select"]
    if not native and "rotation" not in profile:
        return "ordinary", {}
    path = None
    if native:
        path = ROOT / "photos" / "inputs.json"
        digest, photos, _ = inputs_index(path)
        if header["inputs"] != digest:
            return "other-photo-pack", {}
        aliases = {key: f"photo-{i:02d}" for i, key in enumerate(photos, 1)}
    original = compile_plan(profile, input_path=path, source=header["harness"],
                            catalog=cases, inventory=inventory)
    if "replay" in header:
        need(header["replay"]["basePlan"] == original.fingerprint, "Replay scope changed")
    else:
        need(json_equal(original.header, header), "Unrecognised experiment selection")
    index = {(r["config"], r["variant"], r["sizeMP"]):r for r in cases if r["kind"] == "analysis"}
    decks, populations, tasks = None, {}, {}
    for job in original.jobs:
        row = job.row
        if native:
            key = row["template"]
            if key not in populations:
                populations[key] = Population("photo." + key, None, digest, tuple(aliases.values()))
            labels = (aliases[row["sample"]],)
        else:
            exp = row["experiment"]
            family, size = key = exp["family"], exp["requestedMP"]
            if key not in populations:
                if family.startswith("deck."):
                    if decks is None:
                        decks = experiments.catalog_decks(profile, cases)
                    choices = decks[key]
                else:
                    choices = experiments.choices_for(family, size, index, profile["rotation"])
                members = tuple(sorted(choices))
                gradient = row["params"]["gradient"] if family == "archives" else None
                populations[key] = Population(family, size, sha(members), members, gradient)
            labels = tuple(exp["members"])
            need(populations[key].deck == exp["deck"] and exp["population"] == len(populations[key].members)
                 and labels and len(set(labels)) == len(labels) and set(labels) <= set(populations[key].members),
                 "Unknown selection members")
        tasks[signature(job.request())] = populations[key], labels
    need(len(tasks) == len(original.jobs), "Ambiguous experiment selection")
    return None, tasks


def _event(row, population, labels):
    _, stats, status, _, _ = _facts(row)
    result = row["result"] or {}
    modes = result.get("observation", {}).get("results", [])
    # A failed call can stop at import, before the first requested view was reached.
    reported = any(m["functional"] == "passed" for m in modes)
    accelerated = any(m["observed"] in ("webgpu", "mixed") and m["axes"]["acceleration"] == "PASSED"
                      for m in result.get("modes", []) if modes)
    counts = dict(tasks=1, attempts=stats["attempts"], repetitions=int(row["request"]["repetition"] > 1),
                  modeCalls=stats["modeCalls"], observedCalls=stats["observedCalls"],
                  scientificCalls=stats["scientificCalls"], acceleratedTasks=int(accelerated),
                  acceptedTasks=stats["acceptedRequests"], setbackTasks=stats["setbackRequests"],
                  attemptedTasks=int(stats["attempts"] > 0), observedTasks=int(reported))
    partial=tuple(k for m in modes if population.family=="trufor" and m.get("functional")=="not-run"
                  and m.get("reason")=="view-unavailable" and (m.get("views") or {}).get("partial") is True
                  for k in m["views"]["observed"])
    return population, labels, status, counts, partial


def _reports(docs):
    for doc in docs:
        if doc.get("schema") == BUNDLE:
            verify_bundle(doc)
            yield from doc["reports"].values()
        else:
            verify(doc)
            yield doc


def _fragments(docs):
    inv, cases = catalog.inventory(), catalog.cases()
    harness, seen, known = None, set(), {}
    for doc in _reports(docs):
        header = doc["plan"]
        profile = header["profile"]
        target = profile["target"]
        harness = harness or header["harness"]
        need(target in TARGETS and is_hash(harness) and header["harness"] == harness and
             json_equal(header["build"], inv["identity"]) and json_equal(header["inventory"], inv["counts"]),
             "Mixed experiment editions")
        excluded, tasks = _population(header, cases, inv)
        for meta, scope, rows in _parts(doc):
            digest = meta["sha256"]
            if digest in seen:
                continue
            seen.add(digest)
            device = meta.get("device")
            if device:
                need(all(inv["sources"][name]["sha256"] == value for name, value in device["assets"].items()),
                     "Product asset mismatch")
            station = _station(profile, meta["sessions"])
            sessions = tuple(s["session"] for s in meta["sessions"])
            summary, i = meta["summary"], scope["index"]
            identity = (header["id"], i, sessions[0] if sessions else digest)
            selection = sha([scope["requests"][i-1], scope.get("parent"), station])
            records, attempts = {}, {}
            for row in rows:
                request = row["request"]
                key = request["id"]
                if excluded:
                    need("experiment" not in request, "Unexpected experiment")
                    records[key] = excluded
                else:
                    records[key] = _event(row, *tasks[signature(request)])
                history = tuple((a["attempt"], sha(a)) for a in row["attempts"])
                attempts[key] = (history, sha(row) if row["result"] else None)
            pairs = summary.get("pcaPairs", {}).get("pairs", [])
            value = _Fragment(digest, target, device and device["id"], selection, summary["events"],
                              sessions, records, attempts, pairs, summary["exitCode"] == 1)
            if identity in known:
                prior = known[identity][1]
                if prior.events > value.events:
                    prior.extends(value)
                    continue
                value.extends(prior)
            draw = {k:v for k,v in profile.get("rotation", {}).items()
                    if k in ("sampling", "seed", "slot", "cycle", "stride", "perConfiguration")}
            known[identity] = station, value, dict(draw, plan=header["id"], planTasks=header["total"],
                                                   parts=scope["total"], index=i)
    need(known, "Missing diagnostics")
    parts = sorted(known.values(), key=lambda item:item[1].digest)
    unique = set()
    for _, part, _ in parts:
        for history, _ in part.attempts.values():
            for attempt, _ in history:
                need(attempt not in unique, "Repeated cross-fragment attempt")
                unique.add(attempt)
    return harness, parts


def _groups(events):
    buckets = defaultdict(list)
    for pop, labels, status, counts, partial in events:
        buckets[pop].append((labels, status, counts, partial))
    result = []
    for pop in sorted(buckets, key=lambda p:(p.family, p.requested_mp or 0, p.deck, p.gradient or "")):
        sums, statuses = Counter(), Counter()
        members = defaultdict(Counter)
        for labels, status, counts, partial in buckets[pop]:
            sums.update(counts)
            statuses[status] += 1
            for label in labels:
                members[label].update(counts)
                if label in partial:
                    members[label]["observedTasks"]+=1
                    members[label]["partialViews"]+=1
                    sums["partialViews"]+=1
        observed = {k for k, c in members.items() if c["observedTasks"]}
        accepted = {k for k, c in members.items() if c["acceptedTasks"]}
        setbacks = {k for k, c in members.items() if c["setbackTasks"]}
        need(accepted <= observed, "Acceptance without an observation")
        missing = dict(unplanned=sorted(set(pop.members) - members.keys()),
                       unexecuted=sorted(members.keys() - observed),
                       unaccepted=sorted(observed - accepted))
        result.append(dict(family=pop.family, requestedMP=pop.requested_mp, deck=pop.deck,
                           **({"gradient":pop.gradient} if pop.gradient else {}),
                           population=len(pop.members), planned=len(members),
                           attempted=sum(c["attemptedTasks"] > 0 for c in members.values()),
                           executed=len(observed), accepted=len(accepted), withSetback=len(setbacks),
                           conflicting=len(accepted & setbacks), missing=missing, statuses=dict(statuses),
                           members={k:dict(v) for k,v in sorted(members.items())}, **sums))
    return result


def _pairs(parts):
    """Keep condition-level relationships separate from each tested member."""
    counts, relations = Counter(), defaultdict(Counter)
    for part in parts:
        for item in part.pairs:
            key = tuple(item[k] for k in ("sizeMP", "mode", "component", "requested"))
            relations[key][item["status"]] += 1
            counts[item["status"]] += 1
    return dict(observations=sum(counts.values()), distinct=len(relations), statuses=dict(counts),
                conflicting=sum(bool(v["PASSED"] and v["FAILED_NUMERICAL"]) for v in relations.values()),
                relations=[dict(sizeMP=n, mode=m, component=c, requested=r, statuses=dict(status))
                           for (n,m,c,r), status in sorted(relations.items())])


def _photos(groups):
    seen = defaultdict(Counter)
    for group in groups:
        if group["family"].startswith("photo."):
            for name, counts in group["members"].items():
                seen[name].update(counts)
    return dict(planned=len(seen), executed=sum(v["observedTasks"] > 0 for v in seen.values()),
                acceptedInAnyTask=sum(v["acceptedTasks"] > 0 for v in seen.values()),
                withSetback=sum(v["setbackTasks"] > 0 for v in seen.values()))


def _draws(entries):
    draws = {}
    for _, draw in entries:
        key = draw["plan"], draw["parts"]
        details = {k:v for k,v in draw.items() if k != "index"}
        indices = draws.setdefault(key, dict(details, receivedShards=[]))["receivedShards"]
        if draw["index"] not in indices:
            indices.append(draw["index"])
    return [dict(draws[k], receivedShards=sorted(draws[k]["receivedShards"])) for k in sorted(draws)]


def build(docs):
    """Accept decoded diagnostics, collections or suites. No engine access or launch."""
    try:
        harness, parts = _fragments([docs] if isinstance(docs, dict) else docs)
        lanes, excluded, events = defaultdict(list), Counter(), []
        for (station, source, drawn), part, draw in parts:
            for value in part.records.values():
                if isinstance(value, str):
                    excluded[value] += 1
                else:
                    events.append(value)
            if any(not isinstance(value, str) for value in part.records.values()):
                lanes[station, source, drawn, part.target, part.device].append((part, draw))
        stations = []
        for (station, source, drawn, target, device), entries in sorted(lanes.items(), key=lambda v:encode(v[0])):
            lane = [part for part, _ in entries]
            groups = _groups(event for part in lane for event in part.records.values())
            stations.append(dict(station=station, stationSource=source, selectedFor=drawn, target=target,
                                 draws=_draws(entries), photoSources=_photos(groups),
                                 capability=device, groups=groups, pcaPairs=_pairs(lane)))
        union = _groups(events)
        fields = ("tasks", "attempts", "repetitions", "planned", "attempted", "executed", "accepted",
                  "withSetback", "conflicting", "acceptedTasks", "setbackTasks", "acceleratedTasks")
        summary = dict({k:sum(g[k] for g in union) for k in fields}, groups=len(union),
                       stationIds=len({s["station"] for s in stations if s["station"]}),
                       excluded=dict(excluded), infrastructureFailures=sum(p.broken for _, p, _ in parts))
        result = dict(schema="sherloq.experiment-ledger/1", harness=harness, summary=summary, union=union,
                      stations=stations, photoSources=_photos(union), pcaPairs=_pairs(p for _, p, _ in parts),
                      fragments=[p.digest for _, p, _ in parts])
        return dict(result, sha256=sha(result))
    except (OSError, ValueError, TypeError, KeyError, AttributeError, IndexError, ArithmeticError, RecursionError):
        raise Invalid("Cannot verify or reconcile these experiment diagnostics") from None


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("files", nargs="+", type=Path)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args(argv)
    try:
        report = build(load(path) for path in args.files)
        with args.out.open("xb") as stream:
            stream.write(encode(report) + b"\n")
    except (Invalid, OSError):
        print("Cannot verify experiments or create a new ledger", file=sys.stderr)
        return 2
    print(encode(report["summary"]).decode())
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
