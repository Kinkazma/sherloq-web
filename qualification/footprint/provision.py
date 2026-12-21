"""Prepare the mixed sample for a clean worker without copying a source machine's journals."""
from __future__ import annotations

import argparse
from dataclasses import dataclass
import os
from pathlib import Path
import shutil
import sys

from capture import packet
from capture.bounds import bytes_limit
from capture.fleet import ERRORS
from capture.selection import digest
from ci import restore
from lab.codec import HEX,ROOT,Invalid,encode,fields,file_sha,need,sha
from resources.assets import Assets
from . import DEFAULT_BUDGET,field,observe,recipe
from .stock import volume

FORMAT="sherloq.mixed-provision/1"


def identity(obj):
    """The draw, requests, deadlines and inputs stay fixed. Only the worker gets a new identity."""
    header={k:v for k,v in obj.header.items() if k not in ("id","collection")}
    header["collection"]={k:v for k,v in obj.header["collection"].items() if k!="station"}
    return sha(header)


def issue(survey):
    order,obj,record,doc,_=field.read(survey)
    args=order["options"]
    _,versions=field.sessions(doc,args[2])
    return packet.seal(dict(schema=FORMAT,target=args[2],accelerated="--gpu-launch" in args,
                observedVersion=versions[0],programme=identity(obj),assets=record["sha256"]))


@dataclass(frozen=True)
class Prepared:
    report: dict
    patterns: list
    record: dict
    block: int
    package_allowance: int | None


def prepare(spec,record,expected,station,assumptions,budget):
    fields(spec,("schema","target","accelerated","observedVersion","programme","assets","sha256"))
    need(spec["schema"]==FORMAT and spec["sha256"]==expected==digest(spec)
         and spec["assets"]==record["sha256"] and HEX.fullmatch(spec["programme"]),"Different resource order")
    args=observe.options(spec["target"],spec["accelerated"])
    obj=observe.setup(args,Path.cwd(),station)
    need(identity(obj)==spec["programme"],"Different sample, runner or Web edition")
    estimate,patterns=field.model(obj,spec["target"],record,assumptions,budget)
    return Prepared(dict(estimate,order=expected,selection=args,observedVersion=spec["observedVersion"]),
                    patterns,record,assumptions["blockBytes"],assumptions.get("additionalBytes",{}).get("packageFiles"))


def _tree(sources,prepared):
    """Use exactly the submitted path list, even if a different directory has a full file."""
    tree=sources.resolve(strict=True)
    record=prepared.record
    names=field._paths(record)
    for name in prepared.patterns:
        need(restore.source(tree,name[1:]) is not None,"Missing source "+name[1:])
    assets=Assets((tree/restore.WEB,))
    _,contracts=recipe._contracts(record,assets)
    files=[]
    for name in sorted(names):
        size,digest,blocks=contracts[name]
        if blocks:
            parts=tuple((restore.source(tree,restore.chunk_name(key)),length,key) for key,length in blocks)
        else:
            parts=((restore.source(tree,restore.WEB+"/"+name),size,digest),)
        files.append(restore.File(name,size,digest,parts,bool(blocks)))
    return files,contracts


def packages(sources,prepared):
    """Observe package files without installing anything. Keep pre-existing estimates separate."""
    inventory={}
    for name in restore.NPM:
        path=restore.source(sources,name)
        need(path and path.stat().st_size>0,"Missing or empty package manifest")
        inventory[name]=dict(bytes=path.stat().st_size,sha256=file_sha(path))
    allocation=volume((v["bytes"] for v in inventory.values()),prepared.block)
    allowance=prepared.package_allowance
    return dict(inventory=inventory,inventorySha256=sha(inventory),volume=allocation,
                allowance=allowance,withinAllowance=None if allowance is None else allocation["allocatedBytes"]<=allowance)


