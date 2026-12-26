"""Prepare the same field programme or complementary draws on distinct local runners.

This only writes data files. An independent invocation on each station runs one
bound order. All plans are rebuilt locally. An order cannot supply a command,
working directory, executable, asset path, URL, environment or external suite.
"""
from __future__ import annotations

import argparse
from collections import Counter
from pathlib import Path
import re
import subprocess
import sys
from uuid import uuid4

from bench import positive
from lab.codec import HEX,ROOT,Invalid,encode,fields,load,names,need,sha
from . import __main__ as collect
from . import binding,fleet,packet,selection
from .bounds import bytes_limit,mib_floor,mib_limit


GRID="sherloq.recording-matrix/1"
ORDER="sherloq.matrix-order/1"
REPORT="sherloq.matrix-plans/1"
# Public control inputs only. Private pairs use their own explicit pipe.
SCIENCE=("science-generators","science-database","science-median",
         "science-comprint","science-noiseprint","science-localization",
         "science-mpdn","science-mpdn-translation","science-dinolizer","route-clones")
FIXED=("page-gestures","observer-trufor-pair","observer-presentation","observer-zones","observer-batch-export",
       "observer-parcours","observer-parcours-zones","route-pixels",*SCIENCE,*("observer-"+k for k in collect.UI_EXTRAS))
SUITES=("page-sample","page-full","field-sample","field-full","page-exports","observer-download","observer-menu",
        "observer-parameters","observer-controls","observer-fields","page-rotation",*FIXED)
TARGETS=("chromium","firefox","webkit","chrome")


def options(settings):
    """A closed vocabulary converted into arguments without shell interpretation."""
    fields(settings,("suite","station","target","edition","gpuLaunch","seed","cycle","slot","stride","sampling",
                      "dense","exports","exportTools","uiCount","uiExtras","menuCount","menuTools","menuWindow","parameterCount","fieldIds","followResult","windows","timezone","notBefore","until","wave"))
    name=settings["suite"]
    need(name in SUITES and settings["target"] in TARGETS and fleet.OPAQUE.fullmatch(settings["station"]),
         "Unknown programme, target or station")
    path=ROOT/"suites"/(name+".json")
    need(path.resolve()==path and path.is_file(),"Expected a packaged local suite")
    need(fleet.OPAQUE.fullmatch(settings["wave"]),"Invalid order wave")
    opts=[str(path),"--wave="+settings["wave"]]
    if name in FIXED:
        need(type(settings.get("stride")) is int and settings["stride"]==1 and
             type(settings.get("slot")) is int and settings["slot"]==0 and
             not set(settings).intersection({"seed","cycle","sampling"}),"Use same for a fixed programme")
    for key in ("seed","cycle","slot","stride"):
        if key in settings and name not in FIXED:
            need(type(settings[key]) is int and 0<=settings[key]<2**32,"Expected an unsigned draw number")
            opts.append("--"+key+"="+str(settings[key]))
    if "exportTools" in settings:
        need(type(settings["exportTools"]) is int and 1<=settings["exportTools"]<=5,"Choose 1 to 5 archive members")
        opts.append("--export-tools="+str(settings["exportTools"]))
    if "uiCount" in settings:
        need(type(settings["uiCount"]) is int and settings["uiCount"]>=1,"Expected a positive UI sample size")
        opts.append("--ui-count="+str(settings["uiCount"]))
    if "uiExtras" in settings:
        need(name in ("field-sample","field-full"),"Use a field suite to add panels")
        opts.extend("--ui-extra="+k for k in names(settings["uiExtras"],"optional panel",collect.UI_EXTRAS))
    if "menuCount" in settings:
        need(type(settings["menuCount"]) is int and settings["menuCount"]>=1,"Expected a positive menu sample size")
        opts.append("--menu-count="+str(settings["menuCount"]))
    if "menuTools" in settings:
        need(name in ("observer-menu","field-sample","field-full") and "menuCount" not in settings and
             settings.get("stride")==1 and settings.get("slot")==0,"Use same and a list of panels or a count")
        # The plan checks these IDs again against the actual edition and excludes
        # non-computational targets when followResult is enabled.
        tools=names(settings["menuTools"],"menu tool")
        opts.extend("--menu-tool="+t for t in tools)
    if "fieldIds" in settings:
        need(name=="observer-fields" and "parameterCount" not in settings,"Select field names or a field count")
        opts.extend("--field="+k for k in names(settings["fieldIds"],"field"))
    if "parameterCount" in settings:
        n=settings["parameterCount"]
        need(name in ("observer-parameters","observer-controls","observer-fields") and type(n) is int and n>0,"Invalid number of parameter gestures")
        opts.append("--parameter-count="+str(n))
    if "menuWindow" in settings:
        n=settings["menuWindow"]
        need(name=="observer-menu" and type(n) is int and 2<=n<=6 and settings["target"]=="chromium"
             and not settings.get("followResult") and settings.get("gpuLaunch","default")=="default",
             "Share Chromium only during standalone menu navigation")
        opts.append("--menu-window="+str(n))
    if "followResult" in settings:
        need(type(settings["followResult"]) is bool,"Expected a boolean panel option")
        if settings["followResult"]:
            opts.append("--follow-result")
    for key,allowed in (("gpuLaunch",("default","enabled")),("sampling",("sample","full")),
                        ("exports",("none","isolated","grouped","both","full")),
                        ("dense",("representative","separate"))):
        need(key not in settings or settings[key] in allowed,"Unknown selection rule")
    need(settings.get("gpuLaunch")!="enabled" or settings["target"]=="chromium","Launch option needs Chromium")
    windows=settings.get("windows",[])
    need(isinstance(windows,list) and len(windows)<=64 and all(
             isinstance(w,str) and re.fullmatch(r"[0-9]{2}:[0-9]{2}-[0-9]{2}:[0-9]{2}",w) for w in windows),
         "Use an array of daily HH:MM-HH:MM intervals")
    opts.extend("--window="+w for w in windows)
    for k,arg in (("target","target"),("station","station"),("gpuLaunch","gpu-launch"),("sampling","sampling"),
                  ("dense","dense"),("exports","exports"),("timezone","timezone"),("notBefore","not-before"),("until","until")):
        if k in settings:
            v=settings[k]
            need(isinstance(v,str) and 0<len(v)<=120 and v.isascii() and v.isprintable(),"Bad option value")
            opts.append("--"+arg+"="+v)
    return opts


