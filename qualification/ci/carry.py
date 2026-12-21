"""Recover one absent CI shard locally. Never relabel earlier receipts or dispatch a job."""
from __future__ import annotations

import argparse
import os
from pathlib import Path
import sys
import tempfile

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from bench import _write_new, fraction, positive
from ci import artifacts as ci
from ci.collect import Execution
from ci.disk_verdict import attach
from ci.roles import ROLES, inputs
from lab.codec import HEX, ROOT, Invalid, encode, file_sha, load, need, sha
from lab.plan import compile_plan, source_signature


def _plan(profile, source=None):
    need(profile in ROLES and (source is None or HEX.fullmatch(source)), "Invalid CI identity")
    return compile_plan(load(ROOT / "profiles" / (profile + ".json")), input_path=inputs(profile), source=source)


def _unique(parts):
    need(len({p["sourceReceiptSha256"] for p in parts}) == len(parts), "Duplicate proof")
    need(len({"disk" in p for p in parts}) == 1, "Mixed disk contracts")
    need(len({p["disk"]["scope"] for p in parts if "disk" in p}) <= 1, "Mixed disk scopes")
    need(len({p["disk"].get("policySha256") for p in parts if "disk" in p}) <= 1, "Mixed disk budgets")


def prepare(plan, run, missing, matrix, parts):
    """Grant only the absent index to the immediately following attempt."""
    expected, shards = ci.assignments(plan)
    need(plan.fingerprint == sha({k:v for k,v in plan.header.items() if k != "id"}), "Stale plan identity")
    need(encode(matrix) == encode(expected) and missing in shards, "Unexpected CI assignment")
    previous = [s for s in shards if s != missing]
    need(len(previous) == len(parts), "Require exactly one missing shard")
    accepted = [ci.verify_part(p, plan, run, s) for p, s in zip(parts, previous, strict=True)]
    _unique(accepted)
    index, _ = missing
    _, scope = plan.shard(*missing)
    following = Execution(run.run_id, run.attempt + 1, run.profile)
    return ci.seal(dict(schema="sherloq.ci-carry-grant/1", profile=run.profile,
                        runId=run.run_id, attempt=run.attempt, nextAttempt=following.attempt,
                        plan=plan.fingerprint, product=plan.header["build"]["sha256"],
                        harness=plan.header["harness"], requirements=sha(plan.profile["requirements"]),
                        matrix=sha(expected), assignment=expected["include"][index-1],
                        requests=scope["requests"][index-1], carried=accepted))


def _validate(plan, grant):
    run = Execution(grant["runId"], grant["attempt"], grant["profile"])
    shard = fraction(grant["assignment"]["shard"])
    expected = prepare(plan, run, shard, ci.assignments(plan)[0], grant["carried"])
    need(encode(grant) == encode(expected), "Invalid carry grant")
    return Execution(run.run_id, grant["nextAttempt"], run.profile), shard


def finish(plan, grant, expected, reply, proof):
    """One new receipt. All earlier evidence keeps its own attempt and decision."""
    need(grant["sha256"] == expected, "Wrong grant")
    run, shard = _validate(plan, grant)
    returned = ci.verify_part(reply, plan, run, shard)
    # A renumbered closed receipt still points to a different attempt's private receipt.
    digest = proof["diagnosticSha256"]
    need(HEX.fullmatch(digest) and encode(proof) == encode(run.receipt(
        plan.fingerprint, {"sha256":digest}, *shard)) and
        proof["sha256"] == returned["sourceReceiptSha256"], "Return proof mismatch")
    parts = sorted([*grant["carried"], returned], key=lambda part: part["shard"][0])
    _unique(parts)
    rows = [case for part in parts for case in part["cases"]]
    summary = ci.summary(rows, any(part["summary"]["exitCode"] == 1 for part in parts))
    extra = {}
    if "disk" in returned:
        extra["computeExitCode"] = ci.summary(rows, any(p["computeExitCode"] == 1 for p in parts))["exitCode"]
        extra["diskIncidents"] = [p["shard"][0] for p in parts if p["disk"]["exitCode"]]
    origin = [dict(shard=p["shard"], attempt=p["attempt"], receipt=p["sha256"],
                   exitCode=p["summary"]["exitCode"], chromium=p["chromium"]) for p in parts]
    return ci.seal(dict(schema="sherloq.ci-carry-result/1", grant=grant["sha256"], plan=plan.fingerprint,
                        runId=run.run_id, returned=returned, proof=proof, origins=origin, summary=summary, **extra))


def _local(value):
    need(value and "://" not in value and not value.startswith(("//", "\\\\")), "Expected a local path")
    return Path(value)