def inspect(sources,prepared,out=None,*,expect_packages=None):
    """With no output path, hash the full byte stream in memory-bounded chunks and keep no copy."""
    model=prepared.report
    files,contracts=_tree(sources,prepared)
    npm=packages(sources,prepared)
    need(expect_packages is None or expect_packages==npm["inventorySha256"],"Package manifests changed")
    checked=dict(order=model["order"],paths=len(files),contracts=sha(contracts),
                 sourceBytes=sum(f.size for f in files if not f.from_chunks),
                 fromChunks=sum(f.from_chunks for f in files),engineBytes=sum(f.size for f in files),
                 packageCheck="digest-matched" if expect_packages else "digest-recorded",packages=npm,
                 packageBytes=npm["volume"]["bytes"])
    need(checked["engineBytes"]==model["resources"]["restored"]["bytes"],"Incomplete input set")
    if out is None:
        for f in files:
            restore.assemble(recipe._Discard(),f)
        return packet.seal(dict(checked,staged=False))
    need(model["withinModel"] is True and npm["withinAllowance"] is True,"Check disk model before staging")
    need(not os.path.lexists(out),"Choose a new staging folder")
    out=out.resolve()
    need(out.parent.is_dir() and not any(out.is_relative_to(d) for d in (sources.resolve(),ROOT)),
         "Use an existing parent outside the source trees")
    required=model["requiredBytes"]-model["model"]["phaseAllocatedBytes"]["checkout"]
    need(shutil.disk_usage(out.parent).free>=max(required,checked["engineBytes"]),"Insufficient free space")
    def check(root):
        signed=field.verify_tree(root,prepared.record,set(contracts),{})
        need(signed==checked["contracts"] and packages(sources,prepared)==npm,"Staged files differ from order")
        return packet.seal(dict(checked,staged=True))
    return restore.write_new(out,files,check)


def main(argv=None):
    cli=argparse.ArgumentParser(description=__doc__,allow_abbrev=False)
    sub=cli.add_subparsers(dest="action",required=True)
    first=sub.add_parser("issue",allow_abbrev=False)
    first.add_argument("survey",type=Path)
    for key in ("plan","patterns","inspect","stage"):
        cmd=sub.add_parser(key,allow_abbrev=False)
        cmd.add_argument("folder",type=Path,help="Directory containing scope.json and assets.json")
        cmd.add_argument("--expect",required=True,help="Order digest received independently")
        cmd.add_argument("--station",required=True)
        cmd.add_argument("--budget-bytes",type=bytes_limit,default=DEFAULT_BUDGET)
        cmd.add_argument("--allowances",type=Path,default=ROOT/"footprint/example.json")
        if key in ("inspect","stage"):
            cmd.add_argument("--sources",type=restore.local_path,required=True)
            cmd.add_argument("--expect-packages",help="Optional independently provided package inventory SHA-256")
        if key=="stage":
            cmd.add_argument("--out",type=restore.local_path,required=True)
    opt=cli.parse_args(argv)
    try:
        if opt.action=="issue":
            doc=issue(opt.survey)
            observe.publish(opt.survey/"scope.json",doc)
            print(encode(doc).decode())
            return 0
        data=prepare(field.small(opt.folder/"scope.json"),field.small(opt.folder/"assets.json"),
                     opt.expect,opt.station,field.small(opt.allowances),opt.budget_bytes)
        if opt.action=="patterns":
            print("\n".join(data.patterns))
        elif opt.action=="plan":
            print(encode(data.report).decode())
        else:
            result=inspect(opt.sources,data,getattr(opt,"out",None),expect_packages=opt.expect_packages)
            print(encode(result).decode())
            if result["packages"]["withinAllowance"] is not True:
                return 3
        return 0 if data.report["withinModel"] is True else 3
    except ERRORS+(RuntimeError,) as exc:
        print(str(exc) if isinstance(exc,Invalid) else type(exc).__name__,file=sys.stderr)
        return 1


if __name__=="__main__":
    sys.exit(main())
