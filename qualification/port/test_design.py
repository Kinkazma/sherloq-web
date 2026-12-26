"""Scheduling and selection end-to-end. Only the plan command may be reached."""
import contextlib
import io
import unittest
from unittest.mock import patch

from lab.codec import decode
from port.campaign import main


class Recipes(unittest.TestCase):
    def plan(self,*args,ok=True):
        reply=io.StringIO()
        with patch("subprocess.Popen",side_effect=AssertionError),contextlib.redirect_stdout(reply),contextlib.redirect_stderr(io.StringIO()):
            code=main([*args,"--at","2026-12-15T20:00:00+01:00"])
        self.assertEqual(code,0 if ok else 1)
        if ok:
            result=decode(reply.getvalue().encode())
            self.assertEqual(result["productCalls"],0)
            self.assertEqual(result["total"],sum(r["selected"] for s in result["steps"] for r in s["bySize"].values()))
            self.assertEqual(result["admissibleInputs"],sum(r.get("admissibleInputs",0) for s in result["steps"] for r in s["bySize"].values()))
            return result
        self.assertFalse(reply.getvalue())

    def test_calendar_bound_to_browser_and_steps(self):
        opts=["page-sample","--window","23:00-07:00","--timezone","Europe/Paris",
              "--not-before","2026-12-15T21:15:00Z","--until","2026-12-16T04:30:00Z"]
        spec=self.plan(*opts,"--target","firefox")
        self.assertEqual((spec["total"],spec["admissibleInputs"]),(36,36))
        for stage in spec["steps"]:
            self.assertEqual(stage["target"],"firefox")
            self.assertEqual(stage["slot"],dict(open=False,opensAt="2026-12-15T22:00:00.000Z",
                                               closesAt="2026-12-16T04:30:00.000Z"))
        changed=self.plan(*opts,"--target","chromium","--gpu-launch","enabled")
        self.assertTrue(all(x["gpuLaunch"]=="enabled" for x in changed["steps"]))
        self.assertNotEqual(spec["id"],changed["id"])
        self.assertNotEqual(spec["id"],self.plan("page-sample","--target","firefox")["id"])

    def test_refuse_new_conflicts(self):
        for args in (("page-sample","--target","webkit","--gpu-launch","enabled"),
                     ("page-sample","--dense","representative","--sampling","sample"),
                     ("page-full","--dense","representative"),
                     ("page-sample","--timezone","Europe/Paris"),
                     ("window","--window","16:00-17:00"),
                     ("page-sample","--window","28:15-04:00"),
                     ("page-sample","--window","08-12"),
                     ("page-sample","--until","2026-11-18T02:00:00")):
            with self.subTest(args=args):
                self.plan(*args,ok=False)

    def test_sample_excludes_only_replaced_dense_analyses(self):
        compact=self.plan("page-full","--sampling","sample","--dense","representative","--target","webkit")
        self.assertEqual(compact["total"],392)
        separate=self.plan("page-full","--sampling","sample","--target","webkit")
        self.assertEqual(separate["total"],407)
        dense,=[s for s in compact["steps"] if s["id"]=="dense"]
        self.assertEqual(dense["deferredPresets"],["clone-14","clone-17","clone-18","clone-5","clone-6"])
        self.assertTrue(all(g["selection"]==["clone-19"] for g in dense["experiments"]["groups"]))
        def only(r):
            groups=next(s for s in r["steps"] if s["id"]=="catalogue")["experiments"]["groups"]
            return {(g["family"],g["sizeMP"]):g["selection"] for g in groups}
        a,b=only(compact),only(separate)
        self.assertEqual({k:b[k] for k in a},a)
        self.assertEqual(b.keys()-a.keys(),{("deck.analysis."+c,size)
            for c in dense["deferredPresets"]+["clone-19"] for size in (1,10,30)})
