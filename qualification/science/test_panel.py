"""Small offline integrity, admission and transfer controls. No model or browser."""
from base64 import b64decode
from hashlib import sha256
from io import BytesIO
import os
from pathlib import Path
import tempfile
import unittest

from capture.edition import registered,declared
from lab.codec import Invalid,file_sha,load
from lab.corpus import audit
from lab.plan import compile_plan
from lab.suite import read_suite
from plans import catalog
from port.panels import (PANEL_HASH,REQUEST,SCIENCE,SCIENCE_HASH,annotations,
                         binding,from_pipe,manifest,suite_manifest)
from port.program import compile_program
from probes.menus.dinolizer import panels
from .feed import pump,send,selected_files
from .auxiliary import suite as auxiliary_suite


class Panel(unittest.TestCase):
    def test_attachment_descriptor_binds_one_tool_without_local_paths(self):
        for key,n in (("database",4),("median",6)):
            data=auxiliary_suite(key,"a"*64)
            header,plans=compile_program(data)
            self.assertEqual(header["total"],n)
            self.assertTrue(all(j.row["auxiliaryHashes"]=={key:"a"*64} for j in plans[key].jobs))
            changed=auxiliary_suite(key,"c"*64)
            self.assertNotEqual(header["id"],compile_program(changed)[0]["id"])
            data["steps"][0]["profile"]["select"]["nativePhotos"]=["noise.planes-default-1mp"]
            with self.assertRaises(Invalid):
                compile_program(data)

    def test_science_and_historical_plans_stay_disjoint(self):
        actual=read_suite("science-smoke")
        other=read_suite("photographs")
        self.assertEqual(binding("photos-numeric"),PANEL_HASH)
        self.assertEqual(suite_manifest(actual),SCIENCE)
        with self.assertRaises(Invalid):
            suite_manifest(dict(steps=[*actual["steps"],*other["steps"]]))
        with self.assertRaises(Invalid):
            manifest("f"*64)
        self.assertEqual(file_sha(SCIENCE),SCIENCE_HASH)
        for suite,n in (("science-smoke",4),("science-clones",27),("science-signals",20),("science-orb",4)):
            header,plans=compile_program(read_suite(suite))
            self.assertEqual(header["total"],n)
            self.assertTrue(all(not j.blocked() for p in plans.values() for j in p.jobs))
        report=selected_files("science-smoke")
        self.assertEqual(len(report["files"]),2)
        self.assertEqual(report["uniqueBytes"],65988)
        self.assertEqual(report["peakEncodedBytes"],33010)

    def test_offline_registered_catalogue_preserves_original_data_on_failure(self):
        pin=panels.registry()["selected"]
        report=selected_files("science-neural",pin)
        self.assertEqual(len(report["files"]),3)
        self.assertEqual(sum(f["requests"] for f in report["files"]),6)
        before=file_sha(catalog.CATALOG)
        expected=declared(pin)
        with self.assertRaises(RuntimeError),registered(pin):
            self.assertEqual(catalog.inventory(),expected)
            raise RuntimeError("controlled interruption")
        self.assertEqual(file_sha(catalog.CATALOG),before)
        with self.assertRaises(ValueError):
            declared("0"*64)

    def test_annotation_provenance_sample_binding_and_lossy_spill(self):
        proof=load(SCIENCE.with_name("provenance.json"))
        cases=annotations()
        self.assertEqual(len(cases),36)
        for entry,sample in zip(proof["items"],load(SCIENCE)["samples"],strict=True):
            ann=cases[sample["id"]]
            self.assertEqual(ann["sha256"],entry["sha256"])
            self.assertEqual(entry["evidenceSha256"],file_sha(SCIENCE.with_name("targets.mjs")))
            self.assertEqual([ann["width"],ann["height"]],sample["native"])
            self.assertEqual(ann["before"]["outside"],0)
            if ann["format"]=="png":
                self.assertEqual(ann["before"],ann["after"])
            if "source" in ann:
                x,y,u,v=ann["source"]
                a,b,c,d,e,f=ann["affine"]
                pts=[(a*i+b*j+c,d*i+e*j+f) for i in (x,u-1) for j in (y,v-1)]
                xs,ys=zip(*pts)
                self.assertEqual([min(xs),min(ys),max(xs)+1,max(ys)+1],ann["target"])
        self.assertGreater(cases["lab35-camera-small"]["after"]["outside"],0)

    @unittest.skipUnless((SCIENCE.parent/"artifacts").is_dir(),"Optional image pack absent")
    def test_full_private_pack_when_available(self):
        samples=load(SCIENCE)["samples"]
        if not all((SCIENCE.parent/s["files"][0]["path"]).exists() for s in samples):
            self.skipTest("Partial transfer")
        profile=dict(read_suite("science-smoke")["steps"][0]["profile"])
        profile["select"]=dict(nativePhotos=["noise.planes-default-1mp"])
        result=audit(compile_plan(profile,input_path=SCIENCE),SCIENCE,
                     provenance=SCIENCE.with_name("provenance.json"))
        self.assertEqual(result["exitCode"],0)
        self.assertEqual(result["files"]["verifiedInputs"],36)
        self.assertEqual(result["files"]["inputFormats"],{"webp":25,"jpg":4,"png":7})
        self.assertLess(result["files"]["readBytes"],200_000_000)
        self.assertEqual(result["provenance"]["separation"],"no-validation")

    def test_refuse_arbitrary_files_and_bad_payloads_before_dispatch(self):
        first=load(SCIENCE)["samples"][0]
        row=dict(sample=first["id"],native=first["native"],inputHashes=[first["files"][0]["sha256"]])
        writer=BytesIO()
        with self.assertRaises(Invalid):
            from_pipe(row,BytesIO(b"bad"),writer)
        with self.assertRaises(Invalid):
            from_pipe(dict(row,sample="../../other"),BytesIO(),writer)
        self.assertEqual(writer.getvalue(),REQUEST+first["id"].encode()+b"\n")
        with self.assertRaises(Invalid):
            send(SCIENCE.parent,annotations(),REQUEST+b"../../other\n",BytesIO())
        f=SCIENCE.parent/first["files"][0]["path"]
        if f.is_file():
            sink=BytesIO()
            self.assertEqual(pump(f.parent,BytesIO(writer.getvalue()),sink),(1,33010))
            self.assertEqual(sha256(b64decode(from_pipe(row,BytesIO(sink.getvalue()),BytesIO()))).hexdigest(),
                             file_sha(f))
        with tempfile.TemporaryDirectory(dir=SCIENCE.parent) as tmp:
            root=Path(tmp)
            (root/f.name).write_bytes(b"invalid")
            with self.assertRaises(Invalid):
                send(root,annotations(),writer.getvalue(),BytesIO())
            self.assertEqual((root/f.name).read_bytes(),b"invalid")

    def test_explicit_cancellation_during_pipe_read(self):
        sample=load(SCIENCE)["samples"][0]
        row=dict(sample=sample["id"],native=sample["native"],inputHashes=[sample["files"][0]["sha256"]])
        a,b=os.pipe()
        def stopped():
            raise InterruptedError("cancelled")
        with os.fdopen(a,"rb") as reader,os.fdopen(b,"wb") as writer:
            with self.assertRaises(InterruptedError):
                from_pipe(row,reader,BytesIO(),stopped)


if __name__=="__main__":
    unittest.main()
