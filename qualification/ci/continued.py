"""Reconcile pending jobs of fixed CI profiles locally. Never start a worker."""
from __future__ import annotations

import argparse
from pathlib import Path
import sys

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from bench import fraction, positive
from ci import artifacts as ci, carry, disk_verdict
from ci.collect import Execution, admitted, chromium
from ci.roles import ROLES, labels
from footprint import allowances
from lab.codec import HEX, ROOT, Invalid, decode, encode, file_sha, load, need, sha
from lab.journal import State
from lab.plan import source_signature
from lab.report import snapshot
from lab.supervisor import INFRASTRUCTURE_STOPS

EXAMPLE = ROOT / "footprint" / "example.json"
KEYS = ("status", "observed", "routeCheck", "errorFamily")


def _values(row):
    return [row[k] for k in KEYS]


def _previous(plan, run, source):
    if "receipts" in source:
        expected = ci.combine(source["receipts"], plan, run)
        need(encode(source) == encode(expected), "Invalid starting collection")
        return expected["receipts"]
    # A missing receipt may have been recovered previously by carry.py.
    grant, result = source["grant"], source["result"]
    expected = carry.finish(plan, grant, grant["sha256"], result["returned"], result["proof"])
    need(encode(source) == encode(dict(grant=grant, result=expected)) and
         run == Execution(grant["runId"], grant["nextAttempt"], grant["profile"]),
         "Invalid prior recovery")
    return sorted([*grant["carried"], expected["returned"]], key=lambda part: part["shard"][0])


def _disk(value, scope, budget, allowance):
    need(scope in ("checkout", "local-links") and value.get("decision") in ("within-model", "over-budget") and
         encode(value) == encode(disk_verdict.verdict(scope, value["phase"], value["decision"],
               disk_verdict.policy(scope,budget,allowance))),
         "Missing or inconsistent disk evidence")
    return value


def prepare(plan, run, source, scope, budget, allowance):
    """Keep the original plan. Refine the partition only where part of a shard is settled."""
    need(type(budget) is int and 0 < budget <= 2**53-1 and HEX.fullmatch(allowance),
         "Invalid disk assumptions")
    need(plan.fingerprint == sha({k:v for k,v in plan.header.items() if k != "id"}),
         "Stale plan identity")
    matrix, shards = ci.assignments(plan)
    names = labels(plan)
    parts = _previous(plan, run, source)
    following = Execution(run.run_id, run.attempt+1, run.profile)
    n = len(plan.jobs)
    singles = {job.id:(k,n) for k,(job,) in enumerate(plan.split(n),1)}
    assignments = []
    for base, part in zip(shards, parts, strict=True):
        _disk(part.get("disk") or {}, scope, budget, allowance)
        jobs, _ = plan.shard(*base)
        ids = [job.id for job, case in zip(jobs, part["cases"], strict=True) if case["status"] == "PENDING"]
        if not ids:
            continue
        work = base if len(ids) == len(jobs) else singles[ids[0]]
        _, spec = plan.shard(*work)
        need(ids == spec["jobs"], "No exact partition for the unfinished cases")
        assignments.append(dict(base="%d/%d" % base, work="%d/%d" % work,
                                cases=[names[key] for key in ids], requests=spec["requests"][work[0]-1],
                                matrixSeconds=matrix["include"][base[0]-1]["seconds"]))
    need(assignments, "No pending case")
    return ci.seal(dict(schema="sherloq.ci-continuation-grant/1", profile=run.profile,
                        runId=run.run_id, attempt=run.attempt, nextAttempt=following.attempt,
                        plan=plan.fingerprint, product=plan.header["build"]["sha256"],
                        requirements=sha(plan.profile["requirements"]), harness=plan.header["harness"],
                        scope=scope, budgetBytes=budget, allowanceSha256=allowance,
                        matrix=sha(matrix), assignments=assignments, source=source))


def _validate(plan, grant):
    run = Execution(grant["runId"], grant["attempt"], grant["profile"])
    expected = prepare(plan, run, grant["source"], grant["scope"],
                       grant["budgetBytes"], grant["allowanceSha256"])
    need(encode(grant) == encode(expected), "Invalid continuation grant")
    return Execution(run.run_id, grant["nextAttempt"], run.profile), _previous(plan, run, grant["source"])


