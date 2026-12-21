"""Run a fixed CPU fraction as a private recording. Never post raw diagnostics to a CI log."""
from __future__ import annotations

import argparse
import builtins
from contextlib import contextmanager
from dataclasses import dataclass
import hashlib
import os
from pathlib import Path
import re
import sys
import time

sys.dont_write_bytecode=True
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))

from bench import fraction,positive,read_profile
from capture import fleet,packet,selection
from capture.station import Collection
from ci import restore,roles
from ci.artifacts import assignments,regular
from ci.collect import Execution
from footprint import DEFAULT_BUDGET,phase
from lab.codec import ROOT,Invalid,encode,load,need,sha
from lab.journal import exclusive
from lab.plan import compile_plan
from resources.admission import audit
from resources.assets import Assets,roots
from resources.sparse import subset


@dataclass(frozen=True)
class Scope:
    selected: restore.Selection
    definition: dict
    binding: dict
    disk: dict


def prepare(profile,shard,run_id,attempt,station,allowances,budget=DEFAULT_BUDGET):
    """Reuse the asset trace as a candidate subset. Bind a new driver and new task ids."""
    execution=Execution(run_id,attempt,profile)
    spec=read_profile(profile)
    plan=compile_plan(spec,input_path=roles.inputs(profile))
    matrix,shards=assignments(plan)
    need(shard in shards,"Unexpected fraction")
    selected=restore.selection(shard,profile)
    disk=phase.models(plan,matrix,execution,Path(allowances),budget=budget,local=True)[shard]
    if profile==roles.PHOTOS:
        ids={j.row["sample"] for j in selected.jobs}
        need(len(ids)==1,"A photograph must stay with both requests")
        spec["select"]["samples"]=sorted(ids)
    else:
        spec["select"]={"cases":[j.row["id"] for j in selected.jobs]}
    requests=[selection.key(j.request()) for j in selected.jobs]
    index=shards.index(shard)
    base=dict(schema="sherloq.ci-recording/1",profile=profile,assignment=matrix["include"][index],
              runId=run_id,attempt=attempt,station=station,originalPlan=plan.fingerprint,
              requests=requests,assets=sha(sorted(selected.names)),paths=len(selected.names),disk=disk["sha256"])
    definition=dict(schema="sherloq.suite/1",name="record-"+sha(base)[:40],
                    steps=[dict(id="fragment",profile=spec,useInputs=profile==roles.PHOTOS)])
    obj=Collection(Path.cwd(),definition,station=station)
    planned=obj.plans["fragment"]
    need(plan.header["inputs"]==planned.header["inputs"] and plan.header["build"]==planned.header["build"]
         and requests==[selection.key(j.request()) for j in planned.jobs]
         and len(requests)==2 and len(set(requests))==2 and all(not j.blocked() for j in planned.jobs),
         "Different field requests")
    need(disk["fraction"]["resources"]["pathsSha256"]==base["assets"],"Wrong disk projection")
    binding=packet.seal(dict(base,recording=obj.header["id"],pageDriver=planned.header["harness"]))
    return Scope(selected,definition,binding,disk)


@contextmanager
def restricted(tree):
    """One invocation in a dedicated local CLI process. No change to the user's shell."""
    k="SHERLOQ_ASSETS"
    original=os.environ.get(k)
    os.environ[k]=str(tree)
    try:
        yield
    finally:
        if original is None:
            del os.environ[k]
        else:
            os.environ[k]=original


class AssetChange(Invalid):
    def __init__(self,report):
        super().__init__("Changed product assets")
        self.digest=sha(report)


class _AuditRefusal(Invalid):
    """The recording was written and the final check rejected its asset comparison."""


def verify_files(scope,tree):
    item=scope.selected
    report=audit(Assets((tree,)),item.trace,item.jobs,"chromium",full_hash=True)
    if report["exitCode"]!=0 or report["byState"]!={"verified":len(item.names)}:
        raise AssetChange(report)
    return sha(report)


