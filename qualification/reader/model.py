"""One-way projection. No input identifiers, system data, prose, hashes or artifact bytes."""
from collections import Counter
from functools import lru_cache
import math
import re

from lab import report
from lab.evidence import SUCCESSES
from lab.suite import BUNDLE, verify_bundle
from plans.catalog import cases
from . import labels as L


def number(value):
    if type(value) in (float, int) and 0 <= value <= 10**13 and math.isfinite(value):
        # A tiny mean error on a large image may still correspond to a changed pixel.
        return value if value < .0001 else round(value, 6)
    return None


def key(value, options, fallback):
    return value if isinstance(value, str) and value in options else fallback


def status(value):
    return key(value, L.STATUS, "NOT_ASSESSED")


def axes(obj):
    return [status(obj.get(name)) for name in L.AXIS]


def reason(code):
    return L.REASON.get(code, L.STATUS.get(code))


@lru_cache(maxsize=1)
def catalogue():
    table = {(r["id"], r["config"], r["operation"], r["kind"], r["sizeMP"]): r["name"]
             for r in cases()}
    table.update({(f"batch.resume-{scenario}-1mp", "batch.resume", "batch.resume", "batch", 1): title
                  for scenario, title in L.BATCH.items()})
    return table


def event_label(event):
    kind = event.get("kind")
    if kind in ("omitted-requests","omitted-errors") and type(event.get("count")) is int:
        return str(event["count"])+(" annulations supplémentaires" if kind=="omitted-requests" else " erreurs supplémentaires")
    if kind == "response" and type(event.get("status")) is int and 400 <= event["status"] <= 599:
        return "Réponse HTTP " + str(event["status"])
    if kind == "request" and event.get("cause") in ("net::ERR_ABORTED", "NS_BINDING_ABORTED", "cancelled"):
        return "Requête annulée"
    return L.EVENT.get(kind, "Autre événement du navigateur")


def proofs(output):
    for item in output.get("evidence", []):
        if not isinstance(item, str):
            continue
        if item in L.EVIDENCE:
            yield L.EVIDENCE[item]
        prefix, _, n = item.partition("=")
        if prefix in L.COUNTER and re.fullmatch("[0-9]{1,10}", n):
            yield f"{L.COUNTER[prefix]} {int(n)}"


def result_image(output):
    science = output.get("science") or {}
    checks = science.get("checks", [])
    item = {
        "seen": key(output.get("actual"), L.ROUTE, "unknown"),
        "scope": L.SCOPE.get(science.get("scope", "none"), "Contrôle non répertorié"),
        "verdict": status(science.get("status")),
        "checks": [sum(c.get("ok") is True for c in checks), len(checks)],
        "proof": list(dict.fromkeys(proofs(output))),
        "exports": sum(f.get("role") != "scope" for f in output.get("files", [])),
        "differences": [],
    }
    note = reason((output.get("error") or {}).get("code") or science.get("reason"))
    if note:
        item["note"] = note
    for probe in output.get("decodeProbes", []):
        if probe.get("status") == "measured":
            item["differences"].append({
                "source": "Mire et décodage " + ("standard" if probe["conversion"]=="default"
                                                else "sans conversion demandée"),
                "mask": False,
                "description": ("Empreinte identique à l’import du produit" if probe["agreesWithProduct"]
                                else "Empreinte distincte de l’import du produit"),
                "verdict": None, "note": None,
                **{k:number(probe[k]) for k in ("changedPixels","alphaChanged","maxAbs","mae")},
            })
    for f in output.get("files", []):
        for kind in ("comparison", "reference"):
            comp = f.get(kind)
            if not comp:
                continue
            description = L.COMPARISON.get(comp.get("status"), "Résultat non classé")
            if kind == "reference":
                source = "Référence indépendante"
            elif comp.get("status") == "baseline":
                # A baseline alone is not a measured zero difference.
                continue
            else:
                source = "Entre voies courantes"
            values = {k: number(comp.get(k)) for k in ("changedPixels", "alphaChanged", "maxAbs", "mae")}
            item["differences"].append({
                "source": source, "mask": f.get("role") == "mask", "description": description,
                "verdict": status(comp.get("scientific")) if kind == "reference" else None,
                "note": reason(comp.get("reason")), **values,
            })
    return item


