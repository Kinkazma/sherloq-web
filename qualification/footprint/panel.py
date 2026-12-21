"""Observed Chromium assets and disk model for two numerical controls on four pinned photographs."""
from __future__ import annotations

import argparse
from collections import Counter
from contextlib import contextmanager
import os
from pathlib import Path
import shutil
import sys
import tempfile

from ci.roles import MANIFEST, pack
from lab.codec import ROOT, Invalid, decode, encode, file_sha, load, need, number, save, sha
from lab.evidence import is_hash
from lab.journal import State
from lab.oracles import PHOTO_SCOPES
from lab.plan import compile_plan
from lab.report import publish, snapshot, verify
from lab.runtime import Fault, Process, Stop, worker_env
from lab.supervisor import Coordinator
from plans import catalog
from resources.assets import Assets, locate, relative_name, roots, runner_digest
from . import DEFAULT_BUDGET, allowances, project
from .stock import assets_volume, compact_index, photograph_pack, read_index


HERE = Path(__file__).resolve().parent
METHODS = ("inspection.histogram", "noise.planes")
PHASES = ("observed", "restricted")


def selection(source=None):
    digest, samples = pack()
    spec = load(ROOT / "profiles/photos-numeric.json")
    selected = [k + "-default-1mp" for k in METHODS]
    need(set(selected) <= set(spec["select"]["nativePhotos"]), "Missing numerical templates")
    spec["select"]["nativePhotos"] = selected
    plan = compile_plan(spec, input_path=MANIFEST, source=source)
    expected = {(op, s["files"][0]["sha256"]) for op in METHODS for s in samples}
    need(plan.profile["target"] == "chromium" and plan.header["inputs"] == digest
         and plan.profile["requirements"]["axes"] == ["functional","scientific","decoding","cleanup"]
         and len(expected) == len(plan.jobs) == 8, "Unexpected panel selection")
    for j in plan.jobs:
        r = j.row
        op = r["operation"]
        need(not j.blocked() and j.modes == ("cpu",) and j.repetition == 1 and
             op in METHODS and r["params"] == PHOTO_SCOPES[op][2] and r.get("nativeControl") and
             len(r["inputHashes"]) == 1 and (op,r["inputHashes"][0]) in expected, "Unexpected photo control")
        expected.remove((op,r["inputHashes"][0]))
    return plan


def _requests(log):
    need(log.is_file() and log.stat().st_size <= 16 * 1024**2, "Missing or oversized local access log")
    records = [decode(line) for line in log.read_bytes().splitlines()]
    need(records and all(code in (200,206) for code,_ in records), "Incomplete product response")
    return {relative_name(name) for _,name in records}, len(records)


@contextmanager
def _links(parent, paths, names):
    """Keep transient hard links off the source tree. No writable copies or chmod fallback."""
    tree = Path(tempfile.mkdtemp(prefix="assets-", dir=parent))
    created = []
    try:
        for name in sorted(names):
            source, _ = locate(paths, name)
            need(isinstance(source, Path) and source.stat().st_dev == tree.stat().st_dev,
                 "Use local assets and an output on the same filesystem")
            link = tree / name
            link.parent.mkdir(parents=True, exist_ok=True)
            os.link(source, link, follow_symlinks=False)
            created.append(link)
            need(not link.is_symlink() and link.samefile(source), "Unstable asset")
        yield tree
    finally:
        for link in reversed(created):
            link.unlink(missing_ok=True)
        for folder in sorted((p for p in tree.rglob("*") if p.is_dir()), key=lambda p:-len(p.parts)):
            folder.rmdir()
        tree.rmdir()


def _execute(path, plan, index, parts, paths):
    jobs, scope = plan.shard(index, parts)
    stop = Stop(path)
    with tempfile.TemporaryDirectory(prefix="worker-", dir=path.parent) as scratch:
        log = Path(scratch) / "requests.jsonl"

        @contextmanager
        def launch(target, inputs):
            need(target == "chromium" and inputs == MANIFEST, "Unexpected panel worker")
            env = dict(worker_env(inputs), SHERLOQ_ACCESS=str(log), TMPDIR=scratch, TEMP=scratch, TMP=scratch,
                       SHERLOQ_ASSETS=os.pathsep.join(map(str, paths)))
            process = Process(["node","--import","./resources/access.mjs","browser/worker.mjs",target], env=env)
            try:
                yield process
            finally:
                process.close()

        with State(path, plan, scope, jobs).writer() as state, stop.signals():
            code = Coordinator(state, catalog.inventory(), inputs=MANIFEST, launch=launch,
                               stop=stop, max_seconds=480, publish=publish).run()
        need(code in (0,2), "Interrupted or incomplete panel session")
        return _requests(log)


