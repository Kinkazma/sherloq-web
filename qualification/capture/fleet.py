"""Reconcile private returns on the receiving station. No scoring or packet rewriting."""
from __future__ import annotations

import argparse
from collections import Counter
from pathlib import Path
import re
import sys
import zlib

from lab.codec import HEX, encode, fields, load, need, sha
from lab.supervisor import INFRASTRUCTURE_STOPS
from . import packet
from .facts import facts


EXPECTED = "sherloq.field-fleet/1"
REPORT = "sherloq.field-inventory/1"
OPAQUE = re.compile("[0-9a-f]{32}")
ERRORS = (OSError, EOFError, ValueError, TypeError, KeyError, IndexError, AttributeError,
          OverflowError, RecursionError, zlib.error)


def _assignments(manifest):
    fields(manifest, ("schema", "expected"))
    items = manifest["expected"]
    need(manifest["schema"] == EXPECTED and isinstance(items, list) and 1 <= len(items) <= 10000,
         "Invalid expected roster")
    slots = {}
    for index, item in enumerate(items, 1):
        fields(item, ("station", "plan", "campaign"))
        station, plan, campaign = item["station"], item["plan"], item.get("campaign")
        need(OPAQUE.fullmatch(station) and HEX.fullmatch(plan) and
             ("campaign" not in item or OPAQUE.fullmatch(campaign)), "Invalid return identity")
        choices = slots.setdefault((station, plan), {})
        need(campaign not in choices and (not choices or (None not in choices and campaign is not None)),
             "Overlapping expected assignments")
        choices[campaign] = index
    return slots


def _describe_stage(stage):
    manifest = stage["manifest"]
    shard = manifest["shard"]
    events = stage["events"]
    rows = facts(stage["requests"], events)
    opened, tail = stage["opened"], stage["unfinishedLine"]
    need(type(opened) is bool and (tail is None or opened and isinstance(tail, dict) and tail),
         "Unbound incomplete line")
    sessions = {e["session"] for e in events if e["kind"] == "session"}
    attempts = {e["attempt"] for e in events if e["kind"] == "start"}
    closed = sum(row["endSeq"] is not None for row in rows)
    counts = dict(requested=len(rows), settled=closed, pending=len(rows)-closed,
                  received=sum(row["collection"] == "received" for row in rows),
                  receiptsOnly=sum(row["collection"] == "receipts-only" for row in rows),
                  missingAcks=sum("page-ack-missing" in a["flags"] for row in rows for a in row["attempts"]),
                  modes=sum(len(row["modes"]) for row in rows),
                  reportedModes=sum(m["output"] is not None for row in rows for m in row["modes"]),
                  attempts=len(attempts), events=len(events), unfinishedLines=int(tail is not None))
    stopped = bool(events and events[-1]["kind"] == "stop")
    unconfirmed=sessions-{e["session"] for e in events if e["kind"]=="closed"}
    shutdown=sum(e["kind"]=="shutdown-error" for e in events)
    reason=events[-1]["reason"] if stopped else None
    incidents={}
    if unconfirmed:
        counts["unclosedSessions"]=len(unconfirmed)
    if shutdown:
        counts["shutdownIncidents"]=shutdown
    if shutdown or reason in INFRASTRUCTURE_STOPS or (unconfirmed and stopped):
        counts["transportIncidents"]=1
        incidents.update(transportExitCode=1,stopReason=reason)
    complete = opened and stopped and not (counts["pending"] or counts["missingAcks"] or tail or incidents)
    # Before dispatch the shard has no parent. On opening, the parent and the
    # campaign become part of the immutable anchor of that stage.
    base = sha(dict(plan=manifest["plan"]["id"], shard={k: v for k, v in shard.items() if k != "parent"}))
    return dict(base=base, anchor=sha(manifest), chain=b"".join(bytes.fromhex(e["sha256"]) for e in events),
                tail=sha(tail), sessions=sessions, attempts=attempts,
                summary=dict(head=stage["head"], opened=opened, stopped=stopped, complete=bool(complete),
                             counts=counts,**incidents))


