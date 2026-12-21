"""Conservative verdicts. A successful export never proves scientific validity."""
from __future__ import annotations

import math
import re
from .codec import HEX, need, sha, json_equal
from .plan import AXES
from .controls import PORTABLE_INPUTS, decode_checks, verify_probes, verify_photo
from .clones import check as verify_clones
from .references import reference_status, verify_refs, needs_model
from .oracles import checked_scope, PHOTO_SCOPES

UNKNOWN = "INCONCLUSIVE"
PASS = "PASSED"
SUCCESSES = {PASS, "PASSED_WITH_FALLBACK", "PASSED_WITH_RECOVERY"}
PRIORITY = ("HARNESS_ERROR", "FAILED_NUMERICAL", "FAILED_CLEANUP", "FAILED_FUNCTIONAL",
            "CRASHED", "TIMEOUT", "FAILED_ACCELERATION", "FAILED_MEMORY", "FAILED_PERFORMANCE",
            "RESOURCE_MISSING", "NOT_IMPLEMENTED", "UNSUPPORTED", "QUARANTINED", "INTERRUPTED",
            UNKNOWN, "SKIPPED", "PASSED_WITH_FALLBACK", "PASSED_WITH_RECOVERY", PASS)
HARDWARE_KEYS = ("secure", "isolated", "threads", "shared", "wasmSIMD", "wasmThreads",
                 "webgpu", "adapter", "software", "fallback", "vendor", "architecture",
                 "backend", "features", "limits", "arithmetic", "webgl")
AUXILIARY = ("reference", "database", "median")


def aggregate(statuses):
    present = set(statuses)
    return next((v for v in PRIORITY if v in present), UNKNOWN)


def is_hash(value):
    return isinstance(value, str) and bool(HEX.fullmatch(value))


def valid_number(x):
    return type(x) in (float, int) and x >= 0 and math.isfinite(x)


def safe_message(value):
    """Bound error text and strip common path, address and data URL forms."""
    value = re.sub(r"(?:[a-zA-Z]+://|blob:|data:|/(?:Users|home|var|private|opt|tmp)/|[A-Za-z]:[\\/])\S+",
                   "[resource]", str(value))
    value = re.sub(r"\b(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?\b", "[host]", value)
    return " ".join(value.split())[:300]


def gpu_capable(hardware):
    return (hardware.get("adapter") is True and hardware.get("arithmetic") is True and
            hardware.get("software") is False and hardware.get("fallback") is not True)


def device_key(device):
    stable = {k: device["hardware"].get(k) for k in HARDWARE_KEYS}
    if "adapterRequest" in device["hardware"]:
        stable["adapterRequest"] = device["hardware"]["adapterRequest"]
    if "gpuLaunch" in device["hardware"]:
        stable["gpuLaunch"] = device["hardware"]["gpuLaunch"]
    if isinstance(stable["features"], list):
        stable["features"] = sorted(stable["features"])
    return sha({**{k: device[k] for k in ("target", "platform", "arch", "version")}, "hardware": stable})


def verify_launch(device,profile):
    settings=profile.get("gpuLaunch")
    hw=device["hardware"]
    flag=(device.get("chromiumGPU") or {}).get("enableGpuFlag")
    need(flag is None or type(flag) is bool, "Invalid GPU launch flag")
    need(settings==hw.get("gpuLaunch") and (settings is None or settings=="enabled" and
         device["target"]=="chromium" and (device.get("chromiumGPU") or {}).get("enableGpuFlag") is not False),
         "Contradictory GPU launch settings")
    if "adapterRequest" in hw:
        status=hw["adapterRequest"]
        need(all(type(hw.get(k)) is bool for k in ("adapter","webgpu","arithmetic")) and
             status in ("api-missing","returned-null","returned-adapter","timeout","rejected") and
             (status=="returned-adapter")==hw.get("adapter") and (status!="api-missing")==hw.get("webgpu")
             and (not hw.get("arithmetic") or hw.get("adapter")),"Contradictory WebGPU adapter survey")


def device_info(ready, plan, inventory):
    need(ready.get("type") == "ready" and ready.get("target") == plan.profile["target"],
         "Wrong worker target")
    failures = browser_events(ready.get("failures", []))
    browser_events(ready.get("warnings", []))
    if failures:
        need(False, "Browser initialization failed (" + safe_message(failures[0]["kind"]) + ")")
    build = plan.header["build"]
    for field, key in (("appVersion", "version"), ("engineVersion", "engineVersion"),
                       ("commit", "engineCommit"), ("increment", "increment"), ("dependency", "dependency")):
        need(ready.get(field) and ready[field] == build[key], f"Engine mismatch ({field})")
    need(ready.get("inputs") == plan.header["inputs"], "Input manifest drift")
    assets = ready.get("assets", {})
    need(isinstance(assets, dict) and {"batch-catalog.js", "batch-runner.js", "integrated-config.json",
         "tool-client.js", "unified-engine/src/index.js", "dependency-manifest-"+build["dependency"]+".json"}
         <= set(assets), "Missing fingerprints")
    for name, fingerprint in assets.items():
        need(is_hash(fingerprint) and inventory["sources"].get(name, {}).get("sha256") == fingerprint,
             f"Source mismatch ({safe_message(name)})")
    keys = ("id", "operation", "external", "gpu", "gpuOnly")
    expected = [{k: row[k] for k in keys} for row in inventory["batch"]]
    need(ready.get("catalog") == expected, "Live catalog differs from the selected build")
    hardware = ready.get("hardware")
    need(isinstance(hardware, dict) and all(ready.get(k) for k in ("platform", "arch", "version")),
         "Missing hardware or browser metadata")
    common = {k: ready[k] for k in ("target", "platform", "arch", "version")}
    device = {**common, "hardware": hardware, "assets": assets, "chromiumGPU": ready.get("chromiumGPU")}
    verify_launch(device,plan.profile)
    device["id"] = device_key(device)
    return device


