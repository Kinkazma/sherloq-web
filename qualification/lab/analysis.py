"""Conservative screening of repeated, paired Web observations. Never configures the product."""
from __future__ import annotations

from collections import Counter, defaultdict
from decimal import Decimal
import math
from statistics import median

from .codec import number, sha
from .comparison import first_in_session, temperature, _structured, station_index
from .evidence import is_hash, source_for, valid_number
from .report import quantiles, verify


def _memory(mode):
    life = mode.get("lifecycle") or {}
    phases = life.get("phases", {})
    cleaned = phases.get("cleaned", {})
    policy = [r.get("policy", {}).get("peakAccountedBytes") for r in life.get("runs", [])]
    snapshot = {
        "heapAfterBytes": cleaned.get("host", {}).get("heapUsedBytes"),
        "originAfterBytes": cleaned.get("host", {}).get("originUsageBytes"),
        "artifactBytes": cleaned.get("batch", {}).get("artifacts", {}).get("bytes"),
    }
    if policy and len(policy) == len(mode.get("outputs", [])) and all(valid_number(v) for v in policy):
        snapshot["peakAccountedBytes"] = max(policy)
    return {k:v for k,v in snapshot.items() if valid_number(v)}


def _growth(points):
    """Within a single session only. A trend is a prompt to investigate, never proof of a leak."""
    seen, changes, coverage = {}, [], {}
    for key in ("heapAfterBytes", "originAfterBytes", "artifactBytes"):
        values = [sample.get(key) for sample in points]
        coverage[key] = sum(map(valid_number, values))
        if len(values) < 3 or coverage[key] != len(values):
            continue
        up = sum(y > x for x, y in zip(values, values[1:]))
        down = sum(y < x for x, y in zip(values, values[1:]))
        seen[key] = dict(n=len(values), first=values[0], last=values[-1], net=values[-1]-values[0],
                         max=max(values), increases=up, decreases=down, strictlyIncreasing=up == len(values)-1)
        if up >= 2 and not down:
            changes.append(key)
    return {"series":seen, "coverage":coverage, "investigate":changes}


def _session_state(output):
    """Keep unknown model residency separate from an operation without a model."""
    execution = output.get("execution") or {}
    if execution.get("sessionReused") is True:
        return "reused"
    if output.get("modelRequired") is False and not output.get("modelSha256") and not any(
            k in execution for k in ("sessionRuns", "sessionReused", "modelLoadMs", "inferenceMs")):
        return "not-applicable"
    return "new" if execution.get("sessionReused") is False else "unknown"


def _source(output):
    return {k: output.get(k) for k in ("inputSha256", "pixelSha256", "width", "height", "effectiveView",
            "domainSha256", "params", "modelRequired", "modelSha256")}


def _identity(mode):
    signatures=[]
    for o in mode.get("outputs", []):
        science = o.get("science") or {}
        checks, decisions = _structured(science)
        signatures.append(dict(source=_source(o), score=o.get("score"),
            science=[science.get("scope"), dict(checks), decisions],
            exports=[[f["role"], f["ext"]] for f in o["files"]],
            rasters=[[f.get(k) for k in ("role","width","height","bitDepth","colorType","sampleSha256")]
                     for f in o.get("files", []) if f.get("ext")=="png"]))
    return sha(signatures)


def _valid_interval(row, observation):
    """Both modes ran in sequence. Only compare timings contained in their measured interval."""
    accounted = 0
    for mode in observation["results"]:
        batch = mode.get("batchMs")
        imported = mode.get("importMs", 0)
        if not valid_number(batch) or not batch or not valid_number(imported):
            return False
        elapsed = mode.get("elapsedMs", batch + imported)
        if not valid_number(elapsed) or elapsed + 1 < batch + imported:
            return False
        accounted += elapsed
    # The page and the supervisor have distinct clocks. Allow 1 ms for rounding.
    elapsed = observation.get("elapsedMs", accounted)
    return valid_number(elapsed) and accounted <= elapsed + 1 and max(accounted, elapsed) <= row["spentSeconds"]*1000 + 1


