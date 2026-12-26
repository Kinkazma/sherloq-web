"""Project one verified shard journal onto its ordered job requests, without adjudicating it."""


def _require(value, message):
    if not value:
        raise ValueError(message)


def _flag(record, name):
    if name not in record["flags"]:
        record["flags"].append(name)


def _empty(request):
    names = request["modes"]
    _require(len(set(names)) == len(names), "Repeated requested mode")
    modes = [
        dict(requested=name, actual=None, output=None, source=None, seq=None, attempt=None,
             at=None, phase=None, elapsed=None, inputs=None, reportedSeq=None, pulseSeqs=[],
             previous=[], flags=[])
        for name in names
    ]
    return dict(request=request, attempts=[], modes=modes, status=None, reason=None,
                error=None, collection=None, start=None, end=None, endSeq=None, flags=[])


def _attempt(event, session):
    return dict(attempt=event["attempt"], session=session.get("session"),
                sessionSeq=session.get("seq"), deviceId=session.get("deviceId"),
                sequence=event["seq"], start=event["at"], end=None, endSeq=None, phase=None,
                elapsed=None, status=None, final=None, error=None, receipts={}, events=[event["seq"]],
                pulses=[], diagnostics=[], flags=[])


def _evidence(mode, event, source, output, inputs):
    """Keep the issuing interval. A partial return cannot replace a durable receipt."""
    _require(isinstance(output, dict) and output.get("requested") == mode["requested"],
             "Mode output does not match request")
    actual = output.get("actual")
    _require(actual is None or isinstance(actual, str), "Invalid observed route")
    evidence = dict(requested=mode["requested"], source=source, output=output, actual=actual,
                    seq=event["seq"], attempt=event["attempt"], at=event["at"], phase=event.get("phase"),
                    elapsed=event.get("elapsed"), inputs=inputs)
    if mode["source"] is not None:
        same_attempt = mode["attempt"] == event["attempt"]
        same_evidence = same_attempt and output == mode["output"]
        if source == "partial" and mode["source"] == "checkpoint":
            if not same_evidence:
                _flag(mode, "partial-after-checkpoint")
                mode["previous"].append(evidence)
            return
        _require(mode["source"] == "partial" or mode["source"] == "storageIncident" and not same_attempt,
                 "Conflicting mode receipts")
        if not same_evidence:
            if same_attempt:
                _flag(mode, "changed-after-partial")
            mode["previous"].append({k: mode[k] for k in evidence})
    mode.update(evidence)


def _observation(row, modes, attempt, event, report, incident):
    """Read results only. Assessment projections never supply a missing result or backend."""
    attempt["report"] = {k: v for k, v in report.items() if k != "observation"}
    obs = report.get("observation")
    if obs is None:
        return
    attempt["observation"] = {k: v for k, v in obs.items() if k != "results"}
    returned = {}
    for output in obs.get("results", []):
        name = output.get("fromReceipt", output.get("requested"))
        witness = output.get("witness") or {}
        measurement = witness.get("measurement") if isinstance(witness,dict) else None
        if (isinstance(measurement,dict) and "documentParts" in measurement) or attempt.get("partSeqs"):
            from .document_parts import DocumentParts
            _require(isinstance(measurement,dict) and len(obs["results"])==1,"Unbound document result")
            chunks=DocumentParts(collect=True)
            for pulse in attempt["pulses"]:
                if "documentPart" in (pulse.get("progress") or {}):
                    _require(pulse.get("phase")=="document-part" and pulse.get("requested")==name,
                             "Unbound document part")
                    chunks.add(pulse["progress"]["documentPart"])
            output=dict(output,witness=dict(witness,measurement=chunks.finish(measurement)))
        _require(name in modes and name not in returned, "Unknown or duplicate observation mode")
        mode = modes[name]
        if "fromReceipt" in output:
            _require(set(output) == {"fromReceipt"} and mode["source"] == "checkpoint",
                     "Unresolved checkpoint reference")
        elif mode["source"] == "checkpoint":
            # Some historical observations retained the whole mode instead of a reference.
            _require(output == mode["output"], "Changed output after checkpoint")
        else:
            _evidence(mode, event, "storageIncident" if incident else "end", output, obs.get("inputs"))
        returned[name] = mode["seq"]
        if not incident:
            mode["reportedSeq"] = event["seq"]
        if mode["attempt"] != attempt["attempt"]:
            _flag(mode, "earlier-attempt")
            _flag(row, "earlier-attempt")
    attempt["reported"] = returned


def _finish(row, modes, attempt, event):
    incident = "storageIncident" in event
    report = (event.get("storageIncident") if incident else event.get("result")) or {}
    error = event.get("error") or report.get("error")
    attempt.update(end=event["at"], endSeq=event["seq"], status=event["status"],
                   final=event["final"], error=error)
    if "delivery" in event:
        attempt["deliverySeq"] = event["seq"]
    if incident:
        _flag(attempt, "storage-incident")
        _flag(row, "storage-incident")
    if isinstance(error, dict) and error.get("timing") == "bounded-estimate":
        _flag(attempt, "bounded-estimate")
        _flag(row, "bounded-estimate")
    if report:
        _require(report.get("status", event["status"]) == event["status"], "Conflicting end status")
        _observation(row, modes, attempt, event, report, incident)
    if event["final"]:
        row.update(end=event["at"], endSeq=event["seq"], status=event["status"], error=error,
                   collection=report.get("collection"), reason=report.get("reason"))
        if row["collection"] in ("received", "receipts-only"):
            _flag(row, row["collection"])


