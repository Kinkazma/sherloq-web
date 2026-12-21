"""Prove the observed smoke selection in a fresh local tree without copying assets."""
from __future__ import annotations

from collections import Counter
from contextlib import contextmanager
import os
from pathlib import Path
import subprocess
import sys
import tempfile

from lab.codec import Invalid, ROOT, encode, load, need, sha
from lab.plan import compile_plan
from lab.report import verify
from lab.runtime import worker_env
from .admission import audit, observed_names
from .assets import scratch, Assets, locate, receipt, roots, case_key


@contextmanager
def subset(paths, names):
    """Create links only to regular files, never write through them or change permissions."""
    # Keep this directory separate from the disposable report and browser profile.
    # TemporaryDirectory may chmod files in its recovery path on some systems.
    tree = Path(tempfile.mkdtemp(prefix="sparse-", dir=scratch()))
    created = []
    try:
        for name in sorted(names):
            source, _ = locate(paths, name)
            need(isinstance(source, Path), "Missing source for " + name)
            need(source.stat().st_dev == tree.stat().st_dev, "Hard links require one filesystem")
            link = tree / name
            link.parent.mkdir(exist_ok=True, parents=True)
            os.link(source, link, follow_symlinks=False)
            created.append(link)
            need(not link.is_symlink() and link.samefile(source), "Source identity changed")
        need({p.relative_to(tree).as_posix() for p in tree.rglob("*") if p.is_file()} == set(names),
             "Unexpected files in the restricted tree")
        yield tree
    finally:
        # Unlink only names this invocation successfully created. Do not chmod.
        for link in reversed(created):
            link.unlink(missing_ok=True)
        for folder in sorted((p for p in tree.rglob("*") if p.is_dir()),
                             key=lambda p: len(p.parts), reverse=True):
            folder.rmdir()
        tree.rmdir()


def run_smoke(tree,photos=False):
    with tempfile.TemporaryDirectory(prefix="trial-", dir=scratch()) as trial:
        output = Path(trial) / "report"
        env = {**worker_env(None), "TMPDIR": trial, "TEMP": trial, "TMP": trial,
               "SHERLOQ_ASSETS": str(tree)}
        profile="photos-light" if photos else "smoke"
        count=8 if photos else 4
        command = [sys.executable, "-B", "bench.py", "run", profile, "--quiet",
                   "--max-seconds", "300", "--out", str(output)]
        if photos:
            command.extend(("--inputs",str(ROOT/"photos/inputs.json")))
        process = subprocess.run(command, cwd=ROOT, env=env, stdin=subprocess.DEVNULL,
                                 capture_output=True, timeout=330)
        need(process.returncode == 0, f"Smoke failed on the restricted tree (exit {process.returncode})")
        doc = load(output / "diagnostic.json")
        summary = verify(doc)
        counts = {k: summary[k] for k in ("exitCode", "byStatus", "attempts", "sessions", "warningEvents")}
        counts["infra"] = len(doc["infrastructure"])
        need(summary["exitCode"] == 0 and summary["byStatus"] == {"PASSED": count}
             and summary["attempts"] == count and summary["sessions"] == 1
             and not doc["infrastructure"],
             "Unexpected smoke diagnostics " + encode(counts).decode())
        return doc


def prove(photos=False):
    trace = receipt()
    profile="photos-light" if photos else "smoke"
    plan = compile_plan(load(ROOT / "profiles"/(profile+".json")),input_path=ROOT/"photos/inputs.json" if photos else None)
    names = observed_names(trace, plan.jobs, plan.profile["target"])
    need(names and len(plan.jobs) == (8 if photos else 4) and
         {case_key(j) for j in plan.jobs} == {k for k in trace["cases"] if (":" in k)==photos}
         and all(j.modes == ("cpu",) and not j.blocked() for j in plan.jobs)
         and set(plan.profile["requirements"]["axes"]) ==
         {"functional", "scientific", "cleanup"} | ({"acceleration"} if photos else set()),
         "The minimal profile contract has changed")
    with subset(roots(), names) as tree:
        def check():
            report = audit(Assets((tree,)), trace, plan.jobs, "chromium")
            need(report["exitCode"] == 0 and report["byState"] == {"verified": len(names)},
                 "Restricted tree integrity failure")
            return report
        before = check()
        try:
            doc = run_smoke(tree,photos)
        finally:
            need(check() == before, "Asset integrity changed during execution")
        need(doc["device"]["version"] == trace["version"] and doc["device"]["target"] == "chromium",
             "Browser does not match the recorded version")
        need(doc["plan"]["profile"] == plan.profile and doc["plan"]["build"] == plan.header["build"]
             and doc["plan"]["inputs"] == plan.header["inputs"], "Smoke profile or product changed")
        need({r["request"]["id"] for r in doc["records"]} == {j.id for j in plan.jobs}, "Incomplete workload")
        warnings = Counter((item["kind"], item.get("file", ""), item.get("cause", ""))
                           for row in doc["records"] for item in row["result"].get("warnings", []))
        return {"schema": "sherloq.sparse-smoke/1", "profile":profile, "trace": sha(trace), "browser": trace["version"],
                "files": len(names), "verifiedBytes": before["verifiedBytes"],
                "productRoots": 1, "integrityBeforeAndAfter": True,
                "diagnostic": doc["sha256"], "plan": doc["plan"]["id"],
                "warnings": [dict(kind=k, file=f, cause=c, count=n)
                             for (k, f, c), n in sorted(warnings.items())],
                **{k: doc["summary"][k] for k in ("sessions", "attempts", "byStatus", "byRoute", "byOracle")}}


if __name__ == "__main__":
    import argparse
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--photos",action="store_true")
    args=parser.parse_args()
    try:
        print(encode(prove(args.photos)).decode())
    except (ValueError, KeyError, TypeError, OSError, subprocess.SubprocessError) as err:
        detail = str(err) if isinstance(err, Invalid) else "Cannot complete the local hard-link trial"
        print(encode({"error": type(err).__name__, "detail": detail}).decode(), file=sys.stderr)
        sys.exit(1)
