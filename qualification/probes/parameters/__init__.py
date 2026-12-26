"""One known parameter change per isolated workspace. Existing scheduler and receipt transport."""
from __future__ import annotations

from contextlib import contextmanager, ExitStack
from copy import deepcopy
from dataclasses import replace
from pathlib import Path
import re
import sys
import tempfile

from capture import selection as targeted
from capture.station import declaration
from lab.codec import HEX,ROOT,fields,file_sha,load,names,need,sha
from lab.plan import Plan
from lab.runtime import Clock,worker_env
from plans import catalog
from probes.observed import Observations
from probes.observed.driver import Instrument

HERE=Path(__file__).resolve().parent
PREFIX="parameter-"
MENU_NAME="observer-parameters"
STAGE="parameters"
SPECIAL="observer-controls"
CONTROL_STAGE="controls"


def recipes():
    source=load(HERE/"cases.json")
    fields(source,("schema","jpegSha256","cases"))
    need(source["schema"]=="sherloq.panel-gestures/1" and HEX.fullmatch(source["jpegSha256"])
         and isinstance(source["cases"],list) and source["cases"],"Invalid parameter cases")
    tools={t["id"] for t in catalog.inventory()["tools"]}
    cases={}
    for row in source["cases"]:
        fields(row,("tool","field","widget","before","after"))
        name=row["tool"]
        need(isinstance(name,str) and re.fullmatch(r"[a-z][a-zA-Z0-9.-]{0,62}",name) and name in tools
             and name not in ("original","file.similarity") and name not in cases and
             re.fullmatch(r"[a-zA-Z][a-zA-Z0-9_]{0,39}",row["field"]),"Invalid parameter identity")
        a,b=row["before"],row["after"]
        shape=row["widget"]
        need(type(a) is type(b) and a!=b and (
             shape=="checkbox" and type(a) is bool or
             shape=="number" and type(a) is int and max(abs(a),abs(b))<=5000 or
             shape=="select" and (type(a) is int and 0<=min(a,b)<=max(a,b)<1000 or
                                  isinstance(a,str) and all(re.fullmatch(r"[a-zA-Z0-9 ._-]{1,48}",s) for s in (a,b)))
             ),"Unexpected control or value")
        cases[name]=row
    return cases,source["jpegSha256"]


def controls():
    common,jpeg=recipes()
    source=load(HERE.parent/"controls/cases.json")
    fields(source,("schema","cases"))
    need(source["schema"]=="sherloq.panel-controls/1" and isinstance(source["cases"],list)
         and source["cases"],"Invalid control catalogue")
    tools={t["id"] for t in catalog.inventory()["tools"]}
    exact={"analysis.complete":("automatic-view","corroboration","ela-preview"),
           "analysis.clones":("automatic-relation","within","all"),
           "composite":("composite-stage","map","noise"),
           "jpeg.quality":("tool-recompression","jpeg","webp"),
           "ai.localization.adaifl":("tool-research-view","overlay","mask"),
           "ai.localization.focal":("tool-research-view","overlay","map")}
    layers={"ai.text.doctamper","jpeg.comprint","m2.rita","m2.catnet","m2.splicebuster","m2.trufor-mini2p",
            "m2.dinolizer","m2.dinolizer-mini"}
    detectors={"ai.generation."+i for i in ("dda","gapl","prl","community-forensics","bfree","spai")}
    cases={}
    for row in source["cases"]:
        fields(row,("tool","field","widget","before","after","attachments","experimental"))
        name=row["tool"]
        need(isinstance(name,str) and name in tools and name not in common and name not in cases,
             "Unknown or repeated panel")
        if name=="noise.prnu":
            photos=load(ROOT/"photos/inputs.json")
            hashes=[r["files"][0]["sha256"] for r in photos["samples"] if r["id"] in ("native-02","native-03")]
            need(row==dict(tool=name,field="training",widget="files",before=0,after=2,attachments=hashes)
                 and len(set(hashes))==2 and all(HEX.fullmatch(v) for v in hashes) and
                 type(row["before"]) is int and type(row["after"]) is int,"Unexpected attachments")
        else:
            need(name in layers|detectors|set(exact),"Unsupported panel")
            start="webgpu" if name in ("ai.generation.bfree","ai.generation.spai") else "auto"
            key,a,b=(("tool-backend",start,"cpu") if name in detectors else
                     ("tool-layer","current","alternative") if name in layers else exact[name])
            expected=dict(tool=name,field=key,widget="layer" if name in layers else "choice",before=a,after=b)
            if name in detectors or name in ("jpeg.quality","ai.text.doctamper"):
                expected["experimental"]=True
            need(row==expected and row.get("experimental",True) is True,"Unknown control transition")
        cases[name]=row
    need(set(cases)==layers|detectors|set(exact)|{"noise.prnu"},"Incomplete panel list")
    return cases,jpeg


def signature(base):
    files=(HERE/"__init__.py",HERE/"cases.json",HERE/"worker.mjs",HERE/"measure.mjs",
           HERE/"presentation.mjs",HERE/"requests.mjs",
           HERE.parent/"menus/context.mjs",HERE.parent/"controls/cases.json",HERE.parent/"controls/prnu.mjs")
    return sha(dict(observer=base,gesture={f.relative_to(ROOT).as_posix():file_sha(f) for f in files}))