def unmet_capabilities(device, requirements):
    hw = device["hardware"]
    missing = [c for c in requirements.get("capabilities", [])
               if not (gpu_capable(hw) if c == "hardwareWebGPU" else hw.get(c) is True)]
    for name, value, scale in (("minThreads", hw.get("threads"), 1),
                               ("minBufferMiB", (hw.get("limits") or {}).get("maxBufferSize"), 2**20)):
        if name in requirements and (not valid_number(value) or value < requirements[name] * scale):
            missing.append(name)
    return missing


def source_for(result):
    return {k: result[k] for k in ("inputs", *AUXILIARY) if result.get(k) is not None}


def _effective(job, w, h):
    expected = job.row["params"]
    if job.row["operation"] in ("analysis.clones", "analysis.complete"):
        envelope = [[0, 0], [w-1, 0], [w-1, h-1], [0, h-1]]
        selected = dict(regions=[envelope], envelope=envelope, disabled=[])
        need(json_equal(expected.get("selection", selected), selected), "Unverified analysis domain")
        return dict(expected, selection=selected)
    return expected


def browser_events(value, *, cumulative=False):
    # Up to eight attempts, plus one final missing-ack diagnostic.
    need(isinstance(value, list) and len(value) <= (8 * 64 + 1 if cumulative else 64),
         "Invalid browser diagnostics")
    for item in value:
        need(isinstance(item, dict) and isinstance(item.get("kind"), str) and item["kind"]
             and all(type(v) in (str, int, float, bool) or v is None for v in item.values()),
             "Malformed browser event")
        if item["kind"] in ("omitted-requests", "omitted-errors"):
            need(type(item.get("count")) is int and 0 < item["count"] < 2**53,
                 "Invalid event count beyond the retained examples")
    return value


def _verify_batch(job, mode, inputs):
    b = mode.get("batch", {})
    params = job.row["params"]
    scenario = params["scenario"]
    need(mode["requested"] == "cpu" and mode.get("actual") == "unknown" and
         mode.get("backend")=="cpu" and valid_number(mode.get("elapsedMs")) and
         valid_number(mode.get("importMs")) and valid_number(mode.get("batchMs")) and
         mode["elapsedMs"]+1>=mode["importMs"]+mode["batchMs"] and
         mode.get("acceleration") == "unchecked" and mode.get("outputs") == [] and
         len(inputs) == 3 and
         b.get("schema") == "sherloq.batch-check/1" and b.get("scenario") == scenario and
         b.get("tools") == params["tools"] == ["file.digest", "file.hex"] and
         scenario in ("nominal", "error-resume", "cancel-resume"), "Wrong batch scenario")
    error, cancel = scenario == "error-resume", scenario == "cancel-resume"
    resume = error or cancel
    initial = list(range(4 if cancel else 6))
    retry = [4] if error else [4, 5] if cancel else []
    kept = [slot for slot in initial if slot not in retry]
    need(b.get("initial") == initial and b.get("retried") == retry and
         b.get("retained") == (kept if resume else []) and
         b.get("firstTicks") == [i + 1 for i in initial] and
         b.get("resumeTicks") == (list(range(1, 7)) if resume else []) and
         b.get("failed") == ([4] if error else []) and b.get("cancelled") is cancel and
         b.get("interventions") == int(resume) and b.get("complete") is True and
         b.get("incomplete") == ([1] if error else [1, 2] if cancel else []) and
         b.get("diagnostics") == ([{"slot": 4, "code": "QUALIFICATION_WRITE_FAILURE"}] if error else []),
         "Batch execution or incident contradicts scenario")
    if resume:
        need(b.get("wrongPlan") == "BATCH_RESUME_MISMATCH" and b.get("guardCalls") == 0 and
             b.get("samePlan") is True, "Batch resume plan guard missing")
    checks = ("case", "first-order", "single-intervention", "first-status", "incident", "initial-artifacts",
              "plan-guard", "same-plan", "retry-order", "reuse-events", "final-status", "preserved-bytes",
              "final-oracles")
    need(b.get("checks") == [{"id": name, "ok": True} for name in checks], "Unverified batch cells")
    final = b["final"]
    need([c["slot"] for c in final] == list(range(6)) and all(
         c.get("inputSha256") == inputs[i % 3] and c.get("oracle") == PASS and
         is_hash(c.get("exportSha256")) and is_hash(c.get("evidenceSha256"))
         for i, c in enumerate(final)), "Incomplete batch results")
    need([c["slot"] for c in b["before"]] == kept and all(
         all(c.get(key) == final[c["slot"]][key] for key in ("inputSha256", "exportSha256", "evidenceSha256"))
         for c in b["before"]), "Reused batch outputs changed after resume")


