"""Decode and compare native NPZ planes after transfer, without an image."""
from base64 import b64decode, b64encode
from binascii import Error as Base64Error
from math import dist, isfinite, sqrt
from statistics import median
import re
from struct import unpack

from lab.codec import HEX, need
from .proximity import cell_proximity

SCHEMA="sherloq.numeric-planes/1"
NAMES=frozenset("""map conf neuron333_activation anomaly fingerprint noise native_map foreground valid
analyzed mask source target official_mask np++ source_labels noiseprint_pp raster score energy_low_score
energy_high_score energy_scope geometric luminance luminance_jpeg mask_f mask_f_reg mask_m mask_m_reg
points pairs root_result_points root_result_pairs field_0_selected field_1_selected
root_result_dense_maps_0_consistent_mask root_result_dense_maps_1_consistent_mask""".split())
META={"name","width","height","dtype","sha256","nonFinite"}
TYPES={"<f4":4,"<f8":8,"|u1":1,"<u4":4,"|b1":1}


def _widths(n,k):
    return [((i+1)*n+k-1)//k-(i*n+k-1)//k for i in range(k)]


def _finite(x):
    return type(x) in (float,int) and isfinite(x)


def decode(field):
    """The arrays here are at most 512 doubles plus 64 tokens, never samples."""
    need(type(field) is dict and META<=field.keys(),"missing-plane-identity")
    w,h,kind=field["width"],field["height"],field["dtype"]
    need(all(type(v) is int and 0<v<=65535 for v in (w,h)) and
         isinstance(kind,str) and kind in TYPES and isinstance(field["name"],str) and
         field["name"] in NAMES and isinstance(field["sha256"],str) and
         HEX.fullmatch(field["sha256"]),"invalid-plane-identity")
    n=w*h
    count=field["nonFinite"]
    if field["name"]=="source_labels":
        need(kind in ("<u4","|u1") and type(count) is int and count==0 and
             set(field)==META|{"omitted"} and field["omitted"]=="categorical",
             "invalid-source-labels")
        return None
    need(kind!="<u4","unexpected-label-type")
    byte=kind in ("|u1","|b1")
    need((kind=="|b1")==field["name"].endswith("_consistent_mask"),"invalid-mask-type")
    need(type(count) is int and 0<=count<=n and (not byte or not count),"invalid-non-finite-count")
    if field["name"] in ("points","pairs","root_result_points","root_result_pairs"):
        size=7 if field["name"].endswith("points") else 4
        need(w==size and kind in ("<f4","<f8") and set(field)==META|{"omitted"} and field["omitted"]=="table",
             "invalid-clone-table")
        return None
    if field["name"].startswith("field_"):
        need(kind=="|u1","unexpected-selection-type")
    if "omitted" in field:
        allowed=(("non-finite",) if count else ("small-plane",) if n<4096 else
                 ("overflow","underflow") if kind=="<f8" else ())
        need(set(field)==META|{"omitted"} and field["omitted"] in allowed,"invalid-plane-omission")
        return None
    need(not count and n>=4096 and set(field)==META|{"signature","min","max"} and
         all(_finite(field[k]) for k in ("min","max")) and field["min"]<=field["max"],
         "invalid-plane-values")
    gx,gy=(max(1,min(8,z//16)) for z in (w,h))
    cells=gx*gy
    length=cells*20+3*128*8
    encoded=field["signature"]
    need(isinstance(encoded,str) and len(encoded)==4*((length+2)//3),"invalid-signature-length")
    try:
        raw=b64decode(encoded,validate=True)
    except (ValueError,Base64Error):
        raw=b""
    need(len(raw)==length and b64encode(raw).decode("ascii")==encoded,"invalid-plane-encoding")
    data=unpack(f"<{2*cells+384}d{cells}I",raw)
    need(all(isfinite(x) for x in data),"invalid-plane-numbers")
    sums,energy,tokens=data[:cells],data[cells:2*cells],data[-cells:]
    sketch=data[2*cells:-cells]
    sizes=[x*y for y in _widths(h,gy) for x in _widths(w,gx)]
    # Allow for accumulation roundoff. Impossible moments are never distances.
    scale=max(abs(field["min"]),abs(field["max"]))
    if byte:
        need(0<=field["min"]<=field["max"]<=(1 if kind=="|b1" else 255) and
             all(float(field[k]).is_integer() for k in ("min","max")) and
             all(x.is_integer() for x in sums+energy+sketch),
             "invalid-byte-plane")
    for s,e,size in zip(sums,energy,sizes):
        eps=max(1e-14,size*1e-15)
        if byte:
            need(kind!="|b1" or s==e,"invalid-binary-moment")
            # Exact integer identities for bytes. Even the largest supported
            # plane fits binary64, before the Cauchy products below.
            need(0<=s<=size*255 and (s-e)%2==0 and e<=255*s and
                 int(s)**2<=int(e)*size,"invalid-plane-moments")
        need(e>=0 and field["min"]-eps*scale<=s/size<=field["max"]+eps*scale and
             abs(s)/size<=sqrt(e/size)+eps*scale and sqrt(e/size)<=scale*(1+eps),
             "invalid-plane-moments")
    projections=[sketch[i:i+128] for i in range(0,384,128)]
    if byte:
        total=sum(sums)
        need(all(sum(map(abs,p))<=total and (sum(p)-total)%2==0 for p in projections),
             "invalid-plane-sketch")
    need(all(sum(map(abs,p))<=scale*n*(1+max(1e-14,n*1e-15)) for p in projections),
         "invalid-plane-sketch")
    return dict(sums=sums,tokens=list(zip(tokens,sums,energy)),grid=[gx,gy],sizes=sizes,
                projections=projections)


def _records(file):
    if "planes" not in file:
        return {},"not-recorded"
    meta=file["planes"]
    need(file["ext"]=="npz" and file["role"]=="result" and type(meta) is dict
         and meta.get("schema")==SCHEMA,"invalid-plane-schema")
    if "omitted" in meta:
        why=meta["omitted"]
        need(set(meta)=={"schema","omitted"} and isinstance(why,str) and
             (why in ("mode-limit","no-supported-plane","trace-init","trace-unavailable","unsupported-archive")
             or re.fullmatch("NPZ_[A-Z0-9_]{1,32}",why)),"invalid-archive-omission")
        return {},why
    need(set(meta)=={"schema","fields","eligible","unselected"} and
         type(meta["fields"]) is list and 1<=len(meta["fields"])<=4 and
         all(type(meta[k]) is int for k in ("eligible","unselected")) and
         len(meta["fields"])<=meta["eligible"]<=len(meta["fields"])+meta["unselected"]<=4096,
         "invalid-plane-count")
    result={}
    size=0
    for field in meta["fields"]:
        parsed=decode(field)
        name=field["name"]
        need(name not in result,"duplicate-plane")
        size+=field["width"]*field["height"]*TYPES[field["dtype"]]
        result[name]=(field,parsed)
    need(type(file.get("bytes")) is int and size<file["bytes"],"inconsistent-plane-size")
    return result,None


def _compare(name,a,b,same_file):
    left,x=a
    right,y=b
    if any(left[k]!=right[k] for k in ("width","height","dtype")):
        need(not same_file,"inconsistent-plane-layout")
        return dict(name=name,state="different-layout")
    same=left["sha256"]==right["sha256"]
    need(not same_file or same,"inconsistent-file-and-plane")
    need(not same or left==right,"inconsistent-identical-plane")
    result=dict(name=name,state="identical-plane" if same else "different-plane",
                width=left["width"],height=left["height"],dtype=left["dtype"],
                nonFinite=[left["nonFinite"],right["nonFinite"]])
    if not (x and y):
        return dict(result,omitted=[v.get("omitted") for v in (left,right)])
    proximity=cell_proximity(x["sums"],y["sums"],x["sizes"],x["tokens"],y["tokens"])
    proximity.update(grid=x["grid"],meanUnit="native",biasDirection="right-minus-left")
    n=left["width"]*left["height"]
    estimates=[dist(u,v)/sqrt(n) for u,v in zip(x["projections"],y["projections"])]
    need(all(isfinite(v) for v in estimates),"invalid-estimate")
    result.update(proximity=proximity,minimum=[left["min"],right["min"]],
                  maximum=[left["max"],right["max"]])
    if same:
        result["rmse"]=0
    else:
        result.update(estimatedRmse=median(estimates),projectionRmses=estimates,
                      flaggedCells=[i for i,(l,r) in enumerate(zip(x["tokens"],y["tokens"])) if l!=r])
    return result


def compare_planes(a,b,same_file):
    try:
        first,missing_a=_records(a)
        second,missing_b=_records(b)
        if missing_a or missing_b:
            return dict(state="bytes-only",planesOmitted=[missing_a,missing_b])
        fields=[]
        for name in dict.fromkeys([*first,*second]):
            if name in first and name in second:
                fields.append(_compare(name,first[name],second[name],same_file))
            else:
                fields.append(dict(name=name,state="unpaired-plane"))
        return dict(state="numeric-planes",fields=fields,
                    unselected=[a["planes"]["unselected"],b["planes"]["unselected"]])
    except (OverflowError,TypeError):
        need(False,"invalid-plane-numbers")
