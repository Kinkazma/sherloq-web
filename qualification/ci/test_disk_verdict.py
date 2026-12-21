"""Local CLI integration. Real disk contracts, synthetic workers and simulated free bytes."""
from contextlib import redirect_stderr, redirect_stdout
from io import BytesIO, StringIO, TextIOWrapper
from pathlib import Path
import runpy
import sys
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from bench import read_profile
from ci import artifacts, test_artifacts as doubles
from ci.collect import Execution
from ci.disk_verdict import policy
from footprint import DEFAULT_BUDGET, phase
from lab.codec import ROOT, Invalid, decode, encode, load, sha
from tests.support import make


FREE = 49_876_543_210
BUDGET = 16_000_000_000
PRIVATE = "private-disk-marker"
EXAMPLE = ROOT / "footprint" / "example.json"
EXECUTION = Execution("321", 1)
FLAGS = ["--run-id", EXECUTION.run_id, "--attempt", str(EXECUTION.attempt)]


class DiskReceipts(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        worker = doubles.SmokeReceipts()
        worker.plan = cls.plan = make(profile=read_profile("smoke"))
        cls.matrix, cls.shards = artifacts.assignments(cls.plan)
        cls.checkout = phase.models(cls.plan, cls.matrix, EXECUTION, EXAMPLE)
        cls.local = phase.models(cls.plan, cls.matrix, EXECUTION, EXAMPLE, local=True)
        cls.diagnostics = {}
        for i, _ in cls.shards:
            doc = worker.simulate(i)
            doc["extra"] = {"path": "/tmp/" + PRIVATE, "log": PRIVATE}
            cls.diagnostics[i] = encode(doubles.resign(doc)) + b"\n"

    def setUp(self):
        tmp = TemporaryDirectory(prefix=PRIVATE, dir=ROOT / "ci")
        self.addCleanup(tmp.cleanup)
        self.base = Path(tmp.name)
        self.parts = self.base / "parts"
        self.parts.mkdir()
        for i, _ in self.shards:
            self.source(i).write_bytes(self.diagnostics[i])
            self.part(i).parent.mkdir()
        # The CLI must compile the same catalogue and plan as the worker double.
        binding = patch("lab.plan.source_signature", return_value=self.plan.header["harness"])
        binding.start()
        self.addCleanup(binding.stop)

    def source(self, i):
        return self.base / f"diagnostic-{i}.json"

    def state(self, i):
        return self.base / f"disk-{i}"

    def part(self, i):
        return self.parts / EXECUTION.artifact(i) / "receipt.json"

    def public(self, text):
        for value in (PRIVATE, str(ROOT), str(FREE), "freeBytes", "headroomBytes",
                      "freeDelta", "allowanceSha256", "budgetBytes", '"log"', '"path"'):
            self.assertNotIn(value, text)

    def cli(self, *args, rejected=False, exit_code=0):
        """Use the actual script error handler and binary JSON emitter, in process."""
        script = str(ROOT / "ci" / "artifacts.py")
        out = TextIOWrapper(BytesIO(), encoding="utf-8", write_through=True)
        self.addCleanup(out.close)
        err = StringIO()
        with (redirect_stdout(out), redirect_stderr(err), patch.object(sys, "path", sys.path.copy()),
              patch.object(sys, "argv", [script, *map(str, args), *FLAGS]),
              self.assertRaises(SystemExit) as result):
            runpy.run_path(script, run_name="__main__")
        self.assertEqual(result.exception.code, 1 if rejected else exit_code)
        text = out.buffer.getvalue().decode()
        self.public(text + err.getvalue())
        if rejected:
            self.assertFalse(text)
            self.assertEqual(decode(err.getvalue()), {"error":"ci-artifact-rejected", "exitCode":1})
            return
        self.assertEqual(err.getvalue(), "")
        source = Path(args[args.index("--out")+1] if "--out" in args else args[1])
        self.public(source.read_text(encoding="utf-8"))
        receipt = artifacts.read_artifact(source)
        parts = receipt.get("receipts", [receipt])
        self.assertEqual(decode(text), dict(verified=True, summary=receipt["summary"],
                                            chromium=[p["chromium"] for p in parts]))
        return receipt

    def project(self, i, *extra):
        return ["project", self.source(i), "--out", self.part(i), "--shard", f"{i}/2", *extra]

    def options(self, i, scope="checkout", budget=BUDGET, allowances=EXAMPLE):
        return ["--require-disk", scope, "--disk-state", self.state(i),
                "--disk-allowances", allowances, "--disk-budget", budget]

    def gather(self, scope):
        return ["gather", self.parts, "--matrix", encode(self.matrix).decode(),
                "--out", self.base/"smoke.json", "--require-disk", scope]

    def workflow(self, name, i=1, *, free=FREE, budget=BUDGET, allowances=EXAMPLE, code=0):
        args = [name, "--state", self.state(i), "--matrix", encode(self.matrix).decode(),
                "--profile", "smoke", "--shard", f"{i}/2", "--plan", self.plan.fingerprint,
                "--seconds", self.matrix["include"][i-1]["seconds"], "--budget-bytes", budget,
                "--allowances", allowances, *FLAGS]
        out, err = StringIO(), StringIO()
        with (patch.object(phase.shutil, "disk_usage", return_value=SimpleNamespace(free=free)),
              redirect_stdout(out), redirect_stderr(err)):
            try:
                status = phase.main(list(map(str, args)))
            except SystemExit as exc:
                status = exc.code
        self.public(out.getvalue() + err.getvalue())
        self.assertEqual(status, code)
        self.assertFalse(out.getvalue() and err.getvalue())
        result = decode(out.getvalue() or err.getvalue())
        self.assertEqual(result["exitCode"], code)
        return result

    def checkpoints(self, model, i, names, run_free=FREE):
        samples = []
        for name in names:
            reading = SimpleNamespace(free=run_free if name=="run" else FREE)
            with patch.object(phase.shutil, "disk_usage", return_value=reading):
                samples.append(phase.checkpoint(self.state(i), model, name))
        return samples

    def test_wrong_process_exit_prevents_closed_success(self):
        i=1
        self.checkpoints(self.checkout[1,2],i,phase.WORKFLOW)
        for value in ("1", "2", "3", "137", "", PRIVATE):
            self.cli(*self.project(i,*self.options(i),"--process-exit",value),rejected=True)
            self.assertFalse(self.part(i).exists())
        self.cli(*self.project(i,*self.options(i),"--process-exit","0"))

    def test_mixed_sixteen_and_thirty_two_gigabytes_cannot_be_gathered(self):
        for i,b in ((1,BUDGET),(2,2*BUDGET)):
            model=phase.models(self.plan,self.matrix,EXECUTION,EXAMPLE,budget=b)[i,2]
            self.checkpoints(model,i,phase.WORKFLOW)
            self.cli(*self.project(i,*self.options(i,budget=b)))
        self.cli(*self.gather("checkout"),rejected=True)
        self.assertFalse((self.base/"smoke.json").exists())

    def test_checkout_cli_decimal_boundary_and_combined_summary(self):
        self.assertEqual(DEFAULT_BUDGET, BUDGET)
        for i, n in self.shards:
            model = self.checkout[i, n]
            limit = FREE - BUDGET + model["assumedAlreadyPresentBytes"] + model["protectedBytes"]
            for name in phase.WORKFLOW:
                result = self.workflow(name, i, free=limit if name=="run" else FREE)
                self.assertEqual(result, dict(phase=name, decision="within-model", exitCode=0,
                                              exampleAllowances=True, measuredPeak=False))
            self.assertEqual(load(self.state(i)/"run.json")["headroomBytes"], 0)
            part = self.cli(*self.project(i, *self.options(i)))
            self.assertEqual(part["disk"], dict(scope="checkout", phase="run", policySha256=policy("checkout",BUDGET,sha(load(EXAMPLE))), decision="within-model",
                                                exitCode=0, measuredPeak=False))
            self.cli("check", self.part(i), "--shard", f"{i}/2", "--require-disk", "checkout")
        bundle = self.cli(*self.gather("checkout"))
        self.assertEqual(bundle["summary"], dict(accepted=4, selected=4, pending=0, exitCode=0))
        self.assertEqual((bundle["diskIncidents"], bundle["computeExitCode"]), ([], 0))
        self.cli("check", self.base/"smoke.json", "--require-disk", "checkout")
        self.cli("check", self.base/"smoke.json", "--require-disk", "local-links", rejected=True)

    def test_custom_checkout_limit_preserves_an_incomplete_calculation(self):
        worker = doubles.SmokeReceipts()
        worker.plan = self.plan
        self.source(1).write_bytes(encode(worker.simulate(1, limit=1)) + b"\n")
        # A non-default budget must bind both CLI calls, even at a one-byte difference.
        budget = BUDGET - 1
        for name in phase.WORKFLOW[:-1]:
            self.workflow(name, budget=budget)
        contract = load(self.state(1)/"model.json")
        self.assertEqual(contract["budgetBytes"], budget)
        free = FREE - BUDGET + contract["assumedAlreadyPresentBytes"] + contract["protectedBytes"]
        event = self.workflow("run", budget=budget, free=free, code=2)
        self.assertEqual(event, dict(phase="run", decision="over-budget", exitCode=2, limits=["budget"],
                                     measuredPeak=False, exampleAllowances=True))
        self.cli(*self.project(1, *self.options(1)), rejected=True)
        doc = self.cli(*self.project(1, *self.options(1, budget=budget)))
        self.assertEqual((doc["computeExitCode"], doc["summary"]["exitCode"]), (3, 1))
        self.assertEqual((doc["summary"]["pending"], doc["disk"]["decision"]), (1, "over-budget"))
        check = ["check", self.part(1), "--shard", "1/2", "--require-disk", "checkout"]
        self.cli(*check)
        self.cli(*check, "--disk-budget", budget, rejected=True)

    def test_local_one_byte_over_then_release_does_not_clear_incident(self):
        model = self.local[1, 2]
        self.assertEqual(model["assumedAlreadyPresentBytes"], 0)
        free = FREE - BUDGET + model["protectedBytes"] - 1
        samples = self.checkpoints(model, 1, phase.LOCAL[:-1], free)
        run = samples[-1]
        self.assertEqual((run["headroomBytes"], run["limits"], run["exitCode"]), (-1, ["budget"], 2))
        with self.assertRaises(Invalid):
            self.checkpoints(model, 1, ["released"])
        part = self.cli(*self.project(1, *self.options(1, "local-links")))
        self.assertEqual(part["disk"], dict(scope="local-links", phase="run", policySha256=policy("local-links",BUDGET,sha(load(EXAMPLE))), decision="over-budget",
                                            exitCode=1, measuredPeak=False))
        self.assertEqual((part["summary"]["exitCode"], part["computeExitCode"]), (1, 0))
        self.checkpoints(self.local[2, 2], 2, phase.LOCAL)
        self.cli(*self.project(2, *self.options(2)), rejected=True)
        other = self.cli(*self.project(2, *self.options(2, "local-links")))
        self.assertEqual(other["disk"]["phase"], "released")
        self.cli(*self.gather("checkout"), rejected=True)
        bundle = self.cli(*self.gather("local-links"), exit_code=1)
        self.assertEqual((bundle["diskIncidents"], bundle["computeExitCode"]), ([1], 0))
        self.assertEqual((bundle["summary"]["accepted"], bundle["summary"]["exitCode"]), (4, 1))
        # Even a recomputed green suffix must not supersede the failing reading.
        released = phase.sample(model, "released", FREE, samples)
        self.assertEqual(released["exitCode"], 0)
        (self.state(1)/"released.json").write_bytes(encode(released) + b"\n")
        args = self.project(1, *self.options(1, "local-links"))
        args[args.index("--out")+1] = self.base/"receipt.json"
        self.cli(*args, rejected=True)

    def test_missing_last_phase_is_reported_but_gaps_are_rejected(self):
        self.checkpoints(self.checkout[1, 2], 1, phase.WORKFLOW[:-1])
        part = self.cli(*self.project(1, *self.options(1)))
        self.assertEqual(part["disk"], dict(scope="checkout", phase="run", policySha256=policy("checkout",BUDGET,sha(load(EXAMPLE))), decision="missing",
                                            exitCode=1, measuredPeak=False))
        self.assertEqual((part["computeExitCode"], part["summary"]["exitCode"]), (0, 1))
        self.checkpoints(self.checkout[2, 2], 2, phase.WORKFLOW)
        (self.state(2)/"install.json").rename(self.base/"outside.json")
        self.cli(*self.project(2, *self.options(2)), rejected=True)

    def test_incomplete_or_resigned_false_final_measurement_rejected(self):
        self.checkpoints(self.checkout[1, 2], 1, phase.WORKFLOW)
        path = self.state(1)/"run.json"
        doc = load(path)
        # Last phase has no descendant hash to catch a recomputed signature.
        for change in (lambda d:d.pop("freeBytes"), lambda d:d.update(headroomBytes=0),
                       lambda d:d.update(previous="f"*64), lambda d:d.update(log=PRIVATE)):
            modified = dict(doc)
            change(modified)
            path.write_bytes(encode(doubles.resign(modified)) + b"\n")
            self.cli(*self.project(1, *self.options(1)), rejected=True)
            self.assertFalse(self.part(1).exists())

    def test_disk_optional_until_explicitly_required(self):
        for i, _ in self.shards:
            part = self.cli(*self.project(i))
            self.assertNotIn("disk", part)
            self.assertNotIn("computeExitCode", part)
            check = ["check", self.part(i), "--shard", f"{i}/2"]
            self.cli(*check)
            self.cli(*check, "--require-disk", "checkout", rejected=True)
            self.cli(*check, "--disk-budget", BUDGET, rejected=True)
        self.cli(*self.gather("checkout"), rejected=True)

    def test_project_requires_complete_matching_disk_options(self):
        self.checkpoints(self.checkout[1, 2], 1, phase.WORKFLOW)
        options = self.options(1)
        for pos in range(0, len(options), 2):
            self.cli(*self.project(1, *options[:pos], *options[pos+2:]), rejected=True)
        for budget in (0, -1, 2**53, 16*1024**3, PRIVATE):
            self.cli(*self.project(1, *self.options(1, budget=budget)), rejected=True)
        self.cli(*self.project(2, *options), rejected=True)
        self.cli(*self.project(1, *self.options(1, "local-links")), rejected=True)
        self.assertFalse(self.part(1).exists())

    def test_incomplete_allowances_never_mean_zero(self):
        spec = load(EXAMPLE)
        spec["additionalBytes"].pop("reserve")
        path = self.base/"incomplete.json"
        path.write_bytes(encode(spec))
        result = self.workflow("before", allowances=path, code=3)
        self.assertEqual(result["decision"], "unknown")
        self.assertFalse(self.state(1).exists())
        self.checkpoints(self.checkout[1, 2], 1, phase.WORKFLOW)
        self.cli(*self.project(1, *self.options(1, allowances=path)), rejected=True)

    def test_phase_and_project_share_integer_limit_and_redact_parse_errors(self):
        for value in (PRIVATE, 0, -1, 2**53):
            event = self.workflow("before", budget=value, code=1)
            self.assertEqual(event["decision"], "invalid")
            self.assertFalse(self.state(1).exists())
        limit = 2**53 - 1
        self.workflow("before", budget=limit)
        doc = self.cli(*self.project(1, *self.options(1, budget=limit)))
        self.assertEqual((doc["disk"]["decision"], doc["disk"]["phase"]), ("missing", "checkout"))


if __name__ == "__main__":
    unittest.main()
