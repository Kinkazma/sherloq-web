"""One resumable command across profiles and local browser targets. No scheduler installation."""
from __future__ import annotations

from collections import Counter
import math
from pathlib import Path
import re
import time
from uuid import uuid4

from .calendar import Calendar
from .codec import ROOT, atomic, fields, load, names, need, save, sha
from .comparison import compare
from .journal import State, exclusive
from .plan import TARGETS, compile_plan
from .report import publish, snapshot, status, verify
from .runtime import Clock, Stop, worker
from .supervisor import Coordinator
from plans import catalog

SUITE = "sherloq.suite-plan/1"
BUNDLE = "sherloq.suite-diagnostic/1"
SAFE = re.compile("[a-z][a-z0-9_-]{0,59}")


def enclosing(path):
    """Prevent standalone writers from bypassing a suite's gates or pause marker."""
    for parent in path.resolve().parents:
        if parent.name == "steps" and (parent.parent / "plan.json").is_file():
            if load(parent.parent / "plan.json")["plan"].get("schema") == SUITE:
                return parent.parent
    return None


def read_suite(name):
    path = Path(name)
    if not path.exists() and SAFE.fullmatch(name):
        path = ROOT/"suites"/(name+".json")
    need(path.is_file() and path.stat().st_size <= 1024**2, "Suite missing or larger than 1 MiB")
    return load(path)


def prepare(raw, inputs=None, *, positions=None):
    """Steps can name a packaged profile or contain a complete inline profile."""
    fields(raw, ("schema","name","steps","schedule"), "suite")
    names([raw.get("name")], "suite name")
    need(raw.get("schema") == "sherloq.suite/1" and isinstance(raw.get("steps"), list)
         and 1 <= len(raw["steps"]) <= 64, "Use a suite with one to 64 steps")
    if "schedule" in raw:
        Calendar(raw["schedule"])
    plans, spec = {}, []
    used = False
    fields(positions or {},("slot","station","cycle","stride","seed","sampling"),"suite draw")
    matched=False
    count = 0
    inventory = catalog.inventory()
    rows = catalog.cases()
    from .plan import source_signature
    version = source_signature()
    for step in raw["steps"]:
        fields(step, ("id","profile","target","after","compareWith","useInputs","draw"), "suite step")
        key = step.get("id")
        need(isinstance(key,str) and SAFE.fullmatch(key) and key not in plans, "Use unique lowercase step ids")
        if "after" in step:
            names(step["after"], "predecessors", plans)
        other = step.get("compareWith")
        if other is not None:
            need(isinstance(other, str) and other in plans, "Compare only with an earlier step")
        if "target" in step:
            need(step["target"] in TARGETS, "Unknown suite target")
        profile = step.get("profile")
        if isinstance(profile,str):
            need(SAFE.fullmatch(profile), "Use packaged names or inline profile objects")
            profile = load(ROOT/"profiles"/(profile+".json"))
        need(isinstance(profile,dict), "Invalid suite profile")
        if "draw" in step or (positions and ("rotation" in profile or "families" in profile.get("select",{}))):
            from .experiments import options
            draw=step.get("draw",{})
            fields(draw,("slot","station","cycle","stride","seed","sampling","per_configuration"),"step draw")
            profile=options(profile, **{**draw,**(positions or {})})
            matched=True
        if "schedule" in raw:
            need(not profile.get("schedule") or profile["schedule"] == raw["schedule"],
                 "Conflicting schedule in the suite and profile")
            profile = dict(profile, schedule=raw["schedule"])
        use = step.get("useInputs",False)
        need(type(use) is bool and (not use or inputs), "Step requires --inputs")
        used |= use
        plan = compile_plan(profile, step.get("target"), inputs if use else None, source=version,
                            catalog=rows, inventory=inventory)
        plans[key]=plan
        count += len(plan.jobs)
        need(count <= 100000, "Split a suite above 100,000 jobs")
        spec.append(dict(id=key, plan=plan.fingerprint, jobs=len(plan.jobs), target=plan.profile["target"],
                         profile=plan.profile["name"], after=step.get("after",[]),compareWith=other))
    need(not inputs or used,"Supplied inputs require explicit useInputs in at least one step")
    need(not positions or matched,"No rotating step in this suite")
    header=dict(schema=SUITE, name=raw["name"],steps=spec,total=count)
    header["id"]=sha(header)
    return header, plans


