"""Offline photo-level counts under an explicit normalized-score contract. No model execution."""
from __future__ import annotations

from collections import Counter
from operator import ge, le
from pathlib import Path

from .codec import IDENTIFIER, Invalid, need, number, sha
from .corpus import LABELS, ROLES, _json, audit
from .evidence import PASS, SUCCESSES, is_hash, source_for
from .plan import compile_plan
from .report import MERGED, verify


SCHEMA = "sherloq.population/1"
CONTRACT = "sherloq.score-contract/1"
BINARY = ("positive", "negative")
DIRECTIONS = {"higher-positive": ge, "lower-positive": le}
CONTROLS = {"photo": "negative", "generated": "positive", "splice": "positive",
            "copy-move": "positive", "repeated-pattern": "negative"}
EXAMPLES = 16


def _contract(path):
    _, digest, doc = _json(path)
    keys = {"schema", "case", "unit", "role", "score", "modelSha256",
            "orientation", "thresholds", "evidenceSha256"}
    need(isinstance(doc, dict) and set(doc) == keys and doc["schema"] == CONTRACT and
         doc["unit"] == "photo" and doc["role"] == "validation" and doc["score"] == "outputs[].score"
         and isinstance(doc["orientation"], str) and doc["orientation"] in DIRECTIONS,
         "Expected an explicit normalized photo-score contract")
    need(is_hash(doc["modelSha256"]) and is_hash(doc["evidenceSha256"]) and
         doc["modelSha256"] != doc["evidenceSha256"], "Missing model or score-definition evidence")
    cases = doc["case"]
    if isinstance(cases, str):
        mapping = {cases: None}
    else:
        need(isinstance(cases, dict) and set(cases) == set(BINARY) and
             all(isinstance(s, str) for s in cases.values()) and len(set(cases.values())) == 2,
             "Expected two distinct catalog cases for the two classes")
        mapping = {case: label for label, case in cases.items()}
    need(all(IDENTIFIER.fullmatch(k) for k in mapping), "Invalid catalog case")
    thresholds = doc["thresholds"]
    need(isinstance(thresholds, list) and 1 <= len(thresholds) <= 64, "Expected 1..64 thresholds")
    for t in thresholds:
        number(t, "normalized threshold", 0, 1)
    need(len(set(thresholds)) == len(thresholds), "Duplicate thresholds")
    return digest, doc, mapping


def _plan(doc, inputs, mapping):
    """Rebuild the assignment from the manifest, not just the successful records."""
    header = doc["plan"]
    profile = header["profile"]
    need(profile["repeat"] == 1 and is_hash(header["harness"]), "Expected a single, identified run per photo")
    try:
        plan = compile_plan(profile, input_path=inputs, source=header["harness"])
    except Invalid:
        # Selection diagnostics can otherwise echo private sample names.
        raise Invalid("Cannot recompile the declared profile and manifest") from None
    need(plan.fingerprint == header["id"], "Diagnostic differs from this catalog or manifest")
    scope = doc["assignment"] if doc["schema"] == MERGED else doc["partition"]
    _, expected = plan.shard(scope.get("index", 1), scope["total"])
    if doc["schema"] == MERGED:
        expected = {k: v for k, v in expected.items() if k not in ("index", "jobs")}
    need(sha(scope) == sha(expected), "Diagnostic assignment differs from the compiled plan")
    first = plan.jobs[0]
    need(len(first.modes) == 1 and {j.row["id"] for j in plan.jobs} == set(mapping),
         "Expected exactly the contracted cases with one mode")
    samples = {}
    for job in plan.jobs:
        row = job.row
        need(row["kind"] == "analysis" and row.get("sample") and row["fixtureSource"] == "provided"
             and not row["auxiliaryHashes"] and row["sample"] not in samples,
             "Expected unique, supplied photo samples without auxiliary inputs")
        need(job.modes == first.modes and all(row[k] == first.row[k] for k in
             ("config", "operation", "sizeMP")) and sha(row["params"]) == sha(first.row["params"]),
             "Cannot pool different recipes, sizes or modes")
        samples[row["sample"]] = job
    need(len({r["device"] for r in doc["records"] if r["device"] is not None}) <= 1,
         "Cannot pool different device fingerprints")
    if doc["schema"] == MERGED:
        need(len({sha(s["device"]["assets"]) for s in doc["shards"] if s["device"]}) <= 1,
             "Cannot pool different application assets")
    return plan, samples


