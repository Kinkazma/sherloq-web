"""Replay decoded PNG measurements. Only an external contract grants the reference role."""
from __future__ import annotations

import math
import re
from .codec import HEX, Invalid, fields, names, need, number, json_equal

CHANNELS = {0: 1, 2: 3, 4: 2, 6: 4}
LAYOUT = ("width", "height", "colorType", "bitDepth")
_AUXILIARY = ("reference", "database", "median")
_MODEL = re.compile(r"^(?:ai\.|analysis\.|m2\.|jpeg\.comprint|various\.(?:ocr|median))")
_MODEL_ALGORITHM = re.compile(r"EfficientLoFTR|XFeat|ALIKED|LightGlue")
_ALIGNED = {"count", "changedPixels", "alphaChanged", "changedFraction", "bounds",
            "mae", "rmse", "psnrDb", "ssim", "maxAbs", "p95Abs", "p99Abs"}
_PEAK = {"maxXY", "maxChannel", "ssimMethod"}
_UNALIGNED = {"candidateSize", "candidateColorType", "candidateBitDepth"}


def needs_model(output):
    """Mirror the minimum observable model obligations in browser/engine.mjs.

    Explicit model use may add an obligation. A false or absent declaration
    cannot erase the requirement inherent in the operation or algorithm.
    """
    operation, params = output.get("operation"), output.get("params")
    return (output.get("modelRequired") is True or
            isinstance(operation, str) and _MODEL.match(operation) is not None or
            isinstance(params, dict) and _MODEL_ALGORITHM.search(str(params.get("algorithm", ""))) is not None)


def _digest(value):
    return isinstance(value, str) and HEX.fullmatch(value) is not None


def _exact(value, keys, label):
    fields(value, keys, label)
    need(set(value) == set(keys), f"Incomplete {label}")


def _slot(r):
    return (number(r.get("inputIndex"), "reference input index", 0, 15, integer=True),
            number(r.get("exportIndex"), "reference export index", 0, 63, integer=True))


def _layout(value):
    for axis in ("width", "height"):
        number(value.get(axis), axis, 1, 65535, integer=True)
    number(value.get("bitDepth"), "PNG depth", 8, 8, integer=True)
    need(type(value.get("colorType")) is int and value["colorType"] in CHANNELS, "Unsupported PNG layout")
    return tuple(value[k] for k in LAYOUT)


def _contract(c, i, n):
    """Recheck the complete reference identity even when replaying an exported request."""
    _exact(c, ("type", "version", "referenceId", "referenceRole", "referenceSha256", "operation",
               "variant", "params", "domain", "model", "inputSha256", "auxiliarySha256", "width",
               "height", "colorType", "bitDepth", "provenance"), "PNG contract")
    need(c["type"] == "png-exact" and c["version"] == "sherloq.png-exact/1" and
         c["referenceRole"] in ("qualified-web", "native") and isinstance(c["params"], dict),
         "Unknown reference type")
    for field in ("referenceId", "operation", "variant"):
        names([c[field]], field)
    need(all(_digest(c[k]) for k in ("referenceSha256", "inputSha256")) and
         all(c[k] is None or _digest(c[k]) for k in ("auxiliarySha256", "model")),
         "Invalid reference fingerprint")
    need(not needs_model(c) or _digest(c["model"]), "A learned reference must identify its model")
    need(isinstance(c["domain"], str) and re.fullmatch(r"[a-f0-9]{64}:" + f"{i}-{n}-(result|mask)",
         c["domain"]), "Reference domain does not match the slot")
    _layout(c)
    p = c["provenance"]
    _exact(p, ("producer", "revision", "backend", "independent", "evidenceSha256"), "provenance")
    for field in ("producer", "revision", "backend"):
        names([p[field]], field)
    need(p["independent"] is True and p["backend"].lower() not in ("unknown", "auto", "current")
         and _digest(p["evidenceSha256"]) and p["evidenceSha256"] != c["referenceSha256"],
         "An independent qualification record must be identified")


