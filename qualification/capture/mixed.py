"""A single deadline, journal tree and field return for page jobs and isolated UI observers."""
from __future__ import annotations

from copy import deepcopy
from pathlib import Path

from lab.codec import ROOT,fields,file_sha,load,need,sha
from lab.suite import SAFE
from port import design
from port.program import local_page
from probes.observed import Observations,prepare_observation
from probes.observed.driver import launch as observe
from .station import Collection,declaration

SCHEMA="sherloq.recording-program/1"


def packaged(name):
    need(isinstance(name,str) and SAFE.fullmatch(name),"Use a named built-in suite")
    file=ROOT/"suites"/(name+".json")
    need(file.is_file() and not file.is_symlink() and file.stat().st_size<=1024**2,"Unknown built-in suite")
    return load(file)


def split(raw,args):
    fields(raw,("schema","name","page","observers"))
    need(raw["schema"]==SCHEMA and SAFE.fullmatch(raw["name"]) and isinstance(raw["observers"],list)
         and 1<=len(raw["observers"])<=24,"Invalid recording programme")
    base=packaged(raw["page"])
    need(base["schema"]=="sherloq.suite/1","A page suite must come first")
    sensors=[]
    for spec in raw["observers"]:
        fields(spec,("id","from","profile","after"))
        need(("from" in spec)!=("profile" in spec),"Use a named or inline observer")
        if "from" in spec:
            item=packaged(spec["from"])
            need(item["schema"]=="sherloq.observers/1" and len(item["steps"])==1
                 and not item.get("schedule") and not item["steps"][0].get("target"),
                 "Expected a single observer with no calendar override")
            profile=item["steps"][0]["profile"]
        else:
            profile=deepcopy(spec["profile"])
        if args.gpu_launch:
            profile["gpuLaunch"]=args.gpu_launch
        sensors.append(dict(id=spec["id"],profile=profile,after=spec.get("after",[])))
    return base,sensors


def isolated(state):
    return state.plan.profile.get("schema")=="sherloq.observer/1"


def launch(state,*args,**kwargs):
    return (observe if isolated(state) else local_page)(state,*args,**kwargs)


class Mixed(Collection):
    def __init__(self,root,raw,*,name,sensors,target=None,launch=launch,**kwargs):
        super().__init__(root,raw,launch=launch,**kwargs)
        need(len(self.steps)+len(sensors)<=64,"Split the programme into smaller series")
        observed=[]
        for item in sensors:
            key=item["id"]
            after=item["after"]
            need(isinstance(key,str) and SAFE.fullmatch(key) and key not in self.steps,
                 "Choose a unique local observer identifier")
            need(isinstance(after,list) and len(after)==len(set(after)) and set(after)<=set(self.steps),
                 "Invalid observer prerequisites")
            plan=prepare_observation(item["profile"],target,raw.get("schedule"),self.inventory)
            step=dict(id=key,plan=plan.fingerprint,jobs=len(plan.jobs),target=plan.profile["target"],
                      profile=plan.profile["name"],after=after,compareWith=None)
            self.plans[key]=plan
            self.steps[key]=step
            self.header["steps"].append(step)
            observed.append(key)
        total=sum(s["jobs"] for s in self.steps.values())
        need(total<=100000,"Split the recording into smaller series")
        self.header.update(name=name,total=total)
        self.header["collection"].update(observedSteps=observed,mixedDriver=file_sha(Path(__file__)),
                                         declaration=sha(declaration(self.plans)))
        self.header["id"]=sha({k:v for k,v in self.header.items() if k!="id"})

    def state(self,key):
        if self.plans[key].profile.get("schema")=="sherloq.observer/1":
            return Observations.state(self,key)
        return super().state(key)
