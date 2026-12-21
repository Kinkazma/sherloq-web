"""CLI and mixed fleet boundaries for the optional Chromium menu process."""
from contextlib import redirect_stderr
from io import StringIO
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from lab.codec import Invalid,save
from . import __main__ as collect,matrix,packet,selection


class MenuOptions(unittest.TestCase):
    def setUp(self):
        stop=patch("subprocess.Popen",side_effect=AssertionError("Unexpected product or browser"))
        stop.start()
        self.addCleanup(stop.stop)
        t=tempfile.TemporaryDirectory()
        self.addCleanup(t.cleanup)
        self.root=Path(t.name).resolve()

    def plan(self,*args):
        return collect.program(collect.arguments(["plan",*args]))

    def test_isolation_is_the_default(self):
        original=self.plan("observer-menu","--menu-count","4")
        self.assertEqual(original.plans["menus"].profile["limits"]["jobsPerSession"],1)
        self.assertNotIn("window",original.header["collection"]["uiDraw"]["menu"])
        for args in (["field-sample","--menu-count","4"],["observer-download"],
                     ["observer-menu","--follow-result"],["observer-menu","--target","webkit"],
                     ["observer-menu","--target","chrome"],["observer-menu","--gpu-launch","enabled"]):
            with self.subTest(args=args),self.assertRaises(Invalid):
                self.plan(*args,"--menu-window","3")
        with self.assertRaises(SystemExit),redirect_stderr(StringIO()):
            self.plan("observer-menu","--menu-window","7")

    def test_same_choice_different_declared_bound(self):
        base=["observer-menu","--menu-count","9","--cycle","3","--slot","1","--stride","3","--seed","112"]
        plans=[self.plan(*base,*arg) for arg in ([],["--menu-window","2"],["--menu-window","6"])]
        self.assertEqual(len({p.header["id"] for p in plans}),3)
        requests=[tuple(selection.key(j.request()) for j in p.plans["menus"].jobs) for p in plans]
        self.assertEqual(len(set(requests)),1)
        for obj,n in zip(plans[1:],(2,6)):
            self.assertEqual(obj.header["collection"]["instrument"],"menu-window")
            self.assertEqual(obj.header["collection"]["uiDraw"]["menu"]["window"],n)
            self.assertEqual(obj.plans["menus"].profile["limits"]["jobsPerSession"],n)

    def test_selection_recreates_bound_with_a_single_task_and_does_not_accept_a_new_draw(self):
        # Even a pending task can be selected to reproduce an unfulfilled request.
        opts=["run","observer-menu","--menu-window","3","--out",str(self.root/"campaign"),
              "--menu-count","4","--not-before","2099-01-01T00:00:00Z"]
        args=collect.arguments(opts)
        app=collect.program(args)
        result=collect.recording(args,app)
        self.assertEqual((result["exitCode"],result["attempts"],result["pending"]),(3,0,4))
        doc=packet.recover(app.root)
        request=doc["stages"]["menus"]["requests"][2]
        order=selection.prepare(doc,"menus",[request["id"]])
        script=self.root/"one.json"
        save(script,order)
        isolated=self.plan(str(script))
        self.assertEqual(isolated.header["total"],1)
        self.assertEqual(isolated.plans["menus"].profile["limits"]["jobsPerSession"],3)
        self.assertEqual(selection.key(isolated.plans["menus"].jobs[0].request()),selection.key(request))
        with self.assertRaises(Invalid):
            self.plan(str(script),"--menu-window","2")

    def test_same_orders_for_a_shared_chromium_and_an_isolated_firefox(self):
        grid=dict(schema=matrix.GRID,draw="same",suite="observer-menu",menuCount=4,stations=[
                dict(name="a",id="1"*32,target="chromium",menuWindow=3),
                dict(name="b",id="2"*32,target="firefox")])
        report,orders=matrix.prepare(grid)
        self.assertEqual(report["requests"]["common"],4)
        self.assertEqual(report["requests"]["total"],8)
        self.assertIn("--menu-window=3",matrix.validate(orders["a"],"1"*32))
        self.assertNotIn("menuWindow",orders["b"]["settings"])
        for value in (1,True,"3",3.0,7,None):
            with self.subTest(value=value),self.assertRaises(Invalid):
                matrix.options(dict(orders["a"]["settings"],menuWindow=value))
        with self.assertRaises(Invalid):
            matrix.options(dict(orders["a"]["settings"],followResult=True))
        with self.assertRaises(Invalid):
            matrix.options(dict(orders["b"]["settings"],menuWindow=2))