def _read(doc, plan, index, parts):
    """A loaded and measured output may still fail its scientific or decoding control."""
    summary = verify(doc)
    jobs, expected = plan.shard(index, parts)
    need(doc["plan"] == plan.header and doc["partition"] == expected and not doc["infrastructure"]
         and summary["exitCode"] in (0,2) and summary["reason"] == "finished"
         and summary["sessions"] == 1 and summary["attempts"] == len(jobs)
         and summary["pending"] == 0 and doc["sessions"][0].get("closed")
         and doc["sessions"][0].get("returncode", 0) == 0,
         "Incomplete or different numerical fraction")
    rows = []
    for record in doc["records"]:
        result = record["result"]
        axes = result["axes"]
        need(result["status"] in ("PASSED","FAILED_NUMERICAL","INCONCLUSIVE") and
             axes["functional"] == axes["cleanup"] == axes["acceleration"] == "PASSED" and
             axes["decoding"] in ("PASSED","FAILED_NUMERICAL"), "Missing functional CPU control")
        mode, = result["observation"]["results"]
        out, = mode["outputs"]
        photo = out["photo"]
        need(mode["actual"] == "cpu" and is_hash(photo.get("exportSha256")) and
             is_hash(out["pixelSha256"]), "Unmeasured numerical control")
        rows.append(dict(task=record["request"]["id"], method=out["operation"], status=result["status"],
                         scientific=axes["scientific"], decoding=axes["decoding"], pixel=out["pixelSha256"],
                         export=photo["exportSha256"], probe=sha(photo)))
    device = doc["device"]
    return dict(diagnostic=doc["sha256"], session=doc["sessions"][0]["session"],
                capability=device["id"], version=device["version"], exitCode=summary["exitCode"],
                statuses=summary["byStatus"], warnings=summary["warningEvents"], rows=rows)


def _pins(assets, names):
    need({assets.manifest_name,"dependency-config.json"} <= names, "Missing manifest requests")
    need(not any(assets.files.get(k,{}).get("localOnly") for k in names), "A local-only file was requested")
    return {k:value for k in sorted(names) if (value := assets.pin(k)) is not None}


def _run(root, plan, parts, paths):
    assets = Assets(paths)
    cases, sets = {}, []
    for i, jobs in enumerate(plan.split(parts), 1):
        names, count = _execute(root / f"observed-{i}", plan, i, parts, paths)
        full = load(root / f"observed-{i}/diagnostic.json")
        _read(full, plan, i, parts)
        need(full["device"]["assets"].keys() <= names, "Incomplete bootstrap trace")
        pins = _pins(assets, names)
        with _links(root, paths, names) as tree:
            def check():
                need({p.relative_to(tree).as_posix() for p in tree.rglob("*") if p.is_file()} == names
                     and _pins(Assets((tree,)), names) == pins, "Restricted tree integrity failure")
            check()
            try:
                again, repeated = _execute(root / f"restricted-{i}", plan, i, parts, (tree,))
            finally:
                check()
        need(again <= names, "New request outside the restricted tree")
        sets.append(names)
        cases[str(i)] = dict(requests=sha([j.request() for j in jobs]), responses=count,
                             restrictedResponses=repeated, omitted=sorted(names - again),
                             externalSha256=sha(pins), integrityBeforeAndAfter=True)
    common = set.intersection(*sets)
    union = set.union(*sets)
    for i, names in enumerate(sets, 1):
        cases[str(i)]["additional"] = sorted(names - common)
    trace = dict(schema="sherloq.panel-access/1", plan=plan.fingerprint, build=assets.build["sha256"],
                 runner=runner_digest(), observer=file_sha(ROOT / "resources/access.mjs"),
                 common=sorted(common), cases=cases, external=_pins(assets, union),
                 deferred=assets.deferred(union))
    return trace, compact_index(trace, assets)


