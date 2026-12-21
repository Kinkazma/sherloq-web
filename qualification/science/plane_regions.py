"""Read the optional spatial counts on the workstation, never on a test device."""
from math import floor, fsum

from lab.codec import HEX, need
from port.panels import SCIENCE_HASH, annotations
from .fields import _records

KEY = "planeRegions"
SCHEMA = "sherloq.plane-regions/1"
OP = "ai.clones.segmentation"
VARIANT = "mgcfdn-mpdn"
OMISSIONS = ("archive", "mode-limit", "layout", "domain", "metadata", "partial",
             "non-binary", "non-probability", "trace")
CELLS = ("outside", "sourceOnly", "targetOnly", "both")
FIELDS = {"map": "<f4", "mask": "|u1", "analyzed": "|u1"}


def _binding(out):
    index = annotations(SCIENCE_HASH)
    matches = [p for p in index.values() if p["sha256"] == out.get("inputSha256")]
    need(len(matches) == 1, "unbound-region-photo")
    photo = matches[0]
    pair = photo
    if photo["action"] == "control":
        # A control has no truth-positive rectangle. Use the standard
        # translation's windows solely to describe where responses occurred.
        pair = index.get(photo["id"].removesuffix("-control")+"-translate")
    need(pair and pair["control"] == photo["control"] and "source" in pair
         and "target" in pair and pair["origin"] == photo["origin"], "unbound-region-pair")
    model = out.get("modelSha256")
    need(out.get("operation") == OP and isinstance(out.get("params"), dict)
         and out["params"].get("variant") == VARIANT and out.get("modelRequired") is True
         and isinstance(model, str) and HEX.fullmatch(model)
         and all(type(out.get(k)) is int and out[k] == photo[k] == pair[k]
                           for k in ("width", "height")), "unbound-plane-regions")
    return photo, pair


def _areas(pair):
    def area(rect):
        x, y, u, v = rect
        return (u-x)*(v-y)
    a, b = pair["source"], pair["target"]
    both = max(0, min(a[2], b[2])-max(a[0], b[0]))*max(0, min(a[3], b[3])-max(a[1], b[1]))
    return [pair["width"]*pair["height"]-area(a)-area(b)+both, area(a)-both, area(b)-both, both]


def _counts(values, size):
    return type(values) is list and len(values) == size and all(type(n) is int and n >= 0 for n in values)


def _check_planes(file, row, pair):
    planes, _ = _records(file)
    for name, kind in FIELDS.items():
        field, values = planes.get(name, (None, None))
        need(values is not None and field["dtype"] == kind and 0 <= field["min"] <= field["max"] <= 1
             and all(field[k] == pair[k] for k in ("width", "height")), "unbound-region-plane")
    analyzed, mask = planes["analyzed"], planes["mask"]
    need(analyzed[0]["min"] == analyzed[0]["max"] == 1
         and sum(analyzed[1]["sums"]) == row["analyzedOnes"]
         and sum(mask[1]["sums"]) == sum(row["maskOnes"]), "inconsistent-region-mask")
    field, values = planes["map"]
    bins = row["counts"]
    low = sum(v[0]*sum(v[1:]) for v in bins)
    high = sum(min(v[0]+1, 256)*sum(v[1:]) for v in bins)
    scaled_sum = fsum(values["sums"])*256
    need(floor(field["min"]*256) == bins[0][0] and floor(field["max"]*256) == bins[-1][0]
         and low-1e-6 <= scaled_sum <= high+1e-6, "inconsistent-region-bins")
    return {k: planes[k][0]["sha256"] for k in FIELDS}


def read(out):
    """Absence, explicit omission and actual zero detections are three distinct states."""
    records = [(i, f) for i, f in enumerate(out["files"]) if KEY in f]
    if not records:
        return None
    photo, pair = _binding(out)
    i, file = records[0]
    row = file[KEY]
    need(len(records) == 1 and file.get("ext") == "npz" and file.get("role") == "result"
         and type(row) is dict and row.get("schema") == SCHEMA, "invalid-plane-regions")
    if "omitted" in row:
        need(set(row) == {"schema", "omitted"} and row["omitted"] in OMISSIONS, "invalid-region-omission")
        return dict(state="omitted", reason=row["omitted"], exportIndex=i)
    need(set(row) == {"schema", "unit", "field", "width", "height", "source", "target",
                      "binning", "counts", "maskOnes", "analyzedOnes"}
         and row["unit"] == "original-pixel" and row["field"] == "map"
         and row["binning"] == "floor-256-probability"
         and all(type(row[k]) is int and row[k] == pair[k] for k in ("width", "height"))
         and all(_counts(row[k], 4) and row[k] == pair[k] for k in ("source", "target")),
         "invalid-region-frame")
    areas = _areas(pair)
    bins, ones = row["counts"], row["maskOnes"]
    need(type(row["analyzedOnes"]) is int and row["analyzedOnes"] == sum(areas)
         and _counts(ones, 4) and all(n <= a for n, a in zip(ones, areas)), "invalid-region-coverage")
    need(type(bins) is list and 1 <= len(bins) <= 257
         and all(_counts(b, 5) and b[0] <= 256 and sum(b[1:]) > 0 for b in bins)
         and all(u[0] < v[0] for u, v in zip(bins, bins[1:]))
         and [sum(b[j] for b in bins) for j in range(1, 5)] == areas, "invalid-region-histogram")
    hashes = _check_planes(file, row, pair)
    return dict(state="observed", exportIndex=i, hashes=hashes, sample=photo["id"],
                control=photo["id"] == pair["control"], areas=areas, ones=ones, bins=bins)
