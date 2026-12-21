"""Read-only selection and admission for analysis outputs in returned field packets."""
from __future__ import annotations

from functools import lru_cache
from math import isfinite
import re
from capture.receive import rows
from lab.codec import Invalid, json_equal, need, sha
from .distance import digest
from .auxiliary_values import values as auxiliary_values
from .composite import composite
from .comprint import observation as comprint_observation
from .localization import summary as localization_summary
from .d2prl import validate as validate_d2prl
from .plane_regions import read as read_plane_regions


@lru_cache(maxsize=1)
def _models(path,stamp):
    """Keep only the graph and asset identities of the current inventory."""
    from plans import catalog
    entries={x['operation']:x for x in catalog.inventory()['standalone']}
    result={}
    for op in ('m2.trufor-v3','m2.trufor-mini2p'):
        entry=entries.get(op)
        if not entry:
            continue
        # extract.mjs orders program first, weights second. Mini 2P uses
        # the same two assets via its own native-manifest.json in Web 0.35.
        pair=entry['auxiliary']
        if not pair and op=='m2.trufor-mini2p':
            pair=entries.get('m2.trufor-v3',{}).get('auxiliary',[])
        if len(pair)==2:
            result[op]=(entry['id'],entry['graphSha256'],pair[1]['sha256'],pair[0]['sha256'])
    return result


def standalone(out):
    """Keep the model inputs comparable while retaining both implementations."""
    data=out["modelIdentity"]
    need(type(data) is dict and set(data)=={"schema","id","graph","weights","program","code"}
         and data["schema"]=="sherloq.standalone-model/1"
         and all(digest(data[k]) for k in ("graph","weights","program","code"))
         and out.get("modelRequired") is True,"invalid-model-identity")
    from plans.catalog import CATALOG
    meta=CATALOG.stat()
    expected=_models(CATALOG,(meta.st_ino,meta.st_mtime_ns,meta.st_size)).get(out["operation"])
    declared=tuple(data[k] for k in ("id","graph","weights","program"))
    need(expected==declared and sha(declared)==out["modelSha256"],"unbound-model-identity")


def detector(out):
    """Only scalars bound to the first, hashed JSON export. A legacy digest has no score."""
    operation=out["operation"]
    method={"ai.generation.bfree":"bfree","ai.generation.spai":"spai"}.get(operation)
    if operation=="ai.generation.detect":
        method=out["params"].get("method")
        need(method in ("dda","gapl","community-forensics","prl"),"unknown-detector-method")
    files=out["files"]
    found=[i for i,f in enumerate(files) if "detector" in f]
    if not method:
        need(not found,"unexpected-detector")
        return None
    need(out.get("modelRequired") is True and digest(out.get("modelSha256")),"unverified-model")
    if not found:
        return dict(method=method,omitted="not-recorded")
    f=files[0]
    need(found==[0] and f.get("exportIndex")==0 and f.get("role")=="result" and
         f.get("ext")=="json" and digest(f.get("hash")) and type(f.get("bytes")) is int and
         f["bytes"]>0,"unbound-detector-export")
    item=f["detector"]
    need(type(item) is dict and item.get("schema")=="sherloq.detector-scalars/1" and
         item.get("method")==method,"unbound-detector-method")
    if "omitted" in item:
        need(set(item)=={"schema","method","omitted"} and item["omitted"] in
             ("unreadable","size-limit","unbound","missing-or-nonfinite") and
             (item["omitted"]=="size-limit")==(f["bytes"]>65536),"invalid-detector-omission")
        return dict(method=method,omitted=item["omitted"])
    need(set(item)=={"schema","method","score","logit"} and f["bytes"]<=65536 and
         all(type(item[k]) in (int,float) and isfinite(item[k]) for k in ("score","logit")) and
         0<=item["score"]<=1,"invalid-detector-scalars")
    return dict(method=method,score=item["score"],logit=item["logit"])


def selected(doc,*,stage=None,requested=None):
    """Preserve pending positions. Never substitute another stage, try or requested mode."""
    selected={}
    for row in rows(doc,stage=stage):
        request=row["request"]
        if request["kind"]!="analysis":
            continue
        plan=doc["stages"][row["stage"]]["manifest"]["plan"]
        for mode in row["modes"]:
            if requested and requested!=mode["requested"]:
                continue
            key=(None if stage else row["stage"],request["case"],request["sample"],
                 request["repetition"],None if requested else mode["requested"])
            need(key not in selected,"Duplicate position. Split the selection by stage")
            attempts=[a for a in row["attempts"] if a["attempt"]==mode.get("attempt")]
            context=dict(stage=row["stage"],case=request["case"],sample=request["sample"],
                         repetition=request["repetition"],mode=mode["requested"],actual=mode["actual"],
                         status=row["status"],flags=row["flags"],source=mode["source"],task=request["id"],
                         attempt=mode.get("attempt"),receipt=mode.get("seq"),prior=len(mode.get("previous",[])),
                         device=attempts[0]["deviceId"] if len(attempts)==1 else None)
            try:
                need(not row.get("bindingConflicts"),"binding-conflict")
                need(len(attempts)==1,"no-unambiguous-attempt")
                outputs=admit(request,mode)
            except Invalid as error:
                context["unavailable"]=str(error)
                outputs=[]
            except (KeyError,AttributeError,TypeError,OverflowError,ValueError):
                context["unavailable"]="malformed-output"
                outputs=[]
            selected[key]=(context,request,outputs,plan)
    return selected