def counters(scope,code,doc=None):
    """Only these integers can appear on the worker's stdout."""
    need(type(code) is int and code in (0,1,3),"Unexpected transport state")
    index,total=scope.selected.shard
    result=dict(index=index,fractions=total,requested=len(scope.selected.jobs),exitCode=code)
    if doc is None:
        return result
    need(doc["plan"]["id"]==scope.binding["recording"],"Different run, fraction or edition")
    metrics=packet.verify(doc)
    for k in ("settled","attempts","events","reportedModes","pending","sessions"):
        need(type(metrics[k]) is int and metrics[k]>=0,"Expected a count")
        result[k]=metrics[k]
    need(result["requested"]==metrics["requested"] and
         (code!=0 or fleet._describe_stage(doc["stages"]["fragment"])["summary"]["complete"]),
         "Incomplete recording or unconfirmed transport")
    return result


def _save(file,doc):
    packet.publish_new(file,encode(doc)+b"\n")


def _site(exc):
    """Keep the innermost known harness module, excluding the generic assertion helper."""
    location=None
    tb=exc.__traceback__
    while tb:
        frame=tb.tb_frame
        tb,line=tb.tb_next,tb.tb_lineno
        code=frame.f_code
        path=Path(code.co_filename)
        if code is need.__code__ or path.name.startswith("test_") or not path.is_relative_to(ROOT):
            continue
        relative=path.relative_to(ROOT).as_posix()
        module=frame.f_globals.get("__name__","")
        if (not re.fullmatch(r"(?:bench|(?:ci|capture|footprint|lab|port|resources)/[a-z_][a-z0-9_]*)\.py",relative)
                or not (relative=="ci/record.py" and module==__name__
                        or relative==module.replace(".","/")+".py")
                or not path.is_file() or path.resolve()!=path):
            continue
        location=dict(file=relative,line=line)
    return location


def _failure(exc):
    """Only known exception types and a hash. Prefer the explicit filesystem cause, if present."""
    error=exc.__cause__ if isinstance(exc.__cause__,OSError) else exc
    kind=next(t.__name__ for t in type(error).__mro__ if t in (Invalid,AssetChange)
              or getattr(builtins,t.__name__,None) is t)
    number=error.errno if isinstance(error,OSError) else None
    try:
        digest=hashlib.sha256(str(error).encode("utf-8","replace")).hexdigest()
    except Exception:
        digest=None
    return dict(exception=kind,errno=number if type(number) is int and abs(number)<2**31 else None,
                source=_site(error) or _site(exc),messageSha256=digest)


def _incident(args,trace,exc=None):
    """Best effort, only after the outcome is fixed. Never modify a recording or its outcome."""
    if not args or args.incident_file is None:
        return
    try:
        path=Path(os.path.abspath(args.incident_file))
        if (str(path).startswith(("//","\\\\")) or path.suffix!=".json" or path.is_relative_to(ROOT)
                or args.incident_file.parent.resolve(strict=True)!=path.parent
                or path.is_symlink() or path.exists()):
            return
        assets=os.environ.get("SHERLOQ_ASSETS","").split(os.pathsep)
        for protected in (args.out,args.allowances,*(Path(name) for name in assets if name)):
            if protected is None:
                continue
            if str(protected).startswith(("//","\\\\")):
                return
            target=protected.resolve()
            if path.is_relative_to(target) or target.is_relative_to(path):
                return
        regular(path.parent,True)
        for folder in path.parents:
            if folder.samefile(ROOT) or any((folder/name).exists() for name in
                                           ("binding.json","orders.json","owner.lock")):
                return
        stage=trace["phase"] if exc is not None else trace.get("failure",trace["phase"])
        if isinstance(exc,_AuditRefusal) and "audit" in trace:
            stage,exc="assets-after",trace["audit"]
        record=dict(schema="sherloq.record-incident/1",exitCode=1,action=args.action,phase=stage,
                    exception=None,errno=None,source=None,messageSha256=None)
        if exc is not None:
            record.update(_failure(exc))
        _save(path,record)
    except Exception:
        pass


def _prefix(earlier,next_doc):
    if earlier is not None:
        events=earlier["stages"]["fragment"]["events"]
        need(earlier["campaign"]==next_doc["campaign"] and
             events==next_doc["stages"]["fragment"]["events"][:len(events)],"Lost event prefix")