def parse_refs(entries, samples):
    need(isinstance(entries, list) and len(entries) <= 100000, "Invalid reference list")
    refs = {}
    for r in entries:
        fields(r, ("case", "sample", "inputIndex", "exportIndex", "path", "contract"), "reference binding")
        name = names([r.get("case")], "case id")[0]
        sample = r.get("sample")
        if sample is not None:
            names([sample], "sample", samples)
        i, n = _slot(r)
        key = (name, sample)
        slots = refs.setdefault(key, {})
        need((i, n) not in slots, "Duplicate reference slot")
        path = r.get("path")
        need(isinstance(path, str) and path.lower().endswith(".png") and
             all(s and not s.startswith(".") for s in path.split("/")) and
             not re.search(r"[\\:\x00-\x1f]", path), "Invalid reference path")
        c = r.get("contract")
        _contract(c, i, n)
        slots[i, n] = {"inputIndex": i, "exportIndex": n, "contract": c}
    return refs


def _auxiliary(values):
    # Version 1 binds one secondary input. Selecting the first of several
    # would permit a stale database while still matching the second photo.
    present = [values[k] for k in _AUXILIARY if values.get(k) is not None]
    need(len(present) <= 1, "Ambiguous auxiliary inputs for a PNG reference")
    return present[0] if present else None


def _input_count(row):
    # The built-in median witness emits three files without an explicit seed list.
    fixed = 3 if row.get("fixture") == "median-series" else 1
    return len(row.get("inputHashes") or row.get("series") or ()) or fixed


def _binding(row, descriptor):
    _exact(descriptor, ("inputIndex", "exportIndex", "contract"), "reference binding")
    i, n = _slot(descriptor)
    c = descriptor["contract"]
    _contract(c, i, n)
    need(row["kind"] == "analysis" and i < _input_count(row) and c["variant"] == row["config"] and
         c["operation"] == row["operation"], "Wrong task for this PNG reference")
    aux = _auxiliary(row.get("auxiliaryHashes", {}))
    if row.get("inputHashes"):
        need(row["inputHashes"][i] == c["inputSha256"], "Reference pinned to another source")
        need(c["auxiliarySha256"] == aux, "Reference pinned to another auxiliary input")
    return i, n


def bind_refs(row, mapping, required):
    slots = mapping.get((row["id"], row.get("sample")), {})
    if not slots and not required:
        return row
    expected = []
    for key, descriptor in sorted(slots.items()):
        need(key == _binding(row, descriptor), "Reference slot mismatch")
        expected.append(descriptor)
    missing = required and {i for i, n in slots} != set(range(_input_count(row)))
    return dict(row, expectedReferences=expected, missingReferences=missing)


def _identity(c, out, file, report, i, n, aux):
    """Check declared provenance and candidate binding. The proof itself remains external."""
    names([report.get("candidateId")], "candidate id")
    actual = names([out.get("actual")], "candidate backend")[0]
    producer = c["provenance"]["backend"]
    same = None if actual == "unknown" else actual == producer
    need(report["candidateId"] != c["referenceId"] and report.get("referenceId") == c["referenceId"]
         and report.get("role") == c["referenceRole"] and report.get("contract") == c["version"]
         and json_equal(report.get("provenance"), c["provenance"])
         and report.get("referenceBackend") == producer and report.get("candidateBackend") == actual
         and "sameBackend" in report and report["sameBackend"] is same, "Contradictory reference identity")
    need(c["inputSha256"] == out.get("inputSha256") and c["model"] == out.get("modelSha256")
         and type(out.get("modelRequired")) is bool and
         (not needs_model(out) or out["modelRequired"] and _digest(c["model"]))
         and _digest(out.get("domainSha256")) and c["domain"] == f"{out['domainSha256']}:{i}-{n}-{file.get('role')}"
         and report.get("domain") == "decoded-png-samples" and c["operation"] == out.get("operation")
         and json_equal(c["params"], out.get("params")) and c["auxiliarySha256"] == aux
         and (c["operation"] not in ("comparison.image", "noise.prnu") or _digest(aux)),
         "Unbound reference inputs, model or domain")
    need(report.get("referenceSha256") == c["referenceSha256"] and _digest(report.get("referenceSampleSha256"))
         and report.get("candidateSha256") == file.get("hash") and _digest(file.get("hash"))
         and report.get("candidateSampleSha256") == file.get("sampleSha256") and _digest(file.get("sampleSha256")),
         "Unbound reference digests")


