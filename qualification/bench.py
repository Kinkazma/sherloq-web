#!/usr/bin/env python3
"""Portable, non-interactive qualification for SHERLOQ Web."""
from __future__ import annotations

import argparse
from datetime import datetime
import math
import os
from pathlib import Path
import re
import select
import stat
import subprocess
import sys
import tempfile
import time

sys.dont_write_bytecode = True

from lab.calendar import instant
from lab.codec import ROOT, Invalid, atomic, encode, iso, load, need, number, save
from lab.evidence import device_info, safe_message, unmet_capabilities
from lab.journal import State
from lab.plan import TARGETS, compile_plan, resolved_inputs
from lab.report import markdown, merge, publish, status, verify
from lab.runtime import Fault, Stop, worker, unpack
from lab.supervisor import Coordinator
from plans import catalog


def emit(doc):
    sys.stdout.buffer.write(encode(doc) + b"\n")
    sys.stdout.buffer.flush()


def _live_line(stream, doc, *, final=False):
    """Progress must never wait for a pipe reader. Final replies get a short grace."""
    data = memoryview(encode(doc) + b"\n")
    try:
        fd = stream.fileno()
        mode = os.fstat(fd).st_mode
        regular = stat.S_ISREG(mode)
        if os.name == "nt" and not regular:
            # select() on Windows accepts sockets only. No pipe writes while the
            # campaign is active. The only possible background write is at exit.
            if not final:
                return False
            from threading import Thread
            complete = []
            def reply():
                try:
                    complete.append(os.write(fd, data) == len(data))
                except OSError:
                    pass
            writer = Thread(target=reply, daemon=True)
            writer.start()
            writer.join(timeout=0.5)
            return bool(complete and complete[0])
        if not regular and not final and len(data) > select.PIPE_BUF:
            return False
        until = time.monotonic() + (0.5 if final else 0)
        while data:
            if regular:
                size = os.write(fd, data)
            else:
                # A single producer writes <= PIPE_BUF per readiness notification.
                # This also leaves flags on inherited file descriptions untouched.
                wait = max(0, until-time.monotonic())
                if (final and not wait) or not select.select([], [fd], [], wait)[1]:
                    return False
                size = os.write(fd, data[:select.PIPE_BUF])
            if not size:
                return False
            data = data[size:]
        return True
    except (AttributeError, OSError, ValueError):
        return False


class CampaignOutput:
    def __init__(self):
        self.omitted = 0

    def notify(self, doc):
        if not _live_line(sys.stdout, doc):
            self.omitted += 1

    def finish(self, summary, code):
        delivered = _live_line(sys.stdout, summary, final=True)
        if self.omitted or not delivered:
            _live_line(sys.stderr, {"warning": "campaign-output-limited",
                                    "progressOmitted": self.omitted,
                                    "summaryDelivered": delivered, "exitCode": code}, final=True)


def fraction(raw):
    if re.fullmatch(r"[1-9][0-9]*/[1-9][0-9]*", raw):
        a, b = map(int, raw.split("/"))
        if a <= b <= 100000:
            return a, b
    raise argparse.ArgumentTypeError("Use i/n, with 1 <= i <= n <= 100000")


def positive(raw):
    if not re.fullmatch("[1-9][0-9]{0,8}", raw):
        raise argparse.ArgumentTypeError("Positive integer expected")
    return int(raw)


def setup(parser, command, help):
    p = parser.add_parser(command, help=help, allow_abbrev=False)
    p.add_argument("profile", help="JSON file or packaged profile name")
    p.add_argument("--target", choices=TARGETS)
    p.add_argument("--gpu-launch",choices=("default","enabled"),help="Controlled Chromium GPU launch")
    p.add_argument("--inputs", type=Path, help="Local manifest of SHA-256 pinned samples")
    p.add_argument("--sampling", choices=("sample","full"), help="Take a subset or the complete selected population")
    p.add_argument("--per-configuration", type=positive, help="Rotating catalogue cases by preset, kind and size")
    p.add_argument("--take", action="append", metavar="FAMILY=N", help="Draw N variants from a family")
    p.add_argument("--pick", action="append", metavar="FAMILY=A,B", help="Choose named variants of a family")
    p.add_argument("--gradient",help="Choose the archive gradient method")
    p.add_argument("--archive-mode",choices=("both","grouped","isolated","combined"))
    p.add_argument("--slot", type=int, help="Coordinated zero-based station position")
    p.add_argument("--station", help="Opaque 32-character hexadecimal station id, never a hostname")
    p.add_argument("--cycle", type=int, help="Zero-based round in a rotation")
    p.add_argument("--stride",type=int,help="Stations per round. Position is slot + cycle × stride")
    p.add_argument("--seed", type=int, help="Reproducible experiment deck")
    return p


