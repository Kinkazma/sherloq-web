"""Recheck compact, non-batch evidence against the exact requested interaction."""
from __future__ import annotations

from .codec import HEX, need, json_equal, number, fields
from .experiments import DIMENSIONS, TUTORIAL, GRADIENTS
from plans.catalog import ARCHIVE_TOOLS as TOOLS

LESSON = ["1","2","3","4.1","4.2","5.1","5.2","6.1","6.2"]


def _digest(value):
    return isinstance(value,str) and HEX.fullmatch(value) is not None


def _true(r,*keys):
    need(all(r.get(k) is True for k in keys),"Missing positive scenario measurements")


def _shape(r,shape):
    need(json_equal([r.get("width"),r.get("height")],list(shape)),"Wrong scenario dimensions")


def _near(x,y):
    return abs(number(x,"observed size")-number(y,"expected size"))<=1


def _sizes(a,b):
    return isinstance(a,list) and len(a)==len(b)==2 and all(_near(x,y) for x,y in zip(a,b))


def _studio(row,s,inputs):
    need(isinstance(s,dict) and s.get("schema")=="sherloq.studio/1" and
         s.get("driver")=="synthetic-dom" and s.get("trusted") is False and
         s.get("scenario")==row["params"]["scenario"] and [s.get("sourceSha256")]==inputs,
         "Wrong UI driver or input")
    _true(s,"passed","closed")
    if s["scenario"]=="tutorial-ela":
        _shape(s,[5284,3523])
        need((inputs[0],s.get("originalSha256"),s.get("outlinesSha256"))==TUTORIAL and
             s.get("steps")==LESSON and json_equal(s.get("runClicks"),1) and s.get("comparisons")==3,
             "Incomplete tutorial or wrong lesson")
        _true(s,"painted","settingsMatched","maskToggled","completed")
        return
    _true(s,"sourceStable")
    _shape(s,DIMENSIONS[row["sizeMP"]])
    if s["scenario"]=="experimental":
        _true(s,"initialOff","enabled","available","finalOff","removed","restored")
        need(s.get("operation")=="ela.bitrate" and row["sizeMP"]==1,"Unexpected experimental tool")
        number(s.get("draws"),"experimental draws",1,integer=True)
        c=s.get("recompression")
        fields(c,("before","during","after","enabledChoices"),"experimental menu")
        need(c.get("before") is False and c.get("during") is True and c.get("after") is False,
             "Experimental setting did not follow the preference")
        number(c.get("enabledChoices"),"experimental methods",2,integer=True)
        return
    if s["scenario"]=="resize":
        need(_sizes(s.get("minimum"),[300,220]) and _sizes(s.get("grown"),[350,270]) and
             _sizes(s.get("restored"),s["grown"]) and number(s.get("availableWidth"),"workspace")>350 and
             _near(s.get("maximumWidth"),s["availableWidth"]) and s.get("samples")==1_000_000,
             "Resize boundary or restoration not observed")
        _true(s,"contentStable","tabsLocked")
        return
    need(s["scenario"]=="pca-3d" and s.get("renderer") in ("webgl2","canvas2d") and s.get("faces")==6 and
         s.get("varianceTerms")==3 and s.get("total")==s["width"]*s["height"] and
         number(s.get("rotationDelta"),"3D rotation")>1 and number(s.get("returnDelta"),"2D return")<1e-5,
         "PCA rotation unobserved")
    _true(s,"returnedTo2D")
    for field,n in (("drawCounts",3),("canvas",2)):
        values=s.get(field)
        need(isinstance(values,list) and len(values)==n and
             all(type(v) is int and 0<v<=s["total"] for v in values),"Missing 3D drawing measurements")


def _method(m,i,gradient=None):
    fields(m,("slot","jsonSha256","replaySha256","pngSha256","pixelSha256")+
           (("recipe",) if gradient else ()),"archive method")
    if gradient:
        recipe=m.get("recipe")
        fields(recipe,("operation","requestedBackend","params","effectiveParams","observedBackend"),"recipe record")
        need(recipe.get("operation")==TOOLS[i] and recipe.get("requestedBackend")=="cpu" and
             recipe.get("observedBackend") in (None,"cpu","webgpu","hybrid","mixed","wasm","unknown") and
             isinstance(recipe.get("params"),dict) and json_equal(recipe["params"],recipe.get("effectiveParams")),
             "Wrong effective archive recipe")
        if i==4:
            need(json_equal(recipe["params"],{"removed":1}),"Requested a different bit operation")
        if i==3:
            need(recipe["params"].get("method")==gradient,"Different effective gradient")
    need(isinstance(m,dict) and json_equal(m.get("slot"),i) and
         all(_digest(m.get(k)) for k in ("jsonSha256","replaySha256")) and
         all(k in m and (m[k] is None if i==1 else _digest(m[k])) for k in ("pngSha256","pixelSha256")),
         "Missing or invalid archive method proof")


