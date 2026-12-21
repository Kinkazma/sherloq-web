"""Public projection only. The transport fixture prohibits subprocesses."""
from copy import deepcopy
from pathlib import Path
import tempfile
import unittest

from ci import hosted
from ci import test_record
from lab.codec import decode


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
