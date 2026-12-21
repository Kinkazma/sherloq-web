"""Observed coverage of the Web catalogue. No execution or global verdict."""
from __future__ import annotations

from collections import Counter, defaultdict
from dataclasses import dataclass, field

from lab.codec import Invalid, ROOT, load, need, sha
from lab.evidence import SUCCESSES
from lab.plan import MODES, select_rows, source_signature
from plans import catalog, coverage
from .sources import fragments


def _failure(status):
    return status.startswith("FAILED_") or status in ("CRASHED","TIMEOUT","HARNESS_ERROR")


def _facts(row):
    """Keep only closed vocabularies and numbers from observations."""
    request, result = row["request"], row["result"] or {}
    status = result.get("status","PENDING")
    prior = [a["status"] for a in row["attempts"]]
    errors = {s for s in prior+[status] if _failure(s)}
    modes = {v["requested"]:v for v in result.get("modes",[]) if "observation" in result}
    observed = {v["requested"]:v for v in result.get("observation",{}).get("results",[])}
    counts = Counter(requests=1, attempts=len(prior), acceptedRequests=int(status in SUCCESSES),
                     recoveredRequests=int(status=="PASSED_WITH_RECOVERY"),
                     fallbackRequests=int(status=="PASSED_WITH_FALLBACK"))
    calls = {}
    for name in request["modes"]:
        need(name in MODES, "Unexpected requested route")
        proof, report = modes.get(name,{}), observed.get(name,{})
        returned = report.get("functional") in ("passed","failed")
        if _failure(proof.get("status","")):
            errors.add(proof["status"])
        axes = proof.get("axes",{})
        reference = bool(request.get("expectedReferences") or request.get("missingReferences"))
        actual = report.get("actual")
        if actual not in ("cpu","webgpu","mixed"):
            actual = "unknown"
        counter = Counter(modeCalls=1, observedCalls=int(returned),
                          acceptedCalls=int(returned and proof.get("status") in SUCCESSES),
                          scientificCalls=int(returned and axes.get("scientific")=="PASSED"),
                          scientificFailures=int(axes.get("scientific")=="FAILED_NUMERICAL"),
                          referenceCalls=int(reference),
                          referencedCalls=int(reference and returned and axes.get("reference")=="PASSED"),
                          referenceFailures=int(reference and axes.get("reference")=="FAILED_NUMERICAL"))
        counts.update(counter)
        calls[name] = (counter, actual if returned else None)
    counts["setbackRequests"] = int(bool(errors))
    return request["case"], counts, status, errors, calls


def _state(c):
    if not c["requests"]:
        return "unrequested"
    if c["setbackRequests"]:
        return "conflicting" if c["acceptedRequests"] else "setback"
    if c["acceptedRequests"]:
        return "accepted" if c["acceptedRequests"] == c["requests"] else "partial"
    return "executed" if c["observedCalls"] else "unexecuted"


@dataclass
class _Counts:
    counts: Counter = field(default_factory=Counter)
    errors: Counter = field(default_factory=Counter)
    statuses: Counter = field(default_factory=Counter)

    def add(self, fact):
        _, counts, status, errors, _ = fact
        self.counts.update(counts)
        self.errors.update(errors)
        self.statuses[status] += 1

    def detail(self):
        return dict(self.counts, state=_state(self.counts),
                    errors=dict(self.errors),statuses=dict(self.statuses))


def _summary(items):
    """One vote per catalogue ID, with deliberately intersecting evidence sets."""
    entries = [item.counts for item in items]
    n = len(entries)
    def count(k):
        return sum(c[k]>0 for c in entries)
    requested, executed = count("requests"), count("observedCalls")
    volumes = ("requests","attempts","modeCalls","observedCalls","acceptedRequests","setbackRequests",
               "recoveredRequests","fallbackRequests","scientificCalls","scientificFailures",
               "referenceCalls","referencedCalls","referenceFailures")
    return dict(total=n, requested=requested, unrequested=n-requested, attempted=count("attempts"),
                unexecuted=requested-executed, executed=executed, accepted=count("acceptedRequests"),
                setbacks=count("setbackRequests"), conflicting=sum(_state(c)=="conflicting" for c in entries),
                partial=sum(_state(c)=="partial" for c in entries),
                scientific=count("scientificCalls"), referenced=count("referencedCalls"),
                **{k:sum(c[k] for c in entries) for k in volumes})