def route(mode, verdict):
    data = {
        "asked": key(mode.get("requested"), L.ROUTE, "unknown"),
        "seen": key(mode.get("actual"), L.ROUTE, "unknown"),
        "proof": key(mode.get("acceleration"), L.PROOF, "unknown"),
        "status": status(verdict.get("status")),
        "axes": axes(verdict.get("axes", {})),
        "images": [result_image(o) for o in mode.get("outputs", [])],
        "note": reason(mode.get("reason") or (mode.get("error") or {}).get("code")),
    }
    for field in ("importMs", "batchMs", "elapsedMs"):
        if (n := number(mode.get(field))) is not None:
            data[field] = n
    usage = [number((run.get("policy") or {}).get("peakAccountedBytes"))
             for run in (mode.get("lifecycle") or {}).get("runs", [])]
    if any(n is not None for n in usage):
        data["accountedMiB"] = number(max(n for n in usage if n is not None) / 2**20)
    if mode.get("batch"):
        b = mode["batch"]
        data["batch"] = {k: len(b.get(k, [])) for k in ("initial", "retried", "retained", "final")}
        data["batch"]["ok"] = sum(x.get("oracle") == "PASSED" for x in b.get("final", []))
    if mode.get("proxy"):
        p = mode["proxy"]
        data["gesture"] = {k: number(p.get(k)) for k in
                           ("inputs", "computed", "presented", "firstPresentationMs", "finalMs")}
        data["gesture"]["local"] = p.get("kind") == "local-control"
    return data


def task(row, shard):
    req = row["request"]
    result = row.get("result") or {}
    state = status(result.get("status", "PENDING"))
    name = catalogue().get(tuple(req.get(k) for k in ("case", "config", "operation", "kind", "sizeMP")))
    issues = []
    code = (result.get("error") or {}).get("code") or result.get("reason")
    if state not in SUCCESSES and state not in ("PENDING", "SKIPPED"):
        label = L.STATUS[state]
        if reason(code) and reason(code) != label:
            label += " · " + reason(code)
        issues.append(label)
    issues.extend(event_label(e) for e in result.get("browserEvents", []))
    observation = result.get("observation") or {}
    assessed = {v["requested"]: v for v in result.get("modes", [])}
    modes = [route(m, assessed.get(m.get("requested"), {})) for m in observation.get("results", [])]
    history = [{"status": status(h["status"]), "seconds": number(h["elapsed"]),
                "cause": reason((h.get("error") or {}).get("code"))}
               for h in row.get("attempts", [])]
    outcomes = axes(result.get("axes", {}))
    for label, outcome in zip(L.AXIS.values(), outcomes):
        if outcome != state and outcome.startswith("FAILED_"):
            issues.append(label + " · " + L.STATUS[outcome])
    for attempt in history[:-1] if result else history:
        if attempt["status"] not in SUCCESSES:
            issues.append("Tentative antérieure · " + L.STATUS[attempt["status"]])
    return {
        "name": name or "Cas non répertorié",
        "case": req["case"] if name else "",
        "shard": shard, "size": number(req.get("sizeMP")), "repeat": number(req["repetition"]),
        "status": state, "axes": outcomes,
        "budget": number(req["budget"]), "seconds": number(row["spentSeconds"]) if history else None,
        "attempts": history, "modes": modes,
        "requested": [key(v, L.ROUTE, "unknown") for v in req["modes"]],
        "excluded": [key(v, L.ROUTE, "unknown") for v in req.get("excluded", [])],
        "gap": bool(observation.get("differentialGap")), "receipts": len(row.get("pendingReceipts", {})),
        "issues": list(dict.fromkeys(issues)),
        "warnings": list(Counter(event_label(e) for e in result.get("warnings", [])).items()),
    }


