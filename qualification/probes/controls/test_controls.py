"""Verify the second set of UI commands in memory. No product, photo or browser access."""
import unittest
from unittest.mock import patch

from capture import __main__ as collect, matrix, packet, selection
from capture.station import declaration
from lab.codec import ROOT, Invalid, load, sha


SUITE="observer-controls"
TOOLS=set("""
    ai.generation.bfree ai.generation.community-forensics ai.generation.dda
    ai.generation.gapl ai.generation.prl ai.generation.spai
    ai.localization.adaifl ai.localization.focal ai.text.doctamper
    analysis.clones analysis.complete composite jpeg.comprint jpeg.quality
    m2.catnet m2.rita m2.splicebuster m2.trufor-mini2p noise.prnu
    m2.dinolizer m2.dinolizer-mini
""".split())


def plan(*options):
    return collect.program(collect.arguments(["plan",*options]))


def tools(app):
    return [j.row["params"]["tool"] for j in app.plans["controls"].jobs]


def pending(app):
    # A legitimate handout before the first session, with the original requested order.
    stages={name:dict(manifest=dict(plan=entry["plan"],shard=entry["shard"]),
                      requests=entry["requests"],opened=False,events=[],unfinishedLine=None)
            for name,entry in declaration(app.plans).items()}
    for data in stages.values():
        data["head"]=sha(data["manifest"])
    return packet.seal(dict(schema=packet.FORMAT,campaign="c"*32,plan=app.header,stages=stages))


def replay(order,*options):
    with patch.object(collect.suite,"read_suite",return_value=order):
        return plan("targeted.json",*options)


