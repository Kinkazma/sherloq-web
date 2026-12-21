"""Read the mixed resource survey, project disk use and repeat on the selected files only."""
from __future__ import annotations

import argparse
from collections import Counter
import os
from pathlib import Path
import shutil
import sys

from capture import measures,packet,receive
from capture.bounds import bytes_limit
from capture.fleet import ERRORS
from capture.selection import digest
from ci.record import restricted
from ci.restore import exact_name
from lab.codec import HEX,ROOT,Invalid,encode,file_sha,json_equal,load,need,sha
from resources.assets import Assets,roots
from . import DEFAULT_BUDGET,allowances,observe,peak,recipe
from .panel import _links,_pins
from .stock import photograph_pack,read_index


def small(path):
    need(path.is_file() and not path.is_symlink() and path.stat().st_size<=4*1024**2,
         "Use regular, small control files")
    return load(path)


def _paths(record):
    trace=record["trace"]
    need(record["schema"]=="sherloq.mixed-assets/1" and digest(record)==record["sha256"]
         and trace["cases"]=={} and trace["common"]==sorted(set(trace["common"]))
         and 0<len(trace["common"])<=8192,"Changed resource selection")
    names={exact_name(n) for n in trace["common"]}
    external=set(trace["external"])
    deferred=set(trace["deferred"])
    need((external|deferred)<=names and external.isdisjoint(deferred),"Conflicting source classes")
    for size,identity in trace["external"].values():
        need(type(size) is int and size>0 and HEX.fullmatch(identity),"Invalid outside-manifest file")
    for item in trace["deferred"].values():
        need(HEX.fullmatch(item["sha256"]) and item["chunks"],"Invalid deferred source")
    return names


def sessions(doc,target):
    boots={}
    starts=[]
    for step in doc["stages"].values():
        for event in measures.sessions(step).values():
            dev=event["device"]
            need(dev and dev["target"]==target,"Unexpected recorded browser")
            starts.append(dev["version"])
            for name,pin in dev["assets"].items():
                need(HEX.fullmatch(pin) and boots.setdefault(exact_name(name),pin)==pin,
                     "Startup dependency changed")
    need(starts and len(set(starts))==1 and boots,"Missing or mixed browser sessions")
    return boots,starts


def read(directory):
    order=small(directory/"order.json")
    args=order["options"]
    target=args[2]
    need(args==observe.options(target,"--gpu-launch" in args) and
         order["preload"]==file_sha(observe.PRELOAD) and order["observer"]==file_sha(Path(observe.__file__)),
         "Use the same resource observer and programme")
    work=directory/"work"
    obj=observe.setup(args,work,order["station"])
    need(obj.header["id"]==order["plan"],"Programme changed")
    doc=packet.read(directory/"return.json.gz")
    info=small(directory/"receipt.json")
    facts=packet.verify(doc)
    need(doc["plan"]==obj.header and facts["pending"]==0 and info["exitCode"]==0 and
         info["packet"]["sha256"]==doc["sha256"] and info["packet"]["fileSha256"]==file_sha(directory/"return.json.gz")
         and facts["attempts"]==info["attempts"],"Incomplete survey")
    boots,starts=sessions(doc,target)
    access=small(directory/"access.json")
    record=small(directory/"assets.json")
    names=_paths(record)
    counts=access["coverage"]
    need(access["schema"]=="sherloq.mixed-access/1" and access["sha256"]==digest(access)==record["access"]
         and access["plan"]==order["plan"] and access["options"]==args and access["packet"]==doc["sha256"]
         and access["paths"]==sorted(names) and boots.keys()<=names and not counts["unexpected"] and
         len(counts["sessions"])==len(starts) and all(0<u["requested"]<=len(names) and
         0<u["answered"]<=len(names) and u["finishOnly"]==0 and
         u["requested"]-u["answered"]==u["unfinished"] and HEX.fullmatch(u["paths"]) for u in counts["sessions"]),
         "Unmatched sessions, missing startup or unexpected responses")
    need(all(plan.header["build"]["sha256"]==record["trace"]["build"] for plan in obj.plans.values()),
         "Unexpected Web build")
    return order,obj,record,doc,counts


def model(obj,target,record,assumptions,budget):
    names=_paths(record)
    trace=record["trace"]
    build=next(iter(obj.plans.values())).header["build"]
    need(trace["build"]==build["sha256"],"Expected the resources for this Web build")
    sizes=read_index(trace,build["dependency"],record["index"])
    config=allowances(assumptions,target)
    need(config["blockBytes"] and type(budget) is int and 0<budget<2**53,"A block size and byte budget are required")
    pattern,files=recipe._selection(names,trace,sizes,config["blockBytes"])
    photos=photograph_pack(config["blockBytes"])
    minimum=max(p.profile["limits"]["minFreeMiB"] for p in obj.plans.values())*2**20
    expense=peak(config,target,obj.header["total"],files,photos,minimum)
    required=expense["requiredBytes"] if not config["unknown"] else None
    estimate=dict(target=target,plan=obj.header["id"],manifest=record["sha256"],requests=obj.header["total"],
          outsideManifest=len(trace["external"]),
          resources=files,photos=photos,patterns=len(pattern),patternsSha256=sha(pattern),
          allowances=sha(assumptions),unknown=config["unknown"],budgetBytes=budget,requiredBytes=required,
          withinModel=None if required is None else required<=budget,peakMeasured=False,
          sourceAvailabilityChecked=False,model=None if required is None else expense)
    return estimate,pattern