def _verify_mode(job, mode, source):
    state = mode.get("functional")
    need(state in ("not-run", "failed", "passed"), "Missing functional state")
    if state == "not-run":
        need(mode.get("reason") and not mode.get("outputs"), "Missing exclusion reason")
        views=mode.get("views") or {}
        if views.get("partial") or views.get("observed"):
            from .scenarios import _views
            inputs=source.get("inputs")
            need(job.row["kind"]=="views" and job.row["params"]["scenario"]=="trufor" and
                 mode.get("reason")=="view-unavailable" and not mode.get("error") and not mode.get("cleanupError") and
                 isinstance(inputs,list) and len(inputs)==1 and is_hash(inputs[0]),"Invalid partial views")
            need(mode.get("requested")=="auto" and mode.get("actual")=="unknown" and
                 mode.get("acceleration")=="unchecked" and mode.get("numerical")=="unchecked" and
                 mode.get("outputs")==[] and valid_number(mode.get("elapsedMs")),"Unverified partial view mode")
            _views(job.row,views,inputs,partial=True)
        return
    if state != "passed":
        return
    for kind in ("batch","studio","views","archive","residence","proxy"):
        need((kind in mode) == (job.row["kind"] == kind), "Unexpected "+kind+" evidence")
    need(not mode.get("error"), "Success with error")
    inputs = source.get("inputs")
    need(isinstance(inputs, list) and 1 <= len(inputs) <= 16 and all(map(is_hash, inputs)) and
         len(set(inputs)) == len(inputs), "Missing, duplicate or invalid input digests")
    if job.row.get("series"):
        need(len(inputs) == len(job.row["series"]), "Incomplete series")
    if job.row.get("inputHashes"):
        need(inputs == job.row["inputHashes"], "Mismatch with the declared source files")
    if job.row.get("portableControl"):
        need(inputs == [PORTABLE_INPUTS[job.row["jpegComponents"],job.row["fixture"]]],
             "Portable control bytes changed")
    for key in AUXILIARY:
        if key in source:
            need(is_hash(source[key]), "Invalid auxiliary digest")
        if key in job.row.get("auxiliaryHashes", {}):
            need(source.get(key) == job.row["auxiliaryHashes"][key], "Auxiliary input drift")
    if job.row["kind"] in ("studio","archive","views","residence"):
        from .scenarios import verify
        verify(job.row, mode, inputs)
        return
    if job.row["kind"] == "batch":
        _verify_batch(job, mode, inputs)
        return
    if job.row["kind"] == "proxy":
        p = mode.get("proxy", {})
        values = job.row["gesture"]["values"]
        need(mode["requested"] == "auto" and len(inputs) == 1 and p.get("passed") is True
             and p.get("settingsObserved") is True and p.get("inputs") == len(values)
             and [v["value"] for v in p.get("values", [])] == values and not p.get("errors"),
             "Unverified gesture")
        if job.row["config"] == "inspection.magnifier":
            need(p.get("kind") == "local-control" and p.get("receipt") == "stored-setting" and
                 not p.get("finalObserved") and p.get("finalMs") is None, "Expected a local setting only")
        else:
            need(p.get("finalObserved") is True and valid_number(p.get("finalMs")), "Final render missing")
            if job.row["config"] == "inspection.sherloq7c":
                need(p.get("kind") == "native-latest" and p.get("receipt") == "presentation-ack",
                     "No native presentation receipt")
            else:
                need(p.get("kind") == "adaptive-preview" and
                     p.get("receipt") == "guarded-adaptive-report" and
                     0 < p["presented"] <= p["computed"] and valid_number(p.get("firstPresentationMs")),
                     "Missing preview receipt")
        return
    need(len(mode.get("outputs", [])) == len(inputs) and mode.get("order") == list(range(len(inputs))),
         "Missing or out-of-order results")
    need(valid_number(mode.get("batchMs")), "Missing batch timing")
    if "elapsedMs" in mode:
        need(valid_number(mode["elapsedMs"]) and valid_number(mode.get("importMs", 0)) and
             mode["elapsedMs"] + 1 >= mode["batchMs"] + mode.get("importMs", 0),
             "Mode duration cannot contain import and execution")
    requested = mode["requested"]
    backend = "webgpu" if requested in ("mixed", "accelerated") or job.row.get("gpuOnly") else requested
    need(mode.get("backend") == backend, "Missing or unexpected product recipe")
    verify_refs(job.row, mode, source)
    for fingerprint, output in zip(inputs, mode["outputs"]):
        need(output.get("requestedByEngine") == backend, "Missing or unexpected engine recipe")
        if job.row.get("portableControl"):
            need(output.get("inputSha256")==fingerprint, "Decoder source mismatch")
            verify_probes(output, job.row.get("canvasControl", False))
        else:
            need("decodeProbes" not in output and "canvasProbes" not in output, "Unexpected decoder control")
        score = output.get("score")
        need(score is None or type(score) in (float, int) and math.isfinite(score), "Invalid score")
        need(output.get("state") == "done" and not output.get("partial") and not output.get("error")
             and output.get("inputSha256") == fingerprint and output.get("operation") == job.row["operation"],
             "Stale, partial or mismatched output")
        w, h = output.get("width"), output.get("height")
        need(type(w) is int and type(h) is int and w > 0 and h > 0 and w*h/10**6 == job.row["sizeMP"]
             and ("native" not in job.row or job.row["native"]==[w,h]),
             "Unexpected source dimensions")
        need(json_equal(_effective(job, w, h), output.get("params")), "Effective parameters differ from request")
        verify_clones(job.row, output)
        verify_photo(job.row,output)
        science=output.get("science") or {}
        if science.get("status")=="PASSED" and (job.row.get("nativeControl") or
                                                 str(science.get("scope")).startswith("photograph/")):
            need(job.row.get("nativeControl") and science.get("scope")==PHOTO_SCOPES[output["operation"]][0]
                 and checked_scope(output), "Unverified native photo result")
        if needs_model(output):
            need(output.get("modelRequired") is True, "Model requirement omitted for this operation")
        files = output.get("files", [])
        need(isinstance(files, list) and 0 < len(files) <= 64 and
             all(type(f.get("bytes")) is int and f["bytes"] > 0 and
                 f.get("role") in ("scope", "mask", "result") and f.get("ext") for f in files) and
             any(f.get("role") != "scope" for f in files), "Missing result artifact")
        for f in files:
            for field in ("hash", "sampleSha256"):
                if field in f:
                    need(is_hash(f[field]), "Invalid output digest")


