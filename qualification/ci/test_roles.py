"""Exercise native CI roles locally without opening image data or starting a browser."""
from copy import deepcopy
from pathlib import Path
import unittest
from unittest.mock import Mock, patch

from bench import read_profile
from ci import artifacts as ci, restore, roles
from ci.collect import Execution, admitted
from lab.codec import Invalid, encode, sha
from lab.journal import State
from lab.plan import compile_plan
from lab.report import snapshot, verify
from lab.runtime import Fault
from lab.supervisor import Coordinator
from tests.support import Factory, FakeClock, answer, cases, inventory, make, ready


def native_plan():
    return compile_plan(read_profile(roles.PHOTOS), input_path=roles.inputs(roles.PHOTOS),
                        source=sha("protocol-tests"), catalog=cases(), inventory=inventory())


def native_reply(job, number):
    row = job["row"]
    def change(result):
        result["results"][0]["outputs"][0].update(width=row["native"][0], height=row["native"][1])
    return [(.01, answer(job, fingerprint=row["inputHashes"][0], changes=change))]


class NativeReceipts(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.plan = native_plan()
        cls.matrix, cls.shards = ci.assignments(cls.plan)
        cls.run_id = Execution("321", 1, roles.PHOTOS)

    def simulate(self, index, *, steps=native_reply, cap=0):
        clock = FakeClock()
        def initialize(n):
            return [(.01, ready(inputs=self.plan.header["inputs"], platform="not-for-sharing"))]
        factory = Factory(clock, steps=steps, initialization=initialize)
        jobs, scope = self.plan.shard(index, 4)
        state = State(Path("unused"), self.plan, scope, jobs, clock=clock.wall)
        state.stream = Mock()
        state.stream.write.side_effect = len
        runner = Coordinator(state, inventory(), launch=factory, clock=clock, max_jobs=cap)
        with patch("lab.journal.os.fsync"), patch.object(runner, "_disk_ok", return_value=True):
            code = runner.run()
        doc = snapshot(state)
        self.assertEqual(verify(doc)["exitCode"], code)
        return doc

    def part(self, i, **options):
        return ci.project(self.simulate(i, **options), self.plan, self.run_id, (i, 4))

    def test_exact_native_population_and_budget(self):
        self.assertEqual(self.shards, [(i,4) for i in range(1,5)])
        self.assertEqual([x["reservedSeconds"] for x in self.matrix["include"]],[538]*4)
        self.assertEqual(set(roles.labels(self.plan).values()),
                         {f"{op}-{i}" for op in ("file.digest","file.hex") for i in range(1,5)})
        for shard in self.shards:
            jobs,_ = self.plan.shard(*shard)
            self.assertEqual({j.row["config"] for j in jobs},set(roles.NATIVE))
            self.assertEqual(len({j.row["sample"] for j in jobs}),1)

    def test_plan_rejects_another_manifest_even_when_all_eight_jobs_are_present(self):
        with patch.object(roles,"PACK","0"*64), self.assertRaises(Invalid):
            roles.inputs(roles.PHOTOS)
        for modify in (lambda p:p.header.update(inputs="0"*64),
                       lambda p:p.jobs[3].row.update(sample="unknown"),
                       lambda p:p.jobs[2].row.update(inputHashes=["0"*64]),
                       lambda p:p.jobs[4].row.update(native=[1000,1000]),
                       lambda p:p.jobs.pop()):
            plan=deepcopy(self.plan)
            modify(plan)
            with self.assertRaises(Invalid):
                ci.assignments(plan)
        with self.assertRaises(Invalid):
            Execution("321",1,"photos")

    def test_projection_omits_sample_identifiers_and_every_digest_of_an_image(self):
        doc=self.simulate(1)
        doc["extra"]="not-for-sharing"
        doc.pop("sha256")
        doc["sha256"]=sha(doc)
        part=ci.project(doc,self.plan,self.run_id,(1,4))
        self.assertEqual(part["summary"]["accepted"],2)
        self.assertEqual(part["schema"],ci.PHOTO_SHARD)
        payload=encode(part).decode()
        self.assertNotIn("not-for-sharing",payload)
        _,samples=roles.pack()
        for sample in samples:
            for token in (sample["id"],sample["files"][0]["path"],sample["files"][0]["sha256"]):
                self.assertFalse(token in payload)
        self.assertNotIn(self.plan.header["inputs"],payload)
        self.assertNotIn("native",payload)
        self.assertEqual(ci.verify_part(part,self.plan,self.run_id,(1,4)),part)

    def test_complete_native_decision_including_failure_or_partial(self):
        valid=[self.part(i) for i in range(1,5)]
        bundle=ci.combine(valid,self.plan,self.run_id)
        self.assertEqual(bundle["schema"],ci.PHOTO_BUNDLE)
        self.assertEqual(bundle["summary"],dict(selected=8,pending=0,accepted=8,exitCode=0))
        self.assertLess(len(encode(bundle)),16*1024)
        def fail(job,n):
            return [(.01,Fault("HARNESS_ERROR","CPU_UNDISCLOSED","not-for-sharing"))]
        failed=self.part(1,steps=fail)
        self.assertFalse("not-for-sharing" in encode(failed).decode())
        self.assertEqual({r["errorFamily"] for r in failed["cases"]},{"CPU"})
        def wrong(job,n):
            msgs=native_reply(job,n)
            msgs[0][1]["failures"]=[dict(kind="request")]
            return msgs
        for first,expected in [(failed,1),(self.part(1,steps=wrong),2),(self.part(1,cap=1),3)]:
            report=ci.combine([first,*valid[1:]],self.plan,self.run_id)
            self.assertEqual(report["summary"]["exitCode"],expected)
            self.assertEqual(report["receipts"][1:],valid[1:])

    def test_cross_role_swaps_and_resealed_extra_fields_are_rejected(self):
        doc=self.simulate(1)
        wrong=Execution("321",1)
        self.assertNotEqual(wrong.artifact(1),self.run_id.artifact(1))
        with self.assertRaises(Invalid):
            admitted(doc,self.plan,(1,4),execution=wrong)
        with self.assertRaises(Invalid):
            ci.project(doc,self.plan,wrong,(1,4))
        with self.assertRaises(Invalid):
            ci.project(doc,make(profile=read_profile("smoke")),wrong,(1,2))
        part=self.part(1)
        for mutate in (lambda p:p.update(schema=ci.SHARD),lambda p:p["cases"][0].update(sample="unknown"),
                       lambda p:p["cases"][1].update(case="arbitrary")):
            copy=deepcopy(part)
            mutate(copy)
            copy.pop("sha256")
            with self.assertRaises(Invalid):
                ci.verify_part(ci.seal(copy),self.plan,self.run_id,(1,4))
        with self.assertRaises(Invalid):
            ci.verify_part(part,self.plan,self.run_id,(2,4))

    def test_subset_uses_the_measured_native_trace_and_only_product_files(self):
        full=restore.selection((1,1),roles.PHOTOS)
        parts=[restore.selection(shard,roles.PHOTOS) for shard in self.shards]
        self.assertEqual(set.union(*(s.names for s in parts)),full.names)
        patterns=restore.patterns(full)
        self.assertTrue(all(path.startswith(("/web/","/web-assets/")) for path in patterns))
        self.assertFalse(any("photos/" in item for item in patterns))
        self.assertTrue(all(len(item.jobs)==2 for item in parts))

    def test_native_cli_gathers_only_closed_receipts_and_matches_the_local_collection(self):
        from ci import collect
        requested=["--profile", roles.PHOTOS, "--run-id", "321", "--attempt", "1"]
        private,public=Path("detailed").absolute(),Path("closed").absolute()
        per_shard={};briefs={};listing={private:[],public:[]}
        output=public.parent/"photos-light.json"
        def stage(path,docs):
            listing[path.parent].append(path)
            listing[path]=list(docs)
        for i in range(1,5):
            name=self.run_id.artifact(i)
            doc=self.simulate(i)
            cases={private/name/"diagnostic.json":doc,
                   private/name/"receipt.json":self.run_id.receipt(self.plan.fingerprint,doc,i,4)}
            stage(private/name,cases)
            per_shard.update(cases)
            stage(public/name,[public/name/"receipt.json"])
        original_stat=Path.stat
        def fake_stat(path,*args,**kwargs):
            return Mock(st_size=32) if path in per_shard else original_stat(path,*args,**kwargs)
        with patch.object(Path,"iterdir",lambda p:iter(listing[p])), \
                patch.object(Path,"is_symlink",return_value=False),patch.object(Path,"is_file",return_value=True),\
                patch.object(Path,"stat",fake_stat), patch.object(collect,"load",side_effect=per_shard.__getitem__):
            detailed=collect.collect(private,self.plan,self.matrix,self.run_id)
        self.assertEqual(verify(detailed)["accepted"],8)
        with patch.object(ci,"compile_plan",return_value=self.plan),patch.object(ci,"emit"),\
                patch.object(ci,"_write_new",side_effect=briefs.__setitem__),\
                patch.object(ci,"read_artifact",side_effect=briefs.__getitem__),\
                patch.object(ci,"regular") as regular,patch.object(ci,"load",side_effect=lambda p:per_shard.get(p,{})),\
                patch.object(Path,"iterdir",lambda p:iter(listing[p])),\
                patch.object(Path,"exists",lambda p:p in briefs):
            regular.return_value.st_size=32
            for i in range(1,5):
                name=self.run_id.artifact(i)
                path=str(public/name/"receipt.json")
                scope=[*requested,"--shard",f"{i}/4"]
                self.assertEqual(ci.main(["project","--profile",roles.PHOTOS,str(private/name/"diagnostic.json"),
                                          "--out",path,*scope[2:]]),0)
                self.assertEqual(ci.main(["check",path,*scope]),0)
            self.assertEqual(ci.main(["gather",str(public),"--out",str(output),
                                      "--matrix",encode(self.matrix).decode(),*requested]),0)
            self.assertEqual(ci.main(["check",str(output),*requested]),0)
            self.assertEqual([p["sourceReceiptSha256"] for p in briefs[output]["receipts"]],
                             detailed["ci"]["receiptSha256"])
            self.assertEqual(briefs[output]["summary"],
                             {key:detailed["summary"][key] for key in ("selected","accepted","pending","exitCode")})

