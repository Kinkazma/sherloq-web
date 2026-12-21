"""Freeze rotating assignments and compare their expected fractions with local diagnostics."""
from __future__ import annotations

import argparse
from collections import Counter, defaultdict
from pathlib import Path
import sys

from lab import experiments
from lab.codec import encode, load, need, number, sha
from lab.evidence import SUCCESSES, is_hash
from lab.plan import TARGETS, compile_plan, normalize, source_signature
from lab.report import MERGED, verify
from lab.suite import BUNDLE, verify_bundle
from plans import catalog
from .experiments import _fragments, _pairs, _population
from .sources import _parts


SCHEMA = "sherloq.allocation/1"
STATES = ("absent", "pending", "blocked", "failed", "inconclusive", "accepted")
RUNNERS = ("bench", "page")


def _signature(runner):
    need(runner in RUNNERS, "Unknown runner")
    if runner == "page":
        from port import signature
        return signature("none")
    return source_signature()


def _key(group):
    return group["family"], group["requestedMP"], group.get("gradient")


def _groups(draws, decks):
    """Keep distinct settings, requested sizes and actual archive gradients apart."""
    planned, assignments = {}, defaultdict(Counter)
    for draw in draws:
        for g in draw["groups"]:
            key = _key(g)
            planned[key] = g
            assignments[key].update(g["selection"])
    result = []
    for key, g in sorted(planned.items()):
        members = decks[g["deck"]]
        counts = assignments[key]
        need(len(members) == g["population"] and counts.keys() <= set(members), "Changed population")
        result.append(dict(family=key[0], requestedMP=key[1], gradient=key[2],
                           deck=g["deck"], population=len(members), planned=len(counts),
                           assignments=dict(counts), unplanned=sorted(set(members) - counts.keys())))
    return result


def _prepare(raw, *, stations=(), rounds=1, shards=1, source=None, retrospective=None, runner="bench"):
    profile = normalize(raw)
    need("rotation" in profile, "Select a rotating profile")
    opt = profile["rotation"]
    number(rounds, "rounds", 1, 100000, integer=True)
    number(shards, "shards", 1, 100000, integer=True)
    need(isinstance(stations, (list, tuple)) and len(stations) == len(set(stations))
         and all(isinstance(s, str) for s in stations), "Expected distinct station tokens")
    if stations:
        for field in ("slot", "station", "stride"):
            opt.pop(field, None)
    if retrospective is not None:
        need(is_hash(retrospective) and not stations and rounds == 1, "Invalid retrospective source")
    need(runner in RUNNERS, "Unknown runner")
    source = source if source is not None else _signature(runner)
    need(is_hash(source), "Unknown harness")
    cases, inv = catalog.cases(), catalog.inventory()
    plans, draws, decks = {}, [], {}
    total = 0
    for turn in range(rounds):
        for slot, token in enumerate(stations or [None]):
            placement = dict(station=token, slot=slot, stride=len(stations)) if stations else {}
            spec = experiments.options(profile, cycle=opt["cycle"] + turn, **placement)
            plan = compile_plan(spec, source=source, catalog=cases, inventory=inv)
            if not draws:
                # All draws have the same populations. Archive methods vary by position.
                _, items = _population(plan.header, cases, inv)
                decks = {p.deck:p.members for p, _ in items.values()}
                need(len(plan.jobs) * (len(stations) or 1) * rounds <= 100000,
                     "Split allocations above 100,000 tasks")
            total += len(plan.jobs)
            need(total <= 100000 and plan.fingerprint not in plans, "Too many or duplicate plans")
            plans[plan.fingerprint] = plan
            _, scope = plan.shard(1, shards)
            assignment = {k:scope[k] for k in ("total", "counts", "requests", "slices")}
            rotation = plan.profile["rotation"]
            blockers = Counter(j.blocked()[1] for j in plan.jobs if j.blocked())
            pairs = sum(len(j.modes) for j in plan.jobs if j.row.get("pcaPair")) // 2
            draws.append(dict(plan=plan.fingerprint, slot=rotation.get("slot"),
                              station=rotation.get("station"), assignment=assignment,
                              knownBlockers=dict(blockers), pcaPairs=pairs,
                              **experiments.selection(plan, plan.jobs)))
    groups = _groups(draws, decks)
    summary = dict(draws=len(draws), fractions=len(draws)*shards, tasks=total,
                   knownBlocked=sum(sum(d["knownBlockers"].values()) for d in draws),
                   pcaPairs=sum(d["pcaPairs"] for d in draws),
                   population=sum(g["population"] for g in groups),
                   plannedMembers=sum(g["planned"] for g in groups),
                   memberAssignments=sum(d["plannedMembers"] for d in draws))
    result = dict(schema=SCHEMA, origin="retrospective" if retrospective else "planned",
                  sourceDiagnostic=retrospective, profile=profile, harness=source, build=inv["identity"],
                  stations=list(stations), rounds=rounds, shards=shards,
                  draws=draws, groups=groups, summary=summary)
    if runner == "page":
        # Preserve the existing format and digests for conventional bench manifests.
        result["runner"] = runner
    return dict(result, sha256=sha(result)), plans


