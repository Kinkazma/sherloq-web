"""Rapprocher hors ligne les observations de clones sur les mires synthétiques."""
from __future__ import annotations

import argparse
from collections import Counter, defaultdict
from pathlib import Path
import sys

from lab.codec import Invalid, encode, json_equal, load, need, sha
from lab.comparison import first_in_session, temperature
from lab.evidence import PASS, is_hash
from lab.plan import TARGETS
from plans import catalog
from .experiments import _reports, _station
from .sources import _Fragment, _parts

# The population and its comparison edges are fixed before opening any output.
# No image, retained array, private input, model, UI or browser is opened here.
CONFIGS = ("clone-0", "clone-4", "clone-5", "clone-6", "clone-14", "clone-19")
CHARTS = ("shift", "mirror-x", "rotate-90", "scale-125")
EDGES = (("clone-5", "clone-14", "zernike"), ("clone-6", "clone-14", "sift"),
         ("clone-14", "clone-19", "zernike"), ("clone-14", "clone-19", "sift"))
COUNTS = ("groups", "groupedPairs", "entries", "entryPairs")
SUPPORT = ("pixels", "hullSha256")
COPY = ("linked", "source", "target", "outside", "best")
BEST = ("sourceIntersection", "targetIntersection", "sourceHull", "targetHull", "balance",
        "maxTranslationErrorPx", "maxTransformErrorPx", "direction")
PASS_FIELDS = ("id", "branch", "stage", "targetPatch", "reusedField", "reportedGpu",
               *COUNTS, "linked", "detailGroups", "turns")
REASONS = {"no-linked-entry", "entries-without-vote", "cache-observed", "no-observable-comparisons",
           "json-admission-limit", "geometry-work-limit"}
LABEL = {"default":"translation", "repeated":"periodic", **{v:v for v in CHARTS}}


def _domain(q):
    """Only these public synthetic cases can enter. Never echo the original request."""
    variant, config = q.get("variant"), q.get("config")
    allowed = ("default", *CHARTS) if config == "clone-19" else ("default", "repeated")
    if (config not in CONFIGS or variant not in allowed or q.get("sizeMP") != 1
            or q.get("fixtureSource") != "synthetic" or q.get("sample") or q.get("series")
            or q.get("inputHashes") or q.get("paired")
            or q.get("seed", 112) != 112 or q.get("kind") != "analysis"
            or q.get("fixture") != ("repeated-pattern" if variant == "repeated" else "copy-move")
            or q.get("case") != f"{config}-{variant}-1mp"):
        return None
    return LABEL[variant]


def _pick(data, names):
    return {k:data[k] for k in names if k in data}


def _support(data, names):
    item = _pick(data, names)
    if "best" in names and "best" in data:
        item["best"] = _pick(data["best"], BEST) if data["best"] else None
    return item


def _snapshot(data, label, config):
    """Allowlist measured quantities only. A replay has no verifiable field list."""
    contact = label != "periodic" and data.get("contact") != "work-limit"
    meta = _pick(data, ("entries", "peakMethodVotes", "positive"))
    if contact:
        meta["linkedEntries"] = data["linkedEntries"]
    if label == "periodic":
        meta["alertWithoutPaste"] = data["alertWithoutPaste"]
    if data.get("summaryOnly"):
        keys = ("entries", "entryPairs", "linked") if contact else ("entries", "entryPairs")
        meta["branches"] = {k:_pick(v, keys)
                            for k, v in data["branches"].items()}
        return meta
    need(data.get("contact") is None, "A complete geometry cannot report partial contact")
    meta.update(_pick(data, ("points", "pairs", "groups", "candidateComparisons")))
    keys = COUNTS + SUPPORT + (() if label == "periodic" else COPY)
    meta["branches"] = {}
    for key, branch in data["branches"].items():
        item = _support(branch, keys)
        if config == "clone-19" and item.get("best") and "passId" in branch["best"]:
            item["best"]["passId"] = branch["best"]["passId"]
        meta["branches"][key] = item
    if config in ("clone-5", "clone-6", "clone-14", "clone-19"):
        d = data["dense"]
        meta.update(_pick(d, ("fields", "reusedFields", "reusedResult")))
        if type(d.get("reportedGpuJobs")) is int and 0 <= d["reportedGpuJobs"] <= d["fields"]:
            meta["reportedGpuJobs"] = d["reportedGpuJobs"]
        if config == "clone-19":
            meta["basePairs"] = d["basePairs"]
            meta["passes"] = [_support(p, (*PASS_FIELDS, *SUPPORT, *COPY)) for p in d["passes"]]
    return meta


