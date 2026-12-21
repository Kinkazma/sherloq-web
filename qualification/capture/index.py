"""Private return index. Each line stands alone. No selection, merging or scoring."""
from __future__ import annotations

import argparse
from collections import Counter
import re

from lab.codec import HEX,encode
from lab.plan import TARGETS
from . import fleet,measures,packet,presentation,receive


VERSION=re.compile(r"[0-9]+(?:\.[0-9]+){1,4}(?:-(?:methods|rc|beta|alpha)\.[0-9]+)?")
MAX_INCIDENTS=10
CLOSE_CODES=frozenset("""
    resource-close-refused resource-close-unconfirmed closure-refused unconfirmed-page-link
    series-close-resources series-close-late-event series-close-refused series-close-timeout series-exit
""".split())
# Unlike a detailed local inspection, the index never quotes a peer's custom labels.
STAGES=frozenset("""
    preflight startup shutdown dispatch input import instrument batch compute kernel export output
    readback cleanup complete refused reopened finished archive-zip-member archive-inspect archive-read
    archive-native archive-saved archive-export structure-menu exif-open altered-picker home-click
    panel-watch panel-after-click panel-sample panel-signal panel-end panel-failure panel-view closed-click preparation calculation
    display execution loading initialization inference analysis render dependency-wait
    iterations-unavailable close-unavailable reflections-unavailable algorithm-unavailable
    expand-unavailable run-unavailable ssim-unavailable browser-download
    before after closed finish close
    setup-1-before setup-1-after setup-2-before setup-2-after
    setup-3-before setup-3-after setup-4-before setup-4-after
""".split())
CODES=frozenset("""
    capabilities cannot-start-worker window-closed case-deadline no-contact no-progress worker-eof dependency-wait
    broken-pipe page-closed worker-error invalid-ndjson invalid-receipt invalid-evidence outside-budget
    page-loop-startup page-loop-next page-loop-task page-loop-result page-loop-confirm
    shutdown-unconfirmed shutdown-failed wait address SecurityError TypeError RangeError SyntaxError
    NotFoundError AbortError TimeoutError InvalidStateError QuotaExceededError GPUOutOfMemoryError
    EngineError Error GPUValidationError GPUInternalError RuntimeError CompileError LinkError DOMException
    MEMORY_LIMIT EXPORT_FAILED ZIP_CLEANUP MISSING_MEMBER BATCH_CLEANUP TIMEOUT CANCELLED
    destination-refused ui-control-unavailable ui-close-unconfirmed ui-deadline ui-binding-lost
    setup-unavailable control-unavailable panel-unavailable attachment-unavailable equalization-link
    NEURAL_EXECUTION DEPENDENCY_DOWNLOAD_FAILED GPU_UNAVAILABLE WORKER_LOAD_FAILED FOCAL_FAILED NATIVE_BASIS_UNAVAILABLE
""".split()) | CLOSE_CODES | presentation.CODES | frozenset("http-"+str(code) for code in range(400,600))


def _token(pattern,value):
    return value if isinstance(value,str) and len(value)<=64 and pattern.fullmatch(value) else None


def _identity(doc):
    info=measures.stations(doc)
    editions={}
    browsers=Counter()
    targets=set()
    for step in info["steps"].values():
        build=step["build"] or {}
        key=(_token(HEX,build.get("sha256")),_token(VERSION,build.get("version")),
             _token(VERSION,build.get("engineVersion")))
        hashes=editions.setdefault(key,[])
        harness=_token(HEX,step["harness"])
        if harness and harness not in hashes:
            hashes.append(harness)
        targets.add(step["browser"] if step["browser"] in TARGETS else "unknown")
        for session in step["sessions"].values():
            device=session["device"] or {}
            name=device.get("target")
            browsers[name if name in TARGETS else "unknown",_token(VERSION,device.get("version"))]+=1
    return dict(packet=doc["sha256"],campaign=info["campaign"],plan=info["plan"],
                station=_token(fleet.OPAQUE,info["station"]),driver=_token(HEX,info["driver"]),
                editions=[dict(build=b,version=v,engineVersion=e,harnesses=h) for (b,v,e),h in editions.items()],
                targets=sorted(targets),
                browsers=[dict(browser=b,version=v,sessions=n) for (b,v),n in browsers.items()])