def plan(raw, **options):
    """Compile the exact plans and their split without opening a browser or sending a task."""
    need(options.get("runner") != "page" or options.get("source") is None,
         "A new page allocation must use the current driver")
    return _prepare(raw, **options)[0]


def _assignment(doc):
    scope = doc["assignment"] if doc["schema"] == MERGED else doc["partition"]
    return {k:scope[k] for k in ("total", "counts", "requests", "slices")}


def from_diagnostic(doc):
    """Reconstruct only the single draw identified by a prior diagnostic or collection."""
    verify(doc)
    header = doc["plan"]
    result = plan(header["profile"], source=header["harness"], shards=_assignment(doc)["total"],
                  retrospective=doc["sha256"])
    draw, = result["draws"]
    need(draw["plan"] == header["id"] and encode(draw["assignment"]) == encode(_assignment(doc)),
         "Cannot reconstruct that plan and split")
    return result


def _check_channels(doc, runner):
    """A session must match the requested driver. Only port.verify checks the durable journal."""
    for meta, _, _ in _parts(doc):
        for session in meta["sessions"]:
            sample = session.get("sample", {})
            if runner == "page":
                from port.receipts import greeting
                wire = sample.get("pageChannel", {})
                need(isinstance(wire, dict) and wire.get("drill") == "none" and
                     greeting({k:wire.get(k) for k in ("schema","page","session")}),
                     "Missing page handshake or unexpected drill")
            elif runner == "bench":
                need("pageChannel" not in sample, "Page report for a conventional assignment")


