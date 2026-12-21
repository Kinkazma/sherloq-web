// Independent checks over final SHERLOQ Web batch results. No exported
// pixels, filenames, EXIF strings or source bytes cross this boundary.
import {createScientific, openHash, pngBands} from './scientific.mjs';
import {Unavailable, InvalidResult, need, expect, jsonBands, compareTransform, histogramOracle, measureCloneMask} from './raster.mjs';
import {admitProperties,renderProperties} from './properties.mjs';
import {jpegProperties} from './jpeg.mjs';

const VERSION = 'sherloq.oracle/1';
const MAX_JSON = 2 * 1024 ** 2;
const MAX_DIGEST = 16 * 1024 ** 2;
const GOOD = 'PASSED', BAD = 'FAILED_NUMERICAL', UNKNOWN = 'INCONCLUSIVE';
const isSha = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const hex = bytes => Array.from(new Uint8Array(bytes), x => x.toString(16).padStart(2, '0')).join('');

async function artifact(run, store, suffix) {
  const paths = run.files.filter(path =>
    path.endsWith(suffix) && !path.endsWith('-input-scope.json') &&
    !path.endsWith('-reprise.json') && !path.endsWith('-error.json') &&
    (suffix !== '.png' || !path.endsWith('-mask.png')));
  expect(paths.length === 1, paths.length ? 'ambiguous-export' : 'missing-export');
  const file = await store.get(paths[0]);
  expect(file instanceof Blob && file.size > 0, 'unreadable-export');
  return file;
}

async function record(ctx) {
  const {run, artifacts, row, inputSha256, check} = ctx;
  const file = await artifact(run, artifacts, '.json');
  need(file.size <= MAX_JSON, 'json-admission-limit');
  let doc;
  try {
    doc = JSON.parse(new TextDecoder('utf-8', {fatal:true}).decode(await file.arrayBuffer()));
  } catch {
    throw new InvalidResult('malformed-json');
  }
  expect(doc && doc.status === 'ok' && doc.operation === row.operation, 'wrong-export-identity');
  check('original-sha256', doc.provenance?.originalSha256 === inputSha256);
  return doc;
}

async function originalBytes(ctx) {
  const {source, row, check, inputSha256} = ctx;
  const {data} = await record(ctx);
  expect(data && typeof data === 'object', 'missing-data');
  if (row.operation === 'file.digest') {
    ctx.scope = 'encoded-bytes/sha256';
    check('source-length', data.bytes === source.size && data.physicalFile?.sizeBytes === source.size);
    check('sha256', data.hashes?.['SHA2-256'] === inputSha256);
    // Browser SubtleCrypto is separate from the engine's hash-wasm. The
    // supervisor already fingerprints every source. Bound extra allocation.
    if (source.size <= MAX_DIGEST) {
      const bytes = await source.arrayBuffer();
      for (const [algorithm,key] of [['SHA-1','SHA-1'],['SHA-384','SHA2-384'],['SHA-512','SHA2-512']]) {
        const value = hex(await crypto.subtle.digest(algorithm, bytes));
        check(algorithm.toLowerCase(), data.hashes?.[key] === value);
      }
      ctx.scope = 'encoded-bytes/sha1-sha256-sha384-sha512';
    }
    return;
  }
  ctx.scope = 'encoded-bytes/window';
  const {offset, length} = row.params;
  need(Number.isSafeInteger(offset) && offset >= 0 && offset <= source.size &&
       Number.isSafeInteger(length) && length > 0 && length <= 65536, 'invalid-window');
  const expected = new Uint8Array(await source.slice(offset, offset + length).arrayBuffer());
  check('source-length', data.totalBytes === source.size);
  check('window-offset', data.offset === offset);
  expect(Array.isArray(data.bytes) && data.bytes.length === expected.length, 'wrong-window-length');
  let changed = 0, first = null;
  for (let i=0; i<expected.length; i++) {
    if (expected[i] !== data.bytes[i]) {
      changed++;
      first ??= offset + i;
    }
  }
  check('window-bytes', !changed, {count:expected.length, changed, first});
}

