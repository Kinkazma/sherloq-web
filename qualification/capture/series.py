"""Several independent, locally reconstructed matrix orders in a single invocation."""
from __future__ import annotations

import argparse
from math import gcd
from pathlib import Path
import re
import subprocess
import sys
from uuid import uuid4

from lab.codec import HEX,Invalid,encode,fields,load,names,need,sha
from lab.experiments import draw,shuffled
from lab.runtime import Clock
from . import __main__ as collect,binding,dispatch,fleet,matrix,packet,selection


SPEC="sherloq.recording-series/1"
BATCH="sherloq.series-plans/1"
ORDER="sherloq.series-order/1"
RECALL="sherloq.series-recall/1"
LABEL=re.compile("[a-z][a-z0-9-]{0,40}")
MAX_ORDER=1024**2
STATION_FIELDS=("id","name","target","gpuLaunch","windows","timezone","notBefore","until")
GRID_FIELDS=("suite","draw","sampling","dense","exports","exportTools","uiCount","uiExtras",
             "menuCount","menuTools","parameterCount","fieldIds","followResult")


def prepare(spec):
    """Pin each draw first. No command, executable, path or URL in an order."""
    with binding.scope(spec):
        return _prepare(spec)


def _prepare(spec):
    fields(spec,("schema","stations","series","wave","cycle","seed","edition"))
    spec=dict(spec)
    spec.setdefault("wave",uuid4().hex)
    spec.setdefault("seed",112)
    spec.setdefault("cycle",0)
    wave,seed,cycle=spec["wave"],spec["seed"],spec["cycle"]
    stations,series=spec["stations"],spec["series"]
    need(spec["schema"]==SPEC and fleet.OPAQUE.fullmatch(wave) and
         all(type(x) is int and 0<=x<2**32 for x in (seed,cycle)) and
         isinstance(stations,list) and 1<=len(stations)<=256 and
         isinstance(series,list) and 1<=len(series)<=256,"Invalid series specification")
    members={}
    for member in stations:
        fields(member,STATION_FIELDS)
        key=member["name"]
        need(LABEL.fullmatch(key) and key not in members and fleet.OPAQUE.fullmatch(member["id"]) and
             member["target"] in matrix.TARGETS,"Invalid station")
        members[key]=member
    need(len({m["id"] for m in stations})==len(stations),"Repeated station identifier")
    tickets={k:[] for k in members}
    batches={}
    expected=[]
    for i,step in enumerate(series,1):
        fields(step,(*GRID_FIELDS,"name","on","stationsPerCycle","menuWindow"))
        label=step["name"]
        need(LABEL.fullmatch(label) and label not in batches,"Expected distinct series names")
        people=names(step.get("on",list(members)),"eligible stations",members)
        if "stationsPerCycle" in step:
            count=step["stationsPerCycle"]
            need(type(count) is int and 1<=count<=len(people),"Invalid station sample size")
            pool=shuffled(people,spec,"series-"+label)
            # Shift the first station by one after each balanced round.
            # Otherwise five stations taking turns on five download kinds
            # would each see only one kind, forever.
            if count<len(pool):
                length=len(pool)//gcd(len(pool),count)
                offset=(cycle//length)%len(pool)
                pool=pool[offset:]+pool[:offset]
            people=draw(pool,count,cycle)
        pool=[dict(members[k]) for k in people]
        if "menuWindow" in step:
            for member in pool:
                member["menuWindow"]=step["menuWindow"]
        grid=dict(schema=matrix.GRID,stations=pool,wave=sha([wave,label])[:32],**binding.settings(spec),
                  **{k:step[k] for k in GRID_FIELDS if k in step})
        if step["suite"] not in matrix.FIXED:
            grid.update(seed=seed,cycle=cycle)
        report,orders=matrix.prepare(grid)
        batches[label]=dict(suite=step["suite"],stations=people,requests=report["requests"],
                            admissibleInputs=report["admissibleInputs"],matrix=report["sha256"])
        expected.extend(report["expected"]["expected"])
        need(len(expected)<=10000,"Split a large fleet across separate manifests")
        for key,order in orders.items():
            tickets[key].append(dict(name=f"s{i:03}-{label}",matrix=order,plan=order["plan"],tasks=order["total"]))
    manifest=dict(schema=fleet.EXPECTED,expected=expected)
    fleet._assignments(manifest)
    identity=sha(spec)
    orders={k:packet.seal(dict(schema=ORDER,station=members[k]["id"],name=k,spec=identity,series=v,**binding.settings(spec)))
            for k,v in tickets.items() if v}
    need(all(len(encode(order))+1<=MAX_ORDER for order in orders.values()),"Split large station orders")
    return packet.seal(dict(schema=BATCH,spec=spec,series=batches,expected=manifest,productCalls=0,
                 orders={k:v["sha256"] for k,v in orders.items()},unassigned=[k for k in members if k not in orders],
                 requests=sum(b["requests"]["total"] for b in batches.values()))),orders


def _replay(entry,folder):
    policy=entry["policy"]
    fields(policy,("station","wave","target","gpuLaunch","windows","timezone","notBefore","until","edition"))
    need(fleet.OPAQUE.fullmatch(policy["station"]) and fleet.OPAQUE.fullmatch(policy["wave"]) and
         ("target" not in policy or policy["target"] in matrix.TARGETS) and
         ("gpuLaunch" not in policy or policy["gpuLaunch"] in ("default","enabled")),"Invalid recall options")
    args=collect.arguments(["run","targeted","--out",str(folder)])
    args.station=policy["station"]
    args.wave=policy["wave"]
    args.target=policy.get("target")
    args.gpu_launch=policy.get("gpuLaunch")
    args.window=policy.get("windows")
    if "windows" in policy:
        need(isinstance(args.window,list) and 1<=len(args.window)<=64,"Expected daily windows")
    for key in ("timezone","notBefore","until"):
        need(key not in policy or isinstance(policy[key],str) and 0<len(policy[key])<=120,
             "Invalid recall schedule")
    args.timezone=policy.get("timezone")
    args.not_before=policy.get("notBefore")
    args.until=policy.get("until")
    args.expect_plan=entry.get("plan")
    return collect.program(args,replay=entry["selection"])


def recall(selections,station,*,wave=None,**settings):
    """Only explicit selections from the recipient. No automatic incident policy."""
    with binding.scope(settings):
        return _recall(selections,station,wave,settings)


def _recall(selections,station,wave,settings):
    need(1<=len(selections)<=256 and fleet.OPAQUE.fullmatch(station),"Missing station or selections")
    need(wave is None or fleet.OPAQUE.fullmatch(wave),"Invalid recall wave")
    fields(settings,("target","gpuLaunch","windows","timezone","notBefore","until","edition"))
    keys=[part["sha256"] for part in selections]
    need(len(keys)==len(set(keys)),"Repeated selection")
    spec=dict(station=station,wave=wave or uuid4().hex,settings=settings,selections=keys)
    entries=[]
    counts={}
    for i,part in enumerate(selections,1):
        label=f"s{i:03}-recall"
        policy=dict(settings,station=station,wave=sha([spec["wave"],part["sha256"]])[:32])
        entry=dict(name=label,selection=part,policy=policy)
        obj=_replay(entry,Path.cwd())
        entry.update(plan=obj.header["id"],tasks=obj.header["total"])
        entries.append(entry)
        counts[label]=dict(stage=part["origin"]["stage"],source=part["origin"]["packet"],selection=part["sha256"],
                           candidate=part["candidate"],requests=entry["tasks"])
    order=packet.seal(dict(schema=RECALL,station=station,name="recall",spec=sha(spec),series=entries,**binding.settings(settings)))
    need(len(encode(order))+1<=MAX_ORDER,"Split large recall orders")
    manifest=dict(schema=fleet.EXPECTED,expected=[dict(station=station,plan=e["plan"]) for e in entries])
    fleet._assignments(manifest)
    return packet.seal(dict(schema=BATCH,spec=spec,series=counts,expected=manifest,productCalls=0,
                 orders={"recall":order["sha256"]},unassigned=[],requests=sum(e["tasks"] for e in entries))),{"recall":order}


def validate(order,station,expected=None):
    """Rebuild the entire order before admitting the first task."""
    with binding.scope(order):
        return _validate(order,station,expected)


def _validate(order,station,expected):
    fields(order,("schema","station","name","spec","series","sha256","edition"))
    need(order["schema"] in (ORDER,RECALL) and order["sha256"]==selection.digest(order) and
         (expected is None or expected==order["sha256"]) and station==order["station"]
         and fleet.OPAQUE.fullmatch(station) and LABEL.fullmatch(order["name"]) and HEX.fullmatch(order["spec"])
         and isinstance(order["series"],list) and 1<=len(order["series"])<=256,"Wrong series order or station")
    previous=0
    plans=set()
    selections=set()
    for entry in order["series"]:
        if order["schema"]==RECALL:
            fields(entry,("name","selection","policy","plan","tasks"))
            need(binding.pin(entry["policy"])==binding.pin(order),"Wrong recall edition")
            previous+=1
            ref=entry["selection"]["sha256"]
            need(order["name"]=="recall" and entry["name"]==f"s{previous:03}-recall" and
                 station==entry["policy"]["station"] and HEX.fullmatch(entry["plan"]) and
                 entry["plan"] not in plans and ref not in selections and type(entry["tasks"]) is int,
                 "Invalid recall order")
            need(_replay(entry,Path.cwd()).header["total"]==entry["tasks"],"Changed recall")
            selections.add(ref)
            plans.add(entry["plan"])
            continue
        fields(entry,("name","matrix","plan","tasks"))
        part=entry["matrix"]
        need(binding.pin(part["settings"])==binding.pin(order),"Wrong series edition")
        label=re.fullmatch(r"s([0-9]{3})-([a-z][a-z0-9-]{0,40})",entry["name"])
        need(label and previous<int(label[1])<=256 and part["name"]==order["name"] and part["plan"]==entry["plan"]
             and part["plan"] not in plans and type(entry["tasks"]) is int and entry["tasks"]==part["total"],
             "Invalid or repeated series")
        matrix.validate(part,station)
        previous=int(label[1])
        plans.add(entry["plan"])
    return dict(order=order["sha256"],station=station,series=len(plans),tasks=sum(e["tasks"] for e in order["series"]))


def _build(item,folder):
    if "selection" in item:
        return _replay(item,folder)
    opts=matrix.options(item["matrix"]["settings"])
    args=collect.arguments(["run",*opts,"--out",str(folder),"--expect-plan",item["plan"]])
    return collect.program(args)


def run(order,station,folder,*,expected=None,clock=Clock,installed=False,**limits):
    began=clock.monotonic()
    info=validate(order,station,expected)
    with binding.scope(order,execute=True,installed=installed):
        return _run(order,info,folder,clock,began,limits)


def _run(order,info,folder,clock,began,limits):
    if limits.get("max_seconds"):
        left=limits["max_seconds"]-(clock.monotonic()-began)
        if left<1:
            return dict(info,issued=0,returns=[],unvisitedSeries=info["series"],workloadScope="not-read",
                        exitCode=3,reason="invocation-limit")
        limits["max_seconds"]=int(left)
    return dispatch.run_series(order,info,folder,_build,clock=clock,**limits)


def publish(directory,bundle,orders):
    directory=Path(directory)
    need(not directory.exists() and not directory.is_symlink(),"Choose a new orders directory")
    directory.mkdir(parents=True,mode=0o700)
    for name,order in orders.items():
        packet.publish_new(directory/("order-"+name+".json"),encode(order)+b"\n")
    packet.publish_new(directory/"expected.json",encode(bundle["expected"])+b"\n")
    packet.publish_new(directory/"series.json",encode(bundle)+b"\n")


def _prior(path,info,entries):
    """Relate a read to one exact order. No paths or dates supplied by the prior state are used."""
    doc=packet._document(path)
    need(doc.get("schema")=="sherloq.series-state/1" and doc.get("scope")=="observed-prefix"
         and doc.get("sha256")==selection.digest(doc) and all(doc.get(k)==v for k,v in info.items())
         and type(doc["pauseRequested"]) is bool and len(doc["parts"])==len(entries),
         "Different programme or changed series status")
    for part,entry in zip(doc["parts"],entries,strict=True):
        need(all(part[k]==entry[k] for k in ("name","plan","tasks")) and type(part["pauseRequested"]) is bool,
             "Different series in previous status")
        if part.get("unopened") is True:
            need(not any(k in part for k in ("campaign","positions","events","openAttempts"))
                 and part["pending"]==part["tasks"],"Inconsistent unopened series")
    return doc


def _cursor(part):
    if not part or part.get("unopened") is True:
        return None
    # In early reports the position only survived on open attempts. These
    # reports are usable when the known heads account for every recorded event.
    steps=[{k:row[k] for k in ("step","events","head")} for row in part.get("positions",part["openAttempts"])]
    need(all(type(s["events"]) is int and s["events"]>0 for s in steps)
         and type(part["events"]) is int and sum(s["events"] for s in steps)==part["events"],
         "Incomplete previous positions. Take a new series status")
    return packet.seal(dict(schema="sherloq.recording-state/1",scope="observed-prefix",
                       plan=part["plan"],campaign=part["campaign"],steps=steps))


def observe(order,station,folder,*,expected=None,pause=False,since=None,positions=True):
    """Read an existing assignment without requiring its build to be installed.

    Never import its drivers, use paths from user input as actions or acquire
    the writer lock. Each verified prefix is sampled independently.
    """
    root=Path(folder).resolve(strict=True)
    marker=root/"assignment.json"
    need(marker.is_file() and not marker.is_symlink() and marker.stat().st_size<=1024,
         "Expected an existing station assignment")
    key=order["sha256"]
    entries=order["series"]
    need(order["schema"] in (ORDER,RECALL,dispatch.ORDER) and fleet.OPAQUE.fullmatch(station) and
         order["station"]==station and key==selection.digest(order) and
         (expected is None or expected==key) and isinstance(entries,list) and 1<=len(entries)<=256,
         "Different order or station")
    match=(r"station-[0-9]{2}-[0-9]{2,3}" if order["schema"]==dispatch.ORDER
           else r"s[0-9]{3}-[a-z][a-z0-9-]{0,40}")
    names=set()
    for entry in entries:
        name=entry["name"]
        need(re.fullmatch(match,name) and name not in names and HEX.fullmatch(entry["plan"]) and
             type(entry["tasks"]) is int and entry["tasks"]>0,"Invalid series identity")
        names.add(name)
    total=sum(e["tasks"] for e in entries)
    info=dict(order=key,station=station,series=len(entries),tasks=total)
    need(load(marker)==info,"Directory bound to a different order")
    flag=root/"pause"
    if pause:
        need(since is None,"Pause is not a status comparison")
        try:
            packet.publish_new(flag,encode({"pause":key})+b"\n")
        except FileExistsError:
            need(flag.is_file() and not flag.is_symlink() and flag.stat().st_size<=128 and
                 load(flag)=={"pause":key},"Different pause marker")
        return dict(info,pause="requested",productCalls=0)
    result=dict(info,schema="sherloq.series-state/1",scope="observed-prefix",productCalls=0,
                pauseRequested=flag.exists(),parts=[],pending=0,unopened=0,openAttempts=0,fragments=0)
    prior=_prior(since,info,entries) if since is not None else None
    changes=[]
    for index,entry in enumerate(entries):
        work=root/entry["name"]
        before=prior["parts"][index] if prior else None
        cursor=_cursor(before)
        reading=dispatch.series_prefix(work,entry,since=cursor)
        part=dict(name=entry["name"],plan=entry["plan"],tasks=entry["tasks"],
                  pauseRequested=(work/"pause").exists())
        if reading is not None:
            part.update(campaign=reading["campaign"],pending=reading["pending"],fragments=reading["fragments"],
                        events=sum(step["events"] for step in reading["steps"]),
                        openAttempts=[step for step in reading["steps"] if step.get("attempt") and not step.get("end")])
            if positions or prior:
                part["positions"]=[{k:step[k] for k in ("step","events","head")} for step in reading["steps"]]
            if reading["steps"]:
                latest=max(reading["steps"],key=lambda step:step["at"])
                part["last"]={k:latest[k] for k in ("at","step","last","case","record","reason") if k in latest}
            result["openAttempts"]+=len(part["openAttempts"])
            result["fragments"]+=reading["fragments"]
        else:
            part.update(unopened=True,pending=entry["tasks"])
            result["unopened"]+=1
        if before:
            change=dict(name=part["name"],events=0,pauseChanged=part["pauseRequested"]!=before["pauseRequested"])
            if cursor is not None:
                change.update(events=reading["since"]["events"],steps=reading["since"]["steps"])
                if part["fragments"]!=before["fragments"]:
                    change["fragmentsChanged"]=True
            elif reading is not None:
                change.update(opened=True,events=part["events"])
            if change["events"] or change["pauseChanged"] or change.get("opened") or change.get("fragmentsChanged"):
                changes.append(change)
        result["pending"]+=part["pending"]
        result["parts"].append(part)
    if prior:
        result["since"]=dict(sha256=prior["sha256"],events=sum(s["events"] for s in changes),
                            pauseChanged=prior["pauseRequested"]!=result["pauseRequested"],parts=changes)
    return packet.seal(result)


def main(argv=None):
    cli=argparse.ArgumentParser(description=__doc__,allow_abbrev=False)
    sub=cli.add_subparsers(dest="action",required=True)
    prep=sub.add_parser("prepare",allow_abbrev=False)
    prep.add_argument("spec",type=Path)
    prep.add_argument("--out",type=Path,required=True)
    prep.add_argument("--current",action="store_true",help="Pin the selected Web edition in each order")
    replay=sub.add_parser("recall",allow_abbrev=False)
    replay.add_argument("selections",nargs="+",type=Path)
    replay.add_argument("--out",type=Path,required=True)
    replay.add_argument("--station",required=True)
    replay.add_argument("--wave")
    version=replay.add_mutually_exclusive_group()
    version.add_argument("--current",action="store_true")
    version.add_argument("--edition",help="Registered edition SHA-256 for all selected requests")
    replay.add_argument("--target",choices=matrix.TARGETS)
    replay.add_argument("--gpu-launch",choices=("default","enabled"))
    replay.add_argument("--window",action="append")
    replay.add_argument("--timezone")
    replay.add_argument("--not-before")
    replay.add_argument("--until")
    for name in ("plan","run","status","pause"):
        cmd=sub.add_parser(name,allow_abbrev=False)
        cmd.add_argument("order",type=Path)
        cmd.add_argument("--station",required=True)
        cmd.add_argument("--expect-order")
        if name!="plan":
            cmd.add_argument("--out",type=Path,required=True)
        if name=="run":
            cmd.add_argument("--installed",action="store_true",help="Use the local development mount")
            collect.recording_limits(cmd)
        elif name=="status":
            cmd.add_argument("--since",type=Path,help="Verify prior series positions and report new journal events")
        elif name=="plan":
            cmd.add_argument("--list",action="store_true")
            cmd.add_argument("--panel-inputs",action="store_true",
                             help="List only required supplementary panel inputs, without opening images or models")
    args=cli.parse_args(argv)
    try:
        if args.action=="recall":
            files=args.selections
            need(len(files)<=256 and all(f.is_file() for f in files) and
                 sum(f.stat().st_size for f in files)<=MAX_ORDER,"Missing or oversized selections")
            options=dict(target=args.target,gpuLaunch=args.gpu_launch,windows=args.window,timezone=args.timezone,
                         notBefore=args.not_before,until=args.until)
            if args.current:
                options=binding.current(options)
            elif args.edition is not None:
                options["edition"]=args.edition
            doc,orders=recall([load(file) for file in files],args.station,wave=args.wave,
                              **{k:v for k,v in options.items() if v is not None})
            publish(args.out,doc,orders)
            collect.emit({k:v for k,v in doc.items() if k not in ("expected","spec")})
            return 0
        path=args.spec if args.action=="prepare" else args.order
        need(path.is_file() and path.stat().st_size<=MAX_ORDER,"Missing or oversized programme")
        if args.action=="prepare":
            spec=load(path)
            doc,orders=prepare(binding.current(spec) if args.current else spec)
            publish(args.out,doc,orders)
            result={k:v for k,v in doc.items() if k not in ("expected","spec")}
        else:
            order=load(path)
            if args.action in ("status","pause"):
                result=observe(order,args.station,args.out,expected=args.expect_order,pause=args.action=="pause",
                               since=getattr(args,"since",None))
            elif args.action=="plan":
                result=validate(order,args.station,args.expect_order)
                result["productCalls"]=0
                result["parts"]=[dict(name=e["name"],suite="targeted" if "selection" in e else e["matrix"]["settings"]["suite"],tasks=e["tasks"],
                                      plan=e["plan"]) for e in order["series"]]
                if args.list or args.panel_inputs:
                    from science.supply import Supply
                    supply=Supply()
                    with binding.scope(order):
                        for part,entry in zip(result["parts"],order["series"],strict=True):
                            program=_build(entry,Path.cwd())
                            if args.list:
                                part["requests"]={k:[j.request() for j in v.jobs] for k,v in program.plans.items()}
                            if args.panel_inputs:
                                supply.add(program.plans.values())
                    if args.panel_inputs:
                        result["panelInputs"]=supply.report()
                result.update(binding.settings(order))
            else:
                result=run(order,args.station,args.out,expected=args.expect_order,wait=args.wait,resume=args.resume,
                           installed=args.installed,
                           max_bytes=args.max_bytes or (args.max_space_mib and args.max_space_mib*2**20),
                           min_free_mib=args.min_free_mib,max_seconds=args.max_seconds,max_jobs=args.max_jobs)
        collect.emit(result)
        return result.get("exitCode",0)
    except fleet.ERRORS+(RuntimeError,subprocess.SubprocessError) as exc:
        print(str(exc) if isinstance(exc,Invalid) else type(exc).__name__,file=sys.stderr)
        return 1


if __name__=="__main__":
    sys.exit(main())
