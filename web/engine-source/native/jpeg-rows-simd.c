/* Integer scanline kernels for the 8-bit, scalar libjpeg-turbo 3.0.3 ABI.
 * The bridge installs these only on the decoder opened by jpeg_rows_open.
 * Compile separately with -msimd128, never with relaxed SIMD. */
#include <stdio.h>
#include <stddef.h>
#include <stdint.h>
#include <wasm_simd128.h>
#include <jdsample.h>
#include <jdct.h>

#if defined(WITH_SIMD) || BITS_IN_JSAMPLE != 8 || JPEG_LIB_VERSION != 62 || LIBJPEG_TURBO_VERSION_NUMBER != 3000003
#error "Requires the scalar 8-bit libjpeg-turbo ABI used by the archive"
#endif
_Static_assert(sizeof(ISLOW_MULT_TYPE) == 4 && sizeof(JCOEF) == 2 &&
               RGB_PIXELSIZE == 3 && RGB_RED == 0 && RGB_BLUE == 2, "Unexpected layout");

static inline int jsat(int v) { return v < 0 ? 0 : v > 255 ? 255 : v; }

static void rgb_row(const JSAMPLE *y, const JSAMPLE *cb, const JSAMPLE *cr,
                    JSAMPLE *dst, JDIMENSION width) {
  const v128_t center = wasm_i16x8_splat(128);
  const v128_t bias = wasm_i32x4_splat(32768);
  const v128_t g = wasm_i16x8_const(-22554,18734,-22554,18734,-22554,18734,-22554,18734);
  for (; width >= 8; width -= 8, y += 8, cb += 8, cr += 8, dst += 24) {
    v128_t luma = wasm_u16x8_load8x8(y);
    v128_t u = wasm_i16x8_sub(wasm_u16x8_load8x8(cb), center);
    v128_t v = wasm_i16x8_sub(wasm_u16x8_load8x8(cr), center);
    /* For all signed chroma x in [-128,127], round(91881*x/65536)
     * equals x + round(13173*x/32768), including negative values. */
    v128_t r = wasm_i16x8_add(wasm_i16x8_add(luma, v),
        wasm_i16x8_q15mulr_sat(v, wasm_i16x8_splat(13173)));
    v128_t b = wasm_i16x8_add(wasm_i16x8_add(luma, wasm_i16x8_shl(u, 1)),
        wasm_i16x8_q15mulr_sat(u, wasm_i16x8_splat(-7471)));
    v128_t lo = wasm_i32x4_dot_i16x8(wasm_i16x8_shuffle(u,v,0,8,1,9,2,10,3,11),g);
    v128_t hi = wasm_i32x4_dot_i16x8(wasm_i16x8_shuffle(u,v,4,12,5,13,6,14,7,15),g);
    v128_t green = wasm_i16x8_add(wasm_i16x8_sub(luma, v), wasm_i16x8_narrow_i32x4(
        wasm_i32x4_shr(wasm_i32x4_add(lo,bias),16),
        wasm_i32x4_shr(wasm_i32x4_add(hi,bias),16)));
    v128_t rg = wasm_u8x16_narrow_i16x8(r,green), bb = wasm_u8x16_narrow_i16x8(b,b);
    wasm_v128_store(dst, wasm_i8x16_shuffle(rg,bb,0,8,16,1,9,17,2,10,18,3,11,19,4,12,20,5));
    wasm_v128_store64_lane(dst+16, wasm_i8x16_shuffle(rg,bb,13,21,6,14,22,7,15,23,0,0,0,0,0,0,0,0),0);
  }
  for (; width; --width, ++y, ++cb, ++cr, dst += 3) {
    int u = *cb - 128, v = *cr - 128;
    dst[0] = jsat(*y + ((91881*v + 32768) >> 16));
    dst[1] = jsat(*y + ((-22554*u - 46802*v + 32768) >> 16));
    dst[2] = jsat(*y + ((116130*u + 32768) >> 16));
  }
}

static void rgb_convert(j_decompress_ptr c, JSAMPIMAGE src, JDIMENSION row, JSAMPARRAY dst, int n) {
  for (int i = 0; i < n; ++i, ++row)
    rgb_row(src[0][row], src[1][row], src[2][row], dst[i], c->output_width);
}

