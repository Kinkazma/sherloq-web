"""Record, seal and receive a local text-only field return. No remote services."""
import argparse
from pathlib import Path
import re
import sys
import zlib

from bench import positive
from lab import suite
from lab.calendar import instant
from lab.codec import Invalid, encode, load, need, names
from port import design
from . import packet,selection
from .bounds import bytes_limit,mib_floor,mib_limit
from .station import Collection

UI_EXTRAS={
    "comparison":"comparaison","clones":"clones",
    **{key:key for key in ("pca-layout","ela-radicalisation","lesson-resume","batch-resume",
                           "regions-session","regions-handles","regions-multiple","wp-frame")},
}


def emit(value):
    print(encode(value).decode(),flush=True)


def options(cli):
    cli.add_argument("suite",help="Suite name, local JSON suite or targeted selection")
    cli.add_argument("--station",help="Opaque 32-hex identifier for this recording station")
    cli.add_argument("--wave",help="Optional opaque 32-hex identifier for a distinct issue of the programme")
    cli.add_argument("--sampling",choices=("full","sample"))
    cli.add_argument("--exports",choices=("none","isolated","grouped","both","full"),
                     help="Optional archive selection. Full retains every available archive task")
    cli.add_argument("--export-tools",type=int,choices=range(1,6),
                     help="Number of distinct recipes to draw before the export batch")
    cli.add_argument("--ui-count",type=positive,help="Draw this many isolated interface scenarios in a field suite")
    cli.add_argument("--ui-extra",action="append",choices=tuple(UI_EXTRAS),
                     help="Add an optional panel to the field draw. Repeat for more panels")
    menu=cli.add_mutually_exclusive_group()
    menu.add_argument("--menu-count",type=positive,help="Draw this many real workspace menu entries")
    menu.add_argument("--menu-tool",action="append",help="Choose a workspace tool by its exact id. Repeat to set the order")
    cli.add_argument("--menu-window",type=int,choices=range(2,7),
                     help="Optional Chromium process reuse for menu navigation only. Fresh context per command.")
    parameters=cli.add_mutually_exclusive_group()
    parameters.add_argument("--field",action="append",help="Select tool--field in observer-fields, repeat for exact order")
    parameters.add_argument("--parameter-tool",action="append",help="Select a panel with a known control change")
    parameters.add_argument("--parameter-count",type=positive,help="Draw this many single-control gestures")
    cli.add_argument("--follow-result",action="store_true",help="Follow local panels until a result, refusal or observed interruption")
    cli.add_argument("--download-kind",choices=("quick","image","report","bits","tabs"),
                     help="In observer-download only, override the one temporary browser download")
    for name in ("seed","cycle","slot","stride"):
        cli.add_argument("--"+name,type=int)
    cli.add_argument("--expect-plan")
    design.options(cli)


def filters(p):
    p.add_argument("--step",required=p.prog.endswith(" select"))
    p.add_argument("--flag",action="append")
    p.add_argument("--task",action="append")
    p.add_argument("--history",action="store_true",help="Include superseded observations in the route filter")
    for k in ("case","sample","requested","actual"):
        p.add_argument("--"+k)


def recording_limits(p):
    p.add_argument("--wait",action="store_true")
    p.add_argument("--resume",action="store_true")
    p.add_argument("--max-jobs",type=positive,default=0)
    p.add_argument("--max-seconds",type=positive,default=0,help="Close admission after this duration. Let in-flight work finish.")
    limits=p.add_mutually_exclusive_group()
    limits.add_argument("--max-bytes",type=bytes_limit,help="Limit the recording directory plus this return")
    limits.add_argument("--max-space-mib",type=mib_limit,help="Same limit in MiB")
    p.add_argument("--min-free-mib",type=mib_floor,help="Volume reserve, 0 to omit the profile's reserve")


