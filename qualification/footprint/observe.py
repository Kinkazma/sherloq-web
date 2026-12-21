"""Discover a candidate resource set for one fixed mixed programme. Offline test hosts only."""
from __future__ import annotations

import argparse
from collections import Counter
from contextlib import contextmanager
import os
from pathlib import Path
import tempfile
from unittest.mock import patch

from capture import __main__ as collect, packet
from capture.bounds import bytes_limit
from capture.fleet import OPAQUE
from ci.restore import exact_name
from lab.codec import ROOT, decode, encode, file_sha, need, sha
from lab.runtime import Process
from resources.assets import Assets, roots
from .panel import _pins
from .stock import compact_index

PRELOAD=ROOT/"footprint"/"access.mjs"
WORKERS={ROOT/"port"/"worker.mjs",ROOT/"probes"/"observed"/"worker.mjs"}
TARGETS=("chromium","firefox","webkit")


def options(target,accelerated=False):
    """Same explicit draw on every station, including the two optional controls."""
    need(target in TARGETS and type(accelerated) is bool and
         (not accelerated or target=="chromium"),"Invalid browser for the resource survey")
    args=["field-sample","--target",target,"--seed","112","--slot","0","--stride","1",
          "--ui-extra","comparison","--ui-extra","clones"]
    return args+(["--gpu-launch","enabled"] if accelerated else [])


def setup(args,work,station):
    need(OPAQUE.fullmatch(station),"Expected a station token")
    return collect.program(collect.arguments(["run",*args,"--station",station,"--out",str(work)]))


def parse(files):
    """0 marks an initial request. Keep incomplete requests in the candidate union."""
    names=set()
    counts=Counter()
    problems={}
    sessions=[]
    for path in files:
        found=set()
        answered=set()
        pairs=set()
        need(path.stat().st_size<=5*1024**2,"Oversized resource log")
        with path.open("rb") as stream:
            for line in stream:
                row=decode(line)
                need(isinstance(row,list) and len(row)==2 and len(pairs)<8192,"Unusable resource log")
                code,name=row
                need(type(code) is int and (code==0 or 100<=code<=599)
                     and len(exact_name(name))<=512 and (code,name) not in pairs,
                     "Invalid resource observation")
                pairs.add((code,name))
                if code==0:
                    found.add(name)
                else:
                    counts[str(code)]+=1
                    answered.add(name)
                    if code not in (200,206,304):
                        problems.setdefault(name,set()).add(code)
        missing=found-answered
        sessions.append(dict(requested=len(found),answered=len(answered),unfinished=len(missing),
                             finishOnly=len(answered-found),paths=sha(sorted(found|answered))))
        names.update(found|answered)
    return names,dict(sessions=sessions,pathStatuses=dict(counts),
                      unexpected={k:sorted(v) for k,v in sorted(problems.items())})


@contextmanager
def observe(folder,target):
    """Instrument just this one foreground CLI process, never an installed browser or an order."""
    logs=[]
    start=Process.__init__
    def traced(instance,command,env=None,cwd=ROOT):
        need(command[0]=="node" and (ROOT/command[1]) in WORKERS and command[2]==target
             and cwd==ROOT and env is not None,"Unexpected product launcher")
        path=folder/f"worker-{len(logs)}.jsonl"
        path.touch(mode=0o600,exist_ok=False)
        logs.append(path)
        start(instance,["node","--import",PRELOAD.as_uri(),*command[1:]],
              env={**env,"SHERLOQ_ACCESS":str(path)},cwd=cwd)
    with patch.object(Process,"__init__",traced):
        yield logs


def record(program,limit=None):
    """Use exactly the neutral transport. Persist the return before examining the file union."""
    result=program.execute(expected=program.header["id"],max_bytes=limit)
    if not (program.root/"orders.json").exists():
        return dict(result,deferredReturn={"error":"no-recording-yet"})
    doc=packet.collect(program)
    return packet.finish(doc,result,program.root.parent/"return.json.gz")


def publish(path,doc):
    packet.publish_new(path,encode(doc)+b"\n")


def survey(directory,target,station,*,accelerated=False,limit=None):
    need(not os.environ.get("SHERLOQ_INPUTS"),"No personal input manifests")
    args=options(target,accelerated)
    assets=Assets(roots())
    need(not directory.is_symlink() and not directory.exists(),"Use a new private survey directory")
    directory=directory.resolve()
    need(not directory.is_relative_to(ROOT) and not any(directory.is_relative_to(p) for p in assets.paths),
         "Keep readings outside the resources")
    program=setup(args,directory/"work",station)
    directory.mkdir(parents=True,mode=0o700)
    publish(directory/"order.json",dict(options=args,station=station,plan=program.header["id"],
            preload=file_sha(PRELOAD),observer=file_sha(Path(__file__))))
    with tempfile.TemporaryDirectory(dir=directory) as tmp:
        with observe(Path(tmp),target) as logs:
            result=record(program,limit)
        publish(directory/"receipt.json",result)
        names,coverage=parse(logs)
    basis=dict(schema="sherloq.mixed-access/1",options=args,plan=program.header["id"],
               packet=result.get("packet",{}).get("sha256"),paths=sorted(names),coverage=coverage)
    publish(directory/"access.json",packet.seal(basis))
    summary=dict(exitCode=result["exitCode"],attempts=result.get("attempts",0),paths=len(names),
                 sessions=len(logs),unexpected=len(coverage["unexpected"]))
    if summary["exitCode"] or summary["unexpected"] or not names:
        return dict(summary,exitCode=result["exitCode"] or 1)
    trace=dict(build=assets.build["sha256"],common=sorted(names),cases={},
               external=_pins(assets,names),deferred=assets.deferred(names))
    index=compact_index(trace,assets)
    resources=dict(schema="sherloq.mixed-assets/1",access=sha(basis),trace=trace,index=index)
    publish(directory/"assets.json",packet.seal(resources))
    return dict(summary,binding=sha(resources),outsideManifest=len(trace["external"]),
                deferred=len(trace["deferred"]))


if __name__=="__main__":
    cli=argparse.ArgumentParser(description=__doc__,allow_abbrev=False)
    cli.add_argument("--out",type=Path,required=True)
    cli.add_argument("--target",choices=TARGETS,required=True)
    cli.add_argument("--station",required=True)
    cli.add_argument("--accelerated",action="store_true",help="Enable the Chromium GPU launch option")
    cli.add_argument("--max-bytes",type=bytes_limit,help="Limit work and compressed return only")
    opt=cli.parse_args()
    measured=survey(opt.out,opt.target,opt.station,accelerated=opt.accelerated,limit=opt.max_bytes)
    print(encode(measured).decode())
    raise SystemExit(measured["exitCode"])
