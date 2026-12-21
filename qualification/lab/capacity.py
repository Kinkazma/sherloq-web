"""Offline slot simulation with optional, read-only timing evidence."""
from collections import Counter, defaultdict, deque
from math import ceil, inf
from pathlib import Path
from statistics import median

from .calendar import Calendar
from .codec import Invalid, iso, load, need, number, sha
from .comparison import devices, first_in_session, station_index
from .evidence import is_hash, source_for, unmet_capabilities, valid_number
from .report import quantiles, verify


def _work(request):
    # Case executions can be reused across selections and wall-clock schedules.
    # Keep the exact mode order, source/auxiliary identities, series, gestures,
    # settings, variant, comparison contracts and any new request fields.
    return sha({k:v for k,v in request.items() if k not in
                ("id", "repetition", "budget", "excluded")})


def _verified(path):
    from .suite import BUNDLE, verify_bundle
    try:
        path = Path(path)
        need(path.is_file(), "Expected an existing history file")
        doc = load(path)
        if doc.get("schema") == BUNDLE:
            verify_bundle(doc)
            return doc["sha256"], doc["reports"].values()
        verify(doc)
        return doc["sha256"], (doc,)
    except Invalid:
        raise
    except (OSError, ValueError, TypeError, KeyError, AttributeError, IndexError,
            ArithmeticError, RecursionError) as error:
        raise Invalid("Unreadable or malformed history diagnostic") from error


def _observation(row):
    """A complete case clock includes all modes, decoding, comparison and cleanup."""
    attempts, outcome = row["attempts"], row["result"] or {}
    obs = outcome.get("observation", {})
    if len(attempts) != 1 or obs.get("restoredModes"):
        return "restarted", None
    if outcome.get("status") != "PASSED":
        return "not-clean", None
    spent = row["spentSeconds"]
    modes = obs["results"]
    analysis = row["request"]["kind"] == "analysis"
    if analysis and outcome["axes"].get("acceleration") != "PASSED":
        return "unproven-route", None
    durations = [obs.get("inputMs",0)]
    routes = []
    for mode in modes:
        if "elapsedMs" in mode:
            durations.append(mode["elapsedMs"])
        else:
            durations.extend([mode.get("batchMs",0),mode.get("importMs",0)])
        identities = []
        for output in mode.get("outputs",[]):
            if analysis and not all(is_hash(output.get(k)) for k in ("domainSha256","pixelSha256")):
                return "missing-source-identity", None
            if output.get("modelRequired") and not is_hash(output.get("modelSha256")):
                return "unverified-model", None
            identities.append([output.get(k) for k in ("inputSha256","pixelSha256","width","height",
                                                       "domainSha256","modelSha256","actual")])
        routes.append([mode.get("actual"),identities])
    budget = row["request"]["budget"]
    if (not valid_number(spent) or not spent or type(budget) is not int or spent > budget or
            not all(map(valid_number,durations)) or sum(durations) > 1000*spent+5):
        return "unreliable-clock", None
    return None, sha([source_for(obs), routes])


