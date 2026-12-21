"""Recompile a page plan, replay both sides of the journal and compare the published result."""
from __future__ import annotations

import argparse
from pathlib import Path
import sys
from lab.codec import encode, load, need, json_equal, sha
from lab.report import snapshot, verify
from . import DRILLS, LeasedPage, prepare, signature
from .receipts import Journal


def audit(root,drill=None,expected=None,*,lease=None,station=None):
    root=Path(root)
    manifest=load(root/"plan.json")
    header=manifest["plan"]
    if drill is None:
        drill=next((k for k in DRILLS if signature(k)==header["harness"]),None)
    need(drill in DRILLS,"No matching page runner and disruption policy")
    plan=prepare(header["profile"],drill=drill,photos=bool(header["inputs"]))
    need(not expected or expected==plan.fingerprint,"Different expected campaign")
    scope=manifest["shard"]
    jobs,partition=plan.shard(scope["index"],scope["total"])
    if lease is not None:
        need(drill=="none" and station is not None,"Use a normal page with a known lease holder")
        state=LeasedPage(root,plan,lease,station=station)
    else:
        need(station is None,"Executor station without lease")
        state=Journal(root,plan,partition,jobs,drill=drill)
    need(json_equal(manifest,state.manifest),"Changed plan, lease or assignment")
    state.replay()
    doc=load(root/"diagnostic.json")
    summary=verify(doc)
    need(state.active is None and json_equal(doc,snapshot(state)) and
         json_equal(summary,load(root/"summary.json")),"Unpublished or inconsistent browser state")
    devices=doc["sessions"]
    channels=[s["sample"]["pageChannel"] for s in devices]
    active=[s for s in devices if "closed" not in s]
    if state.outstanding:
        need(summary["exitCode"]==1 and state.shutdown_failed,"Accepted an uncertain page confirmation")
    if drill!="none" and summary["exitCode"] in (0,2):
        need(state.drilled and state.drilled["drill"]==drill,"Drill not observed")
        if drill=="lost-reply":
            need(channels[0]["retransmissions"]>=1,"Missing retry after reply loss")
    if summary["exitCode"]==0:
        need(not active and not state.outstanding and state.reason=="finished","Unconfirmed page session")
    result=dict(schema="sherloq.page-review/1",diagnostic=doc["sha256"],head=state.link,
                plan=plan.fingerprint,drill=drill,observed=(state.drilled or {}).get("drill"),
                sessions=state.sessions,closed=len(devices)-len(active),unconfirmedEnd=bool(state.outstanding),
                confirmedEnds=sum(t["confirmed"] for t in channels),
                checkpoints=sum(t["checkpoints"] for t in channels),
                retransmissions=sum(t["retransmissions"] for t in channels),
                exitCode=summary["exitCode"],reason=summary["reason"],byStatus=summary["byStatus"],
                pending=summary["pending"],productOperationsExecuted=0)
    return dict(result,sha256=sha(result))


def main():
    cli=argparse.ArgumentParser(description=__doc__,allow_abbrev=False)
    cli.add_argument("root",type=Path)
    cli.add_argument("--drill",choices=DRILLS)
    cli.add_argument("--expect-plan")
    args=cli.parse_args()
    print(encode(audit(args.root,args.drill,args.expect_plan)).decode())
    return 0


if __name__=="__main__":
    try:
        sys.exit(main())
    except (ValueError,TypeError,KeyError,OSError,AttributeError,IndexError) as exc:
        print("Invalid page evidence ("+type(exc).__name__+")",file=sys.stderr)
        sys.exit(1)