def preview(header, plans, now=None):
    now = time.time() if now is None else now
    result=[]
    for step in header["steps"]:
        plan=plans[step["id"]]
        summary=plan.summary(*plan.shard(1,1),now=now)
        entry={**step,**{k:summary[k] for k in (
            "slot","admission","requirements","knownBlockers","plannedForWorker","maxComputeSeconds")}}
        if "rotation" in plan.profile:
            from .experiments import selection
            entry["experiments"]=selection(plan,plan.jobs)
        result.append(entry)
    return {"schema":SUITE, "id":header["id"], "name":header["name"],"steps":result,"total":header["total"]}


def _parent(header, step, reports, campaign):
    need(all(k in reports for k in step["after"]), "Missing prerequisite report")
    return {"suite": header["id"], "step": step["id"], "campaign": campaign,
            "prerequisites": {k: reports[k]["sha256"] for k in step["after"]}}


def summary(header, reports, campaign=None):
    checks, pairings = {}, {}
    failed=paused=infra=False
    accepted=finished=0
    states=Counter()
    session_ids, attempts = set(), set()
    for step in header["steps"]:
        key=step["id"]
        doc=reports.get(key)
        gated=[k for k in step["after"] if checks[k].get("exitCode") != 0]
        if doc:
            need(not gated, "Step ran without meeting its prerequisites")
            if campaign is None:
                campaign = doc["partition"].get("parent", {}).get("campaign")
            need(isinstance(campaign,str) and re.fullmatch(r"[a-f0-9]{32}",campaign),
                 "Missing suite execution identity")
            need(doc["plan"]["id"] == step["plan"] and doc["partition"]["total"] == 1 and
                 doc["partition"].get("parent") == _parent(header,step,reports,campaign) and
                 all(doc["plan"]["profile"][k] == step[label] for k, label in
                     (("name", "profile"), ("target", "target"))) and
                 doc["summary"]["selected"] == step["jobs"], "Unrelated suite output")
            unique = {s["session"] for s in doc["sessions"]}
            need(not session_ids.intersection(unique), "Browser session reused across steps")
            session_ids.update(unique)
            for record in doc["records"]:
                for a in record["attempts"]:
                    need(a["attempt"] not in attempts, "Attempt reused across steps")
                    attempts.add(a["attempt"])
            data=doc["summary"]
            code=data["exitCode"]
            checks[key]={k:data[k] for k in ("exitCode","finished","accepted","pending","byStatus","reason")}
            states.update(data["byStatus"])
            accepted+=data["accepted"]
            finished+=data["finished"]
            infra |= code==1
            failed |= code==2
            paused |= code==3
            other=step["compareWith"]
            if other:
                if (data["pending"] or other not in reports or reports[other]["summary"]["pending"]
                        or checks[other].get("exitCode") == 3):
                    pairings[key]=dict(baseline=other, state="pending", paired=0, issues={}, exitCode=3)
                    if code == 0:
                        checks[key].update(exitCode=3,reason="comparison-pending")
                    paused=True
                else:
                    differences=compare(reports[other],doc)
                    pairings[key]=dict(baseline=other,state="complete",**differences["summary"])
                    if differences["summary"]["exitCode"] != 0 or checks[other]["exitCode"]:
                        if code == 0:
                            checks[key].update(exitCode=2,reason="comparison-failed" if
                                               differences["summary"]["exitCode"] else "comparison-source-failed")
                        failed=True
        else:
            checks[key]=dict(reason="prerequisite" if gated else "pending", blockedBy=gated)
            states["BLOCKED" if gated else "PENDING"]+=step["jobs"]
            paused=True
    code=1 if infra else 2 if failed else 3 if paused else 0
    return dict(plan=header["id"], campaign=campaign, selected=header["total"],finished=finished,accepted=accepted,
                pending=header["total"]-finished,byStatus=dict(states),steps=checks,
                comparisons=pairings,exitCode=code)