def _archive(row,mode,inputs):
    a=mode.get("archive")
    p=row["params"]
    combined=p["scenario"]=="combined"
    sizes=[1,10,30] if combined else [row["sizeMP"]]
    total=len(sizes)*5
    schema="sherloq.archive-batch/1" if combined else "sherloq.archive-check/1"
    need(mode.get("backend")=="cpu" and isinstance(a,dict) and a.get("schema")==schema and
         a.get("scenario")==p["scenario"] and a.get("gradient")==p["gradient"] in GRADIENTS and
         a.get("tools")==TOOLS and len(inputs)==len(sizes) and
         (not combined or row["sizeMP"]==41 and json_equal(a.get("sizes"),sizes) and p.get("sizes")==sizes),
         "Wrong archive input, configuration or gradient")
    _true(a,"complete")
    raw=("width","height","native","inputSha256","sourcePixelSha256")
    fields(a,("schema","scenario","gradient","tools","initial","ticks","complete","records")+
           (("sizes","frames") if combined else raw),"archive")
    runs=mode.get("lifecycle",{}).get("runs",[])
    need([(r.get("operation"),r.get("status")) for r in runs]==[(k,"done") for k in TOOLS for _ in sizes]
         and json_equal(a.get("initial"),list(range(total))) and
         json_equal(a.get("ticks"),list(range(1,total+1))),"Contradictory method lifecycle")
    pixels={}
    def remember(image,size,key="pngSha256",digest="pixelSha256"):
        data=image[key]
        if data is not None:
            value=(size,image[digest])
            need(pixels.setdefault(data,value)==value,"Conflicting encoded and pixel digests")
    def ordered(obj,keys):
        if not combined:
            return [obj]
        result=obj.get("frames")
        need(isinstance(result,list) and len(result)==3,"Missing images in multi-size archive")
        for idx,r in enumerate(result):
            fields(r,("index",*keys),"archive frame")
            need(json_equal(r.get("index"),idx),"Wrong archive image order")
        return result
    frames=ordered(a,raw)
    slots=list(range(5))
    json_files=set()
    for frame,size,digest in zip(frames,sizes,inputs):
        _shape(frame,DIMENSIONS[size])
        need(frame.get("inputSha256")==digest and _digest(frame.get("sourcePixelSha256")) and
             isinstance(frame.get("native"),list) and len(frame["native"])==5,"Incomplete archive method list")
        remember(frame,size,"inputSha256","sourcePixelSha256")
        for i,m in enumerate(frame["native"]):
            _method(m,i,p["gradient"])
            remember(m,size)
            json_files.update((m["jsonSha256"],m["replaySha256"]))
    need(len(json_files)==total*2,"Duplicate JSON or replay payload")
    targets={"combined":[-1],"grouped":[-1],"isolated":slots,"both":[-1,*slots]}[p["scenario"]]
    records=a.get("records")
    need(isinstance(records,list) and len(records)==len(targets),"Missing archive")
    elapsed=sum(number(mode.get(k),k) for k in ("importMs","batchMs"))
    converted=("sourceSha256","documentSha256","documentPixelSha256","methods")
    for r,slot in zip(records,targets):
        fields(r,("slot","entries","bytes","expandedBytes","crcVerified","hashedFiles","pngCount","pdfPages",
                  "pdfMethods","sha256","manifestSha256","pdfSha256","cleanup","exportMs","verifyMs")+
               (("pdfStudies","frames") if combined else converted),"ZIP receipt")
        selected=slots if slot==-1 else [slot]
        n=len(selected)
        png=(2+n-int(1 in selected))*len(sizes)
        entries=2+2*n*len(sizes)+png
        need(json_equal(r.get("slot"),slot) and all(r.get(k)==entries for k in ("entries","crcVerified","hashedFiles"))
             and r.get("pngCount")==png and json_equal(r.get("pdfMethods"),n) and
             (not combined or r.get("pdfStudies")==3) and
             all(_digest(r.get(k)) for k in ("sha256","manifestSha256","pdfSha256")),"Incomplete ZIP or PDF")
        _true(r,"cleanup")
        for k,low,high in (("pdfPages",1,8),("bytes",22+79*entries,2**30),("expandedBytes",entries,2**30)):
            number(r.get(k),k,low,high,integer=True)
        for frame,target,size in zip(frames,ordered(r,converted),sizes):
            need(_digest(target.get("documentSha256")) and target.get("sourceSha256")==frame["inputSha256"] and
                 target.get("documentPixelSha256")==frame["sourcePixelSha256"] and
                 isinstance(target.get("methods"),list) and len(target["methods"])==n,"Wrong image or archive mapping")
            remember(target,size,"documentSha256","documentPixelSha256")
            for i,m in zip(selected,target["methods"]):
                _method(m,i)
                remember(m,size)
                need(all(frame["native"][i][k]==m[k] for k in ("jsonSha256","replaySha256","pixelSha256")),
                     "Archive payload changed")
        elapsed+=sum(number(r.get(k),k) for k in ("exportMs","verifyMs"))
    need(all(len({r[k] for r in records})==len(records) for k in ("sha256","manifestSha256","pdfSha256")),
         "Duplicate archives, reports or manifests")
    need(mode["elapsedMs"]+1>=elapsed,"Contradictory archive timings")


