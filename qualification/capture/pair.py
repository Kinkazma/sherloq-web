"""Lay recorded facts alongside each other after transfer. No ranking or pass decision."""
from __future__ import annotations

from functools import cache
from lab.codec import HEX,need
from . import packet,selection
from .calls import DETECTOR,evidence
from .measures import reading,sessions
from .receive import compact,rows


def _pick(data,*keys):
    return {k:data[k] for k in keys if k in data}


def _context(doc,step):
    block=doc["stages"][step]
    plan=block["manifest"]["plan"]
    profile=plan["profile"]
    info=doc["plan"].get("collection",{})
    return dict(packet=doc["sha256"],campaign=doc["campaign"],station=info.get("station"),
                driver=info.get("driver"),stage=step,plan=plan["id"],harness=plan["harness"],
                build=plan["build"],browser=profile["target"],gpuLaunch=profile.get("gpuLaunch","default"),
                inputs=plan["inputs"],sessions=sessions(block))


def _products(output):
    values=[]
    for item in output.get("outputs",[]):
        image=_pick(item,"inputSha256","pixelSha256","width","height","operation","params","actual",
             "modelSha256","modelRequired","domainSha256","auxiliarySha256","score","clones","parameterMatch",
             "requestedByEngine","ms","mixed","receipt","partial","state",
             "error","science","files","photo","execution","providerExecutions")
        facts=evidence(item)
        if "detectorExecution" in facts:
            image["execution"]=facts.pop("detectorExecution")
        elif item.get("operation")==DETECTOR and "execution" in item:
            # Preserve the old scalar format without inventing a detector source.
            raw=item["execution"]
            image["execution"]=_fields(raw,flags="sessionReused",counts="sessionRuns")
            for key in ("loadMs","modelLoadMs","inferenceMs"):
                value=raw.get(key) if isinstance(raw,dict) else None
                if type(value) in (float,int) and 0<=value<2**53:
                    image["execution"][key]=value
        image.update(facts)
        values.append(image)
    return values


_DOWNLOADS=("quick","image","report","bits","tabs")
_UI_STATES="""original absent unavailable ambiguous loading no-input empty-attachment report-error panel-error
    source-unavailable return-missing home-missing manual links report result preparing busy idle close-pending"""
_MENU_STEPS="""start import source catalog settings enabled collapsed group menu selection panel file home back closed empty
    panel-watch panel-after-click panel-signal panel-end task-click panel-sample panel-failure"""
_DOWNLOAD_STEPS="start gradient planes format-png finish dispatch "+" ".join(
    k+suffix for k in _DOWNLOADS for suffix in ("","-menu","-dialog","-release","-png"))
_ERRORS="""fixture workspace not-local tool command command-changed binding click address deadline progress
    observe import setup dispose release prepare shelf wait dispatch begin result observations"""
_TRANSFER_ERRORS="preparation destination dispatch download-event browser-write directory-read readback delete"
_COMPARISON_STEPS="""start open panel attach attached normal-watch normal-sample normal ssim-select
    ssim-watch ssim-sample ssim ssim-unavailable close closed close-unavailable"""
_VIEWS="normal difference ssim butter"
_BATCH_STEPS="""start opened analyses cleared configured documents picker prepared none all confirmed
    results individual output reopened returned"""
_BATCH_ERRORS="""unavailable closed opening-error precondition occupied deselect presets method size
    chooser picker-target input source selection start no-output export"""


@cache
def _menu_scenarios():
    # A receiver may be reading a 67-panel run outside any mounted edition.
    # This pinned dictionary is the union of the two published vocabularies.
    from probes.menus.catalogue_dinolizer import historical
    return frozenset(prefix+row["id"] for row in historical()["tools"] for prefix in ("menu-","panel-")
                     if prefix=="menu-" or row["id"] not in ("original","file.similarity"))


def _fields(data,*,flags="",counts="",hashes="",**codes):
    """Only copy bounded values in the receipt vocabulary. Absence is not a zero."""
    if not isinstance(data,dict):
        return {}
    out={k:data[k] for k in flags.split() if type(data.get(k)) is bool}
    for k in counts.split():
        v=data.get(k)
        if type(v) is int and 0<=v<=2**53-1:
            out[k]=v
    for k in hashes.split():
        if isinstance(data.get(k),str) and HEX.fullmatch(data[k]):
            out[k]=data[k]
    for k,options in codes.items():
        if isinstance(data.get(k),str) and data[k] in (options.split() if isinstance(options,str) else options):
            out[k]=data[k]
    return out