def _assignment(grant, work):
    selected = [a for a in grant["assignments"] if fraction(a["work"]) == work]
    need(len(selected) == 1, "Unassigned work")
    return selected[0]


def _reply(plan, grant, run, parts, work, proof, values, version, broken, disk):
    """Use the closed validator on the original shape. Store only the newly requested rows."""
    assignment = _assignment(grant, work)
    base = fraction(assignment["base"])
    digest = proof["diagnosticSha256"]
    ref = {"sha256":digest}
    need(HEX.fullmatch(digest) and encode(proof) == encode(run.receipt(plan.fingerprint,ref,*work)),
         "Wrong attempt or assignment")
    for old in parts:
        earlier = Execution(run.run_id, old["attempt"], run.profile)
        need(earlier.receipt(plan.fingerprint,ref,*old["shard"])["sha256"] != old["sourceReceiptSha256"],
             "Old diagnostic relabelled")
    fresh = dict(zip(assignment["cases"], values, strict=True))
    old_cases = parts[base[0]-1]["cases"]
    validated = ci.receipt(plan,run,base,[fresh.get(c["case"], _values(c)) for c in old_cases],
                           version,broken,proof["sha256"])
    cases = [row for row in validated["cases"] if row["case"] in fresh]
    need([row["case"] for row in cases] == assignment["cases"], "Unexpected case order")
    return ci.seal(dict(schema="sherloq.ci-continuation-return/1", grant=grant["sha256"],
                        base=assignment["base"], work=assignment["work"], proof=proof,
                        chromium=version, infrastructureStop=broken, cases=cases,
                        computeExitCode=ci.summary(cases,broken)["exitCode"],
                        disk=_disk(disk,grant["scope"],grant["budgetBytes"],grant["allowanceSha256"])))


def project(plan, grant, expected, work, doc, proof, disk):
    need(grant["sha256"] == expected, "Wrong grant")
    run, parts = _validate(plan, grant)
    _assignment(grant, work)
    admitted(doc, plan, work, execution=run)
    need(encode(proof) == encode(run.receipt(plan.fingerprint, doc, *work)), "Wrong private receipt")
    browser = chromium(doc)
    version = ("matches-trace" if browser["matchesTrace"] else
               "unavailable" if browser["missingShards"] else "different")
    broken = (doc["summary"]["reason"] in INFRASTRUCTURE_STOPS or
              any(e.get("stage") == "shutdown" for e in doc["infrastructure"]))
    reply = _reply(plan,grant,run,parts,work,proof,map(ci.observation,doc["records"]),version,broken,disk)
    need(reply["computeExitCode"] == doc["summary"]["exitCode"], "Inconsistent source decision")
    return reply


