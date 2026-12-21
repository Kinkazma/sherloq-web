"""Read bounded native correlations and median grids only after return."""
from math import isfinite
from lab.codec import need
from .distance import digest

PRNU="noise.prnu"
MEDIAN="various.median"
LIMIT=1024**2


def values(output):
    op=output["operation"]
    files=output["files"]
    found=[i for i,f in enumerate(files) if "auxiliaryValues" in f]
    if op not in (PRNU,MEDIAN):
        need(not found,"unexpected-auxiliary-values")
        return None
    if not found:
        return dict(operation=op,omitted="not-recorded")
    primary=files[0]
    size=primary.get("bytes")
    item=primary["auxiliaryValues"] if found==[0] else None
    need(type(item) is dict and item.get("schema")=="sherloq.auxiliary-values/1" and
         item.get("operation")==op and primary.get("role")=="result" and
         primary.get("ext")=="json" and primary.get("exportIndex")==0 and
         type(size) is int and size>0 and digest(primary.get("hash")),"unbound-auxiliary-values")
    if "omitted" in item:
        why=item["omitted"]
        need(set(item)=={"operation","schema","omitted"} and
             why in ("size-limit","count-limit","unreadable","incomplete","unbound") and
             (why=="size-limit")==(size>LIMIT),"invalid-auxiliary-omission")
        return dict(operation=op,omitted=why)
    rows=item.get("entries")
    need(size<=LIMIT and set(item)=={"operation","schema","entries"} and
         digest(output.get("auxiliarySha256")) and type(rows) is list and
         1<=len(rows)<=(64 if op==PRNU else 32),"invalid-auxiliary-values")
    keys=set()
    for r in rows:
        need(type(r) is dict,"invalid-auxiliary-row")
        if op==PRNU:
            key=r.get("cameraKey")
            need(set(r)=={"cameraKey","score"} and digest(key) and
                 type(r["score"]) in (int,float) and isfinite(r["score"]),"invalid-correlation")
        else:
            need(set(r) in ({"mean","validBlocks"},{"bounds","mean","validBlocks"}) and
                 type(r["mean"]) in (int,float) and 0<=r["mean"]<=1 and
                 type(r["validBlocks"]) is int and 0<=r["validBlocks"]<=2**53-1 and
                 (r["validBlocks"] or not r["mean"]),"invalid-median")
            if "bounds" in r:
                box=r["bounds"]
                need(type(box) is list and len(box)==4 and
                     all(type(v) is int and 0<=v<=2**53-1 for v in box),"invalid-native-bounds")
                key=tuple(box)
            else:
                need(len(rows)==1,"missing-native-bounds")
                key=()
        need(key not in keys,"repeated-auxiliary-key")
        keys.add(key)
    return dict(operation=op,entries=rows)


def paired(a,b):
    """Align before subtracting. A rank or an export position is not a camera."""
    left=values(a)
    if left is None:
        return None
    right=values(b)
    if "omitted" in left or "omitted" in right:
        return dict(omitted=[left.get("omitted"),right.get("omitted")])
    if a["files"][0]["hash"]==b["files"][0]["hash"] and left!=right:
        return dict(conflict="inconsistent-auxiliary-export")
    prnu=left["operation"]==PRNU
    def index(rows):
        return {(v["cameraKey"] if prnu else tuple(v.get("bounds",()))):(i,v)
                for i,v in enumerate(rows,1)}
    x,y=index(left["entries"]),index(right["entries"])
    if x.keys()!=y.keys():
        return dict(conflict="different-camera-set" if prnu else "different-native-grids")
    deltas=[]
    for key,(i,m) in x.items():
        j,n=y[key]
        if prnu:
            change=n["score"]-m["score"]
            need(isfinite(change),"invalid-correlation-delta")
            deltas.append(dict(cameraKey=key,ranks=[i,j],scores=[m["score"],n["score"]],scoreDelta=change))
        else:
            counts=[m["validBlocks"],n["validBlocks"]]
            means=[m["mean"],n["mean"]]
            deltas.append(dict(bounds=list(key) or None,validBlocks=counts,means=means,
                               meanDelta=means[1]-means[0] if all(counts) else None))
    return dict(entries=deltas)
