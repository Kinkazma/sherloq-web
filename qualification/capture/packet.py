"""Private JSON handoff. Serialize each committed event once, including interrupted attempts."""
from __future__ import annotations

from collections import Counter
from contextlib import nullcontext
import gzip
import hashlib
import os
from pathlib import Path
from tempfile import mkstemp
from types import SimpleNamespace
import re
import shutil

from lab.codec import HEX, Invalid, need, load, encode, decode, sha, json_equal
from lab.journal import MAX_EVENT, exclusive
from lab.suite import SAFE
from .selection import digest,verify_trace
from .tracking import reading

FORMAT="sherloq.field-return/1"
LIMIT=192*1024**2


def seal(doc):
    return dict(doc,sha256=sha(doc))


def _event(event,last,n):
    need(type(event["seq"]) is int and event["seq"]==n and event["previous"]==last
         and digest(event)==event["sha256"],"Broken event chain")
    if event["kind"]=="checkpoint":
        need(event["digest"]==sha(event["checkpoint"]),"Checkpoint changed")
    return event["sha256"]


def _read(directory,manifest,prior):
    last=sha(manifest)
    events=[]
    fragment=None
    path=directory/"events.jsonl"
    if path.exists():
        need(path.is_file() and not path.is_symlink() and path.stat().st_size<=LIMIT,"Journal unavailable or too large")
        with path.open("rb") as stream:
            for n,line in enumerate(stream,1):
                need(len(line)<=MAX_EVENT,"Oversized event")
                if not line.endswith(b"\n"):
                    fragment=dict(bytes=len(line),sha256=hashlib.sha256(line).hexdigest())
                    break
                event=decode(line)
                last=_event(event,last,n)
                events.append(event)
    if prior and prior.get("head"):
        size=prior["events"]
        need(type(size) is int and 0<=size<=len(events) and
             prior["head"]==(events[size-1]["sha256"] if size else sha(manifest)),
             "A published journal prefix is missing")
    return dict(manifest=manifest,events=events,head=last,unfinishedLine=fragment)


def _handout(header,campaign,work):
    return seal(dict(schema=FORMAT,campaign=campaign,plan=header,stages=work))


def collect(program):
    return recover(program.root,expected=program.header["id"])


def recover(root,*,expected=None):
    """A read-only journal snapshot. No assets, original browser, solver or mounted photo panel required."""
    return _snapshot(root,expected=expected,live=False)


def _snapshot(root,*,expected,live):
    """Only status can read an unsealed prefix while the owner is writing it."""
    root=Path(root).resolve(strict=True)
    need(root.is_dir(),"Missing campaign folder")
    with nullcontext() if live else exclusive(root):
        previous=load(root/"plan.json")
        campaign=previous["campaign"]
        header=previous["plan"]
        jobs_file=root/"orders.json"
        need(sha({k:v for k,v in header.items() if k!="id"})==header["id"]
             and (not expected or header["id"]==expected),"This recording belongs to another selection")
        need(not jobs_file.is_symlink() and jobs_file.is_file() and jobs_file.stat().st_size<=LIMIT,
             "Missing or oversized request manifest")
        spec=load(jobs_file)
        need(sha(spec)==header["collection"]["declaration"] and set(spec)=={r["id"] for r in header["steps"]},
             "Changed request manifest")
        earlier=root/"progress.json"
        previous=load(earlier) if earlier.is_file() else {}
        if previous:
            need(previous["sha256"]==digest(previous) and previous["plan"]==header["id"]
                 and previous["campaign"]==campaign,"Wrong progress witness")
        work={}
        for name,order in spec.items():
            need(SAFE.fullmatch(name),"Invalid stage")
            step=root/"steps"/name
            need(step.resolve()==step,"Unexpected step link")
            witness=previous.get("steps",{}).get(name)
            plan,shard=order["plan"],order["shard"]
            opened=(step/"plan.json").is_file()
            if opened:
                manifest=load(step/"plan.json")
                need(json_equal(manifest["plan"],plan) and
                     json_equal({k:v for k,v in manifest["shard"].items() if k!="parent"},shard),
                     "The contents of this step changed")
            else:
                need(not (step/"events.jsonl").exists() and not (witness or {}).get("head"),"Lost step manifest")
                manifest=dict(plan=plan,shard=shard)
            entry=_read(step,manifest,witness)
            work[name]=dict(entry,opened=opened,requests=order["requests"])
        return _handout(header,campaign,work)


