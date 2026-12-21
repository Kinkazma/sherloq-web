"""Private, offline cross-campaign index. Retain the source receipts when transporting the summaries."""
from __future__ import annotations

import argparse
from collections import Counter
from pathlib import Path
import re
import sys

from lab.analysis import _memory, analyze
from lab.codec import Invalid, encode, json_equal, load, need, sha
from lab.comparison import devices, first_in_session, fragments, station_index, temperature
from lab.evidence import HARDWARE_KEYS, is_hash
from lab.suite import BUNDLE
from lab.triage import triage

SCHEMA="sherloq.local-dossier/1"
LIMIT=128*1024**2
LABEL=re.compile("[a-z][a-z0-9_-]{0,47}")
SUMMARY="selected finished accepted pending byStatus exitCode"
HARDWARE=(*HARDWARE_KEYS,"adapterRequest","gpuLaunch")
PAIRS=("elaPairs","pcaPairs")
PAIR_TOTALS="selected passed failed inconclusive pending"
DIFFERENCES=("status scientific role contract domain referenceBackend candidateBackend "
             "referenceSha256 candidateSha256 referenceSampleSha256 candidateSampleSha256 "
             "width height bitDepth channels colorType count maxAbs maxChannel maxXY "
             "changedPixels changedFraction alphaChanged bounds p95Abs p99Abs mae rmse psnrDb ssim ssimMethod")


def values(source,keys):
    return {k:source[k] for k in keys.split() if k in source and source[k] is not None}


def _tokenize(entry):
    row={k:v for k,v in entry.items() if k!="sample"}
    if entry.get("sample"):
        row["sampleToken"]=sha(entry["sample"])
    return row


def _pairs(summary):
    evidence={}
    for key in PAIRS:
        if key in summary:
            pair=summary[key]
            row=values(pair,PAIR_TOTALS+" exitCode")
            row["unresolved"]=[values(p,"base equalized sizeMP requested repetition status reason")
                               for p in pair["pairs"] if p["status"]!="PASSED"]
            row["receipt"]=sha(pair)
            evidence[key]=row
    return evidence


def _partition(doc):
    merged="assignment" in doc
    source=doc["assignment"] if merged else doc["partition"]
    assignment={k:v for k,v in source.items() if k not in ("index","jobs")}
    return dict(assignment=sha(assignment),merged=merged,index=source.get("index"),total=source["total"],
                wholePlan=doc["summary"]["wholePlan"],outsideSelection=doc["summary"]["missingFromSelection"])


def _output(item):
    result=values(item,"inputSha256 pixelSha256 domainSha256 width height modelSha256 modelRequired score partial")
    files=item.get("files") or []
    result["files"]=len(files)
    result["scientificScope"]=(item.get("science") or {}).get("scope")
    result["receipt"]=sha(item)
    samples=[x["sampleSha256"] for x in files if is_hash(x.get("sampleSha256"))]
    if samples:
        result["samples"]=samples
    comparisons=[dict(file=i,kind=k,**values(f[k],DIFFERENCES))
                 for i,f in enumerate(files) for k in ("reference","comparison")
                 if f.get(k) and f[k].get("status")!="baseline"]
    if comparisons:
        result["comparisons"]=comparisons
    if photo:=item.get("photo"):
        result["photo"]=dict(client=photo["client"]["pixelSha256"],export=photo["exportSha256"],
                             differences={k:v["clientDifference"] for k,v in photo.items()
                                          if isinstance(v,dict) and v.get("clientDifference")})
    if clones:=item.get("clones"):
        result["clones"]=values(clones,"status positive entries linkedEntries pairs groups summaryOnly")
    checks=(item.get("science") or {}).get("checks",[])
    if checks:
        result["checks"]=dict(count=len(checks),failed=[v["id"] for v in checks if v.get("ok") is False])
    if item.get("modelRequired"):
        result["execution"]=values(item.get("execution") or {},"sessionReused sessionRuns modelLoadMs loadMs inferenceMs")
    return result


def _mode(record,requested,mode,verdict,first):
    result=dict(requested=requested,verdict=verdict.get("status"),observed=bool(mode),
                axes=verdict.get("axes",{}))
    if not mode:
        return result
    result.update(values(mode,"functional numerical actual acceleration elapsedMs importMs batchMs reason"))
    if mode.get("functional")!="not-run":
        result["position"]=temperature(record,mode,first)
    if mode.get("error"):
        result["error"]=values(mode["error"],"stage code")
    if mode.get("outputs"):
        result["outputs"]=[_output(item) for item in mode["outputs"]]
    if memory:=_memory(mode):
        result["memoryBytes"]=memory
    if "proxy" in mode and mode["proxy"]:
        result["gesture"]=values(mode["proxy"],"computed presented heldMs firstPresentationMs finalMs finalObserved")
    if mode.get("archive"):
        result["archive"]=values(mode["archive"],"scenario sizes width height gradient complete tools")
        result["archive"]["records"]=len(mode["archive"].get("records",[]))
    if mode.get("views"):
        result["views"]=values(mode["views"],"scenario observed partial passed codec quality levels nativeRequests")
    if mode.get("studio"):
        result["studio"]=values(mode["studio"],"scenario passed driver trusted draws operation closed restored")
    if mode.get("residence"):
        result["residence"]=values(mode["residence"],"scenario clients order exportsReleased invalidations sameReturn differentMiddle dispose")
    return result


