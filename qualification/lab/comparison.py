"""Align repeated observations by use case, never by position in a report."""
from __future__ import annotations

from collections import Counter, defaultdict
from decimal import Decimal
from statistics import median
import re

from .codec import json_equal, need, number, sha
from .evidence import SUCCESSES, is_hash, source_for, valid_number
from .report import quantiles, verify


def devices(doc):
    return doc.get("devices") or ({doc["device"]["id"]: doc["device"]} if doc.get("device") else {})


def fragments(doc):
    """Keep the original per-shard device and sessions, even when capabilities collide."""
    if "shards" not in doc:
        yield doc, doc["records"]
        return
    cursor=0
    for meta,n in zip(doc["shards"],doc["assignment"]["counts"],strict=True):
        yield meta,doc["records"][cursor:cursor+n]
        cursor+=n
    need(cursor==len(doc["records"]), "Incomplete shard partition")


def station(profile, sessions):
    planned=profile.get("rotation",{}).get("station")
    bindings=[s.get("sample",{}).get("relay") for s in sessions]
    if any(v is not None for v in bindings):
        need(all(isinstance(v,dict) and v==bindings[0] and is_hash(v.get("lease")) for v in bindings),
             "Mixed execution leases")
        key,source=bindings[0].get("station"),"lease"
    else:
        key,source=planned,("profile" if planned is not None else "unbound")
    need(all(v is None or isinstance(v,str) and re.fullmatch("[0-9a-f]{32}",v) for v in (planned,key))
         and (source!="lease" or key is not None), "Unknown station token")
    return key,source,planned


def station_index(doc):
    result={}
    for meta,rows in fragments(doc):
        binding=station(doc["plan"]["profile"],meta["sessions"])
        for r in rows:
            result[r["request"]["id"]]=binding
    return result


def index(doc):
    rows = {}
    for row in doc["records"]:
        query = row["request"]
        key = (query["case"], query.get("sample") or "", query["repetition"])
        need(key not in rows, "Non-unique repetition")
        rows[key] = row
    return rows


def first_in_session(doc):
    values = {}
    for row in doc["records"]:
        for attempt in row["attempts"]:
            first = values.get(attempt["session"])
            if not first or first["sequence"] > attempt["sequence"]:
                values[attempt["session"]] = attempt
    return {entry["attempt"] for entry in values.values()}


def temperature(row, mode, first):
    """Report facts about this browser session. Session age is not a cache hit."""
    observation = row["result"]["observation"]
    if len(row["attempts"]) != 1 or observation.get("restoredModes"):
        return "restarted"
    initial = row["attempts"][0]["attempt"] in first
    prev = [m["requested"] for m in observation["results"] if m["functional"] != "not-run"]
    return "session-first" if initial and prev and prev[0] == mode["requested"] else "session-subsequent"


def _policy(doc):
    p = doc["plan"]["profile"]["requirements"]
    return {k: sorted(v) if k in ("axes", "capabilities") else v for k, v in p.items()}


def _structured(science):
    """Compare only explicit decision fields. Serialized metadata may include timings."""
    identifiers = Counter()
    decisions = []
    for check in science.get("checks", []):
        key = check.get("id")
        identifiers[key] += 1
        stats = check.get("stats") or {}
        if not isinstance(stats, dict):
            continue
        keys = ("observed", "threshold", "decision", "vote", "votes", "verdict", "missed", "positive",
                "regions", "required", "eligible",
                "tp", "fp", "tn", "fn", "confusion", "sourceCoverage", "targetCoverage")
        selected = {k: stats[k] for k in keys if k in stats}
        if selected:
            decisions.append([key, selected])
    return identifiers, sorted(decisions, key=sha)


def _score(a, b, changes, tolerance, threshold):
    x, y = a.get("score"), b.get("score")
    if x is None and y is None:
        return None
    if x is None or y is None:
        changes.add("score-missing")
        return None
    if tolerance is None and threshold is None:
        if x != y:
            changes.add("score-changed-without-contract")
        return {"values": [x, y], "contract": False}
    if not all(valid_number(n) and n <= 1 for n in (x, y)):
        changes.add("score-outside-normalized-domain")
        return None
    diff = abs(Decimal(str(x)) - Decimal(str(y)))
    if tolerance is not None and diff > Decimal(str(tolerance)):
        changes.add("score-outside-tolerance")
    flip = threshold is not None and (x >= threshold) != (y >= threshold)
    if flip:
        changes.add("decision-flip")
    return {"values": [x, y], "abs": float(diff), "changedDecision": flip if threshold is not None else None}


