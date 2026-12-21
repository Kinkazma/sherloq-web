"""Bounded projections of optional execution evidence after packet transfer."""
from __future__ import annotations

DETECTOR="ai.generation.detect"
_PROVIDERS=("webgpu","wasm","cpu","unknown")
_COUNTS=("dispatches","submissions","retries","workerReuses","reusedInputBytes")
_OMISSIONS=("cache-conflict","stage-count","stage-backend","stage-timing")


def _count(v):
    return type(v) is int and 0<=v<2**53


def _providers(raw):
    # browser/backend.mjs::calls emits the four provider totals together.
    # A missing receipt is different from any recorded zero counter.
    bad=dict(omitted="invalid-counts")
    if not isinstance(raw,dict) or not all(_count(raw.get(k)) for k in _PROVIDERS):
        return bad
    counts={k:raw[k] for k in (*_PROVIDERS,*_COUNTS) if k in raw}
    if not all(map(_count,counts.values())) or not 0<sum(raw[k] for k in _PROVIDERS)<2**53:
        return bad
    return counts


def _detector(raw):
    bad=dict(detectorOmitted="invalid-counts")
    if not isinstance(raw,dict):
        return bad
    if "detectorOmitted" in raw:
        why=raw["detectorOmitted"]
        return dict(detectorOmitted=why) if why in _OMISSIONS and len(raw)==1 else bad
    source,reused,n=raw.get("detectorSource"),raw.get("resultReused"),raw.get("sessionRuns")
    if not _count(n):
        return bad
    if source in ("image.reused","run.reused","cache.hit"):
        if reused is not True or n or any(k in raw for k in ("wasmOnlyRuns","webgpuWithWasmRuns")):
            return bad
        return dict(detectorSource=source,resultReused=True,sessionRuns=0)
    if source!="metrics.stages" or reused is not False or not 2<=n<=32:
        return bad
    cpu,gpu=raw.get("wasmOnlyRuns"),raw.get("webgpuWithWasmRuns")
    if not _count(cpu) or not _count(gpu) or cpu+gpu!=n:
        return bad
    result=dict(detectorSource=source,resultReused=False,sessionRuns=n,
                wasmOnlyRuns=cpu,webgpuWithWasmRuns=gpu)
    if type(raw.get("modelCacheHit")) is bool:
        result["modelCacheHit"]=raw["modelCacheHit"]
    ms=raw.get("inferenceMs")
    if type(ms) in (float,int) and 0<=ms<2**53:
        result["inferenceMs"]=ms
    return result


_ACTIVITY=("sessionCreates","sessionReuses","priorSessionReuses","workerCreates","workerReuses")


def _clones(operation,raw):
    """Keep unknown, zero and cached distinct. No execution route is inferred here."""
    invalid={"omitted":"invalid-counts"}
    if not isinstance(raw,dict) or not raw:
        return invalid
    if "resultReused" in raw:
        return {"resultReused":True} if raw.get("resultReused") is True and len(raw)==1 else invalid
    clean={}
    keys=("inferences","rawGrids","projectionReleasedSessionBytes")
    for k in (*keys,*_ACTIVITY):
        if k in raw:
            if not _count(raw[k]):
                return invalid
            clean[k]=raw[k]
    for k in ("batchAdapterReused","batchPipelineReused","batchModelReused"):
        if k in raw:
            if type(raw[k]) is not bool:
                return invalid
            clean[k]=raw[k]
    if any(k in raw for k in _ACTIVITY) or "batchModelReused" in raw or "onnxScope" in raw:
        if operation!="ai.clones.segmentation" or not all(k in raw for k in (*_ACTIVITY,"inferences")):
            return invalid
        creates,reuses,prior,opened,warm=(raw[k] for k in _ACTIVITY)
        n=raw["inferences"]
        if "onnxScope" in raw:
            if raw["onnxScope"]!="cpu-tail" or creates+reuses!=n or "batchModelReused" in raw:
                return invalid
            clean["onnxScope"]="cpu-tail"
        if (opened+warm!=n or creates+reuses not in (n,2*n) or prior>reuses
                or reuses>(2 if creates+reuses==2*n else 1)*warm):
            return invalid
        if "batchModelReused" in raw and (not n or
                (raw["batchModelReused"] and (not prior or creates)) or
                (not raw["batchModelReused"] and prior)):
            return invalid
    return clean or invalid


def evidence(item):
    """Keep provider calls separate from completed sessions permitting WASM."""
    declaration=item.get("declaration")
    signals=declaration.get("signals") if isinstance(declaration,dict) else None
    signals=signals if isinstance(signals,dict) else {}
    data={}
    op=item.get("operation")
    if op in ("ai.clones.segmentation","ai.clones.d2prl") and "cloneExecution" in signals:
        data["cloneExecution"]=_clones(op,signals["cloneExecution"])
    if "inferenceCallsByProvider" in signals:
        data["inferenceCallsByProvider"]=_providers(signals["inferenceCallsByProvider"])
    if item.get("operation")==DETECTOR:
        # Two locations for one observation, never add them. Historical
        # packets with no detector source cannot establish session reuse.
        facts=[_detector(v) for v in (item.get("execution"),signals.get("execution"))
               if isinstance(v,dict) and ("detectorSource" in v or "detectorOmitted" in v)]
        if facts:
            data["detectorExecution"]=facts[0] if facts[0]==facts[-1] else dict(detectorOmitted="conflict")
    return data


def paired(left,right):
    readings=[evidence(out) for out in (left,right)]
    expected={DETECTOR:"detectorExecution","ai.generation.spai":"inferenceCallsByProvider",
              "ai.generation.bfree":"inferenceCallsByProvider"}.get(left.get("operation"))
    return {key:[v.get(key) for v in readings] for key in ("inferenceCallsByProvider","detectorExecution","cloneExecution")
            if expected==key or any(key in v for v in readings)}
