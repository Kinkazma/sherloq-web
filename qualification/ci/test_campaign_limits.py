"""Offline campaign scheduling, collection and resource contracts."""
from base64 import b64encode
from collections import Counter
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from ci import campaign_assets as assets
from ci.campaign_admission import BudgetError, timing_notice
from ci.campaign_plan import DEFAULT, compile_order, minimum_budget, policy_exclusions
from ci.photo_link import pack
from lab import sweeps
from lab.calendar import instant
from lab.codec import sha
from lab.journal import State
from lab.plan import compile_plan
from lab.queueing import Ready
from port.program import opportunity


def files(*formats):
    return [[b64encode(sha256(str(i).encode()).digest()).decode(), 1, ext]
            for i, ext in enumerate(formats)]


def tasks(program):
    # A separate dispatch changes the job ID and can omit the parent draw
    # metadata. Preserve the actual computation, modes, budget and exclusions.
    return Counter((sha({k:v for k,v in job.request().items() if k not in ("id","experiment")}),
                    job.blocked()) for p in program.plans.values() for job in p.jobs)


class CampaignLimits(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.folder = Path(temp.name).resolve()

    def plan(self, suite, options=None, **extra):
        order = dict(DEFAULT, suite=suite, options=pack(options or {}).decode(), **extra)
        return compile_order(order, self.folder/"work")

    def test_document_admission_for_all_browsers(self):
        for suite, ext in (("file-open","dng"), ("file-batch","pdf")):
            for browser in ("chromium","firefox","webkit"):
                with self.subTest(suite=suite, browser=browser):
                    kw = dict(documents=files(ext), browser=browser)
                    for seconds in (120,439,440):
                        with self.assertRaisesRegex(BudgetError, "440"):
                            self.plan(suite, {"max-seconds":seconds}, **kw)
                    for limits in ({"max-seconds":441},{"max-space-mib":32},{},
                                   {"not-before":"2026-03-01T22:00:00Z","until":"2026-03-01T22:07:20Z"},
                                   {"max-seconds":441,"max-space-mib":32}):
                        _, obj = self.plan(suite, limits, **kw)
                        now = instant(limits["not-before"]) if "not-before" in limits else 0
                        self.assertTrue(opportunity("files",obj.plans["files"],{},now,440,collection=True))
                    with self.assertRaises(BudgetError):
                        self.plan(suite, {"not-before":"2026-03-01T22:00:00Z",
                                          "until":"2026-03-01T22:01:00Z"}, **kw)

    def test_elapsed_restore_time_is_not_free(self):
        from tests.support import FakeClock
        class Launched(BaseException):
            pass
        for suite, ext in (("file-open","dng"), ("file-batch","pdf")):
            for seconds in (440,441):
                with self.subTest(suite=suite, seconds=seconds):
                    # Run the actual scheduler to the point where it would
                    # open the browser. No subprocess or wall-clock wait.
                    _,obj = compile_order(dict(DEFAULT,suite=suite,documents=files(ext)),
                                          self.folder/(suite+str(seconds)))
                    obj.clock = FakeClock()
                    restore = obj.restore
                    def delayed():
                        obj.clock.wait(.01)
                        return restore()
                    with patch.object(obj, "restore", delayed), patch.object(obj, "launch", side_effect=Launched):
                        if seconds == 440:
                            result = obj.execute(max_seconds=seconds,min_free_mib=0)
                            self.assertEqual((result["exitCode"], result["pending"]),(3,1))
                        else:
                            with self.assertRaises(Launched):
                                obj.execute(max_seconds=seconds,min_free_mib=0)

    def test_step_limit_also_pays_for_startup(self):
        from lab.codec import ROOT,load
        definition = load(ROOT/"suites/science-smoke.json")
        limits = definition["steps"][0]["profile"]["limits"]
        limits["stopAfterSeconds"] = 255
        with self.assertRaisesRegex(ValueError,"stopAfterSeconds cannot fit"):
            self.plan("custom", {"definition":definition})
        limits["stopAfterSeconds"] = 256
        self.plan("custom", {"definition":definition})

    def test_recording_limit_at_the_real_first_launch(self):
        from tests.support import FakeClock
        class Launched(BaseException):
            pass
        for suite in ("file-open","file-batch","science-smoke","profile-coverage-maps","field-sample"):
            extra = dict(documents=files("png")) if suite.startswith("file-") else {}
            order = dict(DEFAULT,suite=suite,**extra)
            for offset in (-1,0):
                with self.subTest(suite=suite,offset=offset):
                    folder = self.folder/(suite+str(offset))
                    _,obj = compile_order(order,folder)
                    obj.clock = FakeClock()
                    limit = minimum_budget(obj)+offset
                    bounded = dict(order, options=pack({"max-bytes":limit}).decode())
                    with patch.object(obj, "launch", side_effect=Launched):
                        if offset < 0:
                            with self.assertRaises(BudgetError):
                                compile_order(bounded,folder)
                            result = obj.execute(max_bytes=limit,min_free_mib=0)
                            self.assertEqual((result["exitCode"],result["reason"]),(3,"space-limit"))
                        else:
                            compile_order(bounded,folder)
                            with self.assertRaises(Launched):
                                obj.execute(max_bytes=limit,min_free_mib=0)

    def test_day_overnight_and_wait(self):
        for suite, ext in (("file-open","png"),("file-batch","pdf")):
            for span, hour in (("16:00-17:00","15:00"),("22:00-06:00","02:00")):
                options = dict(window=[span],timezone="Europe/Paris")
                args,obj = self.plan(suite, options, documents=files(ext))
                self.assertIsNone(timing_notice(args, obj, instant(f"2026-01-03T{hour}:00Z")))
                closed = instant("2026-01-03T10:00:00Z")
                self.assertIn("closed", timing_notice(args, obj, closed))
                args,obj = self.plan(suite, dict(options, wait=True), documents=files(ext))
                self.assertIsNone(timing_notice(args, obj, closed))

    def test_each_slice_preserves_effective_requests(self):
        for suite in ("profile-coverage","profile-night"):
            _, entire = self.plan(suite)
            union = Counter()
            ids = set()
            for part in sweeps.PARTS:
                _, obj = self.plan(suite+"-"+part)
                union.update(tasks(obj))
                ids.add(obj.header["id"])
            self.assertEqual(len(ids),len(sweeps.PARTS))
            self.assertEqual(union,tasks(entire))
            self.assertIn("selfdm-assets-unavailable",policy_exclusions(entire))
            if suite == "profile-coverage":
                for outer in ("page-full","field-full"):
                    _, base = self.plan(outer+"-base")
                    _, full = self.plan(outer)
                    self.assertEqual(tasks(base)+union,tasks(full))

    def test_indirect_and_native_resolution(self):
        _, obj = self.plan("profile-coverage")
        for j in obj.plans["run"].jobs:
            row = j.row
            if row["config"] in sweeps.AUTOMATIC and row["sizeMP"] > 1:
                self.assertEqual(j.blocked(), ("SKIPPED","automatic-d2prl-high-resolution"))
            if row["config"] == "ai.clones.d2prl" and not j.blocked():
                self.assertEqual(row["sizeMP"], 1)
                self.assertEqual(row["params"].get("inputSide",448),448)
        explicit = ["segmentation-selfdm-map", "segmentation-selfdm-proposal","ai.clones.d2prl"]
        raw = dict(schema="sherloq.profile/1", name="focused", modes=["auto"],
                   select=dict(sizes=[30], configurations=explicit))
        plan = compile_plan(raw)
        self.assertEqual({j.row["config"] for j in plan.jobs if not j.blocked()}, set(explicit))
        self.assertFalse(any("sweepExclusion" in j.row for j in plan.jobs))
        raw["select"]["publicSweep"] = "all"
        with self.assertRaisesRegex(ValueError,"broad catalogue"):
            compile_plan(raw)

    def test_collect_then_quarantine_only_the_same_format(self):
        _,obj = self.plan("file-open", documents=files("dng","dng","dng","dng","png"))
        p = obj.plans["files"]
        def reopen():
            return State(self.folder, p, [1,1], p.jobs)
        with reopen().writer() as state:
            state.append("session", device={"id":"test"},deviceId="test",session=1)
            for job in p.jobs[:3]:
                state.start(job)
                failed = dict(functional="failed", requested="auto", error=dict(phase="import", code="decode"))
                report = dict(status="RECORDED", collection="received", observation=dict(results=[failed]))
                state.finish(report, 0.1, "import", True)
                self.assertEqual(state.done[job.id],report)
        with reopen().writer() as state:
            ready = Ready(state)
            ready.fill()
            self.assertEqual(ready.pop(999), p.jobs[4])
            self.assertEqual(state.done[p.jobs[3].id]["status"],"QUARANTINED")

    def test_different_signals_and_success_reset_the_count(self):
        _,obj = self.plan("file-open", documents=files("avif"))
        p = obj.plans["files"]
        state = State(self.folder,p,[1,1],p.jobs)
        j = p.jobs[0]
        for code in ("read","read","decode","decode",None,"read","read"):
            mode = dict(functional="failed", requested="auto", error={"code":code}) if code else \
                dict(functional="reported", requested="auto", actual="unknown", reportedFallback=True)
            state._record_failure(j.id,dict(status="RECORDED",observation=dict(results=[mode])))
            self.assertFalse(state.quarantined(j))

    def test_disk_reserve_counts_each_shared_chunk_once(self):
        deferred = {"a":dict(chunks=[("x",20)], bytes=20),
                    "b":dict(chunks=[("x",20),("y",10)], bytes=30)}
        inventory = SimpleNamespace(available={"a","b"},pending={"b"},core_chunks={"a"},
                                    deferred=lambda names: {n:deferred[n] for n in names})
        self.assertEqual(assets.estimate(inventory,"core,b",123),90+123+assets.BROWSER_RESERVE)
        with patch.object(assets, "required",return_value=({}, {}, {}, deferred)), \
             patch.object(assets.shutil, "disk_usage", return_value=SimpleNamespace(free=190)):
            with self.assertRaises(assets.InsufficientSpace):
                assets.stage(self.folder, self.folder/"staged","core",lambda _:self.fail("fetch"),100)


if __name__=="__main__":
    unittest.main()
