"""Metadata only. No product file, model, input image or archive is opened."""
from __future__ import annotations

from collections import Counter
from functools import lru_cache
from pathlib import Path
import stat

from ci.roles import ROLES, inputs, labels
from lab.codec import HEX, ROOT, load, need, sha
from lab.corpus import _provenance
from lab.plan import compile_plan, inputs_index
from plans import catalog
from plans.catalog import resource_tasks
from resources.admission import declared
from resources.assets import Assets, relative_name, runner_digest, signature, case_key

HERE = Path(__file__).parent


class Metadata(Assets):
    """Keep the pins and feature catalogue in memory across candidate partitions."""
    @lru_cache(maxsize=4)
    def metadata(self, name):
        return super().metadata(name)


def _local(trace):
    all_names = set(trace["common"])
    for data in trace["cases"].values():
        all_names.update(data["additional"])
    return sorted(all_names - trace["external"].keys() - trace["deferred"].keys())


def trace_members(trace):
    """Prove set membership, including the complete template-by-source cross product."""
    keys, counts = set(), {}
    rows, inv = catalog.cases(), catalog.inventory()
    common = set(trace["common"])
    need(trace["target"] == "chromium" and len(common) == len(trace["common"]), "Unexpected trace base")
    for profile in ROLES:
        spec = load(ROOT / "profiles" / (profile + ".json"))
        plan = compile_plan(spec, input_path=inputs(profile),
                            source=sha("trace-members"), catalog=rows, inventory=inv)
        members = labels(plan)
        need(plan.profile["name"] == profile and members.keys() == {j.id for j in plan.jobs},
             "Unexpected CI role members")
        for job in plan.jobs:
            key = case_key(job)
            entry = trace["cases"].get(key)
            need(entry and key not in keys and entry["signature"] == signature(job),
                 "Trace membership or signature mismatch")
            delta = entry["additional"]
            need(len(delta) == len(set(delta)) and common.isdisjoint(delta), "Duplicate resource in trace")
            keys.add(key)
        counts[profile] = len(members)
    need(keys == trace["cases"].keys(), "Unexpected trace members")
    return counts


def compact_index(trace, assets):
    """Only store sizes absent from resources/smoke.json, in sorted path order."""
    names = _local(trace)
    need(trace["build"] == assets.build["sha256"] and
         assets.deferred(names + list(trace["deferred"])) == trace["deferred"], "Unexpected restore rules")
    need(all(name in assets.local and not assets.files[name].get("localOnly") for name in names),
         "Invalid public selection")
    doc = dict(schema="sherloq.disk-index/1", dependency=assets.dependency,
               names=sha(names), sizes=[assets.files[name]["size"] for name in names])
    return dict(doc, sha256=sha(doc))


def read_index(trace, dependency, index):
    direct = _local(trace)
    need(index["schema"] == "sherloq.disk-index/1" and
         index["sha256"] == sha({k: v for k, v in index.items() if k != "sha256"}) and
         index["dependency"] == dependency and index["names"] == sha(direct) and
         len(index["sizes"]) == len(direct) and all(type(n) is int and n > 0 for n in index["sizes"]),
         "Rebuild the disk index against the trusted manifest")
    files = {path: (size, ()) for path, size in zip(direct, index["sizes"])}
    files.update({path: (n, ()) for path, (n, _) in trace["external"].items()})
    files.update({path: (v["bytes"], v["chunks"]) for path, v in trace["deferred"].items()})
    return files


