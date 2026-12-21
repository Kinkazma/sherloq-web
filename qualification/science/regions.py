"""Post-return localization against injected rectangles. No detector thresholds."""
from lab.codec import need
from port.panels import PAIRS_HASH, SCIENCE_HASH, annotations
from .observations import detector, selected
from .auxiliary_values import values as auxiliary_values
from .localization import summary as localization_summary
from . import d2prl
from . import plane_metrics, plane_regions


def iou(a,b):
    def area(rect):
        x,y,u,v=rect
        return max(0,u-x)*max(0,v-y)
    overlap=area((max(a[0],b[0]),max(a[1],b[1]),min(a[2],b[2]),min(a[3],b[3])))
    return overlap/(area(a)+area(b)-overlap)


def localize(annotation,observation):
    """A missing group is distinct from an absent or unbound observation."""
    result=dict(action=annotation["action"])
    if "target" in annotation:
        x,y,u,v=annotation["target"]
        result["injectedAreaPixels"]=(u-x)*(v-y)
    if not isinstance(observation,dict) or observation.get("reused"):
        return dict(result,state="missing-or-reused")
    boxes=observation.get("boxes")
    if type(boxes) is not dict or boxes.get("schema")!="sherloq.clone-boxes/1":
        return dict(result,state="no-source-geometry")
    pairs=boxes.get("pairs")
    valid=lambda v:type(v) is int and 0<=v<=2**31
    need(type(pairs) is list and len(pairs)<=64 and all(valid(boxes.get(k)) for k in ("invalid","omitted"))
         and len(pairs)+boxes["invalid"]<=64 and valid(observation.get("entries"))
         and len(pairs)+boxes["invalid"]+boxes["omitted"]==observation["entries"],"Invalid pair counts")
    for pair in pairs:
        need(type(pair) is list and len(pair)==2 and all(type(b) is list and len(b)==4 and
             all(valid(v) for v in b) and b[0]<b[2]<=annotation["width"] and b[1]<b[3]<=annotation["height"]
             for b in pair),"Invalid pair geometry")
    result.update(state="partial" if boxes["invalid"] or boxes["omitted"] else "observed",
                  entries=observation["entries"],available=len(pairs),invalid=boxes["invalid"],
                  omitted=boxes["omitted"])
    if "source" in annotation:
        scores=[min(iou(annotation["source"],a),iou(annotation["target"],b))
                for p in pairs for a,b in (p,p[::-1])]
        result["bestMinBoxIoU"]=max(scores,default=None)
    return result


def presence(rows,index):
    """Optional image-level table. It says nothing about whether a pair is correctly located."""
    groups={}
    for row in rows:
        key=(row["stage"],row["case"],row["mode"],row["repetition"])
        if not key[1].startswith("clone-"):
            continue
        item=groups.setdefault(key,dict(stage=key[0],case=key[1],mode=key[2],repetition=key[3],
                                        TP=0,FP=0,TN=0,FN=0,unknown=0,outside=0))
        target=index.get(row["sample"])
        if (not target or target.get("signal") or target["action"] in ("median-3x3","mini","reconstruction")
                or row.get("observation")=="outside-panel"):
            item["outside"]+=1
            continue
        clone=row.get("observation",{}).get("clones",{})
        if clone.get("state")!="observed":
            item["unknown"]+=1
            continue
        positive="source" in target
        group=clone["entries"]>0
        item[("TP" if positive else "FP") if group else ("FN" if positive else "TN")]+=1
    ratio=lambda x,y:x/y if y else None
    for item in groups.values():
        p,f,n,m=(item[k] for k in ("TP","FP","TN","FN"))
        item.update(observed=p+f+n+m,recall=ratio(p,p+m),falsePositiveRate=ratio(f,n+f),
                    precision=ratio(p,p+f),accuracy=ratio(p+n,p+f+n+m),
                    f1=ratio(2*p,2*p+f+m),jaccard=ratio(p,p+f+m))
    return dict(unit="image",event="injected-copy",condition="entries>0",rows=list(groups.values()))


def inspect(doc,*,stage=None,requested=None,clone_presence=False,region_bin=128):
    rows=selected(doc,stage=stage,requested=requested).values()
    digest=PAIRS_HASH if any(plan["inputs"]==PAIRS_HASH for *_,plan in rows) else SCIENCE_HASH
    index=annotations(digest)
    results=[]
    for context,request,outputs,plan in rows:
        sample=index.get(context["sample"])
        if not sample or plan["inputs"]!=digest:
            results.append(dict(context,observation="outside-panel"))
            continue
        if not outputs:
            results.append(context)
            continue
        need(len(outputs)==1 and sample["sha256"]==outputs[0]["inputSha256"] and
             [sample["width"],sample["height"]]==[outputs[0]["width"],outputs[0]["height"]],"Unbound annotation")
        out=outputs[0]
        observation=dict(action=sample["action"],control=sample["control"],inputSha256=sample["sha256"])
        if "score" in out:
            observation["reportedScore"]=out["score"]
        if reading:=detector(out):
            observation["detector"]=reading
        if reading:=auxiliary_values(out):
            observation["auxiliaryValues"]=reading
        if reading:=localization_summary(out):
            observation["localization"]=reading
        if reading:=plane_metrics.measure(out, region_bin):
            observation[plane_regions.KEY]=reading
        if out["operation"]==d2prl.OP:
            observation[d2prl.KEY]=[dict(exportIndex=i,**d2prl.read(f)) for i,f in enumerate(out["files"])
                                    if f["ext"]=="npz" and f["role"]=="result"]
        if digest==SCIENCE_HASH and request["operation"] in ("tampering.copyMove.sparse","tampering.copyMove.dense"):
            observation["clones"]=localize(sample,out.get("clones"))
        results.append(dict(context,observation=observation))
    report=dict(schema="sherloq.panel-reading/1",packet=doc["sha256"],manifest=digest,rows=results)
    if clone_presence:
        report["groupPresence"]=presence(results,index)
    return report