def _since(doc,path):
    """Compare committed chain positions. Never subtract wall clocks or infer liveness."""
    prior=path if isinstance(path,dict) else _document(path)
    if prior.get("schema")==FORMAT:
        verify(prior)
        plan=prior["plan"]["id"]
        refs={k:(len(s["events"]),s["head"]) for k,s in prior["stages"].items() if s["events"]}
    else:
        need(prior.get("schema")=="sherloq.recording-state/1" and prior.get("scope")=="observed-prefix" and
             prior.get("sha256")==digest(prior) and isinstance(prior.get("steps"),list),
             "Use a previous status or a field return")
        plan=prior["plan"]
        refs={s["step"]:(s["events"],s["head"]) for s in prior["steps"]}
        need(len(refs)==len(prior["steps"]),"Duplicated stage in prefix")
    need(prior["campaign"]==doc["campaign"] and plan==doc["plan"]["id"] and
         set(refs)<=set(doc["stages"]),"Different campaign or plan")
    changes=[]
    for key,stage in doc["stages"].items():
        events=stage["events"]
        n,head=refs.get(key,(0,None))
        need(key not in refs or type(n) is int and 0<n<=len(events) and events[n-1]["sha256"]==head,
             "Missing or changed prefix for "+key)
        if n==len(events):
            continue
        fresh=events[n:]
        sizes=Counter(e["kind"] for e in fresh)
        clocks=sum("activity" in (e.get("progress") or {}) for e in fresh if e["kind"]=="pulse")
        row=dict(step=key,previousEvents=n,events=len(fresh),starts=sizes["start"],ends=sizes["end"],
                 checkpoints=sizes["checkpoint"],markers=sizes["pulse"]-clocks,clockRecords=clocks,
                 firstAt=fresh[0]["at"],lastAt=fresh[-1]["at"])
        # A heartbeat is counted by the supervisor between two *samples*
        # of the same attempt, never between unrelated clock readings.
        def latest(lines):
            for event in reversed(lines):
                if event["kind"] in ("start","end","pulse"):
                    sample=(event.get("progress") or event.get("result") or {}).get("activity")
                    if sample and event.get("attempt"):
                        return event["attempt"],event["at"],sample
                    if event["kind"]=="start":
                        break
            return None
        a=latest(events[:n])
        b=latest([e for e in fresh if e.get("attempt")==a[0]]) if a else None
        if a and b and a[0]==b[0]:
            delta={}
            for prop in ("messages","heartbeats","receipts","heartbeatMisses","progressMisses",
                         "deferredOmitted","advances","uiAdvances"):
                old,new=a[2].get(prop),b[2].get(prop)
                if type(old) is type(new) is int and new>=old:
                    delta[prop]=new-old
            if delta:
                row["sampleIncreases"]=dict(attempt=b[0],firstAt=a[1],lastAt=b[1],counts=delta)
        changes.append(row)
    return dict(sha256=prior["sha256"],events=sum(s["events"] for s in changes),steps=changes)


