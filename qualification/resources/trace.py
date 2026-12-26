"""Measure local product assets on four synthetic jobs and eight pinned photo jobs."""
from __future__ import annotations

import argparse
from pathlib import Path
import tempfile
import time
from uuid import uuid4

from lab.codec import ROOT, encode, load, decode, need, sha, save
from lab.evidence import assemble, device_info
from lab.plan import compile_plan
from lab.runtime import Process, expect_attempt, unpack, worker_env
from .assets import scratch, Assets, FORMAT, RECEIPT, roots, signature, runner_digest, relative_name, case_key


def complete_output(mode):
    """This trace covers exactly one source per request, including negative metadata results."""
    outputs = mode.get("outputs")
    if not isinstance(outputs, list) or len(outputs) != 1 or not isinstance(outputs[0], dict):
        return False
    result = outputs[0]
    files = result.get("files")
    return (result.get("state") == "done" and not result.get("error") and not result.get("partial")
            and isinstance(files, list) and any(
                isinstance(item, dict) and item.get("role") in ("result", "mask")
                and type(item.get("bytes")) is int and item["bytes"] > 0 and item.get("ext")
                for item in files))


def collect(job, plan, assets, inputs=None):
    # No private input or additional page instrumentation.
    trusted_sample = (inputs == ROOT/'photos/inputs.json' and job.row.get("native") and
                      job.row["fixture"]=="photograph" and job.row["config"] in ("file.hex","file.digest"))
    synthetic = inputs is None and job.row['fixtureSource']=='synthetic' and 'sample' not in job.row and job.row['sizeMP']==1
    need((synthetic or trusted_sample) and job.modes == ('cpu',) and not job.blocked(),'Unexpected trace workload')
    with tempfile.TemporaryDirectory(dir=scratch()) as folder:
        log = Path(folder) / 'requests.jsonl'
        env = {**worker_env(inputs), 'TMPDIR': folder, 'TMP': folder, 'TEMP': folder, 'SHERLOQ_ACCESS': str(log)}
        command = ['node', '--import', './resources/access.mjs', 'browser/worker.mjs', 'chromium']
        deadline = time.monotonic() + plan.profile['limits']['startupSeconds']

        def remaining():
            left = deadline - time.monotonic()
            need(left > 0, 'Worker timed out')
            return left

        worker = Process(command, env=env)
        try:
            ready = unpack(worker.receive(remaining))
            device_info(ready, plan, assets.catalog)
            attempt = uuid4().hex
            # Only startup is bounded. An admitted trace waits for evidence.
            deadline = float("inf")
            worker.send(dict(attempt=attempt, row=job.row, modes=job.modes, collect=True,
                             timeout=None), remaining)
            while True:
                answer = expect_attempt(worker.receive(remaining), attempt)
                if answer['type'] == 'result':
                    break
                need(answer['type'] == 'progress', 'Unexpected worker message')
            result = assemble(job, answer, {}, {},collect=True)
            # Only a complete request path can be used to select dependencies.
            # The scientific value of an output does not enter this trace.
            mode,=result['results']
            need(not answer['failures'] and mode.get('functional')=='reported' and
                 not mode.get("cleanupError") and not mode.get("lifecycle",{}).get("failures") and
                 complete_output(mode),
                 "Incomplete dependency trace for "+job.row["id"])
        finally:
            worker.close()
        records = [decode(line) for line in log.read_bytes().splitlines()]
        need(records and all(code in (200, 206) for code, _ in records), 'Failed request during smoke')
        names = {relative_name(name) for _, name in records}
        need(set(ready['assets']) <= names, 'Missing startup requests')
        return ready['version'], names


def observe():
    assets = Assets(roots())
    profile = load(ROOT / 'profiles/smoke.json')
    plan = compile_plan(profile)
    need(plan.profile['target'] == 'chromium' and len(plan.jobs) == 4 and
         {j.row['config'] for j in plan.jobs} ==
         {'file.hex', 'file.digest', 'metadata.structure', 'metadata.location'}, 'Unexpected profile')
    inputs = ROOT/'photos/inputs.json'
    photos = compile_plan(load(ROOT/'profiles/photos-light.json'),input_path=inputs)
    need(photos.profile["target"]=="chromium" and len(photos.jobs)==8 and
         len({j.row["sample"] for j in photos.jobs})==4 and
         {j.row["config"] for j in photos.jobs}=={"file.digest","file.hex"}, "Unexpected photo jobs")
    digest = runner_digest()
    seen, versions = {}, set()
    for campaign,manifest in ((plan,None),(photos,inputs)):
        for job in campaign.jobs:
            version, names = collect(job, campaign, assets, manifest)
            need(case_key(job) not in seen, "Duplicate trace case")
            seen[case_key(job)] = names
            versions.add(version)
    need(len(versions) == 1 and digest == runner_digest(), 'Browser or worker changed during the trace')
    common = set.intersection(*seen.values())
    names = set.union(*seen.values())
    external = {name: pin for name in sorted(names) if (pin := assets.pin(name)) is not None}
    report = dict(schema=FORMAT, build=assets.build['sha256'], target='chromium', runner=digest,
                  version=versions.pop(), common=sorted(common), external=external,
                  deferred=assets.deferred(names),
                  cases={case_key(j): dict(signature=signature(j), additional=sorted(seen[case_key(j)] - common))
                         for j in [*plan.jobs,*photos.jobs]})
    report['sha256'] = sha(report)
    return report


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--write', action='store_true', help='Explicitly refresh the smoke and photos-light trace')
    args = parser.parse_args()
    doc = observe()
    if args.write:
        save(RECEIPT, doc)
    else:
        stored = load(RECEIPT)
        if "observedSha256" in stored:
            # The shipped allocation covers the union across supported runs.
            # Check this observation exactly and every single job against its allowance.
            checksum = stored.pop("sha256")
            need(checksum == sha(stored) and stored["observedSha256"] == doc["sha256"]
                 and all(stored[k] == doc[k] for k in ("schema","runner","build","target","version"))
                 and stored["cases"].keys() == doc["cases"].keys(), "Smoke observation changed")
            for key, row in doc["cases"].items():
                permitted = stored["cases"][key]
                need(row["signature"] == permitted["signature"] and
                     set(doc["common"] + row["additional"]) <= set(stored["common"] + permitted["additional"]),
                     "Smoke case exceeds its file selection")
            for kind in ("external","deferred"):
                need(all(stored[kind].get(k)==v for k,v in doc[kind].items()), "Resource identity changed")
        else:
            need(doc == stored, 'Smoke access trace changed')
    print(encode({'trace': doc['sha256'], 'common': len(doc['common']),
                  'additional': {k: len(v['additional']) for k, v in doc['cases'].items()},
                  'outsideManifest': len(doc['external'])}).decode())
