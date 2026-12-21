"""Offline inspection of verified evidence. No worker, browser, input path or free-text output."""
from collections import Counter
from functools import lru_cache

from plans import catalog
from .codec import sha
from .comparison import compare, index
from .evidence import PRIORITY, SUCCESSES
from .plan import AXES, BATCH_SCENARIOS, TARGETS
from .report import MERGED, verify
from .suite import BUNDLE, verify_bundle

# These are questions for the operator. They are never additional verdicts.
CHECK = {
    "infrastructure": "Les prérequis, le démarrage et la fermeture du pilote sont-ils attestés ?",
    "blocked": "Quels prérequis ou ressources manquent avant de pouvoir conclure ?",
    "pending": "Quel travail reste admissible au prochain créneau sans répéter les succès ?",
    "outcome": "Le même cas présente-t-il le même résultat dans une session isolée ?",
    "prior-attempt": "Le premier incident se reproduit-il à conditions identiques ?",
    "confirmation": "Quels reçus ou contrôles indépendants manquent pour conclure ?",
    "axis": "La mesure, la portée du contrôle et son seuil correspondent-ils au profil ?",
    "comparison": "Les deux observations portent-elles sur les mêmes entrées, paramètres et critères ?",
    "ela-pair": "À codec et entrée identiques, le rendu égalisé correspond-il à la projection du rendu de base ?",
    "pca-pair": "La base spectrale est-elle identique et les niveaux égalisés sont-ils ceux du rendu brut ?",
    "fallback": "Quelle voie a réellement effectué le travail utile ?",
    "browser": "L’événement coïncide-t-il avec une perte de résultat ou un arrêt du navigateur ?",
    "warning": "Le signalement se répète-t-il sur des tâches distinctes ?",
}
AXIS_CHECK = {
    "scientific": "Quelle propriété de la mire chaque contrôle confirme-t-il effectivement ?",
    "reference": "La référence indépendante est-elle liée à cette entrée, ce domaine et ce rendu ?",
    "decoding": "Les mêmes octets donnent-ils les composantes RGBA attendues à l’import ?",
    "differential": "Les deux rendus ont-ils été comparés sur le même domaine dans la même session ?",
    "acceleration": "Quels reçus attribuent le calcul utile à la voie demandée ?",
    "cleanup": "Les documents et sorties sont-ils libérés après le déchargement du lot ?",
    "recovery": "Un incident suivi de la reprise du même travail est-il documenté ?",
    "memory": "Le pic comptabilisé couvre-t-il toutes les sources du lot ?",
    "performance": "Le dépassement concerne-t-il le lot, le premier aperçu ou le rendu final ?",
}
# Diagnostic strings (including names of steps, files and codes) are untrusted.
CODES = set(PRIORITY) | set("""
    startup-failed shutdown-failed startup-timeout schedule-expired no-fitting-window
    insufficient-session disk-guard outside-window window-closed waiting invocation-limit
    pause signal case-limit capabilities missing-capabilities preflight-mismatch cannot-start-worker
    lost-supervisor missing-final-ack worker-eof worker-error stale-attempt broken-pipe
    invalid-receipt invalid-evidence invalid-diagnostics no-progress no-contact case-deadline
    sample-required independent-reference-required auxiliary-input-required reference-required
    paired-regions-required no-eligible-mode no-registered-gpu-path gpu-only no-verified-dispatch
    software-adapter unverified-adapter decoded-rgba-changed EXIFTOOL_RUNTIME TASK_MISMATCH
    MEMORY_LIMIT STORAGE_QUOTA STORAGE_IO UI_CHECK MISSING_OUTPUT INVALID_OUTPUT BATCH_CHECK BATCH_CLEANUP BATCH_TOOL_ERROR
    UNSUPPORTED_RUNTIME WORKER_FAILED
""".split())
EVENTS = {"request", "response", "blocked-request", "exception", "crash", "recovered-from-receipts"}
BLOCKED = {"RESOURCE_MISSING", "UNSUPPORTED", "QUARANTINED", "NOT_IMPLEMENTED"}


def _code(value, default):
    return value if isinstance(value, str) and value in CODES else default


@lru_cache(maxsize=2)
def _names_for(catalogue):
    return {r["id"] for r in catalog.cases()} | {f"batch.resume-{name}-1mp" for name in BATCH_SCENARIOS}


def _public_cases():
    return _names_for(catalog.CATALOG)


def _events(events):
    counts=Counter()
    for e in events:
        kind = e.get("kind")
        if kind == "request" and e.get("cause") in ("net::ERR_ABORTED", "NS_BINDING_ABORTED", "cancelled"):
            counts["cancelled-request"]+=1
        elif kind in ("omitted-requests","omitted-errors") and type(e.get("count")) is int and 0<e["count"]<2**53:
            counts[kind]+=e["count"]
        else:
            counts[kind if kind in EVENTS else "other-event"]+=1
    return counts


