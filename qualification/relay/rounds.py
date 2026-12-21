"""Use the existing supervisor, leases and experiment ledger with virtual PCA workers."""
from __future__ import annotations

from collections import Counter
from pathlib import Path
from tempfile import TemporaryDirectory

from lab.codec import ROOT, Invalid, load, need, sha
from lab.evidence import device_info
from lab.experiments import options, selection
from lab.plan import compile_plan, source_signature
from lab.report import verify
from lab.runtime import Fault
from ledger.experiments import build
from tests.support import FakeClock, answer, cases, inventory, ready
from . import Refused, Relay


def _refused(code, action, *args, **kwargs):
    try:
        action(*args, **kwargs)
    except Refused as exc:
        if exc.code == code:
            return
        raise
    raise Invalid("Unexpected acceptance")


def _draw(folder, plan, slot, cycle, stations, clock, execute):
    """Two recovery mechanisms. Once a lease changes, only whole received shards survive."""
    at = selection(plan, plan.jobs)
    position = at["position"]
    need(at["stride"] == len(stations) and position == cycle*len(stations)+slot
         and at["plannedMembers"] == at["plannedTasks"] == 6, "Unexpected station draw")
    owner = stations[slot]
    capability = device_info(ready(), plan, inventory())["id"]
    parts = (6, 3, 1, 1)[position]
    authority = folder / f"allocation-{position}"
    relay = Relay.create(authority, plan, parts, clock=clock.wall)
    sent, assigned = [], Counter()

    def issue(index, holder):
        return relay.issue(index, station=holder, capability=capability, lease_seconds=3600, contact_seconds=10)

    def steps(job, _):
        case = job["row"]["id"]
        sent.append(case)
        if job["row"]["kind"] == "studio":
            # Do not fabricate a successful interaction. Exercise continuation after a crash.
            return [(.05, Fault("CRASHED","synthetic-view-loss"))]
        return [(.05, answer(job))]

    def worker(lease, limit=0):
        path = folder / f"work-{position}-{lease['index']}-{lease['generation']}"
        return execute(path, plan, lease, clock, station=lease["station"], steps=steps, max_jobs=limit)

    def restart():
        return Relay(authority, plan, clock=clock.wall, witness=relay.witness())

    holder, extra = owner, []
    if position == 0:
        # A first accepted task, then a loss of contact before dispatch of the next task.
        first = issue(1, owner)
        good = worker(first)
        prior = relay.submit(first, good, station=owner)
        assigned[owner] += 1
        lost = issue(2, owner)
        need(relay.inventory() == dict(due=[3,4,5,6], busy=[2], settled=[1]), "Premature recovery")
        clock.wait(10)
        relay = restart()
        holder = stations[1]
        need(relay.inventory() == dict(due=[2,3,4,5,6], busy=[], settled=[1]), "Lost first receipt")
        _refused("already-settled", issue, 1, holder)
        _refused("lost-contact", relay.heartbeat, lost, station=owner)
        need(relay.submit(first, good, station=owner) == prior, "Changed acknowledgement")
        extra.append(good)
    for i in relay.inventory()["due"]:
        ticket = issue(i, holder)
        if position == 0 and i == 2:
            need(ticket["generation"] == 2, "Expired ticket was not replaced")
            _refused("stale-lease", relay.heartbeat, lost, station=owner)
        partial = None
        if position == 1 and i == 1:
            # Stop after a single acquired task in a two-task shard, with no transfer.
            partial = worker(ticket, limit=1)
            summary = verify(partial)
            need(summary["attempts"] == summary["accepted"] == summary["pending"] == 1,
                 "Unexpected partial shard")
            _refused("incomplete", relay.submit, ticket, partial, station=holder)
            relay = restart()
            relay.heartbeat(ticket, station=holder)
            extra.append(partial)
        doc = worker(ticket)
        if partial is not None:
            acquired, = [r for r in partial["records"] if r["result"]]
            need(acquired in doc["records"] and len(doc["sessions"]) == 2,
                 "A completed task changed after restart")
        relay.submit(ticket, doc, station=holder)
        assigned[holder] += len(doc["records"])
    need(relay.inventory()["settled"] == list(range(1, parts+1)), "Unsettled tasks")
    result = relay.collect()
    summary = verify(result)
    need(Counter(sent) == Counter(j.row["id"] for j in plan.jobs) and
         summary["attempts"] == summary["finished"] == len(sent) == 6, "Lost or repeated request")
    details = dict(cycle=cycle, slot=slot, position=position, selectedFor=owner,
                   deliveredBy=dict(assigned), plan=plan.fingerprint, shards=parts,
                   members=at["groups"][0]["selection"], simulatedExitCode=summary["exitCode"])
    return result, extra, details


def simulate_rounds(stations, execute):
    need(len(stations) == 2 and stations[0] != stations[1], "Provide two distinct stations")
    profile, harness = load(ROOT / "profiles/pca.json"), source_signature()
    clock = FakeClock()
    collections, prefixes, draws = [], [], []
    with TemporaryDirectory(dir=ROOT / "relay") as work:
        for cycle in range(2):
            for slot, station in enumerate(stations):
                spec = options(profile, station=station, slot=slot, cycle=cycle, stride=len(stations))
                plan = compile_plan(spec, catalog=cases(), inventory=inventory(), source=harness)
                doc, extra, draw = _draw(Path(work), plan, slot, cycle, stations, clock, execute)
                collections.append(doc)
                prefixes.extend(extra)
                draws.append(draw)
    ledger = build(collections)
    need(ledger == build([*prefixes,*collections]), "Recounted a checkpoint or a relayed receipt")
    group, = ledger["union"]
    summary = ledger["summary"]
    need(summary["stationIds"] == 2 and len({s["capability"] for s in ledger["stations"]}) == 1
         and all(s["stationSource"] == "lease" for s in ledger["stations"])
         and group["family"] == "pca" and group["population"] == group["planned"] == 19
         and group["attempts"] == group["tasks"] == 24 and group["accepted"] == 18
         and group["missing"]["unexecuted"] == ["3d"] and group["statuses"] == {"PASSED":23, "CRASHED":1}
         and not ledger["pcaPairs"]["observations"], "Unexpected experiment accounting")
    counts = Counter()
    for entry in ledger["stations"]:
        counts[entry["station"]] += sum(g["attempts"] for g in entry["groups"])
    need([counts[s] for s in stations] == [7,17] and [d["simulatedExitCode"] for d in draws] == [0,0,2,0],
         "Wrong station attribution or lost crash")
    data = dict(schema="sherloq.relay-rounds/1", simulated=True, productOperationsExecuted=0,
                profile="pca", stations=list(stations), capabilities=1, stride=2, draws=draws,
                tasks=group["tasks"], attempts=group["attempts"], attemptsByStation=dict(counts),
                distinctPlanned=group["planned"], distinctAccepted=group["accepted"],
                repeatedSelections=group["tasks"] - group["planned"], replayedRequests=0,
                pairedChecks=ledger["pcaPairs"]["observations"], byStatus=group["statuses"],
                injectedFailure="3d", acknowledgedBeforeLoss=1, transferredAfterLoss=5,
                preservedOnLocalResume=1, earlierFragmentsRecounted=False)
    return dict(data, sha256=sha(data))
