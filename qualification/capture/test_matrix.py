"""One declarative order set. No browser, command, upload or system schedule."""
from contextlib import redirect_stdout,redirect_stderr
from copy import deepcopy
from io import StringIO
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from lab.codec import Invalid,ROOT,decode,load
from . import matrix,packet,selection


class Matrix(unittest.TestCase):
    def setUp(self):
        self.spec=load(ROOT/"capture/matrix.example.json")
        guard=patch("subprocess.Popen",side_effect=AssertionError("Unexpected launch"))
        guard.start()
        self.addCleanup(guard.stop)

    def test_optional_panel_order_is_fixed_before_transfer(self):
        grid=dict(self.spec,suite="observer-menu",menuCount=2,followResult=True)
        grid.pop("uiCount",None)
        grid.pop("exports",None)
        report,orders=matrix.prepare(grid)
        self.assertEqual(report["requests"]["total"],6)
        self.assertTrue(all(o["settings"]["followResult"] for o in orders.values()))
        with self.assertRaises(Invalid):
            matrix.prepare(dict(grid,followResult="yes"))

    def test_dinolizer_fixed_public_inputs_on_each_station(self):
        from port.panels import SCIENCE_HASH
        grid=dict(schema=matrix.GRID,suite="science-dinolizer",draw="same",stations=self.spec["stations"])
        report,orders=matrix.prepare(grid)
        self.assertEqual(report["productCalls"],0)
        self.assertEqual(report["requests"],dict(total=12,distinct=4,common=4,multiplicity={"3":4}))
        self.assertEqual(report["admissibleInputs"],report["requests"])
        expected={(op,sample,("auto",)) for op in ("m2.dinolizer","m2.dinolizer-mini")
                  for sample in ("lab35-camera-control","lab35-camera-small")}
        for station in grid["stations"]:
            order=orders[station["name"]]
            args=matrix.validate(order,station["id"],order["sha256"])
            obj=matrix.collect.program(matrix.collect.arguments(["plan",*args]))
            self.assertEqual(list(obj.plans),["dinolizer"])
            plan=obj.plans["dinolizer"]
            self.assertEqual(plan.header["inputs"],SCIENCE_HASH)
            self.assertEqual(plan.profile["target"],station["target"])
            self.assertEqual({(j.row["operation"],j.row["sample"],j.modes) for j in plan.jobs},expected)
        for override in (dict(draw="rotate"),dict(seed=1),dict(cycle=0),dict(sampling="sample"),
                         dict(samples=["native-02"]),dict(suite="../science-dinolizer")):
            with self.subTest(override=override),self.assertRaises(Invalid):
                matrix.prepare(dict(grid,**override))
        for override in (dict(slot=False),dict(slot=0.0),dict(stride=True),dict(stride=1.0)):
            altered=deepcopy(orders["a"])
            altered["settings"].update(override)
            altered["sha256"]=selection.digest(altered)
            with self.subTest(override=override),self.assertRaises(Invalid):
                matrix.validate(altered,grid["stations"][0]["id"])

    def test_exact_common_and_complementary_draws(self):
        self.spec.update(suite="page-sample")
        same,orders=matrix.prepare(self.spec)
        self.assertEqual(same["requests"],dict(total=108,distinct=36,common=36,multiplicity={"3":36}))
        self.assertEqual(len(set(v["plan"] for v in orders.values())),3)
        self.assertEqual(len(same["expected"]["expected"]),3)
        self.spec.update(draw="rotate")
        varied,others=matrix.prepare(self.spec)
        self.assertEqual(varied["requests"]["total"],108)
        self.assertGreater(varied["requests"]["distinct"],36)
        self.assertLess(varied["requests"]["common"],36)
        self.assertEqual([v["settings"]["slot"] for v in others.values()],[0,1,2])
        self.assertEqual({v["settings"]["stride"] for v in others.values()},{3})
        self.assertNotEqual(orders["a"]["sha256"],others["a"]["sha256"])

    def test_each_station_changes_when_one_wave_exhausts_the_ui_deck(self):
        grids=[]
        for i in range(3):
            report,orders=matrix.prepare(dict(self.spec,draw="rotate",cycle=i,uiCount=4))
            self.assertEqual([o["slot"] for o in report["orders"].values()],[(k+i)%3 for k in range(3)])
            ui=[]
            for entry in orders.values():
                obj=matrix.collect.program(matrix.collect.arguments(["plan",*matrix.options(entry["settings"])]))
                choices=[j.row["id"] for q in obj.plans.values() for j in q.jobs
                         if j.row["id"].startswith("interaction.")]
                self.assertEqual(len(choices),4)
                ui.append(set(choices))
            self.assertEqual(len(set.union(*ui)),12)
            grids.append(ui)
        for by_station in zip(*grids):
            self.assertEqual(len(set.union(*by_station)),12)

    def test_reconstruct_local_order_on_named_station(self):
        spec=self.spec
        spec["stations"]=spec["stations"][:1]
        doc,orders=matrix.prepare(spec)
        a=orders["a"]
        with tempfile.TemporaryDirectory() as tmp:
            directory=Path(tmp)/"orders"
            matrix.publish(directory,doc,orders)
            with self.assertRaises(Invalid):
                matrix.publish(directory,doc,orders)
            self.assertEqual(load(directory/"expected.json"),doc["expected"])
            args=["plan",str(directory/"order-a.json"),"--station","a"*32,"--expect-order",a["sha256"],
                  "--at","2026-12-15T19:00:00Z"]
            with redirect_stdout(StringIO()) as out:
                self.assertEqual(matrix.main(args),0)
            preview=decode(out.getvalue().encode())
            self.assertEqual((preview["plan"],preview["productCalls"]),(a["plan"],0))
            self.assertTrue(all(step["calendar"]["timezone"]=="Europe/Paris" for step in preview["steps"]))
            self.assertTrue(any("interface" in step["bySize"] for step in preview["steps"]))
            with redirect_stderr(StringIO()):
                self.assertEqual(matrix.main(args+["--station","0"*32]),1)

    def test_forged_inputs_and_ambiguous_orders(self):
        self.spec["stations"]=self.spec["stations"][:1]
        _,orders=matrix.prepare(self.spec)
        a=orders["a"]
        for patch0 in (dict(suite="../field-sample"),dict(out="work"),dict(station="b"*32),
                       dict(seed=True),dict(target="webkit"),dict(suite="page-sample"),dict(cycle=1),
                       dict(windows=["23:00-11:00","--out=/tmp"])):
            altered=deepcopy(a)
            altered["settings"].update(patch0)
            altered["sha256"]=selection.digest(altered)
            with self.assertRaises(Invalid):
                matrix.validate(altered,"a"*32)
        with self.assertRaises(Invalid):
            matrix.validate(a,"a"*32,"0"*64)
        with self.assertRaises(Invalid):
            matrix.prepare(dict(self.spec,stations=[*self.spec["stations"],dict(self.spec["stations"][0],name="b")]))

    def test_reissue_has_distinct_transport_but_reproducible_recipes(self):
        self.spec["stations"]=self.spec["stations"][:1]
        first,one=matrix.prepare(self.spec)
        second,two=matrix.prepare(self.spec)
        self.assertNotEqual(first["grid"]["wave"],second["grid"]["wave"])
        self.assertNotEqual(first["expected"],second["expected"])
        self.assertEqual(first["requests"],second["requests"])
        self.assertEqual((first,one),matrix.prepare(first["grid"]))
        self.assertNotEqual(one["a"]["plan"],two["a"]["plan"])

    def test_run_calls_the_shared_collector_and_preserves_a_pause(self):
        self.spec["stations"]=self.spec["stations"][:1]
        doc,orders=matrix.prepare(self.spec)
        with tempfile.TemporaryDirectory() as tmp:
            directory=Path(tmp)/"orders"
            matrix.publish(directory,doc,orders)
            with patch.object(matrix.collect,"main",return_value=3) as run:
                rc=matrix.main(["run",str(directory/"order-a.json"),"--station","a"*32,
                     "--out","work","--max-seconds","60","--max-jobs","2","--wait","--resume"])
            self.assertEqual(rc,3)
            args=matrix.collect.arguments(run.call_args.args[0])
            self.assertEqual(args.command,"run")
            self.assertEqual(args.expect_plan,orders["a"]["plan"])
            self.assertEqual((args.out,args.max_seconds,args.max_jobs),(Path("work"),60,2))
            self.assertTrue(args.wait and args.resume)
            self.assertFalse((directory/"work").exists())
