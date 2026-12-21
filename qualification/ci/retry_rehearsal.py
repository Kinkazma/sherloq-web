"""One local, real browser rehearsal of an absent fraction followed by one pending job."""
from __future__ import annotations

import argparse
from collections import Counter
import os
from pathlib import Path
import subprocess
import sys
import uuid

from bench import fraction
from ci import artifacts as records, budget, carry, continued, disk_verdict
from ci.collect import Execution, admitted
from ci.roles import PHOTOS, ROLES, inputs, labels
from footprint import DEFAULT_BUDGET
from footprint.phase import checkpoint, models
from lab.codec import ROOT, Invalid, encode, load, need, save, sha
from lab.journal import State
from lab.report import snapshot
from lab.runtime import worker_env
from resources.admission import audit, observed_names
from resources.assets import Assets, receipt, roots
from resources.sparse import subset


def exact(path, value, check):
    if check or path.exists():
        need(not path.is_symlink() and encode(load(path))==encode(value),"Rehearsal evidence changed")
    else:
        need(not path.is_symlink(),"Indirect output refused")
        save(path,value)


def launch(plan,run,base,work,model,root,partial):
    started=budget.stamp()
    jobs,_=plan.shard(*work)
    paths=roots()
    trace=receipt()
    names=observed_names(trace,jobs,"chromium")
    need(names and names<=set(observed_names(trace,plan.shard(*base)[0],"chromium")),
         "Refined partition exceeds the resource grant")
    root.mkdir(exist_ok=False)
    def disk(state):
        need(checkpoint(root/"footprint",model,state)["exitCode"]==0,"Insufficient margin")
    disk("before")
    with subset(paths,names) as tree:
        def integrity():
            report=audit(Assets((tree,)),trace,jobs,"chromium")
            need(report["exitCode"]==0 and report["byState"]=={"verified":len(names)},"Asset mismatch")
            return report
        before=integrity()
        disk("linked")
        allowed=budget.quote(plan,base,records.assignments(plan)[0],plan.fingerprint,started)
        need(allowed["status"]=="reserved","No time for local rehearsal")
        native=inputs(run.profile)
        cmd=[sys.executable,"-B","bench.py","run",run.profile,"--shard","%d/%d"%work,
             "--out",str(root/"result"),"--expect-plan",plan.fingerprint,"--quiet",
             "--max-seconds",str(allowed["maxSeconds"])]
        if native:
            cmd+=["--inputs",str(native)]
        if partial:
            cmd+=["--max-jobs","1"]
        try:
            proc=subprocess.run(cmd,cwd=ROOT,env={**worker_env(None),"SHERLOQ_ASSETS":str(tree)},
                                capture_output=True,stdin=subprocess.DEVNULL,timeout=630)
            need(proc.returncode==(3 if partial else 0),"Unexpected browser verdict")
        finally:
            disk("run")
        need(integrity()==before,"Assets changed")
    disk("released")


