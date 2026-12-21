"""Original-image facts returned by the product. Admission occurs only after transfer."""
from math import isfinite

from lab.codec import need

OPS={"ai.localization.focal","ai.localization.adaifl"}
KEYS={"positive","pixels","maximum","threshold","minimumPixels"}


def summary(out):
    if "localization" not in out:
        return None
    facts=out["localization"]
    need(out.get("operation") in OPS and isinstance(facts,dict) and
         KEYS<=set(facts)<=KEYS|{"bbox"},"invalid-localization")
    w,h=out["width"],out["height"]
    pixels,minimum=facts["pixels"],facts["minimumPixels"]
    peak,threshold=facts["maximum"],facts["threshold"]
    need(type(pixels) is int and 0<=pixels<=w*h and type(minimum) is int and minimum>0 and
         all(type(x) in (float,int) and isfinite(x) for x in (threshold,peak)) and
         0<=threshold<=1 and facts["positive"] is (pixels>=minimum) and
         (pixels>0)==(peak>=threshold),"inconsistent-localization")
    if not pixels:
        need("bbox" not in facts,"unexpected-localization-box")
        return facts
    box=facts.get("bbox")
    need(type(box) is list and len(box)==4 and all(type(x) is int and x>=0 for x in box),
         "invalid-localization-box")
    x,y,bw,bh=box
    need(x+bw<=w and y+bh<=h and bw*bh>=pixels,"inconsistent-localization-box")
    return facts


def paired(a,b):
    one,two=summary(a),summary(b)
    if one is None and two is None:
        return None
    if one is None or two is None:
        return dict(state="not-recorded",available=[bool(one),bool(two)])
    if any(one[k]!=two[k] for k in ("minimumPixels","threshold")):
        return dict(state="different-thresholds",observations=[one,two])
    return dict(state="paired",observations=[one,two],
                pixelDelta=two["pixels"]-one["pixels"],maximumDelta=two["maximum"]-one["maximum"])