def _outputs(left, right, changes, notes, tolerance, threshold):
    def contract(o):
        return [(f["role"], f["ext"]) for f in o["files"]]
    compared = []
    if len(left) != len(right):
        changes.add("image-count-changed")
        return compared
    for i, (a, b) in enumerate(zip(left, right)):
        pair = {"index": i, "rasters": 0}
        compared.append(pair)
        if a.get("photo") or b.get("photo"):
            probes=[o.get("photo") or {} for o in (a,b)]
            if not json_equal(probes[0].get("client"),probes[1].get("client")):
                changes.add("photo-client-decoding-changed")
            if probes[0].get("exportSha256")!=probes[1].get("exportSha256"):
                changes.add("photo-export-changed")
            if any(not json_equal(probes[0].get(k),probes[1].get(k)) for k in ("default","none","withoutICC")):
                notes.add("photo-browser-control-changed")
        if any(not json_equal(a.get(k), b.get(k)) for k in ("inputSha256", "width", "height", "operation", "params",
                                              "pixelSha256", "domainSha256", "effectiveView")):
            changes.add("decoded-input-or-domain-changed")
            continue
        if not is_hash(a.get("domainSha256")) or not is_hash(a.get("pixelSha256")):
            changes.add("unverified-input-domain")
            continue
        if a.get("modelRequired") or b.get("modelRequired"):
            if not all(is_hash(o.get("modelSha256")) for o in (a, b)):
                changes.add("model-unidentified")
                continue
        if a.get("modelSha256") != b.get("modelSha256"):
            changes.add("model-changed")
            continue
        score = _score(a, b, changes, tolerance, threshold)
        if score:
            pair["score"] = score
        scopes = [(o.get("science") or {}) for o in (a, b)]
        if scopes[0].get("scope") != scopes[1].get("scope"):
            changes.add("oracle-scope-changed")
        if scopes[0].get("status") == "PASSED" and scopes[1].get("status") != "PASSED":
            changes.add("oracle-proof-lost")
        (ids_a, decisions_a), (ids_b, decisions_b) = map(_structured, scopes)
        if ids_a != ids_b:
            changes.add("oracle-checks-changed")
        if not json_equal(decisions_a, decisions_b):
            changes.add("structured-decision-changed")
        if contract(a) != contract(b):
            changes.add("export-structure-changed")
            continue
        for f, g in zip(a["files"], b["files"]):
            if f["role"] == "scope":
                continue
            if f["ext"] != "png":
                if not is_hash(f.get("hash")) or not is_hash(g.get("hash")):
                    notes.add("unhashed-structured-output")
                elif f["hash"] != g["hash"]:
                    notes.add("structured-bytes-differ")
                if not all(s.get("status") == "PASSED" for s in scopes) and (
                        not is_hash(f.get("hash")) or f.get("hash") != g.get("hash")):
                    changes.add("unverified-structured-output")
                continue
            shape = ("width", "height", "bitDepth", "colorType")
            if not all(k in f and k in g for k in shape) or any(f[k] != g[k] for k in shape):
                changes.add("raster-geometry-changed")
            elif not all(is_hash(x.get("sampleSha256")) for x in (f, g)):
                changes.add("no-decoded-digest")
            else:
                pair["rasters"] += 1
                if f["sampleSha256"] != g["sampleSha256"]:
                    changes.add("decoded-raster-changed")
                elif f.get("hash") != g.get("hash"):
                    notes.add("encoding-changed-only")
    return compared