// The Web client uses the ExifTool header dump here. Treat it as untrusted
// text even for a controlled specimen. No DOM, script, URL or HTML enters
// the diagnostic. Recognize this grammar only, never guess after a change.
async function exifHeader(ctx,data) {
  const {check,source,truth} = ctx;
  ctx.scope = 'exiftool/header-app1-orientation-gps';
  check('untrusted-html',data.untrustedHtml === true);
  expect(data.html.trim().length>0,'empty-header-report');
  const entries = data.html.split(/<div id=p\d+ class=tt>/).slice(1);
  need(entries.length && entries.length<=256,'unsupported-header-grammar');
  const rows = entries.map(part => {
    const end=part.indexOf('</div>');
    expect(end>=0,'truncated-header-record');
    return part.slice(0,end).replace(/<[^<>]*>/g,' ').replace(/\s+/g,' ').trim();
  });
  const prefix = new Uint8Array(await source.slice(0,6).arrayBuffer());
  need(prefix.length===6 && prefix[0]===255 && prefix[1]===216 && prefix[2]===255 &&
    prefix[3]===225,'unexpected-exif-layout');
  const size = prefix[4]*256+prefix[5]-2;
  check('jpeg-soi',rows.includes('JPEG header SOI Marker (2 bytes)'));
  check('app1-length',rows.includes('APP1 header Data size: '+size+' bytes (4 bytes)'));
  check('exif-signature',rows.includes('Exif header APP1 data type: Exif (6 bytes)'));
  function value(tag) {
    const matches=rows.filter(s=>s.includes(' '+tag+' Tag ID: '));
    expect(matches.length===1,'missing-or-duplicate-exif-tag');
    return matches[0].split(' Value: ')[1];
  }
  check('orientation',value('Orientation')===String(truth.orientation));
  for (const [index,key,negative,positive] of [[0,'GPSLatitude','S','N'],[1,'GPSLongitude','W','E']]) {
    const text=value(key);
    // The generator encodes three integer rationals with denominator one.
    const dms=/^(\d+) (\d+) (\d+) \(\1\/1 \2\/1 \3\/1\)$/.exec(text);
    expect(dms && Number(dms[2])<60 && Number(dms[3])<60,'invalid-gps-rationals');
    const n=Number(dms[1])+Number(dms[2])/60+Number(dms[3])/3600;
    check(index===0 ? 'latitude' : 'longitude', n===Math.abs(truth.gps[index]) &&
      value(key+'Ref')===(truth.gps[index]<0 ? negative : positive));
  }
}

async function jpeg(ctx) {
  need(ctx.truth?.synthetic===true && ['jpeg-single','jpeg-double'].includes(ctx.truth.fixture),
    'synthetic-jpeg-required');
  return jpegProperties(ctx,await record(ctx));
}

