"""Opt-in Chromium menu navigation. One bounded browser, a new context per command."""
from copy import deepcopy
from dataclasses import replace
from pathlib import Path

from capture import selection as targeted
from capture.station import declaration
from lab.codec import file_sha, need, sha
from lab.plan import Plan
from lab.runtime import Clock
from probes.observed import Observations, SCENARIOS
from .driver import launch


def signature(standard):
    root = Path(__file__).resolve().parent
    files = ("__init__.py", "driver.py", "worker.mjs", "window.mjs", "context.mjs")
    return sha(dict(standard=standard, menus={name: file_sha(root / name) for name in files}))


class MenuWindows(Observations):
    def __init__(self, root, raw, *, station=None, selection=None, positions=None, window,
                 clock=Clock, launch=launch):
        need(type(window) is int and 2 <= window <= 6, "Choose two to six menu contexts per browser")
        if selection is not None:
            targeted.suite(selection)
            origin = selection["origin"]["profile"]
            need(origin.get("limits", {}).get("jobsPerSession") == window and
                 origin.get("target") == "chromium" and not origin.get("gpuLaunch"),
                 "Keep the original Chromium menu window")
        need(raw.get("name") == ("targeted" if selection is not None else "observer-menu") and
             isinstance(raw.get("steps"), list) and len(raw["steps"]) == 1, "Use only observer-menu")
        step, = raw["steps"]
        profile = step["profile"]
        scenarios = profile.get("scenarios")
        need(step.get("id") == "menus" and step.get("useInputs", False) is False and
             step.get("target", "chromium") == profile.get("target", "chromium") == "chromium" and
             profile.get("gpuLaunch", "default") == "default" and profile.get("name") == "interface" and
             "accelerated" not in profile and "sizes" not in profile and
             isinstance(scenarios, list) and scenarios and all(
                 isinstance(s, str) and s.startswith("menu-") and SCENARIOS.get(s) == "menu-panel"
                 for s in scenarios), "Expected Chromium menu navigation only")

        # Use the normal recipe compiler first. A targeted replay must be
        # matched only *after* rebinding the driver, boundary and job ids.
        super().__init__(root, raw, station=station, positions=positions, clock=clock, launch=launch)
        base = self.plans["menus"]
        header = deepcopy(base.header)
        del header["id"]
        header["harness"] = signature(header["harness"])
        header["profile"]["limits"]["jobsPerSession"] = window
        header["id"] = sha(header)
        jobs = [replace(j, id=sha([header["id"], j.row["id"], j.row.get("sample"), j.repetition]))
                for j in base.jobs]
        self.plans["menus"] = Plan(header, jobs)
        self.steps["menus"]["plan"] = header["id"]
        self.header["collection"]["instrument"] = "menu-window"
        del self.header["id"]
        if selection is not None:
            targeted.bind(self, selection)
        self.header["collection"]["declaration"] = sha(declaration(self.plans))
        self.header["id"] = sha(self.header)