def _read(path, index, assignments, stations, groups, seen):
    """Keep only fixed-size identities and lineage witnesses after each verified read."""
    file = dict(index=index, status="rejected")
    if not Path(path).name.endswith((".json", ".json.gz")):
        return dict(file, reason="unexpected-extension")
    value = packet.read(path)
    header = value["plan"]
    collection = header.get("collection") or {}
    station = collection.get("station")
    if (collection.get("schema") != "sherloq.recording/1" or not isinstance(station, str)
            or not OPAQUE.fullmatch(station)):
        return dict(file, reason="missing-station")
    plan, campaign, key = header["id"], value["campaign"], value["sha256"]
    file.update(station=station, plan=plan, campaign=campaign, packet=key)
    if station not in stations:
        return dict(file, reason="unexpected-station")
    choices = assignments.get((station, plan))
    if choices is None:
        return dict(file, reason="unexpected-plan")
    slot = choices.get(campaign, choices.get(None))
    if slot is None:
        return dict(file, reason="unexpected-campaign")
    file["slot"] = slot
    if key in seen:
        return dict(file, status="duplicate", duplicateOf=seen[key])
    stages = {s["id"]: dict(_describe_stage(value["stages"][s["id"]]), after=s["after"])
              for s in header["steps"]}
    file["unfinishedLines"] = sum(p["summary"]["counts"]["unfinishedLines"] for p in stages.values())
    groups[slot][key] = dict(campaign=campaign, stages=stages)
    seen[key] = index
    return dict(file, status="candidate")


def _longest(parts):
    """A longer fork is not a continuation. Compare the entire committed prefix."""
    if len({s["base"] for s in parts.values()}) != 1:
        return None, dict(code="different-shard")
    opened = {k: s for k, s in parts.items() if s["summary"]["opened"]}
    if not opened:
        return set(parts), None
    if len({s["anchor"] for s in opened.values()}) != 1:
        return None, dict(code="different-anchor")
    reference = min(opened, key=lambda k: (-len(opened[k]["chain"]), k))
    chain = opened[reference]["chain"]
    for key in sorted(opened):
        other = opened[key]["chain"]
        if not chain.startswith(other):
            # The first differing event is a stable locator even if the files arrive out of order.
            i = next(i for i in range(0, len(other), 32) if chain[i:i+32] != other[i:i+32])
            return None, dict(code="journal-fork", firstDifferentSeq=1+i//32, packets=[reference, key],
                              commonHead=chain[i-32:i].hex() if i else opened[key]["anchor"])
    winners = {k for k, s in opened.items() if len(s["chain"]) == len(chain)}
    if len({opened[k]["tail"] for k in winners}) > 1:
        return None, dict(code="different-uncommitted-tail", packets=sorted(winners),
                          commonHead=opened[reference]["summary"]["head"])
    return winners, None


