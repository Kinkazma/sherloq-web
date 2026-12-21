"""Small diagnostics, checkable shards and conservative aggregation across workers."""
from __future__ import annotations

from collections import Counter, defaultdict
from statistics import median
import math

from .codec import atomic, load, need, save, sha
from .evidence import (PRIORITY, SUCCESSES, _verify_mode, browser_events, classify, device_key,
                       is_hash, source_for, unmet_capabilities, valid_number, verify_elapsed, storage_incident,
                       verify_launch)
from .journal import read_log
from .plan import AXES, Job, MODES
from .supervisor import INFRASTRUCTURE_STOPS, exit_code
from .presentation import check_pairs
from .pca import check_pairs as pca_pairs

SCHEMA = "sherloq.diagnostic/1"
MERGED = "sherloq.collection/1"


def quantiles(values):
    samples = sorted(v for v in values if valid_number(v))
    if not samples:
        return {"n": 0}
    return {"n": len(samples), "min": round(min(samples), 3),
            "median": round(median(samples), 3),
            "p95": round(samples[math.ceil(0.95 * len(samples))-1], 3),
            "max": round(max(samples), 3), "sum": round(sum(samples), 3)}


def summarize(records, total):
    status = Counter()
    axes = {k: Counter() for k in AXES}
    routes = Counter()
    issues = defaultdict(list)
    warnings = Counter()
    fingerprints = set()
    cases, configurations, executed = set(), set(), set()
    scientific = Counter()
    batch_times, startup, spent = [], [], []
    modes = images = attempts = recoveries = retry_count = 0
    batch = Counter()
    for row in records:
        job, result = row["request"], row.get("result")
        cases.add(job["case"])
        configurations.add(job["config"])
        history = row.get("attempts", [])
        attempts += len(history)
        retry_count += max(0, len(history) - 1)
        if history:
            spent.append(row["spentSeconds"])
        if not result:
            status["PENDING"] += 1
            continue
        state = result["status"]
        status[state] += 1
        if state not in SUCCESSES and state != "SKIPPED":
            error = result.get("error", {})
            code = error.get("code", result.get("reason", state))
            issues[(state, error.get("stage", "selection"), code)].append(job["id"])
        if state in SUCCESSES and len(history) > 1:
            recoveries += 1
        for axis in AXES:
            axes[axis][result.get("axes", {}).get(axis, "NOT_ASSESSED")] += 1
        for warning in result.get("warnings", []):
            kind = warning.get("kind", "other")
            warnings[kind] += warning["count"] if kind == "omitted-requests" else 1
        obs = result.get("observation", {})
        fingerprints.update(obs.get("inputs", []))
        for mode in obs.get("results", []):
            requested = mode["requested"]
            routes[(requested, mode.get("actual", "unknown"), mode.get("acceleration", "unchecked"))] += 1
            if mode.get("functional") == "not-run":
                continue
            modes += 1
            executed.add(job["config"])
            if mode.get("functional") == "passed":
                batch_times.append(mode.get("batchMs"))
                startup.append(mode.get("importMs"))
                if "batch" in mode:
                    for field in ("initial", "retried", "retained", "final"):
                        batch[field] += len(mode["batch"][field])
            for output in mode.get("outputs", []):
                images += 1
                scope = output.get("science") or {}
                scientific[(scope.get("scope", "none"), scope.get("status", "INCONCLUSIVE"))] += 1
    pending = status.get("PENDING", 0)
    missing = total - len(records)
    return {
        "wholePlan": total, "selected": len(records), "missingFromSelection": missing,
        "distinctCases": len(cases), "configurations": len(configurations),
        "finished": len(records)-pending, "pending": pending,
        "accepted": sum(status[k] for k in SUCCESSES),
        "configurationsObserved": len(executed), "attempts": attempts, "retries": retry_count,
        "recoveredJobs": recoveries, "attemptedModesReported": modes,
        "batchCells": dict(batch),
        "imageOutputs": images, "uniqueEncodedInputs": len(fingerprints),
        "byStatus": dict(status), "byAxis": {k: dict(v) for k, v in axes.items()},
        "byRoute": [{"requested": m, "observed": a, "evidence": e, "count": n}
                    for (m, a, e), n in sorted(routes.items())],
        "byOracle": [{"scope": o, "status": s, "count": n} for (o, s), n in sorted(scientific.items())],
        "warningEvents": dict(warnings),
        "issues": [{"status": k[0], "stage": k[1], "code": k[2], "count": len(v), "examples": v[:3]}
                   for k, v in sorted(issues.items(), key=lambda item: (-len(item[1]), item[0]))],
        **({"elaPairs":check_pairs(records)} if any(r["request"].get("elaPair") for r in records) else {}),
        **({"pcaPairs":pca_pairs(records)} if any(r["request"].get("pcaPair") for r in records) else {}),
        "timings": {"caseSecondsIncludingRetries": quantiles(spent),
                    "completedBatchMs": quantiles(batch_times), "completedImportMs": quantiles(startup)},
    }


