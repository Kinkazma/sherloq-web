// shell:unified-engine/src/profiles.js
var MiB = 1024 ** 2;
var GiB = 1024 ** 3;
var COMPUTE_PROFILES = Object.freeze({
  aggressive: Object.freeze({ id: "aggressive", label: "Agressif", ramFraction: 0.65, heapFraction: 0.75, unknownBudgetBytes: GiB, minimumBenefit: 0.05 }),
  maximum: Object.freeze({ id: "maximum", label: "Maximum utile", ramFraction: 0.8, heapFraction: 0.85, unknownBudgetBytes: 2 * GiB, minimumBenefit: 0.05 })
});
function baselineProfile(id = "aggressive", hints = {}) {
  const policy = COMPUTE_PROFILES[id];
  if (!policy) throw new TypeError("Unknown compute profile.");
  const navigatorHints = globalThis.navigator;
  const deviceMemoryGiB = hints.deviceMemoryGiB ?? navigatorHints?.deviceMemory;
  const heapLimitBytes = hints.heapLimitBytes ?? globalThis.performance?.memory?.jsHeapSizeLimit;
  const hardwareConcurrency = hints.hardwareConcurrency ?? navigatorHints?.hardwareConcurrency ?? 1;
  const hasRamHint = Number.isFinite(deviceMemoryGiB) && deviceMemoryGiB > 0;
  const hasHeapHint = Number.isFinite(heapLimitBytes) && heapLimitBytes > 0;
  const systemMemoryFresh = Number.isFinite(hints.systemMemoryObservedAt) && Date.now() - hints.systemMemoryObservedAt >= 0 && Date.now() - hints.systemMemoryObservedAt <= 5e3;
  const hasSystemHint = systemMemoryFresh && Number.isSafeInteger(hints.systemMemoryAvailableBytes) && hints.systemMemoryAvailableBytes >= 0 && Number.isSafeInteger(hints.systemMemoryCapacityBytes) && hints.systemMemoryCapacityBytes > 0 && hints.systemMemoryAvailableBytes <= hints.systemMemoryCapacityBytes;
  const available = hasSystemHint ? hints.systemMemoryAvailableBytes * policy.ramFraction : hasRamHint ? deviceMemoryGiB * GiB * policy.ramFraction : Math.min(policy.unknownBudgetBytes, hasHeapHint ? heapLimitBytes * policy.heapFraction : Infinity);
  const memoryBudgetBytes = Math.max(32 * MiB, Math.floor(available / MiB) * MiB);
  return {
    id: policy.id,
    label: policy.label,
    memoryBudgetBytes,
    maxWorkers: Number.isFinite(hardwareConcurrency) ? Math.max(1, Math.floor(hardwareConcurrency)) : 1,
    minimumBenefit: policy.minimumBenefit,
    enableDenseGpu: true,
    hints: { deviceMemoryGiB: deviceMemoryGiB ?? null, heapLimitBytes: heapLimitBytes ?? null, hardwareConcurrency, ...hasSystemHint ? { systemMemoryCapacityBytes: hints.systemMemoryCapacityBytes, systemMemoryAvailableBytes: hints.systemMemoryAvailableBytes, systemMemoryObservedAt: hints.systemMemoryObservedAt } : {} },
    memoryBudgetSource: hasSystemHint ? "system-available-snapshot" : hasRamHint ? "approximate-device-memory" : "unknown-memory-fallback",
    memoryPolicy: "Shared policy budget from a fresh optional host availability snapshot, otherwise approximate device RAM or unknown-RAM fallback; not an allocation guarantee; per-allocation limits remain independent; no eager allocation",
    gpuPolicy: "High-performance adapter for offline-qualified kernels within API limits; no startup benchmark; CPU retained"
  };
}
var natural = (value) => Number.isSafeInteger(value) && value > 0;
function touchOnly() {
  try {
    return !!globalThis.matchMedia?.("(pointer:coarse) and (hover:none)").matches;
  } catch {
    return false;
  }
}
function formHint(hints = {}, screen = globalThis.screen) {
  const form = hints.form ?? "auto";
  if (!["auto", "phone", "tablet", "desktop"].includes(form)) throw RangeError("Unknown device policy");
  if (form !== "auto") return form;
  const coarse = hints.compactHint ?? touchOnly();
  const points = hints.touchPoints ?? globalThis.navigator?.maxTouchPoints ?? 0;
  if (!coarse || points < 1) return "unspecified";
  const edge = hints.screenEdge ?? Math.min(screen?.width, screen?.height);
  if (!natural(edge)) return "unspecified";
  return edge < 600 ? "phone" : "tablet";
}
var PHONE_LIMIT_BYTES = 4e9;
var mobileForm = (form) => form === "tablet" || form === "phone";
function adapt(base, hints = {}, ceiling = null) {
  const supplied = [ceiling, hints.workerLimitBytes].filter((v) => v != null);
  if (supplied.some((v) => !natural(v))) throw RangeError("Invalid worker allowance");
  const uncertain = base.memoryBudgetSource === "unknown-memory-fallback";
  const compactHint = typeof hints.compactHint === "boolean" ? hints.compactHint : touchOnly();
  const form = formHint({ ...hints, compactHint });
  const requested = hints.form ?? "auto";
  const manual = requested !== "auto";
  if (form === "phone") supplied.push(PHONE_LIMIT_BYTES);
  const bound = supplied.length ? Math.min(...supplied) : null;
  const narrow = mobileForm(form) && (manual || uncertain) || form === "unspecified" && uncertain && compactHint;
  const bytes = Math.min(base.memoryBudgetBytes, bound ?? Infinity);
  if (!natural(bytes) || !natural(base.maxWorkers)) throw RangeError("Invalid compute profile");
  const lanes = Math.min(base.maxWorkers, Math.max(1, Math.floor(bytes / ((narrow ? 512 : 192) * MiB))));
  return {
    ...base,
    memoryBudgetBytes: bytes,
    maxWorkers: lanes,
    hints: {
      ...base.hints,
      compactHint,
      form: requested,
      ...!manual && ["phone", "tablet"].includes(form) ? {
        screenEdge: hints.screenEdge ?? Math.min(globalThis.screen?.width, globalThis.screen?.height),
        touchPoints: hints.touchPoints ?? globalThis.navigator?.maxTouchPoints
      } : {},
      ...bound != null ? { workerLimitBytes: bound } : {}
    },
    workingSet: {
      form,
      manual,
      small: false,
      narrow,
      uncertain,
      requestedLimit: bound,
      processors: base.maxWorkers,
      gpuJobs: base.id === "maximum" && !narrow && bytes >= 2048 * MiB ? 2 : 1
    }
  };
}
function resolveComputeProfile(id = "aggressive", hints = {}, ceiling = null) {
  hints ??= {};
  const base = baselineProfile(id, hints);
  const nav = globalThis.navigator;
  const tabletTouch = (hints.touchPoints ?? nav?.maxTouchPoints ?? 0) > 1 && (nav?.platform === "iPad" || nav?.platform === "MacIntel");
  if (tabletTouch && hints.compactHint == null) hints = { ...hints, compactHint: true };
  const form = formHint(hints);
  if (form !== "phone" && form !== "tablet") return base;
  return adapt(base, hints, ceiling);
}

