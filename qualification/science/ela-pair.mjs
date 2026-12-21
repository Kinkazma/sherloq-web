// One half of an ELA metamorphic check. This measures a rendering relation.
// The JPEG residual test and the pairing decision are separate obligations.
import {inspectPng, openHash, pngBands} from './scientific.mjs';

const schema = 'sherloq.ela-pair/1';
const operation = 'ela.classic';
const sizes = new Map([[1,[1000,1000]], [10,[4000,2500]], [30,[6000,5000]]]);
const backend = name => name === 'cpu' || name === 'webgpu';
class Unavailable extends Error {}
const need = (condition, reason) => { if (!condition) throw new Unavailable(reason); };

function presentation(info) {
  return info?.method === 'histogram' && info.value === 100 &&
    info.domain === 'admitted-native-pixels' && info.channels === 'HSV-V' && backend(info.backend);
}

function admit(row,run,equalized) {
  const variant = /^g(20|100)-l([01])-h([01])$/.exec(row?.variant);
  need(row?.elaPair === true && row.operation === operation && row.config === operation &&
    row.kind === 'analysis' && row.fixture === 'jpeg-edit' && row.fixtureSource === 'synthetic' &&
    !row.sample && !row.series && sizes.has(row.sizeMP) && variant &&
    row.id === operation+'-'+row.variant+'-'+row.sizeMP+'mp','unsupported-case');
  need(run?.status === 'done' && !run.partial && !run.error && !run.exportError &&
    run.operation === operation && run.toolId === operation,'incomplete-run');
  const provenance = run.provenance;
  need(!run.sourceRegionDomain && !run.sourceRegionInputOrigin && !run.preparation &&
    !run.pairSelection && !provenance?.presentationCoordinateTransform,'full-frame-required');
  need(provenance?.operation === operation && backend(provenance.backend) &&
    typeof provenance.originalSha256 === 'string' && /^[a-f0-9]{64}$/.test(provenance.originalSha256),
    'missing-provenance');
  const fields = {scale:Number(variant[1]),linear:variant[2]==='1',quality:75,contrast:20,grayscale:false};
  for (const p of [row.params,run.effectiveParams ?? run.params,provenance.params]) {
    need(p && Object.keys(p).length === (equalized ? 6 : 5) &&
      Object.keys(fields).every(k => Object.hasOwn(p,k) && p[k] === fields[k]) &&
      Object.hasOwn(p,'equalization') === equalized,'wrong-parameters');
    if (equalized) {
      const e = p.equalization;
      // The product can attach dormant Sherloq 7C defaults to the normalized
      // histogram state. The full slider vector must still match the request.
      need(e?.method === 'histogram' && Array.isArray(e.values) && e.values[0] === 100 &&
        e.values.length === 17 && e.values.every((v,i) =>
          Number.isFinite(v) && v === row.params.equalization.values[i]),'wrong-histogram');
    }
  }
  const p = provenance.presentationEqualization, m = run.metrics?.equalization;
  need(equalized ? presentation(p) && presentation(m) && p.backend === m.backend : !p && !m,
    'wrong-presentation');
  const codec = provenance.codec, options = codec?.options;
  need(typeof codec?.id === 'string' && !!codec.id.trim() && options?.quality === fields.quality &&
    options.dct === 'ISLOW' && options.subsampling === '4:2:0' && options.baseline === true &&
    options.progressive === false && options.optimize === false && options.smoothing === 0,
    'unsupported-codec');
  // Compare a stable identity across processes without exporting arbitrary strings.
  return JSON.stringify([codec.id,Object.keys(options).sort().map(k => [k,options[k]])]);
}

// Full-frame rank transform on the maximum channel. Binary32 conversion of
// populations, scale and product matters even for 14 non-minimum pixels.
// Uint8ClampedArray implements nearest-even rounding, including 42.5 -> 42.
export function equalizedValues(counts) {
  const values = new Uint8ClampedArray(256);
  const first = counts.findIndex(n => n > 0);
  const rest = counts.reduce((total,n) => total+n,0) - counts[first];
  if (!rest) return values.fill(first);
  const f = Math.fround, gain = f(255 / f(rest));
  let rank = 0;
  for (let v=first+1; v<256; v++) {
    rank += counts[v];
    values[v] = f(f(rank)*gain);
  }
  return values;
}

async function project(file) {
  const counts = new Uint32Array(256);
  for await (const {pixels,channels} of pngBands(file)) {
    for (let i=0; i<pixels.length; i+=channels) {
      if (channels===4 && pixels[i+3]!==255) throw new Unavailable('non-opaque-alpha');
      counts[Math.max(pixels[i],pixels[i+1],pixels[i+2])]++;
    }
  }
  const values = equalizedValues(counts);
  let changedPixels = 0;
  // A maximal channel necessarily changes whenever its mapped value changes.
  for (let v=0; v<256; v++) if (values[v] !== v) changedPixels += counts[v];
  need(changedPixels > 0,'identity-projection');
  return {values,changedPixels};
}

async function rgbDigest(file,values) {
  const hash = await openHash();
  let rgb;
  for await (const {pixels,channels,width,height} of pngBands(file)) {
    const bytes = 3*width*height;
    if (!rgb || rgb.length < bytes) rgb = new Uint8Array(bytes);
    for (let i=0,j=0; i<pixels.length; i+=channels) {
      if (!values && channels===4 && pixels[i+3]!==255) throw new Unavailable('non-opaque-alpha');
      const v = Math.max(pixels[i],pixels[i+1],pixels[i+2]);
      if (!values || values[v] === v) {
        rgb[j++] = pixels[i];
        rgb[j++] = pixels[i+1];
        rgb[j++] = pixels[i+2];
      } else {
        // Integer nearest, half up, for each chromatic ratio c*T[v]/v.
        // Black maps to black and always took the identity branch above.
        const twice = 2*values[v];
        for (let c=0; c<3; c++) rgb[j++] = Math.floor((pixels[i+c]*twice+v)/(2*v));
      }
    }
    hash.update(rgb.subarray(0,bytes));
  }
  return hash.digest('hex');
}

export async function elaPair({row,run,file}={}) {
  const equalized = typeof row?.variant === 'string' && row.variant.endsWith('-h1');
  const role = equalized ? 'equalized' : 'base';
  try {
    const codec = admit(row,run,equalized);
    const meta = await inspectPng(file);
    const [width,height] = sizes.get(row.sizeMP);
    need(meta.width === width && meta.height === height && [2,6].includes(meta.colorType) &&
      meta.bitDepth === 8,'wrong-layout');
    const {values,changedPixels} = equalized ? {changedPixels:null} : await project(file);
    const rgbSha256 = equalized && meta.colorType===2 ? meta.sampleSha256 : await rgbDigest(file,values);
    const hash = await openHash();
    hash.update(new TextEncoder().encode(codec));
    return {schema,status:'measured',role,rgbSha256,width,height,
      inputSha256:run.provenance.originalSha256,pngSha256:meta.hash,sampleSha256:meta.sampleSha256,
      codecSha256:hash.digest('hex'),baseBackend:run.provenance.backend,
      equalizationBackend:equalized ? run.provenance.presentationEqualization.backend : null,
      changedPixels};
  } catch (error) {
    return {schema,status:'unavailable',role,
      reason:error instanceof Unavailable ? error.message : 'unreadable-evidence'};
  }
}
