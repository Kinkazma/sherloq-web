"""Reproducible, offline workload compiler. Planning never starts a browser."""
from __future__ import annotations

from collections import Counter
from copy import deepcopy
from dataclasses import dataclass
from pathlib import Path
import os

from . import sweeps
from .calendar import Calendar
from .controls import photo_control
from .references import parse_refs, bind_refs
from .codec import (HEX, ROOT, decode, fields, file_sha, names,
                    need, number, sha)

MODES = ("cpu", "webgpu", "mixed", "accelerated", "auto")
AUTO_WEBGPU = frozenset(("m2.dinolizer", "m2.dinolizer-mini"))
AXES = ("functional", "scientific", "acceleration", "cleanup", "memory", "performance", "recovery", "differential", "reference", "decoding")
TARGETS = ("chrome", "chromium", "firefox", "webkit")
LIMITS = dict(caseSeconds=2400, startupSeconds=75, sessionSeconds=0, reserveSeconds=15,
              contactSeconds=25, stallSeconds=0, attempts=2, jobsPerSession=0,
              minFreeMiB=512, quarantineAfter=3, stopAfterSeconds=0, maxCases=0)
CAPABILITIES = ("secure", "isolated", "wasmSIMD", "wasmThreads", "hardwareWebGPU", "shared")
TIME_METRICS = ("maxBatchMs", "maxFirstPreviewMs", "maxFinalRenderMs")
FILTERS = {"configurations": "config", "operations": "operation", "sizes": "sizeMP",
           "tiers": "tier", "kinds": "kind", "fixtures": "fixture", "cases": "id",
           "sources": "fixtureSource"}
PROFILE = "sherloq.profile/1"
BATCH_SCENARIOS = ("nominal", "error-resume", "cancel-resume")


def source_signature():
    # Ignore tests, reports and documentation when binding a campaign to its runner.
    paths = [ROOT / "bench.py"]
    for folder in ("lab", "plans", "science", "browser", "resources"):
        for path in (ROOT / folder).rglob("*"):
            if path.relative_to(ROOT).parts[:2] == ("science","outputs"):
                continue  # Standalone output comparator, never served to the product.
            if path.relative_to(ROOT).as_posix() in ("plans/coverage.py", "plans/contracts.json",
                      "lab/triage.py", "lab/population.py", "lab/capacity.py", "lab/analysis.py", "lab/corpus.py",
                      "science/compare.py","science/observations.py","science/distance.py","science/regions.py",
                      "science/proximity.py","science/fields.py","science/series.py","science/d2prl.py",
                      "science/plane_regions.py","science/plane_metrics.py"):
                continue  # Pure offline readers never imported during campaign execution.
            if (path.is_file() and path.suffix in {".py", ".mjs", ".js", ".json", ".html"}
                    and not path.name.startswith("test_") and ".test." not in path.name
                    and not set(path.relative_to(ROOT).parts).intersection({"node_modules", "tests", "artifacts"})):
                paths.append(path)
    return sha({p.relative_to(ROOT).as_posix(): file_sha(p) for p in paths})


