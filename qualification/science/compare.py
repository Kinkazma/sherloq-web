"""Read verified SHERLOQ Web field packets after transfer. No browser, model or result images."""
from __future__ import annotations

import argparse
from collections import Counter
import sys

from capture.packet import read
from capture.calls import paired as paired_calls
from lab.codec import Invalid, encode, json_equal, need
from .distance import compare_files, digest
from .composite import composite
from .comprint import paired as comprint_deltas
from .localization import OPS as LOCALIZERS, paired as localization_deltas
from .observations import detector, selected, difference, missing_dinolizer_maps
from .regions import inspect
from .auxiliary_values import paired as auxiliary_deltas
from . import d2prl
from . import plane_metrics, plane_regions


def metadata(doc):
    return dict(packet=doc["sha256"],campaign=doc["campaign"],station=doc["plan"]["collection"].get("station"),
                stages={name:dict(build=v["manifest"]["plan"]["build"],browser=v["manifest"]["plan"]["profile"]["target"],
                                 inputs=v["manifest"]["plan"]["inputs"]) for name,v in doc["stages"].items()})


_DENSE="tampering.copyMove.dense"
_SPARSE="tampering.copyMove.sparse"
_CLONE_GAPS=("field-counts","field-execution","field-conflict","field-backend","missing-evidence",
             "evidence-size","evidence-read","evidence-binding","stage-cache","extraction",
             "pair-counts","gpu-counts","backend-conflict","unbound","receipt-conflict")


def _count(v):
    return type(v) is int and 0<=v<2**53


def _clone_work(out):
    """Mirror traces.mjs. Never turn a missing counter or a reused stage into CPU work."""
    declaration=out.get("declaration")
    signals=declaration.get("signals") if isinstance(declaration,dict) else None
    if not isinstance(signals,dict) or "cloneExecution" not in signals:
        return None
    raw=signals["cloneExecution"]
    bad=dict(state="unknown",omitted="invalid-counts")
    if not isinstance(raw,dict):
        return bad
    state=raw.get("state")
    if state=="unknown" and raw.get("omitted") in _CLONE_GAPS:
        return dict(state=state,omitted=raw["omitted"])
    if state=="cached" and set(raw)=={"state","result"} and raw["result"] is True:
        return dict(state=state,result=True)
    if isinstance(out.get("clones"),dict) and out["clones"].get("reused") is True:
        return dict(state="unknown",omitted="receipt-conflict")
    if out["operation"]==_DENSE:
        fields=("cpuFields","gpuFields","reusedFields","dispatches")
        if not all(_count(raw.get(k)) for k in fields):
            return bad
        if not (0<sum(raw[k] for k in fields[:3])<=4096 and
                state==("cached" if raw["reusedFields"] else "observed") and
                raw["dispatches"]>=raw["gpuFields"] and bool(raw["dispatches"])==bool(raw["gpuFields"])):
            return bad
    else:
        if state=="cached" and set(raw)=={"state","stageHits"} and _count(raw["stageHits"]) and raw["stageHits"]:
            return dict(state=state,stageHits=raw["stageHits"])
        fields=("executions","workers","cpuPairs","gpuPairs","gpuCalls","readbackBytes")
        if state!="observed" or not all(_count(raw.get(k)) for k in fields):
            return bad
        if not (raw.get("extraction") in ("wasm","wasm-paged","webgpu-gaussian") and
                raw["executions"] and raw["workers"] and _count(raw["cpuPairs"]+raw["gpuPairs"]) and
                bool(raw["gpuCalls"])==bool(raw["gpuPairs"]) and raw["readbackBytes"]==4*raw["gpuPairs"]):
            return bad
        fields+=("extraction",)
    if set(raw)!={"state",*fields}:
        return bad
    gpu=raw.get("gpuFields") or raw.get("gpuPairs") or raw.get("extraction")=="webgpu-gaussian"
    if state=="observed" and out.get("actual") not in (None,"unknown","mixed" if gpu else "cpu"):
        return dict(state="unknown",omitted="receipt-conflict")
    return dict(raw)