def _measure(row, mode, verdict, label, reference, context, first):
    q = row["request"]
    requested = mode["requested"]
    item = dict(config=q["config"], fixture=label, repetition=q["repetition"], requested=requested,
                status="not-run", attempts=len(row["attempts"]))
    obs = (row["result"] or {}).get("observation", {})
    if mode.get("functional") != "passed" or len(mode.get("outputs", [])) != 1:
        if mode.get("functional") == "failed" or (row["attempts"] and not mode.get("functional")):
            item["status"] = "technical-failure" if row["result"] else "pending"
        return item, {}, ["unavailable-execution"]
    out, = mode["outputs"]
    d = out.get("clones", {})
    status, reason = d.get("status"), d.get("reason")
    item["status"] = "limited" if d.get("summaryOnly") else status or "missing"
    if reason:
        item["reason"] = reason if reason in REASONS else "other"
    actual = mode.get("actual")
    item["observed"] = actual if actual in ("cpu", "mixed", "webgpu") else "unknown"
    fingerprints = [out.get(k) for k in ("inputSha256", "pixelSha256", "domainSha256")]
    if is_hash(fingerprints[0]):
        item["source"] = fingerprints[0]
    complete = status == "measured" or (q["config"] == "clone-19" and status == "inconclusive"
                                        and reason == "no-linked-entry"
                                        and bool(d.get("dense", {}).get("passes")))
    if complete or d.get("summaryOnly"):
        item.update(_snapshot(d, label, q["config"]))
    elif q["config"] == "clone-19" and d.get("dense", {}).get("passes") and status == "inconclusive":
        # In particular, keep the declared reuse visible without crediting fresh work.
        item.update(_pick(d["dense"], ("fields", "reusedFields", "reusedResult")))
    if not complete:
        return item, {}, ["observation-"+item["status"]]
    issues = []
    if not all(map(is_hash, fingerprints)):
        issues.append("missing-identity")
    if d.get("fixture") != label or not reference:
        issues.append("unknown-domain")
    if reference and (not json_equal(out["params"], reference["params"]) or
                      q["operation"] != reference["operation"] or
                      q["catalogOperation"] != reference["catalogOperation"]):
        issues.append("nonstandard-recipe")
    if len(row["attempts"]) != 1 or obs.get("restoredModes"):
        issues.append("restarted")
    axes = verdict.get("axes", {})
    if axes.get("cleanup") != PASS or row["result"].get("browserEvents"):
        issues.append("unclean-execution")
    if axes.get("acceleration") != PASS or actual not in ("cpu", "mixed", "webgpu"):
        issues.append("unverified-route")
    if out.get("modelRequired") is not False or out.get("modelSha256"):
        issues.append("unexpected-model")
    params = {k:v for k,v in out["params"].items() if k not in ("profile", "flip")}
    timing = temperature(row, mode, first)
    item["position"] = timing
    conditions = dict(context, input=fingerprints[0], pixels=fingerprints[1], domain=fingerprints[2],
                      view=sha(out.get("effectiveView")), settings=sha(params), position=timing,
                      observed=item["observed"], backend=mode.get("backend"), order=q["modes"])
    item["conditions"] = sha(conditions)
    return item, conditions, issues