def reconcile(plan, grant, replies):
    run, parts = _validate(plan,grant)
    by_base, digests = {}, set()
    for item in replies:
        proof = item["proof"]
        checked = _reply(plan,grant,run,parts,fraction(item["work"]),proof,
                         map(_values,item["cases"]),item["chromium"],item["infrastructureStop"],item["disk"])
        need(encode(checked) == encode(item) and checked["base"] not in by_base and
             proof["diagnosticSha256"] not in digests, "Duplicate or inconsistent return")
        digests.add(proof["diagnosticSha256"])
        by_base[checked["base"]] = checked
    origins, rows, incidents, stops = [], [], [], []
    accepted_before = carried = 0
    for old in parts:
        base = "%d/%d" % tuple(old["shard"])
        reply = by_base.get(base)
        fresh = {row["case"]:row for row in reply["cases"]} if reply else {}
        for item, attempt in ((old,old["attempt"]),(reply,run.attempt)):
            if item and item["disk"]["exitCode"]:
                incidents.append(dict(base=base,attempt=attempt,phase=item["disk"]["phase"]))
            if item and item["computeExitCode"] == 1:
                stops.append(dict(base=base,attempt=attempt))
        for prior in old["cases"]:
            name = prior["case"]
            acquired = prior["status"] != "PENDING"
            need(not (acquired and name in fresh), "Attempt to replace a settled result")
            carried += acquired
            accepted_before += prior["status"] in ci.SUCCESSES
            row = fresh.get(name,prior)
            rows.append(row)
            origin = dict(case=name, base=base, previous=prior["status"], previousError=prior["errorFamily"],
                          previousReceipt=old["sha256"], previousAttempt=old["attempt"],
                          status=row["status"], errorFamily=row["errorFamily"])
            if name in fresh:
                origin.update(returnedAttempt=run.attempt, returnedReceipt=reply["sha256"])
            origins.append(origin)
    need(len(rows) == len({row["case"] for row in rows}) == len(plan.jobs), "Case coverage changed")
    summary = ci.summary(rows, bool(stops or incidents))
    remaining = [a for a in grant["assignments"] if a["base"] not in by_base]
    still_pending = [o["case"] for o in origins if "returnedAttempt" in o and o["status"] == "PENDING"]
    failed = [row["case"] for row in rows if row["status"] not in (*ci.SUCCESSES,"PENDING")]
    return ci.seal(dict(schema="sherloq.ci-continuation-result/1", grant=grant["sha256"],
                        runId=run.run_id, profile=run.profile, nextAttempt=run.attempt, plan=plan.fingerprint,
                        scope=grant["scope"], budgetBytes=grant["budgetBytes"], carried=carried,
                        alreadyAccepted=accepted_before, newlyAccepted=summary["accepted"]-accepted_before,
                        remaining=remaining, pendingAfterReturn=still_pending, settledNotAccepted=failed,
                        origins=origins, summary=summary, diskIncidents=incidents,
                        computeIncidents=stops, computeExitCode=ci.summary(rows,bool(stops))["exitCode"]))


def _assumptions(path):
    path = carry._existing(path)
    need(path.suffix == ".json" and ci.regular(path).st_size <= 65536, "Invalid disk assumptions")
    spec = load(path)
    need(not allowances(spec,"chromium")["unknown"], "Incomplete disk assumptions")
    return sha(spec)


def start(args):
    run = Execution(args.run_id,args.attempt,args.profile)
    plan = carry._plan(run.profile)
    directory = not args.source.is_symlink() and args.source.is_dir()
    root = carry._existing(args.source,directory)
    if directory:
        need({p.name for p in root.iterdir()} == {"grant.json","result.json"}, "Expected completed carry")
        source = {key:ci.read_artifact(root/(key+".json")) for key in ("grant","result")}
    else:
        source = ci.read_artifact(root)
    grant = prepare(plan,run,source,args.require_disk,args.disk_budget,_assumptions(args.disk_allowances))
    parent = carry._existing(args.out.parent,True)
    need(args.out.name not in ("",".","..") and
         not parent.is_relative_to(root), "Use a separate new state directory")
    path = parent/args.out.name
    path.mkdir(mode=0o700,exist_ok=False)
    carry._sync(parent)
    carry._publish(path/"grant.json",grant)
    return reconcile(plan,grant,[]), 0


def _name(assignment):
    return "return-%d.json" % fraction(assignment["base"])[0]


def resume(args):
    state = carry._existing(args.state, True)
    grant = ci.read_artifact(state/"grant.json")
    check = args.action == "check"
    plan = carry._plan(grant["profile"], grant["harness"] if check else None)
    run, _ = _validate(plan,grant)
    allowed = {_name(a):a for a in grant["assignments"]}
    files = {f.name for f in state.iterdir()} - {"grant.json"}
    need(files <= allowed.keys(), "Unexpected state contents")
    replies = []
    for name in sorted(files):
        item = ci.read_artifact(state/name)
        need(item["base"] == allowed[name]["base"], "Return in wrong slot")
        replies.append(item)
    result = reconcile(plan,grant,replies)
    if not check:
        assignment = _assignment(grant,args.shard)
        name = _name(assignment)
        need(name not in files and args.grant == grant["sha256"], "Stale grant or duplicate")
        folder = carry._existing(args.returned,True)
        path = folder/"diagnostic.json"
        need(ci.regular(path).st_size <= 64 * 1024**2, "Oversized diagnostic")
        proof = ci.read_artifact(folder/"receipt.json")
        need(_assumptions(args.disk_allowances) == grant["allowanceSha256"], "Changed disk assumptions")
        disk = disk_verdict.project(plan,run,fraction(assignment["base"]),
                                    carry._existing(args.disk_state,True),carry._existing(args.disk_allowances),
                                    grant["budgetBytes"],local=grant["scope"]=="local-links")
        reply = project(plan,grant,args.grant,args.shard,load(path),proof,disk)
        result = reconcile(plan,grant,[*replies,reply])
        carry._publish(state/name,reply)
    return result, result["summary"]["exitCode"]