def _describe(row):
    attempts = row["attempts"]
    if not attempts:
        _flag(row, "no-start")
    if len(attempts) > 1:
        _flag(row, "retried")
    for attempt in attempts:
        if "deliverySeq" in attempt and "ackSeq" not in attempt:
            _flag(attempt, "page-ack-missing")
            _flag(row, "page-ack-missing")
    if attempts and attempts[-1]["endSeq"] is None:
        _flag(attempts[-1], "open-attempt")
        _flag(row, "open-attempt")
    if row["endSeq"] is None:
        _flag(row, "unsettled")
    if row["request"].get("excluded"):
        _flag(row, "modes-excluded")
    for mode in row["modes"]:
        output = mode["output"]
        if output is None:
            _flag(mode, "missing-mode")
            if mode["pulseSeqs"]:
                _flag(mode, "pulse-without-output")
        else:
            if mode["source"] == "checkpoint" and mode["reportedSeq"] is None:
                _flag(mode, "checkpoint-only")
            if mode["source"] == "partial":
                _flag(mode, "partial-only")
            if mode["source"] == "storageIncident":
                _flag(mode, "incident-only")
            if mode["actual"] is None:
                _flag(mode, "no-actual")
            if mode["actual"] == "cpu" and mode["requested"] in ("accelerated", "webgpu", "mixed"):
                _flag(mode, "cpu-for-gpu-request")
            if output.get("functional") == "not-run":
                _flag(mode, "not-run")
            if output.get("reportedFallback") is True or output.get("acceleration") == "fallback":
                _flag(mode, "reported-fallback")
        for flag in mode["flags"]:
            _flag(row, flag)


def facts(requests, events):
    """One row per job, in plan order. Inputs are read-only and nested raw values are shared.

    The caller supplies one complete, verified journal prefix, never merged event streams.
    Event references are one-based journal sequence numbers. No file or device access.
    """
    rows = {}
    indexed = {}
    for request in requests:
        key = request["id"]
        _require(key not in rows, "Duplicate job request")
        rows[key] = row = _empty(request)
        indexed[key] = {m["requested"]: m for m in row["modes"]}

    session = {}
    attempts = {}
    previous = 0
    for event in events:
        kind, seq = event["kind"], event["seq"]
        _require(type(seq) is int and seq > previous, "Out-of-order journal")
        previous = seq
        if kind == "session":
            session = event
            continue
        if kind in ("page-ack", "page-drill"):
            packet = event["ack"]["token"] if kind == "page-ack" else event["incident"]
            token = packet["attempt"]
            _require(token in attempts, "Page event with no attempt")
            attempt = attempts[token]
            attempt["events"].append(seq)
            if kind == "page-ack":
                attempt["ackSeq"] = seq
            else:
                attempt["drill"] = dict(seq=seq, at=event["at"], name=packet["drill"])
            continue
        if kind not in ("start", "end", "pulse", "checkpoint", "skip"):
            # Session and shard events without a job are not causes of a job outcome.
            _require(event.get("job") is None, "Unknown job event")
            continue
        key = event["job"]
        _require(key in rows and rows[key]["endSeq"] is None, "Unknown or settled job")
        row, modes = rows[key], indexed[key]
        if kind == "skip":
            row.update(status=event["status"], reason=event["reason"], end=event["at"], endSeq=seq)
            _flag(row, "skipped")
            continue
        token = event["attempt"]
        if kind == "start":
            _require(token not in attempts, "Duplicate attempt token")
            attempts[token] = attempt = _attempt(event, session)
            row["start"] = row["start"] or event["at"]
            row["attempts"].append(attempt)
            continue
        attempt = attempts.get(token)
        _require(attempt and row["attempts"] and row["attempts"][-1] is attempt and
                 attempt["endSeq"] is None, "Unbound attempt event")
        attempt["events"].append(seq)
        attempt.update(phase=event.get("phase"), elapsed=event.get("elapsed"))
        if event.get("diagnostics") is not None:
            attempt["diagnostics"].append(dict(seq=seq, value=event["diagnostics"]))
        if kind == "pulse":
            pulse = {k: event[k] for k in ("seq", "at", "phase", "elapsed", "requested", "progress")
                     if k in event}
            attempt["pulses"].append(pulse)
            if "documentPart" in (pulse.get("progress") or {}):
                _require(row["request"].get("params",{}).get("scenario")=="private-batch" and
                         event["phase"]=="document-part", "Unexpected document part")
                attempt.setdefault("partSeqs",[]).append(seq)
            name = event.get("requested")
            if event.get("partial") is not None:
                partial = event["partial"]
                output = partial["output"]
                name = output["requested"] if name is None else name
                _require(name in modes, "Unknown partial mode")
                _evidence(modes[name], event, "partial", output, partial.get("inputs"))
                pulse["partial"] = {k: v for k, v in partial.items() if k != "output"}
                pulse["requested"] = name
            if name in modes:
                modes[name]["pulseSeqs"].append(seq)
        elif kind == "checkpoint":
            name = event["mode"]
            _require(name in modes, "Unknown checkpoint mode")
            _evidence(modes[name], event, "checkpoint", event["checkpoint"]["output"],
                      event["checkpoint"].get("inputs"))
            attempt["receipts"][name] = seq
        else:
            _finish(row, modes, attempt, event)
    for row in rows.values():
        _describe(row)
    return list(rows.values())
