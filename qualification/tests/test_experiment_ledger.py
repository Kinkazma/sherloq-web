"""Virtual protocol receipts only. All native photo entries are metadata fixtures."""
from contextlib import redirect_stderr, redirect_stdout
from io import StringIO
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from lab.codec import ROOT, Invalid, encode, load, save, sha
from lab.experiments import options
from lab.oracles import required_checks
from lab.plan import compile_plan
from lab.replay import select
from lab.report import merge, verify
from lab.runtime import Fault
from lab.suite import prepare, execute
from ledger.experiments import build, main
from tests.support import Factory, FakeClock, answer, cases, inventory, make, raw, ready, simulate
from tests.test_reports import as_png, resigned

A, B = "a"*32, "b"*32


def plan(profile="pca", **opts):
    return make(options(load(ROOT / "profiles" / (profile + ".json")), **opts))


def failure(job, i):
    response = answer(job)
    response["result"]["results"][0].update(functional="failed", error={"code":"PRIVATE"})
    return [(.05, response)]


def pair(job, i, differs):
    response = answer(job)
    out = response["result"]["results"][0]["outputs"][0]
    eq = out["params"]["equalize"]
    scope = "pca/population-basis-and-distance" + ("-histogram" if eq else "") + "-rgb8"
    ids = required_checks("colors.pca", scope, out["params"])
    checks = [dict(id=k, ok=True) for k in sorted(ids)]
    proof = dict(role="equalized" if eq else "base", frameSha256=sha("same-frame"),
                 rgbSha256=as_png("after" if eq or not differs else "wrong")["sampleSha256"],
                 changedPixels=None if eq else 125)
    checks.append(dict(id="pca-pair-rgb8", ok=True, stats=proof))
    out.update(files=[as_png("after" if eq else "before")])
    out["science"].update(scope=scope, checks=checks, status="PASSED")
    return [(.05, response)]