def _received(draws, plans, docs, runner):
    """Unrelated suite steps remain outside the allocation. A missing gated step has no fragment."""
    expected = {d["plan"]:d["assignment"] for d in draws}
    signals, reports, received, lineage = defaultdict(dict), [], {}, {}
    completed_checks = set()

    def bind(key, context):
        # A standalone run cannot serve as the return of a blocked step in a separate suite.
        need(lineage.setdefault(key, context) == context, "Mixed suite or standalone runs of a draw")

    for doc in docs:
        if doc.get("schema") == BUNDLE:
            summary = verify_bundle(doc)
            matches = [s for s in doc["plan"]["steps"] if s["plan"] in expected]
            need(matches, "Suite contains no matching assignment")
            for step in matches:
                key, name = step["plan"], step["id"]
                need(expected[key]["total"] == 1, "Suite cannot substitute for split assignments")
                need(step["profile"] == plans[key].profile["name"] and step["target"] == plans[key].profile["target"]
                     and step["jobs"] == len(plans[key].jobs), "Changed suite step")
                bind(key, (doc["plan"]["id"], name, summary["campaign"]))
                state = summary["steps"][name]
                if summary["comparisons"].get(name, {}).get("state") == "complete":
                    completed_checks.add(key)
                if name in doc["reports"]:
                    reports.append(doc["reports"][name])
                if name not in doc["reports"] or state["reason"] in (
                        "comparison-pending", "comparison-failed", "comparison-source-failed"):
                    signals[key][doc["sha256"]] = state["reason"]
        else:
            reports.append(doc)
    for doc in reports:
        key = doc["plan"]["id"]
        need(key in expected and encode(_assignment(doc)) == encode(expected[key]),
             "Wrong plan or fraction fingerprints")
        scope = doc["assignment"] if doc["schema"] == MERGED else doc["partition"]
        parent = scope.get("parent")
        bind(key, tuple(parent[k] for k in ("suite","step","campaign")) if parent else None)
    if reports:
        _, fragments = _fragments(reports)
        if runner is not None:
            for doc in reports:
                _check_channels(doc, runner)
        for station, fragment, draw in fragments:
            key = draw["plan"], draw["index"]
            need(key not in received, "Several independent runs of the same assigned fraction")
            received[key] = station, fragment
    for key in completed_checks:
        # A step can finish before its baseline opens. Only a verified comparison in
        # that same suite and campaign supersedes the earlier missing comparison.
        signals[key] = {k:v for k,v in signals[key].items() if v != "comparison-pending"}
    return received, signals


def _state(status):
    if status in SUCCESSES:
        return "accepted"
    if status == "ABSENT":
        return "absent"
    if status in ("PENDING", "INTERRUPTED"):
        return "pending"
    if status == "INCONCLUSIVE":
        return "inconclusive"
    if status in ("SKIPPED", "UNSUPPORTED", "QUARANTINED", "NOT_IMPLEMENTED",
                  "RESOURCE_MISSING", "PREREQUISITE"):
        return "blocked"
    return "failed"


def _fraction(index, jobs, receipt, signals, members):
    binding, part = receipt or (None, None)
    counts, statuses, issues = Counter(), Counter(), []
    if part:
        need(list(part.records) == [j.id for j in jobs], "Changed task order")
    for job in jobs:
        info = job.row["experiment"]
        key = (info["family"], info["requestedMP"], job.row["params"].get("gradient")
               if info["family"] == "archives" else None)
        status = "PREREQUISITE" if "prerequisite" in signals else "PENDING" if "pending" in signals else "ABSENT"
        stats, partial = Counter(), ()
        if part:
            _, _, status, stats, partial = part.records[job.id]
        state = _state(status)
        statuses[status] += 1
        counts[state] += 1
        counts["withSetback"] += stats["setbackTasks"]
        counts["attempts"] += stats["attempts"]
        for label in info["members"]:
            tally = members[key][label]
            tally[state] += 1
            tally["received"] += int(bool(part))
            tally["observed"] += int(bool(stats["observedTasks"] or label in partial))
            tally["withSetback"] += stats["setbackTasks"]
        if state != "accepted" or stats["setbackTasks"]:
            issues.append(dict(id=job.id, case=job.row["id"], repetition=job.repetition,
                               members=info["members"], status=status, attempts=stats["attempts"]))
    detail = dict(index=index, tasks=len(jobs), received=bool(part), statuses=dict(statuses), issues=issues)
    if part:
        detail.update(diagnostic=part.digest, station=binding[0], stationSource=binding[1],
                      capability=part.device, infrastructureFailure=part.broken)
    return detail, counts


def _restore(allocation):
    need(allocation["schema"] == SCHEMA and
         sha({k:v for k,v in allocation.items() if k != "sha256"}) == allocation["sha256"],
         "Allocation digest mismatch")
    canonical, plans = _prepare(allocation["profile"], stations=allocation["stations"],
                                rounds=allocation["rounds"], shards=allocation["shards"],
                                source=allocation["harness"], retrospective=allocation["sourceDiagnostic"],
                                runner=allocation.get("runner","bench"))
    need(encode(canonical) == encode(allocation), "Inconsistent assignments")
    return canonical, plans


