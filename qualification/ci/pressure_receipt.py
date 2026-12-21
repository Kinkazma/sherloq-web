"""Fixed numeric observations only. Do not copy raw reports, URLs or browser messages."""
from collections import Counter
import math
import re
from lab.codec import need,sha

MODES=("cpu","webgpu","mixed","wasm","none","unknown","multiple")
ERRORS=("INTERNAL","MEMORY_LIMIT","OUT_OF_MEMORY","WORKER_FAILED","ABORTED","CANCELLED",
        "MISSING_OUTPUT","MISSING_RESULT","EXPORT_COUNT","BATCH_EXPORT_ERROR","BATCH_TOOL_ERROR",
        "BROWSER_OWNER_FAILED","QuotaExceededError","TypeError","RangeError","Error","AbortError")
PHASES=("prepare-input","input-ready","starting","import","imported","run","image-start",
        "tool","kernel","decode","progress","covariance","projection","normalize","image-done",
        "pass-progress","finished","output","encode-json","encode-png","jpeg-render",
        "complete","mode-finished","dependency-wait","dependency-resumed","dependency-cleared",
        "resource-wait","not-run","error")
POLICY=("budgetBytes","policyAvailableBytes","retainedBytes","cacheBytes","activeReservationBytes",
        "peakAccountedBytes","activeRecoveries","allocationRequestedBytes","allocationTargetedReleasedBytes",
        "allocationOtherAccountedBytes","accountedBytes")
RUN=("workers","workerJobs","gpuJobs","temporaryStorageBytes","wasmHeapBytes","gpuBytes",
     "cacheEntries","evictions","copiedOutputBytes","sessionRuns")


def number(x):
    return type(x) in (float,int) and math.isfinite(x) and 0<=x<2**53


def take(d,keys):
    return {k:round(d[k],3) for k in keys if isinstance(d,dict) and number(d.get(k))}


def digest(x):
    return x if isinstance(x,str) and re.fullmatch("[a-f0-9]{64}",x) else None


def code(x,values):
    return x if x in values else "unknown"


def failure(error):
    if not error:return None
    if not isinstance(error,dict):return {"code":"unknown"}
    return dict(code=code(error.get("code"),ERRORS),phase=code(error.get("phase"),PHASES))


def plane(file):
    image=dict(**take(file,("width","height","bytes","colorType","bitDepth")),
               encoded=digest(file.get("hash")),samples=digest(file.get("sampleSha256")))
    t=file.get("trace") or {}
    if t.get("schema")=="sherloq.byte-trace/1" and (t.get("gx"),t.get("gy"))==(8,8):
        trace=take(t,("gx","gy","channels"))
        for k,n in (("sketch",128),("local",64),("sum",64),("energy",64)):
            values=t.get(k)
            need(isinstance(values,list) and len(values)==n and
                 all(type(v) is int and abs(v)<2**53 for v in values),"Raster trace")
            trace[k]=values
        image["trace"]=trace
    return image


def output(o):
    files=o.get("files",[])
    return dict(**take(o,("ms","width","height","fileCount")),
        source=digest(o.get("inputSha256")),pixels=digest(o.get("pixelSha256")),
        params=sha(o["params"]) if o.get("params") is not None else None,
        domain=digest(o.get("domainSha256")),route=code(o.get("actual"),MODES),
        requested=code(o.get("requestedByEngine"),MODES),provenance=code(o.get("provenance"),MODES),
        state=code(o.get("state"),("done","error","cancelled","partial","skipped")),
        partial=o.get("partial") is True,error=failure(o.get("error")),runError=failure(o.get("runError")),
        images=[plane(f) for f in files if f.get("ext")=="png" and f.get("role")=="result"][:1])


def snapshot(data):
    batch=data.get("batch",{})
    return dict(**take(data.get("host"),("heapUsedBytes","heapCapacityBytes","originUsageBytes","originQuotaBytes")),
                **take(batch,("images","studies")),**take(batch.get("artifacts"),("files","bytes","retainedResultBlobBytes")),
                **take(data.get("policy"),POLICY))


def summarize(event):
    result=event.get("result") or {}
    modes=result.get("results") or [{}]
    mode=modes[0]
    life=mode.get("lifecycle") or {}
    phases=life.get("phases") or {}
    rows=mode.get("outputs") or []
    diagnostics={}
    for key in ("warnings","failures"):
        counts=Counter()
        for e in event.get(key,[]):
            label=code(e.get("kind"),("response","exception","request","blocked-request","crash","omitted-errors","omitted-requests"))
            status=e.get("status")
            if type(status) is int and 100<=status<=599:label+="-"+str(status)
            if e.get("cause")=="net::ERR_ABORTED":label+="-aborted"
            counts[label]+=1
        diagnostics[key]=dict(counts)
    return dict(diagnostics=diagnostics,input=take(result,("inputMs",)),
        **take(mode,("elapsedMs","batchMs","importMs")),
        actual=code(mode.get("actual"),MODES),reportedFallback=mode.get("reportedFallback") is True,
        functional=code(mode.get("functional"),("reported","failed","not-run")),
        error=failure(event if event.get("type")=="error" else mode.get("error")),
        cleanupError=failure(mode.get("cleanupError")),outputs=[output(o) for o in rows[:3]],
        cleanup=[dict(action=code(r.get("action"),("unload","clear","dispose")),
                      ok=r.get("ok") is True,**take(r,("ms",))) for r in life.get("cleanup",[])[:4]],
        failures=len(life.get("failures",[])),anomalies=len(life.get("anomalies",[])),
        phases={k:snapshot(phases[k]) for k in ("before","after","unloaded","cleaned") if k in phases},
        runs=[dict(**take(r,RUN),policy=take(r.get("policy"),POLICY),
                   storage=code(r.get("storage"),("memory","opfs","disk","idb")))
              for r in life.get("runs",[])[:3]])