def _views(row,v,inputs,partial=False):
    need(isinstance(v,dict) and v.get("schema")=="sherloq.views/1" and v.get("driver")=="synthetic-dom"
         and v.get("trusted") is False and v.get("scenario")==row["params"]["scenario"] and
         [v.get("sourceSha256")]==inputs,"Incorrect view or source")
    _true(v,"closed","sourceStable")
    need(v.get("passed") is (not partial) and v.get("partial",False) is partial,
         "Contradictory view status")
    _shape(v,DIMENSIONS[row["sizeMP"]])
    if v["scenario"]=="trufor":
        _true(v,"reportStable","distinctSurfaces")
        draws=v.get("draws")
        requested=v.get("requested")
        missing=v.get("missing")
        need(isinstance(requested,list) and requested and requested==row["params"]["views"] and
             len(set(requested))==len(requested) and set(requested)<={"map","map_alternative","neuron333"} and
             isinstance(missing,list) and missing==[k for k in requested if k in missing] and
             bool(missing)==partial and len(missing)<len(requested) and
             v.get("observed")==[k for k in requested if k not in missing]
             and json_equal(v.get("runClicks"),0) and isinstance(draws,list) and len(draws)==len(v["observed"])
             and all(type(n) is int and n>0 for n in draws),"Partial or recomputed model views")
        return
    _true(v,"reportChanged","drawn","detailShown")
    if v["scenario"]=="ela-auto":
        _true(v,"tableMatched","parametersMatched")
        number(v.get("quality"),"estimated JPEG quality",1,100,integer=True)
        need(json_equal(v.get("estimates"),1) and v.get("calibration") in
             ("visibility-calibrated","no-calibratable-residual"),"Incomplete automatic ELA")
        return
    _true(v,"axisMatched","recipeMatched","locked")
    need(v["scenario"]=="ela-synthesis" and v.get("codec")=="jpeg" and v.get("levels")==99
         and type(v.get("cacheHit")) is bool and json_equal(v.get("nativeRequests"),0 if v["cacheHit"] else 99),
         "Incomplete JPEG synthesis")


def retired(s):
    return (isinstance(s,dict) and s.get("schema")=="sherloq.residence/1" and
            s.get("release") is True and s.get("dispose") is True and s.get("exportsReleased")==6)


def _residence(row,mode,inputs):
    from .oracles import checked_scope
    r=mode.get("residence")
    need(mode.get("backend")=="cpu" and retired(r) and len(inputs)==2 and
         r.get("driver")=="tool-client" and r.get("scenario")==row["params"]["scenario"]=="aba" and
         json_equal(r.get("order"),[0,1,0]) and json_equal(r.get("clients"),1) and
         json_equal(r.get("invalidations"),0) and row["params"]["sizes"]==[1,10,1],
         "Wrong client lifetime or order")
    _true(r,"sourceIntact","sameReturn","differentMiddle")
    loads=r.get("loads")
    life=mode.get("lifecycle",{})
    need(isinstance(loads,list) and len(loads)==3 and
         [(run.get("operation"),run.get("status")) for run in life.get("runs",[])]==[("colors.pca","done")]*3
         and {"before","load0","load1","load2","after","cleaned"}<=life.get("phases",{}).keys(),
         "Incomplete client history")
    elapsed=0
    config=dict(mode="distance",component=0,equalize=False,invert=False)
    for obs,index,size in zip(loads,r["order"],[1,10,1]):
        _shape(obs,DIMENSIONS[size])
        _true(obs,"priorResultAbsent","sourceStable")
        need(json_equal(obs.get("index"),index) and obs.get("sourceSha256")==inputs[index] and
             obs.get("backend")=="cpu" and _digest(obs.get("pngSha256")) and _digest(obs.get("pixelSha256"))
             and checked_scope(dict(operation="colors.pca",params=config,science=obs.get("science"))),
             "Mismatched or unchecked residence measurement")
        elapsed+=sum(number(obs.get(k),k) for k in ("loadMs","computeMs","exportMs"))
    need(loads[0]["pixelSha256"]==loads[2]["pixelSha256"]!=loads[1]["pixelSha256"] and
         loads[0]["pngSha256"]!=loads[1]["pngSha256"]!=loads[2]["pngSha256"] and
         mode["elapsedMs"]+1>=elapsed,"Non-repeatable output or impossible times")


def verify(row,mode,inputs):
    kind=row["kind"]
    required="auto" if kind in ("studio","views") else "cpu"
    need(mode.get("requested")==required and mode.get("actual")=="unknown" and
         mode.get("acceleration")=="unchecked" and mode.get("numerical")=="unchecked" and
         mode.get("outputs")==[] and not mode.get("cleanupError"),"Unexpected scenario assertions")
    number(mode.get("elapsedMs"),"scenario duration")
    if kind=="studio":
        return _studio(row,mode.get(kind),inputs)
    if kind=="views":
        return _views(row,mode.get(kind),inputs)
    if kind=="archive":
        return _archive(row,mode,inputs)
    if kind=="residence":
        return _residence(row,mode,inputs)
    need(False,"Unregistered scenario proof")