def status(root,*,expected=None,since=None):
    """Last verified events, never an assertion that the process is still alive."""
    doc=_snapshot(root,expected=expected,live=True)
    stats=verify(doc)
    readings=[]
    for k,stage in doc["stages"].items():
        events=stage["events"]
        if not events:
            continue
        last=events[-1]
        indices={r["id"]:r["case"] for r in stage["requests"]}
        attempt=next((e for e in reversed(events) if e["kind"]=="start"),None)
        item=dict(step=k,events=len(events),head=stage["head"],last=last["kind"],at=last["at"],
                  tail=bool(stage["unfinishedLine"]))
        if attempt:
            seen=[e for e in events if e.get("attempt")==attempt["attempt"]]
            end=next((e for e in reversed(seen) if e["kind"]=="end"),None)
            samples=[e for e in seen if "activity" in (e.get("progress") or {})]
            marker=next((e for e in reversed(seen) if e["kind"] in ("pulse","checkpoint") and
                         "activity" not in (e.get("progress") or {}) and
                         (e.get("progress") or {}).get("tracking",{}).get("signal")!="heartbeat"),None)
            item.update(case=indices[attempt["job"]],attempt=attempt["attempt"],start=attempt["at"],
                        end=end["at"] if end else None,record=end["status"] if end else None,
                        elapsed=seen[-1].get("elapsed"),receipts=sum(e["kind"]=="checkpoint" for e in seen),
                        tracking=reading(seen))
            if marker:
                item.update(marker=marker["phase"],markerAt=marker["at"])
                observed=marker.get("progress",{}).get("observation",{})
                if isinstance(observed,dict):
                    view=dict(observed)
                    if isinstance(observed.get("state"),dict):
                        view.update(observed["state"])
                    item["panel"]={key:view[key] for key in ("busy","pending","loading","queued","active","manual",
                            "hasReport","hasResult","progress","seenBusy","peak","samples","moves",
                            "preparing","preview","seenPending","samplePeak","progressReadings")
                            if type(view.get(key)) in (bool,int,float)}
                    if not item["panel"]:
                        del item["panel"]
                    runtime=observed.get("runtime")
                    if marker["phase"]=="dependency-wait" and isinstance(runtime,dict):
                        item["waiting"]={k:runtime[k] for k in ("pending","httpStatus","failures","retryButtons")
                                         if type(runtime.get(k)) is int}
            if samples:
                item.update(activity=samples[-1]["progress"]["activity"],sampledAt=samples[-1]["at"])
            if end:
                if end.get("delivery"):
                    # A received and journalled answer can precede the page's
                    # confirmation. An incomplete prefix is not evidence of loss.
                    tracking=item["tracking"]
                    tracking["confirmation"]="pending"
                    for event in reversed(events):
                        if event is end:
                            break
                        if event["kind"]=="page-ack" and event["ack"]["link"]==end["sha256"]:
                            tracking["confirmation"]="confirmed"
                            break
                        if event["kind"]=="shutdown-error" and event["error"]["code"]=="unconfirmed-page-link":
                            tracking.update(confirmation="unconfirmed",contactIncident="unconfirmed-page-link")
                            break
                if "activity" in (end.get("result") or {}):
                    item.update(activity=end["result"]["activity"],sampledAt=end["at"])
                if end.get("error"):
                    item["reason"]=end["error"].get("code")
        readings.append(item)
    result=dict(schema="sherloq.recording-state/1",scope="observed-prefix",campaign=stats["campaign"],
                plan=stats["plan"],requested=stats["requested"],pending=stats["pending"],steps=readings,
                fragments=stats["fragments"])
    if since is not None:
        result["since"]=_since(doc,since)
    return seal(result)