class Controls(unittest.TestCase):
    def setUp(self):
        guard=patch("subprocess.Popen",side_effect=AssertionError("Unexpected product or browser"))
        guard.start()
        self.addCleanup(guard.stop)

    def test_isolated_programmes_are_disjoint_and_only_prnu_requests_attachments(self):
        app=plan(SUITE)
        self.assertEqual(app.header["id"],plan(SUITE,"--sampling","full").header["id"])
        previous=plan("observer-parameters","--sampling","full").plans["parameters"]
        self.assertEqual((app.header["total"],len(previous.jobs)),(21,18))
        self.assertEqual(set(tools(app)),TOOLS)
        self.assertTrue(TOOLS.isdisjoint(j.row["params"]["tool"] for j in previous.jobs))
        self.assertEqual(app.header["collection"]["instrument"],"isolated-control")
        self.assertEqual(app.header["collection"]["declaration"],sha(declaration(app.plans)))
        step=app.plans["controls"]
        # A shared driver signs both families. Their distinct plans bind the selected commands.
        self.assertNotEqual(step.header["id"],previous.header["id"])
        self.assertNotEqual(step.header["rowsSha256"],previous.header["rowsSha256"])
        self.assertEqual(step.profile["limits"]["jobsPerSession"],1)
        self.assertEqual(step.profile["scenarios"],["parameter-"+k for k in tools(app)])
        self.assertIsNone(step.header["inputs"])
        jpeg=load(ROOT/"probes/parameters/cases.json")["jpegSha256"]
        sources={s["path"]:s["sha256"] for s in load(ROOT/"photos/sources.json")["files"]}
        controls={r["tool"]:r for r in load(ROOT/"probes/controls/cases.json")["cases"]}
        for job in step.jobs:
            req=job.request()
            params=req["params"]
            scenario="parameter-"+params["tool"]
            self.assertEqual((req["case"],params["scenario"]),("interaction."+scenario,scenario))
            self.assertEqual(params,dict(controls[params["tool"]],scenario=scenario))
            self.assertEqual(req["paramsSha256"],sha(params))
            self.assertEqual((req["modes"],req["fixture"],req["sizeMP"],req["inputHashes"]),
                             (["auto"],"jpeg-edit",1,[jpeg]))
            if params["tool"]=="noise.prnu":
                self.assertEqual(params["attachments"],[sources["chelsea.png"],sources["coffee.png"]])
            else:
                self.assertNotIn("attachments",params)

    def test_two_dinolizer_layers_follow_the_original_nineteen_controls(self):
        pair=["m2.dinolizer","m2.dinolizer-mini"]
        self.assertEqual(tools(plan(SUITE))[-2:],pair)
        app=plan(SUITE,"--gpu-launch","enabled",*["--parameter-tool="+k for k in reversed(pair)])
        self.assertEqual(tools(app),pair[::-1])
        for job in app.plans["controls"].jobs:
            spec=job.request()["params"]
            self.assertEqual((spec["field"],spec["widget"],spec["before"],spec["after"]),
                             ("tool-layer","layer","current","alternative"))
            self.assertEqual(job.modes,("auto",))
        self.assertEqual(app.plans["controls"].profile["gpuLaunch"],"enabled")

    def test_fixed_order_and_closed_tool_lists(self):
        chosen=["noise.prnu","m2.trufor-mini2p","analysis.clones"]
        fixed=plan(SUITE,*["--parameter-tool="+name for name in chosen])
        self.assertEqual(tools(fixed),chosen)
        self.assertEqual(fixed.header["collection"]["uiDraw"]["parameters"]["method"],"fixed")
        for tool in ("m2.trufor","m2.trufor-mini","detail.frequency","file.similarity","unknown"):
            with self.subTest(tool=tool),self.assertRaises(Invalid):
                plan(SUITE,"--parameter-tool",tool)
        with self.assertRaises(Invalid):
            plan("observer-parameters","--parameter-tool","noise.prnu")
        for options in (["--parameter-tool","noise.prnu"]*2,["--parameter-count","22"],
                        ["--menu-window","2"],["--menu-tool","jpeg.quality"],["--follow-result"]):
            with self.subTest(options=options),self.assertRaises(Invalid):
                plan(SUITE,*options)

    def test_four_case_draw_repeats_only_after_all_twenty_one_tools(self):
        sample=plan(SUITE,"--sampling","sample")
        self.assertEqual(sample.header["collection"]["uiDraw"]["parameters"],
                         dict(population=21,taken=4,method="draw"))
        opts=["--parameter-count","4","--seed","112"]
        stream=[tool for i in range(6) for tool in tools(plan(SUITE,*opts,"--cycle",str(i)))]
        self.assertEqual(tools(sample),stream[:4])
        self.assertEqual((set(stream[:21]),stream[21:]),(TOOLS,stream[:3]))
        lane=plan(SUITE,*opts,"--cycle","1","--slot","1","--stride","3","--station","f"*32)
        self.assertEqual(lane.header["collection"]["uiDraw"]["position"],4)
        self.assertEqual(tools(lane),stream[16:20])

    def test_matrix_reports_the_single_overlap_of_two_eleven_case_draws(self):
        spec=dict(schema=matrix.GRID,suite=SUITE,parameterCount=11,draw="rotate",wave="e"*32,
                  stations=[dict(id="1"*32,name="a",target="chromium"),dict(id="2"*32,name="b",target="webkit")])
        report,orders=matrix.prepare(spec)
        self.assertEqual(report["requests"],dict(total=22,distinct=21,common=1,multiplicity={"1":20,"2":1}))
        for order in orders.values():
            opts=matrix.validate(order,order["settings"]["station"],order["sha256"])
            self.assertIn("--parameter-count=11",opts)
        common,_=matrix.prepare(dict(spec,draw="same"))
        self.assertEqual(common["requests"],dict(total=22,distinct=11,common=11,multiplicity={"2":11}))

    def test_targeted_prnu_preserves_the_ordered_pair_even_for_a_changed_browser(self):
        doc=pending(plan(SUITE,"--parameter-tool","jpeg.quality","--parameter-tool","noise.prnu",
                         "--not-before","2099-01-01T00:00:00Z"))
        req=doc["stages"]["controls"]["requests"][1]
        for candidate in (False,True):
            order=selection.prepare(doc,"controls",[req["id"]],candidate=candidate)
            target=replay(order,*(["--target","firefox"] if candidate else []))
            self.assertEqual(tools(target),["noise.prnu"])
            self.assertNotIn("uiDraw",target.header["collection"])
            self.assertEqual(selection.parent(pending(target),doc)["candidate"],candidate)
            self.assertEqual(target.plans["controls"].jobs[0].request()["params"],req["params"])
            for opts in (["--cycle","1"],["--parameter-count","1"],["--parameter-tool","noise.prnu"]):
                with self.assertRaises(Invalid):
                    replay(order,*opts)
            swapped=dict(req["params"],attachments=req["params"]["attachments"][::-1])
            changed=dict(req,params=swapped,paramsSha256=sha(swapped))
            altered=dict(order,signatures=[selection.key(changed,candidate)])
            altered["sha256"]=selection.digest(altered)
            with self.assertRaises(Invalid):
                replay(altered)