def _admitted(plan, inputs, provenance):
    gate = audit(plan, inputs, provenance=provenance)
    stats = gate["summary"]
    need(gate["exitCode"] == 0 and stats["selected"] == stats["admitted"] == len(plan.jobs)
         and stats["separation"] in ("validation-only", "disjoint-declarations"),
         "Corpus admission or validation separation failed")
    _, manifest, data = _json(inputs)
    _, registry, details = _json(provenance)
    need(manifest == gate["manifestSha256"] and registry == gate["provenance"]["sha256"],
         "Documents changed during admission")
    annotations = {}
    for item in details["items"]:
        if item["role"] == "validation":
            identity = (item["label"], item.get("annotationSha256"))
            need(annotations.setdefault(item["sha256"], identity) == identity,
                 "Conflicting validation annotations, possibly outside the selection")
    return gate, data["samples"], {(r["sampleIndex"], r["fileIndex"]): r for r in details["items"]}


def _outputs(record, job):
    if record is None:
        return None, "outside-diagnostic"
    need(sha(record["request"]) == sha(job.request()), "Request drift")
    need(not any(a["status"] in SUCCESSES for a in record["attempts"][:-1]),
         "Multiple completed attempts for one job")
    result = record["result"]
    if result is None:
        return None, "pending"
    if result["status"] not in SUCCESSES:
        # A performance or cleanup failure can still expose duplicated decoded inputs.
        for mode in result.get("observation", {}).get("results", []):
            if mode.get("functional") == "passed":
                return mode["outputs"], "unsuccessful-job"
        return None, "unsuccessful-job"
    observation = result["observation"]
    need(set(source_for(observation)) == {"inputs"}, "Unexpected auxiliary data")
    return observation["results"][0]["outputs"], (
        None if result["axes"]["acceleration"] == PASS else "unverified-route")


def _photo(item, output, reason, model):
    """A missing measurement never becomes zero. Reject a contradictory one."""
    if output is None:
        return None, reason
    need((output["width"], output["height"]) == (item["width"], item["height"]),
         "Observed dimensions differ from provenance")
    if reason == "unsuccessful-job":
        return None, reason
    declared = output.get("modelSha256")
    need(declared is None or declared == model, "Scores do not identify the declared model")
    score = output.get("score")
    if score is not None:
        number(score, "normalized photo score", 0, 1)
    if not declared or output.get("modelRequired") is not True:
        reason = reason or "unverified-model"
    if not all(is_hash(output.get(k)) for k in ("pixelSha256", "domainSha256")):
        reason = reason or "unverified-input-domain"
    if score is None:
        reason = reason or "missing-score"
    return (None if reason else score), reason