def inputs_index(path):
    if path is None:
        return None, {}, {}
    # A private campaign can compile its album without staging a file on the host.
    if isinstance(path, bytes):
        raw = path
    else:
        path = Path(path)
        need(path.is_file() and path.stat().st_size <= 16 * 1024**2, "Invalid input manifest")
        raw = path.read_bytes()
    need(len(raw) <= 16 * 1024**2, "Invalid input manifest")
    doc = decode(raw)
    fields(doc, ("schema", "samples", "references"), "input manifest")
    need(doc.get("schema") == "sherloq.inputs/1" and isinstance(doc.get("samples"), list)
         and (doc["samples"] or doc.get("references")), "Invalid input manifest")
    samples = {}
    for entry in doc["samples"]:
        fields(entry, ("id", "fixture", "sizeMP", "native", "files", "reference", "median", "database", "regions"), "sample")
        ident = names([entry.get("id")], "sample id")[0]
        names([entry.get("fixture")], "fixture")
        need(ident not in samples, "Duplicate sample id")
        if "native" in entry:
            shape = entry["native"]
            need(entry["fixture"]=="photograph" and isinstance(shape,list) and len(shape)==2 and
                 all(type(v) is int and 1 <= v <= 65535 for v in shape) and
                 shape[0]*shape[1] <= 150_000_000 and type(entry.get("sizeMP")) in (float,int)
                 and shape[0]*shape[1]/1_000_000 == entry["sizeMP"], "Invalid native dimensions")
        else:
            need(type(entry.get("sizeMP")) is int and entry["sizeMP"] in (1, 10, 30), "Invalid sample size")
        files = entry.get("files")
        need(isinstance(files, list) and 1 <= len(files) <= 16, "Invalid sample files count")
        for spec in files + [entry[k] for k in ("reference", "database", "median") if k in entry]:
            fields(spec, ("path", "sha256"), "sample file")
            rel = spec.get("path")
            need(isinstance(rel, str) and rel and not rel.startswith(("/", "\\")) and
                 all(x not in rel for x in ("\\", "\0", ":")) and
                 all(part not in ("", ".", "..") for part in rel.split("/")), "Expected relative input path")
            need(HEX.fullmatch(str(spec.get("sha256", ""))), "Invalid sample hash")
        need(len({f["sha256"] for f in files}) == len(files), "Duplicate files in the same series")
        if "regions" in entry:
            regions = entry["regions"]
            need(isinstance(regions, list) and len(regions) == 2, "Two rectangles expected")
            for box in regions:
                coords = {"x0", "y0", "x1", "y1"}
                fields(box, coords, "rectangle")
                need(set(box) == coords and all(type(v) is int and 0 <= v <= 2**31 for v in box.values())
                     and box["x0"] < box["x1"] and box["y0"] < box["y1"], "Invalid rectangle")
        samples[ident] = entry
    import hashlib
    return hashlib.sha256(raw).hexdigest(), samples, parse_refs(doc.get("references", []), samples)


def resolved_inputs(path=None):
    value = path or os.environ.get("SHERLOQ_INPUTS")
    return Path(value).expanduser().resolve(strict=True) if value else None