def _choose(slot, expected, group):
    record = dict(slot=slot, expected=expected, candidates=sorted(group))
    if not group:
        return dict(record, status="absent")
    campaigns = {p["campaign"] for p in group.values()}
    if len(campaigns) != 1:
        return dict(record, status="conflict", reasons=[{"code": "ambiguous-campaign"}])
    record["campaign"] = next(iter(campaigns))
    stages = next(iter(group.values()))["stages"]
    issues, options = [], {}
    for name in stages:
        choices, issue = _longest({key: p["stages"][name] for key, p in group.items()})
        if issue:
            issues.append(dict(stage=name, **issue))
        else:
            options[name] = choices
    if issues:
        return dict(record, status="conflict", reasons=issues)

    # Prefer one observed snapshot for all stages whenever one exists. If
    # snapshots are complementary, do not credit a changed dependency.
    common = set.intersection(*options.values())
    whole = min(common) if common else None
    picked, used_sessions, used_attempts, totals = {}, set(), set(), Counter()
    for name, stage in stages.items():
        candidates = options[name]
        if group[min(candidates)]["stages"][name]["summary"]["opened"]:
            for dependency in stage["after"]:
                candidates = candidates.intersection(options[dependency])
        if not candidates:
            issues.append(dict(stage=name, code="different-prerequisite-snapshot"))
            continue
        key = whole or min(candidates)
        part = group[key]["stages"][name]
        if used_sessions.intersection(part["sessions"]) or used_attempts.intersection(part["attempts"]):
            issues.append(dict(stage=name, code="reused-event-identity"))
        used_sessions.update(part["sessions"])
        used_attempts.update(part["attempts"])
        picked[name] = dict(packet=key, **part["summary"])
        totals.update(part["summary"]["counts"])
    if issues:
        return dict(record, status="conflict", reasons=issues)
    status = "complete" if all(s["complete"] for s in picked.values()) else "partial"
    relation = ("single" if len(group) == 1 else "complementary" if not whole else
                "equivalent" if len(common) == len(group) else "continued")
    return dict(record, status=status, relation=relation, wholePacket=whole, stages=picked, counts=dict(totals))


def inventory(manifest, paths):
    """One roster entry per expected assignment and one disposition per input file."""
    assignments = _assignments(manifest)
    stations = {key[0] for key in assignments}
    groups = {i: {} for i in range(1, len(manifest["expected"])+1)}
    files, seen = [], {}
    for index, path in enumerate(paths, 1):
        try:
            result = _read(path, index, assignments, stations, groups, seen)
        except ERRORS:
            # A malformed or unreadable file has no trusted station or plan.
            result = dict(index=index, status="rejected", reason="unverified-return")
        files.append(result)
    rows = [_choose(i, item, groups[i]) for i, item in enumerate(manifest["expected"], 1)]
    totals, selected = Counter(), set()
    for row in rows:
        if "counts" in row:
            totals.update(row["counts"])
            selected.update(stage["packet"] for stage in row["stages"].values())
    for file in files:
        if file["status"] == "candidate":
            row = rows[file["slot"]-1]
            file["status"] = ("conflict" if row["status"] == "conflict" else
                              "selected" if file["packet"] in selected else "covered")
    counts = Counter(row["status"] for row in rows)
    kinds = Counter(f["status"] for f in files)
    code = 1 if counts["conflict"] or kinds["rejected"] or totals["transportIncidents"] else 3 if counts["absent"] or counts["partial"] else 0
    summary = dict(expected=len(rows), stations=len(stations), complete=counts["complete"],
                   absent=counts["absent"], partial=counts["partial"], conflicts=counts["conflict"],
                   files=len(files), rejected=kinds["rejected"], duplicates=kinds["duplicate"],
                   selectedFiles=kinds["selected"], coveredFiles=kinds["covered"],
                   talliedAssignments=counts["complete"]+counts["partial"], tallied=dict(totals), exitCode=code)
    return packet.seal(dict(schema=REPORT, manifestSha256=sha(manifest), summary=summary,
                            assignments=rows, files=files))


def main(argv=None):
    parser = argparse.ArgumentParser(description="Pointer les retours locaux sans les fusionner.")
    parser.add_argument("expected", type=Path, help="manifeste des retours attendus")
    parser.add_argument("returns", nargs="*", type=Path, help="retours .json ou .json.gz")
    args = parser.parse_args(argv)
    try:
        need(args.expected.is_file() and args.expected.stat().st_size <= 4*1024**2, "Bad manifest")
        result = inventory(load(args.expected), args.returns)
    except ERRORS:
        result = dict(schema=REPORT, error="invalid-manifest", summary=dict(exitCode=2))
    sys.stdout.write(encode(result).decode("utf-8")+"\n")
    return result["summary"]["exitCode"]


if __name__ == "__main__":
    raise SystemExit(main())