def triage(doc):
    """Classify existing reports. Priorities order review, never change the source exit code."""
    suite = doc.get("schema") == BUNDLE
    source = verify_bundle(doc) if suite else verify(doc)
    reports = doc["reports"] if suite else {None: doc}
    spec = doc["plan"]["steps"] if suite else [{"id": None, "jobs": source["selected"]}]
    order = {step["id"]: i for i, step in enumerate(spec, 1)}
    steps, comparisons, groups, tasks = [], [], {}, set()
    totals = Counter()

    def add(i, priority, kind, reason, row=None, *, axis=None, count=1, attempt=None, peer=None):
        key = (i, priority, kind, reason, axis)
        if key not in groups:
            groups[key] = dict(step=i, priority=priority, kind=kind, reason=reason, axis=axis,
                               facts=dict(observations=0, examples=[]),
                               check=AXIS_CHECK.get(axis, CHECK[kind]), ids=set())
        group = groups[key]
        facts = group["facts"]
        facts["observations"] += count
        if row is None:
            return
        req, result = row["request"], row["result"] or {}
        task = req["id"]
        tasks.add((i, task))
        sample = dict(task=task, status=result.get("status", "PENDING"))
        if req["case"] in _public_cases():
            sample["case"] = req["case"]
        if attempt:
            a = row["attempts"][attempt-1]
            sample.update(attempt=attempt, attemptStatus=a["status"])
            if a.get("diagnostics"):
                sample["reports"] = {k: len(a["diagnostics"].get(k, [])) for k in ("failures", "warnings")}
        if peer:
            baseline = i if kind in ("ela-pair","pca-pair") else order[spec[i-1]["compareWith"]]
            sample.update(baselineStep=baseline, baselineTask=peer["request"]["id"])
            if baseline == i:
                tasks.add((i, sample["baselineTask"]))
                group["ids"].add(sample["baselineTask"])
        if task not in group["ids"] and len(facts["examples"]) < 3:
            facts["examples"].append(sample)
        group["ids"].add(task)
        if (row["attempts"] and result and result["status"] not in BLOCKED | {"SKIPPED"}
                and kind not in ("warning", "blocked") and (kind != "comparison" or peer)):
            group.setdefault("candidate", sample)

    def inspect(i, row, required):
        result, history = row["result"] or {}, row["attempts"]
        status = result.get("status", "PENDING")
        obs = result.get("observation", {})
        # A quarantine is a selection decision, not a new attempt.
        prior = history if not result or status == "QUARANTINED" else history[:-1]
        totals["priorAttempts"] += len(prior)
        for n, a in enumerate(prior, 1):
            code = _code(a.get("error", {}).get("code"), a["status"])
            add(i, 3 if status in SUCCESSES else 2, "prior-attempt", code, row, attempt=n)
        if not result:
            if row.get("pendingReceipts"):
                add(i, 2, "confirmation", "pending-receipts", row, count=len(row["pendingReceipts"]))
        elif status == "SKIPPED":
            totals["skipped"] += 1
            if not steps[i-1]["accepted"]:
                add(i, 2, "blocked", "external-only", row)
        elif status in BLOCKED:
            add(i, 2, "blocked", _code(result.get("reason") or result.get("error", {}).get("code"), status), row)
        elif status == "PASSED_WITH_FALLBACK":
            add(i, 3, "fallback", status, row, axis="acceleration")
        elif status not in SUCCESSES:
            code = _code(result.get("error", {}).get("code"), status)
            if code != "missing-final-ack":
                add(i, 2 if status in ("INCONCLUSIVE", "INTERRUPTED") else 1, "outcome", code, row)
        if obs.get("differentialGap"):
            add(i, 2, "confirmation", "interrupted-comparison", row, axis="differential")
        elif obs.get("restoredModes") or result.get("error", {}).get("code") == "missing-final-ack":
            add(i, 2, "confirmation", "missing-final-ack", row)
        for axis in AXES:
            state = result.get("axes", {}).get(axis)
            if state in PRIORITY and (state.startswith("FAILED_") or state == "TIMEOUT"):
                add(i, 1, "axis", state, row, axis=axis)
            elif state == "INCONCLUSIVE" and axis in required and result.get("axes", {}).get("functional") == "PASSED":
                add(i, 2, "confirmation", "required-axis-unproven", row, axis=axis)
        # Repeated checkpoints carry cumulative events. Count the final observation once.
        # If there was no final report, expose the last attempt's diagnostics separately.
        last = history[-1].get("diagnostics", {}) if history and not obs else {}
        for kind, field, fallback in (("warning", "warnings", "warnings"), ("browser", "browserEvents", "failures")):
            events = result.get(field, last.get(fallback, []))
            for reason, count in _events(events).items():
                add(i, 3 if kind == "warning" else 1, kind, reason, row, count=count)
                if kind == "warning":
                    totals["warningReports"] += count

    for item in spec:
        key = item["id"]
        i, report = order[key], reports.get(key)
        info = source["steps"][key] if suite else source
        target = item["target"] if suite else doc["plan"]["profile"]["target"]
        blocked = [order[k] for k in info.get("blockedBy", [])]
        steps.append(dict(step=i, target=target if target in TARGETS else None, selected=item["jobs"],
                          finished=info.get("finished", 0), accepted=info.get("accepted", 0),
                          pending=info.get("pending", item["jobs"]), exitCode=info.get("exitCode"),
                          blockedBy=blocked))
        if blocked:
            totals["blockedByStep"] += item["jobs"]
            add(i, 2, "blocked", "prerequisite")
        elif not report:
            add(i, 2, "pending", "not-started")
        else:
            parts = report["shards"] if report["schema"] == MERGED else [report]
            for part in parts:
                s = part["summary"]
                if s["pending"]:
                    add(i, 1 if s["exitCode"] == 1 else 2, "pending", _code(s.get("reason"), "pending"))
                for event in part["infrastructure"]:
                    priority = 1 if s["exitCode"] == 1 else 2 if s["pending"] else 3
                    add(i, priority, "infrastructure", _code(event.get("code"), "other"))
            totals["recoveredJobs"] += report["summary"]["recoveredJobs"]
            required = report["plan"]["profile"]["requirements"]["axes"]
            for row in report["records"]:
                inspect(i, row, required)
            for group,prefix in (("elaPairs","ela"),("pcaPairs","pca")):
                if group not in report["summary"]:
                    continue
                pairs = report["summary"][group]
                steps[-1][group] = {k: int(pairs[k]) for k in
                    ("selected", "passed", "failed", "inconclusive", "pending", "exitCode")}
                rows = {r["request"]["id"]: r for r in report["records"]}
                for p in pairs["pairs"]:
                    if p["status"] in ("FAILED_NUMERICAL", "INCONCLUSIVE"):
                        failed = p["status"] == "FAILED_NUMERICAL"
                        add(i, 1 if failed else 2, prefix+"-pair",
                            prefix+"-rgb-changed" if failed else prefix+"-" + p["reason"],
                            rows[p["equalized"]], peer=rows[p["base"]])
        baseline = item.get("compareWith")
        if baseline:
            pair = source["comparisons"].get(key, {})
            comparisons.append(dict(step=i, baseline=order[baseline], paired=pair.get("paired", 0),
                                    state=pair.get("state", "pending"), exitCode=pair.get("exitCode"),
                                    issues=pair.get("issues", {})))
            if pair.get("state") != "complete":
                add(i, 2, "comparison", "comparison-pending")
            elif info["reason"] == "comparison-source-failed":
                add(i, 1, "comparison", "comparison-source-failed")
            elif pair["issues"]:
                # Map discrepancies back to tasks locally. Never return the raw pair or its sample.
                left, right = index(reports[baseline]), index(report)
                remaining = Counter(pair["issues"])
                for p in compare(reports[baseline], report)["pairs"]:
                    slot = (p["case"], p["sample"] or "", p["repetition"])
                    for reason in p["review"]:
                        add(i, 1, "comparison", reason, right.get(slot), peer=left.get(slot))
                        remaining[reason] -= 1
                for reason, n in remaining.items():
                    if n > 0:
                        add(i, 1, "comparison", reason, count=n)

    ordered = sorted(groups.values(), key=lambda g: (g["priority"], -len(g["ids"]), g["step"], g["kind"], g["reason"]))
    suggested = {}
    for g in ordered:
        g["facts"]["tasks"] = len(g.pop("ids"))
        candidate = g.pop("candidate", None)
        if candidate:
            key = (g["step"], candidate["task"])
            choice = suggested.setdefault(key, dict(step=g["step"], priority=g["priority"], reason=g["reason"], **candidate))
            if "baselineTask" in candidate:
                choice.update(baselineTask=candidate["baselineTask"], baselineStep=candidate["baselineStep"])
    stats = {k: source[k] for k in ("selected", "finished", "accepted", "pending")}
    stats.update(sourceExitCode=source["exitCode"], missingFromSelection=source.get("missingFromSelection", 0),
                 tasksWithFindings=len(tasks), groups=len(ordered), replayCandidates=len(suggested),
                 **{k: totals[k] for k in ("priorAttempts", "recoveredJobs", "warningReports", "blockedByStep", "skipped")})
    data = dict(schema="sherloq.triage/1", sourceSha256=doc["sha256"], summary=stats, steps=steps,
                priorities=["1 · Écart ou incident", "2 · Preuve ou prérequis manquant", "3 · Surveillance"],
                groups=ordered, comparisons=comparisons, replay=list(suggested.values())[:20])
    return dict(data, sha256=sha(data))
