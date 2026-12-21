"""Receipt search, after transfer. Report signals, never choose an engine or infer a cause."""
from __future__ import annotations

from collections import Counter
import re
from lab.codec import json_equal,need
from .facts import facts
from .bindings import conflicts
from .measures import ranks
from . import presentation
from . import gesture_view


def _flags(row):
    flags=set(row["flags"])
    for _,_,code,prior in presentation.interrupted(row):
        flags.add("previous-"+code if prior else code)
    if row["error"] or any(a.get("error") for a in row["attempts"]):
        flags.add("error")
    for a in row["attempts"]:
        report=a.get("report",{})
        for pulse in a["pulses"]:
            snap=pulse.get("progress",{}).get("batch")
            if not snap:
                continue
            mode=next((m for m in row["modes"] if m["requested"]==pulse.get("requested")),None)
            if not mode or (mode["attempt"]==a["attempt"] and mode["output"]):
                continue
            flags.add("batch-before-loss")
            for entry in snap.get("outputs",[]):
                if entry.get("fallbacks"):
                    flags.add("batch-reported-fallback")
                if entry.get("actual")=="cpu" and mode["requested"] in ("accelerated","webgpu","mixed"):
                    flags.add("batch-cpu-for-gpu-request")
                if any(entry.get(k) for k in ("error","exportError","errorReportError")):
                    flags.add("batch-error")
        if report.get("browserEvents") or any((d.get("value") or {}).get("failures") for d in a["diagnostics"]):
            flags.add("browser-event")
        if report.get("warnings") or any((d.get("value") or {}).get("warnings") for d in a["diagnostics"]):
            flags.add("warning")
    if row["status"] in ("CRASHED","TIMEOUT","INTERRUPTED","HARNESS_ERROR","UNSUPPORTED","RESOURCE_MISSING"):
        flags.add(row["status"].lower().replace("_","-"))
    for a in row["attempts"][:-1]:
        if a["status"] in ("CRASHED","TIMEOUT","INTERRUPTED","HARNESS_ERROR","UNSUPPORTED","RESOURCE_MISSING"):
            flags.add("previous-"+a["status"].lower().replace("_","-"))
    for m in row["modes"]:
        for old in m["previous"]:
            prior=old["output"]
            if old["actual"]!=m["actual"]:
                flags.add("earlier-route")
            cpu_for_gpu=old["actual"]=="cpu" and m["requested"] in ("accelerated","webgpu","mixed")
            if cpu_for_gpu:
                flags.add("previous-cpu-for-gpu-request")
            if prior.get("reportedFallback") is True or prior.get("acceleration")=="fallback":
                flags.add("previous-reported-fallback")
            if cpu_for_gpu or prior.get("reportedFallback") is True or prior.get("acceleration")=="fallback":
                flags.add("previous-fallback")
            if prior.get("functional")=="not-run":
                flags.add("previous-not-run")
            flags.update("previous-"+v for v in _output_flags(prior))
        if m["output"]:
            flags.update(_output_flags(m["output"]))
    return sorted(flags)


def http_signal(event):
    """Only report an observed HTTP response. A cancelled request is a separate event."""
    if not isinstance(event,dict):
        return None
    code=event.get("code")
    if event.get("kind")=="http" and type(code) is int and 400<=code<=599:
        return "http-"+str(code)


