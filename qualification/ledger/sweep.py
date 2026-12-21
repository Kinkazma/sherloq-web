"""Compile complementary suites with no repeated family member across their destinations."""
from __future__ import annotations

import argparse
from collections import Counter, defaultdict
from copy import deepcopy
from math import ceil
from pathlib import Path
import re
import sys

from bench import read_profile
from lab import experiments as exp
from lab.codec import Invalid, encode, json_equal, load, need, save, sha
from lab.plan import normalize, source_signature
from lab.evidence import is_hash
from lab.suite import prepare, verify_bundle
from plans import catalog
from .experiments import build as observations


def _partition(group,choices,opt,all_clones,destinations):
    """Retain the requested scope. Explicit picks are a subset, take is a batch width."""
    allow=opt["picks"].get(group)
    members=list(choices) if allow is None else list(allow)
    need(members and set(members)<=choices.keys() and len(set(members))==len(members),
         "Unknown or repeated family member")
    width=opt["take"].get(group,exp.DEFAULT[group])
    need(width<=len(choices),"Batch width exceeds the population")
    if group=="clones" and not all_clones and allow is None:
        members=["clone-19"]
    if group=="trufor":
        return [members]
    if group=="pca":
        remaining=set(members)
        units=[]
        for name in exp.pca_order(opt):
            if name in remaining:
                base=name.removesuffix("-eq")
                pair=[item for item in (base,base+"-eq") if item in remaining]
                remaining.difference_update(pair)
                units.append(pair)
        # A question about a pair cannot be answered across sessions or stations.
        pairs=sum(len(u)==2 for u in units)
        need(not pairs or width>=2,"Use at least two PCA places for the paired sweep")
        count=max(ceil(len(members)/width),ceil(pairs/(width//2)) if pairs else 1,
                  min(destinations,len(units)))
        pools=[[] for _ in range(count)]
        for unit in sorted(units,key=lambda u:-len(u)):
            bucket=min(pools,key=len)
            need(len(bucket)+len(unit)<=width,"An indivisible pair does not fit")
            bucket.extend(unit)
        return pools
    if group=="ela":
        # Distribute each stratum across the available runs, without replacement.
        # Rare controls occur only on as many runs as have distinct controls.
        strata=defaultdict(list)
        for key in members:
            strata[choices[key]["stratum"]].append(key)
        members=[key for name in sorted(strata) for key in exp.shuffled(strata[name],opt,name)]
    else:
        members=exp.shuffled(members,opt,group)
    count=max(ceil(len(members)/width),min(destinations,len(members)))
    return [members[i::count] for i in range(count)]


def _group_key(family,size):
    return family+"-"+str(size)


def build(raw,stations=(),*,all_clones=False):
    """All destinations use the same target. Timing and stop policies are inherited."""
    return _manifest(raw,stations,all_clones,source_signature())


def _suite_header(suite,source):
    """Reconstruct only the identity for archival review, never a launchable historical plan."""
    header,plans=prepare(suite)
    if all(p.header["harness"]==source for p in plans.values()):
        return header,plans
    header=deepcopy(header)
    for step in header["steps"]:
        original=plans[step["id"]].header
        # Compare the current catalog, rows, selectors and all parameters. The
        # saved digest is the sole substitution allowed during archival review.
        step["plan"]=sha(dict({k:v for k,v in original.items() if k!="id"},harness=source))
    header["id"]=sha({k:v for k,v in header.items() if k!="id"})
    return header,plans


def _manifest(raw,stations,all_clones,source):
    need(is_hash(source),"Unknown sweep version")
    spec=normalize(deepcopy(raw))
    pick=spec["select"]
    need("families" in pick and not {"archives","residence"}.intersection(pick["families"]),
         "Use family profiles such as pca, rotation or studio")
    need(type(all_clones) is bool and isinstance(stations,(list,tuple)) and len(stations)<=64 and
         all(isinstance(s,str) and re.fullmatch("[a-f0-9]{32}",s) for s in stations)
         and len(set(stations))==len(stations),"Expected up to 64 distinct station aliases")
    opt=spec["rotation"]
    need(not {"slot","station","stride"}.intersection(opt) and opt.get("cycle",0)==0,
         "Use the master profile without individual positions")
    need(spec["repeat"]==1,"Use a single repetition to plan complementary inputs")
    aliases=list(stations) or [None]
    n=len(aliases)
    queues=[[] for _ in aliases]
    index={(r["config"],r["variant"],r["sizeMP"]):r for r in catalog.cases() if r["kind"]=="analysis"}
    counts=Counter()
    families=[]
    for size in pick["sizes"]:
        parts={}
        for family in pick["families"]:
            choices=exp.choices_for(family,size,index,opt)
            batches=_partition(family,choices,opt,all_clones,n)
            labels=[v for batch in batches for v in batch]
            need(all(batches) and len(labels)==len(set(labels)) and set(labels)<=choices.keys(),
                 "Repeated or invalid family member")
            families.append(dict(family=family,requestedMP=size,available=len(choices),
                                 assigned=len(labels),batches=len(batches),members=sorted(labels),
                                 deferred=sorted(choices.keys()-set(labels))))
            parts[family]=batches
        rounds=max(map(len,parts.values()))
        slots=[{} for _ in range(rounds)]
        # Avoid concentrating all singleton controls on the first station.
        step_load=Counter()
        for family in sorted(parts,key=lambda k:-sum(map(len,parts[k]))):
            for batch in sorted(parts[family],key=lambda values:-len(values)):
                position=min((i for i in range(rounds) if family not in slots[i]),
                             key=lambda i:(counts[i%n],step_load[i],i))
                slots[position][family]=batch
                cost=1 if family=="trufor" else len(batch)
                counts[position%n]+=cost
                step_load[position]+=cost
        for position,selection in enumerate(slots):
            slot=position%n
            recipe=deepcopy(spec)
            recipe["rotation"]=dict(sampling="sample",seed=opt["seed"],slot=slot,stride=n,
                                    cycle=position//n,picks=selection)
            if aliases[slot]:
                recipe["rotation"]["station"]=aliases[slot]
            recipe["select"]=dict(families=[k for k in pick["families"] if k in selection],sizes=[size])
            queues[slot].append(dict(id=f"mp{size}-r{position//n+1}",profile=recipe))
    result=dict(schema="sherloq.sweep/1",profile=spec,stations=list(stations),allClones=all_clones,
                harness=source,families=families,lanes=[])
    observed=defaultdict(list)
    checked_pairs=0
    compiled=Counter()
    chunks=((i,f"station-{i+1:02d}"+(f"-{start//64+1:02d}" if len(q)>64 else ""),q[start:start+64])
            for i,q in enumerate(queues) for start in range(0,max(1,len(q)),64))
    for i,label,steps in chunks:
        if not steps:
            result["lanes"].append(dict(id=label,destination=aliases[i],suite=None,tasks=0,steps=0))
            continue
        suite=dict(schema="sherloq.suite/1",name=label,steps=steps)
        header,plans=_suite_header(suite,source)
        compiled[i]+=header["total"]
        need(len(encode(suite))<=1024**2,"Invalid assignment size")
        total_budget=0
        for plan in plans.values():
            for job in plan.jobs:
                experiment=job.row["experiment"]
                observed[_group_key(experiment["family"],experiment["requestedMP"])].extend(experiment["members"])
                checked_pairs+=int(bool(job.row.get("pcaPair")))
                total_budget+=job.budget
        result["lanes"].append(dict(id=label,destination=aliases[i],suite=suite,
                      plan=header["id"],tasks=header["total"],steps=len(steps),caseBudgetSeconds=total_budget))
    need(compiled==counts,"Recompiled workloads changed")
    for f in families:
        key=_group_key(f["family"],f["requestedMP"])
        need(sorted(observed[key])==f["members"],"Recompiled workload changed")
    result["summary"]=dict(stations=n,active=sum(bool(q) for q in queues),steps=sum(map(len,queues)),
          tasks=sum(counts.values()),plannedMembers=sum(f["assigned"] for f in families),
          deferredMembers=sum(len(f["deferred"]) for f in families),pcaPairs=checked_pairs//2,
          repetitions=0,productOperationsExecuted=0)
    return dict(result,sha256=sha(result))


def audit(manifest,documents):
    canonical=_manifest(manifest["profile"],manifest["stations"],manifest["allClones"],manifest["harness"])
    need(json_equal(manifest,canonical),"Selection, order, version or suite was changed")
    return _reconcile(manifest,documents)


def _reconcile(manifest,documents):
    """Compare canonical lanes to distinct verified reports, even with no returns."""
    expected={v["plan"]:v for v in manifest["lanes"] if v["suite"]}
    need(len(expected)==sum(bool(v["suite"]) for v in manifest["lanes"]),"Ambiguous suite identity")
    matched={}
    for doc in documents:
        summary=verify_bundle(doc)
        key=doc["plan"]["id"]
        need(key in expected and summary["selected"]==expected[key]["tasks"],"Unexpected suite")
        if expected[key].get("device"):
            need(all(not rep.get("device") or rep["device"]["id"]==expected[key]["device"]
                     for rep in doc["reports"].values()),"Capability identity changed during dispatch")
        if key in matched:
            need(matched[key]["sha256"]==doc["sha256"],"Use one current witness per destination")
        matched[key]=doc
    states=Counter()
    coverage={}
    stations=[]
    codes=[]
    for k,lane in expected.items():
        doc=matched.get(k)
        if not doc:
            states["ABSENT"]+=lane["tasks"]
            codes.append(3)
            stations.append(dict(id=lane["id"],plan=k,missing=lane["tasks"]))
            continue
        s=doc["summary"]
        codes.append(s["exitCode"])
        states.update(s["byStatus"])
        stations.append(dict(id=lane["id"],plan=k,received=doc["sha256"],finished=s["finished"],
                             accepted=s["accepted"],pending=s["pending"],exitCode=s["exitCode"]))
    supplied=[doc for doc in matched.values() if doc["reports"]]
    report=observations(supplied) if supplied else None
    if report:
        for pop in report["union"]:
            coverage[_group_key(pop["family"],pop["requestedMP"])]=pop
    groups=[]
    for g in manifest["families"]:
        pop=coverage.get(_group_key(g["family"],g["requestedMP"]),{})
        observed={k for k,v in pop.get("members",{}).items() if v["observedTasks"]}
        accepted={k for k,v in pop.get("members",{}).items() if v["acceptedTasks"]}
        need(accepted<=observed<=set(g["members"]),"Unexpected evidence")
        groups.append(dict(family=g["family"],requestedMP=g["requestedMP"],assigned=g["assigned"],
                executed=len(observed),accepted=len(accepted),unobserved=sorted(set(g["members"])-observed),
                observedNotAccepted=sorted(observed-accepted),deferred=g["deferred"]))
    code=next((k for k in (1,2,3) if k in codes),0)
    absent={expected[key]["destination"] for key in expected if key not in matched}
    summary=dict(tasks=sum(states.values()),byStatus=dict(states),missingDestinations=len(absent),
                 membersObserved=sum(g["executed"] for g in groups),membersAccepted=sum(g["accepted"] for g in groups),
                 exitCode=code,productOperationsExecuted=0)
    if len(expected)!=len({lane["destination"] for lane in expected.values()}):
        summary["missingSuites"]=len(expected)-len(matched)
    need(summary["tasks"]==manifest["summary"]["tasks"],"Count mismatch")
    result=dict(schema="sherloq.sweep-review/1",manifest=manifest["sha256"],stations=stations,
                families=groups,summary=summary,pcaPairs=report["pcaPairs"] if report else None)
    return dict(result,sha256=sha(result))


def main():
    parser=argparse.ArgumentParser(description=__doc__,allow_abbrev=False)
    sub=parser.add_subparsers(dest="action",required=True)
    plan=sub.add_parser("plan")
    plan.add_argument("profile")
    plan.add_argument("--out",type=Path)
    plan.add_argument("--station",action="append",default=[])
    plan.add_argument("--take",action="append")
    plan.add_argument("--pick",action="append")
    plan.add_argument("--seed",type=int)
    plan.add_argument("--all-clones",action="store_true")
    review=sub.add_parser("review")
    review.add_argument("manifest",type=Path)
    review.add_argument("reports",type=Path,nargs="*")
    review.add_argument("--out",type=Path)
    args=parser.parse_args()
    if args.action=="plan":
        spec=exp.options(read_profile(args.profile),seed=args.seed,take=args.take,picks=args.pick)
        value=build(spec,args.station,all_clones=args.all_clones)
        if args.out:
            args.out.mkdir(parents=True,exist_ok=False)
            for lane in value["lanes"]:
                if lane["suite"]:
                    save(args.out/(lane["id"]+".json"),lane["suite"])
            save(args.out/"manifest.json",value)
        print(encode(dict(**value["summary"],destinations=[{k:v for k,v in r.items() if k!="suite"}
                     for r in value["lanes"]],manifest=value["sha256"])).decode())
        return 0
    result=audit(load(args.manifest),[load(p) for p in args.reports])
    if args.out:
        with args.out.open("xb") as stream:
            stream.write(encode(result)+b"\n")
    print(encode(result["summary"]).decode())
    return result["summary"]["exitCode"]


if __name__=="__main__":
    try:
        sys.exit(main())
    except (ValueError,TypeError,KeyError,OSError) as exc:
        print(str(exc) if isinstance(exc,Invalid) else type(exc).__name__,file=sys.stderr)
        sys.exit(1)
