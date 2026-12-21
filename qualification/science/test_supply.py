"""One station can carry several science blocks without paths in its orders."""
from contextlib import redirect_stdout
from copy import deepcopy
from io import StringIO
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from capture import binding,matrix,series
from lab.codec import ROOT,Invalid,decode,encode,load,save
from lab.runtime import worker_env
from lab.suite import read_suite
from port.panels import SCIENCE_HASH,local_attachment
from port.program import compile_program
from .supply import Supply


class SupplyTests(unittest.TestCase):
    def setUp(self):
        self.spec=binding.current(load(ROOT/"capture/series-science.example.json"))
        self.spec["wave"]="f"*32
        self.station=self.spec["stations"][0]["id"]
        self.enterContext(patch("subprocess.Popen",side_effect=AssertionError("No browser in planning")))

    def test_planning_from_the_actual_order_needs_neither_inputs_nor_models(self):
        doc,orders=series.prepare(self.spec)
        self.assertEqual(doc["requests"],22)
        self.assertEqual([x["admissibleInputs"]["total"] for x in doc["series"].values()],[4,6,12])
        self.assertNotIn(b"SHERLOQ_",encode(orders["a"]))
        with tempfile.TemporaryDirectory() as tmp:
            path=Path(tmp)/"order.json"
            save(path,orders["a"])
            out=StringIO()
            with redirect_stdout(out):
                self.assertEqual(series.main(["plan",str(path),"--expect-order",doc["orders"]["a"],
                                              "--station",self.station,"--panel-inputs","--list"]),0)
            report=decode(out.getvalue().strip())
        self.assertEqual((report["tasks"],report["productCalls"]),(22,0))
        supply=report["panelInputs"]
        self.assertEqual((supply["manifest"],supply["privatePairs"]),(SCIENCE_HASH,False))
        self.assertEqual((len(supply["files"]),supply["uniqueBytes"],supply["peakEncodedBytes"]),(12,1310149,235444))
        self.assertEqual(sum(f["requests"] for f in supply["files"]),22)
        self.assertEqual({k:v["requests"] for k,v in supply["localAttachments"].items()},{"database":4,"median":6})
        self.assertTrue(all("/" not in file["name"] for file in supply["files"]))

    def test_four_mpdn_images_for_six_observations(self):
        spec=binding.current(load(ROOT/"capture/series-mpdn.example.json"))
        detail,orders=series.prepare(spec)
        supply=Supply()
        calls=0
        with binding.scope(orders["a"]):
            for part in orders["a"]["series"]:
                plans=series._build(part,Path.cwd()).plans.values()
                supply.add(plans)
                calls+=sum(len(job.modes) for plan in plans for job in plan.jobs if not job.blocked())
        stock=supply.report()
        self.assertEqual(detail["requests"],4)
        self.assertEqual(calls,6)
        self.assertEqual(len(stock["files"]),4)
        self.assertEqual(stock["uniqueBytes"],586616)
        self.assertFalse(stock["localAttachments"])
        self.assertFalse(stock["privatePairs"])

    def test_one_file_for_three_series_and_two_providers(self):
        self.spec["series"]=self.spec["series"][2:]+[
            dict(name=key,suite="science-"+key,draw="same") for key in ("comprint","noiseprint")]
        _,orders=series.prepare(self.spec)
        supply=Supply()
        with binding.scope(orders["a"]):
            for part in orders["a"]["series"]:
                supply.add(series._build(part,Path.cwd()).plans.values())
        files=supply.files()
        self.assertEqual(files["uniqueBytes"],65988)
        self.assertEqual(sorted(x["requests"] for x in files["files"]),[6,8])
        self.assertFalse(supply.attachments)

    def test_station_assignment_limits_files_and_rejects_untrusted_inputs(self):
        self.spec["stations"].append(dict(name="b",id="b"*32,target="firefox"))
        for step in self.spec["series"]:
            step["on"]=["a" if step["name"]=="median" else "b"]
        _,orders=series.prepare(self.spec)
        for key,order in orders.items():
            supply=Supply()
            with binding.scope(order):
                for part in order["series"]:
                    supply.add(series._build(part,Path.cwd()).plans.values())
            self.assertEqual(supply.files()["uniqueBytes"],878074 if key=="a" else 432075)
            self.assertEqual(list(supply.attachments),["median" if key=="a" else "database"])
        for bad in (dict(draw="rotate"),dict(path="injection"),dict(suite="science-pairs"),
                    dict(suite="../science-median"),dict(suite="science-signals")):
            altered=deepcopy(self.spec)
            altered["series"][0].update(bad)
            with self.subTest(bad=bad), self.assertRaises(Invalid):
                series.prepare(altered)

    def test_one_channel_and_one_version_per_attachment(self):
        def plans(name):
            return compile_program(read_suite(name))[1].values()
        supply=Supply()
        supply.add(plans("science-database"))
        with self.assertRaises(Invalid):
            supply.add(plans("science-pairs"))
        changed=read_suite("science-database")
        changed["steps"][0]["profile"]["select"]["nativeAuxiliary"]["database"]="1"*64
        with self.assertRaises(Invalid):
            supply.add(compile_program(changed)[1].values())

    def test_local_attachment_selection_is_role_scoped_and_fails_closed(self):
        root=ROOT.resolve()
        env={"SHERLOQ_PANEL_DATABASE":str(root/"base.h5"),"SHERLOQ_PANEL_MEDIAN":str(root/"model.json"),
             "SHERLOQ_PANEL_AUXILIARY":str(root/"legacy.h5")}
        db={"database":"a"*64}
        md={"median":"b"*64}
        self.assertEqual(local_attachment(db,env),str(root/"base.h5"))
        self.assertEqual(local_attachment(md,env),str(root/"model.json"))
        self.assertIsNone(local_attachment(db,dict(env,SHERLOQ_PANEL_DATABASE="relative")))
        with patch.dict(os.environ,env):
            self.assertFalse(set(worker_env(None))&env.keys())
        del env["SHERLOQ_PANEL_DATABASE"]
        self.assertEqual(local_attachment(db,env),str(root/"legacy.h5"))
        del env["SHERLOQ_PANEL_AUXILIARY"]
        self.assertIsNone(local_attachment(db,env))
        for value in (None,{},{"other":"x"},{**db,**md}):
            with self.assertRaises(Invalid):
                local_attachment(value,env)
