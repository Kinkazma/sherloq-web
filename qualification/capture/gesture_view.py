"""Read-only comparison of visible panel samples on the receiving computer."""
from lab.codec import HEX

STATES=("unbound","hidden","no-view","source","clipped","changed","non-canvas",
        "observe-error","no-result","read-unavailable","read-pending")


def _number(value):
    return type(value) in (int,float) and 0<=value<2**53


def _pair(value,limit):
    return isinstance(value,list) and len(value)==2 and all(type(n) is int and 0<n<=limit for n in value)


def _view(raw):
    if not isinstance(raw,dict):
        return {}
    state=raw.get("state")
    if state in STATES:
        return {"state":state}
    area,source,grid=(raw.get(k) for k in ("area","source","grid"))
    digest=raw.get("sha256")
    if (state!="sampled" or raw.get("kind") not in ("histogram","canvas") or
            not _pair(area,65535) or not _pair(source,65535) or not _pair(grid,32) or
            grid!=[min(32,n) for n in area] or not isinstance(digest,str) or not HEX.fullmatch(digest)):
        return {}
    view={k:raw[k] for k in ("state","kind","area","source","grid","sha256")}
    for key in ("distinctRgb","nonzeroAlpha"):
        value=raw.get(key)
        if type(value) is int and 0<=value<=grid[0]*grid[1]:
            view[key]=value
    return view


def _compare(a,b):
    if a.get("state")!="sampled" or b.get("state")!="sampled":
        return None
    if any(a[k]!=b[k] for k in ("kind","area","source","grid")):
        return "reframed"
    return "same-samples" if a["sha256"]==b["sha256"] else "different-samples"


def describe(detail):
    if detail.get("schema")!="sherloq.panel-gesture/1":
        return {}
    events={}
    for event in detail.get("facts") or ():
        key=event.get("step") if isinstance(event,dict) else None
        if key in ("view-before","view-after","change-request"):
            if key in events:
                return {}  # A repeated observation cannot be paired unambiguously.
            events[key]=event.get("values") if isinstance(event.get("values"),dict) else {}
    after=events.get("view-after",{})
    first=after.get("first") if isinstance(after.get("first"),dict) else {}
    views={"before":_view(events.get("view-before")),"first":_view(first),"after":_view(after)}
    result={name:v for name,v in views.items() if v}
    if not result:
        return {}
    for key,start in (("beforeToAfter","before"),("firstToAfter","first")):
        comparison=_compare(views[start],views["after"])
        if comparison:
            result[key]=comparison
    if _number(after.get("firstDrawMs")):
        result["firstDrawMs"]=after["firstDrawMs"]
    if views["first"] and _number(first.get("ms")):
        key="firstSampleMs" if views["first"]["state"]=="sampled" else "firstObservationMs"
        result[key]=first["ms"]
    issued=events.get("change-request",{}).get("ms")
    if views["after"].get("state")=="sampled" and _number(issued) and _number(after.get("ms")) and issued<=after["ms"]:
        result["requestToSampleMs"]=round(after["ms"]-issued,1)
    if type(after.get("sameSurface")) is bool:
        result["sameSurface"]=after["sameSurface"]
    if type(after.get("draws")) is int and _number(after["draws"]):
        result["draws"]=after["draws"]
    for phase in ("before","after"):
        requests=events.get("view-"+phase,{}).get("requests")
        if isinstance(requests,dict):
            counters={k:requests[k] for k in ("runs","reads","failed","pending")
                      if type(requests.get(k)) is int and _number(requests[k])}
            if counters:
                result[phase+"Requests"]=counters
    return result


def signals(detail):
    info=describe(detail)
    for key,prefix in (("beforeToAfter","parameter-view-"),("firstToAfter","parameter-first-view-")):
        if key in info:
            yield prefix+info[key]
    for phase in ("before","first","after"):
        state=info.get(phase,{}).get("state")
        if state in STATES:
            yield "parameter-view-"+phase+"-"+state
