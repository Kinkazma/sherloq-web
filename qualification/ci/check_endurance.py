"""Exercise the real supervisor and journal with a virtual clock and a synthetic transport."""
from __future__ import annotations

import argparse
from collections import Counter
from math import ceil
from pathlib import Path
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.dont_write_bytecode = True

from lab.calendar import instant
from lab.codec import Invalid, encode, iso, sha
from lab.journal import State, read_log
from lab.report import snapshot, verify
from lab.runtime import Fault
from lab.supervisor import Coordinator
from tests.support import Factory, FakeClock, answer, checkpoint, inventory, make, raw, ready

CASES = ("inspection.adjust-default-1mp", "detail.gradient-sobel-1mp")
REPEAT = 50
TASKS = len(CASES)*REPEAT
HORIZON = 20*3600
WAIT, GAP, STARTUP, RESERVE = 60, 300, 2, 15
STALL, MISMATCH, CUT = 17, 36, 50  # One-based dispatch ordinals in the first invocation.
MODES = ["cpu", "auto"]


class ControlError(Invalid):
    """Only these fixed explanations can be copied to the CLI."""


def need(condition, reason):
    if not condition:
        raise ControlError(reason)


def _plan(clock, case_seconds):
    need(type(case_seconds) is int and case_seconds > 0, "Expected positive integer seconds")
    # Leave room for one full timeout and one more full admission near closing.
    # Simulated message spacing is deliberately sparse to limit journal writes.
    available = HORIZON - GAP - STARTUP*(TASKS+1) - RESERVE - 2*case_seconds
    need(available >= 2*TASKS, "These two full admissions cannot fit this twenty-hour scenario")
    step = min(330, case_seconds/4, available//(2*TASKS))
    opening = clock.wall()+WAIT
    schedule = dict(timezone="UTC", notBefore=iso(opening), until=iso(opening+HORIZON))
    spec = raw(name="endurance-simulation", select={"cases": list(CASES)}, repeat=REPEAT,
               modes=MODES, alternate=False, schedule=schedule,
               limits=dict(caseSeconds=case_seconds, startupSeconds=5, reserveSeconds=RESERVE,
                           contactSeconds=360, stallSeconds=0, attempts=2, jobsPerSession=10))
    plan = make(spec)
    need(len(plan.jobs) == TASKS and all(not job.blocked() for job in plan.jobs),
         "Synthetic control cases unavailable")
    return plan, opening, step


def _messages(request, position, step, cap):
    if position == STALL:
        # No acknowledgement or progress receipt. The last delivery is due
        # exactly at the deadline and must be rejected by the real Watch.
        remaining = cap
        while remaining:
            delay = min(remaining, 120, cap/4)
            remaining -= delay
            yield delay, dict(type="progress", attempt=request["attempt"], detail={"phase": "heartbeat"})
        raise ControlError("Heartbeats extended the case deadline")
    reply = answer(request)
    for mode, result in zip(request["modes"], reply["result"]["results"]):
        if position == MISMATCH and mode == "cpu":
            # Report a failed property despite a functionally completed call.
            science = result["outputs"][0]["science"]
            probe = next(c for c in science["checks"] if c["id"] in ("rgb8-and-alpha", "vertical-steps"))
            probe["ok"] = False
            science["status"] = "FAILED_NUMERICAL"
        ck = checkpoint(request, mode)
        ck["detail"]["checkpoint"]["output"] = result
        yield step, ck
        if position == CUT:
            yield step, Fault("CRASHED", "simulated-disconnect", retry=True)
            raise ControlError("Transport continued after disconnect")
    yield 0, reply


class _Transport(Factory):
    def __init__(self, clock, step, cap, offset):
        self.started = []
        self.beats = Counter()

        def boot(index):
            self.started.append(clock.wall())
            return [(STARTUP, ready())]

        super().__init__(clock, lambda job, i: _messages(job, offset+i, step, cap), boot)

    def receive(self, remaining):
        event = super().receive(remaining)
        if event.get("detail", {}).get("phase") == "heartbeat":
            self.beats[event["attempt"]] += 1
        return event


def _invoke(path, plan, clock, opening, step, witness=None):
    jobs, scope = plan.shard(1, 1)
    transport = _Transport(clock, step, plan.profile["limits"]["caseSeconds"],
                           witness["attempts"] if witness else 0)
    with State(path, plan, scope, jobs, clock=clock.wall, witness=witness).writer() as state:
        code = Coordinator(state, inventory(), launch=transport, clock=clock, wait=True,
                           max_jobs=0 if witness else CUT).run()
    need(transport.launches == transport.closed == len(transport.started) > 0 and
         all(opening <= at < opening+HORIZON for at in transport.started),
         "Unclosed session or launch outside the window")
    # Verify a fresh reader, not only the in-memory state left by the scheduler.
    replay = State(path, plan, scope, jobs, witness=witness).replay()
    doc = snapshot(replay)
    summary = verify(doc)
    need(snapshot(state)["sha256"] == doc["sha256"] and summary["exitCode"] == code,
         "Journal replay and supervisor disagree")
    need(all(s.get("closed") for s in doc["sessions"]) and not doc["infrastructure"],
         "Unexpected shutdown or startup failure")
    return doc, transport


def _audit(path, plan, opening, first, final, transports):
    prior, summary = first["summary"], final["summary"]
    cap = plan.profile["limits"]["caseSeconds"]
    need((prior["exitCode"], prior["reason"], prior["attempts"], prior["finished"], prior["pending"])
         == (3, "case-limit", CUT, CUT-1, TASKS-CUT+1), "First invocation did not pause after the cut")
    need((summary["exitCode"], summary["reason"], summary["pending"], summary["attempts"])
         == (2, "finished", 0, TASKS+1), "Unexpected final outcome")
    need(summary["byStatus"] == {"PASSED": TASKS-3, "PASSED_WITH_RECOVERY": 1,
                                 "FAILED_NUMERICAL": 1, "TIMEOUT": 1},
         "Missing or unexpected finding")
    rows = {r["request"]["id"]: r for r in final["records"]}
    settled = {r["request"]["id"]: sha(r) for r in first["records"] if r["result"]}
    need(len(settled) == CUT-1 and all(sha(rows[k]) == v for k, v in settled.items()),
         "A previously settled record changed")
    calls = [call for t in transports for call in t.jobs]
    sessions = [at for t in transports for at in t.started]
    need(len(calls) == TASKS+1 and len(sessions) == summary["sessions"] > 2 and
         sessions[0] == opening and sessions[transports[0].launches] == instant(prior["updated"])+GAP,
         "Launch, pause or dispatch count mismatch")
    receipts, seen, starts, projection, stops = {}, set(), [], [], []
    counts = Counter()
    last = opening-WAIT
    anchor = sha(dict(plan=plan.header, shard=final["partition"]))
    for e in read_log(path/"events.jsonl", anchor):
        now, kind, key = instant(e["at"]), e["kind"], e.get("job")
        counts[kind] += 1
        need(last <= now < opening+HORIZON and
             (now >= opening or kind in ("resume", "stop")), "Event beyond the simulated bounds")
        last = now
        if e["seq"] == prior["events"]:
            need(e["sha256"] == prior["head"] and kind == "stop", "Overwritten first journal prefix")
        if kind == "stop":
            stops.append(e["reason"])
        if kind == "start":
            request = calls[len(starts)]
            starts.append(key)
            need(request["attempt"] == e["attempt"] and request["row"]["id"] == rows[key]["request"]["case"]
                 and not (e["seq"] > prior["events"] and key in settled), "Replayed or mismatched dispatch")
            modes = request["modes"]
            need(modes == [m for m in MODES if (key, m) not in receipts] and
                 now+request["timeout"]/1000+RESERVE <= opening+HORIZON,
                 "Replayed receipt or insufficient time at dispatch")
            budget = cap-sum(a["elapsed"] for a in rows[key]["attempts"] if a["sequence"] < e["seq"])
            need(request["timeout"] == int(1000*budget), "A retry received a fresh budget")
        if kind == "checkpoint":
            token = (key, e["mode"])
            need(token not in receipts, "A mode was acknowledged twice")
            receipts[token] = e["digest"]
        if kind == "end" and e["final"]:
            need(key not in seen, "Duplicate terminal event")
            seen.add(key)
        # Keep the decision sequence reproducible. Session and attempt UUIDs
        # and their hash-chain references are different in every real journal.
        projection.append([now-opening, kind, key, e.get("elapsed"), e.get("status"),
                           e.get("mode"), e.get("digest"), e.get("reason")])
    need(len(starts) == len(calls) and seen == set(rows) and counts["closed"] == counts["session"]
         == len(sessions) and len(receipts) == 2*(TASKS-1), "Incomplete receipts or closures")
    need(stops == ["waiting", "case-limit", "finished"] and last == instant(summary["updated"])
         and len(projection) == summary["events"], "Invalid pause, waiting or closing sequence")
    stalled, failed, cut = (starts[i-1] for i in (STALL, MISMATCH, CUT))
    need(Counter(starts) == Counter({k: 2 if k == cut else 1 for k in rows}),
         "Unexpected retries or skipped requests")
    timeout = rows[stalled]["attempts"][0]
    beats = transports[0].beats[timeout["attempt"]]
    need(timeout["status"] == "TIMEOUT" and timeout["error"]["code"] == "case-deadline"
         and timeout["elapsed"] == cap and timeout["phase"] == "dispatch"
         and beats == ceil(cap/min(120, cap/4))-1
         and all((stalled, mode) not in receipts for mode in MODES)
         and rows[starts[STALL]]["attempts"][0]["session"] != timeout["session"],
         "Timeout, liveness or worker replacement not established")
    mismatch = rows[failed]["result"]
    need(mismatch["status"] == mismatch["axes"]["scientific"] == "FAILED_NUMERICAL"
         and mismatch["axes"]["functional"] == "PASSED" and failed in settled,
         "Numerical failure hidden by completion")
    pending = next(r for r in first["records"] if r["request"]["id"] == cut)
    before, after = rows[cut]["attempts"]
    result = rows[cut]["result"]
    restored = result["observation"]
    need(pending.get("pendingReceipts") == {"cpu": receipts[cut, "cpu"]} and
         before["status"] == "CRASHED" and before["error"]["code"] == "simulated-disconnect" and
         before["session"] != after["session"] and 0 < before["elapsed"] < cap and
         0 < after["elapsed"] <= cap-before["elapsed"] and
         result["status"] == "PASSED_WITH_RECOVERY" and restored["restoredModes"] == ["cpu"] and
         result["axes"]["differential"] == "INCONCLUSIVE" and
         sha(dict(inputs=restored["inputs"], output=restored["results"][0])) == receipts[cut, "cpu"],
         "Unverified partial recovery")
    fields = ("exitCode", "reason", "attempts", "finished", "pending", "accepted", "sessions", "byStatus")
    return dict(schema="sherloq.endurance-control/1", scope="supervisor-journal-recovery", simulated=True,
                tasks=TASKS, distinctCases=len(CASES), repeat=REPEAT, cases=list(CASES), modes=MODES.copy(),
                horizonSeconds=HORIZON, caseSeconds=cap, waitSeconds=WAIT, simulatedGapSeconds=GAP,
                first={k: prior[k] for k in fields}, resumed={k: summary[k] for k in fields},
                deadline=dict(dispatch=STALL, heartbeats=beats, code="case-deadline", chargedSeconds=cap),
                recovery=dict(dispatch=CUT, restored="cpu", retried="auto", chargedBefore=before["elapsed"],
                              remainingSeconds=cap-before["elapsed"], settledUnchanged=len(settled)),
                numerical=dict(dispatch=MISMATCH, status=mismatch["status"]), closedSessions=len(sessions),
                acknowledgedModes=len(receipts), repeatedAcknowledgements=0, traceSha256=sha(projection),
                exitCode=0)


def _exercise(path, case_seconds):
    clock = FakeClock()
    plan, opening, step = _plan(clock, case_seconds)
    first, a = _invoke(path, plan, clock, opening, step)
    # Rebuild from the same scenario. The second scheduler gets a fresh clock
    # and only the old journal and summary as evidence of previous work.
    clock = FakeClock()
    resumed, start, spacing = _plan(clock, case_seconds)
    need((resumed.fingerprint, start, spacing) == (plan.fingerprint, opening, step),
         "Profile reconstruction changed")
    clock.wait(instant(first["summary"]["updated"])+GAP-clock.wall())
    final, b = _invoke(path, resumed, clock, start, spacing, first["summary"])
    return path, resumed, start, first, final, (a, b)


def check(case_seconds=2400):
    with tempfile.TemporaryDirectory(dir=ROOT/"ci", prefix=".endurance-") as directory:
        result = _audit(*_exercise(Path(directory), case_seconds))
    return dict(result, sha256=sha(result))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--case-seconds", type=int, default=2400)
    args = parser.parse_args()
    try:
        print(encode(check(args.case_seconds)).decode())
    except (ValueError, OSError, AttributeError, IndexError, KeyError, TypeError, StopIteration) as error:
        print(encode(dict(schema="sherloq.endurance-control/1", simulated=True, exitCode=1,
                          error=str(error) if isinstance(error, ControlError) else type(error).__name__)).decode())
        sys.exit(1)
