from copy import deepcopy
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from bench import read_profile
from lab.codec import Invalid,ROOT,load,sha
from lab.experiments import options
from lab.suite import prepare,execute
from ledger.sweep import audit, build
from tests.support import Factory,FakeClock
from tests.test_experiment_ledger import pair

A,B="a"*32,"b"*32


class Complement(unittest.TestCase):
    def setUp(self):
        clean=TemporaryDirectory(dir=ROOT/"tests")
        self.addCleanup(clean.cleanup)
        self.tmp=Path(clean.name)
        mask=patch("subprocess.Popen",side_effect=AssertionError)
        mask.start()
        self.addCleanup(mask.stop)

    def test_pca_all_pairs_together_no_duplicates(self):
        doc=build(read_profile("pca"),[A,B])
        self.assertEqual((doc["summary"]["tasks"],doc["summary"]["pcaPairs"]),(19,9))
        labels=[]
        for lane in doc["lanes"]:
            header,plans=prepare(lane["suite"])
            self.assertEqual(header["id"],lane["plan"])
            for p in plans.values():
                self.assertLessEqual(len(p.jobs),6)
                self.assertTrue(all(j.row.get("pcaPair") for j in p.jobs if j.row["kind"]!="studio"))
                self.assertEqual(p.profile["rotation"]["station"],lane["destination"])
                labels.extend(j.row["id"] for j in p.jobs)
        self.assertEqual(len(set(labels)),19)

    def test_ela_and_pca_finite_budget(self):
        doc=build(read_profile("rotation"),[A,B])
        counts=doc["summary"]
        self.assertEqual((counts["tasks"],counts["plannedMembers"],counts["deferredMembers"]),(80,82,5))
        self.assertEqual(counts["active"],2)
        groups={family["family"]:family for family in doc["families"]}
        self.assertEqual(groups["clones"]["members"],["clone-19"])
        self.assertEqual(groups["trufor"]["batches"],1)
        self.assertEqual((groups["ela"]["batches"],groups["ela"]["assigned"]),(9,49))
        full=build(read_profile("rotation"),[A,B],all_clones=True)["summary"]
        self.assertEqual((full["tasks"],full["plannedMembers"],full["deferredMembers"]),(85,87,0))

    def test_preserve_fixed_scope_and_time(self):
        spec=read_profile("ela-draw")
        spec["schedule"]=read_profile("night")["schedule"]
        doc=build(spec,[A,B])
        self.assertEqual(doc["summary"]["plannedMembers"],4)
        self.assertEqual(doc["summary"]["active"],2)
        self.assertEqual([lane["tasks"] for lane in doc["lanes"]],[2,2])
        raw=doc["lanes"][0]["suite"]["steps"][0]["profile"]
        self.assertEqual(raw["schedule"],spec["schedule"])
        self.assertEqual({name for lane in doc["lanes"] for step in lane["suite"]["steps"]
                          for name in step["profile"]["rotation"]["picks"]["ela"]},{"jpeg","jxl","energy","biomes"})
        maps=build(read_profile("maps"),[A,B])
        self.assertIsNone(maps["lanes"][1]["suite"])

    def test_complete_scope_on_each_size(self):
        spec=read_profile("pca")
        spec["select"]["sizes"]=[1,10,30]
        doc=build(options(spec,take=["pca=5"]),[A,B])
        self.assertEqual(doc["summary"]["tasks"],57)
        self.assertEqual(doc["summary"]["pcaPairs"],27)
        self.assertEqual(len(doc["families"]),3)
        for lane in doc["lanes"]:
            for step in lane["suite"]["steps"]:
                self.assertLessEqual(len(step["profile"]["rotation"]["picks"]["pca"]),5)

    def test_incompatible_inputs_are_not_silently_removed(self):
        for spec in (read_profile("coverage"), options(read_profile("pca"),take=["pca=1"]),
                     options(read_profile("rotation"),slot=2),dict(read_profile("pca"),repeat=2)):
            with self.assertRaises(Invalid):
                build(spec)
        with self.assertRaises(Invalid):
            build(read_profile("pca"),[A,A])

    def test_many_small_groups_stay_on_the_same_logical_station(self):
        spec=options(read_profile("rotation"),take=["ela=1"])
        spec["select"]["sizes"]=[1,10,30]
        doc=build(spec,[A])
        self.assertEqual([x["steps"] for x in doc["lanes"]],[64,64,19])
        self.assertEqual(doc["summary"]["tasks"],240)
        report=audit(doc,[])["summary"]
        self.assertEqual((report["missingDestinations"],report["missingSuites"]),(1,3))

    def _fixture(self):
        return build(options(read_profile("pca"),picks=["pca=distance-0,distance-0-eq,distance-1,distance-1-eq"],
                             seed=1),[A,B])

    def _documents(self,manifest,fail=False):
        for index,lane in enumerate(manifest["lanes"]):
            if not lane["suite"]:
                continue
            root=self.tmp/lane["id"]
            header,plans=prepare(lane["suite"])
            clock=FakeClock()
            execute(root,header,plans,clock=clock,launch=Factory(clock,steps=lambda j,i:pair(j,i,fail and index==0)))
            yield load(root/"suite.json")

    def test_missing_destinations_and_conflicting_replays(self):
        manifest=self._fixture()
        self.assertEqual(audit(manifest,[])["summary"]["exitCode"],3)
        reports=list(self._documents(manifest))
        missing=audit(manifest,reports[:1])["summary"]
        self.assertEqual((missing["missingDestinations"],missing["byStatus"]["ABSENT"]),(1,2))
        self.assertEqual(audit(manifest,reports+reports)["summary"]["membersAccepted"],4)
        other=deepcopy(manifest)
        other["lanes"][0]["tasks"]+=1
        with self.assertRaises(Invalid):
            audit(other,reports)
        with self.assertRaises(Invalid):
            audit(build(read_profile("pca"),[A,B]),reports)

    def test_archive_survives_driver_patch_but_rejects_relabelled_suites(self):
        manifest=self._fixture()
        reports=list(self._documents(manifest))
        original=audit(manifest,reports)
        with patch("lab.plan.source_signature",return_value="f"*64), \
                patch("ledger.sweep.source_signature",return_value="f"*64):
            self.assertEqual(audit(manifest,reports),original)
            current=self._fixture()
            self.assertNotEqual(current["lanes"][0]["plan"],manifest["lanes"][0]["plan"])
            with self.assertRaises(Invalid):
                audit(current,reports)
            modified=deepcopy(manifest)
            modified["harness"]="f"*64
            modified["sha256"]=sha({k:v for k,v in modified.items() if k!="sha256"})
            with self.assertRaises(Invalid):
                audit(modified,reports)
            modified=deepcopy(manifest)
            modified["lanes"][0]["suite"]["steps"][0]["profile"]["limits"]["caseSeconds"]=60
            modified["sha256"]=sha({k:v for k,v in modified.items() if k!="sha256"})
            with self.assertRaises(Invalid):
                audit(modified,reports)

    def test_pair_failure_survives_member_success(self):
        manifest=self._fixture()
        value=audit(manifest,list(self._documents(manifest,fail=True)))
        self.assertEqual(value["summary"]["membersAccepted"],4)
        self.assertEqual(value["pcaPairs"]["statuses"],{"FAILED_NUMERICAL":1,"PASSED":1})
        self.assertEqual(value["summary"]["exitCode"],2)