def bundle(header, reports, campaign=None):
    data = {"schema":BUNDLE,"plan":header,"reports":reports,
            "summary":summary(header,reports,campaign),"outputRetained":False}
    data["sha256"]=sha(data)
    return data


def verify_bundle(data):
    need(data["schema"]==BUNDLE and data["outputRetained"] is False, "Unknown suite result")
    header=data["plan"]
    need(header["schema"]==SUITE and sha({k:v for k,v in header.items() if k!="id"})==header["id"],
         "Suite identity mismatch")
    ids=[s["id"] for s in header["steps"]]
    need(ids and len(set(ids))==len(ids) and set(data["reports"])<=set(ids) and
         sum(s["jobs"] for s in header["steps"])==header["total"],"Invalid suite step list")
    for i, step in enumerate(header["steps"]):
        need(SAFE.fullmatch(step["id"]) and step["target"] in TARGETS and
             type(step["jobs"]) is int and step["jobs"] > 0 and
             set(step["after"]) <= set(ids[:i]) and
             (step["compareWith"] is None or step["compareWith"] in ids[:i]), "Invalid suite gate")
    for d in data["reports"].values():
        verify(d)
    campaign=data["summary"]["campaign"]
    need(isinstance(campaign,str) and re.fullmatch(r"[a-f0-9]{32}",campaign)
         and data == bundle(header,data["reports"],campaign),"Inconsistent suite summary or digest")
    return data["summary"]


def progress(root):
    header=load(root/"plan.json")["plan"]
    results={}
    for step in header["steps"]:
        folder=root/"steps"/step["id"]
        if (folder/"plan.json").exists():
            live=status(folder)
            need(live["plan"]==step["plan"],"Wrong plan in suite directory")
            results[step["id"]]=live
    return dict(plan=header["id"],selected=header["total"],finished=sum(r["finished"] for r in results.values()),
                steps=results,paused=(root/"pause").exists())


def write_summary(root,header,reports,campaign):
    doc=bundle(header,reports,campaign)
    save(root/"suite.json",doc)
    save(root/"summary.json",doc["summary"])
    s=doc["summary"]
    lines=[f"# SHERLOQ Web · {header['name']}","",
           f"**{s['accepted']} tâches acceptées sur {s['selected']}**. Il en reste {s['pending']} à conclure.",
           "", "| Étape | Cible | Prévues | Finies | Acceptées | Situation |", "| --- | --- | ---: | ---: | ---: | --- |"]
    for step in header["steps"]:
        key=step["id"]
        stats=s["steps"][key]
        link=f"[{key}](steps/{key}/bilan.md)" if key in reports else key
        lines.append(f"| {link} | {step['target']} | {step['jobs']} | {stats.get('finished',0)} | "
                     f"{stats.get('accepted',0)} | {stats.get('reason') or '—'} |")
    for target,pair in s["comparisons"].items():
        if pair["state"] == "pending":
            lines.append(f"\n**{pair['baseline']} → {target}** · comparaison en attente des deux bilans complets.")
            continue
        lines.append(f"\n**{pair['baseline']} → {target}** · {pair['paired']} paires, "
                     f"{sum(pair['issues'].values())} motifs à examiner. Les différences de machine "
                     "ou de navigateur excluent la comparaison directe des temps.")
    lines.append("\nLe détail de chaque étape reste consultable dans son journal et son diagnostic.\n")
    atomic(root/"bilan.md","\n".join(lines).encode())
    return s


