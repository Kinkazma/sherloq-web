"""Local draw reconciliation with a virtual transport. No browser or application."""
from contextlib import redirect_stderr, redirect_stdout
from copy import deepcopy
from io import StringIO
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from lab.codec import ROOT, Invalid, encode, load, sha
from lab.experiments import options
from lab.report import merge, publish, verify
from lab.runtime import Fault
from lab.suite import execute, prepare
from ledger.allocations import compare, export_profile, from_diagnostic, main, plan
from tests.support import Factory, FakeClock, answer, inventory, make, raw, simulate
from tests.test_experiment_ledger import failure, pair
from tests.test_reports import resigned


A, B = "a"*32, "b"*32
SOURCE = sha("protocol-tests")
PCA = load(ROOT / "profiles/pca.json")


class PageDouble(Factory):
    """Provide an in-memory wire to the real page journal and coordinator."""
    unconfirmed = False
    pending = None

    def receive(self, remaining):
        from port.receipts import PROTOCOL
        message = super().receive(remaining)
        if message["type"] == "ready":
            self.handshake = dict(schema=PROTOCOL, drill="none", session=sha(["session",self.launches])[:32],
                                  page=sha(["page",self.launches])[:32])
        elif message["type"] == "result":
            self.pending = dict(session=self.handshake["session"], serial=len(self.jobs), kind="end",
                                attempt=message["attempt"], previousRetransmissions=0)
        return message

    def confirm(self, link):
        token, self.pending = self.pending, None
        return dict(token=token, link=link)


