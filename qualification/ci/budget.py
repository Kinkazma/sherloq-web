"""Read the current fraction's remaining time. No launch, network or filesystem writes."""
from __future__ import annotations

import argparse
import math
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.dont_write_bytecode = True

from bench import fraction, positive
from ci.artifacts import assignments
from ci.roles import ROLES, inputs
from lab.calendar import Calendar
from lab.codec import Invalid, decode, encode, load, need, number
from lab.plan import compile_plan
from lab.runtime import Clock


def stamp(clock=Clock):
    """Use on this executor only, before checkout or any installation."""
    return [number(clock.wall(), "wall clock", 0, 20_000_000_000),
            number(clock.monotonic(), "monotonic clock")]


def _elapsed(started, current):
    need(type(started) is list and len(started)==2, "Two clock readings required")
    # The larger delta charges suspend time and never credits a wall-clock delay.
    # A reset past the anchor makes the readings unusable for this invocation.
    return math.ceil(max(end-number(begin,"clock origin",0,end)
                         for begin,end in zip(started,current,strict=True)))


def _window(plan, jobs, now, handoff, wait):
    """Use the first slot the coordinator can choose for a fresh shard."""
    limits = plan.profile["limits"]
    active = [j for j in jobs if not j.blocked()]
    if not active:
        return None, None, "no-active-task"
    minimum = min(j.budget for j in active)+limits["startupSeconds"]+limits["reserveSeconds"]
    slot = Calendar(plan.profile["schedule"]).next(now,minimum)
    if not slot:
        return minimum, None, "no-fitting-window"
    delay = math.ceil(max(0,slot.start-now))
    if delay and not wait:
        return minimum, delay, "outside-window"
    # The launcher may take up to handoff seconds to transfer control. Do not
    # reclaim this time if a future opening overlaps it.
    span = slot.end-max(now+handoff,slot.start)
    if span<=minimum:
        return minimum, delay, "closing-window"
    return minimum, delay, span


def quote(plan, shard, matrix, expect_plan, started, *, job_seconds=1500, collect_seconds=180,
          lead_seconds=30, handoff_seconds=10, wait=False, allow_partial=False,
          pending_only_if_short=False, clock=Clock):
    """Return one bounded instruction for a NEW run, never a shortened plan."""
    expected, fractions = assignments(plan)
    need(plan.fingerprint==expect_plan and encode(matrix)==encode(expected),
         "The CI matrix or local plan changed")
    need(shard in fractions, "Unexpected fraction")
    index,total = shard
    row = expected["include"][index-1]
    jobs,_ = plan.shard(index,total)
    for value,minimum in ((job_seconds,1),(collect_seconds,1),(lead_seconds,0),(handoff_seconds,1)):
        number(value,"budget in seconds",minimum,999_999_999,integer=True)
    need(all(type(v) is bool for v in (wait,allow_partial,pending_only_if_short)), "Invalid switch")

    current = stamp(clock)
    elapsed = _elapsed(started,current)
    remaining = max(0,job_seconds-lead_seconds-elapsed)
    available = min(row["seconds"],max(0,remaining-collect_seconds-handoff_seconds))
    minimum,delay,span = _window(plan,jobs,current[0],handoff_seconds,wait)
    reserved = row["reservedSeconds"]
    limit = None
    status = "refused"
    if isinstance(span,str):
        reason = span
    elif available<=delay+minimum:
        # Keep a positive margin for the supervisor's first clock checks.
        reason = "admission-short"
    elif available>=delay+reserved and span>=reserved:
        status,reason,limit = "reserved","matrix-fits",available
    elif allow_partial:
        status,reason,limit = "limited","first-admission-only",available
    else:
        reason = "matrix-short"
    if (pending_only_if_short and limit is None and available>=1 and minimum and minimum>1
            and reason in ("admission-short","matrix-short")):
        # One second never admits the first browser start. The normal supervisor
        # can still publish a PENDING diagnostic for the normal receipt pipeline.
        status,limit = "pending-only",1

    return dict(schema="sherloq.ci-budget/1",profile=plan.profile["name"],plan=plan.fingerprint,
                shard=row["shard"],tasks=len(jobs),jobSeconds=job_seconds,elapsedSeconds=elapsed,
                leadSeconds=lead_seconds,remainingSeconds=remaining,collectSeconds=collect_seconds,
                handoffSeconds=handoff_seconds,matrixSeconds=row["seconds"],reservedSeconds=reserved,
                minimumSeconds=minimum,waitSeconds=delay,availableSeconds=available,
                cumulativeJobCeilingSeconds=job_seconds*total,status=status,reason=reason,
                maxSeconds=limit,exitCode=0 if limit is not None else 3)


class Parser(argparse.ArgumentParser):
    def error(self, message):
        # Never echo a matrix, a timestamp or a free-form argument on failure.
        raise Invalid("Invalid time-budget arguments")


def main(argv=None, *, clock=Clock):
    parser=Parser(description=__doc__,allow_abbrev=False)
    actions=parser.add_subparsers(dest="action",required=True)
    actions.add_parser("start",allow_abbrev=False)
    check=actions.add_parser("check",allow_abbrev=False)
    check.add_argument("--profile",choices=ROLES,required=True)
    check.add_argument("--started",required=True)
    check.add_argument("--matrix",required=True)
    check.add_argument("--shard",type=fraction,required=True)
    check.add_argument("--expect-plan",required=True)
    check.add_argument("--job-seconds",type=positive,default=1500)
    check.add_argument("--collect-seconds",type=positive,default=180)
    check.add_argument("--lead-seconds",type=int,default=30)
    check.add_argument("--handoff-seconds",type=positive,default=10)
    check.add_argument("--allow-partial",action="store_true")
    check.add_argument("--pending-only-if-short",action="store_true")
    check.add_argument("--wait",action="store_true")
    check.add_argument("--seconds-only",action="store_true")
    try:
        args=parser.parse_args(argv)
        if args.action=="start":
            print(encode(stamp(clock)).decode())
            return 0
        need(len(args.matrix)<=16384 and len(args.started)<=128,"Oversized budget input")
        plan=compile_plan(load(ROOT/"profiles"/(args.profile+".json")),input_path=inputs(args.profile))
        doc=quote(plan,args.shard,decode(args.matrix),args.expect_plan,decode(args.started),
                  job_seconds=args.job_seconds,collect_seconds=args.collect_seconds,
                  lead_seconds=args.lead_seconds,handoff_seconds=args.handoff_seconds,
                  allow_partial=args.allow_partial,pending_only_if_short=args.pending_only_if_short,
                  wait=args.wait,clock=clock)
        if not args.seconds_only:
            print(encode(doc).decode())
        elif doc["maxSeconds"] is not None:
            print(doc["maxSeconds"])
        else:
            print("No safe CI invocation",file=sys.stderr)
        return doc["exitCode"]
    except (OSError,ValueError,TypeError,KeyError,AttributeError,ArithmeticError,RecursionError):
        print("Invalid CI budget or assignment",file=sys.stderr)
        return 1


if __name__=="__main__":
    sys.exit(main())