def result_code(summary, records, broken=False):
    if broken:
        return 1
    if summary["pending"]:
        return 3
    return (exit_code(r["result"] for r in records) or summary.get("elaPairs",{}).get("exitCode",0)
            or summary.get("pcaPairs",{}).get("exitCode",0))


def snapshot(state):
    records = []
    for key, job in state.jobs.items():
        row = {"request": job.request(), "device": state.device["id"] if state.device else None,
               "spentSeconds": round(state.spent.get(key, 0), 6), "attempts": state.history.get(key, []),
               "result": state.done.get(key)}
        if key in state.proofs:
            row["pendingReceipts"] = {m: sha(ck) for m, ck in state.proofs[key].items()}
        records.append(row)
    summary = summarize(records, state.plan.header["total"])
    summary.update(plan=state.plan.fingerprint, events=state.seq, head=state.link, sessions=state.sessions,
                   reason=state.reason, started=state.started, updated=state.updated)
    code = result_code(summary,records,state.reason in INFRASTRUCTURE_STOPS or state.shutdown_failed)
    summary["exitCode"] = code
    diagnostic = {
        "schema": SCHEMA, "plan": state.plan.header, "partition": state.shard,
        "device": state.device, "sessions": state.device_samples,
        "infrastructure": list(state.failures.values()), "summary": summary, "records": records,
        "outputRetained": False,
    }
    diagnostic["sha256"] = sha(diagnostic)
    return diagnostic


def markdown(doc):
    s, p = doc["summary"], doc["plan"]["profile"]
    title = p["name"]
    scope = doc.get("partition")
    suffix = f" · fraction {scope['index']}/{scope['total']}" if scope else " · consolidation"
    rows = [f"# SHERLOQ Web · {title}{suffix}", "",
            f"**{s['finished']} / {s['selected']} tâches terminées**, dont **{s['accepted']}** satisfont les "
            f"critères de ce profil. Le plan complet contient {s['wholePlan']} tâches.",
            "", f"Le profil demande {', '.join(p['requirements']['axes'])}. "
            "Un contrôle scientifique porte uniquement sur la propriété indiquée dans le diagnostic.",
            "", f"Le navigateur a rendu compte de {s['attemptedModesReported']} passages de calcul ou gestes, "
            f"sur {s['configurationsObserved']} configurations. Les entrées représentent "
            f"{s['uniqueEncodedInputs']} empreintes de fichiers distinctes.",
            "", "| État | Tâches |", "| --- | ---: |"]
    for status, n in sorted(s["byStatus"].items()):
        rows.append(f"| {status} | {n} |")
    if s["batchCells"]:
        cells = s["batchCells"]
        rows += ["", f"Les scénarios de lot ont vérifié {cells['final']} résultats finaux. "
                 f"Le moteur a conservé {cells['retained']} résultats et effectué {cells['retried']} appels "
                 "de méthode lors des reprises dans la session Web."]
    for section, label in (("elaPairs","ELA"),("pcaPairs","PCA")):
        if section not in s:
            continue
        p=s[section]
        rows += ["", "## Présentations "+label, "",
                 f"{p['passed']} paires conformes sur {p['selected']}, {p['failed']} divergences, "
                 f"{p['inconclusive']} sans conclusion et {p['pending']} en attente. L’accord porte sur "
                 "l’égalisation de la sortie de référence de chaque paire, au niveau des octets RVB."]
    rows += ["", "## Preuves par axe", "", "| Axe | Réussite | Échec | Indéterminé ou non évalué |",
             "| --- | ---: | ---: | ---: |"]
    for key, counts in s["byAxis"].items():
        ok = counts.get("PASSED", 0)
        failed = sum(n for k, n in counts.items() if k.startswith("FAILED") or k in ("CRASHED", "TIMEOUT"))
        rows.append(f"| {key} | {ok} | {failed} | {s['selected'] - ok - failed} |")
    if s["byRoute"]:
        rows += ["", "## Voies de calcul", "", "| Demandée | Observée | Attribution | Passages demandés |",
                 "| --- | --- | --- | ---: |"]
        rows.extend(f"| {r['requested']} | {r['observed']} | {r['evidence']} | {r['count']} |"
                    for r in s["byRoute"])
    if s["issues"]:
        rows += ["", "## Points à examiner", ""]
        for issue in s["issues"][:25]:
            label = str(issue['code']).replace("«", "").replace("»", "").replace("\n", " ")[:128]
            rows.append(f"- {issue['count']} × {issue['status']} · {issue['stage']} · {label}")
    if s.get("reason"):
        rows += ["", f"Fin de session · {s['reason']}"]
    rows += ["", "Les durées cumulées du JSON additionnent les calculs, reprises comprises selon le champ. "
             "La durée d’une campagne répartie sur plusieurs machines doit être mesurée séparément.",
             "", f"Plan `{doc['plan']['id']}`", ""]
    return "\n".join(rows)


