"""Rebuild fixed, rotated and targeted parameter commands without opening a browser."""
from contextlib import redirect_stderr, redirect_stdout
from io import StringIO
from pathlib import Path
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from capture import __main__ as collect, matrix, packet, selection
from capture.station import declaration
from lab.codec import ROOT, Invalid, decode, file_sha, load, save, sha
from lab.runtime import Fault, Process
from probes import observed, parameters


SUITE="observer-parameters"
FUTURE="2099-01-01T00:00:00Z"


def tools(app):
    return [j.row["params"]["tool"] for j in app.plans["parameters"].jobs]


class Parameters(unittest.TestCase):
    def setUp(self):
        guard=patch("subprocess.Popen",side_effect=AssertionError("Unexpected product or browser"))
        guard.start()
        self.addCleanup(guard.stop)
        work=tempfile.TemporaryDirectory()
        self.addCleanup(work.cleanup)
        self.root=Path(work.name).resolve()
        self.source=load(parameters.HERE/"cases.json")
        self.deck=[c["tool"] for c in self.source["cases"]]

    def plan(self,*args):
        return collect.program(collect.arguments(["plan",*args]))

    def pending(self,folder,*args):
        root=self.root/folder
        out=self.root/(folder+".json.gz")
        with redirect_stdout(StringIO()) as stream:
            self.assertEqual(collect.main(["run",*args,"--out",str(root),"--return-file",str(out)]),3)
        result=decode(stream.getvalue().encode())
        doc=packet.read(out)
        self.assertEqual(result["attempts"],0)
        self.assertEqual(result["pending"],doc["plan"]["total"])
        self.assertEqual(doc["sha256"],packet.recover(root,expected=result["plan"])["sha256"])
        self.assertFalse(any(e["kind"] in ("start","session") for e in doc["stages"]["parameters"]["events"]))
        return doc

    def test_isolated_profile_binds_each_parameter_and_the_single_jpeg(self):
        app=self.plan(SUITE)
        self.assertEqual(len(self.deck),18)
        self.assertEqual(tools(app),self.deck)
        self.assertEqual(app.header["total"],len(self.deck))
        meta=app.header["collection"]
        self.assertEqual(meta["instrument"],"isolated-parameter")
        self.assertEqual(meta["declaration"],sha(declaration(app.plans)))
        self.assertEqual(meta["uiDraw"]["parameters"],dict(population=18,taken=18,method="all"))
        p=app.plans["parameters"]
        self.assertIsNone(p.header["inputs"])
        files=("parameters/__init__.py","parameters/cases.json","parameters/measure.mjs",
               "parameters/presentation.mjs","parameters/requests.mjs",
               "parameters/worker.mjs","menus/context.mjs","controls/cases.json","controls/prnu.mjs")
        fingerprints={"probes/"+n:file_sha(ROOT/"probes"/n) for n in files}
        base=observed.signature("interface",["menu-"+k for k in self.deck])
        self.assertEqual(p.header["harness"],sha(dict(observer=base,gesture=fingerprints)))
        self.assertEqual(p.header["rowsSha256"],sha([job.row for job in p.jobs]))
        self.assertEqual(p.profile["scenarios"],["parameter-"+k for k in self.deck])
        self.assertEqual(p.profile["limits"]["jobsPerSession"],1)
        self.assertEqual(p.profile["limits"]["contactSeconds"],180)
        for job,control in zip(p.jobs,self.source["cases"],strict=True):
            req=job.request()
            name="parameter-"+control["tool"]
            self.assertIsNone(job.blocked())
            self.assertEqual((req["kind"],req["case"],req["config"],req["operation"]),
                ("interaction","interaction."+name,"ui."+name,"ui."+name))
            self.assertEqual(req["params"],dict(control,scenario=name))
            self.assertNotEqual(control["before"],control["after"])
            self.assertEqual(req["paramsSha256"],sha(req["params"]))
            self.assertEqual(req["id"],sha([p.header["id"],req["case"],None,1]))
            self.assertEqual((req["modes"],req["budget"],req["fixtureSource"]),(["auto"],180,"synthetic"))
            self.assertEqual((req["fixture"],req["sizeMP"],req["jpegComponents"]),("jpeg-edit",1,3))
            self.assertTrue(req["portableControl"])
            self.assertEqual(req["inputHashes"],[self.source["jpegSha256"]])

    def test_cli_preserves_chosen_order_and_declares_real_size_and_admission(self):
        fixed=["noise.blocking","detail.frequency","jpeg.zero"]
        opts=["--parameter-tool="+k for k in fixed]
        with redirect_stdout(StringIO()) as stream:
            self.assertEqual(collect.main(["plan",SUITE,*opts,"--target","webkit","--list"]),0)
        report=decode(stream.getvalue().encode())
        self.assertEqual((report["productCalls"],report["total"]),(0,3))
        self.assertEqual(report["collection"]["uiDraw"]["parameters"]["method"],"fixed")
        self.assertEqual([r["params"]["tool"] for r in report["requests"]["parameters"]],fixed)
        stage,=report["steps"]
        self.assertEqual(stage["target"],"webkit")
        self.assertEqual(stage["bySize"],{"1MP":dict(admissibleInputs=3,selected=3,plannedModes=3)})
        self.assertEqual((stage["maxComputeSeconds"],stage["admission"]["minimumSeconds"]),(540,260))

    def test_cli_refuses_unknown_tools_and_ambiguous_orders(self):
        for args in (["--parameter-count","0"],["--parameter-count","1","--parameter-tool",self.deck[0]]):
            with self.subTest(args=args),redirect_stderr(StringIO()),self.assertRaises(SystemExit):
                self.plan(SUITE,*args)
        for args in (["--parameter-tool","file.similarity"],["--parameter-tool","original"],
                     ["--parameter-tool",self.deck[0]]*2,["--parameter-count","19"],["--target","chrome"],
                     ["--menu-window","2"],["--menu-tool","jpeg.zero"],["--follow-result"],["--ui-count","1"],
                     ["--slot","2","--stride","2"],["--target","firefox","--gpu-launch","enabled"]):
            with self.subTest(args=args),self.assertRaises(Invalid):
                self.plan(SUITE,*args)
        for name in ("observer-menu","field-sample"):
            with self.assertRaises(Invalid):
                self.plan(name,"--parameter-count","1")

    def test_draw_wraps_after_all_tools_and_explicit_lane_overrides_station(self):
        sample=self.plan(SUITE,"--sampling","sample")
        self.assertEqual(sample.header["collection"]["uiDraw"]["parameters"],
                         dict(population=18,taken=4,method="draw"))
        draw=["--parameter-count","4","--seed","112"]
        cycles=[tools(self.plan(SUITE,*draw,"--cycle",str(n))) for n in range(5)]
        self.assertEqual(cycles[0],tools(sample))
        stream=sum(cycles,[])
        self.assertEqual((set(stream[:18]),stream[18:]),(set(self.deck),stream[:2]))
        station="5"*32
        automatic=self.plan(SUITE,*draw,"--station",station,"--cycle","2")
        lane=int(sha(["station",station])[:12],16)+2
        self.assertEqual(automatic.header["collection"]["uiDraw"]["position"],lane)
        self.assertEqual(tools(automatic),[stream[(lane*4+i)%18] for i in range(4)])
        explicit=self.plan(SUITE,*draw,"--station",station,"--slot","1","--stride","3","--cycle","1")
        self.assertEqual(explicit.header["collection"]["uiDraw"]["position"],4)
        self.assertEqual(tools(explicit),cycles[4])

    def test_matrix_common_or_rotating_draws_and_reconstructed_order(self):
        stations=[dict(name=t,id=str(i)*32,target=t) for i,t in enumerate(("chromium","firefox","webkit"),1)]
        grid=dict(schema=matrix.GRID,suite=SUITE,draw="same",parameterCount=6,stations=stations,wave="a"*32)
        report,common=matrix.prepare(grid)
        self.assertEqual(report["requests"],dict(total=18,common=6,distinct=6,multiplicity={"3":6}))
        self.assertEqual(report["requests"],report["admissibleInputs"])
        order=common["webkit"]
        self.assertIn("--parameter-count=6",matrix.validate(order,"3"*32,order["sha256"]))
        for count in (True,0,"6",None,6.0):
            with self.subTest(count=count),self.assertRaises(Invalid):
                matrix.options(dict(order["settings"],parameterCount=count))
        changed=dict(order,settings=dict(order["settings"],parameterCount=5))
        changed["sha256"]=selection.digest(changed)
        with self.assertRaises(Invalid):
            matrix.validate(changed,"3"*32)
        waves=[]
        for cycle in range(3):
            details,orders=matrix.prepare(dict(grid,draw="rotate",cycle=cycle))
            self.assertEqual(details["requests"],dict(total=18,common=0,distinct=18,multiplicity={"1":18}))
            self.assertEqual([o["settings"]["slot"] for o in orders.values()],[(i+cycle)%3 for i in range(3)])
            waves.extend(tools(self.plan(*matrix.options(orders["webkit"]["settings"]))))
        self.assertEqual(set(waves),set(self.deck))

    def test_pending_order_strict_and_candidate_replays_keep_selected_requests(self):
        src=self.pending("origin",SUITE,"--parameter-count","4","--cycle","3","--not-before",FUTURE)
        part=src["stages"]["parameters"]
        selected=part["requests"][1::2]
        for candidate in (False,True):
            order=selection.prepare(src,"parameters",[r["id"] for r in reversed(selected)],candidate=candidate)
            path=self.root/("candidate.json" if candidate else "strict.json")
            save(path,order)
            for args in (["--parameter-count","2"],["--parameter-tool",self.deck[0]],
                         ["--cycle","1"],["--seed","112"],["--sampling","sample"]):
                with self.subTest(args=args,candidate=candidate),self.assertRaises(Invalid):
                    self.plan(str(path),*args)
            override=["--target","firefox","--not-before","2099-02-01T00:00:00Z"]
            if not candidate:
                for args in (override,["--target","firefox"]):
                    with self.assertRaises(Invalid):
                        self.plan(str(path),*args)
            doc=self.pending(path.stem,str(path),*(override if candidate else []))
            check=selection.parent(doc,src)
            self.assertEqual((check["candidate"],check["tasks"],check["explicit"]),(candidate,2,2))
            step=doc["stages"]["parameters"]
            profile=step["manifest"]["plan"]["profile"]
            self.assertEqual(profile["target"],"firefox" if candidate else "chromium")
            self.assertEqual(profile["limits"]["jobsPerSession"],1)
            self.assertEqual([selection.key(r) for r in step["requests"]],[selection.key(r) for r in selected])
            self.assertNotIn("uiDraw",doc["plan"]["collection"])
            with patch.object(parameters,"signature",return_value="f"*64):
                if candidate:
                    self.assertEqual(self.plan(str(path)).header["total"],2)
                else:
                    with self.assertRaises(Invalid):
                        self.plan(str(path))
            cases,jpeg=parameters.recipes()
            control=cases[selected[0]["params"]["tool"]]
            control["before"],control["after"]=control["after"],control["before"]
            with patch.object(parameters,"recipes",return_value=(cases,jpeg)),self.assertRaises(Invalid):
                self.plan(str(path))
            with patch.object(parameters,"recipes",return_value=(parameters.recipes()[0],"0"*64)),self.assertRaises(Invalid):
                self.plan(str(path))

    def test_wire_command_has_no_supplied_control_and_close_refusal_preserves_observation(self):
        app=self.plan(SUITE,"--parameter-tool","detail.frequency")
        spec=app.plans["parameters"]
        row=spec.jobs[0].row
        token="d"*32
        instrument=parameters.Instrument.__new__(parameters.Instrument)
        instrument.bind(SimpleNamespace(plan=spec))
        scenario=row["params"]["scenario"]
        with patch.object(Process,"send") as send:
            instrument.send(dict(attempt=token,modes=["auto"],row=row),None)
            send.assert_called_once_with(dict(type="witness",attempt=token,requested="auto",interaction=scenario),None)
        first=instrument.receive(None)
        self.assertEqual(first["detail"]["phase"],"instrument")
        answer=dict(schema="sherloq.panel-gesture/1",scenario=scenario,status="failed",step="after",
                    reason="wait",sourceSha256=self.source["jpegSha256"])
        frame=dict(type="observed",attempt=token,guard=dict(closed=False),answer=answer)
        with patch.object(Process,"receive",return_value=frame):
            output=instrument.receive(None)["result"]
        self.assertEqual(output["inputs"],row["inputHashes"])
        mode,=output["results"]
        self.assertEqual(mode["witness"]["measurement"],answer)
        self.assertEqual(mode["error"],dict(code="wait",phase="after"))
        with patch.object(Process,"close"),self.assertRaises(Fault) as stopped:
            instrument.close()
        self.assertEqual(stopped.exception.code,"resource-close-refused")

    def test_launcher_passes_only_isolated_instrument_settings(self):
        for target in ("chromium","webkit","firefox"):
            extra=["--gpu-launch","enabled"] if target=="chromium" else []
            app=self.plan(SUITE,"--parameter-count","1","--target",target,*extra)
            state=SimpleNamespace(plan=app.plans["parameters"],path=self.root)
            with patch.object(parameters,"Instrument") as worker:
                with app.launch(state,target,None,gpu_launch=state.plan.profile.get("gpuLaunch")) as process:
                    self.assertEqual(worker.call_args.args[0],["node","probes/parameters/worker.mjs",target])
                    env=worker.call_args.kwargs["env"]
                    self.assertEqual((env["SHERLOQ_OBSERVE_UI"],env["SHERLOQ_PARAMETER"]),("1","1"))
                    self.assertNotIn("SHERLOQ_INPUTS",env)
                    self.assertNotIn("SHERLOQ_OBSERVE_DOWNLOAD",env)
                    self.assertEqual(env.get("SHERLOQ_LAUNCH_GPU"),"enabled" if target=="chromium" else None)
                    tmp=Path(env["TMPDIR"])
                    self.assertEqual(tmp.parent,self.root)
                    self.assertTrue(tmp.is_dir())
                    process.bind.assert_called_once_with(state)
                process.close.assert_called_once_with()
                self.assertFalse(tmp.exists())
