"""In-memory checks for rejected replies. No worker, browser, packet or product required."""
import unittest

from lab.codec import encode,sha
from capture.fragments import MAX_BYTES,MAX_ITEMS,rejected


class Fragments(unittest.TestCase):
    def test_partial_run_keeps_declarations_and_distinct_failure_codes(self):
        declaration=dict(actual="cpu",source="usefulWork.actualBackend",reportedFallback=True,
                         signals=dict(run=dict(backendFallback=True),gpuExecution=dict(submissions=0)))
        output=dict(declaration=declaration,fileCount=1,partial=True,runError=dict(code="ABORTED"),
                    exportError=dict(code="EXPORT_FAILED"),errorReportError=dict(code="QUOTA"),
                    readErrors=[dict(index=0,code="NotFoundError")])
        payload=dict(results=[dict(requested="webgpu",reportedFallback=True,outputs=[output])])
        fragment=rejected("outside-budget",payload)
        self.assertEqual(fragment["sha256"],sha(payload))
        self.assertEqual(fragment["bytes"],len(encode(payload)))
        self.assertEqual(fragment["projection"],payload)
        self.assertFalse(fragment["limited"])
        self.assertNotIn("checkpoint",fragment)
        self.assertNotIn("status",fragment)

    def test_witness_keeps_script_incidents_among_long_request_traces(self):
        events=[dict(kind="pageerror",code="SecurityError",phase=phase)
                for phase in ("structure-menu","exif-open")]
        guard=dict(errors=2,trace=dict(events=events+[dict(kind="request",seq=i) for i in range(50)]))
        measurement=dict(step="exif-close",declaration=dict(kernel=dict(status="ok"),runCount=1),
                         issue=dict(code="MEMORY_LIMIT",site="batch-runner.js:159:93",
                                    cause=dict(code="RangeError",site="observed.mjs:4:2")))
        fragment=rejected("invalid-receipt",dict(output=dict(witness=dict(guard=guard,measurement=measurement))))
        witness=fragment["projection"]["output"]["witness"]
        self.assertEqual(witness["measurement"],measurement)
        self.assertEqual(witness["guard"]["errors"],2)
        self.assertEqual(witness["guard"]["trace"]["events"][:2],events)
        self.assertEqual(fragment["omitted"]["items"],52-MAX_ITEMS)
        self.assertTrue(fragment["limited"])

    def test_archive_counters_and_slots_survive_without_directory_or_bodies(self):
        records=[dict(slot=i,saved=i!=1,called=True,bytes=100,sha256="a"*64) for i in (-1,0,1)]
        archive=dict(expected=3,attempted=3,exportCalls=3,saved=2,tools=["colors.pca","detail.gradient"],
                     records=records,complete=False,errors=[dict(code="ZIP_CLEANUP",phase="cleanup")])
        fragment=rejected("invalid-evidence",dict(results=[dict(archive=dict(archive,directory=["private"]))]))
        self.assertEqual(fragment["projection"]["results"][0]["archive"],archive)
        self.assertEqual(fragment["omitted"],dict(fields=1,items=0,limits=0))
        self.assertTrue(fragment["limited"])

    def test_omissions_do_not_echo_keys_or_arbitrary_strings(self):
        error=dict(code="DIFFERENT",message="private",stack="private",site="/private/file.js:5:4",
                   phase="private content",cause=dict(site="private.example:2:3",code="https://private"))
        raw=dict(error=error,private="private",source="private",tools=["/private"],
                 sha256="private",runError="private",bytes=2**60)
        fragment=rejected("invalid-evidence",raw)
        self.assertEqual(fragment["projection"]["error"]["code"],"DIFFERENT")
        self.assertNotIn(b"private",encode(fragment))
        self.assertGreater(fragment["omitted"]["fields"],0)
        self.assertEqual(fragment["omitted"]["items"],1)

    def test_byte_and_depth_caps_are_deterministic(self):
        member=dict(code="X"*80,sha256="b"*64,operation="Y"*80,role="Z"*80)
        raw=dict(files=[member]*MAX_ITEMS,outputs=[member]*MAX_ITEMS,error=dict(code="DIFFERENT"))
        fragment=rejected("invalid-evidence",raw)
        self.assertLessEqual(len(encode(fragment["projection"])),MAX_BYTES)
        self.assertGreater(fragment["omitted"]["limits"],0)
        self.assertEqual(fragment["projection"]["error"]["code"],"DIFFERENT")
        self.assertEqual(rejected("invalid-evidence",dict(reversed(raw.items()))),fragment)
        for _ in range(25):
            raw=dict(cause=raw)
        self.assertGreater(rejected("invalid-evidence",raw)["omitted"]["limits"],0)


if __name__=="__main__":
    unittest.main()
