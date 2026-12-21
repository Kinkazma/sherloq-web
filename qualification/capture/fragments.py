"""An out-of-contract response is neither a durable result nor a reason to discard the trace."""
from __future__ import annotations

import hashlib
import re
from lab.codec import HEX,encode

COUNTERS=("width","height","elapsedMs","inputMs","batchMs","importMs","ms","bytes","changedPixels",
          "maxAbs","mae","rmse","index","partial","hardwareGPU","mixed","actualCpuWork","actualGpuWork",
          "completedAfterAck","score","reportedFallback","backendFallback","archiveFallback","fileCount",
          "runCount","importErrors","workers","workerJobs","sourceReads","blocks","rowsPerBlock","gpuJobs",
          "gpuCalls","gpuRenderCalls","gpuForwardCalls","submissions","dispatches","calls","observed",
          "expected","attempted","exportCalls","saved","cancelled","complete","called","cleanup","errorCount",
          "entries","expandedBytes","exportMs","readMs","slot","aborted","blocked","closed","errors",
          "requests","seq","status","present","readbackMs","forwardedMs","budgetBytes","peakAccountedBytes")
CODES=("requested","operation","actual","functional","acceleration","phase","code","stage","state","reason",
       "status","numerical","backend","requestedByEngine","actualBackend","scope","role","ext","kind","step",
       "scenario","toolId","reported","requestedBackend","observedBackend","storage","layout")
HASHES=("inputSha256","pixelSha256","domainSha256","modelSha256","hash","sha256")
# Visit summaries before member listings, irrespective of how a peer ordered the object.
GROUPS=("error","issue","cause","runError","exportError","errorReportError","cleanupError","readErrors",
        "errors","importErrors","cleanupFailures","checkpoint","output","results","witness","measurement",
        "declaration","route","reported","kernel","receipt","signals","run","gpuExecution","gpu","provenance",
        "work","memory","timing","archive","tools","records","guard","trace","events","outputs","frames",
        "native","recipe","execution","providerExecutions","files","comparison","science")
TOKEN=re.compile(r"[a-zA-Z0-9_.:-]{1,80}")
SITE=re.compile(r"[a-zA-Z0-9_-][a-zA-Z0-9_.-]{0,68}\.m?js:\d{1,8}:\d{1,8}",re.ASCII)
MAX_BYTES=8192
MAX_ITEMS=16


def _scalar(key,value):
    if type(value) in (float,bool,int):
        return key in COUNTERS and abs(value)<=2**53
    if not isinstance(value,str):
        return False
    if key=="source":
        return value in ("usefulWork.actualBackend","metrics.actualBackend")
    if key=="site":
        return SITE.fullmatch(value)
    if key in HASHES:
        return HEX.fullmatch(value)
    return key in CODES and TOKEN.fullmatch(value)


def rejected(reason,payload):
    # The peer has already bounded the frame. Never copy free text, URLs, paths, bodies or stack strings.
    raw=encode(payload)
    remaining=MAX_BYTES-2
    omitted=dict(fields=0,items=0,limits=0)

    def keep(obj,depth,group):
        nonlocal remaining
        # Charge a comma even on the first entry. The parent pays for the child's delimiters.
        if depth>=12 or remaining<4:
            omitted["limits"]+=1
            return [] if type(obj) is list else {}
        if type(obj) is list:
            out=[]
            if len(obj)>MAX_ITEMS:
                omitted["items"]+=len(obj)-MAX_ITEMS
                if group=="events":
                    # Preserve script incidents even when many requests follow them.
                    incidents=[i for i,v in enumerate(obj) if type(v) is dict and v.get("kind")=="pageerror"]
                    indices=set(incidents[-MAX_ITEMS:])
                    for i in reversed(range(len(obj))):
                        if len(indices)==MAX_ITEMS:
                            break
                        indices.add(i)
                    obj=[obj[i] for i in sorted(indices)]
                else:
                    obj=obj[:MAX_ITEMS]
            for i,x in enumerate(obj):
                nested=type(x) is dict
                if not nested and not (group=="tools" and _scalar("toolId",x)):
                    omitted["items"]+=1
                    continue
                cost=3 if nested else len(encode(x))+1
                if remaining<cost:
                    omitted["limits"]+=1
                    omitted["items"]+=len(obj)-i
                    break
                remaining-=cost
                out.append(keep(x,depth+1,group) if nested else x)
            return out
        if type(obj) is not dict:
            omitted["limits"]+=1
            return None
        doc={}
        for k in sorted(k for k,v in obj.items() if _scalar(k,v)):
            cost=len(k)+4+len(encode(obj[k]))
            if remaining>=cost:
                remaining-=cost
                doc[k]=obj[k]
            else:
                omitted["limits"]+=1
        for k in GROUPS:
            if type(obj.get(k)) not in (dict,list):
                continue
            cost=len(k)+6
            if remaining<cost:
                omitted["limits"]+=1
                break
            remaining-=cost
            doc[k]=keep(obj[k],depth+1,k)
        omitted["fields"]+=len(obj)-len(doc)
        return doc
    reduced=keep(payload,0,None)
    return dict(reason=reason,bytes=len(raw),sha256=hashlib.sha256(raw).hexdigest(),
                projection=reduced,limited=any(omitted.values()),omitted=omitted)
