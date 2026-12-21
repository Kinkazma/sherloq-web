"""Closed CPU receipts for two fixed profiles. Detailed diagnostics stay on the runner."""
from __future__ import annotations

import argparse
from pathlib import Path
import stat
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.dont_write_bytecode = True

from bench import _write_new, bounded_matrix, emit, fraction, positive
from ci.collect import Execution, admitted, chromium
from ci.roles import PHOTOS, ROLES, SMOKE, inputs, labels
from lab.codec import HEX, Invalid, decode, encode, load, need, sha
from lab.evidence import PRIORITY, SUCCESSES
from lab.plan import compile_plan
from lab.report import result_code
from lab.supervisor import INFRASTRUCTURE_STOPS

SHARD = "sherloq.ci-smoke-receipt/1"
BUNDLE = "sherloq.ci-smoke-summary/1"
PHOTO_SHARD = "sherloq.ci-photos-light-receipt/1"
PHOTO_BUNDLE = "sherloq.ci-photos-light-summary/1"
ROUTES = ("cpu", "mixed", "webgpu", "multiple", "unknown", "unmeasured")
ROUTE_CHECKS = ("PASSED", "FAILED_ACCELERATION", "INCONCLUSIVE", "NOT_ASSESSED")
ERRORS = ("CPU", "GPU", "STORAGE", "MEMORY", "TIMEOUT", "ROUTE", "OTHER", "NONE")
VERSIONS = ("matches-trace", "different", "unavailable")


def assignments(plan):
    labels(plan)
    matrix = bounded_matrix(plan, 600, 4)
    parts = [fraction(row["shard"]) for row in matrix["include"]]
    n = 4 if plan.profile["name"] == PHOTOS else 2
    need(parts == [(i, n) for i in range(1, n+1)], "Unexpected CI assignment")
    return matrix, parts


def error_family(row):
    # A reported code or route failure is a symptom, never an inferred hardware cause.
    result = row.get("result") or {}
    for attempt in [*row["attempts"], result]:
        if not attempt.get("error"):
            continue
        code = str(attempt["error"].get("code", "")).upper()
        for family, prefixes in (("GPU", ("GPU_", "WEBGPU_")), ("CPU", ("CPU_",)),
                                 ("STORAGE", ("STORAGE_",)), ("MEMORY", ("MEMORY_",)),
                                 ("TIMEOUT", ("TIMEOUT",))):
            if code.startswith(prefixes):
                return family
    if result.get("axes", {}).get("acceleration") == "FAILED_ACCELERATION":
        return "ROUTE"
    return "OTHER" if any(r.get("error") for r in [*row["attempts"], result]) else "NONE"


def observation(row):
    result = row.get("result") or {}
    if "observation" not in result:
        return [result.get("status", "PENDING"), "unmeasured", "NOT_ASSESSED", error_family(row)]
    mode, = result["modes"]
    route = mode["observed"]
    return [result["status"], route if route in ROUTES[:-1] else "unknown",
            result["axes"]["acceleration"], error_family(row)]


def summary(cases, broken):
    records = [{"result": {"status": case["status"]}} for case in cases]
    data = dict(selected=len(cases), pending=sum(c["status"] == "PENDING" for c in cases),
                accepted=sum(c["status"] in SUCCESSES for c in cases))
    return dict(data, exitCode=result_code(data, records, broken))


def seal(data):
    return dict(data, sha256=sha(data))


