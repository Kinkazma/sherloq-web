"""Named measurement boundaries for a reader looking at a returned packet.

All inputs come from the received records. A missing number is deliberately
different from a zero. The session rank is not a model's temperature.
"""
from collections import Counter
from heapq import merge
import re

from . import tracking


_POLICY="""budgetBytes policyAvailableBytes retainedBytes cacheBytes activeReservationBytes
    peakAccountedBytes accountedBytes activeRecoveries allocationRequestedBytes
    allocationTargetedReleasedBytes allocationOtherAccountedBytes"""
_HOST="""heapUsedBytes heapCapacityBytes rssBytes originUsageBytes originQuotaBytes arrayBufferBytes
    sharedArrayBufferBytes opfsBytes cacheStorageBytes physicalGpuBytes workers models sessions tensors
    gpuBuffers gpuTextures gpuDevices pipelines bitmaps canvases objectURLs listeners pendingCallbacks sharedReaders"""
_ACTIONS=("unload","clear","dispose")


def _record(value):
    return value if isinstance(value,dict) else {}


def _fields(data,counts="",flags=""):
    """Keep counters only. No raw owner, source, resource label or event payload."""
    if not isinstance(data,dict):
        return {}
    values={k:data[k] for k in counts.split() if type(data.get(k)) is int and 0<=data[k]<2**53}
    values.update({k:data[k] for k in flags.split() if type(data.get(k)) is bool})
    return values


def _resources(point):
    observed={}
    registry=_record(point.get("registry"))
    owners=_fields(registry,"operations waitingOwners distinctOwnerLabels")
    domains={}
    raw=_record(registry.get("domains"))
    for domain in ("array-buffer","wasm","gpu","gpu-mapped"):
        counts=_fields(raw.get(domain),
                       "reservedBytes materializedBytes pinnedBytes reclaimableBytes backings owners")
        if counts:
            domains[domain]=counts
    if domains:
        owners["domains"]=domains
    if owners:
        observed["registry"]=owners
    scheduler=_record(point.get("scheduler"))
    slots=_fields(scheduler,"running queued")
    for name in ("active","capacity","waiting"):
        if counters:=_fields(scheduler.get(name),"cpu gpu memory"):
            slots[name]=counters
    if slots:
        observed["scheduler"]=slots
    return observed


def _phase(point):
    # A missing host reading or policy must never inherit the run's numbers.
    host=dict.fromkeys(("heapUsedBytes","originUsageBytes","rssBytes","physicalGpuBytes"))
    host.update(_fields(point.get("host"),_HOST))
    data=_record(point.get("batch"))
    batch=_fields(data,"images studies","running")
    if artifacts:=_fields(data.get("artifacts"),"files bytes retainedResultBlobBytes"):
        batch["artifacts"]=artifacts
    return dict(host,policy=_fields(point.get("policy"),_POLICY) or None,
                batch=batch or None,**_resources(point))


def _run(run):
    # Retain the original flat keys used by pair and viewer.
    result=dict.fromkeys(("budgetBytes","peakAccountedBytes","retainedBytes","cacheBytes",
                          "activeReservationBytes","accountedBytes","sessionReused","sessionRuns"))
    result.update(_fields(run.get("policy"),_POLICY))
    result.update(_fields(run,"""sessionRuns workers workerJobs gpuJobs temporaryStorageBytes
                          wasmHeapBytes gpuBytes cacheEntries evictions copiedOutputBytes""","sessionReused"))
    return dict(result,operation=run.get("operation"),**_resources(run))


def _cleanup(life):
    # Absence, a negative acknowledgement and a zero duration are distinct.
    if not isinstance(life.get("cleanup"),list):
        return None
    entries=[]
    for action in life["cleanup"]:
        if not isinstance(action,dict) or action.get("action") not in _ACTIONS:
            continue
        ms=action.get("ms")
        entries.append(dict(action=action["action"],ok=_fields(action,flags="ok").get("ok"),
                            ms=ms if type(ms) in (float,int) and 0<=ms<2**53 else None))
    return entries


def _failures(life):
    for failure in life.get("failures") or []:
        item=_record(failure)
        action,code=item.get("action"),item.get("code")
        yield dict(action=action if action in _ACTIONS else None,
                   code=code if isinstance(code,str) and re.fullmatch(r"[a-zA-Z0-9._:-]{1,96}",code) else None)


