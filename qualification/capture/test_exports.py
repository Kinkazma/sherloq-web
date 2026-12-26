"""Exercise rotation and actual admission before opening a page. No browser needed."""
from collections import Counter
import unittest
from unittest.mock import patch

from lab.codec import Invalid
from lab.experiments import ARCHIVE_TOOLS
from .__main__ import arguments,program
from .receive import _output_flags


def plan(*argv):
    return program(arguments(["plan",*argv]))


def interface(obj):
    return [j.row["params"]["scenario"] for p in obj.plans.values() for j in p.jobs
            if j.row["id"].startswith("interaction.")]


def archives(obj):
    return [j.row["params"] for p in obj.plans.values() for j in p.jobs if j.row.get("kind")=="archive"]


class Draws(unittest.TestCase):
    def test_explicit_follow_can_only_target_local_tools_and_carries_draw(self):
        self.assertEqual(_output_flags({"witness":{"measurement":{"issue":"not-an-object"}}}),{"error"})
        data=dict(schema="sherloq.menu-panel/1",follow=dict(stop="deadline",hasReport=False,hasResult=False,clicked=True))
        self.assertEqual(_output_flags({"witness":{"measurement":data}}),{"panel-deadline","panel-click","panel-no-result"})
        sample=plan("observer-menu","--follow-result","--sampling","sample")
        self.assertEqual(sample.header["collection"]["uiDraw"]["menu"],
                         dict(population=65,taken=6,method="draw",followResult=True))
        self.assertEqual(len(interface(sample)),6)
        self.assertTrue(all(k.startswith("panel-") for k in interface(sample)))
        self.assertEqual(interface(sample),interface(plan("observer-menu","--follow-result","--sampling","sample")))
        direct=plan("observer-menu","--follow-result","--menu-tool","detail.wavelets")
        self.assertEqual(interface(direct),["panel-detail.wavelets"])
        self.assertIn("panel-detail.wavelets",interface(plan("field-sample","--menu-tool","detail.wavelets","--follow-result")))
        for args in (["page-sample"],["field-sample"],["observer-download"],
                     ["observer-menu","--menu-tool","file.similarity"],["observer-menu","--menu-tool","original"]):
            with self.assertRaises(Invalid):
                plan(*args,"--follow-result")

    def setUp(self):
        guard=patch("subprocess.Popen",side_effect=AssertionError("No subprocess in dry run"))
        guard.start()
        self.addCleanup(guard.stop)

    def test_isolated_default_and_balanced_pair_draws(self):
        for opts,count in [([],1),(["--exports","both","--export-tools","2"],2)]:
            selected=[]
            for i in range(5):
                args=["page-sample","--slot",str(i),"--stride","5",*opts]
                first=plan(*args)
                item,=archives(first)
                self.assertEqual(item["scenario"],"both" if opts else "isolated")
                self.assertEqual(len(set(item["members"])),count)
                selected.extend(item["members"])
                self.assertEqual(first.header["id"],plan(*args).header["id"])
            self.assertEqual(Counter(selected),Counter({k:count for k in ARCHIVE_TOOLS}))

    def test_grouped_and_sampled_stages_and_suppression(self):
        sample=plan("page-full","--sampling","sample")
        self.assertNotIn("ensemble",sample.plans)
        self.assertEqual([len(s["members"]) for s in archives(sample)],[1,1,1])
        full=plan("page-full","--sampling","sample","--exports","full")
        self.assertEqual([v["scenario"] for v in archives(full)],["both"]*3+["combined"])
        self.assertTrue(all("members" not in o for o in archives(full)))
        some=plan("page-exports","--exports","grouped","--export-tools","4")
        self.assertEqual([(v["scenario"],len(v["members"])) for v in archives(some)],[("grouped",4)]*3)
        none=plan("field-sample","--exports","none")
        self.assertEqual(archives(none),[])
        self.assertNotIn("exports-ui",interface(none))
        self.assertIn("session-ui",interface(none))

    def test_rotation_of_optional_ui_traversals(self):
        all_ui=interface(plan("field-sample"))
        self.assertNotIn("download-",''.join(all_ui))
        self.assertEqual(len(all_ui),len(set(all_ui)))
        draws=[]
        for turn in range(3):
            selected=interface(plan("field-sample","--ui-count","4","--cycle",str(turn)))
            self.assertEqual(len(selected),4)
            draws.extend(selected)
        self.assertCountEqual(draws,all_ui)
        self.assertNotIn("exports-ui",interface(plan("field-full","--ui-count","3","--exports","none")))

    def test_only_one_isolated_download_per_invocation(self):
        trial=plan("observer-download")
        self.assertEqual(trial.plans["enregistrement"].profile["limits"]["attempts"],1)
        draws=[interface(plan("observer-download","--slot",str(i),"--stride","5")) for i in range(5)]
        self.assertCountEqual(draws,[["download-"+s] for s in ("quick","image","bits","report","tabs")])
        self.assertEqual(interface(plan("observer-download","--download-kind","tabs")),["download-tabs"])
        for args in (["page-sample","--ui-count","1"],["field-sample","--ui-count","13"],
                     ["field-sample","--exports","none","--ui-count","12"],
                     ["observer-download","--stride","2"],["observer-download","--exports","none"],
                     ["observer-download","--sampling","full"],["page-exports","--exports","none"],
                     ["page-sample","--download-kind","bits"],["page-sample","--exports","none","--export-tools","2"]):
            with self.subTest(args=args), self.assertRaises(Invalid):
                plan(*args)

    def test_interrupted_download_cannot_redispatch_after_restart(self):
        from probes.observed.driver import Instrument
        from lab.runtime import Fault
        from types import SimpleNamespace
        unit=Instrument.__new__(Instrument)
        unit.journal=SimpleNamespace(history={"one":[{"status":"INTERRUPTED"}]})
        with self.assertRaises(Fault) as error:
            unit.send(dict(row=dict(kind="interaction",params={"scenario":"download-quick"}),
                           modes=["auto"],attempt="b"*32),lambda:30)
        self.assertEqual(error.exception.code,"download-already-attempted")

    def test_ui_events_describe_the_panel_without_guessing_the_calculation(self):
        panel=dict(schema="sherloq.menu-panel/1",state="close-pending",
                   facts=[dict(step="closed",values=dict(dialog="dismissed"))])
        doc=dict(witness=dict(measurement=panel))
        self.assertEqual(_output_flags(doc),{"menu-close-pending","close-dialog-dismissed"})
        panel.update(facts=[],state="preparing")
        self.assertEqual(_output_flags(doc),{"menu-preparing"})
        panel.update(state="no-input")
        self.assertEqual(_output_flags(doc),{"menu-no-input"})
        panel.update(state="panel-error")
        self.assertEqual(_output_flags(doc),{"menu-panel-error","error"})
        panel.update(state="/local/name")
        self.assertFalse(_output_flags(doc))

    def test_draw_has_a_verifiable_position_even_for_a_single_download(self):
        trial=plan("observer-download","--slot","1","--stride","5","--cycle","3")
        drawn=trial.header["collection"]["uiDraw"]
        self.assertEqual(drawn,dict(seed=112,slot=1,stride=5,cycle=3,position=16,
                         download=dict(population=5,method="draw",taken=1)))
        fixed=plan("observer-download","--download-kind",interface(trial)[0].split("-",1)[1])
        self.assertEqual(interface(trial),interface(fixed))
        self.assertEqual(fixed.header["collection"]["uiDraw"]["download"]["method"],"fixed")
        self.assertNotEqual(trial.header["id"],fixed.header["id"])

    def test_real_menu_commands_have_distinct_cases_and_no_download_privilege(self):
        from plans.catalog import inventory
        available=["menu-"+k["id"] for k in inventory()["tools"]]
        self.assertEqual(len(available),67)
        self.assertEqual(interface(plan("observer-menu")),available)
        self.assertEqual(len(interface(plan("observer-menu","--sampling","sample"))),6)
        turns=[interface(plan("observer-menu","--menu-count","13","--slot",str(n),"--stride","6"))
               for n in range(6)]
        rotated=[case for turn in turns for case in turn]
        self.assertEqual(len(rotated),78)
        self.assertCountEqual(rotated[:67],available)
        self.assertEqual(rotated[67:],rotated[:11])
        self.assertFalse(any(case.startswith('download-') for turn in turns for case in turn))
        chosen=plan("observer-menu","--menu-tool","detail.echo","--menu-tool","tampering.copyMove.sparse")
        self.assertEqual(interface(chosen),["menu-detail.echo","menu-tampering.copyMove.sparse"])
        self.assertEqual(chosen.header["collection"]["uiDraw"]["menu"]["method"],"fixed")
        for args in (["page-sample","--menu-count","2"],["observer-menu","--menu-count","68"],
                     ["observer-menu","--menu-tool","../x"],["observer-download","--menu-tool","original"],
                     ["observer-menu","--menu-tool","original","--menu-tool","original"],
                     ["observer-menu","--download-kind","quick"]):
            with self.subTest(args=args), self.assertRaises(Invalid):
                plan(*args)

    def test_menu_rotation_is_independent_of_exports_and_main_ui(self):
        from capture import matrix
        settings=["--slot","1","--stride","3","--cycle","2","--seed","904"]
        mixed=plan("field-sample","--ui-count","3","--exports","none","--menu-count","7",*settings)
        ui=interface(plan("field-sample","--ui-count","3","--exports","none",*settings))
        menus=interface(plan("observer-menu","--menu-count","7",*settings))
        self.assertEqual(interface(mixed),ui+menus)
        self.assertFalse(archives(mixed))
        orders=dict(schema=matrix.GRID,draw="rotate",suite="observer-menu",menuCount=13,
                    stations=[dict(id=str(n)*32,name="sample"+str(n),target="chromium") for n in range(5)])
        report,_=matrix.prepare(orders)
        self.assertEqual(report["requests"],dict(total=65,distinct=65,common=0,multiplicity={"1":65}))
        fixed={k:v for k,v in orders.items() if k!="menuCount"}
        fixed.update(draw="same",suite="page-gestures")
        self.assertEqual(matrix.prepare(fixed)[0]["requests"]["common"],6)

    def test_optional_panels_rotate_with_existing_interface_without_forcing_downloads(self):
        opts=["--ui-extra","comparison","--ui-extra","clones"]
        normal=interface(plan("field-sample"))
        full=plan("field-sample",*opts)
        self.assertEqual(full.header["collection"]["uiDraw"]["interface"],
                         dict(population=14,taken=14,extras=["comparison","clones"],method="all"))
        self.assertEqual(interface(full),normal+["comparison-pair","clone-controls"])
        self.assertFalse(any(name.startswith("download-") for name in interface(full)))
        turns=[interface(plan("field-sample",*opts,"--ui-count","7","--slot",str(n),"--stride","2"))
               for n in range(2)]
        self.assertCountEqual([v for turn in turns for v in turn],interface(full))
        clean=interface(plan("field-sample",*opts,"--exports","none","--ui-count","13"))
        self.assertCountEqual(clean,[v for v in interface(full) if v!="exports-ui"])
        for arg in (["page-sample",*opts],["observer-menu",*opts],["field-sample",*opts,*opts]):
            with self.subTest(arg=arg),self.assertRaises(Invalid):
                plan(*arg)

    def test_issued_controls_are_bound_to_plan_without_injecting_commands(self):
        from . import matrix
        grid=dict(schema=matrix.GRID,draw="same",suite="observer-comparison",
                  stations=[dict(id=str(n)*32,name="lab"+str(n),target=k)
                            for n,k in enumerate(("chromium","firefox"))])
        for suite in ("observer-comparison","observer-clones"):
            manifest,orders=matrix.prepare(dict(grid,suite=suite))
            self.assertEqual(manifest["requests"]["common"],1)
            for entry in orders.values():
                matrix.validate(entry,entry["settings"]["station"])
        extended=dict(grid,suite="field-sample",uiExtras=["comparison","clones"],uiCount=4)
        _,orders=matrix.prepare(extended)
        self.assertEqual(orders["lab0"]["settings"]["uiExtras"],extended["uiExtras"])
        for other in (dict(grid,draw="rotate"),dict(grid,uiExtras=["clones"]),
                      dict(extended,uiExtras=["../other"]),dict(extended,uiExtras=["clones"]*2),
                      dict(extended,uiExtras=True)):
            with self.subTest(other=other),self.assertRaises(Invalid):
                matrix.prepare(other)

    def test_completed_collection_keeps_missing_actions_and_independent_shutdown(self):
        x=dict(schema="sherloq.clone-controls/1",status="finished",facts=[
            dict(step="iterations-unavailable",values=dict(pending=True)),
            dict(step="close-unavailable",values=dict(bound=True))])
        journal=dict(witness=dict(measurement=x,guard={"closed":True}))
        self.assertEqual(_output_flags(journal),{"ui-close-unconfirmed","ui-control-unavailable"})
        x.update(schema="sherloq.comparison-pair/1",facts=[
            dict(step="normal",values=dict(signal="error",hasResult=False)),
            dict(step="ssim",values=dict(signal="deadline",hasResult=False)),
            dict(step="closed",values=dict(closed=False))])
        self.assertEqual(_output_flags(journal),{"ui-close-unconfirmed","ui-deadline","ui-no-result",
                                                 "ui-report-error","error"})

    def test_occupied_destination_is_not_a_failed_deletion(self):
        x=dict(delivered=False,received=False,error="destination",remaining=1,key="tabs")
        data=dict(witness=dict(measurement=dict(transfer=x)))
        self.assertEqual(_output_flags(data),{"export-error","error","destination-refused"})
        x.update(remaining=None)
        self.assertEqual(_output_flags(data),{"export-error","error","destination-refused"})
        x.update(attempts=1,remaining=1)
        self.assertEqual(_output_flags(data),{"export-error","error","cleanup-error"})
        x.update(received=True,deleted=False,remaining=0)
        self.assertEqual(_output_flags(data),{"export-error","error","cleanup-error"})

    def test_shelf_and_download_are_independent_signals(self):
        transfer=dict(deleted=False,remaining=1,delivered=False,received=True,error="browser-write",key="image")
        measurement=dict(transfer=transfer,facts=[dict(step="image",values=dict(sha256="0"*64,bytes=100))])
        data=dict(witness=dict(measurement=measurement))
        self.assertEqual(_output_flags(data),{"export-error","error","cleanup-error"})
        transfer.update(delivered=True,deleted=True,remaining=0,error=None,bytes=100,diskBytes=100,sha256="1"*64)
        self.assertEqual(_output_flags(data),{"difference","download-difference"})
        transfer.update(sha256="0"*64)
        self.assertFalse(_output_flags(data))