def arguments(argv):
    cli=argparse.ArgumentParser(description=__doc__,allow_abbrev=False)
    sub=cli.add_subparsers(dest="command",required=True)
    for k in ("plan","run","pack"):
        p=sub.add_parser(k,allow_abbrev=False)
        options(p)
        if k=="plan":
            p.add_argument("--list",action="store_true")
            p.add_argument("--at",type=instant,help="Reference instant for the preview only, with UTC offset")
        else:
            p.add_argument("--out",required=True,type=Path,help="Local work directory")
            p.add_argument("--return-file",type=Path,required=k=="pack")
        if k=="run":
            recording_limits(p)
    p=sub.add_parser("status",allow_abbrev=False,help="Inspect the latest journal prefix during collection")
    p.add_argument("root",type=Path)
    p.add_argument("--expect-plan")
    p.add_argument("--since",type=Path,help="Compare with a saved status or earlier return of this campaign")
    for k in ("legacy","recover"):
        p=sub.add_parser(k,allow_abbrev=False)
        p.add_argument("root",type=Path)
        p.add_argument("--return-file",type=Path,required=True)
        if k=="recover":
            p.add_argument("--expect-plan")
    p=sub.add_parser("pair",allow_abbrev=False,help="Read received measurements side by side")
    p.add_argument("left",type=Path)
    p.add_argument("right",type=Path)
    p.add_argument("--steps",nargs=2,metavar=("LEFT","RIGHT"),
                   help="Choose two independent steps instead of requiring a direct parent")
    for k in ("check","read","select"):
        p=sub.add_parser(k,allow_abbrev=False)
        p.add_argument("file",type=Path)
        if k=="check":
            p.add_argument("--expect-sha256")
            p.add_argument("--source",type=Path,help="Verify against the original return used to select these tasks")
            continue
        filters(p)
        if k=="select":
            p.add_argument("--out",type=Path,required=True)
            p.add_argument("--candidate",action="store_true")
        else:
            g=p.add_mutually_exclusive_group()
            g.add_argument("--full",action="store_true")
            g.add_argument("--list",action="store_true")
            g.add_argument("--measures",action="store_true",help="Include timing scopes, memory counters and session ranks")
    return cli.parse_args(argv)


def choose_exports(raw,mixed,args):
    """Choose actual computations before scheduling. No changes to targeted replays."""
    how=getattr(args,"exports",None)
    count=getattr(args,"export_tools",None)
    is_short=(raw.get("name")=="page-sample" and args.sampling!="full" or
              raw.get("name")=="page-full" and args.sampling=="sample")
    if how is None and count is None and not is_short:
        return
    need(how not in ("full","none") or count is None,"Choose a sample size or a fixed export scope")
    need(raw.get("schema")=="sherloq.suite/1","This programme has no archive stage")
    archives=[s for s in raw["steps"] if design._profile(s).get("select",{}).get("families")==["archives"]]
    need(archives,"No archive in this suite")
    if how=="full":
        return
    if how=="none":
        raw["steps"]=[s for s in raw["steps"] if s not in archives]
        need(raw["steps"],"Cannot remove the only stage")
        for item in mixed.get("sensors",[]):
            profile=item["profile"]
            if "exports-ui" in profile.get("scenarios",[]):
                profile["scenarios"]=[s for s in profile["scenarios"] if s!="exports-ui"]
                need(profile["scenarios"],"Missing remaining interface scenario")
        return
    how=how or "isolated"
    selected=[s for s in archives if design._profile(s).get("rotation",{}).get("archiveMode")!="combined"]
    need(selected,"Use a per-size archive stage for partial exports")
    raw["steps"]=[s for s in raw["steps"] if s not in archives or s in selected]
    for step in selected:
        parent=step["profile"]=design._profile(step)
        settings=parent.setdefault("rotation",{})
        settings["archiveMode"]=how
        settings["archiveTake"]=count or (1 if how=="isolated" else 2)


