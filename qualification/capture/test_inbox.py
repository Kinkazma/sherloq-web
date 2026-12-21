"""Private multi-return searches on test documents, no browser or network."""
from contextlib import redirect_stdout
import io
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from lab.codec import Invalid,decode,encode,load
from . import inbox,packet,selection,test_packet
from .test_fleet import example,expected
from .test_index import seal


class InboxTests(unittest.TestCase):
    def setUp(self):
        work=tempfile.TemporaryDirectory()
        self.addCleanup(work.cleanup)
        self.root=Path(work.name).resolve()
        self.source=self.root/"private"
        self.source.mkdir()
        self.a=self.source/"a"/"return.json.gz"
        self.b=self.source/"b"/"return.json.gz"

    def cli(self,*argv,code=0):
        stream=io.StringIO()
        with redirect_stdout(stream):
            self.assertEqual(inbox.main(list(map(str,argv))),code,stream.getvalue())
        return decode(stream.getvalue().encode())

    def test_paginated_search_matches_stable_references_after_rename(self):
        packet.write(self.a,example())
        packet.write(self.b,example(campaign="e"*32))
        one=self.cli("find",self.source,"--limit",1)
        self.assertEqual((one["files"],one["matchingRows"],one["nextOffset"]),(2,4,1))
        tail=self.cli("find",self.source,"--offset",1)
        self.assertEqual(len(tail["rows"]),3)
        self.assertIsNone(tail["nextOffset"])
        self.assertNotIn(str(self.root),str(one))
        ref=one["rows"][0]["ref"]
        moved=self.b.parent/"renamed.json.gz"
        self.a.rename(moved)
        result=self.cli("read",self.source,"--ref",ref)
        self.assertEqual(result["task"]["case"],"alpha")
        self.assertEqual(result["packet"],example()["sha256"])
        self.assertIn("attempts",self.cli("read",self.source,"--ref",ref,"--full")["task"])
        self.cli("read",self.b,"--ref",ref,code=2)

    def test_prefix_and_complete_need_the_roster_for_tallying(self):
        full=example()
        packet.write(self.a,example((4,0)))
        packet.write(self.b,full)
        raw=inbox.search([self.source,self.b])
        self.assertEqual((raw["duplicates"],raw["extraSnapshots"],raw["matchingRows"]),(1,1,4))
        roster=self.root/"expected.json"
        roster.write_bytes(encode(expected(full)))
        checked=self.cli("find",self.source,self.b,"--expected",roster)
        self.assertEqual((checked["packets"],checked["duplicates"],checked["matchingRows"]),(1,1,2))
        self.assertEqual(checked["roster"]["complete"],1)
        self.assertEqual(checked["roster"]["relations"],{"continued":1})
        self.assertEqual(checked["roster"]["coveredFiles"],1)
        self.assertEqual(checked["roster"]["selectedFiles"],1)
        self.assertNotIn("extraSnapshots",checked)
        self.cli("find",self.a,"--expected",roster,code=3)
        conflict=self.source/"third.json.gz"
        packet.write(conflict,example(fork_at=4,branch="other"))
        ambiguous=self.cli("find",self.source,"--expected",roster,code=1)
        self.assertEqual(ambiguous["roster"]["conflicts"],1)
        self.assertEqual(ambiguous["rows"],[])

    def test_complementary_files_contribute_only_the_bound_steps(self):
        packet.write(self.a,example((7,None)))
        packet.write(self.b,example((None,7)))
        view=inbox.search([self.source],expected=expected(example()))
        self.assertEqual((view["packets"],view["matchingRows"]),(2,2))
        self.assertEqual(view["roster"]["relations"],{"complementary":1})
        self.assertEqual((view["matchingCampaigns"],view["matchingPackets"]),(1,2))
        self.assertEqual([(v["file"],v["stage"]) for v in view["rows"]],[(1,"alpha"),(2,"beta")])
        self.assertTrue(all(v["attempts"]==1 for v in view["rows"]))

    def test_legacy_error_text_does_not_change_totals_with_pagination(self):
        doc=example()
        doc["stages"]["beta"]["events"][3]["error"]="old private exception"
        packet.write(self.a,seal(doc))
        for offset in range(2):
            page=inbox.search([self.a],limit=1,offset=offset)
            self.assertEqual((page["matchingRows"],page["rejected"]),(2,0))
            self.assertNotIn("private exception",str(page))
        self.assertEqual(page["rows"][0]["lastIncident"],dict(phase="complete",code=None))

    def test_route_filter_on_history_shows_the_prior_matching_observation(self):
        doc=example()
        data=doc["stages"]["alpha"]
        log=data["events"]
        frame=log[2]
        log.insert(3,dict(kind="pulse",at=frame["at"],job=frame["job"],attempt=frame["attempt"],
                     requested="cpu",elapsed=.1,phase="output",partial=dict(inputs=[],
                     output=dict(requested="cpu",actual="mixed"))))
        packet.write(self.a,seal(doc))
        self.assertEqual(inbox.search([self.a],actual="mixed")["rows"],[])
        hit,=inbox.search([self.a],actual="mixed",requested="cpu",history=True)["rows"]
        self.assertEqual(hit["routes"],[["cpu","cpu"]])
        self.assertEqual(hit["matchedPrevious"],[dict(actual="mixed",requested="cpu",seq=4)])
        self.assertFalse(inbox.search([self.a],actual="mixed",requested="auto",history=True)["rows"])

    def test_last_panel_step_not_an_intermediate_visit_and_no_duplicate_driver_error(self):
        for path,final in ((self.a,"exif-dump"),(self.b,"c2pa-close")):
            doc=example()
            log=doc["stages"]["alpha"]["events"]
            start=log[2]
            log.insert(3,dict(kind="pulse",at=start["at"],attempt=start["attempt"],
                             job=start["job"],phase="exif-dump",elapsed=.1))
            log[4]["phase"]=final
            mode=log[4]["result"]["observation"]["results"][0]
            measured=dict(step=final,status="finished",facts=[dict(step="exif-dump",values={"name":"private"})])
            if path==self.a:
                measured.update(status="failed",reason="wait")
                mode.update(functional="failed",error=dict(phase=final,code="wait"))
            mode["witness"]=dict(measurement=measured)
            packet.write(path,seal(doc))
        normal=self.cli("find",self.source)
        self.assertNotIn("matchedStops",normal["rows"][0])
        target=self.cli("find",self.source,"--phase","exif-dump","--reason","wait")
        hit,=target["rows"]
        self.assertEqual((target["matchingRows"],hit["ref"]),(1,normal["rows"][0]["ref"]))
        self.assertEqual(hit["matchedStops"],[dict(phase="exif-dump",reason="wait",source="observer",
                                                   seq=5,status="failed")])
        self.assertNotIn("private",str(target))
        for option,value in (("--phase","exif-dump"),("--reason","wait"),("--phase","c2pa-close")):
            self.assertEqual(self.cli("find",self.source,option,value)["matchingRows"],1)
        self.assertFalse(inbox.search([self.source],phase="exif",reason="wait")["rows"])
        self.assertFalse(inbox.search([self.source],phase="EXIF-dump")["rows"])

    def test_stop_pair_never_joins_another_source_or_previous_output(self):
        doc=example()
        log=doc["stages"]["alpha"]["events"]
        start=log[2]
        log.insert(3,dict(kind="pulse",at=start["at"],job=start["job"],attempt=start["attempt"],
                   requested="cpu",elapsed=.1,phase="output",partial=dict(inputs=[],
                   output=dict(requested="cpu",actual="mixed",error=dict(stage="prior",code="wait")))))
        mode=log[4]["result"]["observation"]["results"][0]
        mode.update(error=dict(code="wait",phase="export"),witness=dict(measurement=dict(
            step="exif-dump",status="failed",reason="unavailable",issue=dict(code="missing",stage="batch"))))
        log[4]["error"]=dict(stage="shutdown",code="broken-pipe",detail="private")
        packet.write(self.a,seal(doc))
        for phase,reason in (("exif-dump","wait"),("exif-dump","missing"),("export","unavailable"),
                             ("shutdown","wait"),("complete","broken-pipe"),("prior","wait")):
            self.assertFalse(inbox.search([self.a],phase=phase,reason=reason)["rows"])
        self.assertFalse(inbox.search([self.a],actual="mixed",history=True,phase="export",reason="wait")["rows"])
        self.assertFalse(inbox.search([self.a],actual="cpu",phase="shutdown",reason="broken-pipe")["rows"])
        for phase,reason,origin in (("export","wait","mode"),("batch","missing","issue"),
                                    ("prior","wait","mode"),("shutdown","broken-pipe","attempt")):
            row,=inbox.search([self.a],phase=phase,reason=reason,history=True)["rows"]
            self.assertEqual(row["matchedStops"][0]["source"],origin)
            self.assertNotIn("private",str(row))

    def test_retry_errors_and_lost_attempt_keep_separate_bounded_evidence(self):
        doc=example((3,0))
        log=doc["stages"]["alpha"]["events"]
        start=log.pop()
        for n in range(7):
            token=f"{n+10:032x}"
            log.append(dict(start,attempt=token))
            log.append(dict(kind="end",at=start["at"],attempt=token,job=start["job"],elapsed=.1,
                      phase="decode",status="TIMEOUT",result=None,final=False,
                      error=dict(code="no-contact",detail="private")))
        log.append(start)
        for name in ("early","last"):
            log.append(dict(kind="pulse",phase=name,elapsed=.2,at=start["at"],job=start["job"],
                            attempt=start["attempt"]))
        packet.write(self.a,seal(doc))
        report=self.cli("find",self.a,"--reason","no-contact","--phase","decode")
        self.assertEqual(report["matchingRows"],1)
        row,=report["rows"]
        self.assertEqual([x["seq"] for x in row["matchedStops"]],[16,14,12,10,8])
        self.assertEqual(row["remainingStops"],2)
        self.assertNotIn("private",str(row))
        self.assertFalse(inbox.search([self.a],phase="last",reason="no-contact")["rows"])
        self.assertFalse(inbox.search([self.a],phase="early")["rows"])
        current,=inbox.search([self.a],phase="last")["rows"]
        self.assertEqual(current["matchedStops"],[dict(source="open",seq=19,status=None,phase="last",reason=None)])

    def test_stop_filters_accept_only_identifiers_and_never_emit_free_text(self):
        for args in (("--phase",""),("--phase","../file"),("--reason","raw text"),
                     ("--reason","e"*121),("--phase","output","--aborted"),("--reason","wait","--resource","a.js")):
            self.assertEqual(self.cli("find",self.a,*args,code=2),dict(error="cannot-find",productCalls=0))
        doc=example()
        mode=doc["stages"]["alpha"]["events"][3]["result"]["observation"]["results"][0]
        mode["witness"]=dict(measurement=dict(phase="input",status="private path",fault="/tmp/private"))
        packet.write(self.a,seal(doc))
        hit,=inbox.search([self.a],phase="input")["rows"]
        self.assertEqual(hit["matchedStops"],[dict(source="observer",seq=4,phase="input",reason=None,status=None)])
        self.assertNotIn("private",str(hit))

    def test_abort_after_headers_is_one_diagnostic_across_cumulative_snapshots(self):
        doc=example()
        events=doc["stages"]["alpha"]["events"]
        event=dict(kind="request",cause="aborted",file="png-stream.wasm",status=200,message="private")
        for n in (1,2):
            events.insert(2+n,dict(kind="pulse",at=events[2]["at"],job=events[2]["job"],
                attempt=events[2]["attempt"],elapsed=n/10,phase="output",diagnostics={"warnings":[event]}))
        events[5]["result"]["warnings"]=[event]
        packet.write(self.a,seal(doc))
        ordinary=self.cli("find",self.a)
        self.assertNotIn("requestSignals",ordinary["rows"][0])
        self.assertEqual(self.cli("find",self.a,"--flag","request-aborted")["matchingRows"],0)
        result=self.cli("find",self.a,"--aborted","--resource","png-stream.wasm","--flag","warning")
        self.assertEqual(result["matchingRows"],1)
        hit,=result["rows"]
        self.assertEqual(hit["ref"],ordinary["rows"][0]["ref"])
        self.assertEqual(hit["requestSignals"],[dict(kind="aborted",source="diagnostic",status=200)])
        self.assertNotIn("private",str(result))
        self.assertNotIn("png-stream.wasm",str(result))
        self.assertEqual(self.cli("find",self.a,"--resource","PNG-stream.wasm")["matchingRows"],0)

    def test_response_and_other_cancellation_do_not_imply_a_cancelled_resource(self):
        doc=example()
        result=doc["stages"]["alpha"]["events"][3]["result"]
        result["browserEvents"]=[dict(kind="response",file="target.js",status=404)]
        result["warnings"]=[dict(kind="request",file="other.js",status=200,cause="aborted")]
        result["observation"]["results"][0]["witness"]=dict(guard=dict(closed=True,aborted=1))
        packet.write(self.a,seal(doc))
        response,=self.cli("find",self.a,"--resource","target.js")["rows"]
        self.assertEqual(response["requestSignals"],[dict(kind="http",source="diagnostic",status=404)])
        self.assertEqual(self.cli("find",self.a,"--resource","target.js","--aborted")["matchingRows"],0)
        hit,=self.cli("find",self.a,"--aborted")["rows"]
        self.assertEqual(hit["requestSignals"],[dict(kind="aborted",source="diagnostic",status=200),
                                                dict(kind="aborted",source="observer")])

    def test_page_trace_and_pulse_are_same_signal_even_if_output_is_lost(self):
        doc=example((7,3))
        event=dict(kind="aborted",code="ERR_ABORTED",resource="libraries.pack",status=200,request=9)
        for stage in doc["stages"].values():
            log=stage["events"]
            log.insert(3,dict(kind="pulse",at=log[2]["at"],job=log[2]["job"],attempt=log[2]["attempt"],
                   elapsed=.05,phase="input",progress=dict(observation=dict(pageEvents=[event]))))
        result=doc["stages"]["alpha"]["events"][4]["result"]
        trace=dict(events=[event,dict(kind="http",resource="other.js",code=503),
                           dict(kind="aborted",resource="wasm",status=200)])
        result["observation"]["results"][0]["witness"]=dict(guard=dict(closed=True,aborted=2,trace=trace))
        packet.write(self.a,seal(doc))
        matches=self.cli("find",self.a,"--aborted","--resource","libraries.pack")
        self.assertEqual(matches["matchingRows"],2)
        for row in matches["rows"]:
            self.assertEqual(row["requestSignals"],[dict(kind="aborted",source="observer",status=200)])
        self.assertIn("open-attempt",matches["rows"][1]["flags"])
        self.assertFalse(inbox.search([self.a],resource="other.js",aborted=True)["rows"])
        self.assertFalse(inbox.search([self.a],resource="png-stream.wasm",aborted=True)["rows"])
        only,=inbox.search([self.a],resource="other.js")["rows"]
        self.assertEqual(only["requestSignals"],[dict(kind="http",source="observer",status=503)])

    def test_resource_filter_accepts_only_an_exact_basename_and_bounds_distinct_signals(self):
        for name in ("", "wasm", ".", "..", ".profile", "asset..wasm", "/private/f.js", "dir/f.js",
                     "dir\\f.js", "f.js?key", "*.wasm", "https://local/a.js", "a"*120+".js"):
            result=self.cli("find",self.a,"--resource",name,code=2)
            self.assertEqual(result,dict(error="cannot-find",productCalls=0))
        doc=example()
        result=doc["stages"]["alpha"]["events"][3]["result"]
        result["browserEvents"]=[dict(kind="response",file="x.js",status=n) for n in range(400,425)]
        result["warnings"]=[dict(kind="request",cause="aborted",file="x.js",status="private")]
        packet.write(self.a,seal(doc))
        row,=inbox.search([self.a],resource="x.js")["rows"]
        self.assertEqual(len(row["requestSignals"]),8)
        self.assertTrue(row["requestSignalsLimited"])
        self.assertIn(dict(kind="aborted",source="diagnostic"),row["requestSignals"])
        self.assertNotIn("private",str(row))

    def test_broken_return_does_not_hide_the_next_file(self):
        self.a.parent.mkdir()
        self.a.write_bytes(b"broken")
        packet.write(self.b,example())
        hidden=self.source/"other.json"
        hidden.write_bytes(b"not a return")
        view=self.cli("find",self.source,"--step","beta","--actual","cpu",code=1)
        self.assertEqual(view["rejectedPositions"],[1])
        self.assertEqual((view["matchingRows"],view["rows"][0]["case"]),(1,"beta"))
        self.assertEqual(self.cli("find",self.b,"--step","other")["matchingRows"],0)
        self.assertEqual(self.cli("find",self.b,"--requested","webgpu")["matchingRows"],0)
        self.assertEqual(self.cli("find",self.b,"--flag","not-run")["matchingRows"],0)
        self.assertEqual(self.cli("find",self.b,"--flag","received")["matchingRows"],2)
        for args in (["--offset","-1"],["--limit","101"],["--limit","0"]):
            self.cli("find",self.source,*args,code=2)

    def test_unrelated_data_and_links_stay_out(self):
        packet.write(self.a,example())
        hidden=self.root/"hidden.json.gz"
        packet.write(hidden,example(campaign="f"*32))
        try:
            self.b.parent.mkdir()
            self.b.symlink_to(hidden)
            (self.source/"loop").symlink_to(self.source,target_is_directory=True)
        except (OSError,NotImplementedError):
            return
        self.assertEqual(list(inbox.discover([self.source])),[self.a])
        with self.assertRaises(Invalid):
            list(inbox.discover([self.b]))

    def test_each_filtered_page_is_bounded_and_never_contains_an_exception_body(self):
        original=example()
        event=original["stages"]["alpha"]["events"][3]
        event["result"]["observation"]["results"][0]["witness"]=dict(guard=dict(closed=True,
            trace=dict(events=[dict(code=404,kind="http",extra="private token"*4096)])))
        packet.write(self.a,seal(original))
        view=inbox.search([self.source],flag=["http-404"])
        self.assertEqual(view["matchingRows"],1)
        self.assertNotIn("private token",str(view))
        self.assertLess(len(encode(view)),1024)

    def test_selection_replays_only_on_explicit_separate_invocation(self):
        controls=test_packet.Case()
        self.addCleanup(controls.doCleanups)
        controls.setUp()
        controls.program.execute()
        source=packet.collect(controls.program)
        packet.write(self.a,source)
        first=self.cli("find",self.source,"--step","first")["rows"][0]
        dest=self.root/"choice.json"
        with patch("capture.station.Collection.execute",side_effect=AssertionError("Selection ran a task")):
            info=self.cli("select",self.source,"--ref",first["ref"],"--candidate","--out",dest)
            self.cli("select",self.source,"--ref",first["ref"],"--candidate","--out",dest,code=2)
            self.cli("select",self.source,"--ref","0"*64,"--out",dest,code=2)
        self.assertEqual((info["productCalls"],info["tasks"]),(0,1))
        order=load(dest)
        self.assertEqual(order["origin"]["packet"],source["sha256"])
        self.assertTrue(order["candidate"])
        self.assertEqual(info["selection"],order["sha256"])
        trial=controls.build("rerun",selection.suite(order),selection=order)
        trial.execute()
        self.assertEqual(selection.parent(packet.collect(trial),source)["tasks"],1)
