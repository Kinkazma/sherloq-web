"""Proposal only. Native --shard partitions remain the sole input to admission."""
from __future__ import annotations

from collections import defaultdict

from lab.codec import need, sha
from . import peak
from .stock import assets_volume


def _ranges(positions):
    """Inclusive positions in the original plan, starting at one."""
    ranges = []
    for i in sorted(positions):
        if ranges and i == ranges[-1][1] + 1:
            ranges[-1][1] += 1
        else:
            ranges.append([i, i])
    return ranges


def group(plan, stock, config, photos, limit):
    by_affinity = defaultdict(list)
    for i, job in enumerate(plan.jobs, 1):
        if not job.blocked():
            by_affinity[job.affinity()].append(i)
    target = plan.profile["target"]
    floor = plan.profile["limits"]["minFreeMiB"] * 2**20
    empty = assets_volume([], {}, stock.unit)

    def base(count):
        return peak(config, target, count, empty, photos, floor)["requiredBytes"]

    weights, bundles = {}, {}

    def units(n):
        return ((n + stock.unit - 1) // stock.unit) * stock.unit

    def atoms(paths):
        # A direct path occupies two files. A chunk is present once per executor.
        if paths not in bundles:
            keys = set()
            for path in paths:
                n, pieces = stock.files[path]
                weights[path] = units(n) * (1 if pieces else 2)
                keys.add(path)
                for digest, size in pieces:
                    key = ("chunk", digest)
                    need(weights.setdefault(key, units(size)) == units(size), "Conflicting block")
                    keys.add(key)
            bundles[paths] = (sum(weights[k] for k in keys), frozenset(keys))
        return bundles[paths]

    def jobs(indices):
        return [plan.jobs[i-1] for i in indices]

    groups = []
    for indices in by_affinity.values():
        _, paths = stock.describe(jobs(indices))
        cost, items = atoms(paths)
        groups.append((cost, items, indices))
    bins = []
    for cost, items, indices in sorted(groups, key=lambda group: -group[0]):
        choices = []
        for i, (used, present, members) in enumerate(bins):
            extra = sum(weights[k] for k in items - present)
            if used + extra + base(len(members) + len(indices)) <= limit:
                choices.append((extra, i))
        if choices:
            extra, i = min(choices)
            bins[i][0] += extra
            bins[i][1].update(items)
            bins[i][2].extend(indices)
        else:
            bins.append([cost, set(items), list(indices)])

    proposals = []
    for used, _, members in bins:
        selected = jobs(sorted(members))
        resources = stock(selected)
        costs = peak(config, target, len(members), resources, photos, floor)
        need(costs["requiredBytes"] == used + base(len(members)), "Resource union mismatch")
        proposals.append(dict(jobs=len(members), ranges=_ranges(members),
                              requestsSha256=sha([j.request() for j in selected]),
                              resources=resources, requiredBytes=costs["requiredBytes"],
                              headroomBytes=limit-costs["requiredBytes"]))
    return dict(strategy="largest-resource-first", executable=False, groups=proposals,
                excludedJobs=len(plan.jobs)-sum(p["jobs"] for p in proposals),
                overBudgetGroups=sum(p["headroomBytes"] < 0 for p in proposals),
                sumChunkBytes=sum(p["resources"]["chunks"]["bytes"] for p in proposals),
                sumRestoredBytes=sum(p["resources"]["restored"]["bytes"] for p in proposals))