def choose_ui(raw,mixed,args,positions):
    """Resolve real actions once, before issuing any order or opening a page."""
    from lab.experiments import _common,draw,lane,shuffled
    from .mixed import packaged
    from plans import catalog
    facts={}
    order={k:v for k,v in positions.items() if k!="sampling"}
    if args.station and args.slot is None:
        order["station"]=args.station
    fine=raw.get("name")=="observer-fields"
    requested=getattr(args,"field",None)
    need(fine or not requested,"Use --field with observer-fields")
    controls=fine or raw.get("name") in ("observer-parameters","observer-controls")
    need(controls or not (args.parameter_count or args.parameter_tool),
         "Use parameter options only with observer-parameters, observer-fields or observer-controls")
    if controls:
        from probes.parameters import recipes,controls as special,PREFIX
        need(raw.get("schema")=="sherloq.observers/1" and len(raw["steps"])==1
             and not args.menu_count and not args.menu_tool and not args.menu_window and not args.follow_result,
             "Use a standalone parameter programme")
        if fine:
            from probes import fields as grid
            cases=grid.recipes()[0]
        else:
            cases=(special if raw["name"]=="observer-controls" else recipes)()[0]
        deck=list(cases)
        profile=raw["steps"][0]["profile"]
        need(profile["scenarios"]==[PREFIX+s for s in deck],"Parameter recipes changed")
        _common(order)
        if requested:
            method="fixed"
            chosen=names(requested,"field",deck)
        elif args.parameter_tool:
            method="fixed"
            panels=names(args.parameter_tool,"parameter tool",{s["tool"] for s in cases.values()})
            chosen=[k for panel in panels for k,c in cases.items() if c["tool"]==panel]
        else:
            default_sample=args.sampling=="sample" or (fine and args.sampling is None)
            count=args.parameter_count or (min(4,len(deck)) if default_sample else len(deck))
            need(count<=len(deck),"Not enough parameter scenarios")
            method="all" if count==len(deck) else "draw"
            chosen=(deck if method=="all" else grid.sample(cases,order,count) if fine
                    else draw(shuffled(deck,order,"panel-gestures"),count,lane(order)))
        profile["scenarios"]=[PREFIX+k for k in chosen]
        facts["parameters"]=dict(population=len(deck),taken=len(chosen),method=method)
        positions.clear()
    if args.ui_count is not None or args.ui_extra:
        _common(order)
        need(mixed,"Use --ui-count with a field suite")
        deck=[(s["id"],k) for s in mixed["sensors"] for k in s["profile"].get("scenarios",[])]
        need(len(deck)==len(set(deck)),"Repeated interface scenario")
        count=args.ui_count or len(deck)
        need(count<=len(deck),"Not enough interface scenarios")
        subset=set(draw(shuffled(deck,order,"field-interface"),count,lane(order)))
        facts["interface"]=dict(population=len(deck),taken=count)
        if args.ui_extra:
            facts["interface"].update(extras=args.ui_extra,method="all" if count==len(deck) else "draw")
        for s in mixed["sensors"]:
            profile=s["profile"]
            if "scenarios" in profile:
                profile["scenarios"]=[k for k in profile["scenarios"] if (s["id"],k) in subset]
        mixed["sensors"]=[s for s in mixed["sensors"] if s["profile"].get("scenarios")!=[]]
    menus=raw.get("name")=="observer-menu"
    need(not args.follow_result or menus or args.menu_count or args.menu_tool,
         "Select panels with observer-menu, --menu-tool or --menu-count")
    if menus or args.menu_count or args.menu_tool:
        need(menus or mixed,"Use observer-menu or a field programme for menu interactions")
        base=raw if menus else packaged("observer-menu")
        need(base["schema"]=="sherloq.observers/1" and len(base["steps"])==1,"Expected a single menu stage")
        item=base["steps"][0]
        profile=item["profile"]
        choices=profile["scenarios"]
        available=[t["id"] for t in catalog.inventory()["tools"]]
        expected=["menu-"+s for s in available]
        if choices!=expected:
            # Only the reviewed 65 → 67 transition may expand the shipped
            # enumeration. Keep historical plans and explicit orders stable.
            from probes.menus.dinolizer import TOOLS,panels
            need(available==[t["id"] for t in panels.historical()["tools"]] and
                 choices==["menu-"+s for s in available if s not in TOOLS],
                 "Menu no longer agrees with the catalogue")
            choices=expected
        kind="menu-"
        if args.follow_result:
            kind="panel-"
            available=[s for s in available if s not in ("original","file.similarity")]
            choices=[kind+s for s in available]
        _common(order)
        if args.menu_tool:
            scope="fixed"
            chosen=[kind+k for k in names(args.menu_tool,"menu tool",available)]
        else:
            take=args.menu_count or (6 if args.sampling=="sample" else len(choices))
            need(take<=len(choices),"Not enough menu entries")
            scope="all" if take==len(choices) else "draw"
            chosen=choices if scope=="all" else draw(shuffled(choices,order,"menu-tools"),take,lane(order))
        profile["scenarios"]=chosen
        facts["menu"]=dict(population=len(choices),taken=len(chosen),method=scope)
        if args.follow_result:
            facts["menu"]["followResult"]=True
        if menus:
            positions.clear()
        else:
            if args.gpu_launch:
                profile["gpuLaunch"]=args.gpu_launch
            mixed["sensors"].append(dict(id=item["id"],profile=profile,after=[]))
    if raw.get("name")!="observer-download":
        need(not args.download_kind,"Use --download-kind only with observer-download")
    else:
        need(not args.sampling and not args.exports and not mixed and len(raw["steps"])==1,"Choose one download")
        _common(order)
        step=raw["steps"][0]["profile"]
        choices=step["scenarios"]
        need(len(choices)==5 and set(choices)=={"download-"+s for s in ("quick","image","report","bits","tabs")},
             "Changed download choices")
        step["scenarios"]=(["download-"+args.download_kind] if args.download_kind else
                           draw(shuffled(choices,order,"download-files"),1,lane(order)))
        facts["download"]=dict(population=5,taken=1,method="fixed" if args.download_kind else "draw")
        positions.clear()
    if facts:
        facts.update(seed=order["seed"],cycle=order["cycle"],slot=order.get("slot"),
                     stride=order.get("stride",1),position=lane(order))
    return facts


