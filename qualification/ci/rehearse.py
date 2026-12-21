"""Exercise a fixed CI role locally, with no checkout, service or upload."""
from __future__ import annotations

import argparse
import os
from pathlib import Path
import subprocess
import sys
import tempfile
from uuid import uuid4

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
sys.dont_write_bytecode = True

from bench import fraction, read_profile
from ci.artifacts import assignments
from ci.collect import Execution
from ci.roles import ROLES, SMOKE, inputs
from lab.codec import Invalid, decode, encode, file_sha, load, need, save, sha
from lab.plan import compile_plan
from lab.runtime import worker_env
from resources.admission import audit, observed_names
from resources.assets import Assets, receipt, roots
from resources.sparse import subset


def run(output, profile=SMOKE, *, allowances=None):
    output = output.resolve()
    need(not output.exists() and not output.is_relative_to(ROOT), "Select a new directory outside the sources")
    paths = roots()
    trace = receipt()
    manifest = inputs(profile)
    input_args = ("--inputs",manifest) if manifest else ()
    plan = compile_plan(read_profile(profile), input_path=manifest)
    need(plan.profile["name"] == profile, "Wrong CI profile")
    env = worker_env(None)
    run = Execution("local-" + uuid4().hex, 1, profile)
    scope = ("--profile", profile, "--run-id", run.run_id, "--attempt", run.attempt)

    def cli(*args, expected=0, extra=None):
        proc = subprocess.run([sys.executable, "-B", *map(str,args)], cwd=ROOT, env={**env, **(extra or {})},
                              capture_output=True, stdin=subprocess.DEVNULL, timeout=630)
        need(proc.returncode == expected, f"{args[0]} returned {proc.returncode}, expected {expected}")
        return decode(proc.stdout if not proc.returncode == 1 else proc.stderr)

    matrix = cli("bench.py","matrix",profile,*input_args,"--seconds",600,"--max-shards",4)
    need(matrix == assignments(plan)[0], "Unexpected CI split")
    disk = {}
    if allowances is not None:
        from footprint.phase import checkpoint, models
        allowances = allowances.resolve(strict=True)
        disk = models(plan, matrix, run, allowances, local=True)
    closed_scope = (*scope,"--require-disk","local-links") if disk else scope
    output.mkdir(parents=True,exist_ok=False)
    save(output/"matrix.json",matrix)
    if disk:
        (output/"footprint").mkdir(mode=0o700)
    readings = []
    shards = []
    closed = output/"closed"
    briefs = closed/"received"
    with tempfile.TemporaryDirectory(dir=output, prefix=".received-") as tmp:
        received = Path(tmp)
        for item in matrix["include"]:
            split = fraction(item["shard"])
            jobs, _ = plan.shard(*split)
            names = observed_names(trace,jobs,"chromium")
            need(names and len(jobs)==2, "Missing measured product dependencies")
            child = output / f"shard-{item['index']}"
            src = child/"diagnostic.json"
            target = received / run.artifact(item["index"]) / src.name
            def measure(phase):
                if disk:
                    doc = checkpoint(output/"footprint"/child.name, disk[split], phase)
                    need(doc["exitCode"] == 0, "Insufficient local disk headroom at " + phase)
                    if phase == "released":
                        readings.append(dict(shard=item["shard"], binding=doc["binding"],
                                             lastSampleSha256=doc["sha256"],
                                             projectedCheckoutRequiredBytes=disk[split]["fraction"]["requiredBytes"]))
            measure("before")
            with subset(paths,names) as tree:
                scoped = {"SHERLOQ_ASSETS":str(tree)}
                def check():
                    result = audit(Assets((tree,)),trace,jobs,"chromium")
                    need(result["exitCode"] == 0 and result["byState"] == {"verified":len(names)},
                         "Local asset integrity failure")
                    return result
                before = check()
                measure("linked")
                try:
                    args = ("bench.py","run",profile,*input_args,"--out",child,"--shard",item["shard"],
                            "--expect-plan",item["plan"],"--max-seconds",item["seconds"],"--quiet")
                    if split[0] == 1:
                        partial = cli(*args,"--max-jobs",1,expected=3,extra=scoped)
                        need(partial["accepted"]==1 and partial["pending"]==1, "Invalid intermediate result")
                        saved = load(src)["records"]
                        cli("bench.py","pause",child)
                        pending = cli(*args,expected=3,extra=scoped)
                        need(pending["attempts"]==1 and pending["reason"]=="pause","Pause was ignored")
                        final = cli(*args,"--resume",extra=scoped)
                        now = {r["request"]["id"]:r["attempts"] for r in load(src)["records"]}
                        need(all(now[r["request"]["id"]]==r["attempts"] for r in saved if r["attempts"]),
                             "Accepted work was repeated")
                    else:
                        final = cli(*args,extra=scoped)
                    need(final["byStatus"]=={"PASSED":2} and final["attempts"]==2, "Unexpected role result")
                    digest = file_sha(src)
                    cli(*args,extra=scoped)
                    need(digest==file_sha(src), "A completed shard changed on replay")
                    verified = cli("ci/collect.py",src,"--check","--shard",item["shard"],*scope,"--receipt")
                    target.parent.mkdir()
                    os.link(src,target)
                    os.link(child/"receipt.json",target.parent/"receipt.json")
                    shards.append({"shard":item["shard"],"files":len(names),"bytes":before["verifiedBytes"],
                                   "diagnosticSha256":digest,"sessions":final["sessions"],
                                   "chromium":verified["chromium"]["observed"][0]})
                finally:
                    need(check()==before, "The selected resources changed during the rehearsal")
                measure("run")
            measure("released")
            brief = briefs/run.artifact(item["index"])/"receipt.json"
            checkpoints = ("--disk-state",output/"footprint"/child.name,"--disk-allowances",allowances,
                           "--disk-budget",disk[split]["budgetBytes"]) if disk else ()
            cli("ci/artifacts.py","project",src,"--out",brief,"--shard",item["shard"],"--process-exit",0,*closed_scope,*checkpoints)
            checked = cli("ci/artifacts.py","check",brief,"--shard",item["shard"],*closed_scope)
            need(checked["summary"]["exitCode"] == verified["selectionCode"] == 0 and
                 load(brief)["sourceReceiptSha256"] == load(child/"receipt.json")["sha256"],
                 "Local and closed receipts disagree")
            if split[0] == 1:
                absent = received/"missing.json"
                err = cli("ci/collect.py",received,"--out",absent,"--matrix",encode(matrix).decode(),*scope,expected=1)
                need(err["error"]=="Invalid" and not absent.exists(),"Missing shard accepted")
        dest=output/"collection.json"
        # A failed merge must leave no collection, even when all shards exist.
        wrong = cli("ci/collect.py",received,"--out",dest,"--matrix",encode(matrix).decode(),
                    "--profile",profile,"--run-id",run.run_id,"--attempt",2,expected=1)
        need(wrong["error"]=="Invalid" and not dest.exists(), "Foreign attempt accepted")
        total=cli("ci/collect.py",received,"--out",dest,"--matrix",encode(matrix).decode(),*scope)
        checked = cli("ci/collect.py",dest,"--check",*scope)
        versions = checked["chromium"]
        need(versions["observed"] == [s["chromium"] for s in shards] and
             versions["traceVersion"] == trace["version"], "Version checks disagree")
        need(total==cli("bench.py","verify",dest,"--require-pass"),"Merged verification changed")
        summary = closed/(profile+".json")
        public = cli("ci/artifacts.py","gather",briefs,"--out",summary,"--matrix",encode(matrix).decode(),*closed_scope)
        need(public==cli("ci/artifacts.py","check",summary,*closed_scope) and
             public["summary"] == {key:total[key] for key in ("selected","accepted","pending","exitCode")} and
             [p["sourceReceiptSha256"] for p in load(summary)["receipts"]] == load(dest)["ci"]["receiptSha256"],
             "Closed decision differs from local evidence")
    result={"schema":"sherloq.local-rehearsal/1","plan":plan.fingerprint,"shards":shards,
            "runId":run.run_id,"attempt":run.attempt,"foreignAttemptRejected":True,"chromium":versions,
            "partialResume":True,"pauseHonored":True,"replayUnchanged":True,"missingShardRejected":True,
            "verifiedAssetsBeforeAndAfter":True,"collectionSha256":file_sha(dest),"results":total["byStatus"],
            "profile":profile,"closedSha256":file_sha(summary),"closedSummary":public["summary"],
            "sourceChecks":"local-hard-links","remoteJobs":0,"uploads":0}
    result["sha256"]=sha(result)
    save(output/"rehearsal.json",result)
    if disk:
        facts = dict(schema="sherloq.disk-rehearsal/1", scope="local-links", measuredPeak=False,
                     plan=plan.fingerprint, rehearsalSha256=result["sha256"], shards=readings)
        save(output/"footprint"/"summary.json",dict(facts, sha256=sha(facts)))
    return result


if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--out",type=Path,required=True)
    p.add_argument("--profile",choices=ROLES,default=SMOKE)
    p.add_argument("--allowances",type=Path,help="Check local links and write private disk samples")
    try:
        args = p.parse_args()
        print(encode(run(args.out,args.profile,allowances=args.allowances)).decode())
    except (ValueError, KeyError, TypeError, OSError, subprocess.SubprocessError) as err:
        print(str(err) if isinstance(err,Invalid) else type(err).__name__,file=sys.stderr)
        sys.exit(1)
