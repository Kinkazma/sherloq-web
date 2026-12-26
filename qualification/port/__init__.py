"""Page-driven loopback runner. Reuses the same queue, deadlines and replay verifier."""
from __future__ import annotations

from contextlib import contextmanager, ExitStack
import os
import sys
import tempfile
import time
from pathlib import Path

from lab.codec import file_sha, load, need, sha, json_equal
from lab.plan import compile_plan, source_signature
from lab.report import publish, snapshot, verify as verify_report
from lab.runtime import Fault, Process, Stop, worker_env
from lab.supervisor import Coordinator
from lab.suite import enclosing
from plans import catalog
from relay import LeasedState
from .receipts import DRILLS, PROTOCOL, Journal, delivery, greeting
from . import album
from .panels import PANEL, PANEL_HASH, SCIENCE_HASH, PAIRS_HASH, binding, manifest, from_pipe, local_attachment

HERE=Path(__file__).resolve().parent
TARGETS=("chromium","chrome","firefox","webkit")


def signature(drill):
    need(drill in DRILLS,"Unknown local drill")
    names=("channel.mjs","frame.mjs","gateway.mjs","page.mjs","worker.mjs","request-events.mjs","sources.mjs",
           "registry.mjs","paired.mjs","panels.mjs","panels.py","album.py","album.mjs","__init__.py","__main__.py","receipts.py")
    return sha(dict(schema=PROTOCOL,source=source_signature(),drill=drill,
                    relay=file_sha(HERE.parent/"relay"/"__init__.py"),
                    driver={name:file_sha(HERE/name) for name in names}))


def prepare(profile,target=None,drill="none",*,photos=False):
    need(type(photos) is bool,"Only the registered pack can be selected")
    digest=binding(profile) if photos else None
    p=compile_plan(profile,target=target,source=signature(drill),input_path=manifest(digest))
    need(p.profile["target"] in TARGETS and p.header["inputs"]==digest,
         "Local page target or inputs unavailable")
    need(not photos or all(j.row["kind"]=="analysis" and j.row.get("native") and
         j.row.get("fixture")=="photograph" and j.row.get("sample") and (not j.row.get("auxiliaryHashes") or
         digest==SCIENCE_HASH and j.row["auxiliaryHashes"]==p.profile["select"].get("nativeAuxiliary"))
         for j in p.jobs),"The registered panel is reserved for native photo controls")
    for j in p.jobs:
        r=j.row
        need(drill=="none" or (r["kind"]=="analysis" and r["sizeMP"]==1 and
             r["config"] in ("file.digest","file.hex","metadata.location","metadata.structure")),
             "Use the portable or portable-color 1 MP controls to rehearse a disruption")
        if j.blocked():
            need(drill=="none","A blocked task cannot exercise a page disruption")
            continue  # The shared queue records the explicit exclusion without sending the row.
        need(r["runnable"] and not r.get("expectedReferences")
             and (photos or (not r.get("sample") and (r["fixtureSource"]=="synthetic" or
             r["kind"]=="studio" and r["fixtureSource"]=="lesson" and r["params"]["scenario"]=="tutorial-ela"))),
             "Use synthetic inputs, the tutorial or the registered photographic controls")
    return p


class LeasedPage(Journal, LeasedState):
    """Same durable page transport with a local lease in the journal anchor."""

    def _apply(self,e):
        if e["kind"]=="session":
            need(json_equal(e["sample"].get("relay"),self.manifest["relay"]) and
                 e["deviceId"]==self.capability,"Page session differs from its lease")
        super()._apply(e)