def program(args,*,replay=None,definition=None):
    if replay is not None:
        need(args.suite=="targeted" and replay.get("schema")==selection.SCHEMA,"Expected a targeted selection")
    if definition is not None:
        # A caller may supply a fresh in-memory suite instead of a local path.
        need(args.suite=="inline" and replay is None and type(definition) is dict and
             definition.get("schema")!=selection.SCHEMA,"Expected an inline programme")
        raw=definition
    else:
        raw=suite.read_suite(args.suite) if replay is None else replay
    mixed={}
    from .mixed import Mixed,SCHEMA as MIXED,split
    window=args.menu_window
    if window is not None:
        need(raw.get("name")=="observer-menu" and raw.get("schema")=="sherloq.observers/1"
             and not args.follow_result and args.target in (None,"chromium") and args.gpu_launch in (None,"default"),
             "Use --menu-window for standalone Chromium menu navigation only")
    if args.ui_extra:
        need(raw.get("schema")==MIXED and isinstance(raw.get("observers"),list),
             "Use --ui-extra with a field suite")
        for extra in names(args.ui_extra,"optional panel",UI_EXTRAS):
            raw["observers"].append({"id":UI_EXTRAS[extra],"from":"observer-"+extra,"after":["admission"]})
    if raw.get("schema")==MIXED:
        page,sensors=split(raw,args)
        mixed=dict(name=raw["name"],sensors=sensors,target=args.target)
        raw=page
    wanted=None
    ui_draw=None
    positions={k:getattr(args,k) for k in ("cycle","slot","stride","seed","sampling") if getattr(args,k) is not None}
    if raw.get("schema")==selection.SCHEMA:
        need(not positions and not args.exports and not args.export_tools and not args.ui_count
             and not args.download_kind and not args.menu_count and not args.menu_tool and not args.follow_result
             and not args.parameter_count and not args.parameter_tool and not getattr(args,"field",None) and not window,
             "Targeted replay uses the original draw")
        wanted=raw
        raw=selection.suite(wanted)
        profile=wanted["origin"]["profile"]
        if profile.get("name")=="interface" and profile.get("schema")=="sherloq.observer/1":
            bound=profile.get("limits",{}).get("jobsPerSession",1)
            if bound!=1:
                need(type(bound) is int and 2<=bound<=6 and profile.get("scenarios")
                     and all(s.startswith("menu-") for s in profile["scenarios"]),
                     "Unexpected shared menu selection")
                window=bound
        if any((args.window,args.not_before,args.until)):
            need(wanted["candidate"],"A strict replay preserves the schedule")
            raw["steps"][0]["profile"].pop("schedule",None)
    elif raw.get("schema")!="sherloq.observers/1" and args.station and args.slot is None:
        for step in raw["steps"]:
            profile=design._profile(step)
            if "draw" in step or "rotation" in profile or "families" in profile.get("select",{}):
                positions["station"]=args.station
                break
    raw=design.configure(raw,args)
    if not wanted:
        choose_exports(raw,mixed,args)
        ui_draw=choose_ui(raw,mixed,args,positions)
    if raw.get("schema")=="sherloq.observers/1":
        from probes.observed import Observations
        method=Observations
        if raw.get("name") in ("observer-parameters","observer-controls","observer-fields") or (wanted and wanted["origin"]["stage"] in ("parameters","controls","fields")
                and any(k.startswith("parameter-") for k in wanted["origin"]["profile"].get("scenarios",[]))):
            from probes.parameters import Parameters
            need(window is None,"Parameter gestures require isolated sessions")
            method=Parameters
        if window is not None:
            from probes.menus import MenuWindows
            method=MenuWindows
            mixed=dict(window=window)
            if ui_draw:
                ui_draw["menu"]["window"]=window
    else:
        method=Mixed if mixed else Collection
    obj=method(getattr(args,"out",Path.cwd()),raw,positions=positions,station=args.station,selection=wanted,**mixed)
    if ui_draw:
        obj.header["collection"]["uiDraw"]=ui_draw
        obj.header["id"]=_id(obj.header)
    if args.wave is not None:
        need(re.fullmatch("[0-9a-f]{32}",args.wave),"Invalid order wave")
        obj.header["collection"]["wave"]=args.wave
        obj.header["id"]=_id(obj.header)
    need(not args.expect_plan or args.expect_plan==obj.header["id"],"Unexpected plan")
    return obj


