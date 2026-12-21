"""One fixed workload per runner. Raw transport and browser output stay on the runner."""
import hashlib
import json
import os
from pathlib import Path
import platform
import re
import shutil
import stat
import subprocess
import sys
import time

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from capture import packet
from ci import restore
from lab.codec import decode, encode, need, sha

STEPS = ("plan", "refusal", "contracts", "checkout", "restore", "dependencies",
         "chromium", "first", "partial", "continue", "closed", "check")
COUNTERS = set("index fractions requested exitCode candidatePaths modeledBytes budgetBytes "
               "settled attempts events reportedModes pending sessions incompletePasses".split())
ROUTES = {"cpu", "webgpu", "mixed", "unknown", "wasm", "none"}
METHODS = {"file.digest": "jpeg-edit", "metadata.structure": "exif-jpeg"}
VERSION = r"[0-9]{1,5}(?:\.[0-9]{1,6}){1,4}"
HEX = r"[a-f0-9]{64}"
NOTES = {"ok", "pending", "refused", "failed", "unconfirmed"}
STATES = {"reported", "passed", "failed", "not-run", "unknown", "unsupported", "inconclusive"}
DEFAULT = {"source", "pixels", "domain", "params", "job", "checkpoint"}


def number(n):
    return type(n) is int and 0 <= n < 2**53


def safe_file(path, limit):
    st = path.lstat()
    need(stat.S_ISREG(st.st_mode) and st.st_nlink == 1 and 0 < st.st_size <= limit, "File rejected")
    return path.read_bytes()


def validate(row):
    need(set(row) == {"step", "state", "code", "freeBefore", "freeAfter", "ms", "counts", "cases"}, "Fields")
    need(row["step"] in STEPS and row["state"] in NOTES and
         all(number(row[k]) for k in ("freeBefore","freeAfter","ms","code")) and
         row["code"] <= 255, "Step")
    counts = row["counts"]
    need(type(counts) is dict and counts.keys() <= COUNTERS and all(map(number, counts.values())), "Counters")
    cases = row["cases"]
    need(type(cases) is list and len(cases)<=2 and len({c["method"] for c in cases})==len(cases), "Cases")
    for item in cases:
        need(set(item) == DEFAULT | {"method","fixture","requested","actual","functional","browser",
             "width","height","seed","closed","status","fallback","gpu","nonfinite","files","oracle","ms"}, "Case")
        need(item["fixture"]==METHODS[item["method"]] and item["requested"]=="cpu" and
             item["actual"] in ROUTES and item["functional"] in STATES and
             item["status"] in {"recorded","failed","pending"} and
             item["oracle"] in STATES and item["gpu"] in {"unknown","observed"} and
             type(item["closed"]) is bool and type(item["fallback"]) in (bool,type(None)) and
             (item["width"],item["height"],item["seed"])==(1000,1000,112) and
             all(number(item[k]) for k in ("width","height","seed","ms")) and
             (item["nonfinite"] is None or number(item["nonfinite"])) and
             (item["browser"] is None or re.fullmatch(VERSION,item["browser"])), "Case values")
        need(type(item["files"]) is list and len(item["files"])<=16 and
             all(re.fullmatch(HEX,d) for d in item["files"]), "Output hashes")
        for key in DEFAULT:
            value=item[key]
            need((value is None and key not in ("params","job")) or re.fullmatch(HEX,value), "Digest")
    return row


def compact(fragment):
    events=fragment["events"]
    sessions=[e for e in events if e["kind"]=="session"]
    closed={e["session"] for e in events if e["kind"]=="closed" and e.get("returncode")==0}
    browser=next((e["device"].get("version") for e in reversed(sessions) if "device" in e),None)
    cases=[]
    for req in fragment["requests"]:
        selected=[e for e in events if e.get("job")==req["id"]]
        last=next((x for x in reversed(selected) if x["kind"]=="end"),{})
        cp=next((x for x in reversed(selected) if x["kind"]=="checkpoint"),{})
        output=cp.get("checkpoint",{}).get("output",{})
        layers=output.get("outputs",[])
        need(all(r.get("width")==1000 and r.get("height")==1000 for r in layers),"Unexpected shape")
        need(len(layers)<=1 and req["sizeMP"]==1 and req["modes"]==["cpu"],"Unexpected scope")
        layer=layers[0] if layers else {}
        actual=output.get("actual","unknown")
        cases.append(dict(method=req["operation"],fixture=req["fixture"],job=req["id"],
          params=req["paramsSha256"],source=layer.get("inputSha256"),pixels=layer.get("pixelSha256"),
          domain=layer.get("domainSha256"),checkpoint=cp.get("digest"),seed=112,width=1000,height=1000,
          requested="cpu",actual=actual,functional=output.get("functional","unknown"),
          oracle=layer.get("science",{}).get("status","unknown").lower(),
          files=[f["hash"] for f in layer.get("files",[])],nonfinite=layer.get("nonfinite"),
          gpu="observed" if layer.get("receipt") and layer["receipt"].get("actualGpuWork") is True and actual in ("webgpu","mixed") else "unknown",
          fallback=True if output.get("reportedFallback") is True else None,
          ms=round(last.get("elapsed",0)*1000),browser=browser,
          status="recorded" if last.get("status")=="RECORDED" else "failed" if last else "pending",
          closed=bool(last and sessions) and all(e["session"] in closed for e in sessions)))
    return cases