def _existing(path, directory=False):
    absolute = Path(os.path.abspath(path))
    for folder in reversed(absolute.parents):
        ci.regular(folder, True)
    ci.regular(absolute, directory)
    return absolute


def _receive(folder, run, shards):
    root = _existing(folder, True)
    expected = [root / run.artifact(i) for i, _ in shards]
    need(set(root.iterdir()) == set(expected), "Unexpected shard list")
    parts = []
    for path in expected:
        ci.regular(path, True)
        need(list(path.iterdir()) == [path / "receipt.json"], "Unexpected files")
        parts.append(ci.read_artifact(path / "receipt.json"))
    need(set(root.iterdir()) == set(expected), "Shard list changed")
    return parts


def _sync(folder):
    if os.name == "posix":
        fd = os.open(folder, os.O_RDONLY)
        try:
            os.fsync(fd)
        finally:
            os.close(fd)


def _publish(path, doc):
    need(not os.path.lexists(path) and len(encode(doc)) < 16 * 1024, "Closed or oversized state")
    # Keep incomplete writes outside the closed state. A crash either side
    # of the link leaves exactly the previous state or the new valid file.
    need(path.parent.stat().st_dev==path.parent.parent.stat().st_dev,"Need a single state volume")
    with tempfile.TemporaryDirectory(dir=path.parent.parent,prefix=".ci-transfer-") as tmp:
        staged=Path(tmp)/"published"
        _write_new(staged,doc)
        os.link(staged,path)
        _sync(path.parent)
    need(encode(ci.read_artifact(path)) == encode(doc), "Invalid persisted state")


def _brief(grant, result=None):
    data = dict(grant=grant["sha256"], runId=grant["runId"], attempt=grant["nextAttempt"],
                carried=len(grant["carried"]), assignment=grant["assignment"])
    if not result:
        return dict(data, status="awaiting-return")
    if "diskIncidents" in result:
        data.update(diskIncidents=result["diskIncidents"], computeExitCode=result["computeExitCode"])
    return dict(data, status="return-recorded", result=result["sha256"], summary=result["summary"],
                origins=result["origins"])


def start(args):
    run = Execution(args.run_id, args.attempt, args.profile)
    plan = _plan(run.profile)
    expected, shards = ci.assignments(plan)
    matrix = ci.read_artifact(_existing(args.matrix))
    need(args.shard in shards and encode(matrix) == encode(expected), "Unexpected matrix")
    previous = _receive(args.received, run, [s for s in shards if s != args.shard])
    grant = prepare(plan, run, args.shard, matrix, previous)
    parent = _existing(args.out.parent, True)
    need(args.out.name not in ("", ".", "..") and
         not parent.is_relative_to(_existing(args.received, True)), "Choose a separate new state directory")
    state = parent / args.out.name
    state.mkdir(mode=0o700, exist_ok=False)
    _sync(parent)
    _publish(state / "grant.json", grant)
    return _brief(grant), 0


def resume(args):
    state = _existing(args.state, True)
    files = {f.name for f in state.iterdir()}
    need(files in ({"grant.json"}, {"grant.json", "result.json"}), "Unexpected carry state")
    grant = ci.read_artifact(state / "grant.json")
    check = args.action == "check"
    plan = _plan(grant["profile"], grant["harness"] if check else None)
    run, shard = _validate(plan, grant)
    path = state / "result.json"
    if check:
        if "result.json" not in files:
            return _brief(grant), 3
        saved = ci.read_artifact(path)
        result = finish(plan, grant, grant["sha256"], saved["returned"], saved["proof"])
        need(encode(saved) == encode(result), "Inconsistent carry result")
    else:
        need("result.json" not in files and args.grant == grant["sha256"], "Closed or stale grant")
        reply, = _receive(args.received, run, [shard])
        proof = ci.read_artifact(_existing(args.proof))
        result = finish(plan, grant, args.grant, reply, proof)
        _publish(path, result)
    return _brief(grant, result), result["summary"]["exitCode"]


