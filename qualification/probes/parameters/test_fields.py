"""Bound field orders, including two gestures in the same tool. No engine needed."""
from contextlib import redirect_stdout
from copy import deepcopy
from io import StringIO
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from capture import __main__ as collect,matrix,packet,selection
from capture.station import declaration
from lab.codec import Invalid,load,save,sha
from probes import fields,parameters

PCA=["colors.pca--mode","colors.pca--equalization","colors.pca--invert"]
GAMMA="tampering.resampling--fourier.gamma"
OPTIONS=["--field="+k for k in (*PCA,GAMMA)]


def plan(*args):
    return collect.program(collect.arguments(["plan",*args]))


def keys(app):
    return [j.row["params"]["scenario"].removeprefix("parameter-") for j in app.plans["fields"].jobs]


class Fields(unittest.TestCase):
    def setUp(self):
        guard=patch("subprocess.Popen",side_effect=AssertionError("Unexpected product or browser"))
        guard.start()
        self.addCleanup(guard.stop)

    def test_all_pairs_have_unique_jobs_and_original_short_cases(self):
        cases,jpeg=fields.recipes()
        app=plan(fields.SUITE,"--sampling","full")
        self.assertEqual(keys(app),list(cases))
        self.assertEqual((len(cases),len({r["tool"] for r in cases.values()})),(182,35))
        self.assertEqual((app.header["total"],app.steps["fields"]["jobs"],app.plans["fields"].header["total"]),(182,)*3)
        self.assertEqual(app.header["collection"]["instrument"],"isolated-field")
        self.assertEqual(app.header["collection"]["declaration"],sha(declaration(app.plans)))
        jobs=app.plans["fields"].jobs
        self.assertEqual(len({j.id for j in jobs}),len(jobs))
        self.assertEqual(len({j.row["id"] for j in jobs}),len(jobs))
        for key,j in zip(cases,jobs,strict=True):
            req=j.request()
            self.assertEqual(req["params"],dict(cases[key],scenario="parameter-"+key))
            self.assertEqual((req["paramsSha256"],req["inputHashes"]),(sha(req["params"]),[jpeg]))
        for row in parameters.recipes()[0].values():
            self.assertEqual(cases[row["tool"]+"--"+row["field"]],row)
        self.assertEqual(sum("setup" in r for r in cases.values()),39)
        self.assertEqual(cases["detail.wavelets--level"]["setup"],
                         [dict(field="threshold",widget="number",before=0,after=5)])
        self.assertEqual(cases["noise.separation--sigma"]["setup"],
                         [dict(field="mode",widget="select",before=0,after=3)])

    def test_key_order_retained_same_panel_and_nested_field(self):
        app=plan(fields.SUITE,*OPTIONS)
        self.assertEqual(keys(app),PCA+[GAMMA])
        change=app.plans["fields"].jobs[-1].request()["params"]
        self.assertEqual((change["field"],change["after"]),("fourier.gamma",3.8))
        self.assertEqual(change["setup"],[dict(field="stage",widget="select",before="probability",after="fourier")])
        panel=plan(fields.SUITE,"--parameter-tool=colors.pca")
        self.assertEqual(set(keys(panel)),set(PCA+["colors.pca--component"]))
        self.assertEqual(panel.header["total"],4)

    def test_default_draw_interleaves_panels_across_wraparound(self):
        cases,_=fields.recipes()
        for seed in (0,112,1999):
            chosen=[]
            for n in range(92):
                sample=fields.sample(cases,dict(cycle=n,seed=seed),4)
                self.assertEqual(len({cases[k]["tool"] for k in sample}),4)
                chosen.extend(sample)
            self.assertEqual(set(chosen[:182]),set(cases))
            self.assertEqual(chosen[182:],chosen[:-182])
            self.assertEqual(keys(plan(fields.SUITE,"--seed",str(seed))),chosen[:4])
            move=plan(fields.SUITE,"--seed",str(seed),"--stride","3","--cycle","2","--slot","1")
            self.assertEqual(keys(move),chosen[28:32])
        self.assertEqual(keys(plan(fields.SUITE)),keys(plan(fields.SUITE,"--seed","112","--sampling","sample")))

    def test_grid_can_assign_fixed_or_disjoint_gestures(self):
        members=[dict(id=str(n)*32,name=t,target=t) for n,t in enumerate(("chromium","firefox","webkit"),1)]
        grid=dict(schema=matrix.GRID,suite=fields.SUITE,draw="rotate",stations=members,wave="a"*32)
        report,orders=matrix.prepare(grid)
        self.assertEqual(report["requests"],dict(total=12,common=0,distinct=12,multiplicity={"1":12}))
        self.assertEqual(len({k for t,o in orders.items() for k in keys(plan(*matrix.validate(o,o["settings"]["station"])))}),12)
        fixed=dict(grid,draw="same",fieldIds=PCA)
        report,orders=matrix.prepare(fixed)
        self.assertEqual(report["requests"],dict(total=9,common=3,distinct=3,multiplicity={"3":3}))
        for t,o in orders.items():
            self.assertEqual(keys(plan(*matrix.options(o["settings"]))),PCA)
        for override in (dict(parameterCount=1),dict(draw="rotate"),dict(fieldIds=[]),dict(fieldIds=["X"])):
            with self.assertRaises(Invalid):
                matrix.prepare(dict(fixed,**override))

    def test_cli_rejects_bad_options_and_unknown_panel_fields(self):
        for opts in (["--field=colors.pca"],["--field=colors.pca--bad"],[OPTIONS[0]]*2,
                     ["--parameter-count=183"],["--menu-tool=colors.pca"],["--follow-result"],
                     ["--field=colors.pca--mode--after"],["--field=colors.pca--__proto__"],
                     ["--parameter-tool=noise.prnu"]):
            with self.assertRaises(Invalid):
                plan(fields.SUITE,*opts)
        for suite in ("observer-parameters","observer-controls","observer-menu","field-sample"):
            with self.assertRaises(Invalid):
                plan(suite,OPTIONS[0])

    def test_malformed_catalogues_fail_before_a_command_can_be_sent(self):
        doc=load(fields.HERE/"cases.json")
        case=next(c for c in doc["cases"] if c.get("setup"))
        step=case["setup"][0]
        for patch_ in (dict(setup=[]),dict(setup=[step]*2),dict(setup=[dict(step,script="X")]),
                       dict(setup=[dict(step,field=case["field"])]),dict(setup=[dict(step,field="p.constructor.x")]),
                       dict(widget="checkbox",before=0,after=True),dict(widget="number",before=None,after=float("inf")),
                       dict(tool="unknown"),dict(field="bad--name"),dict(experimental=1),dict(before=case["after"])):
            with self.assertRaises(Invalid):
                fields.validated(dict(doc,cases=[dict(case,**patch_)]))
        for omitted in ([dict(tool=case["tool"],field=case["field"],reason="X")],
                        [dict(tool=case["tool"],field="other",reason="")]):
            with self.assertRaises(Invalid):
                fields.validated(dict(doc,cases=[case],omitted=omitted))

    def test_one_replay_preserves_only_the_requested_field_and_setup(self):
        with tempfile.TemporaryDirectory() as work:
            def pending(name,*argv):
                path=Path(work)/name
                out=path.with_suffix(".json.gz")
                with redirect_stdout(StringIO()):
                    self.assertEqual(collect.main(["run",*argv,"--out",str(path),"--return-file",str(out)]),3)
                doc=packet.read(out)
                self.assertEqual(packet.verify(doc)["attempts"],0)
                return doc
            doc=pending("full",fields.SUITE,*OPTIONS,"--not-before","2099-01-01T00:00:00Z")
            requests=doc["stages"]["fields"]["requests"]
            for i,candidate in ((1,False),(3,True)):
                order=selection.prepare(doc,"fields",[requests[i]["id"]],candidate=candidate)
                path=Path(work)/("order-"+str(i)+".json")
                save(path,order)
                with self.assertRaises(Invalid):
                    plan(str(path),OPTIONS[0])
                child=pending("one"+str(i),str(path),*(["--target=firefox"] if candidate else []))
                self.assertEqual(selection.parent(child,doc)["tasks"],1)
                req,=child["stages"]["fields"]["requests"]
                self.assertEqual(req["params"],requests[i]["params"])
                wrong=deepcopy(order)
                wrong["origin"]["tasks"][0]=requests[0]["id"]
                wrong["origin"]["explicit"]=wrong["origin"]["tasks"]
                wrong["sha256"]=selection.digest(wrong)
                save(path,wrong)
                with self.assertRaises(Invalid):
                    plan(str(path))