class ExperimentLedger(unittest.TestCase):
    def setUp(self):
        manager = TemporaryDirectory(dir=ROOT / "tests")
        self.addCleanup(manager.cleanup)
        self.root = Path(manager.name)
        self.counter = 0
        offline = patch("subprocess.Popen", side_effect=AssertionError)
        offline.start()
        self.addCleanup(offline.stop)

    def run_plan(self, p, *, folder=None, **kw):
        self.counter += 1
        folder = self.root / (folder or str(self.counter))
        prepare = lambda i: [(.05, ready(inputs=p.header["inputs"]))]
        simulate(folder, plan=p, initialization=prepare, **kw)
        return load(folder / "diagnostic.json")

    def test_union_is_not_a_sum_of_stations_with_same_capability(self):
        docs = [self.run_plan(plan(station=k, slot=i), max_jobs=1) for i,k in enumerate((A,B))]
        data = build(docs)
        self.assertEqual(len(data["stations"]), 2)
        self.assertEqual(len({s["capability"] for s in data["stations"]}), 1)
        self.assertEqual(data["summary"]["stationIds"], 2)
        group = data["union"][0]
        self.assertEqual((group["population"],group["planned"],group["accepted"]), (19,12,2))
        self.assertEqual(len(group["missing"]["unplanned"]), 7)
        self.assertEqual(len(group["missing"]["unexecuted"]), 10)
        self.assertEqual(build(reversed(docs)), data)

    def test_competing_results_and_retries_never_disappear(self):
        p = plan(station=A, slot=0)
        def replay(job, i):
            return [(.05, Fault("CRASHED", "opaque", retry=True) if i == 1 else answer(job))]
        docs = [self.run_plan(p, steps=replay), self.run_plan(plan(station=B, slot=0), steps=failure)]
        result = build(docs)
        self.assertNotIn(b"PRIVATE", encode(result))
        s = result["summary"]
        self.assertEqual((s["planned"], s["tasks"], s["attempts"]), (6,12,13))
        self.assertEqual((s["withSetback"], s["accepted"], s["conflicting"]), (6,6,6))

    def test_failed_multi_view_does_not_observe_three_maps(self):
        doc = self.run_plan(plan("maps", sampling="full"), steps=failure)
        group = build(doc)["union"][0]
        self.assertEqual((group["tasks"], group["population"], group["planned"]), (1,3,3))
        self.assertEqual((group["attempts"], group["observedCalls"], group["executed"]), (1,1,0))
        self.assertEqual(group["withSetback"], 3)

    def test_lease_and_sampling_identity_remain_distinct(self):
        doc = self.run_plan(plan(station=A, slot=1), max_jobs=1)
        doc["sessions"][0]["sample"]["relay"] = {"station":B, "lease":sha("lease")}
        station = build(resigned(doc))["stations"][0]
        self.assertEqual((station["station"],station["selectedFor"],station["stationSource"]), (B,A,"lease"))

    def test_pca_relationship_can_fail_with_both_members_accepted(self):
        p = plan(picks=["pca=distance-0,distance-0-eq"])
        good = self.run_plan(p, steps=lambda j,i:pair(j,i,False))
        bad = self.run_plan(p, steps=lambda j,i:pair(j,i,True))
        result = build([good,bad])
        self.assertEqual(result["summary"]["acceptedTasks"], 4)
        self.assertEqual(result["pcaPairs"]["statuses"], {"PASSED":1, "FAILED_NUMERICAL":1})
        self.assertEqual(result["pcaPairs"]["conflicting"], 1)

    def test_reconciles_superseded_and_merged_reports(self):
        p = plan(slot=0)
        started = self.run_plan(p, folder="one", split=(1,2), max_jobs=1)
        first = self.run_plan(p, folder="one", split=(1,2))
        second = self.run_plan(p, split=(2,2))
        collection = merge([first,second])
        self.assertEqual(build([started,collection,second,first]),build(collection))
        self.assertEqual(build([second,first,started])["summary"]["attempts"], 6)
        self.assertEqual(build(first)["stations"][0]["draws"][0]["receivedShards"], [1])
        self.assertEqual(build(collection)["stations"][0]["draws"][0]["receivedShards"], [1,2])

    def test_suite_and_direct_step_have_only_one_population(self):
        header, plans = prepare(dict(schema="sherloq.suite/1", name="check",
                                    steps=[dict(id="rotate", profile="pca")]), positions={"station":A,"slot":0})
        clock = FakeClock()
        execute(self.root, header, plans, clock=clock, launch=Factory(clock))
        suite = load(self.root / "suite.json")
        step = suite["reports"]["rotate"]
        self.assertEqual(build([suite, step]), build(step))
        self.assertEqual(build(suite)["summary"]["accepted"], 6)

    def test_incident_replay_does_not_expand_the_requested_members(self):
        source = self.run_plan(plan(station=A, slot=0), steps=failure)
        replay = select(source, tasks=[source["records"][0]["request"]["id"]])
        part = self.run_plan(make(replay))
        self.assertEqual(build(part)["summary"]["planned"], 1)
        self.assertEqual(build([source, part])["summary"]["conflicting"], 1)

    def test_native_dimensions_and_templates_never_publish_the_input_names(self):
        p = compile_plan(load(ROOT/"profiles/photos-light.json"), input_path=ROOT/"photos/inputs.json",
                         source=sha("protocol-tests"), catalog=cases(), inventory=inventory())
        def measured(job, i):
            row = job["row"]
            msg = answer(job, fingerprint=row["inputHashes"][0])
            out = msg["result"]["results"][0]["outputs"][0]
            out["width"], out["height"] = row["native"]
            return [(.05, msg)]
        data = build([self.run_plan(p, steps=measured),self.run_plan(make())])
        self.assertEqual([g["accepted"] for g in data["union"]], [4,4])
        self.assertEqual(data["photoSources"]["acceptedInAnyTask"], 4)
        self.assertEqual(data["summary"]["excluded"], {"ordinary":2})
        self.assertIsNone(data["stations"][0]["station"])
        for value in (b"native-01", b"camera.png", str(ROOT).encode()):
            self.assertNotIn(value, encode(data))

    def test_catalogue_deck_and_repetition_are_compiled_locally(self):
        spec = raw(select={"configurations":["colors.pca"],"sizes":[1],"kinds":["analysis"]},
                   repeat=3, modes=["auto"], requirements={"axes":["functional"]})
        p = make(options(spec, per_configuration=2, slot=1))
        doc = self.run_plan(p)
        g = build(doc)["union"][0]
        self.assertEqual((g["family"],g["planned"],g["tasks"],g["repetitions"]),
                         ("deck.analysis.colors.pca",2,6,4))
        self.assertEqual(g["population"],9)

    def test_redigested_membership_change_is_rejected(self):
        doc = self.run_plan(plan(slot=0))
        doc["records"][0]["request"]["experiment"]["members"] = ["PRIVATE"]
        doc["partition"]["requests"][0] = sha([r["request"] for r in doc["records"]])
        verify(resigned(doc))
        with self.assertRaises(Invalid):
            build(doc)

    def test_cli_writes_new_file_only(self):
        doc = self.run_plan(plan("archive"), steps=failure)
        src, dest = self.root / "sample.json", self.root / "ledger.json"
        save(src, doc)
        args = [str(src), "--out", str(dest)]
        with redirect_stdout(StringIO()), redirect_stderr(StringIO()):
            self.assertEqual(main(args), 0)
            self.assertEqual(main(args), 2)
        self.assertEqual(load(dest), build(doc))
        self.assertEqual([g["requestedMP"] for g in load(dest)["union"]], [1,10,30])