def receipt(plan, run, shard, values, version, broken, link):
    need(run.profile == plan.profile["name"] and shard in assignments(plan)[1]
         and type(broken) is bool and version in VERSIONS
         and isinstance(link, str) and HEX.fullmatch(link), "Invalid receipt identity")
    jobs, _ = plan.shard(*shard)
    names = labels(plan)
    cases = []
    for job, (status, route, check, family) in zip(jobs, values, strict=True):
        need(status in (*PRIORITY, "PENDING") and status != "SKIPPED"
             and route in ROUTES and check in ROUTE_CHECKS and family in ERRORS, "Invalid verdict")
        need((check == "NOT_ASSESSED") == (route == "unmeasured")
             and (status != "PENDING" or route == "unmeasured")
             and (check != "PASSED" or route == "cpu")
             and (status not in SUCCESSES or check == "PASSED"), "Inconsistent CPU receipt")
        cases.append(dict(case=names[job.id], status=status, observed=route,
                          routeCheck=check, errorFamily=family))
    return seal(dict(schema=PHOTO_SHARD if run.profile == PHOTOS else SHARD,
                     runId=run.run_id, attempt=run.attempt, plan=plan.fingerprint,
                     shard=list(shard), sourceReceiptSha256=link, chromium=version, requested="cpu",
                     infrastructureStop=broken, cases=cases, summary=summary(cases, broken)))


def project(doc, plan, run, shard):
    admitted(doc, plan, shard, execution=run)
    browser = chromium(doc)
    version = ("matches-trace" if browser["matchesTrace"] else
               "unavailable" if browser["missingShards"] else "different")
    broken = (doc["summary"]["reason"] in INFRASTRUCTURE_STOPS or
              any(error.get("stage") == "shutdown" for error in doc["infrastructure"]))
    part = receipt(plan, run, shard, map(observation, doc["records"]), version, broken,
                   run.receipt(plan.fingerprint, doc, *shard)["sha256"])
    need(part["summary"]["exitCode"] == doc["summary"]["exitCode"], "Inconsistent source decision")
    return part


def verify_part(part, plan, run, shard):
    values = ([row[k] for k in ("status", "observed", "routeCheck", "errorFamily")] for row in part["cases"])
    expected = receipt(plan, run, shard, values, part["chromium"], part["infrastructureStop"],
                       part["sourceReceiptSha256"])
    if "disk" in part:
        from ci.disk_verdict import attach
        expected = attach(expected, part["disk"])
    # Full byte equality of the canonical objects rejects extra fields at every depth.
    need(encode(part) == encode(expected), "Unexpected receipt")
    return expected


def combine(parts, plan, run):
    checked = [verify_part(part, plan, run, shard)
               for part, shard in zip(parts, assignments(plan)[1], strict=True)]
    need(len({p["sourceReceiptSha256"] for p in checked}) == len(checked), "Duplicate receipt link")
    need(len({p.get("disk",{}).get("scope") for p in checked}) == 1, "Inconsistent disk evidence")
    need(len({p.get("disk",{}).get("policySha256") for p in checked}) == 1, "Inconsistent disk policy")
    cases = [case for part in checked for case in part["cases"]]
    data = summary(cases, any(part["summary"]["exitCode"] == 1 for part in checked))
    extra = {}
    if "disk" in checked[0]:
        extra["computeExitCode"] = summary(cases, any(p["computeExitCode"] == 1 for p in checked))["exitCode"]
        extra["diskIncidents"] = [p["shard"][0] for p in checked if p["disk"]["exitCode"]]
    return seal(dict(schema=PHOTO_BUNDLE if run.profile == PHOTOS else BUNDLE,
                     runId=run.run_id, attempt=run.attempt, plan=plan.fingerprint,
                     receipts=checked, summary=data, **extra))


