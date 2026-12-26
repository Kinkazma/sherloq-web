# SHERLOQ Web qualification

This tree contains the runner, synthetic fixtures and readers. A plan describes requests. Only an explicit run invokes an analysis. The initial CPU profile uses a fixed synthetic seed of 112 and Chromium. Each half contains two requests. The first half covers file digests and metadata structure.

For a selection across Linux machines, see the [campaign guide](CAMPAIGN.md). The `science-dinolizer` suite pairs DinoLizer and DinoLizer Mini on the same inputs. Use the private launcher for photographic inputs. Keep private details out of the workflow form.

## Reconstruct a fraction

Use a clean checkout, Python 3.11 or 3.12, Node.js 22 and npm. The Python runner uses the standard library. Run these commands from the repository root in a POSIX shell. Choose a fresh directory outside the checkout for each attempt.

```sh
WORK=$(mktemp -d)
python3 -IB qualification/ci/check.py
python3 -IB qualification/ci/restore.py patterns --profile smoke --shard 1/2
python3 -IB qualification/ci/restore.py stage --root "$PWD" --out "$WORK/assets" --profile smoke --shard 1/2
npm ci --prefix web/engine-source --ignore-scripts --no-audit --no-fund
export SHERLOQ_PLAYWRIGHT="$PWD/web/engine-source/node_modules/playwright/index.mjs"
export PLAYWRIGHT_BROWSERS_PATH="$WORK/browsers"
node web/engine-source/node_modules/playwright/cli.js install chromium
```

The patterns command lists the exact paths needed from the product checkout. Keep the runner available separately when using sparse checkout. The candidate file set was derived from a previous access trace and rebound to this source revision by digest. Its completeness still needs a browser run. Staging rejects a missing, substituted or unverified component. The disk projection uses example allowances. Check actual free space too.

## Plan, collect and check

Choose a unique numeric run ID and attempt number and a random 32-character lowercase hexadecimal station alias. The values below are illustrative. Keep the identity, input files, checkout, target and budget unchanged when continuing a partial run.

```sh
set -- --root "$WORK/assets" --browser chromium --profile smoke --shard 1/2 --seed 112 \
  --run-id 42 --attempt 1 --station aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa --budget-bytes 16000000000
python3 -IB qualification/ci/portable.py plan "$@"
```

For an intentional collection, use the same arguments with the commands below. Inspect each return code before continuing. Code 3 means pending work or a resource refusal. Continue only after verifying the first receipt has one settled request and one pending. Use `--resume` only to lift an explicit pause. Code 1 requires investigation.

```sh
python3 -IB qualification/ci/portable.py run "$@" --out "$WORK/results" --max-jobs 1
python3 -IB qualification/ci/portable.py run "$@" --out "$WORK/results"
python3 -IB qualification/ci/portable.py check "$@" --out "$WORK/results"
```

A closed run returns the existing receipt. A different attempt needs a new folder. The disk check limits admission of new work. It cannot guarantee completion of an operation already in progress. Keep working directories and full receipts private. POSIX locking and process cleanup need separate validation on other systems.

## Sources and interpretation

The [catalogue](plans/catalog.json) lists 67 panels. The runner can plan 957 cases, including both DinoLizer variants. Some require separately licensed model resources or specific hardware. The smoke profile does not use those models. Keep D2PRL at 448. [Field contracts](plans/contracts.json) and [comparison notes](science/README.md) describe compact local signatures. Match each output with its own reference method on the same input. A complete record describes execution and cleanup, independently of scientific validity.

The optional photographic fixtures come from [scikit-image 0.25.2](https://scikit-image.org/docs/0.25.x/api/skimage.data.html). Camera by Lav Varshney, Chelsea by Stefan van der Walt and Coffee by Rachel Michetti (Pikolo Espresso Bar) are CC0. Rocket is a SpaceX photograph released into the public domain. [Source records and digests](photos/sources.json) identify the original files. Synthetic controls and known masks are separate from the photographic originals.

## Start one GitHub Actions run

In **Actions → SHERLOQ Web qualification → Run workflow**, select `main` and `smoke-1-of-2`. An authorized operator or assistant can submit the same order with the GitHub CLI.

```sh
gh workflow run qualification.yml --repo Kinkazma/sherloq-web --ref main -f order=smoke-1-of-2
gh run list --repo Kinkazma/sherloq-web --workflow qualification.yml --event workflow_dispatch
```

This manual workflow accepts only the first half of the CPU smoke profile. The default order uses Chromium on a standard Ubuntu 24.04 x64 runner. For a paired check, select `smoke-pair-1-of-2` instead. It schedules two independent jobs for the same revision, one on x64 and one on arm64. Both use the same synthetic inputs and seed. Each runner checks its architecture, verifies disk admission, restores the selected files, collects one request, continues in the same folder and verifies the closed receipt. A new dispatch creates a fresh run. The workflow never cancels an active run.

The paired run produces one artifact per architecture. Check the revision, architecture, run and attempt in each summary. The station identifiers must differ. Match entries by method, fixture, seed and parameters. Check the input hashes before interpreting any difference in the outputs.

For a specific run, use its numeric ID and a new destination.

```sh
gh run download RUN_ID --repo Kinkazma/sherloq-web --dir NEW_DIRECTORY
```

The artifact expires after three days. Check the SHA-256 of `events.jsonl` against `journalSha256` in `summary.json`. Inspect the revision, run, attempt and fraction before comparing the two case IDs, parameters, inputs and output digests with an independent reference. The summary records collection completeness. A reported output can still be wrong. Absent scientific measurements remain unknown. A failed or interrupted job may have only a partial journal or no artifact. No original files, browser profiles, export archives or raw receipts are uploaded.

To suspend new dispatches, disable **SHERLOQ Web qualification** in Actions. Keep existing work intact. Re-enable the same workflow to accept orders again.
