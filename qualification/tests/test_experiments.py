"""Rotation is a reproducible design, never a claim of independent samples."""
from copy import deepcopy
import unittest
from unittest.mock import patch

from bench import main,read_profile
from lab.codec import Invalid
from lab.experiments import (GRADIENTS,VIEWS,choose,choices_for,options,pca_order,selection)
from lab.suite import prepare,preview,read_suite
from plans import catalog
from plans.coverage import assessability
from tests.support import make,cases


def plan(profile,**args):
    return make(options(read_profile(profile),**args))


class Experiments(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.index={(r['config'],r['variant'],r['sizeMP']):r for r in cases() if r['kind']=='analysis'}

    def test_partial_pca_is_balanced_and_all_nineteen_are_reachable(self):
        for seed in range(32):
            opt=dict(seed=seed,sampling="sample",cycle=0,take={},picks={})
            deck=pca_order(opt)
            self.assertEqual(len(set(deck)),19)
            cover=set()
            for slot in range(19):
                current=choose("pca",deck,dict(opt,slot=slot))
                self.assertEqual(len(set(current)),6)
                if slot<4:
                    cover.update(current)
                two=[x for x in current if x!="3d"]
                self.assertEqual({x.split("-")[0] for x in two},{"project","crossprod","distance"})
                self.assertEqual({x.split("-")[1] for x in two},{"0","1","2"})
                self.assertEqual({x.endswith("-eq") for x in two},{False,True})
            self.assertEqual(cover,set(deck))

    def test_complete_pairs_stay_on_one_shard_and_report_nine_relations(self):
        current=plan("pca",sampling="full")
        self.assertEqual(len(current.jobs),19)
        scope=assessability(current,current.jobs)
        self.assertEqual(scope["pcaPairs"],9)
        self.assertEqual(scope["byIndividualOracle"],{"property":18,"studio":1})
        for i in range(1,11):
            for jobs in current.split(i):
                self.assertTrue(all(sum(k.affinity()==j.affinity() for k in jobs)==2
                                for j in jobs if j.row.get("pcaPair")))
        with self.assertRaises(Invalid):
            current.split(11)
        partial=plan("pca",picks=["pca=distance-0-eq,distance-0,crossprod-1"])
        self.assertEqual(sum(bool(j.row.get("pcaPair")) for j in partial.jobs),2)

    def test_ten_and_thirty_megapixel_decks(self):
        raw=read_profile("rotation")
        raw["select"]["sizes"]=[1,10,30]
        current=make(options(raw,sampling="full"))
        self.assertEqual(len(current.jobs),255)
        report=selection(current,current.jobs)
        self.assertEqual(report["plannedMembers"],261)
        self.assertTrue(all(len(item["selection"])==item["population"] for item in report["groups"]))
        self.assertEqual(len({j.id for j in current.jobs}),255)
        self.assertTrue(all(j.row["sizeMP"] in [1,10,30] for j in current.jobs))

    def test_one_true_low_bit_and_one_inference_for_three_views(self):
        full=plan("rotation",sampling="full")
        bit=[j for j in full.jobs if j.row["experiment"]["family"]=="last-bit"]
        self.assertEqual(len(bit),1)
        self.assertEqual((bit[0].row["operation"],bit[0].row["params"]),("ela.bitrate",{"removed":1}))
        v=[j.row for j in full.jobs if j.row["experiment"]["family"]=="trufor"]
        self.assertEqual(len(v),1)
        self.assertEqual(v[0]["params"]["views"],list(VIEWS))
        self.assertEqual({plan("maps",slot=i).jobs[0].row["params"]["views"][0] for i in range(3)},set(VIEWS))

    def test_ela_strata_and_all_sample_sizes(self):
        opt=plan("rotation").profile["rotation"]
        choices=choices_for("ela",1,self.index,opt)
        self.assertEqual(len(choices),49)
        strata={v["stratum"] for v in choices.values()}
        self.assertEqual(len(strata),5)
        for n in range(1,50):
            for slot in (0,1,7,29):
                current=choose("ela",choices,dict(opt,take={"ela":n},slot=slot))
                self.assertEqual(len(set(current)),n)
                if n>=5:
                    self.assertEqual({choices[k]["stratum"] for k in current},strata)
        self.assertEqual(set.union(*(set(choose("ela",choices,dict(opt,slot=t))) for t in range(49))),set(choices))
        self.assertEqual(len(plan("ela-draw",sampling="full").jobs),49)
        self.assertEqual([j.row["experiment"]["members"][0] for j in plan("ela-draw").jobs],
                         ["jpeg","jxl","energy","biomes"])

    def test_repeated_draw_and_station_identity(self):
        a,b="1"*32,"2"*32
        first=plan("rotation",station=a)
        self.assertEqual(first.fingerprint,plan("rotation",station=a).fingerprint)
        self.assertNotEqual(first.fingerprint,plan("rotation",station=b).fingerprint)
        self.assertEqual([j.row for j in plan("pca",station=a,slot=1).jobs],
                         [j.row for j in plan("pca",slot=0,cycle=1).jobs])
        self.assertNotEqual([j.row["id"] for j in plan("pca",slot=0).jobs],
                            [j.row["id"] for j in plan("pca",slot=1).jobs])
        raw=read_profile("rotation")
        fixed=deepcopy(raw)
        options(raw,slot=0,take=["pca=2"])
        self.assertEqual(raw,fixed)

    def test_gradient_and_export_layout_identity(self):
        draws=[plan("archive",slot=i) for i in range(9)]
        self.assertEqual({j.row["params"]["gradient"] for p in draws for j in p.jobs},set(GRADIENTS))
        for p in draws:
            self.assertEqual(len({j.row["params"]["gradient"] for j in p.jobs}),1)
            tools=list(catalog.resource_tasks([j.row for j in p.jobs]))
            self.assertEqual(len(tools),5)
            self.assertEqual(tools[3]["params"]["method"],p.jobs[0].row["params"]["gradient"])
            self.assertEqual((tools[4]["operation"],tools[4]["params"]),("ela.bitrate",{"removed":1}))
        combined=plan("archive",gradient="sobel",archive_mode="combined")
        self.assertEqual(len(combined.jobs),1)
        self.assertEqual(combined.jobs[0].row["sizeMP"],41)
        self.assertEqual(combined.jobs[0].row["params"]["sizes"],[1,10,30])
        self.assertNotEqual(plan("archive",gradient="sobel").fingerprint,plan("archive",gradient="farid").fingerprint)

    def test_one_combined_clone_does_not_count_six_preset_tests(self):
        p=plan("rotation")
        clones=[j.row for j in p.jobs if j.row["experiment"]["family"]=="clones"]
        self.assertEqual(len(clones),1)
        self.assertEqual(clones[0]["config"],"clone-19")
        self.assertTrue(clones[0]["params"]["flip"])
        self.assertEqual(clones[0]["experiment"]["members"],["clone-19"])
        self.assertEqual(clones[0]["experiment"]["population"],6)

    def test_rotate_all_registered_sets_without_hiding_resource_gaps(self):
        p=plan("coverage",per_configuration=1)
        self.assertEqual(len(p.jobs),321)
        self.assertTrue(any(j.blocked() for j in p.jobs))
        all_jobs=plan("coverage",per_configuration=1,sampling="full").jobs
        self.assertEqual(len(all_jobs),957)
        tools=("m2.dinolizer","m2.dinolizer-mini")
        expected={f"{tool}-{variant}-{size}mp":None if variant=="default" else ("RESOURCE_MISSING","sample-required")
                  for tool in tools for variant in ("default","intact") for size in (1,10,30)}
        self.assertEqual({j.row["id"]:j.blocked() for j in all_jobs if j.row["config"] in tools},expected)
        self.assertCountEqual([(j.row["config"],j.row["sizeMP"]) for j in p.jobs if j.row["config"] in tools],
                              [(tool,size) for tool in tools for size in (1,10,30)])
        self.assertEqual({j.row["id"] for j in all_jobs},{r["id"] for r in cases()})
        self.assertEqual(len({j.row["id"] for j in p.jobs}),len(p.jobs))
        self.assertNotEqual(p.fingerprint,plan("coverage",per_configuration=1,cycle=1).fingerprint)

    def test_invalid_draws_do_not_silently_change_the_workload(self):
        for name,invalid in (("pca",dict(seed=True)),("pca",dict(slot=-1)),("pca",dict(station="machine.local")),
                ("pca",dict(take=["pca=20"])),("pca",dict(take=["pca=0"])),("pca",dict(gradient="sobel")),
                ("rotation",dict(picks=["ela=jpeg,jpeg"])),("pca",dict(picks=["ela=jpeg"])),
                ("pca",dict(picks=["pca=3d"],take=["pca=2"])),("pca",dict(take=["pca=3"],sampling="full")),
                ("pca",dict(per_configuration=1)),("archive",dict(gradient="magic")),("photos",dict(cycle=1)),
                ("coverage",dict(seed=3)),("night",dict(per_configuration=2)),
                ("maps",dict(picks=["trufor=imaginary"])),("pca",dict(take=["pca=3","pca=2"]))):
            with self.subTest(name=name,value=invalid),self.assertRaises(Invalid):
                plan(name,**invalid)

    def test_roundtrip_normalized_profiles_and_suite_draws(self):
        for name in ("pca","rotation","studio","experimental","archive","archive-combined","ela-draw","maps"):
            p=plan(name,cycle=1)
            self.assertEqual(make(p.profile).fingerprint,p.fingerprint)
        suite=read_suite("exercises")
        h,plans=prepare(suite,positions={"slot":1})
        self.assertNotEqual(h["id"],prepare(suite,positions={"slot":2})[0]["id"])
        self.assertEqual(plans["base"].fingerprint,prepare(suite)[1]["base"].fingerprint)
        self.assertEqual(h["total"],24)
        self.assertEqual(preview(h,plans)["steps"][1]["experiments"]["position"],1)
        with self.assertRaises(Invalid):
            prepare(read_suite("pilot"),positions={"slot":1})

    def test_cli_previews_only(self):
        for args,n in ((["pca","--take","pca=5"],5),(["rotation","--sampling","full"],85),
                       (["coverage","--per-configuration","1"],321)):
            with patch("subprocess.Popen",side_effect=AssertionError),patch("bench.emit") as output:
                self.assertEqual(main(["plan",*args]),0)
            d=output.call_args.args[0]
            self.assertEqual(d["experiments"]["plannedTasks"],n)
            self.assertEqual(d["experiments"]["productOperationsExecuted"],0)