def normalize(raw, target=None):
    fields(raw, ("schema", "name", "target", "select", "modes", "repeat", "series",
                 "schedule", "limits", "requirements", "overrides", "alternate", "portableControl",
                 "elaPair","rotation","gpuLaunch"), "profile")
    spec = deepcopy(raw)
    need(spec.get("schema") == PROFILE, "Unknown profile schema")
    names([spec.get("name")], "name")
    if target is not None:
        spec["target"] = target
    need(spec.setdefault("target", "chromium") in TARGETS, "Unknown target")
    if "gpuLaunch" in spec:
        need(spec["gpuLaunch"] in ("default","enabled") and
             (spec["gpuLaunch"]=="default" or spec["target"]=="chromium"),
             "The GPU launch experiment is for local Chromium only")
        if spec["gpuLaunch"]=="default":
            del spec["gpuLaunch"]
    names(spec.setdefault("modes", ["auto"]), "modes", MODES)
    number(spec.setdefault("repeat", 1), "repeat", 1, 10000, integer=True)
    need(type(spec.setdefault("alternate", True)) is bool, "Invalid alternate")
    if "portableControl" in spec:
        need(spec["portableControl"] in ("gray", "ycbcr"), "Invalid portableControl")
    need(type(spec.get("elaPair",False)) is bool, "Invalid elaPair switch")
    if "series" in spec:
        seeds = spec["series"]
        need(isinstance(seeds, list) and 2 <= len(seeds) <= 16, "Expected 2..16 seeds")
        for seed in seeds:
            number(seed, "seed", 0, 2**32-1, integer=True)
        need(len(set(seeds)) == len(seeds), "Duplicate seed")
    select = spec.get("select")
    fields(select, (*FILTERS, "samples", "eligibleOnly", "onePerConfig", "batchScenarios", "nativePhotos","nativeAuxiliary",
                    "families", "publicSweep", "representativeDense"), "selection")
    if "representativeDense" in select:
        need(select["representativeDense"] is True and select.get("publicSweep") == "all",
             "The representative preset requires the full catalogue")
    if "publicSweep" in select:
        need(select["publicSweep"] in ("all", *sweeps.PARTS) and
             set(select) <= {"publicSweep","sizes","tiers","eligibleOnly","onePerConfig","kinds","representativeDense"},
             "Use publicSweep only for a broad catalogue selection")
    if "nativeAuxiliary" in select:
        auxiliary=select["nativeAuxiliary"]
        allowed={"database":"noise.prnu-default-1mp","median":"various.median-default-1mp"}
        need(isinstance(auxiliary,dict) and len(auxiliary)==1 and set(auxiliary)<=allowed.keys() and
             select.get("nativePhotos")==[allowed[next(iter(auxiliary))]] and
             isinstance(next(iter(auxiliary.values())),str) and HEX.fullmatch(next(iter(auxiliary.values()))) and
             select.get("samples"),
             "One pinned local attachment and its native tool are required")
    if "rotation" in spec and "families" not in select:
        from .experiments import normalize_catalog
        normalize_catalog(spec)
    if "families" in select:
        from .experiments import normalized
        normalized(spec)
    elif "nativePhotos" in select:
        names(select["nativePhotos"], "native templates")
        need(set(select) <= {"nativePhotos","nativeAuxiliary","samples","eligibleOnly","onePerConfig"} and
             not select.get("onePerConfig") and not spec.get("series") and
             not spec.get("portableControl") and not spec.get("elaPair"), "Native photos require single templates")
    elif "batchScenarios" in select:
        names(select["batchScenarios"], "batch scenarios", BATCH_SCENARIOS)
        need(set(select) <= {"batchScenarios", "eligibleOnly", "onePerConfig"} and
             not select.get("eligibleOnly") and not select.get("onePerConfig") and
             "series" not in spec and not spec.get("overrides") and spec["modes"] == ["cpu"],
             "Batch scenarios run a fixed CPU series")
    else:
        need(any(k in select for k in FILTERS), "Specify a selection, e.g. sizes")
    for option in ("eligibleOnly", "onePerConfig"):
        need(type(select.setdefault(option, False)) is bool, f"Invalid {option}")
    limits = spec.setdefault("limits", {})
    fields(limits, (*LIMITS, "storageRetries"), "limits")
    for k, default in LIMITS.items():
        low = 1 if k in {"caseSeconds", "startupSeconds", "contactSeconds", "attempts"} else 0
        high = {"attempts": 8, "caseSeconds": 2147483}.get(k, 10**8)
        number(limits.setdefault(k, default), k, low, high, integer=True)
    need(limits["contactSeconds"] >= 6, "contactSeconds must exceed the five-second heartbeat")
    if "storageRetries" in limits:
        number(limits["storageRetries"], "storageRetries", 0, 1, integer=True)
        need(limits["storageRetries"] < limits["attempts"], "Storage retry requires a second attempt")
    req = spec.setdefault("requirements", {})
    fields(req, ("axes", "capabilities", *TIME_METRICS, "maxAccountedMiB", "minThreads",
                 "minBufferMiB"), "requirements")
    axes = names(req.setdefault("axes", ["functional", "cleanup"]), "axes", AXES)
    need("functional" in axes, "A functional result is required")
    if "capabilities" in req:
        names(req["capabilities"], "capabilities", CAPABILITIES)
    for k in (*TIME_METRICS, "maxAccountedMiB", "minThreads", "minBufferMiB"):
        if k in req:
            number(req[k], k, 1, 10**10, integer=True)
    for axis, settings in (("performance", TIME_METRICS), ("memory", ("maxAccountedMiB",))):
        applies = any(key in req for key in settings)
        need(axis not in axes or applies, f"{axis} requires a limit")
        if applies and axis not in axes:
            axes.append(axis)
    Calendar(spec.setdefault("schedule", {}))
    return spec