def _output_flags(value):
    flags=set()
    def photo_fields(measure,client):
        photo=measure or {}
        ref=photo.get("reference") or {}
        for field,digest,flag in (("pixelSha256",(client or {}).get("pixelSha256"),"decoder-difference"),
                                  ("exportSha256",photo.get("exportSha256"),"export-difference")):
            if ref.get(field) and digest and ref[field]!=digest:
                flags.update(("difference",flag))
        if photo.get("readError"):
            flags.add("read-error")
    if value.get("functional")=="failed" or value.get("error") or value.get("cleanupError"):
        flags.add("error")
    archive=value.get("archive") or {}
    if archive.get("cancelled") or archive.get("errorCount") or archive.get("importErrors") or archive.get("errors"):
        flags.add("error")
    for frame in archive.get("frames",[]):
        for native in frame.get("native",[]):
            if native.get("partial"):
                flags.add("partial-output")
            if native.get("error") or native.get("reported") in ("error","failed","cancelled"):
                flags.add("error")
            if native.get("exportError"):
                flags.update(("error","export-error"))
            if any(f.get("error") for f in native.get("files",[])):
                flags.update(("error","read-error"))
            if (native.get("route") or {}).get("reportedFallback"):
                flags.add("reported-fallback")
    for result in archive.get("records",[]):
        if result.get("error"):
            flags.update(("error","export-error"))
        if result.get("cleanup") is False or result.get("cleanupError"):
            flags.update(("error","cleanup-error"))
    witness=value.get("witness") or {}
    detail=witness.get("measurement") or {}
    flags.update(code for _,code in presentation.signals(detail))
    if detail.get("reason")=="dependency-wait":
        flags.add("dependency-wait")
    if detail.get("schema")=="sherloq.panel-gesture/1":
        flags.update(gesture_view.signals(detail))
        # A driver can finish despite an unsupported command, a cancelled
        # result or a panel that remained open. These are independent facts.
        if detail.get("reason") in ("control-unavailable","panel-unavailable","attachment-unavailable","setup-unavailable"):
            flags.add("ui-control-unavailable")
        if detail.get("reason")=="setup-unavailable":
            flags.add("parameter-setup-unavailable")
        if detail.get("reason") in ("binding","equalization-link"):
            flags.add("ui-binding-lost")
        if detail.get("reason") in ("deadline","wait"):
            flags.add("ui-deadline")
        for event in detail.get("facts",[]):
            step=event.get("step")
            sample=event.get("values") or {}
            if step=="closed" and (sample.get("sent") is not True or sample.get("closed") is not True
                    or sample.get("present") is not False):
                flags.add("ui-close-unconfirmed")
            setup=bool(isinstance(step,str) and re.fullmatch("setup-[1-4]-(before|after)",step))
            if not setup and step not in ("before","after"):
                continue
            phase="setup" if setup else step
            report=sample.get("report") or {}
            if sample.get("error") is True or report.get("error") is True or report.get("status") in ("error","failed"):
                flags.update(("ui-report-error","error","parameter-"+phase+"-error"))
            if report.get("status")=="cancelled":
                flags.add("parameter-"+phase+"-cancelled")
            if report.get("reportedFallback") is True or (report.get("route") or {}).get("reportedFallback") is True:
                flags.add("reported-fallback")
            if step=="after":
                if sample.get("manual") is True:
                    flags.add("parameter-manual")
                if sample.get("hasResult") is False:
                    flags.add("parameter-no-result")
                if report.get("changed") is False:
                    flags.add("parameter-same-report")
                if report.get("read")=="absent":
                    flags.add("parameter-no-report")
                action="click" if detail.get("widget")=="equalization" else "change"
                if (sample.get("events") or {}).get(action)==0:
                    flags.add("parameter-no-"+action+"-event")
                control=sample.get("control") or {}
                if control.get("present") is True and "value" in control and "after" in detail:
                    value_read,wanted=control["value"],detail["after"]
                    if value_read is None:
                        flags.add("parameter-value-unknown")
                    elif not json_equal(value_read,wanted):
                        flags.add("parameter-difference")
                    # The engine can normalise a value (e.g. zero threshold).
                    # Record the observed pair, without assigning blame or severity.
                    if value_read is not None and report.get("parameter") is not None and not json_equal(
                            value_read,report["parameter"]):
                        flags.add("parameter-report-difference")
    if detail.get("schema")=="sherloq.menu-panel/1":
        state=detail.get("state")
        # Fixed vocabulary only. A task may report a panel that was still busy
        # or a hidden entry without reporting an algorithm failure.
        if state in ("original","absent","unavailable","ambiguous","loading","no-input","empty-attachment",
                     "report-error","panel-error","source-unavailable","return-missing","home-missing",
                     "manual","links","report","result","preparing","busy","idle","close-pending"):
            flags.add("menu-"+state)
        if state in ("panel-error","report-error"):
            flags.add("error")
        follow=detail.get("follow")
        if isinstance(follow,dict):
            stop=follow.get("stop")
            if stop in ("binding","attachment","command-changed","command-unavailable","error","output","idle","deadline"):
                flags.add("panel-"+stop)
            if follow.get("clicked") is True:
                flags.add("panel-click")
            if follow.get("hasResult") is False:
                flags.add("panel-no-result")
            if follow.get("hasReport") is True:
                flags.add("panel-report")
        for event in detail.get("facts",[]):
            dialog=(event.get("values") or {}).get("dialog")
            if dialog in ("accepted","dismissed","error"):
                flags.add("close-dialog-"+dialog)
    if detail.get("schema") in ("sherloq.comparison-pair/1","sherloq.clone-controls/1"):
        # A collection can finish after a control, a report or the panel
        # failed to arrive. Keep those facts separate from browser shutdown.
        for event in detail.get("facts",[]):
            step=event.get("step")
            sample=event.get("values") or {}
            report=sample.get("report")
            if isinstance(step,str) and step.endswith("-unavailable"):
                flags.add("ui-control-unavailable")
            if step=="close-unavailable" or step=="closed" and sample.get("closed") is False:
                flags.add("ui-close-unconfirmed")
            if sample.get("signal")=="deadline":
                flags.add("ui-deadline")
            if sample.get("signal")=="ownership":
                flags.add("ui-binding-lost")
            if step=="attached" and sample.get("attached") is False:
                flags.add("ui-attachment-missing")
            if sample.get("signal")=="error" or isinstance(report,dict) and (
                    report.get("failedAttempt") is True or report.get("error") is True):
                flags.update(("ui-report-error","error"))
            if step in ("normal","ssim","result") and sample.get("hasResult") is False:
                flags.add("ui-no-result")
    transfer=detail.get("transfer")
    if transfer:
        if transfer.get("notificationError"):
            flags.add("transfer-notification-error")
        if transfer.get("error") or not transfer.get("delivered"):
            flags.update(("error","export-error"))
        # A nonempty destination is refused before dispatch. Its existing
        # entries must be left alone. No file belonging to this attempt exists.
        if (transfer.get("error")=="destination" and transfer.get("received") is False
                and transfer.get("delivered") is False and "attempts" not in transfer):
            flags.add("destination-refused")
        elif transfer.get("remaining")!=0 or transfer.get("received") and not transfer.get("deleted"):
            flags.add("cleanup-error")
        record=next((v["values"] for v in detail.get("facts",[]) if v["step"]==transfer.get("key")),{})
        if transfer.get("sha256") and record.get("sha256") and (
                record["sha256"]!=transfer["sha256"] or any(
                record.get("bytes")!=transfer[k] for k in ("bytes","diskBytes") if k in transfer)):
            flags.update(("difference","download-difference"))
    photo_fields(detail.get("photo"),detail.get("client"))
    guard=witness.get("guard") or {}
    # Older one-shot workers could exit zero even after reporting a failed resource close.
    # A per-attempt release in a shared series is distinct from closing that series.
    if "guard" in witness and "attemptClosed" not in guard and guard.get("closed") is not True:
        flags.add("resource-close-refused" if guard.get("closed") is False else "resource-close-unconfirmed")
    if guard and (guard.get("closed",guard.get("attemptClosed")) is not True or guard.get("errors") or guard.get("blocked")):
        flags.add("browser-event")
    if guard.get("aborted"):
        flags.add("request-aborted")
    for event in (guard.get("trace") or {}).get("events",[]):
        if marker:=http_signal(event):
            flags.update(("browser-event",marker))
    # A dialog reports one boolean, a runner can report one per owner.
    # Only an explicit false records a refusal. Unknown old fields remain readable.
    closed=detail.get("closed")
    if (guard.get("closed") is False or guard.get("attemptClosed") is False or value.get("cleanupError") or detail.get("cleanupFault") or
            (value.get("lifecycle") or {}).get("failures") or
            (detail.get("lifecycle") or {}).get("failures") or
            closed is False or isinstance(closed,dict) and any(v is False for v in closed.values())):
        flags.add("cleanup-error")
    if detail.get("schema")=="sherloq.batch-resume/1":
        cleanup=detail.get("cleanup")
        if closed is not True or not isinstance(cleanup,dict) or cleanup.get("disposed") is not True:
            flags.add("ui-close-unconfirmed")
        if isinstance(cleanup,dict) and (cleanup.get("disposed") is False or
                any(type(cleanup.get(k)) is int and cleanup[k]>0 for k in ("files","bytes"))):
            flags.add("cleanup-error")
    if detail.get("resumeBound") is False:
        flags.add("resume-unbound")
    if ((detail.get("photo") or {}).get("oracle") or {}).get("status")=="FAILED_NUMERICAL":
        flags.add("difference")
    if detail.get("fault") or detail.get("status")=="failed" or detail.get("issue"):
        flags.add("error")
    if (detail.get("reported") or {}).get("partial"):
        flags.add("partial-output")
    if isinstance(detail.get("issue"),dict) and detail["issue"].get("stage")=="export":
        flags.add("export-error")
    if ((detail.get("photo") or {}).get("oracle") or {}).get("reason")=="native-decoder-divergence":
        flags.update(("difference","decoder-difference"))
    gradient=detail.get("gradient") or {}
    if gradient.get("status")=="FAILED_NUMERICAL" or (gradient.get("changedPixels") or 0)>0:
        flags.update(("difference","gradient-difference"))
    if gradient.get("status")=="INCONCLUSIVE" or "status" not in gradient and gradient.get("checkedPixels")==0:
        flags.add("gradient-inconclusive")
    if detail.get("imported") and detail.get("client") and (
          detail["imported"].get("pixelSha256")!=detail["client"].get("pixelSha256")):
        flags.update(("difference","client-import-difference"))
    if value.get("numerical") in ("mismatch","different","failed"):
        flags.add("difference")
    for out in value.get("outputs",[]):
        photo=out.get("photo") or {}
        photo_fields(photo,photo.get("client"))
        if out.get("parameterMatch") is False:
            flags.add("parameter-difference")
        if out.get("exportError") or out.get("errorReportError"):
            flags.add("export-error")
        if out.get("readErrors"):
            flags.add("read-error")
        if out.get("nonFiniteScore"):
            flags.add("non-finite-score")
        if out.get("error"):
            flags.add("error")
        if out.get("partial"):
            flags.add("partial-output")
        measurement=out.get("science") or {}
        if measurement.get("status")=="FAILED_NUMERICAL":
            flags.add("difference")
        if measurement.get("reason")=="native-decoder-divergence":
            flags.update(("difference","decoder-difference"))
        for f in out.get("files",[]):
            if f.get("readError") or f.get("hashError"):
                flags.add("read-error")
            cmp=f.get("comparison") or {}
            if (cmp.get("reason")=="different-layout" or cmp.get("status") in ("mismatch","different","failed") or
                cmp.get("scientific")=="FAILED_NUMERICAL" or (cmp.get("changedPixels") or 0)>0):
                flags.add("difference")
    return flags


