"""Close the two-method photographic rehearsal. Never infer a cause from coincident outputs."""
from __future__ import annotations

import argparse
from collections import Counter
from pathlib import Path
import sys

from footprint import panel
from lab.codec import Invalid, encode, load, need, save, sha
from lab.evidence import is_hash
from ledger.photographs import build
from ci.roles import pack

# Equality of the three exact RGBA8 fingerprints, in the order I=import, C=client, R=control.
RELATIONS = {
    (True, True, True): "I=C=R",
    (False, True, False): "C=R",
    (True, False, False): "I=R",
    (False, False, True): "I=C",
    (False, False, False): "distinct",
}
STATUSES = ("PASSED", "FAILED_NUMERICAL", "INCONCLUSIVE", "FAILED_FUNCTIONAL",
            "UNSUPPORTED", "FAILED_INFRASTRUCTURE")
VERDICTS = ("PASSED", "INCONCLUSIVE", "FAILED", "FAILED_NUMERICAL")


def relation(case):
    a, b, c = case["imported"], case["probes"]["client"], case["raw"]
    need(all(is_hash(v) for v in (a,b,c)), "Expected three pixel digests")
    keys = ("importAgreesWithRaw","clientAgreesWithRaw","importAgreesWithClient")
    flags = (a==c, b==c, a==b)
    need(all(case[k] is flag for k,flag in zip(keys,flags)), "Inconsistent pixel equality")
    return RELATIONS[flags]


def row(case, test, status):
    # Rebuild from discrete values only. Discard paths, free text, capabilities and source names.
    method, index = test["operation"], case["photo"]
    need(method in panel.METHODS and type(index) is int and 1 <= index <= 4 and
         case["target"] == "chromium" and case["mode"] == "cpu" and
         case["withinGroupVariants"] == 1, "Unexpected or ambiguous measurement")
    need(status in STATUSES and test["scientific"] in VERDICTS, "Unexpected verdict")
    need(test["measured"] is True and type(test["agreesWithRaw"]) is bool and
         is_hash(test["exportSha256"]), "Missing numerical control")
    matches = test["matches"]
    need(type(matches) is list and matches == [k for k in ("client","default","none") if k in matches],
         "Invalid export matches")
    eq = relation(case)
    agrees = "client" in matches
    raw = test["agreesWithRaw"]
    # A single instrument may have the same output on two different rasters.
    need(eq not in ("I=C=R","C=R") or agrees == raw, "Equal controls disagree")
    need(status != "PASSED" or (eq == "I=C=R" and raw and agrees and test["scientific"]=="PASSED"),
         "An observed discrepancy cannot be reported as a pass")
    return dict(photo=index,operation=method,pixels=eq,clientOutput=agrees,rawOutput=raw,
                defaultOutput="default" in matches,noneOutput="none" in matches,
                scientific=test["scientific"],status=status,output=test["exportSha256"],
                rasters=sha([case["imported"],case["probes"]["client"],case["raw"]]))


def inspect(sources):
    rows = {}
    manifest, samples = pack()
    photos = {s["files"][0]["sha256"]:i for i,s in enumerate(samples,1)}
    required = {(i,op) for i in photos.values() for op in panel.METHODS}
    for doc in sources:
        need(doc["plan"]["inputs"] == manifest, "Unexpected photograph pack")
        # build() verifies the full native diagnostic before any projection.
        review = build(doc)
        report = review["summary"]
        need(not report["skipped"] and report["inconsistentGroups"] == 0,
             "Missing or inconsistent photographic observations")
        statuses = {}
        for record in doc["records"]:
            request = record["request"]
            key = photos[request["inputHashes"][0]], request["operation"]
            need(key not in statuses and key in required and record["result"], "Invalid photographic case")
            statuses[key] = record["result"]["status"]
        for case in review["cases"]:
            need(photos[case["digest"]] == case["photo"], "Misattributed photograph")
            for test in case["tests"]:
                key = case["photo"], test["operation"]
                need(key in statuses and key not in rows, "Duplicate or extra measurement")
                rows[key] = row(case,test,statuses.pop(key))
        need(not statuses, "Missing export")
    need(rows.keys() == required, "Incomplete numerical panel")
    return [rows[key] for key in sorted(rows)]


def counts(values):
    need(len(values) == 8 and {(v["photo"],v["operation"]) for v in values} ==
         {(i,m) for i in range(1,5) for m in panel.METHODS}, "Wrong population")
    groups = {i:{v["rasters"] for v in values if v["photo"]==i} for i in range(1,5)}
    return dict(tasks=len(values),photos=len(groups),status=dict(Counter(v["status"] for v in values)),
                clientMatches=sum(v["clientOutput"] for v in values),rawMatches=sum(v["rawOutput"] for v in values),
                pixelRelationsByTask=dict(Counter(v["pixels"] for v in values)),
                unstablePhotos=[i for i,h in groups.items() if len(h)!=1])


def project(root):
    original = panel.review(root)
    info = load(root / "panel.json")
    fractions = original["fractions"]
    phases, signatures = {}, {}
    for phase in panel.PHASES:
        docs = [load(root / f"{phase}-{i}/diagnostic.json") for i in range(1,fractions+1)]
        need(all(doc["plan"]["id"] == original["plan"] for doc in docs), "Changed plan")
        cases = inspect(docs)
        stat = counts(cases)
        need(stat["status"] == original["statuses"][phase], "Changed decision")
        signatures[phase] = [d["sha256"] for d in docs]
        phases[phase] = dict(summary=stat,cases=cases)
    same = encode(phases["observed"])==encode(phases["restricted"])
    unstable = any(v["summary"]["unstablePhotos"] for v in phases.values())
    result = dict(schema="sherloq.panel-closed/1",scope="local-two-method-rehearsal",
                  trial=info["sha256"],plan=original["plan"],sources=signatures,
                  observed=phases["observed"],restricted=phases["restricted"],
                  comparison=dict(equalEvidence=same,consistentWithinPhoto=not unstable,
                                  repeatedConditions=2,distinctPhotos=4),
                  exitCode=original["exitCode"] if same and not unstable else 2)
    return dict(result,sha256=sha(result))


def confirm(actual, expected):
    need(encode(actual)==encode(expected), "Closed document differs from the verified panel")


def main(argv=None):
    cli = argparse.ArgumentParser(description=__doc__,allow_abbrev=False)
    cli.add_argument("panel",type=Path)
    choice = cli.add_mutually_exclusive_group()
    choice.add_argument("--out",type=Path)
    choice.add_argument("--check",type=Path)
    cli.add_argument("--require-pass",action="store_true")
    args = cli.parse_args(argv)
    try:
        result = project(args.panel)
        if args.out:
            need(not args.out.exists() and not args.out.is_symlink(), "Choose a fresh output")
            save(args.out,result)
        if args.check:
            confirm(load(args.check),result)
        print(encode(dict(**result["comparison"],exitCode=result["exitCode"],
                          observed=result["observed"]["summary"],
                          restricted=result["restricted"]["summary"]) if args.out or args.check else result).decode())
        return result["exitCode"] if args.require_pass or not args.check else 0
    except (OSError,ValueError,TypeError,KeyError,AttributeError,IndexError,RuntimeError,panel.Fault) as exc:
        print(str(exc) if isinstance(exc,Invalid) else type(exc).__name__, file=sys.stderr)
        return 1


if __name__=="__main__":
    raise SystemExit(main())