def _scenario(kind,a,b,changes,notes):
    """Compare stable evidence, excluding durations, archive dates and generated IDs."""
    if kind not in ("studio","views","archive","residence"):
        notes.add("scenario-checks-only")
        return None
    left,right=a[kind],b[kind]
    if kind=="studio":
        fields=("scenario","sourceSha256","width","height","operation","steps","comparisons",
                "recompression","minimum","grown","restored","samples","total","faces","varianceTerms")
        if left.get("renderer")!=right.get("renderer"):
            notes.add("renderer-changed")
    elif kind=="views":
        fields=("scenario","sourceSha256","width","height","requested","observed","quality","calibration",
                "codec","levels")
    elif kind=="residence":
        fields=("scenario","order","clients","exportsReleased")
        if [x["pixelSha256"] for x in left["loads"]]!=[x["pixelSha256"] for x in right["loads"]]:
            changes.add("residence-raster-changed")
    else:
        fields=("scenario","gradient","tools","sizes")
        def proof(x):
            output=[[r["slot"],r["entries"],r["pngCount"],r["pdfPages"],r["pdfMethods"]] for r in x["records"]]
            frames=[[f["sourcePixelSha256"],*[m["pixelSha256"] for m in f["native"]]]
                    for f in x.get("frames",[x])]
            return output,frames
        pa,pb=proof(left),proof(right)
        if pa[0]!=pb[0]:
            changes.add("archive-content-counts-changed")
        if pa[1]!=pb[1]:
            changes.add("archive-raster-changed")
    if any(not json_equal(left.get(k),right.get(k)) for k in fields):
        changes.add("scenario-result-changed")
    return kind


