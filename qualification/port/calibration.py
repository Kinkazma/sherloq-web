"""An isolated failure drill on the product's full-frame neutral transform. No external files or configuration."""
from contextlib import contextmanager, ExitStack
from pathlib import Path

from lab.codec import file_sha, need, sha
from lab.plan import compile_plan
from lab.report import publish
from lab.runtime import Fault, Stop
from lab.suite import enclosing
from plans import catalog
from . import Journal, PageCoordinator, Peer, prepare, signature


SIZES=(1,10,30)
CUTS=("after-commit","lost-reply","before-commit","none")


def scenario(size,cut):
    need(type(size) is int and size in SIZES and cut in CUTS,"Unregistered disruption or size")
    # Keep the normal synthetic input contract and page admission. Only this
    # specific experiment may disrupt its transport during a larger export.
    profile=dict(schema="sherloq.profile/1",name="neutral-resume",target="chromium",
                 select=dict(cases=[f"inspection.adjust-default-{size}mp"]),
                 modes=["cpu","auto"],requirements=dict(axes=["functional","scientific","cleanup"]),
                 limits=dict(caseSeconds=240,contactSeconds=45,stallSeconds=150,reserveSeconds=15,
                             startupSeconds=60,attempts=2,minFreeMiB=2048))
    control=prepare(profile)
    (job,)=control.jobs
    need(not job.blocked() and job.row["fixture"]=="color-chart" and job.row["fixtureSource"]=="synthetic"
         and job.row["operation"]=="inspection.adjust" and job.modes==("cpu","auto")
         and not control.header["inputs"],"Changed neutral operation")
    bound=sha(dict(schema="sherloq.neutral-disruption/1",driver=file_sha(Path(__file__)),
                   page=signature(cut),selection=control.fingerprint))
    return compile_plan(profile,source=bound)


def journal(root,selection,cut):
    jobs,scope=selection.shard(1,1)
    return Journal(root,selection,scope,jobs,drill=cut)


def run(root,size,cut):
    root=Path(root).resolve()
    need(not enclosing(root) and not root.exists(),"Choose an empty destination outside a suite")
    selection=scenario(size,cut)
    state=journal(root,selection,cut)
    stop=Stop(root)
    with state.writer(),stop.signals():
        @contextmanager
        def launch(target,inputs,*,gpu_launch=None):
            need(target=="chromium" and inputs is None and not gpu_launch,"Unexpected page settings")
            active=cut if state.sessions==0 else "none"
            with ExitStack() as stack:
                peer=Peer(target,active,None,state,stack)
                state.agent=peer
                try:
                    yield peer
                finally:
                    state.agent=None
                    peer.close()
                    if peer.unconfirmed or peer.returncode==74 or state.outstanding:
                        raise Fault("HARNESS_ERROR","unconfirmed-page-link")
                    if active!="none" and state.sessions and not state.drilled:
                        raise Fault("HARNESS_ERROR","missing-page-disruption")
        return PageCoordinator(state,catalog.inventory(),stop=stop,launch=launch,
                               max_seconds=600,publish=publish).run()
