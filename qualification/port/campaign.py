"""Plan, run or independently replay several local page stages with one budget."""
from __future__ import annotations

import argparse
from pathlib import Path
import sys

from bench import CampaignOutput, positive
from lab import suite
from lab.calendar import instant
from lab.codec import Invalid, encode, json_equal, load, need, sha
from lab.report import snapshot
from .program import Program, compile_program
from . import design


def review(program):
    root=program.root
    manifest=load(root/"plan.json")
    doc=load(root/"suite.json")
    summary=suite.verify_bundle(doc)
    need(json_equal(manifest,dict(plan=program.header,campaign=summary["campaign"])) and
         json_equal(program.header,doc["plan"]) and json_equal(load(root/"summary.json"),summary),
         "Campaign identity or summary changed")
    program.reports=doc["reports"]
    program.campaign=summary["campaign"]
    pages=set()
    sessions=set()
    counts={}
    for key in program.steps:
        if key not in program.reports:
            journal=root/"steps"/key/"events.jsonl"
            need(not journal.exists() or journal.stat().st_size==0,"Work missing from the campaign")
            continue
        state=program.state(key)
        state.replay()
        data=program.reports[key]
        need(not state.active and json_equal(snapshot(state),data) and
             json_equal(load(state.path/"diagnostic.json"),data) and
             json_equal(load(state.path/"summary.json"),data["summary"]),"Unpublished page events")
        need(not pages.intersection(state.pages) and not sessions.intersection(state.channels),
             "Page or page channel reused across stages")
        pages.update(state.pages)
        sessions.update(state.channels)
        info=[s["sample"]["pageChannel"] for s in data["sessions"]]
        closed=sum("closed" in s for s in data["sessions"])
        if state.outstanding:
            need(state.shutdown_failed and data["summary"]["exitCode"]==1,"Lost terminal acknowledgement")
        if data["summary"]["exitCode"]==0:
            need(closed==len(info) and state.reason=="finished","Unconfirmed page closure")
        counts[key]=dict(pages=len(info),closed=closed,acknowledgements=sum(x["confirmed"] for x in info),
                         checkpoints=sum(x["checkpoints"] for x in info),
                         retries=sum(x["retransmissions"] for x in info),journal=state.link)
    result=dict(schema="sherloq.page-program-review/1",scope="local",source=doc["sha256"],
                pages=len(pages),stages=counts,summary=summary,productCallsDuringReview=0)
    return dict(result,sha256=sha(result))


def main(argv=None):
    cli=argparse.ArgumentParser(description=__doc__,allow_abbrev=False)
    cli.add_argument("suite",help="Packaged suite or local JSON file")
    dest=cli.add_mutually_exclusive_group()
    dest.add_argument("--out",type=Path,help="Start or resume journalled work in this directory")
    dest.add_argument("--check",type=Path,help="Verify the campaign and each original journal")
    cli.add_argument("--require-pass",action="store_true")
    cli.add_argument("--max-seconds",type=positive,default=0)
    cli.add_argument("--max-jobs",type=positive,default=0)
    cli.add_argument("--wait",action="store_true")
    cli.add_argument("--resume",action="store_true")
    cli.add_argument("--quiet",action="store_true")
    cli.add_argument("--expect-plan")
    cli.add_argument("--at")
    cli.add_argument("--station")
    for choice in ("slot","stride","seed","cycle"):
        cli.add_argument("--"+choice,type=int)
    cli.add_argument("--sampling",choices=("full","sample"))
    design.options(cli)
    args=cli.parse_args(argv)
    try:
        raw=design.configure(suite.read_suite(args.suite),args)
        positions={k:getattr(args,k) for k in ("station","slot","stride","seed","cycle","sampling")
                   if getattr(args,k) is not None}
        need(args.out or not any((args.max_jobs,args.max_seconds,args.wait,args.resume)),
             "Execution limits require --out")
        need(not args.require_pass or args.check,"--require-pass applies only to review")
        if not (args.out or args.check):
            header,plans=compile_program(raw,positions)
            need(args.expect_plan is None or args.expect_plan==header["id"],"Unexpected plan")
            preview=design.describe(suite.preview(header,plans,instant(args.at) if args.at else None),plans)
            print(encode(dict(preview,transport=header["transport"],productCalls=0)).decode())
            return 0
        need(not args.at,"--at only changes previews")
        program=Program(args.out or args.check,raw,positions=positions)
        need(args.expect_plan is None or program.header["id"]==args.expect_plan,"Unexpected page campaign")
        if args.check:
            value=review(program)
            print(encode(value).decode())
            return value["summary"]["exitCode"] if args.require_pass else 0
        out=CampaignOutput()
        result=program.execute(wait=args.wait,resume=args.resume,max_jobs=args.max_jobs,
                               max_seconds=args.max_seconds,expected=args.expect_plan,
                               notify=None if args.quiet else out.notify)
        if result.get("reason")!="disk-guard":
            need(json_equal(result,review(program)["summary"]),"Campaign changed during publication")
        out.finish(result,result["exitCode"])
        return result["exitCode"]
    except (OSError,ValueError,TypeError,KeyError,AttributeError,IndexError,RuntimeError) as exc:
        print(str(exc) if isinstance(exc,Invalid) else type(exc).__name__,file=sys.stderr)
        return 1


if __name__=="__main__":
    raise SystemExit(main())