def _bind(row, sample):
    req = set(row.get("requires", []))
    params = deepcopy(row["params"])
    boxes = sample.get("regions")
    if boxes and "paired-regions" in req:
        def polygon(box):
            a, b = box["x0"], box["y0"]
            c, d = box["x1"] - 1, box["y1"] - 1
            return [[a, b], [c, b], [c, d], [a, d]]
        params["regions"] = list(map(polygon, boxes))
    if boxes and "panels" in params and row["operation"] == "m2.forgeryscope":
        params["panels"] = [old[:2] + [box[k] for k in ("x0", "y0", "x1", "y1")]
                            for old, box in zip(params["panels"], boxes)]
    need(row["kind"] != "proxy" or len(sample["files"]) == 1, "A gesture needs one source")
    return dict(row, params=params, sample=sample["id"], fixtureSource="provided",
                inputHashes=[item["sha256"] for item in sample["files"]],
                auxiliaryHashes={k: sample[k]["sha256"] for k in ("reference", "database", "median")
                                 if k in sample}, paired=bool(boxes))


def select_rows(spec, catalog, samples):
    select = spec["select"]
    if "families" in select:
        from .experiments import experiments
        need(not samples, "Rotating experiments have dedicated inputs")
        return experiments(spec,catalog)
    if "rotation" in spec:
        from .experiments import sample_catalog
        return sample_catalog(spec,catalog,samples)
    if "nativePhotos" in select:
        auxiliary=select.get("nativeAuxiliary")
        templates = {r["id"]:r for r in catalog if r["runnable"] and r["kind"]=="analysis"
                     and r["sizeMP"]==1 and (not r.get("requires") or
                         auxiliary and r["requires"]==list(auxiliary) or
                         r["requires"]==["experimental"] and r["config"].startswith("ai.generation."))}
        chosen = names(select.get("samples",list(samples)), "native photos", samples)
        need(chosen and all("native" in samples[s] and len(samples[s]["files"])==1 for s in chosen),
             "Use a native photo manifest or choose native samples")
        rows = []
        for key in names(select["nativePhotos"], "native templates", templates):
            template = templates[key]
            for ident in chosen:
                sample = samples[ident]
                row = dict(template, id=key.removesuffix("-1mp")+"-native",
                           fixture=sample["fixture"], sizeMP=sample["sizeMP"],
                           tier="native", native=sample["native"], template=key)
                row = _bind(row, sample)
                if auxiliary:
                    need(ident.startswith("lab35-") and not row["auxiliaryHashes"],
                         "Local attachments require the controlled panel")
                    row["auxiliaryHashes"]=dict(auxiliary)
                control = photo_control(row["inputHashes"][0], *row["native"])
                if key in ("inspection.histogram-default-1mp", "noise.planes-default-1mp") and control:
                    row["nativeControl"] = dict(control)
                rows.append(row)
        return rows
    if "batchScenarios" in select:
        need(not samples, "Batch scenarios do not accept private samples")
        return [dict(kind="batch", config="batch.resume", operation="batch.resume", fixture="noise-chart",
                     sizeMP=1, series=[112, 113, 114], fixtureSource="synthetic", tier="scenario",
                     params={"tools": ["file.digest", "file.hex"], "scenario": scenario},
                     id=f"batch.resume-{scenario}-1mp", runnable=True, gpu=False, gpuOnly=False)
                for scenario in select["batchScenarios"]]
    rows = catalog
    if select.get("representativeDense"):
        from .experiments import DENSE
        rows = [row for row in rows if row["config"] not in DENSE]
    for criterion, key in FILTERS.items():
        if criterion not in select:
            continue
        values = select[criterion]
        known = {row[key] for row in catalog}
        if key == "sizeMP":
            need(isinstance(values, list) and values and
                 all(type(v) is int and v in known for v in values) and
                 len(set(values)) == len(values), "Invalid sizes")
        else:
            names(values, criterion, known)
        wanted = set(values)
        rows = [r for r in rows if r[key] in wanted]
    need(rows, "No case matches the selection")
    for criterion in ("configurations", "cases", "operations"):
        if criterion in select:
            missing = set(select[criterion]) - {r[FILTERS[criterion]] for r in rows}
            need(not missing, f"Selection removes required {criterion} {sorted(missing)}")
    if select["onePerConfig"]:
        first = {}
        for r in rows:
            group = (r["config"], r["kind"], r["sizeMP"])
            if group not in first or (first[group]["fixtureSource"] == "provided"
                                      and r["fixtureSource"] == "synthetic"):
                first[group] = r
        rows = list(first.values())
    if "cases" in select:
        need(set(select["cases"]) == {r["id"] for r in rows}, "onePerConfig removed an explicit case")
    if "samples" in select or samples:
        explicit = "samples" in select
        chosen = names(select["samples"], "samples", samples) if explicit else list(samples)
        used, expanded = set(), []
        for r in rows:
            before = len(expanded)
            if explicit or r["fixtureSource"] == "provided" or "median" in r.get("requires", []):
                for ident in chosen:
                    sample = samples[ident]
                    if (r["fixture"], r["sizeMP"]) == (sample["fixture"], sample["sizeMP"]):
                        expanded.append(_bind(r, sample))
                        used.add(ident)
            if len(expanded) == before:
                need(not explicit, "A selected case has no matching sample")
                expanded.append(r)
        if explicit:
            need(used == set(chosen), "Unmatched sample(s)")
        rows = expanded
    if "series" in spec:
        need(all(r["kind"] == "analysis" and r["fixtureSource"] == "synthetic" and
                 "sample" not in r and r["fixture"] not in ("aligned-edit", "median-series", "color-chart",
                   "edges", "bit-ramp", "lighting-chart", "frequency-chart", "cfa-chart", "isolated-pixels", "text-edit") for r in rows),
             "Synthetic series only support single-image analysis fixtures")
        rows = [dict(r, series=spec["series"]) for r in rows]
    if spec.get("portableControl"):
        need(all(r["kind"] == "analysis" and r["sizeMP"] == 1 and
                 r["fixtureSource"] == "synthetic" and not r.get("series") and
                 r["config"] in ("file.digest", "file.hex", "metadata.structure", "metadata.location") and
                 r["fixture"] in ("exif-jpeg", "jpeg-edit") for r in rows),
             "Portable controls are reserved for four synthetic 1 MP byte and metadata checks")
        rows = [dict(r, portableControl=True, canvasControl=True, jpegComponents=1 if spec["portableControl"] == "gray" else 3)
                for r in rows]
    if spec.get("elaPair"):
        import re
        need(all(r["kind"]=="analysis" and r["config"]=="ela.classic" and r["fixture"]=="jpeg-edit"
                 and r["fixtureSource"]=="synthetic" and not r.get("series") and
                 re.fullmatch("g(?:20|100)-l[01]-h[01]",r["variant"]) for r in rows),
             "ELA pairs require the individual synthetic histogram cases")
        pairs = Counter((r["variant"][:-1], r["sizeMP"]) for r in rows)
        need(set(pairs.values()) == {2}, "Include both members of each ELA pair")
        rows = [dict(r,elaPair=True) for r in rows]
    return rows


