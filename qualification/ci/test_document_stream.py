"""Large Batch receipts without files, image data, a display or a network."""
import hashlib
import io
import queue
import subprocess
import threading
import unittest
from types import SimpleNamespace as NS

from capture.document_parts import DocumentParts
from capture.facts import facts
from capture.station import Recorder
from lab.codec import ROOT, encode, decode
from lab.journal import MAX_EVENT
from lab.runtime import Fault, MAX_MESSAGE
from probes.observed.driver import Instrument

ATTEMPT = "a"*32
MODE = "auto"


def sample(count=2000, pages=10):
    scope="1"*64
    places=[[1,p,1] for p in range(1,pages+1)]
    records=[dict(state="ready",encoding="pdf-decoded-png",width=1024,height=768,selected=True,
                  pixels=hashlib.sha256(str(n).encode()).hexdigest(),scope=scope,places=places)
             for n in range(count)]
    signals=dict(backend="cpu",cache=dict(result=False),provenance=dict(backend="cpu"),
                 memory=dict(budgetBytes=4294967296,cacheBytes=875008,peakAccountedBytes=1346008526,
                             retainedBytes=4691612))
    names=["clone-0","clone-4"]
    return dict(schema="sherloq.original-files/1",scenario="private-batch",intact=True,binding=scope,
                step="close",closed=True,count=1,pdf=[1],selected=count,unchanged=True,
                elapsedMs=16000*count,status="finished",backends=[dict(id=t,requested=MODE) for t in names],
                imported=dict(images=count,records=records,items=[[1,pages,count]],review=0,selected=count,
                              errors=0,excluded=0,decodedPdf=count,embeddedJpeg=0,busy=False),
                results=dict(studies=1,sift=count,orb=count,outputs=count*2,completed=count*2,flagged=0,errors=0),
                runs=[dict(tool=t,status="done",image=i+1,source="metrics+provenance",signals=signals,
                           actual="cpu",fallback=False,flagged=False,ms=2610) for i in range(count) for t in names],
                views=[dict(image=i+1,visibleMs=1000,decodeMs=8,width=1024,height=768) for i in range(count)])


def frames(answer,attempt):
    program="""import {finishSingle} from './probes/observed/worker.mjs';
    import {readFileSync} from 'node:fs';
    await finishSingle(JSON.parse(readFileSync(0,'utf8')));"""
    return subprocess.check_output(["node","--input-type=module","-e",program],cwd=ROOT,
             input=encode(dict(answer=answer,attempt=attempt,guard=dict(closed=True,errors=0,blocked=0))))


def dispatch(raw,job,attempt,state):
    # Exercise the actual NDJSON reader and progress handler, including a
    # clock sample carrying the same phase but no payload between two parts.
    worker=object.__new__(Instrument)
    worker.p=NS(stdout=io.BytesIO(raw))
    worker.messages=queue.Queue()
    worker.closed=threading.Event()
    worker.row,worker.attempt,worker.mode=job.row,attempt,MODE
    worker._read()
    rec=NS(state=state,profile={"schema":"sherloq.observer/1"})
    watch=NS(elapsed=lambda:.1,phase="document-part",facts=lambda:{})
    clocked=False
    while True:
        event=worker.receive(lambda:1)
        if event["type"]=="result":
            return event["result"]
        Recorder._progress(rec,job,attempt,watch,event["detail"],{})
        if not clocked:
            Recorder._clock_sample(rec,watch,.1)
            clocked=True


class Stream(unittest.TestCase):
    def run_case(self,answer):
        raw=frames(answer,ATTEMPT)
        self.assertLessEqual(max(map(len,raw.splitlines(True))),MAX_MESSAGE)
        events=[]
        def append(kind,**fields):
            event=dict(seq=len(events)+1,at="test",kind=kind,**fields)
            self.assertLess(len(encode(event)),MAX_EVENT)
            events.append(event)
        job=NS(id="test",modes=[MODE],row=dict(id="test",config="ui.private-batch",operation="ui.private-batch",
               sizeMP=0,fixture="private-batch",params=dict(scenario="private-batch")))
        active=dict(job=job.id,attempt=ATTEMPT)
        append("start",**active)
        result=dispatch(raw,job,ATTEMPT,NS(append=append,active=active))
        append("end",**active,phase="end",elapsed=.2,status="RECORDED",final=True,
               result=dict(observation=result,collection="received"))
        req=[dict(job.row,modes=[MODE])]
        row,=facts(req,events)
        self.assertEqual(row["modes"][0]["output"]["witness"]["measurement"],answer)
        return events,req,raw

    def test_small_unchanged(self):
        events,_,raw=self.run_case(sample(2))
        self.assertEqual(len(events),2)
        self.assertNotIn(b'documentParts',raw)

    def test_large_roundtrip_and_interruption(self):
        answer=sample()
        self.assertGreater(len(encode(answer)),MAX_MESSAGE)
        events,req,raw=self.run_case(answer)
        self.assertGreater(len(events),5)
        self.assertIsNone(facts(req,events[:-1])[0]["endSeq"])
        with self.assertRaises(ValueError):
            facts(req,events[:1]+events[2:])
        with self.assertRaises(ValueError):
            facts(req,[*events[:3],dict(events[3],requested="cpu"),*events[4:]])
        first=decode(raw.splitlines()[0])["part"]
        validator=DocumentParts()
        validator.add(first)
        with self.assertRaises(ValueError):
            validator.add(first)
        with self.assertRaises(ValueError):
            validator.finish(decode(raw.splitlines()[-1])["answer"])
        with self.assertRaises(ValueError):
            validator.add(dict(first,index=1,offset=0))
        with self.assertRaises(ValueError):
            validator.add(dict(first,index=1,offset=len(first["rows"]),field="unknown"))
        events[-1]["result"]["observation"]["results"][0]["witness"]["measurement"]=answer
        with self.assertRaises(ValueError):
            facts(req,events)

    def test_many_page_occurrences(self):
        # The payload exceeds even a single journal event.
        answer=sample(2000,130)
        self.assertGreater(len(encode(answer)),MAX_EVENT)
        self.run_case(answer)

    def test_locations_must_match_each_image_before_collection(self):
        for collect in (False,True):
            parts=DocumentParts(collect=collect)
            parts.add(dict(index=0,field="records",offset=0,rows=[{"placeCount":1},{"placeCount":1}]))
            with self.assertRaisesRegex(ValueError,"Extra location"):
                parts.add(dict(index=1,field="places",offset=0,rows=[[0,1,1,1],[0,1,2,1]]))

    def test_foreign_attempt(self):
        job=NS(row=dict(params=dict(scenario="private-batch")))
        fake=dict(type="document-part",attempt="b"*32,part={})
        with self.assertRaisesRegex(Fault,"invalid-document-part"):
            dispatch(encode(fake)+b"\n",job,ATTEMPT,None)