def _pair_statistics(pairs, margin, max_slowdown, reasons):
    """Each entry is one matched job. Compare raw times before rounding any reported values."""
    cpu, candidate, savings = [], [], []
    ordered = defaultdict(list)
    losses = []
    floor, ceiling = Decimal(str(margin)), Decimal(str(max_slowdown))
    for _, repetition, order, a, b in pairs:
        cpu.append(a)
        candidate.append(b)
        x, y = Decimal(str(a)), Decimal(str(b))
        gain = (x-y)/x
        savings.append(gain)
        ordered[order].append(gain)
        if y > x:
            losses.append((-gain, repetition, order, a, b))
    wins = {k:sum(g > 0 and g >= floor for g in values) for k, values in ordered.items()}
    if any(wins[k]*2 <= len(v) for k,v in ordered.items()):
        reasons.add("gain-not-repeated-in-each-order")
    if median(candidate) >= median(cpu):
        reasons.add("no-median-improvement")
    if sum(Decimal(str(v)) for v in candidate) >= sum(Decimal(str(v)) for v in cpu):
        reasons.add("no-total-improvement")
    rank = (95*len(pairs)+99)//100-1
    if sorted(candidate)[rank] > sorted(cpu)[rank]:
        reasons.add("p95-increase")
    breaches = sum(loss[0] > ceiling for loss in losses)
    if breaches:
        reasons.add("paired-slowdown")
    worst = None
    if losses:
        ratio, repetition, order, a, b = max(losses)
        worst = dict(repetition=repetition, order=order, cpuMs=a, candidateMs=b,
                     extraMs=round(b-a, 6), relativeSlowdown=round(float(ratio), 6))
    return dict(cpuBatchMs=quantiles(cpu), candidateBatchMs=quantiles(candidate),
                medianRelativeSavings=round(float(median(savings)), 6),
                worstRelativeSavings=round(float(min(savings)), 6),
                savingsByOrder={k:round(float(median(v)), 6) for k,v in ordered.items()},
                winsAtMarginByOrder=wins, wins=sum(g > 0 for g in savings),
                regressions=len(losses), regressionsBeyondLimit=breaches, worstRegression=worst)


def _screen(rows, minimum, margin, max_slowdown, complete, expected_repeats):
    reasons = set()
    pairs, order = [], Counter()
    fingerprints, identities, sessions = set(), set(), set()
    proposed, scopes, inputs = set(), set(), set()
    references = 0
    # verify() already enforces unique job IDs and the allowed repetition range.
    if not complete or len(rows) != expected_repeats:
        reasons.add("incomplete-coverage")
    for row in rows:
        result = row.get("result") or {}
        request = row["request"]
        obs = result.get("observation", {})
        if len(row["attempts"]) != 1 or obs.get("restoredModes") or result.get("status") != "PASSED":
            reasons.add("failed-restarted-or-unverified")
            continue
        axes = result.get("axes", {})
        if any(axes.get(k) != "PASSED" for k in
               ("scientific", "functional", "differential", "acceleration", "cleanup")):
            reasons.add("insufficient-quality-evidence")
            continue
        if request.get("expectedReferences") and axes.get("reference") != "PASSED":
            reasons.add("reference-not-verified")
            continue
        modes = obs.get("results", [])
        if len(modes) != 2 or {m["requested"] for m in modes} not in (
                {"cpu","mixed"}, {"cpu","webgpu"},{"cpu","accelerated"}):
            reasons.add("not-a-cpu-accelerator-pair")
            continue
        if any(m.get("actual") not in (("mixed","webgpu") if m["requested"]=="accelerated" else (m["requested"],))
               or m.get("acceleration") != "proven" for m in modes):
            reasons.add("unverified-route")
            continue
        if not _valid_interval(row, obs):
            reasons.add("inconsistent-or-zero-duration")
            continue
        outputs = [o for m in modes for o in m.get("outputs", [])]
        states = {_session_state(o) for o in outputs}
        if "reused" in states or "unknown" in states:
            reasons.add("model-session-reused-or-unknown")
            continue
        if any(o.get("modelRequired") and not is_hash(o.get("modelSha256")) for o in outputs):
            reasons.add("unidentified-model")
            continue
        if any((m.get("lifecycle") or {}).get("anomalies") for m in modes):
            reasons.add("lifecycle-anomaly")
        cpu = next(m for m in modes if m["requested"] == "cpu")
        other = next(m for m in modes if m["requested"] != "cpu")
        if not math.isfinite(other["batchMs"] / cpu["batchMs"]):
            reasons.add("unrepresentable-ratio")
            continue
        proposed.add(other["actual"])
        sessions.add(row["attempts"][0]["session"])
        inputs.update(obs["inputs"])
        scopes.update(o["science"]["scope"] for o in outputs)
        references += axes.get("reference") == "PASSED"
        fingerprints.add(sha([source_for(obs), obs.get("truth"), request["paramsSha256"]]))
        identities.update(_identity(m) for m in modes)
        position = "cpu-first" if modes[0] is cpu else "accelerator-first"
        order[position] += 1
        pairs.append((row["attempts"][0]["sequence"], request["repetition"], position,
                      cpu["batchMs"], other["batchMs"]))
    if len(identities) > 1 or len(fingerprints) > 1:
        reasons.add("varying-source-score-or-output")
    if len(proposed) > 1 or len(sessions) > 1:
        reasons.add("mixed-route-or-session")
    if len(pairs) < minimum:
        reasons.add("too-few-pairs")
    if len(order) != 2 or abs(order["cpu-first"]-order["accelerator-first"]) > 1:
        reasons.add("unbalanced-order")
    elif len(sessions) == 1:
        # Journal sequence reflects actual execution order even after scheduling changes.
        chronological = sorted(pairs)
        if any(a[0] == b[0] or a[2] == b[2] for a,b in zip(chronological, chronological[1:])):
            reasons.add("non-alternating-order")
    result = dict(scope="completed-batch-wall-time", checkedPairs=len(pairs), total=len(rows),
                  candidate=next(iter(proposed)) if len(proposed) == 1 else None,
                  productBackend="webgpu" if len(proposed) == 1 else None,
                  session=next(iter(sessions)) if len(sessions) == 1 else None,
                  distinctEncodedInputs=len(inputs), sourceSets=len(fingerprints), order=dict(order),
                  oracleScopes=sorted(scopes), pairsWithIndependentReference=references)
    if pairs:
        result.update(_pair_statistics(pairs, margin, max_slowdown, reasons))
    result.update(decision="HOLD" if reasons else "RETEST_CANDIDATE", reasons=sorted(reasons))
    return result


