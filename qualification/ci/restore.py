"""List or stage the verified SHERLOQ Web 0.35 assets for a fixed CPU role."""
from __future__ import annotations

import argparse
from dataclasses import dataclass
import hashlib
import os
from pathlib import Path
import re
import shutil
import stat
import sys

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from bench import fraction
from ci.roles import PHOTOS, ROLES, SMOKE, inputs, labels
from lab.codec import HEX, ROOT, Invalid, encode, load, need, sha
from lab.plan import compile_plan
from resources.admission import audit, observed_names, restore_plan
from resources.assets import Assets, receipt, relative_name

WEB = "web/wordpress/sherloq-browser/assets"
CHUNKS = "web-assets/chunks"
NPM = ("web/engine-source/package.json", "web/engine-source/package-lock.json")


def local_path(value):
    need(value and "://" not in value and not value.startswith(("//", "\\\\")),
         "A local filesystem path is required")
    return Path(value)


def exact_name(name):
    relative_name(name)
    need(re.fullmatch(r"[a-zA-Z0-9._/-]+", name), "Unexpected sparse pattern syntax")
    return name


def chunk_name(digest):
    need(HEX.fullmatch(digest), "Invalid chunk identity")
    return f"{CHUNKS}/{digest}.bin"


@dataclass(frozen=True)
class Selection:
    jobs: list
    trace: dict
    build: dict
    names: set
    deferred: dict
    shard: tuple
    profile: str = SMOKE


def selection(shard, profile=SMOKE):
    manifest = inputs(profile)
    plan = compile_plan(load(ROOT / "profiles" / (profile + ".json")), input_path=manifest)
    labels(plan)
    need(plan.profile["name"] == profile, "Wrong CI profile")
    jobs, _ = plan.shard(*shard)
    trace = receipt()
    build = plan.header["build"]
    need(build["version"] == "0.35" and trace["build"] == build["sha256"],
         "Expected the approved 0.35 catalogue")
    names = observed_names(trace, jobs, plan.profile["target"])
    need(names and all(not job.blocked() for job in jobs), "No matching resource trace")
    for name in names:
        exact_name(name)
    deferred = restore_plan(trace, names, build["dependency"])["deferred"]
    return Selection(jobs, trace, build, names, deferred, shard, profile)


def patterns(selected):
    # The runner's files and the product's assets live in separate checkouts.
    files = set(NPM)
    for name in selected.names - selected.deferred.keys():
        files.add(WEB + "/" + exact_name(name))
    for spec in selected.deferred.values():
        files.update(chunk_name(digest) for digest, _ in spec["chunks"])
    return sorted("/" + path for path in files)