def volume(sizes, unit):
    """Logical file sizes and modelled allocations, rounded once per path."""
    sizes = list(sizes)
    return dict(files=len(sizes), bytes=sum(sizes),
                allocatedBytes=sum((n + unit - 1) // unit * unit for n in sizes))


def assets_volume(paths, files, unit):
    """ci.restore.stage keeps the checkout and writes each final file, including direct sources."""
    direct, staged, blocks = [], [], {}
    for path in set(paths):
        size, parts = files[path]
        need(type(size) is int and size > 0, "Invalid source size")
        staged.append(size)
        if not parts:
            direct.append(size)
        else:
            need(sum(n for _, n in parts) == size, "Incomplete chunk recipe")
            for key, n in parts:
                need(HEX.fullmatch(key) and type(n) is int and n > 0 and blocks.setdefault(key, n) == n,
                     "Invalid or conflicting chunk")
    return dict(sources=volume(direct, unit), chunks=volume(blocks.values(), unit),
                restored=volume(staged, unit))


def photograph_pack(unit, folder=ROOT / "photos"):
    """Read the three text manifests, stat the selected files, never follow links."""
    def regular(name):
        need(relative_name(name) and "/" not in name, "Invalid photo pack member")
        info = (folder / name).lstat()
        need(stat.S_ISREG(info.st_mode) and not getattr(info, "st_file_attributes", 0) &
             stat.FILE_ATTRIBUTE_REPARSE_POINT, "Invalid photo pack member")
        return info.st_size

    need(not folder.is_symlink() and folder.resolve(strict=True) == folder.absolute(), "Linked photo directory")
    metadata = [regular(name) for name in ("sources.json", "inputs.json", "provenance.json")]
    manifest, samples, _ = inputs_index(folder / "inputs.json")
    expected = {(f["path"], f["sha256"]) for s in samples.values() for f in s["files"]}
    source = load(folder / "sources.json")
    records = source["files"]
    need(source["schema"] == "sherloq.photo-sources/1" and len(expected) == len(records) == len(samples)
         and expected == {(f["path"], f["sha256"]) for f in records}, "Conflicting photo sources")
    native = {s["files"][0]["sha256"]: s["native"] for s in samples.values()}
    provenance, _ = _provenance(folder / "provenance.json", manifest, list(samples.values()))
    need(len(native) == len(records) and not provenance["issues"] and
         all(native[f["sha256"]] == [f["width"], f["height"]] for f in records),
         "Conflicting photo metadata")
    sizes = [regular(f["path"]) for f in records]
    need(sizes == [f["bytes"] for f in records], "Unexpected photo sizes")
    return dict(manifest=manifest, files=volume(sizes, unit), metadata=volume(metadata, unit),
                check="manifest-identities-and-stat-only")


def _unobserved(job):
    kind, params = job.row["kind"], job.row["params"]
    if kind == "archive":
        scenario = params["scenario"]
        return {"zip", "pdf", "temporary-exports", "export-" + scenario}
    if kind in {"studio", "views"}:
        uses = {"workspace", params["scenario"]}
        if "tutorial-ela" in uses:
            uses.add("tutorial-media")
        return uses
    return {"interactive-preview"} if kind == "proxy" else set()


class Stock:
    """Index the workload once. Reuse shared resource sets, even across repetitions."""
    def __init__(self, plan, trace, index, unit, assets=None):
        self.trace, self.unit, self.assets = trace, unit, assets
        self.target = plan.profile["target"]
        self.trace_counts = trace_members(trace)
        self.files = read_index(trace, plan.header["build"]["dependency"], index)
        self.current = runner_digest() == trace["runner"]
        self.groups, self.tasks, self.matched, self.cache, self.volumes = {}, {}, {}, {}, {}
        for job in plan.jobs:
            if job.blocked():
                continue
            case = case_key(job)
            hit = trace["cases"].get(case)
            self.matched[job.id] = (self.target == trace["target"] and hit is not None and
                                    signature(job) == hit["signature"])
            keys = []
            for row in resource_tasks([job.row]):
                key = sha(row)
                self.tasks[key] = row
                keys.append(key)
            self.groups[job.id] = keys

    def __call__(self, jobs):
        return self.describe(jobs)[0]

    def describe(self, jobs):
        active = [j for j in jobs if j.id in self.groups]
        exact = bool(active) and all(self.matched[j.id] for j in active) and not self.assets
        keys = frozenset(case_key(j) for j in active) if exact else frozenset(
            k for j in active for k in self.groups[j.id])
        uses = frozenset(use for j in active for use in _unobserved(j))
        key = (exact, keys, uses)
        if key not in self.cache:
            estimate, counted = self._estimate(exact, keys)
            if uses:
                estimate["gaps"]["unobserved-uses"] = len(uses)
                estimate["unobservedUses"] = sorted(uses)
            self.cache[key] = estimate, counted
        return self.cache[key]

    def _estimate(self, exact, keys):
        gaps = Counter()
        paths = set(self.trace["common"]) if self.target == self.trace["target"] and keys else set()
        if exact:
            scope = "observed" if self.current else "previous-trace"
            if not self.current:
                gaps["browser-scripts-changed"] += 1
            for case in keys:
                paths.update(self.trace["cases"][case]["additional"])
        elif self.assets and keys:
            scope = "declared"
            a = self.assets
            requested, extras, info = declared(a, [self.tasks[k] for k in sorted(keys)])
            paths.update(requested)
            paths.update(extras)
            paths.update(("feature-catalog.json", "dependency-config.json", a.manifest_name))
            gaps["untraced"] += 1
            if info["unmatched"]:
                gaps["unmatched-rules"] += len(info["unmatched"])
            for name in paths - self.files.keys():
                if name in a.files:
                    spec = a.files[name]
                    if spec.get("localOnly"):
                        gaps["local-only"] += 1
                        continue
                    parts = () if name in a.local else [(k, a.manifest["chunks"][k]) for k in spec["chunks"]]
                    need(name in a.local or parts, "Missing reconstruction recipe")
                    self.files[name] = (spec["size"], parts)
                elif name in extras and extras[name][0]:
                    self.files[name] = (extras[name][0], ())
        else:
            scope = "untraced"
            gaps["untraced" if keys else "no-active-job"] += 1
        missing = paths - self.files.keys()
        if missing:
            gaps["unpriced-paths"] += len(missing)
        counted = frozenset(paths - missing)
        if counted not in self.volumes:
            self.volumes[counted] = assets_volume(counted, self.files, self.unit)
        return (dict(scope=scope, gaps=dict(gaps), pathsSha256=sha(sorted(paths)),
                     **self.volumes[counted]), counted)