def demo(root, missing):
    """Replay a completed local rehearsal, withholding a receipt in memory only."""
    root = _existing(root, True)
    proof = ci.read_artifact(root / "rehearsal.json")
    need(proof["schema"] == "sherloq.local-rehearsal/1" and
         proof["sha256"] == sha({k:v for k,v in proof.items() if k != "sha256"}), "Invalid rehearsal")
    run = Execution(proof["runId"], proof["attempt"], proof["profile"])
    matrix = ci.read_artifact(root / "matrix.json")
    folder = _existing(root / "closed", True)
    summary = folder / (run.profile + ".json")
    original = ci.read_artifact(summary)
    need(file_sha(summary) == proof["closedSha256"], "Unexpected original summary")
    header = load(_diagnostic(root, 1))["plan"]
    plan = _plan(run.profile, header["harness"])
    need(plan.fingerprint == proof["plan"], "Unexpected original plan")
    full = ci.gather(_existing(folder / "received", True), plan, run, matrix)
    need(encode(original) == encode(full), "Different closed receipts")
    _, shards = ci.assignments(plan)
    need(missing in shards, "Unknown shard")
    for shard, receipt, item in zip(shards, full["receipts"], proof["shards"], strict=True):
        path = _diagnostic(root, shard[0])
        doc = load(path)
        projection = ci.project(doc, plan, run, shard)
        if "disk" in receipt:
            projection = attach(projection, receipt["disk"])
        need(item["diagnosticSha256"] == file_sha(path) and encode(projection) == encode(receipt)
             and ci.read_artifact(path.parent / "receipt.json") == run.receipt(plan.fingerprint, doc, *shard),
             "Original diagnostic does not establish this receipt")
    held = full["receipts"][missing[0]-1]
    need(held["summary"]["exitCode"] == 0, "Do not disguise a known failure as absent")
    kept = [p for p in full["receipts"] if p != held]
    grant = prepare(plan, run, missing, matrix, kept)
    try:
        finish(plan, grant, grant["sha256"], held,
               ci.read_artifact(root / f"shard-{missing[0]}" / "receipt.json"))
    except Invalid:
        pass
    else:
        raise Invalid("Late receipt accepted")
    next_run, _ = _validate(plan, grant)
    # No real attempt, no retained mock receipt. This double cannot leave the exercise.
    values = [("PASSED", "cpu", "PASSED", "NONE") for _ in held["cases"]]
    fake_proof = next_run.receipt(plan.fingerprint, {"sha256":sha(["simulation",grant["sha256"]])}, *missing)
    fake = ci.receipt(plan, next_run, missing, values, "unavailable", False, fake_proof["sha256"])
    if "disk" in held:
        fake = attach(fake, held["disk"])
    result = finish(plan, grant, grant["sha256"], fake, fake_proof)
    need(all(result["origins"][p["shard"][0]-1]["receipt"] == p["sha256"] for p in kept),
         "Previous evidence changed")
    try:
        ci.combine([fake if p == held else p for p in full["receipts"]], plan, run)
    except Invalid:
        pass
    else:
        raise Invalid("Mixed attempts entered strict collection")
    return ci.seal(dict(schema="sherloq.ci-carry-exercise/1", simulation=True, productCasesExecuted=0,
                        plan=plan.fingerprint, currentHarness=source_signature() == header["harness"],
                        original=full["sha256"], withheld=held["shard"], nextAttempt=next_run.attempt,
                        unchangedShards=len(kept), unchangedCases=sum(len(p["cases"]) for p in kept),
                        casesToRequest=len(values), lateRejected=True, strictMixRejected=True,
                        simulatedSummary=result["summary"]))


def _diagnostic(root, index):
    directory = root / f"shard-{index}"
    ci.regular(directory, True)
    path = directory / "diagnostic.json"
    need(ci.regular(path).st_size <= 64 * 1024**2, "Oversized diagnostic")
    return path


def main(argv=None):
    parser = ci.Arguments(description=__doc__, allow_abbrev=False)
    actions = parser.add_subparsers(dest="action", required=True)
    exercise = actions.add_parser("demo", allow_abbrev=False)
    exercise.add_argument("root", type=_local)
    exercise.add_argument("--shard", type=fraction, required=True)
    begin = actions.add_parser("prepare", allow_abbrev=False)
    begin.add_argument("received", type=_local)
    begin.add_argument("--profile", choices=ROLES, required=True)
    begin.add_argument("--matrix", type=_local, required=True)
    begin.add_argument("--run-id", required=True)
    begin.add_argument("--attempt", type=positive, required=True)
    begin.add_argument("--shard", type=fraction, required=True)
    begin.add_argument("--out", type=_local, required=True)
    end = actions.add_parser("finish", allow_abbrev=False)
    end.add_argument("state", type=_local)
    end.add_argument("received", type=_local)
    end.add_argument("--grant", required=True)
    end.add_argument("--proof", type=_local, required=True)
    actions.add_parser("check", allow_abbrev=False).add_argument("state", type=_local)
    args = parser.parse_args(argv)
    if args.action == "demo":
        data, code = demo(args.root, args.shard), 0
    else:
        data, code = start(args) if args.action == "prepare" else resume(args)
    print(encode(data).decode())
    return code


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (ValueError, KeyError, TypeError, OSError, IndexError, AttributeError, RuntimeError,
            OverflowError, argparse.ArgumentError, argparse.ArgumentTypeError):
        print('{"error":"ci-carry-rejected","exitCode":1}', file=sys.stderr)
        sys.exit(1)