def regular(path, folder=False):
    mode = path.lstat()
    need((stat.S_ISDIR if folder else stat.S_ISREG)(mode.st_mode) and not
         (getattr(mode, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT), "Unexpected link")
    return mode


def read_artifact(path):
    need(regular(path).st_size <= 16 * 1024, "Oversized receipt")
    raw = path.read_bytes()
    doc = decode(raw)
    need(raw == encode(doc) + b"\n", "Noncanonical receipt")
    return doc


def gather(folder, plan, run, matrix):
    expected, shards = assignments(plan)
    need(encode(matrix) == encode(expected), "Unexpected matrix")
    regular(folder, True)
    paths = [folder / run.artifact(i) for i, _ in shards]
    need({p.name for p in folder.iterdir()} == {p.name for p in paths}, "Unexpected shard list")
    parts = []
    for path in paths:
        regular(path, True)
        need([p.name for p in path.iterdir()] == ["receipt.json"], "Unexpected files")
        parts.append(read_artifact(path / "receipt.json"))
    return combine(parts, plan, run)


class Arguments(argparse.ArgumentParser):
    def error(self, message):
        raise Invalid("Invalid artifact arguments")


def main(argv=None):
    parser = Arguments(description=__doc__, allow_abbrev=False)
    parser.add_argument("command", choices=("project", "gather", "check"))
    parser.add_argument("source", type=Path)
    parser.add_argument("--out", type=Path)
    parser.add_argument("--run-id", required=True)
    parser.add_argument("--attempt", required=True, type=positive)
    parser.add_argument("--shard", type=fraction)
    parser.add_argument("--matrix")
    parser.add_argument("--require-disk", choices=("checkout","local-links"))
    parser.add_argument("--disk-state", type=Path)
    parser.add_argument("--disk-allowances", type=Path)
    parser.add_argument("--disk-budget", type=int)
    parser.add_argument("--process-exit", choices=("0","1","2","3"))
    parser.add_argument("--profile", choices=ROLES, default=SMOKE)
    args = parser.parse_args(argv)
    run = Execution(args.run_id, args.attempt, args.profile)
    plan = compile_plan(load(ROOT / "profiles" / (args.profile + ".json")), input_path=inputs(args.profile))
    need(plan.profile["name"] == args.profile, "Wrong CI profile")
    source = args.source
    need((args.command == "check") == (args.out is None)
         and (args.command == "gather") == (args.matrix is not None), "Unexpected command flags")
    need(all((v is not None)==bool(args.command=="project" and args.require_disk)
             for v in (args.disk_state,args.disk_allowances,args.disk_budget)), "Missing or unexpected disk arguments")
    need(args.disk_budget is None or 0<args.disk_budget<=2**53-1,"Invalid disk budget")
    need(args.command=="project" or args.process_exit is None,"Unexpected process exit")
    if args.command == "project":
        need(args.shard and regular(source).st_size <= 64 * 1024**2, "Expected a bounded diagnostic")
        doc = project(load(source), plan, run, args.shard)
        if args.process_exit is not None:
            need(doc["summary"]["exitCode"]==int(args.process_exit),"Process and calculation differ")
        if args.require_disk:
            from ci.disk_verdict import attach, project as disk_projection
            doc = attach(doc, disk_projection(plan,run,args.shard,args.disk_state,args.disk_allowances,
                        args.disk_budget,local=args.require_disk=="local-links"))
            verify_part(doc,plan,run,args.shard)
    elif args.command == "gather":
        need(not args.shard, "Expected all shards")
        doc = gather(source, plan, run, decode(args.matrix))
    else:
        doc = read_artifact(source)
        expected = (verify_part(doc, plan, run, args.shard) if args.shard else
                    combine(doc["receipts"], plan, run))
        need(encode(expected) == encode(doc), "Unexpected summary")
    if args.require_disk:
        need(all(p.get("disk",{}).get("scope")==args.require_disk and p["disk"].get("policySha256")
                 for p in ([doc] if args.shard else doc["receipts"])),"Missing or unexpected disk scope")
    if args.out:
        name = "receipt.json" if args.shard else args.profile + ".json"
        need(args.out.name == name and not args.out.exists() and not args.out.is_symlink(),
             "Expected a new receipt file")
        _write_new(args.out, doc)
        need(read_artifact(args.out) == doc, "Artifact write failed")
    emit(dict(verified=True, summary=doc["summary"],
              chromium=[p["chromium"] for p in ([doc] if args.shard else doc["receipts"])]))
    return doc["summary"]["exitCode"] if args.command == "gather" else 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception:
        # Do not echo arbitrary exception texts, keys from a diagnostic, paths or browser identity.
        print('{"error":"ci-artifact-rejected","exitCode":1}', file=sys.stderr)
        sys.exit(1)
