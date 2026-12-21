"""Run or replay the large neutral-transform transport drills. Summary only, no exported rasters."""
from __future__ import annotations

import argparse
from pathlib import Path
import sys

from lab.codec import Invalid, encode, json_equal, load, need, save, sha
from lab.report import snapshot, verify
from . import calibration


TRIALS=((1,"after-commit"),(10,"after-commit"),(30,"after-commit"),
        (30,"lost-reply"),(10,"before-commit"),(30,"none"))


def evidence(mode,size):
    need(mode["functional"]=="passed" and len(mode["outputs"])==1,"Missing full-frame transform")
    image=mode["outputs"][0]
    oracle=image["science"]
    need(oracle["status"]=="PASSED" and oracle["scope"]=="inspection.adjust/rgb8-export-exact",
         "Missing mathematical identity")
    stats,=[x["stats"] for x in oracle["checks"] if x["id"]=="rgb8-and-alpha" and x["ok"] is True]
    width,height={1:(1000,1000),10:(4000,2500),30:(6000,5000)}[size]
    need(stats["status"]=="exact-pixels" and stats["width"]==image["width"]==width
         and stats["height"]==image["height"]==height and stats["count"]==3*width*height
         and stats["alphaChanged"]==stats["changedPixels"]==stats["maxAbs"]==0 and stats["bounds"] is None,
         "Output does not reproduce the original")
    exported,=[f for f in image["files"] if f["ext"]=="png"]
    return dict(requested=mode["requested"],observed=mode["actual"],input=image["inputSha256"],
                output=sha(mode),png=exported["hash"],bytes=exported["bytes"],pixels=width*height,
                changedPixels=stats["changedPixels"],changedAlpha=stats["alphaChanged"])


def inspect(root,size,cut):
    plan=calibration.scenario(size,cut)
    state=calibration.journal(root,plan,cut)
    need(json_equal(load(root/"plan.json"),state.manifest),"Unexpected pressure plan")
    state.replay()
    doc=load(root/"diagnostic.json")
    summary=verify(doc)
    need(json_equal(doc,snapshot(state)) and json_equal(summary,load(root/"summary.json")) and
         not state.active and not state.outstanding and all("closed" in s for s in doc["sessions"]),
         "Unconfirmed or unpublished pressure test")
    need(summary["exitCode"]==0 and summary["accepted"]==summary["selected"]==1,
         "Campaign did not finish as expected")
    record,=doc["records"]
    result=record["result"]
    history=record["attempts"]
    observed=result["observation"]
    modes=observed["results"]
    channels=[s["sample"]["pageChannel"] for s in doc["sessions"]]
    need([v["requested"] for v in modes]==["cpu","auto"] and
         sum(t["confirmed"] for t in channels)==1 and sum(t["checkpoints"] for t in channels)==2,
         "Lost mode or duplicate confirmation")
    values=[evidence(v,size) for v in modes]
    need(len({v["input"] for v in values})==1 and result["axes"]["reference"]=="INCONCLUSIVE",
         "Different source or spurious external reference")
    receipts=[(mode,v["output"]) for a in history for mode,v in a.get("receipts",{}).items()]
    need(sorted(receipts)==sorted((v["requested"],v["output"]) for v in values),
         "Duplicated or changed durable mode")
    lost=cut in ("before-commit","after-commit")
    restored=cut=="after-commit"
    need(len(channels)==len(history)==(2 if lost else 1) and
         result["status"]==("PASSED_WITH_RECOVERY" if lost else "PASSED"),
         "Unexpected dispatch or status")
    if lost:
        need(history[0]["error"]["code"]=="page-closed" and
             set(history[0].get("receipts",{}))==({"cpu"} if restored else set()),"Unexpected first attempt")
    if restored:
        need(observed.get("restoredModes")==["cpu"] and
             observed.get("differentialGap")=="references-released-on-restart"
             and result["axes"]["differential"]=="INCONCLUSIVE" and set(history[1]["receipts"])=={"auto"},
             "A restored CPU receipt must not invent a comparison")
    else:
        need(not observed.get("restoredModes"),"Spurious recovery")
    if cut!="none":
        need(state.drilled and state.drilled["drill"]==cut and state.drilled["attempt"]==history[0]["attempt"],
             "Missing bound interruption")
    retries=sum(t["retransmissions"] for t in channels)
    need(cut!="lost-reply" or retries>=1,"Missing HTTP retransmission")
    return dict(sizeMP=size,disruption=cut,plan=plan.fingerprint,journal=state.link,diagnostic=doc["sha256"],
                attempts=len(history),elapsedAttemptSeconds=record["spentSeconds"],sessions=len(channels),
                receiptsPerAttempt=[sorted(a.get("receipts",{})) for a in history],restored=observed.get("restoredModes",[]),
                status=result["status"],differential=result["axes"]["differential"],httpRetries=retries,
                reference=result["axes"]["reference"],modes=values,
                samePng=values[0]["png"]==values[1]["png"])


def report(root,check):
    cases=[]
    for size,cut in TRIALS:
        item=root/f"{cut}-{size}"
        if not check and not item.exists():
            need(calibration.run(item,size,cut)==0,"Pressure trial rejected")
        cases.append(inspect(item,size,cut))
    by_size={str(i):len({mode["png"] for c in cases if c["sizeMP"]==i for mode in c["modes"]})
             for i in calibration.SIZES}
    header=dict(schema="sherloq.page-neutral-review/1",scope="local-analytical-identity",
                summary=dict(trials=len(cases),attempts=sum(c["attempts"] for c in cases),
                verifiedModes=sum(len(c["modes"]) for c in cases),uniquePngPerSize=by_size,
                restoredCPU=sum(c["restored"]==["cpu"] for c in cases),externalReferences=0,
                productCallsDuringReview=0),trials=cases)
    doc=dict(header,sha256=sha(header))
    path=root/"bilan.json"
    if check or path.exists():
        need(json_equal(doc,load(path)),"Pressure summary changed")
    else:
        need(not path.is_symlink(),"Indirect output refused")
        save(path,doc)
    return doc


if __name__=="__main__":
    cli=argparse.ArgumentParser(description=__doc__,allow_abbrev=False)
    cli.add_argument("root",type=Path)
    cli.add_argument("--check",action="store_true")
    args=cli.parse_args()
    try:
        if not args.check:
            args.root.mkdir(parents=True,exist_ok=True)
        print(encode(report(args.root,args.check)["summary"]).decode())
    except (OSError,ValueError,TypeError,KeyError,AttributeError,IndexError,RuntimeError) as err:
        print(str(err) if isinstance(err,Invalid) else type(err).__name__,file=sys.stderr)
        raise SystemExit(1)
