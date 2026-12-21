"""Receiver-only projections on small, sealed in-memory recordings."""
from copy import deepcopy
import unittest

from lab.codec import encode
from . import packet,pair
from .receive import rows
from .test_fleet import example
from .test_index import seal


def view(data,trace=None):
    doc=example()
    output=doc["stages"]["alpha"]["events"][3]["result"]["observation"]["results"][0]
    guard=dict(closed=True,requests=3,blocked=0,errors=0,aborted=0)
    if trace is not None:
        guard["trace"]=trace
    output["witness"]=dict(guard=guard,measurement=data)
    doc=seal(doc)
    packet.verify(doc)
    row,=rows(doc,stage="alpha")
    return pair._side(row)["modes"][0]


def menu():
    return dict(schema="sherloq.menu-panel/1",scenario="menu-colors.pca",state="preparing",
                status="finished",step="closed",facts=[
        dict(step="menu",values=dict(count=2,canonical=1,shortcuts=1,favorite=True,family="PRIVATE")),
        dict(step="panel",values=dict(bound=True,controls=dict(total=180,visible=63,ids=["PRIVATE"]))),
        dict(step="home",values=dict(documents=2,original=True)),
        dict(step="back",values=dict(bound=True,hasReport=False,hasResult=False,
             controls=dict(visible=4),report=dict(read="absent",text="PRIVATE"))),
        dict(step="closed",values=dict(documents=1,listener=True,dialog="none",original=True))])


def download():
    return dict(schema="sherloq.exports-ui/1",scenario="download-tabs",status="finished",step="finish",
                transfer=dict(key="tabs",received=True,delivered=True,entries=1,attempts=1,diskBytes=43,
                              bytes=42,sha256="b"*64,remaining=1,deleted=False,ms=15.4,notificationError=True,
                              filename="/PRIVATE/file",body="PRIVATE"),
                facts=[dict(step="tabs",values=dict(bytes=43,sha256="a"*64,captured=True,filename="PRIVATE")),
                       dict(step="finish",values=dict(prepared=1,retained=0,cleanup=0,duplicate=False))])


def comparison():
    def result(name,changes,backend,actual):
        return dict(step=name,values=dict(requested=name,view=name,attachmentEvents=1,changes=changes,
                paired=True,ms=5.5,signal="publication",hasResult=True,hasReport=True,
                route=dict(source="usefulWork.actualBackend",actual=actual,signals={"label":"PRIVATE"}),
                report=dict(view=name,newTask=True,source="source",reference="reference",references=1,
                            referenceBound=True,reusedReference=True if changes else None,operation="comparison.image",
                            backend=backend,totalMs=3.25,read="json",status="ok",message="PRIVATE")))
    return dict(schema="sherloq.comparison-pair/1",scenario="comparison-pair",status="finished",step="closed",
        sourceSha256="a"*64,referenceSha256="b"*64,fixture="aligned-edit",seed=112,width=1000,height=1000,
        pixels=dict(format="bitmap-canvas-srgb-rgba8",source=dict(signal="read",bytes=4000000,sha256="c"*64),
                    reference=dict(signal="read",bytes=4000000,sha256="d"*64,path="/PRIVATE")),
        routeView="ssim",route=dict(actual="mixed",text="PRIVATE"),
        facts=[dict(step="panel",values=dict(fields=1,files=0,documents=2,bound=True,ssim=1)),
               dict(step="attached",values=dict(role="reference",events=1,files=1,attached=True)),
               result("normal",0,"cpu","cpu"),result("ssim",1,"webgpu","mixed"),
               dict(step="closed",values=dict(local=True,present=False,closed=True,documents=1,original=True))])


