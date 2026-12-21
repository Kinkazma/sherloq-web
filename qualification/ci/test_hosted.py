"""Public projection only. The transport fixture prohibits subprocesses."""
from copy import deepcopy
from pathlib import Path
import tempfile
import unittest

from ci import hosted
from ci import test_record
from lab.codec import decode


class HostedMatrix(unittest.TestCase):
    base=dict(GITHUB_REPOSITORY="Kinkazma/sherloq-web", GITHUB_REF="refs/heads/main",
              GITHUB_EVENT_NAME="workflow_dispatch", GITHUB_SHA="a"*40, GITHUB_RUN_ID="92",
              GITHUB_RUN_ATTEMPT="1", ORDER="smoke-pair-1-of-2", TARGET="chromium", SHARD="1/2",
              RUNNER_ENVIRONMENT="github-hosted", RUNNER_OS="Linux", RUNNER_ARCH="X64",
              RUNNER_LABEL="ubuntu-24.04")

    def test_same_revision_distinct_stations(self):
        x=hosted.runner_identity(self.base,"Linux","x86_64")
        arm=dict(self.base,RUNNER_LABEL="ubuntu-24.04-arm",RUNNER_ARCH="ARM64")
        y=hosted.runner_identity(arm,"Linux","aarch64")
        self.assertEqual(x[:3],y[:3])
        self.assertEqual((x[3],y[3]),("linux-x64","linux-arm64"))
        self.assertNotEqual(x[4],y[4])
        self.assertEqual(y,hosted.runner_identity(arm,"Linux","aarch64"))
        single=dict(self.base,ORDER="smoke-1-of-2")
        self.assertEqual(hosted.runner_identity(single,"Linux","x86_64")[3],"linux-x64")
        with self.assertRaises(ValueError):
            hosted.runner_identity(dict(arm,ORDER=single["ORDER"]),"Linux","aarch64")

    def test_unsupported_or_mislabelled(self):
        for field in (dict(RUNNER_ENVIRONMENT="self-hosted"),dict(RUNNER_LABEL="ubuntu-24.04-arm"),
                      dict(RUNNER_ARCH="ARM64"),dict(ORDER="other"),dict(GITHUB_REF="refs/heads/demo"),
                      dict(SHARD="2/2"),dict(TARGET="firefox"),dict(GITHUB_EVENT_NAME="push"),
                      dict(GITHUB_REPOSITORY="test/example"),dict(GITHUB_RUN_ID="2.1")):
            with self.subTest(field=field),self.assertRaises(ValueError):
                hosted.runner_identity(dict(self.base,**field),"Linux","x86_64")
        with self.assertRaises(ValueError):
            hosted.runner_identity(self.base,"Linux","aarch64")


class PublicProjection(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root=Path(temporary.name)
        self.source=self.root/"projection"
        self.source.mkdir()
        self.row=dict(step="plan",state="ok",code=0,freeBefore=20,freeAfter=19,ms=2,counts={},cases=[])

    def test_strict_files_and_unknown_fields(self):
        for other in (dict(note="DO-NOT-SEND"),dict(counts={"token":4}),dict(ms=True),
                      dict(code=-1),dict(state="DO-NOT-SEND"),dict(cases=[{"method":"unknown"}])):
            with self.assertRaises((ValueError, KeyError)):
                hosted.validate(dict(self.row,**other))
        target=self.root/"approved"
        with self.assertRaises(ValueError):hosted.project(self.source,target,{})
        hosted.append(self.source,self.row)
        private=self.source/"other"
        private.write_text("DO-NOT-SEND")
        with self.assertRaises(ValueError):hosted.project(self.source,target,{})
        private.unlink()
        doc=self.source/"events.jsonl"
        doc.rename(self.root/"outside")
        doc.symlink_to(self.root/"outside")
        with self.assertRaises(ValueError):hosted.project(self.source,target,{})
        self.assertFalse(target.exists())

    def test_bad_row_invalidates_an_earlier_valid_prefix(self):
        target=self.root/"approved"
        hosted.append(self.source,self.row)
        with self.assertRaises(ValueError):
            hosted.append(self.source,dict(self.row,step="refusal",unexpected="DO-NOT-SEND"))
        with self.assertRaises(ValueError):
            hosted.project(self.source,target,{})
        self.assertFalse(target.exists())

    def test_simulated_projection_and_chain(self):
        fake=test_record.Recording("test_cumulative_receipt_reuses_confirmed_prefix_once")
        self.addCleanup(fake.doCleanups)
        fake.setUp()
        partial=fake.cli("run","--max-jobs",1,code=3)
        closed=fake.cli("run")
        examples=[]
        for i in (1,2):
            stage=hosted.packet.read(fake.part(i)/"return.json.gz")["stages"]["fragment"]
            for e in stage["events"]:
                if e["kind"]=="session" and "device" in e:
                    e["device"]["version"]="140.0.0.0"
                    e["device"]["platform"]="DO-NOT-SEND"
                if e["kind"]=="checkpoint":
                    e["checkpoint"]["output"]["functional"]="reported"
            examples.append(hosted.compact(stage))
        for step in hosted.STEPS:
            row=dict(self.row,step=step)
            if step in ("first","partial"):
                row.update(state="pending",code=3,counts=partial,cases=examples[0])
            if step in ("continue","closed","check"):
                row.update(counts=closed,cases=examples[1])
            hosted.append(self.source,row)
        invalid=deepcopy(row)
        invalid["cases"][0]["files"]=["DO-NOT-SEND"]
        with self.assertRaises(ValueError):hosted.validate(invalid)
        target=self.root/"approved"
        hosted.project(self.source,target,{})
        raw=(target/"events.jsonl").read_bytes()
        summary=decode((target/"summary.json").read_bytes())
        self.assertNotIn(b"DO-NOT-SEND",raw)
        self.assertEqual(summary["journalSha256"],hosted.hashlib.sha256(raw).hexdigest())
        self.assertTrue(summary["complete"])
