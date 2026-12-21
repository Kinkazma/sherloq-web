"""Verify the relationship between two independently executed ELA presentations."""
from __future__ import annotations

from collections import Counter, defaultdict
import re

from .codec import json_equal, need
from .evidence import SUCCESSES, is_hash


def _result(row, name):
    final = row["result"]
    if final.get("status") not in SUCCESSES:
        return None
    observation = final["observation"]
    mode = next((m for m in observation["results"] if m["requested"]==name),None)
    if (not mode or mode.get("functional")!="passed" or len(mode["outputs"])!=1
            or mode.get("acceleration")!="proven"):
        return None
    output = mode["outputs"][0]
    rasters = [f for f in output["files"] if f["ext"]=="png" and f["role"]=="result"]
    if len(rasters)!=1:
        return None
    file=rasters[0]
    proof=file.get("elaPair",{})
    if proof.get("schema")!="sherloq.ela-pair/1" or proof.get("status")!="measured":
        return None
    need(all(is_hash(file.get(k)) for k in ("hash","sampleSha256")) and file.get("bitDepth")==8 and
         file.get("colorType") in (2,6) and
         is_hash(proof.get("rgbSha256")) and is_hash(proof.get("codecSha256")) and
         proof.get("inputSha256")==output["inputSha256"] and proof.get("pngSha256")==file["hash"] and
         proof.get("sampleSha256")==file["sampleSha256"] and proof.get("baseBackend") in ("cpu","webgpu") and
         all(file.get(k)==proof.get(k)==output[k] for k in ("width","height")),
         "Invalid ELA presentation proof")
    if proof.get("role")=="base":
        need(proof.get("equalizationBackend") is None and type(proof.get("changedPixels")) is int
             and (file["colorType"] != 2 or proof["rgbSha256"] != file["sampleSha256"])
             and 0<proof["changedPixels"]<=file["width"]*file["height"],
             "The base presentation should change under equalization")
    else:
        need(proof.get("equalizationBackend") in ("cpu","webgpu") and proof.get("changedPixels") is None
             and (file["colorType"]!=2 or proof["rgbSha256"]==file["sampleSha256"]),
             "Invalid equalized presentation proof")
    return output,proof


def _base_checks(science, pixels):
    checks = science.get("checks", [])
    by_name = {c.get("id"): c for c in checks}
    if len(by_name)!=len(checks) or not {"original-sha256","jpeg-quality","residual-codes"}<=set(by_name):
        return False
    stats=by_name["residual-codes"].get("stats") or {}
    return (all(c.get("ok") is True for c in checks) and
            all(type(stats.get(key)) is int for key in ("samples","invalid","alphaChanged","distinct","admitted"))
            and stats["samples"]==3*pixels and stats["invalid"]==stats["alphaChanged"]==0 and
            stats.get("first") is None and 2<stats["distinct"]<=stats["admitted"]<=256)


def _compare(a,b,mode):
    if not a["result"] or not b["result"]:
        return {"status":"PENDING"}
    first,second = _result(a,mode),_result(b,mode)
    if not first or not second:
        return {"status":"INCONCLUSIVE","reason":"missing-measurement"}
    left,x = first
    right,y = second
    need(x.get("role")=="base" and y.get("role")=="equalized","Wrong ELA roles")
    settings=dict(right["params"])
    histogram = settings.pop("equalization",{})
    if (a["device"]!=b["device"] or x["codecSha256"]!=y["codecSha256"] or
            x["baseBackend"]!=y["baseBackend"] or not json_equal(settings,left["params"]) or
            histogram.get("method")!="histogram" or
            not all(is_hash(left.get(k)) for k in ("inputSha256","pixelSha256","domainSha256")) or
            not all(json_equal(left.get(k),right.get(k)) for k in
                    ("operation","width","height","inputSha256","pixelSha256","domainSha256",
                     "effectiveView","actual","modelRequired","modelSha256","requestedByEngine"))):
        return {"status":"INCONCLUSIVE","reason":"incompatible-conditions"}
    science = left.get("science",{})
    if (science.get("scope")!="ela/jpeg-admissible-levels" or science.get("status")!="PASSED" or
            not _base_checks(science,left["width"]*left["height"]) or
            a["result"]["axes"].get("scientific")!="PASSED"):
        return {"status":"INCONCLUSIVE","reason":"base-not-checked"}
    same = x["pngSha256"] == y["pngSha256"] or x["sampleSha256"] == y["sampleSha256"]
    return {"status":"PASSED" if not same and x["rgbSha256"]==y["rgbSha256"] else "FAILED_NUMERICAL",
            "expectedRGB":x["rgbSha256"],"observedRGB":y["rgbSha256"],"projectedChanges":x["changedPixels"],
            "baseBackend":x["baseBackend"],"equalizationBackend":y["equalizationBackend"],
            "pixels":left["width"]*left["height"],"source":left["inputSha256"]}


def check_pairs(records):
    by_setting=defaultdict(dict)
    for row in records:
        r=row["request"]
        match = re.fullmatch(r"g(20|100)-l([01])-h([01])",r["variant"])
        need(match and r.get("elaPair") is True and r["operation"]==r["config"]=="ela.classic"
             and r["fixtureSource"]=="synthetic" and r["fixture"]=="jpeg-edit"
             and r["case"]==f"ela.classic-{r['variant']}-{r['sizeMP']}mp" and r["modes"],
             "Unexpected ELA case")
        scale,linear,histogram = map(int,match.groups())
        params = r["params"]
        need(params.get("scale")==scale and params.get("linear") is bool(linear) and
             ("equalization" in params)==bool(histogram),"ELA variant does not describe the settings")
        for mode in r["modes"]:
            group=by_setting[r["sizeMP"],scale,bool(linear),r["repetition"],mode]
            need(histogram not in group,"Duplicate member in an ELA pair")
            group[histogram]=row
    pairs=[]
    for (size,scale,linear,repeat,name),items in sorted(by_setting.items()):
        need(set(items)=={0,1},"A shard cannot separate the two ELA presentations")
        a,b=items[0],items[1]
        pairs.append(dict(sizeMP=size,scale=scale,linear=linear,repetition=repeat,requested=name,
                     base=a["request"]["id"],equalized=b["request"]["id"],**_compare(a,b,name)))
    tally=Counter(p["status"] for p in pairs)
    return dict(selected=len(pairs), passed=tally["PASSED"], failed=tally["FAILED_NUMERICAL"],
                inconclusive=tally["INCONCLUSIVE"],pending=tally["PENDING"],pairs=pairs,
                exitCode=3 if tally["PENDING"] else 2 if tally["PASSED"]!=len(pairs) else 0)
