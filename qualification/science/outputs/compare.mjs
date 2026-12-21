// Final outputs of one TruFor V3 photo. No model, source pixels or masks
// are consumed. Both streams are borrowed until the synchronous add returns.
import {createScientific, openHash} from '../scientific.mjs';

export const OUTPUT_CONTRACT = 'sherloq.trufor-v3-comparison/1';
export const OUTPUT_REPORT = 'sherloq.trufor-v3-results/1';
const maps = ['map','confidence'], fields = [...maps,'score'];
const sides = ['reference','candidate'];
const shared = ['variantSha256','inputSha256','rgbSha256','noiseprintPpSha256',
  'domainSha256','preprocessingSha256','postprocessingSha256'];
const programs = ['modelSha256','graphSha256'];
const little = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;
const unknown = 'INCONCLUSIVE', pass = 'PASSED', fail = 'FAILED_NUMERICAL';
const hex = s => typeof s === 'string' && /^[a-f0-9]{64}$/.test(s);
const positive = n => Number.isSafeInteger(n) && n > 0;
const need = (condition, code) => { if (!condition) throw new RangeError(code); };
const object = value => value !== null && typeof value === 'object' &&
  [Object.prototype, null].includes(Object.getPrototypeOf(value));

// Whitelist public metadata before the first await. Unknown keys cannot
// silently select an unimplemented tolerance, model or preprocessing rule.
function take(input, keys, code) {
  need(object(input) && Object.keys(input).length === keys.length && keys.every(k => Object.hasOwn(input,k)),code);
  return Object.fromEntries(keys.map(k => [k,input[k]]));
}
function rule(raw) {
  const r = take(raw,['tolerance','thresholds','range'],'invalid-field-contract');
  need(['unit','finite'].includes(r.range),'invalid-range');
  const valid = n => Number.isFinite(n) && (r.range !== 'unit' || (n >= 0 && n <= 1));
  need(valid(r.tolerance) && r.tolerance >= 0,'invalid-tolerance');
  need(Array.isArray(r.thresholds) && r.thresholds.length >= 1 && r.thresholds.length <= 64,'invalid-thresholds');
  r.thresholds = [...r.thresholds];
  need(r.thresholds.every(valid) && new Set(r.thresholds).size === r.thresholds.length,'invalid-thresholds');
  return r;
}
function policy(raw) {
  const c = take(raw,['schema','variantSha256','variants',...fields],'invalid-contract');
  need(c.schema === OUTPUT_CONTRACT && hex(c.variantSha256),'invalid-contract-identity');
  c.variants = take(c.variants,sides,'invalid-variants');
  for (const side of sides) {
    const entry = take(c.variants[side],programs,'invalid-variant');
    need(programs.every(k => hex(entry[k])),'invalid-program-digest');
    c.variants[side] = entry;
  }
  for (const name of fields) c[name] = rule(c[name]);
  return c;
}
function descriptor(raw, side) {
  const external = side === 'reference' && ['native','qualified-web'].includes(raw?.role);
  const digests = ['runSha256',...programs,...shared,...(external ? ['evidenceSha256'] : [])];
  const d = take(raw,['role',...digests,'width','height','hashes','score'],'invalid-descriptor');
  need(external || d.role === 'current','invalid-reference-role');
  need(digests.every(k => hex(d[k])),'invalid-provenance-digest');
  need(positive(d.width) && positive(d.height) && positive(4*d.width*d.height),'invalid-grid');
  need(typeof d.score === 'number','invalid-score-type');
  d.hashes = take(d.hashes,maps,'invalid-output-hashes');
  need(maps.every(k => hex(d.hashes[k])),'invalid-output-hashes');
  return d;
}
function admission(c, a, b) {
  const issues = [];
  if (a.runSha256 === b.runSha256) issues.push('same-run');
  for (const k of [...shared,'width','height']) if (a[k] !== b[k]) issues.push('mismatch-'+k);
  for (const [side,d] of [['reference',a],['candidate',b]]) {
    if (d.variantSha256 !== c.variantSha256) issues.push(side+'.unbound-variant');
    for (const k of programs) if (d[k] !== c.variants[side][k]) issues.push(side+'.unbound-'+k);
    if (a.evidenceSha256 && ['runSha256',...shared,...programs,...maps].some(k =>
      a.evidenceSha256 === (d.hashes[k] ?? d[k]))) issues.push(side+'.reused-evidence');
  }
  return issues;
}

