"""Private-pair controls. No model, browser, personal source path or original is required."""
from hashlib import sha256
from io import BytesIO
import os
from pathlib import Path
import subprocess
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from lab.codec import Invalid, file_sha, load
from lab.suite import read_suite
from port import Peer
from port.panels import (PAIRS, PAIRS_HASH, REQUEST, annotations, binding, from_pipe,
                         suite_manifest)
from port.program import compile_program
from .feed import pump, selected_files, send
from .regions import inspect
from .test_compare import fixture, packet

ROOT=PAIRS.parent/"artifacts"/"mr"


def request(entry):
    return dict(sample=entry["id"],native=[entry["width"],entry["height"]],inputHashes=[entry["sha256"]])


class PrivatePairs(unittest.TestCase):
    def test_isolated_schedule_and_six_reconstruction_links(self):
        pairs=read_suite("science-pairs")
        self.assertEqual(suite_manifest(pairs),PAIRS)
        self.assertEqual(file_sha(PAIRS),PAIRS_HASH)
        index=annotations(PAIRS_HASH)
        self.assertEqual(len(index),12)
        self.assertEqual(len({r["sha256"] for r in index.values()}),12)
        for key in {r["control"] for r in index.values()}:
            self.assertEqual(index[key]["action"],"mini")
            self.assertEqual(sorted(r["action"] for r in index.values() if r["control"]==key),
                             ["mini","reconstruction"])
        for entry in index.values():
            self.assertRegex(entry["id"],r"^lab35-mr-\d{2}$")
            self.assertEqual(set(entry),{"id","control","action","width","height","sha256","bytes","format"})
        with self.assertRaises(Invalid):
            binding({"select":{"samples":[next(iter(index)),"lab35-camera-control"]}})
        with self.assertRaises(Invalid):
            suite_manifest(dict(steps=pairs["steps"]+read_suite("science-smoke")["steps"]))
        header,plans=compile_program(pairs)
        self.assertEqual(header["total"],72)
        self.assertTrue(all(not j.blocked() for p in plans.values() for j in p.jobs))
        report=selected_files("science-pairs")
        self.assertEqual((len(report["files"]),report["uniqueBytes"],report["peakEncodedBytes"]),
                         (12,2782966,467830))
        self.assertEqual({row["requests"] for row in report["files"]},{6})

    def test_pairs_not_served_on_other_channels_or_loaded_from_disk(self):
        entry=next(iter(annotations(PAIRS_HASH).values()))
        wire=REQUEST+entry["id"].encode()+b"\n"
        with self.assertRaises(Invalid):
            pump(ROOT,BytesIO(wire),BytesIO())
        with self.assertRaises(Invalid):
            pump(ROOT,BytesIO(REQUEST+b"lab35-camera-control\n"),BytesIO(),pairs=True)
        with self.assertRaises(Invalid):
            from_pipe(request(entry),BytesIO(),BytesIO())
        with self.assertRaises(Invalid):
            from_pipe(request(entry),BytesIO(b"incomplete"),BytesIO(),digest=PAIRS_HASH)
        journal=SimpleNamespace(plan=SimpleNamespace(header={"inputs":PAIRS_HASH}))
        for env in ({},{"SHERLOQ_PANEL_ROOT":str(ROOT),"SHERLOQ_PANEL_PIPE":"1"}):
            with patch.dict(os.environ,env,clear=True),patch("port.Process.__init__",return_value=None) as start:
                with self.assertRaises(Invalid):
                    Peer("chromium","none",None,journal,None)
                start.assert_not_called()

    @patch("science.observations.rows",side_effect=lambda d,**k:[d["row"]])
    def test_post_return_join_binds_bytes_and_dimensions_without_a_verdict(self,reads):
        entry=next(r for r in annotations(PAIRS_HASH).values() if r["action"]=="reconstruction")
        row=fixture()
        row["request"].update(request(entry))
        mode=row["modes"][0]
        mode["inputs"]=[entry["sha256"]]
        mode["output"]["outputs"][0].update(inputSha256=entry["sha256"],width=entry["width"],height=entry["height"])
        doc=packet(row,"a")
        self.assertEqual(inspect(doc)["rows"][0]["observation"],"outside-panel")
        doc["stages"]["s"]["manifest"]["plan"]["inputs"]=PAIRS_HASH
        self.assertEqual(inspect(doc)["rows"][0]["observation"],dict(action="reconstruction",
                         control=entry["control"],inputSha256=entry["sha256"],reportedScore=.5))
        mode["inputs"]=row["request"]["inputHashes"]=["a"*64]
        mode["output"]["outputs"][0]["inputSha256"]="a"*64
        with self.assertRaises(Invalid):
            inspect(doc)

    def test_refused_request_closes_private_sender_and_leaves_no_files(self):
        child='import sys; sys.stderr.buffer.write(b"SHERLOQ-PANEL-1 unknown\\n"); sys.stderr.flush(); sys.stdin.buffer.read()'
        with tempfile.TemporaryDirectory(dir=PAIRS.parent) as temp:
            cmd=[sys.executable,"-B","-m","science.feed","--pairs","--root",temp,"--",sys.executable,"-B","-c",child]
            result=subprocess.run(cmd,capture_output=True,timeout=10)
            self.assertNotEqual(result.returncode,0)
            self.assertIn(b"Panel transport failed",result.stderr)
            self.assertNotIn(os.fsencode(temp),result.stderr)
            self.assertEqual(list(Path(temp).iterdir()),[])

    def test_interrupted_transfer_releases_working_buffer(self):
        data=b"not an image"
        entry=dict(id="demo",format="webp",bytes=len(data),sha256=sha256(data).hexdigest())
        class Sink:
            def write(self,buf):
                self.buf=buf
                raise BrokenPipeError
        sink=Sink()
        with tempfile.TemporaryDirectory(dir=PAIRS.parent) as tmp:
            root=Path(tmp)
            original=root/"demo.webp"
            original.write_bytes(data)
            with self.assertRaises(BrokenPipeError):
                send(root,{"demo":entry},REQUEST+b"demo\n",sink)
            self.assertEqual(sink.buf,bytes(len(data)))
            self.assertEqual(original.read_bytes(),data)
            self.assertEqual(list(root.iterdir()),[original])

    @unittest.skipUnless(ROOT.is_dir(),"Optional private pair pack absent")
    def test_private_derivatives_have_one_vp8_chunk_and_no_metadata(self):
        for entry in annotations(PAIRS_HASH).values():
            path=ROOT/(entry["id"]+".webp")
            if not path.is_file():
                self.skipTest("Partial sender panel")
            self.assertEqual(path.resolve(),path)
            raw=path.read_bytes()
            self.assertEqual(sha256(raw).hexdigest(),entry["sha256"])
            self.assertEqual(raw[:4]+raw[8:16],b"RIFFWEBPVP8 ")
            self.assertEqual(int.from_bytes(raw[4:8],"little"),len(raw)-8)
            chunk=int.from_bytes(raw[16:20],"little")
            self.assertEqual(20+chunk+(chunk&1),entry["bytes"])
            self.assertEqual(entry["bytes"],len(raw))


if __name__=="__main__":
    unittest.main()
