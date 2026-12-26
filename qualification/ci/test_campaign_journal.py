"""Small, offline checks of recorder limits and member boundaries."""
import gzip
import io
from pathlib import Path
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import Mock

from ci.campaign_guest import execute
from ci.campaign_stream import CHUNK, decode_part, parts
from ci.photo_link import Refused, pack


class RecorderJournal(unittest.TestCase):
    def test_only_interactive_recovery_needs_an_operator(self):
        from ci.campaign_guest import check_dependency
        from lab.runtime import Fault
        for phase in ("heartbeat","resource-wait","dependency-resumed","dependency-cleared","inference"):
            check_dependency(dict(phase=phase,pending=1,status=404))
        for pending in (False,True,0,None,-1):
            check_dependency(dict(phase="dependency-wait",pending=pending))
        with self.assertRaises(Fault) as caught:
            check_dependency(dict(phase="dependency-wait",pending=1))
        self.assertEqual(caught.exception.code,"dependency-needs-resume")
        self.assertFalse(caught.exception.retry)

    def test_limit_before_step_summary(self):
        with tempfile.TemporaryDirectory() as temp:
            root=Path(temp).resolve()
            folder=root/"steps"/"sample"
            folder.mkdir(parents=True)
            for name in ("plan.json","orders.json"):
                (root/name).write_bytes(b"{}\n")
            (folder/"plan.json").write_bytes(b"{}\n")
            records=[dict(kind="end",final=False),dict(kind="end",final=True),dict(kind="skip"),dict(kind="start")]
            (folder/"events.jsonl").write_bytes(b"".join(pack(e)+b"\n" for e in records))
            plans={"sample":SimpleNamespace(profile={"limits":{"minFreeMiB":412}})}
            args=SimpleNamespace(wait=False,max_jobs=0,max_seconds=0,max_bytes=65536,
                                 expect_plan=None,min_free_mib=None)
            for public,override,floor in [(True,None,412),(True,0,0),(True,41,41),(False,41,0)]:
                with self.subTest(public=public,override=override):
                    args.min_free_mib=override
                    obj=SimpleNamespace(root=root,header=dict(steps=[dict(id="sample")],total=3,id="test"),
                                        coordinator=object,plans=plans,execute=Mock(return_value={"exitCode":3}))
                    out=[]
                    self.assertEqual(execute(args,obj,root,out.append,lambda _:None,public=public),3)
                    self.assertEqual(obj.execute.call_args.kwargs["min_free_mib"],floor)
                    self.assertEqual((out[-1]["settled"],out[-1]["pending"]),(2,1))

    def test_members_require_exact_types_and_bounded_output(self):
        def frame(body=b"abc",**meta):
            header=pack(dict({"slot":0,"offset":0,"length":len(body)},**meta))
            return gzip.compress(header+b"\n"+body,compresslevel=3,mtime=0)
        for data in (frame(slot=True),frame(length=3.0),frame(offset=False),
                     frame(offset=-1),frame(b"0"*(CHUNK+1)),frame(extra=0)):
            with self.assertRaises(Refused):
                decode_part(data)
        valid=frame()
        self.assertEqual(list(parts(io.BytesIO(valid*2))),[(valid,0,0,b"abc")]*2)
        for cut in (1,9,len(valid)-1):
            self.assertEqual(list(parts(io.BytesIO(valid+valid[:cut]),allow_prefix=True)),[(valid,0,0,b"abc")])
        with self.assertRaises(Refused):
            list(parts(io.BytesIO(valid+b"wrong"),allow_prefix=True))
