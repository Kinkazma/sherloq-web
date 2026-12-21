"""Recompile a receiver-selected subset from trusted recipes. No executable rows are imported."""
from copy import deepcopy
from dataclasses import replace

from lab.codec import HEX, fields, json_equal, need, sha
from lab.plan import Plan

SCHEMA="sherloq.targeted-run/1"


def key(request,variant=False):
    skip=("id","gpuLaunch") if variant else ("id",)
    return sha({k:v for k,v in request.items() if k not in skip})


def digest(data):
    return sha({k:v for k,v in data.items() if k!="sha256"})


def prepare(packet,stage,ids,*,candidate=False,paired=True):
    """Select explicit tasks in a verified packet. Include both partners when a paired property is requested."""
    from .packet import verify
    verify(packet)
    need(stage in packet["stages"],"Unknown source step")
    data=packet["stages"][stage]
    plan=data["manifest"]["plan"]
    selected=set(ids)
    requests=data["requests"]
    need(selected and len(selected)==len(ids) and selected<={r["id"] for r in requests},
         "Choose one or more distinct task identifiers from this step")
    def pair(r):
        if r.get("pcaPair"):
            return ("pca",r["variant"].removesuffix("-eq"),r["sizeMP"],r["sample"],r["repetition"])
        if r.get("elaPair"):
            return ("ela",r["variant"][:-1],r["sizeMP"],r["sample"],r["repetition"])
    if paired:
        links={pair(r) for r in requests if r["id"] in selected and pair(r)}
        selected.update(r["id"] for r in requests if pair(r) in links)
    picked=[r for r in requests if r["id"] in selected]
    origin=dict(packet=packet["sha256"],campaign=packet["campaign"],stage=stage,
                basePlan=plan.get("targeted",{}).get("basePlan",plan["id"]),
                plan=plan["id"],build=plan["build"],harness=plan["harness"],inputs=plan["inputs"],
                tasks=[r["id"] for r in picked],explicit=sorted(ids),profile=plan["profile"])
    doc=dict(schema=SCHEMA,origin=origin,candidate=candidate,
             signatures=[key(r,candidate) for r in picked])
    return dict(doc,sha256=sha(doc))


def suite(selection):
    fields(selection,("schema","sha256","candidate","origin","signatures"),"rerun")
    need(selection["schema"]==SCHEMA and digest(selection)==selection["sha256"] and
         type(selection["candidate"]) is bool,"Changed or invalid rerun")
    origin=selection["origin"]
    fields(origin,("packet","campaign","stage","plan","basePlan","build","harness","inputs","tasks","explicit","profile"))
    name=origin["stage"]
    from lab.suite import SAFE
    need(SAFE.fullmatch(name) and isinstance(origin["profile"],dict) and
         origin["profile"]["schema"] in ("sherloq.profile/1","sherloq.observer/1"),"Invalid rerun scope")
    sigs,ids=selection["signatures"],origin["tasks"]
    need(isinstance(sigs,list) and isinstance(ids,list) and 1<=len(sigs)<=100000 and
         len(sigs)==len(ids)==len(set(sigs))==len(set(ids)) and
         origin["explicit"] and sorted(set(origin["explicit"]))==origin["explicit"] and set(origin["explicit"])<=set(ids) and
         all(isinstance(s,str) and HEX.fullmatch(s) for s in
             (*ids,*sigs,origin["plan"],origin["basePlan"],origin["packet"],origin["harness"])),"Invalid task references")
    category="sherloq.observers/1" if origin["profile"]["schema"]=="sherloq.observer/1" else "sherloq.suite/1"
    profile=deepcopy(origin["profile"])
    if category=="sherloq.observers/1":
        profile.pop("limits",None)
        profile.pop("requirements",None)
    return dict(schema=category,name="targeted",steps=[dict(id=name,
            profile=profile,useInputs=origin["inputs"] is not None)])


