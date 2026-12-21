"""Run a bounded loopback rehearsal, or verify its receipts without a browser."""
from __future__ import annotations

import argparse
from pathlib import Path
import sys
from bench import read_profile
from lab.codec import encode, load, need, save, sha, json_equal
from . import execute, prepare, HERE
from .verify import audit

CONTROLS={
    "pause":"none","before":"before-commit","after":"after-commit","missing":"after-commit",
    "retry":"lost-reply","silence":"silent","end-transit":"end-before-commit","end-return":"end-after-commit",
}
LIVE={
    "chromium":("portable-color","chromium"),"firefox":("portable-color","firefox"),
    "webkit":("portable-color","webkit"),"gray":("portable","webkit"),
    "gpu-default":("gpu-check","chromium"),"gpu-enabled":("gpu-enabled","chromium"),
    "workspace":(str(HERE/"deck.json"),"chromium"),"gesture":("interaction","chromium"),
    "batch":("batch","chromium"),"archives":("archive","chromium"),
    "photos":("photos-numeric","chromium"),
}
STAGES=(*CONTROLS,*LIVE)


def scenario(stage):
    if stage in LIVE:
        name,target=LIVE[stage]
        spec=read_profile(name)
        if stage=="archives":
            spec["select"]["sizes"]=[1]
        if stage=="gesture":
            spec["select"]["configurations"]=["inspection.magnifier"]
        return prepare(spec,target,photos=stage=="photos"),"none"
    drill=CONTROLS[stage]
    spec=read_profile("portable-color")
    spec["name"]="page-"+stage
    cases=["file.digest-default-1mp"]
    if not stage.startswith("end-"):
        cases.append("file.hex-default-1mp")
    spec["select"]={"cases":cases}
    if stage=="after":
        spec["modes"]=["cpu","auto"]
    if stage=="silence":
        spec["limits"]["contactSeconds"]=6
    return prepare(spec,"chromium",drill),drill


def check_control(stage,review,doc):
    rows=doc["records"]
    first=rows[0]
    history=first["attempts"]
    initial=history[0]
    code=review["exitCode"]
    incident=(doc["sessions"][0]["sample"]["pageChannel"].get("incident") or {})
    if stage!="pause":
        need(incident.get("attempt")==initial["attempt"] and review["observed"]==CONTROLS[stage],
             "The first attempt was not disrupted")
    if stage.startswith("end-"):
        need(len(rows)==1 and len(history)==1 and code==1 and review["reason"]=="shutdown-failed"
             and review["unconfirmedEnd"] and review["confirmedEnds"]==0 and review["checkpoints"]==1
             and doc["infrastructure"][-1]["detail"]=="unconfirmed-page-link",
             "Last case accepted despite a lost final return")
        return
    need(len(rows)==2 and len(rows[1]["attempts"])==1 and rows[1]["result"]["status"]=="PASSED"
         and review["pending"]==0 and review["sessions"]==review["closed"],"Incomplete second control")
    need(review["confirmedEnds"]==(1 if stage=="missing" else 2) and
         review["checkpoints"]==(4 if stage=="after" else 2),"Unexpected delivery count")
    if stage in ("pause","retry"):
        need(code==0 and len(history)==1 and first["result"]["status"]=="PASSED","Repeated a finished case")
        if stage=="retry":
            need(review["sessions"]==1 and review["retransmissions"]>=1,"Missing HTTP retry")
        else:
            need(review["sessions"]==2,"Pause did not release its browser")
        return
    need(len(history)==2 and initial["error"]["code"]==("no-contact" if stage=="silence" else "page-closed"),
         "Unexpected incident history")
    if stage=="missing":
        need(code==2 and first["result"]["status"]=="INCONCLUSIVE" and
             first["result"]["error"]["code"]=="missing-final-ack","Last mode treated as a final result")
        return
    need(code==0 and first["result"]["status"]=="PASSED_WITH_RECOVERY","Recovery not demonstrated")
    if stage=="after":
        result=first["result"]
        observation=result["observation"]
        need(observation.get("restoredModes")==["cpu"] and observation.get("differentialGap") and
             result["axes"]["differential"]=="INCONCLUSIVE" and
             set(initial["receipts"])=={"cpu"} and set(history[1]["receipts"])=={"auto"} and
             initial["receipts"]["cpu"]["output"]==sha(observation["results"][0]),"Lost or repeated CPU receipt")
    else:
        need(not initial.get("receipts") and set(history[1]["receipts"])=={"cpu"},"Premature receipt")


def review(root,stage,plan,drill):
    checked=audit(root,drill,plan.fingerprint)
    doc=load(root/"diagnostic.json")
    if stage in CONTROLS:
        check_control(stage,checked,doc)
        if stage=="pause":
            first=load(root/"pause-witness.json")
            prefix=(root/"events.jsonl").read_bytes()[:first["length"]]
            from hashlib import sha256
            need(first["plan"]==plan.fingerprint and first["prefix"]==sha256(prefix).hexdigest() and
                 first["record"]==sha(doc["records"][0]) and first["length"]>0,
                 "Paused work was rewritten")
    else:
        need(checked["exitCode"] in (0,2) and not checked["pending"] and checked["confirmedEnds"]==len(plan.jobs)
             and checked["closed"]==checked["sessions"] and not doc["infrastructure"],
             "Incomplete page rehearsal: "+stage)
        if stage=="workspace":
            need(checked["sessions"]==1 and len(plan.jobs)==17,"The workspace page did not stay alive")
    return checked


def run(root,stage,read_only=False):
    plan,drill=scenario(stage)
    work=root/stage
    if not read_only:
        need(not work.exists(),"Use a fresh destination or verify an existing run")
        if stage=="pause":
            from hashlib import sha256
            code,doc=execute(plan,work,max_jobs=1,max_seconds=300)
            need(code==3 and doc["summary"]["pending"]==1 and audit(work)["exitCode"]==3,"Missing pause")
            prefix=(work/"events.jsonl").read_bytes()
            save(work/"pause-witness.json",dict(plan=plan.fingerprint,length=len(prefix),
                 prefix=sha256(prefix).hexdigest(),record=sha(doc["records"][0])))
        execute(plan,work,drill=drill,max_seconds=3600 if stage in ("workspace","archives") else 1200)
    checked=review(work,stage,plan,drill)
    path=work/"review.json"
    if read_only:
        need(json_equal(checked,load(path)),"Changed page review")
    else:
        save(path,checked)
    return checked


def main():
    cli=argparse.ArgumentParser(description=__doc__,allow_abbrev=False)
    mode=cli.add_mutually_exclusive_group(required=True)
    mode.add_argument("--out",type=Path)
    mode.add_argument("--verify",type=Path)
    cli.add_argument("--stages",nargs="+",choices=STAGES,default=STAGES)
    args=cli.parse_args()
    root=args.out or args.verify
    need(len(set(args.stages))==len(args.stages),"Repeated stage")
    live_failures=False
    for stage in args.stages:
        check=run(root,stage,bool(args.verify))
        live_failures |= stage in LIVE and bool(check["exitCode"])
        print(encode(dict(stage=stage,findings=check["byStatus"],transportVerified=True,
              sourceExit=check["exitCode"],review=check["sha256"])).decode(),flush=True)
    return 2 if live_failures else 0


if __name__=="__main__":
    try:
        sys.exit(main())
    except (ValueError,TypeError,KeyError,OSError) as exc:
        print(str(exc) if isinstance(exc,ValueError) else type(exc).__name__,file=sys.stderr)
        sys.exit(1)