def _published(files,staging,limit):
    """Only final names are evidence. Recognize the narrow window between link and unlink."""
    linked=False
    for path in staging:
        info=regular(path)
        need(info.st_size<=limit and info.st_nlink in (1,2),"Unexpected staging file")
        if info.st_nlink==2:
            need(not linked and files and (path.name=="result" or path.name.startswith(".return-"))
                 and os.path.samestat(info,regular(files[-1])),"Foreign staging link")
            linked=True
    for path in files:
        need(regular(path).st_nlink==1+int(linked and path==files[-1]),"Unexpected publication link")
    return linked


def _temporaries(folder):
    # tempfile.mkstemp in packet.publish_new. Never read or promote the temporary bytes.
    paths=[p for p in folder.iterdir() if p.name.startswith(".return-")]
    need(all(re.fullmatch(r"\.return-[a-z0-9_]{8}",p.name) for p in paths),"Invalid staging name")
    return paths


def _bound(root,scope):
    file=root/"binding.json"
    prior=[file] if file.exists() or file.is_symlink() else []
    staging=_temporaries(root)
    _published(prior,staging,len(encode(scope.binding))+1)
    if not prior:
        need(all(p.name=="owner.lock" or p in staging for p in root.iterdir()),"Choose a new private folder")
        return False
    need(load(file)==scope.binding,"Changed recording scope")
    return True


def _disk(part,model,publishing=False):
    """Check all *available* checkpoints in order. Never fill gaps after a crash."""
    path=part/"disk"
    if not path.exists():
        return []
    regular(path,True)
    actual={entry.name for entry in path.iterdir()}
    # bench._write_new uses one .bench-* directory per sample. Its atomic
    # writer may leave an empty directory, .result-* or the staged result.
    scratch=[path/name for name in actual if re.fullmatch(r"\.bench-[a-z0-9_]{8}",name)]
    staging=[]
    if scratch:
        need(len(scratch)==1 and not publishing and not (part/"receipt.json").exists(),
             "Overlapping disk publications")
        folder=scratch[0]
        regular(folder,True)
        actual.remove(folder.name)
        staging=list(folder.iterdir())
        need(len(staging)<=1 and all(re.fullmatch(r"result|\.result-[a-z0-9_]{8}",p.name)
                                     for p in staging),"Unexpected disk staging content")
    sequence=["model.json",*(key+".json" for key in phase.LOCAL)]
    need(actual==set(sequence[:len(actual)]),"Missing disk checkpoint")
    linked=_published([path/name for name in sequence[:len(actual)]],staging,16*1024)
    if staging:
        position=len(actual)-int(linked)
        need(position<len(sequence) and (sequence[position] in ("run.json","released.json"))==
             (part/"return.json.gz").is_file()
             and (not position or regular(staging[0]).st_size<=4096),"Wrong disk publication stage")
    if not actual:
        return []
    need(load(path/"model.json")==model,"Different disk assumptions")
    items=[]
    for point in phase.LOCAL:
        file=path/(point+".json")
        if file.name not in actual:
            break
        need(not (items and items[-1]["exitCode"]),"Invalid disk sequence")
        sample=load(file)
        need(sample==phase.sample(model,point,sample["freeBytes"],items),"Changed disk checkpoint")
        items.append(sample)
    need(not staging or linked or not (items and items[-1]["exitCode"]),"Disk publication after refusal")
    return items


