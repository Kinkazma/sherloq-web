"""Exercise the local protocol with two simulated executors."""
import argparse
from pathlib import Path
from tempfile import TemporaryDirectory

from lab.codec import ROOT, Invalid, encode, load, need, sha
from lab.evidence import device_info
from lab.plan import compile_plan
from lab.report import snapshot, verify
from lab.supervisor import Coordinator
from tests.support import Factory, FakeClock, answer, inventory, ready
from . import LeasedState, Refused, Relay

STATIONS = (sha("simulation-a")[:32], sha("simulation-b")[:32])


def execute(path, plan, lease, clock, *, station, failure=False, max_jobs=0, steps=None):
    def fail(result):
        science = result["results"][0]["outputs"][0]["science"]
        science["status"] = "FAILED_NUMERICAL"
        science["checks"][0]["ok"] = False

    def smoke(job, i):
        return [(.05, answer(job, changes=fail if failure and i == 1 else None))]

    with LeasedState(path, plan, lease, station=station, clock=clock.wall).writer() as state:
        Coordinator(state, inventory(), launch=Factory(clock, steps or smoke), clock=clock, max_jobs=max_jobs).run()
        return snapshot(state)


def simulate(stations=STATIONS):
    need(len(stations) == 2 and stations[0] != stations[1], "Provide two distinct stations")
    a, b = stations
    clock = FakeClock()
    plan = compile_plan(load(ROOT / "profiles/smoke.json"))
    capability = device_info(ready(), plan, inventory())["id"]
    refusals = []

    def refused(code, lease, doc, station):
        try:
            relay.submit(lease, doc, station=station)
        except Refused as exc:
            if exc.code == code:
                refusals.append(code)
                return
            raise
        raise Invalid("Unexpected acceptance")

    with TemporaryDirectory(dir=ROOT / "relay") as work:
        root = Path(work)
        relay = Relay.create(root / "authority", plan, 2, clock=clock.wall)
        lost = relay.issue(1, station=a, capability=capability, contact_seconds=10)
        late = execute(root / "lost", plan, lost, clock, station=a)
        need(verify(late)["exitCode"] == 0, "Invalid late witness")
        clock.wait(10)
        refused("lost-contact", lost, late, a)
        replacement = relay.issue(1, station=b, capability=capability)
        refused("wrong-session", replacement, late, b)
        doc = execute(root / "replacement", plan, replacement, clock, station=b, failure=True)
        first = relay.submit(replacement, doc, station=b)
        relay = Relay(root / "authority", plan, clock=clock.wall, witness=relay.witness())
        need(relay.submit(replacement, doc, station=b) == first, "Acknowledgement changed")
        second = relay.issue(2, station=a, capability=capability, contact_seconds=10)
        clock.wait(6)
        relay.heartbeat(second, station=a)
        clock.wait(6)
        relay.submit(second, execute(root / "second", plan, second, clock, station=a), station=a)
        before = relay.collect()
        refused("stale-lease", lost, late, a)
        result = relay.collect()
        summary = verify(result)
        need(before == result and len(result["devices"]) == 1 and summary["exitCode"] == 2 and
             summary["byStatus"] == {"PASSED": 3, "FAILED_NUMERICAL": 1}, "Unexpected collection")
        return dict(schema="sherloq.relay-simulation/1", simulated=True, profile="smoke",
                    plan=plan.fingerprint, stations=[a, b], capabilities=len(result["devices"]),
                    generations=[replacement["generation"], second["generation"]], refusals=refusals,
                    duplicateAcknowledged=True, preservedAfterLateReturn=True,
                    shards=summary["shards"], jobs=summary["finished"],
                    injectedNumericalFailures=1, byStatus=summary["byStatus"],
                    simulatedCollectionExitCode=summary["exitCode"])


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=["simulate", "rounds"])
    parser.add_argument("--station", action="append", metavar="HEX32", help="repeat for both stations")
    args = parser.parse_args()
    try:
        stations = args.station or STATIONS
        if args.command == "rounds":
            from .rounds import simulate_rounds
            result = simulate_rounds(stations, execute)
        else:
            result = simulate(stations)
        print(encode(result).decode())
    except Invalid as error:
        parser.error(str(error))
