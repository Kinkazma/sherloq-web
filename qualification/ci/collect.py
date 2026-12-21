"""Detailed local rehearsal. Use ci/artifacts.py for the closed CI receipts."""
import argparse
from dataclasses import dataclass
from pathlib import Path
import re
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.dont_write_bytecode = True

from bench import _write_new, emit, read_profile, fraction, bounded_matrix, positive
from ci.roles import ROLES, SMOKE, inputs, labels
from lab.codec import Invalid, encode, load, need, decode, sha
from lab.plan import compile_plan
from lab.report import merge, verify, SCHEMA, MERGED
from resources.assets import receipt as workload_trace


@dataclass(frozen=True)
class Execution:
    run_id: str
    attempt: int
    profile: str = SMOKE

    def __post_init__(self):
        need(self.profile in ROLES, "Unknown CI role")
        need(isinstance(self.run_id, str) and re.fullmatch(r"[1-9][0-9]{0,29}|local-[0-9a-f]{32}", self.run_id)
             and type(self.attempt) is int and 1 <= self.attempt < 10**9, "Invalid run or attempt")

    def artifact(self, index):
        return f"{self.profile}-{self.run_id}-{self.attempt}-{index}"

    def receipt(self, plan_id, part, index, total):
        # A binding for accidentally mixed artifacts, not a signature from a trusted third party.
        data = dict(schema="sherloq.ci-receipt/1", runId=self.run_id, attempt=self.attempt, plan=plan_id,
                    shard=[index, total], diagnosticSha256=part["sha256"])
        return dict(data, sha256=sha(data))


def chromium(doc):
    """Keep the browser version comparison independent from the product verdict."""
    expected = workload_trace()["version"]
    parts = doc["shards"] if doc["schema"] == MERGED else [doc]
    observed, mismatched, missing = [], [], []
    for part in parts:
        index = part["index"] if doc["schema"] == MERGED else doc["partition"]["index"]
        version = (part["device"] or {}).get("version")
        if not isinstance(version, str) or not re.fullmatch(r"[0-9]{1,8}(?:\.[0-9]{1,8}){3}", version):
            version = None
            missing.append(index)
        elif version != expected:
            mismatched.append(index)
        observed.append({"index":index, "version":version})
    return dict(traceVersion=expected, observed=observed, mismatchedShards=mismatched,
                missingShards=missing, matchesTrace=not (mismatched or missing))


def provenance(doc, execution):
    parts = doc["shards"]
    receipts = [execution.receipt(doc["plan"]["id"], p, p["index"], len(parts))["sha256"] for p in parts]
    return dict(schema="sherloq.ci-collection/1", runId=execution.run_id, attempt=execution.attempt,
                receiptSha256=receipts, chromium=chromium(doc))


def admitted(doc, plan, shard=None, *, execution=None):
    verify(doc)
    labels(plan)
    role = plan.profile["name"]
    need(doc["plan"] == plan.header and (execution is None or execution.profile == role),
         "Expected the selected CI plan")
    if shard is not None:
        need(doc["schema"] == SCHEMA and doc["partition"] == plan.shard(*shard)[1],
             "Unexpected partition assignment")
    else:
        need(doc["schema"] == MERGED, "Expected a complete collection")
        info = doc.get("ci", {})
        execution = execution or Execution(info.get("runId"), info.get("attempt"), role)
        need(encode(info) == encode(provenance(doc, execution)), "Unexpected collection provenance")
        for item in doc["shards"]:
            _, scope = plan.shard(item["index"], len(doc["shards"]))
            need({k:v for k,v in scope.items() if k not in ("index","jobs")} == doc["assignment"],
                 "Unexpected assignment")
    return doc