def rows(packet,*,stage=None,flag=None,task=None,case=None,sample=None,requested=None,actual=None,history=False):
    need(not stage or stage in packet["stages"],"Unknown stage")
    for step in packet["plan"]["steps"]:
        name=step["id"]
        if stage and name!=stage:
            continue
        data=packet["stages"][name]
        order=ranks(data["events"])
        closing={}
        session=last=None
        for event in data["events"]:
            if event["kind"]=="session":
                session,last=event["session"],None
            elif event["kind"]=="start":
                last=event["attempt"]
            elif event["kind"]=="closed":
                if event.get("returncode",0):
                    closing[event["session"]]=(last,event)
                session=last=None
            elif event["kind"]=="shutdown-error" and session:
                closing[session]=(last,event)
                session=last=None
        for row in facts(data["requests"],data["events"]):
            req=row["request"]
            if ((task and req["id"] not in task) or (case and req["case"]!=case)
                   or (sample and req["sample"]!=sample)):
                continue
            rejected=[dict(seq=s,**data["events"][s-1]["rejected"]) for a in row["attempts"]
                      for s in a["events"] if "rejected" in data["events"][s-1]]
            flags=_flags(row)
            for attempt in row["attempts"]:
                attempt["sessionRank"]=order[attempt["attempt"]]
                if attempt["session"] in closing:
                    token,event=closing[attempt["session"]]
                    attempt["sessionEnd"]={k:event[k] for k in ("kind","at","seq","error","returncode") if k in event}
                    flags.append("shutdown-error" if event["kind"]=="shutdown-error" else "abnormal-exit")
                    if token==attempt["attempt"]:
                        flags.append("last-in-interrupted-session")
            flags=sorted(set(flags))
            mismatch=conflicts(row,data["events"])
            if mismatch:
                row["bindingConflicts"]=mismatch
                flags.append("binding-conflict")
            if rejected:
                row["rejected"]=rejected
                flags.append("rejected-reply")
            if flag and not set(flag).intersection(flags):
                continue
            if (requested or actual) and not any(
                   (not requested or m["requested"]==requested) and (not actual or (m["actual"] or "none")==actual)
                   for current in row["modes"] for m in ([current,*current["previous"]] if history else [current])):
                continue
            yield dict(row,stage=name,flags=flags)


