"""No browser, no worker, no product data. Exercise real private pipe endpoints."""
from contextlib import contextmanager, ExitStack
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import bench
from lab.codec import decode


@contextmanager
def pipe():
    read, write = os.pipe()
    with os.fdopen(read, "rb", buffering=0) as source, os.fdopen(write, "wb", buffering=0) as sink:
        yield source, sink


class CampaignOutputTests(unittest.TestCase):
    def temporary(self):
        return tempfile.TemporaryFile(dir=Path(__file__).parent)

    def test_file_redirect_preserves_messages(self):
        with self.temporary() as output, self.temporary() as warning, \
                patch("sys.stdout", output), patch("sys.stderr", warning):
            sink = bench.CampaignOutput()
            sink.notify({"case": "test"})
            summary = {"name": "résumé", "notes": "x"*6000}
            sink.finish(summary, 2)
            output.seek(0)
            self.assertEqual(list(map(decode, output)), [{"case":"test"}, summary])
            self.assertEqual(warning.tell(), 0)

    def test_pipe_receives_a_complete_final_document(self):
        with pipe() as (source, output), self.temporary() as warning, \
                patch("sys.stdout", output), patch("sys.stderr", warning):
            summary = {"exitCode": 3, "content": "x"*1500}
            bench.CampaignOutput().finish(summary, 3)
            output.close()
            self.assertEqual(decode(source.read()), summary)
            self.assertEqual(warning.tell(), 0)

    def test_reader_gone_keeps_disk_result_authoritative(self):
        with pipe() as (source, output), self.temporary() as warning, \
                patch("sys.stdout", output), patch("sys.stderr", warning):
            source.close()
            sink = bench.CampaignOutput()
            sink.notify({"at": 1})
            sink.finish({"exitCode": 2}, 2)
            warning.seek(0)
            self.assertEqual(decode(warning.read()), {"warning":"campaign-output-limited",
                            "progressOmitted":1, "summaryDelivered":False, "exitCode":2})

    @unittest.skipUnless(os.name == "posix", "POSIX atomic progress frames")
    def test_full_pipe_then_reader_returns(self):
        with pipe() as (source, output), self.temporary() as warning, \
                patch("sys.stdout", output), patch("sys.stderr", warning):
            sink = bench.CampaignOutput()
            os.set_blocking(output.fileno(), False)
            written = 0
            for i in range(16000):
                sink.notify({"n": i, "case": "x"*90})
                if sink.omitted:
                    break
                written += 1
            self.assertGreater(written, 0)
            self.assertEqual(sink.omitted, 1)
            sink.notify({"n": "later"})
            os.set_blocking(source.fileno(), False)
            rows = source.read().splitlines()
            self.assertEqual([decode(row)["n"] for row in rows], list(range(written)))
            sink.finish({"done": True}, 0)
            output.close()
            self.assertEqual(decode(source.read()), {"done": True})
            warning.seek(0)
            self.assertEqual(decode(warning.read()), {"warning":"campaign-output-limited",
                            "progressOmitted":2, "summaryDelivered":True, "exitCode":0})

    @unittest.skipUnless(os.name == "posix", "POSIX atomic progress frames")
    def test_long_progress_does_not_leave_a_partial_json_line(self):
        with pipe() as (source, output), self.temporary() as warning, \
                patch("sys.stdout", output), patch("sys.stderr", warning):
            sink = bench.CampaignOutput()
            sink.notify({"case": "x"*bench.select.PIPE_BUF})
            sink.finish({"exitCode": 0}, 0)
            output.close()
            self.assertEqual(decode(source.read()), {"exitCode": 0})
            warning.seek(0)
            self.assertEqual(decode(warning.read())["progressOmitted"], 1)

    @unittest.skipUnless(os.name == "posix", "POSIX readiness")
    def test_full_pipe_cannot_block_either_channel(self):
        with pipe() as (_, output), patch("sys.stdout", output), patch("sys.stderr", output), \
                patch("select.select", return_value=([], [], [])) as ready:
            sink = bench.CampaignOutput()
            sink.notify({"case": "slow"})
            sink.finish({"exitCode": 0}, 0)
            waits = [call.args[3] for call in ready.call_args_list]
            self.assertEqual(len(waits), 3)
            self.assertEqual(waits[0], 0)
            self.assertTrue(all(0 <= wait <= 0.5 for wait in waits))

    def test_cli_final_after_unlock(self):
        held = []
        @contextmanager
        def lock():
            held.append(True)
            try:
                yield
            finally:
                held.pop()
        def sent(stream, doc, *, final=False):
            self.assertTrue(final)
            self.assertFalse(held)
            return True
        with ExitStack() as stack:
            for name in ("State", "Stop", "Coordinator", "compile_plan"):
                mock = stack.enter_context(patch("bench."+name))
                if name == "State":
                    mock.return_value.writer = lock
                elif name == "Stop":
                    mock.return_value.signals = lock
                elif name == "Coordinator":
                    mock.return_value.run.return_value = 3
                elif name == "compile_plan":
                    mock.return_value.shard.return_value = ([], {})
            stack.enter_context(patch("bench.catalog.inventory", return_value={}))
            stack.enter_context(patch("bench.load", return_value={"exitCode": 3}))
            stack.enter_context(patch("lab.suite.enclosing", return_value=False))
            stack.enter_context(patch("lab.suite.prepare", return_value=({}, {})))
            stack.enter_context(patch("lab.suite.read_suite"))
            stack.enter_context(patch("lab.suite.execute", return_value={"exitCode": 2}))
            line = stack.enter_context(patch("bench._live_line", side_effect=sent))
            self.assertEqual(bench.main(["run","smoke","--out","unused","--quiet"]), 3)
            self.assertEqual(bench.main(["suite","smoke","--out","unused","--quiet"]), 2)
            self.assertEqual(line.call_count, 2)
