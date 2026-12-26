"""First-work checks using the recorder's own scheduling rules."""
from math import inf

from lab.calendar import Calendar
from lab.codec import encode, iso
from lab.suite import _parent
from port.program import opportunity


class BudgetError(ValueError):
    """The recorder cannot admit a first step within the requested budget."""


def starts(obj):
    """A step waiting on real work cannot be the first to run."""
    for key, step in obj.steps.items():
        if step["after"]:
            continue
        plan = obj.plans[key]
        minimum = min((j.budget for j in plan.jobs if not j.blocked()), default=None)
        if minimum is not None:
            limits = plan.profile["limits"]
            yield key, plan, minimum + limits["startupSeconds"] + limits["reserveSeconds"]


def opening_bytes(obj, key, plan, campaign):
    """Bytes written by State.writer and Ready.fill before browser admission."""
    jobs, shard = plan.shard(1, 1)
    shard["parent"] = _parent(obj.header, obj.steps[key], {}, campaign)
    size = len(encode(dict(plan=plan.header, shard=shard))) + 1
    # Hashes and timestamps have constant width. Include the first resume and
    # every pre-declared exclusion, preserving the sequence number's digits.
    def event(sequence, kind, **fields):
        body = dict(seq=sequence, previous="0"*64, at=iso(0), kind=kind, sha256="0"*64, **fields)
        return len(encode(body)) + 1
    size += event(1, "resume")
    sequence = 1
    for job in jobs:
        if blocked := job.blocked():
            sequence += 1
            size += event(sequence, "skip", job=job.id, status=blocked[0], reason=blocked[1])
    return size


def check_duration(args, obj):
    # Compiling an old order for journal recovery must not depend on today's
    # date, the current time zone or the amount of time left in a live window.
    minima = []
    for _, plan, seconds in starts(obj):
        bounds = plan.profile["limits"]
        calendar = Calendar(plan.profile["schedule"])
        # Invocation timers start before restoration and opening the journal.
        # The civil window can still admit an exact fit if preparation took
        # place before it opened.
        runtime = min(args.max_seconds or inf, bounds["stopAfterSeconds"] or inf)
        if seconds < runtime and seconds <= calendar.upper - calendar.lower:
            return
        minima.append(seconds)
    if minima:
        raise BudgetError(f"No first task fits the duration limits. "
                          f"The smallest initial reservation is {min(minima)} seconds. "
                          "Invocation limits must exceed it to allow for setup.")


def timing_notice(args, obj, now):
    """Preview only. The runner rechecks admission when preparation has finished."""
    future = False
    seen = False
    for key, plan, _ in starts(obj):
        seen = True
        duration = min(args.max_seconds or inf, plan.profile["limits"]["stopAfterSeconds"] or inf)
        opening = opportunity(key, plan, {}, now, duration, collection=True)
        if opening and (opening.start <= now or args.wait):
            return None
        future |= opening is not None
    if future:
        return "The first window is closed now. Schedule a later launch or enable wait."
    if seen:
        return "No first task fits the current calendar and duration. Check windows and limits."
    return "No initial task is eligible. Review the exclusions."
