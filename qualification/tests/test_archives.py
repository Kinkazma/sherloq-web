"""Replay actual JS archive receipts from in-memory doubles, with no browser."""
from copy import deepcopy
import os
import subprocess
import unittest

from lab.codec import Invalid, ROOT, decode, encode, load
from lab.evidence import PASS, UNKNOWN, assemble, mode_verdict
from tests.support import make


# The imported fixture has no test registrations or production launcher. Plans
# enter as JSON via stdin. Never interpolate caller data into executable source.
_RECEIPTS = """
import {readFileSync} from 'node:fs';
import {run} from './tests/archives-doubles.mjs';
const results=[];
for(const request of JSON.parse(readFileSync(0,'utf8'))) {
  const {base}=await run(request);
  results.push(base);
}
process.stdout.write(JSON.stringify(results));
"""


def plan_for(scenario, size):
    name = "archive-combined" if scenario == "combined" else "archive"
    spec = load(ROOT / "profiles" / (name + ".json"))
    if name == "archive":
        spec["select"]["sizes"] = [size]
        spec["rotation"]["archiveMode"] = scenario
    return make(spec)


class ArchiveReceipts(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cases = {"grouped": 1, "isolated": 10, "both": 30, "combined": 41}
        cls.plans = {name: plan_for(name, size) for name, size in cases.items()}
        requests = []
        for plan in cls.plans.values():
            job, = plan.jobs
            requests.append(dict(row=job.row, modes=job.modes, timeout=30000))
        env = {k: v for k, v in os.environ.items() if not k.startswith("NODE_")}
        env["NODE_DISABLE_COMPILE_CACHE"] = "1"
        p = subprocess.run(["node", "--input-type=module", "--eval", _RECEIPTS],
                           cwd=ROOT, env=env, input=encode(requests),
                           capture_output=True, timeout=45)
        if p.returncode:
            raise AssertionError(p.stderr.decode("utf-8", errors="replace")[:1300])
        cls.receipts = dict(zip(cases, decode(p.stdout), strict=True))

    def replay(self, name, result):
        job, = self.plans[name].jobs
        return assemble(job, {"result": result}, {}, {})

    def test_four_profiles_preserve_observation_scope(self):
        for name, receipt in self.receipts.items():
            with self.subTest(scenario=name):
                mode, = self.replay(name, receipt)["results"]
                self.assertEqual(mode["archive"]["scenario"], name)
                verdict = mode_verdict(mode, {}, self.plans[name].profile["requirements"])
                self.assertEqual(verdict["status"], PASS)
                self.assertEqual(verdict["axes"]["cleanup"], PASS)
                for axis in ("scientific", "acceleration", "differential", "reference"):
                    self.assertEqual(verdict["axes"][axis], UNKNOWN)

    def test_actual_recipe_and_input_are_available_to_the_receiver(self):
        data=deepcopy(self.receipts["combined"])
        report=data["results"][0]["archive"]
        record=report["frames"][1]["native"][4]["recipe"]
        self.assertEqual(record["operation"],"ela.bitrate")
        self.assertEqual(record["params"],{"removed":1})
        record["effectiveParams"]["removed"]=2
        with self.assertRaises(Invalid):
            self.replay("combined",data)

    def test_slot_identifies_distinct_zip_manifest_and_pdf(self):
        for key in ("sha256", "manifestSha256", "pdfSha256"):
            with self.subTest(key=key):
                altered = deepcopy(self.receipts["both"])
                records = altered["results"][0]["archive"]["records"]
                records[1][key] = records[0][key]
                with self.assertRaises(Invalid):
                    self.replay("both", altered)

    def test_combined_owners_and_domains(self):
        for fault in ("swap", "domain", "replay", "method", "pdf", "operation", "input"):
            with self.subTest(fault=fault):
                altered = deepcopy(self.receipts["combined"])
                mode, = altered["results"]
                sources = mode["archive"]["frames"]
                record, = mode["archive"]["records"]
                images = record["frames"]
                if fault == "swap":
                    sources.reverse()
                elif fault == "domain":
                    images[2]["methods"][4]["pngSha256"] = sources[0]["inputSha256"]
                elif fault == "replay":
                    duplicate = sources[1]["native"][0]["replaySha256"]
                    sources[0]["native"][0]["replaySha256"] = duplicate
                    images[0]["methods"][0]["replaySha256"] = duplicate
                elif fault == "method":
                    images[0]["methods"][4] = images[1]["methods"][4]
                elif fault == "pdf":
                    record["pdfStudies"] = 2
                elif fault == "operation":
                    mode["lifecycle"]["runs"][3]["operation"] = "colors.pca"
                else:
                    altered["inputs"].reverse()
                with self.assertRaises(Invalid):
                    self.replay("combined", altered)

    def test_integrity_counts_limits_and_retirement(self):
        for key, value in (("crcVerified", 17), ("hashedFiles", 17), ("entries", 19),
                           ("pdfPages", 9), ("bytes", 1), ("expandedBytes", 2**30 + 1),
                           ("cleanup", False), ("unexpectedName", "private"),
                           ("exportMs", 10**10)):
            with self.subTest(key=key):
                altered = deepcopy(self.receipts["grouped"])
                record, = altered["results"][0]["archive"]["records"]
                record[key] = value
                with self.assertRaises(Invalid):
                    self.replay("grouped", altered)

    def test_missing_isolated_histogram_is_not_a_complete_export(self):
        altered = deepcopy(self.receipts["isolated"])
        records = altered["results"][0]["archive"]["records"]
        self.assertEqual(records[1]["entries"], 6)
        self.assertIsNone(records[1]["methods"][0]["pngSha256"])
        del records[1]
        with self.assertRaises(Invalid):
            self.replay("isolated", altered)