def _measurements(reference, file, r, encoded, decoded):
    """Reconstruct exact equality from PNG facts, independently of any oracle status."""
    geometry = _layout(reference)
    candidate = _layout(file)
    w, h, color, _ = geometry
    channels = CHANNELS[color]
    need(_layout(r) == geometry and type(r.get("channels")) is int and r["channels"] == channels,
         "Wrong reported reference layout")
    same_file = encoded == file["hash"]
    if candidate != geometry:
        status = "wrong-shape" if candidate[:2] != geometry[:2] else "different-png-type"
        # This branch has no aligned samples. The same decoded byte stream
        # can have two shapes, so sample hashes alone cannot decide it.
        need(not same_file and r.get("status") == status and not (_ALIGNED | _PEAK).intersection(r)
             and (decoded != file["sampleSha256"] or w*h*channels == candidate[0]*candidate[1]*CHANNELS[candidate[2]])
             and json_equal(r.get("candidateSize"), list(candidate[:2]))
             and json_equal(r.get("candidateColorType"), candidate[2])
             and json_equal(r.get("candidateBitDepth"), candidate[3]),
             "Wrong reference layout verdict")
        return "FAILED_NUMERICAL"

    pixels, colors = w*h, 3 if channels > 2 else 1
    need(_ALIGNED <= r.keys() and not _UNALIGNED.intersection(r), "Incomplete or contradictory PNG comparison")
    count = number(r.get("count"), "sample count", pixels*colors, pixels*colors, integer=True)
    changed = number(r.get("changedPixels"), "changed pixels", 0, pixels, integer=True)
    alpha = number(r.get("alphaChanged"), "alpha changes", 0, changed if channels > colors else 0, integer=True)
    peak = number(r.get("maxAbs"), "peak difference", 0, 255, integer=True)
    mae = number(r.get("mae"), "mean difference", 0, peak)
    rmse = number(r.get("rmse"), "RMS difference", 0, peak)
    p95 = number(r.get("p95Abs"), "95th percentile", 0, peak, integer=True)
    p99 = number(r.get("p99Abs"), "99th percentile", p95, peak, integer=True)
    number(r.get("ssim"), "SSIM", -1, 1)
    fraction = number(r.get("changedFraction"), "changed fraction", 0, 1)
    passed = changed == 0
    need(fraction == changed/pixels and passed == (decoded == file["sampleSha256"]),
         "Reference verdict contradicts sample differences")
    # Identical files take a fast path. All other aligned files have band-level
    # peak coordinates and the SSIM implementation identified by comparePng.
    if not same_file or _PEAK.intersection(r):
        xy = r.get("maxXY")
        need(r.get("ssimMethod") == "8x8-box-population-colour" and isinstance(xy, list)
             and len(xy) == 2 and all(type(v) is int for v in xy)
             and 0 <= xy[0] < w and 0 <= xy[1] < h, "Invalid PNG peak location")
        channel = number(r.get("maxChannel"), "peak channel", 0, colors-1, integer=True)
        need(peak or (xy == [0, 0] and channel == 0), "Invalid zero-peak location")
    if peak:
        psnr = number(r.get("psnrDb"), "PSNR")
        need(0 < mae <= rmse and math.isclose(psnr, 20*math.log10(255/rmse), rel_tol=1e-10, abs_tol=1e-10),
             "Inconsistent PNG error metrics")
        # Samples are uint8. Bound total colour error by the changed pixels
        # and the peak. Alpha-only changes contribute no colour samples.
        least, most = max(1, changed-alpha), colors*changed
        total, squares = round(count*mae), round(count*rmse**2)
        need(peak+least-1 <= total <= peak*most and peak**2+least-1 <= squares <= peak*total
             and math.isclose(mae, total/count, rel_tol=1e-12)
             and math.isclose(rmse, math.sqrt(squares/count), rel_tol=1e-12),
             "Impossible PNG colour error totals")
        for q, value in ((.95, p95), (.99, p99)):
            rank = math.ceil(q*count)
            need((value == 0 and rank <= count-least) or
                 (value > 0 and rank > count-most and value*(count-rank+1) <= total),
                 "Impossible PNG quantile")
    else:
        # Colour metrics intentionally exclude alpha. An alpha-only change
        # still counts as a changed pixel and fails exact equivalence.
        need(alpha == changed and r.get("psnrDb") is None and r["ssim"] == 1,
             "Inconsistent zero colour difference")
    if passed:
        need(not peak and r.get("bounds") is None and
             r.get("status") == ("identical-file" if same_file else "exact-pixels"),
             "Reference pass contradicts raster evidence")
    else:
        bounds = r.get("bounds")
        need(not same_file and r.get("status") == "different" and isinstance(bounds, list)
             and len(bounds) == 4 and all(type(v) is int for v in bounds), "Invalid raster differences")
        x0, y0, x1, y1 = bounds
        need(0 <= x0 < x1 <= w and 0 <= y0 < y1 <= h and changed <= (x1-x0)*(y1-y0),
             "Invalid difference bounds")
        need(not peak or (x0 <= xy[0] < x1 and y0 <= xy[1] < y1), "PNG peak outside difference bounds")
    return "PASSED" if passed else "FAILED_NUMERICAL"


