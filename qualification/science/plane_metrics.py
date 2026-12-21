"""Derived only after collection. Per-image pixel counts, never detector calibration."""
from lab.codec import need
from .plane_regions import CELLS, read


def _stats(areas, ones, control):
    """Union of source and target for copy-move. No positives on the control."""
    truth = 0 if control else sum(areas[1:])
    tp = 0 if control else sum(ones[1:])
    fp = sum(ones)-tp
    fn = truth-tp
    tn = sum(areas)-truth-fp
    def fraction(num, den):
        return num/den if den else None
    return dict(TP=tp, FP=fp, TN=tn, FN=fn,
                recall=fraction(tp, truth), falsePositiveRate=fraction(fp, tn+fp),
                precision=fraction(tp, tp+fp), accuracy=fraction(tp+tn, sum(areas)),
                f1=fraction(2*tp, 2*tp+fp+fn), iou=fraction(tp, tp+fp+fn))


def measure(out, cutoff=128):
    r = read(out)
    if not r or r["state"] != "observed":
        return r
    need(type(cutoff) is int and 0 <= cutoff <= 256, "invalid-region-cutoff")
    def metrics(ones):
        return dict(positive=dict(zip(CELLS, ones)), **_stats(r["areas"], ones, r["control"]))
    threshold = [sum(b[j] for b in r["bins"] if b[0] >= cutoff) for j in range(1, 5)]
    return dict(state="observed", unit="original-pixel", exportIndex=r["exportIndex"],
                truth="none" if r["control"] else "source-union-target",
                areas=dict(zip(CELLS, r["areas"])), mask=dict(rule="exported-mask", **metrics(r["ones"])),
                map=dict(rule="projected-probability-ge", threshold=cutoff/256, **metrics(threshold)))


def paired(a, b):
    """Compare paired histograms. They do not determine cross-image pixel overlap."""
    left, right = read(a), read(b)
    if not left and not right:
        return None
    states = [r["state"] if r else "not-recorded" for r in (left, right)]
    if states != ["observed", "observed"]:
        return dict(state="unavailable", observations=states,
                    reasons=[r.get("reason") if r else None for r in (left, right)])
    need(left["sample"] == right["sample"] and left["exportIndex"] == right["exportIndex"]
         and a["modelSha256"] == b["modelSha256"], "unpaired-region-input")
    same = {k: v == right["hashes"][k] for k, v in left["hashes"].items()}
    need((not same["map"] or left["bins"] == right["bins"])
         and (not same["mask"] or left["ones"] == right["ones"]), "inconsistent-region-trace")
    i = left["exportIndex"]
    need(a["files"][i].get("hash") != b["files"][i].get("hash") or all(same.values()),
         "inconsistent-region-archive")
    # Total variation per region, not an estimate of pixel-level displacement.
    def histogram(row):
        return {b[0]:b[1:] for b in row["bins"]}
    u, v = histogram(left), histogram(right)
    def distance(j, n):
        if not n:
            return None
        empty = (0, 0, 0, 0)
        return sum(abs(u.get(k, empty)[j]-v.get(k, empty)[j]) for k in u.keys()|v.keys())/(2*n)
    return dict(state="paired", unit="original-pixel", identical=same, exportIndex=i,
                maskPositiveDelta={name:y-x for name, x, y in zip(CELLS, left["ones"], right["ones"])},
                mapTotalVariation={name:distance(j, n) for j, (name, n)
                                   in enumerate(zip(CELLS, left["areas"]))})
