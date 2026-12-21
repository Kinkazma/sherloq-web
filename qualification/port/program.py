"""One local page campaign across conditions, native photographs, demonstrations and ordinary synthetic jobs."""
from __future__ import annotations

from collections import Counter
from contextlib import contextmanager, ExitStack
from dataclasses import dataclass
import math
from pathlib import Path
import re
from uuid import uuid4

from lab import suite
from lab.calendar import Calendar
from lab.codec import file_sha, iso, json_equal, load, need, save, sha
from lab.journal import exclusive
from lab.report import publish, snapshot, verify
from lab.runtime import Clock, Fault, Stop
from plans import catalog
from . import Journal, PageCoordinator, Peer, PANEL, PANEL_HASH, prepare, signature
from .panels import suite_manifest


def compile_program(raw,positions=None):
    """Use exactly the existing suite grammar and task compilation, with a different transport identity."""
    header,base=suite.prepare(raw,suite_manifest(raw),positions=positions)
    plans={}
    for step in header["steps"]:
        key=step["id"]
        regular=base[key]
        live=prepare(regular.profile,photos=bool(regular.header["inputs"]))
        need(live.header["total"]==regular.header["total"] and
             live.header["rowsSha256"]==regular.header["rowsSha256"],"Page selection differs from the suite")
        plans[key]=live
        step["plan"]=live.fingerprint
    header.update(transport=dict(schema="sherloq.page-program/1",page=signature("none"),
                                 planner=file_sha(Path(__file__))))
    header["id"]=sha({k:v for k,v in header.items() if k!="id"})
    return header,plans


def panel_check():
    need(file_sha(PANEL)==PANEL_HASH and PANEL.resolve()==PANEL,"Unapproved photo manifest")
    for item in load(PANEL)["samples"]:
        source,=item["files"]
        file=PANEL.parent/source["path"]
        need(file==file.resolve() and file.is_file() and file.stat().st_size<=1024**2
             and file_sha(file)==source["sha256"],"Packaged photo input changed")


@contextmanager
def local_page(state,target,inputs,*,gpu_launch=None,peer_type=Peer):
    need(inputs is None and target==state.plan.profile["target"],"Wrong page identity")
    if state.plan.header["inputs"]==PANEL_HASH:
        try:
            panel_check()
        except (OSError,ValueError,TypeError,KeyError) as err:
            raise Fault("HARNESS_ERROR","panel-unavailable") from err
    with ExitStack() as stack:
        peer=peer_type(target,"none",gpu_launch,state,stack)
        state.agent=peer
        try:
            yield peer
        finally:
            state.agent=None
            peer.close()
            if peer.unconfirmed or peer.returncode==74 or state.outstanding:
                raise Fault("HARNESS_ERROR","unconfirmed-page-link")


@dataclass(frozen=True)
class Opening:
    step: str
    start: float
    end: float
    latest: float


def opportunity(key,plan,prior,now,seconds,*,collection=False):
    """Minimum admission, not a prediction of runtime or a guarantee of success."""
    pending={r["request"]["id"]:r for r in prior.get("records",[])}
    left=[j.budget if collection else max(0,j.budget-pending.get(j.id,{}).get("spentSeconds",0))
          for j in plan.jobs if not j.blocked() and pending.get(j.id,{}).get("result") is None]
    if not left:
        # The queue still needs to record explicit exclusions, without opening a browser.
        return Opening(key,now,now,now)
    limits=plan.profile["limits"]
    duration=min(left)+limits["startupSeconds"]+limits["reserveSeconds"]
    slot=Calendar(plan.profile["schedule"]).next(now,duration)
    if not slot:
        return None
    end=min(slot.end,now+seconds)
    start=max(now,slot.start)
    # Keep the civil closing time for priority even when two steps share a
    # shorter invocation ceiling. Only the admission deadline is clipped.
    return Opening(key,start,slot.end,end-duration) if start+duration<=end else None