def _history(root,scope):
    """Validate every available prefix before starting a new pass, including interrupted ones."""
    passes=root/"passes"
    need(passes.resolve()==passes and (root/"work").resolve()==root/"work" and _bound(root,scope),
         "Changed recording scope")
    anchor,current=None,None
    status=None
    incomplete=0
    for number,part in enumerate(sorted(passes.iterdir()),1):
        regular(part,True)
        need(part.name==f"{number:08d}","Unexpected invocation path")
        staging=_temporaries(part)
        names={p.name for p in part.iterdir() if p not in staging}
        need(len(staging)<=1 and names<={"disk","return.json.gz","receipt.json"} and
             not (part/"disk").is_symlink(),
             "Unexpected invocation content")
        files=[part/name for name in ("return.json.gz","receipt.json") if name in names]
        linked=_published(files,staging,packet.LIMIT)
        samples=_disk(part,scope.disk,bool(staging))
        if staging:
            # A return follows the two admissions. A receipt follows the release.
            position=len(files)-int(linked)
            need((position==0 and len(samples)==2 and not samples[-1]["exitCode"]) or
                 (position==1 and len(samples)==len(phase.LOCAL) and regular(staging[0]).st_size<=16384),
                 "Wrong return publication stage")
        doc=None
        if "return.json.gz" in names:
            need(len(samples)>=2 and not samples[1]["exitCode"],"No storage admission for this packet")
            doc=packet.read(part/"return.json.gz")
            counters(scope,3,doc)
            _prefix(current,doc)
            current=doc
        if "receipt.json" not in names:
            anchor=sha(dict(interrupted=number,previous=anchor,binding=scope.binding["sha256"],
                       disk=samples[-1]["sha256"] if samples else None,packet=doc and doc["sha256"]))
            incomplete+=1
            status=None
            continue
        need(doc is not None and len(samples)==len(phase.LOCAL),"Incomplete closure")
        note=load(part/"receipt.json")
        need(note["sha256"]==selection.digest(note) and note["binding"]==scope.binding["sha256"]
             and note["diskHead"]==samples[-1]["sha256"] and note["previous"]==anchor,"Broken receipt")
        data=counters(scope,note["summary"]["exitCode"],doc)
        need(data==note["summary"] and doc["sha256"]==note["returnSha256"] and
             (data["exitCode"]!=0 or not any(s["exitCode"] for s in samples)),"Wrong packet or disk incident")
        # A later, stable audit cannot establish which assets produced earlier observations.
        if note["assetsBefore"]!=note["assetsAfter"] or note.get("auditError"):
            raise _AuditRefusal("Assets changed or could not be checked. Keep this packet and use a new recording.")
        status=dict(data,incompletePasses=incomplete)
        anchor=note["sha256"]
    if current is not None or (root/"work"/"orders.json").exists():
        latest=packet.recover(root/"work",expected=scope.binding["recording"])
        _prefix(current,latest)
        if status is not None:
            need(latest==current,"An unreported invocation is present")
    return status,anchor


def validate(root,scope):
    status,_=_history(root,scope)
    need(status is not None,"Use capture recover for an unfinished invocation")
    return status


def run(root,scope,*,max_jobs=0,resume=False,trace=None):
    """Real page under a directory containing only the candidate fraction's assets."""
    if trace is None:
        trace={}
    trace["phase"]="open"
    root=Path(root).resolve()
    need(not root.is_relative_to(ROOT),"Use private output outside the sources")
    deadline=time.monotonic()+scope.binding["assignment"]["seconds"]
    root.mkdir(mode=0o700,parents=True,exist_ok=True)
    with exclusive(root):
        previous=None
        if not _bound(root,scope):
            _save(root/"binding.json",scope.binding)
        passes=root/"passes"
        passes.mkdir(mode=0o700,exist_ok=True)
        need(passes.resolve()==passes and (root/"work").resolve()==root/"work","Unexpected folder link")
        existing=sorted(passes.iterdir())
        if existing:
            trace["phase"]="history"
            status,previous=_history(root,scope)
            if status is not None and status["exitCode"]==0:
                return status
        trace["phase"]="open"
        part=passes/f"{len(existing)+1:08d}"
        model=scope.disk
        if model["fraction"]["requiredBytes"]>model["budgetBytes"]:
            return counters(scope,3)
        part.mkdir(mode=0o700)
        def measure(stage):
            trace["phase"]="disk-"+stage
            return phase.checkpoint(part/"disk",model,stage)
        if measure("before")["exitCode"]:
            return counters(scope,3)
        trace["phase"]="resources"
        with subset(roots(),scope.selected.names) as tree:
            trace["phase"]="assets-before"
            before=verify_files(scope,tree)
            if measure("linked")["exitCode"]:
                return counters(scope,3)
            trace["phase"]="collection"
            obj=Collection(root/"work",scope.definition,station=scope.binding["station"])
            budget=int(deadline-time.monotonic())
            if budget<=0:
                return counters(scope,3)
            trace["phase"]="execute"
            with restricted(tree):
                result=obj.execute(expected=scope.binding["recording"],max_seconds=budget,
                                   max_jobs=max_jobs,resume=resume)
            # Save the raw packet before making any more queries about the environment.
            trace["phase"]="packet"
            doc=packet.collect(obj)
            trace["phase"]="publish"
            receipt=packet.finish(doc,result,part/"return.json.gz")
            if result["exitCode"]==1:
                trace["failure"]="execute"
            if "deferredReturn" in receipt or measure("run")["exitCode"]:
                # Disk pressure must not turn a transport failure into a resumable pause.
                data=counters(scope,result["exitCode"] or 3,doc)
                return {"exitCode":1} if data["exitCode"]==1 else data
            audit_error=None
            trace["phase"]="assets-after"
            try:
                after=verify_files(scope,tree)
            except AssetChange as exc:
                trace["audit"]=exc
                after=exc.digest
                audit_error="changed"
            except (OSError,Invalid) as exc:
                trace["audit"]=exc
                after=None
                audit_error="unavailable"
            trace["phase"]="release"
        released=measure("released")
        if before!=after and audit_error is None:
            trace["audit"]=None
            audit_error="different"
        trace["phase"]="receipt"
        code=1 if audit_error else result["exitCode"] or (3 if released["exitCode"] else 0)
        data=counters(scope,code,doc)
        _save(part/"receipt.json",packet.seal(dict(binding=scope.binding["sha256"],summary=data,
          previous=previous,diskHead=released["sha256"],assetsBefore=before,assetsAfter=after,
          returnSha256=doc["sha256"],**({"auditError":audit_error} if audit_error else {}))))
        trace["phase"]="check"
        return validate(root,scope)