def execute(root, header, plans, *, inputs=None, wait=False, resume=False, max_jobs=0, max_seconds=0,
            notify=None, clock=Clock, launch=worker):
    """Run a pass over eligible work before waiting. A future step cannot monopolize the clock."""
    end = clock.monotonic() + max_seconds if max_seconds else math.inf
    issued, deadlines, wake = Counter(), {}, {}
    root = root.resolve()
    need(not enclosing(root), "Nested suites are not supported")
    stop = Stop(root)
    reports = {}
    inventory = catalog.inventory()
    steps = {step["id"]: step for step in header["steps"]}

    def folder(key):
        path = root / "steps" / key
        need(path.resolve() == path, "Suite step directories must be local and distinct")
        need(not (path / "pause").exists(), "Unexpected step pause. Use the suite root")
        return path

    def open_step(key, witness):
        plan = plans[key]
        jobs, scope = plan.shard(1, 1)
        scope["parent"] = _parent(header, steps[key], reports, campaign)
        return State(folder(key), plan, scope, jobs, clock=clock.wall, witness=witness)

    def update(key, state):
        if state.seq:
            doc = snapshot(state)
            verify(doc)
            reports[key] = doc

    def opening(key, now, earlier_than):
        """Reserve an impending, narrower window only if a real pending job can still start."""
        plan = plans[key]
        limits = plan.profile["limits"]
        if limits["maxCases"] and issued[key] >= limits["maxCases"]:
            return None
        rows = {r["request"]["id"]: r for r in reports.get(key, {}).get("records", ())}
        duration = min((max(0, j.budget-rows.get(j.id, {}).get("spentSeconds", 0))
                        for j in plan.jobs if not j.blocked() and rows.get(j.id, {}).get("result") is None),
                       default=math.inf)
        required = limits["startupSeconds"] + duration + limits["reserveSeconds"]
        if not math.isfinite(required) or required > (limits["sessionSeconds"] or math.inf):
            return None
        future = Calendar(plan.profile["schedule"]).next(now, required)
        if not future or future.start <= now or future.end >= earlier_than:
            return None
        ceiling = min(end, deadlines.get(key, math.inf))
        if key not in deadlines and limits["stopAfterSeconds"]:
            ceiling = min(ceiling, clock.monotonic()+limits["stopAfterSeconds"])
        latest = min(future.end, now + (ceiling-clock.monotonic())) - required
        return (future.start, latest) if latest >= future.start else None

    def stopped():
        return stop() or clock.monotonic() >= end or (max_jobs and sum(issued.values()) >= max_jobs)

    with exclusive(root), stop.signals():
        manifest = root / "plan.json"
        if manifest.exists():
            saved = load(manifest)
            campaign = saved.get("campaign")
            need(saved.get("plan") == header and isinstance(campaign,str) and re.fullmatch(r"[a-f0-9]{32}",campaign),
                 "The suite or its inputs changed, use another directory")
        else:
            need(not any(p.name != "owner.lock" for p in root.iterdir()), "Choose an empty suite directory")
            campaign = uuid4().hex
            save(manifest, {"plan": header, "campaign": campaign})

        # A previous export binds each child's journal prefix, even if the whole
        # step folder was moved, replaced with a copy, or lost its own summary.
        prior = {}
        if (root / "suite.json").exists():
            doc = load(root / "suite.json")
            verify_bundle(doc)
            need(doc["plan"] == header and doc["summary"]["campaign"] == campaign, "Unexpected previous suite")
            prior = doc["reports"]
        else:
            need(not (root / "summary.json").exists(), "Missing previous suite export")
        for key in steps:
            exists = (folder(key) / "plan.json").is_file()
            need(exists or key not in prior, "Previously published suite step missing")
            if exists:
                witness = prior[key]["summary"] if key in prior else None
                with open_step(key, witness).writer() as state:
                    if state.seq and not state.pending():
                        if not state.reason:
                            # The last result survived but the supervisor stopped before publishing.
                            Coordinator(state, inventory, clock=clock, stop=stop, publish=publish).run()
                        elif (not all((state.path/n).is_file() for n in ("diagnostic.json","summary.json","bilan.md"))
                              or load(state.path/"summary.json")["head"] != state.link):
                            publish(state)
                    update(key, state)
        current = summary(header, reports, campaign)
        if resume and stop.path.exists():
            need(not stop.path.is_symlink() and load(stop.path) == {"pause": header["id"]}, "Invalid pause marker")
            stop.path.unlink()

        pending = {key for key in steps if key not in reports or reports[key]["summary"]["pending"]}
        while pending and not stopped():
            now = clock.wall()
            eligible = [key for key in steps if key in pending and
                        all(current["steps"][p].get("exitCode") == 0 for p in steps[key]["after"])]
            available = [key for key in eligible if wake.get(key, -math.inf) <= now]
            if not available:
                if not wait or not eligible:
                    break
                write_summary(root, header, reports, campaign)
                next_wake = min(wake[k] for k in eligible)
                while clock.wall() < next_wake and not stopped():
                    delay = min(1, next_wake - clock.wall(), end - clock.monotonic())
                    if delay > 0:
                        clock.wait(delay)
                continue

            # Prefer an open window ending soon to an open-ended task. The
            # coordinator still enforces the full budget before each launch.
            slots = {k: Calendar(plans[k].profile["schedule"]).next(now) for k in eligible}
            def order(key):
                slot = slots[key]
                return (not slot or not slot.includes(now), slot.end if slot else math.inf)
            key = min(available, key=order)
            slot = slots[key]
            yield_at = release_by = math.inf
            if slot and slot.includes(now):
                # The current window can still be open but too short for any job.
                # With waiting enabled, opening() finds the next usable window.
                contenders = [other for other,s in slots.items() if s and s.end < slot.end]
                if wait:
                    choices = [opening(other, now, slot.end) for other in contenders]
                    yield_at = min((v[0] for v in choices if v), default=math.inf)
                    release_by = min((v[1] for v in choices if v), default=math.inf)
                else:
                    yield_at = min((slots[other].start for other in contenders
                                    if now < slots[other].start), default=math.inf)
            pending.discard(key)
            wake.pop(key, None)
            plan = plans[key]
            limits = plan.profile["limits"]
            deadlines.setdefault(key, min(end, clock.monotonic() + (limits["stopAfterSeconds"] or math.inf)))
            allowance = min(max_jobs - sum(issued.values()) if max_jobs else math.inf,
                            limits["maxCases"] - issued[key] if limits["maxCases"] else math.inf)
            if allowance <= 0 or deadlines[key] <= clock.monotonic():
                continue
            witness = reports[key]["summary"] if key in reports else None
            with open_step(key, witness).writer() as state:
                if notify:
                    notify({"step": key, "target": steps[key]["target"]})
                if not stopped():
                    runner = Coordinator(state, inventory, inputs=inputs if plan.header["inputs"] else None,
                                         launch=launch, clock=clock, stop=stop, deadline=deadlines[key],
                                         max_jobs=allowance, notify=notify, publish=publish,
                                         yield_at=yield_at, release_by=release_by)
                    runner.run()
                    issued[key] += runner.issued
                    if state.reason == "disk-guard":
                        return {"plan": header["id"], "exitCode": 3, "reason": "disk-guard", "step": key}
                    if state.reason == "priority-window":
                        pending.add(key)
                        if yield_at > clock.wall():
                            wake[key] = yield_at
                    if wait and state.reason in ("outside-window", "window-closed") and runner.ready:
                        seconds = runner.ready.minimum() + limits["startupSeconds"] + runner.reserved
                        slot = runner.calendar.next(clock.wall(), seconds)
                        if slot and max(0, slot.start - clock.wall()) + seconds <= deadlines[key] - clock.monotonic():
                            wake[key] = slot.start
                            pending.add(key)
                update(key, state)
            current = summary(header, reports, campaign)
            if state.reason in ("pause", "signal"):
                break
        return write_summary(root, header, reports, campaign)
