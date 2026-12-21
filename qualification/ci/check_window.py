"""Two bounded CLI invocations. Observe worker launch before Popen, not only readiness."""
from __future__ import annotations

import argparse
import os
from pathlib import Path
import runpy
import subprocess
import sys
import time

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.dont_write_bytecode = True

from lab.calendar import instant
from lab.codec import Invalid, decode, encode, file_sha, iso, load, save, sha
from lab.journal import State, read_log
from lab.plan import compile_plan
from lab.report import snapshot, verify
from lab.runtime import worker_env

CASES = ("file.digest-default-1mp", "file.hex-default-1mp")
WORKER = ["node", str(ROOT / "browser/worker.mjs"), "chromium"]
BUDGET = 130  # smoke needs 60 + 45 + 10 seconds available on admission.
WINDOW = 300


class ControlError(Invalid):
    """Public diagnostics. Never forward a child command, a path or untrusted stderr."""


def need(condition, reason):
    if not condition:
        raise ControlError(reason)


def _worker_command(executable, arguments, platform=os.name):
    # CPython's Windows audit callback receives the serialized command line.
    if platform == "nt" and isinstance(arguments, str):
        return executable in (None, WORKER[0]) and arguments == subprocess.list2cmdline(WORKER)
    return executable == WORKER[0] and arguments == WORKER


def _observer(opening, emit, wall=time.time, mono=time.monotonic):
    """Observe only this child interpreter. Abort a premature request before spawning."""
    started, anchor = wall(), mono()
    seen = False

    def audit(event, args):
        nonlocal seen
        if event != "subprocess.Popen":
            return
        need(not seen and _worker_command(args[0], args[1]), "Unexpected subprocess")
        seen = True
        now, elapsed = wall(), mono() - anchor
        need(opening <= now < opening + WINDOW, "Worker outside UTC window")
        need(elapsed + .05 >= opening - started, "Wall time jumped during wait")
        emit(dict(started=iso(started), workerLaunch=iso(now), beforeLaunchMs=round(elapsed * 1000, 3)))
    return audit


def _observed_main():
    # The supplied trusted entry point runs the CLI in this interpreter.
    # No hook is installed in the caller, Playwright or the product.
    opening = int(sys.argv[1])
    sys.argv = sys.argv[2:]
    probe = _observer(opening, lambda d: print(encode(d).decode(), flush=True))

    def observe(event, args):
        try:
            probe(event, args)
        except ControlError:
            print('{"launchRejected":true}', flush=True)
            raise

    sys.addaudithook(observe)
    runpy.run_path(sys.argv[0], run_name="__main__")