def publish(state):
    doc = snapshot(state)
    verify(doc)
    save(state.path / "diagnostic.json", doc)
    save(state.path / "summary.json", doc["summary"])
    atomic(state.path / "bilan.md", markdown(doc).encode())
    return doc["summary"]


def status(directory):
    manifest = load(directory / "plan.json")
    anchor = sha(manifest)
    tasks = set(manifest["shard"]["jobs"])
    done = {}
    seq = attempts = 0
    reason, active, head = None, None, anchor
    marker = directory / "summary.json"
    old = load(marker) if marker.exists() else None
    if old:
        need(old["plan"] == manifest["plan"]["id"], "Unrelated publication in directory")
    for event in read_log(directory / "events.jsonl", anchor):
        kind = event["kind"]
        head, seq = event["sha256"], event["seq"]
        if old and old["events"] == seq:
            need(old["head"] == head, "Published journal changed")
        if kind == "start":
            attempts += 1
            active = {"job": event["job"], "started": event["at"], "phase": "dispatch"}
        elif kind in ("pulse", "checkpoint"):
            active["phase"] = event["phase"]
        elif kind == "end":
            active = None
        elif kind == "stop":
            reason = event["reason"]
        elif kind == "resume":
            reason = None
        if kind == "skip" or (kind == "end" and event["final"]):
            key = event["job"]
            need(key in tasks and key not in done, "Duplicate or foreign job")
            done[key] = event["status"]
    need(not old or seq >= old["events"], "Journal truncated after publication")
    return {"plan": manifest["plan"]["id"], "selected": len(tasks), "finished": len(done),
            "attempts": attempts, "byStatus": dict(Counter(done.values())), "lastStartWithoutEnd": active,
            "reason": reason, "events": seq, "head": head}