class _Witness(State):
    """Capture a historical prefix without editing or repairing the journal."""
    first = None

    def _apply(self,event):
        super()._apply(event)
        if event["kind"] == "stop" and self.reason == "case-limit" and self.first is None:
            self.first = decode(encode(snapshot(self)))


def demo(root):
    root = carry._existing(root,True)
    record = ci.read_artifact(root/"rehearsal.json")
    need(record["schema"] == "sherloq.local-rehearsal/1" and
         record["sha256"] == sha({k:v for k,v in record.items() if k != "sha256"}), "Invalid rehearsal")
    run = Execution(record["runId"],record["attempt"],record["profile"])
    plan = carry._plan(run.profile,load(carry._diagnostic(root,1))["plan"]["harness"])
    matrix, shards = ci.assignments(plan)
    closed = carry._existing(root/"closed",True)
    original = ci.gather(carry._existing(closed/"received",True),plan,run,ci.read_artifact(root/"matrix.json"))
    path = closed/(run.profile+".json")
    need(record["plan"] == plan.fingerprint and encode(original) == encode(ci.read_artifact(path))
         and file_sha(path) == record["closedSha256"] and original["summary"]["exitCode"] == 0,
         "Unexpected rehearsal collection")
    directory = carry._existing(root/"footprint",True)
    samples = ci.read_artifact(directory/"summary.json")
    need(samples["schema"] == "sherloq.disk-rehearsal/1" and samples["scope"] == "local-links" and
         samples["sha256"] == sha({k:v for k,v in samples.items() if k != "sha256"}) and
         samples["rehearsalSha256"] == record["sha256"] and samples["plan"] == plan.fingerprint,
         "Invalid disk rehearsal")
    parts = []
    for base, part, item, sample in zip(shards,original["receipts"],record["shards"],samples["shards"],strict=True):
        i = base[0]
        path = carry._diagnostic(root,i)
        doc = load(path)
        old_proof = ci.read_artifact(path.parent/"receipt.json")
        need(item["diagnosticSha256"] == file_sha(path) and
             encode(old_proof) == encode(run.receipt(plan.fingerprint,doc,*base)), "Changed private receipt")
        folder = directory/f"shard-{i}"
        ci.regular(folder,True)
        model = ci.read_artifact(folder/"model.json")
        decision = disk_verdict.closed(model,folder)
        need(model["scope"] == "local-links" and model["assignment"] == matrix["include"][i-1] and
             model["matrixSha256"] == sha(matrix) and model["profile"] == run.profile and
             model["runId"] == run.run_id and model["attempt"] == run.attempt and
             model["sha256"] == sample["binding"] and sample["shard"] == model["assignment"]["shard"] and
             decision["exitCode"] == 0 and
             ci.read_artifact(folder/"released.json")["sha256"] == sample["lastSampleSha256"],
             "Disk evidence does not belong to this rehearsal")
        projection = ci.project(doc,plan,run,base)
        enriched = disk_verdict.attach(projection,decision)
        previous=disk_verdict.attach(projection,disk_verdict.comparable(part,decision)) if "disk" in part else projection
        need(encode(previous) == encode(part), "Changed rehearsal receipt")
        if i == 1:
            for name in ("plan.json","events.jsonl","summary.json"):
                need(ci.regular(path.parent/name).st_size <= 64*1024**2, "Oversized journal")
            jobs, scope = plan.shard(*base)
            witness = _Witness(path.parent,plan,scope,jobs).replay()
            need(encode(snapshot(witness)) == encode(doc) and witness.first is not None, "Invalid replay")
            prefix = ci.project(witness.first,plan,run,base)
            need(prefix["summary"] == dict(selected=2,accepted=1,pending=1,exitCode=3) and
                 all(encode(a)==encode(b) for a,b in zip(witness.first["records"],doc["records"],strict=True)
                     if a["result"] is not None), "Unexpected partial prefix")
            # Only the completed historical run has disk samples. The branch is hypothetical.
            enriched = disk_verdict.attach(prefix,decision)
            late = old_proof
        parts.append(enriched)
    source = ci.combine(parts,plan,run)
    grant = prepare(plan,run,source,"local-links",16_000_000_000,_assumptions(EXAMPLE))
    entry, = grant["assignments"]
    work = fraction(entry["work"])
    # In memory only. Borrow the second observation to exercise the exact partition validator.
    jobs, scope = plan.shard(*work)
    witness.jobs = {job.id:job for job in jobs}
    witness.shard = scope
    witness.link = sha(["simulation",grant["sha256"]])
    simulated = snapshot(witness)
    next_run = Execution(run.run_id,run.attempt+1,run.profile)
    proof = next_run.receipt(plan.fingerprint,simulated,*work)
    assumed = disk_verdict.verdict("local-links","released","within-model",decision["policySha256"])
    reply = project(plan,grant,grant["sha256"],work,simulated,proof,assumed)
    try:
        project(plan,grant,grant["sha256"],work,simulated,late,assumed)
    except Invalid:
        pass
    else:
        raise Invalid("Late proof accepted")
    result = reconcile(plan,grant,[reply])
    need(result["newlyAccepted"] == 1 and result["alreadyAccepted"] == len(plan.jobs)-1 and
         result["summary"] == original["summary"], "Unexpected continuation result")
    return ci.seal(dict(schema="sherloq.ci-continuation-exercise/1", simulation=True,
                        productCasesExecuted=0, plan=plan.fingerprint, profile=run.profile,
                        currentHarness=source_signature() == plan.header["harness"],
                        observed=dict(collection=original["sha256"], summary=original["summary"],
                                      firstStop=prefix["summary"], journalHead=witness.first["summary"]["head"],
                                      diskSamplesForCompletedRun=True),
                        simulated=dict(before=source["summary"],assignment=entry,lateRejected=True,
                                       diskAssumed=True,alreadyAccepted=result["alreadyAccepted"],
                                       newlyAccepted=result["newlyAccepted"],summary=result["summary"])))


