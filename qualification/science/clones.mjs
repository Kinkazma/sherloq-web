// Deliberately narrow observation of final batch evidence. No product dependency,
// raw polygon, user-controlled label, path, model, image or detector verdict.
const SCHEMA = 'sherloq.clone-observation/1';
const SPARSE = 'tampering.copyMove.sparse', DENSE = 'tampering.copyMove.dense';
const Z = 'PatchMatch Zernike', S = 'PatchMatch SIFT';
const EXTENDED = 'Extended: PatchMatch Zernike + PatchMatch SIFT + Mirror';
const RECIPES = new Map([
  ['clone-0', ['SIFT']], ['clone-4', ['ORB']], ['clone-5', [Z]],
  ['clone-6', [S]], ['clone-14', [Z,S]], ['clone-19', [Z,S]]
]);
// Independent contract for patch 8 on this full 1000 x 1000 chart. A
// descriptor frame is a search policy, never a recovered rotation.
const PROFILE_19 = [
  [Z,'base',8,0], [S,'base',8,12],
  [S,'extended',6,12], [S,'extended',8,12], [S,'extended',10,15], [S,'extended',12,18],
  [Z,'mirror',8,0], [S,'mirror',8,12],
  [S,'mirror',6,12], [S,'mirror',10,15], [S,'mirror',12,18]
].map(([algorithm,stage,targetPatch,shift],id)=>{
  const reflection=stage==='mirror',quarterTurn=algorithm===S&&stage!=='base';
  return {id,algorithm,stage,targetPatch,shift,reflection,quarterTurn,
    frame:quarterTurn?'quarter_turn/bin='+targetPatch:'normal',
    transform:stage==='extended'||(reflection&&targetPatch!==8)};
});
const DETAIL = {enabled:true,minimum_ncc:.8,minimum_samples:6,maximum_samples:32,
  patch_width:9,alignment_radius:1,alignment_step:.5,highpass_sigma:1.2};
const SIDE = 1000, AREA = 200 * 200, MAX_JSON = 16 * 1024 ** 2;
const SOURCE = [80,80,280,280], TARGET = [470,470,670,670];
// The controlled series keeps the target centre fixed while the support
// changes. These expectations are independent from the chart generator.
const SERIES = new Map([
  ['shift',     [[1,0,280],[0,1,0]]],
  ['mirror-x',  [[-1,0,639],[0,1,0]]],
  ['rotate-90', [[0,-1,639],[1,0,0]]],
  ['scale-125', [[1.25,0,235.125],[0,1.25,-44.875]]]
].map(([label,affine])=>[label,{label,affine,
  transform:label==='shift'?'translate':label,
  sampling:label==='scale-125'?'bilinear-clamp-u8':'exact',
  target:label==='scale-125'?[335,55,585,305]:[360,80,560,280]}]));
const count = x => Number.isSafeInteger(x) && x >= 0;
const point = p => Array.isArray(p) && p.length === 2 &&
  p.every(x => Number.isFinite(x) && x >= 0 && x < SIDE);
const equal = (a,b) => a === b || (
  a !== null && b !== null && typeof a === 'object' && typeof b === 'object' &&
  Array.isArray(a) === Array.isArray(b) && Object.keys(a).length === Object.keys(b).length &&
  Object.keys(a).every(k => Object.hasOwn(b,k) && equal(a[k],b[k]))
);
class Issue extends Error {
  constructor(reason, status) {super(reason); this.status=status;}
}
function need(condition, reason) {
  if (!condition) throw new Issue(reason,'inconclusive');
}
function expect(condition, reason) {
  if (!condition) throw new Issue(reason,'inconsistent');
}

