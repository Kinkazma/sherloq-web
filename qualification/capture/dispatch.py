"""Convert a capacity forecast into private, executable orders. Never contact another machine."""
from __future__ import annotations

import argparse
from collections import Counter
import math
import os
from pathlib import Path
import re
import sys

from bench import positive,read_profile
from lab.codec import HEX,Invalid,encode,fields,load,need,sha
from lab.evidence import gpu_capable
from lab.journal import exclusive
from lab.plan import CAPABILITIES
from lab.runtime import Clock,Stop
from port.program import opportunity
from ledger.fleet import plan as allocate
from . import bounds,fleet,packet,measures
from .selection import digest
from .space import Space,contents
from .station import Collection

ORDER="sherloq.recording-order/1"
BATCH="sherloq.recording-orders/1"


def survey(doc,step):
    """Carry over only measured capability hints from this browser and launch mode."""
    packet.verify(doc)
    need(step in doc["stages"],"Unknown survey step")
    all_sessions=measures.sessions(doc["stages"][step])
    need(all_sessions and len({v["deviceId"] for v in all_sessions.values()})==1,
         "Choose an observed step with a single capability profile")
    d=next(iter(all_sessions.values()))["device"]
    h=d["hardware"]
    capabilities=[c for c in CAPABILITIES if (gpu_capable(h) if c=="hardwareWebGPU" else h.get(c) is True)]
    return dict(target=d["target"],gpuLaunch=h.get("gpuLaunch") or "default",capabilities=capabilities,
                device=d["id"],source=doc["sha256"],threads=h.get("threads") or 0,
                bufferMiB=int(((h.get("limits") or {}).get("maxBufferSize") or 0)//2**20))


def prepare(profile,rules,*,all_clones=False):
    """The capacity plan and executable plan have different driver fingerprints."""
    base=allocate(profile,rules,all_clones=all_clones)
    tickets={}
    expected=[]
    lanes=Counter()
    for lane in base["lanes"]:
        station=lane["destination"]
        lanes[station]+=1
        obj=Collection(Path.cwd(),lane["suite"],station=station)
        need(obj.header["total"]==lane["tasks"],"Workload changed during translation")
        ticket=dict(name=lane["id"],plan=obj.header["id"],suite=lane["suite"],tasks=lane["tasks"])
        tickets.setdefault(station,[]).append(ticket)
        expected.append(dict(station=station,plan=obj.header["id"]))
    manifest=dict(schema=fleet.EXPECTED,expected=expected)
    if expected:
        fleet._assignments(manifest)
    need(len(expected)==base["summary"]["bundles"],"Lost assignment")
    work={station:packet.seal(dict(schema=ORDER,station=station,allocation=base["sha256"],series=rows))
          for station,rows in tickets.items()}
    return packet.seal(dict(schema=BATCH,allocation=base,expected=manifest,
                            orders={k:v["sha256"] for k,v in work.items()})),work


def publish(directory,bundle,orders):
    directory=Path(directory)
    need(not directory.exists() and not directory.is_symlink(),"Choose a new orders directory")
    directory.mkdir(parents=True,mode=0o700)
    for station,data in orders.items():
        packet.publish_new(directory/(station+".json"),encode(data)+b"\n")
    packet.publish_new(directory/"expected.json",encode(bundle["expected"])+b"\n")
    packet.publish_new(directory/"allocation.json",encode(bundle)+b"\n")


def validate(order,station,*,expected=None):
    fields(order,("schema","station","allocation","series","sha256"))
    need(order["schema"]==ORDER and digest(order)==order["sha256"] and
         (not expected or expected==order["sha256"]) and station==order["station"]
         and fleet.OPAQUE.fullmatch(station) and HEX.fullmatch(order["allocation"]),"Wrong station or order")
    seen=set()
    entries=order["series"]
    need(isinstance(entries,list) and 1<=len(entries)<=256,"Bad series count")
    for item in entries:
        fields(item,("name","suite","plan","tasks"))
        name=item["name"]
        need(re.fullmatch("station-[0-9]{2}-[0-9]{2,3}",name) and name not in seen and
             item["suite"]["name"]==name and HEX.fullmatch(item["plan"]),"Wrong series identifier")
        seen.add(name)
        for step in item["suite"]["steps"]:
            spec=step["profile"]
            need(spec["rotation"]["station"]==station and spec["schedule"].get("notBefore")
                 and spec["schedule"].get("until"),"Unbound or unbounded order")
        job=Collection(Path.cwd(),item["suite"],station=station)
        need(job.header["id"]==item["plan"] and job.header["total"]==item["tasks"],
             "This order requires a different driver, assets or selection")
    return dict(order=order["sha256"],station=station,series=len(entries),tasks=sum(t["tasks"] for t in entries))


def execute(order,station,directory,*,wait=False,resume=False,max_jobs=0,max_seconds=0,
            max_bytes=None,min_free_mib=None,expected=None,clock=Clock,launch=None):
    """One local call for all the station's series. Completed series remain idempotent."""
    info=validate(order,station,expected=expected)
    kwargs=dict(station=station,clock=clock)
    if launch is not None:
        kwargs["launch"]=launch
    return run_series(order,info,directory,lambda item,folder:Collection(folder,item["suite"],**kwargs),
                      wait=wait,resume=resume,max_jobs=max_jobs,max_seconds=max_seconds,
                      max_bytes=max_bytes,min_free_mib=min_free_mib,clock=clock)


def next_opening(program,result,clock,expiry):
    """Look past blocked dependants. Only a future slot justifies waiting."""
    now=clock.wall()
    remaining=expiry-clock.monotonic()
    possible=[]
    for key,step in program.steps.items():
        if not result["steps"][key]["pending"] or any(result["steps"][k]["exitCode"] for k in step["after"]):
            continue
        when=opportunity(key,program.plans[key],program.reports.get(key,{}),now,remaining,collection=True)
        if when and when.start>now:
            possible.append(when.start)
    return min(possible,default=None)


class AssignmentStop(Stop):
    """Keep local signal semantics. A file pause affects admission only."""
    def __init__(self,folder,parent):
        super().__init__(folder)
        self.parent=parent

    def __call__(self):
        return super().__call__() or self.parent.exists()


def series_prefix(work,entry,*,since=None):
    """Read one existing prefix without issuing work, even in a paused assignment."""
    need(not work.is_symlink() and (not work.exists() or work.is_dir()),"Unexpected series path")
    orders=work/"orders.json"
    need(not orders.is_symlink(),"Unexpected request manifest link")
    if orders.is_file():
        reading=packet.status(work,expected=entry["plan"],since=since)
        need(reading["requested"]==entry["tasks"],"Different series size")
        return reading
    need(since is None and not orders.exists() and not (work/"steps").exists() and not (work/"progress.json").exists(),
         "Lost series journal")
    return None


def remaining_work(entries,root,results,following=None):
    """Invocation receipts are not the full set of already opened series."""
    pending={}
    unopened=0
    for entry in entries:
        name=entry["name"]
        if name in results:
            count=results[name]["pending"]
        else:
            prefix=series_prefix(root/name,entry)
            if prefix is None:
                unopened+=1
                count=entry["tasks"]
            else:
                count=prefix["pending"]
        if count:
            pending[name]=count
    state=dict(workloadScope="recorded-prefix",unvisitedSeries=len(entries)-len(results),
               unopenedSeries=unopened,pendingSeries=len(pending),pending=sum(pending.values()))
    if pending:
        state["firstPendingSeries"]=next(iter(pending))
    if following in pending:
        state["nextSeries"]=following
    return state


def run_series(order,info,directory,build,*,wait=False,resume=False,max_jobs=0,max_seconds=0,
               max_bytes=None,min_free_mib=None,clock=Clock):
    """Run a previously validated local order under a common lock and optional budgets."""
    need(max_bytes is None or type(max_bytes) is int and 0<max_bytes<=bounds.MAX_BYTES,
         "Invalid assignment budget")
    need(min_free_mib is None or type(min_free_mib) is int and 0<=min_free_mib<=bounds.MAX_MIB,
         "Invalid volume reserve")
    root=Path(directory).resolve()
    limited=max_bytes is not None or min_free_mib is not None
    space=Space(root,max_bytes,None if min_free_mib is None else min_free_mib*2**20)
    expiry=clock.monotonic()+(max_seconds or math.inf)
    results={}
    code=0
    issued=0

    def summary(reason=None,unrecorded=None,*,following=None):
        returns=[results[e["name"]] for e in order["series"] if e["name"] in results]
        codes={row["exitCode"] for row in returns}|{code}
        state=dict(info,issued=issued,returns=returns,
                   exitCode=1 if 1 in codes else 3 if reason or 3 in codes else 0)
        state.update(remaining_work(order["series"],root,results,following))
        if limited:
            used=contents(root)
            state["space"]=dict(maxBytes=max_bytes,minFreeMiB=min_free_mib,usedBytes=used,
                                remainingBytes=None if max_bytes is None else max(0,max_bytes-used))
            if max_bytes is not None and used>max_bytes:
                reason=reason or "space-limit"
                state["exitCode"]=state["exitCode"] or 3
        if reason:
            state["reason"]=reason
        if unrecorded:
            state["deferredReturn"]=dict(name=unrecorded,error="no-recording-yet")
        return state

    root.mkdir(exist_ok=True,parents=True,mode=0o700)
    need(not (root/"owner.lock").is_symlink(),"Unexpected assignment lock")
    with exclusive(root):
        if limited:
            space.used=contents(root)
        marker=root/"assignment.json"
        if marker.is_file():
            need(not marker.is_symlink() and load(marker)==info,"Another order is already bound to this folder")
        else:
            need(not any(p.name!="owner.lock" for p in root.iterdir()),"Choose an empty station directory")
            raw=encode(info)+b"\n"
            reason="space-limit" if not space.has(len(raw)) else (
                "disk-guard" if not space.disk(amount=len(raw)) else None)
            if reason:
                return summary(reason,order["series"][0]["name"])
            packet.publish_new(marker,raw)
            space.used+=len(raw)
        pause=root/"pause"
        if pause.exists() or pause.is_symlink():
            need(not pause.is_symlink() and pause.is_file() and pause.stat().st_size<=128 and
                 load(pause)=={"pause":info["order"]},"Unrecognized assignment pause")
            if not resume:
                return summary("pause")
            pause.unlink()
            if limited:
                space.used=contents(root)
        # A long future slot must not postpone a shorter independent series
        # that could run right now. Preserve declaration order within a pass.
        agenda=[(-math.inf,i,item) for i,item in enumerate(order["series"])]
        while agenda:
            agenda.sort(key=lambda t:(t[0],t[1]))
            wake,index,item=agenda.pop(0)
            if pause.exists():
                return summary("pause",following=item["name"])
            if max_jobs and issued>=max_jobs:
                return summary("case-limit",following=item["name"])
            if expiry-clock.monotonic()<1:
                return summary("invocation-limit",following=item["name"])
            if wake>clock.wall():
                stop=Stop(root)
                with stop.signals():
                    while clock.wall()<wake:
                        if stop() or (root/item["name"]/"pause").exists():
                            return summary("signal" if stop.signalled else "pause",following=item["name"])
                        if limited and not space.disk():
                            return summary("disk-guard",following=item["name"])
                        left=expiry-clock.monotonic()
                        if left<1:
                            return summary("invocation-limit",following=item["name"])
                        clock.wait(max(0,min(1,wake-clock.wall(),left)))
                    if stop():
                        return summary("signal" if stop.signalled else "pause",following=item["name"])
            folder=root/item["name"]
            need(folder.resolve()==folder and not (root/"returns").is_symlink(),"Unexpected work directory link")
            program=build(item,folder)
            program.stop=AssignmentStop(folder,pause)
            need(program.header["id"]==item["plan"] and program.header["total"]==item["tasks"],
                 "Changed local series")
            orders=folder/"orders.json"
            # A stop between plan.json and orders.json has no recoverable requests yet.
            need(orders.is_file() or not ((folder/"steps").exists() or (folder/"progress.json").exists()),
                 "Lost request manifest")
            allowance=None
            if max_bytes is not None:
                # Space.start will count the active folder again under its own lock.
                outside=space.used-(contents(folder) if folder.exists() else 0)
                allowance=max_bytes-outside
                if os.name=="nt":
                    # The step locks are created after Space.start. Windows locks one byte.
                    locks=[folder/"steps"/name/"owner.lock" for name in program.steps]
                    allowance-=sum(not p.exists() or not p.stat().st_size for p in locks)
                if space.used>max_bytes or allowance<=0:
                    return summary("space-limit",None if orders.exists() else item["name"])
            prior=packet.recover(folder,expected=item["plan"]) if orders.is_file() else None
            before=0 if not prior else sum(e["kind"]=="start" for v in prior["stages"].values() for e in v["events"])
            del prior
            seconds=expiry-clock.monotonic()
            if seconds<1:
                return summary("invocation-limit",following=item["name"])
            result=program.execute(expected=item["plan"],max_jobs=max_jobs-issued if max_jobs else 0,
                    max_bytes=allowance,min_free_mib=min_free_mib,
                    wait=False,resume=resume and wake==-math.inf,max_seconds=math.floor(seconds) if max_seconds else 0)
            if result.get("reason") in ("space-limit","disk-guard") and not orders.is_file():
                if result["exitCode"]==1:
                    code=1
                return summary(result["reason"],item["name"])
            doc=packet.collect(program)
            name=item["name"]+"-"+doc["sha256"][:20]+".json.gz"
            path=root/"returns"/name
            if max_bytes is not None:
                space.used=outside+contents(folder)
                result["space"]["remainingBytes"]=max(0,max_bytes-space.used)
                existing=path.exists()
            report=packet.finish(doc,result,path)
            if max_bytes is not None and not existing and "packet" in report:
                space.used+=report["packet"]["bytes"]
            current=report["exitCode"]
            issued+=report["attempts"]-before
            results[item["name"]]=dict(name=item["name"],**{k:report[k] for k in ("file","packet","exitCode",
                          "pending","attempts","campaign","reason","deferredReturn") if k in report})
            del doc
            if report.get("reason") in ("space-limit","disk-guard") or "deferredReturn" in report:
                return summary(report.get("reason") or "deferred-return")
            if program.stop():
                if current or agenda:
                    return summary("signal" if program.stop.signalled else "pause")
                return summary()
            # Slots in the following series have separate civil windows. Do not lose a
            # live one because a previous series missed its own latest admissible start.
            due={s["reason"] for s in result["steps"].values() if s["pending"] or s["exitCode"]}
            if current and max_jobs and issued>=max_jobs:
                return summary("case-limit",following=item["name"])
            if current and (not due or not due <= {"unissued","outside-window","schedule-expired","window-closed",
                        "no-fitting-window","priority-window","invocation-limit"}):
                break
            if current==3 and wait:
                opening=next_opening(program,result,clock,expiry)
                if opening is not None:
                    agenda.append((opening,index,item))
        return summary()


def reconcile(bundle,paths):
    """Account for work never assigned separately from lost or incomplete returns."""
    need(bundle["schema"]==BATCH and digest(bundle)==bundle["sha256"],"Changed dispatch bundle")
    base=bundle["allocation"]
    need(base["sha256"]==digest(base),"Changed allocation")
    summary=base["summary"]
    if bundle["expected"]["expected"]:
        audit=fleet.inventory(bundle["expected"],paths)
        code=audit["summary"]["exitCode"]
    else:
        need(not paths,"No order was issued")
        audit=None
        code=3
    return packet.seal(dict(schema="sherloq.recording-rollcall/1",batch=bundle["sha256"],
          unassigned=summary["unassigned"],imperatives=base["unscheduledImperatives"],
          returns=audit,exitCode=3 if not code and summary["unassigned"] else code))


def main(argv=None):
    parser=argparse.ArgumentParser(description=__doc__,allow_abbrev=False)
    sub=parser.add_subparsers(dest="action",required=True)
    p=sub.add_parser("survey")
    p.add_argument("file",type=Path)
    p.add_argument("--step",required=True)
    p=sub.add_parser("prepare")
    p.add_argument("profile")
    p.add_argument("rules",type=Path)
    p.add_argument("--out",type=Path,required=True)
    p.add_argument("--all-clones",action="store_true")
    for name in ("plan","run"):
        p=sub.add_parser(name)
        p.add_argument("order",type=Path)
        p.add_argument("--station",required=True)
        p.add_argument("--expect-order")
        if name=="run":
            p.add_argument("--out",type=Path,required=True)
            p.add_argument("--max-seconds",type=positive,default=0)
            p.add_argument("--max-jobs",type=positive,default=0)
            limits=p.add_mutually_exclusive_group()
            limits.add_argument("--max-bytes",type=bounds.bytes_limit,help="Limit the whole assignment and all returns")
            limits.add_argument("--max-space-mib",type=bounds.mib_limit,help="Same limit in MiB")
            p.add_argument("--min-free-mib",type=bounds.mib_floor,help="Volume reserve in MiB, 0 to omit the profile reserve")
            p.add_argument("--wait",action="store_true")
            p.add_argument("--resume",action="store_true")
    p=sub.add_parser("check")
    p.add_argument("bundle",type=Path)
    p.add_argument("returns",type=Path,nargs="*")
    a=parser.parse_args(argv)
    try:
        if a.action=="survey":
            result=survey(packet.read(a.file),a.step)
        elif a.action=="prepare":
            doc,orders=prepare(read_profile(a.profile),load(a.rules),all_clones=a.all_clones)
            publish(a.out,doc,orders)
            result=dict(doc["allocation"]["summary"],orders=doc["orders"],batch=doc["sha256"])
        elif a.action=="plan":
            result=validate(load(a.order),a.station,expected=a.expect_order)
        elif a.action=="run":
            result=execute(load(a.order),a.station,a.out,expected=a.expect_order,wait=a.wait,resume=a.resume,
                           max_bytes=a.max_bytes or (a.max_space_mib and a.max_space_mib*2**20),
                           min_free_mib=a.min_free_mib,
                           max_seconds=a.max_seconds,max_jobs=a.max_jobs)
        else:
            result=reconcile(load(a.bundle),a.returns)
        print(encode(result).decode())
        return result.get("exitCode",0)
    except fleet.ERRORS+(RuntimeError,) as error:
        print(str(error) if isinstance(error,Invalid) else type(error).__name__,file=sys.stderr)
        return 1


if __name__=="__main__":
    sys.exit(main())
