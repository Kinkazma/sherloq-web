"""Reconcile a recorded photo panel with a sparse source tree, without staging or running it."""
from __future__ import annotations

import argparse
from dataclasses import dataclass
import sys

from ci import restore
from lab.codec import HEX, ROOT, Invalid, encode, file_sha, load, need, number, sha
from resources.assets import Assets, roots, runner_digest
from . import panel, peak
from .stock import assets_volume, compact_index, read_index, volume


@dataclass(frozen=True)
class Paths:
    names: set
    deferred: dict


def _read(directory):
    path = directory / "panel.json"
    need(not path.is_symlink() and path.is_file() and path.stat().st_size <= 4 * 1024**2,
         "Expected a small local panel record")
    record = load(path)
    summary = panel.review(directory)  # Recompute the plan, diagnostics, journal, costs and statuses.
    need(record["summary"] == summary and encode(load(path)) == encode(record),
         "The panel changed during review")
    need(summary["identicalResultsAndFiles"], "The two passes do not establish the same selection")
    return record


def _contracts(record, assets):
    """Bind the unabridged identities and ordered blocks once, across all fractions."""
    trace = record["trace"]
    need(assets.build["version"] == "0.36" and trace["build"] == assets.build["sha256"]
         and compact_index(trace, assets) == record["index"], "Different engine or sizes")
    cfg = assets.metadata("integrated-config.json")
    need((cfg["engineVersion"], cfg["engineCommit"], cfg["runtimeSourceIncrementSha256"]) ==
         tuple(assets.build[k] for k in ("engineVersion", "engineCommit", "increment")),
         "Different integrated engine")
    sizes = read_index(trace, assets.dependency, record["index"])
    need(set(sizes) - assets.files.keys() == trace["external"].keys()
         and assets.deferred(sizes) == trace["deferred"], "Incorrect source or chunk classification")
    need({"dependency-config.json", assets.manifest_name, "integrated-config.json", "app.html"}
         <= set(trace["common"]), "Missing startup files")
    contracts = {}
    for name, (size, chunks) in sizes.items():
        restore.exact_name(name)
        if name in assets.files:
            spec = assets.files[name]
            need(not spec.get("localOnly") and spec["size"] == size and
                 (name in assets.local) == (not chunks), "Forbidden or unresolved source")
            digest = spec["sha256"]
        else:
            digest = trace["external"][name][1]
        need(HEX.fullmatch(digest) and assets.keys.get(name, digest) == digest, "Invalid source identity")
        contracts[name] = (size, digest, chunks)
    return sizes, contracts


def _selection(names, trace, sizes, unit):
    spec = Paths(names, {k: v for k, v in trace["deferred"].items() if k in names})
    patterns = restore.patterns(spec)
    amounts = assets_volume(names, sizes, unit)
    need(len(patterns) == len(restore.NPM) + sum(amounts[k]["files"] for k in ("sources", "chunks")),
         "Duplicate or missing public paths")
    return patterns, amounts


class _Discard:
    """Give the existing chunk verifier a counting stream. No restored bytes are kept."""
    count = 0

    def write(self, data):
        self.count += len(data)
        return len(data)

    def tell(self):
        return self.count


def _inspect(root, patterns, names, contracts, external, unit):
    """Read precisely the requested direct sources and blocks. Never prefer an unlisted full file."""
    paths = {}
    for pattern in patterns:
        relative = pattern[1:]
        path = restore.source(root, relative)
        if relative.startswith(restore.CHUNKS + "/"):
            kind = "chunk"
        elif relative.removeprefix(restore.WEB + "/") in external:
            kind = "outside-manifest source"
        else:
            kind = "source"
        need(path, "Missing " + kind + " " + relative)
        paths[relative] = path
    for name in sorted(names):
        size, digest, chunks = contracts[name]
        parts = tuple((paths[restore.chunk_name(key)], n, key) for key, n in chunks)
        if not parts:
            parts = ((paths[restore.WEB + "/" + name], size, digest),)
        restore.assemble(_Discard(), restore.File(name, size, digest, parts, bool(chunks)))
    npm = [paths[p].stat().st_size for p in restore.NPM]
    need(all(npm), "Empty package file")
    return dict(status="verified-engine-bytes", files=len(names), packageFiles=volume(npm, unit),
                packageCheck="presence-and-length-only")


def _cost(disk, item, extra, packages, current):
    # Keep the original estimate. Only raise a package allowance if the files need more.
    config = disk["allowances"]
    costs = dict(config["additionalBytes"])
    costs["packageFiles"] = max(costs["packageFiles"] or 0, packages)
    costs["observationTransient"] = (costs["observationTransient"] or 0) + extra
    estimate = peak(dict(config, additionalBytes=costs), "chromium", item["jobs"], item["resources"],
                    disk["photoPack"], disk["runnerFloorBytes"])
    margin = disk["effectiveBytes"] - estimate["requiredBytes"]
    unknown = config["unknown"] or item["resources"]["gaps"] or disk["blocked"] or not current
    decision = "over-budget" if margin < 0 else "unknown" if unknown else "within-model"
    run_margin = margin + estimate["peakBytes"] - estimate["phaseAllocatedBytes"]["run"]
    return dict(decision=decision, headroomBytes=margin, runHeadroomBytes=run_margin, **estimate)


