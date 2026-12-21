"""Private, read-only search across returned sessions. A selection writes data, never starts a browser."""
from __future__ import annotations

import argparse
from collections import Counter
import os
from pathlib import Path
import re
import stat

from lab.codec import HEX,IDENTIFIER,encode,load,need,sha
from . import fleet,packet,presentation,receive,selection


def discover(sources):
    """Directories contain JSON gzip returns, never hunt for raw JSON beside them."""
    def walk(root):
        with os.scandir(root) as items:
            entries=sorted(items,key=lambda e:e.name)
        for entry in entries:
            if entry.is_symlink() or getattr(entry,"is_junction",lambda:False)():
                continue
            if entry.is_dir(follow_symlinks=False):
                yield from walk(Path(entry.path))
            elif entry.name.endswith(".json.gz") and entry.is_file(follow_symlinks=False):
                yield Path(entry.path)
    for name in sources:
        p=Path(name)
        kind=p.lstat().st_mode
        need(not getattr(p,"is_junction",lambda:False)(),"Use a plain file or directory")
        if stat.S_ISDIR(kind):
            yield from walk(p)
        else:
            need(stat.S_ISREG(kind) and p.name.endswith((".json",".json.gz")),"Not a return")
            yield p


def reference(doc,stage,task):
    # The digest binds the complete packet, not its filename, input position or display label.
    return sha(["sherloq.received-task/1",doc["sha256"],stage,task])


def _word(v):
    return v if isinstance(v,str) and IDENTIFIER.fullmatch(v) else None


def _brief(doc,row,number,filters):
    req=row["request"]
    spec=doc["stages"][row["stage"]]["manifest"]["plan"]["profile"]
    result=dict(ref=reference(doc,row["stage"],req["id"]),file=number,campaign=doc["campaign"],
        stage=_word(row["stage"]),case=_word(req["case"]),browser=_word(spec.get("target")),
        attempts=len(row["attempts"]),flags=row["flags"][:12])
    if len(row["flags"])>12:
        result["remainingFlags"]=len(row["flags"])-12
    if req.get("sample") is not None:
        result["sample"]=_word(req["sample"])
    routes=[]
    for mode in row["modes"][:5]:
        request,actual=mode["requested"],mode["actual"]
        routes.append([_word(request),_word(actual)])
    result["routes"]=routes
    if len(row["modes"])>5:
        result["remainingRoutes"]=len(row["modes"])-5
    requested,actual=filters.get("requested"),filters.get("actual")
    if filters.get("history") and (requested or actual):
        hits=0
        for mode in row["modes"]:
            for old in mode["previous"]:
                if requested and old["requested"]!=requested or actual and (old["actual"] or "none")!=actual:
                    continue
                hits+=1
                if hits<=5:
                    result.setdefault("matchedPrevious",[]).append(dict(requested=_word(old["requested"]),
                        actual=_word(old["actual"]),seq=old.get("seq")))
        if hits>5:
            result["remainingPrevious"]=hits-5
    failed=next((a for a in reversed(row["attempts"]) if a.get("error")),None)
    if failed:
        error=failed["error"]
        code=error.get("code") if isinstance(error,dict) else None
        result["lastIncident"]=dict(phase=_word(failed.get("phase")),code=_word(code))
    return result


def _matches(doc,allowed,filters):
    stage=filters.get("stage")
    if stage and stage not in doc["stages"]:
        return
    for row in receive.rows(doc,**filters):
        if allowed is None or (doc["sha256"],row["stage"]) in allowed:
            yield row