def choose(openings,now,wait):
    """Bound a long stage so it cannot consume a shorter upcoming window."""
    active=[x for x in openings if x.start<=now]
    if not active:
        return None,min((x.start for x in openings),default=math.inf),math.inf
    # Two stages may have the same closing time but different latest starts.
    # Keep declaration order only for completely interchangeable deadlines.
    def priority(item):
        return (item.end,item.latest)
    selection=min(active,key=priority)
    contenders=[x for x in openings if x.start>now and priority(x)<priority(selection)]
    wake=min((x.start for x in contenders),default=math.inf)
    release=min((x.latest for x in contenders),default=math.inf) if wait else math.inf
    return selection,wake,release


def state_for(root,campaign,header,step,plan,reports,clock=Clock):
    key=step["id"]
    folder=root/"steps"/key
    need(folder.resolve()==folder and not (folder/"pause").exists(),"Pause a campaign at its root")
    jobs,scope=plan.shard(1,1)
    scope["parent"]=suite._parent(header,step,reports,campaign)
    return Journal(folder,plan,scope,jobs,clock=clock.wall,
                   witness=reports[key]["summary"] if key in reports else None)


def _publish(state):
    if (not state.pending() and not state.shutdown_failed and
            any("closed" not in s for s in state.device_samples)):
        state.append("shutdown-error",error={"stage":"shutdown","code":"shutdown-unconfirmed"})
        state.append("stop",reason="shutdown-failed")
    return publish(state)


