"""Replay existing protocols in memory. No product, image, browser or journal write."""
from copy import deepcopy
import unittest

from lab.codec import encode
from . import measures,packet,tracking
from .receive import rows
from .test_facts import Log,finish,job,output
from .test_fleet import example
from .test_index import seal


def project(log):
    data=dict(requests=[job(modes=["cpu"],sample=None)],events=log.events)
    doc=dict(plan=dict(steps=[dict(id="step")]),stages=dict(step=data))
    return measures.brief(next(rows(doc)))


class MeasuresTests(unittest.TestCase):
    def setUp(self):
        self.log=Log()
        self.log.add("session",session="s1",deviceId="d")
        self.log.start()

    def test_sealed_observer_replays_counters_without_copying_private_labels(self):
        doc=example()
        end=doc["stages"]["alpha"]["events"][3]
        point=dict(host=dict(heapUsedBytes=0,workers=1),
                   batch=dict(images=0,studies=0,running=False,
                              artifacts=dict(files=0,bytes=0,retainedResultBlobBytes=0,path="PRIVATE")))
        run=dict(operation="inspection.histogram",sessionRuns=2,sessionReused=True,gpuJobs=2,
                 policy=dict(budgetBytes=100,peakAccountedBytes=97,accountedBytes=92,
                             activeReservationBytes=6,cacheBytes=5,retainedBytes=81),
                 registry=dict(operations=2,domains=dict(gpu=dict(owners=1,ownerLabels=["PRIVATE"],pinnedBytes=7))),
                 scheduler=dict(active=dict(gpu=1),queued=0))
        life=dict(phases=dict(before={},cleaned=point),runs=[run],
                  cleanup=[dict(action=key,ok=True,ms=0) for key in ("unload","clear","dispose")])
        end["result"]["observation"]["results"][0]["witness"]=dict(
            guard=dict(attemptClosed=True,continueSession=True,trace=dict(events=[],label="PRIVATE")),
            measurement=dict(lifecycle=life,closed=dict(runner=True,importer=True,artifacts=True)))
        doc=seal(doc)
        packet.verify(doc)
        original=deepcopy(doc)
        row=measures.brief(next(rows(doc,stage="alpha")))
        self.assertEqual(doc,original)
        self.assertNotIn(b"PRIVATE",encode(row))
        self.assertEqual(row["attempts"][0]["tracking"]["confirmation"],"confirmed")
        r=row["modes"][0]["measurement"]
        self.assertTrue(r["guard"]["continueSession"] and r["closed"]["artifacts"])
        self.assertEqual(r["cleanup"],life["cleanup"])
        after=r["memory"]["cleaned"]
        self.assertEqual((after["heapUsedBytes"],after["batch"]["artifacts"]["bytes"]),(0,0))
        self.assertFalse(after["batch"]["running"])
        self.assertIsNone(after["physicalGpuBytes"])
        self.assertIsNone(after["policy"])
        self.assertIsNone(r["memory"]["before"]["batch"])
        run_view,=r["runs"]
        self.assertEqual({k:run_view[k] for k in run["policy"]},run["policy"])
        self.assertEqual(run_view["registry"]["domains"]["gpu"],dict(owners=1,pinnedBytes=7))
        self.assertEqual(run_view["scheduler"],run["scheduler"])
        self.assertTrue(run_view["sessionReused"])

    def test_explicit_refusal_and_non_numeric_counters(self):
        life=dict(runs=[dict(policy=dict(retainedBytes=False),sessionReused=False)],
                  phases=dict(cleaned=dict(host=dict(physicalGpuBytes=2**53,rssBytes=-1),
                                           policy=dict(cacheBytes=0,activeReservationBytes=0))),
                  cleanup=[dict(action="unload",ok=False),dict(action="clear",ok=0,ms=True)],
                  failures=[dict(action="unload",code="RETIREMENT_NACK",message="PRIVATE")])
        r=measures.reading(dict(output=output(lifecycle=life)))
        self.assertEqual(r["cleanup"],[dict(action="unload",ok=False,ms=None),dict(action="clear",ok=None,ms=None)])
        self.assertEqual(r["cleanupFailures"],[dict(action="unload",code="RETIREMENT_NACK")])
        self.assertIsNone(r["runs"][0]["retainedBytes"])
        self.assertFalse(r["runs"][0]["sessionReused"])
        clean=r["memory"]["cleaned"]
        self.assertEqual(clean["policy"],dict(cacheBytes=0,activeReservationBytes=0))
        self.assertIsNone(clean["physicalGpuBytes"])
        self.assertIsNone(clean["rssBytes"])

    def test_direct_and_legacy_modes_do_not_manufacture_batch_retirement(self):
        direct=dict(clients=1,exportsReleased=0,release=False,dispose=True,resultAfterRelease=True)
        r=measures.reading(dict(output=output(residence=dict(direct,loads=["PRIVATE"]))))
        self.assertEqual(r["residence"],direct)
        self.assertIsNone(r["cleanup"])
        self.assertIsNone(measures.reading(dict(output=None)))
        self.assertIsNone(measures.reading(dict(output=output()))["cleanup"])

    def test_internal_graph_restart_followed_by_lost_page_and_new_attempt(self):
        log=self.log
        for retry,n in ((1,888),(2,1),(2,888),(2,889)):
            log.add("pulse",phase="unet",requested="cpu",progress=dict(groupSlot=1,seriesSlot=2,
                    groupAttempt=retry,attempt=retry,slot=retry,completed=n,total=892))
        log.add("pulse",phase="page-loss")
        log.end(dict(status="CRASHED",error=dict(code="page-closed")),final=False)
        log.start(token="next")
        log.add("pulse",requested="cpu",progress=dict(v3Step="recover",v3Slot=1,attempt=2,
                completed=1,total=1,rowsDone=0,restoredUnits=0))
        original=deepcopy(log.events)
        row=project(log)
        self.assertEqual(log.events,original)
        first,second=[a["tracking"] for a in row["attempts"]]
        self.assertEqual(first["state"],"contact-incident")
        self.assertEqual(first["seriesCrossings"],1)
        self.assertEqual(first["lastSeriesComparison"]["priorHigh"],888)
        self.assertEqual(first["lastSeriesComparison"]["observed"],889)
        self.assertNotIn("lastV3",first)
        self.assertNotIn("seriesCrossings",second)
        self.assertEqual(second["lastV3"]["restoredUnits"],0)
        self.assertIsNone(row["modes"][0]["measurement"])

    def test_checkpoint_retains_issuing_attempt_and_clears_wait(self):
        log=self.log
        log.add("pulse",phase="resource-wait",requested="cpu",progress=dict(slot=1,waitStage="waiting"))
        log.checkpoint(output())
        log.end(dict(status="INTERRUPTED"),final=False)
        log.start(token="repair")
        log.end(finish({"fromReceipt":"cpu"},collection="receipts-only"))
        row=project(log)
        self.assertEqual(row["modes"][0]["attempt"],"first")
        first,second=[a["tracking"] for a in row["attempts"]]
        self.assertEqual(first["receipt"],"checkpoint")
        self.assertNotIn("wait",first)
        self.assertEqual(second["receipt"],"receipts-only")

    def test_terminal_activity_overrides_sparse_pulses_and_keeps_missed_ack(self):
        log=self.log
        latest=dict(v3Step="resumed",v3Slot=1,attempt=3,completed=1,total=1,rowsDone=12,restoredUnits=1)
        log.add("pulse",requested="cpu",progress=dict(latest,v3Step="recover",restoredUnits=0))
        activity=dict(heartbeatMisses=1,tracking=dict(signal="heartbeat",advances=9,uiAdvances=2,lastV3=latest))
        log.end(finish(output(),collection="received",activity=activity),delivery=dict(attempt="first"))
        current=project(log)["attempts"][0]["tracking"]
        self.assertEqual(current,dict(tracking.reading(log.events),confirmation="pending"))
        self.assertEqual((current["state"],current["contactIncident"]),("received","missed-ack"))
        self.assertEqual(current["lastV3"],latest)
        log.add("shutdown-error",error=dict(code="unconfirmed-page-link"))
        current=project(log)["attempts"][0]["tracking"]
        self.assertEqual(current["confirmation"],"unconfirmed")

    def test_storage_incident_is_not_a_new_confirmed_receipt(self):
        log=self.log
        incident=finish(output(),collection="received")
        log.end(incident,final=False,storageIncident=incident)
        self.assertIsNone(project(log)["attempts"][0]["tracking"]["receipt"])


if __name__=="__main__":
    unittest.main()