def _request_signals(row,aborted,resource):
    """Return distinct observations, not a count of network calls or repeated snapshots."""
    signals=set()
    limited=counter=False

    def note(source,kind,status=None):
        nonlocal limited
        # A failed transfer can carry headers from a 200 response on that same request.
        status=status if type(status) is int and 100<=status<=599 else 0
        signals.add((kind,source,status))
        if len(signals)>8:
            signals.remove(max(signals))  # Keep the bounded examples deterministic, cancellations first.
            limited=True

    def scan(events,source):
        observer=source=="observer"
        for event in events if isinstance(events,list) else ():
            if not isinstance(event,dict):
                continue
            # Never match a basename by suffix, by a generic asset class, or by
            # joining a status or a counter from a different event.
            if resource is not None and event.get("resource" if observer else "file")!=resource:
                continue
            kind=event.get("kind")
            status=event.get("status")
            cancelled=kind=="aborted" if observer else kind=="request" and event.get("cause") in (
                "aborted","ERR_ABORTED","net::ERR_ABORTED","NS_BINDING_ABORTED","cancelled","CANCELLED")
            if cancelled:
                note(source,"aborted",status)
            elif not aborted:
                if kind==("http" if observer else "response"):
                    note(source,"http",event.get("code") if observer else status)
                elif kind=="request" or observer and kind=="blocked":
                    note(source,kind,status)

    for attempt in row["attempts"]:
        report=attempt.get("report",{})
        scan(report.get("warnings"),"diagnostic")
        scan(report.get("browserEvents"),"diagnostic")
        for sample in attempt["diagnostics"]:
            value=sample["value"]
            if isinstance(value,dict):
                scan(value.get("warnings"),"diagnostic")
                scan(value.get("failures"),"diagnostic")
        # The renderer may have disappeared after a durable page event.
        for pulse in attempt["pulses"]:
            observation=(pulse.get("progress") or {}).get("observation")
            if isinstance(observation,dict):
                scan(observation.get("pageEvents"),"observer")
    for mode in row["modes"]:
        for item in (mode,*mode["previous"]):
            witness=(item.get("output") or {}).get("witness") or {}
            guard=witness.get("guard") or {}
            count=guard.get("aborted")
            counter|=type(count) is int and 0<count<2**53
            scan((guard.get("trace") or {}).get("events"),"observer")
    if counter and resource is None and not any(k=="aborted" and s=="observer" for k,s,_ in signals):
        note("observer","aborted")
    return [dict(kind=k,source=s,**({"status":n} if n else {})) for k,s,n in sorted(signals)],limited


def _stops(row,phase,reason,filters,*,panel_requested=None,panel_actual=None):
    """Match a code with its own step, never with an unrelated UI transition."""
    found=[]
    total=0
    panel=panel_requested is not None or panel_actual is not None

    def note(source,seq,step,code,status,report=None):
        nonlocal total
        step,code=_word(step),_word(code)
        if (phase is not None and step!=phase) or (reason is not None and code!=reason):
            return
        item=dict(source=source,seq=seq,phase=step,reason=code,status=_word(status))
        if panel:
            if not report or report.get("read")!="json":
                return
            route=report.get("route")
            wanted=_word(report.get("requested"))
            observed=_word(route.get("actual")) if isinstance(route,dict) else None
            if (panel_requested is not None and panel_requested!=(wanted or "none") or
                panel_actual is not None and panel_actual!=(observed or "none")):
                return
            item["panelRoute"]=dict(requested=wanted,actual=observed,backend=_word(report.get("backend")),
                    changed=report.get("changed") if type(report.get("changed")) is bool else None)
        total+=1
        found.append(item)
        found.sort(key=lambda hit:hit["seq"],reverse=True)
        del found[5:]

    def error_pair(error):
        return (error.get("phase") or error.get("stage"),error.get("code")) if isinstance(error,dict) else (None,None)

    requested,actual=filters.get("requested"),filters.get("actual")
    for pulse,step,code,prior in presentation.interrupted(row):
        if (not prior or filters.get("history")) and not actual and (
                not requested or pulse.get("requested")==requested):
            note("milestone",pulse["seq"],step,code,None)
    for mode in row["modes"]:
        for item in (mode,*mode["previous"]) if filters.get("history") else (mode,):
            if (requested and item["requested"]!=requested or actual and (item["actual"] or "none")!=actual):
                continue
            out=item["output"]
            if not out:
                continue
            seq=item["seq"]
            measured=((out.get("witness") or {}).get("measurement") or {})
            marker=(measured.get("step") or measured.get("phase"),
                    measured.get("reason") or measured.get("fault") or measured.get("unsupported"))
            note("observer",seq,*marker,measured.get("status"))
            for step,code in presentation.signals(measured):
                note("presentation",seq,step,code,measured.get("status"))
            if measured.get("schema")=="sherloq.panel-gesture/1":
                # The product may report different errors before and after the
                # gesture. Keep both even if the driver itself closed normally.
                for event in measured.get("facts",[]):
                    step=event.get("step")
                    report=(event.get("values") or {}).get("report")
                    if (isinstance(step,str) and re.fullmatch("(?:setup-[1-4]-)?(?:before|after)",step)
                            and isinstance(report,dict) and (panel or _word(report.get("code")))):
                        note("panel",seq,step,report.get("code"),report.get("status"),report)
            # The observer driver often repeats this exact pair in output.error.
            # A different (or incomplete) error must keep its own fields.
            pair=error_pair(out.get("error")) if out.get("error") else (out.get("phase"),out.get("reason"))
            if pair!=marker:
                note("mode",seq,*pair,out.get("functional"))
            if measured.get("issue"):
                note("issue",seq,*error_pair(measured["issue"]),None)

    # A transport failure need not be attributable to any particular route.
    if not (requested or actual):
        for attempt in row["attempts"]:
            seq=attempt["endSeq"]
            if seq is None:
                note("open",attempt["events"][-1],attempt["phase"],None,None)
            elif attempt["error"]:
                step,code=error_pair(attempt["error"])
                note("attempt",seq,step or attempt["phase"],code,attempt["status"])
            else:
                code=attempt.get("report",{}).get("reason")
                if code or not attempt.get("reported"):
                    note("attempt",seq,attempt["phase"],code,attempt["status"])
        if "skipped" in row["flags"]:
            note("skip",row["endSeq"],None,row["reason"],row["status"])
    return found,total-len(found)