def _http(guard,observed):
    # A cancelled request may also carry a status. Only a response event counts.
    trace=guard.get("trace") or {}
    if not isinstance(trace.get("events"),list):
        return
    responses=[]
    budget={"http":8,"manifest":6}
    omitted=_fields(trace.get("omitted"),counts="http manifest")
    for event in trace["events"]:
        if not isinstance(event,dict):
            continue
        kind,code=event.get("kind"),event.get("code")
        if type(code) is not int or not (kind=="http" and 400<=code<600 or kind=="manifest" and 200<=code<300):
            continue
        if not budget[kind]:
            omitted[kind]=omitted.get(kind,0)+1
            continue
        budget[kind]-=1
        responses.append(dict(code=code,**_fields(event,hashes="assetPathSha256")))
    observed["http"]=responses
    if omitted:
        observed["httpOmitted"]=omitted


def _panel(data):
    out=_fields(data,counts="documents",flags="""source original present same active owner loading preview
        error visible controller shadow selected bound sameImage preparation previewPending busy
        hasReport hasResult manual errorNotice""")
    if "controls" in data:
        out["controls"]=_fields(data["controls"],counts="total examined visible enabled links")
    if "report" in data:
        out["report"]=_fields(data["report"],flags="identified specified source error",counts="parameters",
            read="absent limit unreadable json",status="ok error failed cancelled partial unsupported",
            backend="cpu webgpu mixed auto wasm")
    return out


def _comparison_view(data):
    # The selector, the report and the product's declaration may differ.
    out=_fields(data,requested=_VIEWS,view=_VIEWS,signal="ownership publication error deadline",
                counts="changes attachmentEvents",flags="paired busy running preparing pending hasResult hasReport")
    report=data.get("report")
    if isinstance(report,dict):
        out["report"]=_fields(report,view=_VIEWS,operation="comparison.image",read="json absent limit unreadable",
            status="ok partial error failed unsupported cancelled",backend="cpu webgpu mixed wasm auto",
            source="source reference other",reference="source reference other",counts="references",
            flags="referenceBound reusedReference newTask identified error failedAttempt")
        if "reusedReference" in report and report["reusedReference"] is None:
            out["report"]["reusedReference"]=None
    route=data.get("route")
    if isinstance(route,dict):
        out["route"]=_fields(route,actual="cpu mixed webgpu unknown",flags="reportedFallback",
                            source="usefulWork.actualBackend metrics.actualBackend")
    for key,source,target in (("ms",data,out),("totalMs",report,out.get("report"))):
        value=source.get(key) if isinstance(source,dict) else None
        if type(value) in (float,int) and 0<=value<2**53:
            target[key]=value
    return out


def _comparison(data,observed,project):
    # Encoded files and the optional independent canvas read have distinct identities.
    observed.update(_fields(data,hashes="sourceSha256 referenceSha256",fixture="aligned-edit",
                            counts="seed width height",routeView="normal ssim"))
    pixels=data.get("pixels")
    if isinstance(pixels,dict):
        control=_fields(pixels,format="bitmap-canvas-srgb-rgba8")
        for role in ("source","reference"):
            if isinstance(pixels.get(role),dict):
                control[role]=_fields(pixels[role],signal="read unavailable shape error",
                    hashes="sha256",counts="bytes width height",
                    name="NotSupportedError InvalidStateError SecurityError TypeError RangeError other")
        observed["pixels"]=control
    project("panel","panel",lambda v:_fields(v,view=_VIEWS,counts="documents fields files ssim",
            flags="bound enabled multiple loading error hasReport"))
    project("attached","attached",lambda v:_fields(v,role="source reference other",counts="files events",
            flags="attached available"))
    for name in ("normal","ssim"):
        project(name,name,_comparison_view)
    project("closed","closed",lambda v:_fields(v,counts="documents",flags="closed local present original source"))


