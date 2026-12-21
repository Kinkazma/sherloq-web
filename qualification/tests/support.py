"""Synthetic *worker protocol*, never a source of product qualification."""
from __future__ import annotations

from contextlib import contextmanager
from copy import deepcopy
from functools import lru_cache
import random

from lab.calendar import instant
from lab.codec import sha
from lab.plan import compile_plan
from lab.runtime import Fault
from lab.journal import State
from lab.report import publish
from lab.supervisor import Coordinator
from plans import catalog


def _edition():
    # Each registration has its own temporary declaration. A fake ready
    # message must follow the same binding as the plan, also after exit.
    path=catalog.CATALOG
    stat=path.stat()
    return path,stat.st_ino,stat.st_size,stat.st_mtime_ns


@lru_cache(maxsize=4)
def _bound(loader,edition):
    return loader()


def inventory():
    return _bound(catalog.inventory,_edition())


def cases():
    return _bound(catalog.cases,_edition())


def raw(**overrides):
    spec = {"name": "protocol-tests", "schema": "sherloq.profile/1",
            "select": {"cases": ["file.hex-default-1mp", "file.digest-default-1mp"]},
            "modes": ["cpu"], "limits": {"caseSeconds": 20, "startupSeconds": 5,
            "reserveSeconds": 1, "contactSeconds": 6, "stallSeconds": 10, "attempts": 2},
            "requirements": {"axes": ["functional", "scientific", "cleanup", "acceleration"]}}
    spec.update(overrides)
    return spec


def make(profile=None, **options):
    return compile_plan(raw(**options) if profile is None else profile,
                        source=sha("protocol-tests"), catalog=cases(), inventory=inventory())


def ready(**changes):
    data = inventory()
    build = data["identity"]
    message = {"type": "ready", "version": "unit-test-1", "target": "chromium", "platform": "test",
               "arch": "test", "hardware": {"arithmetic": True, "software": False,
               "adapter": True, "secure": True, "threads": 4, "limits": {"maxBufferSize": 128 * 2**20}},
               "appVersion": build["version"], "engineVersion": build["engineVersion"],
               "increment": build["increment"], "dependency": build["dependency"],
               "commit": build["engineCommit"], "inputs": None,
               "assets": {k: v["sha256"] for k, v in data["sources"].items()},
               "catalog": [{k: row[k] for k in ("id", "operation", "external", "gpu", "gpuOnly")}
                           for row in data["batch"]]}
    message.update(changes)
    return message


def mode(row, name="cpu", fingerprint=None):
    if fingerprint is None:
        fingerprint = sha(row["fixture"])
    actual = {"auto":"cpu","accelerated":"mixed"}.get(name,name)
    backend = "webgpu" if name in ("mixed","accelerated") or row.get("gpuOnly") else name
    route = "hybrid" if actual=="mixed" else actual
    receipt=dict(schema="sherloq.useful-operation/1",operation=row["operation"],cache="miss",
                  actualBackend=route,actualCpuWork=actual!="webgpu",actualGpuWork=actual!="cpu",
                  completedAfterAck=True,numericAdmissible=True)
    tags=["usefulWork."+route]+(["hardware-arithmetic"] if actual!="cpu" else [])
    scope={"file.digest":"encoded-bytes/sha256","file.hex":"encoded-bytes/window",
           "metadata.structure":"jpeg/dimensions-orientation-gps","metadata.location":"exif/gps",
           "inspection.adjust":"inspection.adjust/rgb8-export-exact",
           "detail.gradient":"gradient/sobel-vertical-step-directions",
           "ela.classic":"ela/jpeg-admissible-levels"}.get(row["operation"],"none")
    from lab.oracles import required_checks
    checks=sorted(required_checks(row["operation"],scope,row["params"]))
    output = {"state": "done", "requestedByEngine": backend, "inputSha256": fingerprint, "pixelSha256": sha("decoded"),
              "domainSha256": sha("domain"), "modelRequired": False, "modelSha256": None,
              "operation": row["operation"], "params": row["params"], "width": 1000, "height": 1000,
              "actual": actual, "acceleration": "proven", "evidence": tags, "receipt":receipt,
              "hardwareGPU": actual != "cpu",
              "files": [{"ext": "json", "role": "result", "bytes": 128, "hash": sha("file")}],
              "science": {"schema": "sherloq.oracle/1", "status": "PASSED" if checks else "INCONCLUSIVE",
                          "scope": scope, "checks": [{"id": c, "ok": True} for c in checks]}}
    return {"requested": name, "backend": backend, "actual": actual, "functional": "passed", "batchMs": 15,
            "importMs": 3, "order": [0], "outputs": [output], "acceleration": "proven",
            "lifecycle": {"failures": [], "anomalies": [],
                          "phases": {"cleaned": {"batch": {"running": False, "images": 0, "studies": 0,
                                                          "artifacts": {"files": 0, "bytes": 0}}}},
                          "cleanup": [{"ok": True, "action": action} for action in ("unload", "clear", "dispose")]}}


def answer(job, *, fingerprint=None, changes=None):
    row = job["row"]
    source = fingerprint or sha(row["fixture"])
    result = {k: row[k] for k in ("id", "config", "operation", "sizeMP", "fixture")}
    result["inputs"] = [source]
    result["results"] = [mode(row, m, source) for m in job["modes"]]
    if changes:
        changes(result)
    return dict(type="result", attempt=job["attempt"], result=result, failures=[])


def checkpoint(job, name=None):
    name = name or job["modes"][0]
    row = job["row"]
    output = mode(row, name)
    inputs = [sha(row["fixture"])]
    proof = sha([row["id"], name, inputs, None, [[sha("file")]]])
    detail = dict(phase="complete", requested=name, proof=proof, receipt="completed:"+name,
                  checkpoint={"output": output, "inputs": inputs})
    return dict(type="progress", attempt=job["attempt"], detail=detail)


class FakeClock:
    def __init__(self, value="2026-12-15T00:00:00Z"):
        self.epoch = instant(value)
        self.t = 0.0

    def wall(self):
        return self.epoch + self.t

    def monotonic(self):
        return self.t

    def wait(self, seconds):
        self.t += seconds


class Factory:
    """A fake transport can stall, die, lie or make genuine progress, on virtual time."""
    def __init__(self, clock, steps=None, initialization=None):
        self.clock = clock
        self.launches = 0
        self.closed = 0
        self.jobs = []
        self.steps = steps or (lambda job, i: [(0.01, answer(job))])
        self.initialization = initialization or (lambda index: [(0.05, ready())])

    @contextmanager
    def __call__(self, target, inputs):
        self.launches += 1
        self.messages = iter(self.initialization(self.launches))
        try:
            yield self
        finally:
            self.closed += 1

    def send(self, message, remaining):
        remaining()
        self.jobs.append(deepcopy(message))
        self.messages = iter(self.steps(message, len(self.jobs)))

    def receive(self, remaining):
        delay, event = next(self.messages)
        self.clock.wait(min(delay, remaining()+1e-6))
        remaining()
        if isinstance(event, BaseException):
            raise event
        return event


def simulate(directory, *, profile=None, plan=None, clock=None, factory=None, steps=None,
             initialization=None, split=(1, 1), **kwargs):
    clock = clock or FakeClock()
    plan = plan or make(profile)
    jobs, scope = plan.shard(*split)
    factory = factory or Factory(clock, steps, initialization)
    with State(directory, plan, scope, jobs, clock=clock.wall).writer() as state:
        coordinator = Coordinator(state, inventory(), launch=factory, clock=clock, publish=publish, **kwargs)
        code = coordinator.run()
    return state, factory, code