// Hash exactly the supplied subview, including signed zeros and NaN bits.
// On big-endian platforms swap bytes in bounded scratch space, never re-encode.
function hashBlock(hash, floats) {
  const update = bytes => need(typeof hash.update(bytes)?.then !== 'function','asynchronous-hash-provider');
  const bytes = new Uint8Array(floats.buffer, floats.byteOffset, floats.byteLength);
  if (little) {
    update(bytes);
    return;
  }
  const temp = new Uint8Array(Math.min(bytes.length,32768));
  for (let i=0; i<bytes.length; i+=temp.length) {
    const n = Math.min(temp.length,bytes.length-i);
    for (let j=0; j<n; j++) temp[j] = bytes[i+(j^3)];
    update(temp.subarray(0,n));
  }
}

function stream(name, c, a, b, hashes) {
  const scalar = name === 'score', spec = c[name], unit = spec.range === 'unit';
  const width = scalar ? undefined : a.width;
  const count = scalar ? 1 : a.width*a.height;
  const engine = createScientific({count,width,type:scalar ? 'float64' : 'float32',
    thresholds:spec.thresholds,tolerance:spec.tolerance});
  const position = index => ({index,xy:scalar || index >= count ? null : [index%width,Math.floor(index/width)]});
  const empty = () => ({nan:0, positiveInfinity:0, negativeInfinity:0, outOfRange:0, first:null});
  const invalid = {reference:empty(), candidate:empty()};
  const cuts = spec.thresholds.map(t => ({t,firstChanged:null,withinToleranceChanges:0}));
  let used = 0, firstOverTolerance = null, changedSamples = 0, overflow = false;

  function inspect(value, counters, index) {
    if (Number.isNaN(value)) counters.nan++;
    else if (value === Infinity) counters.positiveInfinity++;
    else if (value === -Infinity) counters.negativeInfinity++;
    else if (unit && (value < 0 || value > 1)) counters.outOfRange++;
    else return true;
    counters.first ??= position(index);
    return false;
  }
  function add(offset,x,y) {
    need(Number.isSafeInteger(offset) && offset === used,'unexpected-offset');
    need(x.length > 0 && x.length === y.length && offset+x.length <= count,'invalid-block-length');
    if (!scalar) {
      hashBlock(hashes.reference,x);
      hashBlock(hashes.candidate,y);
    }
    for (let i=0; i<x.length; i++) {
      const index = offset+i, u = x[i], v = y[i];
      const goodA = inspect(u,invalid.reference,index), goodB = inspect(v,invalid.candidate,index);
      if (!goodA || !goodB || u === v) continue;
      const err = Math.abs(u-v);
      if (!Number.isFinite(err*err)) overflow = true;
      if (err > spec.tolerance) firstOverTolerance ??= position(index);
      let changed = false;
      for (const cut of cuts) {
        const before = u >= cut.t, after = v >= cut.t;
        if (before === after) continue;
        changed = true;
        cut.firstChanged ??= {...position(index), reference:before, candidate:after};
        if (err <= spec.tolerance) cut.withinToleranceChanges++;
      }
      if (changed) changedSamples++;
    }
    if (!invalid.reference.first && !invalid.candidate.first && !overflow) engine.add(offset,x,y);
    used += x.length;
  }

  function finish() {
    const issues = [], result = {count,used,invalid,issues,metrics:null,fidelity:unknown,decisions:unknown};
    if (used !== count) {
      issues.push('incomplete-blocks');
      result.firstMissing = position(used);
    }
    if (!scalar && used === count) {
      result.hashes = {};
      for (const side of sides) {
        const value = hashes[side].digest('hex');
        need(hex(value),'invalid-hash-provider');
        result.hashes[side] = value;
        if (value !== (side === 'reference' ? a : b).hashes[name]) issues.push(side+'.hash-mismatch');
      }
      result.bitwiseEqual = result.hashes.reference === result.hashes.candidate;
    }
    if (overflow) issues.push('error-overflow');
    for (const side of sides) if (invalid[side].first) issues.push(side+'.invalid-values');
    if (issues.length) {
      // Only a complete, verified stream and valid reference establish a
      // candidate violation. A corrupt reference still exposes both counts.
      if (issues.length === 1 && invalid.candidate.first) result.fidelity = fail;
      return result;
    }
    const metrics = engine.finish();
    need(metrics.count === count && typeof metrics.withinTolerance === 'boolean','incomplete-measurement');
    if (scalar) metrics.rmse = metrics.maxAbs; // Avoid underflow when squaring a subnormal FP64 error.
    metrics.normalized = unit;
    metrics.firstOverTolerance = firstOverTolerance;
    metrics.changedSamples = changedSamples;
    for (const {t,...witness} of cuts) Object.assign(metrics.thresholds[t],witness);
    result.metrics = metrics;
    result.fidelity = metrics.withinTolerance ? pass : fail;
    result.decisions = changedSamples ? 'CHANGED' : 'UNCHANGED';
    return result;
  }
  return {add,finish,next:() => position(used)};
}

