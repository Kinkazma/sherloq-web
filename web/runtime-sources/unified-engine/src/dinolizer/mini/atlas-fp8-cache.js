import {packedReader} from './atlas-quant.js';

/* The on-disk package is still FP8. Only the graph's bound storage changes.
   Each matrix uses the same reader and conversion as the on-demand shader. */
const align = (n, k) => Math.ceil(n / k) * k;
const group = (dev, pipe, resources) => dev.createBindGroup({
  layout: pipe.getBindGroupLayout(0),
  entries: resources.map((resource, binding) => ({resource, binding}))
});
const compile = (dev, label, code) => dev.createComputePipelineAsync({
  label, layout: 'auto', compute: {module: dev.createShaderModule({label, code}), entryPoint: 'main'}
});

export async function expandWeights(dev, meta, make, checkedPart, half, expected) {
  const U = GPUBufferUsage, fields = [];
  if (meta.parts.length !== 13 || globalThis.atlasQuant !== 'fp8') throw Error('Expected the FP8 graph');
  const shader = `${half ? 'enable f16;' : ''}
    alias V=vec4f;
    @group(0) @binding(0) var<storage,read> b:array<u32>;
    @group(0) @binding(1) var<storage,read_write> dst:array<${half ? 'vec4h' : 'vec4f'}>;
    ${packedReader('fp8')}
    @compute @workgroup_size(128) fn main(@builtin(global_invocation_id) id:vec3u){
      dst[id.x]=${half ? 'vec4h(readW(id.x))' : 'readW(id.x)'};
    }`;
  
  const pipe = await compile(dev, 'Expand FP8 once', shader);
  const stripes = ["attn.qkv.qkv.weight","mlp.fc1.weight","mlp.fc2.weight"];
  const stripedShader = shader.slice(0,shader.indexOf('@compute'))+`
    @compute @workgroup_size(16,8) fn main(@builtin(global_invocation_id) id:vec3u,
        @builtin(num_workgroups) dims:vec3u){
      let i=id.y*dims.x*16u+id.x;
      let j=(id.x/16u*dims.y*8u+id.y)*16u+id.x%16u;
      dst[j]=${half?'vec4h(readW(i))':'readW(i)'};
    }`;
  const stripePipe = await compile(dev, 'Expand FP8 in stripes', stripedShader);
  let stripesDecoded=0;
  const stageBytes = Math.max(...meta.parts.map(p => p.bytes));
  const stage = dev.createBuffer({label:'FP8 upload', size:stageBytes, usage:U.STORAGE|U.COPY_DST|U.COPY_SRC});
  let weightBytes = 0, decoded = 0;
  try {
    for (const [index, part] of meta.parts.entries()) {
      const bytes = await checkedPart(part);
      const layout = [];
      let cursor = 0;
      for (const [name, s] of Object.entries(part.fields)) {
        const n = s.shape.reduce((a,b) => a*b, 1);
        const src = s.offsetBytes ?? s.offset*4;
        const size = n * (half && (s.adapter || s.quant) ? 2 : 4);
        const length = s.quant ? s.sizeBytes : n*4;
        if (!Number.isSafeInteger(src) || src%4 || src<0 || src+length>bytes.length ||
            (s.quant && (s.quant!=='fp8' || length!==n+4 || n%512 || src%256))) throw Error('Bad FP8 field '+name);
        if (half && s.adapter) {
          const at = bytes.byteOffset+src;
          const original = new Float32Array(bytes.buffer,at,n), packed = new Float16Array(bytes.buffer,at,n);
          for (let j=0;j<n;j++) packed[j]=original[j];
        }
        const offset = align(cursor,256);
        layout.push({name,src,size,offset,n,length,quant:s.quant});
        cursor = offset + size;
      }
      if (layout.filter(f=>f.quant).length !== (index===0 ? 0 : 4)) throw Error('Matrix count');
      const size = align(cursor,256);
      const buffer = make(part.file,size,U.STORAGE|U.COPY_DST);
      weightBytes += size;
      const resources = {};
      // FIFO queue order makes it safe to reuse the same staging buffer in the next block.
      dev.queue.writeBuffer(stage,0,bytes);
      const enc = dev.createCommandEncoder();
      for (const f of layout) {
        resources[f.name] = {buffer,offset:f.offset,size:f.size};
        if (!f.quant) enc.copyBufferToBuffer(stage,f.src,buffer,f.offset,f.size);
      }
      if (index>0) {
        const pass = enc.beginComputePass();

        for (const f of layout) if (f.quant) {

          const striped = stripes.includes(f.name) && true;
          const transform = striped ? stripePipe : pipe;
          pass.setPipeline(transform);
          pass.setBindGroup(0,group(dev,transform,[{buffer:stage,offset:f.src,size:f.length},resources[f.name]]));
          if(striped){
            const [k,n]=part.fields[f.name].shape;
            if(k%8 || n%64)throw Error('Partial FP8 stripe');
            pass.dispatchWorkgroups(n/64,k/8);
            stripesDecoded++;
          }else pass.dispatchWorkgroups(f.n/512);
          decoded++;
        }
        pass.end();
      }
      dev.queue.submit([enc.finish()]);
      fields.push(resources);
    }
    await dev.queue.onSubmittedWorkDone();
    if (weightBytes!==expected || decoded!==48) throw Error(`Decoded ${decoded} matrices in ${weightBytes} bytes`);
    if(stripesDecoded!==stripes.length*12)throw Error('Wrong stripe count');
    return {fields,stats:{weightBytes,decoded,stageBytes,stripesDecoded}};
  } finally {
    stage.destroy();
  }
}