function admit({row,run,truth,inputSha256,width,height}) {
  const methods = RECIPES.get(row?.config);
  const extended = row?.config === 'clone-19';
  const copy = row?.fixture === 'copy-move';
  const chart = extended && copy ? SERIES.get(row.variant) : undefined;
  const variant = chart?.label ?? (copy ? 'default' : 'repeated');
  need(methods && (copy || (!extended && row.fixture === 'repeated-pattern')) &&
    row.kind === 'analysis' && row.fixtureSource === 'synthetic' && row.sizeMP === 1 &&
    row.id === row.config+'-'+variant+'-1mp' && row.variant === variant &&
    row.sample === undefined && row.series === undefined && (row.seed ?? 112) === 112,
    'outside-scope');
  need(truth?.synthetic === true && truth.seed === 112 && width === SIDE && height === SIDE,
    'missing-synthetic-domain');
  expect(truth.width === width && truth.height === height && truth.fixture === row.fixture &&
    truth.coordinates === 'xyxy-exclusive' && (copy ?
      truth.transform === (chart?.transform??'translate') &&
      truth.annotationStage === 'before final encoding' &&
      equal(truth.source,SOURCE) && equal(truth.target,chart?.target??TARGET) &&
      (!chart || equal(truth.affine,chart.affine) && truth.sampling===chart.sampling) :
      equal(truth.period,[64,64]) && truth.source == null && truth.target == null), 'wrong-truth');
  need(run?.status === 'done' && !run.partial && !run.error && !run.exportError, 'unfinished-run');
  need(!run.sourceRegionDomain && !run.preparation && !run.evidencePreparation &&
    !run.pairSelection, 'unsupported-domain');
  const dense = methods[0] === Z || methods[0] === S;
  const algorithm = extended ? EXTENDED : methods.join(' + ');
  const op = dense ? DENSE : SPARSE;
  need(row.operation && row.catalogOperation && row.params && run.operation &&
    run.toolId && run.params && run.effectiveParams, 'missing-recipe');
  expect(row.catalogOperation === SPARSE && row.operation === op &&
    run.operation === SPARSE && run.toolId === row.config && run.params?.algorithm === algorithm,
    'wrong-recipe');
  const params = {
    limit:6000, radius:600, minimum:7, threshold:algorithm === 'ORB' ? 0.12 : 0.3,
    tolerance:50, model:'Similarity', geometricThreshold:3, geometricMinimum:6,
    compact:true, regions:[], guides:[], excluded:[], compare:false,
    ...(dense ? {profile:algorithm, patch:8, iterations:8, texture:2, flip:extended, auto:true} :
      {algorithm, reflections:false, autoRadius:true, independent:false})
  };
  expect(equal(row.params,params) && equal(run.effectiveParams,params), 'wrong-effective-settings');
  // The unfiltered UI recipe also contains dormant settings used by other
  // detectors. In particular its "independent" switch is forced off for SIFT/ORB.
  const keys = ['limit','radius','minimum','threshold','tolerance','model','geometricThreshold',
    'geometricMinimum','compact','compare','reflections','autoRadius'];
  if (dense) keys.push('patch','iterations','texture');
  expect(keys.every(k => run.params[k] === (k === 'reflections' ? false :
    k === 'autoRadius' ? true : params[k])), 'wrong-request-settings');
  need(typeof inputSha256 === 'string' && /^[a-f0-9]{64}$/.test(inputSha256), 'missing-input-digest');
  return {methods,dense,copy,params,op,extended,chart};
}

async function evidence({run,artifacts,inputSha256},{params,op}) {
  need(Array.isArray(run.files) && run.files.length <= 64 && typeof artifacts?.get === 'function',
    'missing-store');
  const paths = run.files.filter(p => p.endsWith('.json') &&
    !/-(?:input-scope|reprise|error)\.json$/.test(p));
  need(paths.length === 1, 'missing-or-ambiguous-json');
  const blob = await artifacts.get(paths[0]);
  need(blob instanceof Blob && blob.size > 0, 'unavailable-json');
  need(blob.size <= MAX_JSON, 'json-admission-limit');
  const buf = await blob.arrayBuffer();
  let doc;
  try { doc = JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(buf)); }
  catch { throw new Issue('malformed-json','inconsistent'); }
  need(doc?.schema === 'sherloq.batch-evidence/1' && doc.metadata, 'unsupported-export');
  need(!doc.preparation && !doc.evidencePreparation && !doc.scientificWindows, 'unsupported-domain');
  need(doc.operation && doc.params && doc.effectiveParams && doc.metadata.params,
    'missing-export-identity');
  expect(doc.operation === SPARSE && equal(doc.params,run.params) &&
    equal(doc.effectiveParams,params) && equal(doc.metadata.params,params) &&
    equal(doc.effectiveView,run.effectiveView), 'export-identity');
  const archives = run.files.filter(p => p.endsWith('.npz'));
  need(archives.length && doc.scientificArrays, 'missing-archive-link');
  expect(archives.length === 1 && archives[0] === doc.scientificArrays, 'archive-link');
  for (const p of [doc.provenance,run.provenance]) {
    need(p?.originalSha256 && p.operation && p.params && p.coordinates, 'missing-provenance');
    expect(p.originalSha256 === inputSha256 && p.operation === op &&
      p.coordinates === 'original-pixel-centres' && equal(p.params,params), 'wrong-provenance');
  }
  need(Array.isArray(doc.derivedEntries) && Array.isArray(run.entries) &&
    typeof doc.positive === 'boolean' && typeof run.positive === 'boolean' &&
    run.cloneMaximum != null, 'missing-entries');
  expect(equal(doc.derivedEntries,run.entries) && doc.positive === run.positive &&
    count(run.cloneMaximum) && run.positive === (run.cloneMaximum > 0), 'batch-disagreement');
  return doc.metadata;
}

function table(value,types,stride) {
  need(value && typeof value.type === 'string' && count(value.length), 'missing-table');
  expect(types.includes(value.type) && value.length % stride === 0, 'table-shape');
  return value.length / stride;
}
function comparisons(value) {
  if (count(value)) return String(value);
  need(value != null, 'missing-comparisons');
  expect(typeof value === 'string' && /^(?:0|[1-9][0-9]{0,19})$/.test(value) &&
    BigInt(value) <= 0xffffffffffffffffn, 'invalid-comparisons');
  return value;
}

