"""Local UI transitions. The caller selects keys, never commands, selectors or values."""
from __future__ import annotations

from collections import defaultdict
from math import gcd
from pathlib import Path
import re

from lab.codec import ROOT, fields, file_sha, json_equal, load, need, sha
from lab.experiments import draw, lane, shuffled
from plans import catalog

HERE=Path(__file__).resolve().parent
STAGE="fields"
SUITE="observer-fields"
STEP=("field","widget","before","after")


def token(key):
    return (isinstance(key,str) and len(key)<=75 and "--" not in key and
            re.fullmatch(r"[a-zA-Z][a-zA-Z0-9_-]*(?:\.[a-zA-Z0-9_-]+)*",key) and
            not {"__proto__","constructor","prototype"}.intersection(key.split(".")))


def _number(x):
    return type(x) in (float,int) and abs(x)<2**53


def _check(row,main=False):
    fields(row,(*STEP,"tool","setup","experimental") if main else STEP)
    need(all(k in row for k in STEP) and token(row["field"]),"Invalid field transition")
    key,widget,a,b=(row[k] for k in STEP)
    need(not json_equal(a,b) and (key=="equalization")== (widget=="equalization") and (
         widget=="number" and (a is None or _number(a)) and _number(b) or
         widget=="checkbox" and type(a) is type(b) is bool or
         widget=="equalization" and (a,b) in (("none","histogram"),("histogram","none")) or
         widget=="select" and (_number(a) and _number(b) or all(isinstance(s,str) and
                              re.fullmatch(r"[a-zA-Z0-9 ._+:-]{1,100}",s) for s in (a,b)))),
         "Invalid field widget or values")


def validated(doc):
    fields(doc,("schema","cases","omitted"))
    need(doc.get("schema")=="sherloq.panel-fields/1" and isinstance(doc.get("cases"),list)
         and doc["cases"] and isinstance(doc.get("omitted"),list),"Invalid field catalogue")
    tools={t["id"] for t in catalog.inventory()["tools"]}-{"original","file.similarity"}
    seen=set()
    cases={}
    for bucket in ("cases","omitted"):
        for row in doc[bucket]:
            need(isinstance(row,dict) and token(row.get("tool")) and row["tool"] in tools and
                 token(row.get("field")),"Unknown panel or field")
            name=row["tool"]+"--"+row["field"]
            need(name not in seen and len("interaction.parameter-"+name)<=120,"Repeated or long field name")
            seen.add(name)
            if bucket=="omitted":
                fields(row,("tool","field","reason"))
                need(isinstance(row.get("reason"),str) and row["reason"].strip(),"Missing omission reason")
                continue
            _check(row,main=True)
            steps=row.get("setup",[])
            need(row.get("experimental",True) is True and isinstance(steps,list) and
                 ("setup" not in row or 1<=len(steps)<=4),"Invalid field preparation")
            for step in steps:
                _check(step)
            need(len({s["field"] for s in [*steps,row]})==len(steps)+1,"Repeated preparation step")
            cases[name]=row
    return cases


def recipes():
    from probes.parameters import recipes as short
    return validated(load(HERE/"cases.json")),short()[1]


def sample(cases,order,count):
    # Distribute adjacent fields of each panel over a ring. A coprime step
    # visits every position once. Even at wraparound, two keys for the same
    # panel are at least 'gap' places apart. Never discard an oversized panel.
    groups=defaultdict(list)
    for name,row in cases.items():
        groups[row["tool"]].append(name)
    n=len(cases)
    gap=n//max(map(len,groups.values()))
    while gcd(gap,n)!=1:
        gap-=1
    ring=[None]*n
    pos=0
    for tool in shuffled(groups,order,"field-panels"):
        for key in shuffled(groups[tool],order,"panel-fields"):
            ring[pos]=key
            pos=(pos+gap)%n
    return draw(ring,count,lane(order))


def signature(base):
    files=(HERE/"__init__.py",HERE/"cases.json",HERE/"recipes.mjs")
    return sha(dict(parameters=base,files={f.relative_to(ROOT).as_posix():file_sha(f) for f in files}))
