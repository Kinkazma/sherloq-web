"""Synthetic closed receipts, no browser, network or product execution."""
from contextlib import redirect_stdout
from copy import deepcopy
from io import StringIO
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from ci import carry
from ci import artifacts as ci
from ci.collect import Execution
from ci.disk_verdict import attach, verdict
from lab.codec import Invalid, decode, encode, load, save, sha


def reseal(doc):
    return ci.seal({k: v for k,v in doc.items() if k != "sha256"})


def part(plan, run, shard, status="PASSED"):
    returned = run.receipt(plan.fingerprint, {"sha256":sha([run.attempt, shard, status])}, *shard)
    passing = ("PASSED", "cpu", "PASSED", "NONE")
    other = ("PENDING", "unmeasured", "NOT_ASSESSED", "NONE") if status == "PENDING" else (
        status, "cpu", "PASSED", "NONE")
    return ci.receipt(plan, run, shard, [passing,other], "matches-trace", False, returned["sha256"]), returned


class Carry(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.plan = carry._plan("photos-light")
        cls.matrix, cls.shards = ci.assignments(cls.plan)
        cls.missing = cls.shards[-1]
        cls.original = Execution("777", 3, "photos-light")
        cls.next_run = Execution("777", 4, "photos-light")

    def setUp(self):
        guard = patch("subprocess.Popen", side_effect=AssertionError)
        guard.start()
        self.addCleanup(guard.stop)
        self.held = [part(self.plan,self.original,s)[0] for s in self.shards[:-1]]
        self.reply, self.proof = part(self.plan,self.next_run,self.missing)

    def grant(self):
        return carry.prepare(self.plan, self.original, self.missing, self.matrix, self.held)

    def close(self):
        grant = self.grant()
        return carry.finish(self.plan, grant, grant["sha256"], self.reply, self.proof)

    def test_each_position_and_both_profiles_leave_strict_collection_unchanged(self):
        for role in ("smoke", "photos-light"):
            plan = carry._plan(role)
            matrix, shards = ci.assignments(plan)
            before, after = Execution("777",1,role), Execution("777",2,role)
            parts = [part(plan,before,s)[0] for s in shards]
            untouched = encode(parts)
            for i, missing in enumerate(shards):
                prior = parts[:i] + parts[i+1:]
                grant = carry.prepare(plan,before,missing,matrix,prior)
                reply, proof = part(plan,after,missing)
                result = carry.finish(plan,grant,grant["sha256"],reply,proof)
                self.assertEqual(grant["assignment"], matrix["include"][i])
                self.assertEqual(result["summary"]["accepted"],len(plan.jobs))
                self.assertEqual(result["origins"][i]["attempt"],2)
                self.assertEqual([o["receipt"] for o in result["origins"] if o["attempt"]==1],
                                 [p["sha256"] for p in prior])
                with self.assertRaises(Invalid):
                    ci.combine(parts[:i] + [reply] + parts[i+1:],plan,before)
                self.assertEqual(untouched, encode(parts))

    def test_known_failure_pending_and_new_failure_remain_visible(self):
        for status, code in (("FAILED_NUMERICAL",2), ("PENDING",3)):
            self.held[1] = part(self.plan,self.original,self.shards[1],status)[0]
            result = self.close()
            self.assertEqual(result["summary"]["accepted"],7)
            self.assertEqual(result["summary"]["exitCode"],code)
            self.assertEqual(result["origins"][1]["exitCode"],code)
        self.held[1] = part(self.plan,self.original,self.shards[1])[0]
        self.reply,self.proof = part(self.plan,self.next_run,self.missing,"FAILED_FUNCTIONAL")
        self.assertEqual(self.close()["summary"]["exitCode"],2)

    def test_no_retry_of_existing_result_no_duplicate_or_unassigned_proof(self):
        failed = part(self.plan,self.original,self.missing,"FAILED_NUMERICAL")[0]
        for bad in (self.held+[failed], self.held[1:], self.held[::-1], self.held[1:]+[failed]):
            with self.assertRaises(Invalid):
                carry.prepare(self.plan,self.original,self.missing,self.matrix,bad)
        self.held[0] = reseal(dict(self.held[0],sourceReceiptSha256=self.reply["sourceReceiptSha256"]))
        with self.assertRaisesRegex(Invalid,"Duplicate proof"):
            self.close()

    def test_reject_foreign_late_or_renumbered_returns(self):
        grant = self.grant()
        for run in (self.original, Execution("777",5,"photos-light"), Execution("888",4,"photos-light")):
            with self.assertRaises(Invalid):
                carry.finish(self.plan,grant,grant["sha256"],*part(self.plan,run,self.missing))
        delayed, old = part(self.plan,self.original,self.missing)
        relabelled = reseal(dict(delayed,attempt=self.next_run.attempt))
        for proof in (old,self.proof,reseal(dict(old,attempt=self.next_run.attempt))):
            with self.assertRaisesRegex(Invalid,"proof mismatch"):
                carry.finish(self.plan,grant,grant["sha256"],relabelled,proof)
        with self.assertRaisesRegex(Invalid,"Wrong grant"):
            carry.finish(self.plan,grant,sha("other"),self.reply,self.proof)

    def test_disk_incident_is_independent_of_compute_and_mixing_refused(self):
        ok = verdict("checkout","run","within-model")
        self.held = [attach(p,ok) for p in self.held]
        with self.assertRaisesRegex(Invalid,"Mixed disk"):
            self.close()
        local = attach(self.reply,verdict("local-links","released","within-model"))
        with self.assertRaisesRegex(Invalid,"Mixed disk"):
            g = self.grant()
            carry.finish(self.plan,g,g["sha256"],local,self.proof)
        self.reply = attach(self.reply,verdict("checkout","run","over-budget"))
        result = self.close()
        self.assertEqual((result["computeExitCode"],result["diskIncidents"]),(0,[4]))
        self.assertEqual(result["summary"]["exitCode"],1)
        self.held[1] = attach(part(self.plan,self.original,self.shards[1],"FAILED_NUMERICAL")[0],
                              verdict("checkout","install","missing"))
        result = self.close()
        self.assertEqual((result["computeExitCode"],result["diskIncidents"]),(2,[2,4]))
        self.assertEqual(result["summary"]["exitCode"],1)

    def test_reseal_cannot_change_assigned_product_scope_or_history(self):
        for key in ("product","requirements","requests","matrix","harness","plan"):
            grant = reseal(dict(self.grant(), **{key:sha("different")}))
            with self.assertRaises(Invalid):
                carry.finish(self.plan,grant,grant["sha256"],self.reply,self.proof)
        bad = deepcopy(self.matrix)
        bad["include"][0]["seconds"] += 1
        with self.assertRaises(Invalid):
            carry.prepare(self.plan,self.original,self.missing,bad,self.held)
        original = self.grant()
        grant = deepcopy(original)
        grant["carried"][0]["cases"][0]["extra"] = "private"
        grant["carried"][0] = reseal(grant["carried"][0])
        grant = reseal(grant)
        with self.assertRaises(Invalid):
            carry.finish(self.plan,grant,grant["sha256"],self.reply,self.proof)

    def setup_tree(self):
        folder = TemporaryDirectory(dir=Path(__file__).parent)
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name).resolve()
        self.state = self.root / "state"
        self.before = self.root / "initial"
        self.after = self.root / "return"
        for p in self.held:
            save(self.before / self.original.artifact(p["shard"][0]) / "receipt.json",p)
        save(self.after / self.next_run.artifact(4) / "receipt.json",self.reply)
        save(self.root / "proof.json",self.proof)
        save(self.root / "matrix.json",self.matrix)
        self.start = ["prepare", self.before, "--matrix", self.root / "matrix.json", "--profile", "photos-light",
                      "--run-id", "777", "--attempt", "3", "--shard", "4/4", "--out", self.state]
        self.end = ["finish", self.state, self.after, "--proof", self.root / "proof.json",
                    "--grant", self.grant()["sha256"]]

    def invoke(self, args, expected=0):
        out = StringIO()
        with redirect_stdout(out):
            self.assertEqual(carry.main(list(map(str,args))), expected)
        return decode(out.getvalue())

    def test_cli_sealed_result_cannot_be_overwritten(self):
        self.setup_tree()
        opened = self.invoke(self.start)
        self.assertEqual(opened,self.invoke(["check",self.state],3))
        with self.assertRaises(Invalid):
            self.invoke(self.end[:-1] + [sha("stale")])
        self.assertFalse((self.state / "result.json").exists())
        result = self.invoke(self.end)
        self.assertEqual(self.invoke(["check",self.state]),result)
        self.assertNotIn(self.proof["diagnosticSha256"].encode(),encode(result))
        before = (self.state / "result.json").read_bytes()
        with self.assertRaises(Invalid):
            self.invoke(self.end)
        self.assertEqual((self.state / "result.json").read_bytes(),before)
        doc = load(self.state / "result.json")
        doc["origins"][3]["attempt"] = 3
        save(self.state / "result.json",reseal(doc))
        with self.assertRaises(Invalid):
            self.invoke(["check",self.state])

    def test_interrupted_publication_preserves_previous_proof_and_requires_same_runner(self):
        self.setup_tree()
        grant = self.invoke(self.start)
        with patch.object(carry, "_write_new", side_effect=OSError("interruption")), self.assertRaises(OSError):
            self.invoke(self.end)
        with patch.object(carry, "_plan", return_value=carry._plan("photos-light",sha("different"))), \
                self.assertRaises(Invalid):
            self.invoke(self.end)
        self.assertEqual(grant,self.invoke(["check",self.state],3))
        self.assertEqual(self.invoke(self.end)["summary"]["accepted"],8)

    def test_outage_either_side_of_publication_cannot_poison_state(self):
        import os
        self.setup_tree()
        grant=self.invoke(self.start)
        # Emulate process death without creating a real orphan or affecting
        # other temporary directories. The test owns the full outer folder.
        original=carry.tempfile.TemporaryDirectory
        orphans=[]
        class Keep:
            def __init__(inner,**kwargs):
                inner.d=original(**kwargs)
                orphans.append(inner.d)
                self.addCleanup(inner.d.cleanup)
            def __enter__(inner):
                return inner.d.name
            def __exit__(inner,*a):
                pass
        real=os.link
        for published in (False,True):
            def link(a,b):
                if Path(b).parent==self.state:
                    if published:
                        real(a,b)
                    raise OSError("power loss")
                real(a,b)
            with patch.object(carry.tempfile,"TemporaryDirectory",Keep),patch.object(os,"link",link),self.assertRaises(OSError):
                self.invoke(self.end)
            self.assertTrue(all(not Path(d.name).is_relative_to(self.state) for d in orphans))
            summary=self.invoke(["check",self.state],0 if published else 3)
            if not published:
                self.assertEqual(grant,summary)
            else:
                self.assertEqual(summary["summary"]["accepted"],8)
                self.assertRaises(Invalid,self.invoke,self.end)

    def test_storage_and_computation_remain_separate_on_replay(self):
        self.held = [attach(p,verdict("checkout","run","within-model")) for p in self.held]
        self.reply = attach(self.reply,verdict("checkout","run","missing"))
        self.setup_tree()
        self.invoke(self.start)
        report = self.invoke(self.end,1)
        self.assertEqual(report,self.invoke(["check",self.state],1))
        self.assertEqual((report["computeExitCode"],report["diskIncidents"]),(0,[4]))

    def test_cli_refuses_extra_files_linked_directories_and_noncanonical_receipts(self):
        self.setup_tree()
        stray = self.before / "unexpected.json"
        save(stray,{})
        with self.assertRaises(Invalid):
            self.invoke(self.start)
        stray.unlink()
        first = self.before / self.original.artifact(1) / "receipt.json"
        first.write_bytes(first.read_bytes()+b" ")
        with self.assertRaises(Invalid):
            self.invoke(self.start)
        save(first,self.held[0])
        link = self.root / "alias"
        try:
            link.symlink_to(self.before, target_is_directory=True)
        except OSError:
            self.skipTest("Links unavailable on this volume")
        with self.assertRaises(Invalid):
            self.invoke(["prepare",link,*self.start[2:]])
        self.assertFalse(self.state.exists())


if __name__ == "__main__":
    unittest.main()
