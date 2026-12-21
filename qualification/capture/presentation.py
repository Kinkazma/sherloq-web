"""Local receipt markers for views and panel lifetime, independent of the calculation."""

VIEW_STATES=("unbound","hidden","no-view","source","clipped","changed",
             "observe-error","capture-error","decode-error","size-mismatch")
CLOSE_COUNTS=(("pending","ui-close-pending"),("refused","ui-close-refused"),
              ("documents","ui-documents-open"))
CODES=frozenset("panel-view-"+s for s in VIEW_STATES) | frozenset(code for _,code in CLOSE_COUNTS) | {
    "panel-view-unconfirmed","ui-close-unconfirmed","ui-release-unconfirmed","lesson-assisted"}
REGIONS=("regions-session","regions-handles","regions-multiple")
RESUMES=("reselect-position","resume-position","restore-position")


def _close(step,sample):
    counts=sample if isinstance(sample,dict) else {}
    confirmed=True
    for field,code in CLOSE_COUNTS:
        key="pendingCount" if step=="closed" and field=="pending" else field
        n=counts.get(key)
        if type(n) is not int or n!=0:
            confirmed=False
        if type(n) is int and n>0:
            yield step,code
    if not confirmed:
        yield step,"ui-close-unconfirmed"


def _view(state):
    if state in VIEW_STATES:
        yield "display","panel-view-"+state
    elif state!="captured":
        yield "display","panel-view-unconfirmed"


def _flow(detail):
    scenario=detail.get("scenario")
    finished=detail.get("status") in ("finished","passed")
    found=False
    for event in detail.get("rows") or ():
        if not isinstance(event,dict) or not isinstance(event.get("facts"),dict):
            continue
        step,values=event.get("step"),event["facts"]
        if scenario in REGIONS and step=="closed":
            found=True
            yield from _close(step,values)
        if scenario=="lesson-resume":
            if step in RESUMES and type(values.get("commandedClicks")) is int and values["commandedClicks"]>0:
                yield step,"lesson-assisted"
            if step=="closed-done":
                found=True
                count=values.get("documents")
                if type(count) is int and count>0:
                    yield step,"ui-documents-open"
                if type(count) is not int or count!=0 or values.get("targetOpen") is not False:
                    yield step,"ui-close-unconfirmed"
    if finished and not found:
        if scenario in REGIONS:
            yield "closed","ui-close-unconfirmed"
        elif scenario=="lesson-resume":
            yield "closed-done","ui-close-unconfirmed"


def signals(detail):
    """Yield only fixed step/code pairs. Keep old menu visits and report-only panels neutral."""
    if detail.get("releaseUnconfirmed") is True:
        yield "cleanup","ui-release-unconfirmed"
    schema=detail.get("schema")
    if schema=="sherloq.interface-flow/1":
        yield from _flow(detail)
        return
    if schema=="sherloq.menu-panel/1":
        follow=detail.get("follow")
        # Older drivers have no view key. A result tab can also contain a report alone.
        if not (isinstance(follow,dict) and follow.get("stop")=="output" and follow.get("bound") is True
                and follow.get("hasResult") is True and "view" in follow):
            return
        view=follow["view"]
        yield from _view(view.get("state") if isinstance(view,dict) else None)
        return
    if schema not in ("sherloq.pca-layout/1","sherloq.ela-radicalisation/1"):
        return
    step="finish" if schema=="sherloq.pca-layout/1" else "close"
    found=False
    for event in detail.get("facts") or ():
        if not isinstance(event,dict) or event.get("step")!=step:
            continue
        found=True
        yield from _close(step,event.get("values"))
    if not found and (detail.get("step")==step or detail.get("status") in ("finished","passed")):
        yield step,"ui-close-unconfirmed"


def _views(attempt,covered):
    expected={}
    for pulse in attempt["pulses"]:
        mode=pulse.get("requested")
        if (attempt["attempt"],mode) in covered:
            continue
        sample=(pulse.get("progress") or {}).get("observation")
        if not isinstance(sample,dict):
            continue
        if pulse.get("phase")=="panel-view" and sample.get("viewExpected") is True:
            expected[mode]=pulse
        if pulse.get("phase")=="closed-click" and "viewState" in sample:
            expected.pop(mode,None)
            for phase,code in _view(sample["viewState"]):
                yield pulse,phase,code
    for pulse in expected.values():
        yield pulse,"display","panel-view-unconfirmed"


def interrupted(row):
    """A milestone can survive the renderer. Do not duplicate its completed receipt."""
    case=(row.get("request") or {}).get("case")
    panel=isinstance(case,str) and case.startswith("interaction.panel-")
    region=isinstance(case,str) and case.removeprefix("interaction.") in REGIONS and case.startswith("interaction.")
    if not panel and not region and case not in ("interaction.pca-layout","interaction.ela-radicalisation"):
        return
    step="closed" if region else "finish" if case=="interaction.pca-layout" else "close"
    covered=set()
    for mode in row["modes"]:
        for item in (mode,*mode["previous"]):
            witness=(item.get("output") or {}).get("witness") or {}
            detail=witness.get("measurement") or {}
            if panel:
                complete=isinstance(detail.get("follow"),dict) and "view" in detail["follow"]
            else:
                events=detail.get("rows" if region else "facts") or ()
                complete=any(isinstance(e,dict) and e.get("step")==step for e in events)
            if complete:
                covered.add((item["attempt"],item["requested"]))
    for attempt in row["attempts"]:
        prior=attempt is not row["attempts"][-1]
        if panel:
            for pulse,phase,code in _views(attempt,covered):
                yield pulse,phase,code,prior
            continue
        for pulse in attempt["pulses"]:
            if pulse.get("phase")!=step or (attempt["attempt"],pulse.get("requested")) in covered:
                continue
            sample=(pulse.get("progress") or {}).get("observation")
            if isinstance(sample,dict) and ("pendingCount" in sample or any(k in sample for k,_ in CLOSE_COUNTS)):
                for phase,code in _close(step,sample):
                    yield pulse,phase,code,prior