def legacy(root):
    """Read an existing suite with its journals, in place. Never treat a compact summary as the raw return."""
    root=Path(root).resolve(strict=True)
    with exclusive(root):
        full=load(root/"suite.json")
        need(digest(full)==full["sha256"],"Damaged original suite")
        ref=load(root/"plan.json")
        header=ref["plan"]
        campaign=ref["campaign"]
        need(json_equal(full["plan"],header) and full["summary"]["campaign"]==campaign,
             "Original suite identity mismatch")
        work={}
        for stage in header["steps"]:
            name=stage["id"]
            need(SAFE.fullmatch(name) and name in full["reports"],"Original suite lacks a stage manifest")
            source=full["reports"][name]
            step=root/"steps"/name
            need(step.resolve()==step and digest(source)==source["sha256"],"Unexpected step or report")
            manifest=load(step/"plan.json")
            need(json_equal(manifest["plan"],source["plan"]) and json_equal(manifest["shard"],source["partition"]),
                 "Mismatched legacy journal")
            entry=_read(step,manifest,source["summary"])
            work[name]=dict(entry,opened=True,requests=[r["request"] for r in source["records"]])
        return _handout(header,campaign,work)


def verify(packet):
    """Independent structural reread on the receiving side. No imported code or filesystem paths."""
    from .facts import facts
    from .bindings import conflicts
    from .station import progress
    from lab.journal import State
    from port.receipts import Journal
    need(packet["schema"]==FORMAT and digest(packet)==packet["sha256"],"Altered field return")
    header=packet["plan"]
    need(re.fullmatch("[a-f0-9]{32}",packet["campaign"]) and
         header["schema"]=="sherloq.suite-plan/1" and
         sha({k:v for k,v in header.items() if k!="id"})==header["id"],"Invalid campaign identity")
    stages=packet["stages"]
    need(1<=len(stages)==len(header["steps"])<=64 and {s["id"] for s in header["steps"]}==set(stages)
         and sum(s["jobs"] for s in header["steps"])==header["total"],"Missing or duplicated stage")
    seen=set()
    parents={}
    qualified_links="collection" in header
    expected=header.get("collection",{}).get("declaration")
    sensors=header.get("collection",{}).get("observedSteps",[])
    need(isinstance(sensors,list) and len(sensors)==len(set(sensors)) and set(sensors)<=set(stages)
         and (not sensors or "transport" in header),"Unbound isolated steps")
    if expected:
        orders={k:dict(plan=v["manifest"]["plan"],requests=v["requests"],
                   shard={n:x for n,x in v["manifest"]["shard"].items() if n!="parent"})
                for k,v in stages.items()}
        need(sha(orders)==expected,"The returned requests do not match the order")
    sessions=set()
    attempts=set()
    tally=Counter()
    for step in header["steps"]:
        name=step["id"]
        need(SAFE.fullmatch(name) and name not in seen and set(step["after"])<=seen,"Unbound stage")
        seen.add(name)
        part=stages[name]
        manifest=part["manifest"]
        plan=manifest["plan"]
        shard=manifest["shard"]
        rows=part["requests"]
        ids=[r["id"] for r in rows]
        need(plan["id"]==step["plan"]==sha({k:v for k,v in plan.items() if k!="id"}) and
             plan["profile"]["target"]==step["target"] and plan["total"]==len(rows)==len(set(ids))==step["jobs"] and
             shard["index"]==shard["total"]==1 and shard["counts"]==[len(rows)] and
             shard["jobs"]==ids and shard["slices"]==[sha(ids)] and shard["requests"]==[sha(rows)],
             "Missing requests or altered request order")
        need(all(r["paramsSha256"]==sha(r["params"]) and r["id"]==sha(
            [plan["id"],r["case"],r["sample"],r["repetition"]]) for r in rows),"Changed job identity")
        if "targeted" in plan:
            verify_trace(plan,name,rows)
        if part["opened"]:
            parent=shard["parent"]
            need(parent["suite"]==header["id"] and parent["step"]==name and parent["campaign"]==packet["campaign"]
                 and set(parent["prerequisites"])==set(step["after"]),"Unbound journal")
            if qualified_links:
                need(all(prereq in parents and parents[prereq]==key
                         for prereq,key in parent["prerequisites"].items()),
                     "Incomplete or different predecessor journal")
        else:
            need(part["opened"] is False and "parent" not in shard and not part["events"],"Events before assignment")
        last=sha(manifest)
        active=None
        session=None
        # Replay the channel, including last-link acknowledgements, in memory.
        # No path, script, comparator or untrusted code is read from the bundle.
        jobs=[SimpleNamespace(id=r["id"],modes=r["modes"],row=r,request=lambda r=r:r) for r in rows]
        if "transport" in header:
            need((name in sensors)==(plan["profile"].get("schema")=="sherloq.observer/1"),
                 "Wrong journal type")
        cls=Journal if "transport" in header and name not in sensors else State
        state=cls(Path("."),SimpleNamespace(header=plan,fingerprint=plan["id"]),shard,jobs)
        for n,event in enumerate(part["events"],1):
            last=_event(event,last,n)
            state._apply(event)
            kind=event["kind"]
            if kind=="session":
                session=event["session"]
                need(not active and session not in sessions,"Reused or overlapping session")
                sessions.add(session)
            elif kind=="start":
                token=event["attempt"]
                need(session and not active and token not in attempts,"Bad attempt start")
                active=token
                attempts.add(token)
            elif kind in ("pulse","checkpoint","end"):
                need(active and event["attempt"]==active,"Unbound attempt")
                if kind=="end":
                    active=None
            elif kind=="closed":
                need(not active and session and session==event["session"],"Unbound closure")
                session=None
            else:
                need(kind in ("skip","resume","startup-error","shutdown-error","stop","page-drill","page-ack"),
                     "Unknown event")
        need(last==part["head"],"Missing events")
        if qualified_links and part["opened"] and state.reason=="finished" and not getattr(state,"outstanding",None):
            status=progress(state)
            if status["summary"]["exitCode"]==0:
                parents[name]=status["sha256"]
        frag=part["unfinishedLine"]
        if frag is not None:
            need(0<frag["bytes"]<=MAX_EVENT and HEX.fullmatch(frag["sha256"]),"Bad unfinished fragment")
        tally["fragments"]+=int(frag is not None)
        tally["events"]+=len(part["events"])
        projection=facts(rows,part["events"])
        tally["tasksWithBindingConflicts"]+=sum(bool(conflicts(r,part["events"])) for r in projection)
        tally["requested"]+=len(rows)
        tally["settled"]+=sum(r["endSeq"] is not None for r in projection)
        tally["modes"]+=sum(len(r["modes"]) for r in projection)
        tally["reportedModes"]+=sum(m["output"] is not None for r in projection for m in r["modes"])
    if "androidUsb" in header.get("transport",{}):
        from .android import audit
        audit(header["transport"]["androidUsb"],stages)
    return dict(tally,steps=len(stages),sessions=len(sessions),attempts=len(attempts),pending=tally["requested"]-tally["settled"],
                packet=packet["sha256"],campaign=packet["campaign"],plan=header["id"])