def compact(row):
    request=row["request"]
    snapshots=[dict(attempt=a["attempt"],seq=p["seq"],requested=p.get("requested"),batch=p["progress"]["batch"])
               for a in row["attempts"] for p in a["pulses"] if "batch" in p.get("progress",{})]
    return dict(stage=row["stage"],task=request["id"],case=request["case"],sample=request["sample"],
                repetition=request["repetition"],attempts=len(row["attempts"]),status=row["status"],
                collection=row.get("collection"),reason=row.get("reason"),error=row.get("error"),
                flags=row["flags"],bindingConflicts=row.get("bindingConflicts",[]),
                **({"batches":snapshots} if "batch-before-loss" in row["flags"] else {}),
                sessionEvents=[a["sessionEnd"] for a in row["attempts"] if a.get("sessionEnd")],
                modes=[dict(requested=m["requested"],actual=m["actual"],
                source=m["source"],functional=(m["output"] or {}).get("functional"),
                acceleration=(m["output"] or {}).get("acceleration"),phase=m["phase"],
                reason=(m["output"] or {}).get("reason"),seq=m["seq"],
                error=(m["output"] or {}).get("error"),
                previous=[dict(attempt=v["attempt"],seq=v["seq"],source=v["source"],actual=v["actual"],
                     phase=v["phase"],functional=v["output"].get("functional"),acceleration=v["output"].get("acceleration"),
                     error=v["output"].get("error")) for v in m["previous"]],
                **_extra(m["output"] or {})) for m in row["modes"]])


def _extra(output):
    witness=output.get("witness")
    if not witness:
        return {}
    a=witness["measurement"]
    view=gesture_view.describe(a)
    return dict(observedStep=a.get("step") or a.get("phase"),guard=witness["guard"],issue=a.get("issue"),
                **({"gestureView":view} if view else {}),
                observationCode=a.get("fault") or a.get("reason") or (a.get("transfer") or {}).get("error") or
                  (a.get("gradient") or {}).get("reason") or
                  ((a.get("photo") or {}).get("oracle") or {}).get("reason"))


def summary(packet,chosen):
    flags=Counter()
    routes=Counter()
    totals=Counter()
    for r in chosen:
        flags.update(r["flags"])
        for m in r["modes"]:
            o=m["output"] or {}
            key=(m["requested"],m["actual"],o.get("functional"),o.get("acceleration"))
            routes[key]+=1
            totals["requestedModes"]+=1
            totals["modeReports"]+=int(m["output"] is not None)
    return dict(packet=packet["sha256"],campaign=packet["campaign"],selected=len(chosen),
                planned=packet["plan"]["total"],flags=dict(flags),**totals,
                routes=[dict(requested=a,actual=b,functional=c,acceleration=d,count=n)
                        for (a,b,c,d),n in routes.items()])