def validate_checkpoint(job, detail, previous, modes, *, collect=False):
    checkpoint = detail.get("checkpoint")
    need(isinstance(checkpoint, dict) and isinstance(checkpoint.get("output"), dict),
         "Malformed checkpoint")
    output = checkpoint["output"]
    mode = output.get("requested")
    need(mode in modes and detail["receipt"] == "completed:"+mode and
         detail.get("phase") == "complete" and detail.get("requested") == mode,
         "Unknown checkpoint receipt")
    need((output.get("functional") == "passed" or collect and output.get("functional") == "reported")
         and not output.get("cleanupError") and
         not output.get("lifecycle", {}).get("failures"), "Unfinished checkpoint")
    need(is_hash(detail.get("proof")), "Missing checkpoint proof")
    source = source_for(checkpoint)
    if not collect:
        _verify_mode(job, output, source)
    else:
        need(isinstance(source.get("inputs"),list) and 1<=len(source["inputs"])<=16
             and all(map(is_hash,source["inputs"])),"Missing input binding")
    auxiliary = next((source[k] for k in AUXILIARY if k in source), None)
    digests = [[f.get("hash") for f in out["files"]] for out in output["outputs"]]
    need(sha([job.row["id"], mode, source["inputs"], auxiliary, digests]) == detail["proof"],
         "Checkpoint proof does not match the observed files")
    for name, prior in previous.items():
        need(source_for(prior) == source, "Input changed during recovery")
        if name == mode:
            need(sha(checkpoint) == sha(prior), "Conflicting checkpoint")
    return mode, checkpoint


def verify_elapsed(observation):
    """Validate nested intervals against the same browser clock, excluding restored modes."""
    if "elapsedMs" not in observation:
        return
    elapsed = observation["elapsedMs"]
    restored = set(observation.get("restoredModes", ()))
    measured = [m.get("elapsedMs", 0) for m in observation["results"] if m["requested"] not in restored]
    measured.append(observation.get("inputMs", 0))
    need(valid_number(elapsed) and all(map(valid_number, measured)) and elapsed + 1 >= sum(measured),
         "Contradictory sequential mode durations")


def assemble(job, answer, restored, fresh, *, collect=False):
    """Reconcile a reply with receipts. Never recreate an in-memory differential comparison."""
    todo = [m for m in job.modes if m not in restored]
    checkpoints = {**restored, **fresh}
    if todo:
        result = answer.get("result")
        need(isinstance(result, dict) and all(result.get(k) == job.row[k] for k in
             ("id", "config", "operation", "fixture", "sizeMP")), "Mismatched result")
        need([m.get("requested") for m in result["results"]] == todo, "Missing or out-of-order modes")
        need("restoredModes" not in result and "differentialGap" not in result, "Invalid recovery metadata")
        if not collect:
            verify_elapsed(result)
        source = source_for(result)
        for mode in result["results"]:
            if not collect:
                _verify_mode(job, mode, source)
            prior = fresh.get(mode["requested"])
            if prior:
                need(sha(prior["output"]) == sha(mode), "Report changed after checkpoint")
        result = dict(result)
        if restored and not source and all(m["functional"] == "not-run" for m in result["results"]):
            # Unavailable modes are reported before the worker opens any input.
            first = next(iter(restored.values()))
            source = source_for(first)
            result.update(source, truth=first.get("truth"))
    else:
        first = next(iter(checkpoints.values()))
        source = source_for(first)
        result = {k: job.row[k] for k in ("id", "config", "operation", "fixture", "sizeMP")}
        result.update(source, truth=first.get("truth"), results=[])
    if checkpoints:
        for checkpoint in checkpoints.values():
            need(source_for(checkpoint) == source, "Source mismatch between modes")
    if restored:
        returned = {m["requested"]: m for m in result["results"]}
        returned.update({m: ck["output"] for m, ck in restored.items()})
        result["results"] = [returned[m] for m in job.modes]
        result["restoredModes"] = list(restored)
        if todo:
            result["differentialGap"] = "references-released-on-restart"
    return result