def bind(program,selection):
    suite(selection)
    origin=selection["origin"]
    k=origin["stage"]
    need(list(program.steps)==[k],"Unexpected additional step")
    base=program.plans[k]
    candidate=selection["candidate"]
    need(base.header["inputs"]==origin["inputs"],"Changed input manifest")
    if not candidate:
        need(base.fingerprint==origin["basePlan"] and base.header["harness"]==origin["harness"]
             and json_equal(base.header["build"],origin["build"]),
             "A strict replay needs the original page driver and build. Prepare a candidate run for a changed edition")
    else:
        def fixed(profile):
            return {k:v for k,v in profile.items() if k not in ("target","gpuLaunch","schedule")}
        need(json_equal(fixed(base.profile),fixed(origin["profile"])),"The candidate changed the original settings")
    by_key={key(j.request(),candidate):j for j in base.jobs}
    sigs=selection["signatures"]
    need(len(by_key)==len(base.jobs) and all(s in by_key for s in sigs),
         "The selected inputs, recipes or effective settings are no longer available")
    chosen=[by_key[s] for s in sigs]
    need(all(j.blocked() is None for j in chosen),"Missing prerequisite for this targeted test")
    need([sha([origin["plan"],j.row["id"],j.row.get("sample"),j.repetition])
          for j in chosen]==origin["tasks"],"Task id changed")
    trace=dict(selection=selection["sha256"],packet=origin["packet"],sourcePlan=origin["plan"],
               basePlan=base.fingerprint,sourceCampaign=origin["campaign"],sourceStep=k,
               sourceTasks=origin["tasks"],explicit=origin["explicit"],candidate=candidate,signatures=sigs)
    header={k:v for k,v in base.header.items() if k!="id"}
    header.update(total=len(chosen),rowsSha256=sha([j.row for j in chosen]),targeted=trace)
    header["id"]=sha(header)
    jobs=[replace(j,id=sha([header["id"],j.row["id"],j.row.get("sample"),j.repetition])) for j in chosen]
    program.plans[k]=Plan(header,jobs)
    program.steps[k].update(plan=header["id"],jobs=len(jobs))
    program.header.update(total=len(jobs))


def verify_trace(plan,stage,rows):
    """Even without the source file, do not accept a mislabeled job or recipe."""
    trace=plan["targeted"]
    candidate=trace["candidate"]
    need(type(candidate) is bool and trace["sourceStep"]==stage and
         all(isinstance(s,str) and HEX.fullmatch(s) for s in (
             trace["sourcePlan"],trace["basePlan"],trace["packet"],trace["selection"])) and
         [key(r,candidate) for r in rows]==trace["signatures"] and
         [sha([trace["sourcePlan"],r["case"],r["sample"],r["repetition"]]) for r in rows]==trace["sourceTasks"],
         "Inconsistent targeted replay reference")
    if "explicit" in trace:
        need(trace["explicit"] and sorted(set(trace["explicit"]))==trace["explicit"] and
             set(trace["explicit"])<=set(trace["sourceTasks"]),"Inconsistent explicit task references")


def parent(child,source):
    """Bind the issued tasks and measurements to an independent returned source packet."""
    from .packet import verify
    verify(child)
    need(len(child["stages"])==1,"Expected a targeted return")
    stage,entry=next(iter(child["stages"].items()))
    plan=entry["manifest"]["plan"]
    t=plan.get("targeted")
    need(t and source["sha256"]==t["packet"] and source["campaign"]==t["sourceCampaign"] and
         stage in source["stages"],"Wrong parent return")
    requested=t.get("explicit",t["sourceTasks"])
    choice=prepare(source,stage,requested,candidate=t["candidate"])
    origin=choice["origin"]
    need(choice["sha256"]==t["selection"] and origin["tasks"]==t["sourceTasks"] and
         choice["signatures"]==t["signatures"] and t["sourcePlan"]==origin["plan"] and
         plan["inputs"]==origin["inputs"],"Targeted return does not match the source selection")
    def fixed(profile):
        return {k:v for k,v in profile.items() if k not in ("target","gpuLaunch","schedule")}
    need(json_equal(fixed(plan["profile"]),fixed(origin["profile"])),"Different test settings")
    if not t["candidate"]:
        need(t["basePlan"]==origin["basePlan"] and plan["harness"]==origin["harness"] and
             json_equal(plan["build"],origin["build"]) and json_equal(plan["profile"],origin["profile"]),
             "Strict replay changed an input")
    return dict(source=source["sha256"],selection=t["selection"],candidate=t["candidate"],
                explicit=len(requested),tasks=len(t["sourceTasks"]))
