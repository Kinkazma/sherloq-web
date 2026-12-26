"""One station invocation spanning unlike built-in suites and separate receipts."""
from contextlib import redirect_stdout,redirect_stderr
from copy import deepcopy
from io import StringIO
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from lab.codec import Invalid,ROOT,decode,load,save
from probes.observed.test_observed import example
from tests.support import Factory,FakeClock,ready
from . import fleet,packet,series,selection
from .space import contents


class Series(unittest.TestCase):
    def setUp(self):
        work=tempfile.TemporaryDirectory()
        self.addCleanup(work.cleanup)
        self.root=Path(work.name).resolve()
        self.folder=self.root/"station"
        self.clock=FakeClock()
        self.factory=Factory(self.clock,example)
        self.factory.unconfirmed=False
        self.original=series._build
        for guard in (patch("lab.supervisor.classify",side_effect=AssertionError("Station classified evidence")),
                      patch("subprocess.Popen",side_effect=AssertionError("Unexpected product or browser"))):
            guard.start()
            self.addCleanup(guard.stop)
        self.sample=load(ROOT/"capture/series.example.json")
        self.station="a"*32
        self.spec=dict(schema=series.SPEC,stations=self.sample["stations"][:1],wave="e"*32,
            series=[dict(name="fields",suite="observer-fields",draw="same",
                         fieldIds=["colors.pca--mode","colors.pca--equalization"]),
                    dict(name="more",suite="observer-controls",draw="rotate",parameterCount=1),
                    dict(name="file",suite="observer-download",draw="rotate")])

    def build(self,item,folder):
        app=self.original(item,folder)
        app.clock=self.clock
        def launch(state,*args,gpu_launch=None,**kw):
            self.assertEqual(gpu_launch,state.plan.profile.get("gpuLaunch"))
            facts=ready()
            if gpu_launch:
                facts["hardware"]["gpuLaunch"]=gpu_launch
            self.factory.initialization=lambda _:[(.05,facts)]
            return self.factory(*args,**kw)
        app.launch=launch
        return app

    def execute(self,order,**options):
        with patch.object(series,"_build",self.build):
            return series.run(order,self.station,self.folder,clock=self.clock,**options)

    def test_selected_edition_restarts_at_next_task_and_replays_only_one_panel(self):
        from . import binding,edition
        from plans import catalog
        from tests import support
        # A previous series may have warmed the historical protocol cache.
        original=ready()["dependency"]
        self.assertEqual(len(support.cases()),957)
        spec=binding.current(dict(self.spec,series=[dict(name="pair",suite="observer-trufor-pair",draw="same")]))
        order=series.prepare(spec)[1]["a"]
        key=spec["edition"]
        self.assertEqual(original,key)
        with edition.registered(key):
            self.assertEqual((ready()["dependency"],len(support.cases())),(key,957))
        with patch.object(edition,"local_inventory",side_effect=lambda **kw:edition.registered(key)):
            self.assertEqual(self.execute(order,max_jobs=1)["issued"],1)
            self.assertEqual(series.observe(order,self.station,self.folder)["pending"],1)
            after=self.execute(order,resume=True)
            self.assertEqual((after["issued"],after["pending"]),(1,0))
            self.assertEqual(self.execute(order)["issued"],0)
            source=packet.read(self.folder/"returns"/after["returns"][0]["file"])
            job=source["stages"]["pair"]["requests"][1]
            self.assertEqual(job["fixture"],"panel-m2.trufor-mini2p")
            wanted=selection.prepare(source,"pair",[job["id"]])
            _,orders=series.recall([wanted],self.station,edition=key)
            recall=orders["recall"]
            self.assertEqual(series.validate(recall,self.station)["tasks"],1)
            self.folder=self.root/"recall"
            replay=self.execute(recall)
            self.assertEqual(replay["issued"],1)
            receipt=packet.read(self.folder/"returns"/replay["returns"][0]["file"])
            self.assertEqual(selection.parent(receipt,source)["tasks"],1)
            self.assertEqual(len(self.factory.jobs),3)
            del recall["series"][0]["policy"]["edition"]
            recall["sha256"]=selection.digest(recall)
            with self.assertRaisesRegex(Invalid,"Wrong recall edition"):
                series.validate(recall,self.station)
        self.assertEqual(catalog.inventory()["counts"]["tree"],67)
        self.assertEqual((ready()["dependency"],len(support.cases())),(original,957))

    def test_three_targets_distinct_gestures_shared_actions_and_rotating_exports(self):
        batches=[]
        for cycle in range(3):
            report,orders=series.prepare(dict(self.sample,cycle=cycle,wave="e"*32))
            batches.append(report["series"])
            self.assertEqual((report["requests"],report["productCalls"]),(172,0))
            self.assertEqual(report["series"]["commun"]["requests"]["common"],48)
            self.assertEqual(report["series"]["reglages"]["requests"]["distinct"],12)
            self.assertEqual(report["series"]["transfert"]["requests"]["total"],1)
            self.assertEqual(len(report["expected"]["expected"]),14)
            for name,order in orders.items():
                self.assertEqual(order["sha256"],report["orders"][name])
                self.assertEqual(report["spec"]["stations"][ord(name)-97]["id"],order["station"])
        for task in ("transfert","archives"):
            self.assertEqual({batch[task]["stations"][0] for batch in batches},{"a","b","c"})

    def test_scope_and_two_independent_passes_with_identical_requests(self):
        chosen=self.spec["series"][0]
        specs=[dict(chosen,name=name,on=["b"]) for name in ("first","second")]
        report,orders=series.prepare(dict(self.sample,series=specs))
        self.assertEqual((report["unassigned"],list(orders)),(["a","c"],["b"]))
        a,b=orders["b"]["series"]
        self.assertNotEqual(a["plan"],b["plan"])
        self.assertEqual(a["matrix"]["settings"]["fieldIds"],b["matrix"]["settings"]["fieldIds"])
        self.assertFalse(self.factory.launches)

    def test_one_of_five_stations_does_not_repeat_the_same_download_forever(self):
        stations=[dict(name=k,id=k*32,target="chromium") for k in "abcde"]
        downloads={k:set() for k in "abcde"}
        step=dict(name="file",suite="observer-download",draw="rotate",stationsPerCycle=1)
        grid=dict(self.spec,stations=stations,series=[step])
        for cycle in range(25):
            _,orders=series.prepare(dict(grid,cycle=cycle))
            key,=orders
            program=self.original(orders[key]["series"][0],self.root/"plan")
            job,=next(iter(program.plans.values())).jobs
            downloads[key].add(job.row["params"]["scenario"])
        self.assertEqual({len(kinds) for kinds in downloads.values()},{5})

    def test_shorter_series_starts_before_waiting_for_a_longer_window(self):
        # 180 s available now, 140 for the opening, 260 for the change.
        self.spec["stations"][0]["windows"]=["23:55-00:03","00:05-00:25"]
        self.spec["series"]=[dict(name="fields",suite="observer-fields",draw="rotate",parameterCount=1),
                             dict(name="menu",suite="observer-menu",draw="rotate",menuCount=1)]
        times=[]
        def watch(message,index):
            times.append((message["row"]["params"]["scenario"].split("-")[0],self.clock.t))
            return example(message,index)
        self.factory=Factory(self.clock,watch)
        self.factory.unconfirmed=False
        bundle,orders=series.prepare(self.spec)
        state=self.execute(orders["a"],wait=True)
        self.assertEqual((state["exitCode"],state["issued"]),(0,2))
        self.assertEqual([k for k,_ in times],["menu","parameter"])
        self.assertTrue(times[0][1]<1 and 300<=times[1][1]<301)
        self.assertEqual(len(state["returns"]),2)
        audit=fleet.inventory(bundle["expected"],sorted((self.folder/"returns").glob("*.json.gz")))
        self.assertEqual(audit["summary"]["complete"],2)
        self.assertEqual(audit["summary"]["tallied"]["attempts"],2)

    def test_resume_between_fields_then_between_series_no_duplicate_download(self):
        report,orders=series.prepare(self.spec)
        order=orders["a"]
        first=self.execute(order,max_jobs=1,expected=report["orders"]["a"])
        self.assertEqual((first["exitCode"],first["issued"],first["unopenedSeries"]),(3,1,2))
        prefix=packet.read(self.folder/"returns"/first["returns"][0]["file"])
        self.assertEqual(packet.verify(prefix)["pending"],1)
        second=self.execute(order,max_jobs=2)
        self.assertEqual((second["exitCode"],second["issued"],second["unopenedSeries"]),(3,2,1))
        self.assertEqual((second["reason"],second["nextSeries"]),("case-limit","s003-file"))
        final=self.execute(order)
        self.assertEqual((final["exitCode"],final["issued"],final["unopenedSeries"]),(0,1,0))
        self.assertEqual(self.execute(order)["issued"],0)
        files=list((self.folder/"returns").glob("*.json.gz"))
        self.assertEqual((self.factory.launches,len(files)),(4,4))
        result=fleet.inventory(report["expected"],files)["summary"]
        self.assertEqual((result["complete"],result["coveredFiles"],result["tallied"]["attempts"]),(3,1,4))

    def test_space_is_optional_shared_and_never_charged_twice(self):
        order=series.prepare(self.spec)[1]["a"]
        tiny=self.execute(order,max_bytes=50)
        self.assertEqual((tiny["issued"],tiny["reason"]),(0,"space-limit"))
        self.assertEqual(contents(self.folder),tiny["space"]["usedBytes"])
        first=self.execute(order,max_jobs=2,max_bytes=500000,min_free_mib=0)
        self.assertEqual(first["space"]["usedBytes"],contents(self.folder))
        rest=self.execute(order,max_bytes=500000,min_free_mib=0)
        self.assertEqual((rest["exitCode"],rest["space"]["usedBytes"]),(0,contents(self.folder)))
        self.assertEqual(self.factory.launches,4)

    def test_select_known_cases_from_unrelated_stages_and_replay_only_those(self):
        order=series.prepare(self.spec)[1]["a"]
        report=self.execute(order)
        requests=[]
        parents=[]
        for i,k in enumerate(("fields","controls")):
            doc=packet.read(self.folder/"returns"/report["returns"][i]["file"])
            job=doc["stages"][k]["requests"][-1]
            requests.append(selection.prepare(doc,k,[job["id"]],candidate=True))
            parents.append(doc)
        bundle,orders=series.recall(requests,self.station,wave="a"*32,gpuLaunch="enabled")
        self.assertEqual(bundle["requests"],2)
        target=orders["recall"]
        self.assertEqual(series.validate(target,self.station)["tasks"],2)
        self.folder=self.root/"recall"
        result=self.execute(target,expected=target["sha256"])
        self.assertEqual((result["issued"],result["exitCode"]),(2,0))
        for item,doc,request in zip(result["returns"],parents,requests,strict=True):
            child=packet.read(self.folder/"returns"/item["file"])
            link=selection.parent(child,doc)
            self.assertEqual((link["candidate"],link["tasks"],link["selection"]),(True,1,request["sha256"]))
        self.assertEqual(self.execute(target)["issued"],0)
        with self.assertRaises(Invalid):
            series.recall(requests*2,self.station)
        with self.assertRaises(Invalid):
            series.recall(requests,self.station,script="extra")
        for change in (dict(station="b"*32),dict(gpuLaunch="default"),dict(job="unknown")):
            wrong=deepcopy(target)
            wrong["series"][-1]["policy"].update(change)
            wrong["sha256"]=selection.digest(wrong)
            with self.assertRaises(Invalid):
                series.validate(wrong,self.station)

    def test_recall_cli_preserves_strict_identity_and_disallows_changed_launch(self):
        order=series.prepare(self.spec)[1]["a"]
        result=self.execute(order,max_jobs=1)
        doc=packet.read(self.folder/"returns"/result["returns"][0]["file"])
        item=doc["stages"]["fields"]["requests"][0]
        selected=selection.prepare(doc,"fields",[item["id"]])
        path=self.root/"subset.json"
        save(path,selected)
        target=self.root/"fresh"
        args=["recall",str(path),"--station",self.station,"--out",str(target)]
        for switches in (["--target","webkit"],["--window","08:00-17:00"],["--gpu-launch","enabled"]):
            with redirect_stderr(StringIO()):
                self.assertEqual(series.main([*args,*switches]),1)
            self.assertFalse(target.exists())
        with redirect_stdout(StringIO()):
            self.assertEqual(series.main(args),0)
        ticket=load(target/"order-recall.json")
        self.assertNotIn(str(path),str(ticket))
        self.assertEqual(series.validate(ticket,self.station)["tasks"],1)
        self.assertEqual(self.factory.launches,1)

    def test_admission_expiry_during_live_work_preserves_result(self):
        order=series.prepare(self.spec)[1]["a"]
        def slow(message,index):
            self.assertIsNone(message["timeout"])
            steps=example(message,index)
            return [(1800,steps[0][1]),steps[-1]]
        self.factory=Factory(self.clock,slow)
        self.factory.unconfirmed=False
        initial=self.execute(order,max_seconds=300)
        self.assertEqual((initial["issued"],initial["exitCode"]),(1,3))
        doc=packet.read(self.folder/"returns"/initial["returns"][0]["file"])
        result,=[e for e in doc["stages"]["fields"]["events"] if e["kind"]=="end"]
        self.assertEqual(result["status"],"RECORDED")
        self.assertTrue(result["result"]["activity"]["admissionClosed"])
        self.assertEqual(self.execute(order)["issued"],3)

    def test_order_pause_during_active_request_keeps_observations_and_resumes(self):
        order=series.prepare(self.spec)[1]["a"]
        def watch(message,index):
            if index==1:
                status=series.observe(order,self.station,self.folder)
                self.assertEqual((status["tasks"],status["pending"],status["unopened"],status["openAttempts"]),(4,4,2,1))
                self.assertEqual(status["parts"][0]["openAttempts"][0]["attempt"],message["attempt"])
                self.assertFalse(status["pauseRequested"])
                for _ in range(2):
                    self.assertEqual(series.observe(order,self.station,self.folder,pause=True)["pause"],"requested")
                a,b=example(message,index)
                return [(1800,a[1]),b]
            return example(message,index)
        self.factory=Factory(self.clock,watch)
        self.factory.unconfirmed=False
        initial=self.execute(order)
        self.assertEqual((initial["issued"],initial["reason"],initial["exitCode"]),(1,"pause",3))
        after=series.observe(order,self.station,self.folder)
        self.assertTrue(after["pauseRequested"])
        self.assertEqual((after["pending"],after["openAttempts"],after["unopened"]),(3,0,2))
        self.assertEqual(after["parts"][0]["last"]["record"],"RECORDED")
        unchanged=self.execute(order)
        self.assertEqual((unchanged["issued"],unchanged["pending"],unchanged["unopenedSeries"],
                          unchanged["pendingSeries"],unchanged["unvisitedSeries"]),(0,3,2,3,3))
        self.assertEqual(unchanged["firstPendingSeries"],"s001-fields")
        self.assertEqual(self.execute(order,resume=True)["issued"],3)
        self.assertFalse(series.observe(order,self.station,self.folder)["pauseRequested"])
        self.assertEqual(len(self.factory.jobs),4)
        self.assertEqual(series.observe(order,self.station,self.folder)["pending"],0)

    def test_paused_invocation_does_not_count_completed_series_as_unopened(self):
        order=series.prepare(self.spec)[1]["a"]
        first=self.execute(order,max_jobs=2)
        self.assertEqual((first["pending"],first["pendingSeries"],first["firstPendingSeries"]),(2,2,"s002-more"))
        series.observe(order,self.station,self.folder,pause=True)
        with patch.object(series,"_build",side_effect=AssertionError("pause must not build the next series")):
            waiting=series.run(order,self.station,self.folder,clock=self.clock)
        self.assertEqual((waiting["issued"],waiting["returns"],waiting["unvisitedSeries"]),(0,[],3))
        self.assertEqual((waiting["workloadScope"],waiting["pending"],waiting["unopenedSeries"],
                          waiting["pendingSeries"],waiting["firstPendingSeries"]),
                         ("recorded-prefix",2,2,2,"s002-more"))
        self.assertNotIn("nextSeries",waiting)
        self.assertEqual(self.execute(order,resume=True)["issued"],2)
        series.observe(order,self.station,self.folder,pause=True)
        complete=self.execute(order)
        self.assertEqual((complete["pending"],complete["pendingSeries"],complete["unopenedSeries"]),(0,0,0))
        self.assertNotIn("firstPendingSeries",complete)
        self.assertNotIn("nextSeries",complete)
        self.assertEqual(len(self.factory.jobs),4)

    def test_preflight_duration_exhausted_does_not_guess_prior_work(self):
        order=series.prepare(self.spec)[1]["a"]
        self.execute(order,max_jobs=2)
        with patch.object(self.clock,"monotonic",side_effect=(0,12)):
            early=self.execute(order,max_seconds=10)
        self.assertEqual((early["workloadScope"],early["issued"],early["unvisitedSeries"]),("not-read",0,3))
        for key in ("pending","unopenedSeries","firstPendingSeries","nextSeries"):
            self.assertNotIn(key,early)
        self.assertEqual(series.observe(order,self.station,self.folder)["pending"],2)

    def test_status_and_pause_require_the_matching_order_but_not_its_driver(self):
        order=series.prepare(self.spec)[1]["a"]
        self.execute(order,max_jobs=1)
        with patch.object(series,"_build",side_effect=AssertionError("Do not start a programme")):
            path=self.root/"order.json"
            save(path,order)
            for action in ("status","pause"):
                with redirect_stdout(StringIO()) as out:
                    self.assertEqual(series.main([action,str(path),"--station",self.station,
                        "--out",str(self.folder),"--expect-order",order["sha256"]]),0)
                self.assertEqual(decode(out.getvalue().encode())["productCalls"],0)
        marker=self.folder/"pause"
        self.assertEqual(load(marker),{"pause":order["sha256"]})
        for value in (dict(station="b"*32),dict(station=self.station,expected="c"*64)):
            with self.assertRaises(Invalid):
                series.observe(order,folder=self.folder,pause=True,**value)
        save(marker,{"pause":"0"*64})
        with self.assertRaises(Invalid):
            self.execute(order,resume=True)
        self.assertEqual(load(marker),{"pause":"0"*64})
        self.assertEqual(len(self.factory.jobs),1)

    def test_series_delta_checks_a_partial_then_new_and_already_done_series(self):
        order=series.prepare(self.spec)[1]["a"]
        self.execute(order,max_jobs=1)
        path=self.root/"previous.json"
        def watch(**opts):
            return series.observe(order,self.station,self.folder,**opts)
        initial=watch()
        save(path,initial)
        quiet=watch(since=path)
        self.assertEqual(quiet["since"],dict(sha256=initial["sha256"],events=0,pauseChanged=False,parts=[]))
        watch(pause=True)
        self.assertTrue(watch(since=path)["since"]["pauseChanged"])
        self.execute(order,resume=True,max_jobs=2)
        advanced=watch(since=path)
        first,second=advanced["since"]["parts"]
        self.assertEqual(first["steps"][0]["previousEvents"],initial["parts"][0]["events"])
        self.assertEqual((first["steps"][0]["starts"],first["steps"][0]["ends"]),(1,1))
        self.assertEqual((second["name"],second["opened"]),("s002-more",True))
        self.assertEqual(advanced["since"]["events"],first["events"]+second["events"])
        self.assertEqual(sum(p.get("events",0) for p in advanced["parts"])-initial["parts"][0]["events"],
                         advanced["since"]["events"])
        save(path,advanced)
        self.execute(order)
        fresh=watch(since=path)
        new,=fresh["since"]["parts"]
        self.assertEqual((new["name"],new["opened"],fresh["pending"]),("s003-file",True,0))
        self.assertEqual(len(self.factory.jobs),4)

    def test_series_delta_rejects_missing_or_changed_history_and_unrelated_status(self):
        order=series.prepare(self.spec)[1]["a"]
        self.execute(order,max_jobs=1)
        path=self.root/"state.json"
        def read(**opts):
            return series.observe(order,self.station,self.folder,**opts)
        initial=read()
        for field in ("order","position","count","identity","duplicate","campaign","legacy","checksum"):
            with self.subTest(field=field):
                item=deepcopy(initial)
                step=item["parts"][0]
                if field=="order":item["order"]="0"*64
                if field=="position":step["positions"][0]["head"]="0"*64
                if field=="count":step["events"]+=1
                if field=="identity":step["name"]=item["parts"][1]["name"]
                if field=="duplicate":step["positions"]*=2
                if field=="campaign":step["campaign"]="0"*32
                if field=="legacy":step.pop("positions")
                item["sha256"]=selection.digest(item) if field!="checksum" else "0"*64
                save(path,item)
                with self.assertRaises(Invalid):
                    read(since=path)
        save(path,initial)
        old=self.folder/order["series"][0]["name"]
        old.rename(self.root/"missing")
        with self.assertRaises(Invalid):
            read(since=path)
        self.assertEqual(len(self.factory.jobs),1)

    def test_series_status_cli_reports_a_compatible_open_legacy_prefix(self):
        order=series.prepare(self.spec)[1]["a"]
        path=self.root/"order.json"
        previous=self.root/"first.json"
        save(path,order)
        def sample(message,index):
            if index==1:
                status=series.observe(order,self.station,self.folder,positions=False)
                self.assertEqual(status["openAttempts"],1)
                save(previous,status)
            return example(message,index)
        self.factory=Factory(self.clock,sample)
        self.factory.unconfirmed=False
        self.execute(order,max_jobs=1)
        with redirect_stdout(StringIO()) as out:
            self.assertEqual(series.main(["status",str(path),"--station",self.station,
                "--out",str(self.folder),"--since",str(previous)]),0)
        result=decode(out.getvalue().encode())
        self.assertEqual(result["since"]["parts"][0]["steps"][0]["ends"],1)
        self.assertEqual(result["productCalls"],0)
        self.assertEqual(len(self.factory.jobs),1)

    def test_pause_between_windows_stops_admission_without_a_phantom_attempt(self):
        self.spec["stations"][0]["windows"]=["00:05-00:25"]
        order=series.prepare(self.spec)[1]["a"]
        wait=self.clock.wait
        def gap(seconds):
            wait(seconds)
            if self.clock.t>=1:
                series.observe(order,self.station,self.folder,pause=True)
        self.clock.wait=gap
        result=self.execute(order,wait=True)
        self.assertEqual((result["issued"],result["exitCode"],result["reason"]),(0,3,"pause"))
        self.assertEqual(series.observe(order,self.station,self.folder)["openAttempts"],0)
        self.assertFalse(self.factory.launches)
        self.clock.wait=wait
        self.assertEqual(self.execute(order,wait=True,resume=True)["issued"],4)

    def test_bad_programmes_do_not_launch_or_create_any_status(self):
        small=dict(name="a",suite="observer-fields",draw="rotate")
        for value in (dict(name="../file"),dict(on=["wrong"]),dict(on=["a","a"]),dict(command="x"),
                      dict(stationsPerCycle=0),dict(stationsPerCycle=True),dict(suite="unknown"),
                      dict(menuWindow=2),dict(root="x")):
            with self.subTest(value=value),self.assertRaises(Invalid):
                series.prepare(dict(self.spec,series=[dict(small,**value)]))
        with self.assertRaises(Invalid):
            series.prepare(dict(self.spec,series=[small,small]))
        with self.assertRaises(Invalid):
            series.prepare(dict(self.spec,stations=self.spec["stations"]*2))
        order=series.prepare(self.spec)[1]["a"]
        for key in ("path","name","option","count","order","extra","slot","root"):
            changed=deepcopy(order)
            part=changed["series"][-1]
            if key=="path":part["name"]="../outside"
            if key=="name":part["matrix"]["name"]="other"
            if key=="option":part["matrix"]["settings"]["target"]="webkit"
            if key=="count":part["tasks"]=True
            if key=="order":changed["series"].reverse()
            if key=="extra":part["matrix"]["settings"]["url"]="untrusted"
            if key=="slot":part["matrix"]["settings"]["station"]="b"*32
            if key=="root":part["directory"]="subfolder"
            part["matrix"]["sha256"]=selection.digest(part["matrix"])
            changed["sha256"]=selection.digest(changed)
            with self.subTest(key=key),self.assertRaises(Invalid):
                self.execute(changed)
        with self.assertRaises(Invalid):
            self.execute(order,expected="0"*64)
        self.assertFalse(self.folder.exists())
        self.assertFalse(self.factory.launches)

    def test_cli_prepares_lists_and_defers_every_series_until_a_future_window(self):
        self.spec["stations"][0]["notBefore"]="2099-01-01T00:00:00Z"
        path=self.root/"spec.json"
        save(path,self.spec)
        output=self.root/"orders"
        args=["prepare",str(path),"--out",str(output)]
        def call(options,code=0):
            with redirect_stdout(StringIO()) as out,redirect_stderr(StringIO()) as err:
                self.assertEqual(series.main(options),code,err.getvalue())
            return decode(out.getvalue()) if code!=1 else None
        report=call(args)
        call(args,1)
        base=[str(output/"order-a.json"),"--station",self.station,"--expect-order",report["orders"]["a"]]
        listing=call(["plan",*base,"--list"])
        self.assertEqual(listing["tasks"],4)
        self.assertEqual(listing["parts"][0]["requests"]["fields"][1]["params"]["field"],"equalization")
        state=call(["run",*base,"--out",str(self.folder)],3)
        self.assertEqual((state["issued"],state["unopenedSeries"]),(0,0))
        self.assertEqual(len(state["returns"]),3)
        self.assertEqual(self.factory.launches,0)
