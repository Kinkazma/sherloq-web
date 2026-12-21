"""Inspect the actual loopback file resolver before allocating a browser.

Only stat declared model files. Hash the small exceptional formats and entry
points. Do not follow links outside the supplied canonical roots, fetch missing
assets, repair paths or interpret a missing declaration as a computation error.
"""
from __future__ import annotations

import argparse
from collections import Counter, defaultdict
from pathlib import Path
import re
import subprocess
import sys

from lab.codec import ROOT,decode,encode,file_sha,need,sha
from resources.assets import Assets,locate,relative_name,roots
from resources.admission import declared

# The real server implementation is the only extension table and path policy.
PROJECT="""
import {readFileSync} from 'node:fs';
import {inspectAsset} from './browser/server.mjs';
import {localFragments} from './browser/segments.mjs';
const {roots,names}=JSON.parse(readFileSync(0,'utf8'));
const out=[], fragments=localFragments();
for(let i=0;i<names.length;i+=24){
  out.push(...await Promise.all(names.slice(i,i+24).map(n=>inspectAsset(roots,n,fragments))));
}
process.stdout.write(JSON.stringify(out));
"""


def inspect(paths,names):
    ordered=sorted(set(relative_name(n) for n in names))
    request=encode({"roots":[str(p) for p in paths],"names":ordered})
    result=subprocess.run(["node","--input-type=module","-e",PROJECT],cwd=ROOT,input=request,capture_output=True)
    need(result.returncode==0,"Local asset projection unavailable")
    return dict(zip(ordered,decode(result.stdout),strict=True))


def exclusion(name):
    """Known non-runtime material. Anything new stays visible as unclassified."""
    file=Path(name)
    if file.suffix.lower() in (".md",".ijg") or re.search(
            r"(^|[-_])(LICENSE|COPYING|NOTICE|PATENTS|COPYRIGHT)([._-]|$)",file.name.upper()):
        return "documentation"
    if file.suffix in (".h",".c",".ts"):
        return "source"
    if file.parent.as_posix()=="unified-engine/scripts" and file.suffix==".py":
        return "build-script"
    return "unclassified"


def assess(paths,name,route,spec):
    size,digest=spec
    if route["bytes"] is None:
        reason,_=locate(paths,name)
        return "route-refused" if isinstance(reason,Path) else reason
    if not route["type"]:
        return exclusion(name)
    if size is not None and size!=route["bytes"]:
        return "wrong-size"
    if route["special"]:
        if digest is None or route["bytes"]>2*1024**2:
            return "unverified-special"
        file,_=locate(paths,name)
        if not isinstance(file,Path) or file_sha(file)!=digest:
            return "wrong-digest"
        return "verified-special"
    return "typed"


def overview(assets):
    features=assets.metadata("feature-catalog.json")["features"]
    names=set(assets.files)
    labels=defaultdict(set)
    for f in features:
        for n in f["resources"]:
            labels[n].add(f["id"])
    by_recipe={}
    raw={}
    for recipe in assets.catalog["batch"]:
        key=recipe["id"]
        raw[key]=dict(config=key,operation=recipe["effectiveOperation"],
                      params=recipe.get("effectiveParams",recipe["params"]))
    _,standalone,_=declared(assets,list(raw.values()))
    spec={n:(v["size"],v["sha256"]) for n,v in assets.files.items()}
    keys=set(assets.keys)
    for n in keys|set(labels):
        spec.setdefault(n,(None,assets.keys.get(n)))
    spec.update(standalone)
    routes=inspect(assets.paths,spec)
    states={n:assess(assets.paths,n,routes[n],spec[n]) for n in sorted(spec)}
    delivery={"typed","verified-special"}
    excluded={"documentation","source","build-script"}
    details={k:s for k,s in states.items() if s not in delivery|excluded or k in standalone}
    # Keep one entry per distinct set of exceptions. The grouping is not a
    # prediction of which files will be requested at runtime.
    issues,groups={},{}
    for key,row in raw.items():
        required,extra,info=declared(assets,[row])
        links=sorted(set(details)&(required|set(extra)))
        identity=sha(links)
        issues[identity]=links
        by_recipe[key]=(identity,tuple(info["unmatched"]))
    tags={k:"set-"+str(i) for i,k in enumerate(sorted(issues),1)}
    for k,v in sorted(by_recipe.items()):
        groups.setdefault(tags[v[0]],dict(paths=issues[v[0]],recipes=[]))["recipes"].append(k)
    differing=Counter((assets.files[n]["type"],routes[n]["type"]) for n in names
                      if routes[n]["type"] and assets.files[n]["type"]!=routes[n]["type"])
    tools={t["id"]:sorted({tags[by_recipe[k][0]] for k in t["batch"] if k in by_recipe})
           for t in assets.catalog["tools"]}
    unbound=sorted({k for t in assets.catalog["tools"] for k in t["batch"] if k not in by_recipe})
    def count(subset):
        return dict(sorted(Counter(states[k] for k in subset).items()))
    def group(entries):
        return dict(size=len(entries),states=count(entries))
    def entry(k):
        return dict(state=states[k],expectedBytes=spec[k][0],localOnly=assets.files.get(k,{}).get("localOnly") is True,
                    features=sorted(labels.get(k,())))
    body=dict(schema="sherloq.delivery-inventory/1",build=assets.build["sha256"],server=file_sha(ROOT/"browser/server.mjs"),
              manifest=group(names),localFiles=group(assets.local),standalone=group(standalone),
              controls=group(keys),all=group(spec),features=len(features),recipes=len(raw),
              emptyRules=sorted(k for k,(_,u) in by_recipe.items() if u),unbound=unbound,
              unknownRoutes=sorted(n for n,v in states.items() if v=="unclassified"),
              projection=sha([[n,routes[n],states[n]] for n in sorted(states)]),
              differingTypes=[dict(declared=a,served=b,count=n) for (a,b),n in sorted(differing.items())],
              special={k:dict(entry(k),type=routes[k]["type"],sha256=spec[k][1])
                       for k in sorted(routes) if routes[k]["special"]},
              missingFromManifest=sorted(set(labels)-names),missingFromFeatures=sorted(names-set(labels)),
              observations={k:entry(k) for k in sorted(details)},groups=groups,tools=tools)
    return dict(body,sha256=sha(body))


def main(argv=None):
    cli=argparse.ArgumentParser(description=__doc__,allow_abbrev=False)
    cli.add_argument("--full",action="store_true",help="Include recipe links and relative paths")
    cli.add_argument("--tool",help="Restrict the links to one registered UI tool")
    args=cli.parse_args(argv)
    doc=overview(Assets(roots()))
    if args.tool:
        need(args.tool in doc["tools"],"Unknown tool")
        sets=doc["tools"][args.tool]
        detail={k:doc["observations"][k] for s in sets for k in doc["groups"][s]["paths"]}
        report=dict(inventory=doc["sha256"],tool=args.tool,sets=sets,observations=detail)
    elif args.full:
        report=doc
    else:
        report={k:doc[k] for k in ("schema","manifest","localFiles","standalone","controls","features",
                                    "recipes","unknownRoutes","missingFromManifest","missingFromFeatures","sha256")}
    print(encode(report).decode())


if __name__=="__main__":
    try:
        main()
    except (ValueError,OSError,TypeError,KeyError,AttributeError) as err:
        print("Cannot inspect the declared local build · "+type(err).__name__,file=sys.stderr)
        sys.exit(1)
