"""Isolate every UI traversal. Group consecutive surface readings within one bounded family."""
from __future__ import annotations

from pathlib import Path
import re
from copy import deepcopy

from capture.station import Collection,SCHEMA,driver as recording_signature,declaration
from capture import selection as targeted
from lab import suite
from lab.calendar import Calendar
from lab.codec import ROOT,fields,file_sha,load,names,need,sha
from lab.journal import State
from lab.plan import Plan,Job,LIMITS,TARGETS,source_signature
from lab.runtime import Clock,Stop
from plans import catalog
from port import prepare,PANEL_HASH,documents
from .driver import launch
from .chart import SIZES,generate

HERE=Path(__file__).resolve().parent
PANEL_IDS=tuple(t["id"] for t in load(ROOT/"probes/menus/catalog-dinolizer.json")["tools"])
SCENARIOS={"lesson-2":"lesson","chrome-ui":"chrome-ui","jpeg-method":"secondary",
           **{"menu-"+key:"menu-panel" for key in PANEL_IDS},
           **{"panel-"+key:"menu-panel" for key in PANEL_IDS if key not in ("original","file.similarity")},
           **{"download-"+s:"exports-ui" for s in ("quick","image","bits","report","tabs")},
           "display-ui":"display-ui",
           "file-panels":"file-panels",
           "color-panels":"color-panels",
           "pca-layout":"pca-layout",
           "ela-radicalisation":"ela-radicalisation",
           "wp-frame":"wp-frame",
           "lesson-resume":"lesson-resume",
           "regions-session":"regions-session",
           "regions-handles":"regions-handles",
           "regions-multiple":"regions-multiple",
           "comparison-pair":"comparison",
           "clone-controls":"clones",
           "batch-resume":"batch-resume",
           "settings-ui":"settings-ui","exports-ui":"exports-ui","session-ui":"session-ui",
           "subimages":"secondary","open-ui":"open-ui","batch-ui":"batch-ui","batch-export":"batch-export"}


def signature(group,selected):
    paths=[HERE/n for n in ("__init__.py","driver.py","worker.mjs","download.mjs","activity.mjs","document-parts.mjs")]
    paths.append(ROOT/"port"/"sources.mjs")
    if group=="interface":
        paths+=[ROOT/"probes/menus/catalog-dinolizer.json",ROOT/"plans/catalog.json"]
        common={"dispatch","documents","document-batch","document-verify","menu-catalog","sampling","panel-view","flow"}
        if "batch-resume" in selected:
            common.update(("batch-resume-page","batch-resume-read"))
            paths.append(ROOT/"photos"/"inputs.json")
        paths+=[ROOT/"interaction"/(m+".mjs") for m in sorted(common.union(SCENARIOS.values()))]
    else:
        paths.append(HERE/"examine.mjs")
        if group=="gradients":
            paths.extend([HERE/"chart.py",ROOT/"science"/"outputs"/"gradients"/"gradients.mjs"])
    return sha(dict(source=source_signature(),probe={str(p.relative_to(ROOT).as_posix()):file_sha(p) for p in paths}))


