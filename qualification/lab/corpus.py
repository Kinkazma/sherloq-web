"""Local, read-only corpus admission. No image decoding or sample identifiers in reports."""
from __future__ import annotations

from collections import Counter, defaultdict
from hashlib import sha256
from pathlib import Path
import re
import stat

from .codec import HEX, Invalid, decode, need, number, sha


SCHEMA = "sherloq.corpus/1"
PROVENANCE = "sherloq.provenance/1"
ROLES = ("exploration", "selection", "calibration", "validation", "regression")
LABELS = ("positive", "negative", "technical", "unknown")
AUX = ("reference", "database", "median")
# Matches browser/server.mjs, including exclusions for SVG and hidden paths.
PHOTO = frozenset("jpg jpeg png webp avif tiff tif bmp gif heic jxl jp2".split())
OTHER = frozenset("json bin model h5 hdf5 npz".split())


def _json(path):
    try:
        path = Path(path).resolve(strict=True)
        need(path.is_file() and path.stat().st_size <= 16 * 1024**2, "Invalid corpus document")
        raw = path.read_bytes()
        return path.parent, sha256(raw).hexdigest(), decode(raw.decode("utf-8"))
    except (OSError, RuntimeError, ValueError):
        raise Invalid("Cannot read the local corpus document") from None


def _hash(value):
    return isinstance(value, str) and HEX.fullmatch(value) is not None


def _legal(path, role, digest):
    allowed = PHOTO if role in ("input", "reference") else {"png"} if role == "png-exact" else OTHER
    return (_hash(digest) and isinstance(path, str) and not re.search(r"[\\:\x00-\x1f]", path)
            and all(part and not part.startswith(".") for part in path.split("/"))
            and Path(path).suffix.lower()[1:] in allowed)


def _measure(root, relative):
    """Hash a regular file in place, without mapping it or following links outside the corpus."""
    path = root
    try:
        for component in relative.split("/"):
            path = path / component
            info = path.lstat()
            if stat.S_ISLNK(info.st_mode) or getattr(info, "st_file_attributes", 0) & 0x400:
                return "linked-input", 0, None
        if not stat.S_ISREG(info.st_mode):
            return "not-regular", 0, None
        if not info.st_size:
            return "empty-file", 0, None
        digest = sha256()
        size = 0
        with path.open("rb") as stream:
            for block in iter(lambda: stream.read(1024**2), b""):
                digest.update(block)
                size += len(block)
                if size > info.st_size:
                    return "changed-file", size, None
        after = path.lstat()
        if (size != info.st_size or after.st_size != size or after.st_mtime_ns != info.st_mtime_ns
                or (after.st_dev, after.st_ino) != (info.st_dev, info.st_ino)):
            return "changed-file", size, None
        return None, size, digest.hexdigest()
    except (FileNotFoundError, NotADirectoryError):
        return "missing-file", 0, None
    except (ValueError, OSError):
        return "unreadable-file", 0, None