def append(folder,row):
    # Any rejected row invalidates the whole upload, including a valid prefix.
    guard=folder/"unverified"
    guard.touch(exist_ok=False)
    data=encode(validate(row))+b"\n"
    path=folder/"events.jsonl"
    if path.exists():safe_file(path,65536)
    with path.open("ab") as out:
        out.write(data)
        out.flush()
        os.fsync(out.fileno())
    guard.unlink()


def project(folder,target,identity):
    need(folder.is_dir() and not folder.is_symlink() and
         [p.name for p in folder.iterdir()]==["events.jsonl"],"Unexpected publication input")
    raw=safe_file(folder/"events.jsonl",65536)
    events=[validate(decode(line)) for line in raw.splitlines()]
    need(events and raw==b"".join(encode(e)+b"\n" for e in events) and
         tuple(e["step"] for e in events)==STEPS[:len(events)],"Journal order")
    last=events[-1]
    complete=(last["step"]=="check" and last["state"]=="ok" and
              last["counts"].get("pending")==0 and last["counts"].get("settled")==2)
    result=dict(schema="sherloq.public-smoke/1",**identity,steps=len(events),
                journalSha256=hashlib.sha256(raw).hexdigest(),complete=complete,
                minimumObservedFreeBytes=min(min(e["freeBefore"],e["freeAfter"]) for e in events),
                lastState=last["state"],lastExit=last["code"])
    target.mkdir(mode=0o700)
    for name,data in (("summary.json",encode(result)+b"\n"),("events.jsonl",raw)):
        with (target/name).open("xb") as out:out.write(data)
        need(safe_file(target/name,65536)==data,"Copy mismatch")


