"""Fixed-draw resource survey and private provisioning. No browser, image decoding or network."""
from __future__ import annotations

from copy import deepcopy
from hashlib import sha256
from pathlib import Path
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from capture import packet
from capture.selection import digest
from ci import restore
from lab.codec import Invalid,ROOT,encode,load,sha
from . import observe,field,provision,DEFAULT_BUDGET


class Temporary(unittest.TestCase):
    def setUp(self):
        stop=patch("subprocess.Popen",side_effect=AssertionError("Unexpected product or browser"))
        stop.start()
        self.addCleanup(stop.stop)
        t=tempfile.TemporaryDirectory()
        self.addCleanup(t.cleanup)
        self.root=Path(t.name).resolve()

    def file(self,name,raw=b"x"):
        dest=self.root/name
        dest.parent.mkdir(parents=True,exist_ok=True)
        dest.write_bytes(raw)
        return dest


class Access(Temporary):
    def test_ranges_and_incomplete_transfers_count_whole_paths(self):
        one=self.file("one",b'[0,"x.js"]\n[206,"x.js"]\n[0,"a.js"]\n')
        two=self.file("two",b'[0,"x.js"]\n[200,"x.js"]\n[0,"b.js"]\n[404,"b.js"]\n')
        paths,stats=observe.parse([one,two])
        self.assertEqual(paths,{"x.js","a.js","b.js"})
        self.assertEqual(stats["unexpected"],{"b.js":[404]})
        self.assertEqual(stats["pathStatuses"],{"200":1,"206":1,"404":1})
        self.assertEqual([s["unfinished"] for s in stats["sessions"]],[1,0])

    def test_no_external_name_or_silent_truncation(self):
        for raw in (b'null',b'[0,"a.js"]\n[0,"a.js"]',b'[0,"../a.js"]',b'[0,"private/x"]',
                    b'[0,"a.js?token=xxx"]',b'[false,"a.js"]',b'[0,"/tmp/image"]'):
            with self.subTest(raw=raw),self.assertRaises(Invalid):
                observe.parse([self.file("log",raw)])

    def test_first_device_reused_only_inside_a_stage(self):
        d=dict(assets={"app.js":"f"*64},version="153",target="chromium")
        event=dict(kind="session",session="1",deviceId="device",at="x",sample={})
        repeat=dict(event,session="2")
        doc=dict(stages={"a":dict(events=[dict(event,device=d),repeat])})
        self.assertEqual(field.sessions(doc,"chromium"),(d["assets"],["153","153"]))
        doc["stages"]["b"]=dict(events=[dict(repeat,session="3")])
        with self.assertRaises(Invalid):
            field.sessions(doc,"chromium")

    def test_milestones_ignore_timing_but_retain_actions_and_order(self):
        actions=[dict(step="open"),dict(step="normal-sample"),dict(step="compare"),dict(step="close")]
        def project(sequence,phase="finish"):
            return field.milestones(dict(phase=phase,output=dict(witness=dict(measurement=dict(facts=sequence)))))
        summary=project(actions)
        self.assertEqual(summary,project([actions[0],actions[2],actions[3]]))
        self.assertNotEqual(summary,project(actions[:-1]))
        self.assertNotEqual(summary,project(list(reversed(actions))))
        self.assertNotEqual(summary,project(actions,"cancel"))

    def test_no_export_is_different_from_an_empty_directory(self):
        missing=field.milestones(dict(phase="archive",output={}))
        sent=field.milestones(dict(phase="archive",output={"archive":{"exportCalls":1,"records":[{"directory":[]}]}}))
        self.assertNotEqual(missing,sent)


class OrderFixture(Temporary):
    @classmethod
    def setUpClass(cls):
        cls.allowances=load(ROOT/"footprint/example.json")
        current=observe.setup(observe.options("chromium"),Path.cwd(),"1"*32)
        build=next(iter(current.plans.values())).header["build"]
        trace=dict(build=build["sha256"],cases={},common=["a.js","image.wasm"],
                   external={"a.js":[10,"9"*64]},deferred={"image.wasm":dict(
                   sha256="d"*64,bytes=12,chunks=[["e"*64,6],["e"*64,6]])})
        index=packet.seal(dict(schema="sherloq.disk-index/1",dependency=build["dependency"],
                               names=sha([]),sizes=[]))
        cls.record=packet.seal(dict(schema="sherloq.mixed-assets/1",trace=trace,index=index,access="a"*64))
        cls.order=packet.seal(dict(schema=provision.FORMAT,target="chromium",accelerated=False,
                    observedVersion="153.0",programme=provision.identity(current),assets=cls.record["sha256"]))

    def ready(self,*,station="2"*32,limit=DEFAULT_BUDGET,allow=None,spec=None):
        return provision.prepare(spec or self.order,self.record,self.order["sha256"],station,
                                   allow or self.allowances,limit)