def compare(baseline, candidate, *, slowdown=0.15, tolerance=None, threshold=None):
    """A screening signal, not a significance test or an independent scientific oracle."""
    for doc in (baseline, candidate):
        verify(doc)
    number(slowdown, "slowdown", 0, 1000)
    if threshold is not None:
        number(threshold, "threshold", 0, 1)
    if tolerance is not None:
        number(tolerance, "score tolerance", 0, 1)
    a, b = index(baseline), index(candidate)
    posts_a,posts_b=station_index(baseline),station_index(candidate)
    first_a, first_b = first_in_session(baseline), first_in_session(candidate)
    issues, contextual = Counter(), Counter()
    pairs = []
    times = defaultdict(list)
    if baseline["sha256"] == candidate["sha256"]:
        issues["same-observation"] += 1
    if not json_equal(_policy(baseline), _policy(candidate)):
        issues["requirements-changed"] += 1
    for label, doc in (("baseline", baseline), ("candidate", candidate)):
        if doc["summary"]["exitCode"] != 0:
            issues[label+"-not-accepted"] += 1
        if doc["summary"]["missingFromSelection"]:
            issues[label+"-partial-plan"] += 1
    for key in sorted(a.keys() | b.keys()):
        left, right = a.get(key), b.get(key)
        info = {"case": key[0], "sample": key[1] or None, "repetition": key[2], "modes": []}
        pairs.append(info)
        changes, notes = set(), set()
        if not left or not right:
            changes.add("new-case" if right else "missing-case")
        else:
            qa, qb = left["request"], right["request"]
            pa,pb=posts_a[qa["id"]],posts_b[qb["id"]]
            info["stations"]=[dict(key=x[0],source=x[1]) for x in (pa,pb)]
            if pa[:2]!=pb[:2]:
                notes.add("different-station-or-binding")
            ra, rb = left.get("result") or {}, right.get("result") or {}
            oa, ob = ra.get("observation", {}), rb.get("observation", {})
            sa, sb = ra.get("status", "PENDING"), rb.get("status", "PENDING")
            info.update(status=[sa, sb], devices=[left["device"], right["device"]])
            if {r["attempt"] for r in left["attempts"]}.intersection(r["attempt"] for r in right["attempts"]):
                changes.add("reused-attempt")
            if not json_equal(qa.get("expectedReferences"), qb.get("expectedReferences")):
                changes.add("reference-contract-changed")
            if any(qa.get(k) != qb.get(k) for k in ("operation", "config", "kind", "sizeMP", "fixture",
                    "paramsSha256", "series", "gesture", "fixtureSource", "excluded", "portableControl",
                    "jpegComponents", "elaPair", "pcaPair", "native", "nativeControl")):
                changes.add("case-definition-changed")
            if sa == sb == "SKIPPED":
                notes.add("excluded")
            elif sa not in SUCCESSES or sb not in SUCCESSES:
                changes.add("lost-success" if sa in SUCCESSES else "unresolved-baseline")
            elif sa != sb:
                changes.add("acceptance-changed")
            if source_for(oa) != source_for(ob):
                changes.add("encoded-inputs-changed")
            if not json_equal(oa.get("truth"), ob.get("truth")):
                changes.add("annotations-changed")
            if left["device"] != right["device"]:
                notes.add("different-device-or-browser")
            if qa["modes"] != qb["modes"]:
                notes.add("mode-order-changed")
            by_mode = [{m["requested"]: m for m in x.get("results", [])} for x in (oa, ob)]
            timing_candidates = []
            for name in sorted(set(qa["modes"]) | set(qb["modes"])):
                ma, mb = (d.get(name) for d in by_mode)
                m = {"requested": name, "actual": [(r or {}).get("actual") for r in (ma, mb)]}
                info["modes"].append(m)
                if sa == sb == "SKIPPED":
                    continue
                if not ma or not mb:
                    changes.add("missing-mode")
                    continue
                if not all(r.get("functional") == "passed" for r in (ma, mb)):
                    changes.add("incomplete-mode")
                    continue
                if ma.get("actual") != mb.get("actual"):
                    changes.add("actual-route-changed")
                if ma.get("acceleration") == "proven" and mb.get("acceleration") != "proven":
                    changes.add("route-proof-lost")
                if changes & {"case-definition-changed", "encoded-inputs-changed", "annotations-changed"}:
                    continue
                if qa["kind"] == "analysis":
                    m["images"] = _outputs(ma["outputs"], mb["outputs"], changes, notes, tolerance, threshold)
                else:
                    comparison=_scenario(qa["kind"],ma,mb,changes,notes)
                    if comparison:
                        m["scenario"]=comparison
                ta, tb = temperature(left, ma, first_a), temperature(right, mb, first_b)
                elapsed = [ma.get("batchMs"), mb.get("batchMs")]
                if all(valid_number(t) for t in elapsed):
                    m["batchMs"] = elapsed
                    m["session"] = [ta, tb]
                    if (ta == tb != "restarted" and not notes.intersection(
                            {"different-device-or-browser", "mode-order-changed", "different-station-or-binding"}) and
                            ma.get("acceleration") == mb.get("acceleration") == "proven" and min(elapsed)>0):
                        timing_candidates.append(((key[0],key[1],name,ma["actual"],left["device"],ta,
                                                   pa[0] or "",pa[1]),elapsed))
            if not changes and "requirements-changed" not in issues:
                for group, elapsed in timing_candidates:
                    times[group].append(elapsed)
        info.update(review=sorted(changes), notes=sorted(notes))
        issues.update(changes)
        contextual.update(notes)
    timings = []
    for (case, sample, requested, actual, device, timing, post, source), values in sorted(times.items()):
        x, y = zip(*values)
        typical_a = median(Decimal(str(v)) for v in x)
        typical_b = median(Decimal(str(v)) for v in y)
        ratio = float(typical_b / typical_a)
        review = len(values) >= 3 and typical_b > typical_a * (1+Decimal(str(slowdown)))
        if review:
            issues["median-slowdown"] += 1
        timings.append({"case": case, "sample": sample or None, "requested": requested, "observed": actual,
            "device": device,"station": post or None,"binding":source,
            "phase": timing, "baselineMs": quantiles(x), "candidateMs": quantiles(y),
            "medianRatio": round(ratio, 6), "review": review, "enoughRepeats": len(values) >= 3})
    checked = sum(1 for pair in pairs for mode in pair["modes"] for image in mode.get("images", [])
                  if "abs" in image.get("score", {}))
    if (tolerance is not None or threshold is not None) and not checked:
        issues["score-policy-not-exercised"] += 1
    summary = {"paired": len(a.keys() & b.keys()), "union": len(pairs), "scoresCompared": checked,
               "issues": dict(issues),
               "notes": dict(contextual), "timingsCompared": sum(t["enoughRepeats"] for t in timings),
               "exitCode": 2 if issues else 0}
    result = {"schema": "sherloq.comparison/1", "baseline": baseline["sha256"], "candidate": candidate["sha256"],
              "policy": {"slowdown": slowdown, "scoreTolerance": tolerance, "threshold": threshold,
                         "minimumRepetitions": 3}, "summary": summary, "pairs": pairs, "timings": timings}
    result["sha256"] = sha(result)
    return result
