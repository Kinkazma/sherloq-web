"""One autonomous page programme. Preserve facts even when the last answer is absent."""
from __future__ import annotations

from collections import Counter
import re
import threading
from uuid import uuid4

from lab.codec import HEX, ROOT, file_sha, json_equal, load, need, save, sha, encode
from lab.supervisor import INFRASTRUCTURE_STOPS
from lab.runtime import Watch
from port import PageCoordinator
from port.program import Program
from .tracking import Tracking

SCHEMA="sherloq.recording/1"


def driver():
    # A new reader on the receiving side never invalidates a field recording.
    return sha({p:file_sha(ROOT/"capture"/p) for p in ("station.py","selection.py","fragments.py","space.py","tracking.py","document_parts.py")})


def declaration(plans):
    """Keep enough information for a text-only recovery even if the build is no longer installed."""
    spec={}
    for key,plan in plans.items():
        jobs,shard=plan.shard(1,1)
        spec[key]=dict(plan=plan.header,shard=shard,requests=[j.request() for j in jobs])
    return spec


class Activity(Watch):
    """Observe a running job. An admission estimate or silence cannot revoke it.

    The supervisor owns this clock, separate from the page event loop.  A pulse
    written here is *never* a browser heartbeat. Intervals describe when we
    record a sample, not when we infer a failure or cancel anything.
    """
    def __init__(self,clock,cutoff,record):
        super().__init__(clock,None,None,None,cutoff)
        self.owner=threading.get_ident()
        self.record=record
        self.next=15
        self.messages=self.beats=self.samples=0
        self.mark=self.began
        self.last_beat=None
        self.closed=False
        self.longest=0
        self.checkpoint=None
        self.transport={}
        self.next_gap=1
        self.tracking=Tracking()

    def transport_progress(self,detail,*,elapsed=None):
        # Cumulative counters sent after a connection has recovered. Keep the
        # largest observed values. A repeated message is not a new loss.
        for key in ("heartbeatMisses","progressMisses","deferredOmitted"):
            n=detail.get(key)
            if type(n) is int and self.transport.get(key,0)<n<=2**53-1:
                self.transport[key]=n
        count=sum(self.transport.values())
        if count>=self.next_gap:
            self.next_gap=count*2
            # A gap and a phase transition may belong to one incoming message.
            # Stamp both at receipt, even when the first journal write takes time.
            self.record(self,self.elapsed() if elapsed is None else elapsed)

    def facts(self):
        now=self.clock.monotonic()
        age=lambda t:round(max(0,now-t),3) if t is not None else None
        return dict(messages=self.messages,heartbeats=self.beats,receipts=len(self.units),
                    sinceMessage=age(self.contact) if self.messages else None,
                    sinceHeartbeat=age(self.last_beat),sinceMarker=age(self.mark),
                    sinceReceipt=age(self.checkpoint),
                    longestGap=round(max(self.longest,now-self.contact),3),
                    admissionClosed=self.closed,clockSamples=self.samples,**self.transport,
                    tracking=self.tracking.snapshot(),advances=self.tracking.advances,
                    uiAdvances=self.tracking.ui_advances)

    def left(self):
        # _cutoff still raises on an explicit cancellation or disk incident.
        # A closed window prevents admission of the next job only.
        left=self.cutoff()
        if threading.get_ident()==self.owner:
            elapsed=self.elapsed()
            boundary=left<=0 and not self.closed
            self.closed |= left<=0
            if boundary or elapsed>=self.next:
                self.samples+=1
                self.tracking.signal="clock"
                self.record(self,elapsed)
                if elapsed>=self.next:
                    self.next=max(self.next*2,elapsed+15)
        return float("inf")

    def touch(self,phase,receipt=None):
        self.left()
        now=self.clock.monotonic()
        self.longest=max(self.longest,now-self.contact)
        self.messages+=1
        if phase=="heartbeat":
            self.beats+=1
            self.last_beat=now
        elif phase!=self.phase:
            self.mark=now
        if receipt and receipt not in self.units:
            self.mark=self.checkpoint=now
            self.tracking.observe({},"complete",None,self.elapsed())
        super().touch(phase,receipt)


