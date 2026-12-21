"""Observed counters within one attempt. No deadlines, predictions or replay commands."""
from __future__ import annotations


def _number(value):
    return type(value) in (int,float) and 0<=value<2**53


def _object(value):
    return value if isinstance(value,dict) else {}


def _v3_sample(detail):
    """Keep the original counters. Rows may restart at each block."""
    if detail.get("v3Step") not in ("recover","resumed","work"):
        return None
    fields=("v3Slot","attempt","completed","total","rowsDone","restoredUnits")
    if not all(type(detail.get(k)) is int and _number(detail[k]) for k in fields):
        return None
    if not (0<detail["v3Slot"]<=32 and detail["attempt"] and detail["completed"]<=detail["total"]):
        return None
    return {k:detail[k] for k in (*fields,"v3Step")}


_ORDINALS=("slot","groupSlot","groupAttempt","attempt")


def _scope(detail,waiting=False):
    # Older senders can have a group but no local slot. Use the identity for
    # comparison only. No raw owner, operation or resource name goes to status.
    fields=_ORDINALS+("group","operation")
    fields+=("resource","waitId","requestId") if waiting else ("stage","pairIndex","comparisonIndex","fragmentIndex")
    values=tuple(detail.get(key) for key in fields)
    if all(v is None or _number(v) or isinstance(v,str) and len(v)<=256 for v in values):
        return values


def _counter(detail):
    # index is also used for transport sequence numbers. Neither it, moves,
    # samples, elapsed time nor a new phase counts as completed work.
    observation=_object(detail.get("observation"))
    panel=_object(observation.get("state")) or observation
    active=panel.get("busy") is True or panel.get("state")=="busy" or panel.get("running") is True
    if active and _number(panel.get("progress")):
        # interaction/batch-ui.mjs stores the progress element in thousandths.
        if type(panel.get("busySeen")) is bool and type(panel.get("updates")) is int:
            if panel["progress"]<=1000:
                return "panel",panel["progress"],1000
        elif panel["progress"]<=1:
            return "panel",panel["progress"],None
    for key in ("completed","fraction","computed","presented","panel"):
        value=detail.get(key)
        if not _number(value) or key in ("fraction","panel") and value>1:
            continue
        total=detail.get("total") if key=="completed" else None
        if total is None or _number(total) and value<=total:
            return key,value,total
    return None


