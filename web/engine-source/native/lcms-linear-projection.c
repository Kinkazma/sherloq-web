/* Bounded color projector: the already-qualified exported LCMS linear input,
 * actual matrix/offset and complete sRGB output LUT. No ICC synthesis, input
 * quantization or pow per pixel. Source uint16 samples are read-only.
 * Requires the complete JS model validator before use.
 */
#include <stdint.h>
#include <math.h>
#ifdef __wasm_simd128__
#include <wasm_simd128.h>
#endif

static uint8_t output8(const float *m, uint32_t encoded, float v) {
    if (v < 0.0f) v=0.0f;
    if (v > 1.0f) v=1.0f;
    const float x=v*65535.0f;
    const uint32_t j=(uint32_t)x, next=j<65535 ? j+1 : 65535;
    const float a=m[encoded+j], delta=m[encoded+next]-a;
    const float y=a+delta*(x-(float)j);
    /* JS/GPU model rounds the product to float32 before its final +.5.
     * Keep that product, then perform the JS addition exactly in double. */
    const float product=y*65535.0f;
    const double rounded=(double)product+0.5;
    const uint32_t word=rounded<0.0 ? 0 : rounded>65535.0 ? 65535 : (uint32_t)rounded;
    return (uint8_t)((word*65281u+8388608u)>>24u);
}

void lcms_linear_rgb8_scalar(const float *m, const uint16_t *input,
                             uint8_t *output, uint32_t pixels) {
    const uint32_t at=(uint32_t)m[29], stride=(uint32_t)m[3], encoded=(uint32_t)m[31];
    const float *rTrc=m+at, *gTrc=rTrc+stride, *bTrc=gTrc+stride;
    for (uint32_t i=0; i<pixels; i++) {
        const float r=rTrc[input[3*i]], g=gTrc[input[3*i+1]], b=bTrc[input[3*i+2]];
        for (uint32_t c=0; c<3; c++) {
            const uint32_t k=5+3*c;
            const float p0=m[k]*r, p1=m[k+1]*g, p2=m[k+2]*b;
            const float sum01=p0+p1, sum012=sum01+p2, v=sum012-m[26+c];
            output[3*i+c]=output8(m,encoded,v);
        }
    }
}

#ifdef __wasm_simd128__
#include <string.h>
#define CELLS 4096
typedef struct { float cut[CELLS+1]; uint8_t base[CELLS+1]; } quantizer;
typedef union {float f;uint32_t u;} bits;

// The validated LCMS curve is used verbatim. Check monotonicity even
// between adjacent knots and fall back for an unfamiliar output curve.
static int prepare(quantizer *q,const float *m,uint32_t encoded) {
    const float *curve=m+encoded;
    if (curve[0]!=0.0f || curve[65535]!=1.0f) return 0;
    for(uint32_t j=1;j<=65535;j++){
        const float a=curve[j-1], b=curve[j];
        if(!(a<=b) || a+(b-a)!=b)return 0;
    }
    uint32_t last=output8(m,encoded,0.0f);
    for(uint32_t k=0;k<CELLS;k++){
        bits lo={.f=(float)k/CELLS},hi={.f=(float)(k+1)/CELLS};
        const uint32_t out=output8(m,encoded,hi.f);
        if(out-last>1)return 0;
        q->base[k]=last;
        if(last==out)q->cut[k]=2.0f;
        else {
            // Search the exact finite nonnegative float32 codes of the
            // validated interval, retaining the first qualifying code.
            while(hi.u-lo.u>1){
                bits mid={.u=lo.u+((hi.u-lo.u)>>1)};
                if(output8(m,encoded,mid.f)==last)lo=mid;
                else hi=mid;
            }
            q->cut[k]=hi.f;
        }
        last=out;
    }
    q->cut[CELLS]=2.0f;q->base[CELLS]=255;
    return 1;
}

static inline uint8_t lookup(const quantizer *q,float v,uint32_t j){
    return q->base[j]+(uint8_t)(v>=q->cut[j]);
}

