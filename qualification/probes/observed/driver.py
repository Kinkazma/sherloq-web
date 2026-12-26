"""Adapt the isolated browser instrument to the same scheduler and field journal."""
from __future__ import annotations

import base64
from contextlib import contextmanager, ExitStack
from pathlib import Path
import sys
import tempfile
import time

from lab.codec import json_equal,need
from lab.runtime import Fault,Process,worker_env
from port import PANEL,documents
from port.program import panel_check
from .chart import generate,SIZES


class Instrument(Process):
    unconfirmed=False
    isolated_close_error=None
    wave=None
    position=0
    previous=None
    active=False
    delivery=None
    parts=None

    def bind(self,state):
        self.journal=state
        self.bound=state.plan.profile["limits"]["jobsPerSession"]
        if self.bound>1:
            self.wave=state.plan.profile["name"]

    def slot(self,index):
        return dict(id=self.journal.session,family=self.wave,index=index,reused=index>1)

    def send(self,message,remaining):
        row=self.row=message["row"]
        self.mode,=message["modes"]
        self.attempt=message["attempt"]
        self.parts=None
        request=dict(type="witness",attempt=self.attempt,requested=self.mode)
        if self.wave:
            if self.active or self.unconfirmed or self.position>=self.bound:
                raise Fault("HARNESS_ERROR","series-not-ready")
            request.update(session=self.slot(self.position+1),previous=self.previous)
        if row["kind"]=="interaction":
            request["interaction"]=row["params"]["scenario"]
            if request["interaction"].startswith("private-"):
                request["documents"] = documents.staged(request["interaction"])["files"]
            if request["interaction"].startswith("download-") and any(self.journal.history.values()):
                # This dedicated plan contains only one job. After a lost ACK
                # the browser may already have written the file. Keep the
                # interruption for a targeted replay under a new campaign.
                raise Fault("INTERRUPTED","download-already-attempted")
        else:
            request["row"]=row
            if row.get("native"):
                request["width"],request["height"]=row["native"]
            else:
                size=row["sizeMP"]
                request["width"],request["height"]=SIZES[size]
                raw,identity,pixels=generate(size)
                request["chart"]=dict(bytes=base64.b64encode(raw).decode(),sha256=identity,rgba=pixels)
        self.start_notice=True
        super().send(request,remaining)
        if self.wave:
            self.position+=1
            self.active=True
            self.delivery=True

    def received(self):
        return dict(type="series-received",attempt=self.attempt,session=self.slot(self.position),
                    previous=self.previous,requested=self.mode,case=self.row["id"],sample=self.row.get("sample"))

    def receive(self,remaining):
        if getattr(self,"start_notice",False):
            self.start_notice=False
            detail=dict(phase="instrument",requested=self.mode)
            if self.wave:
                detail["observation"]=dict(session=self.slot(self.position))
            return dict(type="progress",attempt=self.attempt,detail=detail)
        if self.delivery is not None:
            # The worker may already be calculating while the acknowledgement
            # is queued. Its identity must match, even if the host was suspended.
            item=super().receive(remaining)
            if not json_equal(item,self.received()):
                raise Fault("HARNESS_ERROR","series-ack-unbound")
            self.delivery=None
            detail=dict(phase="instrument-received",requested=self.mode,observation=dict(session=item["session"]))
            return dict(type="progress",attempt=self.attempt,detail=detail)
        report=super().receive(remaining)
        if report["type"]=="document-part":
            from capture.document_parts import DocumentParts
            try:
                need(not self.wave and self.row["params"].get("scenario")=="private-batch" and
                     report.get("attempt")==self.attempt and set(report)=={"type","attempt","part"},
                     "Unexpected document part")
                if self.parts is None:
                    self.parts=DocumentParts()
                self.parts.add(report["part"])
            except (TypeError,KeyError,ValueError) as error:
                raise Fault("HARNESS_ERROR","invalid-document-part") from error
            return dict(type="progress",attempt=self.attempt,detail=dict(
                        phase="document-part",requested=self.mode,documentPart=report["part"]))
        if report["type"]!="observed":
            if report["type"]=="result":
                raise Fault("HARNESS_ERROR","missing-instrument-receipt")
            return report
        if report.get("attempt")!=self.attempt or not isinstance(report.get("guard"),dict) or not isinstance(
                report.get("answer"),dict):
            raise Fault("HARNESS_ERROR","instrument-unbound")
        a=report["answer"]
        if self.parts is not None or "documentParts" in a:
            try:
                need(self.parts is not None,"Missing document parts")
                self.parts.finish(a)
            except (TypeError,KeyError,ValueError) as error:
                raise Fault("HARNESS_ERROR","incomplete-document-receipt") from error
        guard=report["guard"]
        if self.wave:
            if (not self.active or not json_equal(guard.get("session"),self.slot(self.position)) or
                "closed" in guard or type(guard.get("attemptClosed")) is not bool or
                type(guard.get("continueSession")) is not bool):
                raise Fault("HARNESS_ERROR","series-unbound")
            self.active=False
            self.previous=self.attempt
            # PageCoordinator retires the process before issuing another job
            # unless the worker acknowledged both release and continued use.
            self.unconfirmed=not guard["continueSession"] or not guard["attemptClosed"] or bool(
                guard.get("errors") or guard.get("blocked") or a.get("fault") or a.get("issue") or
                a.get("cleanupFault") or a.get("status")=="failed")
        elif guard.get("closed") is not True:
            # Deliver the measurement before reporting a resource closure problem.
            # A clean process exit cannot replace a negative or missing instrument receipt.
            self.isolated_close_error=("resource-close-refused" if guard.get("closed") is False
                                       else "resource-close-unconfirmed")
            self.unconfirmed=True
        route=a.get("route") or {}
        base={k:self.row[k] for k in ("id","config","operation","sizeMP","fixture")}
        if a.get("input") or a.get("sourceSha256"):
            base.update(inputs=[a.get("input") or a.get("sourceSha256")])
        mode=dict(requested=self.mode,actual=route.get("actual","unknown"),
                  acceleration=route.get("status","unchecked"),backend=a.get("backend"),outputs=[],
                  witness=dict(guard=report["guard"],measurement=a))
        if route.get("reportedFallback") is True:
            mode["reportedFallback"]=True
        measures=a.get("timing") or {}
        if measures.get("scope")=="batch-with-source-readback":
            mode.update({k:measures[k] for k in ("elapsedMs","batchMs","importMs") if measures.get(k) is not None})
        if a.get("unsupported") or a.get("status")=="excluded":
            mode.update(functional="not-run",reason=a.get("unsupported") or a.get("reason"))
        elif a.get("fault") or a.get("status")=="failed":
            mode.update(functional="failed",error=dict(phase=a.get("step") or a.get("phase"),
                                                       code=a.get("fault") or a.get("reason")))
        else:
            mode["functional"]="reported"
        return dict(type="result",attempt=self.attempt,result=dict(base,results=[mode]))

    def _finish_wave(self):
        # The coordinator has fsynced the last attempt before leaving the
        # context. Bind the physical closure to that session, attempt and link.
        until=time.monotonic()+4
        def remaining():
            left=until-time.monotonic()
            if left<=0:
                raise Fault("TIMEOUT","series-close-timeout")
            return left
        mark=dict(session=self.slot(self.position),attempt=self.attempt,link=self.journal.link)
        super().send(dict(type="finish-series",**mark),remaining)
        while True:
            item=super().receive(remaining)
            # A deadline can expire while the last page callback is in flight.
            # Never promote a late measurement or mistake it for a closure ACK.
            if self.active and item.get("attempt")==self.attempt:
                if self.delivery is not None and json_equal(item,self.received()):
                    self.delivery=None
                    continue
                if item["type"]=="progress":
                    continue
                if item["type"]=="observed":
                    self.active=False
                    continue
            expected=dict(type="series-closed",closed=True,**mark)
            if json_equal(item,expected):
                return
            refused=item.get("refused")
            if refused in ("resources","late-event") and json_equal(
                    item,dict(expected,closed=False,refused=refused)):
                raise Fault("HARNESS_ERROR","series-close-"+refused)
            raise Fault("HARNESS_ERROR","series-close-refused")

    def close(self):
        fault=None
        try:
            if self.wave and self.position:
                self._finish_wave()
        except Fault as problem:
            fault=problem
        finally:
            super().close()
        if self.isolated_close_error:
            raise Fault("HARNESS_ERROR",self.isolated_close_error)
        if self.wave and self.position and (fault or self.returncode!=0):
            code=fault.code if fault else "series-exit"
            raise Fault("HARNESS_ERROR",code,f"session={self.journal.session} index={self.position}")