def _identify(key):
    return dict(case=key[0], sample=key[1] or None, paramsSha256=key[2], device=key[3][0] or None,
                station=key[3][1] or None, binding=key[3][2],
                requested=key[4], actual=key[5], proof=key[6])


def _observation(key, modes):
    phase, source, status, session, position, states = key[7:]
    memory = [_memory(m) for m in modes]
    reuse = {state: n*len(modes) for state,n in Counter(states).items()}
    return {**_identify(key), "phase":phase, "source":source, "status":status,
            "session":session or None, "positionInJob":position if session else None, "n":len(modes),
            "importMs":quantiles(m.get("importMs") for m in modes),
            "batchMs":quantiles(m.get("batchMs") for m in modes),
            "importAndBatchMs":quantiles(m["batchMs"]+m["importMs"] for m in modes
                if valid_number(m.get("batchMs")) and valid_number(m.get("importMs"))),
            "modelSession":reuse, "sessionStateByImage":list(states),
            "firstPresentationMs":quantiles(m.get("proxy",{}).get("firstPresentationMs") for m in modes),
            "finalPresentationMs":quantiles(m.get("proxy",{}).get("finalMs") for m in modes),
            "engineMsPerImage":quantiles(o.get("ms") for m in modes for o in m.get("outputs",[])),
            "accountedPeakBytes":quantiles(r.get("peakAccountedBytes") for r in memory),
            "executionMs":{field:quantiles((o.get("execution") or {}).get(field) for m in modes
                           for o in m.get("outputs",[])) for field in ("modelLoadMs","loadMs","inferenceMs")}}