// The limits belong to this benchmark manifest. Oversize inputs must never be truncated.
export function inputPlan({pixels,tiles},batch) {
  const source = align(pixels*3,4), meta = 256*Math.ceil(tiles/batch), table = 3*256*4;
  return {source,meta,table,total:source+meta+table};
}

export async function cacheInput(dev,make,input,slotSize,batch,limits,norms) {
  const sizes = inputPlan(limits,batch), U = GPUBufferUsage;
  const allocate = key => make('input-'+key,sizes[key],U.STORAGE|U.COPY_DST);
  const source = allocate('source'), meta = allocate('meta'), table = allocate('table');
  // Upload the exact CPU Float32 normalization table. No new arithmetic on scores or pixels.
  const values = new Float32Array(768);
  norms.forEach((v,i)=>values.set(v,i*256));
  dev.queue.writeBuffer(table,0,values);
  const shader = `
    @group(0) @binding(0) var<storage,read> rgb:array<u32>;
    @group(0) @binding(1) var<storage,read> spec:array<u32>;
    @group(0) @binding(2) var<storage,read> lut:array<f32>;
    @group(0) @binding(3) var<storage,read_write> patches:array<f32>;
    @compute @workgroup_size(64) fn main(@builtin(global_invocation_id) id:vec3u){
      let i=id.x;
      let p=i/588u;
      let c=(i/196u)%3u;
      let x=(p%36u)*14u+i%14u;
      let y=(p/36u)*14u+(i/14u)%14u;
      let j=(spec[1u+id.z]+y*spec[0]+x)*3u+c;
      let v=(rgb[j/4u]>>((j%4u)*8u))&255u;
      patches[id.z*${slotSize}u+i]=lut[c*256u+v];
    }`;
  const pipe = await compile(dev,'Gather RGB patches',shader);
  const groups = Array.from({length:sizes.meta/256},(_,i)=>group(dev,pipe,[
    {buffer:source},{buffer:meta,offset:i*256,size:(1+batch)*4},{buffer:table},input
  ]));
  const spec = new Uint32Array(sizes.meta/4), tail = new Uint8Array(4);
  let current = 0;
  return {
    upload({rgb,width,X,Y}) {
      const total = X.length*Y.length;
      if (total>limits.tiles || rgb.byteLength>sizes.source) throw Error('FP8 input exceeds study limits');
      const full = rgb.byteLength - rgb.byteLength%4;
      dev.queue.writeBuffer(source,0,rgb,0,full);
      if (full<rgb.byteLength) {
        tail.fill(0);
        tail.set(rgb.subarray(full));
        dev.queue.writeBuffer(source,full,tail);
      }
      let i=0;
      for (const x of X) for (const y of Y) {
        const base=64*Math.floor(i/batch);
        spec[base]=width;
        spec[base+1+i%batch]=width*y+x;
        i++;
      }
      const words=64*Math.floor((total-1)/batch)+2+(total-1)%batch;
      dev.queue.writeBuffer(meta,0,spec,0,words);
      current=0;
      return {rgbBytes:align(rgb.byteLength,4),originBytes:words*4,writes:2+Number(full<rgb.byteLength),
              inputStorage:sizes.total};
    },
    gather(pass,count) {
      pass.setPipeline(pipe);
      pass.setBindGroup(0,groups[current++]);
      pass.dispatchWorkgroups(1296*588/64,1,count);
    }
  };
}
