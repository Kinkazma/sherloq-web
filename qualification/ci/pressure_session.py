"""Drive the real batch runner in one Chromium tab, without an inference deadline."""
from pathlib import Path
import re
import subprocess
import time

from lab.codec import decode,encode,need,sha
from plans.catalog import cases
from ci.pressure_memory import Sampler
from ci.pressure_receipt import PHASES,code,summarize,take

PCA="colors.pca-project-0-"
ELA="ela.classic-default-"
GRADIENT="detail.gradient-default-"
PANEL=((PCA,10),(ELA,10),(PCA,30),(GRADIENT,30),("inspection.adjust-brightness-",30),
       (ELA,30),(GRADIENT,30),(PCA,10))
BATCH=6


def requests():
    table={r["id"]:r for r in cases()}
    result=[]
    for i,(name,mp) in enumerate(PANEL):
        row=dict(table[name+str(mp)+"mp"],seed=112)
        need(row["kind"]=="analysis" and row["fixtureSource"]=="synthetic" and
             row["runnable"] and not row["requires"] and not row["gpuOnly"] and
             not row.get("sample") and row["sizeMP"]==mp,"Pressure catalogue drift")
        if i==BATCH:
            # color-chart ignores the seed. Only noise-chart yields three distinct inputs.
            row.update(fixture="noise-chart",series=[112,113,114])
        result.append(row)
    return result


def event(proc):
    line=proc.stdout.readline(4*1024**2+1)
    if not line:raise EOFError("Driver ended")
    need(line.endswith(b"\n") and len(line)<=4*1024**2,"Event size")
    return decode(line)


def device(ready,dependency):
    need(ready.get("type")=="ready" and ready.get("appVersion")=="0.36" and
         ready.get("dependency")==dependency and ready.get("target")=="chromium" and
         re.fullmatch(r"[0-9]{1,5}(?:\.[0-9]{1,6}){1,4}",ready.get("version","")),"Browser identity")
    hw=ready["hardware"]
    return dict(browser=ready["version"],**take(hw,("threads",)),
                **{k:hw[k] for k in ("shared","isolated","wasmSIMD","wasmThreads") if type(hw.get(k)) is bool},
                failures=len(ready.get("failures",[])),warnings=len(ready.get("warnings",[])))


def execute(proc,row,index,station,write):
    token=sha([station,index,row])[:32]
    order=dict(row=row,modes=["cpu"],attempt=token,collect=True,timeout=None)
    start=time.monotonic()
    elapsed=lambda:round(1000*(time.monotonic()-start))
    write(dict(kind="start",index=index,case=row["id"],fixture=row["fixture"],
               seeds=row.get("series",[row["seed"]]),config=sha(row)))
    phase="starting"
    beats=updates=last=0
    sent=set()
    with Sampler(proc.pid) as memory:
        proc.stdin.write(encode(order)+b"\n")
        proc.stdin.flush()
        while True:
            e=event(proc)
            need(e.get("attempt")==token,"Unexpected event")
            if e.get("type")!="progress":break
            detail=e["detail"]
            if detail.get("phase")=="heartbeat":
                beats+=1
                continue
            updates+=1
            last=elapsed()
            phase=code(detail.get("phase"),PHASES)
            if phase in ("starting","import","run","output","encode-png","resource-wait","dependency-wait") and phase not in sent:
                write(dict(kind="progress",index=index,phase=phase,ms=last))
                sent.add(phase)
        need(e["type"] in ("result","error"),"Unexpected reply")
    report=summarize(e)
    write(dict(kind="result",index=index,ms=elapsed(),phase=phase,updates=updates,
               lastActivityMs=last,heartbeats=beats,memory=memory.report,**report))
    return report


def run(tab,env,identity,rows,write):
    """Checkpoints are append-only. A stopped tab cannot produce a clean-session receipt."""
    write(dict(kind="setup",**identity,steps=len(rows),plan=sha(rows)))
    proc=subprocess.Popen(["node",str(tab),"chromium"],env=env,stdin=subprocess.PIPE,
                          stdout=subprocess.PIPE,stderr=subprocess.DEVNULL)
    done=0
    incidents=0
    try:
        ready=device(event(proc),identity["manifest"])
        write(dict(kind="ready",**ready))
        need(not ready["failures"],"Startup failure")
        for i,row in enumerate(rows):
            report=execute(proc,row,i,identity["station"],write)
            done+=1
            expected=len(row.get("series",[row["seed"]]))
            ok=(report["functional"]=="reported" and len(report["outputs"])==expected and
                all(x["images"] and x["images"][0]["samples"] for x in report["outputs"]))
            incidents+=int(not ok or bool(report["diagnostics"]["failures"]) or
                           report["cleanupError"] is not None or report["failures"]>0)
            print("Recorded",done,"of",len(rows),flush=True)
    finally:
        try:proc.stdin.close()
        except BrokenPipeError:pass
        proc.stdout.close()
        rc=proc.wait()
        write(dict(kind="closed",steps=done,exit=rc,incidents=incidents))
    return rc==0 and done==len(rows) and incidents==0