function extendedPass(field,spec,execution) {
  const {id,algorithm,stage,targetPatch,shift,reflection,quarterTurn,transform,frame}=spec;
  const p=field?.pass,side=SIDE-2*shift;
  need(p && ['id','algorithm','method','patch','targetPatch','stage','quarterTurn','descriptorFrame',
    'reflection','requireReflection','requireTransform','requireDetail'].every(key=>p[key]!=null),
    'missing-dense-pass');
  expect(p.id===id&&p.algorithm===algorithm&&p.method===(algorithm===Z?0:1)&&p.patch===8&&
    p.targetPatch===targetPatch&&p.stage===stage&&p.descriptorFrame===frame&&
    p.quarterTurn===quarterTurn&&p.reflection===reflection&&p.requireReflection===reflection&&
    p.requireTransform===transform&&p.requireDetail===(stage!=='base'),'dense-pass');
  need(field.width!=null&&field.height!=null&&field.shift!=null&&field.context,'missing-dense-grid');
  expect(field.width===side&&field.height===side&&field.shift===shift&&
    field.context.id==='global:0'&&field.context.compare===false&&field.context.pairSearchRegion===0&&
    equal(field.context.origin,[0,0])&&equal(field.context.regions,[])&&!field.analysisWindow,'dense-context');
  need(execution?.descriptors&&execution.coherence,'missing-pass-execution');
  expect(execution.descriptors==='native-cpu'&&execution.coherence==='native-cpu','dense-processing-route');
  return {id,branch:algorithm===Z?'zernike':'sift',stage,targetPatch,width:side,height:side,shift,
    quarterTurn,reflection,requireTransform:transform,requireDetail:stage!=='base',
    reusedField:false,reportedGpu:false,groups:0,groupedPairs:0,entries:0,entryPairs:0,
    linked:0,detailGroups:0,...(transform&&{turns:[0,0,0,0]})};
}

function denseStats(data,metrics,methods,pairs,extended) {
  const fields = data.dense_fields, executions = metrics?.fieldExecutions;
  const n = extended ? PROFILE_19.length : methods.length, passes=[];
  need(data.metadata.profile && data.geometry, 'missing-dense-profile');
  expect(data.metadata.profile === (extended ? EXTENDED : methods.join(' + ')) &&
    equal(data.geometry,{model:'Similarity',tolerance:50,threshold:3,minimum:6}),
    'dense-profile');
  need(Array.isArray(fields), 'missing-dense-fields');
  expect(fields.length === n, 'dense-field-count');
  if(extended){
    const policy=data.mirror_policy;
    need(policy&&Array.isArray(data.extension_bins)&&policy.detail&&
      policy.base_pair_count!=null,'missing-mirror-policy');
    expect(equal(data.extension_bins,[6,8,10,12])&&policy.normal_preserved===true&&
      policy.maximum_overlap===.8&&policy.overlap_filter_stage==='display'&&
      equal(policy.detail,DETAIL),'dense-mirror-policy');
    const base=policy.base_pair_count;
    expect(count(base)&&base<=pairs&&base<=6*data.params.limit&&
      pairs-base<=5*data.params.limit,'dense-pair-split');
    need(data.pair_algorithms&&data.pair_search_regions&&data.metadata.fieldStorage!=null,
      'missing-pair-owners');
    expect(table(data.pair_algorithms,['Uint8Array'],1)===pairs&&
      table(data.pair_search_regions,['Int32Array'],1)===pairs&&
      data.metadata.fieldStorage==='worker-owned; full fields in NPZ','dense-owner-tables');
  }else expect(equal(data.extension_bins,[])&&data.mirror_policy===null,'dense-field-count');
  for (const [i,f] of fields.entries()) {
    if(extended){
      passes.push(extendedPass(f,PROFILE_19[i],executions?.[i]));
      continue;
    }
    const method = methods[i] === Z ? 0 : 1, shift = 12 * method;
    const pass = f?.pass;
    expect(pass?.id === i && pass.algorithm === methods[i] && pass.method === method &&
      pass.patch === 8 && pass.targetPatch === 8 && pass.stage === 'base' &&
      pass.descriptorFrame === 'normal' && [pass.reflection,pass.quarterTurn,pass.requireTransform,
        pass.requireReflection,pass.requireDetail].every(x => x === false), 'dense-pass');
    expect(f.width === SIDE - 2*shift && f.height === SIDE - 2*shift && f.shift === shift &&
      f.context?.id === 'global:0' && f.context.compare === false &&
      f.context.pairSearchRegion === 0 && equal(f.context.origin,[0,0]) &&
      equal(f.context.regions,[]) && !f.analysisWindow, 'dense-context');
  }
  need(Array.isArray(executions) && count(metrics.completedJobs) && count(metrics.completedGpuJobs),
    'missing-pass-execution');
  expect(executions.length === n && metrics.completedJobs === n, 'execution-count');
  let reused = 0, gpu = 0;
  for (const [i,x] of executions.entries()) {
    if(extended)need(x?.pass!=null&&x?.context,'missing-pass-execution');
    expect(x?.pass === i && equal(x.context,fields[i].context), 'execution-context');
    need(typeof x.reusedField === 'boolean' && typeof x.matching?.backend === 'string' &&
      x.matching.backend.length > 0,
      'missing-matching-route');
    if (x.reusedField) reused++;
    else if (x.matching.backend.startsWith('webgpu')) gpu++;
    if(extended){
      passes[i].reusedField=x.reusedField;
      passes[i].reportedGpu=!x.reusedField&&x.matching.backend.startsWith('webgpu');
    }
  }
  expect(metrics.completedGpuJobs === gpu, 'execution-route-count');
  need(count(data.dense_count) && count(data.dense_consistent_count), 'missing-dense-counters');
  expect(data.dense_count <= fields.reduce((n,f)=>n+f.width*f.height,0) &&
    data.dense_consistent_count <= data.dense_count && pairs <= data.dense_consistent_count &&
    pairs <= data.params.limit*n,
    'dense-counters');
  const cache = metrics.cache;
  need(typeof cache?.result === 'boolean' && typeof cache.field === 'boolean', 'missing-cache');
  expect(data.metadata?.result_reused === cache.result &&
    (cache.refilter == null || cache.refilter === cache.field) &&
    cache.field === (reused > 0), 'dense-cache-disagreement');
  return {fields:n, reusedFields:reused, reportedGpuJobs:gpu, reusedResult:cache.result,
    belowThreshold:data.dense_count, uniqueLinks:data.dense_consistent_count,
    unsampledLinks:data.dense_consistent_count-pairs,
    ...(extended && {basePairs:data.mirror_policy.base_pair_count,passes}),
    cached:!!(cache.result || cache.field || reused)};
}

