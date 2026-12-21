"""Carry the existing per-request and final journal-link protocol over fresh menu contexts."""
from contextlib import contextmanager, ExitStack
import tempfile

from lab.codec import encode, json_equal, need
from lab.runtime import Fault, worker_env
from probes.observed.driver import Instrument


CONTEXT = dict(fresh=True, sameApplication=True, closed=True, closeEvent=True, pageClosed=True, empty=True)


class MenuInstrument(Instrument):
    waiting_for_release = False

    def send(self, message, remaining):
        row = message["row"]
        scenario = row.get("params", {}).get("scenario")
        if (self.waiting_for_release or row.get("kind") != "interaction" or
                scenario not in self.journal.plan.profile["scenarios"] or not scenario.startswith("menu-") or
                row["id"] != "interaction." + scenario or tuple(message["modes"]) != ("auto",)):
            raise Fault("HARNESS_ERROR", "series-not-ready")
        super().send(message, remaining)
        self.waiting_for_release = True

    def receive(self, remaining):
        result = super().receive(remaining)
        if result["type"] == "result":
            mode, = result["result"]["results"]
            witness = mode["witness"]
            guard = witness["guard"]
            answer = witness["measurement"]
            if answer.get("scenario") != self.row["params"]["scenario"] or "follow" in answer:
                raise Fault("HARNESS_ERROR", "series-unbound")
            trace = guard.get("trace")
            events = trace.get("events") if isinstance(trace, dict) else None
            clean = (guard["attemptClosed"] is True and json_equal(guard.get("menuContext"), CONTEXT)
                     and isinstance(events, list) and sum(isinstance(e, dict) and e.get("kind") == "close"
                     and e.get("code") == "page-shutdown" for e in events) == 1)
            # Keep even a failed observation. A missing context receipt forbids
            # both another command and a positive closure from the owner alone.
            if clean:
                self.waiting_for_release = False
            else:
                self.unconfirmed = True
        return result

    def close(self):
        super().close()
        if self.waiting_for_release:
            raise Fault("HARNESS_ERROR", "series-close-resources")


@contextmanager
def launch(state, target, inputs, *, gpu_launch=None):
    profile = state.plan.profile
    count = profile["limits"]["jobsPerSession"]
    chosen = [j.row["params"]["scenario"] for j in state.plan.jobs]
    need(target == profile["target"] == "chromium" and inputs is None and not state.plan.header["inputs"]
         and not gpu_launch and not profile.get("gpuLaunch") and profile["name"] == "interface"
         and type(count) is int and 2 <= count <= 6 and chosen and len(set(chosen)) == len(chosen)
         and all(s in profile["scenarios"] and s.startswith("menu-") for s in chosen),
         "Invalid menu window")
    env = worker_env(None)
    with ExitStack() as stack:
        tmp = stack.enter_context(tempfile.TemporaryDirectory(dir=state.path, prefix=".work-"))
        env.update(TMPDIR=tmp, TEMP=tmp, TMP=tmp, SHERLOQ_MENU_WINDOW=str(count),
                   SHERLOQ_MENU_NAMES=encode(chosen).decode())
        process = MenuInstrument(["node", "probes/menus/worker.mjs"], env=env)
        stack.callback(process.close)
        process.bind(state)
        yield process