@dataclass(frozen=True)
class Job:
    id: str
    row: dict
    repetition: int
    modes: tuple
    budget: int
    excluded: tuple

    def entry(self):
        return {"id": self.id, "case": self.row["id"], "config": self.row["config"],
                "kind": self.row["kind"], "operation": self.row["operation"],
                "fixture": self.row["fixture"], "sizeMP": self.row["sizeMP"],
                "paramsSha256": sha(self.row["params"]), "sample": self.row.get("sample"),
                "repetition": self.repetition, "modes": list(self.modes), "budget": self.budget,
                "excluded": list(self.excluded)}

    def request(self):
        return {**self.entry(), **{k: self.row[k] for k in (
            "params", "gesture", "tier", "series", "catalogOperation", "fixtureSource", "requires",
            "variant", "inputHashes", "auxiliaryHashes", "runnable", "paired", "expectedReferences", "native", "template",
            "missingReferences", "portableControl", "canvasControl", "jpegComponents", "gpuOnly", "elaPair",
            "experiment","pcaPair","gpuLaunch","nativeControl") if k in self.row}}

    def affinity(self):
        if self.row.get("pcaPair"):
            return ("pca",self.row["variant"].removesuffix("-eq"),self.row["sizeMP"])
        if self.row.get("elaPair"):
            return (self.row["variant"][:-1],self.row["sizeMP"])
        return (self.row["id"],self.row.get("sample"))

    def blocked(self):
        if self.row.get("sweepExclusion"):
            return "SKIPPED", self.row["sweepExclusion"]
        if not self.row["runnable"] or self.row["config"] == "file.similarity":
            return "SKIPPED", "external-only"
        if not self.modes:
            return "UNSUPPORTED", "no-eligible-mode"
        if self.row["fixtureSource"] == "provided" and not self.row.get("sample"):
            return "RESOURCE_MISSING", "sample-required"
        if self.row.get("missingReferences"):
            return "RESOURCE_MISSING", "independent-reference-required"
        req = set(self.row.get("requires", []))
        auxiliary = set(self.row.get("auxiliaryHashes", {}))
        if not (req & {"database", "median"}) <= auxiliary:
            return "RESOURCE_MISSING", "auxiliary-input-required"
        if self.row.get("sample"):
            if "reference" in req and "reference" not in auxiliary:
                return "RESOURCE_MISSING", "reference-required"
            if "paired-regions" in req and not self.row.get("paired"):
                return "RESOURCE_MISSING", "paired-regions-required"
        return None