class Peer(Process):
    worker_args=()

    def __init__(self,target,drill,launch,journal,stack):
        self.handshake=None
        self.pending=None
        self.last=0
        self.retries=0
        self.unconfirmed=False
        self.journal=journal
        digest=journal.plan.header["inputs"]
        env=worker_env(manifest(digest))
        if album.active(digest):
            env["SHERLOQ_ALBUM_DIGEST"]=digest
        self.pipeline=digest in (SCIENCE_HASH,PAIRS_HASH) and os.environ.get("SHERLOQ_PANEL_PIPE")=="1"
        need(digest!=PAIRS_HASH or self.pipeline,"Private pairs require a dedicated pipe")
        if self.pipeline:
            need("SHERLOQ_PANEL_ROOT" not in os.environ and not sys.stdin.isatty(),"Provide one panel source")
            env["SHERLOQ_PANEL_PIPE"]="1"
        if digest==SCIENCE_HASH and "SHERLOQ_PANEL_ROOT" in os.environ:
            env["SHERLOQ_PANEL_ROOT"]=os.environ["SHERLOQ_PANEL_ROOT"]
        if digest==SCIENCE_HASH and (auxiliary:=journal.plan.profile["select"].get("nativeAuxiliary")):
            attachment=local_attachment(auxiliary,os.environ)
            if not attachment:
                raise Fault("HARNESS_ERROR","panel-attachment-missing")
            env["SHERLOQ_PANEL_AUXILIARY"]=attachment
        if target=="firefox" and sys.platform=="darwin":
            # Mirror the ephemeral home in lab.runtime.worker. Never use a
            # real Firefox profile or create directories in the user's home.
            env.setdefault("PLAYWRIGHT_BROWSERS_PATH",str(Path.home()/"Library/Caches/ms-playwright"))
            home=Path(stack.enter_context(tempfile.TemporaryDirectory(prefix="sherloq-page-")))
            for name in ("Downloads","Documents","Desktop","Music","Movies","Pictures",
                         "Library/Application Support","Library/Caches","Library/Preferences"):
                (home/name).mkdir(parents=True,exist_ok=True)
            env.update(HOME=str(home),CFFIXED_USER_HOME=str(home))
        if launch:
            need(target=="chromium" and launch=="enabled","Invalid GPU setting")
            env["SHERLOQ_LAUNCH_GPU"]=launch
        self.drill=drill
        super().__init__(["node",str(HERE/"worker.mjs"),target,drill,*self.worker_args],env=env)

    def send(self,body,remaining):
        if self.pipeline and body.get("row",{}).get("sample"):
            remaining()
            try:
                body=dict(body,panelBytes=from_pipe(body["row"],sys.stdin.buffer,sys.stderr.buffer,remaining,
                                                    digest=self.journal.plan.header["inputs"]))
            except (OSError,ValueError) as err:
                raise Fault("HARNESS_ERROR","panel-stream-unavailable") from err
        super().send(body,remaining)

    def _pull(self,remaining):
        event=super().receive(remaining)
        if event["type"]=="page-drill":
            event.pop("type")
            self.journal.append("page-drill",incident=event)
            event=super().receive(remaining)
        return event

    def receive(self,remaining):
        event=self._pull(remaining)
        wire=event.pop("wire",None)
        if event["type"]=="ready":
            if self.handshake or not greeting(wire):
                raise Fault("HARNESS_ERROR","page-handshake")
            self.handshake=dict(wire,drill=self.drill)
        elif event["type"]=="result" or event["type"]=="progress" and event.get("detail",{}).get("receipt"):
            stage="end" if event["type"]=="result" else "checkpoint"
            if (self.pending or not self.handshake or not delivery(wire,self.handshake["session"],
                    event.get("attempt"),stage,self.last,self.retries)):
                raise Fault("HARNESS_ERROR","page-receipt")
            self.pending=wire
            self.last=wire["serial"]
            self.retries=wire["previousRetransmissions"]
        elif wire is not None:
            raise Fault("HARNESS_ERROR","unbound-page-receipt")
        return event

    def confirm(self,link):
        until=time.monotonic()+2
        def remaining():
            left=until-time.monotonic()
            if left<=0:
                raise Fault("TIMEOUT","commit-timeout",retry=True)
            return left
        token,self.pending=self.pending,None
        try:
            self.send(dict(type="commit",token=token,link=link),remaining)
            if token["kind"]=="end":
                message=self._pull(remaining)
                expected={"type":"page-confirmed","token":token,"link":link}
                if not json_equal(message,expected):
                    raise Fault("HARNESS_ERROR","wrong-page-confirmation")
                return dict(token=token,link=link)
        except Fault:
            if token["kind"]=="checkpoint":
                raise
            self.unconfirmed=True