class Recorder(PageCoordinator):
    collection=True

    def _watch(self,remaining):
        # The queue still uses remaining to decide what may reasonably fit.
        self.activity=Activity(self.clock,self._cutoff,self._clock_sample)
        return self.activity

    def _clock_sample(self,watch,elapsed):
        active=self.state.active
        self.state.append("pulse",job=active["job"],attempt=active["attempt"],phase=watch.phase,
                          elapsed=elapsed,progress=dict(activity=watch.facts()))

    def _disk_ok(self):
        guard=getattr(self.state,"space",None)
        if guard and guard.floor is not None:
            return guard.disk()
        return super()._disk_ok()

    def _reason(self):
        reason=super()._reason()
        guard=getattr(self.state,"space",None)
        if reason or not guard:
            return reason
        if not guard.has(guard.trailer+guard.admission):
            return "space-limit"
        return None

    def _progress(self,job,attempt,watch,detail,current):
        # Durable transition markers are especially useful for a lost renderer.
        elapsed=watch.elapsed()
        state=self.state
        mode=detail.get("requested")
        if "documentPart" in detail:
            need(self.profile.get("schema")=="sherloq.observer/1" and
                 job.row["params"].get("scenario")=="private-batch" and
                 detail.get("phase")=="document-part" and mode in job.modes, "Unexpected document part")
            # These are durable evidence, not sampled UI progress.
            state.append("pulse",job=job.id,attempt=attempt,phase="document-part",elapsed=elapsed,
                         requested=mode,progress={"documentPart":detail["documentPart"]})
            return
        if mode not in job.modes:
            mode=None
        if mode:
            self.mode=mode
        if getattr(self,"progress_attempt",None)!=attempt:
            self.progress_attempt=attempt
            self.mode=mode
            self.previous=None
            self.notices=None
            self.transitions=0
            self.samples=0
            self.v3_marks=0
        prior=watch.tracking.last_v3
        observed=watch.tracking.observe(detail,watch.phase,self.mode,elapsed)
        watch.transport_progress(detail,elapsed=elapsed)
        data={k:v for k,v in detail.items() if k in ("index","completed","total","images","importMs","batchMs","inputMs",
                                                    "fraction","panel","computed","presented","slot","pending",
                                                    "groupSlot","groupAttempt","attempt","seriesSlot")
              and type(v) in (int,float) and 0<=v<=2**53}
        v3=watch.tracking.last_v3
        important=False
        if v3 is not prior:
            data.update({k:v3[k] for k in ("v3Slot","v3Step","rowsDone","restoredUnits")})
            # Keep sparse recovery milestones even after many ordinary stages.
            same=prior and (prior["v3Slot"],prior["requested"])==(v3["v3Slot"],self.mode)
            if self.v3_marks<16:
                previous=prior["restoredUnits"] if same else 0
                edge=v3["v3Step"]!="work" and (not same or any(
                    v3[k]!=prior[k] for k in ("v3Step","attempt","completed")))
                important=edge or v3["restoredUnits"]>previous
        edge=detail.get("waitStage",detail.get("stage"))
        if watch.phase=="resource-wait" and edge in ("waiting","resumed","cleared"):
            data["waitStage"]=edge
        if detail.get("backend") in ("cpu","webgpu","auto","mixed","accelerated"):
            data["backend"]=detail["backend"]
        if (mode and watch.phase=="output" and self.transitions<180 and
                isinstance(detail.get("batch"),dict)):
            data["batch"]=batch_progress(detail["batch"])
        if (job.row.get("kind")=="archive" and watch.phase.startswith("archive-") and
                isinstance(detail.get("archive"),dict) and self.transitions<384):
            # Retain the last substep and evidence for each completed export,
            # even if a later archive never comes back. No result or file paths here.
            data["archive"]=archive_progress(detail["archive"])
        if self.profile.get("schema")=="sherloq.observer/1" and "observation" in detail:
            facts=detail["observation"]
            if isinstance(facts,dict) and len(encode(facts))<=4096:
                # The observer's helpers provide fixed-name booleans, counters, digests and labels.
                data["observation"]=facts
        if isinstance(detail.get("inputs"),list) and len(detail["inputs"])<=16 and all(
                isinstance(h,str) and HEX.fullmatch(h) for h in detail["inputs"]):
            data["inputs"]=detail["inputs"]
        partial=detail.get("partial")
        if partial is not None:
            need(mode and isinstance(partial,dict) and set(partial)=={"output","inputs"} and
                 isinstance(partial["output"],dict) and partial["output"].get("requested")==mode
                 and isinstance(partial["inputs"],list) and len(partial["inputs"])<=16
                 and (partial["inputs"] or partial["output"].get("functional")=="not-run")
                 and all(isinstance(h,str) and HEX.fullmatch(h) for h in partial["inputs"]),
                 "Unbound unfinished observation")
        marker=(watch.phase,self.mode)
        notices=sha(current)
        instrument="observation" in data or "archive" in data or "batch" in data
        change=(instrument and self.transitions<(384 if "archive" in data else 180)) or (
            marker!=self.previous and (self.transitions<48 or marker[1]!=self.previous[1]))
        if change or partial or important or notices!=self.notices or observed and self.samples<64:
            data["tracking"]=watch.tracking.snapshot()
            event=dict(job=job.id,attempt=attempt,phase=watch.phase,elapsed=elapsed,progress=data)
            if self.mode:
                event["requested"]=self.mode
            if partial:
                event["partial"]=partial
            if notices!=self.notices and any(current.values()):
                event["diagnostics"]=current
            state.append("pulse",**event)
            self.transitions+=int(change)
            self.samples+=int(observed and not change)
            self.v3_marks+=int(important)
            self.previous,self.notices=marker,notices

    def _undelivered(self,job,attempt,watch,reason,payload):
        if payload is None:
            return
        # A rejected or late reply must not participate in recovery as a checkpoint.
        # Keep its own digest and compact diagnostic fields, never an arbitrary raw buffer.
        from .fragments import rejected
        self.state.append("pulse",job=job.id,attempt=attempt,phase=watch.phase,elapsed=watch.elapsed(),
                          rejected=rejected(reason,payload))

    def _report(self,result,job,failures,warnings,todo):
        # No classifier, acceptance threshold, machine recommendation or diagnosis on the station.
        if todo and isinstance(result.get("pageTransport"),dict):
            self.activity.transport_progress(result["pageTransport"])
        report=dict(status="RECORDED",collection="received" if todo else "receipts-only",
                    observation=result,browserEvents=failures,warnings=warnings)
        if getattr(self,"activity",None) and (self.activity.samples or self.activity.transport or
                                             self.activity.beats or self.activity.tracking.advances or
                                             self.activity.tracking.ui_advances or self.activity.tracking.last_v3 or
                                             self.activity.tracking.comparison):
            report["activity"]=self.activity.facts()
        return report

    def _execute(self,process,job):
        restart=super()._execute(process,job)
        record=self.state.done.get(job.id,{})
        # The next job needs a fresh context if the preceding cleanup did not finish.
        modes=record.get("observation",{}).get("results",[])
        return bool(restart or record.get("browserEvents") or any(
            m.get("cleanupError") or (m.get("lifecycle") or {}).get("failures") for m in modes))