def search(sources,*,offset=0,limit=10,expected=None,aborted=False,resource=None,phase=None,reason=None,
           panel_requested=None,panel_actual=None,**filters):
    """Without an assignment list, two different snapshots remain two observations."""
    need(type(limit) is int and 1<=limit<=100 and type(offset) is int and offset>=0,
         "Use a bounded page and a nonnegative offset")
    need(type(aborted) is bool and (resource is None or isinstance(resource,str) and len(resource)<=120
         and re.fullmatch(r"[a-zA-Z0-9_][a-zA-Z0-9_-]*(?:\.[a-zA-Z0-9_-]+)+",resource)),
         "Use an exact resource basename including the extension")
    terminal=any(x is not None for x in (phase,reason,panel_requested,panel_actual))
    network=aborted or resource is not None
    need(all(v is None or _word(v) is not None for v in (phase,reason,panel_requested,panel_actual)),
         "Use exact identifiers")
    need(not (terminal and network),"Search request incidents separately from terminal reports")
    paths=list(discover(sources))
    allowed=roll=None
    if expected is not None:
        roll=fleet.inventory(expected,paths)
        allowed={(entry["packet"],name) for assignment in roll["assignments"]
                 for name,entry in assignment.get("stages",{}).items()}
    output=[]
    campaigns=Counter()
    seen=set()
    rejected=[]
    matched=duplicates=matching_packets=0
    matching_campaigns=set()
    for i,path in enumerate(paths,1):
        chosen=roll["files"][i-1] if roll else None
        if chosen and chosen["status"]!="selected":
            if chosen["status"]=="rejected":
                rejected.append(i)
            elif chosen["status"]=="duplicate":
                duplicates+=1
            continue
        page=[]
        try:
            doc=packet.read(path)
            digest=doc["sha256"]
            need(not chosen or chosen["packet"]==digest,"Return changed while reading")
            if digest in seen:
                duplicates+=1
                continue
            count=0
            for row in _matches(doc,allowed,filters):
                if terminal:
                    stops,remaining=_stops(row,phase,reason,filters,panel_actual=panel_actual,
                                           panel_requested=panel_requested)
                    if not stops:
                        continue
                if network:
                    signals,limited=_request_signals(row,aborted,resource)
                    if not signals:
                        continue
                if offset<=matched+count<offset+limit:
                    brief=_brief(doc,row,i,filters)
                    if terminal:
                        brief["matchedStops"]=stops
                        if remaining:
                            brief["remainingStops"]=remaining
                    if network:
                        brief["requestSignals"]=signals
                        if limited:
                            brief["requestSignalsLimited"]=True
                    page.append(brief)
                count+=1
            campaigns[doc["campaign"]]+=1
            if count:
                matching_packets+=1
                matching_campaigns.add(doc["campaign"])
            seen.add(digest)
            output.extend(page)
            matched+=count
        except fleet.ERRORS:
            rejected.append(i)
        finally:
            doc=None
            row=None
    result=dict(schema="sherloq.received-search/1",scope="expected-stages" if roll else "distinct-returns",
                files=len(paths),packets=len(seen),duplicates=duplicates,campaigns=len(campaigns),
                matchingCampaigns=len(matching_campaigns),matchingPackets=matching_packets,rejected=len(rejected),
                rejectedPositions=rejected[:10],matchingRows=matched,offset=offset,rows=output,
                nextOffset=offset+len(output) if offset+len(output)<matched else None)
    if roll:
        summary=roll["summary"]
        result["roster"]={k:summary[k] for k in ("expected","absent","conflicts","partial","complete",
                                                "coveredFiles","selectedFiles","exitCode")}
        result["roster"]["relations"]=dict(Counter(a["relation"] for a in roll["assignments"] if "relation" in a))
    else:
        result["extraSnapshots"]=sum(n-1 for n in campaigns.values())
    return result