def _provenance(path, manifest, entries):
    """Check all declared primary positions, even those outside this profile's selection."""
    if path is None:
        return {"separation": "not-supplied", "sha256": None, "issues": {}}, {}
    _, digest, doc = _json(path)
    need(manifest and isinstance(doc, dict) and set(doc) == {"schema", "manifestSha256", "items"}
         and doc["schema"] == PROVENANCE and doc["manifestSha256"] == manifest
         and isinstance(doc["items"], list) and doc["items"], "Unbound corpus provenance")
    keys = {"sampleIndex", "fileIndex", "sha256", "origins", "role", "label",
            "width", "height", "bitDepth", "evidenceSha256"}
    index = {}
    roles, labels, depths, problems = Counter(), Counter(), Counter(), Counter()
    roots = defaultdict(set)
    by_role = defaultdict(set)
    by_content = {}

    def identities(item):
        linked = {item["sha256"], *item["origins"]}
        entry = entries[item["sampleIndex"]]
        if "reference" in entry:
            linked.add(entry["reference"]["sha256"])
        return linked

    for item in doc["items"]:
        need(isinstance(item, dict) and (set(item) == keys or set(item) == keys | {"annotationSha256"}),
             "Invalid provenance fields")
        i = number(item["sampleIndex"], "sample index", 0, len(entries)-1, integer=True)
        entry = entries[i]
        j = number(item["fileIndex"], "file index", 0, len(entry["files"])-1, integer=True)
        h, origins, role, label = (item[k] for k in ("sha256", "origins", "role", "label"))
        need((i, j) not in index and _hash(h) and h == entry["files"][j]["sha256"],
             "Duplicate or unbound provenance position")
        need(role in ROLES and label in LABELS and isinstance(origins, list) and
             1 <= len(origins) <= 64 and all(map(_hash, origins)) and len(set(origins)) == len(origins),
             "Invalid provenance role, label or origins")
        need(_hash(item["evidenceSha256"]) and item["evidenceSha256"] != h
             and ("annotationSha256" not in item or _hash(item["annotationSha256"])),
             "Invalid provenance evidence")
        width, height = (number(item[k], k, 1, 10**8, integer=True) for k in ("width", "height"))
        depth = number(item["bitDepth"], "bit depth", 1, 64, integer=True)
        if width*height/10**6 != entry["sizeMP"] or entry.get("native", [width,height]) != [width,height]:
            problems["declared-size-mismatch"] += 1
        if any(r["x1"] > width or r["y1"] > height for r in entry.get("regions", [])):
            problems["regions-outside-declared-frame"] += 1
        identity = (width, height, depth, tuple(sorted(origins)))
        if by_content.setdefault(h, identity) != identity:
            problems["conflicting-file-identity"] += 1
        index[i, j] = item
        roles[role] += 1
        labels[label] += 1
        depths[str(depth)] += 1
        roots[role].update(origins)
        # A crop may name another position's encoded file as its origin.
        by_role[role].update(identities(item))
    missing = sum(len(e["files"]) for e in entries) - len(index)
    if missing:
        problems["undocumented-input"] = missing
    validation = by_role["validation"]
    other = set().union(*(s for k, s in by_role.items() if k != "validation"))
    repeated = validation & other
    affected = sorted(key for key, item in index.items() if not repeated.isdisjoint(identities(item))) if repeated else []
    if repeated:
        problems["validation-overlap"] = len(repeated)
    separation = ("overlap" if repeated else "incomplete" if problems else
                  "no-validation" if not validation else "validation-only" if not other else
                  "disjoint-declarations")
    return {"sha256": digest, "separation": separation, "issues": dict(problems),
            "positions": len(index), "uniqueContents": len(by_content), "roles": dict(roles),
            "labels": dict(labels), "bitDepths": dict(depths),
            "origins": len(set().union(*roots.values())),
            "originsByRole": {k: len(v) for k, v in roots.items()},
            "overlapByRole": {k: len(v & validation) for k, v in by_role.items() if k != "validation"},
            "overlapPositions": len(affected),
            "overlapExamples": [{"sampleIndex": i, "fileIndex": j} for i, j in affected[:16]],
            "evidenceContentsVerified": False}, index


class _Files:
    """Read each selected address once, check each declared binding separately."""
    def __init__(self, root):
        self.root = root
        self.cache = {}
        self.verified = set()
        self.failed = set()
        self.bindings = Counter()
        self.formats = Counter()
        self.issues = []
        self.entries = []

    def check(self, selected, role, path, digest, **position):
        error = None
        if not _legal(path, role, digest):
            error = "manifest-entry-refused"
        elif not selected:
            return None
        else:
            if path not in self.cache:
                self.cache[path] = _measure(self.root, path)
            error, size, observed = self.cache[path]
            if not error and observed != digest:
                error = "digest-mismatch"
            if not error:
                self.verified.add(path)
                self.entries.append((role, digest, size))
                if role == "input":
                    self.formats[Path(path).suffix.lower()[1:]] += 1
        if selected:
            self.bindings[role] += 1
        if error:
            self.issues.append({"role": role, "error": error, **position})
            if selected:
                self.failed.add(path)
        return error

    def report(self):
        return dict(checkedPaths=len(self.cache), verifiedPaths=len(self.verified - self.failed),
                    verifiedBindings=len(self.entries),
                    readBytes=sum(size for _, size, _ in self.cache.values()),
                    verifiedBindingsSha256=sha(self.entries),
                    verifiedContents=len({h for _, h, _ in self.entries}),
                    verifiedInputs=len({h for k, h, _ in self.entries if k == "input"}),
                    bindings=dict(self.bindings), inputFormats=dict(self.formats), issues=self.issues)