def batch_progress(values):
    """Keep declarations and counts before reading any output, without promoting them to results."""
    def codes(item,keys):
        return {k:v for k,v in item.items() if k in keys and isinstance(v,str)
                and re.fullmatch("[a-zA-Z0-9._:-]{1,112}",v)}
    def counts(item,keys):
        return {k:v for k,v in item.items() if k in keys and type(v) is int and 0<=v<=2**53}
    out=[]
    items=values.get("outputs")
    items=items if isinstance(items,list) else []
    for item in items[:8]:
        if not isinstance(item,dict):
            continue
        entry=codes(item,("state","actual","source","command","error","exportError","errorReportError"))
        entry.update(counts(item,("index","files")))
        if type(item.get("partial")) is bool:
            entry["partial"]=item["partial"]
        fallbacks=item.get("fallbacks")
        if isinstance(fallbacks,list):
            entry["fallbacks"]=[codes(f,("owner","field","from","to","reason","code","policy"))
                                for f in fallbacks[:6] if isinstance(f,dict)]
        out.append(entry)
    return dict(counts(values,("images","runs")),outputs=out,limited=values.get("limited") is True or len(items)>len(out))


def archive_progress(values):
    numbers=("frame","member","members","page","pages","compressed","bytes","method","exportMs","verifyMs",
             "expanded","pieces","readMs")
    hashes=("sha256","manifestSha256","pdfSha256")
    return {k:v for k,v in values.items() if (
        (k in numbers and type(v) in (float,int) and 0<=v<=2**53) or
        (k in hashes and isinstance(v,str) and HEX.fullmatch(v)) or
        (k=="code" and isinstance(v,str) and re.fullmatch("[a-zA-Z0-9._-]{1,90}",v)) or
        (k=="cleanup" and type(v) is bool) or
        (k=="format" and v in ("pdf","manifest","json","png")))}


