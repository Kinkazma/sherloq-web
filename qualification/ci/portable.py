"""Portable, bounded entry point to the CPU smoke profile. No remote control."""
import argparse
import os
from pathlib import Path
import sys
import subprocess

ROOT = Path(__file__).resolve().parents[1]


def main():
    parser = argparse.ArgumentParser(allow_abbrev=False, description=__doc__)
    parser.add_argument("action", choices=("plan", "run", "check"))
    parser.add_argument("--root", type=Path, required=True, help="Reconstructed asset directory")
    parser.add_argument("--browser", choices=("chromium",), required=True)
    parser.add_argument("--profile", choices=("smoke",), required=True)
    parser.add_argument("--shard", choices=("1/2", "2/2"), required=True)
    parser.add_argument("--seed", type=int, choices=(112,), required=True)
    for name in ("run-id", "attempt", "station", "budget-bytes"):
        parser.add_argument("--"+name, required=True)
    parser.add_argument("--out", type=Path)
    parser.add_argument("--max-jobs", type=int, choices=(1, 2))
    parser.add_argument("--resume", action="store_true")
    args = parser.parse_args()
    if args.root.is_symlink() or not args.root.is_dir():
        parser.error("Provide the reconstructed asset directory")
    sys.path.insert(0, str(ROOT))
    from ci.restore import selection
    selected = selection(tuple(map(int,args.shard.split("/"))), args.profile)
    if any(j.row.get("seed",112)!=args.seed or j.modes!=("cpu",) for j in selected.jobs):
        parser.error("Fixture or route mismatch")
    cmd = [sys.executable, "-IB", "ci/record.py", args.action]
    for name in ("profile","shard","run_id","attempt","station","budget_bytes","max_jobs"):
        value = getattr(args, name)
        if value is not None:
            cmd.append("--"+name.replace("_","-")+"="+str(value))
    if args.out:
        cmd.extend(["--out", str(args.out.resolve())])
    if args.resume:
        cmd.append("--resume")
    return subprocess.run(cmd, cwd=ROOT, env=dict(os.environ,SHERLOQ_ASSETS=str(args.root.resolve()))).returncode


if __name__ == "__main__":
    sys.exit(main())
