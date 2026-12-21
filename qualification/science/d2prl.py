"""Receive D2PRL conventions after transfer. A zero is never a convention."""
from lab.codec import need
from .distance import digest

OP="ai.clones.d2prl"
KEY="d2prlCandidates"
SCHEMA="sherloq.d2prl-candidates/1"
BASE={"schema","convention"}
VALUES={"width","height","sha256","ones","nonBinary"}
DOMAIN={"origin","originalGrid","candidateFingerprint","sourceSha256"}
STRICT="strict-membership"
LEGACY="legacy-placeholder"


def _pair(v):
    return type(v) is list and len(v)==2 and all(type(n) is int and 0<=n<2**53 for n in v)


def read(file):
    if KEY not in file:
        return dict(convention="unknown",reason="not-recorded")
    t=file[KEY]
    need(file.get("ext")=="npz" and file.get("role")=="result" and digest(file.get("hash"))
         and type(file.get("bytes")) is int and file["bytes"]>0 and type(t) is dict
         and t.get("schema")==SCHEMA and BASE<=t.keys(),"invalid-d2prl-trace")
    kind=t["convention"]
    if kind=="unknown":
        reason=t.get("reason")
        if reason in ("archive","layout","trace"):
            need(set(t)==BASE|{"reason"},"invalid-d2prl-omission")
            return t
        need(reason in ("metadata-limit","metadata","markers","domain") and
             set(t)==BASE|VALUES|{"reason"},"invalid-d2prl-marker")
    elif kind==LEGACY:
        need(set(t)==BASE|VALUES|{"marker"} and t["marker"]=="output-only-native-d2prl",
             "invalid-d2prl-placeholder")
    else:
        need(kind==STRICT and set(t)==BASE|VALUES|DOMAIN|{"marker"} and
             t["marker"]=="sherloq.d2prl-strict-projection/1" and digest(t["sourceSha256"])
             and digest(t["candidateFingerprint"]) and _pair(t["origin"]) and _pair(t["originalGrid"]),
             "invalid-d2prl-domain")
    w,h=t["width"],t["height"]
    need(all(type(n) is int and 0<n<=65535 for n in (w,h)) and digest(t["sha256"])
         and all(type(t[k]) is int and t[k]>=0 for k in ("ones","nonBinary"))
         and t["ones"]+t["nonBinary"]<=w*h and 15*w*h<file["bytes"],"invalid-d2prl-plane")
    if kind==STRICT:
        need(all(p+n<=s for p,n,s in zip(t["origin"],(w,h),t["originalGrid"])),
             "inconsistent-d2prl-frame")
    # D2PRL's six co-registered arrays occupy 3 floats and 3 bytes per pixel.
    planes=file.get("planes")
    need(type(planes) is dict and planes.get("schema")=="sherloq.numeric-planes/1" and
         (planes.get("omitted")=="trace-unavailable" or
          type(planes.get("fields")) is list and 1<=len(planes["fields"])<=4 and
          all(type(f) is dict and (f.get("width"),f.get("height"))==(w,h) for f in planes["fields"])),
         "unbound-d2prl-plane")
    return t


def validate(out):
    for i,f in enumerate(out["files"]):
        if KEY in f:
            need(out.get("operation")==out.get("catalogOperation")==OP and f.get("exportIndex")==i,
                 "unexpected-d2prl-trace")
            read(f)


def paired(a,b):
    one,two=read(a),read(b)
    kinds=[one["convention"],two["convention"]]
    result=dict(conventions=kinds)
    if "unknown" in kinds:
        return dict(result,state="unknown",reasons=[x.get("reason") for x in (one,two)])
    need(a["hash"]!=b["hash"] or one==two,"inconsistent-d2prl-archive")
    if kinds[0]!=kinds[1]:
        return dict(result,state="different-conventions")
    if kinds[0]==LEGACY:
        return dict(result,state="placeholder")
    if any(one[k]!=two[k] for k in DOMAIN|{"width","height"}):
        return dict(result,state="different-domain")
    if one["nonBinary"] or two["nonBinary"]:
        return dict(result,state="non-binary")
    same=one["sha256"]==two["sha256"]
    need(not same or one["ones"]==two["ones"],"inconsistent-d2prl-counts")
    return dict(result,state="paired",samePlane=same,ones=[one["ones"],two["ones"]])
