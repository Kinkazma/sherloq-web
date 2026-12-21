"""Compile an exact, small incident replay. This module never starts a worker."""
from __future__ import annotations

from dataclasses import replace
from .codec import HEX, fields, need, sha
from .evidence import SUCCESSES
from .plan import Plan, compile_plan

REPLAY = "sherloq.replay/1"


def signature(request):
    """Stable across the new job ids, sensitive to every execution parameter."""
    return sha({k:v for k,v in request.items() if k != "id"})


def _problem(row):
    result = row.get("result") or {}
    return (result.get("status") not in (*SUCCESSES,"SKIPPED",None) or
            result.get("status") in ("PASSED_WITH_FALLBACK","PASSED_WITH_RECOVERY") or
            any(s.startswith("FAILED") for s in result.get("axes",{}).values()))


def select(doc, *, step=None, tasks=(), all_repeats=False):
    """Always recheck original evidence, including the other steps of a suite."""
    from .report import verify
    from .suite import BUNDLE, verify_bundle

    parent = doc["sha256"]
    if doc.get("schema")==BUNDLE:
        verify_bundle(doc)
        need(step and step in doc["reports"], "Choose one observed suite step with --step")
        doc = doc["reports"][step]
    else:
        need(step is None, "--step is reserved for suites")
        verify(doc)
    rows = doc["records"]
    ids = {r["request"]["id"] for r in rows}
    pairs = [p for k in ("elaPairs","pcaPairs") for p in doc["summary"].get(k,{}).get("pairs",[])]
    if tasks:
        selected=set(tasks)
        need(len(selected)==len(tasks) and selected<=ids, "Unknown or repeated task in this diagnostic")
    else:
        selected={r["request"]["id"] for r in rows if r["attempts"] and _problem(r)}
        for p in pairs:
            if p["status"] in ("FAILED_NUMERICAL","INCONCLUSIVE"):
                selected.add(p["base"])
    need(selected,"No completed incident found. Supply --task for an explicit control")
    requested=len(selected)
    if all_repeats:
        def key(row):
            return row["request"]["case"],row["request"]["sample"]
        group={key(r) for r in rows if r["request"]["id"] in selected}
        selected.update(r["request"]["id"] for r in rows if key(r) in group)
    # A presentation is evaluated only alongside its partner at the same size,
    # settings and repetition. Neither a shard nor a replay can split the pair.
    for p in pairs:
        if p["base"] in selected or p["equalized"] in selected:
            selected.update((p["base"],p["equalized"]))
    chosen=[r for r in rows if r["request"]["id"] in selected]
    need(all(r["request"]["runnable"] and r["request"]["modes"] for r in chosen),
         "Only local tasks with a selected mode are replayable")
    plan=doc["plan"]
    profile=plan["profile"]
    signatures=sorted(signature(r["request"]) for r in chosen)
    need(len(signatures)==len(set(signatures)), "Repeated request in source")
    origin=dict(source=parent, diagnostic=doc["sha256"], plan=plan["id"],
                basePlan=plan.get("replay",{}).get("basePlan",plan["id"]), step=step,
                tasksRequested=requested, sourceTasks=sha(sorted(selected)),
                devices=sorted({r["device"] for r in chosen if r["device"]}),
                requests=sha(signatures))
    receipt=dict(schema=REPLAY,profile=profile,origin=origin,signatures=signatures)
    return dict(receipt,sha256=sha(receipt))


def rebuild(raw, target=None, input_path=None, *, source=None, catalog=None, inventory=None):
    """Use the installed catalogue and original constraints. Never execute embedded rows."""
    fields(raw, ("schema","profile","origin","signatures","sha256"), "replay")
    need(raw["schema"]==REPLAY and sha({k:v for k,v in raw.items() if k!="sha256"})==raw["sha256"],
         "Replay file changed since preparation")
    profile,origin,signatures=raw["profile"],raw["origin"],raw["signatures"]
    fields(origin, ("source","diagnostic","plan","basePlan","step","tasksRequested","sourceTasks",
                    "devices","requests"), "replay provenance")
    need(profile.get("schema")=="sherloq.profile/1" and target in (None,profile["target"]),
         "Replay requires the original target and an ordinary profile")
    need(isinstance(signatures,list) and 1<=len(signatures)<=100000 and
         signatures==sorted(set(signatures)) and all(isinstance(s,str) and HEX.fullmatch(s) for s in signatures)
         and sha(signatures)==origin["requests"], "Invalid replay requests")
    need(all(isinstance(s,str) and HEX.fullmatch(s) for s in (
         origin["source"],origin["diagnostic"],origin["plan"],origin["basePlan"],origin["sourceTasks"],
         *origin["devices"])) and type(origin["tasksRequested"]) is int and
         1<=origin["tasksRequested"]<=len(signatures), "Invalid replay origin")
    original=compile_plan(profile,target,input_path,source=source,catalog=catalog,inventory=inventory)
    need(original.fingerprint==origin["basePlan"],
         "Reproduction requires the same build, harness, profile and input manifest")
    wanted=set(signatures)
    jobs=[j for j in original.jobs if signature(j.request()) in wanted]
    need(len(jobs)==len(wanted), "Request mismatch with the original profile")
    need(all(j.blocked() is None for j in jobs),
         "A replay cannot execute missing resources or unsupported tasks")
    if profile.get("elaPair"):
        seen={(j.affinity(),j.repetition) for j in jobs}
        need(len(jobs)==2*len(seen), "Reproduction must include paired ELA settings")
    paired=[j for j in jobs if j.row.get("pcaPair")]
    need(len(paired)==2*len({(j.affinity(),j.repetition) for j in paired}),
         "Reproduction must include paired PCA settings")
    header={k:v for k,v in original.header.items() if k!="id"}
    header.update(total=len(jobs),rowsSha256=sha([j.row for j in jobs]),replay=origin)
    header["id"]=sha(header)
    jobs=[replace(j,id=sha([header["id"],j.row["id"],j.row.get("sample"),j.repetition])) for j in jobs]
    return Plan(header,jobs)
