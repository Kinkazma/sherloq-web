"""Verify an offline browser rehearsal with disk samples. Exercise time and incident decisions in memory."""
from __future__ import annotations

import argparse
from pathlib import Path
import sys
import tempfile

from ci import artifacts as records, budget, carry, disk_verdict
from ci.collect import Execution
from footprint import DEFAULT_BUDGET
from footprint.phase import LOCAL, models, sample
from lab.codec import ROOT, Invalid, encode, file_sha, load, need, save, sha
from lab.report import verify


def timing(plan, matrix, parts):
    # Artificial time after entering the executor. Never substitute this clock for measurement.
    cases=[]
    for elapsed, target in ((10,"reserved"),(960,"limited"),(1170,"pending-only"),(1280,"refused")):
        clock=type("Clock",(),dict(wall=lambda:1800000000+elapsed,monotonic=lambda:2000+elapsed))
        quotes=[budget.quote(plan,part,matrix,plan.fingerprint,[1800000000,2000],clock=clock,
                             allow_partial=True,pending_only_if_short=True) for part in parts]
        need(all(v["status"]==target for v in quotes), "Time prediction changed")
        cases.append(dict(elapsedSeconds=elapsed,fractions=len(quotes),
                          **{k:quotes[0][k] for k in ("status","maxSeconds","reason","exitCode")}))
    return cases


def failure(model, folder):
    """Make one *synthetic* low-water observation, without allocating space on purpose."""
    folder.mkdir()
    save(folder/"model.json",model)
    prior=[]
    for state in LOCAL:
        low = state == "run"
        reading = model["protectedBytes"]-1 if low else model["budgetBytes"]
        doc=sample(model,state,reading,prior)
        save(folder/(state+".json"),doc)
        prior.append(doc)
        if low:
            break
    return disk_verdict.closed(model,folder)


def review(root, allowances=None):
    spec=Path(allowances or ROOT/"footprint/example.json")
    root=Path(root)
    base=load(root/"rehearsal.json")
    run=Execution(base["runId"],base["attempt"],base["profile"])
    plan=carry._plan(run.profile)
    matrix,parts=records.assignments(plan)
    need(load(root/"matrix.json")==matrix and plan.fingerprint==base["plan"], "Stale rehearsal")
    # Checks input digests, matrix, original receipts, attempt binding and the actual diagnostics.
    withheld=carry.demo(root,parts[-1])
    doc=load(root/"collection.json")
    verify(doc)
    need(file_sha(root/"collection.json")==base["collectionSha256"] and
         doc["summary"]["byStatus"]==base["results"] and base["uploads"]==base["remoteJobs"]==0 and
         all(base[k] is True for k in ("foreignAttemptRejected","missingShardRejected","partialResume",
                                      "pauseHonored","replayUnchanged","verifiedAssetsBeforeAndAfter")),
         "Missing local evidence")
    expected=models(plan,matrix,run,spec,local=True)
    stats=load(root/"footprint/summary.json")
    need(stats["schema"]=="sherloq.disk-rehearsal/1" and stats["scope"]=="local-links" and
         stats["plan"]==plan.fingerprint and stats["measuredPeak"] is False and
         stats["sha256"]==sha({k:v for k,v in stats.items() if k!="sha256"}) and
         stats["rehearsalSha256"]==base["sha256"], "Unexpected local disk summary")
    bare,combined,previous=[],[],[]
    original=load(root/"closed"/(run.profile+".json"))
    for part, reading in zip(parts,stats["shards"],strict=True):
        i=part[0]
        path=root/"footprint"/f"shard-{i}"
        model=expected[part]
        need(reading==dict(shard=matrix["include"][i-1]["shard"], binding=model["sha256"],
                           lastSampleSha256=load(path/"released.json")["sha256"],
                           projectedCheckoutRequiredBytes=model["fraction"]["requiredBytes"]),
             "Measurements belong to a different fraction")
        decision=disk_verdict.closed(model,path)
        need(decision["decision"]=="within-model", "Incomplete local disk evidence")
        receipt=records.project(load(root/f"shard-{i}/diagnostic.json"),plan,run,part)
        bare.append(receipt)
        combined.append(disk_verdict.attach(receipt,decision))
        previous.append(disk_verdict.attach(receipt,disk_verdict.comparable(original["receipts"][i-1],decision)))
    result=records.combine(combined,plan,run)
    attached="computeExitCode" in original
    need(encode(original)==encode(records.combine(previous if attached else bare,plan,run))
         and result["summary"]==base["closedSummary"] and not result["diskIncidents"],
         "Original evidence cannot establish the projection")
    with tempfile.TemporaryDirectory(prefix="ci-disk-",dir=root.parent) as tmp:
        fault=failure(expected[parts[-1]],Path(tmp)/"trial")
        damaged=records.combine([*combined[:-1],disk_verdict.attach(bare[-1],fault)],plan,run)
        need(fault["decision"]=="over-budget" and damaged["diskIncidents"]==[parts[-1][0]]
             and damaged["summary"]["exitCode"]==1 and damaged["computeExitCode"]==0,
             "Incident lost the distinction between resource failure and successful computation")
    model=expected[parts[0]]
    return records.seal(dict(schema="sherloq.ci-recap/2",profile=run.profile,
           original=base["sha256"],measuredDisk=stats["sha256"],projection=result,
           attachedDuringTrial=attached,closedBytes=len(encode(result))+1,measuredPeak=False,
           budgetBytes=model["budgetBytes"],productCasesExecuted=0,
           simulations=dict(time=timing(plan,matrix,parts),missing=withheld,
                            disk=dict(decision=fault["decision"],exitCode=damaged["summary"]["exitCode"],
                                      computeExitCode=damaged["computeExitCode"],
                                      incidents=damaged["diskIncidents"]))))


def main(argv=None):
    cli=argparse.ArgumentParser(description=__doc__,allow_abbrev=False)
    cli.add_argument("rehearsal",type=Path)
    cli.add_argument("--allowances",type=Path)
    group=cli.add_mutually_exclusive_group()
    group.add_argument("--out",type=Path)
    group.add_argument("--check",type=Path)
    args=cli.parse_args(argv)
    try:
        result=review(args.rehearsal,args.allowances)
        if args.out:
            need(not args.out.exists() and not args.out.is_symlink(),"Choose a fresh path")
            save(args.out,result)
        if args.check:
            need(encode(load(args.check))==encode(result),"Recap differs from source")
        leaf=result["projection"]
        print(encode(dict(profile=result["profile"],summary=leaf["summary"],incidents=leaf["diskIncidents"],
                          closedBytes=result["closedBytes"],originalWithDisk=result["attachedDuringTrial"])
                     if args.out or args.check else result).decode())
        return leaf["summary"]["exitCode"]
    except (OSError,ValueError,TypeError,KeyError,AttributeError,IndexError,RuntimeError) as err:
        print(str(err) if isinstance(err,Invalid) else type(err).__name__,file=sys.stderr)
        return 1


if __name__=="__main__":
    raise SystemExit(main())
