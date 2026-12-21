"""Connect the capacity planner to real station receipts. The local browser is a double."""
from contextlib import contextmanager,redirect_stderr,redirect_stdout
from copy import deepcopy
from io import StringIO
from pathlib import Path
from types import SimpleNamespace
import tempfile
import unittest
from unittest.mock import patch
from uuid import uuid4

from bench import read_profile
from lab.codec import Invalid,ROOT,decode,encode,load
from tests.support import FakeClock,answer,checkpoint
from . import dispatch,packet
from .space import Space,contents
from .test_packet import Wire


class Dispatch(unittest.TestCase):
    def setUp(self):
        temp=tempfile.TemporaryDirectory(prefix="dispatch-",dir=ROOT.parent)
        self.addCleanup(temp.cleanup)
        self.root=Path(temp.name).resolve()
        self.clock=FakeClock()
        self.calls=[]
        self.profile=read_profile("rotation")
        self.profile["select"]["families"]=["last-bit","gradient"]
        self.rules=load(ROOT/"ledger/destinations.example.json")
        self.rules.update(at="2026-12-15T00:00:00Z",seconds=30000,imperatives=[])
        self.rules["stations"]=self.rules["stations"][:1]
        self.station=self.rules["stations"][0]["id"]
        self.rules["stations"][0].pop("schedule")
        for guard in (patch("lab.supervisor.classify",side_effect=AssertionError("Station classified an observation")),
                      patch("subprocess.Popen",side_effect=AssertionError("No subprocess in protocol tests"))):
            guard.start()
            self.addCleanup(guard.stop)

    @contextmanager
    def launch(self,state,*args,**kwargs):
        wire=Wire(state,self.clock)
        wire.handshake.update(session=uuid4().hex,page=uuid4().hex)
        def send(message,remaining):
            self.assertTrue(message["collect"])
            self.calls.append(message)
            wire.events=iter([checkpoint(message),answer(message)])
        wire.send=send
        with wire(*args,**kwargs):
            yield wire

    def execute(self,order,**kw):
        return dispatch.execute(order,self.station,self.root/"work",clock=self.clock,launch=self.launch,**kw)

    def test_orders_partial_final_and_no_double_count(self):
        doc,orders=dispatch.prepare(self.profile,self.rules)
        wanted=doc["allocation"]["summary"]["tasks"]
        self.assertGreater(wanted,1)
        folder=self.root/"orders"
        dispatch.publish(folder,doc,orders)
        with self.assertRaises(Invalid):
            dispatch.publish(folder,doc,orders)
        order=load(folder/(self.station+".json"))
        self.assertEqual(dispatch.validate(order,self.station)["tasks"],wanted)
        self.assertEqual(dispatch.reconcile(doc,[])["returns"]["summary"]["absent"],1)
        start=self.execute(order,max_jobs=1,expected=doc["orders"][self.station])
        self.assertEqual((start["exitCode"],start["issued"]),(3,1))
        files=self.root/"work"/"returns"
        first=list(files.glob("*.json.gz"))
        self.assertEqual(len(first),1)
        self.assertEqual(dispatch.reconcile(doc,first)["returns"]["summary"]["partial"],1)
        doc1=packet.read(first[0])
        stamp=dispatch.survey(doc1,next(s["id"] for s in doc1["plan"]["steps"]
                                    if doc1["stages"][s["id"]]["events"]))
        self.assertEqual(stamp["source"],doc1["sha256"])
        state=self.execute(order)
        self.assertEqual((state["exitCode"],state["issued"]),(0,wanted-1))
        result=dispatch.reconcile(doc,sorted(files.glob("*.json.gz"))+first)
        self.assertEqual(result["exitCode"],0)
        totals=result["returns"]["summary"]
        self.assertEqual((totals["duplicates"],totals["coveredFiles"]),(1,1))
        self.assertEqual(totals["tallied"]["attempts"],wanted)
        self.assertEqual(self.execute(order)["issued"],0)
        self.assertEqual(len(self.calls),wanted)
        self.assertEqual(len(list(files.glob("*.json.gz"))),2)

    def two_series(self,expired=False):
        first=deepcopy(self.rules)
        if expired:
            first.update(at="2026-12-14T00:00:00Z")
        first["stations"][0]["available"]=["last-bit"]
        second=deepcopy(self.rules)
        second["stations"][0]["available"]=["gradient"]
        original=dispatch.prepare(self.profile,first)[1][self.station]
        later=dispatch.prepare(self.profile,second)[1][self.station]["series"][0]
        later["name"]=later["suite"]["name"]="station-01-02"
        later["plan"]=dispatch.Collection(self.root,later["suite"],station=self.station).header["id"]
        original["series"].append(later)
        original["sha256"]=dispatch.digest(original)
        return original

    def test_incomplete_earlier_series_does_not_consume_a_later_window(self):
        original=self.two_series(expired=True)
        later=original["series"][1]
        result=self.execute(original)
        self.assertEqual(len(result["returns"]),2)
        self.assertEqual(result["returns"][0]["exitCode"],1)
        self.assertEqual(result["returns"][1]["exitCode"],0)
        self.assertEqual(result["exitCode"],1)
        self.assertEqual(result["issued"],later["tasks"])
        self.assertEqual(self.execute(original)["issued"],0)

    def test_limit_applies_before_assignment_and_accounts_for_lock(self):
        order=dispatch.prepare(self.profile,self.rules)[1][self.station]
        work=self.root/"work"
        work.mkdir()
        (work/"owner.lock").write_bytes(b"fixture")
        marker=len(encode(dispatch.validate(order,self.station)))+1
        with (patch.object(packet,"collect",side_effect=AssertionError("Nothing to collect")),
              patch.object(dispatch.Collection,"execute",side_effect=AssertionError("No admission"))):
            small=self.execute(order,max_bytes=marker+6)
            self.assertEqual((small["exitCode"],small["reason"],small["space"]["usedBytes"]),(3,"space-limit",7))
            self.assertEqual(small["deferredReturn"]["error"],"no-recording-yet")
            with patch("shutil.disk_usage",return_value=SimpleNamespace(free=2**20+marker-1)):
                guarded=self.execute(order,min_free_mib=1)
            self.assertEqual((guarded["exitCode"],guarded["reason"]),(3,"disk-guard"))
        self.assertFalse((work/"assignment.json").exists())
        self.assertFalse(self.calls)

    def test_second_series_shares_the_allowance_and_can_resume_after_plan_only(self):
        order=self.two_series()
        a,b=order["series"]
        work=self.root/"work"
        first=self.execute(order,max_jobs=a["tasks"],max_bytes=10**6)
        used=contents(work)
        self.assertEqual((first["exitCode"],first["issued"],first["space"]["usedBytes"]),(3,a["tasks"],used))
        prefix=first["returns"][0]["packet"]
        other=work/b["name"]
        none=self.execute(order,max_bytes=used)
        self.assertEqual((none["exitCode"],none["issued"],none["space"]["remainingBytes"]),(3,0,0))
        self.assertEqual(none["returns"][0]["packet"],prefix)
        self.assertFalse(other.exists())
        # Enough for the outer plan and admission reserve, not for the nine-step declaration.
        admission=Space(other,stages=len(b["suite"]["steps"]))
        cap=used+admission.trailer+admission.admission+256
        recover=packet.recover
        def guarded(path,**kw):
            self.assertTrue((path/"orders.json").is_file())
            return recover(path,**kw)
        with patch.object(packet,"recover",guarded):
            for _ in range(2):
                pause=self.execute(order,max_bytes=cap,wait=True)
                self.assertEqual((pause["exitCode"],pause["issued"],pause["reason"]),(3,0,"space-limit"))
                self.assertEqual(pause["deferredReturn"],dict(name=b["name"],error="no-recording-yet"))
                self.assertEqual(pause["space"]["remainingBytes"],cap-contents(work))
                self.assertTrue((other/"plan.json").is_file())
                self.assertFalse((other/"orders.json").exists())
                self.assertEqual(len(self.calls),a["tasks"])
            campaign=load(other/"plan.json")["campaign"]
            done=self.execute(order,max_bytes=10**6)
        self.assertEqual((done["exitCode"],done["issued"],done["returns"][1]["campaign"]),(0,b["tasks"],campaign))
        used=contents(work)
        again=self.execute(order,max_bytes=used)
        self.assertEqual((again["exitCode"],again["issued"],again["space"]["remainingBytes"]),(0,0,0))
        self.assertEqual(again["returns"],done["returns"])
        self.assertEqual(len(self.calls),a["tasks"]+b["tasks"])
        self.assertEqual(len(list((work/"returns").glob("*.json.gz"))),2)

    def test_no_recreation_of_lost_orders_after_a_real_start(self):
        order=dispatch.prepare(self.profile,self.rules)[1][self.station]
        self.assertEqual(self.execute(order,max_jobs=1)["issued"],1)
        first=self.root/"work"/order["series"][0]["name"]
        (first/"orders.json").rename(self.root/"saved-orders.json")
        with self.assertRaises(Invalid),patch.object(packet,"collect",side_effect=AssertionError("No new return")):
            self.execute(order,max_bytes=10**6)
        self.assertFalse((first/"orders.json").exists())
        self.assertEqual(len(self.calls),1)

    def test_only_the_return_is_deferred_and_it_does_not_erase_an_incident(self):
        finish=packet.finish
        def free(path):
            return SimpleNamespace(free=0 if Path(path).name=="returns" else 10**10)
        def guarded(doc,result,path):
            self.assertEqual(result["space"]["remainingBytes"],10**6-contents(path.parent.parent))
            return finish(doc,result,path)
        for expired in (False,True):
            with self.subTest(expired=expired),patch.object(packet,"finish",guarded):
                order=self.two_series(expired)
                folder=self.root/str(expired)
                def run():
                    return dispatch.execute(order,self.station,folder,clock=self.clock,launch=self.launch,
                                            max_bytes=10**6,min_free_mib=1)
                with patch("shutil.disk_usage",side_effect=free):
                    paused=run()
                self.assertEqual(paused["exitCode"],1 if expired else 3)
                self.assertEqual(paused["unopenedSeries"],1)
                one,=paused["returns"]
                self.assertNotIn("file",one)
                self.assertEqual(one["exitCode"],paused["exitCode"])
                self.assertEqual(one["deferredReturn"]["sha256"],packet.recover(folder/one["name"])["sha256"])
                final=run()
                self.assertEqual(final["exitCode"],1 if expired else 0)
                self.assertEqual(final["issued"],order["series"][1]["tasks"])
                self.assertEqual(final["returns"][0]["packet"]["sha256"],one["deferredReturn"]["sha256"])

    def test_limit_after_declaration_retains_a_prefix_without_an_attempt(self):
        self.rules["stations"][0]["available"]=["last-bit"]
        order=dispatch.prepare(self.profile,self.rules)[1][self.station]
        work=self.root/"work"
        space=Space(work,stages=1)
        cap=space.trailer+space.admission+len(encode(dispatch.validate(order,self.station)))+16
        result=self.execute(order,max_bytes=cap)
        self.assertEqual((result["issued"],result["reason"],result["exitCode"]),(0,"space-limit",3))
        entry,=result["returns"]
        doc=packet.read(work/"returns"/entry["file"])
        self.assertEqual(packet.verify(doc)["pending"],1)
        used=contents(work)
        self.assertLessEqual(used,cap)
        self.assertEqual(result["space"]["remainingBytes"],cap-used)
        over=self.execute(order,max_bytes=used-1)
        self.assertEqual((over["issued"],over["exitCode"],over["space"]["remainingBytes"]),(0,3,0))
        self.assertEqual(contents(work),used)
        self.assertFalse(self.calls)
        self.assertEqual(self.execute(order,max_bytes=10**6)["issued"],1)

    def test_cli_storage_units_mutual_exclusion_and_exact_bytes(self):
        self.rules["stations"][0]["available"]=["last-bit"]
        order=dispatch.prepare(self.profile,self.rules)[1][self.station]
        path=self.root/"order.json"
        path.write_bytes(encode(order))
        args=["run",str(path),"--station",self.station,"--out",str(self.root/"work")]
        execute=dispatch.execute
        def local(*a,**kw):
            return execute(*a,**kw,clock=self.clock,launch=self.launch)
        for options in (["--max-bytes","100","--max-space-mib","1"],["--min-free-mib","-1"],
                        ["--max-bytes","0"],["--max-space-mib","0"]):
            with self.assertRaises(SystemExit),redirect_stderr(StringIO()):
                dispatch.main(args+options)
        for key,value,expected in (("--max-space-mib","1",2**20),("--max-bytes","16000000000",16000000000)):
            text=StringIO()
            with patch.object(dispatch,"execute",local),redirect_stdout(text):
                self.assertEqual(dispatch.main(args+[key,value,"--min-free-mib","0"]),0)
            out=decode(text.getvalue().encode())
            used=contents(self.root/"work")
            self.assertEqual(out["space"],dict(maxBytes=expected,minFreeMiB=0,usedBytes=used,
                                               remainingBytes=expected-used))
        self.assertEqual(len(self.calls),order["series"][0]["tasks"])

    def test_disk_reserve_separates_computations_from_return(self):
        doc,orders=dispatch.prepare(self.profile,self.rules)
        order=orders[self.station]
        with patch("lab.supervisor.Coordinator._disk_ok",side_effect=lambda:not self.calls):
            report=self.execute(order)
        self.assertEqual(report["issued"],1)
        self.assertEqual(report["exitCode"],3)
        one=report["returns"][0]
        self.assertEqual(one["reason"],"disk-guard")
        path=self.root/"work"/"returns"/one["file"]
        self.assertTrue(path.exists())
        self.assertEqual(packet.verify(packet.read(path))["attempts"],1)
        with patch("shutil.disk_usage",return_value=SimpleNamespace(free=0)):
            after=self.execute(order)
        self.assertEqual(after["exitCode"],3)
        self.assertEqual(after["issued"],0)
        unavailable=after["returns"][0]
        self.assertNotIn("file",unavailable)
        self.assertEqual(unavailable["attempts"],1)
        restored=packet.recover(self.root/"work"/unavailable["name"])
        self.assertEqual(unavailable["deferredReturn"]["sha256"],restored["sha256"])
        self.assertEqual(self.execute(order)["exitCode"],0)
        self.assertEqual(len(self.calls),doc["allocation"]["summary"]["tasks"])

    def test_impossible_rules_stay_unassigned(self):
        self.rules["stations"][0]["available"]=[]
        doc,orders=dispatch.prepare(self.profile,self.rules)
        self.assertEqual(orders,{})
        result=dispatch.reconcile(doc,[])
        self.assertGreater(result["unassigned"],0)
        self.assertIsNone(result["returns"])
        self.assertEqual(result["exitCode"],3)

    def test_cannot_send_the_wrong_order_or_redirect_an_assignment(self):
        doc,orders=dispatch.prepare(self.profile,self.rules)
        order=orders[self.station]
        with self.assertRaises(Invalid):
            self.execute(order,expected="0"*64)
        with self.assertRaises(Invalid):
            dispatch.validate(order,"0"*32)
        for field,value in (("name","../other"),("tasks",12),("plan","0"*64)):
            altered=deepcopy(order)
            altered["series"][0][field]=value
            altered["sha256"]=dispatch.digest(altered)
            with self.assertRaises(Invalid):
                self.execute(altered)
        self.assertEqual(self.calls,[])

    def test_timing_is_enforced_by_station_even_if_a_ticket_is_handed_out_early(self):
        self.rules.update(at="2026-12-15T00:05:00Z")
        doc,orders=dispatch.prepare(self.profile,self.rules)
        order=orders[self.station]
        self.assertEqual(self.execute(order)["exitCode"],3)
        self.assertFalse(self.calls)
        result=self.execute(order,wait=True,max_seconds=60)
        self.assertEqual(result["exitCode"],3)
        # No complete task can fit. Return the prefix without burning idle time.
        self.assertEqual(self.clock.t,0)
        self.assertFalse(self.calls)
        result=self.execute(order,wait=True)
        self.assertEqual(result["exitCode"],0)
        self.assertGreaterEqual(self.clock.t,300)

    def test_unassigned_areas_never_turn_into_a_complete_campaign(self):
        self.rules["stations"][0]["available"]=["last-bit"]
        doc,orders=dispatch.prepare(self.profile,self.rules)
        self.assertEqual(self.execute(orders[self.station])["exitCode"],0)
        result=dispatch.reconcile(doc,list((self.root/"work"/"returns").glob("*.json.gz")))
        self.assertEqual(result["returns"]["summary"]["exitCode"],0)
        self.assertEqual(result["exitCode"],3)
        self.assertGreater(result["unassigned"],0)