static inline v128_t weighted(const JSAMPLE *a, const JSAMPLE *b) {
  return wasm_i16x8_add(wasm_i16x8_mul(wasm_u16x8_load8x8(a), wasm_i16x8_splat(3)),
                        wasm_u16x8_load8x8(b));
}

/* Preserve the distinct rounding biases of the two output samples. */
static void fancy_420(j_decompress_ptr c, jpeg_component_info *component,
                      JSAMPARRAY src, JSAMPARRAY *rows) {
  JDIMENSION w = component->downsampled_width;
  for (int y = 0; y < 2; y++) {
    const JSAMPLE *a = src[0], *b = src[y ? 1 : -1];
    JSAMPLE *dst = (*rows)[y];
    JDIMENSION i = 1;
    int first = 3*a[0] + b[0];
    dst[0] = (4*first + 8) >> 4;
    dst[1] = (3*first + 3*a[1] + b[1] + 7) >> 4;
    for (; i + 8 < w; i += 8) {
      v128_t cur = wasm_i16x8_mul(weighted(a+i,b+i), wasm_i16x8_splat(3));
      v128_t l = wasm_i16x8_add(cur,weighted(a+i-1,b+i-1));
      v128_t r = wasm_i16x8_add(cur,weighted(a+i+1,b+i+1));
      l = wasm_u16x8_shr(wasm_i16x8_add(l,wasm_i16x8_splat(8)),4);
      r = wasm_u16x8_shr(wasm_i16x8_add(r,wasm_i16x8_splat(7)),4);
      wasm_v128_store(dst+2*i,wasm_i8x16_shuffle(l,r,0,16,2,18,4,20,6,22,8,24,10,26,12,28,14,30));
    }
    for (; i < w; ++i) {
      int cur = 3*a[i] + b[i], next = i+1 < w ? 3*a[i+1] + b[i+1] : cur;
      dst[2*i] = (3*cur + 3*a[i-1] + b[i-1] + 8) >> 4;
      dst[2*i+1] = (3*cur + next + 7) >> 4;
    }
  }
}

/* Four columns in parallel. Unsigned operations keep the low 32 bits,
 * including for non-conforming high-amplitude coefficients. */
typedef uint32_t words __attribute__((vector_size(16)));
static inline words fill32(int x) { return (words)wasm_i32x4_splat(x); }
static inline words reduce_idct(words x, int n) {
  return (words)wasm_i32x4_shr((v128_t)(x + fill32(1 << (n-1))), n);
}
static inline __attribute__((always_inline)) void inverse_1d(words v[8], int n) {
  words a = (v[2]+v[6])*4433u, b = a-v[6]*15137u, c = a+v[2]*6270u;
  words d = (v[0]+v[4]) << 13, e = (v[0]-v[4]) << 13;
  words x = v[7], y = v[5], z = v[3], w = v[1];
  words sum = (x+y+z+w)*9633u;
  words m = (x+w)*7373u, o = (y+z)*20995u;
  words p = sum-(x+z)*16069u, q = sum-(y+w)*3196u;
  words t0 = x*2446u - m + p, t1 = y*16819u - o + q;
  words t2 = z*25172u - o + p, t3 = w*12299u - m + q;
  v[0] = reduce_idct(d+c+t3,n); v[7] = reduce_idct(d+c-t3,n);
  v[1] = reduce_idct(e+b+t2,n); v[6] = reduce_idct(e+b-t2,n);
  v[2] = reduce_idct(e-b+t1,n); v[5] = reduce_idct(e-b-t1,n);
  v[3] = reduce_idct(d-c+t0,n); v[4] = reduce_idct(d-c-t0,n);
}