def _replay_result(row, requirements, devices, storage_retries=0):
    request = row["request"]
    modes = request["modes"]
    need(len(modes) == len(set(modes)) and set(modes) <= set(MODES), "Invalid modes")
    job = Job(request["id"], dict(request, id=request["case"]), request["repetition"],
              tuple(modes), request["budget"], tuple(request["excluded"]))
    history, result = row["attempts"], row["result"]
    need(len(history) == len({attempt["attempt"] for attempt in history}), "Duplicate attempts")
    need(all(attempt["job"] == job.id and valid_number(attempt["elapsed"])
             and attempt["status"] in PRIORITY for attempt in history), "Invalid attempt")
    need(abs(sum(a["elapsed"] for a in history) - row["spentSeconds"]) < 1e-5,
         "Inconsistent spent time")
    interim = history if not result or result.get("status") == "QUARANTINED" else history[:-1]
    need(all(a["status"] in ("INTERRUPTED", "TIMEOUT", "CRASHED") or "storageIncident" in a
             for a in interim), "Repeated a terminal outcome")
    incidents = [i for i,a in enumerate(history) if "storageIncident" in a]
    need(len(incidents) <= storage_retries <= 1, "Undeclared storage retry")
    for i in incidents:
        attempt = history[i]
        incident = attempt["storageIncident"]
        need(not attempt.get("receipts") and attempt["status"] == "FAILED_FUNCTIONAL"
             and attempt["error"] == incident["error"] and storage_incident(job, incident)
             and (i+1 < len(history) or not result or result["status"] == "QUARANTINED"),
             "Storage retry lacks the original clean failure")
        observed = incident["observation"]
        verify_elapsed(observed)
        need(observed.get("elapsedMs",0) <= 1000*attempt["elapsed"] + 5,
             "Storage failure outside the original attempt")
        need(all(a["session"] != attempt["session"] for a in history[i+1:]),
             "Storage retry in the failed context")
        current = (result or {}).get("observation")
        if current and source_for(current):
            need(source_for(observed) == source_for(current), "Storage retry used a different input")
    if result is None:
        need(all(a["status"] not in SUCCESSES for a in history), "Pending job with completed attempt")
        return
    need(result.get("status") in PRIORITY, "Unknown result")
    if result["status"] == "QUARANTINED":
        need(result.get("reason") == "repeated-failure-on-same-configuration-and-modes" and
             not result.get("observation") and not row.get("pendingReceipts") and
             all(a["status"] not in SUCCESSES for a in history), "Invalid quarantine")
    elif history:
        need(history[-1]["status"] == result["status"], "History contradicts verdict")
    if result.get("status") == "SKIPPED":
        need(job.blocked() == ("SKIPPED", "external-only"), "Unjustified exclusion")
    if result.get("status") in SUCCESSES:
        need(row["spentSeconds"] <= request["budget"] + 1e-5, "Success outside the case budget")
        need(row.get("device") and history and "observation" in result and not result.get("error")
             and not job.blocked(), "Success with missing evidence")
    if "observation" not in result:
        return
    device = devices.get(row["device"])
    need(device and history and modes, "Observation without device, attempt or mode")
    observation = result["observation"]
    need(isinstance(observation.get("results"), list) and
         [m.get("requested") for m in observation["results"]] == modes,
         "Missing or mismatched observation modes")
    verify_elapsed(observation)
    restored = observation.get("restoredModes", [])
    need(isinstance(restored, list) and len(restored) == len(set(restored)) and set(restored) <= set(modes)
         and (not restored or len(history) > 1), "Invalid restored modes")
    outputs = {m["requested"]: m for m in observation["results"]}
    need(all(valid_number(m.get("elapsedMs", 0)) for m in observation["results"]), "Invalid mode interval")
    def duration(names):
        return sum(outputs[m].get("elapsedMs", 0) for m in names)
    need(duration(set(modes)-set(restored)) <= 1000 * history[-1]["elapsed"] + 5,
         "Mode durations outside the final supervisor interval")
    need(duration(restored) <= sum(1000 * a["elapsed"] + 5 for a in history[:-1]),
         "Restored durations outside earlier attempts")
    # Earlier editions only recorded the aggregate attempt durations. When
    # individual receipts are available, enforce each prefix independently.
    if any("receipts" in a for a in history):
        seen = set()
        for i, attempt in enumerate(history):
            if i == len(history)-1:
                need(seen == set(restored), "Restored results lack matching receipts")
            receipts = attempt.get("receipts", {})
            need(isinstance(receipts, dict) and set(receipts) <= set(modes)-seen, "Duplicate or unknown receipt")
            for name, receipt in receipts.items():
                need(valid_number(receipt["elapsed"]) and receipt["elapsed"] <= attempt["elapsed"]
                     and receipt["output"] == sha(outputs[name]), "Mode changed after receipt")
                prefix = (n for n, ck in receipts.items() if ck["elapsed"] <= receipt["elapsed"])
                need(duration(prefix) <= 1000 * receipt["elapsed"] + 5, "Modes outside receipt interval")
            seen.update(receipts)
    if "elapsedMs" in observation:
        need(observation["elapsedMs"] <= 1000 * history[-1]["elapsed"] + 5,
             "Browser time outside supervisor interval")
    need(all(observation.get(k) == job.row[k] for k in ("id", "config", "operation", "sizeMP", "fixture")),
         "Missing or mismatched observation")
    for mode in observation["results"]:
        _verify_mode(job, mode, source_for(observation))
    errors = browser_events(result.get("browserEvents", []), cumulative=True)
    browser_events(result.get("warnings", []), cumulative=True)
    replay = classify(observation, errors, device, requirements, recovered=len(history) > 1)
    need(all(result.get(key) == replay[key] for key in ("status", "axes", "modes")),
         "Evidence contradicts verdict")