def _batch(project,export):
    """Keep preparation, observations during execution, and each return distinct."""
    def fields(steps,flags="",counts="",**codes):
        def read(v):
            return _fields(v,flags=flags,counts=counts,**codes)
        for step in steps.split():
            project(step,step,read)
    window="open shown current busy "
    recipe=window+"available chosen fast "
    selected="images selected excluded enabled "
    timed="busySeen indeterminate preparing panels text running oneTool oneImage "
    timings="elapsedMs progress updates "
    rows=window+"""sameStudy sameImage completed noSignal title whole resume expanded rowVisible
        view visible viewEnabled finished readyMessage incomplete """
    totals="page studies images runs errors failures "
    fields("start","french welcome available fresh","documents")
    fields("opened documents",window+"add live","page documents images runs progress")
    fields("analyses cleared configured",recipe,"page checked side")
    fields("picker","target hidden acceptsImage multiple")
    fields("prepared",window+timed+"match scopeReady review scopeExcluded scopeMissing native imported",
           timings+selected+"page documents errors files")
    fields("none all",window,selected+"page")
    fields("confirmed",recipe+"confirmed launch",selected+"page checked side")
    fields("results",rows+timed,totals+timings)
    fields("individual reopened",rows,totals)
    fields("output returned","closed active ready png same consistent different available","documents width height size")
    if export:
        fields("archive","ready pdf manifest source method linked opened png released",
               "calls prevented bytes entries expanded crc dispatches width height",
               stage="waiting prepare directory member manifest links png read")


def _interaction(witness):
    """Keep distinct moments side by side. Do not select among duplicate steps."""
    data=witness["measurement"]
    menu=data.get("schema")=="sherloq.menu-panel/1"
    comparison=data.get("schema")=="sherloq.comparison-pair/1"
    batch=next((k for k in ("batch-ui","batch-export") if data.get("schema")=="sherloq."+k+"/1"),None)
    if not batch and not menu and not comparison and not (data.get("schema")=="sherloq.exports-ui/1" and
                         (data.get("scenario")!="exports-ui" or "transfer" in data)):
        return None
    if batch:
        names=(batch,)
        steps=_BATCH_STEPS+(" archive" if batch=="batch-export" else "")
    elif comparison:
        names=("comparison-pair",)
        steps=_COMPARISON_STEPS
    elif menu:
        names=_menu_scenarios()
        steps=_MENU_STEPS+" "+" ".join(s+"-click" for s in _MENU_STEPS.split())
    else:
        names=tuple("download-"+k for k in _DOWNLOADS)
        steps=_DOWNLOAD_STEPS
    reasons=_ERRORS+" open attach watch viewControl closing close cleanup" if comparison else _ERRORS
    if batch:
        reasons+=" "+_BATCH_ERRORS
    observed=_fields(data,scenario=names,step=steps,status="passed finished excluded failed",
                     reason=reasons,state=_UI_STATES)
    facts=data.get("facts")
    facts=facts if isinstance(facts,list) else []
    groups={}
    for entry in facts[:180]:
        if isinstance(entry,dict) and isinstance(entry.get("step"),str) and len(entry["step"])<=60 and isinstance(entry.get("values"),dict):
            groups.setdefault(entry["step"],[]).append(entry["values"])
    def project(step,key,reader):
        values=groups.get(step,[])
        if len(values)==1 and len(facts)<=180:
            observed[key]=reader(values[0])
        elif values:
            observed["factsLimited"]=True
    if len(facts)>180:
        observed["factsLimited"]=True
    if batch:
        if observed.get("scenario")==batch:
            _batch(project,batch=="batch-export")
        else:
            observed["factsLimited"]=True
    elif comparison:
        _comparison(data,observed,project)
    elif menu:
        project("menu","menu",lambda v:_fields(v,counts="count canonical shortcuts",
                flags="favorite experimental enabled settings toggle open visible available"))
        for step in ("panel","back"):
            project(step,step,_panel)
        follow=data.get("follow")
        if isinstance(follow,dict):
            visible=_fields(follow,flags="clicked bound hasReport hasResult failedAttempt",
                stop="binding attachment command-changed command-unavailable error output idle deadline")
            ms=follow.get("ms")
            if type(ms) in (float,int) and 0<=ms<2**53:
                visible["ms"]=ms
            observed["follow"]=visible
        for step in ("home","closed","empty"):
            project(step,step,lambda v:_fields(v,counts="documents",dialog="none accepted dismissed error",
                    flags="source original present same active owner listener"))
    else:
        value=data.get("transfer")
        if isinstance(value,dict):
            transfer=_fields(value,key=" ".join(_DOWNLOADS),error=_TRANSFER_ERRORS,hashes="sha256",
                counts="attempts entries bytes diskBytes remaining",flags="received delivered deleted notificationError")
            ms=value.get("ms")
            if type(ms) in (float,int) and abs(ms)<2**53:
                transfer["ms"]=ms
            observed["transfer"]=transfer
        scenario=observed.get("scenario","")
        if scenario:
            project(scenario.removeprefix("download-"),"prepared",lambda v:_fields(v,hashes="sha256",
                counts="number bytes dispatches",flags="captured ready read listed expectedName mime automatic dialogClosed"))
        project("finish","finish",lambda v:_fields(v,counts="prepared retained cleanup prevented",
                flags="duplicate gradient planes"))
    guard=witness.get("guard") or {}
    _http(guard,observed)
    return observed