def _clone_entries(out):
    info=out.get("clones")
    count=info.get("entries") if isinstance(info,dict) else None
    return count if _count(count) else None


def compare_output(a,b):
    # This function can also be called directly on two decoded historical
    # records, outside selected(). Never pair two absent model identities.
    if a.get("operation")==b.get("operation")=="composite":
        try:
            qualities=[composite(v) for v in (a,b)]
        except Invalid as error:
            return dict(state=str(error))
        if qualities[0]!=qualities[1]:
            return dict(state="noiseprint-quality",noiseprintQualities=qualities)
    conflict=difference(a,b)
    if conflict:
        available=missing_dinolizer_maps(a,b)
        if available is not None:
            return dict(state=conflict,dinolizer=dict(probabilitySha256Available=available))
        return dict(state=conflict)
    if a.get("operation")==d2prl.OP:
        for out in (a,b):
            if out.get("modelRequired") is not True or not digest(out.get("modelSha256")):
                return dict(state="unverified-model")
            try:
                d2prl.validate(out)
            except Invalid as error:
                return dict(state=str(error))
    try:
        spatial=plane_metrics.paired(a,b)
    except Invalid as error:
        return dict(state=str(error))
    files=[]
    for i,(left,right) in enumerate(zip(a["files"],b["files"],strict=True)):
        try:
            facts=compare_files(left,right)
            if a.get("operation")==b.get("operation")==d2prl.OP and left.get("ext")==right.get("ext")=="npz":
                facts[d2prl.KEY]=d2prl.paired(left,right)
        except Invalid as error:
            facts=dict(state="inconsistent",problem=str(error))
        files.append(dict(exportIndex=i,extension=left["ext"],role=left["role"],**facts))
    result=dict(state="paired",files=files,inputSha256=a["inputSha256"],actual=[a.get("actual"),b.get("actual")])
    if spatial:
        result[plane_regions.KEY]=spatial
    if "dinolizer" in a:
        # Distinguish the floating point map from rendered exports. A digest
        # can answer equality only, without quantifying any difference.
        same=a["dinolizer"]["probabilitySha256"]==b["dinolizer"]["probabilitySha256"]
        result.update(modelSha256=a["modelSha256"],dinolizer=dict(probabilitySha256Equal=same))
    if a.get("operation")=="composite":
        result.update(modelSha256=a["modelSha256"],noiseprintQuality=qualities[0],
                      statisticsPolicy=a["modelIdentity"]["policy"])
    elif "modelIdentity" in a or "modelIdentity" in b:
        result["modelSha256"]=a["modelSha256"]
        result["codeSha256"]=[v.get("modelIdentity",{}).get("code") for v in (a,b)]
    if any(v.get("providerExecutions") is not None for v in (a,b)):
        result["providerExecutions"]=[v.get("providerExecutions") for v in (a,b)]
    result.update(paired_calls(a,b))
    if a.get("operation") in (_DENSE,_SPARSE):
        result["cloneExecution"]=[_clone_work(v) for v in (a,b)]
        result["cloneEntries"]=[_clone_entries(v) for v in (a,b)]
    if reading:=localization_deltas(a,b):
        result["localization"]=reading
    elif a.get("operation") in LOCALIZERS:
        result["localization"]=dict(state="not-recorded",available=[False,False])
    if reading:=comprint_deltas(a,b):
        result.update(modelSha256=a["modelSha256"],comprintFingerprint=reading)
    if reading:=auxiliary_deltas(a,b):
        if "conflict" in reading:
            return dict(state=reading["conflict"])
        result["auxiliaryValues"]=reading
    if left:=detector(a):
        right=detector(b)
        values=dict(method=left["method"])
        if "omitted" in left or "omitted" in right:
            values["omitted"]=[left.get("omitted"),right.get("omitted")]
        elif a["files"][0]["hash"]==b["files"][0]["hash"] and left!=right:
            return dict(state="inconsistent-detector-export")
        else:
            for name in ("score","logit"):
                values[name+"s"]=[left[name],right[name]]
                values[name+"Delta"]=right[name]-left[name]
        result["detector"]=values
    if "score" in a or "score" in b:
        result["scores"]=[a.get("score"),b.get("score")]
        if "score" in a and "score" in b:
            result["scoreDelta"]=b["score"]-a["score"]
    return result