function report(c, a, b, issues, outputs) {
  const constantMaps = [];
  for (const name of maps) for (const side of sides) {
    if (outputs[name]?.metrics?.[side+'Constant']) constantMaps.push(name+'.'+side);
  }
  const values = fields.map(k => outputs[k]);
  const incomplete = issues.length > 0 || values.some(v => v?.fidelity === unknown);
  for (const name of fields) {
    for (const issue of outputs[name]?.issues ?? []) issues.push(name+'.'+issue);
  }
  const fidelity = incomplete ? unknown : values.some(v => v.fidelity === fail) ? fail : pass;
  const decisions = incomplete || values.some(v => v.decisions === unknown) ? unknown :
    values.some(v => v.decisions === 'CHANGED') ? 'CHANGED' : 'UNCHANGED';
  const status = incomplete ? unknown : fidelity === fail || decisions === 'CHANGED' ? 'DIFFERENCE' : 'AGREEMENT';
  const summary = {status,fidelity,decisions,exitCode:status === 'AGREEMENT' ? 0 : 2,
    issues,constantMaps,reviewRequired:status !== 'AGREEMENT' || constantMaps.length > 0};
  const publicSide = d => ({...d,score:Number.isFinite(d.score) ? d.score : null});
  return {schema:OUTPUT_REPORT,contract:c,reference:publicSide(a),candidate:publicSide(b),summary,outputs,
    usage:{detection:'NOT_ASSESSED',localization:'NOT_ASSESSED',acceleration:'NOT_ASSESSED',
      deployment:'NOT_ASSESSED',referenceIndependenceVerified:false,preprocessingRecomputed:false,
      modelExecutionVerified:false}};
}

/**
 * Consume two complete native-grid FP32 fields in zero-based row-major order.
 * Each add is synchronous, offsets are per field in elements. Interleaving
 * fields is allowed. Only hashes, counts and bounded summaries survive.
 * hashFactory() may provide a fresh incremental SHA-256 with synchronous
 * update(Uint8Array), digest('hex') outside Node and the Web application.
 */
export async function createOutputComparison(spec, {hashFactory=openHash}={}) {
  const args = take(spec,['contract','reference','candidate'],'invalid-comparison');
  const c = policy(args.contract);
  const a = descriptor(args.reference,'reference'), b = descriptor(args.candidate,'candidate');
  const issues = admission(c,a,b), comparable = !issues.length;
  const streams = {}, hashers = new Set();
  let closed = false, fault = null, blockFault = null;
  if (comparable) {
    for (const name of fields) {
      const hashes = {};
      if (name !== 'score') for (const side of sides) {
        const hash = await hashFactory();
        need(typeof hash?.update === 'function' && typeof hash.digest === 'function' && !hashers.has(hash),
          'invalid-hash-provider');
        hashers.add(hash);
        hashes[side] = hash;
      }
      streams[name] = stream(name,c,a,b,hashes);
    }
    streams.score.add(0,[a.score],[b.score]);
  }

  function add(field, offset, reference, candidate) {
    need(!closed && !fault,'closed-comparison');
    need(comparable,'unmatched-pair');
    fault = 'invalid-field';
    need(maps.includes(field),fault);
    const expected = streams[field].next();
    blockFault = {field,expected,receivedOffset:Number.isSafeInteger(offset) ? offset : null};
    fault = field+'.unexpected-offset';
    need(Number.isSafeInteger(offset) && offset === expected.index,'unexpected-offset');
    fault = field+'.invalid-block';
    for (const v of [reference,candidate]) {
      need(v instanceof Float32Array && v.buffer instanceof ArrayBuffer,'expected-fp32-block');
    }
    need(reference.buffer !== candidate.buffer ||
         reference.byteOffset+reference.byteLength <= candidate.byteOffset ||
         candidate.byteOffset+candidate.byteLength <= reference.byteOffset,'overlapping-input-views');
    streams[field].add(offset,reference,candidate);
    fault = blockFault = null;
  }
  function finish() {
    need(!closed,'closed-comparison');
    closed = true;
    const outputs = {map:null,confidence:null,score:null};
    if (comparable && !fault) for (const k of fields) outputs[k] = streams[k].finish();
    const result = report(c,a,b,[...issues,...(fault ? [fault] : [])],outputs);
    if (blockFault) result.summary.blockFault = blockFault;
    return result;
  }
  return Object.freeze({comparable,issues:Object.freeze([...issues]),add,finish});
}
