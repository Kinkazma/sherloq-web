"""In-memory protocol examples. No browser, data files or journal writes."""
import copy
import json
import unittest

from capture.facts import facts
from capture.receive import rows,compact,summary,_output_flags


def job(key="j", modes=("cpu", "accelerated"), **extra):
    return dict(id=key, case="one-image-1mp", modes=list(modes), excluded=[], **extra)


def output(name="cpu", actual="cpu", **extra):
    return {"requested": name, "actual": actual, "functional": "passed", **extra}


def finish(*results, status="PASSED", **extra):
    return dict(status=status, observation=dict(results=list(results)), **extra)


class Log:
    def __init__(self):
        self.events = []

    def add(self, kind, **data):
        seq = len(self.events) + 1
        if kind in {"checkpoint", "pulse", "end"}:
            data = dict(dict(job=self.key, attempt=self.token, elapsed=seq / 10, phase="compute"), **data)
        self.events.append(dict(kind=kind, seq=seq, at=f"2026-12-01T10:00:{seq:02}Z", **data))
        return seq

    def start(self, key="j", token="first"):
        self.key, self.token = key, token
        return self.add("start", job=key, attempt=token)

    def checkpoint(self, value):
        return self.add("checkpoint", mode=value["requested"], checkpoint=dict(output=value, inputs=["f"*64]),
                        diagnostics={"warnings": []}, phase="complete")

    def end(self, report, final=True, **extra):
        return self.add("end", status=report["status"], result=report if final else None,
                        final=final, error=report.get("error"), **extra)

    def row(self, request=None):
        before = copy.deepcopy(self.events)
        rows = facts([request or job()], self.events)
        assert self.events == before
        assert rows == json.loads(json.dumps(rows, allow_nan=False))
        return rows[0]