def rehearse(root,profile,check):
    root=root.resolve()
    need(not root.is_relative_to(ROOT),"Rehearsal belongs outside the source tree")
    plan=carry._plan(profile)
    matrix,shards=records.assignments(plan)
    spec=ROOT/"footprint/example.json"
    ident=root/"identity.json"
    if not check:
        root.mkdir(parents=True,exist_ok=True)
    tag=load(ident)["run"] if ident.exists() or check else "local-"+uuid.uuid4().hex
    run=Execution(tag,1,profile)
    need(tag.startswith("local-"),"Local identities only")
    exact(ident,dict(run=tag,profile=profile,plan=plan.fingerprint,matrix=matrix),check)
    counts=Counter()
    sources=[]
    def read(who,base,work,partial=False):
        folder=root/("attempt-%d-shard-%d"%(who.attempt,base[0]))
        model=models(plan,matrix,who,spec,local=True)[base]
        if not check and not folder.exists():
            launch(plan,who,base,work,model,folder,partial)
        dest=folder/"result"
        doc=admitted(load(dest/"diagnostic.json"),plan,work,execution=who)
        jobs,scope=plan.shard(*work)
        state=State(dest,plan,scope,jobs).replay()
        need(encode(snapshot(state))==encode(doc) and load(dest/"summary.json")==doc["summary"] and
             doc["summary"]["pending"]==int(partial) and doc["summary"]["exitCode"]==(3 if partial else 0),
             "Unexpected diagnostic or incomplete state")
        actual=[r["request"]["id"] for r in doc["records"] for a in r["attempts"]]
        counts.update(actual)
        sources.append(dict(attempt=who.attempt,base=list(base),work=list(work),
                            cases=[labels(plan)[job] for job in actual],diagnostic=doc["sha256"]))
        disk=disk_verdict.closed(model,folder/"footprint")
        need(disk["decision"]=="within-model","Disk incident")
        proof=who.receipt(plan.fingerprint,doc,*work)
        exact(dest/"receipt.json",proof,check)
        return doc,proof,disk

    def closed(who,base,partial=False):
        doc,proof,disk=read(who,base,base,partial)
        packet=disk_verdict.attach(records.project(doc,plan,who,base),disk)
        need(packet["sourceReceiptSha256"]==proof["sha256"],"Detached receipt")
        return packet,proof

    # Deliberately leave the last fraction unscheduled. The first stops
    # after its first admitted job in a separate, genuinely closed session.
    kept=[closed(run,part,part==shards[0])[0] for part in shards[:-1]]
    missing=shards[-1]
    grant=carry.prepare(plan,run,missing,matrix,kept)
    exact(root/"missing.json",grant,check)
    second=Execution(tag,grant["nextAttempt"],profile)
    returned,proof=closed(second,missing)
    partial=carry.finish(plan,grant,grant["sha256"],returned,proof)
    exact(root/"partial.json",partial,check)
    need(partial["summary"]["pending"]==1 and partial["summary"]["exitCode"]==3,
         "A pending case was lost")
    next_grant=continued.prepare(plan,second,dict(grant=grant,result=partial),"local-links",
                                 DEFAULT_BUDGET,sha(load(spec)))
    exact(root/"continuation.json",next_grant,check)
    assignment,=next_grant["assignments"]
    base,work=fraction(assignment["base"]),fraction(assignment["work"])
    need(base==shards[0] and len(assignment["cases"])==1,"Continuation not targeted")
    third=Execution(tag,next_grant["nextAttempt"],profile)
    doc,proof,disk=read(third,base,work)
    reply=continued.project(plan,next_grant,next_grant["sha256"],work,doc,proof,disk)
    exact(root/"return.json",reply,check)
    result=continued.reconcile(plan,next_grant,[reply])
    exact(root/"result.json",result,check)
    need(counts==Counter(j.id for j in plan.jobs) and result["summary"]["exitCode"]==0 and
         result["newlyAccepted"]==1 and not result["remaining"],"Missing or repeated product calls")
    try:
        continued.reconcile(plan,next_grant,[reply,reply])
    except Invalid:
        pass
    else:
        raise Invalid("Duplicate result accepted")
    report=records.seal(dict(schema="sherloq.ci-real-continuation/1",profile=profile,plan=plan.fingerprint,
            sources=sources,result=result["sha256"],originalFractions=len(shards),absent=list(missing),
            newWork=list(work),retained=result["alreadyAccepted"],additional=result["newlyAccepted"],
            observedAttempts=sum(counts.values()),distinctJobs=len(counts),duplicateRejected=True,
            collectionBytes=len(encode(result))+1,uploads=0,remoteJobs=0,summary=result["summary"]))
    exact(root/"trial.json",report,check)
    return report


if __name__=="__main__":
    cli=argparse.ArgumentParser(description=__doc__,allow_abbrev=False)
    cli.add_argument("folder",type=Path)
    cli.add_argument("--profile",choices=ROLES,default=PHOTOS)
    cli.add_argument("--check",action="store_true")
    args=cli.parse_args()
    try:
        result=rehearse(args.folder,args.profile,args.check)
        print(encode({k:v for k,v in result.items() if k!="sources"}).decode())
    except (OSError,ValueError,TypeError,KeyError,AttributeError,IndexError,RuntimeError,subprocess.SubprocessError) as err:
        print(str(err) if isinstance(err,Invalid) else type(err).__name__,file=sys.stderr)
        raise SystemExit(1)