def prepare(grid):
    with binding.scope(grid):
        return _prepare(grid)


def _prepare(grid):
    fields(grid,("schema","suite","draw","sampling","seed","cycle","dense","exports","exportTools","uiCount","uiExtras","menuCount","menuTools","parameterCount","fieldIds","followResult","stations","wave","edition"))
    grid=dict(grid)
    grid.setdefault("wave",uuid4().hex)
    members=grid["stations"]
    need(grid["schema"]==GRID and grid["draw"] in ("same","rotate") and
         isinstance(members,list) and 1<=len(members)<=256,"Invalid station list or draw mode")
    common={k:grid[k] for k in ("suite","sampling","seed","cycle","dense","exports","exportTools","uiCount","uiExtras","menuCount","menuTools","parameterCount","fieldIds","followResult","wave","edition") if k in grid}
    need(grid["suite"] not in FIXED or grid["draw"]=="same","Use same for a fixed programme")
    need("fieldIds" not in grid or grid["draw"]=="same","Use same for explicit fields")
    need("menuTools" not in grid or grid["draw"]=="same","Use same for explicit panels")
    stride=len(members) if grid["draw"]=="rotate" else 1
    wave_index=grid.get("cycle",0)
    need(type(wave_index) is int and 0<=wave_index<2**32,"Expected an unsigned cycle")
    index={}
    expected=[]
    counts=Counter()
    eligible=Counter()
    orders={}
    for i,member in enumerate(members):
        fields(member,("id","name","target","gpuLaunch","menuWindow","windows","timezone","notBefore","until"))
        name=member["name"]
        need(isinstance(name,str) and re.fullmatch("[a-z][a-z0-9-]{0,40}",name) and name not in orders,
             "Choose a unique short lowercase order name")
        # If exactly one complete deck fits a wave, fixed positions would give
        # each device the same tests forever, even though the fleet rotates.
        slot=(i+wave_index)%stride
        params=dict(common,station=member["id"],slot=slot,stride=stride,
                    **{k:v for k,v in member.items() if k not in ("name","id")})
        obj=collect.program(collect.arguments(["plan",*options(params)]))
        plan=obj.header["id"]
        req=set()
        inputs=set()
        for stage,part in obj.plans.items():
            for job in part.jobs:
                signature=(stage,selection.key(job.request(),True))
                need(signature not in req,"Ambiguous request within a stage")
                req.add(signature)
                if job.blocked() is None:
                    inputs.add(signature)
        if grid["draw"]=="same" and i:
            need(req==set(counts),"The chosen browsers would not receive identical requests")
        counts.update(req)
        eligible.update(inputs)
        order=packet.seal(dict(schema=ORDER,name=name,grid=sha(grid),settings=params,plan=plan,total=len(req)))
        orders[name]=order
        index[name]=dict(order=order["sha256"],station=member["id"],target=member["target"],plan=plan,
                         slot=slot,requested=len(req),admissibleInputs=len(inputs))
        expected.append(dict(station=member["id"],plan=plan))
    manifest=dict(schema=fleet.EXPECTED,expected=expected)
    fleet._assignments(manifest)
    def scope(histogram):
        return dict(total=sum(histogram.values()),distinct=len(histogram),
                    common=sum(v==len(members) for v in histogram.values()),
                    multiplicity={str(k):v for k,v in sorted(Counter(histogram.values()).items())})
    report=packet.seal(dict(schema=REPORT,grid=grid,orders=index,expected=manifest,productCalls=0,
                            requests=scope(counts),admissibleInputs=scope(eligible)))
    return report,orders