class _Group:
    def __init__(self):
        self.cases, self.configs, self.inputs, self.origins = set(), set(), set(), set()
        self.roles, self.labels = defaultdict(set), defaultdict(set)
        self.sources, self.needs, self.blockers = Counter(), Counter(), Counter()
        self.selected = self.admitted = self.excluded = self.bindings = self.positions = 0
        self.fixtures = set()
        self.positive = set()

    def add(self, row, count, source, needs, blockers, docs):
        self.selected += count
        self.bindings += 1
        self.cases.add(row["id"])
        self.configs.add(row["config"])
        self.fixtures.add(row["fixture"])
        self.sources[source] += count
        for key in needs:
            self.needs[key] += count
        for key in blockers:
            self.blockers[key] += count
        if source == "external":
            self.excluded += count
        elif not blockers:
            self.admitted += count
            slots = len(row.get("inputHashes") or row.get("series") or ())
            self.positions += count * (slots or (3 if row["fixture"] == "median-series" else 1))
            self.inputs.update(row.get("inputHashes", []))
            for item in docs:
                self.origins.update(item["origins"])
                self.roles[item["role"]].add(item["sha256"])
                self.labels[item["label"]].add(item["sha256"])
                if item["label"] == "positive" and "annotationSha256" in item:
                    self.positive.add(item["sha256"])

    def report(self):
        return dict(selected=self.selected, bindings=self.bindings, cases=len(self.cases),
                    configurations=len(self.configs), admitted=self.admitted, excluded=self.excluded,
                    blocked=self.selected-self.admitted-self.excluded, sources=dict(self.sources),
                    requirements=dict(self.needs), blockers=dict(self.blockers), admittedInputPositions=self.positions,
                    distinctAdmittedInputs=len(self.inputs), declaredOrigins=len(self.origins),
                    roles={k: len(v) for k, v in self.roles.items()},
                    labels={k: len(v) for k, v in self.labels.items()}, annotatedPositives=len(self.positive))


def _family(operation):
    parts = operation.split(".")
    if parts[0] == "ai" or operation.startswith("tampering.copyMove."):
        return ".".join(parts[:2])
    return parts[0]


def _requirements(job, reference_axis):
    row = job.row
    needs = set(row.get("requires", [])) & {*AUX, "paired-regions"}
    errors = set()
    blocked = job.blocked()
    if blocked and blocked[0] == "SKIPPED":
        return "external", set(), {"external-only"}
    if blocked and blocked[0] == "UNSUPPORTED":
        errors.add(blocked[1])
    synthetic = row["fixtureSource"] == "synthetic"
    source = "synthetic" if synthetic else "provided" if row.get("sample") else "missing"
    needs.add("synthetic" if synthetic else "sample")
    if source == "missing":
        errors.add("sample-required")
    for role in needs & set(AUX):
        if role not in row.get("auxiliaryHashes", {}) and not (
                role == "reference" and synthetic and row["fixture"] == "aligned-edit"):
            errors.add(role + "-required")
    if "paired-regions" in needs and not (row.get("paired") or synthetic):
        errors.add("paired-regions-required")
    if reference_axis or row.get("expectedReferences"):
        needs.add("png-exact")
    if source == "provided":
        supplied = row["auxiliaryHashes"]
        auxiliary = next((supplied[k] for k in AUX if k in supplied), None)
        if any(s["contract"]["auxiliarySha256"] != auxiliary for s in row.get("expectedReferences", [])):
            errors.add("reference-auxiliary-mismatch")
    if row.get("missingReferences"):
        errors.add("independent-reference-required")
    if blocked and not errors:
        errors.add(blocked[1])
    return source, needs, errors