class PairTests(unittest.TestCase):
    def test_registered_panels_survive_reading_without_the_original_mount(self):
        for key in ("colors.pca","m2.trufor-v3","m2.trufor-mini2p"):
            for prefix in ("menu-","panel-"):
                name=prefix+key
                self.assertEqual(view(dict(menu(),scenario=name))["observed"]["scenario"],name)
        for name in ("panel-original","panel-file.similarity","menu-PRIVATE"):
            self.assertNotIn("scenario",view(dict(menu(),scenario=name))["observed"])

    def test_comparison_keeps_two_files_and_two_optional_canvas_reads_separate(self):
        data=comparison()
        before=deepcopy(data)
        record=view(data)
        self.assertEqual(data,before)
        self.assertNotIn(b"PRIVATE",encode(record))
        observed=record["observed"]
        for role,file,pixels in (("source","a","c"),("reference","b","d")):
            self.assertEqual(observed[role+"Sha256"],file*64)
            self.assertEqual(observed["pixels"][role],dict(signal="read",bytes=4000000,sha256=pixels*64))
        self.assertEqual(observed["pixels"]["format"],"bitmap-canvas-srgb-rgba8")
        self.assertEqual(observed["panel"]["files"],0)
        self.assertEqual(observed["attached"]["events"],1)
        self.assertEqual(observed["closed"]["documents"],1)
        self.assertFalse(observed["closed"]["present"])
        del data["pixels"]
        legacy=view(data)["observed"]
        self.assertNotIn("pixels",legacy)
        self.assertEqual(legacy["referenceSha256"],"b"*64)

    def test_comparison_distinguishes_ui_report_and_route_per_view(self):
        data=comparison()
        data["facts"][3]["values"]["view"]="difference"
        observed=view(data)["observed"]
        self.assertEqual(observed["normal"]["route"]["actual"],"cpu")
        self.assertEqual(observed["normal"]["changes"],0)
        self.assertIsNone(observed["normal"]["report"]["reusedReference"])
        ssim=observed["ssim"]
        self.assertEqual((ssim["requested"],ssim["view"],ssim["report"]["view"]),("ssim","difference","ssim"))
        self.assertEqual(ssim["report"]["backend"],"webgpu")
        self.assertEqual(ssim["route"],dict(actual="mixed",source="usefulWork.actualBackend"))
        self.assertEqual((ssim["changes"],ssim["attachmentEvents"],ssim["ms"],ssim["report"]["totalMs"]),
                         (1,1,5.5,3.25))
        self.assertTrue(ssim["report"]["reusedReference"])

    def test_comparison_malformed_and_ambiguous_facts_do_not_fabricate_a_reading(self):
        data=comparison()
        data.update(referenceSha256="PRIVATE",issue={"message":"PRIVATE"},routeView="PRIVATE")
        data["pixels"]["reference"]=dict(signal="unavailable",name="PRIVATE",bytes=-1,sha256="PRIVATE")
        normal=data["facts"][2]["values"]
        normal.update(changes=True,ms=2**53,route={"source":"PRIVATE","actual":"PRIVATE"})
        normal["report"].update(totalMs=True,references=-1,backend="PRIVATE")
        data["facts"].append(deepcopy(data["facts"][3]))
        record=view(data)
        self.assertNotIn(b"PRIVATE",encode(record))
        observed=record["observed"]
        self.assertEqual(observed["pixels"]["reference"],dict(signal="unavailable"))
        self.assertTrue(observed["factsLimited"])
        self.assertTrue(set(observed).isdisjoint({"referenceSha256","ssim","routeView"}))
        self.assertEqual(observed["normal"]["route"],{})
        self.assertTrue(set(observed["normal"]).isdisjoint({"ms","changes"}))
        self.assertTrue(set(observed["normal"]["report"]).isdisjoint({"totalMs","references","backend"}))

    def test_menu_does_not_replace_the_opening_with_the_return(self):
        data=menu()
        before=deepcopy(data)
        record=view(data)
        self.assertEqual(data,before)
        self.assertNotIn(b"PRIVATE",encode(record))
        observed=record["observed"]
        self.assertEqual(observed["menu"],dict(count=2,canonical=1,shortcuts=1,favorite=True))
        self.assertEqual(observed["panel"]["controls"],dict(total=180,visible=63))
        self.assertEqual(observed["back"]["controls"],dict(visible=4))
        self.assertEqual(observed["back"]["report"],dict(read="absent"))
        self.assertFalse(observed["back"]["hasResult"])
        self.assertEqual(observed["home"]["documents"],2)
        self.assertEqual(observed["closed"]["documents"],1)
        self.assertNotIn("http",observed)
        data["state"]="ambiguous"
        data["facts"]=[dict(step="menu",values=dict(count=2))]
        self.assertEqual(view(data)["observed"]["menu"],{"count":2})

    def test_prepared_and_received_bytes_and_cleanup_are_independent(self):
        record=view(download())
        self.assertNotIn(b"PRIVATE",encode(record))
        observed=record["observed"]
        self.assertEqual(observed["prepared"],dict(bytes=43,sha256="a"*64,captured=True))
        self.assertEqual(observed["transfer"],dict(key="tabs",received=True,delivered=True,entries=1,
            attempts=1,diskBytes=43,bytes=42,sha256="b"*64,remaining=1,deleted=False,ms=15.4,notificationError=True))
        self.assertEqual(observed["finish"]["retained"],0)
        data=download()
        del data["transfer"]
        self.assertNotIn("transfer",view(data)["observed"])

    def test_only_http_responses_and_existing_public_path_hashes(self):
        events=[dict(kind="manifest",code=200,assetPathSha256="a"*64,path="/PRIVATE"),
                dict(kind="http",code=404,assetPathSha256="b"*64,resource="PRIVATE"),
                dict(kind="aborted",status=404,code=404),
                dict(kind="http",code=503,assetPathSha256="/PRIVATE"),
                dict(kind="manifest",code=404),dict(kind="http",code="404")]
        record=view(menu(),dict(events=events,omitted={}))
        self.assertNotIn(b"PRIVATE",encode(record))
        self.assertEqual(record["observed"]["http"],[dict(code=200,assetPathSha256="a"*64),
            dict(code=404,assetPathSha256="b"*64),dict(code=503)])
        self.assertNotIn("trace",record["guard"])
        self.assertTrue(record["guard"]["closed"])
        data=view(menu(),dict(events=events[:2]*12,omitted={"http":2}))["observed"]
        self.assertEqual(len(data["http"]),14)
        self.assertEqual(data["httpOmitted"],{"manifest":6,"http":6})

    def test_free_text_invalid_types_and_duplicate_steps_are_not_promoted(self):
        data=download()
        data.update(reason="/PRIVATE",state="PRIVATE",issue={"message":"PRIVATE"},step="PRIVATE")
        data["transfer"].update(sha256="0"*63,bytes=True,deleted=1,ms="PRIVATE",error="/PRIVATE",remaining=2**55)
        data["facts"].append(deepcopy(data["facts"][0]))
        record=view(data)
        self.assertNotIn(b"PRIVATE",encode(record))
        obs=record["observed"]
        self.assertTrue(obs["factsLimited"])
        self.assertNotIn("prepared",obs)
        self.assertTrue(set(obs["transfer"]).isdisjoint({"sha256","bytes","deleted","ms","error","remaining"}))
        data=menu()
        data["facts"]*=40
        self.assertEqual(view(data)["observed"],dict(factsLimited=True,scenario="menu-colors.pca",
                         state="preparing",status="finished",step="closed"))

    def test_unrelated_observations_keep_their_existing_projection(self):
        data=dict(scenario="photograph",input="e"*64,route={"actual":"cpu"})
        self.assertEqual(view(data)["observed"],data)