class Tracking:
    def __init__(self):
        self.advances=self.ui_advances=0
        self.last=self.last_ui=None
        self.previous={}
        self.waits={}
        self.signal="dispatch"
        self.beats={}
        self.next=self.next_ui=1
        self.series={}
        self.crossings=0
        self.comparison=None
        self.last_v3=None

    def _compare(self,detail,phase,mode,elapsed,value,total):
        """Only compare observed counts, never infer what the engine reused."""
        slot,group,attempt=(detail.get(k) for k in ("seriesSlot","groupSlot","groupAttempt"))
        if (not mode or any(type(n) is not int or not _number(n) or not n
                            for n in (slot,group,attempt,total,detail.get("attempt"))) or
                slot>32 or group>32 or attempt!=detail["attempt"] or type(value) is not int):
            return False
        key=(mode,phase,group,slot,total)
        if key not in self.series:
            if len(self.series)<32:
                self.series[key]=(attempt,value,None,None)
            return False
        current,high,prior,previous=self.series[key]
        if attempt<current:
            return False
        if attempt>current:
            if prior is None or high>prior:
                prior,previous=high,current
            high=-1
        if value<=high:
            return False
        self.series[key]=(attempt,value,prior,previous)
        if prior is None:
            return False
        crossed=high<=prior<value
        self.crossings+=int(crossed)
        self.comparison=dict(seriesSlot=slot,groupSlot=group,groupAttempt=attempt,
                             priorAttempt=previous,priorHigh=prior,observed=value,total=total,
                             abovePrior=value>prior,requested=mode,elapsed=elapsed)
        return crossed or high<0 or value==prior

    def observe(self,detail,phase,mode,elapsed):
        """Return whether a sparse journal marker is due, not whether to keep working."""
        if detail.get("phase")=="heartbeat":
            source=detail.get("source")
            source=source if source in ("driver","page") else "unspecified"
            self.beats[source]=self.beats.get(source,0)+1
            changed=self.signal in ("advance","ui-advance") or self.beats[source]==1
            self.signal="heartbeat"
            return changed
        previous=self.signal
        self.signal="marker"
        if phase=="page-loss":
            self.signal="contact-incident"
            return True
        elif phase in ("dependency-wait","dependency-resumed","dependency-cleared","resource-wait"):
            scope=_scope(detail,waiting=True)
            if scope is None:
                return False
            kind="resource" if phase=="resource-wait" else "dependency"
            owner=(kind,mode,scope)
            edge=detail.get("waitStage",detail.get("stage")) if kind=="resource" else (
                "waiting" if phase=="dependency-wait" else "cleared")
            if edge=="waiting":
                pending=detail.get("pending") if kind=="dependency" else 1
                count=pending if type(pending) is int and 0<pending<=32 else 1
                if self.waits.get(owner)==count or owner not in self.waits and len(self.waits)>=64:
                    return False
                self.waits[owner]=count
                return True
            if edge in ("resumed","cleared"):
                return self.waits.pop(owner,None) is not None
            return False
        elif phase in ("starting","mode-finished","not-run","output","complete"):
            self.waits.clear()
            self.previous.clear()
            self.series.clear()
        sample=_counter(detail)
        identity=_scope(detail)
        if not sample or identity is None:
            return False
        v3=_v3_sample(detail)
        if v3:
            self.last_v3=dict(v3,requested=mode,elapsed=elapsed)
        key,value,total=sample
        comparison=key=="completed" and self._compare(detail,phase,mode,elapsed,value,total)
        scope=(phase,mode,key,identity)
        baseline=self.previous.get(scope)
        self.signal="counter"
        if not baseline or total!=baseline[0]:
            if len(self.previous)>=32:
                self.previous.pop(next(iter(self.previous)))
            self.previous[scope]=(total,value)
            return True
        if value<=baseline[1]:
            # A reset followed by the same value again is not new work.
            return comparison or previous in ("advance","ui-advance")
        self.previous[scope]=(total,value)
        last=dict(counter=key,before=baseline[1],after=value,elapsed=elapsed)
        for field in _ORDINALS:
            if type(detail.get(field)) is int and _number(detail[field]):
                last[field]=detail[field]
        if total is not None:
            last["total"]=total
        if mode is not None:
            last["requested"]=mode
        if key in ("panel","computed","presented"):
            self.ui_advances+=1
            self.signal="ui-advance"
            self.last_ui=last
            if self.ui_advances>=self.next_ui:
                self.next_ui=self.ui_advances*2
                return True
            return False
        self.advances+=1
        self.signal="advance"
        self.last=last
        if self.advances>=self.next:
            self.next=self.advances*2
            return True
        return comparison

    def snapshot(self):
        current=dict(signal=self.signal,advances=self.advances,uiAdvances=self.ui_advances)
        if self.beats:
            current["heartbeats"]=dict(self.beats)
        if self.waits:
            counts,slots={},[]
            for (kind,_,scope),n in self.waits.items():
                counts[kind]=counts.get(kind,0)+n
                ids={k:v for k,v in zip(_ORDINALS,scope) if type(v) is int}
                if ids and len(slots)<8:
                    slots.append(dict(kind=kind,**ids))
            current["waitCounts"]=counts
            if slots:
                current["waitSlots"]=slots
            current["wait"]="dependency" if "dependency" in counts else "resource"
            if len(counts)>1:
                current["waits"]=sorted(counts)
        if self.last:
            current["lastAdvance"]=self.last
        if self.last_ui:
            current["lastUiAdvance"]=self.last_ui
        if self.comparison:
            current["lastSeriesComparison"]=self.comparison
            current["seriesCrossings"]=self.crossings
        if self.last_v3:
            current["lastV3"]=self.last_v3
        return current


def reading(events):
    """Keep delivery and contact separate from progress, including old journals."""
    trace=Tracking()
    current=trace.snapshot()
    receipt=None
    contact=None
    for event in events:
        kind=event["kind"]
        if kind=="checkpoint":
            receipt="checkpoint"
            current={**current,"signal":"checkpoint"}
            current.pop("wait",None)
            current.pop("waits",None)
            current.pop("waitCounts",None)
            current.pop("waitSlots",None)
            trace.observe({},"complete",None,None)
        if kind=="pulse":
            detail=_object(event.get("progress"))
            if "activity" not in detail:
                trace.observe(detail,event.get("phase"),event.get("requested"),event.get("elapsed"))
                current=_object(detail.get("tracking")) or trace.snapshot()
                if event.get("phase")=="page-loss":
                    contact="page-loss"
        elif kind=="end":
            detail=_object(event.get("result"))
            if detail.get("collection")=="received":
                receipt="received"
            elif detail.get("collection")=="receipts-only":
                receipt="receipts-only"
            code=_object(event.get("error")).get("code")
            if code in ("worker-eof","broken-pipe","page-closed","no-contact","page-handshake",
                        "missing-instrument-receipt","commit-timeout","unconfirmed-page-link") or (
                    isinstance(code,str) and code.startswith("page-loop-")):
                contact=code
        else:
            continue
        activity=_object(detail.get("activity"))
        if activity:
            current=_object(activity.get("tracking")) or {**current,"signal":"clock"}
            if any(_number(activity.get(k)) and activity[k]>0 for k in ("heartbeatMisses","progressMisses")):
                contact=contact or "missed-ack"
    out={**current,"receipt":receipt,"contactIncident":contact}
    out["state"]=("received" if receipt=="received" else
                  "contact-incident" if contact and contact!="missed-ack" else
                  "checkpoint" if current.get("signal")=="checkpoint" else
                  current["wait"]+"-wait" if current.get("wait") in ("dependency","resource") else
                  current["signal"] if current.get("signal") in ("advance","ui-advance") else "indeterminate")
    return out
