"""One local, counterbalanced capability survey. No product or external URL."""
from pathlib import Path
import argparse
import subprocess
import sys
from lab.codec import ROOT, Invalid, decode, encode, file_sha, load, need, save, sha
from lab.runtime import worker_env

KEYS=("default","enable","no-software-opt-in","full","installed")
FLAGS={"enable-gpu","disable-gpu","enable-unsafe-swiftshader","enable-unsafe-webgpu","ignore-gpu-blocklist"}
FILES=("probes/graphics.mjs","probes/graphics.py","browser/profile.mjs","browser/server.mjs")


def _validate_trial(r):
    if "error" in r:
        need(set(r)=={"name","error"} and r["error"] in ("timeout","unavailable"),"Unexpected failure")
        return
    flags=r.get("flags")
    need(isinstance(flags,dict) and (not flags or set(flags)==FLAGS) and
         all(isinstance(v,bool) for v in flags.values()),"Unverified launch flags")
    need(not flags.get("ignore-gpu-blocklist") and not flags.get("enable-unsafe-webgpu"),"Unsafe WebGPU flags")
    need(all(type(r.get(k)) is bool for k in ("secure","isolated","api","adapter","arithmetic")) and
         all(k in r and (r[k] is None or type(r[k]) is bool) for k in ("fallback","software","secondary"))
         and isinstance(r.get("version"),str) and r["version"],"Missing capability measurements")
    request=r.get("request")
    need(request in ("api-missing","returned-adapter","returned-null","rejected","timeout")
         and r["api"]==(request!="api-missing") and r["adapter"]==(request=="returned-adapter")
         and (r["adapter"] or not r["arithmetic"] and r["software"] is None and r["fallback"] is None)
         and (r["secondary"] is not True or r["arithmetic"])
         and (r["software"] is not False or r["fallback"] is False),"Inconsistent GPU proof")


def summary(rows):
    need(isinstance(rows,list) and all(isinstance(r,dict) and "name" in r for r in rows),"Invalid GPU readings")
    need([r["name"] for r in rows]==[*KEYS,*KEYS[::-1]],"Unexpected trial order")
    for r in rows:
        _validate_trial(r)
    results={}
    for name in KEYS:
        trials=[r for r in rows if r["name"]==name]
        same=trials[0]==trials[1]
        a=trials[0]
        if any("error" in r for r in trials):
            results[name]="not-measured"
            continue
        if not same:
            results[name]="unstable"
        elif not a["secure"] or not a["isolated"]:
            results[name]="context-missing"
        elif a["arithmetic"] and a["software"] is False and a["fallback"] is not True:
            results[name]="hardware-compute"
        elif a["request"]!="returned-adapter":
            results[name]=a["request"]
        else:
            results[name]="hardware-unconfirmed"
    comparisons={}
    for other,flag in (("enable","enable-gpu"),("no-software-opt-in","enable-unsafe-swiftshader")):
        a,b=rows[0],rows[KEYS.index(other)]
        if (set((results["default"],results[other])) & {"not-measured","unstable","context-missing"} or
                a.get("version")!=b.get("version") or a["flags"].keys()!=b["flags"].keys() or
                a["flags"].get(flag) is not (other=="no-software-opt-in") or
                b["flags"].get(flag) is not (other=="enable") or
                {k for k in a["flags"] if a["flags"][k]!=b["flags"].get(k)}!={flag}):
            comparisons[other]="inconclusive"
        elif results["default"]==results[other]:
            comparisons[other]="unchanged"
        else:
            comparisons[other]="different"
    return dict(byLaunch=results,withinDefaultExecutable=comparisons)


def verify(doc):
    need(doc.get("schema")=="sherloq.gpu-probe/1" and doc.get("productOperationsExecuted")==0 and
         doc.get("sha256")==sha({k:v for k,v in doc.items() if k!="sha256"}) and
         doc.get("sources")=={n:file_sha(ROOT/n) for n in FILES},"Mismatched probe or source files")
    need(any("error" not in r for r in doc["rows"]) and doc.get("summary")==summary(doc["rows"]),
         "No verifiable reading")
    return doc["summary"]


def read():
    before={n:file_sha(ROOT/n) for n in FILES}
    proc=subprocess.run(["node","probes/graphics.mjs"],cwd=ROOT,env=worker_env(None),timeout=480,
                        stdin=subprocess.DEVNULL,stderr=subprocess.DEVNULL,stdout=subprocess.PIPE)
    need(not proc.returncode and len(proc.stdout)<32768,"Capability pilot unavailable")
    doc=decode(proc.stdout)
    need(before=={n:file_sha(ROOT/n) for n in FILES},"Probe changed while running")
    result={**doc,"summary":summary(doc["rows"]),"sources":before}
    need(any("error" not in r for r in doc["rows"]),"No capability reading available")
    return dict(result,sha256=sha(result))


if __name__=="__main__":
    cli=argparse.ArgumentParser(description=__doc__,allow_abbrev=False)
    paths=cli.add_mutually_exclusive_group()
    paths.add_argument("--out",type=Path)
    paths.add_argument("--verify",type=Path)
    a=cli.parse_args()
    try:
        if a.verify:
            print(encode(verify(load(a.verify))).decode())
            sys.exit(0)
        if a.out:
            need(not a.out.exists() and not a.out.is_symlink(),"Choose an unused path")
        doc=read()
        verify(doc)
        if a.out:
            save(a.out,doc)
        print(encode(doc["summary"] if a.out else doc).decode())
    except (Invalid,OSError,subprocess.SubprocessError,KeyError,AttributeError,TypeError) as err:
        print(str(err) if isinstance(err,Invalid) else type(err).__name__,file=sys.stderr)
        sys.exit(1)