def storage_incident(job, report):
    """A narrowly bounded retry. One failed synthetic export, no output or concurrent error."""
    if (job.row.get("kind") != "analysis" or job.row.get("fixtureSource") != "synthetic"
            or job.row.get("sample") or job.row.get("series") or len(job.modes) != 1
            or report.get("status") != "FAILED_FUNCTIONAL" or report.get("browserEvents") != []
            or report.get("error", {}).get("code") != "STORAGE_QUOTA"
            or report.get("error", {}).get("stage") != "engine"
            or report.get("axes", {}).get("cleanup") != PASS):
        return False
    observation = report.get("observation", {})
    if (len(observation.get("results", [])) != 1 or len(observation.get("inputs", [])) != 1
            or not is_hash(observation["inputs"][0]) or observation.get("restoredModes")
            or any(observation.get(k) != job.row[k] for k in ("id","config","operation","sizeMP","fixture"))):
        return False
    mode = observation["results"][0]
    if (mode.get("requested") != job.modes[0] or mode.get("functional") != "failed"
            or mode.get("error") or mode.get("numerical", "unchecked") != "unchecked"
            or _cleanup(mode) != PASS or len(mode.get("outputs", [])) != 1):
        return False
    output = mode["outputs"][0]
    return (output.get("state") == "error" and output.get("partial") is False
            and output.get("operation") == job.row["operation"]
            and output.get("inputSha256") == observation["inputs"][0]
            and (output.get("error") or {}).get("code") == "STORAGE_QUOTA"
            and output.get("files") == [] and not output.get("science"))


def _science(outputs):
    if not outputs:
        return UNKNOWN
    scopes = []
    for output in outputs:
        if any(f.get("comparison", {}).get("scientific") == "FAILED_NUMERICAL" for f in output["files"]):
            return "FAILED_NUMERICAL"
        s = output.get("science") or {}
        checks = s.get("checks", [])
        if s.get("status") == "FAILED_NUMERICAL" or any(c.get("ok") is False for c in checks):
            return "FAILED_NUMERICAL"
        scopes.append(checked_scope(output))
    return PASS if all(scopes) else UNKNOWN


def _cleanup(mode):
    life = mode.get("lifecycle") or {}
    steps = life.get("cleanup", [])
    anomalies = life.get("anomalies", [])
    if (mode.get("cleanupError") or life.get("failures") or any(a.get("ok") is False for a in steps)
            or any(s.startswith("cleaned:") and "unavailable" not in s for s in anomalies)):
        return "FAILED_CLEANUP"
    if mode.get("proxy"):
        return UNKNOWN
    phases = life.get("phases", {})
    before, after = phases.get("before", {}), phases.get("cleaned", {})
    end = after.get("batch", {})
    if any(end.get(k) for k in ("running", "images", "studies")) or any(
            end.get("artifacts", {}).get(k) for k in ("files", "bytes", "retainedResultBlobBytes")):
        return "FAILED_CLEANUP"
    # Validate raw counters too, independently of the worker's anomaly list.
    for section, keys in (("policy", ("activeReservationBytes","activeRecoveries")),
                          ("scheduler", ("running","queued")), ("registry", ("operations","waitingOwners"))):
        for key in keys:
            a, b = before.get(section, {}).get(key), after.get(section, {}).get(key)
            if valid_number(a) and valid_number(b) and b > a:
                return "FAILED_CLEANUP"
    for domain, state in after.get("registry", {}).get("domains", {}).items():
        a = before.get("registry", {}).get("domains", {}).get(domain, {}).get("pinnedBytes")
        b = state.get("pinnedBytes")
        if valid_number(a) and valid_number(b) and b > a:
            return "FAILED_CLEANUP"
    if mode.get("residence"):
        from .scenarios import retired
        # A direct client does not own a batch store. Keep the veto on any
        # rising resource counter before using its release acknowledgements.
        return PASS if retired(mode["residence"]) else UNKNOWN
    if (all(any(a.get("action") == expected and a.get("ok") is True for a in steps)
            for expected in ("unload", "clear", "dispose")) and
            end.get("running") is False and
            all(type(value) is int and value == 0 for value in (end.get("images"), end.get("studies"),
                end.get("artifacts", {}).get("files"), end.get("artifacts", {}).get("bytes")))):
        return PASS
    return UNKNOWN