def _section(items, parts):
    """An observed mode is a reported outcome, never an inferred number of GPU kernels."""
    totals = {item["id"]:_Counts() for item in items}
    targets = defaultdict(dict)
    devices = defaultdict(_Counts)
    modes = defaultdict(lambda:defaultdict(Counter))
    routes = defaultdict(lambda:defaultdict(Counter))
    for part in parts:
        target = part.target
        per_target = targets[target]
        for fact in part.records.values():
            case = fact[0]
            if case not in totals:
                continue
            totals[case].add(fact)
            per_target.setdefault(case,_Counts()).add(fact)
            key = target,part.device
            devices[key].add(fact)
            for name,(cost,actual) in fact[-1].items():
                modes[key][name].update(cost)
                if actual:
                    routes[key][name][actual] += 1
    by_device = []
    for key in sorted(devices,key=lambda k:(k[0], k[1] or "")):
        breakdown = {name:dict(values,observedRoutes=dict(routes[key][name]))
                     for name,values in modes[key].items()}
        by_device.append(dict(target=key[0],device=key[1],**devices[key].counts,modes=breakdown))
    rows = []
    families = defaultdict(list)
    for item in items:
        key = item["id"]
        c = totals[key]
        families[item["family"]].append(c)
        detail = {name:data[key].detail() for name,data in targets.items() if key in data}
        rows.append(dict(item,state=_state(c.counts),errors=dict(c.errors),targets=detail))
    return dict(cases=rows,summary=_summary(totals.values()),devices=by_device,
                families={name:_summary(group) for name,group in families.items()},
                targets={name:_summary(entries.get(k,_Counts()) for k in totals)
                         for name,entries in targets.items()})


def _relations(parts):
    codes = {"PASSED":"passed","FAILED_NUMERICAL":"failed","INCONCLUSIVE":"inconclusive","PENDING":"pending"}
    counts = Counter(dict.fromkeys(codes.values(),0))
    groups = defaultdict(Counter)
    identities = defaultdict(set)
    for part in parts:
        for p in part.pairs:
            # Never pair two observations from different documents ourselves.
            # These relations were replayed during source verification.
            a, b = (part.records[p[k]][0] for k in ("base","equalized"))
            key = (a,b,part.target,part.device,p["requested"])
            status = codes[p["status"]]
            counts[status] += 1
            groups[key][status] += 1
            identities[a,b].add(status)
    details = []
    for (a,b,target,device,mode),c in sorted(groups.items(),key=lambda entry:str(entry[0])):
        details.append(dict(base=a,equalized=b,target=target,device=device,mode=mode,
                            **{k:c[k] for k in codes.values()}))
    return dict(counts,selected=sum(counts.values()),distinct=len(identities),
                conflicting=sum({"passed","failed"} <= seen for seen in identities.values()),
                groups=details)


def build(paths):
    """Read verified diagnostics, merged collections and suites from local paths."""
    static = coverage.build()
    inv = catalog.inventory()
    recipes = {r["id"]:r for r in catalog.cases()}
    batch = select_rows(load(ROOT/"profiles/batch.json"), [], {})
    recipes.update({r["id"]:r for r in batch})
    families = {c["id"]:f["family"] for f in static["families"]
                for op in f["operations"] for c in op["configurations"]}
    fields = ("id","config","operation","sizeMP","variant","tier","scope","route")
    items = [dict({k:r[k] for k in fields},family=families[r["config"]]) for r in static["cases"]]
    special = [dict(id=r["id"],config=r["config"],operation=r["operation"],sizeMP=r["sizeMP"],
                    variant=r["params"]["scenario"],tier=r["tier"],scope="batch",route="scenario",
                    family="batch") for r in batch]
    need(len(recipes)==len(items)+len(special), "Incomplete catalogue mapping")
    try:
        harness, parts = fragments(paths,static,recipes,inv["sources"],_facts)
        main = _section(items,parts)
        summary = main["summary"]
        refs = dict(requested=summary["referenceCalls"],passed=summary["referencedCalls"],
                    failed=summary["referenceFailures"])
        refs["inconclusive"] = refs["requested"]-refs["passed"]-refs["failed"]
        doc = dict(schema="sherloq.ledger/1",harness=harness,currentHarness=harness==source_signature(),
                   productSha256=sha(static["identity"]),catalogueSha256=sha(static["cases"]),
                   selectorsReviewed=static["selectorsReviewed"],fragments=[p.digest for p in parts],
                   infrastructureFailures=sum(p.broken for p in parts),**main,
                   references=refs,elaPairs=_relations(parts),batch=_section(special,parts))
    except Invalid:
        raise
    except (ValueError,TypeError,KeyError,AttributeError,IndexError,ArithmeticError,RecursionError):
        raise Invalid("Invalid coverage evidence") from None
    return dict(doc,sha256=sha(doc))
