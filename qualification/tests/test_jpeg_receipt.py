"""Replay synthetic counter receipts. No codec or browser is invoked."""
from types import SimpleNamespace
import unittest

from lab.codec import decode, encode
from lab.evidence import PASS, UNKNOWN, _acceleration, validate_checkpoint
from tests.support import checkpoint


def stored(pool=True):
    row = dict(id="jpeg.quality-default-10mp", operation="jpeg.quality", kind="analysis",
               params={"modelId": None}, sizeMP=10, fixture="jpeg")
    detail = checkpoint(dict(row=row, modes=["cpu"], attempt="0"*32))["detail"]
    mode = detail["checkpoint"]["output"]
    output = mode["outputs"][0]
    kernel = "global-gray-jpeg-stored-" + ("worker-pool" if pool else "serial")
    workers, passes = (10, 22) if pool else (1, 200)
    counters = dict(schema="sherloq.jpeg-stored/1", kernel=kernel, workers=workers, sourcePasses=passes,
                    recompressions=100, width=4000, height=2500, originalSha256=output["inputSha256"],
                    native="jpeg_quality.py + jpeg_curve.py", layout="segmented", modelId="quality-model",
                    resultCached=False, scalarHits=0, taskExecutions=1, preflightExecutions=0, retry=None,
                    ceiling=workers, codecHeapCapacityBytes=2**24, codecHeapMaximumBytes=2**24,
                    maxSourceWindowBytes=384000, encodedStorage="temporary", maximumEncodedBytes=102400)
    if pool:
        counters.update(transportRecoveries=0, totalCodecHeapMaximumBytes=workers*2**24, batches=11,
                        peakWorkers=10, batchWorkers=[10, 10, 8, 7, 5, 10, 10, 10, 10, 10, 10])
    output.update(width=4000, height=2500, mixed=False, provenance="cpu", jpegReceipt=counters,
                  receipt=None, providerExecutions=None,
                  evidence=[kernel, "recompressions=100", f"sourcePasses={passes}", f"workers={workers}"])
    return SimpleNamespace(row=row), detail, mode, output


class StoredJpegReceipt(unittest.TestCase):
    def test_checkpoint_roundtrip(self):
        for pool in (True, False):
            job, detail, _, _ = stored(pool)
            mode, restored = validate_checkpoint(job, decode(encode(detail)), {}, ("cpu",))
            self.assertEqual(mode, "cpu")
            self.assertEqual(_acceleration(restored["output"], {}), PASS)

    def test_no_bare_label_or_missing_field(self):
        for pool in (True, False):
            _, _, mode, out = stored(pool)
            counters = out.pop("jpegReceipt")
            for label in (out["evidence"][0], "cpu-result-and-provider", "global-jpeg-scanlines-pool"):
                out["evidence"] = [label]
                self.assertEqual(_acceleration(mode, {}), UNKNOWN)
            for key in counters:
                _, _, mode, out = stored(pool)
                del out["jpegReceipt"][key]
                self.assertEqual(_acceleration(mode, {}), UNKNOWN, key)

    def test_reject_inconsistent_work_and_ambiguous_recovery(self):
        for pool in (True, False):
            for key, value in (("layout", "other"), ("kernel", "global-jpeg-scanlines"),
                               ("originalSha256", "0"*64), ("height", 2501), ("modelId", "unregistered"),
                               ("recompressions", 99), ("sourcePasses", 21), ("ceiling", 0), ("workers", True),
                               ("retry", {}), ("taskExecutions", 2), ("preflightExecutions", 1),
                               ("resultCached", 0), ("scalarHits", 1), ("transportRecoveries", 1),
                               ("batchWorkers", [10]*10), ("batchWorkers", [True]*100),
                               ("maxSourceWindowBytes", 1), ("maximumEncodedBytes", 4000*2504*2+2049),
                               ("encodedStorage", "unknown"), ("codecHeapCapacityBytes", 65536),
                               ("codecHeapMaximumBytes", 2**25), ("totalCodecHeapMaximumBytes", 1)):
                _, _, mode, out = stored(pool)
                out["jpegReceipt"][key] = value
                self.assertEqual(_acceleration(mode, {}), UNKNOWN, key)

    def test_bind_to_input_operation_and_requested_route(self):
        for key, value in (("inputSha256", "0"*64), ("operation", "jpeg.recompression"), ("width", 1000),
                           ("route", "webgpu"), ("mixed", True), ("hardwareGPU", True),
                           ("requestedByEngine", "webgpu"), ("provenance", "webgpu"), ("receipt", {}),
                           ("providerExecutions", {}), ("execution", {"sessionRuns": 1}),
                           ("params", {"recompression": {}})):
            _, _, mode, out = stored()
            out[key] = value
            self.assertEqual(_acceleration(mode, {}), UNKNOWN, key)
        _, _, mode, out = stored()
        out["evidence"][2] = "sourcePasses=20"
        self.assertEqual(_acceleration(mode, {}), UNKNOWN)


if __name__ == "__main__":
    unittest.main()
