"""Run one issued mixed programme against one prepared resource directory. No source journals."""
from __future__ import annotations

import argparse
import os
from pathlib import Path
import sys

from capture import __main__ as collect, packet
from capture.fleet import ERRORS
from ci.record import _failure,restricted
from ci.restore import local_path
from lab.codec import ROOT,encode,need,sha
from . import DEFAULT_BUDGET,field,observe,provision


def options(argv):
    cli=argparse.ArgumentParser(description=__doc__,allow_abbrev=False)
    sub=cli.add_subparsers(dest="command",required=True)
    for action in ("plan","run"):
        cmd=sub.add_parser(action,allow_abbrev=False)
        cmd.add_argument("folder",type=local_path,help="Local directory with scope.json and assets.json")
        cmd.add_argument("--expect",required=True,help="Order digest received independently")
        cmd.add_argument("--station",required=True)
        cmd.add_argument("--window",action="append",metavar="HH:MM-HH:MM")
        cmd.add_argument("--timezone")
        cmd.add_argument("--not-before")
        cmd.add_argument("--until")
        if action=="run":
            cmd.add_argument("--assets",required=True,type=local_path)
            cmd.add_argument("--out",required=True,type=local_path)
            cmd.add_argument("--return-file",type=local_path)
            cmd.add_argument("--expect-plan",help="Optional digest of this station's scheduled plan")
            collect.recording_limits(cmd)
    return cli.parse_args(argv)


def tasks(obj):
    # The job ID includes the calendar, the rest of the request must stay identical.
    return sha({k:dict(profile={n:v for n,v in p.profile.items() if n!="schedule"},
                       rows=[{n:v for n,v in j.request().items() if n!="id"} for j in p.jobs])
                for k,p in obj.plans.items()})


def programme(args):
    need(not os.environ.get("SHERLOQ_INPUTS"),"Use the bundled inputs")
    spec=field.small(args.folder/"scope.json")
    record=field.small(args.folder/"assets.json")
    # Read the same order as provisioning. Its disk projection is only for installation.
    prepared=provision.prepare(spec,record,args.expect,args.station,
                               field.small(ROOT/"footprint/example.json"),DEFAULT_BUDGET)
    base=prepared.report
    selection=base["selection"]
    dest=args.out if args.command=="run" else Path.cwd()
    static=observe.setup(selection,dest,args.station)
    need(static.header["id"]==base["plan"],"Programme changed during preparation")
    signature=tasks(static)
    obj=static
    if any(v is not None for v in (args.window,args.timezone,args.not_before,args.until)):
        need(all(v!="" for v in (args.timezone,args.not_before,args.until)),"Empty calendar value")
        custom=collect.arguments(["run",*selection,"--out",str(dest),"--station",args.station])
        for key in ("window","timezone","not_before","until"):
            setattr(custom,key,getattr(args,key))
        obj=collect.program(custom)
        need(signature==tasks(obj),"Calendar changed a request")
    # Never resume a recording under a different resource order, even when both
    # observations happened to select the same tasks on the same station.
    calendar_plan=obj.header["id"]
    obj.header["collection"]["resourceOrder"]=args.expect
    obj.header["collection"]["assetSet"]=record["sha256"]
    obj.header["id"]=collect._id(obj.header)
    info=dict(order=args.expect,station=args.station,basePlan=base["plan"],calendarPlan=calendar_plan,
              plan=obj.header["id"],
              selectionSha256=signature,target=spec["target"],referenceVersion=spec["observedVersion"],
              requested=obj.header["total"],assets=record["sha256"])
    if args.command=="run":
        need(args.expect_plan is None or args.expect_plan==info["plan"],"Unexpected worker plan")
        args.expect_plan=info["plan"]
    return info,obj,record


def destinations(args):
    tree=args.assets.resolve(strict=True)
    need(not args.assets.is_symlink() and tree.is_dir() and os.pathsep not in str(tree),
         "Expected one local asset directory")
    protected=(tree,ROOT,args.folder.resolve(strict=True))
    for name in (args.out,args.return_file):
        if name is None:
            continue
        dest=name.resolve()
        need(not name.is_symlink() and not any(dest.is_relative_to(p) or p.is_relative_to(dest)
             for p in protected),"Use separate private output")
    if args.return_file:
        packet.validate_destination(args.return_file,args.out)
        need(not args.return_file.resolve().is_relative_to(args.out.resolve()),
             "Place an explicit return outside the recording directory")
    return tree


def invoke(args):
    state={"phase":"order"}
    try:
        info,obj,record=programme(args)
        state.update(info)
        if args.command=="plan":
            return dict(info,productCalls=0,exitCode=0)
        state["phase"]="paths"
        tree=destinations(args)
        names=field._paths(record)
        state["phase"]="before"
        state["before"]=field.verify_tree(tree,record,names,{})
        state["phase"]="recording"
        try:
            with restricted(tree):
                state["recording"]={k:v for k,v in collect.recording(args,obj).items() if k!="file"}
        finally:
            # Publication is attempted before any optional reread of the files.
            # A second incident must not obscure the first, nor discard the packet.
            try:
                state["after"]=field.verify_tree(tree,record,names,{})
                need(state["after"]==state["before"],"Resource set changed")
            except ERRORS+(RuntimeError,) as exc:
                state["resourceIncident"]=_failure(exc)
        if "resourceIncident" in state:
            return dict(state,phase="after",exitCode=1)
        return dict(state,phase="recorded",exitCode=state["recording"]["exitCode"])
    except ERRORS+(RuntimeError,) as exc:
        return dict(state,incident=_failure(exc),exitCode=1)


def main(argv=None):
    data=packet.seal(dict(schema="sherloq.mixed-worker/1",**invoke(options(argv))))
    print(encode(data).decode())
    return data["exitCode"]


if __name__=="__main__":
    sys.exit(main())
