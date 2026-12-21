"""Plan complementary family tests across unequal, time-limited local runners. Never contacts a runner."""
from __future__ import annotations

import argparse
from collections import Counter, defaultdict
from copy import deepcopy
from math import ceil, floor
from pathlib import Path
import re
import sys

from bench import read_profile
from lab import experiments
from lab.calendar import Calendar, instant
from lab.codec import Invalid, encode, fields, iso, json_equal, load, names, need, number, save, sha
from lab.evidence import gpu_capable, is_hash
from lab.plan import CAPABILITIES, TARGETS, normalize, source_signature
from lab.report import verify
from lab.suite import prepare
from . import sweep


def forecast(report):
    """Copy only measured capability predicates from a verified single-station diagnostic."""
    verify(report)
    d = report.get("device")
    need(d and report["sessions"], "A single, measured browser profile is required")
    h = d["hardware"]
    features = [c for c in CAPABILITIES if (gpu_capable(h) if c=="hardwareWebGPU" else h.get(c) is True)]
    return dict(target=d["target"], gpuLaunch=h.get("gpuLaunch","default"), device=d["id"],
                source=report["sha256"], capabilities=features, threads=h.get("threads") or 0,
                bufferMiB=int(((h.get("limits") or {}).get("maxBufferSize") or 0)//2**20))


def _stations(rules):
    fields(rules, ("schema","at","seconds","stations","imperatives","caseSeconds","paddingSeconds"), "fleet")
    need(rules["schema"]=="sherloq.destinations/1", "Unknown fleet schema")
    start = instant(rules["at"])
    need(start.is_integer(), "Use a whole second for the forecast origin")
    end = start + number(rules["seconds"],"horizon",1,14*86400,integer=True)
    number(rules.get("paddingSeconds",0),"station margin",0,14*86400,integer=True)
    stations = rules["stations"]
    need(isinstance(stations,list) and 1<=len(stations)<=64, "Use 1 to 64 stations")
    aliases = set()
    for s in stations:
        fields(s, ("id","survey","schedule","maxMP","freeMiB","available"), "station")
        need(isinstance(s["id"],str) and re.fullmatch("[a-f0-9]{32}",s["id"]) and s["id"] not in aliases,
             "Use unique opaque station identifiers")
        aliases.add(s["id"])
        number(s["maxMP"],"admitted size",0,100000)
        number(s["freeMiB"],"free disk",0,10**9,integer=True)
        a = s["available"]
        need(isinstance(a,list), "Declare available family resources, even when empty")
        if a:
            names(a,"declared family resources",experiments.DEFAULT)
        Calendar(s.get("schedule",{}))
        d = s["survey"]
        fields(d, ("target","gpuLaunch","capabilities","threads","bufferMiB","device","source"), "survey")
        need(d["target"] in TARGETS and (d.get("gpuLaunch","default")=="default"
             or d["target"]=="chromium" and d["gpuLaunch"]=="enabled"), "Invalid browser launch")
        if "source" in d or "device" in d:
            need(is_hash(d.get("source")) and is_hash(d.get("device")), "Incomplete survey binding")
        need(isinstance(d["capabilities"],list), "Explicit capabilities required")
        if d["capabilities"]:
            names(d["capabilities"],"station capabilities",CAPABILITIES)
        for key in ("threads","bufferMiB"):
            number(d.get(key,0),key,0,10**10,integer=True)
    return start, end, stations


def _intersections(a,b,start,end,margin):
    # Calendar merges adjacent windows and resolves ambiguous local boundaries
    # before the intersection. Round inward to avoid loosening a deadline.
    slots = []
    left, right = Calendar(a).slots(start), Calendar(b).slots(start)
    i = j = 0
    while i<len(left) and j<len(right):
        x,y = left[i],right[j]
        lo,hi = ceil(max(start,x.start,y.start)),floor(min(end,x.end,y.end))
        if hi>lo:
            slots.append(dict(start=lo,end=hi,remaining=max(0,hi-lo-margin),items=[]))
        if x.end<=y.end:
            i += 1
        if y.end<=x.end:
            j += 1
    return slots


def _admission(s,u,spec):
    d,r = s["survey"],spec["requirements"]
    missing = []
    if u["family"] not in s["available"]:
        missing.append("resources")
    if s["maxMP"]<u["maxMP"]:
        missing.append("dimensions")
    if s["freeMiB"]<spec["limits"]["minFreeMiB"]:
        missing.append("disk")
    if spec.get("gpuLaunch") and d.get("gpuLaunch")!=spec["gpuLaunch"]:
        missing.append("launch")
    needed = set(r.get("capabilities",()))
    if u["gpu"]:
        needed.add("hardwareWebGPU")
    missing.extend(sorted(needed-set(d["capabilities"])))
    if d.get("threads",0)<r.get("minThreads",0):
        missing.append("threads")
    if d.get("bufferMiB",0)<r.get("minBufferMiB",0):
        missing.append("buffer")
    if u["blocked"]:
        missing.append("input")
    if u["unsupportedMode"]:
        missing.append("mode")
    limits=spec["limits"]
    if limits["sessionSeconds"] and limits["sessionSeconds"]<=u["seconds"]+limits["startupSeconds"]+limits["reserveSeconds"]:
        missing.append("session")
    return missing


def _units(base,rules,historic=False):
    spec = base["profile"]
    limits = spec["limits"]
    prices = rules.get("caseSeconds",{})
    fields(prices,spec["select"]["families"],"caseSeconds")
    for value in prices.values():
        number(value,"caseSeconds",1,2147483,integer=True)
    # Match the one-job matrix. A successful launch restores the startup
    # allowance before the next retry. The case budget itself stays cumulative.
    # Charge the final reserve per job because this dispatcher may split steps.
    overhead = limits["reserveSeconds"]+limits["attempts"]**2 * (limits["startupSeconds"]+6)
    if historic:
        overhead = (limits["startupSeconds"]+limits["reserveSeconds"])*limits["attempts"]
    groups = defaultdict(list)
    for lane in base["lanes"]:
        if not lane["suite"]:
            continue
        _,plans = prepare(lane["suite"])
        for plan in plans.values():
            for j in plan.jobs:
                row = j.row["experiment"]
                groups[(row["family"],row["requestedMP"],j.affinity())].append(j)
    units = []
    for (family,size,_),jobs in groups.items():
        labels = [v for j in jobs for v in j.row["experiment"]["members"]]
        gpu = any(j.row.get("gpuOnly") or bool(set(j.modes)&{"webgpu","accelerated","mixed"}) for j in jobs)
        unsupported = any((j.row.get("gpuOnly") and "cpu" in j.modes) or
              (not j.row.get("gpu") and set(j.modes)&{"webgpu","accelerated","mixed"})
              for j in jobs)
        width = prices.get(family,limits["caseSeconds"])
        units.append(dict(family=family,size=size,members=labels,tasks=len(jobs),gpu=gpu,
                          maxMP=max(j.row["sizeMP"] for j in jobs),blocked=any(j.blocked() for j in jobs),
                          unsupportedMode=unsupported,seconds=width,charge=(width+overhead)*len(jobs)))
    need(sum(u["tasks"] for u in units)==base["summary"]["tasks"],"Lost tasks during grouping")
    return units


def _key(u):
    return u["family"],u["size"]


def _protected(ranks,usable,units,slots,stations,limit):
    """Reserve compatible windows for mandatory units before placing optional work.

    Try the whole set, moving flexible assignments when a bottleneck appears.
    If necessary, preserve the declared order. Bounded search never proves
    impossibility when stopped and its truncation is disclosed in the manifest.
    """
    available=[[t["remaining"] for t in group] for group in slots]
    capacities=[sum(group) for group in available]
    spent,counts=Counter(),Counter()
    locations={i:[(n,j) for n in usable[i] for j,t in enumerate(slots[n])
                  if t["remaining"]>=units[i]["charge"] and (not limit or units[i]["tasks"]<=limit)]
               for i in ranks}
    chosen={}
    remaining=32768

    def search(order,pos):
        nonlocal remaining
        if pos==len(order):
            return True
        if not remaining:
            return False
        i=order[pos]
        item=units[i]
        def score(k):
            n,j=k
            gpu=not item["gpu"] and "hardwareWebGPU" in stations[n]["survey"]["capabilities"]
            return gpu,(spent[n]+item["charge"])/capacities[n],j,n
        for n,j in sorted(locations[i],key=score):
            if not remaining:
                break
            if available[n][j]<item["charge"] or limit and counts[n]+item["tasks"]>limit:
                continue
            remaining-=1
            chosen[i]=(n,slots[n][j])
            available[n][j]-=item["charge"]
            counts[n]+=item["tasks"]
            spent[n]+=item["charge"]
            if search(order,pos+1):
                return True
            del chosen[i]
            spent[n]-=item["charge"]
            counts[n]-=item["tasks"]
            available[n][j]+=item["charge"]
        return False

    feasible=[i for i in ranks if locations[i]]
    ordered=sorted(feasible,key=lambda i:(len(locations[i]),-units[i]["charge"],ranks[i]))
    if sum(units[i]["charge"] for i in feasible)<=sum(capacities) and search(ordered,0):
        return chosen,False
    # Keep the best priorities if all requests compete for the same window.
    # All temporary reservations have been undone before this fallback.
    return {},not remaining


def _assign(units,stations,slots,rules,spec):
    priorities = rules.get("imperatives",[])
    need(isinstance(priorities,list),"List the required members")
    index = {(_key(u),label):i for i,u in enumerate(units) for label in u["members"]}
    ranks, mandatory = {},set()
    for rank,p in enumerate(priorities):
        fields(p, ("family","size","member"), "imperative")
        number(p["size"],"requested size",1,30,integer=True)
        k = (_key(p),p["member"])
        need(k in index and k not in mandatory,"Imperative missing from scope or repeated")
        mandatory.add(k)
        ranks.setdefault(index[k],rank)
    groups = Counter(_key(u) for u in units)
    done = Counter()
    usable, reasons = {},{}
    for i,u in enumerate(units):
        reasons[i] = [_admission(s,u,spec) for s in stations]
        usable[i] = [n for n,windows in enumerate(slots)
                     if not reasons[i][n] and any(t["remaining"]>=u["charge"] for t in windows)]
    # Required members first. Then spread the first observations across families
    # and sizes before filling a large family. Prefer constrained placements.
    waiting = set(range(len(units)))
    assigned, backlog = [],[]
    load_by_station,counts = Counter(), Counter()
    cap = spec["limits"]["maxCases"]
    budgets = [sum(w["remaining"] for w in ss) for ss in slots]
    protected,limited = _protected(ranks,usable,units,slots,stations,cap)
    while waiting:
        def order(i):
            u = units[i]
            return (ranks.get(i,len(priorities)),done[_key(u)]/groups[_key(u)],
                    len(usable[i]),-u["charge"],i)
        i = min(waiting,key=order)
        waiting.remove(i)
        u = units[i]
        allowed = [n for n in usable[i] if not cap or counts[n]+u["tasks"]<=cap]
        options = [(n,t) for n in allowed for t in slots[n] if t["remaining"]>=u["charge"]]
        if not options:
            by = {s["id"]:reasons[i][n] or (["limit"] if n in usable[i] and n not in allowed else ["time"]) for n,s in enumerate(stations)}
            backlog.append(dict(u,reasons=by,required=i in ranks))
            continue
        # Avoid occupying the only GPU with flexible work while a compatible
        # non-GPU destination is still free. Use the earliest feasible window.
        def score(item):
            n,t = item
            reserve_gpu = not u["gpu"] and "hardwareWebGPU" in stations[n]["survey"]["capabilities"]
            return (reserve_gpu,(load_by_station[n]+u["charge"])/budgets[n],t["end"],n)
        n,t = protected[i] if i in protected else min(options,key=score)
        need(n in allowed and t["remaining"]>=u["charge"],"Lost a required placement")
        t["remaining"] -= u["charge"]
        t["items"].append(u)
        assigned.append(u)
        done[_key(u)] += 1
        load_by_station[n] += u["charge"]
        counts[n] += u["tasks"]
    due = [p for p in priorities if any(_key(u)==_key(p) and p["member"] in u["members"] for u in backlog)]
    return assigned, backlog, due, limited


def _emit(base,stations,slots,source):
    spec = base["profile"]
    lanes,utilization = [],[]
    total = Counter()
    for pos,(station,intervals) in enumerate(zip(stations,slots)):
        d = station["survey"]
        steps = []
        charges = Counter()
        for w in intervals:
            schedule = dict(notBefore=iso(w["start"]),until=iso(w["end"]))
            groups = []
            for item in w["items"]:
                family,size = _key(item)
                width = spec["rotation"]["take"].get(family,experiments.DEFAULT[family])
                if (not groups or _key(groups[-1])!=_key(item) or groups[-1]["gpu"]!=item["gpu"]
                    or groups[-1]["tasks"]+item["tasks"]>width):
                    groups.append(deepcopy(item))
                else:
                    for key in ("tasks","charge"):
                        groups[-1][key] += item[key]
                    groups[-1]["members"].extend(item["members"])
            for group in groups:
                family,size = _key(group)
                p = deepcopy(spec)
                p.update(schedule=schedule,target=d["target"],gpuLaunch=d.get("gpuLaunch","default"))
                # The campaign ceiling is anchored at the forecast origin and
                # already compiled into 'until'. Starting early must not burn it.
                p["limits"]["stopAfterSeconds"] = 0
                p["limits"]["caseSeconds"] = group["seconds"]
                if group["gpu"]:
                    req = p["requirements"]
                    req["capabilities"] = sorted(set(req.get("capabilities",[]))|{"hardwareWebGPU"})
                p["rotation"] = dict(sampling="sample",seed=spec["rotation"]["seed"],
                  slot=pos,stride=len(stations),cycle=len(steps),picks={family:group["members"]},station=station["id"])
                p["select"] = dict(families=[family],sizes=[size])
                steps.append(dict(id=f"s{len(steps)+1:03d}",profile=p))
                charges["reserved"] += group["charge"]
                charges["compute"] += group["seconds"]*group["tasks"]
                charges["tasks"] += group["tasks"]
        available = sum(w["end"]-w["start"] for w in intervals)
        free = sum(w["remaining"] for w in intervals)
        utilization.append(dict(id=station["id"],target=d["target"],tasks=charges["tasks"],
                 allowedSeconds=available,reservedSeconds=charges["reserved"],caseSeconds=charges["compute"],
                 startupAndReserveSeconds=charges["reserved"]-charges["compute"],
                 remainingSeconds=free,marginSeconds=available-free-charges["reserved"],
                 windows=[dict(start=iso(w["start"]),end=iso(w["end"]),remainingSeconds=w["remaining"],
                    tasks=sum(u["tasks"] for u in w["items"])) for w in intervals]))
        # Suite documents are bounded in size. Consecutive bundles share the
        # exact time bounds of their steps and must execute sequentially.
        for first in range(0,len(steps),64):
            tag = f"station-{pos+1:02d}-{1+first//64:02d}"
            suite = dict(schema="sherloq.suite/1",name=tag,steps=steps[first:first+64])
            header,plans = sweep._suite_header(suite,source)
            need(len(encode(suite))<=2**20,"Suite exceeds reader bound")
            for plan in plans.values():
                for j in plan.jobs:
                    row = j.row["experiment"]
                    for m in row["members"]:
                        total[(row["family"],row["requestedMP"],m)] += 1
            lanes.append(dict(id=tag,destination=station["id"],device=d.get("device"),
                        suite=suite,plan=header["id"],tasks=header["total"],steps=len(suite["steps"])))
    return lanes,utilization,total


def _construct(profile,rules,all_clones,source,*,historic=False):
    start,end,stations = _stations(rules)
    spec = normalize(profile)
    # This first pass only establishes the membership. Validate actual station
    # limits on the emitted steps after resolving each family's time budget.
    template = deepcopy(spec)
    template["limits"].update(sessionSeconds=0,stopAfterSeconds=0)
    base = sweep._manifest(template,[s["id"] for s in stations],all_clones,source)
    if spec["limits"]["stopAfterSeconds"]:
        end = min(end,start+spec["limits"]["stopAfterSeconds"])
    units = _units(base,rules,historic)
    base["profile"] = spec
    slots = [_intersections(spec["schedule"],s.get("schedule",{}),start,end,rules.get("paddingSeconds",0))
             for s in stations]
    assigned,backlog,due,limited = _assign(units,stations,slots,rules,spec)
    lanes,usage,total = _emit(base,stations,slots,source)
    need(total==Counter((u["family"],u["size"],m) for u in assigned for m in u["members"])
         and all(v==1 for v in total.values()),"Lost or repeated family member")
    original = base["summary"]
    n = sum(lane["tasks"] for lane in lanes)
    need(n+sum(u["tasks"] for u in backlog)==original["tasks"] and n==sum(u["tasks"] for u in assigned),
         "Task accounting mismatch")
    summary = dict(at=iso(start),until=iso(end),stations=len(stations),bundles=len(lanes),
               surveyed=sum("source" in s["survey"] for s in stations),productOperationsExecuted=0,
               requested=original["tasks"],tasks=n,unassigned=original["tasks"]-n,
               selectedMembers=original["plannedMembers"],deferredMembers=original["deferredMembers"],
               assignedMembers=len(total),unassignedMembers=original["plannedMembers"]-len(total),
               required=len(rules.get("imperatives",[])),requiredUnassigned=len(due),prioritySearchLimited=limited,
               exitCode=3 if backlog else 0)
    doc = dict(schema="sherloq.fleet/1" if historic else "sherloq.fleet/2",profile=spec,rules=rules,allClones=all_clones,harness=source,
               families=base["families"],lanes=lanes,usage=usage,backlog=backlog,unscheduledImperatives=due,
               summary=summary)
    return dict(doc,sha256=sha(doc))


def plan(profile,rules,*,all_clones=False):
    return _construct(profile,rules,all_clones,source_signature())


def _time_report(manifest,documents):
    """Keep admission, total elapsed effort and wall-clock spans distinct."""
    starts,ends=[],[]
    spans=defaultdict(list)
    findings=Counter()
    attempts=unfinished=0
    spent=0.0
    destinations={lane["plan"]:lane["destination"] for lane in manifest["lanes"]}
    for doc in {d["sha256"]:d for d in documents}.values():
        station=destinations[doc["plan"]["id"]]
        for rep in doc["reports"].values():
            spec=rep["plan"]["profile"]
            slot=Calendar(spec["schedule"])
            sessions={}
            for session in rep["sessions"]:
                begin=instant(session["at"])
                end=instant(session["closed"]) if session.get("closed") else None
                sessions[session["session"]]=(begin,end)
                if not slot.lower<=begin<slot.upper:
                    findings["session-start-outside"]+=1
                if end is None:
                    unfinished+=1
                elif not begin<=end<=slot.upper:
                    findings["session-end-outside"]+=1
                else:
                    spans[station].append((begin,end))
            for record in rep["records"]:
                for a in record["attempts"]:
                    attempts+=1
                    begin=instant(a["start"])
                    if not slot.lower<=begin<slot.upper:
                        findings["attempt-start-outside"]+=1
                    if not a.get("end"):
                        unfinished+=1
                        continue
                    end=instant(a["end"])
                    if not begin<=end<=slot.upper:
                        findings["attempt-end-outside"]+=1
                    issued,closed=sessions[a["session"]]
                    if begin<issued or closed is not None and end>closed:
                        findings["outside-session"]+=1
                    if type(a.get("elapsed")) in (int,float) and a["elapsed"]>=0:
                        spent+=a["elapsed"]
                    else:
                        unfinished+=1
                    starts.append(begin)
                    ends.append(end)
    for intervals in spans.values():
        prior=0
        for begin,end in sorted(intervals):
            if begin<prior:
                findings["station-overlap"]+=1
            prior=max(prior,end)
    return dict(attempts=attempts,missingEndsOrDurations=unfinished,issues=dict(findings),
                cumulativeAttemptSeconds=round(spent,6),
                spanFirstToLastAttemptSeconds=round(max(ends)-min(starts),3) if starts else None)


def audit(manifest,documents):
    need(manifest["schema"] in ("sherloq.fleet/1","sherloq.fleet/2"), "Unknown allocation")
    actual = _construct(manifest["profile"],manifest["rules"],manifest["allClones"],manifest["harness"],
                        historic=manifest["schema"]=="sherloq.fleet/1")
    need(json_equal(manifest,actual),"Changed assignment, requirements, order or calendar")
    documents=list(documents)
    base = sweep._reconcile(actual,documents)
    timing=_time_report(actual,documents)
    summary = base["summary"]
    n = manifest["summary"]
    states = Counter(summary["byStatus"])
    if n["unassigned"]:
        states["UNASSIGNED"] += n["unassigned"]
    need(sum(states.values())==n["requested"],"Incomplete accounting")
    observed = {(row["family"],row["requestedMP"]):row for row in base["families"]}
    unsatisfied = [p for p in actual["rules"].get("imperatives",[])
                   if any(p["member"] in observed[_key(p)][k] for k in ("unobserved","observedNotAccepted"))]
    families = []
    for row in base["families"]:
        unplaced = sorted(m for u in actual["backlog"] if (row["family"],row["requestedMP"])==_key(u)
                          for m in u["members"])
        families.append(dict(row,requested=row["assigned"],assigned=row["assigned"]-len(unplaced),
                             unassigned=unplaced))
    code=summary["exitCode"] or n["exitCode"]
    if timing["issues"] or (not code and timing["missingEndsOrDurations"]):
        code=1
    pairs=base["pcaPairs"] or {}
    stats = dict(summary,requested=n["requested"],unassigned=n["unassigned"],byStatus=dict(states),
                 exitCode=code,requiredUnaccepted=len(unsatisfied),timing=timing,
                 pcaPairStatuses=pairs.get("statuses",{}),pcaPairConflicts=pairs.get("conflicting",0))
    doc = dict(schema="sherloq.fleet-review/1",manifest=actual["sha256"],summary=stats,
               stations=base["stations"],families=families,pcaPairs=base["pcaPairs"],
               requiredUnaccepted=unsatisfied)
    return dict(doc,sha256=sha(doc))


def main(argv=None):
    cli = argparse.ArgumentParser(description=__doc__,allow_abbrev=False)
    sub = cli.add_subparsers(dest="action",required=True)
    survey = sub.add_parser("survey")
    survey.add_argument("diagnostic",type=Path)
    p = sub.add_parser("plan")
    p.add_argument("profile")
    p.add_argument("destinations",type=Path)
    p.add_argument("--all-clones",action="store_true")
    p.add_argument("--sizes",type=int,nargs="+")
    p.add_argument("--out",type=Path)
    r = sub.add_parser("review")
    r.add_argument("manifest",type=Path)
    r.add_argument("documents",nargs="*",type=Path)
    r.add_argument("--out",type=Path)
    args = cli.parse_args(argv)
    if args.action=="survey":
        print(encode(forecast(load(args.diagnostic))).decode())
        return 0
    if args.action=="plan":
        profile = read_profile(args.profile)
        if args.sizes:
            profile["select"]["sizes"] = args.sizes
        data = plan(profile,load(args.destinations),all_clones=args.all_clones)
        if args.out:
            args.out.mkdir(parents=True,exist_ok=False)
            for lane in data["lanes"]:
                save(args.out/(lane["id"]+".json"),lane["suite"])
            save(args.out/"manifest.json",data)
        print(encode(dict(data["summary"],manifest=data["sha256"],usage=data["usage"],
                          plans={lane["id"]:lane["plan"] for lane in data["lanes"]})).decode())
    else:
        data = audit(load(args.manifest),[load(path) for path in args.documents])
        if args.out:
            with args.out.open("xb") as stream:
                stream.write(encode(data)+b"\n")
        print(encode(data["summary"]).decode())
    return data["summary"]["exitCode"]


if __name__=="__main__":
    try:
        sys.exit(main())
    except (ValueError,TypeError,KeyError,OSError) as exc:
        print(str(exc) if isinstance(exc,Invalid) else type(exc).__name__,file=sys.stderr)
        sys.exit(1)
