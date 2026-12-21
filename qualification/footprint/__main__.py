"""Model an isolated checkout on a single volume, without restoring assets."""
import argparse
from pathlib import Path
import re
import shutil
import sys

from lab.codec import ROOT, Invalid, encode, load, need, sha
from lab.plan import TARGETS, compile_plan
from resources.assets import receipt, roots
from . import DEFAULT_BUDGET, allowances, project
from .grouping import group
from .stock import HERE, Metadata, Stock, compact_index, photograph_pack, trace_members


def build(args):
    trace = receipt()
    if args.profile == "index":
        trace_members(trace)
        return compact_index(trace, Metadata(roots()))
    need(re.fullmatch("[a-z0-9_-]+", args.profile), "Expected a packaged profile")
    raw = load(ROOT / "profiles" / (args.profile + ".json"))
    target = args.target or raw.get("target", "chromium")
    spec = {"schema": "sherloq.disk-allowances/1"}
    if args.allowances:
        path = args.allowances
        need(path.suffix == ".json" and path.is_file() and not path.is_symlink() and
             path.stat().st_size <= 64 * 1024, "Expected a small local allowance document")
        spec = load(path)
    config = allowances(spec, target)
    unit = config["blockBytes"] or 1
    pack = photograph_pack(unit)
    native = "nativePhotos" in raw["select"]
    manifest = ROOT / "photos/inputs.json" if native else None
    if args.inputs:
        need(native and not args.inputs.is_symlink() and args.inputs.absolute() == manifest,
             "Use the bundled photos/inputs.json for native photo profiles")
    plan = compile_plan(raw, target=target, input_path=manifest)
    need(plan.header["inputs"] == (pack["manifest"] if native else None), "Changed photo manifest")
    pack["usedAsInput"] = native
    index = load(HERE / "sizes.json")
    stock = Stock(plan, trace, index, unit, Metadata(roots()) if args.declared else None)
    report = project(plan, stock, config, pack, budget=args.budget_bytes,
                     free=shutil.disk_usage(ROOT).free if args.local_free else None,
                     shards=args.shards, max_shards=args.max_shards)
    report.update(profile=args.profile, dependency=plan.header["build"]["dependency"], measuredPeak=False,
                  accessTrace=sha(trace), traceMembers=stock.trace_counts,
                  referenceBrowser=trace["version"], index=index["sha256"],
                  referenceTarget=trace["target"], currentBrowserScripts=stock.current,
                  exampleAllowances=args.allowances is not None and
                  args.allowances.resolve() == (HERE / "example.json").resolve())
    if args.group:
        need(not config["unknown"], "Supply explicit disk allowances before proposing resource groups")
        need(args.declared or all(stock.matched.values()), "Use --declared for jobs without a matching trace")
        report["proposal"] = group(plan, stock, config, pack, report["effectiveBytes"])
    return report


def main(argv=None):
    cli = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    cli.add_argument("profile", help="Packaged profile or 'index' to print an updated size table")
    cli.add_argument("--target", choices=TARGETS)
    cli.add_argument("--inputs", type=Path, help="Optional explicit photos/inputs.json for a native profile")
    cli.add_argument("--budget-bytes", type=int, default=DEFAULT_BUDGET)
    cli.add_argument("--allowances", type=Path)
    cli.add_argument("--local-free", action="store_true", help="Also cap the budget at this volume's free bytes")
    cli.add_argument("--declared", action="store_true", help="Use trusted SHERLOQ_ASSETS metadata only")
    cli.add_argument("--group", action="store_true", help="Also propose an indicative resource-first layout")
    choice = cli.add_mutually_exclusive_group()
    choice.add_argument("--shards", type=int)
    choice.add_argument("--max-shards", default=4, type=int)
    args = cli.parse_args(argv)
    try:
        result = build(args)
        print(encode(result).decode())
        return result.get("exitCode", 0)
    except (ValueError, KeyError, TypeError, OSError, AttributeError, RuntimeError, IndexError) as err:
        message = str(err) if isinstance(err, Invalid) else "Cannot read valid local metadata"
        print(encode(dict(error=type(err).__name__, detail=message)).decode(), file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