def _history(plan, active, files, device):
    """Pool comparable observations only. Never return private sample identifiers."""
    need(device is None or is_hash(device), "Expected a SHA-256 device identifier")
    keys = {j.id:_work(j.request()) for j in active}
    targets = {keys[j.id]:j for j in active}
    phases = ("sessionFirst","subsequent")
    samples = defaultdict(lambda: {phase:[] for phase in phases})
    held, statuses, skipped = defaultdict(Counter), Counter(), Counter()
    documents, attempts, identities = set(), {}, {}
    selected, assets = None, None
    station_key,planned=None,plan.profile.get("rotation",{}).get("station")
    matched = retried = 0
    for path in files:
        digest, reports = _verified(path)
        if digest in documents:
            skipped["duplicate-document"] += 1
            continue
        documents.add(digest)
        for doc in reports:
            header = doc["plan"]
            if (header["profile"]["target"] != plan.profile["target"]
                    or header["build"] != plan.header["build"]
                    or header["harness"] != plan.header["harness"]):
                skipped["different-target-build-or-runner"] += len(doc["records"])
                continue
            eligible = {k:sha(v["assets"]) for k,v in devices(doc).items() if (not device or k==device)
                        and not unmet_capabilities(v,plan.profile["requirements"])}
            first = first_in_session(doc)
            stations = station_index(doc)
            unpaired = {pair[role] for key in ("elaPairs","pcaPairs")
                        for pair in doc["summary"].get(key,{}).get("pairs",[])
                        if pair["status"] != "PASSED" for role in ("base","equalized")}
            for row in doc["records"]:
                if row["device"] not in eligible:
                    skipped["different-or-missing-device"] += 1
                    continue
                binding=stations[row["request"]["id"]][:2]
                if planned and binding[0]!=planned:
                    skipped["different-or-missing-station"]+=1
                    continue
                station_key=station_key or binding
                need(binding==station_key,"Different station identities or bindings, select one history or --station")
                selected = selected or row["device"]
                need(row["device"]==selected, "Multiple eligible devices in history, select one with --device")
                fingerprint = eligible[selected]
                assets = assets or fingerprint
                need(assets==fingerprint, "Conflicting product assets in history")
                request = row["request"]
                key = _work(request)
                if (key not in targets or (request.get("sample") and
                                           header["inputs"] != plan.header["inputs"])):
                    skipped["other-workload"] += 1
                    continue
                history = row["attempts"]
                if not history:
                    skipped["not-attempted"] += 1
                    if (row["result"] or {}).get("status") == "QUARANTINED":
                        held[key]["quarantined"] += 1
                    continue
                tokens = [a["attempt"] for a in history]
                record = sha(row)
                if any(token in attempts for token in tokens):
                    need(all(attempts.get(token)==record for token in tokens),
                         "Overlapping or conflicting historical attempts")
                    skipped["duplicate-record"] += 1
                    continue
                attempts.update(dict.fromkeys(tokens,record))
                matched += 1
                retried += len(tokens)-1
                statuses[(row["result"] or {}).get("status","PENDING")] += 1
                reason, identity = _observation(row)
                if not reason and request["id"] in unpaired:
                    reason = "unconfirmed-pair"
                if reason:
                    held[key][reason] += 1
                    continue
                if identities.setdefault(key,identity) != identity:
                    held[key]["varying-input-model-or-route"] = 1
                phase = phases[0] if tokens[0] in first else phases[1]
                samples[key][phase].append(row["spentSeconds"])
    need(selected, "No history for this target, product, runner and device")
    estimates, strata = {}, []
    for key in sorted(set(samples) | set(held)):
        job = targets[key]
        strata.append(dict(workSha256=key,case=job.row["id"],modes=list(job.modes),
                           sizeMP=job.row["sizeMP"],held=dict(held[key]),
                           **{p:quantiles(v) for p,v in samples[key].items()}))
        if held[key]:
            continue
        for phase, times in samples[key].items():
            if times:
                estimates[key,phase] = (median(times),max(times),len(times))

    def price(job, first, upper):
        key = keys[job.id]
        data = estimates.get((key,phases[0] if first else phases[1]))
        if held.get(key):
            return job.budget,"held"
        if not data:
            return job.budget,"unobserved"
        center, maximum, n = data
        if maximum >= job.budget or (upper and n < 2):
            return job.budget,"limited"
        return ceil((maximum if upper else center)*1000)/1000,"single" if n==1 else "repeated"

    report = dict(device=selected,assetsSha256=assets,sources=sorted(documents),matchedRecords=matched,
                  station=station_key[0],stationSource=station_key[1],
                  attempts=len(attempts),extraAttempts=retried,statuses=dict(statuses),ignored=dict(skipped),
                  workloads=len(targets),heldWorkloads=sum(bool(v) for v in held.values()),
                  cleanObservations=sum(v[2] for v in estimates.values()),strata=strata,
                  serialOnly=True)
    return report,price