def _record(record,binding,first):
    job=record["request"]
    status=record.get("result") or {}
    obs=status.get("observation") or {}
    local=values(job,"id case config operation kind sizeMP repetition paramsSha256 budget runnable excluded")
    local["requestSha256"]=sha(job)
    if job.get("sample"):
        local["sampleToken"]=sha(job["sample"])
    if job.get("experiment"):
        local["variants"]=values(job["experiment"],"family members requestedMP")
    station,origin,_=binding
    local.update(device=record.get("device"),station=station,binding=origin,status=status.get("status","PENDING"),
        spentSeconds=record.get("spentSeconds"),inputs=obs.get("inputs",job.get("inputHashes",[])),
        axes=status.get("axes",{}),attempts=[])
    if status.get("error"):
        local["error"]=values(status["error"],"stage code")
    if obs.get("differentialGap"):
        local["differentialGap"]=obs["differentialGap"]
    if job.get("auxiliaryHashes"):
        local["auxiliary"]=job["auxiliaryHashes"]
    refs=job.get("expectedReferences")
    if refs:
        local["referenceContract"]=sha(refs)
    for attempt in record["attempts"]:
        item=values(attempt,"attempt session sequence start end elapsed status phase")
        if attempt.get("error"):
            item["error"]=values(attempt["error"],"stage code")
        if attempt.get("receipts"):
            item["acknowledged"]=list(sorted(attempt["receipts"]))
        local["attempts"].append(item)
    measured={m["requested"]:m for m in obs.get("results",[])}
    verdicts={m["requested"]:m for m in status.get("modes",[])}
    local["modes"]=[_mode(record,m,measured.get(m),verdicts.get(m,{}),first) for m in job["modes"]]
    return local


def _distinct(group,token,what):
    need(token and token not in group,"Repeated "+what+" in the dossier")
    group.add(token)


def _environment(item):
    info=values(item,"target version platform arch")
    hw=item["hardware"]
    info["profile"]={key:hw.get(key) for key in HARDWARE}
    if isinstance(info["profile"]["features"],list):
        info["profile"]["features"]=sorted(info["profile"]["features"])
    return info