function sparseStats(data,metrics,method,points) {
  const meta = data.metadata, counts = meta?.counts;
  need(meta?.stageCache && counts, 'missing-stage-counters');
  need(meta.extraction?.family, 'missing-extraction-method');
  expect(meta.extraction.family === method,'extraction-method');
  need(metrics?.cache?.stages, 'missing-cache');
  expect(equal(meta.stageCache,metrics.cache.stages), 'sparse-cache-disagreement');
  need(['features','matches','groups'].every(k=>typeof meta.stageCache[k] === 'boolean'),
    'missing-cache');
  const stages = Object.values(meta.stageCache);
  need(stages.length && stages.every(x => typeof x === 'boolean'), 'missing-cache');
  const {detections,matchings,groupings,ocr} = counts;
  expect([detections,matchings,groupings,ocr].every(count) &&
    Math.min(detections,matchings,groupings)>0, 'invalid-stage-counters');
  if (data.total_features != null)
    expect(count(data.total_features) && data.total_features>=points, 'invalid-feature-count');
  return {ownerCounts:{detections,matchings,groupings,ocr}, stageHits:stages.filter(Boolean).length,
    stages:stages.length, cached:stages.some(Boolean) || !!metrics.cache.result,
    ...(count(data.total_features) && {detectedFeatures:data.total_features,
      featuresOutsideTable:data.total_features-points}),
    ...(count(data.hypotheses) && {hypotheses:data.hypotheses})};
}

// A convex envelope represents support, not a detector mask. Rasterize the
// integer pixel centres, including the boundary. Limit work even for valid
// but unexpectedly numerous overlapping polygons.
function raster(poly,bits,work,rect=TARGET,base=null) {
  expect(Array.isArray(poly) && poly.length >= 3 && poly.every(point), 'invalid-polygon');
  need((work.vertices += poly.length) <= 32768, 'geometry-work-limit');
  const {left,right} = work;
  left.fill(Infinity); right.fill(-Infinity);
  let min = SIDE, max = -1, sign = 0, crossings = 0;
  const upper = (dx,dy) => dy > 0 || (dy === 0 && dx > 0);
  for (let i=0; i<poly.length; i++) {
    const [x,y] = poly[i], [u,v] = poly[(i+1)%poly.length], [a,b] = poly[(i+2)%poly.length];
    const turn = Math.sign((u-x)*(b-v) - (v-y)*(a-u));
    expect((x !== u || y !== v) && (!turn || !sign || turn === sign) &&
      (turn || (u-x)*(a-u)+(v-y)*(b-v)>0), 'invalid-hull');
    // Same-sign turns alone also admit multiply wound stars.
    if (upper(u-x,v-y) !== upper(a-u,b-v)) crossings++;
    sign ||= turn;
    const lo = Math.ceil(Math.min(y,v)), hi = Math.floor(Math.max(y,v));
    min = Math.min(min,lo); max = Math.max(max,hi);
    need((work.edges += hi-lo+1) <= 2_000_000, 'geometry-work-limit');
    for (let row=lo; row<=hi; row++) {
      const px = y === v ? x : x+(row-y)*(u-x)/(v-y);
      left[row] = Math.min(left[row],px,y === v ? u : px);
      right[row] = Math.max(right[row],px,y === v ? u : px);
    }
  }
  expect(sign !== 0 && crossings === 2, 'degenerate-hull');
  let area = 0, source = 0, target = 0;
  for (let y=min; y<=max; y++) {
    const lo = Math.ceil(left[y]), hi = Math.floor(right[y]);
    if (hi < lo) continue;
    need((work.pixels += hi-lo+1) <= 8_000_000, 'geometry-work-limit');
    area += hi-lo+1;
    if (y >= 80 && y < 280) source += Math.max(0, Math.min(hi,279)-Math.max(lo,80)+1);
    if (y >= rect[1] && y < rect[3])
      target += Math.max(0, Math.min(hi,rect[2]-1)-Math.max(lo,rect[0])+1);
    if (bits) for (let i=y*SIDE+lo, end=y*SIDE+hi; i<=end; i++) {
      bits[i>>3] |= 1 << (i&7);
      if(base)base[i>>3] |= 1 << (i&7);
    }
  }
  return {area,source,target};
}