def projection(directory,assumptions,budget):
    order,obj,record,doc,counts=read(directory)
    target=order["options"][2]
    estimate,pattern=model(obj,target,record,assumptions,budget)
    boots,versions=sessions(doc,target)
    summary=packet.seal(dict(schema="sherloq.mixed-storage/1",browser=versions[0],packet=doc["sha256"],
          sessions=len(versions),startupPaths=len(boots),
          requestedWithoutFinish=sum(item["unfinished"] for item in counts["sessions"]),**estimate))
    return summary,pattern,(order,record,doc)


def verify_tree(tree,record,names,boots):
    need(not tree.is_symlink() and tree.is_dir(),"Unexpected resource root")
    paths=set()
    for path in tree.rglob("*"):
        need(not path.is_symlink() and (path.is_dir() or path.is_file()),"Unexpected link or non-file")
        if path.is_file():
            paths.add(path.relative_to(tree).as_posix())
    need(paths==names,"Different files in the restricted tree")
    assets=Assets((tree,))
    _,contracts=recipe._contracts(record,assets)
    need(all(contracts[n][1]==pin for n,pin in boots.items())
         and _pins(assets,names)==record["trace"]["external"],"Asset integrity mismatch")
    return sha(contracts)


def repeat(directory,out,assumptions,budget,limit=None):
    """No tracer on this second invocation. A single root, no fallback, no downloaded files."""
    need(not os.environ.get("SHERLOQ_INPUTS"),"No personal input manifests")
    summary,_,(order,record,doc)=projection(directory,assumptions,budget)
    need(summary["withinModel"] is True,"Check missing assumptions and available space before repeating")
    paths=roots()
    names=_paths(record)
    boots,_=sessions(doc,summary["target"])
    need(not out.exists() and not out.is_symlink(),"Choose a new private directory")
    out=out.resolve()
    need(not any(out.is_relative_to(p) for p in (ROOT,directory.resolve(),*paths)),"Use a separate output directory")
    out.mkdir(mode=0o700,parents=True)
    need(shutil.disk_usage(out).free>=summary["requiredBytes"],"Insufficient free space on the trial volume")
    program=observe.setup(order["options"],out/"work",order["station"])
    need(program.header["id"]==summary["plan"],"Wrong plan")
    observe.publish(out/"projection.json",summary)
    with _links(out,paths,names) as tree:
        early=verify_tree(tree,record,names,boots)
        with restricted(tree):
            result=observe.record(program,limit)
        observe.publish(out/"receipt.json",result)
        late=verify_tree(tree,record,names,boots)
        need(early==late,"Changed restricted tree")
    proof=packet.seal(dict(schema="sherloq.mixed-repeat/1",initial=early,final=late,
          receipt=sha(result),projection=summary["sha256"],packet=result.get("packet",{}).get("sha256")))
    observe.publish(out/"binding.json",proof)
    return dict(exitCode=result["exitCode"],attempts=result.get("attempts",0),
                pending=result.get("pending"),paths=len(names),binding=proof["sha256"])


def milestones(mode):
    """Transport endpoints and ordered user actions only. No timing or pass thresholds."""
    data=mode["output"] or {}
    observed=data.get("witness",{}).get("measurement",{})
    studio=data.get("studio",{})
    archive=data.get("archive",{})
    def pick(values,keys):
        return {k:values[k] for k in keys.split() if k in values}
    actions=[e.get("step") for e in observed.get("facts",[])
             if e.get("step") not in {"normal-sample","ssim-sample","panel-sample"}]
    steps=[pick(e,"id operation reported original painted ready") for e in observed.get("steps",[])]
    return dict(phase=mode["phase"],observed=pick(observed,
            "scenario status reason step phase reported closed completion zoneCount history"),
        actions=actions,steps=steps,photo=bool(observed.get("photo",{}).get("exportSha256")),
        exported=bool(observed.get("export")),
        studio=pick(studio,"scenario steps calculationClicks completed runClicks closed restored count operation finalOff"),
        archive=pick(archive,"attempted saved expected exportCalls cancelled errorCount complete tools"),
        members=[[f.get("format") for f in r.get("directory",[])] for r in archive.get("records",[])],
        outputs=[dict(pick(item,"operation state width height fileCount partial"),
                      files=[pick(f,"role ext") for f in item.get("files",[])])
                 for item in data.get("outputs",[])])


