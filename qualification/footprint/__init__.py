"""Disk admission by independently provisioned shard. All values are bytes."""
from __future__ import annotations

from collections import Counter

from lab.codec import need, sha
from lab.plan import TARGETS

DEFAULT_BUDGET = 16_000_000_000
BASE = {"environment", *TARGETS}
COSTS = BASE | {"harness", "packageFiles", "checkoutOverhead", "installTransient",
                "observationTransient", "reportsFixed", "reportsPerJob", "reserve", "uncertainty"}


def _bytes(n):
    return type(n) is int and n >= 0


def allowances(spec, target):
    """Zero is an explicit assumption. Missing keys remain visible and block admission."""
    need(target in TARGETS and isinstance(spec, dict) and spec.get("schema") == "sherloq.disk-allowances/1"
         and set(spec) <= {"schema", "blockBytes", "preinstalledBytes", "additionalBytes"},
         "Invalid allowance schema")
    missing = []

    def values(field, allowed):
        data = spec.get(field, {})
        need(isinstance(data, dict) and data.keys() <= allowed and all(_bytes(n) for n in data.values()),
             "Unknown or invalid allowance")
        selected = allowed - set(TARGETS) | {target}
        missing.extend(field + "." + k for k in sorted(selected - data.keys()))
        return {k: data.get(k) for k in sorted(selected)}

    unit = spec.get("blockBytes")
    if "blockBytes" not in spec:
        missing.append("blockBytes")
    else:
        need(_bytes(unit) and unit > 0, "Invalid allocation block size")
    return dict(blockBytes=unit, preinstalledBytes=values("preinstalledBytes", BASE),
                additionalBytes=values("additionalBytes", COSTS), unknown=missing)


def peak(config, target, jobs, files, photos, reserve_floor):
    """Additional storage relative to the free-space snapshot, no implicit eviction."""
    costs = {k: n or 0 for k, n in config["additionalBytes"].items()}
    phases = {}
    phases["checkout"] = (costs["harness"] + costs["packageFiles"] + costs["checkoutOverhead"] +
                          photos["files"]["allocatedBytes"] + photos["metadata"]["allocatedBytes"] +
                          files["sources"]["allocatedBytes"] + files["chunks"]["allocatedBytes"])
    phases["restore"] = phases["checkout"] + files["restored"]["allocatedBytes"]
    installed = phases["restore"] + costs["environment"] + costs[target]
    phases["install"] = installed + costs["installTransient"]
    text = costs["reportsFixed"] + jobs * costs["reportsPerJob"]
    phases["run"] = installed + costs["observationTransient"] + text
    phase = max(phases, key=phases.get)
    reserve = max(costs["reserve"], reserve_floor)
    return dict(phaseAllocatedBytes=phases, peakPhase=phase, peakBytes=phases[phase],
                textReportsBytes=text, effectiveReserveBytes=reserve,
                requiredBytes=phases[phase] + reserve + costs["uncertainty"])


def project(plan, stock, config, photos, *, budget=DEFAULT_BUDGET, free=None, max_shards=4, shards=None):
    """Evaluate the same partitions as bench.py --shard, never repartition a comparison."""
    need(_bytes(budget) and budget > 0 and (free is None or _bytes(free)), "Invalid disk budget")
    active = {j.affinity() for j in plan.jobs if not j.blocked()}
    blocked = Counter(j.blocked()[1] for j in plan.jobs if j.blocked())
    need(_bytes(max_shards) and max_shards > 0 and
         (shards is None or _bytes(shards) and 1 <= shards <= max(1, len(active))), "Invalid shard count")
    limit = min(budget, free) if free is not None else budget
    reserve = plan.profile["limits"]["minFreeMiB"] * 2**20
    target = plan.profile["target"]
    counts = [shards] if shards else range(1, min(max_shards, max(1, len(active))) + 1)
    candidates = []
    best = None
    for parts in counts:
        slices = []
        for i, jobs in enumerate(plan.split(parts), 1):
            resources = stock(jobs)
            costs = peak(config, target, len(jobs), resources, photos, reserve)
            slices.append(dict(shard=f"{i}/{parts}", jobs=len(jobs), resources=resources,
                               headroomBytes=limit-costs["requiredBytes"], **costs))
        required = max(s["requiredBytes"] for s in slices)
        gaps = bool(blocked or config["unknown"] or any(s["resources"]["gaps"] for s in slices))
        decision = "unknown" if gaps else ("within-model" if required <= limit else "over-budget")
        item = dict(parts=parts, decision=decision, highestRequiredBytes=required,
                    exceedsModelBudget=required > limit,
                    headroomBytes=limit-required,
                    sumRestoredBytes=sum(s["resources"]["restored"]["bytes"] for s in slices),
                    sumChunkBytes=sum(s["resources"]["chunks"]["bytes"] for s in slices))
        candidates.append(item)
        # A fitting plan takes the fewest independent checkouts. Otherwise expose the smallest peak.
        score = (decision != "within-model", parts if decision == "within-model" else required, parts)
        if best is None or score < best[0]:
            best = (score, item, slices)
    _, chosen, slices = best
    groups = plan.split(chosen["parts"])
    for item, jobs in zip(slices, groups):
        item["requestsSha256"] = sha([j.request() for j in jobs])
    code = {"within-model": 0, "over-budget": 2, "unknown": 3}[chosen["decision"]]
    return dict(schema="sherloq.disk-plan/1", plan=plan.fingerprint, target=target,
                budgetBytes=budget, availableBytes=free, effectiveBytes=limit, runnerFloorBytes=reserve,
                allowances=config, photoPack=photos, blocked=dict(blocked), estimates=candidates,
                decision=chosen["decision"], admittedParts=chosen["parts"] if code == 0 else None,
                examinedParts=chosen["parts"], fractions=slices, exitCode=code)
