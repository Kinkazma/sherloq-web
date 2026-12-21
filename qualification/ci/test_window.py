"""Only virtual time, simulated worker messages, and a synthetic Python audit event."""
from __future__ import annotations

from pathlib import Path
import os
import subprocess
import tempfile
import time
import unittest
from unittest.mock import patch, Mock

from ci.check_window import BUDGET, ROOT, WORKER, _invoke, _observer, _worker_command, check
from lab.calendar import instant
from lab.codec import Invalid, encode, iso, load, save, sha
from tests.support import Factory, FakeClock, answer, checkpoint, simulate


class Window(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory(dir=ROOT/"ci")
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)/"result"
        self.clock = FakeClock("2026-12-15T12:00:00.500Z")
        self.requests = []
        self.probes = []
        self.receipts = True

    def simulate(self, bench, root, plan, opening, first):
        probe = []
        audit = _observer(opening, probe.append, self.clock.wall, self.clock.monotonic)

        class Simulated(Factory):
            def __call__(self, target, inputs):
                audit("subprocess.Popen", ("node", WORKER, None, {}))
                return super().__call__(target, inputs)

        def steps(job, number):
            self.requests.append(job["row"]["id"])
            prefix = [(0.01, checkpoint(job))] if self.receipts else []
            return [*prefix,(0.01,answer(job))]

        _, _, code = simulate(root, plan=plan, clock=self.clock, factory=Simulated(self.clock, steps=steps),
                              wait=True, max_jobs=1 if first else 0, max_seconds=BUDGET)
        self.assertEqual(len(probe),1)
        self.probes.append(probe[0])
        return code, probe[0], load(root/"summary.json")

    def trial(self, invoke=None):
        return check(self.root, invoke=invoke or self.simulate, wall=self.clock.wall)

    def test_virtual_wait_limit_and_next_invocation(self):
        proof=self.trial()
        self.assertEqual(load(self.root/"window.json"), proof)
        self.assertEqual(proof.pop("sha256"),sha(proof))
        first,second=proof["first"],proof["resumed"]
        self.assertEqual(first["beforeLaunchMs"],5500)
        self.assertEqual(first["workerLaunch"],proof["schedule"]["notBefore"])
        self.assertEqual(second["beforeLaunchMs"],0)
        self.assertEqual(self.requests,[first["case"],second["case"]])
        self.assertEqual(len(set(self.requests)),2)
        self.assertEqual([first["exitCode"],second["exitCode"]],[3,0])
        self.assertEqual([first["pending"],second["pending"]],[1,0])
        self.assertEqual(second["diagnosticSha256"],load(self.root/"diagnostic.json")["sha256"])
        self.assertNotIn(str(self.root),encode(proof).decode())
        self.assertNotIn("SHERLOQ_INPUTS",encode(proof).decode())

    def test_early_unexpected_and_duplicate_launches_are_stopped_at_audit(self):
        events=[]
        opening=self.clock.wall()+3
        def observer():
            return _observer(opening,events.append,self.clock.wall,self.clock.monotonic)
        event=("node",WORKER,None,{})
        with self.assertRaises(Invalid):
            observer()("subprocess.Popen",event)
        clock_jump=observer()
        self.clock.epoch+=3
        with self.assertRaises(Invalid):
            clock_jump("subprocess.Popen",event)
        with self.assertRaises(Invalid):
            observer()("subprocess.Popen",("node",["node","other"],None,{}))
        self.assertEqual(events,[])
        good=observer()
        good("open",())
        good("subprocess.Popen",event)
        with self.assertRaises(Invalid):
            good("subprocess.Popen",event)
        self.assertEqual(len(events),1)

    def test_exact_windows_command_line_and_posix_argv(self):
        command = subprocess.list2cmdline(WORKER)
        self.assertTrue(_worker_command(None, command, "nt"))
        self.assertFalse(_worker_command(None, command+" extra", "nt"))
        self.assertFalse(_worker_command("other", command, "nt"))
        self.assertTrue(_worker_command("node", WORKER, "posix"))
        self.assertFalse(_worker_command(None, command, "posix"))

    def test_early_launch_cannot_be_hidden_by_later_browser_readiness(self):
        def broken(*args):
            code, probe, summary=self.simulate(*args)
            probe["workerLaunch"]=iso(instant(probe["workerLaunch"])-.001)
            return code,probe,summary
        with self.assertRaisesRegex(Invalid,"UTC"):
            self.trial(broken)
        self.assertEqual(len(self.requests),1)
        self.assertFalse((self.root/"window.json").exists())

    def test_result_without_checkpoint_is_insufficient(self):
        self.receipts=False
        with self.assertRaisesRegex(Invalid,"journal sequence"):
            self.trial()
        self.assertFalse((self.root/"window.json").exists())

    def test_independently_valid_replacement_history_is_refused(self):
        def alternate(bench, root, plan, opening, first):
            if first:
                return self.simulate(bench, root, plan, opening, True)
            # Replace the prefix with a second, internally coherent synthetic experiment.
            other=self.root.parent/"other"
            self.clock=FakeClock("2026-12-15T12:00:00.500Z")
            self.simulate(bench,other,plan,opening,True)
            obs=self.simulate(bench,other,plan,opening,False)
            for name in ("summary.json","events.jsonl","diagnostic.json"):
                (other/name).replace(root/name)
            return obs
        with self.assertRaisesRegex(Invalid,"prefix"):
            self.trial(alternate)
        self.assertFalse((self.root/"window.json").exists())

    def test_changed_diagnostic_blocks_resume(self):
        def corrupt(*args):
            result=self.simulate(*args)
            path=self.root/"diagnostic.json"
            doc=load(path)
            doc["summary"]["pending"]=0
            save(path,doc)
            return result
        with self.assertRaises(ValueError):
            self.trial(corrupt)
        self.assertEqual(len(self.requests),1)

    def test_existing_directory_and_signed_tree_are_untouched(self):
        self.root.mkdir()
        with self.assertRaises(Invalid):
            self.trial()
        self.assertEqual(list(self.root.iterdir()),[])
        with self.assertRaises(Invalid):
            check(ROOT/"browser"/"unused-control",invoke=self.simulate)
        self.assertEqual(self.requests,[])

    def test_timeout_bounds_the_disposable_python_wrapper(self):
        child=Mock()
        child.communicate.side_effect=subprocess.TimeoutExpired("synthetic",1)
        with patch.dict(os.environ, {"SHERLOQ_INPUTS":"unused"}), \
                patch("ci.check_window.subprocess.Popen",return_value=child) as spawn:
            with self.assertRaises(subprocess.TimeoutExpired):
                _invoke(ROOT/"bench.py",self.root,Mock(fingerprint="test"),1,True)
        child.terminate.assert_called_once()
        child.kill.assert_called_once()
        child.wait.assert_called_once_with(timeout=3)
        args=spawn.call_args.args[0]
        self.assertNotIn("SHERLOQ_INPUTS",spawn.call_args.kwargs["env"])
        self.assertIn("--wait",args)
        self.assertEqual(args[-2:],["--max-jobs","1"])

    def test_wrapper_observes_a_simulated_event_in_its_own_interpreter(self):
        # sys.audit emits the event, it does not create a worker or browser.
        bench=self.root.parent/"stub.py"
        bench.write_text("""import sys
from ci.check_window import WORKER
assert '--wait' in sys.argv and '--max-jobs' not in sys.argv
sys.audit('subprocess.Popen', 'node', WORKER, None, {})
print('{"synthetic":true}')
""",encoding="utf-8")
        code,probe,summary=_invoke(bench,self.root,Mock(fingerprint="test"),int(time.time())-1,False)
        self.assertEqual((code,summary),(0,{"synthetic":True}))
        self.assertGreaterEqual(instant(probe["workerLaunch"]),instant(probe["started"]))

    def test_premature_observation_blocks_a_cli_even_when_code_three_was_expected(self):
        bench=self.root.parent/"stub.py"
        bench.write_text("""import sys
from ci.check_window import WORKER
assert sys.argv[-2:] == ['--max-jobs','1']
sys.audit('subprocess.Popen', 'node', WORKER, None, {})
raise SystemExit(3)
""",encoding="utf-8")
        with self.assertRaisesRegex(Invalid,"Premature"):
            _invoke(bench,self.root,Mock(fingerprint="test"),int(time.time())+60,True)