@dataclass
class Plan:
    header: dict
    jobs: list[Job]

    @property
    def profile(self):
        return self.header["profile"]

    @property
    def fingerprint(self):
        return self.header["id"]

    def split(self, parts):
        number(parts, "shards", 1, len(self.jobs), integer=True)
        # Keep identical comparisons and repetitions on the same worker whenever possible.
        groups = {}
        for job in self.jobs:
            group = job.affinity()
            groups.setdefault(group, []).append(job)
        eligible = sum(any(not j.blocked() for j in g) for g in groups.values())
        need(parts <= max(1, eligible), "More shards than executable case groups")
        def weight(group):
            return sum(j.budget if not j.blocked() else 0 for j in group)
        assignment = {}
        loads = [(0, 0, i) for i in range(parts)]
        import heapq
        for group in sorted(groups.values(), key=lambda g: -weight(g)):
            seconds, count, partition = heapq.heappop(loads)
            assignment.update({j.id: partition for j in group})
            heapq.heappush(loads, (seconds + weight(group), count + len(group), partition))
        result = [[] for _ in loads]
        for j in self.jobs:
            result[assignment[j.id]].append(j)
        return result

    def shard(self, index, total):
        number(index, "shard", 1, total, integer=True)
        groups = self.split(total)
        subset = groups[index-1]
        ids = [[j.id for j in group] for group in groups]
        evidence = [sha([j.request() for j in group]) for group in groups]
        scope = {"index": index, "total": total, "requests": evidence, "slices": [sha(bucket) for bucket in ids],
                 "counts": [len(bucket) for bucket in ids], "jobs": ids[index-1]}
        return subset, scope

    def summary(self, jobs, scope, now):
        limits = self.profile["limits"]
        active = [j for j in jobs if not j.blocked()]
        budget = sum(j.budget for j in active)
        calendar = Calendar(self.profile["schedule"])
        slot = calendar.next(now)
        overhead = limits["startupSeconds"] + limits["reserveSeconds"]
        counts = Counter(j.budget + overhead for j in active)
        windows = {seconds: calendar.next(now, seconds) for seconds in counts}
        first = windows.get(min(counts, default=0))
        admission = {"minimumSeconds": min(counts, default=0),
                     "firstFittingSlot": first.info(now) if first else None,
                     "individuallySchedulable": sum(counts[k] for k, s in windows.items() if s),
                     "noFittingWindow": sum(counts[k] for k, s in windows.items() if not s)}
        return {"schema": "sherloq.plan-summary/1", "plan": self.fingerprint,
                "profile": self.profile["name"], "target": self.profile["target"],
                "shard": [scope["index"], scope["total"]], "fullPlan": len(self.jobs),
                "selected": len(jobs), "caseIds": len({j.row["id"] for j in jobs}),
                "configurations": len({j.row["config"] for j in jobs}),
                "operations": len({j.row["operation"] for j in jobs}),
                "kinds": dict(Counter(j.row["kind"] for j in jobs)),
                "bySizeMP": dict(Counter(str(j.row["sizeMP"]) for j in jobs)),
                "knownBlockers": dict(Counter(j.blocked()[1] for j in jobs if j.blocked())),
                "plannedForWorker": len(active),
                "requestedModes": dict(Counter(m for j in active for m in j.modes)),
                "omittedModes": dict(Counter(m for j in jobs for m in j.excluded)),
                "maxComputeSeconds": budget, "maxCaseSeconds": max((j.budget for j in active), default=0),
                "reserveSeconds": limits["reserveSeconds"], "slot": slot.info(now) if slot else None,
                "admission": admission,
                "inputManifest": self.header["inputs"], "inventory": self.header["inventory"],
                "requirements": self.profile["requirements"]}


