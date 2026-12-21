"""Receipt-side inventory of programmed gestures and their reported observations."""
from __future__ import annotations

import argparse
from collections import Counter
from pathlib import Path
import sys

from lab.codec import encode,json_equal,need,sha
from probes import fields,parameters
from . import fleet,inbox,packet,receive

SCHEMA="sherloq.received-gestures/1"
STAGES=("parameters","fields","controls")


def catalogue():
    decks={"fields":fields.recipes()[0],
           "controls":{v["tool"]+"--"+v["field"]:v for v in parameters.controls()[0].values()}}
    for recipe in parameters.recipes()[0].values():
        key=recipe["tool"]+"--"+recipe["field"]
        need(json_equal(decks["fields"].get(key),recipe),"Short and extended gesture catalogues differ")
    return decks


def observe(doc,number,decks):
    for step in (s for s in doc["stages"] if s in STAGES):
        for row in receive.rows(doc,stage=step):
            req=row["request"]
            group="controls" if step=="controls" else "fields"
            args=req["params"]
            key=args["tool"]+"--"+args["field"]
            scenario="parameter-"+(key if step=="fields" else args["tool"])
            current=decks[group].get(key)
            if not current or args.get("scenario")!=scenario or req["case"]!="interaction."+scenario:
                yield None
                continue
            exact=json_equal(current,{k:v for k,v in args.items() if k!="scenario"})
            ref=inbox.reference(doc,step,req["id"])
            modes={mode["attempt"]:mode for active in row["modes"] for mode in [*active.get("previous",[]),active]
                   if mode.get("attempt") and mode.get("output")}
            for attempt in row["attempts"]:
                identity=(doc["campaign"],step,req["id"],attempt["attempt"])
                mode=modes.get(attempt["attempt"],{})
                output=mode.get("output",{})
                gesture=output.get("witness",{}).get("measurement",{})
                bound=(gesture.get("schema")=="sherloq.panel-gesture/1" and gesture.get("scenario")==scenario
                       and not row.get("bindingConflicts"))
                after=next((point["values"] for point in reversed(gesture.get("facts",[]))
                            if point["step"]=="after"),{}) if bound else {}
                control=after.get("control") or {}
                values=dict(file=number,ref=ref,stage=step,currentRecipe=exact,reported=bool(gesture) and bound,
                    after=bool(after),readback=control.get("present") is True and "value" in control and
                        json_equal(control["value"],args["after"]),
                    hasResult=after.get("hasResult") is True)
                terminal=attempt.get("endSeq")
                # Identity of the end event avoids merging two contradictory histories
                # that happen to carry the same attempt id and result counters.
                head=doc["stages"][step]["events"][terminal-1]["sha256"] if terminal else None
                start=doc["stages"][step]["events"][attempt["sequence"]-1]["sha256"]
                yield identity,(group,key,start,head,values)


def merge(seen,entry):
    identity,value=entry
    prior=seen.get(identity)
    if prior:
        need(prior[:3]==value[:3] and (not prior[3] or not value[3] or prior[3]==value[3]),
             "Conflicting gesture history")
        if prior[3] or not value[3]:
            return
    seen[identity]=value


def inventory(sources):
    decks=catalogue()
    seen={}
    unknown=files=0
    for files,path in enumerate(inbox.discover(sources),1):
        for record in observe(packet.read(path),files,decks):
            if record is None:
                unknown+=1
                continue
            merge(seen,record)
    need(files,"No return supplied")
    rows={name:{key:[] for key in group} for name,group in decks.items()}
    for group,key,_,_,value in seen.values():
        rows[group][key].append(value)
    totals={}
    for group,items in rows.items():
        total=Counter(programmed=len(items),attempts=0,otherRecipeAttempts=0,started=0,reported=0,
                      after=0,readback=0,hasResult=0,readbackWithResult=0)
        for readings in items.values():
            current=[r for r in readings if r["currentRecipe"]]
            total.update(attempts=len(readings),otherRecipeAttempts=len(readings)-len(current),started=bool(current),
                         readbackWithResult=any(r["readback"] and r["hasResult"] for r in current))
            for key in ("reported","after","readback","hasResult"):
                total[key]+=any(r[key] for r in current)
        totals[group]=dict(total,unseen=total["programmed"]-total["started"])
    return packet.seal(dict(schema=SCHEMA,scope="parameters-fields-controls",productCalls=0,
             catalogue=sha(decks),files=files,unknownRows=unknown,attempts=len(seen),totals=totals,entries=rows))


def main(argv=None):
    cli=argparse.ArgumentParser(description=__doc__,allow_abbrev=False)
    cli.add_argument("sources",nargs="+",type=Path)
    mode=cli.add_mutually_exclusive_group()
    mode.add_argument("--list",action="store_true",help="Include the file positions and references for every key")
    mode.add_argument("--unseen",action="store_true",help="List defined gestures with no start for the same recipe")
    mode.add_argument("--tool",help="Include observations for one exact panel identifier")
    args=cli.parse_args(argv)
    try:
        doc=inventory(args.sources)
        if not args.list:
            items=doc.pop("entries")
            doc["inventory"]=doc.pop("sha256")
            if args.unseen:
                doc["unseen"]={k:[key for key,refs in rows.items() if not any(r["currentRecipe"] for r in refs)]
                               for k,rows in items.items()}
            if args.tool:
                doc["panel"]={k:{key:refs for key,refs in rows.items() if key.split("--")[0]==args.tool}
                              for k,rows in items.items()}
                need(any(doc["panel"].values()),"Unknown panel")
        print(encode(doc).decode())
        return 0
    except fleet.ERRORS:
        print(encode(dict(error="cannot-read-gestures",productCalls=0)).decode(),file=sys.stderr)
        return 1


if __name__=="__main__":
    sys.exit(main())