def review(directory, *, shard=None, checkout=None, extra_run_bytes=0):
    """Return a short deterministic report and exact, unmaterialized sparse patterns."""
    number(extra_run_bytes, "extra-run-bytes", 0, 10**15, integer=True)
    record = _read(directory)
    disk, trace, summary = record["disk"], record["trace"], record["summary"]
    count = summary["fractions"]
    need(shard is None or shard[1] == count and 1 <= shard[0] <= count, "Unobserved fraction")
    unit = disk["allowances"]["blockBytes"] or 1
    if checkout is None:
        assets = Assets(roots())
    else:
        need(checkout.is_dir() and not checkout.is_symlink(), "Expected an unpacked local source tree")
        checkout = checkout.resolve(strict=True)
        for key in ("dependency-config.json", "integrated-config.json",
                    "dependency-manifest-" + record["index"]["dependency"] + ".json"):
            need(restore.source(checkout, restore.WEB + "/" + key), "Missing product metadata")
        assets = Assets((checkout / restore.WEB,))
    sizes, contracts = _contracts(record, assets)
    current = trace["runner"] == runner_digest() and trace["observer"] == file_sha(ROOT / "resources/access.mjs")
    groups = [set(trace["common"]).union(trace["cases"][str(i)]["additional"]) for i in range(1, count+1)]
    need(set.intersection(*groups) == set(trace["common"]) and set.union(*groups) == sizes.keys(),
         "Incorrect shared file set")
    indices = [shard[0]-1] if shard else range(count)
    union = set().union(*(groups[i] for i in indices))
    patterns, distinct = _selection(union, trace, sizes, unit)
    check = _inspect(checkout, patterns, union, contracts, trace["external"], unit) if checkout else {
        "status": "not-supplied"}
    packages = check.get("packageFiles", {}).get("allocatedBytes", 0)
    fractions = []
    for i in indices:
        names, item = groups[i], disk["fractions"][i]
        expected = item["resources"]
        paths, amounts = (patterns, distinct) if names == union else _selection(names, trace, sizes, unit)
        need(expected["pathsSha256"] == sha(sorted(names)) and
             expected["outsideManifest"] == len(names & trace["external"].keys()) and
             all(amounts[k] == expected[k] for k in amounts), "Resource footprint differs from the trial")
        observed = record["fractions"][i]["observed"]
        issues = [{k: row[k] for k in ("task", "method", "status", "decoding", "scientific")}
                  for row in observed["rows"] if row["status"] != "PASSED"]
        fractions.append(dict(shard=item["shard"], requests=item["requestsSha256"],
                              statuses=observed["statuses"], issues=issues, patterns=len(paths),
                              patternsSha256=sha(paths), outsideManifest=expected["outsideManifest"],
                              contractsSha256=sha({name: contracts[name] for name in names}),
                              resources=amounts, **_cost(disk, item, extra_run_bytes, packages, current)))
    decisions = {f["decision"] for f in fractions}
    decision = next(k for k in ("over-budget", "unknown", "within-model") if k in decisions)
    repeated = {k: sum(f["resources"][k]["bytes"] for f in fractions) - distinct[k]["bytes"]
                for k in distinct}
    result = dict(schema="sherloq.panel-recipe/1", trial=record["sha256"], panel=summary,
                  browserScriptsCurrent=current, checkout=check, fractions=fractions,
                  distinct=dict(patterns=len(patterns), patternsSha256=sha(patterns), **distinct),
                  repeatedBytesAcrossIndependentJobs=repeated, extraRunBytes=extra_run_bytes,
                  budgetBytes=disk["budgetBytes"], effectiveBytes=disk["effectiveBytes"],
                  photoPack=disk["photoPack"], assumptions=disk["allowances"], decision=decision,
                  highestRequiredBytes=max(f["requiredBytes"] for f in fractions),
                  peakMeasured=False, publicReconstructionVerified=False,
                  exitCode=2 if summary["exitCode"] == 2 or decision == "over-budget" else
                  3 if summary["exitCode"] == 3 or decision == "unknown" else 0)
    return dict(result, sha256=sha(result)), patterns


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("panel", type=restore.local_path)
    parser.add_argument("--shard", type=restore.fraction)
    parser.add_argument("--patterns", action="store_true")
    parser.add_argument("--checkout", type=restore.local_path)
    parser.add_argument("--extra-run-bytes", type=int, default=0)
    args = parser.parse_args(argv)
    try:
        need(not args.patterns or args.shard and not args.extra_run_bytes and not args.checkout,
             "List patterns only for one observed --shard without simulation or checkout")
        result, patterns = review(args.panel, shard=args.shard, checkout=args.checkout,
                                  extra_run_bytes=args.extra_run_bytes)
        if args.patterns:
            print("\n".join(patterns))
            return 0
        print(encode(result).decode())
        return result["exitCode"]
    except (OSError, ValueError, TypeError, KeyError, AttributeError, IndexError, RuntimeError, panel.Fault) as exc:
        print(str(exc) if isinstance(exc, Invalid) else type(exc).__name__, file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