def collect(folder, plan, matrix, execution):
    need(execution.profile == plan.profile["name"] and encode(matrix) == encode(bounded_matrix(plan, 600, 4)),
         "Unexpected CI matrix")
    expected_names = {execution.artifact(entry["index"]): fraction(entry["shard"]) for entry in matrix["include"]}
    need(not folder.is_symlink() and {d.name for d in folder.iterdir()} == set(expected_names),
         "Unexpected, missing or duplicate artifact")
    def fragments():
        for name, assigned in expected_names.items():
            path = folder / name / "diagnostic.json"
            receipt = path.with_name("receipt.json")
            need(path.resolve().is_relative_to(folder.resolve()) and not path.is_symlink() and
                 not path.parent.is_symlink() and path.is_file() and path.stat().st_size <= 64*1024**2 and
                 set(path.parent.iterdir()) == {path, receipt} and not receipt.is_symlink() and
                 receipt.is_file() and receipt.stat().st_size <= 4096, "Invalid artifact")
            doc = admitted(load(path), plan, assigned, execution=execution)
            expected = execution.receipt(plan.fingerprint, doc, *assigned)
            need(encode(load(receipt)) == encode(expected), "Wrong execution, attempt or diagnostic in receipt")
            yield doc
    document = merge(fragments())
    del document["sha256"]
    document["ci"] = provenance(document, execution)
    document["sha256"] = sha(document)
    return admitted(document, plan, execution=execution)


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("folder", type=Path, help="Artifact directory to merge, or a file with --check")
    mode = p.add_mutually_exclusive_group(required=True)
    mode.add_argument("--out",type=Path)
    mode.add_argument("--check", action="store_true", help="Verify a full local diagnostic without filtering its contents")
    p.add_argument("--shard", type=fraction)
    p.add_argument("--matrix", help="Exact matrix from the planning job")
    p.add_argument("--profile", choices=ROLES, default=SMOKE)
    p.add_argument("--run-id", help="Expected workflow run ID or unique local rehearsal ID")
    p.add_argument("--attempt", type=positive, help="Expected attempt within this run")
    p.add_argument("--receipt", action="store_true", help="Write receipt.json beside a verified shard")
    args = p.parse_args()
    run = Execution(args.run_id, args.attempt, args.profile) if args.run_id is not None or args.attempt is not None else None
    plan = compile_plan(read_profile(args.profile), input_path=inputs(args.profile))
    need(plan.profile["name"] == args.profile, "Wrong CI profile")
    if args.check:
        need(not args.matrix and (not args.receipt or (args.shard and run)), "Expected a scoped shard receipt")
        need(not (args.shard and run) or args.receipt, "Use --receipt when binding a shard")
        need(args.folder.is_file() and not args.folder.is_symlink() and args.folder.stat().st_size <= 64*1024**2,
             "Diagnostic unavailable")
        data = admitted(load(args.folder), plan, args.shard, execution=run)
        if args.receipt:
            destination = args.folder.with_name("receipt.json")
            need(args.folder.name == "diagnostic.json" and not destination.is_symlink(), "Invalid receipt path")
            _write_new(destination, run.receipt(plan.fingerprint, data, *args.shard))
        emit({"verified":True, "selectionCode":data["summary"]["exitCode"], "chromium":chromium(data)})
        return 0
    need(run and not args.receipt, "Expected the original run ID and attempt")
    need(not args.shard and not args.out.exists() and not args.out.is_symlink(), "Use a fresh collection path")
    need(args.matrix, "Expected the matrix from the plan job")
    document = collect(args.folder, plan, decode(args.matrix), run)
    # This full collection is intentionally restricted to local inspection.
    _write_new(args.out,document)
    emit(document["summary"])
    return document["summary"]["exitCode"]


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (ValueError, KeyError, TypeError, OSError, IndexError, AttributeError, RecursionError) as err:
        msg = str(err) if isinstance(err, Invalid) else "Cannot read all required artifacts"
        print(encode({"error":type(err).__name__,"detail":msg}).decode(),file=sys.stderr)
        sys.exit(1)