static inline __attribute__((always_inline)) void transpose4(const words *v, words *dst) {
  v128_t a = wasm_i32x4_shuffle(v[0],v[1],0,4,1,5);
  v128_t b = wasm_i32x4_shuffle(v[0],v[1],2,6,3,7);
  v128_t c = wasm_i32x4_shuffle(v[2],v[3],0,4,1,5);
  v128_t d = wasm_i32x4_shuffle(v[2],v[3],2,6,3,7);
  dst[0] = (words)wasm_i32x4_shuffle(a,c,0,1,4,5);
  dst[1] = (words)wasm_i32x4_shuffle(a,c,2,3,6,7);
  dst[2] = (words)wasm_i32x4_shuffle(b,d,0,1,4,5);
  dst[3] = (words)wasm_i32x4_shuffle(b,d,2,3,6,7);
}

static inline __attribute__((always_inline)) void vertical_idct(
    const JCOEF *block, const ISLOW_MULT_TYPE *table, words v[8]) {
  words values[8], ac = fill32(0);
  for (int i = 0; i < 8; ++i) {
    values[i] = (words)wasm_i32x4_load16x4(block+8*i);
    if (i) ac |= values[i];
  }
  v[0] = values[0] * (words)wasm_v128_load(table);
  words dc = v[0] << 2;
  if (!wasm_v128_any_true(ac)) {
    for (int i = 0; i < 8; ++i) v[i] = dc;
    return;
  }
  for (int i = 1; i < 8; ++i)
    v[i] = values[i] * (words)wasm_v128_load(table+8*i);
  inverse_1d(v,11);
  v128_t zeros = wasm_i32x4_eq(ac,fill32(0));
  for (int i = 0; i < 8; ++i) v[i] = (words)wasm_v128_bitselect(dc,v[i],zeros);
}
static void islow(j_decompress_ptr ctx, jpeg_component_info *component,
                  JCOEFPTR block, JSAMPARRAY dst, JDIMENSION col) {
  words left[8], right[8], lanes[8];
  const ISLOW_MULT_TYPE *table = component->dct_table;
  vertical_idct(block,table,left);
  vertical_idct(block+4,table+4,right);
  for (int y = 0; y < 8; y += 4) {
    words lo[4], hi[4];
    transpose4(left+y,lanes);
    transpose4(right+y,lanes+4);
    inverse_1d(lanes,18);
    /* Replicate the IDCT range table, including its 10-bit wraparound. */
    for (int i = 0; i < 8; ++i) lanes[i] = ((lanes[i]+512u)&1023u)-384u;
    transpose4(lanes,lo);
    transpose4(lanes+4,hi);
    for (int i = 0; i < 4; i += 2) {
      v128_t a = wasm_i16x8_narrow_i32x4(lo[i],hi[i]);
      v128_t b = wasm_i16x8_narrow_i32x4(lo[i+1],hi[i+1]);
      v128_t pixels = wasm_u8x16_narrow_i16x8(a,b);
      wasm_v128_store64_lane(dst[y+i]+col,pixels,0);
      wasm_v128_store64_lane(dst[y+i+1]+col,pixels,1);
    }
  }
}

void jpeg_rows_simd(j_decompress_ptr c) {
  if (c->data_precision != 8 || c->master->lossless || c->dct_method != JDCT_ISLOW ||
      c->jpeg_color_space != JCS_YCbCr || c->out_color_space != JCS_RGB ||
      c->num_components != 3 || c->output_components != 3 || !c->do_fancy_upsampling ||
      c->quantize_colors || c->raw_data_out || c->CCIR601_sampling ||
      !c->cconvert || !c->upsample || !c->idct) return;
  for (int i = 0; i < 3; ++i)
    if (c->comp_info[i].DCT_scaled_size != 8 ||
        c->idct->inverse_DCT[i] != jpeg_idct_islow) return;
  for (int i = 0; i < 3; ++i) c->idct->inverse_DCT[i] = islow;
  c->cconvert->color_convert = rgb_convert;
  if (c->max_v_samp_factor == 2 && c->max_h_samp_factor == 2 &&
      c->comp_info[0].v_samp_factor == 2 && c->comp_info[0].h_samp_factor == 2 &&
      c->upsample->need_context_rows) {
    for (int i = 1; i < 3; ++i)
      if (c->comp_info[i].v_samp_factor == 1 && c->comp_info[i].h_samp_factor == 1 &&
          c->comp_info[i].downsampled_width > 2)
        ((my_upsample_ptr)c->upsample)->methods[i] = fancy_420;
  }
}