def _records(row, context, first, templates):
    q = row["request"]
    label = _domain(q)
    if not label:
        return None
    result = row["result"] or {}
    modes = {m["requested"]:m for m in result.get("observation", {}).get("results", [])}
    verdicts = {m["requested"]:m for m in result.get("modes", [])}
    variant = "repeated" if label == "periodic" else "default"
    reference = templates.get((q["config"], variant))
    return [_measure(row, modes.get(name, dict(requested=name)), verdicts.get(name, {}),
                     label, reference, context, first) for name in q["modes"]]


def _diagnostics(docs):
    """Keep proven supersets of earlier receipts from the same execution."""
    inventory = catalog.inventory()
    templates = {(r["config"], r["variant"]):r for r in catalog.cases()
                 if r["config"] in CONFIGS and r["sizeMP"] == 1 and r["variant"] in ("default", "repeated")}
    harness, seen, known = None, set(), {}
    for doc in _reports(docs):
        header = doc["plan"]
        profile, target = header["profile"], header["profile"]["target"]
        harness = harness or header["harness"]
        need(is_hash(harness) and harness == header["harness"] and target in TARGETS and
             json_equal(header["build"], inventory["identity"]) and
             json_equal(header["inventory"], inventory["counts"]), "Different product, catalogue or bench")
        first = first_in_session(doc)
        for meta, scope, rows in _parts(doc):
            digest = meta["sha256"]
            if digest in seen:
                continue
            seen.add(digest)
            device = meta.get("device")
            if device:
                need(all(inventory["sources"][name]["sha256"] == value
                         for name, value in device["assets"].items()), "Product assets changed")
            station, origin, planned = _station(profile, meta["sessions"])
            sessions = tuple(s["session"] for s in meta["sessions"])
            summary, i = meta["summary"], scope["index"]
            context = dict(target=target, capability=device and device["id"], station=station, binding=origin)
            identity = (header["id"], i, sessions[0] if sessions else digest)
            selection = sha([scope["requests"][i-1], scope.get("parent"), station, origin, planned])
            records, attempts = {}, {}
            for row in rows:
                key = row["request"]["id"]
                records[key] = _records(row, context, first, templates)
                history = tuple((a["attempt"],sha(a)) for a in row["attempts"])
                attempts[key] = (history, sha(row) if row["result"] else None)
            part = _Fragment(digest, target, context["capability"], selection, summary["events"],
                             sessions, records, attempts, [], summary["exitCode"] == 1)
            if identity in known:
                prior = known[identity][0]
                if prior.events > part.events:
                    prior.extends(part)
                    continue
                part.extends(prior)
            known[identity] = part, summary["exitCode"]
    need(known, "Missing diagnostics")
    tokens = set()
    for part, _ in known.values():
        for history, _ in part.attempts.values():
            for attempt, _ in history:
                need(attempt not in tokens, "Cross-fragment attempt reuse")
                tokens.add(attempt)
    return harness, sorted(known.values(), key=lambda p:p[0].digest)

def _base(item, family):
    """Extract one search only. Never assign a mixed family union to a pass."""
    if "branches" not in item or "fields" not in item:
        return {}, None, "absent"
    keys = COUNTS + SUPPORT + (() if item["fixture"] == "periodic" else COPY)
    branch = item["branches"][family]
    gpu = item.get("reportedGpuJobs")
    route = None
    if type(gpu) is int and gpu in (0, item["fields"]):
        route = bool(gpu)
    if item["config"] != "clone-19":
        return _support(branch, keys), route, "single-family-pass"
    index = 0 if family == "zernike" else 1
    p = item["passes"][index]
    route = p["reportedGpu"]
    if "hullSha256" in p:
        return _support(p, keys), route, "direct"
    # Historical 19 receipts measured hulls per family, never per pass.
    # An exclusively contributing base pass permits deduction of its union.
    if p["entries"] and p["entries"] == branch["entries"]:
        need(not branch.get("best") or branch["best"]["passId"] == index, "Wrong exclusive owner")
        b = _support(branch, keys)
        b.update(_pick(p, COUNTS+("linked",)))
        return b, route, "exclusive-family"
    return _pick(p, COUNTS+("linked",)), route, "counts-only"