class TestFacts(unittest.TestCase):
    def setUp(self):
        self.log = Log()
        self.log.add("session", session="s1", deviceId="device")

    def test_request_order_not_dispatch_order_or_case_and_no_start(self):
        log = self.log
        requests = [job("later", repetition=1), job("skip", ()), job("done", repetition=2)]
        requests[1]["excluded"] = ["webgpu"]
        log.add("skip", job="skip", status="UNSUPPORTED", reason="no-eligible-mode")
        log.start("done")
        log.end(finish(output(), output("accelerated", "mixed")))
        log.add("stop", reason="waiting")
        later, skip, done = facts(requests, log.events)
        self.assertEqual([x["request"] for x in (later, skip, done)], requests)
        self.assertIsNone(later["status"])
        self.assertEqual(later["attempts"], [])
        self.assertTrue({"unsettled", "no-start"} <= set(later["flags"]))
        self.assertEqual(skip["reason"], "no-eligible-mode")
        self.assertEqual(skip["modes"], [])
        self.assertIn("modes-excluded", skip["flags"])
        self.assertEqual(done["status"], "PASSED")
        self.assertEqual([m["actual"] for m in done["modes"]], ["cpu", "mixed"])
        self.assertEqual(facts([], []), [])

    def test_recovery_keeps_issuing_interval_and_single_output(self):
        log = self.log
        start = log.start()
        cpu = log.checkpoint(output())
        error = dict(code="transport-cut", stage="complete")
        cut = log.end(dict(status="CRASHED", error=error), False)
        log.add("closed", session="s1")
        log.add("stop", reason="pause")
        log.add("resume")
        log.add("session", session="s2", deviceId="device")
        log.start(token="next")
        gpu = log.checkpoint(output("accelerated", "webgpu"))
        end = log.end(finish({"fromReceipt": "cpu"}, {"fromReceipt": "accelerated"},
                             status="PASSED_WITH_RECOVERY"))
        row = log.row()
        a, b = row["attempts"]
        self.assertEqual(a["events"], [start, cpu, cut])
        self.assertEqual(a["error"], error)
        self.assertEqual((a["session"], b["session"]), ("s1", "s2"))
        self.assertEqual(b["receipts"], {"accelerated": gpu})
        self.assertEqual(b["reported"], {"cpu": cpu, "accelerated": gpu})
        self.assertEqual([(m["seq"], m["attempt"], m["reportedSeq"]) for m in row["modes"]],
                         [(cpu, "first", end), (gpu, "next", end)])
        self.assertEqual(row["modes"][0]["previous"], [])
        self.assertIn("earlier-attempt", row["modes"][0]["flags"])
        self.assertNotIn("checkpoint-only", row["flags"])

    def test_no_end_after_checkpoint_and_diagnostic_heartbeat(self):
        log = self.log
        log.start()
        log.checkpoint(output())
        progress = dict(index=2, completed=5, total=9, backend="cpu")
        pulse = log.add("pulse", requested="accelerated", progress=progress, phase="render",
                        diagnostics={"warnings": [{"code": "storage"}]})
        row = log.row()
        a = row["attempts"][0]
        self.assertEqual(a["pulses"][0]["progress"], progress)
        self.assertEqual(a["diagnostics"][-1]["seq"], pulse)
        self.assertEqual(a["phase"], "render")
        self.assertIsNone(a["end"])
        self.assertIsNone(row["status"])
        self.assertEqual(row["modes"][0]["actual"], "cpu")
        self.assertEqual(row["modes"][0]["inputs"], ["f"*64])
        self.assertIsNone(row["modes"][1]["actual"])
        self.assertIsNone(row["modes"][1]["output"])
        self.assertEqual(row["modes"][1]["pulseSeqs"], [pulse])
        self.assertTrue({"open-attempt", "checkpoint-only", "missing-mode", "pulse-without-output"}
                        <= set(row["flags"]))
        self.assertNotIn("cpu-for-gpu-request", row["flags"])

    def test_bound_estimate_and_crash_with_no_result(self):
        log = self.log
        log.start()
        log.add("pulse", phase="kernel")
        log.end(dict(status="INTERRUPTED", error=dict(phase="kernel", timing="bounded-estimate")))
        row = log.row()
        self.assertEqual(row["error"]["phase"], "kernel")
        self.assertIn("bounded-estimate", row["flags"])
        self.assertEqual(row["status"], "INTERRUPTED")
        self.assertTrue(all(m["output"] is None for m in row["modes"]))
        self.assertNotIn("unsettled", row["flags"])

    def test_neutral_collection_and_explicit_cpu_are_not_a_success_verdict(self):
        self.log.start()
        self.log.end(finish(output(), output("accelerated", "cpu"), status="INCONCLUSIVE", collection="received"))
        row = self.log.row()
        self.assertEqual((row["status"], row["collection"]), ("INCONCLUSIVE", "received"))
        self.assertIn("cpu-for-gpu-request", row["flags"])
        self.assertNotIn("reported-fallback", row["flags"])
        self.assertNotIn("cpu-for-gpu-request", row["modes"][0]["flags"])

    def test_mixed_unknown_missing_and_not_run_remain_distinct(self):
        names = ("cpu", "webgpu", "mixed", "accelerated", "auto")
        self.log.start()
        self.log.end(finish(output("auto", "cpu"), output("webgpu", "unknown", functional="not-run"),
                            dict(requested="mixed", functional="failed", error={"phase": "decode"}),
                            output("accelerated", "multiple"), status="FAILED_FUNCTIONAL",
                            modes=[dict(requested="cpu", observed="cpu")]))
        row = self.log.row(job(modes=names))
        self.assertEqual([m["actual"] for m in row["modes"]], [None, "unknown", None, "multiple", "cpu"])
        self.assertEqual([m["flags"] for m in row["modes"]], [
            ["missing-mode"], ["not-run"], ["no-actual"], [], []])

    def test_witness_signals_survive_a_returned_answer(self):
        for detail,expect in ((dict(closed=dict(runner=False)),"cleanup-error"),
                  (dict(resumeBound=False),"resume-unbound"),
                  (dict(photo=dict(oracle=dict(status="FAILED_NUMERICAL"))),"difference")):
            w=dict(guard=dict(closed=True,aborted=1),measurement=detail)
            self.assertEqual(_output_flags(output(witness=w)),{expect,"request-aborted"})
        self.assertEqual(_output_flags(output(lifecycle=dict(failures=[{"code":"x"}]))),{"cleanup-error"})

    def test_gradient_and_export_failures_with_no_pixel_count(self):
        def flags(**measurement):
            return _output_flags(output(witness=dict(measurement=measurement)))
        self.assertEqual(flags(gradient=dict(changedPixels=None,status="FAILED_NUMERICAL",
                    reason="output-dimensions")),{"difference","gradient-difference"})
        self.assertEqual(flags(gradient=dict(status="INCONCLUSIVE",changedPixels=None)),
                         {"gradient-inconclusive"})
        self.assertEqual(flags(gradient=dict(status="PASSED",changedPixels=0)),set())
        self.assertEqual(flags(issue=dict(stage="export",code="zip"),reported=dict(partial=True)),
                         {"error","export-error","partial-output"})

    def test_archive_progress_is_a_bounded_fact_not_a_replacement_output(self):
        from .station import archive_progress
        data=dict(frame=1,member=6,members=7,pieces=1,expanded=0,bytes=505,method=8,
                  compressed=350,sha256="b"*64,format="json")
        self.assertEqual(archive_progress(dict(data,name="private.json",page=float("nan"),
            verifyMs=True,pdfSha256="?",pages=-1,detail="unbound")),data)

    def test_grouped_export_can_contain_an_error_report(self):
        arch=dict(frames=[dict(native=[dict(reported="done",partial=True,
                files=[dict(error={"code":"read"})],exportError={"code":"png"})])],
                records=[dict(saved=True,cleanup=False)])
        self.assertEqual(_output_flags(dict(archive=arch,functional="reported")),
                         {"error","cleanup-error","partial-output","read-error","export-error"})

    def test_recovered_gpu_does_not_hide_first_cpu_route(self):
        log=self.log
        log.start()
        fallback=output("accelerated","cpu",acceleration="fallback",numerical="mismatch")
        log.add("pulse",requested="accelerated",partial={"output":fallback})
        log.end(dict(status="TIMEOUT"),False)
        log.start(token="next")
        log.end(finish(output("accelerated","mixed"),status="INCONCLUSIVE",collection="received"))
        pkt=dict(sha256="test",campaign="a",plan=dict(total=1,steps=[dict(id="step")]),
                 stages=dict(step=dict(requests=[job(modes=["accelerated"],sample=None,repetition=1)],events=log.events)))
        self.assertFalse(list(rows(pkt,actual="cpu")))
        self.assertFalse(list(rows(pkt,requested="cpu",actual="cpu",history=True)))
        r=next(rows(pkt,flag=["previous-fallback"],actual="cpu",requested="accelerated",history=True))
        self.assertTrue({"earlier-route","previous-cpu-for-gpu-request","previous-difference",
                         "previous-reported-fallback","previous-timeout"}<=set(r["flags"]))
        self.assertNotIn("reported-fallback",r["flags"])
        self.assertEqual(compact(r)["modes"][0]["previous"][0]["actual"],"cpu")
        self.assertEqual(summary(pkt,[r])["requestedModes"],1)
        self.assertEqual(summary(pkt,[r])["routes"][0]["actual"],"mixed")

    def test_partial_output_is_preserved_if_worker_dies_on_next_mode(self):
        log = self.log
        log.start()
        value = output("accelerated", "cpu", functional="failed", error={"phase": "compute"})
        index = log.add("pulse", requested="accelerated", partial={"output": value, "inputs": ["a"*64]})
        log.add("pulse", requested="cpu", progress={"index": 1})
        log.end({"status": "TIMEOUT"})
        row = log.row()
        m = row["modes"][1]
        self.assertEqual((m["seq"], m["source"], m["output"]), (index, "partial", value))
        self.assertEqual(m["inputs"], ["a"*64])
        self.assertIn("partial-only", row["flags"])
        self.assertEqual(row["attempts"][0]["receipts"], {})
        self.assertNotIn("checkpoint-only", row["flags"])
        self.assertEqual(row["attempts"][0]["pulses"][0]["partial"]["inputs"], ["a"*64])

    def test_final_and_checkpoint_supersede_provisional_observations(self):
        log = self.log
        log.start()
        old = output("cpu", "unknown", functional="failed")
        other = output("accelerated", "unknown", functional="not-run")
        log.add("pulse", requested="cpu", partial={"output": old})
        log.add("pulse", requested="accelerated", partial={"output": other})
        index = log.checkpoint(output())
        last = log.end(finish(output(), other, status="UNSUPPORTED"))
        row = log.row()
        cpu, acc = row["modes"]
        self.assertEqual((cpu["seq"], cpu["source"], cpu["reportedSeq"]), (index, "checkpoint", last))
        self.assertEqual(cpu["previous"][0]["output"], old)
        self.assertEqual((acc["seq"], acc["source"], acc["previous"]), (last, "end", []))
        self.assertNotIn("partial-only", row["flags"])
        self.assertIn("changed-after-partial", row["flags"])
        self.assertIn("not-run", row["flags"])

    def test_storage_retry_keeps_prior_failed_output_without_duplicate_current_mode(self):
        log = self.log
        log.start()
        failed = output(functional="failed", error={"phase": "export"})
        incident = finish(failed, status="FAILED_FUNCTIONAL")
        old = log.end(incident, False, storageIncident=incident)
        before = log.row(job(modes=["cpu"]))
        self.assertIsNone(before["status"])
        self.assertIn("incident-only", before["flags"])
        log.start(token="next")
        new = log.end(finish(output(), status="PASSED_WITH_RECOVERY"))
        row = log.row(job(modes=["cpu"]))
        self.assertEqual(len(row["modes"]), 1)
        self.assertEqual(row["modes"][0]["seq"], new)
        self.assertEqual(row["modes"][0]["previous"][0]["seq"], old)
        self.assertNotIn("incident-only", row["flags"])
        self.assertIn("storage-incident", row["flags"])

    def test_page_ack_and_drill_are_not_additional_runs(self):
        log = self.log
        log.start()
        log.checkpoint(output())
        drill = log.add("page-drill", incident=dict(attempt="first", drill="lost-reply"))
        end = log.end(finish({"fromReceipt": "cpu"}), delivery={"attempt": "first"})
        self.assertIn("page-ack-missing", log.row(job(modes=["cpu"]))["flags"])
        ack = log.add("page-ack", ack=dict(token=dict(attempt="first")))
        row = log.row(job(modes=["cpu"]))
        self.assertNotIn("page-ack-missing", row["flags"])
        self.assertEqual(len(row["attempts"]), 1)
        a = row["attempts"][0]
        self.assertEqual((a["drill"]["seq"], a["ackSeq"], row["endSeq"]), (drill, ack, end))
        self.assertEqual(a["events"][-3:], [drill, end, ack])

    def test_receipts_only_is_a_reconstruction_not_a_new_return(self):
        log = self.log
        log.start()
        receipt = log.checkpoint(output())
        log.end({"status": "CRASHED"}, False)
        log.start(token="repair")
        log.end(finish({"fromReceipt": "cpu"}, status="INCONCLUSIVE", collection="receipts-only"))
        row = log.row(job(modes=["cpu"]))
        self.assertEqual(row["collection"], "receipts-only")
        self.assertIn("receipts-only", row["flags"])
        self.assertNotIn("received", row["flags"])
        self.assertEqual(row["modes"][0]["seq"], receipt)
        self.assertEqual(row["attempts"][1]["receipts"], {})
        self.assertNotIn("page-ack-missing", row["flags"])

    def test_inconsistent_bindings_are_not_guessed(self):
        with self.assertRaises(ValueError):
            facts([job(), job()], [])
        for variant in ["missing", "changed", "duplicate", "wrong", "unknown", "pulse"]:
            with self.subTest(variant=variant), self.assertRaises(ValueError):
                log = Log()
                log.start()
                if variant == "missing":
                    log.end(finish(dict(fromReceipt="cpu")))
                elif variant == "changed":
                    log.checkpoint(output())
                    log.end(finish(output("cpu", "webgpu")))
                elif variant == "duplicate":
                    log.checkpoint(output())
                    log.checkpoint(output())
                elif variant == "wrong":
                    log.add("pulse", attempt="different")
                elif variant == "unknown":
                    log.end(finish(output("not-requested")))
                else:
                    log.add("pulse", requested="accelerated", partial={"output": output()})
                log.row()


if __name__ == "__main__":
    unittest.main()