class PageCoordinator(Coordinator):
    def _execute(self,process,job):
        restart=super()._execute(process,job)
        return restart or process.unconfirmed

    def _recover(self):
        super()._recover()
        if self.state.outstanding and not self.state.shutdown_failed:
            self.state.append("shutdown-error",error={"stage":"shutdown","code":"unconfirmed-page-link"})


def execute(plan,output,*,drill="none",index=1,parts=1,wait=False,resume=False,max_jobs=0,max_seconds=0,
            notify=None,lease=None,station=None):
    need(plan.header["harness"]==signature(drill),"Changed code or disruption policy")
    approved=prepare(plan.profile,drill=drill,photos=bool(plan.header["inputs"]))
    need(json_equal(plan.header,approved.header) and
         json_equal([j.request() for j in plan.jobs],[j.request() for j in approved.jobs]),
         "Page jobs differ from the approved selection")
    need(all(type(k) is int and k>=0 for k in (max_jobs,max_seconds)),"Invalid page limit")
    plan=approved
    output=Path(output).resolve()
    need(not enclosing(output),"Continue a suite at its own root")
    if plan.header["inputs"]==PANEL_HASH:
        for sample in load(PANEL)["samples"]:
            f,=sample["files"]
            path=PANEL.parent/f["path"]
            need(path.resolve()==path and path.is_file() and path.stat().st_size<=1024**2 and
                 file_sha(path)==f["sha256"],"Packaged input differs from the control")
    if lease is not None:
        need(drill=="none" and ((index,parts)==(1,1) or (index,parts)==(lease["index"],lease["total"])),
             "Use the fraction and runner on the lease")
        state=LeasedPage(output,plan,lease,station=station)
    else:
        need(station is None,"An executor station requires a lease")
        jobs,scope=plan.shard(index,parts)
        state=Journal(output,plan,scope,jobs,drill=drill)
    stop=Stop(output)
    with state.writer() as journal:
        if resume and stop.path.exists():
            need(not stop.path.is_symlink() and load(stop.path)=={"pause":plan.fingerprint},
                 "Unrecognized pause marker")
            stop.path.unlink()
        @contextmanager
        def launch(target,inputs,*,gpu_launch=None):
            need(inputs is None,"External sources unavailable in page pilot")
            active=drill if journal.sessions==0 else "none"
            with ExitStack() as stack:
                peer=Peer(target,active,gpu_launch,journal,stack)
                journal.agent=peer
                try:
                    yield peer
                finally:
                    journal.agent=None
                    peer.close()
                    if peer.unconfirmed or peer.returncode==74 or journal.outstanding:
                        raise Fault("HARNESS_ERROR","unconfirmed-page-link")
                    if active!="none" and journal.sessions and not journal.drilled:
                        raise Fault("HARNESS_ERROR","missing-page-disruption")
        def finish(j):
            # A prior supervisor may have stopped without witnessing closure.
            # Still allow pending work to run, then retain this uncertainty.
            if not j.pending() and not j.shutdown_failed and any("closed" not in s for s in j.device_samples):
                j.append("shutdown-error",error={"stage":"shutdown","code":"shutdown-unconfirmed"})
                j.append("stop",reason="shutdown-failed")
            return publish(j)
        runner=PageCoordinator(journal,catalog.inventory(),stop=stop,launch=launch,wait=wait,
                           max_seconds=max_seconds,max_jobs=max_jobs,publish=finish,notify=notify)
        with stop.signals():
            code=runner.run()
        doc=snapshot(journal)
        need(verify_report(doc)["exitCode"]==code or journal.reason=="disk-guard","Page summary mismatch")
        return code,doc
