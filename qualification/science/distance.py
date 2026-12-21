"""Offline localization, deterministic bounds and optional sketch estimate for byte rasters."""
from math import isqrt, sqrt
from lab.codec import HEX, need
from .proximity import grid_proximity

CHANNELS={0:1,2:3,4:2,6:4}


def span(k,size,groups):
    """Width of a cell delimited by ceil(k*size/groups)."""
    return ((k+1)*size+groups-1)//groups-(k*size+groups-1)//groups


def digest(value):
    return isinstance(value,str) and HEX.fullmatch(value) is not None


def layout(f):
    w,h,b,c=(f.get(k) for k in ("width","height","bitDepth","colorType"))
    need(type(w) is int and 1<=w<=65535 and type(h) is int and 1<=h<=65535 and
         type(c) is int and c in CHANNELS and type(b) is int and b==8,"invalid-layout")
    return w,h,CHANNELS[c]


def validate(t,w,h,c):
    gx,gy=(max(1,min(8,n//16)) for n in (w,h))
    need(type(t) is dict and t.get("schema")=="sherloq.byte-trace/1" and w*h>=4096 and
         all(type(t.get(k)) is int and t[k]==v for k,v in
             zip(("width","height","channels","gx","gy"),(w,h,c,gx,gy))),"invalid-trace")
    for k in ("sum","energy","local","sketch"):
        need(type(t.get(k)) is list and len(t[k])==(128 if k=="sketch" else gx*gy)
             and all(type(v) is int and abs(v)<=2**53-1 for v in t[k]),"invalid-trace-array")
    sizes=[]
    for i,(s,e,local) in enumerate(zip(t["sum"],t["energy"],t["local"])):
        x,y=i%gx,i//gx
        n=c*span(x,w,gx)*span(y,h,gy)
        need(0<=s<=n*255 and s*s<=e*n and e<=255*s and (s-e)%2==0 and
             0<=local<=0xffffffff,"invalid-moments")
        sizes.append(n)
    need(sum(abs(v) for v in t["sketch"])<=sum(t["sum"]) and
         (sum(t["sketch"])-sum(t["sum"]))%2==0,"invalid-sketch")
    return sizes


def bounds(n,sx,ex,sy,ey):
    """Integer interval for sum((x-y)**2), independent of the sketch and local hashes."""
    d=sx-sy
    a,b=n*ex-sx*sx,n*ey-sy*sy
    root=isqrt(a*b)
    spread=2*(root+int(root*root<a*b))
    center=d*d+a+b
    lower=max(abs(d),(center-spread+n-1)//n)
    upper=min((center+spread)//n,ex+ey-510*max(0,sx+sy-255*n),65025*n)
    need(0<=lower<=upper,"invalid-energy")
    return lower,upper


def estimate(a,b,shape):
    sizes=validate(a,*shape)
    validate(b,*shape)
    return _estimate(a,b,shape,sizes)


def _estimate(a,b,shape,sizes):
    """Bounds for validated traces. Reuse the same cell counts as the mean metrics."""
    w,h,c=shape
    changed=[]
    lower=upper=min_pixels=flagged_area=0
    for i,n in enumerate(sizes):
        sx,ex,sy,ey=a["sum"][i],a["energy"][i],b["sum"][i],b["energy"][i]
        low,high=bounds(n,sx,ex,sy,ey)
        if sx!=sy or ex!=ey or a["local"][i]!=b["local"][i]:
            changed.append(i)
            flagged_area+=n//c
            low=max(low,1 if sx!=sy else 2)
            min_pixels+=max(1,(abs(sx-sy)+255*c-1)//(255*c),(low+65025*c-1)//(65025*c))
        need(low<=high,"inconsistent-local-observation")
        lower+=low
        upper+=high
    n=w*h*c
    projected=sum((x-y)**2 for x,y in zip(a["sketch"],b["sketch"]))
    need(upper>=max(1,lower),"inconsistent-digest-and-trace")
    return dict(unit="byte-including-alpha",samples=n,grid=[a["gx"],a["gy"]],flaggedCells=changed,
                flaggedAreaPixels=flagged_area,minimumChangedPixels=max(1,min_pixels),
                rmseInterval=[sqrt(max(1,lower)/n),sqrt(upper/n)],
                estimatedRmse=sqrt(projected/n),projectedEnergy=projected)


def compare_files(a,b):
    if (a.get("role"),a.get("ext"))!=(b.get("role"),b.get("ext")):
        return dict(state="export-mismatch")
    if not all(digest(f.get("hash")) for f in (a,b)):
        return dict(state="missing-file-digest")
    same_file=a["hash"]==b["hash"]
    result=dict(sameFile=same_file)
    if "planes" in a or "planes" in b:
        from .fields import compare_planes
        return dict(result,**compare_planes(a,b,same_file))
    if a["ext"]!="png":
        return dict(result,state="bytes-only")
    if not all(digest(f.get("sampleSha256")) for f in (a,b)):
        return dict(result,state="missing-samples")
    x,y=layout(a),layout(b)
    if x!=y:
        return dict(result,state="different-layout")
    result.update(width=x[0],height=x[1],channels=x[2])
    same=a["sampleSha256"]==b["sampleSha256"]
    need(not same_file or same,"inconsistent-file-and-samples")
    traces=a.get("trace"),b.get("trace")
    sizes=None
    for trace in traces:
        if trace is not None:
            if type(trace) is dict and trace.get("omitted")=="small-raster":
                need(x[0]*x[1]<4096,"invalid-omission")
            else:
                sizes=validate(trace,*x)
    available=all(t and not t.get("omitted") for t in traces)
    if available:
        need(not same or traces[0]==traces[1],"inconsistent-identical-samples")
        result["proximity"]=grid_proximity(*traces,sizes)
    else:
        result["traceOmitted"]=[t.get("omitted") if t else "not-recorded" for t in traces]
    if same:
        return dict(result,state="identical-samples",rmse=0)
    return dict(result,state="different-samples",distance=_estimate(*traces,x,sizes) if available else None)