def progress(state):
    records=[dict(request=j.request(),result=state.done.get(j.id),spentSeconds=state.spent.get(j.id,0))
             for j in state.jobs.values()]
    pending=len(records)-len(state.done)
    received=sum(r.get("collection")=="received" for r in state.done.values())
    code=1 if state.shutdown_failed or state.reason in INFRASTRUCTURE_STOPS else 3 if pending else 0
    summary=dict(plan=state.plan.fingerprint,events=state.seq,head=state.link,pending=pending,
                 requested=len(records),answered=received,attempts=sum(map(len,state.history.values())),
                 reason=state.reason,exitCode=code)
    return dict(records=records,summary=summary,sha256=sha(summary))


def flush(state):
    if (not state.pending() and not state.shutdown_failed and
            any("closed" not in sample for sample in state.device_samples)):
        state.append("shutdown-error",error={"stage":"shutdown","code":"shutdown-unconfirmed"})
        state.append("stop",reason="shutdown-failed")
    return progress(state)["summary"]


class Collection(Program):
    coordinator=Recorder
    flush=staticmethod(flush)

    def __init__(self,*args,station=None,selection=None,**kwargs):
        super().__init__(*args,**kwargs)
        need(station is None or re.fullmatch("[a-f0-9]{32}",station),"Use an opaque 32 digit hex station id")
        self.header=dict(self.header,collection=dict(schema=SCHEMA,driver=driver(),station=station))
        if selection:
            from .selection import bind
            bind(self,selection)
        self.header["collection"]["declaration"]=sha(declaration(self.plans))
        self.header["id"]=sha({k:v for k,v in self.header.items() if k!="id"})

    def execute(self,*,max_bytes=None,min_free_mib=None,**kwargs):
        # A newly allocated run tree is private even if the caller's umask is permissive.
        from .space import Space,Full
        self.space=None
        if max_bytes is not None or min_free_mib is not None:
            self.space=Space(self.root,max_bytes,None if min_free_mib is None else min_free_mib*2**20,len(self.steps))
        self.root.mkdir(mode=0o700,parents=True,exist_ok=True)
        try:
            result=super().execute(**kwargs)
        except Full as stopped:
            result=dict(plan=self.header["id"],exitCode=3,reason=str(stopped))
        if self.space:
            result=dict(result,space=dict(maxBytes=max_bytes,minFreeMiB=min_free_mib,remainingBytes=self.space.remaining()))
        return result

    def _save(self,path,value,*,progress=False):
        if getattr(self,"space",None):
            self.space.put(path,value,progress=progress)
        else:
            save(path,value)

    def recorded(self,state,code):
        d=progress(state)
        need(d["summary"]["exitCode"]==code,"Inconsistent transport state")
        return d

    def restore(self):
        path=self.root/"plan.json"
        if path.exists():
            prior=load(path)
            self.campaign=prior["campaign"]
            need(json_equal(prior["plan"],self.header) and isinstance(self.campaign,str)
                 and re.fullmatch("[a-f0-9]{32}",self.campaign),"Recording changed. Choose a separate folder")
        else:
            need(not any(p.name!="owner.lock" for p in self.root.iterdir()),"Choose an empty recording folder")
            self.campaign=uuid4().hex
            self._save(path,dict(plan=self.header,campaign=self.campaign))
        order=self.root/"orders.json"
        if order.exists():
            need(not order.is_symlink() and sha(load(order))==self.header["collection"]["declaration"],
                 "Changed request manifest")
        else:
            need(not (self.root/"steps").exists() and not (self.root/"progress.json").exists(),
                 "Lost request manifest")
            self._save(order,declaration(self.plans))
        prior=self.root/"progress.json"
        witness=load(prior) if prior.is_file() else {}
        if witness:
            need(witness["plan"]==self.header["id"] and witness["campaign"]==self.campaign and
                 set(witness["steps"])==set(self.steps) and sha({k:v for k,v in witness.items() if k!="sha256"})==
                 witness["sha256"],"Progress changed")
        self.reports={}
        for key in self.steps:
            path=self.root/"steps"/key
            anchor=witness.get("steps",{}).get(key,{})
            if not (path/"plan.json").is_file():
                need(not anchor.get("head") and not (path/"events.jsonl").exists(),"Lost recorded work")
                continue
            need(all(self.reports.get(k,{}).get("summary",{}).get("exitCode")==0 for k in self.steps[key]["after"]),
                 "Step precedes a required transport")
            state=self.state(key)
            state.space=getattr(self,"space",None)
            state.witness=anchor if anchor.get("head") else None
            with state.writer():
                if not state.seq:
                    continue
                if state.active or state.outstanding and not state.shutdown_failed or not state.reason:
                    self.coordinator(state,self.inventory,clock=self.clock)._recover()
                    state.append("stop",reason="shutdown-failed" if state.shutdown_failed else
                                 "pause" if state.pending() else "finished")
                if (state.reason in ("disk-guard","space-limit","pause","signal","case-limit","invocation-limit")
                        and not state.active and not state.pending() and not state.outstanding
                        and not state.shutdown_failed and all("closed" in x for x in state.device_samples)):
                    # A volume guard may have fired after the final closure. Seal
                    # the parent before any child binds its hash, with no new work.
                    state.append("stop",reason="finished")
                flush(state)
                self.reports[key]=progress(state)
        return self.status()

    def status(self):
        steps={}
        for key,step in self.steps.items():
            n=step["jobs"]
            steps[key]=self.reports[key]["summary"] if key in self.reports else dict(
                plan=step["plan"],pending=n,requested=n,attempts=0,answered=0,reason="unissued",exitCode=3)
        counts=Counter()
        for row in steps.values():
            counts.update({k:row[k] for k in ("requested","attempts","pending","answered")})
        code=1 if any(s["exitCode"]==1 for s in steps.values()) else 3 if counts["pending"] else 0
        value=dict(schema=SCHEMA,plan=self.header["id"],campaign=self.campaign,steps=steps,exitCode=code,**counts)
        return dict(value,sha256=sha(value))

    def publish(self):
        value=self.status()
        self._save(self.root/"progress.json",value,progress=True)
        return value