def _positions(samples, jobs, records, items, mapping, contract):
    """Collapse exact repeats with identical facts only. Never choose the best attempt."""
    photos, seen_pixels, routes, views = {}, {}, set(), set()
    roles = Counter()
    for i, sample in enumerate(samples):
        job = jobs.get(sample["id"])
        if job is None:
            continue
        outputs, problem = _outputs(records.get(job.id), job)
        labels = [items[i, j] for j in range(len(sample["files"]))]
        need(len({item["role"] for item in labels}) == 1, "Do not mix study roles within a batch")
        expected = mapping[job.row["id"]]
        fixture = job.row["fixture"]
        # The catalog explicitly separates authentic photos and generated/edited controls.
        if fixture in CONTROLS:
            need(expected in (None, CONTROLS[fixture]), "Contract reverses the catalog controls")
            expected = CONTROLS[fixture]
        for j, item in enumerate(labels):
            role, label, content = (item[k] for k in ("role", "label", "sha256"))
            roles[role] += 1
            out = outputs[j] if outputs else None
            pixel = out.get("pixelSha256") if out else None
            if is_hash(pixel):
                need(pixel != contract["modelSha256"], "Model identity overlaps pixel evidence")
                other, other_role = seen_pixels.setdefault(pixel, (content, role))
                if "validation" in (role, other_role):
                    need(other == content and other_role == role,
                         "Repeated decoded photo under different encodings or roles")
            if role != "validation":
                continue
            need(not expected or label not in BINARY or expected == label,
                 "Binary label conflicts with the catalog or contract")
            score, reason = _photo(item, out, problem, contract["modelSha256"])
            if out and problem is None:
                routes.add(out["actual"])
                views.add(sha(out.get("effectiveView")))
            if label not in BINARY:
                score, reason = None, label + "-label"
            identity = sha([job.row["id"], label, item.get("annotationSha256"), reason,
                            {k: out.get(k) for k in ("score", "modelSha256", "modelRequired",
                             "domainSha256", "pixelSha256", "effectiveView", "actual")} if out else None])
            photo = dict(position={"sampleIndex": i, "fileIndex": j}, label=label, score=score,
                         reason=reason, origins=item["origins"], identity=identity)
            need(photos.setdefault(content, photo)["identity"] == identity,
                 "Ambiguous repeated photo, label or outcome")
    need(photos, "The selected plan contains no validation photos")
    need(len(routes) <= 1 and len(views) <= 1, "Mixed execution routes or effective views")
    return list(photos.values()), roles, next(iter(routes), None)


def _ratio(n, d):
    return {"numerator": n, "denominator": d, "value": n / d if d else None}


def _bounds(n, observed, total):
    """Extremes if all missing binary decisions were negative, or all positive."""
    return {"denominator": total, "missing": total - observed,
            "minimum": n / total if total else None,
            "maximum": (n + total - observed) / total if total else None}


def _at(photos, counts, threshold, baseline, compare):
    matrix = dict(TP=0, FP=0, TN=0, FN=0)
    events = {k: {"count": 0, "examples": []} for k in
              ("falseNegatives", "falsePositives", "lostSinceFirst", "newFalsePositivesSinceFirst")}

    def event(key, photo):
        group = events[key]
        group["count"] += 1
        if group["count"] <= EXAMPLES:
            group["examples"].append(photo["position"])

    for photo in photos:
        positive = photo["label"] == "positive"
        alert = compare(photo["score"], threshold)
        cell = ("T" if positive == alert else "F") + ("P" if alert else "N")
        matrix[cell] += 1
        if cell in ("FN", "FP"):
            event("falseNegatives" if positive else "falsePositives", photo)
            if compare(photo["score"], baseline) != alert:
                event("lostSinceFirst" if positive else "newFalsePositivesSinceFirst", photo)
    tp, fp, tn, fn = (matrix[k] for k in ("TP", "FP", "TN", "FN"))
    return dict(threshold=threshold, matrix=matrix, events=events,
                rates={"recall": _ratio(tp, tp + fn), "FPR": _ratio(fp, fp + tn),
                       "precision": _ratio(tp, tp + fp), "accuracy": _ratio(tp + tn, len(photos)),
                       "F1": _ratio(2 * tp, 2 * tp + fp + fn), "IoU": _ratio(tp, tp + fp + fn)},
                boundsIncludingUnscored={"recall": _bounds(tp, tp + fn, counts["positive"]),
                                        "FPR": _bounds(fp, fp + tn, counts["negative"])})