def collect(tmp,folder,station):
    folder.mkdir(mode=0o700)
    repo=ROOT.parent
    work=tmp/"recording"
    assets=tmp/"assets"
    engine=repo/"web/engine-source"
    private=dict(PATH=os.environ["PATH"],HOME=os.environ["HOME"],LANG="C.UTF-8",CI="true",
                 SHERLOQ_ASSETS=str(assets),SHERLOQ_PLAYWRIGHT=str(engine/"node_modules/playwright/index.mjs"),
                 PLAYWRIGHT_BROWSERS_PATH=str(tmp/"browsers"),PYTHONDONTWRITEBYTECODE="1")
    py=[sys.executable,"-IB"]
    args=["--profile","smoke","--shard","1/2","--run-id",os.environ["GITHUB_RUN_ID"],
          "--attempt",os.environ["GITHUB_RUN_ATTEMPT"],"--station",station]
    logs={}
    budget=min(shutil.disk_usage(tmp).free,shutil.disk_usage(repo).free,16000000000)
    def call(command, expected=0, data=None):
        nonlocal rc
        p=subprocess.run(command,cwd=repo,env=private,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,
                         input=data)
        rc=p.returncode if 0<=p.returncode<=255 else 255
        need(rc==expected,"Stage refused")
        return p.stdout
    for step in STEPS:
        start=time.monotonic()
        before=shutil.disk_usage(tmp).free
        state="failed"
        rc=255
        counts={}
        cases=[]
        try:
            if step in ("plan","refusal"):
                amount=budget if step=="plan" else logs["plan"]["modeledBytes"]-1
                counts=decode(call(py+["qualification/ci/record.py","plan",*args,"--budget-bytes",str(amount)],
                                   0 if step=="plan" else 3))
                need(counts["requested"]==2 and counts["exitCode"]==rc,"Admission")
                if step=="plan":need(counts["modeledBytes"]<=budget,"Space")
                else:need(counts["modeledBytes"]==amount+1,"Boundary")
            else:
                need(before>=logs["plan"]["modeledBytes"],"Reserve")
                if step=="contracts":
                    data=call(py+["qualification/ci/check.py"])
                    value=decode(data.splitlines()[-1])
                    need(value["productCasesExecuted"]==0 and value["passed"]>0,"Contracts")
                elif step=="checkout":
                    files=restore.patterns(restore.selection((1,2)))
                    need(all(re.fullmatch(r"/[a-zA-Z0-9._/-]+",n) and ".." not in n for n in files),"Patterns")
                    call(["git","sparse-checkout","set","--no-cone","--stdin"],
                         data=("/qualification/\n"+"\n".join(files)+"\n").encode())
                elif step=="restore":
                    r=decode(call(py+["qualification/ci/restore.py","stage","--root",str(repo),
                                      "--out",str(assets),"--profile","smoke","--shard","1/2"]))
                    need(r["exitCode"]==0 and r["files"]==logs["plan"]["candidatePaths"],"Restore")
                elif step=="dependencies":
                    call(["npm","ci","--prefix",str(engine),"--ignore-scripts","--no-audit","--no-fund"])
                elif step=="chromium":
                    call(["node",str(engine/"node_modules/playwright/cli.js"),"install","chromium"])
                else:
                    action="check" if step in ("partial","check") else "run"
                    expected=3 if step in ("first","partial") else 0
                    options=["--max-jobs","1"] if step=="first" else []
                    data=call(py+["qualification/ci/record.py",action,*args,"--out",str(work),
                               "--budget-bytes",str(budget),*options],expected)
                    counts=decode(data)
                    pending=int(expected==3)
                    need(counts["exitCode"]==rc and counts["pending"]==pending and counts["requested"]==2 and
                         counts["attempts"]==counts["settled"]==2-pending and counts["incompletePasses"]==0,"Continuity")
                    if step=="partial":need(counts==logs["first"],"Partial")
                    if step in ("check","closed"):need(counts==logs["continue"],"Repetition")
                    parts=sorted((work/"passes").iterdir())
                    need(len(parts)==2-pending and all(p.is_dir() and not p.is_symlink() for p in parts),"Passes")
                    receipt=parts[-1]/"return.json.gz"
                    safe_file(receipt,16*1024**2)
                    doc=packet.read(receipt)
                    packet.verify(doc)
                    cases=compact(doc["stages"]["fragment"])
            logs[step]=counts
            state="pending" if step in ("first","partial") else "refused" if step=="refusal" else "ok"
        finally:
            append(folder,dict(step=step,state=state,code=rc,freeBefore=before,freeAfter=shutil.disk_usage(tmp).free,
                               ms=round(1000*(time.monotonic()-start)),counts=counts,cases=cases))
        print("Verified",step,flush=True)


def runner_identity(env,system,machine):
    pairs={("ubuntu-24.04","X64","x86_64"):"linux-x64",
           ("ubuntu-24.04-arm","ARM64","aarch64"):"linux-arm64"}
    architecture=pairs.get((env["RUNNER_LABEL"],env["RUNNER_ARCH"],machine))
    order=env["ORDER"]
    need(env["GITHUB_REPOSITORY"]=="Kinkazma/sherloq-web" and env["GITHUB_REF"]=="refs/heads/main" and
         env["GITHUB_EVENT_NAME"]=="workflow_dispatch" and env["TARGET"]=="chromium" and
         env["SHARD"]=="1/2" and system==env["RUNNER_OS"]=="Linux" and
         env["RUNNER_ENVIRONMENT"]=="github-hosted" and architecture is not None and
         (order=="smoke-pair-1-of-2" or (order=="smoke-1-of-2" and architecture=="linux-x64")),
         "Unsupported order")
    rev=env["GITHUB_SHA"]
    run=env["GITHUB_RUN_ID"]
    attempt=env["GITHUB_RUN_ATTEMPT"]
    need(re.fullmatch("[0-9a-f]{40}",rev) and all(re.fullmatch("[1-9][0-9]{0,20}",v) for v in (run,attempt)),"Identity")
    return rev,run,attempt,architecture,sha([rev,run,attempt,order,architecture])[:32]


def main(action):
    rev,run,attempt,architecture,station=runner_identity(os.environ,platform.system(),platform.machine())
    tmp=Path(os.environ["RUNNER_TEMP"]).resolve(strict=True)
    folder=tmp/"projection"
    if action=="collect":
        collect(tmp,folder,station)
    else:
        need(action=="export","Unknown action")
        build=restore.selection((1,2)).build
        need(all(re.fullmatch(HEX,build[name]) for name in ("sha256","dependency")),"Build")
        project(folder,tmp/"approved",dict(revision=rev,run=run,attempt=attempt,station=station,
               target="chromium",profile="smoke",shard="1/2",architecture=architecture,
               catalogue=build["sha256"],manifest=build["dependency"]))


if __name__=="__main__":
    try:
        main(sys.argv[1])
    except Exception:
        print("Qualification step refused or incomplete. No raw diagnostics exported.",file=sys.stderr)
        sys.exit(1)