async function exif(ctx) {
  const {row, truth, check} = ctx;
  if(row.variant==='no-exif' && truth?.fixture==='jpeg-single' &&
    ['metadata.location','metadata.exiftool','metadata.thumbnail'].includes(row.operation))return jpeg(ctx);
  need(truth?.synthetic === true && truth.fixture === 'exif-jpeg' &&
    Array.isArray(truth.gps) && truth.gps.length === 2 && truth.gps.every(Number.isFinite),
    'untrusted-or-missing-exif-truth');
  const {data} = await record(ctx);
  expect(data && typeof data === 'object', 'missing-data');
  if (row.operation === 'metadata.thumbnail') {
    ctx.scope = 'exif/thumbnail-bytes-dimensions';
    const bytes = new Uint8Array(await ctx.source.slice(0,65540).arrayBuffer());
    // The generator appends exactly one JPEG thumbnail at the end of the
    // first APP1 payload. Locate the second SOI independently of TIFF tags.
    const end = 4 + bytes[4]*256 + bytes[5];
    const soi = bytes.findIndex((v,i) => i>10 && v===255 && bytes[i+1]===216);
    need(bytes[2]===255 && bytes[3]===225 && soi>0 && end<=bytes.length &&
      bytes[end-2]===255 && bytes[end-1]===217, 'unexpected-exif-layout');
    check('available',data.available === true);
    check('thumbnail-size',data.embedded?.width === truth.thumbnail[0] &&
      data.embedded?.height === truth.thumbnail[1]);
    check('thumbnail-bytes',Array.isArray(data.bytes) && data.bytes.length === end-soi &&
      data.bytes.every((v,i)=>v===bytes[soi+i]));
    return;
  }
  if (row.operation === 'metadata.c2pa') {
    need(row.variant === 'unsigned','unsigned-control-only');
    ctx.scope = 'c2pa/unsigned-control';
    check('no-manifest',data.manifest === 'absent' && data.report === null);
    check('no-signature-claim',data.integrity === 'unknown' && data.signature === 'unknown' &&
      data.trust === 'not_configured');
    return;
  }
  const structure = row.operation === 'metadata.structure';
  if (structure && typeof data.html === 'string') return exifHeader(ctx,data);
  ctx.scope = structure ? 'jpeg/dimensions-orientation-gps' : 'exif/gps';
  const coordinates = structure ? data.exif?.gps : data.coordinates;
  check('latitude', coordinates?.latitude === truth.gps[0]);
  check('longitude', coordinates?.longitude === truth.gps[1]);
  if (structure) {
    check('jpeg', data.format === 'jpeg');
    check('image-size', data.width === truth.width && data.height === truth.height);
    check('orientation', data.orientation === truth.orientation);
  } else if (row.operation === 'metadata.location' && 'networkRequested' in data) {
    // The byte parser emits this flag. The Web tool client usually dispatches
    // to ExifTool instead. Network isolation is tested by the observer.
    check('network-request-flag', data.networkRequested === false);
  }
  if (data.metadata) {
    check('gps-projection',data.metadata['Composite:GPSLatitude'] === truth.gps[0] &&
      data.metadata['Composite:GPSLongitude'] === truth.gps[1]);
  }
}

// Extract a digest over the actually exported numbers, independently of
// the reference and the decoder. No comparison or classification here.
export async function measurePhoto(ctx) {
  const photo=ctx.photo;
  const control=ctx.row.nativeControl;
  photo.reference={pixelSha256:control.pixelSha256,
    exportSha256:ctx.row.operation==='inspection.histogram'?control.histogram:control.lowBit};
  try{
    await nativeControl({...ctx,check:()=>{}},true);
  }catch(error){
    photo.readError=error instanceof Unavailable||error instanceof InvalidResult?error.message:'read-unavailable';
  }
  return photo;
}

async function nativeControl(ctx,collect=false) {
  const {row,run,artifacts,pixelSha256,inputSha256}=ctx;
  const {width,height}=row.nativeControl;
  need(row.inputHashes?.length===1 && row.inputHashes[0]===inputSha256 &&
    width===row.native?.[0] && height===row.native?.[1] &&
    !run.sourceRegionDomain && !run.preparation,'full-native-photo-required');
  need(isSha(pixelSha256) && isSha(ctx.photo?.client?.pixelSha256),'missing-photo-observations');
  const hash=await openHash();
  let expected;
  if (row.operation==='inspection.histogram') {
    ctx.scope='photograph/histogram-rgb-luma';
    expected=row.nativeControl.histogram;
    const {data}=await record(ctx);
    ctx.check('channel-order',JSON.stringify(data?.channels)==='["red","green","blue","value"]');
    const valid=n=>Number.isSafeInteger(n) && n>=0 && n<=width*height;
    expect(['bins','cumulative'].every(k=>Array.isArray(data?.[k]) && data[k].length===1024 &&
      data[k].every(valid)) && valid(data.uniqueColors),'invalid-histogram');
    hash.update(new TextEncoder().encode(JSON.stringify([data.bins,data.cumulative,data.uniqueColors])));
  } else {
    need(row.operation==='noise.planes' && row.params?.channel===0 &&
      row.params.bit===0 && row.params.filter===0,'unknown-native-transform');
    ctx.scope='photograph/low-bit-rgb8';
    expected=row.nativeControl.lowBit;
    const isJson = !run.files.some(p=>p.endsWith('.png') && !p.endsWith('-mask.png'));
    const file=await artifact(run,artifacts,isJson ? '.json' : '.png');
    const bands=isJson ? jsonBands(file,width,height,row.operation,inputSha256) : pngBands(file);
    let rows=0;
    for await(const band of bands) {
      expect(band.width===width && band.y===rows && [3,4].includes(band.channels) &&
        rows+band.height<=height,'wrong-output-layout');
      rows+=band.height;
      if (band.channels===3) hash.update(band.pixels);
      else {
        const rgb=new Uint8Array(width*band.height*3);
        for(let i=0,k=0;i<band.pixels.length;i+=4) {
          expect(band.pixels[i+3]===255,'unexpected-transparency');
          rgb[k++]=band.pixels[i];
          rgb[k++]=band.pixels[i+1];
          rgb[k++]=band.pixels[i+2];
        }
        hash.update(rgb);
      }
    }
    expect(rows===height,'wrong-output-dimensions');
  }
  const observed=hash.digest('hex');
  // Keep the actual output even on divergent decoder paths. Its agreement
  // with an alternative colour conversion is informative, not a raw pass.
  ctx.photo.exportSha256=observed;
  if(collect)return;
  need(ctx.photo.client.pixelSha256===row.nativeControl.pixelSha256,'native-decoder-divergence');
  ctx.check('photo-input-rgba8',true);
  ctx.check('photo-export-sha256',observed===expected,{observed});
}

