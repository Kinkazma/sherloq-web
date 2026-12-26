"""Private photo contracts. No external files or running browser required."""
from base64 import b64encode
from hashlib import sha256
import json
from pathlib import Path
import tempfile
import unittest

from ci.campaign_fleet import slim_check
from ci.campaign_guest import receive_inputs
from ci.campaign_plan import DEFAULT,ROOT,compile_order,identity,materials,settings
from ci.photo_link import Refused
from lab.codec import load
from port import panels
from port.album import Album,MAX_BYTES


def record(data):
    return [b64encode(sha256(data).digest()).decode(),len(data),512,512,"png"]


def order(rows):
    suite=load(ROOT/"suites/science-smoke.json")
    suite["steps"][0]["profile"]["select"].pop("samples")
    return dict(DEFAULT,suite="custom",options=json.dumps({"definition":suite}),album=rows)


class Albums(unittest.TestCase):
    def setUp(self):
        work=tempfile.TemporaryDirectory()
        self.addCleanup(work.cleanup)
        self.root=Path(work.name).resolve()
        self.rows=[record(b"first"),record(b"second")]

    def test_scoped_plan_and_order(self):
        selected=order(self.rows)
        _,obj=compile_order(selected,self.root/"work")
        self.assertEqual(list(materials(obj)),["album-001","album-002"])
        self.assertEqual(obj.header["total"],4)
        other=order(self.rows[::-1])
        _,alt=compile_order(other,self.root/"work")
        self.assertNotEqual(identity(selected,obj),identity(other,alt))
        with self.assertRaises(ValueError):
            panels.manifest(obj.private_album.digest)

    def test_private_only(self):
        with self.assertRaises(Refused):
            settings(dict(order(self.rows),action="plan"))
        with self.assertRaises(Refused):
            slim_check(order(self.rows),{})
        with self.assertRaises(Refused):
            compile_order(dict(DEFAULT,album=self.rows),self.root/"work")
        with self.assertRaises(ValueError):
            panels.binding({"select":{"samples":["album-001"]}})

    def test_reject_paths_duplicates_and_size_changes(self):
        a,b=self.rows
        for bad in ([],[a,a],[a]*513,[a+["/file.jpg"]],[[*a[:-1],"../jpg"]],[[*a[:-1],"svg"]],
                    [[a[0],True,*a[2:]]],[[a[0],MAX_BYTES,*a[2:]],b],
                    [[a[0],100,65535,65535,"jpg"]],[["?"+a[0][1:],*a[1:]]]):
            with self.subTest(sample=bad[:1]), self.assertRaises(ValueError):
                Album(bad)

    def test_manifest_tamper_and_retirement(self):
        album=Album(self.rows)
        with album.bind(self.root):
            src=panels.manifest(album.digest)
            self.assertEqual([x["files"][0]["path"] for x in load(src)["samples"]],
                             ["album-001.png","album-002.png"])
            with self.assertRaises(ValueError):
                panels.binding({"select":{"samples":["album-002","album-001"]}})
            src.write_bytes(b"{}")
            with self.assertRaises(ValueError):panels.manifest(album.digest)
        self.assertFalse(src.exists())
        with self.assertRaises(ValueError):panels.manifest(album.digest)

    def test_swapped_payload_rejected_before_use(self):
        album=Album([record(b"1234"),record(b"4567")])
        class Source:
            def read(self):return {"bytes":4}
            def recv(self,n):return b"4567"
        with self.assertRaises(Refused):
            receive_inputs(Source(),album.items,self.root)
        self.assertFalse((self.root/"album.json").exists())