def arguments(argv):
    p = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    sub = p.add_subparsers(dest="command", required=True)
    inv = sub.add_parser("inventory", help="Describe the catalogue without doing image work")
    inv.add_argument("--verify", action="store_true", help="Check all tasks against trusted Web sources")
    inv.add_argument("--gaps", action="store_true")
    plan = setup(sub, "plan", "Compile offline. Never launch a browser")
    plan.add_argument("--at", help="ISO timestamp, including UTC offset. Planning only")
    plan.add_argument("--shard", type=fraction, default=(1, 1))
    plan.add_argument("--list", action="store_true", help="Include the selected tasks and parameters")
    plan.add_argument("--resources", action="store_true", help="Inspect trusted asset manifests locally")
    corpus = setup(sub, "corpus", "Audit source files, fixture needs and optional study provenance offline")
    corpus.add_argument("--provenance", type=Path, help="Local study roles and source groups")
    corpus.add_argument("--out", type=Path)
    matrix = setup(sub, "matrix", "Partition a profile under a specified compute budget per runner")
    matrix.add_argument("--seconds", type=positive, required=True)
    matrix.add_argument("--max-shards", type=positive, default=256)
    size = setup(sub, "capacity", "Simulate a horizon and worker counts offline. Does not launch jobs")
    size.add_argument("--at", help="ISO start including UTC offset")
    size.add_argument("--seconds", type=positive, required=True, help="Model horizon, at most fourteen days")
    size.add_argument("--workers", type=positive, nargs="+", default=[1])
    size.add_argument("--assume-seconds", type=positive, help="Example work per task capped by its allowance")
    size.add_argument("--history", type=Path, action="append", help="Verified diagnostics for a single-machine estimate")
    size.add_argument("--device", help="Exact device SHA-256 to use when history contains several machines")
    size.add_argument("--out",type=Path)
    setup(sub, "preflight", "Run one local browser probe and check build identity only")
    run = setup(sub, "run", "Run a local shard or continue an identical one")
    run.add_argument("--shard", type=fraction, default=(1, 1))
    run.add_argument("--out", type=Path, required=True)
    run.add_argument("--expect-plan", help="Refuse any difference from a previously computed plan SHA-256")
    run.add_argument("--wait", action="store_true", help="Wait for allowed windows, leaving no browser open")
    run.add_argument("--max-seconds", type=positive, default=0, help="Time budget for admission and work, allow for shutdown and publication")
    run.add_argument("--max-jobs", type=positive, default=0, help="Maximum new attempts in this invocation")
    run.add_argument("--resume", action="store_true", help="Lift a pause requested via this CLI")
    run.add_argument("--quiet", action="store_true")
    group = sub.add_parser("suite", help="Plan or run several profiles and local browsers, resuming each step")
    group.add_argument("suite", help="A packaged suite or a JSON document")
    group.add_argument("--out", type=Path, help="Omit to plan only")
    group.add_argument("--inputs", type=Path)
    group.add_argument("--sampling",choices=("sample","full"))
    group.add_argument("--station")
    for k in ("slot","seed","cycle","stride"):
        group.add_argument("--"+k,type=int)
    group.add_argument("--expect-plan")
    group.add_argument("--wait", action="store_true")
    group.add_argument("--max-seconds", type=positive, default=0)
    group.add_argument("--max-jobs", type=positive, default=0)
    group.add_argument("--resume", action="store_true")
    group.add_argument("--quiet", action="store_true")
    for cmd, desc in (("pause", "Pause after the current case"), ("status", "Read durable progress")):
        sub.add_parser(cmd, help=desc).add_argument("directory", type=Path)
    check = sub.add_parser("verify", help="Check the integrity of one diagnostic and its summary")
    check.add_argument("diagnostic", type=Path)
    check.add_argument("--require-pass", action="store_true", help="Also require an accepted complete selection")
    collect = sub.add_parser("merge", help="Require every shard of a single campaign exactly once")
    collect.add_argument("diagnostics", type=Path, nargs="+")
    collect.add_argument("--out", type=Path, required=True)
    compare = sub.add_parser("compare", help="Compare existing, independently verified diagnostic files")
    compare.add_argument("baseline", type=Path)
    compare.add_argument("candidate", type=Path)
    compare.add_argument("--out", type=Path)
    compare.add_argument("--slowdown", type=float, default=0.15, help="Review threshold, e.g. 0.15")
    compare.add_argument("--score-tolerance", type=float, help="Assert comparable scores on [0,1] and set a tolerance")
    compare.add_argument("--threshold", type=float, help="Only for comparable normalized scores")
    analysis = sub.add_parser("analyze", help="Stratified timing, memory trends and hypotheses for a retest")
    analysis.add_argument("diagnostic", type=Path)
    analysis.add_argument("--out", type=Path)
    analysis.add_argument("--min-pairs", type=positive, default=4)
    analysis.add_argument("--min-gain", type=float, default=0.1)
    analysis.add_argument("--max-paired-slowdown", type=float, default=0.0,
                          help="Largest relative regression tolerated on any individual pair")
    triage = sub.add_parser("triage", help="Group incidents and candidates for retesting offline")
    triage.add_argument("diagnostic",type=Path)
    triage.add_argument("--out",type=Path)
    gpu = sub.add_parser("gpu", help="Separate the WebGPU probe, route, work evidence and failures offline")
    gpu.add_argument("diagnostic",type=Path)
    gpu.add_argument("--out",type=Path)
    again = sub.add_parser("replay", help="Prepare a new profile for attempted incidents or selected controls, offline")
    again.add_argument("diagnostic",type=Path)
    again.add_argument("--out",type=Path,required=True)
    again.add_argument("--step",help="Step id of a suite")
    again.add_argument("--task",action="append",help="Exact task SHA-256. Repeat for more tasks")
    again.add_argument("--all-repeats",action="store_true",help="Include every repetition of the selected cases")
    again.add_argument("--inputs",type=Path,help="Original manifest if one was used")
    pop = sub.add_parser("population",help="Assess an annotated population under a predeclared score contract")
    pop.add_argument("diagnostic",type=Path)
    pop.add_argument("--inputs",type=Path,required=True)
    pop.add_argument("--provenance",type=Path,required=True)
    pop.add_argument("--contract",type=Path,required=True)
    pop.add_argument("--out",type=Path)
    render = sub.add_parser("report", help="Read a verified diagnostic in an offline HTML document")
    render.add_argument("diagnostic", type=Path)
    render.add_argument("--out", type=Path, required=True)
    return p.parse_args(argv)