def compile_plan(raw, target=None, input_path=None, *, source=None, catalog=None, inventory=None):
    if isinstance(raw,dict) and raw.get("schema")=="sherloq.replay/1":
        from .replay import rebuild
        return rebuild(raw,target,input_path,source=source,catalog=catalog,inventory=inventory)
    if catalog is None or inventory is None:
        from plans import catalog as module
        catalog, inventory = module.cases(), module.inventory()
    spec = normalize(raw, target)
    manifest, samples, refs = inputs_index(input_path)
    rows = select_rows(spec, catalog, samples)
    if spec["select"].get("publicSweep"):
        rows = sweeps.select(rows, spec)
    if spec.get("gpuLaunch"):
        rows=[dict(row,gpuLaunch=spec["gpuLaunch"]) for row in rows]
    rows = [bind_refs(r, refs, "reference" in spec["requirements"]["axes"]) for r in rows]
    limits = spec["limits"]
    overrides = spec.get("overrides", {})
    fields(overrides, {row["config"] for row in rows}, "configuration overrides")
    for value in overrides.values():
        fields(value, ("caseSeconds", "modes"), "override")
        if "caseSeconds" in value:
            number(value["caseSeconds"], "caseSeconds", 1, 2147483, integer=True)
        if "modes" in value:
            names(value["modes"], "modes", MODES)
    header = dict(schema="sherloq.plan/1", profile=spec, inputs=manifest,
                  harness=source or source_signature(), inventory=inventory["counts"],
                  build=inventory["identity"], rowsSha256=sha(rows),
                  total=len(rows) * spec["repeat"])
    need(header["total"] <= 100000, "Split a plan above 100,000 jobs into smaller profiles")
    header["id"] = sha(header)
    jobs = []
    for row in rows:
        override = overrides.get(row["config"], {})
        budget = override.get("caseSeconds", limits["caseSeconds"])
        modes = tuple(override.get("modes", spec["modes"]))
        excluded = ()
        if row["kind"] in ("studio","views"):
            excluded = tuple(m for m in modes if m!="auto")
            modes = ("auto",)
        if row["operation"] in AUTO_WEBGPU:
            # Auto already invokes the same WebGPU implementation. Avoid
            # repeating it in a coverage pass, but allow a forced GPU trial.
            accepted = {"auto", "webgpu", "accelerated"}
            if spec["select"]["eligibleOnly"] and "auto" in modes:
                accepted = {"auto"}
            excluded = tuple(m for m in modes if m not in accepted)
            modes = tuple(m for m in modes if m in accepted)
        elif spec["select"]["eligibleOnly"]:
            def eligible(m):
                if row["kind"] == "proxy":
                    return m == "auto"
                if row["gpuOnly"]:
                    # Here even Auto is hard-wired to the WebGPU product recipe.
                    return m != "cpu" and not (m == "auto" and "accelerated" in modes)
                return m in ("cpu", "auto") or row["gpu"]
            excluded = tuple(m for m in modes if not eligible(m))
            modes = tuple(m for m in modes if eligible(m))
        for repetition in range(1, spec["repeat"]+1):
            order = modes[::-1] if spec["alternate"] and repetition % 2 == 0 else modes
            ident = sha([header["id"], row["id"], row.get("sample"), repetition])
            job = Job(ident, row, repetition, order, budget, excluded)
            if not job.blocked():
                if "differential" in spec["requirements"]["axes"]:
                    need(len(order) >= 2, "Differential profiles need at least two modes per case")
                for limit in ("sessionSeconds", "stopAfterSeconds"):
                    need(not limits[limit] or limits[limit] > budget + limits["reserveSeconds"]
                         + limits["startupSeconds"], f"{limit} cannot fit {row['id']} with startup and reserve")
            jobs.append(job)
    need(len({j.id for j in jobs}) == len(jobs), "Duplicate jobs")
    return Plan(header, jobs)