function orientation(a,b,rect=TARGET) {
  if (!a.source || !b.target) return null;
  const targetArea=(rect[2]-rect[0])*(rect[3]-rect[1]);
  const balance = Math.min(a.source/(AREA+a.area-a.source), b.target/(targetArea+b.area-b.target));
  return {balance, sourceIntersection:a.source, targetIntersection:b.target,
    sourceHull:a.area, targetHull:b.area};
}

// Both sides of a correspondence are interchangeable. Compare the same
// matrix at both possible origins, never pull a matrix from another group.
function translationError(m) {
  let best = Infinity;
  for (const direction of [1,-1]) {
    const t = direction * 390, origin = direction === 1 ? 80 : 470;
    let worst = 0;
    for (const [dx,dy] of [[0,0],[199,0],[199,199],[0,199],[99.5,99.5]]) {
      const x = origin+dx, y = origin+dy;
      const at = r => r[0]*x + r[1]*y + r[2];
      const w = at(m[2]);
      expect(Math.abs(w) > 1e-12, 'singular-projection');
      worst = Math.max(worst,Math.hypot(at(m[0])/w-x-t, at(m[1])/w-y-t));
    }
    best = Math.min(best,worst);
  }
  expect(Number.isFinite(best), 'nonfinite-projection');
  return +best.toFixed(6);
}

// Compare the very same five physical correspondences in both senses.
// In particular, the first source centre projects to 335.125 in x at x1.25.
// Rounding it to a destination centre would charge a false residual.
function affineError(matrix,affine) {
  const at=([a,b,c],x,y)=>a*x+b*y+c;
  const distance=(x,y,u,v)=>Math.hypot(at(matrix[0],x,y)-u,at(matrix[1],x,y)-v);
  let forward=0,reverse=0;
  for(const [x,y] of [[80,80],[279,80],[279,279],[80,279],[179.5,179.5]]){
    const u=at(affine[0],x,y),v=at(affine[1],x,y);
    forward=Math.max(forward,distance(x,y,u,v));
    reverse=Math.max(reverse,distance(u,v,x,y));
  }
  const error=Math.min(forward,reverse);
  expect(Number.isFinite(error),'nonfinite-projection');
  return {maxTransformErrorPx:+error.toFixed(6),direction:forward===reverse?'tie':forward<reverse?'forward':'reverse'};
}

async function describe(bits,copy,rect=TARGET) {
  let pixels=0, source=0, target=0;
  for (let i=0; i<bits.length; i++) {
    let v=bits[i];
    while (v) {
      const bit = v & -v, at = 8*i + 31-Math.clz32(bit), x=at%SIDE, y=Math.floor(at/SIDE);
      pixels++;
      if (x>=80 && x<280 && y>=80 && y<280) source++;
      if (x>=rect[0] && x<rect[2] && y>=rect[1] && y<rect[3]) target++;
      v ^= bit;
    }
  }
  const digest = await globalThis.crypto.subtle.digest('SHA-256',bits);
  const hullSha256 = Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
  return {pixels, ...(copy && {source,target,outside:pixels-source-target}), hullSha256};
}

function modelCheck(model,n,points,reflected=false) {
  need(model && Array.isArray(model.matrix), 'missing-group-model');
  need(model.distinct_centres && model.median_error_px != null && model.maximum_error_px != null &&
    model.source_point_indices && model.destination_point_indices, 'missing-fit-counters');
  expect(model.model === 'Similarity' && model.inliers === n &&
    [model.source_point_indices,model.destination_point_indices].every(a =>
      Array.isArray(a) && a.length === n && a.every(i=>count(i) && i<points)) &&
    model.matrix.length === 3 && model.matrix.every(r =>
      Array.isArray(r) && r.length === 3 && r.every(Number.isFinite)), 'invalid-group-model');
  const [[a,b],[c,d],[g,h,k]] = model.matrix;
  const det = a*d-b*c;
  expect(Number.isFinite(det) && (reflected?-det:det)>1e-12 && g===0 && h===0 && k===1,
    'singular-projection');
  expect(Array.isArray(model.distinct_centres) && model.distinct_centres.length === 2 &&
    model.distinct_centres.every(x=>count(x) && x>=6 && x<=n) &&
    Number.isFinite(model.median_error_px) && Number.isFinite(model.maximum_error_px) &&
    model.median_error_px >= 0 && model.median_error_px <= model.maximum_error_px &&
    model.maximum_error_px <= 3, 'invalid-fit-counters');
}

// A direction is measured on the fitted matrix, only when this pass
// actually screens for quarter turns. For a reflected model first undo
// the horizontal flip. Check anisotropy via ||A||²_F / |det(A)| = r+1/r.
function recoveredTurn(model,pass){
  const [[a,b],[c,d]]=model.matrix;
  const area=Math.abs(a*d-b*c),scale=Math.sqrt(area),ratio=pass.targetPatch/8;
  const expected=[ratio,1/ratio].some(r=>scale>=r/1.15-1e-10&&scale<=r*1.15+1e-10);
  expect((a*a+b*b+c*c+d*d)/area<=1.15+1/1.15+1e-10&&expected,'dense-scale');
  const direction=pass.reflection?-1:1;
  const quarters=2*Math.atan2(direction*c-b,direction*a+d)/Math.PI;
  const rounded=Math.round(quarters),turn=(rounded+4)%4;
  expect(Math.abs(quarters-rounded)<=1/6+1e-10&&
    (pass.targetPatch!==8||turn!==0||pass.reflection),'dense-rotation');
  return turn;
}