async function histogram(ctx) {
  need(!ctx.run.sourceRegionDomain && !ctx.run.preparation,'full-frame-required');
  ctx.scope = 'histogram/rgb-luma-counts-cumulative-unique';
  const {data} = await record(ctx);
  const expected = await histogramOracle(ctx.source,ctx.truth);
  ctx.check('channel-order',Array.isArray(data?.channels) &&
    JSON.stringify(data.channels) === '["red","green","blue","value"]');
  ctx.check('unique-colors',data?.uniqueColors === expected.uniqueColors);
  for (const field of ['bins','cumulative']) {
    const values=data?.[field];
    expect(Array.isArray(values) && values.length===1024 &&
      values.every(n=>Number.isSafeInteger(n) && n>=0 && n<=expected.width*expected.height),
      'invalid-histogram');
    const metrics = createScientific({type:'histogram',count:1024,width:256});
    metrics.add(0,expected[field],values);
    const {agrees,count,l1,maxAbs,maxXY,left,right,totalVariation} = metrics.finish();
    ctx.check(field,agrees,{count,l1,maxAbs,maxXY,left,right,...(field==='bins' ? {totalVariation} : {})});
  }
  const p=ctx.row.params;
  if ([0,1,2,3].includes(p.channel) && p.start===0 && p.end===255) {
    const counts=expected.bins.subarray(256*p.channel,256*(p.channel+1));
    const n=expected.width*expected.height;
    const median=expected.cumulative.subarray(256*p.channel,256*(p.channel+1)).findIndex(v=>v>n/2);
    const avg=counts.reduce((sum,v,i)=>sum+i*v,0)/n;
    const summary=data?.summary;
    ctx.check('selected-channel-count',summary?.count===n && summary.median===median);
    ctx.check('selected-channel-mean',Number.isFinite(summary?.mean) && Math.abs(summary.mean-avg)<=.0050000001);
  }
}

async function transform(ctx) {
  const {run,artifacts,row,truth} = ctx;
  need(!run.sourceRegionDomain && !run.preparation,'full-frame-required');
  const isJson = !run.files.some(p=>p.endsWith('.png') && !p.endsWith('-mask.png'));
  ctx.scope = row.operation+(isJson ? '/rgb8-json-exact' : '/rgb8-export-exact');
  const comparison = row.operation === 'comparison.image';
  if (comparison) need(ctx.reference instanceof Blob, 'missing-paired-input');
  const output = await artifact(run,artifacts,isJson ? '.json' : '.png');
  const stats = await compareTransform(comparison ? ctx.reference : ctx.source,output,row,truth,
    isJson ? ctx.inputSha256 : undefined);
  ctx.check('rgb8-and-alpha',stats.status==='exact-pixels',stats);
  if (row.operation==='pixels.defects') {
    const {data} = await record(ctx);
    ctx.check('one-black-pixel',data?.count===1 && (data.candidateCount ?? data.candidates?.length/6)===3);
  }
}