def _comparison(spec, left, right, reasons=()):
    result = dict(spec, status="INCONCLUSIVE",
                  leftIds=sorted(item[0]["id"] for item in left),
                  rightIds=sorted(item[0]["id"] for item in right))
    issues = set(reasons)
    issues.update(k for _, _, flags in (*left, *right) for k in flags)
    if not left or not right:
        issues.add("missing-comparator")
    elif len(left) != 1 or len(right) != 1:
        issues.add("ambiguous-repetitions")
    if issues:
        return dict(result, reasons=sorted(issues))
    (a, context, _), (b, _, _) = left[0], right[0]
    x, gpu_x, ox = _base(a, spec["branch"])
    y, gpu_y, oy = _base(b, spec["branch"])
    result.update(leftBasis=ox, rightBasis=oy, conditions=a["conditions"])
    if gpu_x is None or gpu_y is None:
        issues.add("unknown-pass-route")
    elif gpu_x != gpu_y or (a["observed"] == "cpu" and gpu_x) or (a["observed"] == "webgpu" and not gpu_x):
        issues.add("incompatible-pass-route")
    if a["fragment"] == b["fragment"]:
        result["stationEvidence"] = "within-fragment"
    elif context["station"] and context["binding"] == "lease":
        result["stationEvidence"] = "same-lease-station"
    else:
        result["stationEvidence"] = "capability-only"
        issues.add("station-unverified")
    names = COUNTS + SUPPORT + (() if spec["fixture"] == "periodic" else COPY)
    result["unavailable"] = [k for k in names if k not in x or k not in y]
    result["changed"] = [k for k in names if k in x and k in y and not json_equal(x[k], y[k])]
    if not result["changed"]:
        if result["unavailable"]:
            issues.add("partial-summaries")
        if not x.get("entries") and not y.get("entries"):
            issues.add("empty-support")
        if spec["fixture"] != "periodic" and not x.get("linked") and not y.get("linked"):
            issues.add("no-linked-entry")
    if issues:
        result["reasons"] = sorted(issues)
    else:
        result["status"] = "DIFFER" if result["changed"] else "AGREE"
    return result


def _comparisons(items):
    groups = defaultdict(lambda:defaultdict(list))
    for event in items:
        item, _, _ = event
        if item["fixture"] in ("translation", "periodic"):
            groups[item["fixture"], item["requested"], item["repetition"]][item["config"]].append(event)
    for (fixture, requested, repetition), endpoints in sorted(groups.items()):
        for left, right, branch in EDGES:
            if (fixture == "periodic" and right == "clone-19") or not ({left,right} & endpoints.keys()):
                continue
            spec = dict(fixture=fixture, requested=requested, repetition=repetition,
                        left=left, right=right, branch=branch)
            def index(which):
                indexed = defaultdict(list)
                for event in endpoints.get(which, []):
                    indexed[event[0].get("conditions")].append(event)
                return indexed
            a, b = index(left), index(right)
            for identity in sorted(set(a).intersection(b) - {None}):
                # Prefer the two observations within their original fragment.
                # Two independent complete runs provide two pairs, never four.
                def by_fragment(events):
                    result = defaultdict(list)
                    for event in events:
                        result[event[0]["fragment"]].append(event)
                    return result
                x, y = by_fragment(a.pop(identity)), by_fragment(b.pop(identity))
                for fragment in sorted(set(x).intersection(y)):
                    yield _comparison(spec, x.pop(fragment), y.pop(fragment))
                if x or y:
                    yield _comparison(spec, [v for rows in x.values() for v in rows],
                                      [v for rows in y.values() for v in rows])
            if a or b:
                one = [v for rows in a.values() for v in rows]
                two = [v for rows in b.values() for v in rows]
                reasons = []
                if one and two:
                    keys = {k for _, ctx, _ in one + two for k in ctx}
                    for key in sorted(keys):
                        lhs = {sha(ctx.get(key)) for _, ctx, _ in one}
                        rhs = {sha(ctx.get(key)) for _, ctx, _ in two}
                        if lhs != rhs:
                            reasons.append("different-"+key)
                    if not reasons:
                        reasons.append("unaligned-observations")
                yield _comparison(spec, one, two, reasons)