@contextmanager
def launch(state,target,inputs,*,gpu_launch=None):
    need(inputs is None and target==state.plan.profile["target"],"Wrong instrument")
    photos=bool(state.plan.header["inputs"])
    if photos:
        try:
            panel_check()
        except (ValueError,TypeError,OSError,KeyError) as err:
            raise Fault("HARNESS_ERROR","panel-unavailable") from err
    env=worker_env(PANEL if photos else None)
    family=state.plan.profile["name"]
    count=state.plan.profile["limits"]["jobsPerSession"]
    need(family in ("photos","gradients","interface") and type(count) is int and
         1<=count<=dict(interface=1,photos=8,gradients=9)[family] and photos==(family=="photos"),
         "Invalid instrument series")
    if family=="interface":
        env["SHERLOQ_OBSERVE_UI"]="1"
        if documents.scenarios():
            need(state.plan.profile["scenarios"] == documents.scenarios(), "File selection changed")
            env["SHERLOQ_ORIGINAL_ROOT"] = documents.staged(documents.scenarios()[0])["root"]
        if any(s.startswith("download-") for s in state.plan.profile["scenarios"]):
            need(len(state.plan.profile["scenarios"])==1,"File dispatch requires an isolated scenario")
            env["SHERLOQ_OBSERVE_DOWNLOAD"]="1"
    elif count>1:
        env.update(SHERLOQ_OBSERVE_SERIES=family,SHERLOQ_OBSERVE_COUNT=str(count))
    if gpu_launch:
        need(gpu_launch=="enabled" and target=="chromium","Unsupported GPU request")
        env["SHERLOQ_LAUNCH_GPU"]=gpu_launch
    with ExitStack() as stack:
        tmp=stack.enter_context(tempfile.TemporaryDirectory(dir=state.path,prefix=".work-"))
        env.update(TMPDIR=tmp,TEMP=tmp,TMP=tmp)
        if env.get("SHERLOQ_OBSERVE_DOWNLOAD"):
            (Path(tmp)/"browser-output").mkdir(mode=0o700)
        if target=="firefox" and sys.platform=="darwin":
            env.setdefault("PLAYWRIGHT_BROWSERS_PATH",str(Path.home()/"Library/Caches/ms-playwright"))
            home=Path(tmp)/"home"
            for name in ("Downloads","Documents","Desktop","Music","Movies","Pictures",
                         "Library/Application Support","Library/Caches","Library/Preferences"):
                (home/name).mkdir(parents=True,exist_ok=True)
            env.update(HOME=str(home),CFFIXED_USER_HOME=str(home))
        process=Instrument(["node","probes/observed/worker.mjs",target],env=env)
        stack.callback(process.close)
        process.bind(state)
        yield process