def _id(header):
    from lab.codec import sha
    return sha({k:v for k,v in header.items() if k!="id"})


def _receive(args):
    from .receive import rows,compact,summary
    doc=packet.read(args.file)
    if args.command=="check":
        need(not args.expect_sha256 or doc["sha256"]==args.expect_sha256,"Unexpected return")
        receipt=packet.verify(doc)
        if args.source:
            receipt["parent"]=selection.parent(doc,packet.read(args.source))
        emit(receipt)
        return 0
    chosen=list(rows(doc,stage=args.step,flag=args.flag,task=args.task,case=args.case,
                     sample=args.sample,requested=args.requested,actual=args.actual,history=args.history))
    if args.task:
        need(len(args.task)==len(set(args.task)) and {r["request"]["id"] for r in chosen}==set(args.task),
             "Unknown, duplicated or filtered-out task")
    if args.command=="select":
        need(any((args.task,args.flag,args.case,args.sample,args.requested,args.actual)),"Supply a selection filter")
        spec=selection.prepare(doc,args.step,[r["request"]["id"] for r in chosen],candidate=args.candidate)
        need(not args.out.exists() and not args.out.is_symlink(),"Choose a new targeted selection file")
        packet.publish_new(args.out,encode(spec)+b"\n")
        emit(dict(selection=spec["sha256"],explicit=len(chosen),total=len(spec["signatures"]),
                  source=doc["sha256"],candidate=args.candidate))
    else:
        report=summary(doc,chosen)
        if args.list:
            report["tasks"]=[compact(r) for r in chosen]
        if args.measures:
            from .measures import stations,brief
            report["environment"]=stations(doc)
            report["tasks"]=[brief(r) for r in chosen]
        if args.full:
            report["tasks"]=chosen
            report["context"]={k:dict(plan=v["manifest"]["plan"],
                  events=[e for e in v["events"] if e["kind"] in ("session","startup-error","shutdown-error","closed","stop")])
                  for k,v in doc["stages"].items() if not args.step or k==args.step}
        emit(report)
    return 0