def validate_destination(path,root=None):
    """Reject ambiguous output names before a browser has to be opened."""
    path=Path(path)
    need(path.name.endswith((".json",".json.gz")),"Use a .json or .json.gz file")
    need(not path.is_symlink() and (not path.exists() or path.is_file()),"Invalid return destination")
    if root is not None:
        work,dest=Path(root).resolve(),path.resolve()
        need(not work.is_relative_to(dest),"Return cannot contain the recording directory")
        if dest.is_relative_to(work):
            part=dest.relative_to(work).parts[0].casefold()
            need(part not in {"steps","plan.json","orders.json","progress.json","pause","owner.lock"},
                 "Choose a return destination outside the recording protocol")


def publish_new(path,raw):
    """Hard-link a fully written file, avoiding a check-then-replace race between concurrent jobs."""
    path=Path(path)
    path.parent.mkdir(parents=True,exist_ok=True)
    fd,tmp=mkstemp(prefix=".return-",dir=path.parent)
    try:
        with os.fdopen(fd,"wb") as stream:
            stream.write(raw)
            stream.flush()
            os.fsync(stream.fileno())
        os.link(tmp,path)
        if os.name=="posix":
            directory=os.open(path.parent,os.O_RDONLY)
            try:
                os.fsync(directory)
            finally:
                os.close(directory)
    finally:
        Path(tmp).unlink(missing_ok=True)


