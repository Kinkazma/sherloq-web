"""Small disposable local pipes. No engine, external service or user process."""
from pathlib import Path
import os
import sys
import tempfile
import time
import unittest

from lab.codec import ROOT
from lab.runtime import Fault, Process, worker_env


def deadline(delay=6):
    end = time.monotonic() + delay
    def remaining():
        if time.monotonic() >= end:
            raise Fault("TIMEOUT", "outside-worker")
        return end - time.monotonic()
    return remaining


class ProcessTests(unittest.TestCase):
    def launch(self, program, *args):
        process = Process([sys.executable, "-B", "-u", "-c", program, *args], env=worker_env(None))
        self.addCleanup(self.check_closed, process)
        self.addCleanup(process.close)
        return process

    def check_closed(self, process):
        self.assertIsNotNone(process.p.poll())
        self.assertFalse(process.reader.is_alive())

    def test_worker_starts_with_an_allowlist(self):
        from unittest.mock import patch
        with patch.dict(os.environ, {"TOKEN": "example", "SECRET_KEY": "example", "NODE_OPTIONS": "example",
                                     "SHERLOQ_INPUTS": "stale", "GITHUB_TOKEN": "example"}):
            self.assertFalse(set(worker_env(None)) & {"TOKEN", "SECRET_KEY", "NODE_OPTIONS", "SHERLOQ_INPUTS",
                                                       "GITHUB_TOKEN"})
            self.assertEqual(worker_env("explicit")["SHERLOQ_INPUTS"], "explicit")

    def test_eof_after_ready(self):
        p = self.launch("""print('{"type":"ready"}')""")
        self.assertEqual(p.receive(deadline()), {"type":"ready"})
        with self.assertRaises(Fault) as ctx:
            p.receive(deadline())
        self.assertEqual(ctx.exception.code, "worker-eof")

    def test_reject_duplicate_keys_and_partial_writes(self):
        for command, code in [("""print('{"type":"good","type":"bad"}')""","invalid-ndjson"),
                              ("""print('{"type":"good"}', end="")""","invalid-frame-size"),
                              ("""print('x' * (2 * 1024**2))""","invalid-frame-size")]:
            p = self.launch(command)
            with self.assertRaises(Fault) as ctx:
                p.receive(deadline())
            self.assertEqual(ctx.exception.code, code)

    def test_closed_window_precedes_send(self):
        p = self.launch("import sys\nfor line in sys.stdin: print(line,end='')")
        with self.assertRaises(Fault):
            p.send({"type":"must-never-send"}, deadline(-1))
        p.send({"type":"new-window"}, deadline())
        self.assertEqual(p.receive(deadline())["type"], "new-window")

    def test_external_timeout_and_graceful_eof(self):
        with tempfile.TemporaryDirectory(dir=ROOT/"tests") as tmp:
            signal = Path(tmp)/"signal"
            p = Process([sys.executable, "-B", "-u", "-c",
                         """import sys
from pathlib import Path
print('{"type":"ready"}')
sys.stdin.read()
Path(sys.argv[1]).write_text('closed')
""",str(signal)])
            try:
                self.assertEqual(p.receive(deadline())["type"], "ready")
                with self.assertRaises(Fault) as ctx:
                    p.receive(deadline(0.1))
                self.assertEqual(ctx.exception.code, "outside-worker")
            finally:
                p.close()
            self.assertEqual(signal.read_text(),"closed")

    def test_hung_worker_cannot_block_pipe_writer(self):
        p = self.launch("""import time
print('{"type":"ready"}')
time.sleep(30)""")
        self.assertEqual(p.receive(deadline())["type"], "ready")
        with self.assertRaises(Fault) as ctx:
            p.send({"type":"blocked","payload":"a"*1000000}, deadline(0.15))
        self.assertEqual(ctx.exception.code,"outside-worker")