def source(root, relative):
    """No links, junctions or special files inside the source checkout."""
    # Validate product names relative to the assets root, as the browser does.
    # Only unified-engine/.build/ has an authorised hidden component. Still
    # examine *every* ancestor, including the fixed web prefix, for links.
    exact_name(relative.removeprefix(WEB + "/"))
    path = root
    for part in relative.split("/"):
        path = path / part
        try:
            flags = path.lstat()
        except FileNotFoundError:
            return None
        need(not stat.S_ISLNK(flags.st_mode) and not (
            getattr(flags, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT),
            "Refusing linked source " + relative)
    need(stat.S_ISREG(flags.st_mode), "Expected a regular source file " + relative)
    return path


def expected_assets(root, selected):
    build = selected.build
    for name in ("dependency-config.json", "dependency-manifest-" + build["dependency"] + ".json",
                 "integrated-config.json", "app.html"):
        need(name in selected.names and source(root, WEB + "/" + name), "Missing 0.35 source " + name)
    assets = Assets((root / WEB,))
    cfg = assets.metadata("integrated-config.json")
    need(assets.build == build and cfg["engineVersion"] == build["engineVersion"] and
         cfg["engineCommit"] == build["engineCommit"] and
         cfg["runtimeSourceIncrementSha256"] == build["increment"], "Engine identity mismatch")
    need(assets.deferred(selected.names) == selected.deferred, "Mismatched chunk assignments")
    external = selected.trace["external"]
    for name in sorted(selected.names):
        if name in assets.files:
            spec = assets.files[name]
            need(not spec.get("localOnly") and name not in external, "Forbidden resource " + name)
            size, digest = spec["size"], spec["sha256"]
        else:
            need(name in external, "Unidentified source " + name)
            size, digest = external[name]
        need(type(size) is int and size > 0 and HEX.fullmatch(digest)
             and digest == assets.keys.get(name, digest), "Conflicting file identity " + name)
        yield name, size, digest


@dataclass(frozen=True)
class File:
    name: str
    size: int
    digest: str
    parts: tuple
    from_chunks: bool


def resolve_file(root, name, size, digest, deferred):
    direct = source(root, WEB + "/" + name)
    if direct is not None:
        # Never hide a stale source behind a matching set of chunks.
        return File(name, size, digest, ((direct, size, digest),), False)
    need(name in deferred, "Missing application source " + name)
    parts = []
    for key, count in deferred[name]["chunks"]:
        part = source(root, chunk_name(key))
        need(part, "Missing chunk " + key + " for " + name)
        parts.append((part, count, key))
    need(parts and sum(count for _, count, _ in parts) == size, "Incomplete chunk map for " + name)
    return File(name, size, digest, tuple(parts), True)


def assemble(stream, file):
    combined = hashlib.sha256()
    for path, size, expected in file.parts:
        piece = hashlib.sha256()
        with path.open("rb") as reader:
            need(os.fstat(reader.fileno()).st_size == size, "Unexpected input length for " + file.name)
            remaining = size
            while remaining:
                data = reader.read(min(remaining, 1024**2))
                need(data and stream.write(data) == len(data), "Incomplete write for " + file.name)
                piece.update(data)
                combined.update(data)
                remaining -= len(data)
            need(not reader.read(1), "Source changed while reading " + file.name)
        need(piece.hexdigest() == expected, "Input digest mismatch for " + file.name)
    need(stream.tell() == file.size and combined.hexdigest() == file.digest,
         "Assembled file identity mismatch for " + file.name)


def write_new(out, files, validate):
    """Only this process's new files are removed on a failed stage."""
    need(not os.path.lexists(out), "Output already exists. Choose a new directory")
    out.parent.mkdir(parents=True, exist_ok=True)
    need(shutil.disk_usage(out.parent).free >= sum(f.size for f in files), "Insufficient space to stage")
    out.mkdir()
    created = []
    folders = {out}
    try:
        for file in files:
            dest = out / exact_name(file.name)
            folder = out
            for part in dest.relative_to(out).parts[:-1]:
                folder = folder / part
                if folder not in folders:
                    folder.mkdir()
                    folders.add(folder)
            with dest.open("xb") as stream:
                created.append(dest)
                assemble(stream, file)
        return validate(out)
    except BaseException:
        for path in reversed(created):
            path.unlink(missing_ok=True)
        for folder in sorted(folders, key=lambda p: len(p.parts), reverse=True):
            folder.rmdir()
        raise


def stage(selected, root, out):
    need(root.is_dir(), "Source directory unavailable")
    root = root.resolve(strict=True)
    need(not os.path.lexists(out), "Output already exists. Choose a new directory")
    out = out.resolve()
    need(not any(out.is_relative_to(root / src) for src in ("web", "web-assets")),
         "Keep output outside the source directories")
    files = [resolve_file(root, name, size, digest, selected.deferred)
             for name, size, digest in expected_assets(root, selected)]

    def validate(folder):
        report = audit(Assets((folder,)), selected.trace, selected.jobs, "chromium")
        need(report["exitCode"] == 0 and report["scope"] == "observed" and
             report["byState"] == {"verified": len(selected.names)}, "Final admission failed")
        chunks = {key for f in files if f.from_chunks for _, _, key in f.parts}
        return dict(schema="sherloq.photos-light-stage/1" if selected.profile == PHOTOS else "sherloq.smoke-stage/1",
                    version=selected.build["version"],
                    dependency=report["dependency"], shard=list(selected.shard), trace=sha(selected.trace),
                    files=len(files), fromSources=sum(not f.from_chunks for f in files),
                    fromChunks=sum(f.from_chunks for f in files), distinctChunks=len(chunks),
                    verifiedBytes=report["verifiedBytes"], exitCode=0)

    return write_new(out, files, validate)


def main():
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    sub = parser.add_subparsers(dest="action", required=True)
    for command in ("patterns", "stage"):
        p = sub.add_parser(command, allow_abbrev=False)
        p.add_argument("--shard", type=fraction, default=(1, 1))
        p.add_argument("--profile", choices=ROLES, default=SMOKE)
        if command == "stage":
            p.add_argument("--root", type=local_path, required=True)
            p.add_argument("--out", type=local_path, required=True)
    args = parser.parse_args()
    selected = selection(args.shard, args.profile)
    if args.action == "patterns":
        print("\n".join(patterns(selected)))
    else:
        print(encode(stage(selected, args.root, args.out)).decode())


if __name__ == "__main__":
    try:
        main()
    except (ValueError, KeyError, TypeError, AttributeError, OSError, IndexError, RuntimeError) as err:
        detail = str(err) if isinstance(err, Invalid) else "Cannot read or stage trusted local files"
        print(encode(dict(error=type(err).__name__, detail=detail)).decode(), file=sys.stderr)
        sys.exit(1)