def recording(args,obj):
    """Execute or pack the supplied programme. Leave delivery of the compact receipt to the caller."""
    need(args.command in ("run","pack"),"Expected a recording command")
    result={}
    if args.return_file:
        packet.validate_destination(args.return_file,obj.root)
    if args.command=="run":
        if args.return_file:
            if args.return_file.exists():
                # A second launch of a completed run may reuse its exact return.
                # Never append work before discovering a name collision.
                prior=obj.root/"progress.json"
                need(prior.is_file() and load(prior).get("exitCode")==0 and
                     packet.collect(obj)["sha256"]==packet.read(args.return_file)["sha256"],
                     "For a new or resumed run, choose a new return destination or omit --return-file")
        result=obj.execute(wait=args.wait,resume=args.resume,max_jobs=args.max_jobs,
                           max_bytes=args.max_bytes or (args.max_space_mib and args.max_space_mib*2**20),
                           min_free_mib=args.min_free_mib,
                           max_seconds=args.max_seconds,expected=args.expect_plan)
        if result.get("reason") in ("space-limit","disk-guard") and not (obj.root/"orders.json").exists():
            return dict(result,attempts=0,requested=obj.header["total"],pending=obj.header["total"],
                      deferredReturn={"error":"no-recording-yet"})
    doc=packet.collect(obj)
    if args.command=="run" and not args.return_file and result["exitCode"]==3:
        # A local resumption already has the journal. Only copy a prefix
        # when the caller needs to ship it to another host.
        counts=packet.verify(doc)
        return dict(result,campaign=doc["campaign"],journalOnly=True,sha256=doc["sha256"],
                  **{k:counts[k] for k in ("attempts","events","requested","pending")})
    suffix=".json.gz"
    name=args.return_file or obj.root/("return-"+doc["sha256"][:20]+suffix)
    return packet.finish(doc,result,name)


def main(argv=None):
    args=arguments(argv)
    try:
        if args.command=="status":
            emit(packet.status(args.root,expected=args.expect_plan,since=args.since))
            return 0
        if args.command=="pair":
            from .pair import join
            emit(join(packet.read(args.left),packet.read(args.right),stages=args.steps))
            return 0
        if args.command in ("check","read","select"):
            return _receive(args)
        if args.command in ("legacy","recover"):
            packet.validate_destination(args.return_file,args.root)
            if args.command=="legacy":
                doc=packet.legacy(args.root)
                packet.verify(doc)
            else:
                doc=packet.recover(args.root,expected=args.expect_plan)
            emit(packet.write(args.return_file,doc))
            return 0
        obj=program(args)
        if args.command=="plan":
            preview=design.describe(suite.preview(obj.header,obj.plans,now=args.at),obj.plans)
            preview.update(plan=obj.header["id"],collection=obj.header["collection"],productCalls=0)
            if args.list:
                preview["requests"]={k:[j.request() for j in v.jobs] for k,v in obj.plans.items()}
            emit(preview)
            return 0
        result=recording(args,obj)
        emit(result)
        return result.get("exitCode",0)
    except (OSError,ValueError,TypeError,KeyError,AttributeError,IndexError,RuntimeError,EOFError,zlib.error) as exc:
        print(str(exc) if isinstance(exc,Invalid) else type(exc).__name__,file=sys.stderr)
        return 1


if __name__=="__main__":
    sys.exit(main())
