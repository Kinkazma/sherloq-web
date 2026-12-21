"""Verify the assigned fraction and check free space at successive boundaries."""
from __future__ import annotations

import argparse
import os
from pathlib import Path
import shutil
import sys

from bench import _write_new, fraction, positive, read_profile
from ci.artifacts import assignments, regular
from ci.collect import Execution
from ci.roles import ROLES, inputs
from lab.codec import ROOT, Invalid, decode, encode, load, need, sha
from lab.plan import compile_plan
from resources.admission import observed_names, restore_plan
from resources.assets import receipt
from . import DEFAULT_BUDGET, allowances, project
from .stock import HERE, Stock, photograph_pack

WORKFLOW = ("before", "checkout", "restore", "install", "run")
LOCAL = ("before", "linked", "run", "released")


class Unknown(Invalid):
    """Missing assumptions, trace or one common volume."""


def models(plan, matrix, execution, path, *, budget=DEFAULT_BUDGET, local=False):
    """Compile the disk contract once per allocation, with the time planner's partition."""
    need(type(budget) is int and 0 < budget <= 2**53-1,"Invalid disk budget")
    expected, parts = assignments(plan)
    need(execution.profile == plan.profile["name"] and encode(matrix) == encode(expected),
         "Different CI plan or matrix")
    need(path.suffix == ".json" and regular(path).st_size <= 64 * 1024, "Invalid disk assumptions")
    spec = load(path)
    config = allowances(spec, plan.profile["target"])
    if config["unknown"]:
        raise Unknown("incomplete-allowances")
    unit = config["blockBytes"]
    pack = photograph_pack(unit)
    need(plan.header["inputs"] in (None, pack["manifest"]), "Changed native pack")
    trace, index = receipt(), load(HERE / "sizes.json")
    stock = Stock(plan, trace, index, unit)
    report = project(plan, stock, config, pack, budget=budget, shards=len(parts))
    if report["decision"] == "unknown":
        raise Unknown("missing-or-stale-trace")
    costs = config["additionalBytes"]
    # The first reading comes after the benchmark checkout, before the product checkout.
    # Keep the entire checkout overhead in the future estimate until that second step.
    already = 0 if local else (costs["harness"] + pack["files"]["allocatedBytes"]
                               + pack["metadata"]["allocatedBytes"])
    result = {}
    dependency = plan.header["build"]["dependency"]
    example = spec == load(HERE / "example.json")
    for (i, n), item, estimate in zip(parts, expected["include"], report["fractions"], strict=True):
        jobs, scope = plan.shard(i, n)
        paths = observed_names(trace, jobs, "chromium")
        resources = estimate["resources"]
        need(estimate["shard"] == item["shard"] and scope["requests"][i-1] == estimate["requestsSha256"]
             and paths and resources["pathsSha256"] == sha(sorted(paths)) and
             resources["chunks"]["bytes"] == restore_plan(trace, paths, dependency)["uniqueChunkBytes"],
             "Disk accounting and restoration disagree")
        stages, peak = estimate["phaseAllocatedBytes"], estimate["peakBytes"]
        run = costs["observationTransient"] + estimate["textReportsBytes"]
        if local:
            # Hard links to pre-existing files; no sparse checkout, assembly or installation.
            future = dict(before=run, linked=run, run=0, released=0)
        else:
            future = dict(before=peak-already, checkout=peak-stages["checkout"],
                          restore=peak-stages["restore"], install=run, run=0)
        model = dict(schema="sherloq.disk-binding/1", scope="local-links" if local else "checkout",
                     profile=execution.profile, runId=execution.run_id, attempt=execution.attempt,
                     matrixSha256=sha(matrix), assignment=item, fraction=estimate,
                     budgetBytes=budget, allowances=config, allowanceSha256=sha(spec),
                     exampleAllowances=example,
                     traceSha256=sha(trace), indexSha256=index["sha256"],
                     assumedAlreadyPresentBytes=already, futureAdditionalBytes=future,
                     protectedBytes=estimate["effectiveReserveBytes"] + costs["uncertainty"],
                     measuredPeak=False)
        result[i, n] = dict(model, sha256=sha(model))
    return result


