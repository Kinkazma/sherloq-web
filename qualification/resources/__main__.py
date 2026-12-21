"""Check locally reconstructed SHERLOQ Web files. Does not launch a browser or download data."""
from __future__ import annotations

import argparse
from pathlib import Path
import sys

from bench import fraction, read_profile
from lab.codec import encode, need, Invalid
from lab.plan import compile_plan, resolved_inputs, TARGETS
from .admission import observed_names, audit, restore_plan
from .assets import Assets, roots, receipt


def main(args=None):
    cli = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    cli.add_argument('profile', help='Packaged profile or path to a profile')
    cli.add_argument('--shard', type=fraction, default=(1, 1))
    cli.add_argument('--target', choices=TARGETS)
    cli.add_argument('--inputs', type=Path, help='Use the same sample index as the plan compiler')
    cli.add_argument('--list', action='store_true', help='Include all checked paths in the JSON report')
    mode = cli.add_mutually_exclusive_group()
    mode.add_argument('--restore-plan', action='store_true', help='Print chunk identities not in localFiles')
    mode.add_argument('--paths', action='store_true', help='Print observed relative paths before restoring assets')
    cli.add_argument('--declared', action='store_true', help='Force a feature declaration audit')
    cli.add_argument('--hash-all', action='store_true', help='Also hash declared files (can read many GiB)')
    a = cli.parse_args(args)
    plan = compile_plan(read_profile(a.profile), target=a.target, input_path=resolved_inputs(a.inputs))
    jobs, scope = plan.shard(*a.shard)
    trace = receipt()
    target = plan.profile['target']
    if a.paths or a.restore_plan:
        need(not a.declared and not a.list and not a.hash_all, 'Use the offline export on its own')
        names = observed_names(trace, jobs, target)
        need(names and not any(j.blocked() for j in jobs), 'No matching access trace for these tasks')
        if a.paths:
            print('\n'.join(sorted(names)))
        else:
            print(encode(restore_plan(trace, names, plan.header['build']['dependency'])).decode())
        return 0
    report = audit(Assets(roots()), trace, jobs, target, force_declared=a.declared,
                   full_hash=a.hash_all, listing=a.list)
    report.update(plan=plan.fingerprint, shard=[scope['index'], scope['total']])
    print(encode(report).decode())
    return report['exitCode']


if __name__ == '__main__':
    try:
        sys.exit(main())
    except (ValueError, KeyError, TypeError, OSError, AttributeError, IndexError, RecursionError) as err:
        detail = str(err) if isinstance(err, Invalid) else 'Invalid or unreadable local metadata'
        print(encode({'error': type(err).__name__, 'detail': detail}).decode(), file=sys.stderr)
        sys.exit(1)
