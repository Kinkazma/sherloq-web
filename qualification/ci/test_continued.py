"""Reconcile synthetic receipts and read the private rehearsals only when available."""
from contextlib import redirect_stdout
from copy import deepcopy
from io import StringIO
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import Mock, patch

from bench import fraction
from ci import artifacts as ci, carry, continued as c
from ci.collect import Execution
from ci.disk_verdict import attach, verdict, policy
from footprint.phase import models, sample, WORKFLOW
from lab.codec import ROOT, Invalid, decode, encode, load, save, sha
from lab.journal import State
from lab.report import snapshot
from lab.supervisor import Coordinator
from tests.support import Factory, FakeClock, inventory


OK = ("PASSED","cpu","PASSED","NONE")
WAIT = ("PENDING","unmeasured","NOT_ASSESSED","NONE")
FAIL = ("FAILED_NUMERICAL","cpu","PASSED","NONE")
BOUND=policy("checkout",16_000_000_000,sha(load(c.EXAMPLE)))
DISK = verdict("checkout","run","within-model",BOUND)
MISSING = verdict("checkout","run","missing",BOUND)
OVER = verdict("checkout","run","over-budget",BOUND)
BUDGET = 16_000_000_000


def simulate(plan, shard, limit=0):
    clock = FakeClock()
    jobs, scope = plan.shard(*shard)
    state = State(Path("unused"),plan,scope,jobs,clock=clock.wall)
    state.stream = Mock()
    state.stream.write.side_effect = len
    runner = Coordinator(state,inventory(),launch=Factory(clock),clock=clock,max_jobs=limit)
    with patch("lab.journal.os.fsync"), patch.object(runner,"_disk_ok",return_value=True):
        runner.run()
    return snapshot(state)


def invoke(*args):
    stream = StringIO()
    with redirect_stdout(stream):
        status = c.main(list(map(str,args)))
    return status,decode(stream.getvalue())


