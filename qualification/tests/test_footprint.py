"""Pure accounting, temporary-free CLI probes, and read-only metadata fixtures."""
from contextlib import redirect_stdout
from copy import deepcopy
from io import StringIO
from pathlib import Path
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from ci.restore import NPM, Selection, patterns
from footprint import COSTS, allowances, peak, project
from footprint.__main__ import main
from footprint.grouping import group
from footprint.stock import HERE, Stock, assets_volume, photograph_pack, read_index, trace_members, volume
from lab.codec import ROOT, Invalid, decode, load, sha
from lab.plan import compile_plan
from resources.admission import observed_names, restore_plan
from resources.assets import case_key, receipt
from tests.support import cases, inventory, make, raw

EMPTY = dict(files=volume([], 1), metadata=volume([], 1))


def spec(**changes):
    return dict(schema="sherloq.disk-allowances/1", blockBytes=1,
                preinstalledBytes={"environment": 10**9, "chromium": 999},
                additionalBytes=dict(dict.fromkeys(COSTS, 0), **changes))


class Fixture:
    unit = 1

    def __init__(self, plan):
        self.files = {j.row["id"]: (5, ()) for j in plan.jobs}
        self.files["common"] = (2, ())

    def describe(self, jobs):
        paths = frozenset(["common"] + [j.row["id"] for j in jobs])
        return dict(gaps={}, **assets_volume(paths, self.files, self.unit)), paths

    def __call__(self, jobs):
        return self.describe(jobs)[0]