def validate(order,station,expected=None):
    fields(order,("schema","name","grid","settings","plan","total","sha256"))
    need(order["schema"]==ORDER and order["sha256"]==selection.digest(order)
         and (expected is None or expected==order["sha256"]) and HEX.fullmatch(order["grid"])
         and HEX.fullmatch(order["plan"]) and station==order["settings"]["station"],"Wrong order or station")
    args=options(order["settings"])+["--expect-plan="+order["plan"]]
    with binding.scope(order["settings"]):
        result=collect.program(collect.arguments(["plan",*args]))
    need(type(order["total"]) is int and result.header["total"]==order["total"],"Changed job count")
    return args


def publish(directory,report,orders):
    directory=Path(directory)
    need(not directory.exists() and not directory.is_symlink(),"Choose a new order directory")
    directory.mkdir(parents=True,mode=0o700)
    for name,order in orders.items():
        packet.publish_new(directory/("order-"+name+".json"),encode(order)+b"\n")
    packet.publish_new(directory/"expected.json",encode(report["expected"])+b"\n")
    packet.publish_new(directory/"matrix.json",encode(report)+b"\n")


def main(argv=None):
    cli=argparse.ArgumentParser(description=__doc__,allow_abbrev=False)
    sub=cli.add_subparsers(dest="action",required=True)
    prep=sub.add_parser("prepare",allow_abbrev=False)
    prep.add_argument("grid",type=Path)
    prep.add_argument("--out",type=Path,required=True)
    prep.add_argument("--current",action="store_true",help="Pin the selected Web edition in each order")
    for name in ("plan","run"):
        cmd=sub.add_parser(name,allow_abbrev=False)
        cmd.add_argument("order",type=Path)
        cmd.add_argument("--station",required=True)
        cmd.add_argument("--expect-order")
        if name=="plan":
            cmd.add_argument("--at")
            cmd.add_argument("--list",action="store_true")
        else:
            cmd.add_argument("--installed",action="store_true",help="Use the local development mount")
            cmd.add_argument("--out",type=Path,required=True)
            cmd.add_argument("--return-file",type=Path)
            for k in ("max-jobs","max-seconds"):
                cmd.add_argument("--"+k,type=positive)
            limits=cmd.add_mutually_exclusive_group()
            limits.add_argument("--max-space-mib",type=mib_limit)
            limits.add_argument("--max-bytes",type=bytes_limit)
            cmd.add_argument("--min-free-mib",type=mib_floor)
            for k in ("wait","resume"):
                cmd.add_argument("--"+k,action="store_true")
    args=cli.parse_args(argv)
    try:
        path=args.grid if args.action=="prepare" else args.order
        need(path.stat().st_size<=1024**2,"Oversized matrix or order")
        if args.action=="prepare":
            grid=load(path)
            doc,orders=prepare(binding.current(grid) if args.current else grid)
            publish(args.out,doc,orders)
            collect.emit(doc)
            return 0
        order=load(path)
        opts=validate(order,args.station,args.expect_order)
        for k in ("at","out","return_file","max_jobs","max_seconds","max_bytes","max_space_mib","min_free_mib"):
            val=getattr(args,k,None)
            if val is not None:
                opts.append("--"+k.replace("_","-")+"="+str(val))
        for k in ("wait","resume","list"):
            if getattr(args,k,False):
                opts.append("--"+k)
        with binding.scope(order["settings"],execute=args.action=="run",installed=getattr(args,"installed",False)):
            return collect.main([args.action,*opts])
    except fleet.ERRORS+(RuntimeError,subprocess.SubprocessError) as exc:
        print(str(exc) if isinstance(exc,Invalid) else type(exc).__name__,file=sys.stderr)
        return 1


if __name__=="__main__":
    sys.exit(main())
