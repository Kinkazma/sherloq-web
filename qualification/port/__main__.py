"""Plan or run a loopback-only browser campaign. Never schedules events."""
import argparse
import sys
import time

from bench import arguments, read_profile, CampaignOutput
from lab.calendar import instant
from lab.experiments import options, selection
from lab.codec import Invalid, encode, need
from plans.coverage import assessability
from plans import catalog
from . import DRILLS, PANEL, prepare, execute


def main():
    cli=argparse.ArgumentParser(description=__doc__,allow_abbrev=False,add_help=False,
        epilog="Use the same profile, rotation and fraction switches as bench.py plan or run. "
               "The presence of --out starts execution.")
    cli.add_argument("--drill",choices=DRILLS,default="none",help="Rehearse a page interruption on 1 MP controls")
    cli.add_argument("--photos",action="store_true",help="Use the registered photographic or lab35 inputs")
    known,rest=cli.parse_known_args()
    if any(v in ("-h","--help") for v in rest):
        cli.print_help()
    run=any(v=="--out" or v.startswith("--out=") for v in rest)
    a=arguments(["run" if run else "plan",*rest])
    need(not a.inputs or a.inputs.absolute()==PANEL,"Use --photos for the built-in panel")
    profile=options(read_profile(a.profile),sampling=a.sampling,station=a.station,
                    slot=a.slot,cycle=a.cycle,stride=a.stride,seed=a.seed,
                    per_configuration=a.per_configuration,take=a.take,picks=a.pick,
                    gradient=a.gradient,archive_mode=a.archive_mode)
    if a.gpu_launch:
        need(profile.get("schema")!="sherloq.replay/1","Replays keep their launch settings")
        profile=dict(profile,gpuLaunch=a.gpu_launch)
    plan=prepare(profile,a.target,known.drill,photos=known.photos or a.inputs is not None)
    if not run:
        jobs,scope=plan.shard(*a.shard)
        summary=plan.summary(jobs,scope,instant(a.at) if a.at else time.time())
        summary.update(runner="page",drill=known.drill,productOperationsExecuted=0,
                       assessability=assessability(plan,jobs))
        if "rotation" in plan.profile:
            summary["experiments"]=selection(plan,jobs)
        if a.list:
            summary["tasks"]=[dict(task=j.entry(),row=j.row,blocker=j.blocked()) for j in jobs]
        if a.resources:
            active=[j.row for j in jobs if not j.blocked()]
            summary["resources"]=catalog.resources(active) if active else {"selected":0}
        print(encode(summary).decode())
        return 0
    need(not a.expect_plan or plan.fingerprint==a.expect_plan,"Campaign fingerprint changed")
    output=CampaignOutput()
    code,doc=execute(plan,a.out,drill=known.drill,index=a.shard[0],parts=a.shard[1],wait=a.wait,
                     resume=a.resume,max_jobs=a.max_jobs,max_seconds=a.max_seconds,
                     notify=None if a.quiet else output.notify)
    output.finish(doc["summary"],code)
    return code


if __name__=="__main__":
    try:
        sys.exit(main())
    except (ValueError,TypeError,KeyError,OSError) as exc:
        print(str(exc) if isinstance(exc,Invalid) else type(exc).__name__,file=sys.stderr)
        sys.exit(1)