class DiskTest(unittest.TestCase):
    def setUp(self):
        self.plan = make(raw(limits={"minFreeMiB": 0}))
        self.config = allowances(spec(), "chromium")
        self.stock = Fixture(self.plan)

    def measure(self, **kw):
        return project(self.plan, self.stock, self.config, EMPTY, **kw)

    def test_sources_copied_and_repeated_chunks_stored_once(self):
        key = sha("chunk")
        files = {"direct": (2, ()), "first": (10, [(key, 5), (key, 5)]),
                 "second": (5, [(key, 5)])}
        data = assets_volume(list(files) * 2, files, 4)
        self.assertEqual(data["sources"], dict(files=1, bytes=2, allocatedBytes=4))
        self.assertEqual(data["chunks"], dict(files=1, bytes=5, allocatedBytes=8))
        self.assertEqual(data["restored"], dict(files=3, bytes=17, allocatedBytes=24))
        files["second"] = (6, [(key, 6)])
        with self.assertRaises(Invalid):
            assets_volume(files, files, 4)

    def test_peak_is_simultaneous_and_existing_environment_not_added(self):
        options = spec(harness=7, packageFiles=3, checkoutOverhead=2, environment=10,
                       chromium=5, firefox=10**12, installTransient=20, observationTransient=1,
                       reportsFixed=10, reportsPerJob=2, reserve=5, uncertainty=5)
        settings = allowances(options, "chromium")
        data = peak(settings, "chromium", 2, assets_volume([], {}, 1), EMPTY, 8)
        self.assertEqual(data["phaseAllocatedBytes"], dict(checkout=12, restore=12, install=47, run=42))
        self.assertEqual(data["requiredBytes"], 60)
        self.assertEqual(peak(settings, "chromium", 5, assets_volume([], {}, 1), EMPTY, 0)["peakPhase"], "run")
        self.assertNotIn("firefox", settings["additionalBytes"])

    def test_native_assignments_and_limits(self):
        self.assertEqual(self.measure(budget=24)["admittedParts"], 1)
        doc = self.measure(budget=14)
        self.assertEqual(doc["admittedParts"], 2)
        self.assertEqual(doc["fractions"][0]["requestsSha256"], self.plan.shard(1, 2)[1]["requests"][0])
        self.assertEqual(self.measure(budget=14, shards=1)["decision"], "over-budget")
        self.assertEqual(self.measure(budget=24, free=13)["exitCode"], 2)
        self.assertEqual(self.measure(budget=24, free=0)["effectiveBytes"], 0)
        with self.assertRaises(Invalid):
            self.measure(shards=3)

    def test_never_treat_an_unknown_as_an_explicit_zero(self):
        opt = spec()
        del opt["additionalBytes"]["installTransient"]
        self.config = allowances(opt, "chromium")
        self.assertEqual(self.measure()["exitCode"], 3)
        self.assertIsNone(self.measure()["admittedParts"])
        for bad in (spec(environment=-1), spec(chromium=True), spec(unknownField=1)):
            with self.assertRaises(Invalid):
                allowances(bad, "chromium")

    def test_resource_proposal_keeps_affinities_even_when_too_large(self):
        p = make(raw(repeat=3, limits={"minFreeMiB": 0}))
        answer = group(p, Fixture(p), self.config, EMPTY, 13)
        self.assertFalse(answer["executable"])
        self.assertEqual(answer["overBudgetGroups"], 2)
        self.assertEqual(len(answer["groups"]), 2)
        all_jobs = []
        for part in answer["groups"]:
            ids = [i-1 for first, last in part["ranges"] for i in range(first, last+1)]
            self.assertEqual(len({p.jobs[i].affinity() for i in ids}), 1)
            self.assertEqual(part["requiredBytes"], 14)
            all_jobs.extend(ids)
        self.assertCountEqual(all_jobs, range(6))

    def test_pack_never_opens_photographs(self):
        original = Path.open

        def metadata_only(file, *args, **kw):
            self.assertEqual(file.suffix, ".json")
            return original(file, *args, **kw)
        with patch.object(Path, "open", metadata_only):
            pack = photograph_pack(4096)
        self.assertEqual(pack["files"], dict(files=4, bytes=959255, allocatedBytes=966656))

    def test_trace_pins_match_restore_patterns_and_reject_stale_index(self):
        trace = receipt()
        index = load(HERE / "sizes.json")
        plan = make(load(ROOT / "profiles/smoke.json"))
        with patch("footprint.stock.runner_digest", return_value=trace["runner"]):
            stock = Stock(plan, trace, index, 4096)
        report, paths = stock.describe(plan.jobs)
        self.assertFalse(report["gaps"])
        self.assertEqual(report["restored"]["bytes"], 91542205)
        deferred = restore_plan(trace, paths, index["dependency"])["deferred"]
        check = Selection(plan.jobs, trace, plan.header["build"], paths, deferred, (1, 1))
        self.assertEqual(len(patterns(check)), len(NPM)+report["sources"]["files"]+report["chunks"]["files"])
        with self.assertRaises(Invalid):
            read_index(trace, index["dependency"], dict(index, sizes=[1]))
        with patch("footprint.stock.runner_digest", return_value=sha("changed")):
            stale = Stock(plan, trace, index, 4096)
        self.assertEqual(stale(plan.jobs)["gaps"], {"browser-scripts-changed": 1})
        self.assertEqual(project(plan, stale, self.config, EMPTY)["exitCode"], 3)

    def test_membership_and_individual_photo_dependencies(self):
        trace = receipt()
        index = load(HERE / "sizes.json")
        self.assertEqual(trace_members(trace), {"smoke":4,"photos-light":8})
        plan = compile_plan(load(ROOT / "profiles/photos-light.json"), source=sha("fixture"),
                            input_path=ROOT / "photos/inputs.json", catalog=cases(), inventory=inventory())
        keys = [case_key(job) for job in plan.jobs]
        self.assertEqual(len(set(keys)), 8)
        with patch("footprint.stock.runner_digest", return_value=trace["runner"]), \
                patch("resources.admission.runner_digest", return_value=trace["runner"]):
            stock = Stock(plan, trace, index, 4096)
            for jobs in plan.split(8) + plan.split(2) + [plan.jobs]:
                report, counted = stock.describe(jobs)
                self.assertEqual(report["scope"], "observed")
                self.assertEqual(counted, observed_names(trace, jobs, "chromium"))
                expected = restore_plan(trace, counted, index["dependency"])
                self.assertEqual(report["chunks"]["bytes"], expected["uniqueChunkBytes"])
        for change in ("missing","different","extra"):
            altered = deepcopy(trace)
            if change == "missing":
                del altered["cases"][keys[0]]
            elif change == "different":
                altered["cases"][keys[0]] = altered["cases"][keys[1]]
            else:
                altered["cases"]["unlisted"] = altered["cases"][keys[0]]
            with self.assertRaises(Invalid):
                trace_members(altered)

    def test_unobserved_ui_and_export_uses_are_visible(self):
        trace, index = receipt(), load(HERE / "sizes.json")
        for name, uses in (("archive",{"zip","pdf","temporary-exports"}),
                           ("studio",{"workspace","tutorial-media","resize"})):
            plan = make(load(ROOT / f"profiles/{name}.json"))
            data = Stock(plan, trace, index, 4096)(plan.jobs)
            self.assertTrue(uses <= set(data["unobservedUses"]))
            self.assertEqual(data["gaps"]["unobserved-uses"],len(data["unobservedUses"]))

    def test_cli_target_and_free_volume_are_explicit(self):
        stream = StringIO()
        with redirect_stdout(stream), patch("footprint.__main__.shutil.disk_usage",
                                           return_value=SimpleNamespace(free=777)):
            code = main(["photos-light", "--inputs", str(ROOT / "photos/inputs.json"),
                         "--allowances", str(HERE / "example.json"),
                         "--target", "webkit", "--local-free"])
        doc = decode(stream.getvalue())
        self.assertEqual(code, 3)
        self.assertEqual(doc["budgetBytes"], 16_000_000_000)
        self.assertEqual(doc["effectiveBytes"], 777)
        self.assertTrue(doc["photoPack"]["usedAsInput"])
        self.assertEqual(doc["fractions"][0]["resources"]["scope"], "untraced")
        self.assertNotIn("chromium", doc["allowances"]["additionalBytes"])
        self.assertNotIn(str(ROOT), stream.getvalue())
