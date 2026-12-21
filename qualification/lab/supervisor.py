"""A bounded scheduler independent of the worker event loop, with durable per-mode receipts."""
from __future__ import annotations

from contextlib import contextmanager
import math
import shutil
import subprocess
import sys
from uuid import uuid4

from .calendar import Calendar, instant
from .codec import Invalid, iso, need, sha
from .evidence import (SUCCESSES, assemble, browser_events, classify, device_info,
                       unmet_capabilities, validate_checkpoint, storage_incident, source_for)
from .runtime import Clock, Fault, Stop, Watch, expect_attempt, unpack, worker
from .queueing import Ready

INFRASTRUCTURE_STOPS = frozenset(("startup-failed", "shutdown-failed", "schedule-expired",
                                   "no-fitting-window", "insufficient-session"))


class Coordinator:
    def __init__(self, state, inventory, *, inputs=None, launch=worker, clock=Clock, stop=None,
                 wait=False, max_seconds=0, max_jobs=0, notify=None, publish=None, deadline=math.inf,
                 yield_at=math.inf, release_by=math.inf):
        self.state = state
        self.inventory = inventory
        self.clock = clock
        self.stop = stop or Stop(state.path)
        self.launch = launch
        self.wait = wait
        self.inputs = inputs
        self.profile = state.plan.profile
        self.limits = self.profile["limits"]
        self.calendar = Calendar(self.profile["schedule"])
        self.reserved = self.limits["reserveSeconds"]
        ceilings = [v for v in (max_seconds, self.limits["stopAfterSeconds"]) if v]
        duration = min(ceilings, default=math.inf)
        self.run_end = min(deadline, self.clock.monotonic() + duration)
        self.yield_at = yield_at
        self.release_by = release_by
        self.max_jobs = min((n for n in (max_jobs, self.limits["maxCases"]) if n), default=math.inf)
        self.issued = 0
        self.notify = notify or (lambda data: None)
        self.publish = publish or (lambda state: None)
        self.storage_check = 0
        self.slot_start = -math.inf
        self.hard_end = self.slot_end = self.session_end = math.inf
        # A failed observation did not purchase any time on the next attempt.
        # Charge a fresh admission estimate even after a very long interruption.
        self.ready = Ready(state, estimate=(lambda job: job.budget) if self.collection else None)
        self.events = {}
        self.interrupted = None

    def _emit(self, **event):
        self.notify({"at": iso(self.clock.wall()), **event})

    def _disk_ok(self):
        return shutil.disk_usage(self.state.path).free >= self.limits["minFreeMiB"] * 2**20

    def _cutoff(self):
        current = self.clock.monotonic()
        if self.stop.signalled:
            raise Fault("INTERRUPTED", "signal", retry=True)
        if current >= self.storage_check:
            if not self._disk_ok():
                raise Fault("INTERRUPTED", "disk-guard", retry=True)
            self.storage_check = current + 5
        now = self.clock.wall()
        if now < self.slot_start:
            return 0
        return min(self.slot_end - now, self.hard_end - current, self.run_end - current,
                   self.session_end - current) - self.reserved

    def _recover(self):
        active = self.state.active
        if not active:
            return
        job = self.state.jobs[active["job"]]
        # An abnormal death cannot be timed exactly. Debit the last durable timestamp
        # and at most one contact interval of uncertainty, never all offline time.
        age = max(0, self.clock.wall() - instant(active["start"]))
        charged = max(active["elapsed"], min(self.state.remaining(job), age,
                                                active["elapsed"] + self.limits["contactSeconds"]))
        report = {"status": "INTERRUPTED", "error": {"code": "lost-supervisor",
                  "stage": active["phase"], "timing": "bounded-estimate"}}
        final = self._terminal(job, charged)
        self.state.finish(report, charged, active["phase"], final)

    def _terminal(self, job, elapsed):
        return (len(self.state.history.get(job.id, [])) + 1 >= self.limits["attempts"]
                or not self.collection and self.state.remaining(job) - elapsed < 0.001)

    def _session(self, process, start=None):
        if start is None:
            start = self.clock.monotonic()

        def remaining():
            left = self._cutoff()
            if left <= 0:
                raise Fault("INTERRUPTED", "window-closed")
            startup = self.limits["startupSeconds"] - (self.clock.monotonic() - start)
            if startup <= 0:
                raise Fault("TIMEOUT", "startup-timeout", retry=True)
            return min(left, startup)

        remaining()
        ready = unpack(process.receive(remaining))
        remaining()
        try:
            device = device_info(ready, self.state.plan, self.inventory)
            if self.state.device:
                need(self.state.device["id"] == device["id"], "Browser or hardware differs from the original session")
        except (ValueError, KeyError, TypeError, AttributeError) as exc:
            raise Fault("HARNESS_ERROR", "preflight-mismatch", str(exc)) from exc
        remaining()
        missing = unmet_capabilities(device, self.profile["requirements"])
        if missing:
            self.state.append("startup-error", error={"stage": "preflight", "code": "capabilities",
                              "missing": missing, "device": device})
            return False
        session = uuid4().hex
        sample = {k: device["hardware"].get(k) for k in
                  ("allocation", "transfer", "dispatch", "errors", "recovery")}
        sample["chromiumGPU"] = device.get("chromiumGPU")
        sample["adapterRequest"] = device["hardware"].get("adapterRequest")
        if ready.get("warnings"):
            sample["startupWarnings"] = ready["warnings"]
        self.state.append("session", session=session, deviceId=device["id"], sample=sample,
                          **({"device": device} if self.state.device is None else {}))
        self._emit(session=self.state.sessions, target=self.profile["target"],
                   version=device["version"], device=device["id"])
        return True

    collection = False

    def _undelivered(self,job,attempt,watch,reason,payload):
        """Collection drivers may preserve bounded evidence outside the accepted receipts."""

    def _progress(self, job, attempt, watch, detail, current):
        elapsed = watch.elapsed()
        if elapsed - self.state.active["elapsed"] >= min(10, self.limits["contactSeconds"] / 2):
            self.state.append("pulse", job=job.id, attempt=attempt, phase=watch.phase, elapsed=elapsed)

    def _report(self, result, job, failures, warnings, todo):
        state = self.state
        verdict = classify(result, failures, state.device, self.profile["requirements"],
                           recovered=bool(state.history.get(job.id)))
        if warnings:
            verdict["warnings"] = warnings
        if not todo and verdict["status"] in SUCCESSES:
            verdict.update(status="INCONCLUSIVE", error={"code": "missing-final-ack", "stage": "recovery"})
        return verdict

    def _call(self, process, job, attempt, watch):
        state = self.state
        prior = dict(state.proofs.get(job.id, {}))
        todo = [m for m in job.modes if m not in prior]
        fresh = {}
        reply = {}
        history = state.alerts.get(job.id, {})
        self.events = history
        current = {"failures": [], "warnings": []}
        if todo:
            message = {"attempt": attempt, "row": job.row, "modes": todo,
                       "timeout": None if self.collection else max(1, math.floor(watch.budget * 1000))}
            if self.collection:
                message["collect"] = True
            process.send(message, watch.left)
            while True:
                message = process.receive(watch.left)
                if message.get("attempt") == attempt and (message.get("type") != "progress" or
                        (isinstance(message.get("detail"), dict) and (message["detail"].get("receipt")
                         or self.collection and "failures" in message))):
                    try:
                        latest = {key: browser_events(message.get(key, [])) for key in current}
                        for k, previous in current.items():
                            need(latest[k][:len(previous)] == previous, "Worker dropped a browser diagnostic")
                        current = latest
                        self.events = {key: history.get(key, []) + events for key, events in current.items()}
                    except (ValueError, KeyError, TypeError) as exc:
                        raise Fault("HARNESS_ERROR", "invalid-diagnostics", str(exc)) from exc
                answer = expect_attempt(message, attempt)
                if answer.get("type") == "result":
                    reply = answer
                    break
                if answer.get("type") != "progress" or not isinstance(answer.get("detail"), dict):
                    raise Fault("HARNESS_ERROR", "unknown-worker-event")
                detail = answer["detail"]
                receipt = detail.get("receipt")
                if receipt is not None:
                    try:
                        mode, checkpoint = validate_checkpoint(job, detail, {**prior, **fresh}, todo,collect=self.collection)
                        # The browser runs each mode sequentially. A retransmitted
                        # checkpoint belongs to its original interval only.
                        receipts = {**fresh, mode: checkpoint}
                        need(sum(ck["output"].get("elapsedMs", 0) for ck in receipts.values())
                             <= 1000 * watch.elapsed() + 5, "Mode receipts exceed attempt interval")
                    except (ValueError, KeyError, AttributeError, TypeError, IndexError, OverflowError) as exc:
                        self._undelivered(job,attempt,watch,"invalid-receipt",detail)
                        raise Fault("HARNESS_ERROR", "invalid-receipt", str(exc)) from exc
                    if mode not in fresh:
                        watch.touch("complete", receipt)
                        if self.collection:
                            # The first message after contact resumes may be
                            # the final checkpoint. It bypasses _progress.
                            watch.transport_progress(detail)
                        state.append("checkpoint", job=job.id, attempt=attempt, phase=watch.phase,
                                     mode=mode, checkpoint=checkpoint, digest=sha(checkpoint),
                                     elapsed=watch.elapsed(), diagnostics=self.events)
                        fresh[mode] = checkpoint
                        continue
                watch.touch(detail.get("phase", "unknown"))
                self._progress(job,attempt,watch,detail,current)
        try:
            result = assemble(job, reply, prior, fresh,collect=self.collection)
            for attempt_info in state.history.get(job.id, []):
                prior_failure = attempt_info.get("storageIncident")
                if prior_failure and source_for(result):
                    need(source_for(prior_failure["observation"]) == source_for(result),
                         "Input differs from the original failed export")
            if not self.collection and "elapsedMs" in result:
                need(result["elapsedMs"] <= 1000 * watch.elapsed() + 5,
                     "Browser time outside supervisor interval")
            failures = self.events.get("failures", [])
            warnings = self.events.get("warnings", [])
            need(isinstance(failures, list) and isinstance(warnings, list), "Invalid browser diagnostics")
            # An interrupted browser may have committed the last result before
            # acknowledging delivery of its asynchronous errors. Flag this gap.
            if not todo:
                warnings = warnings + [{"kind": "recovered-from-receipts"}]
            verdict = self._report(result,job,failures,warnings,todo)
            watch.left()
            return verdict
        except Fault as failure:
            if reply:
                self._undelivered(job,attempt,watch,"outside-budget",reply.get("result"))
            raise
        except (KeyError, ValueError, TypeError, AttributeError, IndexError, OverflowError) as exc:
            self._undelivered(job,attempt,watch,"invalid-evidence",reply.get("result"))
            raise Fault("HARNESS_ERROR", "invalid-evidence", str(exc)) from exc

    def _watch(self, remaining):
        return Watch(self.clock, remaining, self.limits["contactSeconds"], self.limits["stallSeconds"],
                     self._cutoff)

    def _execute(self, process, job):
        state = self.state
        remaining = state.remaining(job)
        attempt = state.start(job)
        watch = self._watch(remaining)
        self.issued += 1
        restart = False
        try:
            report = self._call(process, job, attempt, watch)
            # Never rerun a deterministic mismatch. Fence a broken context before the next case.
            final = True
            restart = any(item["status"] in ("HARNESS_ERROR", "FAILED_CLEANUP", "CRASHED", "TIMEOUT")
                          or item.get("axes", {}).get("cleanup") == "FAILED_CLEANUP"
                          for item in (report, *report.get("modes", ())))
            if (self.limits.get("storageRetries") and not state.proofs.get(job.id)
                    and not self._terminal(job, watch.elapsed())
                    and not any("storageIncident" in a for a in state.history.get(job.id, []))
                    and storage_incident(job, report)):
                final = False
                restart = True
        except Fault as failure:
            self.worker_fault = True
            report = failure.report(watch.phase)
            final = not failure.retry or self._terminal(job, watch.elapsed())
            restart = True
            if failure.status == "INTERRUPTED":
                self.interrupted = failure.code
        elapsed = watch.elapsed()
        if not self.collection and report["status"] in SUCCESSES and elapsed > remaining:
            self._undelivered(job,attempt,watch,"outside-budget",report.get("observation"))
            elapsed=watch.elapsed()
            report = Fault("TIMEOUT", "case-deadline").report(watch.phase)
            restart = True
        state.finish(report, elapsed, watch.phase, final, self.events if not final or
                     "observation" not in report else None)
        if not final:
            self.ready.add(job)
        self._emit(case=job.row["id"], attempt=attempt, status=report["status"], final=final,
                   done=len(state.done), selected=len(state.jobs))
        return restart

    def _reason(self):
        if self.interrupted:
            return self.interrupted
        if self.stop():
            return "pause"
        if self.issued >= self.max_jobs:
            return "case-limit"
        if self.clock.monotonic() >= self.run_end:
            return "invocation-limit"
        if not self._disk_ok():
            return "disk-guard"
        # Reconsider competing windows only at the boundaries between jobs.
        if self.clock.wall() >= self.yield_at:
            return "priority-window"
        return None

    def _choose_window(self):
        minimum = self.ready.minimum() + self.limits["startupSeconds"] + self.reserved
        last = None
        while True:
            reason = self._reason()
            if reason:
                return reason
            now = self.clock.wall()
            slot = self.calendar.next(now, minimum)
            if not slot:
                return "schedule-expired" if now >= self.calendar.upper else "no-fitting-window"
            delay = max(slot.start - now, 0)
            if delay + minimum > self.run_end - self.clock.monotonic():
                return "invocation-limit"
            if delay <= 0:
                if minimum > self.release_by - now:
                    return "priority-window"
                self.slot_start, self.slot_end = slot.start, slot.end
                self.hard_end = self.clock.monotonic() + (slot.end - now)
                return None
            if last != slot.start:
                self._emit(waitingFor=iso(slot.start))
                last = slot.start
            if not self.wait:
                return "outside-window"
            if self.state.reason != "waiting":
                self.state.append("stop", reason="waiting")
                self.publish(self.state)
            self.clock.wait(min(1, delay))

    @contextmanager
    def _scoped_worker(self):
        previous = self.state.session
        self.worker_fault = False
        settings={"gpu_launch":self.profile["gpuLaunch"]} if self.profile.get("gpuLaunch") else {}
        manager = self.launch(self.profile["target"], self.inputs, **settings)
        process = manager.__enter__()
        try:
            yield process
        finally:
            # A failure during teardown is different from a failed launch. Retain
            # it even if the last result had already been durably acknowledged.
            try:
                manager.__exit__(*sys.exc_info())
                code = getattr(process, "returncode", 0)
                if code == 75:
                    raise Fault("HARNESS_ERROR", "closure-refused", str(code))
                if self.state.session != previous and code != 0 and not self.worker_fault:
                    raise Fault("HARNESS_ERROR", "abnormal-exit", str(code))
            except (OSError, subprocess.SubprocessError, Fault) as exc:
                detail = f"{exc.code} {exc.detail}" if isinstance(exc, Fault) else type(exc).__name__
                fault = Fault("HARNESS_ERROR", "shutdown-failed", detail)
                self.state.append("shutdown-error", error=fault.report("shutdown")["error"])
                raise fault from exc
            if self.state.session != previous:
                self.state.append("closed", session=self.state.session, returncode=code)

    def _run_session(self):
        duration = self.limits["sessionSeconds"] or math.inf
        launched = self.clock.monotonic()
        self.session_end = launched + duration
        with self._scoped_worker() as process:
            if not self._session(process, launched):
                return "missing-capabilities"
            issued = 0
            while self.ready:
                reason = self._reason()
                if reason:
                    return reason
                available = self._cutoff()
                until_priority = self.release_by - self.clock.wall() - self.reserved
                # Skip long jobs near a closing boundary. Other eligible cases can still run.
                job = self.ready.pop(min(available, until_priority), self._reason)
                reason = self._reason()
                if reason:
                    return reason
                if job is None:
                    if self.ready and until_priority < self.ready.minimum():
                        return "priority-window"
                    if self.ready and (self.clock.wall() < self.slot_start or
                            min(self.slot_end - self.clock.wall(), self.hard_end - self.clock.monotonic())
                            - self.reserved < self.ready.minimum()):
                        return "window-closed"
                    if self.ready and self.run_end - self.clock.monotonic() - self.reserved < self.ready.minimum():
                        return "invocation-limit"
                    return "insufficient-session" if not issued and self.ready else None
                if self.ready.estimate(job) > self._cutoff():
                    self.ready.add(job)
                    return None
                if issued and any("storageIncident" in a for a in self.state.history.get(job.id, ())):
                    # A different case may have run while this retry was queued.
                    self.ready.add(job)
                    return None
                issued += 1
                restart = self._execute(process, job)
                if self.interrupted:
                    return self.interrupted
                if restart or issued == self.limits["jobsPerSession"]:
                    return None
        return None

    def run(self):
        """Return 0 for an accepted shard, 2 for findings, 3 for a resumable pause, 1 for infrastructure."""
        state = self.state
        self._recover()
        if (not state.pending() and state.device_samples and "closed" not in state.device_samples[-1]
                and not state.shutdown_failed):
            state.append("shutdown-error", error={"stage": "shutdown", "code": "shutdown-unconfirmed"})
        if not state.shutdown_failed and state.pending() and not self._reason():
            # A second invocation with no eligible window should return the
            # very same journal, rather than a new pair of resume/stop events.
            if not self.collection or state.seq==0 or any(j.blocked() for j in state.pending()):
                state.append("resume")
            self.ready.fill(self._reason)
        startup_faults = 0
        reason = self._reason()
        while self.ready:
            reason = self._choose_window()
            if reason:
                break
            if state.reason == "waiting" or self.collection and state.reason:
                state.append("resume")
            try:
                reason = self._run_session()
                startup_faults = 0
            except Fault as failure:
                if state.shutdown_failed:
                    reason = "shutdown-failed"
                    break
                startup_faults += 1
                state.append("startup-error", error=failure.report("startup")["error"])
                if failure.status == "INTERRUPTED":
                    reason = failure.code
                elif failure.retry and startup_faults < self.limits["attempts"]:
                    continue
                else:
                    reason = "startup-failed"
            if reason == "window-closed" and self.wait and self.ready:
                self.interrupted = None
                continue
            if reason or not self.ready:
                break
        if not self._disk_ok():
            reason = "disk-guard"
        elif state.shutdown_failed:
            reason = "shutdown-failed"
        elif not state.pending() and not self.interrupted:
            reason = "finished"
        if state.reason != reason:
            state.append("stop", reason=reason)
        if reason == "disk-guard":
            return 3
        published = self.publish(state)
        if isinstance(published,dict) and "exitCode" in published:
            return published["exitCode"]
        if reason in INFRASTRUCTURE_STOPS:
            return 1
        if state.pending():
            return 3
        return exit_code(state.done.values())


def exit_code(records):
    statuses = [r["status"] for r in records]
    if "HARNESS_ERROR" in statuses:
        return 1
    if not any(s in SUCCESSES for s in statuses) or any(s not in SUCCESSES | {"SKIPPED"} for s in statuses):
        return 2
    return 0