def read_profile(value):
    path = Path(value)
    if not path.is_file() and re.fullmatch(r"[a-z0-9_-]+", value):
        path = ROOT / "profiles" / (value + ".json")
    need(path.is_file() and path.stat().st_size <= 10*1024**2, "Missing or oversized profile")
    profile=load(path)
    need(path.stat().st_size<=1024**2 or profile.get("schema")=="sherloq.replay/1",
         "Profile larger than 1 MiB")
    return profile


def bounded_matrix(plan, seconds, max_shards):
    limits = plan.profile["limits"]
    cap = min(max_shards, max(1, len({j.affinity() for j in plan.jobs if not j.blocked()})))
    need(not limits["maxCases"], "Remove maxCases to size a complete matrix")
    if limits["stopAfterSeconds"]:
        seconds = min(seconds, limits["stopAfterSeconds"])
    # A worker may need several startup attempts before each independent job attempt.
    def duration(bucket):
        return limits["reserveSeconds"] + sum(
            j.budget + limits["attempts"]**2 * (limits["startupSeconds"] + 6)
            for j in bucket if not j.blocked())
    minimum = max(1, math.ceil((duration(plan.jobs)-limits["reserveSeconds"]) /
                              max(1, seconds-limits["reserveSeconds"])))
    for n in range(minimum, cap+1):
        costs = [duration(bucket) for bucket in plan.split(n)]
        if max(costs) <= seconds:
            return {"include": [{"shard": f"{i+1}/{n}", "index": i+1, "seconds": seconds,
                                  "reservedSeconds": cost, "plan": plan.fingerprint}
                                 for i, cost in enumerate(costs)]}
    raise Invalid("No complete partition fits. Increase time or split profiles, repetitions or modes")


def preflight(plan, inputs):
    deadline = time.monotonic() + plan.profile["limits"]["startupSeconds"]
    def remaining():
        left = deadline - time.monotonic()
        if left <= 0:
            raise Fault("TIMEOUT", "startup-timeout")
        return left
    settings={"gpu_launch":plan.profile["gpuLaunch"]} if plan.profile.get("gpuLaunch") else {}
    with worker(plan.profile["target"], inputs, **settings) as process:
        ready = unpack(process.receive(remaining))
        device = device_info(ready, plan, catalog.inventory())
    need(getattr(process, "returncode", 0) == 0, "Preflight worker closure unconfirmed")
    missing = unmet_capabilities(device, plan.profile["requirements"])
    emit({"schema": "sherloq.preflight/1", "plan": plan.fingerprint, "device": device,
          "startupWarnings": ready.get("warnings", []),
          "missing": missing, "productOperationsExecuted": 0})
    return 3 if missing else 0