def prepare_observation(raw,target,schedule,inventory,*,isolated=False,prior_download=False,prior_menu=False):
    fields(raw,("schema","name","target","schedule","gpuLaunch","scenarios","sizes","accelerated"))
    spec=deepcopy(raw)
    group=spec["name"]
    need(spec["schema"]=="sherloq.observer/1" and group in ("photos","gradients","interface"),"Unknown instrument")
    if schedule:
        need(not spec.get("schedule") or spec["schedule"]==schedule,"Conflicting recording windows")
        spec["schedule"]=schedule
    Calendar(spec.setdefault("schedule",{}))
    spec["target"]=target or spec.get("target","chromium")
    need(spec["target"] in TARGETS and spec.get("gpuLaunch","default") in ("default","enabled"),"Unknown browser")
    if spec.get("gpuLaunch")=="enabled":
        need(spec["target"]=="chromium","Enabled GPU launch needs Chromium")
    else:
        spec.pop("gpuLaunch",None)
    accelerator=spec.get("accelerated",False)
    need(type(accelerator) is bool and (not accelerator or group=="gradients"),"Unexpected acceleration request")
    need(("scenarios" not in spec or group=="interface") and ("sizes" not in spec or group=="gradients"),
         "Irrelevant observer setting")
    selected=spec.get("scenarios",[])
    rows=[]
    if group=="interface":
        need(not any(isinstance(s,str) and s.startswith("download-") for s in selected) or len(selected)==1,
             "Use one isolated download per observer")
        for name in names(selected,"UI scenarios",{*SCENARIOS,*documents.scenarios()}):
            if name.startswith(("menu-","panel-")):
                need(any(t["id"]==name.partition("-")[2] for t in inventory["tools"]),
                     "Tool absent from the selected edition")
            params=dict(scenario=name)
            if name=="batch-resume":
                photos=ROOT/"photos"/"inputs.json"
                need(file_sha(photos)==PANEL_HASH,"Unexpected native photographs")
                entries={s["id"]:s["files"][0]["sha256"] for s in load(photos)["samples"]}
                params["samples"]=["native-01","native-02"]
                params["hashes"]=[entries[key] for key in params["samples"]]
            rows.append((dict(id="interaction."+name,operation="ui."+name,config="ui."+name,
                              runnable=True,kind="interaction",fixture=name,fixtureSource="interface",
                              params=params,sizeMP=0),"auto"))
    elif group=="photos":
        p=prepare(load(ROOT/"suites/page-sample.json")["steps"][1]["profile"],target=spec["target"],photos=True)
        for job in p.jobs:
            rows.append((dict(job.row,id="surface."+job.row["id"]),"cpu"))
    else:
        sizes=spec["sizes"]
        need(isinstance(sizes,list) and sizes and all(type(i) is int and i in SIZES for i in sizes)
             and len(set(sizes))==len(sizes),"Choose distinct supported dimensions")
        cases=["detail.gradient-"+method+"-"+str(size)+"mp" for size in sizes for method in ("default","sobel")]
        p=prepare(dict(schema="sherloq.profile/1",name=group,select=dict(cases=cases)),target=spec["target"])
        for job in p.jobs:
            row=job.row
            size=row["sizeMP"]
            _,file_id,_=generate(size)
            modes=["cpu"]+(["accelerated"] if accelerator and row["gpu"] else [])
            for mode in modes:
                rows.append((dict(row,id="fronts."+row["id"]+"-"+mode,fixture="gradient-fronts",
                                  inputHashes=[file_id]),mode))
    need(rows,"Empty observer plan")
    # The observer's clock and routing policy are fixed and also bound by the driver hash.
    count=1 if group=="interface" or isolated else len(rows)
    need(count<=dict(interface=1,photos=8,gradients=9)[group],"Oversized instrument series")
    limits=dict(LIMITS,caseSeconds=360,contactSeconds=360,attempts=2,jobsPerSession=count,
                startupSeconds=60,minFreeMiB=2048,reserveSeconds=20)
    if group=="interface" and all(s.startswith("menu-") for s in selected) and not prior_menu:
        # Admission estimate only. A visit can exceed it, including an
        # automatically started operation. Following a result reserves more.
        limits.update(caseSeconds=60,contactSeconds=60)
    if group=="interface" and selected[0].startswith("download-") and not prior_download:
        limits["attempts"]=1
    if spec.get("gpuLaunch"):
        rows=[(dict(row,gpuLaunch=spec["gpuLaunch"]),mode) for row,mode in rows]
    profile=dict(spec,limits=limits,requirements={})
    header=dict(schema="sherloq.plan/1",profile=profile,inputs=PANEL_HASH if group=="photos" else None,
                harness=signature(group,selected),inventory=inventory["counts"],build=inventory["identity"],
                rowsSha256=sha([r for r,_ in rows]),total=len(rows))
    header["id"]=sha(header)
    jobs=[Job(sha([header["id"],row["id"],row.get("sample"),1]),row,1,(mode,),limits["caseSeconds"],())
          for row,mode in rows]
    need(len({j.id for j in jobs})==len(rows),"Duplicate observer")
    return Plan(header,jobs)


class Observations(Collection):
    def __init__(self,root,raw,*,station=None,selection=None,positions=None,clock=Clock,launch=launch):
        self.root=Path(root).resolve()
        need(not suite.enclosing(self.root),"Choose a separate campaign directory")
        fields(raw,("schema","name","steps","schedule"))
        need(not positions and raw["schema"]=="sherloq.observers/1" and isinstance(raw["steps"],list) and
             1<=len(raw["steps"])<=16 and suite.SAFE.fullmatch(raw["name"]),"Bad instrument programme")
        need(station is None or re.fullmatch("[a-f0-9]{32}",station),"Invalid station id")
        self.raw,self.clock,self.launch=raw,clock,launch
        self.stop=Stop(self.root)
        self.inventory=catalog.inventory()
        self.steps={}
        self.plans={}
        isolated=False
        if selection:
            targeted.suite(selection)
            # Candidate replays must keep the original session boundaries,
            # including the previous one-request observer edition.
            limits=selection["origin"]["profile"].get("limits",{})
            need(isinstance(limits,dict),"Invalid original limits")
            isolated=limits.get("jobsPerSession")==1
        for step in raw["steps"]:
            fields(step,("id","profile","target","useInputs"))
            name=step["id"]
            need(suite.SAFE.fullmatch(name) and name not in self.steps,"Invalid step id")
            plan=prepare_observation(step["profile"],step.get("target"),raw.get("schedule"),self.inventory,
                                     isolated=isolated,prior_download=bool(selection and limits.get("attempts")==2),
                                     prior_menu=bool(selection and limits.get("caseSeconds")==360))
            self.plans[name]=plan
            self.steps[name]=dict(id=name,plan=plan.fingerprint,jobs=len(plan.jobs),target=plan.profile["target"],
                                  profile=plan.profile["name"],after=[],compareWith=None)
        instrument="family-window" if any(p.profile["limits"]["jobsPerSession"]>1
                                          for p in self.plans.values()) else "isolated-window"
        self.header=dict(schema=suite.SUITE,name=raw["name"],steps=list(self.steps.values()),
                         total=sum(len(p.jobs) for p in self.plans.values()),
                         collection=dict(schema=SCHEMA,driver=recording_signature(),station=station,instrument=instrument))
        if selection:
            targeted.bind(self,selection)
        self.header["collection"]["declaration"]=sha(declaration(self.plans))
        self.header["id"]=sha(self.header)

    def state(self,key):
        path=self.root/"steps"/key
        need(path.resolve()==path and not (path/"pause").exists(),"Pause a recording at its root")
        plan=self.plans[key]
        jobs,shard=plan.shard(1,1)
        shard["parent"]=suite._parent(self.header,self.steps[key],self.reports,self.campaign)
        state=State(path,plan,shard,jobs,clock=self.clock.wall,
                    witness=self.reports[key]["summary"] if key in self.reports else None)
        state.outstanding=None
        return state