def analyze(doc, *, min_pairs=4, min_gain=.1, max_paired_slowdown=0):
    """Screen a verified campaign. Margins and per-pair slowdowns are fractions of CPU batch time.

    A candidate means repeat this measurement independently. The same source, model and session
    must have been observed in alternating order. No selection is installed in the Web product.
    """
    verify(doc)
    number(min_pairs, "minimum pairs", 4, 10000, integer=True)
    number(min_gain, "minimum gain", 0, 1)
    number(max_paired_slowdown, "maximum paired slowdown")
    first = first_in_session(doc)
    posts=station_index(doc)
    unpaired={p[role] for k in ("elaPairs","pcaPairs") for p in doc["summary"].get(k,{}).get("pairs",[])
              if p["status"]!="PASSED" for role in ("base","equalized")}
    cohorts = defaultdict(list)
    timings = defaultdict(list)
    compatibility = defaultdict(lambda: {"jobStatus":Counter(), "modeStatus":Counter(), "functional":Counter()})
    trends = defaultdict(list)
    incomplete = doc["summary"]["pending"] or doc["summary"]["missingFromSelection"]
    requested = unobserved = not_run = 0
    for row in doc["records"]:
        query, device = row["request"], row["device"]
        result = row.get("result") or {}
        observation = result.get("observation", {})
        post,origin,_=posts[query["id"]]
        signature = (query["case"], query["sample"] or "", query["paramsSha256"],(device or "",post or "",origin))
        if query["kind"] == "analysis" and "cpu" in query["modes"] and any(
                n in query["modes"] for n in ("webgpu","mixed","accelerated")):
            cohorts[signature].append(row)
        status = result.get("status", "PENDING")
        modes = {m["requested"]:m for m in observation.get("results", [])}
        verdicts = {m["requested"]:m["status"] for m in result.get("modes", [])}
        position = 0
        # A timeout before the reply does not identify which mode failed.
        for name in query["modes"]:
            requested += 1
            mode = modes.get(name, {})
            actual = mode.get("actual") or "unknown"
            proof = (mode.get("acceleration") or "unchecked") if mode else "unobserved"
            group = (*signature, name, actual, proof)
            functional = mode.get("functional", "unobserved")
            compatibility[group]["jobStatus"][status] += 1
            compatibility[group]["modeStatus"][verdicts.get(name, "UNOBSERVED")] += 1
            compatibility[group]["functional"][functional] += 1
            unobserved += not mode
            not_run += functional == "not-run"
            if mode and functional != "not-run":
                position += 1
            if functional != "passed":
                continue
            phase = temperature(row, mode, first)
            session = row["attempts"][0]["session"] if phase != "restarted" else ""
            outputs = mode.get("outputs", [])
            source = sha([source_for(observation), [_source(o) for o in outputs]])
            states = tuple(_session_state(o) for o in outputs)
            timings[(*group, phase, source, status, session, position, states)].append(mode)
            if session:
                key = (*group, source, session, states, status)
                trends[key].append((row["attempts"][0]["sequence"], _memory(mode), len(modes) > 1))

    observations = [_observation(k, modes) for k,modes in sorted(timings.items())]
    drifts = []
    signals = defaultdict(set)
    for k,points in sorted(trends.items()):
        if len(points) < 3:
            continue
        # The browser heap and origin also include the harness and retained reference PNGs.
        growth = _growth([x[1] for x in sorted(points, key=lambda x:x[0])])
        drifts.append({**_identify(k), "source":k[7], "session":k[8], "sessionStateByImage":list(k[9]),
                       "status":k[10], "n":len(points), "multiModeJobs":any(x[2] for x in points), **growth})
        signals[k[:4]].update(growth["investigate"])
    profile = doc["plan"]["profile"]
    screening = []
    for group,rows in sorted(cohorts.items()):
        entry = _screen(rows, min_pairs, min_gain, max_paired_slowdown, not incomplete, profile["repeat"])
        if any(row["request"]["id"] in unpaired for row in rows):
            entry["decision"]="HOLD"
            entry["reasons"]=sorted(set(entry["reasons"])|{"unconfirmed-variant-pair"})
        screening.append(dict(case=group[0], sample=group[1] or None, paramsSha256=group[2],
                              device=group[3][0] or None,station=group[3][1] or None,binding=group[3][2],
                              memorySignals=sorted(signals[group]), **entry))
    summary = {"groups":len(observations), "incomplete":bool(incomplete), "memorySeries":len(drifts),
               "memorySignals":sum(bool(v["investigate"]) for v in drifts),
               "requestedModes":requested, "unobservedModes":unobserved, "notRunModes":not_run,
               "screened":len(screening), "retest":sum(v["decision"] == "RETEST_CANDIDATE" for v in screening),
               "sourceExitCode":doc["summary"]["exitCode"]}
    result = {"schema":"sherloq.analysis/1", "source":doc["sha256"], "plan":doc["plan"]["id"],
              "build":doc["plan"]["build"], "target":profile["target"],
              "rules":{"minimumPairs":min_pairs, "minimumRelativeSavings":min_gain,
                       "maximumPairedSlowdown":max_paired_slowdown, "automaticSelection":False,
                       "memoryScope":"browser-session-after-cleanup", "memorySignalsAreAdvisory":True},
              "summary":summary, "observations":observations, "memoryTrends":drifts, "screening":screening,
              "routes":[{**_identify(k), "requestedCount":sum(counts["jobStatus"].values()),
                         **{name:dict(values) for name,values in counts.items()}}
                        for k,counts in sorted(compatibility.items())]}
    result["sha256"] = sha(result)
    return result