def locate(sources,ref):
    need(isinstance(ref,str) and HEX.fullmatch(ref),"Expected a complete reference")
    for p in discover(sources):
        try:
            doc=packet.read(p)
            for stage,part in doc["stages"].items():
                for request in part["requests"]:
                    if reference(doc,stage,request["id"])==ref:
                        return doc,stage,request["id"]
        except fleet.ERRORS:
            continue
        finally:
            doc=None
    need(False,"No matching verified task")


def recall(sources,ref,destination,*,candidate=False):
    doc,stage,task=locate(sources,ref)
    order=selection.prepare(doc,stage,[task],candidate=candidate)
    selection.suite(order)
    need(destination.suffix==".json","Select a new JSON destination")
    packet.publish_new(destination,encode(order)+b"\n")
    return dict(selection=order["sha256"],packet=doc["sha256"],stage=stage,
                tasks=len(order["origin"]["tasks"]),candidate=candidate,productCalls=0)


def main(argv=None,*,sources=None):
    cli=argparse.ArgumentParser(description=__doc__,allow_abbrev=False)
    actions=cli.add_subparsers(dest="action",required=True)
    for action in ("find","read","select"):
        p=actions.add_parser(action,allow_abbrev=False)
        if sources is None:
            p.add_argument("sources",nargs="+",type=Path,help="Return or local directory of .json.gz files")
        else:
            p.set_defaults(sources=sources)
        if action=="find":
            p.add_argument("--expected",type=Path,help="Use only reconciled stages from a trusted local roster")
            p.add_argument("--flag",action="append",
                           help="Match a recorded signal. Repeat for alternatives. An unfiltered step can include later reruns.")
            p.add_argument("--step",dest="stage")
            p.add_argument("--limit",type=int,default=10)
            p.add_argument("--offset",type=int,default=0)
            p.add_argument("--history",action="store_true",
                           help="Also match earlier requested/actual observations, shown in matchedPrevious.")
            p.add_argument("--aborted",action="store_true",
                           help="Match a cancelled request in a page diagnostic or an observer, even after HTTP 200.")
            p.add_argument("--resource",metavar="BASENAME",
                           help="Exact recorded incident basename with extension. With --aborted the same event must name it.")
            p.add_argument("--phase",help="Exact phase, including before, after or setup-1-after in a panel.")
            p.add_argument("--panel-requested",help="Request declared by a panel report, none if absent from readable JSON")
            p.add_argument("--panel-actual",help="Route declared by this panel report, separate from the UI driver's --actual")
            p.add_argument("--reason",help="Exact declared reason or error code. With --phase match one record. "
                           "Search separately from --resource and --aborted. Route filters require a matching output.")
            for key in ("requested","actual","case","sample"):
                p.add_argument("--"+key)
        else:
            p.add_argument("--ref",required=True,help="Exact ref from find. Check the incident and campaign before choosing.")
            if action=="select":
                p.add_argument("--out",type=Path,required=True)
                p.add_argument("--candidate",action="store_true",
                               help="Allow a compatible changed build or driver, browser, GPU launch or schedule. Inputs and case settings stay bound.")
            else:
                p.add_argument("--full",action="store_true")
    args=cli.parse_args(argv)
    code=0
    try:
        if args.action=="find":
            manifest=None
            if args.expected:
                need(stat.S_ISREG(args.expected.lstat().st_mode) and args.expected.stat().st_size<=4*1024**2,
                     "Use a trusted local assignment list")
                manifest=load(args.expected)
                need(isinstance(manifest,dict),"Bad roster")
            result=search(args.sources,expected=manifest,**{k:getattr(args,k) for k in
                ("limit","offset","stage","flag","history","requested","actual","case","sample","aborted","resource",
                 "phase","reason","panel_requested","panel_actual")})
            code=1 if result["rejected"] else result.get("roster",{}).get("exitCode",0)
        elif args.action=="read":
            doc,stage,task=locate(args.sources,args.ref)
            row,=receive.rows(doc,stage=stage,task=[task])
            result=dict(packet=doc["sha256"],campaign=doc["campaign"],ref=args.ref,
                        task=row if args.full else receive.compact(row))
            if args.full:
                stage_data=doc["stages"][stage]
                result["sessionEvents"]=[e for e in stage_data["events"] if
                    e["kind"] in ("session","startup-error","shutdown-error","closed","stop")]
        else:
            result=recall(args.sources,args.ref,args.out,candidate=args.candidate)
        print(encode(result).decode())
        return code
    except fleet.ERRORS:
        print(encode(dict(error="cannot-"+args.action,productCalls=0)).decode())
        return 2


if __name__=="__main__":
    raise SystemExit(main())