function extendedOwner(data,i,size,points,passes){
  const model=data.models[i],variant=data.group_variants[i],frame=data.group_frames[i];
  need(model&&data.group_algorithms[i]&&variant&&frame&&model.algorithm,'missing-group-owner');
  const spec=PROFILE_19.find(s=>s.algorithm===data.group_algorithms[i]&&s.frame===frame&&
    (s.reflection?'reflection':'normal')===variant);
  expect(spec&&model.algorithm===spec.algorithm,'group-ownership');
  const pass=passes[spec.id];
  if(spec.reflection)need(model.variant!=null,'missing-group-owner');
  if(pass.requireDetail)need(model.descriptor_frame!=null,'missing-group-owner');
  expect((pass.requireDetail?model.descriptor_frame===frame:model.descriptor_frame==null)&&
    (spec.reflection?model.variant==='reflection':model.variant==null),'group-ownership');
  modelCheck(model,size,points,spec.reflection);
  const detail=model.detail_corroboration;
  if(pass.requireDetail){
    need(detail&&detail.accepted!=null&&detail.samples!=null&&detail.ncc!=null,'missing-detail');
    expect(detail.accepted===true&&count(detail.samples)&&detail.samples>=6&&
      detail.samples<=Math.min(32,size)&&Number.isFinite(detail.ncc)&&
      detail.ncc>=.8&&detail.ncc<=1.0001,'dense-detail');
    pass.detailGroups++;
  }else expect(detail==null,'unexpected-detail');
  if(pass.requireTransform)pass.turns[recoveredTurn(model,pass)]++;
  pass.groups++;
  pass.groupedPairs+=size;
  expect(pass.groupedPairs<=data.params.limit,'dense-pass-pairs');
  return pass;
}

// A bounded replay record preserves polygonal batch entries, but no native
// groups, matching counters or fitted matrices. Never promote it to full evidence.
async function resumeSummary({run,artifacts,inputSha256}, {params,op,methods,dense,copy,extended,chart}, reason) {
  const ref = run.resumeEvidence, path = ref.files?.metadata, p = run.provenance;
  need(ref.schema === 'sherloq.batch-resume-evidence/1' && ref.version === 1 &&
    typeof path === 'string' && path.endsWith('-reprise.json') && run.files.includes(path) &&
    !ref.files.scientific, 'missing-polygon-replay');
  const stem = path.slice(0,-'-reprise.json'.length);
  expect(run.files.includes(stem+'.json') &&
    equal(run.files.filter(s=>s.endsWith('.npz')),[stem+'.npz']) &&
    equal(run.files.filter(s=>s.endsWith('-reprise.json')),[path]), 'replay-link');
  need(p?.originalSha256 && p.operation && p.params && p.coordinates, 'missing-provenance');
  expect(p.originalSha256 === inputSha256 && p.operation === op &&
    p.coordinates === 'original-pixel-centres' && equal(p.params,params), 'wrong-provenance');
  const blob = await artifacts.get(path);
  need(blob instanceof Blob && blob.size > 0 && blob.size <= 8*1024**2, 'unavailable-replay');
  need(typeof ref.recipeSignature === 'string' && ref.recipeSignature.length <= 65536,
    'missing-replay-signature');
  let doc, signature;
  const bytes = await blob.arrayBuffer();
  try {
    doc = JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
    signature = JSON.parse(ref.recipeSignature);
  } catch { throw new Issue('malformed-replay','inconsistent'); }
  const expected = {operation:run.operation,params:run.params,signal:run.signal,
    backend:run.backend??'auto',view:run.view??null};
  expect(doc && !doc.scientificArrays && ref.sourceSha256 === inputSha256 &&
    ref.width === SIDE && ref.height === SIDE && ref.scopeFingerprint === null &&
    typeof ref.pixelHash === 'string' && /^[a-f0-9]{64}$/.test(ref.pixelHash) &&
    ['schema','version','sourceSha256','pixelHash','width','height','scopeFingerprint',
      'recipeSignature'].every(k=>doc[k]===ref[k]) &&
    equal(signature,JSON.parse(JSON.stringify(expected))), 'replay-identity');
  need(Array.isArray(doc.entries) && Array.isArray(run.entries) &&
    typeof run.positive === 'boolean' && count(run.cloneMaximum), 'missing-entries');
  need(doc.entries.length <= 32768, 'replay-work-limit');
  expect(equal(doc.entries,run.entries) && run.positive === (run.cloneMaximum>0),
    'replay-disagreement');

  const stats = methods.map(()=>({entries:0,entryPairs:0})), seen = new Set();
  for (const e of doc.entries) {
    const k = methods.indexOf(e?.methodKey), i = e?.provenance?.group;
    expect(k>=0 && count(i) && !seen.has(i) && !e.resumeMask && count(e.count) && e.count>=3 &&
      Array.isArray(e.polygons) && e.polygons.length===2 &&
      e.polygons.every(poly=>Array.isArray(poly) && poly.length>=3 && poly.every(point)),
      'invalid-replay-entry');
    seen.add(i);
    stats[k].entries++;
    stats[k].entryPairs+=e.count;
    expect(count(stats[k].entryPairs), 'invalid-replay-entry');
  }
  expect(run.cloneMaximum <= stats.filter(s=>s.entries).length, 'unsupported-vote');
  need(!seen.size || run.positive, 'entries-without-vote');
  const cache = run.metrics?.cache, exec = run.metrics?.fieldExecutions;
  const bool = x => typeof x === 'boolean' ? x : null;
  const reportedCache = {run:bool(run.reused),result:bool(cache?.result)};
  if (dense) {
    reportedCache.field = bool(cache?.field);
    if (Array.isArray(exec) && exec.length===(extended?PROFILE_19.length:methods.length) &&
        exec.every(x=>typeof x?.reusedField==='boolean'))
      reportedCache.reusedFields = exec.filter(x=>x.reusedField).length;
  } else if (cache?.stages) {
    const flags = Object.values(cache.stages);
    if (flags.length && flags.every(x=>typeof x==='boolean')) {
      reportedCache.stages = flags.length;
      reportedCache.stageHits = flags.filter(Boolean).length;
    }
  }
  const branches = Object.fromEntries(methods.map((m,i)=>[
    !dense?'sparse':m===Z?'zernike':'sift',stats[i]]));
  const result = {schema:SCHEMA,status:'inconclusive',reason,summaryOnly:true,
    summarySource:'resume-entries',fixture:chart?.label??(copy?'translation':'periodic'),entries:seen.size,
    positive:run.positive,peakMethodVotes:run.cloneMaximum,reportedCache,branches};
  if (!copy) return {...result,alertWithoutPaste:run.positive};
  // Keep the vote if the contact calculation exceeds its own budget. In that
  // case omit all contact counts, rather than reporting a partial sum as zero.
  const work = {vertices:0,edges:0,pixels:0,left:new Float64Array(SIDE),right:new Float64Array(SIDE)};
  const linked = methods.map(()=>0);
  try {
    for (const e of doc.entries) {
      const [a,b] = e.polygons.map(poly=>raster(poly,null,work,chart?.target));
      if (orientation(a,b,chart?.target) || orientation(b,a,chart?.target))
        linked[methods.indexOf(e.methodKey)]++;
    }
  } catch(error) {
    if (error instanceof Issue && error.message==='geometry-work-limit')
      return {...result,contact:'work-limit'};
    throw error;
  }
  for (const [k,s] of stats.entries()) s.linked=linked[k];
  return {...result,linkedEntries:linked.reduce((a,b)=>a+b,0)};
}