def signals(doc):
    tasks={}
    for row in receive.rows(doc):
        key=row["request"]["id"]
        need(key not in tasks,"Duplicate task identifier")
        tasks[key]=(row["stage"],sha(row["request"]),tuple(
              (m["requested"],m["actual"],m["output"] is not None,(m["output"] or {}).get("functional"))
              for m in row["modes"]),tuple(sorted(row["flags"])),
              sha([row["status"],row.get("collection"),[milestones(m) for m in row["modes"]]]))
    return tasks


def compare(directory,other,assumptions,budget):
    summary,_,(order,record,doc)=projection(directory,assumptions,budget)
    binding=small(other/"binding.json")
    note=small(other/"receipt.json")
    restricted_doc=packet.read(other/"return.json.gz")
    need(json_equal(summary,small(other/"projection.json")) and binding["schema"]=="sherloq.mixed-repeat/1" and
         digest(binding)==binding["sha256"] and binding["projection"]==summary["sha256"] and
         binding["initial"]==binding["final"] and HEX.fullmatch(binding["initial"]) and
         binding["receipt"]==sha(note) and binding["packet"]==note["packet"]["sha256"]==restricted_doc["sha256"]
         and file_sha(other/"return.json.gz")==note["packet"]["fileSha256"] and
         restricted_doc["plan"]==doc["plan"] and restricted_doc["campaign"]!=doc["campaign"],
         "Repeated recording does not match the survey")
    target=summary["target"]
    startup,versions=sessions(doc,target)
    later,compared=sessions(restricted_doc,target)
    before,after=signals(doc),signals(restricted_doc)
    need(before.keys()==after.keys() and all(v[:2]==after[k][:2] for k,v in before.items()),
         "The issued requests were not the same")
    differences=Counter()
    changed={}
    for key,v in before.items():
        w=after[key]
        fields=[label for i,label in enumerate(("modeOrReport","signals","endpoints"),2) if v[i]!=w[i]]
        if fields:
            differences.update(fields)
            changed[key]=fields
    def describe(data):
        tally=packet.verify(data)
        flags=receive.summary(data,list(receive.rows(data)))["flags"]
        return dict(**{k:tally[k] for k in ("packet","attempts","events","sessions","reportedModes","pending")},
                    flags=flags)
    left,right=describe(doc),describe(restricted_doc)
    need(note["exitCode"] in (0,1,3) and right["attempts"]==note["attempts"] and right["pending"]==note["pending"],
         "Contradictory return summary")
    same_browser=set(versions)==set(compared)
    same_boot=startup==later
    code=note["exitCode"] or (3 if right["pending"] or not same_browser or not same_boot else 0)
    return packet.seal(dict(schema="sherloq.mixed-comparison/1",projection=summary["sha256"],plan=order["plan"],
          binding=binding["sha256"],requests=len(before),different=dict(differences),changed=changed,
          browser=[versions[0],compared[0]],sameBrowserVersion=same_browser,sameStartup=same_boot,
          observed=left,restricted=right,repeatExit=note["exitCode"],exitCode=code))


def main(argv=None):
    cli=argparse.ArgumentParser(description=__doc__,allow_abbrev=False)
    cli.add_argument("action",choices=("plan","patterns","repeat","compare"))
    cli.add_argument("survey",type=Path)
    cli.add_argument("--out",type=Path,help="New private work directory, for repeat only")
    cli.add_argument("--other",type=Path,help="Directory of the repetition, for compare only")
    cli.add_argument("--allowances",type=Path,default=ROOT/"footprint/example.json")
    cli.add_argument("--budget-bytes",type=bytes_limit,default=DEFAULT_BUDGET)
    cli.add_argument("--max-bytes",type=bytes_limit,help="Limit work and compressed return only")
    opt=cli.parse_args(argv)
    try:
        need((opt.out is not None)==(opt.action=="repeat") and (opt.other is not None)==(opt.action=="compare")
             and (opt.max_bytes is None or opt.action=="repeat"),"Unexpected or missing destination")
        assumptions=small(opt.allowances)
        if opt.action=="repeat":
            out=repeat(opt.survey,opt.out,assumptions,opt.budget_bytes,opt.max_bytes)
        elif opt.action=="compare":
            out=compare(opt.survey,opt.other,assumptions,opt.budget_bytes)
        else:
            out,files,_=projection(opt.survey,assumptions,opt.budget_bytes)
            if opt.action=="patterns":
                print("\n".join(files))
                return 0
        print(encode(out).decode())
        return out.get("exitCode",3 if out.get("withinModel") in (False,None) and "withinModel" in out else 0)
    except ERRORS+(RuntimeError,) as exc:
        print(str(exc) if isinstance(exc,Invalid) else type(exc).__name__,file=sys.stderr)
        return 1


if __name__=="__main__":
    sys.exit(main())