def sessions(stage):
    devices={}
    result={}
    for e in stage["events"]:
        if e["kind"]=="session":
            key=e["deviceId"]
            if e.get("device"):
                devices[key]=e["device"]
            result[e["session"]]=dict(device=devices.get(key),deviceId=key,at=e["at"],sample=e["sample"])
        if e["kind"]=="closed":
            result[e["session"]].update(closed=e["at"],returncode=e.get("returncode",0))
    return result


def stations(packet):
    collection=packet["plan"].get("collection",{})
    return dict(station=collection.get("station"),campaign=packet["campaign"],plan=packet["plan"]["id"],
                driver=collection.get("driver"),steps={k:dict(
                    build=part["manifest"]["plan"].get("build"),
                    harness=part["manifest"]["plan"].get("harness"),
                    browser=part["manifest"]["plan"]["profile"]["target"],
                    gpuLaunch=part["manifest"]["plan"]["profile"].get("gpuLaunch","default"),
                    sessions=sessions(part)) for k,part in packet["stages"].items()})


def ranks(events):
    result={}
    current=None
    order=Counter()
    for e in events:
        if e["kind"]=="session":
            current=e["session"]
        if e["kind"]=="start":
            order[current]+=1
            result[e["attempt"]]=order[current]
    return result


def reading(mode):
    output=mode.get("output")
    if output is None:
        return None
    observer=output.get("witness") or {}
    witness=observer.get("measurement") or {}
    timing=witness.get("timing") or {}
    scope=timing.get("scope")
    if not scope:
        if output.get("archive"):
            scope="archive"
        elif output.get("witness"):
            scope="observer"
        elif output.get("outputs"):
            scope="batch"
        elif output.get("functional")=="not-run":
            scope="not-run"
        else:
            scope="other"
    life=output.get("lifecycle") or witness.get("lifecycle") or {}
    memory={name:_phase(_record(point)) for name,point in _record(life.get("phases")).items()}
    runs=[_run(_record(r)) for r in life.get("runs") or []]
    closure={}
    if life.get("failures"):
        closure["cleanupFailures"]=list(_failures(life))
    if guard:=_fields(observer.get("guard"),flags="attemptClosed continueSession closed"):
        closure["guard"]=guard
    if closed:=_fields(witness.get("closed"),flags="runner importer artifacts"):
        closure["closed"]=closed
    if client:=_fields(output.get("residence"),"clients invalidations exportsReleased",
                        "release dispose resultAfterRelease"):
        closure["residence"]=client
    return dict(scope=scope,importMs=output.get("importMs"),batchMs=output.get("batchMs"),
                elapsedMs=output.get("elapsedMs"),readbackMs=timing.get("readbackMs"),
                forwardedMs=timing.get("forwardedMs"),memory=memory,runs=runs,
                cleanup=_cleanup(life),**closure)


def _events(attempt):
    """Replay the minimal inputs to tracking.reading in journal order, within one attempt."""
    pulses=(dict(kind="pulse",**p) for p in attempt["pulses"])
    receipts=(dict(kind="checkpoint",seq=s) for s in sorted(attempt["receipts"].values()))
    yield from merge(pulses,receipts,key=lambda event:event["seq"])
    if attempt["end"] is not None:
        # A storage incident can carry a report without a confirmed receipt.
        result=None if "storage-incident" in attempt["flags"] else attempt.get("report")
        yield dict(kind="end",error=attempt.get("error"),result=result)


def _tracking(attempt):
    state=tracking.reading(_events(attempt))
    if "deliverySeq" in attempt:
        state["confirmation"]="confirmed" if "ackSeq" in attempt else "pending"
        end=attempt.get("sessionEnd") or {}
        if "ackSeq" not in attempt and (end.get("error") or {}).get("code")=="unconfirmed-page-link":
            state.update(confirmation="unconfirmed",contactIncident="unconfirmed-page-link")
    return state


def brief(row):
    """The issuing attempt may precede the attempt that finally closed the task."""
    return dict(stage=row["stage"],task=row["request"]["id"],case=row["request"]["case"],
                sample=row["request"]["sample"],flags=row["flags"],
                attempts=[dict(attempt=a["attempt"],session=a["session"],rank=a["sessionRank"],
                               status=a["status"],phase=a["phase"],seconds=a["elapsed"],
                               ended=a["end"] is not None,estimated="bounded-estimate" in a["flags"],
                               tracking=_tracking(a))
                          for a in row["attempts"]],
                modes=[dict(requested=m["requested"],actual=m["actual"],attempt=m["attempt"],
                            seq=m["seq"],source=m["source"],measurement=reading(m)) for m in row["modes"]])
