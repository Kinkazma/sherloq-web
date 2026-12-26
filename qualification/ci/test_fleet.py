"""Matrix and protection regressions without GitHub or browser access."""
import contextlib
import io
import json
from pathlib import Path
import tempfile
import unittest
from ci.campaign import preview
from ci.campaign_plan import DEFAULT
from ci.campaign_fleet import expand, DEFAULTS, notice, PRESETS, slim_check, row_order
from ci.photo_link import Refused


class Fleet(unittest.TestCase):
    def test_default_and_matrix(self):
        default=expand(DEFAULTS)
        self.assertEqual([r["label"] for r in default],["ubuntu-26.04","ubuntu-26.04-arm"])
        self.assertTrue(all(r["cpus"] is None and r["memoryMiB"] is None for r in default))
        rows=expand(dict(DEFAULTS,power="compare"))
        self.assertEqual([r["slot"] for r in rows],[f"m{i:02d}" for i in range(1,13)])
        self.assertEqual([(r["cpus"],r["memoryMiB"]) for r in rows],2*list(PRESETS.values()))
        self.assertEqual(len({json.dumps(row_order(DEFAULT,r),sort_keys=True) for r in rows}),1)

    def test_all_cores_under_memory_pressure(self):
        rows = expand(dict(DEFAULTS, power="compare-mobile"))
        self.assertEqual([(r["arch"], r["cpus"], r["memoryMiB"]) for r in rows],
                         [(arch, None, mb) for arch in ("x64", "arm64")
                          for mb in (None, 2048, 4096, 6144, 8192)])
        self.assertEqual(len({json.dumps(row_order(DEFAULT,r),sort_keys=True) for r in rows}),1)
        custom = expand(dict(DEFAULTS, power="custom", limits='{"memoryMiB":4096}'))
        self.assertEqual(expand(dict(DEFAULTS, power="mobile-4gib")),
                         [dict(r, power="mobile-4gib") for r in custom])
        with self.assertRaises(Refused):
            expand(dict(DEFAULTS, arch="slim", power="compare-mobile"))
        with self.assertRaises(Refused):
            expand(dict(DEFAULTS, power="mobile-4gib", limits='{"cpus":1}'))

    def test_machine_limits_override_one_key(self):
        def custom(global_limits,**entry):
            rows=[dict(arch="arm64",**entry)]
            return expand(dict(DEFAULTS,power="custom",limits=json.dumps(global_limits),machines=json.dumps(rows)))[0]
        row=custom({"cpus":2},limits={"memoryMiB":3072})
        self.assertEqual((row["cpus"],row["memoryMiB"]),(2,3072))
        row=custom({"cpus":2,"memoryMiB":4096},power="custom",limits={"cpus":1})
        self.assertEqual((row["cpus"],row["memoryMiB"]),(1,4096))
        row=custom({"cpus":2},power="max")
        self.assertEqual((row["cpus"],row["memoryMiB"]),(None,None))
        for bad in ({"cpus":0},{"memoryMiB":False},{"unknown":2}):
            with self.subTest(limits=bad),self.assertRaises(Refused):
                custom(bad,limits={"cpus":2,"memoryMiB":3072})
            with self.assertRaises(Refused):
                custom(bad,power="max")

    def test_repeated_labels_and_independent_orders(self):
        entries=[dict(arch="x64",system="22.04",suite="observer-menu"),
                 dict(arch="x64",system="22.04",suite="page-sample"),
                 dict(arch="arm64",system="24.04",power="custom",limits=dict(cpus=2,memoryMiB=3000))]
        rows=expand(dict(DEFAULTS,machines=json.dumps(entries)))
        self.assertEqual([r["label"] for r in rows],["ubuntu-22.04","ubuntu-22.04","ubuntu-24.04-arm"])
        self.assertEqual([row_order(DEFAULT,r)["suite"] for r in rows],["observer-menu","page-sample","field-sample"])
        self.assertEqual(rows[2]["memoryMiB"],3000)
        with tempfile.TemporaryDirectory() as tmp, contextlib.redirect_stdout(io.StringIO()):
            result=preview(rows,DEFAULT,Path(tmp))
            self.assertEqual(result["include"],[{"slot":r["slot"],"os":r["label"]} for r in rows])

    def test_slim(self):
        rows=expand(dict(DEFAULTS,arch="slim"))
        self.assertEqual(rows[0]["label"],"ubuntu-slim")
        with contextlib.redirect_stdout(io.StringIO()) as out:
            notice(rows)
        self.assertIn("15-minute",out.getvalue())
        slim_check(DEFAULT,{})
        with self.assertRaises(Refused):
            slim_check(DEFAULT,{"file":1})
        for patch in ({"suite":"custom"},{"browser":"firefox"},{"options":'{"definition":{}}'}):
            with self.assertRaises(Refused):
                slim_check(dict(DEFAULT,**patch),{})

    def test_multi_suite_run_requires_normalized_routing(self):
        from ci.campaign_fleet import check_dispatch
        entries=[dict(arch="x64",suite="observer-menu"),dict(arch="arm64",suite="page-sample")]
        rows=expand(dict(DEFAULTS,machines=json.dumps(entries)))
        check_dispatch(rows,DEFAULT,"plan")
        with self.assertRaisesRegex(ValueError,"normalize"):
            check_dispatch(rows,DEFAULT,"run")
        slots=[dict(arch=m["arch"],work=i) for i,m in enumerate(entries)]
        routed=expand(dict(DEFAULTS,machines=json.dumps(slots)))
        check_dispatch(routed,dict(DEFAULT,suite="private"),"run")
        for assignments in ((1,0),(0,2)):
            altered=[dict(row,work=i) for row,i in zip(routed,assignments)]
            with self.assertRaisesRegex(ValueError,"normalize"):
                check_dispatch(altered,dict(DEFAULT,suite="private"),"run")
        with self.assertRaises(Refused):
            check_dispatch(routed,DEFAULT,"run")

    def test_unsafe(self):
        bad=[dict(arch="self-hosted"),dict(system="latest"),dict(limits='{"cpus":2}'),
            dict(power="custom",limits='{"cpus":true}'),dict(power="custom",limits='{"memoryMiB":0}'),
            dict(power="custom",limits='{"memoryMiB":50000}'),dict(arch="slim",power="tiny")]
        for entry in ({"arch":"arm64","os":"other"},{"arch":"x64","work":True},{"arch":"both","suite":"../x"},
                      {"arch":"x64","work":1,"suite":"test"},{"arch":"slim","system":"24.04"}):
            bad.append(dict(machines=json.dumps([entry])))
        for patch in bad:
            with self.subTest(patch=patch),self.assertRaises(Refused):
                expand(dict(DEFAULTS,**patch))
        for count in (20,21):
            settings=dict(DEFAULTS,machines=json.dumps([{"arch":"x64"}]*count))
            if count==20:
                self.assertEqual(len(expand(settings)),20)
            else:
                with self.assertRaises(Refused):
                    expand(settings)
