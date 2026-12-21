"""Verify sealed local fakes in memory, including a cut gzip stream."""
from contextlib import redirect_stdout
import gc
import gzip
import io
import unittest
from unittest.mock import patch
import weakref

from lab.codec import decode,encode,sha
from . import index,packet
from .test_fleet import example,streams


def seal(doc):
    for stage in doc["stages"].values():
        head=sha(stage["manifest"])
        for n,event in enumerate(stage["events"],1):
            event.update(seq=n,previous=head)
            if event["kind"]=="page-ack":
                event["ack"]["link"]=head
            event.pop("sha256",None)
            head=event["sha256"]=sha(event)
        stage["head"]=head
    return packet.seal({k:v for k,v in doc.items() if k!="sha256"})


def one(doc):
    with streams({"example.json":doc}):
        return next(index.entries(["example.json"]))


class IndexTests(unittest.TestCase):
    def test_interrupted_controls_and_destination_are_bounded(self):
        data=example()
        answer=data["stages"]["alpha"]["events"][3]["result"]["observation"]["results"][0]
        observation=dict(schema="sherloq.clone-controls/1",facts=[
            dict(step="iterations-unavailable"),dict(step="close-unavailable"),
            dict(step="a-private-nickname-unavailable")])
        answer["witness"]=dict(guard=dict(closed=True),measurement=observation)
        line=one(seal(data))
        self.assertIn(dict(code="ui-control-unavailable",stage="iterations-unavailable"),line["incidents"])
        self.assertIn(dict(code="ui-close-unconfirmed",stage="close-unavailable"),line["incidents"])
        self.assertNotIn("a-private-nickname",str(line))
        self.assertTrue(line["incidentsLimited"])
        observation.clear()
        observation["transfer"]=dict(error="destination",delivered=False,received=False,remaining=1)
        line=one(seal(data))
        self.assertIn(dict(code="destination-refused",stage="browser-download"),line["incidents"])
        self.assertNotIn("cleanup-error",line["signals"])

    def test_only_http_responses_become_status_signals(self):
        doc=example()
        answer=doc["stages"]["alpha"]["events"][3]["result"]["observation"]["results"][0]
        events=[dict(kind="http",code=404,phase="home-click",assetPathSha256="a"*64),
                dict(kind="aborted",status=503,code=502),dict(kind="http",code="secret"),
                dict(kind="http",code=600),dict(kind="http",code=399),dict(kind="http",code=404,phase="home-click")]
        answer["witness"]=dict(guard=dict(closed=True,trace=dict(events=events)))
        line=one(seal(doc))
        self.assertEqual({k:v for k,v in line["signals"].items() if k.startswith("http-")},{"http-404":1})
        self.assertEqual(line["incidents"],[dict(code="http-404",stage="home-click")])
        self.assertNotIn("secret",str(line))
        self.assertNotIn("a"*64,str(line))

    def test_duplicates_are_indexed_not_chosen(self):
        full=example()
        names={"a.json":full,"b.json.gz":full,"c.json":example((3,None)),
               "d.json":example(fork_at=3),"e.json":example(campaign="e"*32)}
        with streams(names):
            a,b,c,d,e=index.entries(names)
        self.assertEqual(a["packet"],full["sha256"])
        self.assertEqual(a["station"],"a"*32)
        self.assertEqual(a["timing"],dict(endedAttemptsTimed=2,endedEstimated=0,attemptSecondsSum=1))
        self.assertEqual(b["duplicateOf"],1)
        self.assertEqual(c["sameCampaignAs"],1)
        self.assertEqual(d["sameCampaignAs"],1)
        self.assertNotIn("sameCampaignAs",e)
        self.assertEqual([c["counts"][key] for key in ("withoutStart","withoutOutput","pending","missingModes")],
                         [1,2,2,2])
        self.assertIsNone(c["timing"]["attemptSecondsSum"])
        self.assertEqual(c["signals"]["open-attempt"],1)

    def test_truncated_gzip_and_altered_return_do_not_block_other_files(self):
        bad=example()
        bad["stages"]["alpha"]["head"]="0"*64
        bad=packet.seal({k:v for k,v in bad.items() if k!="sha256"})
        values={"first.json":example(),"private.json.gz":example(),"tampered.json":bad,"last.json":example()}
        cut=gzip.compress(encode(example()),mtime=0)[:-5]
        buf=io.StringIO()
        with streams(values),patch.object(gzip,"compress",return_value=cut),redirect_stdout(buf):
            self.assertEqual(index.main(list(values)),1)
        lines=[decode(s) for s in buf.getvalue().splitlines()]
        self.assertEqual([r["index"] for r in lines],[1,2,3,4])
        self.assertEqual([r["verified"] for r in lines],[True,False,False,True])
        self.assertEqual(lines[-1]["duplicateOf"],1)
        self.assertNotIn("private",buf.getvalue())
        self.assertEqual(set(lines[1]),{"index","verified","reason"})

    def test_mode_reports_and_unknown_routes_are_distinct(self):
        data=example()
        stage=data["stages"]["alpha"]
        rows=stage["requests"]
        rows[0]["modes"]=["accelerated"]
        stage["manifest"]["shard"]["requests"]=[sha(rows)]
        output=stage["events"][3]["result"]["observation"]["results"][0]
        output.update(requested="accelerated",reportedFallback=True,files=[],
                      witness=dict(measurement=dict(gradient=dict(changedPixels=5,checkedPixels=10))))
        beta=data["stages"]["beta"]["events"][3]
        beta["result"]["observation"]["results"][0].update(actual="unknown",functional="not-run")
        beta["error"]=dict(timing="bounded-estimate",code="case-deadline")
        item=one(seal(data))
        self.assertEqual(item["counts"]["reportedWithoutRoute"],1)
        self.assertEqual(item["counts"]["missingModes"],0)
        self.assertEqual(item["timing"],dict(endedAttemptsTimed=1,endedEstimated=1,attemptSecondsSum=.5))
        for k in ("difference","cpu-for-gpu-request","reported-fallback","not-run"):
            self.assertEqual(item["signals"][k],1)

    def test_startup_shutdown_and_privacy_are_independent_of_outcomes(self):
        data=example((1,5))
        phase=data["stages"]["alpha"]["events"]
        phase.append(dict(kind="startup-error",at=phase[0]["at"],error=dict(code="capabilities",detail="/secret")))
        phase=data["stages"]["beta"]["events"]
        phase[1]["device"].update(target="secret",version="secret")
        phase[3]["result"]["observation"]["results"][0].update(error=dict(code="secret",stage="/secret"))
        phase.append(dict(kind="shutdown-error",at=phase[0]["at"],error=dict(code="shutdown-failed")))
        value=seal(data)
        with streams({"private.json":value}),redirect_stdout(io.StringIO()) as buf:
            self.assertEqual(index.main(["private.json"]),0)
        row=decode(buf.getvalue())
        self.assertNotIn("secret",buf.getvalue())
        self.assertTrue(row["incidentsLimited"])
        self.assertEqual({i["code"] for i in row["incidents"]},{"capabilities","shutdown-failed"})
        for key in ("startupErrors","shutdownErrors","unclosedSessions","withoutStart","attempts"):
            self.assertEqual(row["counts"][key],1)

    def test_partial_reply_does_not_count_twice_or_erase_a_prior_fallback(self):
        data=example()
        stage=data["stages"]["alpha"]
        rows=stage["requests"]
        rows[0]["modes"]=["webgpu"]
        stage["manifest"]["shard"]["requests"]=[sha(rows)]
        events=stage["events"]
        events[3]["result"]["observation"]["results"][0].update(requested="webgpu",actual="webgpu")
        previous=dict(requested="webgpu",actual="cpu",reportedFallback=True)
        events.insert(3,dict(kind="pulse",at=events[2]["at"],job=rows[0]["id"],attempt=events[2]["attempt"],
                             elapsed=.1,phase="output",requested="webgpu",partial=dict(inputs=[],output=previous)))
        line=one(seal(data))
        self.assertEqual(line["counts"]["modes"],2)
        self.assertEqual(line["signals"]["previous-cpu-for-gpu-request"],1)
        self.assertEqual(line["signals"]["previous-reported-fallback"],1)
        self.assertNotIn("cpu-for-gpu-request",line["signals"])

    def test_incident_sample_has_a_hard_limit(self):
        data=example()
        records=[dict(kind="pageerror",code="SecurityError",phase=k) for k in sorted(index.STAGES)]
        output=data["stages"]["alpha"]["events"][3]["result"]["observation"]["results"][0]
        output["witness"]=dict(measurement={},guard=dict(trace=dict(events=records)))
        line=one(seal(data))
        self.assertTrue(line["incidentsLimited"])
        self.assertEqual(len(line["incidents"]),index.MAX_INCIDENTS)

    def test_historical_resource_refusal_and_series_exit_have_separate_sources(self):
        data=example()
        stage=data["stages"]["alpha"]
        output=stage["events"][3]["result"]["observation"]["results"][0]
        output.update(witness=dict(measurement={},guard=dict(closed=False)))
        line=one(seal(data))
        self.assertEqual(line["signals"]["resource-close-refused"],1)
        self.assertEqual(line["counts"]["shutdownErrors"],0)
        self.assertEqual(line["counts"]["unclosedSessions"],0)
        self.assertIn(dict(stage="shutdown",code="resource-close-refused"),line["incidents"])
        output["witness"]["guard"]=dict(attemptClosed=False)
        stage["events"][-2]=dict(kind="shutdown-error",at=stage["events"][-2]["at"],
            error=dict(code="shutdown-failed",detail="series-close-resources session=private"))
        line=one(seal(data))
        self.assertNotIn("resource-close-refused",line["signals"])
        self.assertEqual(line["counts"]["shutdownErrors"],1)
        self.assertIn(dict(stage="shutdown",code="series-close-resources"),line["incidents"])
        self.assertNotIn("private",str(line))

    def test_iterator_releases_last_packet_before_fetching_next(self):
        class Doc(dict):
            pass
        refs=[]
        def read(_):
            gc.collect()
            self.assertTrue(all(ref() is None for ref in refs))
            doc=Doc(example())
            refs.append(weakref.ref(doc))
            return doc
        with patch.object(packet,"read",side_effect=read):
            self.assertEqual(len(list(index.entries(range(3)))),3)


if __name__=="__main__":
    unittest.main()