class Program:
    def __init__(self,root,raw,*,positions=None,clock=Clock,launch=local_page):
        self.root=Path(root).resolve()
        need(not suite.enclosing(self.root),"Choose a separate campaign directory")
        self.raw=raw
        self.positions=positions or {}
        self.header,self.plans=compile_program(raw,self.positions)
        self.clock=clock
        self.stop=Stop(self.root)
        self.launch=launch
        self.inventory=catalog.inventory()
        self.steps={s["id"]:s for s in self.header["steps"]}

    def state(self,key):
        return state_for(self.root,self.campaign,self.header,self.steps[key],self.plans[key],
                         self.reports,self.clock)

    def publish(self):
        return suite.write_summary(self.root,self.header,self.reports,self.campaign)

    def restore(self):
        root=self.root
        path=root/"plan.json"
        if path.exists():
            previous=load(path)
            self.campaign=previous["campaign"]
            need(json_equal(previous["plan"],self.header) and isinstance(self.campaign,str)
                 and re.fullmatch(r"[a-f0-9]{32}",self.campaign),"Changed page campaign or runner")
        else:
            need(not any(p.name!="owner.lock" for p in root.iterdir()),"Choose a fresh campaign directory")
            self.campaign=uuid4().hex
            save(path,dict(plan=self.header,campaign=self.campaign))
        self.reports={}
        if (root/"suite.json").is_file():
            last=load(root/"suite.json")
            summary=suite.verify_bundle(last)
            need(json_equal(last["plan"],self.header) and summary["campaign"]==self.campaign,
                 "Campaign witness changed")
            self.reports.update(last["reports"])
        else:
            need(not (root/"summary.json").exists(),"Missing campaign witness")
        for key in self.steps:
            path=root/"steps"/key
            if not (path/"plan.json").is_file():
                need(key not in self.reports and not (path/"events.jsonl").exists(),"Lost step journal")
                continue
            with self.state(key).writer() as state:
                if not state.seq:
                    continue
                need(all(self.reports[p]["summary"]["exitCode"]==0 for p in self.steps[key]["after"]),
                     "Unmet prerequisite")
                if state.active or state.outstanding and not state.shutdown_failed or not state.reason:
                    runner=PageCoordinator(state,self.inventory,clock=self.clock)
                    runner._recover()
                    state.append("stop",reason="shutdown-failed" if state.shutdown_failed else
                                 "pause" if state.pending() else "finished")
                # A crash can leave the journal ahead of either published file.
                if (not state.pending() and not state.shutdown_failed and
                        any("closed" not in s for s in state.device_samples)):
                    _publish(state)
                value=snapshot(state)
                verify(value)
                if (any(not (path/name).is_file() for name in ("diagnostic.json","summary.json","bilan.md")) or
                        not json_equal(load(path/"diagnostic.json"),value) or
                        not json_equal(load(path/"summary.json"),value["summary"])):
                    _publish(state)
                    value=snapshot(state)
                self.reports[key]=value
        return suite.summary(self.header,self.reports,self.campaign)

    coordinator = PageCoordinator
    flush = staticmethod(_publish)

    def recorded(self,state,code):
        record=snapshot(state)
        need(verify(record)["exitCode"]==code,"Page result disagrees with supervisor")
        return record

    def execute(self,*,wait=False,resume=False,max_jobs=0,max_seconds=0,expected=None,notify=None):
        need(expected is None or expected==self.header["id"],"Unexpected campaign identity")
        need(all(type(v) is int and v>=0 for v in (max_jobs,max_seconds)),"Invalid run limit")
        clock=self.clock
        end=clock.monotonic()+(max_seconds or math.inf)
        with exclusive(self.root),self.stop.signals():
            space=getattr(self,"space",None)
            if space:
                space.start()
            current=self.restore()
            if resume and self.stop.path.exists():
                need(not self.stop.path.is_symlink() and load(self.stop.path)=={"pause":self.header["id"]},
                     "Unrecognized pause marker")
                self.stop.path.unlink()
            deferred,limits,issued,final={}, {}, Counter(),set()
            while not self.stop() and clock.monotonic()<end and (not max_jobs or sum(issued.values())<max_jobs):
                if space and current.get("pending",1) and (reason:=space.reason()):
                    return dict(plan=self.header["id"],exitCode=3,reason=reason)
                now,mono=clock.wall(),clock.monotonic()
                possible=[]
                unfit=[]
                for key,step in self.steps.items():
                    info=current["steps"][key]
                    if (key in final or key in self.reports and (not info["pending"] or
                            info.get("reason")=="shutdown-failed") or
                            any(current["steps"][p].get("exitCode")!=0 for p in step["after"])):
                        continue
                    plan=self.plans[key]
                    bounds=plan.profile["limits"]
                    if bounds["maxCases"] and issued[key]>=bounds["maxCases"]:
                        continue
                    expiry=min(end,limits.get(key,mono+(bounds["stopAfterSeconds"] or math.inf)))
                    item=opportunity(key,plan,self.reports.get(key,{}),now,max(0,expiry-mono),
                                     collection=self.coordinator.collection)
                    if item and deferred.get(key,0)<=now:
                        possible.append(item)
                    elif not item:
                        unfit.append(key)
                active,wake,release=choose(possible,now,wait)
                if not active:
                    if wait and wake<math.inf:
                        if notify:
                            notify(dict(waitingFor=iso(wake)))
                        self.publish()
                        while not self.stop() and clock.wall()<wake and clock.monotonic()<end:
                            if space and (reason:=space.reason()):
                                return dict(plan=self.header["id"],exitCode=3,reason=reason)
                            clock.wait(max(0,min(1,wake-clock.wall(),end-clock.monotonic())))
                        continue
                    # For a short invocation or expired window let the normal
                    # coordinator publish the specific reason, without work.
                    if unfit:
                        key=unfit[0]
                    else:
                        break
                else:
                    key=active.step
                settings=self.plans[key].profile["limits"]
                limits.setdefault(key,min(end,mono+(settings["stopAfterSeconds"] or math.inf)))
                allowance=min(max_jobs-sum(issued.values()) if max_jobs else math.inf,
                              settings["maxCases"]-issued[key] if settings["maxCases"] else math.inf)
                if notify:
                    notify(dict(step=key,transport="page"))
                stage=self.state(key)
                stage.space=space
                with stage.writer() as state:
                    def browser(*args,**kw):
                        return self.launch(state,*args,**kw)
                    runner=self.coordinator(state,self.inventory,launch=browser,clock=clock,stop=self.stop,
                                           deadline=limits[key],max_jobs=allowance,publish=self.flush,
                                           notify=notify,yield_at=wake,release_by=release)
                    code=runner.run()
                    issued[key]+=runner.issued
                    if state.reason in ("disk-guard","space-limit"):
                        return dict(plan=self.header["id"],exitCode=3,reason=state.reason,step=key)
                    self.reports[key]=self.recorded(state,code)
                    if state.reason=="priority-window":
                        deferred[key]=wake
                    elif not (wait and state.reason in ("outside-window","window-closed") and
                              active and state.pending()):
                        final.add(key)
                current=self.publish()
                if state.reason in ("pause","signal"):
                    break
            return self.publish()
