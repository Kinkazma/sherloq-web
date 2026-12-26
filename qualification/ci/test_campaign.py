"""Offline publication checks. No browser, credential or hosted run required."""
import hashlib
import io
from pathlib import Path
from types import SimpleNamespace
import tempfile
import unittest
from unittest.mock import patch

from capture import __main__ as native
from ci import campaign, campaign_assets as assets
from ci.campaign_guest import receive_inputs
from ci.campaign_isolation import setup
from ci.campaign_plan import DEFAULT, compile_order, identity, materials, settings, ROOT
from ci.photo_link import Refused, pack


class Campaign(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name).resolve()

    def plan(self, suite, **opts):
        return compile_order(dict(DEFAULT,suite=suite,**opts),self.root/"work")

    def test_all_recording_suites_match(self):
        for file in sorted((ROOT/"suites").glob("*.json")):
            with self.subTest(suite=file.stem):
                _,actual = self.plan(file.stem)
                base = native.program(native.arguments(["run",str(file),"--target=chromium",
                                                       "--out",str(self.root/"control")]))
                self.assertEqual(actual.header,base.header)
                self.assertEqual(materials(actual),materials(base))
                for key,plan in base.plans.items():
                    self.assertEqual([j.request() for j in plan.jobs],
                                     [j.request() for j in actual.plans[key].jobs])

    def test_named_profiles(self):
        for file in sorted((ROOT/"profiles").glob("*.json")):
            with self.subTest(profile=file.stem):
                if file.stem=="reference":
                    with self.assertRaisesRegex(ValueError,"Unknown samples"):
                        self.plan("profile-reference")
                else:
                    _,obj=self.plan("profile-"+file.stem)
                    self.assertGreater(obj.header["total"],0)

    def test_large_return_and_cut(self):
        from ci.campaign_stream import Journal, restore
        import random
        work=self.root/"source"
        work.mkdir()
        (work/"plan.json").write_bytes(b"{}")
        (work/"orders.json").write_bytes(b"[]")
        data=random.Random(301).randbytes(1024*1024)
        header={"steps":[{"id":"probe"}]}
        local=work/"steps"/"probe"
        local.mkdir(parents=True)
        (local/"plan.json").write_bytes(b"{}")
        events=local/"events.jsonl"
        events.write_bytes(data[:31000])
        sizes=[]
        buf=io.BytesIO()
        journal=Journal(SimpleNamespace(header=header,root=work),sizes.append,buf.write)
        journal.notify({"step":"probe"})
        with events.open("ab") as f:
            f.write(data[31000:])
        journal.close(0,1,0)
        wire=buf.getvalue()
        self.assertGreater(len(wire),512*1024)
        self.assertEqual(restore(io.BytesIO(wire),self.root/"copy",header),sizes[-1]["parts"])
        self.assertEqual((self.root/"copy/steps/probe/events.jsonl").read_bytes(),data)
        with self.assertRaises(Refused):
            restore(io.BytesIO(wire[:-3]),self.root/"cut",header)
        count=restore(io.BytesIO(wire[:-3]),self.root/"prefix",header,allow_prefix=True)
        self.assertEqual(count,sizes[-1]["parts"]-1)
        with self.assertRaises(Refused):
            restore(io.BytesIO(wire+wire),self.root/"duplicate",header)

    def test_cli_surface(self):
        standard = native.arguments(["run","field-sample","--out","unopened"])
        from ci.campaign_plan import SINGLE, MULTI, FLAGS
        excluded={"out","suite","target","sampling","command","return-file","resume","exports"}
        self.assertEqual({k.replace("_","-") for k in vars(standard)}-excluded,SINGLE|MULTI|FLAGS)

    def test_parameter_binding(self):
        variants = [
            ("field-sample",dict(sampling="sample",exports="grouped",
                options='{"seed":7,"slot":1,"cycle":3,"stride":2,"ui-count":2,"export-tools":3}')),
            ("page-full",dict(sampling="sample",options='{"dense":"representative"}')),
            ("observer-menu",dict(options='{"menu-count":2,"menu-window":2}')),
            ("observer-fields",dict(options='{"parameter-count":2}')),
            ("observer-download",dict(options='{"download-kind":"image"}')),
            ("page-sample",dict(options='{"window":["01:30-03:40"],"timezone":"Europe/Paris","wait":true}')),
            ("science-smoke",dict(options='{"max-seconds":7200,"max-space-mib":32,"max-jobs":2}'))]
        ids = set()
        for suite,opts in variants:
            with self.subTest(suite=suite):
                args,obj = self.plan(suite,**opts)
                ids.add(identity(dict(DEFAULT,suite=suite,**opts),obj))
                if suite=="science-smoke":
                    self.assertEqual((args.max_seconds,args.max_space_mib,args.max_jobs),(7200,32,2))
                    self.assertEqual(len(materials(obj)),2)
        self.assertEqual(len(ids),len(variants))

    def test_reject_unsafe_and_inconsistent_orders(self):
        for value in ("../suite","/tmp/file","--help","file.json","page-full\n","../../etc"):
            with self.assertRaises((ValueError,Refused)):
                self.plan(value)
        for text in ('{"out":"f"}','{"out":null}','{"return-file":"f"}','{"resume":true}',
                     '{"seed":1,"seed":2}','{"seed":"--target=chrome"}','{"max-jobs":true}',
                     '{"max-bytes":9,"max-space-mib":1}','{"min-free-mib":-1}','{"wait":"false"}',
                     '{"expect-plan":"bad"}','{"ui-extra":["../../tmp"]}','{"max-jobs":0}'):
            with self.subTest(text=text), self.assertRaises((ValueError,Refused)):
                self.plan("field-sample",options=text)
        for name in ("../core","x,../","core,core","core/../../etc","/root","*","core\n","a//b"):
            with self.assertRaises((ValueError,Refused)):
                assets.groups(name)

    def test_private_options(self):
        public = dict(DEFAULT,action="plan")
        self.assertEqual(settings(public),DEFAULT)
        for kw in (dict(endpoint="label"),dict(suite="private"),dict(action="run"),
                   dict(suite="custom",options='{"definition":{"schema":"sherloq.targeted-run/1"}}')):
            with self.assertRaises(Refused):
                settings({**public,**kw})

    def test_identity_gates(self):
        event = self.root/"event"
        event.write_bytes(pack({"inputs":dict(DEFAULT,action="plan")}))
        env = dict(GITHUB_REPOSITORY="Kinkazma/sherloq-web",GITHUB_ACTOR="Kinkazma",
            GITHUB_REPOSITORY_OWNER="Kinkazma",GITHUB_REF="refs/heads/main",GITHUB_EVENT_NAME="workflow_dispatch",
            GITHUB_RUN_ATTEMPT="1",RUNNER_ENVIRONMENT="github-hosted",RUNNER_ARCH="X64",RUNNER_LABEL="ubuntu-24.04",
            CAMPAIGN_ACTION="prepare",GITHUB_EVENT_PATH=str(event))
        with patch("platform.system",return_value="Linux"), patch("platform.machine",return_value="x86_64"):
            self.assertIsNone(campaign.job(env)[3])
            for key in env.keys()-{"GITHUB_EVENT_PATH"}:
                with self.subTest(key=key),self.assertRaises(Refused):
                    campaign.job(dict(env,**{key:"other"}))
        event.write_bytes(pack({"inputs":dict(DEFAULT,action="run",endpoint="test-campaign",fingerprint="a"*64)}))
        env.update(CAMPAIGN_ACTION="run",RUNNER_ARCH="ARM64",CAMPAIGN_SLOT="m02",RUNNER_LABEL="ubuntu-26.04-arm")
        with patch("platform.system",return_value="Linux"), patch("platform.machine",return_value="aarch64"):
            self.assertEqual(campaign.job(env)[3]["slot"],"m02")
            for key,value in (("RUNNER_LABEL","ubuntu-24.04-arm"),("CAMPAIGN_SLOT","m01"),("RUNNER_ARCH","X64")):
                with self.assertRaises(Refused):
                    campaign.job(dict(env,**{key:value}))

    def test_preview_plan_identity_and_utc(self):
        import contextlib
        from ci import campaign_fleet as fleet
        from lab.calendar import Calendar, instant
        window = {"not-before":"2026-01-01T00:00:00Z","until":"2030-01-02T03:04:05Z"}
        order = dict(DEFAULT,suite="science-smoke",options=pack(window).decode())
        _,obj = compile_order(order,self.root/"work")
        rows=fleet.expand(dict(fleet.DEFAULTS,arch="x64"))
        with contextlib.redirect_stdout(io.StringIO()) as output:
            campaign.preview(rows,order,self.root)
        digest = obj.header["id"]
        program = identity(order,obj)
        self.assertNotEqual(digest,program)
        self.assertIn(f"plan {digest} program {program}",output.getvalue())
        def check(expected):
            options=pack(dict(window,**{"expect-plan":expected})).decode()
            return self.plan(order["suite"],options=options)
        args,accepted=check(digest)
        self.assertEqual(accepted.header,obj.header)
        self.assertEqual(Calendar({"notBefore":args.not_before,"until":args.until}).upper,
                         instant("2030-01-02T04:04:05+01:00"))
        with self.assertRaisesRegex(ValueError,"Unexpected plan"):
            check(program)

    def test_timestamps_are_portable(self):
        from lab.calendar import instant
        target=instant("2027-01-11T10:30:00.100000+00:00")
        for value in ("20270111T103000.1Z","2027-W02-1T10:30:00.1Z","2027-01-11T11:30:00.10+0100"):
            self.assertEqual(instant(value),target)
        for value in ("2027-01-11T10:30:00","2027-01-11T10:30:00+00:65"):
            with self.assertRaises(ValueError):instant(value)

    def test_inline_and_initial_recording_budget(self):
        from ci.campaign_plan import minimum_budget
        from lab.codec import load
        definition=load(ROOT/"suites/science-smoke.json")
        with patch("tempfile.TemporaryDirectory",side_effect=AssertionError):
            _,obj=self.plan("custom",options=pack(dict(definition=definition)).decode())
        self.assertEqual(list(self.root.iterdir()),[])
        minimum=minimum_budget(obj)
        def compile_with(limit):
            return self.plan("custom",options=pack({"definition":definition,"max-bytes":limit}).decode())
        with self.assertRaisesRegex(ValueError,str(minimum)):
            compile_with(minimum-1)
        self.assertEqual(compile_with(minimum)[1].header,obj.header)

    def test_manifest_groups_and_receiver_agreement(self):
        from plans.catalog import inventory
        from ci import campaign_fleet as fleet
        catalog=inventory()
        mini="m2.trufor-mini2p"
        graph=next(m["graphSha256"] for m in catalog["standalone"] if m["operation"]==mini)
        folder="trufor-mini2p/"
        graph_path=folder+"graph/"+graph+".onnx"
        wasm=folder+"ort/ort-wasm-simd-threaded.asyncify.wasm"
        weights=folder+"noiseprint/native.weights.f32"
        pending={graph_path,wasm,weights,"other/model"}
        entries={*pending,folder+"model.json",folder+"noiseprint/native.program.json",
                 folder+"noiseprint/native-manifest.json"}
        features={"core":dict(id="core",dependsOn=[],resources=["other/model"],tasks=[]),
                  mini:dict(id=mini,dependsOn=["core"],resources=[wasm],tasks=[dict(operation=mini)])}
        index=SimpleNamespace(catalog=catalog,available=entries,pending=pending,
            features=features,files={n:{"size":17} for n in entries},
            metadata=lambda name:dict(features=list(features.values())))
        order=dict(DEFAULT,suite="science-planes")
        _,obj=compile_order(order,self.root/"work")
        decision=assets.plan(index,"core",obj)
        self.assertEqual((decision.value,decision.deferred_bytes,decision.unavailable),
                         ("core,trufor-mini2p",51,()))
        self.assertEqual(assets.plan(index,decision.value,obj),decision)
        for suite,flag in (("observer-menu","menu-tool"),("observer-controls","parameter-tool")):
            with self.subTest(suite=suite):
                _,opened=self.plan(suite,options=pack({flag:[mini]}).decode())
                self.assertEqual(assets.plan(index,"core",opened),decision)
        _,manual=self.plan("observer-menu",options='{"menu-tool":["ai.clones.d2prl"]}')
        self.assertEqual(assets.resolve(index,"core",manual),"core")
        with self.assertRaises(ValueError):
            assets.resolve(index,"core,unknown",obj)
        row=fleet.expand(fleet.DEFAULTS)[1]
        private=dict(DEFAULT,suite="private")
        selected=dict(order,assets=decision.value)
        def verify(recipe,**overrides):
            selection=dict(dict(row=row,batch="batch",recipe=recipe,id=identity(recipe,obj)),**overrides)
            return campaign.selected_plan(selection,private,row,"batch",self.root,index)
        self.assertEqual(verify(selected)[1].header["id"],obj.header["id"])
        for bad in (order,dict(selected,assets="core,trufor-mini2p,other"),dict(selected,browser="webkit")):
            with self.assertRaises(Refused):
                verify(bad)
        with self.assertRaises(Refused):
            verify(selected,row=fleet.expand(fleet.DEFAULTS)[0])
        entries.remove(weights)
        pending.remove(weights)
        self.assertEqual(assets.plan(index,"core",obj).unavailable,(weights,))
        with self.assertRaisesRegex(ValueError,"Unavailable"):
            assets.resolve(index,"core",obj)

    def test_panel_actions_select_only_invoked_methods(self):
        from plans.catalog import inventory
        index=SimpleNamespace(catalog=inventory())
        def requests(suite,options):
            _,obj=self.plan(suite,options=pack(options).decode())
            return list(assets._requests(index,obj))
        def configs(suite,options):
            return [r["config"] for r in requests(suite,options)]
        manual=["analysis.clones","analysis.complete","ai.clones.d2prl","tampering.copyMove.sparse"]
        menu={"menu-tool":manual}
        self.assertEqual(configs("observer-menu",menu),[])
        self.assertEqual(configs("observer-menu",{**menu,"follow-result":True}),manual[:-1]+["clone-19"])
        self.assertEqual(configs("observer-clones",{}),["clone-5"])
        self.assertEqual(configs("observer-fields",{"parameter-tool":manual[2:]}),[])
        controls=["m2.dinolizer","m2.dinolizer-mini","m2.trufor-mini2p","composite","jpeg.quality"]
        picked=controls+["various.median"]
        for follow in (False,True):
            menu={"menu-tool":picked}
            if follow:
                menu["follow-result"]=True
            self.assertEqual(configs("observer-menu",menu),picked)
        self.assertEqual(configs("observer-controls",{"parameter-tool":controls+manual[:2]}),controls)
        for field in ("algorithm","psm","language","view","orientationCorrection"):
            with self.subTest(field=field):
                rows=requests("observer-fields",{"field":["various.ocr--"+field]})
                methods=["ppocr-medium"]
                if field in ("algorithm","psm","language"):
                    methods.append("tesseract")
                self.assertEqual([r["params"]["algorithm"] for r in rows],methods)

    def test_ui_batch_prepares_only_panel_and_text_detectors(self):
        from plans.catalog import inventory
        op="inspection.sherloq7c"
        root="unified-engine/vendor/frozen-sherloq7c183/experiments/"
        kernels={root+"target-memory-ringcert-general-kernel.wasm",
                 root+"target-memory-ringcert-kernel.wasm"}
        prep="batch.scientific-preparation"
        panels="resource.forgeryscope-panels"
        resources={"batch/text","panel/detector","runtime/model",
                   "unified-engine/.build/forgeryscope/prepare.wasm"}
        available=kernels|resources|{"panel/other","unified-engine/.build/forgeryscope/sift.wasm"}
        def feature(name,files=(),deps=(),tasks=()):
            return dict(id=name,resources=files,dependsOn=deps,tasks=tasks)
        features={"core":feature("core"),op:feature(op,tasks=[dict(operation=op)]),
                  prep:feature(prep,["batch/text"],[panels]),
                  panels:feature(panels,["panel/detector"],["runtime"]),
                  "runtime":feature("runtime",["runtime/model"])}
        index=SimpleNamespace(catalog=inventory(),available=available,pending=available,
            features=features,files={n:{"size":17} for n in available},
            metadata=lambda name:dict(features=list(features.values())))
        def paths(suite,**opts):
            _,obj=self.plan(suite,**opts)
            return assets.explicit(index,assets.resolve(index,"core",obj))
        for suite in ("observer-batch","observer-batch-export"):
            self.assertEqual(paths(suite),resources|kernels)
        self.assertEqual(paths("observer-batch-resume"),resources)
        self.assertEqual(paths("observer-menu",options='{"menu-tool":["inspection.sherloq7c"]}'),kernels)
        self.assertEqual(paths("observer-clones"),set())
        from plans.catalog import cases
        row=next(r for r in cases() if r["id"]=="ela.classic-eq-sherloq7c-1mp")
        job=SimpleNamespace(row=row,blocked=lambda:False)
        obj=SimpleNamespace(plans={"ela":SimpleNamespace(jobs=[job])})
        def extra():
            return assets.explicit(index,assets.resolve(index,"core",obj))
        self.assertEqual(extra(),kernels)
        job.blocked=lambda:True
        self.assertEqual(extra(),set())
        job.blocked=lambda:False
        job.row=dict(row,params=dict(row["params"],
                     equalization=dict(row["params"]["equalization"],method="histogram")))
        self.assertEqual(extra(),set())
        available.remove("batch/text")
        with self.assertRaisesRegex(ValueError,"batch/text"):
            paths("observer-batch-resume")
        del features[prep]
        with self.assertRaisesRegex(ValueError,prep):
            paths("observer-batch")

    def test_inventory_and_campaign_share_indirect_runtime_files(self):
        from footprint.preflight import requirements
        from plans.catalog import inventory
        from resources.admission import declared
        catalog=inventory()
        names={"m2.cfa","m2.dinolizer","m2.dinolizer-mini"}
        catalog={**catalog,**{key:[v for v in catalog[key] if v["id"] in names]
                             for key in ("tools","batch")}}
        manifest="unified-assets/neural-runtime/manifest.json"
        features=[dict(id="core",dependsOn=[],resources=["shell"],tasks=[]),
                  dict(id="resource.neural-runtime",dependsOn=[],
                       resources=[manifest,"unified-assets/ort/model.wasm"],tasks=[])]
        for name in names:
            features.append(dict(id=name,dependsOn=["core"],resources=["models/"+name+"/weights"],
                                 tasks=[dict(operation=name)]))
        available={n for item in features for n in item["resources"]}
        index=SimpleNamespace(catalog=catalog,available=available,pending=available-{"shell"},
            files={n:{"size":17} for n in available},metadata=lambda name:dict(features=features))
        panels,_=requirements(index)
        self.assertEqual(set(panels),names)
        for name in sorted(names):
            with self.subTest(tool=name):
                _,obj=self.plan("observer-menu",options=pack({"menu-tool":[name]}).decode())
                needed={"models/"+name+"/weights",manifest}
                self.assertEqual(panels[name],needed|{"shell"})
                self.assertEqual(assets.explicit(index,assets.resolve(index,"core",obj)),needed)
                self.assertEqual(declared(index,assets._requests(index,obj))[2]["manifestBytes"],51)
                missing=SimpleNamespace(**{**vars(index),"available":available-{manifest},
                                           "pending":index.pending-{manifest}})
                with self.assertRaisesRegex(ValueError,"manifest.json"):
                    assets.resolve(missing,"core",obj)

    def test_hidden_directory_prefix(self):
        from resources.admission import shared_runtime
        model="unified-engine/.build/forgeryscope/prepare.wasm"
        self.assertIn(model,shared_runtime({"m2.forgeryscope"}))
        self.assertIn("unified-assets/ocr/eng.traineddata",shared_runtime({"analysis.complete"}))
        self.assertIn("individual-assets/quality/model.json",shared_runtime({"jpeg.quality"}))
        for tool in ("m2.cfa","m2.dinolizer","m2.dinolizer-mini"):
            self.assertEqual(list(shared_runtime({tool})),["unified-assets/neural-runtime/manifest.json"])
        self.assertEqual(set(shared_runtime({"composite"})),{
            "composite-engine/vendor/d2prl/ort-wasm-simd-threaded.wasm",
            "composite-engine/vendor/m3-ort/ort-wasm-simd-threaded.asyncify.wasm"})
        self.assertEqual(list(shared_runtime({"clone.patchmatch-zernike",
            "clone.extended-patchmatch-zernike-patchmatch-sift-mirror"})),[])
        self.assertIn("individual-assets/individual-models.json",shared_runtime({"clone.sift"}))
        other="unified-engine/src/other.js"
        labels=assets._cover({model,other},{model})
        self.assertEqual(assets.groups(",".join(labels)),["unified-engine/.build/forgeryscope"])

    def test_pinned_namespace(self):
        self.assertIn("ci/campaign_guest.py",setup())
        with patch("ci.photo_isolation.ISOLATOR","changed"), self.assertRaises(Refused):
            setup()

    def test_input_integrity(self):
        class Source:
            def read(self): return dict(bytes=3)
            def recv(self,n): return b"bad"
        spec = dict(size=3,sha256=hashlib.sha256(b"abc").hexdigest())
        with self.assertRaises(Refused):
            receive_inputs(Source(),{"x":spec},self.root)


if __name__=="__main__":
    unittest.main()