class Index:
    """One occurrence of each receipt, session and attempt. Never merge by task id alone."""
    def __init__(self):
        self.reports=set()
        self.campaigns=set()
        self.sessions=set()
        self.attempts=set()
        self.sources={}
        self.environments={}
        self.builds={}
        self.totals=Counter()
        self.by_status=Counter()
        self.routes=Counter()
        self.decisions=Counter()
        self.source_codes={}
        self.partial=[]
        self.pairs={key:Counter() for key in PAIRS}

    def digest(self,doc):
        plan=doc["plan"]
        assessment=analyze(doc)
        build=plan["build"]
        build_id=sha(build)
        self.builds[build_id]=build
        datum=dict(receipt=doc["sha256"],plan=plan["id"],harness=plan["harness"],build=build_id,
                   inputManifest=plan["inputs"],profile=plan["profile"]["name"],target=plan["profile"]["target"],
                   requirements=plan["profile"]["requirements"],sessions=[],records=[],
                   summary=values(doc["summary"],SUMMARY+" reason recoveredJobs retries missingFromSelection"),
                   screening=[_tokenize(v) for v in assessment["screening"]],warnings=doc["summary"]["warningEvents"],
                   partition=_partition(doc),pairs=_pairs(doc["summary"]))
        for key,pair in datum["pairs"].items():
            self.pairs[key].update(values(pair,PAIR_TOTALS))
        if (not datum["partition"]["merged"] and datum["partition"]["total"]>1):
            self.partial.append(doc["sha256"])
        datum["memorySignals"]=[values(m,"case device session actual n investigate")
                                 for m in assessment["memoryTrends"] if m["investigate"]]
        for key,value in devices(doc).items():
            env=_environment(value)
            need(json_equal(self.environments.setdefault(key,env),env),"Contradictory environment")
        for part,_ in fragments(doc):
            _distinct(self.reports,part["sha256"],"diagnostic or shard")
            for s in part["sessions"]:
                _distinct(self.sessions,s["session"],"session")
                datum["sessions"].append(dict(id=s["session"],opened=s["at"],closed="closed" in s,
                                              sample=sha(s["sample"])))
        first=first_in_session(doc)
        stations=station_index(doc)
        for record in doc["records"]:
            row=_record(record,stations[record["request"]["id"]],first)
            for attempt in row["attempts"]:
                _distinct(self.attempts,attempt["attempt"],"attempt")
            self.totals["recorded"]+=1
            self.totals["requestedModes"]+=len(row["modes"])
            for mode in row["modes"]:
                if mode["observed"]:
                    self.totals["modeReturns"]+=1
                    if mode.get("functional")=="not-run":
                        self.totals["notRun"]+=1
                self.routes[(mode["requested"],mode.get("actual") or "unknown",
                             mode.get("acceleration") or "unobserved",
                             mode["axes"].get("acceleration","unobserved"))]+=1
            datum["records"].append(row)
        self.decisions.update(v["decision"] for v in assessment["screening"])
        return datum

    def add(self,label,doc):
        need(type(label) is str and LABEL.fullmatch(label) and label not in self.sources,
             "Use distinct short neutral source labels")
        findings=triage(doc)  # includes the complete suite and comparison verdicts
        is_suite=doc["schema"]==BUNDLE
        summary=doc["summary"]
        if is_suite:
            _distinct(self.campaigns,summary["campaign"],"campaign")
        parts=doc["reports"] if is_suite else {"single":doc}
        if not is_suite and (doc.get("assignment") or doc.get("partition") or {}).get("parent"):
            need(False,"Provide the suite report to retain prerequisites and comparisons")
        record=dict(receipt=doc["sha256"],plan=doc["plan"]["id"],schema=doc["schema"],
                    summary=values(summary,SUMMARY+" comparisons steps missingFromSelection"),
                    triage={key:findings[key] for key in ("summary","groups","replay")},
                    reports={name:self.digest(entry) for name,entry in parts.items()})
        self.sources[label]=record
        self.totals.update({k:summary[k] for k in ("selected","finished","accepted","pending")})
        self.by_status.update(summary["byStatus"])
        self.source_codes[label]=summary["exitCode"]

    def finish(self):
        need(self.sources,"Supply at least one source")
        totals={k:self.totals[k] for k in ("selected","finished","accepted","pending","recorded",
                                          "requestedModes","modeReturns","notRun")}
        verdicts=set(self.source_codes.values())
        if self.partial:
            verdicts.add(3)  # Only an explicitly verified merge closes a split plan.
        totals.update(unreturnedModes=totals["requestedModes"]-totals["modeReturns"],
                      unissuedSelection=totals["selected"]-totals["recorded"],byStatus=dict(self.by_status),
                      partialReports=sorted(self.partial),pairs={k:dict(v) for k,v in self.pairs.items() if v},
                      diagnostics=len(self.reports),sessions=len(self.sessions),attempts=len(self.attempts),
                      sources=len(self.sources),environmentKeys=len(self.environments),
                      screening=dict(self.decisions),sourceCodes=self.source_codes,
                      exitCode=next((v for v in (1,2,3) if v in verdicts),0))
        need(totals["finished"]+totals["pending"]==totals["selected"] and
             totals["finished"]<=totals["recorded"]<=totals["selected"],"Invalid covered population")
        body=dict(schema=SCHEMA,scope="private-selected-work-including-repeats",unit="task",
                  automaticSelection=False,screeningOnly=True,
                  summary=totals,sources=self.sources,environments=self.environments,builds=self.builds,
                  routes=[dict(requested=k[0],actual=k[1],declared=k[2],assessed=k[3],modes=n)
                          for k,n in sorted(self.routes.items())])
        return dict(body,sha256=sha(body))


def build(paths):
    index=Index()
    for label,path in sorted(paths.items()):
        path=Path(path)
        need(path.is_file() and path.stat().st_size<=LIMIT,"Diagnostic missing or too large")
        index.add(label,load(path))
    return index.finish()


def main(argv=None):
    cli=argparse.ArgumentParser(description=__doc__,allow_abbrev=False)
    cli.add_argument("--source",metavar="NAME=FILE",required=True,action="append")
    out=cli.add_mutually_exclusive_group(required=True)
    out.add_argument("--out",type=Path)
    out.add_argument("--check",type=Path)
    cli.add_argument("--require-pass",action="store_true")
    args=cli.parse_args(argv)
    try:
        paths={}
        for spec in args.source:
            key,sep,path=spec.partition("=")
            need(sep and path and key not in paths,"Expected NAME=FILE exactly once")
            paths[key]=path
        doc=build(paths)
        if args.check:
            need(args.check.stat().st_size<=LIMIT and json_equal(doc,load(args.check)),
                 "Dossier differs from the original reports")
        else:
            body=encode(doc)+b"\n"
            need(len(body)<=LIMIT,"Split the dossier into smaller populations")
            with args.out.open("xb") as file:
                file.write(body)
        print(encode(dict(sha256=doc["sha256"],summary=doc["summary"])).decode())
        return doc["summary"]["exitCode"] if args.require_pass else 0
    except (ValueError,OSError,TypeError,KeyError,AttributeError,ArithmeticError,IndexError,RecursionError) as exc:
        print(str(exc) if isinstance(exc,Invalid) else "Cannot read or verify the local dossier",file=sys.stderr)
        return 1


if __name__=="__main__":
    sys.exit(main())
