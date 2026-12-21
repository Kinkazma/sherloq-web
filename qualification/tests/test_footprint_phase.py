"""Use the two real CI matrices, a fixed trace and artificial free-space readings."""
from contextlib import redirect_stderr, redirect_stdout
from copy import deepcopy
from io import StringIO
import os
from pathlib import Path
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from bench import read_profile
from ci import rehearse, roles
from ci.artifacts import assignments
from ci.collect import Execution
from footprint import phase
from lab.codec import Invalid, ROOT, decode, encode, load, save, sha
from lab.plan import compile_plan
from resources.assets import receipt
from tests.support import cases, inventory

EXAMPLE = phase.HERE / "example.json"


def plan_for(profile):
    return compile_plan(read_profile(profile), input_path=roles.inputs(profile),
                        source=sha("phase-tests"), catalog=cases(), inventory=inventory())


class Checkpoints(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        digest = receipt()["runner"]
        for module in ("footprint.stock", "resources.admission"):
            cls.enterClassContext(patch(module+".runner_digest", return_value=digest))
        cls.plan = plan_for(roles.PHOTOS)
        cls.matrix, cls.shards = assignments(cls.plan)
        cls.run_id = Execution("123", 1, roles.PHOTOS)
        cls.models = phase.models(cls.plan, cls.matrix, cls.run_id, EXAMPLE)
        cls.model = cls.models[1, 4]

    def setUp(self):
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory(dir=ROOT / "tests")))
        self.folder = self.root / "disk"

    def mark(self, stage, free, model=None):
        with patch("footprint.phase.shutil.disk_usage", return_value=SimpleNamespace(free=free)):
            return phase.checkpoint(self.folder, model or self.model, stage)

    def test_selection_is_the_same_as_the_timing_and_restore_contracts(self):
        for role, expected in ((roles.SMOKE, 2), (roles.PHOTOS, 4)):
            plan = plan_for(role)
            matrix, shards = assignments(plan)
            models = phase.models(plan, matrix, Execution("12", 1, role), EXAMPLE)
            self.assertEqual(len(models), expected)
            for i, n in shards:
                model = models[i, n]
                self.assertEqual(model["assignment"], matrix["include"][i-1])
                estimate = model["fraction"]
                jobs, scope = plan.shard(i, n)
                self.assertEqual(estimate["jobs"], len(jobs))
                self.assertEqual(estimate["requestsSha256"], scope["requests"][i-1])
                self.assertEqual(model["assumedAlreadyPresentBytes"] + model["futureAdditionalBytes"]["before"]
                                 + model["protectedBytes"], estimate["requiredBytes"])
                self.assertEqual(model["futureAdditionalBytes"]["install"],
                                 10**9 + estimate["textReportsBytes"])
                self.assertTrue(model["exampleAllowances"])
                self.assertFalse(model["measuredPeak"])
                self.assertNotIn(str(ROOT), encode(model).decode())

    def test_unknown_stale_or_changed_assignments_do_not_create_output(self):
        altered = deepcopy(self.matrix)
        altered["include"][0]["reservedSeconds"] -= 1
        with self.assertRaises(Invalid):
            phase.models(self.plan, altered, self.run_id, EXAMPLE)
        with self.assertRaises(Invalid):
            phase.models(self.plan, self.matrix, Execution("12", 1, roles.SMOKE), EXAMPLE)
        costs = load(EXAMPLE)
        del costs["additionalBytes"]["installTransient"]
        save(self.root / "costs.json", costs)
        with self.assertRaises(phase.Unknown):
            phase.models(self.plan, self.matrix, self.run_id, self.root / "costs.json")
        with patch("footprint.stock.runner_digest", return_value=sha("drift")), self.assertRaises(phase.Unknown):
            phase.models(self.plan, self.matrix, self.run_id, EXAMPLE)
        other = SimpleNamespace(stat=lambda: SimpleNamespace(st_dev=-1))
        with self.assertRaises(phase.Unknown):
            phase.checkpoint(self.folder, self.model, "before", volumes=[other])
        self.assertFalse(self.folder.exists())

    def test_dynamic_reserve_no_double_charge_and_lost_free_space(self):
        need = self.model["futureAdditionalBytes"]["before"] + self.model["protectedBytes"]
        start = self.mark("before", need)
        self.assertEqual(start["headroomBytes"], 0)
        cost = self.model["futureAdditionalBytes"]["checkout"] + self.model["protectedBytes"]
        nxt = self.mark("checkout", cost-1)
        self.assertEqual(nxt["decision"], "over-budget")
        self.assertEqual(nxt["limits"], ["volume"])
        self.assertEqual(nxt["freeDeltaBytes"], cost-1-need)
        self.assertEqual(nxt["previous"], start["sha256"])
        self.assertEqual(nxt["exitCode"], 2)
        self.assertEqual(nxt, load(self.folder/"checkout.json"))
        with self.assertRaises(Invalid):
            self.mark("restore", need)

    def test_budget_is_independent_of_recovered_free_space(self):
        ceiling = self.model["fraction"]["requiredBytes"]
        model = phase.models(self.plan, self.matrix, self.run_id, EXAMPLE, budget=ceiling-1)[1,4]
        denial = self.mark("before", 100*10**9, model)
        self.assertEqual(denial["exitCode"], 2)
        self.assertEqual(denial["limits"], ["budget"])
        before = phase.sample(self.model, "before", 40*10**9, [])
        grew = phase.sample(self.model, "checkout", 45*10**9, [before])
        self.assertEqual(grew["remainingBudgetBytes"], before["remainingBudgetBytes"])
        shrank = phase.sample(self.model, "checkout", 26*10**9, [before])
        self.assertEqual(shrank["exitCode"], 2)

    def test_order_changes_and_rewritten_prefix_refused(self):
        self.mark("before", 12*10**9)
        with self.assertRaises(Invalid):
            self.mark("restore", 12*10**9)
        with self.assertRaises(Invalid):
            self.mark("checkout", 12*10**9, self.models[2,4])
        changed = phase.models(self.plan, self.matrix, Execution("123", 2, roles.PHOTOS), EXAMPLE)
        with self.assertRaises(Invalid):
            self.mark("checkout", 12*10**9, changed[1,4])
        doc = load(self.folder/"before.json")
        save(self.folder/"before.json", dict(doc, freeBytes=doc["freeBytes"]+1))
        with self.assertRaises(Invalid):
            self.mark("checkout", 12*10**9)
        with self.assertRaises(FileExistsError):
            self.mark("before", 12*10**9)

    def test_local_rehearsal_skip_checkouts_and_installs(self):
        local = phase.models(self.plan, self.matrix, self.run_id, EXAMPLE, local=True)[1,4]
        self.assertEqual(local["assumedAlreadyPresentBytes"], 0)
        self.assertEqual(local["futureAdditionalBytes"]["linked"], self.model["futureAdditionalBytes"]["install"])
        for stage in phase.LOCAL:
            data = self.mark(stage, 4*10**9, local)
            self.assertEqual(data["exitCode"], 0)
        self.assertNotIn("install", local["futureAdditionalBytes"])
        self.assertGreater(local["fraction"]["requiredBytes"], 4*10**9)

    def test_local_rehearsal_rejects_before_linking_or_launching(self):
        # Substitute the plan command only. The first disk refusal must precede all browser attempts.
        pretend = SimpleNamespace(returncode=0, stdout=encode(self.matrix))
        with patch.object(rehearse, "ROOT", ROOT/"ci"), patch.object(rehearse, "roots", return_value=()), \
                patch.object(rehearse, "compile_plan", return_value=self.plan), \
                patch.object(rehearse.subprocess, "run", return_value=pretend) as command, \
                patch.object(rehearse, "subset") as subset, \
                patch("footprint.phase.shutil.disk_usage", return_value=SimpleNamespace(free=0)), \
                self.assertRaisesRegex(Invalid, "disk headroom"):
            rehearse.run(self.folder, roles.PHOTOS, allowances=EXAMPLE)
        subset.assert_not_called()
        command.assert_called_once()
        self.assertEqual(command.call_args.args[0][2:4], ["bench.py","matrix"])
        self.assertEqual(load(self.folder/"footprint"/"shard-1"/"before.json")["exitCode"], 2)

    def test_workflow_binds_all_five_stages_and_logs_no_telemetry(self):
        env = dict(DISK_PROFILE=roles.PHOTOS, DISK_STATE=str(self.folder), PLAN=self.plan.fingerprint,
                   SHARD="4/4", LIMIT="600", DISK_MATRIX=encode(self.matrix).decode(), DISK_ALLOWANCES=str(EXAMPLE),
                   DISK_BUDGET_BYTES="16000000000", GITHUB_RUN_ID="123", GITHUB_RUN_ATTEMPT="1")
        with patch.dict(os.environ, env), patch.object(phase,"compile_plan", return_value=self.plan), \
                patch("footprint.phase.shutil.disk_usage", return_value=SimpleNamespace(free=11*10**9)):
            for key, value in (("PLAN",sha("different")), ("SHARD","1/2"), ("LIMIT","599")):
                with patch.dict(os.environ,{key:value}), redirect_stderr(StringIO()):
                    self.assertEqual(phase.main(["before"]),1)
            self.assertFalse(self.folder.exists())
            for stage in phase.WORKFLOW:
                stream = StringIO()
                with redirect_stdout(stream):
                    self.assertEqual(phase.main([stage,"--volume",str(self.root)]),0)
                self.assertEqual(decode(stream.getvalue()), dict(phase=stage,decision="within-model",
                                  measuredPeak=False,exitCode=0,exampleAllowances=True))
        self.assertEqual(load(self.folder/"model.json"), self.models[4,4])