/** Measure one whole-image synthetic clone run. Only controlled enumerations,
 * aggregate numbers and hashes of rasterized group support leave this function.
 * "measured" denotes a completed observation, never approval of the detector. */
export async function observeClones(input) {
  const out = {schema:SCHEMA};
  try {
    const {methods,dense,copy,params,op,extended,chart} = admit(input ?? {});
    const {run} = input;
    const data = await evidence(input,{params,op});
    need(data.status === 'ok' && Array.isArray(data.groups) && Array.isArray(data.models),
      'missing-geometry');
    need(data.metadata?.method, 'missing-method');
    expect(data.metadata.method === (dense?'dense':'sparse') && data.compare === false &&
      equal(data.regions,[]), 'method-or-domain');
    const groups = data.groups.length;
    need(groups <= 2048 && run.entries.length <= 2048, 'geometry-work-limit');
    const points = table(data.points,['Float32Array','Float64Array'],7);
    const pairs = table(data.pairs,['Float64Array'],4);
    expect(!pairs || points >= 2, 'missing-endpoints');
    expect(data.models.length === groups && run.cloneMaximum <= methods.length &&
      (!run.positive || run.entries.length > 0), 'invalid-group-count');
    if(extended)need([data.group_algorithms,data.group_variants,data.group_frames].every(Array.isArray),
      'missing-group-owner');
    if (dense) expect([data.group_algorithms,data.group_variants,data.group_frames].every(
      v => Array.isArray(v) && v.length === groups), 'group-ownership');
    const dense19=extended?denseStats(data,run.metrics,methods,pairs,true):null;
    const stats = methods.map(() => ({groups:0, entries:0, groupedPairs:0, entryPairs:0,
      ...(copy && {linked:0,best:null})}));
    const owners = [], sizes = [], assigned=[];
    for (let i=0; i<groups; i++) {
      const size = table(data.groups[i],['Uint32Array'],1);
      expect(size >= params.geometricMinimum && size <= pairs, 'invalid-group-size');
      const owner = dense ? methods.indexOf(data.group_algorithms[i]) : 0;
      if(extended){
        const pass=extendedOwner(data,i,size,points,dense19.passes);
        expect(owner>=0&&(!i||assigned[i-1].id<=pass.id),'group-ownership');
        assigned.push(pass);
      }else{
        modelCheck(data.models[i],size,points);
        expect(owner >= 0 && (!dense || (data.group_variants[i] === 'normal' &&
          data.group_frames[i] === 'normal')) &&
          (methods.length === 1 && data.models[i].algorithm == null ||
            data.models[i].algorithm === methods[owner]), 'group-ownership');
      }
      owners.push(owner); sizes.push(size); stats[owner].groups++;
      stats[owner].groupedPairs+=size;
    }
    const grouped=stats.reduce((sum,s)=>sum+s.groupedPairs,0);
    expect(grouped <= pairs, 'overcommitted-groups');
    if(extended){
      const {passes,basePairs}=dense19;
      const mirrored=passes.reduce((sum,p)=>sum+(p.reflection?p.groupedPairs:0),0);
      expect(mirrored<=pairs-basePairs&&grouped-mirrored<=basePairs,'dense-pair-split');
    }
    const masks = methods.map(()=>new Uint8Array(SIDE*SIDE/8));
    const baseMasks = extended ? methods.map(()=>new Uint8Array(SIDE*SIDE/8)) : [];
    if(extended)for(const p of dense19.passes)if(chart||p.id<2)p.best=null;
    const work = {vertices:0,edges:0,pixels:0,left:new Float64Array(SIDE),right:new Float64Array(SIDE)};
    const seen = new Set();
    for (const entry of run.entries) {
      const i = entry?.provenance?.group;
      expect(count(i) && i < groups && !seen.has(i), 'entry-group');
      seen.add(i);
      const k = owners[i], s = stats[k];
      expect(entry.methodKey === methods[k] && count(entry.count) &&
        entry.count >= 3 && entry.count <= sizes[i] && Array.isArray(entry.polygons) &&
        entry.polygons.length === 2, 'invalid-entry');
      s.entries++;
      s.entryPairs+=entry.count;
      if(extended){
        expect(entry.source===methods[k],'group-ownership');
        assigned[i].entries++;
        assigned[i].entryPairs+=entry.count;
      }
      const pass=assigned[i];
      const [a,b] = entry.polygons.map(p=>raster(p,masks[k],work,chart?.target,baseMasks[pass?.id]));
      if (!copy) continue;
      const forward = orientation(a,b,chart?.target), reverse = orientation(b,a,chart?.target);
      const pair = !forward || (reverse && reverse.balance > forward.balance) ? reverse : forward;
      if (pair) {
        s.linked++;
        if(extended)pass.linked++;
        const byPass=extended&&(chart||pass.id<2)&&(!pass.best||pair.balance>pass.best.balance);
        const byBranch=!s.best||pair.balance>s.best.balance;
        if(byBranch||byPass){
          const matrix=data.models[i].matrix;
          const measured={...pair,...(chart ? affineError(matrix,chart.affine) :
            {maxTranslationErrorPx:translationError(matrix)})};
          if(byPass)pass.best=measured;
          if(byBranch)s.best={...measured,...(extended&&{passId:pass.id})};
        }
      }
    }
    expect(run.cloneMaximum <= stats.filter(s=>s.entries).length, 'unsupported-vote');
    need(globalThis.crypto?.subtle, 'digest-unavailable');
    const branches = {};
    for (const [k,s] of stats.entries()) {
      if (s.best) s.best.balance = +s.best.balance.toFixed(8);
      const name = !dense ? 'sparse' : methods[k] === Z ? 'zernike' : 'sift';
      branches[name] = {...s,...await describe(masks[k],copy,chart?.target)};
    }
    if(extended)for(const p of dense19.passes){
      if(p.best)p.best.balance=+p.best.balance.toFixed(8);
      if(p.id<2)Object.assign(p,await describe(baseMasks[p.id],true,chart?.target));
    }
    Object.assign(out, {fixture:chart?.label??(copy?'translation':'periodic'), points,pairs,groups,
      pairsOutsideGroups:pairs-grouped,
      groupedPairsWithoutEntry:grouped-stats.reduce((sum,s)=>sum+s.entryPairs,0),
      entries:seen.size, groupsWithoutEntry:groups-seen.size, positive:run.positive,
      peakMethodVotes:run.cloneMaximum, branches});
    if (copy) out.linkedEntries = stats.reduce((sum,s)=>sum+s.linked,0);
    else out.alertWithoutPaste = run.positive;
    out.candidateComparisons = comparisons(data.candidate_comparisons);
    if (dense) out.dense = dense19??denseStats(data,run.metrics,methods,pairs,false);
    else out.sparse = sparseStats(data,run.metrics,methods[0],points);
    need(!run.reused && !(out.dense ?? out.sparse).cached,'cache-observed');
    need(out.candidateComparisons !== '0', 'no-observable-comparisons');
    need(!run.entries.length || run.positive, 'entries-without-vote');
    need(!copy || out.linkedEntries > 0, 'no-linked-entry');
    return {...out,status:'measured'};
  } catch (error) {
    if (error instanceof Issue && input?.run?.resumeEvidence &&
        ['json-admission-limit','geometry-work-limit'].includes(error.message)) {
      try { return await resumeSummary(input,admit(input),error.message); }
      catch (failure) { error=failure; }
    }
    if (error instanceof Issue) return {...out,status:error.status,reason:error.message};
    return {...out,status:'inconclusive',reason:'unavailable-evidence'};
  }
}