def verify(doc):
    need(doc.get("schema") in (SCHEMA, MERGED) and doc.get("outputRetained") is False,
         "Unknown diagnostic schema")
    need(sha({k: v for k, v in doc.items() if k != "sha256"}) == doc.get("sha256"),
         "Diagnostic digest mismatch")
    header = doc["plan"]
    need(sha({k: v for k, v in header.items() if k != "id"}) == header["id"], "Plan digest mismatch")
    records, summary = doc["records"], doc["summary"]
    devices = doc.get("devices") or {}
    if doc.get("device"):
        devices = {doc["device"]["id"]: doc["device"]}
    need(summary["plan"] == header["id"] and header["total"] > 0, "Invalid campaign identity")
    for key, device in devices.items():
        verify_launch(device,header["profile"])
        need(key == device["id"] == device_key(device) and device["target"] == header["profile"]["target"],
             "Device fingerprint mismatch")
        need(not unmet_capabilities(device, header["profile"]["requirements"]),
             "Device does not satisfy the campaign requirements")
        name = "dependency-manifest-" + header["build"]["dependency"] + ".json"
        need(device["assets"].get(name) == header["build"]["dependency"], "Dependency fingerprint mismatch")
    ids = []
    seen_attempts = set()
    session_ids = set()
    if doc["schema"] == SCHEMA:
        session_ids = {d["session"] for d in doc["sessions"]}
        for n,item in enumerate(doc["sessions"]):
            browser_events(item.get("sample", {}).get("startupWarnings", []))
            sample=item.get("sample",{})
            if "adapterRequest" in sample:
                device=doc["device"]
                readings=device["hardware"]
                need(sample["adapterRequest"]==readings.get("adapterRequest") and "chromiumGPU" in sample
                     and "recovery" in sample, "Incomplete session probe")
                verify_launch(dict(device,chromiumGPU=sample["chromiumGPU"]),header["profile"])
                if n==0:
                    need(sample["chromiumGPU"]==device.get("chromiumGPU") and
                         sample["recovery"]==readings.get("recovery"),"Probe differs from initial device")
                recovery=sample["recovery"]
                if recovery is not None:
                    need(readings.get("arithmetic") is True and isinstance(recovery,dict)
                         and all(type(recovery.get(k)) is bool for k in ("arithmetic","deliberate"))
                         and recovery["deliberate"]==(recovery.get("reason")=="destroyed"),
                         "Invalid second arithmetic probe")
            need(item.get("returncode") != 75, "Failed cleanup marked closed")
        need(len(session_ids) == len(doc["sessions"]) == summary["sessions"], "Missing browser session")
    for row in records:
        r = row["request"]
        need(r.get("gpuLaunch")==header["profile"].get("gpuLaunch"),"Unexpected GPU launch option")
        need(bool(r.get("elaPair")) == bool(header["profile"].get("elaPair")),"Unexpected ELA comparison")
        need(is_hash(r["id"]) and sha([header["id"], r["case"], r.get("sample"), r["repetition"]]) == r["id"]
             and sha(r["params"]) == r["paramsSha256"], "Inconsistent record identity")
        ids.append(r["id"])
        need(0 < r["repetition"] <= header["profile"]["repeat"] and
             len(row["attempts"]) <= header["profile"]["limits"]["attempts"], "Exceeded attempt allowance")
        for attempt in row["attempts"]:
            need(attempt["attempt"] not in seen_attempts and type(attempt.get("sequence")) is int and
                 attempt["sequence"] > 0, "Invalid or reused attempt")
            if doc["schema"] == SCHEMA:
                need(attempt["session"] in session_ids, "Missing browser session")
            seen_attempts.add(attempt["attempt"])
        _replay_result(row, header["profile"]["requirements"], devices,
                       header["profile"]["limits"].get("storageRetries", 0))
    need(len(ids) == len(set(ids)) and len(ids) <= header["total"], "Duplicate or extra jobs")
    if "replay" in header and len(ids)==header["total"]:
        from .replay import signature
        need(sha(sorted(signature(r["request"]) for r in records))==header["replay"]["requests"],
             "Replay scope differs from the original selection")
    recomputed = summarize(records, header["total"])
    need(("elaPairs" in summary) == ("elaPairs" in recomputed), "Unrelated ELA group")
    need(("pcaPairs" in summary) == ("pcaPairs" in recomputed), "Unrelated PCA group")
    need(all(summary.get(k) == v for k, v in recomputed.items()), "Summary contradicts records")
    if doc["schema"] == SCHEMA:
        scope = doc["partition"]
        i = scope["index"] - 1
        need(0 <= i < scope["total"] == len(scope["counts"]) == len(scope["slices"]) == len(scope["requests"])
             and all(type(n) is int and n > 0 for n in scope["counts"])
             and sum(scope["counts"]) == header["total"] and scope["counts"][i] == len(ids)
             and scope["jobs"] == ids and scope["slices"][i] == sha(ids)
             and scope["requests"][i] == sha([r["request"] for r in records]), "Partition mismatch")
        need(all(r["device"] == (doc["device"] or {}).get("id") for r in records), "Mixed shard devices")
    else:
        need(len(ids) == header["total"] and all(r["device"] is None or r["device"] in doc["devices"]
                                                 for r in records), "Incomplete collection")
        mapping = doc["assignment"]
        need(len(doc["shards"]) == summary["shards"] == mapping["total"] and
             [s["index"] for s in doc["shards"]] == list(range(1, mapping["total"] + 1)),
             "Missing or duplicate shard description")
        # Reconstruct each input document from the concatenated records before
        # accepting a collection. The shared hardware may have per-shard probe timings.
        cursor = 0
        grouped = {}
        for i, shard in enumerate(doc["shards"]):
            n = mapping["counts"][i]
            selection = records[cursor:cursor+n]
            original = {k: v for k, v in shard.items() if k != "index"}
            original.update(schema=SCHEMA, outputRetained=False, records=selection, plan=header,
                            partition=dict(mapping, index=i+1, jobs=ids[cursor:cursor+n]))
            verify(original)
            if shard["device"]:
                grouped[shard["device"]["id"]] = shard["device"]
            cursor += n
        need(cursor == len(ids) and grouped == devices, "Contradictory device collection")
    broken = summary.get("reason") in INFRASTRUCTURE_STOPS
    if doc["schema"] == SCHEMA:
        broken |= any(item.get("stage") == "shutdown" for item in doc["infrastructure"])
        if not summary["pending"] and doc["sessions"] and not broken:
            need(doc["sessions"][-1].get("closed"), "Missing final worker closure")
    if doc["schema"] == MERGED:
        broken = any(d["summary"].get("exitCode") == 1 for d in doc["shards"])
    code = result_code(summary,records,broken)
    need(summary.get("exitCode") == code, "Exit code contradicts results")
    return summary