def admit(request,mode):
    result=mode.get("output")
    need(type(result) is dict and result.get("requested")==mode["requested"] and
         not result.get("error"),"missing-or-failed-mode")
    inputs,outputs=mode["inputs"],result.get("outputs")
    need(result.get("functional")!="not-run","mode-not-run")
    need(type(outputs) is list and outputs,"no-analysis-output")
    need(type(inputs) is list and type(outputs) is list and 0<len(inputs)==len(outputs)<=16
         and (not request.get("inputHashes") or inputs==request["inputHashes"]),"input-count-or-binding")
    need(request.get("paramsSha256")==sha(request["params"]),"request-parameters")
    for h,out in zip(inputs,outputs):
        need(digest(h) and out.get("inputSha256")==h and digest(out.get("pixelSha256")),"input-identity")
        need(digest(out.get("domainSha256")) and all(type(out.get(k)) is int and out[k]>0
             for k in ("width","height")),"unbound-domain")
        if "native" in request:
            need(request["native"]==[out["width"],out["height"]],"native-dimensions")
        need(out.get("state")=="done" and out.get("partial") is False and
             not any(out.get(k) for k in ("error","runError","readErrors","exportError",
                  "errorReportError","nonFiniteScore")),"incomplete-output")
        need(out.get("parameterMatch",True) is True and isinstance(out.get("params"),dict) and
             out["operation"]==request["operation"] and
             out["catalogOperation"]==request["catalogOperation"],"operation-or-parameters")
        need(all(out["params"].get(k)==v and k in out["params"] and json_equal(v,out["params"][k])
                 for k,v in request["params"].items()),"parameter-drift")
        # A missing model cannot be excused by the same recording bug on both stations.
        # Keep these unconditional cases aligned with browser/engine.mjs.
        if (out["operation"].startswith(("ai.","analysis.","m2.","jpeg.comprint","various.ocr","various.median"))
                or re.search("EfficientLoFTR|XFeat|ALIKED|LightGlue",str(out["params"].get("algorithm","")))):
            need(out.get("modelRequired") is True,"unverified-model")
        model=out.get("modelSha256")
        need(isinstance(out.get("modelRequired"),bool) and
             (digest(model) or not out["modelRequired"] and model is None),"unverified-model")
        if out["operation"] != "composite" and "modelIdentity" in out:
            standalone(out)
        if "comprintFingerprint" in out:
            comprint_observation(out)
        counters=out.get("providerExecutions")
        if counters is not None:
            need(type(counters) is dict and set(counters)<={"observed","webgpu","unknown","wasm"}
                 and all(type(v) is bool if k=="observed" else type(v) is int and 0<=v<=2**53-1
                         for k,v in counters.items()),"invalid-provider-counts")
        aux=out.get("auxiliarySha256")
        declared=request.get("auxiliaryHashes") or {}
        need((aux is None or digest(aux)) and (not declared or len(declared)==1 and
             list(declared.values())==[aux]),"unverified-auxiliary")
        need(not ({"database","reference","median"}&set(request.get("requires",[]))) or
             digest(aux),"missing-auxiliary")
        if "score" in out:
            need(type(out["score"]) in (int,float) and isfinite(out["score"]),"invalid-score")
        files=out.get("files")
        need(type(files) is list and 0<len(files)==out.get("fileCount")<=64 and
             all(type(f) is dict and f.get("exportIndex",i)==i and not f.get("readError") and not f.get("hashError")
                 and digest(f.get("hash")) and f.get("role") in ("scope","result","mask")
                 and type(f.get("ext")) is str for i,f in enumerate(files)),"incomplete-exports")
        if out["operation"] == "composite":
            # Keep historical returns and explain why they cannot be paired.
            composite(out)
        else:
            need(not any("noiseprintQuality" in f for f in files),"unexpected-noiseprint-quality")
        validate_d2prl(out)
        read_plane_regions(out)
        reading=detector(out)
        if reading:
            need(request["config"]=="ai.generation."+reading["method"],"detector-config-mismatch")
        auxiliary_values(out)
        localization_summary(out)
    return outputs


def difference(left,right):
    for key,reason in (("inputSha256","source-bytes"),("pixelSha256","decoded-input"),
                       ("auxiliarySha256","auxiliary"),("domainSha256","domain"),("width","width"),
                       ("height","height"),("operation","operation"),("catalogOperation","recipe"),
                       ("params","effective-parameters"),("modelRequired","model-contract"),
                       ("modelSha256","model"),("fileCount","export-count")):
        if not json_equal(left.get(key),right.get(key)):
            return reason
    return None
