"""Paired PCA comparison on the same input, channel, basis and actual route."""
from __future__ import annotations

from collections import Counter, defaultdict
from .codec import need, json_equal
from .evidence import SUCCESSES, is_hash
from .oracles import checked_scope


def _read(row,name,equalize):
    final=row["result"]
    if final.get("status") not in SUCCESSES:
        return None
    mode=next((m for m in final["observation"]["results"] if m["requested"]==name),None)
    if not mode or mode.get("functional")!="passed" or len(mode["outputs"])!=1:
        return None
    o=mode["outputs"][0]
    if not checked_scope(o):
        return None
    proofs=[c.get("stats") for c in o["science"]["checks"] if c.get("id")=="pca-pair-rgb8"]
    files=[f for f in o["files"] if f["ext"]=="png" and f["role"]=="result"]
    if not proofs:
        return None
    need(len(proofs)==len(files)==1 and isinstance(proofs[0],dict),"Ambiguous PCA pair proof")
    p,f=proofs[0],files[0]
    need(p.get("role")==("equalized" if equalize else "base") and
         all(is_hash(p.get(k)) for k in ("frameSha256","rgbSha256")) and
         f.get("bitDepth")==8 and f.get("colorType") in (2,6) and
         is_hash(f.get("sampleSha256")) and all(o[k]==f.get(k) for k in ("width","height")),
         "Missing PCA frame or samples")
    if equalize:
        need(p.get("changedPixels") is None and (f["colorType"]!=2 or p["rgbSha256"]==f["sampleSha256"]),
             "Wrong PCA observed digest")
    else:
        n=p.get("changedPixels")
        need(type(n) is int and 0<n<=o["width"]*o["height"] and
             (f["colorType"]!=2 or p["rgbSha256"]!=f["sampleSha256"]),"Missing PCA histogram projection")
    return o,p


def compare(a,b,name):
    if not a["result"] or not b["result"]:
        return {"status":"PENDING"}
    first,second=_read(a,name,False),_read(b,name,True)
    if not first or not second:
        return {"status":"INCONCLUSIVE","reason":"missing-checked-render"}
    left,x=first
    right,y=second
    keys=("inputSha256","pixelSha256","domainSha256","width","height","operation","actual",
          "modelRequired","modelSha256","effectiveView","requestedByEngine")
    if (a["device"]!=b["device"] or not a["device"] or x["frameSha256"]!=y["frameSha256"]
            or not all(is_hash(left.get(k)) for k in keys[:3])
            or not all(json_equal(left.get(k),right.get(k)) for k in keys)
            or not json_equal(dict(left["params"],equalize=True),right["params"])):
        return {"status":"INCONCLUSIVE","reason":"different-frame-source-or-route"}
    return dict(status="PASSED" if x["rgbSha256"]==y["rgbSha256"] else "FAILED_NUMERICAL",
                source=left["inputSha256"],frameSha256=x["frameSha256"],pixels=left["width"]*left["height"],
                expectedRGB=x["rgbSha256"],observedRGB=y["rgbSha256"],projectedChanges=x["changedPixels"])


def check_pairs(records):
    groups=defaultdict(dict)
    for row in records:
        r=row["request"]
        if not r.get("pcaPair"):
            continue
        p=r["params"]
        mode,component,eq=p["mode"],p["component"],p["equalize"]
        variant=f"{mode}-{component}"+("-eq" if eq else "")
        need(r["pcaPair"] is True and r["kind"]=="analysis" and r["operation"]==r["config"]=="colors.pca"
             and r["fixture"]=="color-chart" and r["fixtureSource"]=="synthetic" and
             r.get("experiment",{}).get("family")=="pca" and r["experiment"].get("members")==[variant] and
             mode in ("crossprod","distance","project") and type(component) is int and component in range(3)
             and type(eq) is bool and p.get("invert") is False and variant==r["variant"] and
             r["case"]==f"colors.pca-{variant}-{r['sizeMP']}mp" and r["modes"],"Invalid PCA member")
        for name in r["modes"]:
            group=groups[r["sizeMP"],mode,component,r["repetition"],name]
            need(eq not in group,"Duplicate member in a PCA pair")
            group[eq]=row
    pairs=[]
    for (size,mode,component,rep,name),members in sorted(groups.items()):
        need(set(members)=={True,False},"A shard cannot separate the two PCA views")
        a,b=members[False],members[True]
        pairs.append(dict(sizeMP=size,mode=mode,component=component,repetition=rep,requested=name,
                     base=a["request"]["id"],equalized=b["request"]["id"],**compare(a,b,name)))
    tally=Counter(p["status"] for p in pairs)
    return dict(selected=len(pairs), passed=tally["PASSED"], failed=tally["FAILED_NUMERICAL"],
                inconclusive=tally["INCONCLUSIVE"],pending=tally["PENDING"],pairs=pairs,
                exitCode=3 if tally["PENDING"] else 2 if tally["PASSED"]!=len(pairs) else 0)
