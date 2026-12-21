"""What has a runnable request? What has a specific check? No product results are used here."""
from __future__ import annotations

import argparse
from collections import Counter,defaultdict
from pathlib import Path
import sys

from lab.codec import ROOT, encode, file_sha, json_equal, load, need, sha
from lab.scenarios import TOOLS as ARCHIVE_TOOLS
from lab.suite import read_suite
from plans import catalog, coverage
from port.program import compile_program

KINDS={"proxy":"browser/proxy.mjs","views":"browser/views.mjs","studio":"browser/studio.mjs"}
EXTRA={"ela.energy":"ela.classic","ela.biomes":"ela.classic","m2.forgeryscope":"tampering.copyMove.sparse"}


def bindings(inventory):
    """Additional controls are grouped for reading only. A parent is not its child."""
    menu={t["id"]:t for t in inventory["tools"]}
    need(len(menu)==len(inventory["tools"]),"Duplicate tool entry")
    by_recipe={}
    for tool in menu.values():
        for key in tool["batch"]:
            need(key not in by_recipe,"Ambiguous tool mapping")
            by_recipe[key]=(tool["id"],"direct")
    for preset in inventory["batch"]:
        key=preset["id"]
        if key in by_recipe:
            continue
        extra="tampering.copyMove.sparse" if preset["effectiveOperation"]=="ai.clones.segmentation" else EXTRA.get(key)
        need(extra in menu,"Review the unbound recipe "+key)
        by_recipe[key]=(extra,"related")
    need(set(by_recipe)=={r["id"] for r in inventory["batch"]},"Missing recipe")
    return by_recipe


def ui_requests(plans):
    result=defaultdict(set)
    for plan in plans.values():
        for j in plan.jobs:
            row=j.row
            if row["kind"] not in KINDS:
                continue
            if row["kind"]=="proxy":
                task="gesture."+row["gesture"]["field"]
            else:
                task=row["params"]["scenario"]
            result[row["config"]].add(task)
    return {k:sorted(v) for k,v in sorted(result.items())}


def rows_for(key,rows):
    values=[r for r in rows if r["config"]==key]
    cells=Counter(r["scope"] for r in values)
    analysis=[r for r in values if r["scope"] not in ("external","gesture")]
    missing=Counter(r["blocker"] for r in analysis if r["blocker"])
    ready=len(analysis)-sum(missing.values())
    state=("external" if cells["external"] and not analysis else "absent" if not analysis else
           "need-input" if not ready else "mixed" if missing else "ready")
    return dict(state=state,analysis=len(analysis),admissibleInput=ready,blockedBy=dict(missing),
                scopes=dict(cells),operations=sorted({r["operation"] for r in analysis}),
                cases=[r["id"] for r in values])


def make():
    inventory=catalog.inventory()
    science=coverage.build()
    need(science["selectorsReviewed"],"Scientific selectors have changed and need review")
    assignments=bindings(inventory)
    header,plans=compile_program(read_suite("page-full"))
    ui=ui_requests(plans)
    rows=science["cases"]
    need({r["config"] for r in rows}<=set(assignments),"Unmatched configuration")
    recipes={}
    for preset in inventory["batch"]:
        key=preset["id"]
        parent,kind=assignments[key]
        recipes[key]=dict(name=preset["fr"],menu=parent,link=kind,experimental=bool(preset.get("experimental")),
                          **rows_for(key,rows))
    menu={}
    for entry in inventory["tools"]:
        key=entry["id"]
        direct=entry["batch"]
        related=[k for k,(t,kind) in assignments.items() if t==key and kind=="related"]
        states={recipes[c]["state"] for c in direct}
        if not direct:
            state="viewer" if entry["status"]=="viewer" else "absent"
        else:
            state=next(iter(states)) if len(states)==1 else "mixed"
        menu[key]=dict(name=entry["fr"],family=entry["family"],direct=direct,
                       related=related,state=state,panel=ui.get(key,[]))
    need(set(ui)<=set(menu),"Interface test not bound to a menu")
    operations=defaultdict(Counter)
    for r in rows:
        if r["scope"] not in ("gesture","external"):
            operations[r["operation"]][r["scope"]]+=1
    ops={k:dict(scopes=dict(v),best=next(t for t in ("property","measurement","review","outside","unregistered") if v[t]))
         for k,v in sorted(operations.items())}
    summary=dict(menu=len(menu),menuStates=dict(Counter(t["state"] for t in menu.values())),
                 dedicatedPanels=len(ui),absentPanels=len(menu)-len(ui),
                 panelPaths=sum(map(len,ui.values())),recipes=len(recipes),
                 recipeStates=dict(Counter(r["state"] for r in recipes.values())),
                 directRecipes=sum(v["link"]=="direct" for v in recipes.values()),
                 operations=len(ops),operationChecks=dict(Counter(v["best"] for v in ops.values())))
    data=dict(schema="sherloq.automation-scope/1",scope="page-full-and-catalogue",observationsUsed=0,
              inventory=sha(inventory),pageSelection=header["id"],review=science["selectorsSha256"],
              archiveTools=list(ARCHIVE_TOOLS),
              sources={k:file_sha(ROOT/k) for k in [*KINDS.values(),"browser/engine.mjs","plans/catalog.py",
                "browser/archives.mjs","lab/scenarios.py","port/program.py","plans/coverage.py",
                "plans/scenarios.json","lab/experiments.py","ledger/automation.py"]},
              summary=summary,menu=menu,recipes=recipes,operations=ops)
    return dict(data,sha256=sha(data))


def main():
    cli=argparse.ArgumentParser(description=__doc__,allow_abbrev=False)
    options=cli.add_mutually_exclusive_group()
    options.add_argument("--out",type=Path)
    options.add_argument("--check",type=Path)
    args=cli.parse_args()
    d=make()
    if args.check:
        need(json_equal(d,load(args.check)),"New requests or coverage changed")
    if args.out:
        with args.out.open("xb") as file:
            file.write(encode(d)+b"\n")
    print(encode(d["summary"]).decode())
    return int(any(d["summary"][k].get("absent",0) for k in ("recipeStates","menuStates")))


if __name__=="__main__":
    sys.exit(main())