def compare(left,right,*,left_stage=None,right_stage=None,left_mode=None,right_mode=None):
    """Inputs are packets already checked by capture.packet.read or capture.packet.verify."""
    need(bool(left_stage)==bool(right_stage) and bool(left_mode)==bool(right_mode),
         "Specify both stages or both requested modes")
    need(left["sha256"]!=right["sha256"] or left_stage!=right_stage or left_mode!=right_mode,
         "Use two independent runs or select distinct stages or modes")
    lhs=selected(left,stage=left_stage,requested=left_mode)
    rhs=selected(right,stage=right_stage,requested=right_mode)
    return compare_selections(left,lhs,right,rhs)


def compare_selections(left,lhs,right,rhs):
    """Selections are already bound to their respective verified packets."""
    need(bool(lhs or rhs),"No analysis modes in this selection")
    items=[]
    positions,exports=Counter(),Counter()
    for key in dict.fromkeys([*lhs,*rhs]):
        a,b=lhs.get(key),rhs.get(key)
        item=dict(left=a[0] if a else None,right=b[0] if b else None)
        if not (a and b):
            state="unpaired"
        elif not (a[2] and b[2]):
            state="missing-evidence"
        elif (a[0]["attempt"],a[0]["mode"])==(b[0]["attempt"],b[0]["mode"]) and left["campaign"]==right["campaign"]:
            state="same-attempt"
        elif any(not json_equal(a[1].get(k),b[1].get(k)) for k in
                 ("config","operation","variant","params","fixture","sizeMP","series","auxiliaryHashes")):
            state="different-request"
        elif len(a[2])!=len(b[2]):
            state="different-input-count"
        else:
            outputs=[compare_output(x,y) for x,y in zip(a[2],b[2])]
            item.update(sameBuild=a[3]["build"]==b[3]["build"],outputs=outputs)
            state="paired" if all(o["state"]=="paired" for o in outputs) else "different-input-or-contract"
            for out in outputs:
                exports.update(f["state"] for f in out.get("files",[]))
        item["state"]=state
        positions[state]+=1
        items.append(item)
    return dict(schema="sherloq.trace-comparison/1",left=metadata(left),right=metadata(right),
                positions=dict(positions),exports=dict(exports),rows=items)


def main(argv=None):
    cli=argparse.ArgumentParser(description=__doc__,allow_abbrev=False)
    cli.add_argument("left")
    cli.add_argument("right",nargs="?",help="With a single packet, report observed panel measurements")
    cli.add_argument("--left-stage")
    cli.add_argument("--right-stage")
    cli.add_argument("--left-mode")
    cli.add_argument("--right-mode")
    cli.add_argument("--clone-presence",action="store_true",help="One packet only. Count nonempty clone results by image")
    cli.add_argument("--region-bin",type=int,metavar="0..256",
                     help="One packet only. Read projected map at bin/256 or above. Default 128. Exported mask is separate.")
    args=cli.parse_args(argv)
    try:
        left=read(args.left)
        if args.right:
            need(not args.clone_presence and args.region_bin is None,"Region bin and group presence take a single return")
            right=left if args.left==args.right else read(args.right)
            result=compare(left,right,left_stage=args.left_stage,right_stage=args.right_stage,
                           left_mode=args.left_mode,right_mode=args.right_mode)
        else:
            need(not args.right_stage and not args.right_mode,"Missing second return")
            cutoff=128 if args.region_bin is None else args.region_bin
            need(0<=cutoff<=256,"Expected a region bin between 0 and 256")
            result=inspect(left,stage=args.left_stage,requested=args.left_mode,
                           clone_presence=args.clone_presence,region_bin=cutoff)
        print(encode(result).decode("utf8"))
        return 0
    except (OSError,ValueError,TypeError,KeyError,AttributeError,OverflowError,EOFError) as err:
        print(str(err) if isinstance(err,Invalid) else "Invalid return",file=sys.stderr)
        return 1


if __name__=="__main__":
    sys.exit(main())