def main(argv=None):
    parser = ci.Arguments(description=__doc__,allow_abbrev=False)
    actions = parser.add_subparsers(dest="action",required=True)
    local = carry._local
    actions.add_parser("demo",allow_abbrev=False).add_argument("root",type=local)
    begin = actions.add_parser("prepare",allow_abbrev=False)
    begin.add_argument("source",type=local)
    begin.add_argument("--profile",choices=ROLES,required=True)
    begin.add_argument("--run-id",required=True)
    begin.add_argument("--attempt",type=positive,required=True)
    begin.add_argument("--require-disk",choices=("checkout","local-links"),required=True)
    begin.add_argument("--disk-budget",type=int,default=16_000_000_000)
    begin.add_argument("--out",type=local,required=True)
    end = actions.add_parser("finish",allow_abbrev=False)
    end.add_argument("state",type=local)
    end.add_argument("returned",type=local)
    end.add_argument("--grant",required=True)
    end.add_argument("--shard",type=fraction,required=True)
    end.add_argument("--disk-state",type=local,required=True)
    for p in (begin,end):
        p.add_argument("--disk-allowances",type=local,default=EXAMPLE)
    actions.add_parser("check",allow_abbrev=False).add_argument("state",type=local)
    args = parser.parse_args(argv)
    if args.action == "demo":
        data,code = demo(args.root),0
    else:
        data,code = start(args) if args.action == "prepare" else resume(args)
    print(encode(data).decode())
    return code


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (ValueError, KeyError, TypeError, OSError, IndexError, AttributeError, RuntimeError,
            OverflowError, argparse.ArgumentError, argparse.ArgumentTypeError):
        print('{"error":"ci-continuation-rejected","exitCode":1}',file=sys.stderr)
        sys.exit(1)