def _lane(shard, start, duration, limits, slots, assumed, *, price=None, upper=False):
    # Preserve selection order except when a shorter job still fits. The grant
    # uses the full job ceiling even when its hypothetical actual cost is lower.
    by_duration = defaultdict(deque)
    for i,job in enumerate(shard):
        if not job.blocked():
            by_duration[job.budget].append(i)
    budget = min(duration,limits["stopAfterSeconds"] or inf)
    stop = start + budget
    cursor = start
    anchor, elapsed_ms = start, 0

    def advance(seconds):
        nonlocal cursor, elapsed_ms
        if price:
            # Adding subsecond charges to a large epoch repeatedly can lose
            # the last admissible job right at the boundary of a slot.
            elapsed_ms += round(seconds*1000)
            cursor = anchor + elapsed_ms/1000
        else:
            cursor += seconds

    startup, reserve = limits["startupSeconds"], limits["reserveSeconds"]
    tasks = launches = work = inactive = 0
    index = 0
    reason = "complete"
    first = None
    sources = Counter()
    while by_duration:
        if limits["maxCases"] and tasks >= limits["maxCases"]:
            reason = "case-limit"
            break
        minimum = min(by_duration) + startup + reserve
        while index < len(slots) and min(stop,slots[index].end) - max(cursor,slots[index].start) < minimum:
            index += 1
        if index == len(slots):
            reason = "outside-or-insufficient-window"
            break
        slot = slots[index]
        opening = max(cursor,slot.start)
        inactive += opening - cursor
        if opening > cursor:
            cursor, anchor, elapsed_ms = opening, opening, 0
        if first is None:
            first = opening
        end = min(stop,slot.end,opening+(limits["sessionSeconds"] or inf))
        advance(startup)
        launches += 1
        before = tasks
        while by_duration and tasks - before < (limits["jobsPerSession"] or inf):
            if limits["maxCases"] and tasks >= limits["maxCases"]:
                break
            available = end - cursor - reserve
            fit = ((group[0], seconds) for seconds,group in by_duration.items() if seconds<=available)
            choice = min(fit,default=None)
            if choice is None:
                break
            position, ceiling = choice
            by_duration[ceiling].popleft()
            if not by_duration[ceiling]:
                del by_duration[ceiling]
            charge = min(assumed,ceiling) if assumed is not None else ceiling
            if price:
                charge, source = price(shard[position],tasks==before,upper)
                if source == "unobserved" and assumed is not None and not upper:
                    charge, source = min(assumed,ceiling),"assumed"
                sources[source] += 1
            advance(charge)
            work += charge
            tasks += 1
        need(tasks>before, "Session duration cannot admit one complete task")
        advance(reserve)
    return {"selected":len(shard),"admitted":tasks,"unreached":sum(map(len,by_duration.values())),
            **({"costSources":dict(sources)} if price else {}),
            "sessions":launches,"reason":reason,"opensAt":iso(first) if first is not None else None,
            "lastRelease":iso(cursor) if launches else None,"workSeconds":round(work,3),
            "elapsedToLastReleaseSeconds":round(cursor-start,3),"waitingWithinSpanSeconds":round(inactive,3),
            "startupAndReserveSeconds":launches*(startup+reserve)}


def capacity(plan, *, start, duration, workers=(1,), assumed=None, history=(), device=None):
    """Simulate one invocation per worker, without retries or interruptions."""
    number(duration,"horizon",1,14*86400,integer=True)
    need(1<=len(workers)<=16 and len(set(workers))==len(workers),"Choose distinct concurrency levels")
    if assumed is not None:
        number(assumed,"assumed time",1,2147483,integer=True)
    need(isinstance(history,(list,tuple)) and (history or device is None),
         "Use --device with one or more --history diagnostics")
    active = [j for j in plan.jobs if not j.blocked()]
    groups = len({j.affinity() for j in active})
    for w in workers:
        number(w,"workers",1,min(256,max(1,groups)),integer=True)
    observations, price = _history(plan,active,history,device) if history else (None,None)
    calendar = Calendar(plan.profile["schedule"])
    slots = [slot for slot in calendar.slots(start) if slot.start < start+duration]
    limits = plan.profile["limits"]
    results=[]
    levels = list(workers)
    if price and 1 not in levels:
        levels.append(1)
    for w in levels:
        shards = plan.split(w)
        scenarios = [("ceilings",None)] if w in workers else []
        if assumed and w in workers:
            scenarios.append(("assumption",assumed))
        if price and w==1:
            scenarios.extend([("history-median",assumed),("history-upper",None)])
        for scenario,seconds in scenarios:
            lanes = [_lane(shard,start,duration,limits,slots,seconds,
                           price=price if scenario.startswith("history-") else None,
                           upper=scenario=="history-upper") for shard in shards]
            count = sum(x["admitted"] for x in lanes)
            results.append({"workers":w,"scenario":scenario,"jobsWithinHorizon":count,
                "remainingExecutable":len(active)-count,"estimatedWorkSeconds":sum(x["workSeconds"] for x in lanes),
                "totalWorkerSpanSeconds":round(sum(x["elapsedToLastReleaseSeconds"] for x in lanes),3),
                "elapsedToLastReleaseSeconds":max(x["elapsedToLastReleaseSeconds"] for x in lanes),
                "sessions":sum(x["sessions"] for x in lanes),"lanes":lanes})
    document = {"schema":"sherloq.capacity/1","plan":plan.fingerprint,"at":iso(start),
                "until":iso(start+duration),"horizonSeconds":duration,"selected":len(plan.jobs),
                "executableByInputs":len(active),"blocked":dict(Counter(j.blocked()[1] for j in plan.jobs if j.blocked())),
                "maximumTaskSecondsSum":sum(j.budget for j in active),"assumedSecondsPerTask":assumed,
                "startupPerSessionSeconds":limits["startupSeconds"],"reservePerSessionSeconds":limits["reserveSeconds"],
                "profileInvocationSeconds":limits["stopAfterSeconds"] or None,
                "mode":"hypothetical","observedTasks":0,"allowRetries":False,
                "scenarios":results}
    if observations:
        document.update(history=observations, observedTasks=observations["cleanObservations"],
                        mode="history-informed" if observations["cleanObservations"] else "hypothetical")
    document["sha256"]=sha(document)
    return document