async function properties(ctx) {
  admitProperties(ctx);
  const doc=await record(ctx);
  const target=await artifact(ctx.run,ctx.artifacts,'.png');
  return renderProperties(ctx,doc,target);
}

async function mask(ctx) {
  const {run,artifacts,truth} = ctx;
  ctx.scope = 'clones/export-mask-vs-annotation';
  need(!run.sourceRegionDomain && !run.preparation && run.files.some(p=>p.endsWith('-mask.png')),
    'no-whole-image-mask');
  const out=await measureCloneMask(await artifact(run,artifacts,'-mask.png'),truth);
  ctx.check('binary-mask-and-geometry',true,out);
  // There is no quality target for this detector yet. Make misses visible,
  // without turning an illustrative synthetic pair into a calibration set.
  throw new Unavailable(out.regions.some(r=>r.missed) ? 'missed-annotated-region' : 'no-mask-acceptance-policy');
}

const handlers = new Map([
  ['file.digest', originalBytes], ['file.hex', originalBytes],
  ['metadata.structure', exif], ['metadata.location', exif], ['metadata.exiftool', exif],
  ['metadata.thumbnail', exif], ['metadata.c2pa', exif], ['inspection.histogram', histogram],
  ['inspection.adjust', transform], ['inspection.magnifier', transform],
  ['colors.stats', transform], ['noise.planes', transform], ['noise.minmax', transform],
  ['colors.space',transform], ['ela.bitrate',transform], ['pixels.defects',transform],
  ['colors.pca',properties], ['detail.gradient',properties], ['ela.classic',properties],
  ['jpeg.quality',jpeg], ['jpeg.multiple',jpeg],
  ['comparison.image', transform], ['ai.clones.d2prl',mask], ['ai.clones.segmentation',mask]
]);
export const availableOracles = Object.freeze([...handlers.keys()]);

/**
 * Inspect a single image of a completed batch run. inputSha256 is the worker's
 * independent pre-import digest of this immutable Blob, never the engine's
 * own declaration. A scoped pass is not approval of other outputs or tools.
 */
export async function validateRun(input) {
  const checks = [];
  const ctx = {...input, checks, scope:'none', check(id, ok, stats) {
    checks.push({id, ok:ok === true, ...(stats ? {stats} : {})});
  }};
  const result = (status, reason) => ({
    schema:VERSION, status, scope:ctx.scope, checks, ...(reason ? {reason} : {})
  });
  const failure = () => checks.find(c => !c.ok)?.id;
  try {
    const {row, run, source, artifacts} = ctx;
    need(run?.status === 'done' && !run.partial && !run.error && !run.exportError, 'unfinished-run');
    const oracle = handlers.get(row?.operation);
    need(oracle, 'no-independent-oracle');
    expect(run.operation === row.operation && (!row.config || run.toolId === row.config), 'wrong-run-identity');
    need(source instanceof Blob && source.size > 0 && Array.isArray(run.files) &&
      typeof artifacts?.get === 'function', 'missing-oracle-input');
    if (ctx.inputSha256 === undefined) {
      need(source.size <= MAX_DIGEST, 'missing-input-sha256');
      ctx.inputSha256 = hex(await crypto.subtle.digest('SHA-256', await source.arrayBuffer()));
    }
    need(isSha(ctx.inputSha256), 'invalid-input-sha256');
    if (run.provenance?.originalSha256 != null) {
      ctx.check('run-source-sha256', run.provenance.originalSha256 === ctx.inputSha256);
    }
    if (row.nativeControl) await nativeControl(ctx);
    else await oracle(ctx);
    need(ctx.scope !== 'none' && checks.length, 'empty-oracle');
    return failure() ? result(BAD, failure()) : result(GOOD);
  } catch (error) {
    if (failure()) return result(BAD, failure());
    if (error instanceof InvalidResult) return result(BAD, error.message);
    if (error instanceof Unavailable) return result(UNKNOWN, error.message);
    // Never echo exception strings or arbitrary metadata to the caller.
    return result(UNKNOWN, 'oracle-error');
  }
}