def sample(model, phase, free, previous):
    """Only free space was measured. Signed deltas include the rest of the system."""
    need(type(free) is int and free >= 0, "Invalid free space reading")
    first = previous[0]["freeBytes"] if previous else free
    last = previous[-1] if previous else None
    protection = model["protectedBytes"]
    remaining = model["budgetBytes"] - model["assumedAlreadyPresentBytes"] - max(0, first - free)
    required = model["futureAdditionalBytes"][phase] + protection
    headroom = min(free, remaining) - required
    data = dict(schema="sherloq.disk-sample/1", binding=model["sha256"], phase=phase,
                previous=last["sha256"] if last else None, freeBytes=free,
                freeDeltaBytes=free - (last["freeBytes"] if last else first),
                freeDeltaFromStartBytes=free - first, remainingBudgetBytes=remaining,
                requiredFromHereBytes=required, headroomBytes=headroom,
                decision="within-model" if headroom >= 0 else "over-budget",
                measuredPeak=False, exitCode=0 if headroom >= 0 else 2)
    if headroom < 0:
        data["limits"] = [key for key, value in (("volume", free), ("budget", remaining)) if value < required]
    return dict(data, sha256=sha(data))


def checkpoint(folder, model, phase, *, volumes=()):
    """One new small file per boundary. Check the entire prefix before continuing."""
    phases = LOCAL if model["scope"] == "local-links" else WORKFLOW
    need(phase in phases and model["sha256"] == sha({k:v for k,v in model.items() if k != "sha256"}),
         "Invalid disk checkpoint")
    roots = (ROOT, folder.parent, *volumes)
    if len({root.stat().st_dev for root in roots}) != 1:
        raise Unknown("separate-volumes")
    regular(folder.parent, True)
    binding = folder / "model.json"
    if phase == "before":
        folder.mkdir(mode=0o700, exist_ok=False)
        _write_new(binding, model)
    regular(folder, True)
    earlier = phases[:phases.index(phase)]
    need({p.name for p in folder.iterdir()} == {"model.json", *(s+".json" for s in earlier)},
         "Out-of-order disk check")
    need(regular(binding).st_size <= 16 * 1024 and binding.read_bytes() == encode(model) + b"\n",
         "Changed disk binding")
    previous = []
    for key in earlier:
        path = folder / (key+".json")
        need(regular(path).st_size <= 4096, "Invalid disk sample")
        raw = path.read_bytes()
        doc = sample(model, key, decode(raw)["freeBytes"], previous)
        need(raw == encode(doc) + b"\n" and doc["exitCode"] == 0, "Invalid or failed disk sample")
        previous.append(doc)
    data = sample(model, phase, min(shutil.disk_usage(root).free for root in roots), previous)
    _write_new(folder / (phase+".json"), data)
    return data


class Arguments(argparse.ArgumentParser):
    def error(self, message):
        raise Invalid("Invalid disk arguments")


def main(argv=None):
    parser = Arguments(description=__doc__, allow_abbrev=False)
    parser.add_argument("phase", choices=WORKFLOW)
    parser.add_argument("--volume", type=Path, action="append", default=[])
    parser.add_argument("--budget-bytes", type=int, default=os.getenv("DISK_BUDGET_BYTES", DEFAULT_BUDGET))
    for name, env, kind in (("profile","DISK_PROFILE",str), ("state","DISK_STATE",Path),
                            ("allowances","DISK_ALLOWANCES",Path), ("plan","PLAN",str),
                            ("matrix","DISK_MATRIX",str), ("shard","SHARD",fraction),
                            ("seconds","LIMIT",positive), ("run-id","GITHUB_RUN_ID",str),
                            ("attempt","GITHUB_RUN_ATTEMPT",positive)):
        parser.add_argument("--"+name, type=kind, default=os.getenv(env), required=not os.getenv(env))
    args = None
    try:
        args = parser.parse_args(argv)
        need(args.profile in ROLES, "Unknown disk role")
        run = Execution(args.run_id, args.attempt, args.profile)
        plan = compile_plan(read_profile(args.profile), input_path=inputs(args.profile))
        need(plan.fingerprint == args.plan, "Changed campaign")
        by_shard = models(plan, decode(args.matrix), run, args.allowances, budget=args.budget_bytes)
        need(args.shard in by_shard and by_shard[args.shard]["assignment"]["seconds"] == args.seconds,
             "Wrong CI shard or timeout")
        model = by_shard[args.shard]
        result = checkpoint(args.state, model, args.phase, volumes=args.volume)
        # No local telemetry, paths or identities enter workflow logs or public receipts.
        summary = {k:result[k] for k in ("phase", "decision", "measuredPeak", "exitCode", "limits") if k in result}
        print(encode(dict(summary, exampleAllowances=model["exampleAllowances"])).decode())
        return result["exitCode"]
    except (ValueError, KeyError, TypeError, OSError, RuntimeError, AttributeError, IndexError) as err:
        code = 3 if isinstance(err, Unknown) else 1
        print(encode(dict(phase=args.phase if args else None, decision="unknown" if code==3 else "invalid",
                          reason=str(err) if code==3 else "invalid-context-or-checkpoint",
                          exitCode=code)).decode(), file=sys.stderr)
        return code


if __name__ == "__main__":
    sys.exit(main())