def export_profile(allocation, draw):
    """One exact normalized profile for a current preplanned draw. Ranks start at one."""
    canonical, plans = _restore(allocation)
    number(draw, "draw", 1, len(canonical["draws"]), integer=True)
    runner = canonical.get("runner", "bench")
    need(canonical["origin"] == "planned" and canonical["harness"] == _signature(runner),
         "Export requires a prospective plan for this driver edition")
    return plans[canonical["draws"][draw-1]["plan"]].profile


def compare(allocation, docs=()):
    """Rebuild from the frozen recipe. A duplicate, prefix or collection cannot fill another slot."""
    canonical, plans = _restore(allocation)
    runner = canonical.get("runner","bench") if canonical["origin"] == "planned" else None
    received, signals = _received(canonical["draws"], plans, [docs] if isinstance(docs, dict) else docs, runner)
    members = defaultdict(lambda:defaultdict(Counter))
    draws, states = [], Counter({k:0 for k in STATES})
    for draw in canonical["draws"]:
        key = draw["plan"]
        parts, counts = [], Counter({k:0 for k in STATES})
        for index, jobs in enumerate(plans[key].split(allocation["shards"]), 1):
            part, tally = _fraction(index, jobs, received.get((key,index)), signals[key].values(), members)
            parts.append(part)
            counts.update(tally)
        states.update(counts)
        draws.append(dict(plan=key, position=draw["position"], cycle=draw["cycle"], slot=draw["slot"],
                          selectedFor=draw["station"], tasks=draw["plannedTasks"], counts=dict(counts),
                          fractions=parts, suiteSignals=signals[key]))
    groups = []
    for group in canonical["groups"]:
        tally = members[_key(group)]
        need(tally.keys() == group["assignments"].keys(), "Different member population")
        missing = dict(unreceived=sorted(k for k,c in tally.items() if not c["received"]),
                       unobserved=sorted(k for k,c in tally.items() if c["received"] and not c["observed"]),
                       unaccepted=sorted(k for k,c in tally.items() if c["observed"] and not c["accepted"]))
        groups.append(dict(group, missing=missing, members={k:dict(c) for k,c in tally.items()},
                           acceptedAtLeastOnce=sum(bool(c["accepted"]) for c in tally.values()),
                           acceptedEveryTime=sum(all(not c[s] for s in STATES if s != "accepted")
                                                 for c in tally.values()),
                           withFailure=sorted(k for k,c in tally.items() if c["failed"])))
    pairs = _pairs(part for _,part in received.values())
    base = canonical["summary"]
    pairs.update(expected=base["pcaPairs"], absent=base["pcaPairs"] - pairs["observations"])
    need(pairs["absent"] >= 0 and sum(states[k] for k in STATES) == base["tasks"], "Allocation mismatch")
    sources = Counter(s[1] for s,_ in received.values())
    attribution = dict(profileOnly=sources["profile"], lease=sources["lease"], unbound=sources["unbound"],
                       transferred=sum(bool(s[2] and s[2] != s[0]) for s,_ in received.values()),
                       capabilityProfiles=len({p.device for _,p in received.values() if p.device}))
    summary = dict(base, **states, receivedFractions=len(received), fractionBindings=attribution,
                   missingFractions=base["fractions"] - len(received),
                   infrastructureFailures=sum(p.broken for _,p in received.values()),
                   membersNotReceived=sum(len(g["missing"]["unreceived"]) for g in groups),
                   membersAcceptedAtLeastOnce=sum(g["acceptedAtLeastOnce"] for g in groups),
                   membersAcceptedEveryTime=sum(g["acceptedEveryTime"] for g in groups))
    warnings = {v for values in signals.values() for v in values.values()}
    if summary["infrastructureFailures"]:
        code = 1
    elif states["failed"] or states["inconclusive"] or pairs["statuses"].get("FAILED_NUMERICAL") or (
            pairs["statuses"].get("INCONCLUSIVE") or warnings & {"comparison-failed","comparison-source-failed"}):
        code = 2
    elif states["accepted"] != summary["tasks"] or pairs["statuses"].get("PASSED",0) != base["pcaPairs"] or (
            "comparison-pending" in warnings):
        code = 3
    else:
        code = 0
    summary["exitCode"] = code
    result = dict(schema="sherloq.allocation-comparison/1", allocation=canonical["sha256"],
                  origin=canonical["origin"], summary=summary, draws=draws, groups=groups, pcaPairs=pairs)
    if runner == "page":
        result["runner"] = runner
    return dict(result, sha256=sha(result))


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    sub = parser.add_subparsers(dest="command", required=True)
    p = sub.add_parser("plan", allow_abbrev=False)
    p.add_argument("profile")
    p.add_argument("--runner", choices=RUNNERS, default="bench")
    p.add_argument("--target", choices=TARGETS)
    p.add_argument("--station", action="append", default=[], metavar="HEX32")
    p.add_argument("--rounds", type=int, default=1)
    p.add_argument("--shards", type=int, default=1)
    p.add_argument("--sampling", choices=("sample", "full"))
    for name in ("seed", "cycle", "per-configuration"):
        p.add_argument("--" + name, type=int)
    p.add_argument("--take", action="append", metavar="FAMILY=N")
    p.add_argument("--pick", action="append", metavar="FAMILY=A,B")
    p.add_argument("--gradient")
    p.add_argument("--archive-mode", choices=("both", "grouped", "isolated", "combined"))
    old = sub.add_parser("from-diagnostic", allow_abbrev=False)
    old.add_argument("file", type=Path)
    expose = sub.add_parser("export", allow_abbrev=False)
    expose.add_argument("allocation", type=Path)
    expose.add_argument("--draw", type=int, required=True, help="One-based rank in draws")
    c = sub.add_parser("compare", allow_abbrev=False)
    c.add_argument("allocation", type=Path)
    c.add_argument("files", nargs="*", type=Path)
    for item in (p, old, expose, c):
        item.add_argument("--out", type=Path, required=True)
    args = parser.parse_args(argv)
    try:
        from bench import _write_new, read_profile
        need(not args.out.exists(), "Use a new output")
        if args.command == "plan":
            raw = experiments.options(read_profile(args.profile), sampling=args.sampling, seed=args.seed,
                                      cycle=args.cycle, per_configuration=args.per_configuration,
                                      picks=args.pick, take=args.take, gradient=args.gradient,
                                      archive_mode=args.archive_mode)
            result = plan(normalize(raw, args.target), stations=args.station, rounds=args.rounds,
                          shards=args.shards, runner=args.runner)
        elif args.command == "export":
            allocation = load(args.allocation)
            profile = export_profile(allocation, args.draw)
            draw = allocation["draws"][args.draw-1]
            _write_new(args.out, profile)
            print(encode(dict(runner=allocation.get("runner","bench"), draw=args.draw, plan=draw["plan"],
                              position=draw["position"], shards=allocation["shards"], tasks=draw["plannedTasks"],
                              productOperationsExecuted=0)).decode())
            return 0
        elif args.command == "from-diagnostic":
            result = from_diagnostic(load(args.file))
        else:
            result = compare(load(args.allocation), (load(path) for path in args.files))
        _write_new(args.out, result)
    except (OSError, ValueError, TypeError, KeyError, AttributeError, IndexError, ArithmeticError, RecursionError):
        print("Cannot verify assignment, fractions or diagnostics, or create a new output", file=sys.stderr)
        return 1
    print(encode(result["summary"]).decode())
    return result["summary"].get("exitCode", 0)


if __name__ == "__main__":
    raise SystemExit(main())
