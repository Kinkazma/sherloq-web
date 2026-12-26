"""One immutable edition per wave. Run these checks without a browser or model."""
from contextlib import redirect_stdout, redirect_stderr
from copy import deepcopy
from io import StringIO
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from lab.codec import Invalid,decode,load,save
from plans import catalog
from . import binding,edition,matrix,series,selection


class PortableEdition(unittest.TestCase):
    def test_public_case_names_follow_the_bound_catalogue_and_are_restored(self):
        from lab.triage import _public_cases
        initial=_public_cases()
        expected={f"{tool}-{variant}-{size}mp" for tool in ("m2.dinolizer","m2.dinolizer-mini")
                  for variant in ("default","intact") for size in (1,10,30)}
        self.assertEqual({s for s in initial if "dinolizer" in s},expected)
        with edition.registered(self.key):
            names=_public_cases()
            self.assertEqual(len(names-initial),0)
            self.assertEqual(names, initial)
        self.assertEqual(_public_cases(),initial)

    def setUp(self):
        self.key=binding.current({})["edition"]
        self.station="a"*32
        self.grid=dict(schema=matrix.GRID,draw="same",suite="observer-menu",wave="e"*32,
                       stations=[dict(id=self.station,name="a",target="chromium")])

    def test_strict_order_reconstructed_without_mount(self):
        with tempfile.TemporaryDirectory() as work, patch("subprocess.Popen",side_effect=AssertionError):
            folder=Path(work)/"out"
            path=Path(work)/"grid.json"
            save(path,dict(self.grid,menuCount=67))
            with redirect_stdout(StringIO()):
                self.assertEqual(matrix.main(["prepare",str(path),"--out",str(folder),"--current"]),0)
            ticket=folder/"order-a.json"
            order=load(ticket)
            self.assertEqual(order["settings"]["edition"],self.key)
            self.assertEqual(order["total"],67)
            with redirect_stdout(StringIO()) as out:
                self.assertEqual(matrix.main(["plan",str(ticket),"--station",self.station,
                                              "--expect-order",order["sha256"],"--list"]),0)
            plan=decode(out.getvalue().encode())
            self.assertEqual((plan["plan"],plan["total"],plan["productCalls"]),(order["plan"],67,0))
            fixtures=[r["fixture"] for rows in plan["requests"].values() for r in rows]
            self.assertCountEqual([f for f in fixtures if "dinolizer" in f],
                                  ["menu-m2.dinolizer","menu-m2.dinolizer-mini"])
            self.assertEqual(catalog.inventory()["counts"]["tree"],67)

    def test_fixed_panel_pair_and_invalid_selections(self):
        names=["m2.trufor-v3","m2.trufor-mini2p"]
        grid=binding.current(dict(self.grid,menuTools=names))
        for follow in (False,True):
            report,orders=matrix.prepare(dict(grid,followResult=follow))
            self.assertEqual(report["requests"]["total"],2)
            opts=matrix.validate(orders["a"],self.station)
            self.assertEqual([x.split("=")[1] for x in opts if x.startswith("--menu-tool=")],names)
        for other in (dict(menuCount=1),dict(draw="rotate"),dict(menuTools=[]),
                      dict(menuTools=names*2),dict(menuTools=["--command"]),dict(menuTools=["unknown"]),
                      dict(menuTools=["file.similarity"],followResult=True)):
            with self.subTest(other=other), self.assertRaises(Invalid):
                matrix.prepare(dict(grid,**other))
        tools=["m2.dinolizer","m2.dinolizer-mini"]
        for base in (self.grid,grid):
            report,orders=matrix.prepare(dict(base,menuTools=tools))
            self.assertEqual(report["requests"]["distinct"],2)
            opts=matrix.validate(orders["a"],self.station)
            self.assertEqual([x.split("=")[1] for x in opts if x.startswith("--menu-tool=")],tools)
            with self.assertRaises(Invalid):
                matrix.prepare(dict(base,menuTools=["m2.dinolizer-unavailable"]))

    def test_changed_edition_or_path_cannot_mount(self):
        for other in (None,False,[],{},":current","/tmp/x","0"*64):
            with self.subTest(other=other), self.assertRaises(ValueError):
                matrix.prepare(dict(self.grid,edition=other))
        with self.assertRaises(Invalid):
            binding.current(dict(edition="0"*64))
        with self.assertRaises(Invalid):
            matrix.prepare(dict(self.grid,installed=True))
        historical=matrix.prepare(self.grid)[1]["a"]
        self.assertNotIn("edition",historical["settings"])
        with self.assertRaises(Invalid), binding.scope(historical["settings"],execute=True,installed=True):
            self.fail()
        modified=deepcopy(historical)
        modified["settings"]["edition"]="0"*64
        modified["sha256"]=selection.digest(modified)
        with self.assertRaises(ValueError):
            matrix.validate(modified,self.station)

    def test_required_edition_is_checked_before_local_mount_and_cleanup_is_total(self):
        import os
        with tempfile.TemporaryDirectory() as work:
            folder=Path(work)
            order=matrix.prepare(binding.current(dict(self.grid,suite="observer-trufor-pair")))[1]["a"]
            path=folder/"order.json"
            save(path,order)
            options=["run",str(path),"--installed","--station",self.station,"--out",str(folder/"trial")]
            def mount(key):
                self.assertEqual(key,self.key)
                os.environ["SHERLOQ_ASSETS"]="replacement"
            with patch.dict(os.environ,SHERLOQ_ASSETS="original"), patch.object(edition,"installed",side_effect=mount) as mounted, \
                 patch.object(edition,"local_inventory",side_effect=Invalid("Wrong catalogue")), \
                 patch.object(matrix.collect,"main",side_effect=AssertionError),redirect_stderr(StringIO()):
                self.assertEqual(matrix.main([*options,"--expect-order","1"*64]),1)
                mounted.assert_not_called()
                self.assertEqual(matrix.main([*options,"--expect-order",order["sha256"]]),1)
                mounted.assert_called_once_with(self.key)
                self.assertEqual(os.environ["SHERLOQ_ASSETS"],"original")
                self.assertFalse((folder/"trial").exists())

    def test_same_edition_for_all_parts_even_if_selection_changes(self):
        spec=dict(schema=series.SPEC,stations=self.grid["stations"],wave=self.grid["wave"],
                  series=[dict(name="panel",draw="same",suite="observer-menu",followResult=True),
                          dict(name="pair",draw="same",suite="observer-trufor-pair")])
        with tempfile.TemporaryDirectory() as work:
            root=Path(work)
            save(root/"spec.json",spec)
            with redirect_stdout(StringIO()):
                self.assertEqual(series.main(["prepare",str(root/"spec.json"),"--out",str(root/"tickets"),"--current"]),0)
            path=root/"tickets/order-a.json"
            order=load(path)
            self.assertEqual(order["edition"],self.key)
            self.assertEqual([x["tasks"] for x in order["series"]],[65,2])
            with redirect_stdout(StringIO()) as out, patch.object(binding,"current",side_effect=AssertionError):
                self.assertEqual(series.main(["plan",str(path),"--station",self.station,"--list"]),0)
            result=decode(out.getvalue().encode())
            self.assertEqual((result["tasks"],result["edition"],result["productCalls"]),(67,self.key,0))
            part=order["series"][1]["matrix"]
            del part["settings"]["edition"]
            part["sha256"]=selection.digest(part)
            order["sha256"]=selection.digest(order)
            with self.assertRaisesRegex(Invalid,"Wrong series edition"):
                series.validate(order,self.station)
            self.assertEqual(catalog.inventory()["counts"]["tree"],67)