def current_png_status(a, left, b, right):
    """Compare two current renderings. Missing or contradictory facts prove neither outcome."""
    comp, baseline = right.get("comparison"), left.get("comparison")
    if not isinstance(comp, dict) or not isinstance(baseline, dict):
        return "INCONCLUSIVE"
    try:
        need(baseline == {"status": "baseline", "scientific": "INCONCLUSIVE"}
             and comp.get("role") == "current" and comp.get("domain") == "decoded-png-samples"
             and comp.get("scientific") == "INCONCLUSIVE" and "contract" in comp and comp["contract"] is None,
             "A current pair cannot supply an independent scientific verdict")
        names([comp.get("referenceId"), comp.get("candidateId")], "current pair identities")
        origin, target = a.get("actual"), b.get("actual")
        known = ("cpu", "mixed", "webgpu", "unknown")
        same = None if "unknown" in (origin, target) else origin == target
        need(origin in known and target in known and comp.get("referenceBackend") == origin
             and comp.get("candidateBackend") == target and "sameBackend" in comp and comp["sameBackend"] is same,
             "Contradictory PNG comparison backends")
        for file, side in ((left, "reference"), (right, "candidate")):
            need(_digest(file.get("hash")) and _digest(file.get("sampleSha256"))
                 and comp.get(side + "Sha256") == file["hash"] and
                 comp.get(side + "SampleSha256", file["sampleSha256"]) == file["sampleSha256"],
                 "Unbound current PNG")
        return _measurements(left, right, comp, left["hash"], left["sampleSha256"])
    except Invalid:
        return "INCONCLUSIVE"


def verify_refs(row, mode, source):
    expected = {}
    for descriptor in row.get("expectedReferences", []):
        key = _binding(row, descriptor)
        need(key not in expected, "Duplicate reference slot")
        expected[key] = descriptor["contract"]
    number(mode.get("expectedReferenceCount", 0), "reference count", len(expected), len(expected), integer=True)
    aux = _auxiliary(source) if expected else None
    for i, out in enumerate(mode["outputs"]):
        for n, file in enumerate(out["files"]):
            report = file.get("reference")
            if report is None:
                continue
            c = expected.get((i, n))
            need(c and file["ext"] == "png" and isinstance(report, dict) and report.get("scientific") in
                 ("PASSED", "FAILED_NUMERICAL", "INCONCLUSIVE"), "Unrequested reference result")
            if report["scientific"] == "INCONCLUSIVE":
                continue
            _identity(c, out, file, report, i, n, aux)
            status = _measurements(c, file, report, c["referenceSha256"], report["referenceSampleSha256"])
            need(report["scientific"] == status, "External verdict contradicts PNG measurements")


def reference_status(mode):
    """Every bound export and at least one per input must be verified for a batch pass."""
    expected = mode.get("expectedReferenceCount", 0)
    by_image = []
    for output in mode.get("outputs", []):
        complete = (not needs_model(output) or
                    output.get("modelRequired") is True and _digest(output.get("modelSha256")))
        by_image.append([f["reference"]["scientific"] if complete else "INCONCLUSIVE"
                         for f in output.get("files", []) if f.get("reference")])
    statuses = [s for group in by_image for s in group]
    if "FAILED_NUMERICAL" in statuses:
        return "FAILED_NUMERICAL"
    if type(expected) is int and expected > 0 and len(statuses) == expected and all(by_image) and set(statuses) == {"PASSED"}:
        return "PASSED"
    return "INCONCLUSIVE"
