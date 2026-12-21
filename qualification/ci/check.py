"""One offline contract gate for local development and independent CI runners."""
from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.dont_write_bytecode = True


def python_contracts():
    suite = unittest.TestSuite()
    for folder in ("tests", "plans", "resources", "ci", "reader"):
        part = unittest.TestLoader().discover(str(ROOT/folder), pattern="test_*.py")
        if not part.countTestCases():
            raise SystemExit(f"No Python contracts in {folder}")
        suite.addTests(part)
    for package in ("ledger","port","relay","footprint","capture","science","probes/observed","probes/menus","probes/parameters","probes/controls"):
        part = unittest.TestLoader().discover(str(ROOT/package),pattern="test_*.py",top_level_dir=str(ROOT))
        if not part.countTestCases():
            raise SystemExit(f"No Python contracts in {package}")
        suite.addTests(part)
    result = unittest.TextTestRunner(verbosity=1,stream=sys.stderr).run(suite)
    if not result.wasSuccessful() or result.testsRun <= len(result.skipped):
        raise SystemExit(1)
    return dict(passed=result.testsRun-len(result.skipped), skipped=len(result.skipped))


def node_contracts():
    files = []
    for scope in ("browser", "science", "port","interaction","science/outputs/gradients","probes/observed","probes/menus","probes/parameters","probes/controls"):
        group = sorted((ROOT/scope).glob("*.test.mjs"))
        if scope=="science":
            group+=sorted((ROOT/scope/"outputs").glob("*.test.mjs"))
        if not group:
            raise SystemExit(f"No Node contracts in {scope}")
        files += [str(f.relative_to(ROOT)) for f in group]
    proc = subprocess.run(["node", "--test", "--test-reporter=tap", *files], capture_output=True,
                          text=True, timeout=150, encoding="utf-8")
    totals = {k:int(v) for k,v in re.findall(r"^# (pass|skipped|fail|tests|todo|cancelled) (\d+)$",
                                             proc.stdout,re.MULTILINE)}
    if (proc.returncode or not totals.get("pass") or
            totals["pass"]+totals["skipped"] != totals["tests"]):
        sys.stderr.write((proc.stdout + proc.stderr)[-10000:])
        raise SystemExit(1)
    return dict(passed=totals["pass"], skipped=totals["skipped"])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--full-sources", action="store_true", help="Include local complete asset checks")
    args = parser.parse_args()
    os.chdir(ROOT)
    os.environ.pop("SHERLOQ_INPUTS", None)
    if not args.full_sources:
        os.environ.pop("SHERLOQ_ASSETS", None)
        os.environ.pop("SHERLOQ_TEST_READER", None)
    elif not os.environ.get("SHERLOQ_ASSETS"):
        parser.error("--full-sources requires SHERLOQ_ASSETS")
    os.environ.pop("SHERLOQ_TEST_GUARDIAN", None)
    os.environ["PYTHONDONTWRITEBYTECODE"]="1"
    from lab.plan import source_signature
    from port import signature
    from capture.station import driver
    from probes.observed import signature as observer
    from probes.parameters import signature as parameters
    from probes.fields import signature as fields
    from probes.menus import signature as menus
    def collection_code():
        groups={k:observer(k,[]) for k in ("interface","photos","gradients")}
        return dict(driver=driver(),observers=groups,menus=menus(groups["interface"]),
                    parameters=parameters(groups["interface"]),fields=fields(parameters(groups["interface"])))
    recording=collection_code()
    before = source_signature()
    before_page = signature("none")
    python, node = python_contracts(), node_contracts()
    if before != source_signature() or before_page != signature("none") or recording!=collection_code():
        raise SystemExit("The executable code changed during checks")
    print(json.dumps({"schema":"sherloq.contract-tests/1","python":python,"node":node,
                      "passed":python["passed"]+node["passed"],"skipped":python["skipped"]+node["skipped"],
                      "fullSources":args.full_sources, "harness":before, "pageHarness":before_page,
                      "recording":recording,"productCasesExecuted":0}))


if __name__ == "__main__":
    main()