@contextmanager
def launch(state,target,inputs,*,gpu_launch=None):
    spec=state.plan.profile
    need(inputs is None and state.plan.header["inputs"] is None and spec["name"]=="interface"
         and target==spec["target"] and target in ("chromium","firefox","webkit")
         and spec["limits"]["jobsPerSession"]==1 and all(k.startswith(PREFIX) for k in spec["scenarios"]),
         "Expected one isolated gesture")
    env=worker_env(None)
    env.update(SHERLOQ_PARAMETER="1",SHERLOQ_OBSERVE_UI="1")
    if gpu_launch:
        need(target=="chromium" and gpu_launch=="enabled","Invalid GPU setting")
        env["SHERLOQ_LAUNCH_GPU"]="enabled"
    with ExitStack() as stack:
        tmp=stack.enter_context(tempfile.TemporaryDirectory(dir=state.path,prefix=".work-"))
        env.update(TMPDIR=tmp,TEMP=tmp,TMP=tmp)
        if target=="firefox" and sys.platform=="darwin":
            env.setdefault("PLAYWRIGHT_BROWSERS_PATH",str(Path.home()/"Library/Caches/ms-playwright"))
            home=Path(tmp)/"home"
            for name in ("Downloads","Documents","Desktop","Music","Movies","Pictures",
                         "Library/Application Support","Library/Caches","Library/Preferences"):
                (home/name).mkdir(parents=True,exist_ok=True)
            env.update(HOME=str(home),CFFIXED_USER_HOME=str(home))
        process=Instrument(["node","probes/parameters/worker.mjs",target],env=env)
        stack.callback(process.close)
        process.bind(state)
        yield process


class Parameters(Observations):
    def __init__(self,root,raw,*,station=None,selection=None,positions=None,clock=Clock,launch=launch):
        special=(selection["origin"]["stage"]==CONTROL_STAGE if selection else raw.get("name")==SPECIAL)
        fine=(selection["origin"]["stage"]=="fields" if selection else raw.get("name")=="observer-fields")
        name,step=(SPECIAL,CONTROL_STAGE) if special else (MENU_NAME,STAGE)
        if fine:
            from probes import fields as grid
            name,step=grid.SUITE,grid.STAGE
            cases,jpeg=grid.recipes()
        else:
            cases,jpeg=controls() if special else recipes()
        # Borrow the isolated observer's profile checks, calendar and job construction.
        # Menu rows only serve as local templates. Replace every row before binding IDs.
        template=deepcopy(raw)
        need(raw.get("name")==("targeted" if selection else name)
             and len(template.get("steps",[]))==1,"Expected a standalone parameters suite")
        stage=template["steps"][0]
        need(stage["id"]==step and stage["profile"]["name"]=="interface" and not stage.get("useInputs"),
             "Unexpected parameters step")
        requested=names(stage["profile"]["scenarios"],"parameter scenarios",{PREFIX+t for t in cases})
        chosen=[cases[k.removeprefix(PREFIX)] for k in requested]
        stage["profile"]["scenarios"]=list(dict.fromkeys("menu-"+r["tool"] for r in chosen))
        super().__init__(root,template,station=station,positions=positions,clock=clock,launch=launch)
        self.raw=raw
        source=self.plans[step]
        need(source.profile["target"] in ("chromium","firefox","webkit") and
             source.profile["limits"]["jobsPerSession"]==1,"Use an isolated parameter runner")
        spec=deepcopy(source.profile)
        spec["scenarios"]=list(requested)
        spec["limits"].update(caseSeconds=180,contactSeconds=180)
        templates={j.row["params"]["scenario"]:j for j in source.jobs}
        ordered=[templates["menu-"+item["tool"]] for item in chosen]
        rows=[]
        for job,control,scenario in zip(ordered,chosen,requested,strict=True):
            need(job.row["params"]=={"scenario":"menu-"+control["tool"]} and job.modes==("auto",),
                 "Invalid parameter template")
            rows.append(dict(job.row,id="interaction."+scenario,config="ui."+scenario,operation="ui."+scenario,
                 params=dict(scenario=scenario,**control),fixture="jpeg-edit",sizeMP=1,
                 fixtureSource="synthetic",portableControl=True,jpegComponents=3,inputHashes=[jpeg]))
        header={k:v for k,v in source.header.items() if k!="id"}
        harness=signature(header["harness"])
        header.update(profile=spec,harness=grid.signature(harness) if fine else harness,
                      rowsSha256=sha(rows),total=len(rows))
        header["id"]=sha(header)
        jobs=[replace(job,id=sha([header["id"],row["id"],None,1]),row=row,budget=spec["limits"]["caseSeconds"])
              for job,row in zip(ordered,rows,strict=True)]
        self.plans[step]=Plan(header,jobs)
        self.steps[step].update(plan=header["id"],jobs=len(jobs))
        self.header["total"]=len(jobs)
        if selection:
            targeted.bind(self,selection)
        self.header["collection"].update(instrument="isolated-field" if fine else "isolated-control" if special else "isolated-parameter",
                                         declaration=sha(declaration(self.plans)))
        self.header["id"]=sha({k:v for k,v in self.header.items() if k!="id"})