def merge(documents):
    unique = {}
    reference = None
    for doc in documents:
        verify(doc)
        need(doc["schema"] == SCHEMA, "Expected individual shards")
        scope = doc["partition"]
        key = (doc["plan"]["id"], scope["total"], scope["counts"], scope["slices"], scope["requests"])
        if reference is None:
            reference = key
        need(reference == key, "Different plans or partition assignments")
        i = scope["index"]
        if i in unique:
            need(unique[i]["sha256"] == doc["sha256"], f"Conflicting duplicate shard {i}")
        unique[i] = doc
    need(unique, "No diagnostics")
    missing = set(range(1, reference[1]+1)) - set(unique)
    need(not missing, f"Missing shards {sorted(missing)}")
    documents = [unique[i] for i in sorted(unique)]
    records = [r for d in documents for r in d["records"]]
    header = documents[0]["plan"]
    summary = summarize(records, header["total"])
    code = result_code(summary,records,any(d["summary"].get("exitCode")==1 for d in documents))
    summary.update(plan=header["id"], exitCode=code, shards=len(documents))
    collection = {"schema": MERGED, "plan": header, "outputRetained": False, "records": records,
                  "assignment": {k: v for k, v in documents[0]["partition"].items() if k not in ("index", "jobs")},
                  "summary": summary, "devices": {d["device"]["id"]: d["device"] for d in documents if d["device"]},
                  "shards": [{"index": d["partition"]["index"], "sha256": d["sha256"],
                              "sessions": d["sessions"], "infrastructure": d["infrastructure"], "device": d["device"],
                              "summary": d["summary"]} for d in documents]}
    collection["sha256"] = sha(collection)
    verify(collection)
    return collection
