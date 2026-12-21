"""Reconcile synthetic receipts, including their effect on the experiment ledger."""
from pathlib import Path
import unittest
from unittest.mock import Mock, patch

from lab.codec import Invalid, ROOT, load, sha
from lab.evidence import PASS, UNKNOWN, assemble, classify
from lab.experiments import TUTORIAL
from lab.journal import State
from lab.report import snapshot, verify
from lab.scenarios import verify as verify_scenario
from lab.supervisor import Coordinator
from ledger.experiments import build
from tests.support import Factory, FakeClock, answer, inventory, make


VIEWS = ["map", "map_alternative", "neuron333"]
LESSON = ["1", "2", "3", "4.1", "4.2", "5.1", "5.2", "6.1", "6.2"]
A, B = sha("A"), sha("B")


def interaction(name):
    details = {
        "resize": dict(minimum=[300, 220], grown=[350, 270], restored=[350, 270], availableWidth=1010,
                       maximumWidth=1010, samples=1_000_000, contentStable=True, tabsLocked=True),
        "tutorial-ela": dict(originalSha256=TUTORIAL[1], outlinesSha256=TUTORIAL[2], steps=LESSON.copy(),
                             comparisons=3, runClicks=1, painted=True, settingsMatched=True, maskToggled=True,
                             completed=True),
        "experimental": dict(initialOff=True, enabled=True, available=True, finalOff=True, removed=True,
                             restored=True, operation="ela.bitrate", draws=2,
                             recompression=dict(before=False, during=True, after=False, enabledChoices=3)),
        "pca-3d": dict(renderer="webgl2", faces=6, varianceTerms=3, total=1_000_000, rotationDelta=2,
                       returnDelta=1e-8, returnedTo2D=True, drawCounts=[2, 1, 3], canvas=[300, 250]),
        "ela-auto": dict(estimates=1, tableMatched=True, parametersMatched=True, quality=91,
                         calibration="visibility-calibrated"),
        "ela-synthesis": dict(codec="jpeg", levels=99, cacheHit=False, nativeRequests=99,
                              axisMatched=True, recipeMatched=True, locked=True),
        "trufor": dict(requested=VIEWS.copy(), observed=VIEWS.copy(), missing=[], draws=[3, 1, 2],
                       reportStable=True, distinctSurfaces=True, runClicks=0),
    }[name]
    if name.startswith("ela-"):
        details.update(reportChanged=True, drawn=True, detailShown=True)
    if name == "tutorial-ela":
        details.update(width=5284, height=3523, sourceSha256=TUTORIAL[0])
    else:
        details.update(width=1000, height=1000, sourceSha256=A, sourceStable=True)
    return dict(driver="synthetic-dom", trusted=False, closed=True, passed=True, scenario=name, **details)


def residence():
    checks = "original-sha256 population-mean-bgr orthonormal ordered-spectrum population-eigenpairs pca-render-rgb8"
    loads = []
    for i, index in enumerate([0, 1, 0]):
        width, height = [(1000, 1000), (4000, 2500)][index]
        science = dict(schema="sherloq.oracle/1", status="PASSED", scope="pca/population-basis-and-distance-rgb8",
                       checks=[dict(id=k, ok=True) for k in checks.split()])
        loads.append(dict(index=index, sourceSha256=[A, B][index], width=width, height=height, backend="cpu",
                          pixelSha256=sha(["samples", index]), pngSha256=sha(["file", i]), science=science,
                          sourceStable=True, priorResultAbsent=True, loadMs=2, computeMs=8, exportMs=2))
    return dict(schema="sherloq.residence/1", scenario="aba", driver="tool-client", order=[0, 1, 0],
                clients=1, invalidations=0, sourceIntact=True, sameReturn=True, differentMiddle=True,
                loads=loads, exportsReleased=6, release=True, dispose=True)


def receipt(job, missing=()):
    row = job.row
    result = {k: row[k] for k in ("id", "config", "operation", "sizeMP", "fixture")}
    mode = dict(requested=job.modes[0], functional="passed", actual="unknown", acceleration="unchecked",
                numerical="unchecked", outputs=[], elapsedMs=50)
    if row["kind"] == "residence":
        phases = {k: {} for k in ("before", "load0", "load1", "load2", "after", "cleaned")}
        mode.update(backend="cpu", residence=residence(), lifecycle=dict(
            runs=[dict(operation="colors.pca", status="done") for _ in range(3)], phases=phases))
        return dict(result, inputs=[A, B], results=[mode], inputMs=5, elapsedMs=55)
    key = row["kind"]
    v = mode[key] = interaction(row["params"]["scenario"])
    v["schema"] = f"sherloq.{key}/1"
    if missing:
        mode.update(functional="not-run", reason="view-unavailable")
        observed = [k for k in VIEWS if k not in missing]
        v.update(passed=False, observed=observed, missing=list(missing), draws=[1]*len(observed))
        if observed:
            v["partial"] = True
        else:
            del v["reportStable"], v["distinctSurfaces"]
    return dict(result, inputs=[v["sourceSha256"]], results=[mode], elapsedMs=50)


class ScenarioTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.plans = {}
        for profile in ("studio", "ela-views", "residence", "pca", "trufor"):
            spec = load(ROOT / "profiles" / (("rotation" if profile in ("pca", "trufor") else profile)+".json"))
            if profile in ("pca", "trufor"):
                spec["select"]["families"] = [profile]
                spec["rotation"] = dict(picks={profile: ["3d"] if profile == "pca" else VIEWS.copy()})
            plan = make(spec)
            for job in plan.jobs:
                cls.plans[job.row["params"]["scenario"]] = plan, job

    def replay(self, name, result):
        plan, job = self.plans[name]
        observation = assemble(job, {"result": result}, {}, {})
        return classify(observation, [], {"hardware": {}}, plan.profile["requirements"])

    def reject(self, name, changes, missing=()):
        _, job = self.plans[name]
        for field, value in changes.items():
            with self.subTest(scenario=name, field=field):
                result = receipt(job, missing)
                target = result["results"][0]
                *path, last = field.split(".")
                for k in path:
                    target = target[int(k) if k.isdigit() else k]
                target[last] = value
                with self.assertRaises(Invalid):
                    self.replay(name, result)

    def test_correct_scenarios_do_not_certify_an_execution_route_or_general_accuracy(self):
        for name, (_, job) in self.plans.items():
            with self.subTest(scenario=name):
                outcome = self.replay(name, receipt(job))
                self.assertEqual(outcome["status"], PASS)
                for axis in ("scientific", "acceleration", "differential", "reference"):
                    self.assertEqual(outcome["axes"][axis], UNKNOWN)
                self.assertEqual(outcome["axes"]["cleanup"], PASS if name == "aba" else UNKNOWN)

    def test_studio_observations_cannot_be_substituted(self):
        self.reject("resize", {"studio.minimum": [298, 220], "studio.grown": [350, 240],
            "studio.restored": [349, 280], "studio.maximumWidth": 980, "studio.samples": 999999,
            "studio.tabsLocked": False, "studio.contentStable": False, "studio.trusted": True})
        self.reject("tutorial-ela", {"studio.originalSha256": TUTORIAL[0], "studio.outlinesSha256": B,
            "studio.steps": LESSON[:-1], "studio.runClicks": 2, "studio.comparisons": 2,
            "studio.maskToggled": False, "studio.completed": False, "studio.settingsMatched": False})
        self.reject("experimental", {"studio.initialOff": False, "studio.removed": False, "studio.draws": 0,
            "studio.restored": False, "studio.recompression.after": True, "studio.recompression.during": False,
            "studio.recompression.enabledChoices": 1, "studio.operation": "ela.classic"})
        self.reject("pca-3d", {"studio.faces": 5, "studio.drawCounts": [3, 0, 1], "studio.total": 1000,
            "studio.canvas": [0, 320], "studio.rotationDelta": 1, "studio.returnDelta": 0.00001,
            "studio.returnedTo2D": False, "studio.renderer": "unknown", "studio.varianceTerms": 2})

    def test_ela_auto_and_cache_have_distinct_preconditions(self):
        self.reject("ela-auto", {"views.tableMatched": False, "views.quality": 101, "views.estimates": 2,
            "views.parametersMatched": False, "views.calibration": "unknown", "views.reportChanged": False})
        self.reject("ela-synthesis", {"views.cacheHit": True, "views.levels": 98, "views.nativeRequests": 1,
            "views.axisMatched": False, "views.recipeMatched": False, "views.locked": False, "views.drawn": False})
        result = receipt(self.plans["ela-synthesis"][1])
        result["results"][0]["views"].update(cacheHit=True, nativeRequests=0)
        self.assertEqual(self.replay("ela-synthesis", result)["status"], PASS)

    def test_view_subset_requires_the_same_report_and_exact_partition(self):
        common = {"views.requested": [], "views.observed": ["map", "map"], "views.draws": [0, 1],
            "views.reportStable": False, "views.runClicks": 1, "views.distinctSurfaces": False,
            "views.sourceSha256": B, "views.sourceStable": False, "views.closed": False,
            "actual": "webgpu", "acceleration": "proven", "numerical": "passed",
            "cleanupError": {"code": "VIEWS_CLOSE"}, "elapsedMs": -1}
        self.reject("trufor", {**common, "views.partial": True, "views.missing": ["neuron333"]})
        self.reject("trufor", {**common, "views.partial": False, "views.missing": ["map"],
            "views.observed": ["map_alternative", "map"], "views.passed": True,
            "reason": "no-verified-dispatch", "error": {"code": "TIMEOUT"}}, ["neuron333"])

    def test_empty_duplicate_or_unknown_request_cannot_validate_itself(self):
        _, job = self.plans["trufor"]
        for requested in ([], ["map", "map"], ["unknown"]):
            with self.subTest(requested=requested):
                result = receipt(job)
                mode = result["results"][0]
                mode["views"].update(requested=requested, observed=requested, draws=[1]*len(requested))
                row = dict(job.row, params=dict(scenario="trufor", views=requested))
                with self.assertRaises(Invalid):
                    verify_scenario(row, mode, result["inputs"])

    def ledger(self, missing, *, interrupted=False):
        plan, job = self.plans["trufor"]

        def respond(message, _):
            payload = receipt(job, missing)
            if interrupted:
                mode = payload["results"][0]
                mode["functional"] = "failed"
                mode["error"] = {"phase": "view-map_alternative", "code": "REPORT_REPLACED"}
                mode.pop("reason")
                mode["views"].pop("partial")
                mode["views"]["reportStable"] = False
            return [(0.1, answer(message, changes=lambda result: result.update(payload)))]

        clock = FakeClock()
        jobs, scope = plan.shard(1, 1)
        state = State(Path("unused"), plan, scope, jobs, clock=clock.wall)
        state.stream = Mock(write=len)
        runner = Coordinator(state, inventory(), launch=Factory(clock, steps=respond), clock=clock)
        with patch("lab.journal.os.fsync"), patch.object(runner, "_disk_ok", return_value=True):
            code = runner.run()
        doc = snapshot(state)
        self.assertEqual(verify(doc)["exitCode"], code)
        expected = "FAILED_FUNCTIONAL" if interrupted else "UNSUPPORTED" if missing else PASS
        self.assertEqual(doc["records"][0]["result"]["status"], expected)
        return doc

    def test_ledger_credits_only_observed_members_and_never_accepts_a_partial(self):
        for absent in ([], ["neuron333"], ["map_alternative"], ["map", "neuron333"], VIEWS):
            with self.subTest(absent=absent):
                doc = self.ledger(absent)
                ledger = build([doc, doc])
                observed = sorted(set(VIEWS)-set(absent))
                group, = ledger["union"]
                self.assertEqual(group, ledger["stations"][0]["groups"][0])
                self.assertEqual((group["tasks"], group["executed"], group["accepted"]),
                                 (1, len(observed), 0 if absent else 3))
                self.assertEqual(group["missing"]["unexecuted"], sorted(absent))
                self.assertEqual(group["missing"]["unaccepted"], observed if absent else [])
                for label, counts in group["members"].items():
                    self.assertEqual(counts["observedTasks"], int(label in observed))
                    self.assertEqual(counts.get("partialViews", 0), int(bool(absent) and label in observed))
                    self.assertEqual(counts["acceptedTasks"], int(not absent))

    def test_an_interrupted_selection_with_draws_does_not_earn_partial_credit(self):
        group, = build(self.ledger(["neuron333"], interrupted=True))["union"]
        self.assertEqual((group["executed"], group["accepted"], group.get("partialViews", 0)), (0, 0, 0))
        self.assertEqual(group["missing"]["unexecuted"], VIEWS)

    def test_residence_is_a_single_client_and_a_verified_return_to_A(self):
        self.reject("aba", {"residence.order": [0, 0, 1], "residence.clients": 2, "residence.invalidations": 1,
            "residence.sourceIntact": False, "residence.loads.2.index": 1, "residence.loads.1.width": 1000,
            "residence.loads.1.sourceSha256": A, "residence.loads.2.priorResultAbsent": False,
            "residence.loads.0.sourceStable": False, "residence.loads.1.backend": "webgpu",
            "residence.loads.2.pixelSha256": sha("drift"), "residence.loads.1.pixelSha256": sha(["samples", 0]),
            "residence.loads.1.pngSha256": sha(["file", 0]), "residence.loads.2.pngSha256": sha(["file", 1]),
            "residence.loads.1.science.checks": [], "residence.loads.0.science.checks.2.ok": False,
            "residence.loads.2.science.scope": "none", "residence.loads.1.computeMs": 1000,
            "residence.exportsReleased": 5, "residence.release": False, "residence.dispose": False,
            "lifecycle.runs.1.status": "failed", "lifecycle.phases": {"cleaned": {}}})
        result = receipt(self.plans["aba"][1])
        result["results"][0]["lifecycle"]["failures"] = [{"action": "dispose"}]
        self.assertEqual(self.replay("aba", result)["axes"]["cleanup"], "FAILED_CLEANUP")


if __name__ == "__main__":
    unittest.main()