def _review(root, plan, trace, index, assumptions, budget, free):
    need(trace["schema"] == "sherloq.panel-access/1" and trace["plan"] == plan.fingerprint and
         trace["build"] == plan.header["build"]["sha256"] and is_hash(trace["runner"])
         and is_hash(trace["observer"]), "Unexpected trace identity")
    parts = len(trace["cases"])
    config = allowances(assumptions, "chromium")
    unit = config["blockBytes"] or 1
    photos = photograph_pack(unit)
    need(photos["manifest"] == plan.header["inputs"], "Photographic panel changed")
    files = read_index(trace, plan.header["build"]["dependency"], index)
    common = set(trace["common"])
    need(common and sorted(common) == trace["common"] and all(relative_name(k) for k in files)
         and not trace["external"].keys() & trace["deferred"].keys(), "Unexpected asset inventory")
    resources, outcomes, sessions, union = {}, [], set(), set()
    versions, capabilities = set(), set()
    for i, jobs in enumerate(plan.split(parts), 1):
        case = trace["cases"][str(i)]
        key = sha([j.request() for j in jobs])
        names = common.union(case["additional"])
        union.update(names)
        repeated = names - set(case["omitted"])
        pins = {k:v for k,v in trace["external"].items() if k in names}
        need(case["requests"] == key and case["integrityBeforeAndAfter"] is True
             and case["additional"] == sorted(names-common) and case["omitted"] == sorted(names-repeated)
             and case["responses"] >= len(names) and case["restrictedResponses"] >= len(repeated)
             and case["externalSha256"] == sha(pins), "Inconsistent fraction trace")
        docs = []
        for phase in PHASES:
            path = root / f"{phase}-{i}"
            doc = load(path / "diagnostic.json")
            state = State(path, plan, plan.shard(i, parts)[1], jobs).replay()
            need(encode(snapshot(state)) == encode(doc) and load(path / "summary.json") == doc["summary"],
                 "Recorded session differs from its durable journal")
            docs.append(doc)
        pair = [_read(doc, plan, i, parts) for doc in docs]
        for doc, read, selected in zip(docs, pair, (names, repeated)):
            need(doc["device"]["assets"].keys() <= selected and read["session"] not in sessions,
                 "Missing startup files or a reused session")
            sessions.add(read["session"])
            versions.add(read["version"])
            capabilities.add(read["capability"])
        equal = pair[0]["rows"] == pair[1]["rows"]
        gaps = {} if equal and not case["omitted"] else {"changed-observations":1}
        resources[key] = dict(scope="observed-fraction", pathsSha256=sha(sorted(names)),
                              outsideManifest=len(pins), gaps=gaps, **assets_volume(names, files, unit))
        outcomes.append(dict(index=i, observed=pair[0], restricted=pair[1], sameResults=equal,
                             sameFiles=not case["omitted"]))
    need(len(versions) == len(capabilities) == 1 and union == files.keys(),
         "Different devices or unobserved files")
    disk = project(plan, lambda jobs:resources[sha([j.request() for j in jobs])],
                   config, photos, budget=budget, free=free, shards=parts)
    same = all(g["sameResults"] and g["sameFiles"] for g in outcomes)
    totals = {}
    for phase in PHASES:
        counts = Counter()
        for group in outcomes:
            counts.update(group[phase]["statuses"])
        totals[phase] = dict(counts)
    code = 2 if not same or any(g[p]["exitCode"] for g in outcomes for p in PHASES) else disk["exitCode"]
    summary = dict(plan=plan.fingerprint, fractions=parts, files=len(files), common=len(common),
                   tasks=len(plan.jobs), sessions=len(sessions), target="chromium", version=versions.pop(),
                   statuses=totals, identicalResultsAndFiles=same, diskDecision=disk["decision"],
                   estimatedRequiredBytes=disk["estimates"][0]["highestRequiredBytes"],
                   peakMeasured=False, publicReconstructionVerified=False, exitCode=code)
    return dict(summary=summary, fractions=outcomes, disk=disk)


def run(root, parts=2, assumptions=None, budget=DEFAULT_BUDGET):
    need(not root.exists() and not root.is_symlink(), "Use a fresh output directory")
    number(parts, "shards", 1, 8, integer=True)
    number(budget, "budget", 1, 10**15, integer=True)
    path = assumptions or HERE / "example.json"
    need(path.is_file() and not path.is_symlink() and path.stat().st_size <= 65536,
         "Use a small allowance document")
    spec = load(path)
    limits = allowances(spec, "chromium")
    photograph_pack(limits["blockBytes"] or 1)
    plan = selection()
    paths = roots()
    root.mkdir(parents=True)
    root = root.resolve(strict=True)
    free = shutil.disk_usage(root).free
    need(free > max(plan.profile["limits"]["minFreeMiB"] * 2**20, limits["additionalBytes"]["reserve"] or 0),
         "Insufficient free space")
    trace, index = _run(root, plan, parts, paths)
    need(plan.header == selection().header, "Runner changed during measurement")
    result = _review(root, plan, trace, index, spec, budget, free)
    record = dict(schema="sherloq.panel-trial/1", source=plan.header["harness"], trace=trace, index=index,
                  assumptions=spec, budget=budget, freeBefore=free, **result)
    save(root / "panel.json", dict(record, sha256=sha(record)))
    return result["summary"]


def review(root):
    record = load(root / "panel.json")
    need(record.pop("sha256") == sha(record) and record["schema"] == "sherloq.panel-trial/1"
         and is_hash(record["source"]), "Invalid trial digest")
    result = _review(root, selection(record["source"]), record["trace"], record["index"],
                     record["assumptions"], record["budget"], record["freeBefore"])
    need(all(encode(record[k]) == encode(v) for k,v in result.items()), "Inconsistent trial report")
    return result["summary"]


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    action = parser.add_mutually_exclusive_group(required=True)
    action.add_argument("--out", type=Path)
    action.add_argument("--verify", type=Path)
    parser.add_argument("--shards", type=int)
    parser.add_argument("--budget", type=int)
    parser.add_argument("--allowances", type=Path)
    args = parser.parse_args(argv)
    try:
        if args.verify:
            need(args.shards is None and args.budget is None and not args.allowances,
                 "Verification uses the recorded assumptions")
            summary = review(args.verify)
        else:
            summary = run(args.out, args.shards if args.shards is not None else 2, args.allowances,
                          args.budget if args.budget is not None else DEFAULT_BUDGET)
    except (OSError, ValueError, TypeError, KeyError, AttributeError, IndexError, Fault) as exc:
        print(str(exc) if isinstance(exc, Invalid) else type(exc).__name__, file=sys.stderr)
        return 1
    print(encode(summary).decode())
    return summary["exitCode"]


if __name__ == "__main__":
    raise SystemExit(main())