def _invoke(bench, root, plan, opening, first):
    command = [sys.executable, "-B", "-c",
               "from ci.check_window import _observed_main; _observed_main()",
               str(opening), str(bench), "run", str(root/"profile.json"), "--out", str(root),
               "--wait", "--max-seconds", str(BUDGET), "--expect-plan", plan.fingerprint, "--quiet"]
    if first:
        command += ["--max-jobs", "1"]
    proc = subprocess.Popen(command, cwd=ROOT, env=worker_env(None), stdin=subprocess.DEVNULL,
                            stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
    try:
        raw = proc.communicate(timeout=BUDGET+10)[0]
    except (subprocess.TimeoutExpired, KeyboardInterrupt):
        proc.terminate()
        try:
            proc.communicate(timeout=8)
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.wait(timeout=3)
        raise
    frames = raw.splitlines()
    need(b'{"launchRejected":true}' not in frames, "Premature, repeated or unexpected worker launch")
    expected = 3 if first else 0
    need(proc.returncode == expected, f"CLI returned {proc.returncode}, expected {expected}")
    need(len(frames) == 2, "Expected exactly one worker launch and one summary")
    return proc.returncode, decode(frames[0]), decode(frames[1])


def _inspect(root, plan, opening, observed, previous=None):
    """Bind the CLI observation to the verified diagnostic and the full journal."""
    code, probe, summary = observed
    index = 2 if previous else 1
    expected = (0, "finished") if previous else (3, "case-limit")
    need((code, summary["reason"]) == expected and summary["exitCode"] == code,
         "Wrong stop or return code")
    need(summary["sessions"] == summary["attempts"] == summary["accepted"] == index
         and summary["pending"] == 2-index and summary["byStatus"].get("PASSED") == index,
         "Unexpected admission counts")
    doc = load(root/"diagnostic.json")
    need(verify(doc) == summary == load(root/"summary.json"), "Summary mismatch")
    jobs, scope = plan.shard(1, 1)
    state = State(root, plan, scope, jobs).replay()
    need(snapshot(state)["sha256"] == doc["sha256"], "Journal and diagnostic disagree")
    events = list(read_log(state.log, sha(state.manifest)))
    records = {row["request"]["id"]:row for row in doc["records"]}
    if previous:
        boundary = previous["events"]
        need(len(events) > boundary and events[boundary-1]["sha256"] == previous["head"]
             and events[boundary]["previous"] == previous["head"], "Rewritten journal prefix")
        need(sha(records[previous["task"]]) == previous["recordSha256"], "Acknowledged result changed")
        events = events[boundary:]

    need(set(probe) == {"started", "workerLaunch", "beforeLaunchMs"}, "Malformed launch observation")
    started, launch = instant(probe["started"]), instant(probe["workerLaunch"])
    before = probe["beforeLaunchMs"]
    times = [instant(e["at"]) for e in events]
    need(times == sorted(times) and started <= times[0] and times[-1] < opening+WINDOW
         and opening <= launch and 0 <= before <= (BUDGET+10)*1000
         and before+52 >= (opening-started)*1000, "Inconsistent UTC or elapsed time")
    steps = [e for e in events if e["kind"] != "pulse"]
    expected_events = ([] if previous else ["resume","stop"]) + [
        "resume","session","start","checkpoint","end","closed","stop"]
    need([e["kind"] for e in steps] == expected_events, "Unexpected journal sequence")
    if previous:
        need(started >= instant(previous["stopped"]), "Overlapping invocations")
    else:
        need(steps[1]["reason"] == "waiting" and instant(steps[1]["at"]) <= opening-1,
             "No visible wait before the opening")
    resumed, session, start, receipt, end, closed, stop = steps[-7:]
    need(opening <= instant(resumed["at"]) <= launch <= instant(session["at"])
         and session["session"] == closed["session"], "Worker not bracketed by admission and closure")
    item = records[start["job"]]
    need(start["job"] == receipt["job"] == end["job"] and
         start["attempt"] == receipt["attempt"] == end["attempt"] and
         receipt["mode"] == "cpu" and end["final"] and end["status"] == "PASSED"
         and end["result"]["observation"]["results"] == [{"fromReceipt":"cpu"}]
         and item["result"]["observation"]["results"] == [receipt["checkpoint"]["output"]],
         "Missing or unrelated CPU receipt")
    if previous:
        need(start["job"] != previous["task"] and start["attempt"] != previous["attempt"]
             and session["session"] != previous["session"], "Replayed attempt, task or session")
    return dict(**probe, exitCode=code, reason=stop["reason"], events=stop["seq"], head=stop["sha256"],
                accepted=index, pending=2-index, stopped=stop["at"], session=session["session"],
                waitingSince=None if previous else steps[1]["at"], admitted=session["at"],
                dispatch=start["at"], closed=closed["at"], case=item["request"]["case"],
                task=start["job"], attempt=start["attempt"], receiptSha256=receipt["digest"],
                recordSha256=sha(item), diagnosticSha256=doc["sha256"])


def check(root, bench=ROOT/"bench.py", *, invoke=_invoke, wall=time.time):
    need(not root.is_symlink() and not root.exists(), "Use a fresh destination")
    root, bench = root.resolve(), bench.resolve(strict=True)
    need(bench.is_file() and bench.suffix == ".py" and
         not any(root.is_relative_to(ROOT/d) for d in ("browser","science","plans","lab","resources")),
         "Use a trusted Python entry and a separate output directory")
    root.mkdir(parents=True, exist_ok=False)
    profile = load(ROOT/"profiles/smoke.json")
    opening = int(wall())+6
    profile.update(name="window-control", select={"cases":list(CASES)},
                   schedule=dict(timezone="UTC", notBefore=iso(opening), until=iso(opening+WINDOW)))
    save(root/"profile.json", profile)
    plan = compile_plan(profile)
    need(len(plan.jobs) == 2 and plan.header["inputs"] is None, "Expected two synthetic tasks")
    first = _inspect(root, plan, opening, invoke(bench, root, plan, opening, True))
    resumed = _inspect(root, plan, opening, invoke(bench, root, plan, opening, False), first)
    need(load(root/"profile.json") == profile, "Control profile changed")
    result = dict(schema="sherloq.window-control/1", scope="cli-worker-launch-journal-receipts",
                  plan=plan.fingerprint, profileSha256=file_sha(root/"profile.json"),
                  schedule=profile["schedule"], invocationSeconds=BUDGET, first=first, resumed=resumed,
                  journalPrefixPreserved=True, firstRecordUnchanged=True, exitCode=0)
    result["sha256"] = sha(result)
    save(root/"window.json", result)
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bench", type=Path, default=ROOT/"bench.py")
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    try:
        print(encode(check(args.out, args.bench)).decode())
    except (ValueError, KeyError, TypeError, IndexError, AttributeError, OSError,
            subprocess.SubprocessError, KeyboardInterrupt) as err:
        print(encode(dict(schema="sherloq.window-control/1", exitCode=1, error=type(err).__name__,
                          reason=str(err) if isinstance(err, ControlError) else "Control interrupted or unavailable")).decode())
        sys.exit(1)
