"""Verify clone counters independently of the product. No detector thresholds."""
import re
from .codec import HEX, Invalid, fields, json_equal, need, number

BRANCHES = {"clone-0":{"sparse"}, "clone-4":{"sparse"}, "clone-5":{"zernike"},
            "clone-6":{"sift"}, "clone-14":{"sift", "zernike"}, "clone-19":{"sift", "zernike"}}
FIXTURES = {"copy-move":"translation", "repeated-pattern":"periodic"}
EXTENDED = "Extended: PatchMatch Zernike + PatchMatch SIFT + Mirror"
PATCHES = (8,8,6,8,10,12,8,8,6,10,12)
CHARTS = {"shift":40000, "mirror-x":40000, "rotate-90":40000, "scale-125":62500}
SUPPORT = ("pixels","source","target","outside","hullSha256")


def count(item, key, upper=2**53-1, lower=0):
    return number(item.get(key), key, lower, upper, integer=True)


def _best(best, support, chart):
    """Reconstruct the IoU floor from the two intersections and the actual target area."""
    def overlap(which):
        area = count(best,which+"Hull",support["pixels"],1)
        inside = count(best,which+"Intersection",min(area,support[which]),1)
        ref_area = CHARTS[chart] if chart and which=="target" else 40000
        return inside/(ref_area+area-inside)
    expected = min(overlap("source"),overlap("target"))
    need(abs(number(best["balance"],"balance",0,1)-expected)<=5.1e-9,
         "Envelope overlap contradicts the areas")
    if chart:
        need(best.get("direction") in ("forward","reverse","tie") and
             "maxTranslationErrorPx" not in best, "Missing transform orientation")
        number(best["maxTransformErrorPx"],"transform error",0,1e12)
    else:
        need("maxTransformErrorPx" not in best and "direction" not in best,"Unexpected transform")
        number(best["maxTranslationErrorPx"],"translation error",0,1e12)


def _extended(data, chart):
    """Reconcile the eleven search fields with the two voting families."""
    d, branches, pairs = data["dense"], data["branches"], count(data,"pairs",66000)
    count(data, "points", 2*pairs, 2 if pairs else 0)
    fields(d, ("fields","reusedFields","reportedGpuJobs","reusedResult","belowThreshold","uniqueLinks",
               "unsampledLinks","basePairs","passes","cached"), "extended dense evidence")
    passes=d.get("passes")
    need(count(d,"fields")==11 and isinstance(passes,list) and len(passes)==11,
         "Incomplete extended field list")
    # Older translation receipts retained only per-family supports. They still
    # establish counts, but cannot supply a missing base-pass fingerprint.
    detailed=bool(chart or any(set(p).intersection((*SUPPORT,"best")) for p in passes))
    capacity=0
    for i,(p,patch) in enumerate(zip(passes,PATCHES)):
        zernike, reflected, detail = i in (0,6), i>=6, i>=2
        transform=i in (2,3,4,5,8,9,10)
        shift=0 if zernike else 3*max(8,patch)//2
        side=1000-2*shift
        capacity+=side*side
        expected=dict(id=i, branch="zernike" if zernike else "sift", targetPatch=patch,
                      stage="mirror" if reflected else "extended" if detail else "base",
                      width=side, height=side, shift=shift, reflection=reflected,
                      quarterTurn=detail and not zernike, requireTransform=transform, requireDetail=detail)
        allowed=(*expected,"reusedField","reportedGpu","groups","groupedPairs","entries","entryPairs",
                 "linked","detailGroups")
        if detailed and i<2:
            allowed=(*allowed,*SUPPORT)
        if detailed and (i<2 or chart):
            allowed=(*allowed,"best")
        fields(p, (*allowed,"turns") if transform else allowed, "extended pass")
        need(all(json_equal(p.get(k),v) for k,v in expected.items()) and
             type(p.get("reusedField")) is bool and type(p.get("reportedGpu")) is bool and
             not (p["reusedField"] and p["reportedGpu"]),"Wrong dense pass or route")
        groups=count(p,"groups",2048)
        entries=count(p,"entries",groups)
        grouped=count(p,"groupedPairs",6000,6*groups)
        used=count(p,"entryPairs",grouped,3*entries)
        linked=count(p,"linked",entries)
        if detailed and (i<2 or chart):
            support=branches[p["branch"]]
            if i<2:
                # The base support is a subset of the branch support. Equality
                # is mandatory when no other entry contributes to the branch.
                for key in ("source","target","outside","pixels"):
                    count(p,key,support[key])
                need(p["source"]+p["target"]+p["outside"]==p["pixels"] and
                     (entries or not p["pixels"]) and HEX.fullmatch(p["hullSha256"]) and
                     (p["pixels"]!=support["pixels"] or p["hullSha256"]==support["hullSha256"]) and
                     (entries!=support["entries"] or p["pixels"]==support["pixels"]),
                     "Base support outside family union")
                support=p
            need(isinstance(p["best"],dict) if linked else p["best"] is None,
                 "Missing pass contact or unsupported claim")
            if linked:
                _best(p["best"],support,chart)
        need(bool(groups)==bool(grouped) and bool(entries)==bool(used) and
             count(p,"detailGroups")== (groups if detail else 0),"Contradictory dense group counts")
        if transform:
            turns=p.get("turns")
            need(isinstance(turns,list) and len(turns)==4 and
                 all(type(v) is int and v>=0 for v in turns) and sum(turns)==groups and
                 (i!=3 or not turns[0]),"Contradictory recovered turns")
    base=count(d,"basePairs",min(36000,pairs))
    count(d,"belowThreshold",capacity)
    reuse=count(d,"reusedFields",11)
    need(reuse==sum(p["reusedField"] for p in passes) and
         count(d,"reportedGpuJobs",11)==sum(p["reportedGpu"] for p in passes) and
         type(d["reusedResult"]) is bool and d["cached"] is bool(reuse or d["reusedResult"]),
         "Contradictory dense executions")
    need(sum(p["groupedPairs"] for p in passes[:6])<=base and
         sum(p["groupedPairs"] for p in passes[6:])<=pairs-base<=30000,
         "Wrong mirror pair counts")
    for name,b in branches.items():
        members=[p for p in passes if p["branch"]==name]
        for key in ("groups","groupedPairs","entries","entryPairs","linked"):
            need(sum(p[key] for p in members)==b[key],"Wrong family or duplicated pass")
        if b.get("best"):
            p=passes[count(b["best"],"passId",10)]
            need(p["branch"]==name and p["linked"],"Best match outside linked family")
            if "best" in p:
                need(json_equal(dict(p["best"],passId=p["id"]),b["best"]),"Wrong best contact")
            need(all(q["best"]["balance"]<=b["best"]["balance"] for q in members if q.get("best")),
                 "Best pass exceeds family maximum")