def _stored_jpeg(output, actual):
    """Replay the two large CPU codec paths without trusting a kernel label."""
    r = output.get("jpegReceipt")
    w, h = output.get("width"), output.get("height")
    if (actual != "cpu" or output.get("operation") != "jpeg.quality" or not isinstance(r, dict)
            or output.get("hardwareGPU") is not False or output.get("mixed") is not False
            or output.get("requestedByEngine") not in ("auto", "cpu") or output.get("provenance") != "cpu"
            or output.get("route") not in (None, "cpu") or output.get("providerExecutions") is not None
            or not isinstance(output.get("execution", {}), dict) or output.get("execution", {}).get("sessionRuns")
            or output.get("receipt") is not None or not is_hash(output.get("inputSha256"))
            or not isinstance(output.get("params"), dict) or "recompression" in output["params"]
            or not all(type(v) is int and 0 < v <= 65500 for v in (w, h))):
        return False
    area = ((w+7)//8)*8*((h+7)//8)*8
    if area*6+8192 <= 16*2**20:
        return False
    kernel, model, storage = r.get("kernel"), r.get("modelId"), r.get("encodedStorage")
    workers, passes, ceiling = (r.get(k) for k in ("workers", "sourcePasses", "ceiling"))
    capacity, encoded = r.get("codecHeapCapacityBytes"), r.get("maximumEncodedBytes")
    heap = ((8*2**20 + w*3*48 + 2**24-1)//2**24)*2**24
    if (not all(type(v) is int and v > 0 for v in (workers, passes, ceiling, capacity, encoded))
            or not workers <= ceiling <= 100 or passes > 200 or encoded > 2*area+2048
            or not 2**24 <= capacity <= heap or capacity % 65536
            or storage not in ("memory", "temporary", "mixed") or model not in (None, "quality-model")
            or output["params"].get("modelId") not in (None, model)
            or output["evidence"] != [kernel, "recompressions=100", f"sourcePasses={passes}", f"workers={workers}"]):
        return False
    expected = dict(schema="sherloq.jpeg-stored/1", kernel=kernel, workers=workers, sourcePasses=passes,
                    recompressions=100, width=w, height=h, originalSha256=output["inputSha256"],
                    native="jpeg_quality.py + jpeg_curve.py", layout="segmented", modelId=model,
                    resultCached=False, scalarHits=0, taskExecutions=1, preflightExecutions=0, retry=None,
                    ceiling=ceiling, codecHeapCapacityBytes=capacity, codecHeapMaximumBytes=heap,
                    maxSourceWindowBytes=3*w*min(h, 32), encodedStorage=storage, maximumEncodedBytes=encoded)
    if kernel == "global-gray-jpeg-stored-worker-pool":
        batches = r.get("batchWorkers")
        if (ceiling <= 1 or not isinstance(batches, list) or not batches or len(batches)*2 != passes
                or not all(type(n) is int and 1 <= n <= workers for n in batches)
                or sum(batches) != 100 or max(batches) != workers):
            return False
        expected.update(transportRecoveries=0, totalCodecHeapMaximumBytes=workers*heap,
                        batches=len(batches), peakWorkers=workers, batchWorkers=batches)
    elif kernel != "global-gray-jpeg-stored-serial" or ceiling != 1 or passes != 200:
        return False
    return json_equal(r, expected)


def _consistent_work(output, actual):
    evidence = output.get("evidence")
    if not isinstance(evidence, list) or not evidence or not all(isinstance(s,str) and s for s in evidence):
        return False
    if "jpegReceipt" in output or any(s.startswith("global-gray-jpeg-stored-") for s in evidence):
        return _stored_jpeg(output, actual)
    # A missing receipt cannot be rescued by relabelling a large default
    # CPU curve with the small scanline path or a generic provider string.
    if (actual == "cpu" and output.get("operation") == "jpeg.quality" and
            output.get("receipt") is None and output.get("providerExecutions") is None and
            not (isinstance(output.get("params"), dict) and output["params"].get("recompression"))):
        w, h = output.get("width"), output.get("height")
        if (not all(type(v) is int and 0 < v <= 65500 for v in (w, h))
                or ((w+7)//8)*8*((h+7)//8)*8*6+8192 > 16*2**20):
            return False
    receipt = output.get("receipt")
    if receipt is not None:
        backend = receipt.get("actualBackend")
        cpu, gpu = receipt.get("actualCpuWork"), receipt.get("actualGpuWork")
        if (receipt.get("schema")!="sherloq.useful-operation/1" or receipt.get("cache")!="miss" or
                receipt.get("operation")!=output.get("operation") or receipt.get("completedAfterAck") is not True
                or receipt.get("numericAdmissible") is not True or cpu is not (actual in ("cpu","mixed"))
                or gpu is not (actual in ("mixed","webgpu")) or "usefulWork."+str(backend) not in evidence
                or backend not in {"cpu":("cpu",),"mixed":("hybrid","webgpu"),"webgpu":("webgpu",)}[actual]):
            return False
    elif any(s.startswith("usefulWork.") for s in evidence):
        return False
    counts = output.get("providerExecutions")
    if counts is not None:
        if (counts.get("observed") is not True or
                any(type(counts.get(k)) is not int or counts[k]<0 for k in ("webgpu","wasm","unknown")) or
                counts["unknown"] or not (counts["webgpu"] or counts["wasm"]) or
                (counts["webgpu"] and actual=="cpu") or (counts["wasm"] and actual=="webgpu")):
            return False
    if actual=="cpu":
        return not output.get("hardwareGPU") and ("cpu-result-and-provider" in evidence or
            receipt is not None or (counts and counts["wasm"]>0) or
            ("segmented-adjust" in evidence and output.get("operation")=="inspection.adjust") or
            (any(s in ("global-jpeg-scanlines", "global-jpeg-scanlines-pool") for s in evidence)
             and output.get("operation")=="jpeg.quality"))
    if "hardware-arithmetic" not in evidence or output.get("hardwareGPU") is not True:
        return False
    if receipt is not None:
        return True
    # Provider counters attest dispatches. They cannot exclude CPU work.
    if actual != "mixed":
        return False
    role = output.get("cpuRole")
    op = output.get("operation", "")
    if counts and counts["webgpu"]>0:
        return ("providerExecutions.webgpu="+str(counts["webgpu"]) in evidence and
                (counts["wasm"]>0 or role is True or op.startswith("m2.")))
    return ("committed-gpu-work-with-cpu" in evidence and
            (role is True or bool(counts and counts["wasm"]>0) or
             re.match(r"^(ela|detail|inspection|noise|colors|pixels)\.",op) is not None))


def _acceleration(mode, hardware):
    status, actual, requested = mode.get("acceleration"), mode.get("actual"), mode["requested"]
    if status in ("fallback", "software", "failed", "mixed-target"):
        return "FAILED_ACCELERATION"
    allowed = ("mixed", "webgpu") if requested == "accelerated" else (requested,)
    if requested != "auto" and actual in ("cpu", "mixed", "webgpu") and actual not in allowed:
        return "FAILED_ACCELERATION"
    outputs = mode.get("outputs", [])
    if actual not in ("cpu", "mixed", "webgpu") or status != "proven" or not outputs:
        return UNKNOWN
    if actual != "cpu" and not gpu_capable(hardware):
        return UNKNOWN
    for o in outputs:
        if o.get("acceleration") != "proven" or o.get("actual") != actual or not o.get("evidence"):
            return UNKNOWN
        if not _consistent_work(o,actual):
            return UNKNOWN
    return PASS


def _pair_status(a, left, b, right):
    """Compare only complete observations of the same source, processing domain and model."""
    from .references import current_png_status

    for k in ("inputSha256", "operation", "params", "pixelSha256", "domainSha256", "width", "height",
              "effectiveView", "modelRequired", "modelSha256"):
        if not json_equal(a.get(k), b.get(k)):
            return UNKNOWN
    if not all(is_hash(a.get(k)) for k in ("inputSha256", "pixelSha256", "domainSha256")):
        return UNKNOWN
    if not (isinstance(a.get("operation"), str) and a["operation"] and isinstance(a.get("params"), dict)
            and all(type(o.get(k)) is int and o[k] > 0 for o in (a, b) for k in ("width", "height"))):
        return UNKNOWN
    if (type(a.get("modelRequired")) is not bool or "modelSha256" not in a or "modelSha256" not in b
            or a["modelSha256"] is not None and not is_hash(a["modelSha256"])
            or needs_model(a) and not (a["modelRequired"] and is_hash(a["modelSha256"]))):
        return UNKNOWN
    return current_png_status(a, left, b, right)


def differential(result):
    """Exact decoded PNG equality across modes. No inference about float intermediates."""
    attempted = result["results"]
    modes = [m for m in attempted if m["functional"] == "passed"]
    if len(modes) < 2 or len({m["requested"] for m in modes}) != len(modes):
        return UNKNOWN

    def rasters(mode):
        return {(i, j, f["role"]): (row, f) for i, row in enumerate(mode.get("outputs", []))
                for j, f in enumerate(row.get("files", [])) if f["ext"] == "png" and f["role"] != "scope"}

    auxiliary = [result[k] for k in AUXILIARY if result.get(k) is not None]
    if len(auxiliary) > 1 or any(not is_hash(h) for h in auxiliary):
        return UNKNOWN
    operation = result.get("operation") or next((o.get("operation") for o in modes[0].get("outputs", [])), None)
    if ((operation == "comparison.image" and not is_hash(result.get("reference"))) or
            (operation == "noise.prnu" and not is_hash(result.get("database")))):
        return UNKNOWN
    checks = [UNKNOWN] if result.get("differentialGap") or len(attempted) != len(modes) else []
    # Each worker session owns its references. A new baseline after a restart
    # can still reveal a difference within the new session.
    baseline, identities = {}, {}
    layout = None
    restored = set(result.get("restoredModes", ()))
    fresh = False
    for other in modes:
        if not fresh and other["requested"] not in restored:
            if restored:
                checks.append(UNKNOWN)
            baseline, identities = {}, {}
            layout = None
            fresh = True
        current = rasters(other)
        if layout is None:
            layout = set(current)
        # A missing raster proves no numerical difference. Continue checking
        # the remaining slots so it cannot hide a separately measured failure.
        if (not current or set(current) != layout or
                {i for i,_,_ in current} != set(range(len(other.get("outputs", []))))):
            checks.append(UNKNOWN)
        for key, (b, right) in current.items():
            proof = right.get("comparison")
            if not isinstance(proof, dict):
                checks.append(UNKNOWN)
            elif proof.get("status") == "baseline":
                if key in baseline:
                    checks.append(UNKNOWN)
                    continue
                baseline[key] = (b, right)
            elif key in baseline:
                status = _pair_status(*baseline[key], b, right)
                if status != UNKNOWN:
                    # Each slot has a single retained source and a fresh
                    # candidate per mode, including when both use one backend.
                    ident, seen = identities.setdefault(key, (proof["referenceId"], set()))
                    if ident != proof["referenceId"] or proof["candidateId"] in seen:
                        status = UNKNOWN
                    seen.add(proof["candidateId"])
                checks.append(status)
            else:
                checks.append(UNKNOWN)
    return aggregate(checks)


def mode_verdict(mode, hardware, requirements):
    axes = dict.fromkeys(AXES, UNKNOWN)
    needed = set(requirements["axes"]) - {"recovery", "differential"}
    requested = mode["requested"]
    verdict = {"requested": requested, "observed": mode.get("actual", "unknown"), "axes": axes}
    if mode["functional"] == "not-run":
        reason = mode["reason"]
        code = ("RESOURCE_MISSING" if reason.startswith("missing-") else
                "NOT_IMPLEMENTED" if reason in ("needs-UI", "proxy-not-implemented") else
                "SKIPPED" if reason == "external-only" else "UNSUPPORTED")
        axes["functional"] = code
        if reason in ("software-adapter", "unverified-adapter", "no-verified-dispatch"):
            axes["acceleration"] = "FAILED_ACCELERATION" if reason == "software-adapter" else UNKNOWN
        return dict(verdict, status=code, reason=reason)
    axes["cleanup"] = _cleanup(mode)
    if mode["functional"] == "failed":
        axes["functional"] = "TIMEOUT" if (mode.get("error") or {}).get("code") == "TIMEOUT" else "FAILED_FUNCTIONAL"
    else:
        axes["functional"] = PASS
        axes["scientific"] = _science(mode.get("outputs", []))
        if any(o.get("clones", {}).get("status")=="inconsistent" for o in mode.get("outputs", [])):
            axes["scientific"] = UNKNOWN
            needed.add("scientific")
        axes["decoding"] = aggregate(decode_checks(mode.get("outputs", [])))
        axes["reference"] = reference_status(mode)
        axes["acceleration"] = _acceleration(mode, hardware)
        proxy = mode.get("proxy", {})
        timings = {"maxBatchMs": mode.get("batchMs"), "maxFirstPreviewMs": proxy.get("firstPresentationMs"),
                   "maxFinalRenderMs": proxy.get("finalMs")}
        axes["performance"] = aggregate(
            UNKNOWN if not valid_number(value) else PASS if value <= requirements[name] else "FAILED_PERFORMANCE"
            for name, value in timings.items() if name in requirements)
        if "maxAccountedMiB" in requirements:
            runs = (mode.get("lifecycle") or {}).get("runs", [])
            peaks = [r.get("policy", {}).get("peakAccountedBytes") for r in runs]
            if any(valid_number(p) and p > requirements["maxAccountedMiB"] * 2**20 for p in peaks):
                axes["memory"] = "FAILED_MEMORY"
            elif peaks and len(peaks) == len(mode["outputs"]) and all(map(valid_number, peaks)):
                axes["memory"] = PASS
    # A scenario can request CPU recipes without exposing the per-method
    # dispatch receipts. Such a run cannot satisfy an acceleration requirement.
    if requested in ("webgpu", "mixed", "accelerated", "cpu") and not any(
            k in mode for k in ("batch","archive","residence")):
        needed.add("acceleration")
    # Proven scientific or cleanup failures veto even a functional profile.
    for key in ("scientific", "cleanup", "acceleration", "reference"):
        if axes[key].startswith("FAILED") and not (key == "acceleration" and requested == "auto"
                                                   and mode.get("acceleration") == "fallback"):
            needed.add(key)
    status = aggregate(axes[k] for k in needed)
    if status == PASS and mode.get("acceleration") == "fallback":
        status = "PASSED_WITH_FALLBACK"
    return dict(verdict, status=status)


def classify(result, failures, device, requirements, recovered=False):
    # Recovery is demonstrated at job level by completing the same job after a fault.
    verdicts = [mode_verdict(m, device["hardware"], requirements)
                for m in result["results"]]
    states = [v["status"] for v in verdicts]
    if failures:
        # Even a caught browser exception must appear and be investigated.
        states.append("CRASHED" if any(f.get("kind") == "crash" for f in failures) else "FAILED_FUNCTIONAL")
    axes = {axis: aggregate(v["axes"][axis] for v in verdicts) for axis in AXES}
    if failures:
        axes["functional"] = "FAILED_FUNCTIONAL"
    if (recovered or any(m.get("batch", {}).get("scenario") in ("error-resume", "cancel-resume")
                         for m in result["results"])) and axes["functional"] == PASS:
        axes["recovery"] = PASS
    axes["differential"] = differential(result)
    for k in ("differential", "recovery"):
        if k in requirements["axes"]:
            states.append(axes[k])
    if result.get("restoredModes") and not result.get("differentialGap"):
        # Final reply for this job was lost, even if all per-mode receipts survived.
        states.append(UNKNOWN)
    status = aggregate(states)
    if recovered and status == PASS:
        status = "PASSED_WITH_RECOVERY"
    failure = None
    if status not in SUCCESSES:
        for row in result["results"]:
            candidates = [row.get("error"), row.get("cleanupError")]
            candidates.extend(o.get("error") for o in row.get("outputs", []))
            first = next((e for e in candidates if e), None)
            if first:
                failure = {"stage": first.get("phase", "engine"), "code": first.get("code", status),
                           "detail": safe_message(first.get("message", ""))}
                break
        if failure is None:
            reason = next((v.get("reason") for v in verdicts if v.get("reason")), None)
            code = ("missing-final-ack" if result.get("restoredModes") and not result.get("differentialGap")
                    else reason or status)
            failure = {"stage": "browser" if failures else "assessment", "code": code}
            if status == "FAILED_NUMERICAL" and axes["decoding"] == status:
                failure = {"stage": "import", "code": "decoded-rgba-changed"}
    return {"status": status, "axes": axes, "modes": verdicts, "observation": result,
            "browserEvents": failures, **({"error": failure} if failure else {})}