// Clamp and multiply by a power of two using the same float32 lanes.
// The last entry covers one and every clipped highlight.
static inline void store4(const quantizer *q, v128_t v, uint8_t *out) {
    const v128_t bounded=wasm_f32x4_pmin(wasm_f32x4_splat(1.0f),wasm_f32x4_pmax(wasm_f32x4_splat(0.0f),v));
    const v128_t index=wasm_i32x4_trunc_sat_f32x4(wasm_f32x4_mul(bounded,wasm_f32x4_splat(CELLS)));
    out[0]=lookup(q,wasm_f32x4_extract_lane(bounded,0),wasm_i32x4_extract_lane(index,0));
    out[3]=lookup(q,wasm_f32x4_extract_lane(bounded,1),wasm_i32x4_extract_lane(index,1));
    out[6]=lookup(q,wasm_f32x4_extract_lane(bounded,2),wasm_i32x4_extract_lane(index,2));
    out[9]=lookup(q,wasm_f32x4_extract_lane(bounded,3),wasm_i32x4_extract_lane(index,3));
}


// Compare the entire output curve before reusing a table. This owner
// and its scratch live in the existing nonshared projection instance.
static const quantizer *table(const float *m,uint32_t encoded){
    static quantizer q;
    static float previous[65536];
    static int ready;
    const float *curve=m+encoded;
    if(!ready||memcmp(curve,previous,sizeof(previous))){
        ready=prepare(&q,m,encoded);
        if(ready)memcpy(previous,curve,sizeof(previous));
    }
    return ready ? &q : 0;
}

void lcms_linear_rgb8_simd(const float *m, const uint16_t *input,
                           uint8_t *output, uint32_t pixels) {
    const uint32_t at=(uint32_t)m[29], stride=(uint32_t)m[3], encoded=(uint32_t)m[31];
    const quantizer *q=pixels>=32768 ? table(m,encoded) : 0;
    const float *rt=m+at, *gt=rt+stride, *bt=gt+stride;
    v128_t matrix[9], offset[3];
    for (uint32_t k=0;k<9;k++) matrix[k]=wasm_f32x4_splat(m[5+k]);
    for (uint32_t c=0;c<3;c++) offset[c]=wasm_f32x4_splat(m[26+c]);
    uint32_t i=0;
    for (;i+4<=pixels;i+=4) {
        const uint16_t *p=input+3*i;
        const v128_t r=wasm_f32x4_make(rt[p[0]],rt[p[3]],rt[p[6]],rt[p[9]]);
        const v128_t g=wasm_f32x4_make(gt[p[1]],gt[p[4]],gt[p[7]],gt[p[10]]);
        const v128_t b=wasm_f32x4_make(bt[p[2]],bt[p[5]],bt[p[8]],bt[p[11]]);
        for (uint32_t c=0;c<3;c++) {
            const uint32_t k=3*c;
            const v128_t p0=wasm_f32x4_mul(matrix[k],r), p1=wasm_f32x4_mul(matrix[k+1],g), p2=wasm_f32x4_mul(matrix[k+2],b);
            const v128_t v=wasm_f32x4_sub(wasm_f32x4_add(wasm_f32x4_add(p0,p1),p2),offset[c]);
            if (q) store4(q,v,output+3*i+c);
            else {
                output[3*i+c]=output8(m,encoded,wasm_f32x4_extract_lane(v,0));
                output[3*(i+1)+c]=output8(m,encoded,wasm_f32x4_extract_lane(v,1));
                output[3*(i+2)+c]=output8(m,encoded,wasm_f32x4_extract_lane(v,2));
                output[3*(i+3)+c]=output8(m,encoded,wasm_f32x4_extract_lane(v,3));
            }
        }
    }
    if (i<pixels) lcms_linear_rgb8_scalar(m,input+3*i,output+3*i,pixels-i);
}
#endif