def _write_new(path, doc):
    need(not path.is_symlink(), "Refusing to overwrite an output link")
    if path.exists():
        need(path.is_file() and encode(load(path)) == encode(doc), "Refusing to overwrite an unrelated output")
        return
    path.parent.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(dir=path.parent,prefix=".bench-") as work:
        staged = Path(work)/"result"
        save(staged,doc)
        os.link(staged,path)


def main(argv=None):
    a = arguments(argv)
    if a.command == "suite":
        from lab.suite import read_suite, prepare, preview, execute
        inputs = resolved_inputs(a.inputs)
        positions={k:getattr(a,k) for k in ("station","sampling","slot","seed","cycle","stride") if getattr(a,k) is not None}
        header, plans = prepare(read_suite(a.suite), inputs,positions=positions)
        if a.expect_plan is not None:
            need(header["id"] == a.expect_plan, "Suite has changed since preparation")
        if not a.out:
            need(not any((a.resume, a.wait, a.max_jobs, a.max_seconds)), "Execution flags require --out")
            emit(preview(header, plans))
            return 0
        output = CampaignOutput()
        result = execute(a.out.resolve(), header, plans, inputs=inputs, wait=a.wait, resume=a.resume,
                         max_jobs=a.max_jobs, max_seconds=a.max_seconds, notify=None if a.quiet else output.notify)
        output.finish(result, result["exitCode"])
        return result["exitCode"]
    if a.command == "inventory":
        d = {"catalog": catalog.inventory()["counts"], "workload": catalog.summary()}
        if a.gaps:
            d["gaps"] = catalog.inventory()["gaps"]
            d["scenarios"] = load(ROOT / "plans/scenarios.json")
        if a.verify:
            d["verified"] = catalog.verify()
        emit(d)
        return 0
    if a.command in ("status", "pause"):
        path = a.directory.resolve()
        need((path / "plan.json").is_file(), "No such campaign")
        if a.command == "pause":
            from lab.suite import enclosing
            need(not enclosing(path), "Pause the enclosing suite using its root directory")
            marker = path / "pause"
            _write_new(marker, {"pause": load(path / "plan.json")["plan"]["id"]})
            emit({"pause": "requested"})
        else:
            from lab.suite import progress, SUITE
            emit(progress(path) if load(path/"plan.json")["plan"].get("schema") == SUITE else status(path))
        return 0
    if a.command == "verify":
        from lab.suite import BUNDLE, verify_bundle
        data = load(a.diagnostic)
        summary = verify_bundle(data) if data.get("schema") == BUNDLE else verify(data)
        emit(summary)
        return summary["exitCode"] if a.require_pass else 0
    if a.command == "merge":
        doc = merge(load(f) for f in a.diagnostics)
        _write_new(a.out, doc)
        emit(doc["summary"])
        return doc["summary"]["exitCode"]
    if a.command == "compare":
        from lab.comparison import compare
        d = compare(load(a.baseline), load(a.candidate), slowdown=a.slowdown,
                    tolerance=a.score_tolerance, threshold=a.threshold)
        if a.out:
            _write_new(a.out, d)
        emit(d if not a.out else d["summary"])
        return d["summary"]["exitCode"]
    if a.command == "analyze":
        from lab.analysis import analyze
        d = analyze(load(a.diagnostic), min_pairs=a.min_pairs, min_gain=a.min_gain,
                    max_paired_slowdown=a.max_paired_slowdown)
        if a.out:
            _write_new(a.out, d)
        emit(d if not a.out else d["summary"])
        return d["summary"]["sourceExitCode"]
    if a.command in ("triage","population","gpu"):
        if a.command == "gpu":
            from ledger.gpu import analyze as gpu_diagnostic
            d=gpu_diagnostic(load(a.diagnostic))
            code=d["summary"]["sourceExitCode"]
        elif a.command == "triage":
            from lab.triage import triage
            d = triage(load(a.diagnostic))
            code = d["summary"]["sourceExitCode"]
        else:
            from lab.population import evaluate
            d = evaluate(load(a.diagnostic),a.inputs,a.provenance,a.contract)
            code = d["summary"]["exitCode"]
        if a.out:
            _write_new(a.out,d)
        emit(d["summary"] if a.out else d)
        return code
    if a.command == "replay":
        from lab.replay import select
        replay = select(load(a.diagnostic),step=a.step,tasks=a.task,all_repeats=a.all_repeats)
        plan = compile_plan(replay,input_path=resolved_inputs(a.inputs))
        _write_new(a.out,replay)
        emit({"plan":plan.fingerprint,"selected":len(plan.jobs),"source":replay["origin"],
              "profile":plan.profile["name"],"productOperationsExecuted":0})
        return 0
    if a.command == "report":
        from reader import write_report
        write_report(a.diagnostic, a.out)
        emit({"reportWritten": True})
        return 0
    try:
        inputs = resolved_inputs(a.inputs)
        from lab.experiments import options
        profile = options(read_profile(a.profile),sampling=a.sampling, station=a.station,
                          slot=a.slot, cycle=a.cycle, stride=a.stride, seed=a.seed,per_configuration=a.per_configuration,
                          take=a.take,picks=a.pick,gradient=a.gradient,archive_mode=a.archive_mode)
        if a.gpu_launch:
            need(profile.get("schema")!="sherloq.replay/1","Replays keep their launch settings")
            profile=dict(profile,gpuLaunch=a.gpu_launch)
        plan = compile_plan(profile, target=a.target, input_path=inputs)
    except (ValueError,TypeError,KeyError,OSError) as exc:
        if a.command == "corpus":
            raise Invalid("Cannot bind the selected profile and local manifest. Check sample ids, fields and files") from None
        raise
    if a.command == "corpus":
        from lab.corpus import audit
        d = audit(plan, inputs, provenance=a.provenance)
        if a.out:
            _write_new(a.out, d)
        emit(d if not a.out else d["summary"])
        return d["exitCode"]
    if a.command == "matrix":
        emit(bounded_matrix(plan, a.seconds, a.max_shards))
        return 0
    if a.command == "capacity":
        from lab.capacity import capacity
        size = capacity(plan,start=instant(a.at) if a.at else time.time(),duration=a.seconds,
                        workers=a.workers,assumed=a.assume_seconds,history=a.history or (),device=a.device)
        if a.out:
            _write_new(a.out,size)
            emit([{k:v for k,v in m.items() if k!="lanes"} for m in size["scenarios"]])
        else:
            emit(size)
        return 0
    if a.command == "preflight":
        return preflight(plan, inputs)
    jobs, scope = plan.shard(*a.shard)
    if a.command == "plan":
        summary = plan.summary(jobs, scope, instant(a.at) if a.at else time.time())
        from plans.coverage import assessability
        summary["assessability"] = assessability(plan,jobs)
        if "rotation" in plan.profile:
            from lab.experiments import selection
            summary["experiments"] = selection(plan, jobs)
        if a.list:
            summary["tasks"] = [{"task": j.entry(), "row": j.row,
                                 "blocker": j.blocked()} for j in jobs]
        if a.resources:
            active = [j.row for j in jobs if not j.blocked()]
            summary["resources"] = catalog.resources(active) if active else {"selected": 0}
        emit(summary)
        return 0
    if a.expect_plan is not None:
        need(plan.fingerprint == a.expect_plan, "Plan has changed since preparation")
    path = a.out.resolve()
    from lab.suite import enclosing
    need(not enclosing(path), "Use suite with its root directory to continue this step")
    stop = Stop(path)
    output = CampaignOutput()
    state = State(path, plan, scope, jobs)
    with stop.signals(), state.writer():
        if a.resume and stop.path.exists():
            need(not stop.path.is_symlink() and load(stop.path) == {"pause": plan.fingerprint},
                 "Unrecognized pause marker")
            stop.path.unlink()
        coordinator = Coordinator(state, catalog.inventory(), inputs=inputs, stop=stop, wait=a.wait,
                                  max_seconds=a.max_seconds, max_jobs=a.max_jobs, publish=publish,
                                  notify=None if a.quiet else output.notify)
        code = coordinator.run()
        summary = status(path) if state.reason == "disk-guard" else load(path / "summary.json")
    output.finish(summary, code)
    return code


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (Fault, ValueError, OSError, TypeError, KeyError, IndexError, AttributeError,
            RecursionError, subprocess.SubprocessError) as err:
        print(encode({"error": type(err).__name__, "detail": safe_message(err)}).decode(), file=sys.stderr)
        sys.exit(1)
