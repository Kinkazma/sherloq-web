"""Translate user choices into ordinary suites. All execution choices are bound before the first page."""
from __future__ import annotations

from collections import Counter
from copy import deepcopy
from pathlib import Path
import re

from lab.codec import ROOT, json_equal, load, need
from lab.experiments import DENSE
from plans import catalog


def options(parser):
    parser.add_argument("--target", choices=("chromium","firefox","webkit","chrome"),
                        help="Replace the browser of every stage")
    parser.add_argument("--gpu-launch", choices=("default","enabled"),
                        help="Set the launch policy of every stage. Enabled is for Chromium only")
    parser.add_argument("--window", action="append", metavar="HH:MM-HH:MM",
                        help="Repeatable daily windows. For specific weekdays write the schedule in the suite")
    parser.add_argument("--timezone", help="IANA zone for windows, defaults to UTC")
    parser.add_argument("--not-before", help="ISO timestamp including UTC offset")
    parser.add_argument("--until", help="Exclusive ISO timestamp including UTC offset")
    parser.add_argument("--dense",choices=("separate","representative"),default="separate",
                        help="With page-full --sampling sample, substitute the extended preset on a copied region")


def schedule(args):
    need(args.window or not args.timezone, "Use --timezone with --window")
    result={}
    if args.window:
        items=[]
        for value in args.window:
            need(re.fullmatch(r"[0-9]{2}:[0-9]{2}-[0-9]{2}:[0-9]{2}",value),
                 "Use --window HH:MM-HH:MM")
            start,end=value.split("-")
            items.append(dict(start=start,end=end))
        result=dict(timezone="UTC" if args.timezone is None else args.timezone,windows=items)
    for k,v in (("notBefore",args.not_before),("until",args.until)):
        if v is not None:
            result[k]=v
    return result


def _profile(step):
    value=step["profile"]
    if isinstance(value,str):
        need(re.fullmatch("[a-z][a-z0-9_-]{0,59}",value),"Invalid packaged profile name")
        return load(ROOT/"profiles"/(value+".json"))
    return value


def configure(raw,args):
    raw=deepcopy(raw)
    if getattr(args, "without_catalogue", False):
        need(args.dense == "separate" and json_equal(raw,load(ROOT/"suites/page-full.json")),
             "The base slice requires the standard page-full suite without a dense override")
        raw["steps"] = [s for s in raw["steps"] if s["id"] != "catalogue"]
    if args.dense=="representative":
        need(args.sampling=="sample" and json_equal(raw,load(ROOT/"suites/page-full.json")),
             "The representative preset requires the standard page-full suite with --sampling sample")
        step,=[v for v in raw["steps"] if v["id"]=="catalogue"]
        select=step["profile"]=_profile(step)
        configs={r["config"] for r in catalog.cases()}
        need(set(DENSE)<=configs,"Incomplete clone catalogue")
        select["select"]["representativeDense"]=True
        # The compound preset still needs its own copy fixture. A rotating
        # catalogue row might otherwise pick an intact or repeated pattern.
        profile=dict(schema="sherloq.profile/1",name="dense-screen",target="chromium",
                     select=dict(families=["clones"],sizes=[1,10,30]),
                     rotation=dict(sampling="sample",seed=112),modes=["auto"],
                     requirements=dict(axes=["functional","cleanup"]),
                     limits=dict(caseSeconds=2400,startupSeconds=75,reserveSeconds=60,
                                 minFreeMiB=4096,attempts=2,jobsPerSession=1))
        raw["steps"].insert(raw["steps"].index(step),dict(id="dense",profile=profile,after=["admission"]))
    span=schedule(args)
    if span:
        need("schedule" not in raw or json_equal(raw["schedule"],span),
             "Use the existing suite calendar or a separate suite")
        raw["schedule"]=span
    for step in raw["steps"]:
        if args.target is not None:
            step["target"]=args.target
        if args.gpu_launch is not None:
            spec=step["profile"]=_profile(step)
            spec["gpuLaunch"]=args.gpu_launch
    return raw


def describe(preview,plans):
    for step in preview["steps"]:
        plan=plans[step["id"]]
        step["target"]=plan.profile["target"]
        step["gpuLaunch"]=plan.profile.get("gpuLaunch","default")
        step["calendar"]=plan.profile["schedule"]
        groups={}
        for job in plan.jobs:
            row=job.row
            # Keep native photographs separate from equally rounded synthetic sizes.
            size=("interface" if row.get("kind")=="interaction" and not row["sizeMP"]
                  else "native" if row.get("native") else "combined" if row["sizeMP"]==41
                  else str(row["sizeMP"])+"MP")
            counts=groups.setdefault(size,Counter())
            counts["selected"]+=1
            if job.blocked():
                counts[job.blocked()[1]]+=1
            else:
                counts["admissibleInputs"]+=1
            counts["plannedModes"]+=len(job.modes)
        step["bySize"]={size:dict(counts) for size,counts in groups.items()}
        if plan.profile["name"]=="dense-screen":
            selected={j.row["config"] for j in plan.jobs}
            need(selected=={"clone-19"} and all(j.row["variant"]=="default" for j in plan.jobs),
                 "Unexpected dense preset")
            step["deferredPresets"]=sorted(set(DENSE)-selected)
    return dict(preview,admissibleInputs=sum(j.blocked() is None for p in plans.values() for j in p.jobs))