def _side(row):
    summary=compact(row)
    summary["attempts"]=[dict(attempt=a["attempt"],session=a["session"],rank=a["sessionRank"],
                phase=a["phase"],seconds=a["elapsed"],status=a["status"],error=a["error"],
                start=a["start"],end=a["end"],flags=a["flags"]) for a in row["attempts"]]
    for view,mode in zip(summary["modes"],row["modes"],strict=True):
        view.update(attempt=mode["attempt"],inputs=mode["inputs"],measures=reading(mode))
        output=mode["output"]
        view["reported"]=output is not None
        if output is None:
            continue
        view["images"]=_products(output)
        if "witness" in output:
            value=output["witness"]["measurement"]
            observed=_interaction(output["witness"])
            if observed is not None:
                # Do not keep a second, unrestricted copy of the UI trace from compact().
                view.update(guard=_fields(view.get("guard"),flags="closed",counts="errors blocked aborted requests"),
                            observed=observed,observedStep=observed.get("step"),issue=None,
                            observationCode=observed.get("reason") or observed.get("transfer",{}).get("error"))
            else:
                view["observed"]=_pick(value,"scenario","step","status","phase","issue","fault","reason",
                    "input","expected","imported","client","photo","sourceSha256","parameters","route","reported",
                    "work","gradient","segmentation","export","declaration")
        if "archive" in output:
            archive=output["archive"]
            view["archives"]=[_pick(t,"width","height","inputSha256","sourcePixelSha256","native")
                              for t in archive.get("frames",[archive])]
    return summary


def _index(doc,step):
    indexed={}
    for row in rows(doc,stage=step):
        # Only the issue id and Chromium launch policy may change inside a request.
        sig=selection.key(row["request"],True)
        need(sig not in indexed,"Ambiguous repeated recipe in the same step")
        indexed[sig]=row
    return indexed


def join(left,right,*,stages=None):
    """Bind the immediate replay to its source, or explicitly align two named independent steps."""
    if stages is None:
        relation=selection.parent(right,left)
        stage=next(iter(right["stages"]))
        trace=right["stages"][stage]["manifest"]["plan"]["targeted"]
        stages=(stage,stage)
    else:
        need(len(stages)==2 and all(stages),"Name the two steps to compare")
        packet.verify(left)
        packet.verify(right)
        relation=trace=None
    a,b=stages
    need(left["campaign"]!=right["campaign"] or a!=b,"Do not count snapshots of the same step twice")
    before=_index(left,a)
    after=_index(right,b)
    pairs=[]
    for sig,current in after.items():
        previous=before.get(sig)
        if previous is None:
            continue
        request=previous["request"]
        line=dict(recipe=sig,settings=_pick(request,"case","operation","config","variant","params",
                    "fixture","sizeMP","sample","inputHashes","modes","repetition"),
                  left=_side(previous),right=_side(current))
        if trace:
            need(request["id"]==trace["sourceTasks"][len(pairs)],"Replay aligned with the wrong source")
            if "explicit" in trace:
                line["explicit"]=request["id"] in trace["explicit"]
        pairs.append(line)
    if trace:
        need(len(pairs)==relation["tasks"]==len(after),"Replay with missing pairs")
    def missing(side,other):
        return [row["request"]["id"] for sig,row in side.items() if sig not in other]
    return dict(schema="sherloq.receipt-pairs/1",parent=relation,left=_context(left,a),right=_context(right,b),
        matched=len(pairs),leftOnly=missing(before,after),rightOnly=missing(after,before),pairs=pairs)