class Cli(argparse.ArgumentParser):
    def error(self,message):
        raise Invalid("Invalid recording options")


def main(argv=None):
    paths=Cli(add_help=False,allow_abbrev=False)
    paths.add_argument("--out",type=Path)
    paths.add_argument("--allowances",type=Path,default=ROOT/"footprint/example.json")
    paths.add_argument("--incident-file",type=Path,help="New private .json outside the recording, on exit 1 only")
    cli=Cli(description=__doc__,allow_abbrev=False,parents=[paths])
    cli.add_argument("action",choices=("plan","run","check"))
    cli.add_argument("--profile",choices=roles.ROLES,default=roles.SMOKE)
    cli.add_argument("--shard",type=fraction,required=True)
    cli.add_argument("--run-id",required=True)
    cli.add_argument("--attempt",type=positive,default=1)
    cli.add_argument("--station",required=True)
    cli.add_argument("--max-jobs",type=positive)
    cli.add_argument("--resume",action="store_true")
    cli.add_argument("--budget-bytes",type=int,default=DEFAULT_BUDGET)
    trace={"phase":"options"}
    args=None
    if argv is not None:
        argv=list(argv)
    try:
        args=cli.parse_args(argv)
        need(0<args.budget_bytes<2**53,"Enter an exact positive byte count")
        need(args.action=="run" or not (args.resume or args.max_jobs),"Unexpected execution option")
        need(args.action=="plan" or args.out,"Missing recording folder")
        trace["phase"]="prepare"
        task=prepare(args.profile,args.shard,args.run_id,args.attempt,args.station,args.allowances,args.budget_bytes)
        trace["phase"]=args.action
        if args.action=="plan":
            required=task.disk["fraction"]["requiredBytes"]
            data=dict(counters(task,0 if required<=args.budget_bytes else 3),candidatePaths=len(task.selected.names),
                      modeledBytes=required,budgetBytes=args.budget_bytes)
        elif args.action=="check":
            data=validate(args.out.resolve(),task)
        else:
            data=run(args.out,task,max_jobs=args.max_jobs or 0,resume=args.resume,trace=trace)
    except Exception as exc:
        if args is None:
            try:
                args,_=paths.parse_known_args(argv)
                args.action=None
            except Invalid:
                pass
        if not isinstance(exc,fleet.ERRORS+(RuntimeError,)) and not (args and args.incident_file):
            raise
        data={"exitCode":1}
        _incident(args,trace,exc)
    else:
        if data["exitCode"]==1:
            _incident(args,trace)
    finally:
        trace.pop("audit",None)
    print(encode(data).decode())
    return data["exitCode"]


if __name__=="__main__":
    sys.exit(main())