def audit(plan, inputs=None, *, provenance=None):
    """Audit the compiled selection. Deliberately never call a browser or release path data."""
    if inputs is None:
        root, digest, doc = None, None, {"samples": []}
    else:
        root, digest, doc = _json(inputs)
    need(digest == plan.header["inputs"], "Input manifest differs from the compiled plan")
    entries = doc["samples"]
    provenance_report, records = _provenance(provenance, digest, entries)
    groups = {}
    selected, slots = set(), set()
    for job in plan.jobs:
        row = job.row
        key = (row["id"], row.get("sample"))
        if key in groups:
            groups[key][1] += 1
            continue
        groups[key] = [job, 1]
        if row["runnable"]:
            if key[1]:
                selected.add(key[1])
            slots.update((*key, r["inputIndex"], r["exportIndex"]) for r in row.get("expectedReferences", []))
    files = _Files(root)
    problems, docs = defaultdict(set), defaultdict(list)
    controls = defaultdict(lambda: defaultdict(set))
    for i, sample in enumerate(entries):
        key = sample["id"]
        for j, spec in enumerate(sample["files"]):
            if files.check(key in selected, "input", spec["path"], spec["sha256"], sampleIndex=i, fileIndex=j):
                problems[key].add("invalid-input")
            elif key in selected and sample["fixture"] in ("photo", "generated"):
                controls[spec["sha256"]][sample["fixture"]].add(key)
            if (i, j) in records:
                docs[key].append(records[i, j])
        for role in AUX:
            if role in sample:
                spec = sample[role]
                if files.check(key in selected, role, spec["path"], spec["sha256"], sampleIndex=i):
                    problems[key].add("invalid-" + role)
    for assignments in controls.values():
        if len(assignments) > 1:
            for key in set().union(*assignments.values()):
                problems[key].add("authentic-generated-conflict")
    for i, ref in enumerate(doc.get("references", [])):
        key = (ref["case"], ref.get("sample"))
        used = (*key, ref["inputIndex"], ref["exportIndex"]) in slots
        if files.check(used, "png-exact", ref["path"], ref["contract"]["referenceSha256"], referenceIndex=i):
            problems[key].add("invalid-independent-reference")
    # The worker validates the full manifest at startup, even when a profile uses a subset.
    invalid = any(issue["error"] == "manifest-entry-refused" for issue in files.issues)
    summary, families, fixtures = _Group(), defaultdict(_Group), defaultdict(_Group)
    reference_axis = "reference" in plan.profile["requirements"]["axes"]
    sample_problems = defaultdict(set)
    for key, (job, count) in groups.items():
        row = job.row
        source, needs, blockers = _requirements(job, reference_axis)
        if source != "external":
            blockers.update(problems.get(key[1], ()))
            blockers.update(problems.get(key, ()))
            if key[1] and blockers:
                sample_problems[key[1]].update(blockers)
            if invalid:
                blockers.add("manifest-entry-refused")
        family, fixture, size = _family(row["operation"]), row["fixture"], row["sizeMP"]
        for group in (summary, families[family, size], fixtures[fixture, size]):
            group.add(row, count, source, needs, blockers, docs.get(key[1], ()))

    def rows(groups, field):
        return [{field: name, "sizeMP": size, **obj.report(),
                 **({"fixtures": sorted(obj.fixtures)} if field == "family" else {})}
                for (name, size), obj in sorted(groups.items())]

    status = summary.report()
    status.update(selectedSamples=len(selected), unusedSamples=len(entries)-len(selected),
                  selectedReferences=len(slots), unusedReferences=len(doc.get("references", []))-len(slots))
    usable = status["admitted"] and not status["blocked"] and not provenance_report["issues"]
    status.update(exitCode=0 if usable else 2, provenanceIssues=provenance_report["issues"],
                  separation=provenance_report["separation"])
    report = dict(schema=SCHEMA, plan=plan.fingerprint, manifestSha256=digest, summary=status,
                  families=rows(families, "family"), fixtures=rows(fixtures, "fixture"),
                  sampleBlockers=[{"sampleIndex": i, "blockers": sorted(sample_problems[e["id"]])}
                                  for i, e in enumerate(entries) if e["id"] in sample_problems],
                  files=files.report(), provenance=provenance_report, exitCode=status["exitCode"],
                  decoded=False, productOperationsExecuted=0)
    report["sha256"] = sha(report)
    return report