class Portable(OrderFixture):
    def test_station_changes_but_not_the_selection(self):
        a,b=self.ready(),self.ready(station="3"*32)
        self.assertNotEqual(a.report["plan"],b.report["plan"])
        self.assertEqual(a.report["order"],b.report["order"])
        self.assertEqual(a.patterns,b.patterns)
        self.assertEqual(len(a.patterns),4)
        self.assertEqual(a.report["requests"],61)
        sizes=a.report["resources"]
        self.assertEqual((sizes["chunks"]["bytes"],sizes["restored"]["bytes"]),(6,22))
        self.assertFalse(a.report["peakMeasured"])
        self.assertFalse(a.report["sourceAvailabilityChecked"])

    def test_changed_selection_or_wrong_digest_cannot_run(self):
        for updates in (dict(assets="7"*64),dict(command="arbitrary"),dict(target="webkit"),dict(accelerated=True)):
            with self.subTest(updates=updates),self.assertRaises(Invalid):
                self.ready(spec=dict(self.order,**updates))
        with self.assertRaises(Invalid):
            provision.prepare(self.order,self.record,"1"*64,"2"*32,self.allowances,DEFAULT_BUDGET)
        with self.assertRaises(Invalid):
            observe.options("firefox",True)

    def test_gaps_and_byte_boundary(self):
        cost=self.ready().report["requiredBytes"]
        self.assertTrue(self.ready(limit=cost).report["withinModel"])
        self.assertFalse(self.ready(limit=cost-1).report["withinModel"])
        conf=deepcopy(self.allowances)
        del conf["additionalBytes"]["environment"]
        item=self.ready(allow=conf).report
        self.assertIsNone(item["withinModel"])
        self.assertIsNone(item["requiredBytes"])
        self.assertIn("additionalBytes.environment",item["unknown"])

    def test_malformed_resource_sets(self):
        for extra in (dict(common=["z.js","z.js"]),dict(common=["../a.js"]),dict(cases={"extra":{}}),
                      dict(external={"image.wasm":[3,"4"*64]})):
            record=deepcopy(self.record)
            record["trace"].update(extra)
            record["sha256"]=digest(record)
            with self.subTest(extra=extra),self.assertRaises(Invalid):
                field._paths(record)

    def test_local_reconstruction_streams_chunk_and_excludes_unrequested_direct_file(self):
        # The direct file is deliberately stale. Only the declared chunk may supply the staged member.
        direct,chunk=b"direct",b"piece"
        key=sha256(chunk).hexdigest()
        names=["a.js","image.wasm"]
        contracts={names[0]:(6,sha256(direct).hexdigest(),()),
                   names[1]:(10,sha256(chunk*2).hexdigest(),[(key,5),(key,5)])}
        paths=[*restore.NPM,restore.WEB+"/a.js",restore.chunk_name(key)]
        base=self.root/"checkout"
        for p in paths:
            self.file("checkout/"+p,chunk if p==paths[-1] else direct)
        self.file("checkout/"+restore.WEB+"/image.wasm",b"stale")
        source=SimpleNamespace(report=dict(order="9"*64,withinModel=True,requiredBytes=4096,
            model=dict(phaseAllocatedBytes={"checkout":64}),resources={"restored":{"bytes":16}}),
            record={},patterns=["/"+p for p in paths],block=4096,package_allowance=8192)
        out=self.root/"staged"
        with patch.object(field,"_paths",return_value=set(names)),patch.object(provision,"Assets"),\
             patch.object(provision.recipe,"_contracts",return_value=({},contracts)),\
             patch.object(field,"verify_tree",return_value=sha(contracts)):
            result=provision.inspect(base,source)
            self.assertFalse(result["staged"])
            self.assertTrue(result["packages"]["withinAllowance"])
            identity=result["packages"]["inventorySha256"]
            self.assertEqual(provision.inspect(base,source,expect_packages=identity)["packageCheck"],"digest-matched")
            source.package_allowance=8191
            with self.assertRaises(Invalid):
                provision.inspect(base,source,out)
            source.package_allowance=8192
            (base/paths[0]).write_bytes(b"edited")
            with self.assertRaises(Invalid):
                provision.inspect(base,source,expect_packages=identity)
            self.assertFalse(out.exists())
            self.assertEqual(result["fromChunks"],1)
            self.assertTrue(provision.inspect(base,source,out)["staged"])
            self.assertEqual((out/names[1]).read_bytes(),chunk*2)
            with self.assertRaises(Invalid):
                provision.inspect(base,source,out)
            (base/paths[-1]).write_bytes(b"other")
            with self.assertRaises(Invalid):
                provision.inspect(base,source)
            with self.assertRaises(Invalid):
                provision.inspect(base,source,self.root/"failed")
            self.assertFalse((self.root/"failed").exists())