def check(row, output):
    """Keep unknown evidence unknown and reject a partial summary promoted to a full one."""
    try:
        _check(row, output)
    except (AttributeError, KeyError, TypeError) as error:
        raise Invalid("Missing or malformed clone measurement") from error


def _check(row, output):
    data = output.get("clones")
    extended = row.get("config")=="clone-19"
    chart = row.get("variant") if extended and row.get("variant") in CHARTS else None
    eligible = (row.get("config") in BRANCHES and row.get("fixtureSource") == "synthetic" and
                not row.get("sample") and row["sizeMP"] == 1 and row.get("kind") == "analysis" and
                (not extended or row["fixture"]=="copy-move" and (chart or row["variant"]=="default")))
    if not eligible:
        need(data is None, "Unexpected clone observation")
        return
    need(isinstance(data,dict) and data.get("schema")=="sherloq.clone-observation/1",
         "Missing clone observation")
    if extended:
        p=row["params"]
        need(row["id"]=="clone-19-"+row["variant"]+"-1mp" and row["operation"]=="tampering.copyMove.dense" and
             row["catalogOperation"]=="tampering.copyMove.sparse" and p["profile"]==EXTENDED and
             p["flip"] is True and p["patch"]==8 and p["model"]=="Similarity" and
             p["limit"]==6000 and p["radius"]==600 and p["minimum"]==7 and p["regions"]==[] and
             p["guides"]==[] and p["excluded"]==[] and p["compare"] is False and
             json_equal(output.get("params"),p),"Wrong extended preset")
    status = data["status"]
    need(status in ("measured","inconclusive","inconsistent"), "Unknown clone observation")
    if status != "measured":
        need(re.fullmatch(r"[a-z0-9-]{1,80}",data["reason"]), "Unexplained clone result")
        if not data.get("summaryOnly") and not (extended and "dense" in data):
            return
    else:
        need("reason" not in data and "summaryOnly" not in data, "Partial clone measurement")
    branches = data["branches"]
    copy = row["fixture"]=="copy-move"
    need((chart or FIXTURES[row["fixture"]]) == data["fixture"] and set(branches)==BRANCHES[row["config"]]
         and output["width"]==output["height"]==1000, "Inconsistent clone domain")
    entries = count(data, "entries", 32768)
    votes = count(data, "peakMethodVotes", sum(bool(b["entries"]) for b in branches.values()))
    no_vote=extended and status=="inconclusive" and entries and not votes and data.get("reason") in (
        "entries-without-vote", "cache-observed", "no-observable-comparisons")
    need(data["positive"] is (votes > 0) and
         (no_vote or bool(votes)==bool(entries)) and
         sum(count(b,"entries",entries) for b in branches.values())==entries,
         "Inconsistent clone signal")
    for b in branches.values():
        count(b, "entryPairs", lower=3*b["entries"])
    if copy:
        need("alertWithoutPaste" not in data, "Confusion between positive and control")
        if data.get("contact") != "work-limit":
            need(sum(count(b,"linked",b["entries"]) for b in branches.values())==
                 count(data,"linkedEntries",entries), "Inconsistent clone links")
    else:
        need(data["alertWithoutPaste"] is data["positive"] and "linkedEntries" not in data,
             "Confusion between control and positive")
    if data.get("summaryOnly"):
        need(data["summaryOnly"] is True and status=="inconclusive" and
             data["summarySource"]=="resume-entries" and data["reason"] in
             ("json-admission-limit","geometry-work-limit") and
             not set(data).intersection(("groups","pairs","candidateComparisons","dense","sparse")),
             "Summary-only observation overstates its scope")
        return
    partial=extended and status=="inconclusive"
    if partial:
        need(data["reason"] in ("cache-observed","no-observable-comparisons","entries-without-vote",
                                "no-linked-entry"),"Unexpected partial extended pass")
        if data["reason"]=="no-linked-entry":
            need(count(data,"linkedEntries")==0,"Contradictory linked entries")
        if data["reason"]=="entries-without-vote":
            need(no_vote, "Contradictory missing vote")
    else:
        need(not copy or count(data,"linkedEntries")>0, "No linked entry")
    need(re.fullmatch(r"0|[1-9][0-9]{0,19}",data["candidateComparisons"]) and
         int(data["candidateComparisons"]) < 2**64 and
         (partial and data["reason"]=="cache-observed" or
          (data["candidateComparisons"]=="0")==(partial and data["reason"]=="no-observable-comparisons")),
         "No measured comparisons")
    pairs = count(data,"pairs")
    need(not pairs or count(data,"points")>=2, "Missing points")
    groups = count(data,"groups",2048,entries)
    grouped = sum(count(b,"groupedPairs",pairs,b["entryPairs"]) for b in branches.values())
    need(sum(count(b,"groups",groups,b["entries"]) for b in branches.values())==groups and
         groups-entries==count(data,"groupsWithoutEntry") and
         pairs-grouped==count(data,"pairsOutsideGroups") and
         grouped-sum(b["entryPairs"] for b in branches.values())==count(data,"groupedPairsWithoutEntry"),
         "Inconsistent clone grouping")
    if "sparse" in branches:
        s = data["sparse"]
        need(s["cached"] is False and count(s,"stageHits")==0 and count(s,"stages")>=3,
             "Reused sparse stages")
    else:
        d = data["dense"]
        if extended:
            _extended(data,chart)
        else:
            need(count(d,"fields")==len(branches),"Wrong number of dense fields")
        if not partial or data["reason"]!="cache-observed":
            need(count(d,"reusedFields")==0 and d["cached"] is False and d["reusedResult"] is False,
                 "Reused dense field")
        need(count(d,"uniqueLinks",count(d,"belowThreshold")) == pairs+count(d,"unsampledLinks"),
             "Inconsistent dense passes")
    for b in branches.values():
        pixels = count(b,"pixels",10**6)
        need(HEX.fullmatch(b["hullSha256"]), "Invalid hull digest")
        if copy:
            target_area=CHARTS[chart] if chart else 40000
            need(count(b,"source",40000) + count(b,"target",target_area) + count(b,"outside")==pixels and
                 bool(b["linked"]) == bool(b["best"]), "Inconsistent envelope counts")
            best = b["best"]
            if best:
                _best(best,b,chart)