def build(docs):
    """Read verified reports, collections or suites. No raw image or execution."""
    try:
        harness, parts = _diagnostics([docs] if isinstance(docs, dict) else docs)
        events, requested, excluded = [], 0, 0
        for part, _ in parts:
            for task, records in part.records.items():
                if records is None:
                    excluded += 1
                    continue
                requested += 1
                for item, conditions, issues in records:
                    item.update(id=sha([part.digest, task, item["requested"]]),
                                fragment=part.digest, target=part.target)
                    if issues:
                        item["limits"] = issues
                    events.append((item, conditions, issues))
        observations = [item for item, _, _ in events]
        # A matched region is not a new source. Conversely, two distinct
        # charts must not accidentally pass off the same encoded input.
        by_source = defaultdict(set)
        for item in observations:
            if "source" in item:
                by_source[item["source"]].add(item["fixture"])
        conflicts = {k for k,v in by_source.items() if len(v)>1}
        for item, _, issues in events:
            if item.get("source") in conflicts:
                issues.append("duplicate-input-across-fixtures")
                item["limits"] = issues
        controls = [o for o in observations if o["fixture"] == "periodic"]
        evidence = {}
        for state in ("measured", "limited"):
            signals = [v["alertWithoutPaste"] for v in controls
                       if v["status"] == state and "alertWithoutPaste" in v and v.get("source") not in conflicts]
            evidence[state] = dict(observations=len(signals), alerts=sum(signals))
        evidence["unknown"] = len(controls) - sum(v["observations"] for v in evidence.values())
        comparisons = list(_comparisons(events))
        decisions = defaultdict(set)
        for pair in comparisons:
            if pair["status"] in ("DIFFER", "AGREE"):
                identity = tuple(pair[k] for k in ("left","right","branch","fixture","requested","conditions"))
                decisions[identity].add(pair["status"])
        summary = dict(requests=requested, excludedRequests=excluded, observations=len(events),
                       independentPhotographs=0, uniqueEncodedInputs=len(by_source),
                       crossFixtureConflicts=len(conflicts),
                       sourceDesigns=sorted({"periodic" if i["fixture"]=="periodic" else "copy-move"
                                             for i in observations if "source" in i}),
                       fixtures=dict(Counter(i["fixture"] for i in observations)),
                       observationsByStatus=dict(Counter(i["status"] for i in observations)),
                       controls=evidence, comparisons=dict(Counter(c["status"] for c in comparisons)),
                       conflictingComparisons=sum(len(states)>1 for states in decisions.values()),
                       sourceExitCodes=dict(Counter(str(status) for _, status in parts)))
        result = dict(schema="sherloq.clone-ledger/1", harness=harness, summary=summary,
                      fragments=[part.digest for part,_ in parts], observations=observations,
                      comparisons=comparisons, scope="synthetic-summary-comparison-only")
        return dict(result, sha256=sha(result))
    except (OSError, ValueError, TypeError, KeyError, AttributeError, IndexError, ArithmeticError, RecursionError):
        raise Invalid("Cannot verify or reconcile these clone diagnostics") from None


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
        print("Cannot verify clone observations or create a new ledger", file=sys.stderr)
        return 2
    print(encode(report["summary"]).decode())
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