// shell:resource-policy.js
var MiB2 = 1024 ** 2;
var GiB2 = 1024 ** 3;
function resolveComputeProfile2(id = "aggressive", hints = {}) {
  const mobile = resolveComputeProfile(id, hints);
  if (mobile.workingSet) return mobile;
  const policy = { aggressive: { ram: 0.65, heap: 0.75, unknown: GiB2 }, maximum: { ram: 0.8, heap: 0.85, unknown: 2 * GiB2 } }[id];
  if (!policy) throw new TypeError("Unknown compute profile");
  const deviceMemoryGiB = hints.deviceMemoryGiB ?? globalThis.navigator?.deviceMemory;
  const heapLimitBytes = hints.heapLimitBytes ?? globalThis.performance?.memory?.jsHeapSizeLimit;
  const hardwareConcurrency = hints.hardwareConcurrency ?? globalThis.navigator?.hardwareConcurrency ?? 1;
  const limits = [];
  if (Number.isFinite(deviceMemoryGiB) && deviceMemoryGiB > 0) limits.push(deviceMemoryGiB * GiB2 * policy.ram);
  if (Number.isFinite(heapLimitBytes) && heapLimitBytes > 0) limits.push(heapLimitBytes * policy.heap);
  return { id, memoryBudgetBytes: Math.max(32 * MiB2, Math.floor(Math.min(...limits.length ? limits : [policy.unknown]) / MiB2) * MiB2), maxWorkers: Number.isFinite(hardwareConcurrency) ? Math.max(1, Math.floor(hardwareConcurrency)) : 1, hints: { deviceMemoryGiB, heapLimitBytes, hardwareConcurrency } };
}
export {
  resolveComputeProfile2 as resolveComputeProfile
};