def _detail(doc):
    summary = doc["summary"]
    profile = doc["plan"]["profile"]
    req = profile["requirements"]
    group = doc["schema"] == report.MERGED
    sections = doc["shards"] if group else [doc]
    rows = []
    infrastructure = Counter()
    stops = Counter()
    for part in sections:
        index = number(part["index"] if group else part["partition"]["index"])
        for event in part.get("infrastructure", []):
            infrastructure[reason(event.get("code")) or "Incident au démarrage"] += 1
        cause = L.STOP.get(part["summary"].get("reason"))
        if cause:
            stops[cause] += 1
        count = part["summary"]["selected"]
        rows.extend(task(r, index) for r in doc["records"][len(rows):len(rows)+count])
    if len(rows) != len(doc["records"]):
        raise ValueError("Invalid collection")
    stats = {k: number(summary[k]) for k in ("wholePlan", "selected", "finished", "pending", "accepted", "exitCode",
                                             "attempts", "retries", "recoveredJobs", "uniqueEncodedInputs")}
    if "elaPairs" in summary:
        stats["ela"] = {k: number(summary["elaPairs"][k]) for k in
                        ("selected", "passed", "failed", "inconclusive", "pending", "exitCode")}
        positions = {r["request"]["id"]: i for i, r in enumerate(doc["records"])}
        for pair in summary["elaPairs"]["pairs"]:
            verdict = status(pair["status"])
            for role, other in (("base", "equalized"), ("equalized", "base")):
                row = rows[positions[pair[role]]]
                row.setdefault("ela", []).append({
                    "base": role == "base", "other": 1 + positions[pair[other]], "status": verdict,
                    "mode": key(pair["requested"], L.ROUTE, "unknown"),
                })
                label = "Paire ELA · " + L.STATUS[verdict]
                if verdict in ("FAILED_NUMERICAL", "INCONCLUSIVE") and label not in row["issues"]:
                    row["issues"].append(label)
    stats["timing"] = [{k: number(summary["timings"][t].get(k)) for k in ("n", "median", "p95")}
                       for t in ("completedImportMs", "completedBatchMs", "caseSecondsIncludingRetries")]
    return {
        "stats": stats, "records": rows, "infra": list(infrastructure.items()), "stops": list(stops.items()),
        "target": L.BROWSER.get(profile.get("target"), "Navigateur non précisé"),
        "partition": None if group else number(doc["partition"]["index"]),
        "total": len(sections) if group else number(doc["partition"]["total"]),
        "required": [a in req["axes"] for a in L.AXIS],
        "limits": [number(req.get(k)) for k in
                   ("maxBatchMs", "maxFirstPreviewMs", "maxFinalRenderMs", "maxAccountedMiB")],
    }


def _suite(doc):
    summary = verify_bundle(doc)
    stats = {k: number(summary[k]) for k in ("selected", "finished", "pending", "accepted", "exitCode")}
    stats["wholePlan"] = stats["selected"]
    steps = []
    positions = {item["id"]: i for i, item in enumerate(doc["plan"]["steps"], 1)}
    for spec in doc["plan"]["steps"]:
        key = spec["id"]
        row = summary["steps"][key]
        child = doc["reports"].get(key)
        view = {
            "position": positions[key], "target": L.BROWSER[spec["target"]],
            "selected": number(spec["jobs"]), "finished": number(row.get("finished", 0)),
            "accepted": number(row.get("accepted", 0)), "pending": number(row.get("pending", spec["jobs"])),
            "blocked": [positions[p] for p in row.get("blockedBy", [])],
            "after": [positions[p] for p in spec["after"]],
            "exitCode": number(row.get("exitCode")), "detail": _detail(child) if child else None,
        }
        if spec["compareWith"]:
            comparison = summary["comparisons"].get(key, {})
            issues = Counter()
            for code, count in comparison.get("issues", {}).items():
                issues[L.PAIR_ISSUE.get(code, "Autre motif de comparaison")] += count
            view["comparison"] = {
                "baseline": positions[spec["compareWith"]], "complete": comparison.get("state") == "complete",
                "sourceFailed": row.get("reason") == "comparison-source-failed",
                "paired": number(comparison.get("paired", 0)), "exitCode": number(comparison.get("exitCode")),
                "issues": list(issues.items()),
            }
        steps.append(view)
    return {"stats": stats, "steps": steps}


def project(doc):
    # Suite verification replays every child and the comparisons before projection.
    if doc.get("schema") == BUNDLE:
        data = _suite(doc)
    else:
        report.verify(doc)
        data = _detail(doc)
    return dict(data, axes=list(L.AXIS.values()), statuses=L.STATUS, accepted=sorted(SUCCESSES),
                routes=L.ROUTE, proofs=L.PROOF)
