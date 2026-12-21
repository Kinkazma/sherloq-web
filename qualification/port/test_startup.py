"""Startup collection and sealed replay, without a browser or model."""
from copy import deepcopy
from hashlib import sha256
import unittest
from unittest.mock import patch

from capture import packet, test_packet
from lab.codec import Invalid
from lab.runtime import Fault, unpack
from lab.startup import validate


def failure(**changes):
    return {"type":"error","message":"Page loop stopped startup",**changes}


def module(name="science/region-binding.mjs"):
    return {"scope":"lab","status":404,"nameSha256":sha256(name.encode()).hexdigest()}


class StartupTests(unittest.TestCase):
    def fault(self, message):
        with self.assertRaises(Fault) as seen:
            unpack(message)
        return seen.exception

    def test_hash_resolution_preserves_code_and_excludes_untrusted_labels(self):
        raw={"step":"import","http":[module(),module("science/private-name.mjs"),
                                        {"scope":"asset","status":502}]}
        error=self.fault(failure(startup=raw))
        self.assertEqual((error.status,error.code,error.retry),("HARNESS_ERROR","page-loop-startup",False))
        startup=error.report("startup")["error"]["startup"]
        self.assertEqual(startup["http"][0],dict(module(),module="region-binding.mjs"))
        self.assertEqual(startup["http"][1:],raw["http"][1:])
        self.assertNotIn("private-name",str(startup))
        self.assertNotIn("startup",error.report("compute")["error"])
        self.assertNotIn("module",raw["http"][0])
        validate(startup)

    def test_old_exits_retries_and_irrelevant_fields(self):
        original=self.fault(failure()).report("startup")
        self.assertEqual(original,{"status":"HARNESS_ERROR","error":{"stage":"startup",
            "code":"page-loop-startup","detail":"Page loop stopped startup"}})
        for extra in ({"attempt":"a"*32},{"message":"Page loop stopped next"}):
            error=self.fault(failure(startup={"step":"import"},**extra))
            self.assertNotIn("startup",error.report("startup")["error"])
            self.assertEqual(error.retry,"message" in extra)

    def test_bad_evidence_cannot_add_text_change_the_fault_or_break_a_receipt(self):
        invalid=({},{"step":"local path"},{"step":"import","path":"private"},
                 {"http":[dict(module(),module="private.mjs")]},{"http":[dict(module(),status=200)]},
                 {"http":[dict(module(),scope="asset")]},{"http":[dict(module(),nameSha256="file")]},
                 {"http":[module()]*7},{"http":[module()],"omitted":2},{"omitted":True},
                 {"http":[]},{"http":True},{"http":[None]})
        expected=self.fault(failure()).report("startup")
        for value in invalid:
            with self.subTest(value=value):
                self.assertEqual(self.fault(failure(startup=value)).report("startup"),expected)
                with self.assertRaises(Invalid):
                    validate(value)
        validate({"http":[module()]*6,"omitted":12})
        validate({"step":"initialize"})

    def test_collection_keeps_the_startup_fault_before_any_attempt_and_resumes(self):
        case=test_packet.Case()
        self.addCleanup(case.doCleanups)
        case.setUp()
        raw=failure(startup={"step":"import","http":[module()]})
        with patch("port.test_port.ready",return_value=raw):
            case.program.execute()
        self.assertEqual(case.calls,[])
        before=packet.collect(case.program)
        self.assertEqual(packet.verify(before)["attempts"],0)
        def record(doc):
            return next(e["error"] for e in doc["stages"]["first"]["events"] if e["kind"]=="startup-error")
        first=record(before)
        self.assertEqual(first["startup"]["http"][0]["module"],"region-binding.mjs")
        legacy=deepcopy(before)
        del record(legacy)["startup"]
        test_packet.reseal(legacy)
        self.assertEqual(packet.verify(legacy)["attempts"],0)
        altered=deepcopy(before)
        record(altered)["startup"]["http"][0]["module"]="other.mjs"
        test_packet.reseal(altered)
        with self.assertRaises(Invalid):
            packet.verify(altered)
        self.assertEqual(case.build().execute()["exitCode"],0)
        after=packet.collect(case.program)
        self.assertEqual(packet.verify(after)["attempts"],2)
        self.assertEqual(record(after),first)
