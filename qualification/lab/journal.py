"""One durable, append-only event stream per shard. No controller daemon is required."""
from __future__ import annotations

import hashlib
import os
import time
from contextlib import contextmanager
from pathlib import Path
from uuid import uuid4

from .codec import Invalid, atomic, decode, encode, iso, load, need, save, sha
from .evidence import PRIORITY
from .startup import validate as validate_startup

MAX_EVENT = 4 * 1024**2


def _known_end(event):
    """A field response is a distinct transport record, outside the verdict priorities."""
    if event["status"] in PRIORITY:
        return True
    result=event.get("result") or {}
    return (event["status"]=="RECORDED" and event["final"] and
            result.get("collection") in ("received","receipts-only") and
            isinstance(result.get("observation"),dict) and "axes" not in result)


@contextmanager
def exclusive(directory):
    """The OS releases a dead writer's lock. Never force-remove another writer's lock."""
    directory.mkdir(exist_ok=True, parents=True)
    file = (directory / "owner.lock").open("a+b")
    try:
        try:
            if os.name == "nt":
                import msvcrt
                if not file.tell():
                    file.write(b".")
                    file.flush()
                file.seek(0)
                msvcrt.locking(file.fileno(), msvcrt.LK_NBLCK, 1)
            else:
                import fcntl
                fcntl.flock(file, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError as exc:
            raise Invalid("Campaign already has a writer") from exc
        yield
    finally:
        file.close()


def read_log(path, anchor, repair=False):
    """Only a torn trailing line can be isolated. Corrupt complete records stop replay."""
    link = anchor
    if not path.exists():
        return
    with path.open("r+b" if repair else "rb") as stream:
        index = 0
        while True:
            start = stream.tell()
            line = stream.readline(MAX_EVENT + 1)
            if not line:
                break
            need(len(line) <= MAX_EVENT, "Oversized journal event")
            if not line.endswith(b"\n"):
                if not repair:
                    raise Invalid("Uncommitted journal tail. Resume under the exclusive lock")
                # Preserve the exact bytes for diagnosis before restoring appendability.
                digest = hashlib.sha256(line).hexdigest()
                tail = path.parent / ("torn-" + digest + ".part")
                if not tail.exists():
                    atomic(tail, line)
                need(tail.read_bytes() == line, "Conflicting saved journal fragment")
                stream.truncate(start)
                stream.flush()
                os.fsync(stream.fileno())
                break
            index += 1
            event = decode(line)
            chain = event.pop("sha256")
            need(event["seq"] == index and event["previous"] == link and sha(event) == chain,
                 f"Journal chain broken at record {index}")
            link = chain
            yield {**event, "sha256": chain}


class State:
    """Replay gives the same state after a power loss, including the first incident."""
    def __init__(self, path, plan, shard, jobs, clock=time.time, witness=None):
        self.path = Path(path)
        self.clock = clock
        self.witness = witness
        self.shutdown_failed = False
        self.plan = plan
        self.shard = shard
        self.jobs = {job.id: job for job in jobs}
        self.manifest = {"plan": plan.header, "shard": shard}
        self.link = sha(self.manifest)
        self.seq = 0
        self.active = None
        self.device = None
        self.device_samples = []
        self.session = None
        self.sessions = 0
        self.started = None
        self.updated = None
        self.reason = None
        self.done = {}
        self.history = {}
        self.spent = {}
        self.proofs = {}
        self.failures = {}
        self.alerts = {}
        self.recent = {}
        self.stream = None

    @property
    def log(self):
        return self.path / "events.jsonl"

    def replay(self, repair=False):
        need(self.seq == 0, "State already replayed")
        header = self.path / "plan.json"
        if header.exists():
            need(load(header) == self.manifest,
                 "Plan changed (code, selection, inputs, build or partition). Use a new directory")
            need(self.log.is_file() or not (self.path / "diagnostic.json").exists(), "Missing journal")
        elif repair:
            need(not any((self.path / p).exists() for p in ("events.jsonl", "diagnostic.json", "summary.json")),
                 "Unidentified output directory")
            if getattr(self,"space",None):
                self.space.put(header,self.manifest)
            else:
                save(header, self.manifest)
        else:
            raise Invalid("Missing campaign plan")
        marker = self.path / "summary.json"
        anchors = [load(marker)] if marker.exists() else []
        # The full report is published first. A crash or partial restore can
        # leave the short summary behind it. Neither witness may roll back.
        report = self.path / "diagnostic.json"
        if report.exists():
            exported = load(report)
            need(isinstance(exported, dict) and isinstance(exported.get("summary"), dict),
                 "Invalid diagnostic witness")
            digest = exported.pop("sha256", None)
            need(digest == sha(exported), "Damaged diagnostic witness")
            anchors.append(exported["summary"])
        if self.witness is not None:
            anchors.append(self.witness)
        for prior in anchors:
            need(prior["plan"] == self.plan.fingerprint, "Unexpected summary plan")
        for e in read_log(self.log, self.link, repair=repair):
            self._apply(e)
            for prior in anchors:
                if self.seq == prior["events"]:
                    need(self.link == prior["head"], "History conflicts with the last exported summary")
        for prior in anchors:
            need(self.seq >= prior["events"], "Journal truncated after a published summary")
        return self

    @contextmanager
    def writer(self):
        with exclusive(self.path):
            self.replay(repair=True)
            with self.log.open("ab", buffering=0) as stream:
                self.stream = stream
                try:
                    yield self
                finally:
                    self.stream = None

    def append(self, kind, **data):
        need(self.stream is not None, "A writer lock is required")
        if kind in ("pulse", "checkpoint", "end"):
            active = self.active
            need(active and data["job"] == active["job"] and data["attempt"] == active["attempt"],
                 "Inapplicable receipt")
            need(data["elapsed"] >= active["elapsed"], "Nonmonotonic progress")
            if kind == "checkpoint":
                need(data["mode"] in self.jobs[active["job"]].modes and
                     data["mode"] not in self.proofs.get(active["job"], {}) and
                     sha(data["checkpoint"]) == data["digest"], "Invalid receipt")
            if kind == "end":
                need(_known_end(data), "Unknown result")
        e = dict(seq=self.seq + 1, previous=self.link, at=iso(self.clock()), kind=kind, **data)
        e["sha256"] = sha(e)
        raw = encode(e) + b"\n"
        need(len(raw) <= MAX_EVENT, "Event exceeds evidence limit")
        if getattr(self,"space",None):
            self.space.admit_event(self,e,len(raw))
        # No publication before durable acknowledgement. An I/O error is never a worker error.
        need(self.stream.write(raw) == len(raw), "Short journal write")
        os.fsync(self.stream.fileno())
        self._apply(e)

    def _apply(self, e):
        kind = e["kind"]
        self.seq, self.link = e["seq"], e["sha256"]
        self.started = self.started or e["at"]
        self.updated = e["at"]
        key = e.get("job")
        if key is not None:
            need(key in self.jobs and key not in self.done, "Unknown or already settled job")
        if kind == "session":
            need(self.active is None, "Cannot replace a busy session")
            if self.device:
                need(self.device["id"] == e["deviceId"], "Worker fingerprint changed")
            else:
                self.device = e["device"]
                need(self.device["id"] == e["deviceId"], "Inconsistent device")
            if self.device_samples and "closed" not in self.device_samples[-1]:
                self.device_samples[-1]["warning"] = "previous-close-unconfirmed"
            self.session = e["session"]
            self.sessions += 1
            self.device_samples.append({"session": self.session, "at": e["at"],
                                        "sample": e.get("sample", {})})
        elif kind == "start":
            need(self.active is None and self.device is not None, "Busy or missing worker")
            self.active = {"job": key, "attempt": e["attempt"], "start": e["at"],
                           "elapsed": 0.0, "phase": "dispatch", "session": self.session, "sequence": self.seq}
        elif kind == "closed":
            need(self.session == e["session"] and self.device_samples and
                 "closed" not in self.device_samples[-1], "Unexpected worker closure")
            self.device_samples[-1]["closed"] = e["at"]
            if e.get("returncode", 0) != 0:
                self.device_samples[-1].update(returncode=e["returncode"], warning="abnormal-exit-after-fault")
        elif kind in ("pulse", "checkpoint", "end"):
            active = self.active
            need(active and key == active["job"] and e["attempt"] == active["attempt"],
                 "Stale receipt in journal")
            need(e["elapsed"] >= active["elapsed"], "Nonmonotonic progress")
            active["elapsed"] = e["elapsed"]
            active["phase"] = e["phase"]
            if kind == "checkpoint":
                mode = e["mode"]
                ck = self.proofs.setdefault(key, {})
                need(mode in self.jobs[key].modes and mode not in ck, "Conflicting receipt")
                need(sha(e["checkpoint"]) == e["digest"], "Checkpoint digest mismatch")
                output = e["checkpoint"]["output"]
                receipts = active.setdefault("receipts", {})
                receipts[mode] = {"elapsed": e["elapsed"], "output": sha(output)}
                ck[mode] = e["checkpoint"]
                need(sum(ck[m]["output"].get("elapsedMs", 0) for m in receipts) <= e["elapsed"] * 1000 + 5,
                     "Receipt durations exceed their issuing attempt")
                self.alerts[key] = e.get("diagnostics", {})
            if kind == "end":
                self.spent[key] = self.spent.get(key, 0) + e["elapsed"]
                record = {**active, "end": e["at"], "status": e["status"]}
                if e.get("error"):
                    record["error"] = e["error"]
                if "storageIncident" in e:
                    need(not e["final"] and not self.proofs.get(key) and e["status"]=="FAILED_FUNCTIONAL",
                         "Invalid storage retry checkpoint")
                    record["storageIncident"] = e["storageIncident"]
                if e.get("diagnostics"):
                    record["diagnostics"] = e["diagnostics"]
                    if self.proofs.get(key):
                        self.alerts[key] = e["diagnostics"]
                self.history.setdefault(key, []).append(record)
                self.active = None
                if e["final"]:
                    result = e["result"]
                    need(result["status"] == e["status"] and _known_end(e), "Unknown status")
                    # An output already in a durable receipt is referred to once in the journal.
                    observation = result.get("observation")
                    if observation:
                        restored = [self.proofs[key][m["fromReceipt"]]["output"] if "fromReceipt" in m else m
                                    for m in observation["results"]]
                        result = dict(result, observation=dict(observation, results=restored))
                    self.done[key] = result
                    self._record_failure(key, result)
                    self.proofs.pop(key, None)
                    self.alerts.pop(key, None)
        elif kind == "skip":
            need(self.active is None and e["status"] in PRIORITY, "Invalid exclusion")
            self.done[key] = {"status": e["status"], "reason": e["reason"]}
            self.proofs.pop(key, None)
            self.alerts.pop(key, None)
        elif kind == "stop":
            need(self.active is None, "Cannot stop before saving the active case")
            self.reason = e["reason"]
        elif kind == "resume":
            self.reason = None
        elif kind in ("startup-error", "shutdown-error"):
            error = e["error"]
            if isinstance(error, dict) and "startup" in error:
                need(kind == "startup-error" and error.get("stage") == "startup",
                     "Unexpected startup evidence")
                validate_startup(error["startup"])
            self.shutdown_failed |= kind == "shutdown-error"
            self.failures[e["at"] + "/" + str(self.seq)] = e["error"]
        else:
            raise Invalid("Unknown journal event")

    def _failure_scope(self, job):
        # A private opening has a different numbered scenario for each file.
        # Group only openings of the same format, never unrelated UI panels.
        config = job.row["config"]
        return getattr(self.plan, "failure_scopes", {}).get(config, config)

    def _record_failure(self, key, report):
        job = self.jobs[key]
        config = self._failure_scope(job)
        status = report["status"]
        if status == "RECORDED":
            # Delivery succeeds even when the browser explicitly reports a failure.
            # Receipt references have already been resolved. Never infer failures
            # from a missing score, an unknown backend, or an unsupported mode.
            failed = [(m.get("requested"), m.get("error"), m.get("cleanupError"))
                      for m in report["observation"]["results"]
                      if (m.get("functional") == "failed" and m.get("error")) or m.get("cleanupError")]
            if not failed:
                self.recent.pop(config, None)
                return
            group = (status, sha(failed), job.modes)
        elif status in {"CRASHED", "TIMEOUT", "FAILED_FUNCTIONAL", "FAILED_CLEANUP", "HARNESS_ERROR"}:
            error = report.get("error") or {}
            group = (status, error.get("stage"), error.get("code"), job.modes)
        else:
            self.recent.pop(config, None)
            return
        last, count = self.recent.get(config, (None, 0))
        self.recent[config] = (group, count + 1 if group == last else 1)

    def quarantined(self, job):
        cutoff = self.plan.profile["limits"]["quarantineAfter"]
        group, count = self.recent.get(self._failure_scope(job), ((), 0))
        return cutoff and count >= cutoff and group[-1] == job.modes

    def start(self, job):
        attempt = uuid4().hex
        self.append("start", job=job.id, attempt=attempt)
        return attempt

    def finish(self, report, elapsed, phase, final, diagnostics=None):
        key = self.active["job"]
        status = report["status"]
        error = report.get("error")
        obs = report.get("observation")
        if obs:
            def compact(mode):
                name = mode["requested"]
                if self.proofs.get(key, {}).get(name, {}).get("output") == mode:
                    return {"fromReceipt": name}
                return mode
            report = dict(report, observation=dict(obs, results=[compact(m) for m in obs["results"]]))
        evidence = {"storageIncident": report} if not final and obs and status=="FAILED_FUNCTIONAL" else {}
        self.append("end", job=key, attempt=self.active["attempt"], status=status, **evidence,
                    final=final, result=report if final else None, error=error,
                    elapsed=round(elapsed, 6), phase=phase, diagnostics=diagnostics)

    def remaining(self, job):
        return max(0, job.budget - self.spent.get(job.id, 0.0))

    def pending(self):
        return [j for j in self.jobs.values() if j.id not in self.done]
