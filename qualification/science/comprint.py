"""Compare existing FP32 tensor digests after return. They carry no distance information."""
from lab.codec import need
from .distance import digest

SCHEMA = "sherloq.comprint-fingerprint/1"
OPERATION = "jpeg.comprint"
HEADER = {"schema", "source", "scope", "width", "height", "dtype"}
GEOMETRY = ("index", "x", "y", "width", "height")


def _integer(value, minimum=0):
    return type(value) is int and minimum <= value <= 2**53 - 1


def observation(out):
    """Absence in an old packet is distinct from an invalid or oversized measurement."""
    if "comprintFingerprint" not in out:
        return {"omitted": "not-recorded"} if out["operation"] == OPERATION else None
    data = out["comprintFingerprint"]
    need(out["operation"] == OPERATION and out.get("modelRequired") is True
         and digest(out.get("modelSha256")), "unbound-comprint-fingerprint")
    need(type(data) is dict and data.get("schema") == SCHEMA, "invalid-comprint-fingerprint")
    if data.get("omitted") == "ambiguous-source":
        need(set(data) == {"schema", "omitted"}, "invalid-comprint-omission")
        return data
    need(data.get("source") in ("execution", "cachedComputation"), "invalid-comprint-source")
    if data.get("omitted") in ("invalid-metadata", "unbound"):
        need(set(data) == {"schema", "source", "omitted"}, "invalid-comprint-omission")
        return data
    plane = data.get("scope") == "plane"
    need(data.get("scope") in ("plane", "contexts") and data.get("dtype") in ("f32le", "f32be")
         and all(_integer(data.get(k), 1) and data[k] <= out[k] and (not plane or data[k] == out[k])
                 for k in ("width", "height")), "invalid-comprint-frame")
    if "omitted" in data:
        need(not plane and set(data) == HEADER | {"omitted", "count"} and data["omitted"] == "part-limit"
             and _integer(data["count"], 17), "invalid-comprint-omission")
        return data
    parts = data.get("parts")
    need(set(data) == HEADER | {"parts"} and type(parts) is list and 1 <= len(parts) <= (1 if plane else 16),
         "invalid-comprint-parts")
    for i, part in enumerate(parts):
        need(type(part) is dict and set(part) == {*GEOMETRY, "sha256"} and digest(part["sha256"])
             and _integer(part["index"]) and part["index"] == i, "invalid-comprint-part")
        for axis, key in (("x", "width"), ("y", "height")):
            need(_integer(part[axis]) and _integer(part[key], 1)
                 and part[axis] + part[key] <= data[key] and (not plane or part[key] == data[key]),
                 "invalid-comprint-geometry")
    return data


def paired(left, right):
    """Called after the source, decoded pixels, model, domain and task have been matched."""
    if left["operation"] != OPERATION:
        return None
    a, b = observation(left), observation(right)
    result = {"sources": [v.get("source") for v in (a, b)]}
    if "omitted" in a or "omitted" in b:
        return dict(result, state="omitted", omitted=[v.get("omitted") for v in (a, b)],
                    partCounts=[len(v["parts"]) if "parts" in v else v.get("count") for v in (a, b)])
    for name in ("scope", "dtype", "width", "height"):
        if a[name] != b[name]:
            return dict(result, state="incompatible", reason=name, values=[a[name], b[name]])
    result.update({k: a[k] for k in ("scope", "dtype", "width", "height")})
    if len(a["parts"]) != len(b["parts"]):
        return dict(result, state="incompatible", reason="part-count",
                    values=[len(v["parts"]) for v in (a, b)])
    changed = []
    for x, y in zip(a["parts"], b["parts"], strict=True):
        if any(x[k] != y[k] for k in GEOMETRY):
            return dict(result, state="incompatible", reason="geometry", index=x["index"])
        if x["sha256"] != y["sha256"]:
            changed.append(x["index"])
    return dict(result, state="different" if changed else "identical",
                partCount=len(a["parts"]), changedIndices=changed)