class Allocations(unittest.TestCase):
    def setUp(self):
        manager = TemporaryDirectory(dir=ROOT / "ledger")
        self.addCleanup(manager.cleanup)
        self.root = Path(manager.name)
        self.i = 0
        offline = patch("subprocess.Popen", side_effect=AssertionError)
        offline.start()
        self.addCleanup(offline.stop)

    def document(self, profile=PCA, *, folder=None, **kw):
        self.i += 1
        path = self.root / (folder or str(self.i))
        simulate(path, plan=make(profile), **kw)
        return load(path / "diagnostic.json")

    def test_exact_page_profile_and_fraction_omission(self):
        from port import Journal, PageCoordinator, prepare as page_plan, signature
        from port.verify import audit
        manifest = plan(PCA, stations=[A,B], rounds=2, shards=2, runner="page")
        self.assertEqual((manifest["runner"],manifest["harness"]), ("page",signature("none")))
        for rank, draw in enumerate(manifest["draws"], 1):
            profile = export_profile(manifest, rank)
            p = page_plan(profile)
            self.assertEqual(p.fingerprint, draw["plan"])
            self.assertEqual((draw["position"],p.profile), (rank-1,profile))
            for index in (1,2):
                jobs, scope = p.shard(index, 2)
                self.assertEqual({k:scope[k] for k in draw["assignment"]}, draw["assignment"])
        # Last draw, second fraction. Its other fraction and the first three draws stay absent.
        clock = FakeClock()
        with Journal(self.root, p, scope, jobs, clock=clock.wall).writer() as state:
            worker = PageDouble(clock)
            state.agent = worker
            runner = PageCoordinator(state, inventory(), launch=worker, clock=clock, publish=publish)
            self.assertEqual(runner.run(), 0)
        self.assertEqual(audit(self.root, expected=draw["plan"])["confirmedEnds"], 3)
        doc = load(self.root / "diagnostic.json")
        result = compare(manifest, doc)
        s = result["summary"]
        self.assertEqual((s["missingFractions"],s["accepted"],s["absent"],s["exitCode"]), (7,3,21,3))
        self.assertEqual([f["received"] for f in result["draws"][-1]["fractions"]], [False,True])
        self.assertEqual(compare(from_diagnostic(doc), doc)["summary"]["accepted"], 3)
        # A standard worker with the page plan but no page handshake is still the wrong driver.
        invalid = deepcopy(doc)
        del invalid["sessions"][0]["sample"]["pageChannel"]
        with self.assertRaises(Invalid):
            compare(manifest, resigned(invalid))
        with self.assertRaises(Invalid):
            compare(plan(PCA, stations=[A,B], rounds=2, shards=2), doc)

    def test_page_export_rejects_stale_or_wrong_runner_and_draw(self):
        manifest = plan(PCA, runner="page")
        with self.assertRaises(Invalid):
            compare(manifest, self.document())
        with self.assertRaises(Invalid):
            plan(PCA, source=SOURCE, runner="page")
        for rank in (0, 2, 1.0, False):
            with self.assertRaises(Invalid):
                export_profile(manifest, rank)
        stale = deepcopy(manifest)
        stale["draws"][0]["assignment"]["slices"][0] = sha("other task")
        with self.assertRaises(Invalid):
            export_profile(resigned(stale), 1)
        with patch("port.signature", return_value=sha("changed driver")):
            with self.assertRaises(Invalid):
                export_profile(manifest, 1)
            self.assertEqual(compare(manifest)["summary"]["missingFractions"], 1)
        with self.assertRaises(Invalid):
            export_profile(from_diagnostic(self.document()), 1)

    def test_page_export_command_writes_only_the_single_profile(self):
        from port import prepare as page_plan
        src, result = self.root / "selection.json", self.root / "profile.json"
        with redirect_stdout(StringIO()):
            self.assertEqual(main(["plan", "pca", "--runner", "page", "--rounds", "2",
                                   "--station", A, "--station", B, "--out", str(src)]), 0)
        with redirect_stdout(StringIO()) as out:
            self.assertEqual(main(["export", str(src), "--draw", "4", "--out", str(result)]), 0)
        profile = load(result)
        self.assertEqual(profile, export_profile(load(src), 4))
        identity = page_plan(profile).fingerprint
        self.assertEqual(identity, load(src)["draws"][3]["plan"])
        self.assertIn(identity, out.getvalue())
        with redirect_stderr(StringIO()):
            self.assertEqual(main(["export", str(src), "--draw", "2", "--out", str(result)]), 1)
        self.assertEqual(load(result), profile)

    def test_page_catalogue_retains_declared_blockers(self):
        from port import prepare as page_plan
        spec = options(load(ROOT / "profiles/coverage.json"), per_configuration=1)
        manifest = plan(spec, runner="page", shards=4)
        compiled = page_plan(export_profile(manifest, 1))
        blocked = sum(bool(j.blocked()) for j in compiled.jobs)
        self.assertGreater(blocked, 0)
        self.assertLess(blocked, len(compiled.jobs))
        self.assertEqual(blocked, manifest["summary"]["knownBlocked"])
        self.assertEqual(compiled.fingerprint, manifest["draws"][0]["plan"])
        self.assertEqual(sum(manifest["draws"][0]["assignment"]["counts"]), len(compiled.jobs))

    def test_four_rotations_and_missing_delivery(self):
        alloc = plan(PCA, stations=[A,B], rounds=2, source=SOURCE)
        self.assertEqual(alloc, plan(PCA, stations=[A,B], rounds=2, source=SOURCE))
        self.assertEqual([d["position"] for d in alloc["draws"]], [0,1,2,3])
        self.assertEqual([d["station"] for d in alloc["draws"]], [A,B,A,B])
        self.assertEqual(alloc["groups"][0]["unplanned"], [])
        self.assertEqual(compare(alloc)["summary"]["absent"], 24)

        def loss(job, i):
            if job["row"]["kind"] == "studio":
                return [(.05, Fault("CRASHED", "simulated-view-crash"))]
            return [(.05, answer(job))]

        docs = [self.document(options(PCA, station=k, slot=i, stride=2, cycle=j), steps=loss)
                for j in range(2) for i,k in enumerate([A,B])]
        missing = compare(alloc, docs[:3])
        self.assertEqual(missing, compare(alloc, [docs[1], docs[2], docs[1], docs[0]]))
        s = missing["summary"]
        self.assertEqual((s["tasks"], s["plannedMembers"], s["memberAssignments"]), (24,19,24))
        self.assertEqual((s["absent"], s["accepted"], s["failed"], s["exitCode"]), (6,17,1,2))
        self.assertEqual((s["missingFractions"],s["membersNotReceived"]), (1,1))
        self.assertEqual(missing["draws"][3]["counts"]["absent"], 6)
        self.assertEqual(missing["groups"][0]["missing"]["unreceived"], ["project-1-eq"])
        self.assertEqual(missing["groups"][0]["withFailure"], ["3d"])
        self.assertEqual(s["membersAcceptedEveryTime"], 12)
        complete = compare(alloc, docs)["summary"]
        self.assertEqual((complete["accepted"],complete["membersAcceptedEveryTime"],complete["failed"]), (23,18,1))
        # A complete set of 2D views in different draws creates no paired validation.
        self.assertEqual((complete["pcaPairs"],complete["exitCode"]), (0,2))

    def test_verified_resume_and_shard_identity(self):
        alloc = plan(PCA, shards=2, source=SOURCE)
        prefix = self.document(folder="resume", split=(1,2), max_jobs=1)
        start = compare(alloc, prefix)["summary"]
        self.assertEqual((start["accepted"],start["pending"],start["absent"],start["exitCode"]), (1,2,3,3))
        final = self.document(folder="resume", split=(1,2))
        second = self.document(split=(2,2))
        collection = merge([final, second])
        done = compare(alloc, [prefix, second, final, collection])
        self.assertEqual(done, compare(alloc, [collection, final, prefix]))
        self.assertEqual((done["summary"]["attempts"],done["summary"]["exitCode"]), (6,0))
        later = from_diagnostic(final)
        self.assertEqual(later["origin"], "retrospective")
        self.assertEqual(later["sourceDiagnostic"], final["sha256"])
        self.assertEqual(compare(later, final)["summary"]["missingFractions"], 1)
        self.assertEqual(compare(from_diagnostic(collection), collection)["summary"]["accepted"], 6)
        # A competing run disagrees on authority even if all its tasks happened to pass.
        with self.assertRaises(Invalid):
            compare(alloc, [final, self.document(split=(1,2))])
        with self.assertRaises(Invalid):
            compare(alloc, self.document())
        with self.assertRaises(Invalid):
            compare(alloc, self.document(options(PCA, slot=1), split=(1,2)))

    def test_tampering_with_other_slice_or_redigested_manifest(self):
        alloc = plan(PCA, shards=2, source=SOURCE)
        altered = deepcopy(alloc)
        altered["draws"][0]["assignment"]["slices"][1] = sha("wrong")
        with self.assertRaises(Invalid):
            compare(resigned(altered))
        doc = self.document(split=(1,2))
        doc["partition"]["requests"][1] = sha("unseen request")
        doc = resigned(doc)
        verify(doc)
        with self.assertRaises(Invalid):
            compare(alloc, doc)
        with self.assertRaises(Invalid):
            from_diagnostic(doc)

    def test_suite_prerequisite_distinct_from_never_received(self):
        header, plans = prepare(dict(schema="sherloq.suite/1", name="gate", steps=[
            dict(id="first", profile=raw()), dict(id="second", profile="pca", after=["first"])]))
        clock = FakeClock()
        execute(self.root, header, plans, clock=clock, launch=Factory(clock, steps=failure))
        suite = load(self.root / "suite.json")
        alloc = plan(PCA, source=plans["second"].header["harness"])
        s = compare(alloc, suite)["summary"]
        self.assertEqual((s["blocked"], s["absent"], s["missingFractions"], s["exitCode"]), (6,0,1,3))
        self.assertEqual((s["attempts"],s["membersNotReceived"]), (0,6))
        with self.assertRaises(Invalid):
            compare(plan(PCA, source=SOURCE), suite)
        path = self.root / "standalone"
        simulate(path, plan=plans["second"])
        unrelated = load(path / "diagnostic.json")
        self.assertEqual(compare(alloc, unrelated)["summary"]["accepted"], 6)
        for docs in ([suite, unrelated], [unrelated, suite]):
            with self.assertRaises(Invalid):
                compare(alloc, docs)

    def test_valid_step_inside_verified_suite(self):
        header, plans = prepare(dict(schema="sherloq.suite/1", name="case", steps=[
            dict(id="first", profile=raw()), dict(id="second", profile="pca", after=["first"])]))
        clock = FakeClock()
        execute(self.root, header, plans, clock=clock, launch=Factory(clock))
        suite = load(self.root / "suite.json")
        step = suite["reports"]["second"]
        alloc = from_diagnostic(step)
        self.assertEqual(compare(alloc, [step, suite]), compare(alloc, suite))
        self.assertEqual(compare(alloc, suite)["summary"]["accepted"], 6)

    def test_completed_suite_comparison_supersedes_a_pending_comparison(self):
        baseline = dict(PCA, name="later", schedule={"notBefore":"2026-12-15T00:02:00Z"})
        header, plans = prepare(dict(schema="sherloq.suite/1", name="case", steps=[
            dict(id="first", profile=baseline), dict(id="second", profile="pca", compareWith="first")]))
        clock = FakeClock()
        execute(self.root, header, plans, clock=clock, launch=Factory(clock))
        pending = load(self.root / "suite.json")
        alloc = from_diagnostic(pending["reports"]["second"])
        self.assertEqual(compare(alloc, pending)["summary"]["exitCode"], 3)
        execute(self.root, header, plans, clock=clock, launch=Factory(clock), wait=True)
        complete = load(self.root / "suite.json")
        self.assertEqual(compare(alloc, complete)["summary"]["exitCode"], 0)
        self.assertEqual(compare(alloc, [pending,complete]), compare(alloc, [complete,pending]))
        self.assertEqual(compare(alloc, [pending,complete])["summary"]["exitCode"], 0)

    def test_planned_station_and_bound_lease_are_distinct(self):
        alloc = plan(PCA, stations=[A], source=SOURCE)
        doc = self.document(options(PCA, station=A, slot=0, stride=1), max_jobs=1)
        doc["sessions"][0]["sample"]["relay"] = dict(station=B, lease=sha("lease"))
        report = compare(alloc, resigned(doc))
        draw, = report["draws"]
        f, = draw["fractions"]
        self.assertEqual((draw["selectedFor"], f["station"], f["stationSource"]), (A,B,"lease"))
        self.assertEqual(f["capability"], doc["device"]["id"])
        self.assertEqual(report["summary"]["fractionBindings"],
                         dict(profileOnly=0, lease=1, unbound=0, transferred=1, capabilityProfiles=1))

    def test_a_passing_variant_does_not_clear_a_failure_elsewhere(self):
        fixed = options(PCA, picks=["pca=distance-0"])
        alloc = plan(fixed, stations=[A,B], source=SOURCE)
        reported = [self.document(options(fixed, station=A, slot=0, stride=2)),
                    self.document(options(fixed, station=B, slot=1, stride=2), steps=failure)]
        result = compare(alloc, reported)
        s = result["summary"]
        self.assertEqual((s["accepted"],s["failed"],s["exitCode"]), (1,1,2))
        self.assertEqual((s["membersAcceptedAtLeastOnce"],s["membersAcceptedEveryTime"]), (1,0))
        self.assertEqual(result["groups"][0]["withFailure"], ["distance-0"])
        self.assertEqual(s["fractionBindings"]["capabilityProfiles"], 1)

    def test_pair_failures_and_unplanned_members(self):
        spec = options(PCA, picks=["pca=distance-0,distance-0-eq"])
        alloc = plan(spec, source=SOURCE)
        self.assertEqual(compare(alloc)["pcaPairs"]["absent"], 1)
        self.assertEqual(plan(options(PCA, sampling="full"))["summary"]["pcaPairs"], 9)
        result = compare(alloc, self.document(spec, steps=lambda j,i:pair(j,i,True)))
        self.assertEqual(result["summary"]["accepted"], 2)
        self.assertEqual(len(result["groups"][0]["unplanned"]), 17)
        self.assertEqual(result["pcaPairs"]["statuses"], {"FAILED_NUMERICAL":1})
        self.assertEqual(result["summary"]["exitCode"], 2)

    def test_multiple_views_repetitions_and_catalogue(self):
        spec = options(load(ROOT / "profiles/maps.json"), sampling="full")
        alloc = plan(spec, source=SOURCE)
        s = compare(alloc, self.document(spec, steps=failure))["summary"]
        self.assertEqual((s["failed"],s["plannedMembers"],s["membersAcceptedAtLeastOnce"]), (1,3,0))
        group = raw(select={"configurations":["colors.pca"],"sizes":[1],"kinds":["analysis"]},
                    repeat=3, modes=["auto"], requirements={"axes":["functional"]})
        spec = options(group, per_configuration=2)
        s = compare(plan(spec, source=SOURCE), self.document(spec))["summary"]
        self.assertEqual((s["population"],s["memberAssignments"],s["tasks"],s["accepted"]), (9,2,6,6))
        self.assertEqual(s["membersAcceptedEveryTime"], 2)

    def test_retry_history_and_errors_are_kept_without_private_messages(self):
        def fault(job, i):
            return [(.05, Fault("CRASHED", "PRIVATE", retry=True) if i == 1 else answer(job))]
        result = compare(plan(PCA, source=SOURCE), self.document(steps=fault))
        s = result["summary"]
        self.assertEqual((s["accepted"],s["attempts"],s["withSetback"]), (6,7,1))
        self.assertNotIn(b"PRIVATE", encode(result))
        self.assertNotIn(str(ROOT).encode(), encode(result))

    def test_invalid_assignments(self):
        for kwargs in (dict(stations=[A,A]), dict(stations=["hostname"]), dict(shards=7), dict(rounds=0)):
            with self.assertRaises(Invalid):
                plan(PCA, source=SOURCE, **kwargs)
        with self.assertRaises(Invalid):
            plan(raw(), source=SOURCE)

    def test_local_commands_never_overwrite(self):
        def cli(*args):
            with redirect_stdout(StringIO()), redirect_stderr(StringIO()):
                return main(list(map(str, args)))
        new = self.root / "manifest.json"
        after = self.root / "source.json"
        missing = self.root / "empty.json"
        result = self.root / "comparison.json"
        self.assertEqual(cli("plan", "pca", "--station", A, "--station", B,
                             "--rounds", 2, "--out", new), 0)
        self.assertEqual(cli("compare", new, "--out", missing), 3)
        self.assertEqual(load(missing)["summary"]["absent"], 24)
        self.assertEqual(cli("plan", "pca", "--out", new), 1)
        self.assertEqual(load(new)["summary"]["draws"], 4)
        self.document(folder="one")
        doc = self.root / "one" / "diagnostic.json"
        self.assertEqual(cli("from-diagnostic", doc, "--out", after), 0)
        self.assertEqual(cli("compare", after, doc, "--out", result), 0)
        self.assertEqual(load(result)["origin"], "retrospective")


if __name__ == "__main__":
    unittest.main()
