// The authors use Python's round-to-nearest-even before enforcing the 504-pixel side.
function rounded(n) {
  const i = Math.floor(n);
  return n - i === .5 ? i + (i % 2) : Math.round(n);
}

export const SIDE = 504;
const MAX_PIXELS = 100_000_000;
const invalid = (code, message) => Object.assign(new Error(message), {code});

export function geometry(w, h) {
  if (!Number.isSafeInteger(w) || !Number.isSafeInteger(h) || w < 1 || h < 1)
    throw invalid('INVALID_INPUT', 'Invalid DinoLizer image size.');
  if (w * h > MAX_PIXELS) throw invalid('MEMORY_LIMIT', 'DinoLizer supports up to 100 MP.');
  let width = w, height = h;
  const resized = Math.min(w, h) < SIDE;
  if (resized) {
    const scale = Math.sqrt((1016 * 1016) / (w * h));
    width = Math.max(1, rounded(w * scale));
    height = Math.max(1, rounded(h * scale));
    if (Math.min(width, height) < SIDE) {
      const grow = Math.max(SIDE / width, SIDE / height);
      width = rounded(width * grow);
      height = rounded(height * grow);
    }
    if (width * height > MAX_PIXELS || width < w || height < h)
      throw invalid('MEMORY_LIMIT', 'The working image for this aspect ratio exceeds the DinoLizer limit.');
  }
  // RGB input, strip of logits, bicubic scratch, tile upload and transport.
  const expansion = resized ? 3 * width * height + 12 * width + 8 * (w + h) : 0;
  const scratchBytes = 3*w*h + h*6048 + 36*(width+height) + 8*1024**2 + expansion;
  return {width, height, resized, scratchBytes, outputBytes:5*w*h};
}

export function dinoSize(w, h, budget) {
  const {scratchBytes, outputBytes} = geometry(w, h);
  const bytes = Math.max(16*w*h, scratchBytes + outputBytes);
  if (!Number.isFinite(budget) || bytes + 768*1024**2 > budget)
    throw invalid('MEMORY_LIMIT', 'Mémoire insuffisante pour DinoLizer.');
  return w * h;
}

// Pillow's 8-bit bicubic. Normalize clipped taps and round after each axis.
function taps(from, to) {
  const indices = new Int32Array(to*4), weights = new Int32Array(to*4);
  const raw = new Float64Array(4);
  for (let j = 0; j < to; ++j) {
    const center = (j+.5)*(from/to)-.5, first = Math.floor(center)-1;
    let sum = 0;
    for (let k = 0; k < 4; ++k) {
      const p = first+k, x = Math.abs(center-p);
      indices[4*j+k] = Math.min(from-1, Math.max(0, p));
      raw[k] = p < 0 || p >= from ? 0 : x < 1 ? ((1.5*x-2.5)*x*x)+1 : x < 2 ? -.5*(((x-5)*x+8)*x-4) : 0;
      sum += raw[k];
    }
    for (let k = 0; k < 4; ++k) {
      const v = raw[k]/sum * 4194304;
      weights[4*j+k] = Math.trunc(v + (v < 0 ? -.5 : .5));
    }
  }
  return {indices, weights};
}
const clip = v => Math.min(255, Math.max(0, Math.floor(v/4194304 + .5)));

export function resizedRGB(rgb, w, h, {width, height, resized}) {
  if (!resized) return rgb;
  const xs = taps(w,width), ys = taps(h,height), stride = width*3;
  // Four reusable rows suffice even for a very wide panorama.
  const rows = new Uint8Array(4*stride), tags = new Int32Array(4).fill(-1);
  const out = new Uint8Array(stride*height);
  const offsets = new Int32Array(4);
  for (let y = 0; y < height; ++y) {
    for (let k = 0; k < 4; ++k) {
      const sy = ys.indices[y*4+k], slot = sy%4, row = slot*stride;
      offsets[k] = row;
      if (tags[slot] === sy) continue;
      tags[slot] = sy;
      for (let x = 0; x < width; ++x) {
        const t = x*4, i = xs.indices, a = xs.weights;
        for (let c = 0; c < 3; ++c) {
          const s = sy*w*3+c;
          rows[row+3*x+c] = clip(rgb[s+3*i[t]]*a[t]+rgb[s+3*i[t+1]]*a[t+1]+
            rgb[s+3*i[t+2]]*a[t+2]+rgb[s+3*i[t+3]]*a[t+3]);
        }
      }
    }
    const [a,b,c,d] = offsets, j = 4*y, f = ys.weights;
    for (let i = 0; i < stride; ++i)
      out[y*stride+i] = clip(rows[a+i]*f[j]+rows[b+i]*f[j+1]+rows[c+i]*f[j+2]+rows[d+i]*f[j+3]);
  }
  return out;
}