def evaluate(doc, inputs: Path, provenance: Path, contract: Path) -> dict:
    """Verify one diagnostic or collection and count only declared validation photos."""
    need(all(p is not None and not str(p).startswith(("//", "\\\\")) and "://" not in str(p)
             for p in (inputs, provenance, contract)), "Three local documents are required")
    digest, rule, mapping = _contract(contract)
    try:
        source = verify(doc)
        plan, jobs = _plan(doc, inputs, mapping)
    except Invalid:
        raise
    except (AttributeError, IndexError, KeyError, OSError, TypeError, ValueError, OverflowError):
        raise Invalid("Cannot verify or bind the diagnostic") from None
    gate, samples, items = _admitted(plan, inputs, provenance)
    need(all(rule["modelSha256"] not in (r["sha256"], *r["origins"], r["evidenceSha256"],
                                       r.get("annotationSha256")) for r in items.values()),
         "Model identity overlaps source or annotation evidence")
    records = {r["request"]["id"]: r for r in doc["records"]}
    photos, roles, observed = _positions(samples, jobs, records, items, mapping, rule)
    scored = [p for p in photos if p["reason"] is None]
    missing = [p for p in photos if p["reason"] is not None]
    counts = Counter(p["label"] for p in photos)
    used = Counter(p["label"] for p in scored)
    origins = Counter(h for p in photos for h in p["origins"])
    covered = Counter(h for p in scored for h in p["origins"])
    registry = gate["provenance"]
    summary = dict(sourceExitCode=source["exitCode"], exitCode=source["exitCode"] or (2 if missing else 0),
                   coverage="COMPLETE" if not missing else "PARTIAL" if scored else "NONE",
                   validationPositions=roles["validation"], duplicatePositions=roles["validation"] - len(photos),
                   photos=len(photos), scoredPhotos=len(scored), unscoredPhotos=len(missing),
                   photoCoverage=_ratio(len(scored), len(photos)),
                   distinctScores=len({p["score"] for p in scored}),
                   bothClassesObserved=all(used[k] > 0 for k in BINARY),
                   origins=len(origins), sharedOrigins=sum(n > 1 for n in origins.values()),
                   originsWithAnyScore=len(covered), originsFullyCovered=sum(covered[k] == v for k, v in origins.items()))
    report = dict(
        schema=SCHEMA, summary=summary, diagnosticSha256=doc["sha256"], planSha256=plan.fingerprint,
        contractSha256=digest, admissionSha256=gate["sha256"], manifestSha256=gate["manifestSha256"],
        provenanceSha256=registry["sha256"],
        task={k: rule[k] for k in ("case", "role", "unit", "score", "orientation", "modelSha256")},
        run=dict(requestedMode=plan.jobs[0].modes[0], observedMode=observed, plannedJobs=len(plan.jobs),
                 reportedJobs=len(records), attempts=source["attempts"], retries=source["retries"],
                 recoveredJobs=source["recoveredJobs"], pendingJobs=source["pending"]),
        positionsByRole={k: {"registry": registry["roles"].get(k, 0), "selected": roles[k]} for k in ROLES},
        separation=registry["separation"], coverageByLabel={k: _ratio(used[k], counts[k]) for k in LABELS},
        exclusions=dict(reasons=dict(Counter(p["reason"] for p in missing)),
                        examples=[dict(p["position"], reason=p["reason"]) for p in missing[:EXAMPLES]]),
        thresholds=[_at(scored, counts, t, rule["thresholds"][0], DIRECTIONS[rule["orientation"]])
                    for t in rule["thresholds"]],
        limits=dict(evidenceContentsVerified=False, modelExecuted=False, labelsIndependentlyVerified=False,
                    deploymentDecision=False, independentPhotosAssumed=False, pixelLocalizationAssessed=False,
                    preRegistrationVerified=False, trainingSeparationVerified=False))
    report["sha256"] = sha(report)
    return report