def _describe(doc):
    counts=dict(requested=0,attempts=0,pending=0,withoutStart=0,withoutOutput=0,modes=0,
                missingModes=0,reportedWithoutRoute=0,sessions=0,startupErrors=0,shutdownErrors=0,
                unclosedSessions=0,nonzeroClosures=0,unfinishedLines=0)
    signals=Counter()
    timing=dict(endedAttemptsTimed=0,endedEstimated=0,attemptSecondsSum=None)
    incidents=[]
    limited=False

    def incident(error,stage=None):
        nonlocal limited
        if not error:
            return
        if isinstance(error,dict):
            stage=error.get("stage") or error.get("phase") or stage
            error=error.get("code")
        item=dict(stage=stage if isinstance(stage,str) and stage in STAGES else None,
                  code=error if isinstance(error,str) and error in CODES else None)
        if (error and not item["code"]) or (stage and not item["stage"]):
            limited=True
        if any(item.values()) and item not in incidents:
            if len(incidents)<MAX_INCIDENTS:
                incidents.append(item)
            else:
                limited=True

    for stage in doc["stages"].values():
        counts["unfinishedLines"]+=int(stage["unfinishedLine"] is not None)
        for event in stage["events"]:
            kind=event["kind"]
            if kind=="session":
                counts["sessions"]+=1
                counts["unclosedSessions"]+=1
            elif kind=="closed":
                counts["unclosedSessions"]-=1
                counts["nonzeroClosures"]+=int(event.get("returncode",0)!=0)
            elif kind in ("startup-error","shutdown-error"):
                counts["startupErrors" if kind=="startup-error" else "shutdownErrors"]+=1
                incident(event["error"],kind.split("-")[0])
                # The scheduler wraps the channel code in a generic shutdown event.
                # Do not publish the trailing details (session, index or free text).
                error=event["error"]
                if kind=="shutdown-error" and isinstance(error,dict) and error.get("code")=="shutdown-failed":
                    detail=error.get("detail")
                    token=detail[:80].partition(" ")[0] if isinstance(detail,str) else None
                    if token in CLOSE_CODES:
                        incident(token,"shutdown")
            elif event.get("rejected"):
                incident(event["rejected"].get("reason"),event.get("phase"))

    # receive.rows also includes previous observations and unacknowledged checkpoints.
    for row in receive.rows(doc):
        counts["requested"]+=1
        counts["pending"]+=int(row["endSeq"] is None)
        counts["withoutStart"]+=int(not row["attempts"])
        counts["withoutOutput"]+=int(not any(m["output"] is not None for m in row["modes"]))
        signals.update(row["flags"])
        for _,phase,code,_ in presentation.interrupted(row):
            incident(code,phase)
        for flag in row["flags"]:
            code=flag.removeprefix("previous-")
            if code in ("resource-close-refused","resource-close-unconfirmed"):
                incident(code,"shutdown")
        for attempt in row["attempts"]:
            counts["attempts"]+=1
            incident(attempt["error"],attempt["phase"])
            seconds=attempt["elapsed"]
            if attempt["endSeq"] is not None:
                if "bounded-estimate" in attempt["flags"]:
                    timing["endedEstimated"]+=1
                elif type(seconds) in (float,int) and 0<=seconds<=2**53:
                    timing["endedAttemptsTimed"]+=1
                    timing["attemptSecondsSum"]=(timing["attemptSecondsSum"] or 0)+seconds
        for mode in row["modes"]:
            counts["modes"]+=1
            if mode["output"] is None:
                counts["missingModes"]+=1
                continue
            counts["reportedWithoutRoute"]+=int(mode["actual"] in (None,"","unknown","none"))
            for record in (mode,*mode["previous"]):
                out=record["output"]
                witness=out.get("witness") or {}
                detail=witness.get("measurement") or {}
                for phase,code in presentation.signals(detail):
                    incident(code,phase)
                incident(detail.get("issue") or detail.get("fault") or detail.get("reason"),
                         detail.get("phase") or detail.get("step"))
                if detail.get("schema")=="sherloq.panel-gesture/1":
                    for fact in detail.get("facts",[]):
                        phase=fact.get("step")
                        if isinstance(phase,str) and re.fullmatch("(?:setup-[1-4]-)?(?:before|after)",phase):
                            report=(fact.get("values") or {}).get("report")
                            if isinstance(report,dict) and report.get("code"):
                                incident(report["code"],phase)
                transfer=detail.get("transfer")
                if isinstance(transfer,dict) and transfer.get("error")=="destination" and (
                        transfer.get("received") is False and transfer.get("delivered") is False and
                        "attempts" not in transfer):
                    incident("destination-refused","browser-download")
                if detail.get("schema") in ("sherloq.comparison-pair/1","sherloq.clone-controls/1"):
                    for fact in detail.get("facts",[]):
                        phase=fact.get("step")
                        if isinstance(phase,str) and phase.endswith("-unavailable"):
                            incident("ui-close-unconfirmed" if phase=="close-unavailable" else
                                     "ui-control-unavailable",phase)
                        outcome=(fact.get("values") or {}).get("signal")
                        if outcome in ("deadline","ownership"):
                            incident("ui-deadline" if outcome=="deadline" else "ui-binding-lost",phase)
                follow=detail.get("follow")
                if isinstance(follow,dict) and isinstance(follow.get("failure"),dict):
                    failure=follow["failure"]
                    chain=failure.get("chain")
                    for cause in (chain[:3] if isinstance(chain,list) else []):
                        if isinstance(cause,dict):
                            incident(cause.get("code") or cause.get("name"),failure.get("phase"))
                for event in ((witness.get("guard") or {}).get("trace") or {}).get("events",[]):
                    if event.get("kind")=="pageerror":
                        incident(event)
                    elif marker:=receive.http_signal(event):
                        incident(marker,event.get("phase"))
                archive=out.get("archive") or {}
                for err in archive.get("errors",[]):
                    incident(err,"export")
                for group in (out,*out.get("outputs",[]),*archive.get("records",[])):
                    for key in ("error","runError","exportError","errorReportError","cleanupError"):
                        incident(group.get(key),record.get("phase"))
                    for err in group.get("readErrors",[]):
                        incident(err,"readback")
    if timing["attemptSecondsSum"] is not None:
        timing["attemptSecondsSum"]=round(timing["attemptSecondsSum"],6)
    return dict(_identity(doc),counts=counts,signals=dict(signals),timing=timing,
                incidents=incidents,incidentsLimited=limited)


def entries(paths):
    """Yield one dictionary per path. Only fixed-size fingerprints survive a file boundary."""
    seen={}
    campaigns={}
    for index,path in enumerate(paths,1):
        try:
            # packet.read verifies the envelope, plans, journal links and receipts in memory.
            value=_describe(packet.read(path))
        except fleet.ERRORS:
            line=dict(index=index,verified=False,reason="unverified-return")
        else:
            line=dict(index=index,verified=True,**value)
            key,campaign=value["packet"],value["campaign"]
            if key in seen:
                line["duplicateOf"]=seen[key]
            elif campaign in campaigns:
                # Only capture.fleet can reconcile prefixes and forks against an expected roster.
                line["sameCampaignAs"]=campaigns[campaign]
            seen.setdefault(key,index)
            campaigns.setdefault(campaign,index)
        yield line


def main(argv=None):
    parser=argparse.ArgumentParser(description="Index privé, une ligne par retour. Vérification du transport uniquement.")
    parser.add_argument("files",nargs="+",metavar="FILE")
    code=0
    for line in entries(parser.parse_args(argv).files):
        print(encode(line).decode("utf-8"),flush=True)
        if not line["verified"]:
            code=1
    return code


if __name__=="__main__":
    raise SystemExit(main())