def write(path,packet,*,remaining=None,min_free=None):
    path=Path(path)
    validate_destination(path)
    raw=encode(packet)+b"\n"
    need(len(raw)<=LIMIT,"Split this recording into smaller series")
    if path.name.endswith(".gz"):
        raw=gzip.compress(raw,compresslevel=5,mtime=0)
    path.parent.mkdir(parents=True,exist_ok=True)
    if not path.exists():
        need(remaining is None or len(raw)<=remaining,"Recording space limit")
        need(shutil.disk_usage(path.parent).free>=len(raw)+(16*1024**2 if min_free is None else min_free),
             "Insufficient space to save the return")
        try:
            publish_new(path,raw)
        except FileExistsError:
            pass
        else:
            return dict(bytes=len(raw),sha256=packet["sha256"],fileSha256=hashlib.sha256(raw).hexdigest())
    if path.exists() or path.is_symlink():
        need(not path.is_symlink() and path.is_file() and path.stat().st_size==len(raw) and path.read_bytes()==raw,
             "Destination already exists with different contents")
    else:
        need(False,"Concurrent removal of destination")
    return dict(bytes=len(raw),sha256=packet["sha256"],fileSha256=hashlib.sha256(raw).hexdigest())


def finish(doc,result,path):
    """Keep the text return affordable even when the next calculation has no disk budget."""
    events=[e for v in doc["stages"].values() for e in v["events"]]
    attempted=sum(e["kind"]=="start" for e in events)
    closed=sum(e["kind"]=="skip" or e["kind"]=="end" and e["final"] for e in events)
    need(result.get("attempts",attempted)==attempted,"Unexpected attempt count")
    record=dict(result,campaign=doc["campaign"],plan=doc["plan"]["id"],attempts=attempted,
                requested=doc["plan"]["total"],pending=doc["plan"]["total"]-closed)
    if "space" in record:
        amount=record["space"]["remainingBytes"]
        record["space"]=dict(record["space"],beforeReturnBytes=amount)
    existing=Path(path).exists()
    try:
        budget=result.get("space") or {}
        floor=budget.get("minFreeMiB")
        saved=write(path,doc,remaining=budget.get("remainingBytes"),min_free=None if floor is None else floor*2**20)
    except (OSError,Invalid) as exc:
        conflict=isinstance(exc,Invalid) and "Destination already exists" in str(exc)
        insufficient=str(exc) in ("Recording space limit","Insufficient space to save the return")
        if (result.get("reason") not in ("disk-guard","space-limit") and not insufficient) or conflict:
            raise
        # No second write. This reference can travel on stdout even if the volume is full.
        return dict(record,exitCode=record.get("exitCode") or 3,
                    reason=result.get("reason") or ("space-limit" if str(exc)=="Recording space limit" else "disk-guard"),
                    deferredReturn=dict(sha256=doc["sha256"],events=len(events),
                    heads={k:s["head"] for k,s in doc["stages"].items()},
                    error=str(exc) if isinstance(exc,Invalid) else type(exc).__name__))
    if record.get("space",{}).get("remainingBytes") is not None and not existing:
        record["space"]["remainingBytes"]-=saved["bytes"]
    return dict(record,file=Path(path).name,packet=saved)


def _document(path):
    path=Path(path)
    need(path.is_file() and path.stat().st_size<=LIMIT,"Missing or oversized return")
    with (gzip.open(path,"rb") if path.suffix==".gz" else path.open("rb")) as f:
        data=f.read(LIMIT+1)
    need(len(data)<=LIMIT,"Oversized return after decompression")
    return decode(data)


def read(path):
    packet=_document(path)
    verify(packet)
    return packet