class Continued(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        guard = patch("subprocess.Popen",side_effect=AssertionError)
        guard.start()
        cls.addClassCleanup(guard.stop)
        cls.plan = carry._plan("smoke")
        cls.original = Execution("321",2)
        cls.next = Execution("321",3)
        cls.matrix,cls.shards = ci.assignments(cls.plan)
        cls.allowance = sha(load(c.EXAMPLE))

    def part(self, index, values, *, disk=DISK, broken=False, run=None, doc=None):
        run = run or self.original
        proof = run.receipt(self.plan.fingerprint,doc or {"sha256":sha(index)},index,2)
        part = ci.receipt(self.plan,run,(index,2),values,"matches-trace",broken,proof["sha256"])
        return (attach(part,disk) if disk else part),proof

    def bundle(self, first=(OK,WAIT), other=(OK,OK), **options):
        return ci.combine([self.part(1,first,**options)[0],self.part(2,other)[0]],self.plan,self.original)

    def grant(self, source=None, run=None):
        return c.prepare(self.plan,run or self.original,source or self.bundle(),"checkout",BUDGET,self.allowance)

    def response(self, grant, i=0, disk=DISK, limit=0):
        work = fraction(grant["assignments"][i]["work"])
        doc = simulate(self.plan,work,limit)
        proof = self.next.receipt(self.plan.fingerprint,doc,*work)
        return c.project(self.plan,grant,grant["sha256"],work,doc,proof,disk)

    def test_exact_members_no_duplicate_and_no_silent_reassignment(self):
        for role in ("smoke","photos-light"):
            plan = carry._plan(role)
            run = Execution("123",5,role)
            _,shards = ci.assignments(plan)
            for slot in (0,1):
                values = (WAIT,OK) if not slot else (OK,WAIT)
                parts = [attach(ci.receipt(plan,run,s,values,"different",False,sha(s)),DISK) for s in shards]
                grant = c.prepare(plan,run,ci.combine(parts,plan,run),"checkout",BUDGET,self.allowance)
                required = []
                for a,base in zip(grant["assignments"],shards,strict=True):
                    work = fraction(a["work"])
                    jobs,scope = plan.shard(*work)
                    self.assertEqual(len(jobs),1)
                    self.assertEqual(jobs[0].id,plan.shard(*base)[0][slot].id)
                    self.assertEqual(a["requests"],scope["requests"][work[0]-1])
                    required += a["cases"]
                self.assertEqual(len(set(required)),len(shards))
                self.assertLess(len(encode(grant)),16384)
        with self.assertRaises(Invalid):
            self.grant(self.bundle((OK,OK)))
        with self.assertRaises(Invalid):
            self.grant(self.bundle((FAIL,OK)))

    def test_multi_shard_partial_return_preserves_initial_failure(self):
        source = self.bundle((FAIL,WAIT),(WAIT,WAIT))
        original = encode(source)
        grant = self.grant(source)
        self.assertEqual(grant["assignments"][1]["work"],"2/2")
        first = self.response(grant)
        last = self.response(grant,1)
        interim = c.reconcile(self.plan,grant,[last])
        self.assertEqual(interim["remaining"],grant["assignments"][:1])
        self.assertEqual(interim["summary"],dict(selected=4,accepted=2,pending=1,exitCode=3))
        done = c.reconcile(self.plan,grant,[last,first])
        self.assertEqual(done,c.reconcile(self.plan,grant,[first,last]))
        self.assertEqual(done["summary"],dict(selected=4,accepted=3,pending=0,exitCode=2))
        self.assertEqual(done["origins"][0]["status"],"FAILED_NUMERICAL")
        self.assertEqual(interim["settledNotAccepted"],[done["origins"][0]["case"]])
        self.assertFalse("returnedAttempt" in done["origins"][0])
        self.assertEqual(original,encode(source))
        with self.assertRaises(Invalid):
            c.reconcile(self.plan,grant,[first,first])
        again = c.reconcile(self.plan,grant,[first,self.response(grant,1,limit=1)])
        self.assertEqual((again["summary"]["pending"],again["summary"]["exitCode"]),(1,3))
        self.assertFalse(again["remaining"])
        self.assertEqual(again["pendingAfterReturn"],[done["origins"][-1]["case"]])

    def test_preexisting_carry_uses_true_origin(self):
        earlier = Execution("321",1)
        old = self.part(1,(OK,WAIT),run=earlier)[0]
        grant = carry.prepare(self.plan,earlier,(2,2),self.matrix,[old])
        latest,proof = self.part(2,(OK,OK))
        closed = carry.finish(self.plan,grant,grant["sha256"],latest,proof)
        source = dict(grant=grant,result=closed)
        new = self.grant(source)
        result = c.reconcile(self.plan,new,[self.response(new)])
        self.assertEqual([o["previousAttempt"] for o in result["origins"]],[1,1,2,2])
        self.assertEqual(result["origins"][1]["returnedAttempt"],3)
        with self.assertRaises(Invalid):
            self.grant(source,earlier)
        with self.assertRaises(Invalid):
            ci.combine([old,latest],self.plan,self.original)

    def test_refuse_late_wrong_scope_old_proof_and_relabelled_diagnostic(self):
        grant = self.grant()
        work = fraction(grant["assignments"][0]["work"])
        doc = simulate(self.plan,work)
        proof = self.next.receipt(self.plan.fingerprint,doc,*work)
        for other in (self.original,Execution("321",4),Execution("999",3)):
            with self.assertRaises(Invalid):
                c.project(self.plan,grant,grant["sha256"],work,doc,other.receipt(self.plan.fingerprint,doc,*work),DISK)
        for bad in ((1,2),(2,2),(1,1)):
            with self.assertRaises(Invalid):
                c.project(self.plan,grant,grant["sha256"],bad,doc,proof,DISK)
        with self.assertRaises(Invalid):
            c.project(self.plan,grant,sha("old"),work,doc,proof,DISK)
        with self.assertRaises(Invalid):
            c.project(self.plan,grant,grant["sha256"],work,simulate(self.plan,(1,2)),proof,DISK)
        bad = deepcopy(grant)
        bad["assignments"][0]["work"]="1/2"
        bad["sha256"]=sha({k:v for k,v in bad.items() if k != "sha256"})
        with self.assertRaises(Invalid):
            c.reconcile(self.plan,bad,[])
        # A complete PENDING diagnostic is rebound under the new attempt.
        jobs,scope = self.plan.shard(1,2)
        old = snapshot(State(Path("unused"),self.plan,scope,jobs))
        part = attach(ci.project(old,self.plan,self.original,(1,2)),DISK)
        original = self.grant(ci.combine([part,self.part(2,(OK,OK))[0]],self.plan,self.original))
        with self.assertRaisesRegex(Invalid,"relabelled"):
            c.project(self.plan,original,original["sha256"],(1,2),old,
                      self.next.receipt(self.plan.fingerprint,old,1,2),DISK)

    def test_recovery_refuses_policy_mismatch_in_either_generation(self):
        previous=self.bundle()
        for budget,allowance in ((BUDGET*2,self.allowance),(BUDGET,sha("other"))):
            with self.assertRaises(Invalid):
                c.prepare(self.plan,self.original,previous,"checkout",budget,allowance)
            altered=verdict("checkout","run","within-model",policy("checkout",budget,allowance))
            self.assertRaises(Invalid,self.response,self.grant(),disk=altered)
        self.assertRaises(Invalid,self.response,self.grant(),disk=verdict("checkout","run","within-model"))

    def test_missing_disk_is_refused_and_incidents_survive_recovery(self):
        for disk in (None,MISSING,verdict("local-links","released","within-model")):
            parts = [self.part(1,(OK,WAIT),disk=disk)[0], self.part(2,(OK,OK),disk=disk)[0]]
            with self.assertRaises(Invalid):
                self.grant(ci.combine(parts,self.plan,self.original))
        with self.assertRaises(Invalid):
            self.response(self.grant(),disk=MISSING)
        for previous,now,broken in ((OVER,DISK,False),(DISK,OVER,False),(DISK,DISK,True)):
            grant = self.grant(self.bundle(disk=previous,broken=broken))
            result = c.reconcile(self.plan,grant,[self.response(grant,disk=now)])
            self.assertEqual(result["summary"]["exitCode"],1)
            self.assertEqual(result["computeExitCode"],int(broken))
            self.assertEqual(bool(result["diskIncidents"]),not broken)

    def test_persistent_cli_exact_return_actual_disk_validator_and_readback(self):
        with TemporaryDirectory(dir=Path(__file__).parent) as tmp:
            root = Path(tmp)
            source, state = root/"smoke.json", root/"state"
            docs = [simulate(self.plan,base,limit=int(i==0)) for i,base in enumerate(self.shards)]
            receipts = [attach(ci.project(doc,self.plan,self.original,base),DISK)
                        for doc,base in zip(docs,self.shards,strict=True)]
            save(source,ci.combine(receipts,self.plan,self.original))
            before = source.read_bytes()
            begin = ("prepare",source,"--profile","smoke","--run-id","321","--attempt",2,
                     "--require-disk","checkout","--out",state)
            assumptions = load(c.EXAMPLE)
            del assumptions["additionalBytes"]["reserve"]
            save(root/"incomplete.json",assumptions)
            with self.assertRaisesRegex(Invalid,"Incomplete"):
                invoke(*begin,"--disk-allowances",root/"incomplete.json")
            self.assertFalse(state.exists())
            code,initial = invoke(*begin)
            self.assertEqual((code,initial["alreadyAccepted"]),(0,3))
            self.assertEqual(invoke("check",state),(3,initial))
            with self.assertRaises(FileExistsError):
                invoke(*begin)
            assignment, = initial["remaining"]
            self.assertEqual(assignment["base"],"1/2")
            work = fraction(assignment["work"])
            doc = simulate(self.plan,work)
            returned,disk = root/"returned",root/"readings"
            save(returned/"diagnostic.json",doc)
            save(returned/"receipt.json",self.next.receipt(self.plan.fingerprint,doc,*work))
            finish = ("finish",state,returned,"--grant",initial["grant"],"--shard",assignment["work"],
                      "--disk-state",disk)
            contract = models(self.plan,self.matrix,self.next,c.EXAMPLE)[1,2]
            save(disk/"model.json",contract)
            previous = []
            for phase in WORKFLOW:
                previous.append(sample(contract,phase,BUDGET,previous))
                if phase == "run":
                    with self.assertRaises(Invalid):
                        invoke(*finish)
                    self.assertEqual(invoke("check",state),(3,initial))
                save(disk/(phase+".json"),previous[-1])
            other = root/"wrong"
            save(other/"model.json",models(self.plan,self.matrix,self.original,c.EXAMPLE)[1,2])
            with self.assertRaisesRegex(Invalid,"disk model"):
                invoke(*finish[:-1],other)
            with self.assertRaisesRegex(Invalid,"Stale"):
                invoke(*finish[:4],sha("wrong"),*finish[5:])
            status,final = invoke(*finish)
            self.assertEqual(status,0)
            self.assertEqual((final["alreadyAccepted"],final["newlyAccepted"]),(3,1))
            self.assertEqual(final["summary"],dict(selected=4,accepted=4,pending=0,exitCode=0))
            self.assertFalse(final["remaining"])
            self.assertEqual(invoke("check",state),(0,final))
            self.assertEqual(source.read_bytes(),before)
            self.assertEqual(set(p.name for p in state.iterdir()),{"grant.json","return-1.json"})
            with self.assertRaisesRegex(Invalid,"duplicate"):
                invoke(*finish)
            for private in (doc["sha256"],str(root),doc["device"]["id"]):
                self.assertNotIn(private,encode(final).decode())
            reply = load(state/"return-1.json")
            reply["cases"][0]["case"]="unassigned"
            save(state/"return-1.json",ci.seal({k:v for k,v in reply.items() if k != "sha256"}))
            with self.assertRaises(Invalid):
                invoke("check",state)

    def test_private_rehearsals_when_available(self):
        folder = ROOT.parent/"preuves"
        if not (folder/"integration"/"rehearsal.json").is_file():
            self.skipTest("Private rehearsal not included")
        for name,n in (("integration",4),("integration-photos",8)):
            with self.subTest(name=name):
                code,doc = invoke("demo",folder/name)
                self.assertEqual((code,doc["productCasesExecuted"],doc["simulation"]),(0,0,True))
                self.assertEqual(doc["observed"]["firstStop"]["pending"],1)
                fake = doc["simulated"]
                self.assertEqual((fake["alreadyAccepted"],fake["newlyAccepted"]),(n-1,1))
                self.assertEqual(fake["assignment"]["work"].split("/")[1],str(n))
                self.assertEqual(fake["assignment"]["work"],"3/4" if n==4 else "5/8")
                self.assertEqual(fake["summary"],doc["observed"]["summary"])
                self.assertTrue(fake["lateRejected"] and fake["diskAssumed"])
