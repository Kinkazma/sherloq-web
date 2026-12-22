import {createSHA256} from '../../unified-engine/vendor/hash-wasm/hashes.js';
import {attentionStrip} from './strip.mjs';
import {replayRows,stripRows} from './residency.mjs';

// Patch stride 4 with 7x7 weights, then stride 2 with 3x3 weights. Starting
// one stride early supplies the real left/top halo without changing phase.
export async function embed(ctx,stage,noise,source){
  const {gpu,stores,signal,rows,proof}=ctx;
  const {stage:i,heads}=stage;
  const first=i===1,step=first?4:2;
  const h=Math.ceil(source.h/step),w=Math.ceil(source.w/step),c=heads*64;
  const out=await stores.create(h,w,c);
  const digest=first&&!noise?await createSHA256():null;
  digest?.init();
  for(let top=0;top<h;){
    const batch=await rows(out.stride,{copies:20,halo:1});
    const base=Math.max(0,top-1),end=Math.min(h,top+batch);
    const y=base*step,n=Math.min(source.h,end*step)-y;
    let input,borrow;
    try{
      if(!first)input=await source.upload(gpu,y,n);
      else if(noise){
        borrow=await source.data.readRows(y,n,{signal});
        if(borrow.data.some(v=>!Number.isFinite(v)))throw Error('Invalid V3 residual input');
        input=await gpu.upload([1,1,n,source.w],a=>a.set(borrow.data),0);
      }else{
        const rgb=await source.surface.readWindow({x:0,y,width:source.w,height:n},{signal});
        try{
          const data=rgb.pixels.data,count=n*source.w;
          if(!(data instanceof Uint8Array)||data.length!==3*count)throw Error('Invalid RGB8 strip');
          digest.update(data.subarray((top-base)*step*source.w*3));
          input=await gpu.upload([1,3,n,source.w],a=>{
            for(let p=0;p<count;p++){
              a[p]=data[3*p]/256;
              a[count+p]=data[3*p+1]/256;
              a[2*count+p]=data[3*p+2]/256;
            }
          },0);
        }finally{await rgb.release();}
      }
      const [result,returned]=await gpu.run(`patch.${i}.${noise}`,input);
      gpu.drop(input);
      if(first&&noise){
        const data=borrow.data,original=new Uint32Array(data.buffer,data.byteOffset,data.length);
        if(returned.size!==data.length)throw Error('Invalid residual shape');
        await gpu.read(returned,a=>{
          const words=new Uint32Array(a.buffer,a.byteOffset,a.length);
          for(let j=0;j<words.length;j++)if(words[j]!==original[j])throw Error('V3 residual bits changed');
        });
        proof.checkedPixels+=(end-top)*step*source.w-Math.max(0,end*step-source.h)*source.w;
        gpu.drop(returned);
      }
      if(result.size!==(end-base)*out.stride)throw Error('Unexpected patch geometry');
      await gpu.read(result,a=>out.write(top,a),(top-base)*out.stride);
      gpu.drop(result);
    }finally{borrow?.release();}
    top=end;
    ctx.progress('projection',i+'.'+noise,top,h);
  }
  if(digest)proof.rgb8Sha256=digest.digest('hex');
  await ctx.validate();
  return out;
}

// The strided convolutions for K/V have NO padding. Complete blocks only,
// including at the true bottom/right edges. K and V stay on the GPU and
// every query sees every key in the same global order.
export async function keys(ctx,tag,bank,stage){
  const {gpu,rows}=ctx;
  const step=2**(4-stage.stage),depth=stage.stage===1?48:64;
  const dims=[1,stage.heads,stage.keys,depth];
  const all=[gpu.tensor(dims),gpu.tensor(dims)];
  const h=bank.h-bank.h%step;
  gpu.pool.begin();
  let pos=0;
  for(let y=0;y<h;){
    const batch=await rows(bank.stride,{copies:16,alignment:step,keys:true});
    const n=Math.min(batch,h-y),count=n/step*Math.floor(bank.w/step);
    const strip=await bank.upload(gpu,y,n);
    const kv=await gpu.run('kv.'+tag,strip);
    gpu.drop(strip);
    const cmd=gpu.device.createCommandEncoder();
    for(let j=0;j<2;j++){
      if(kv[j].size!==count*stage.heads*depth)throw Error('Invalid V3 key count');
      for(let head=0;head<stage.heads;head++){
        cmd.copyBufferToBuffer(kv[j].gpuBuffer,head*count*depth*4,
          all[j].gpuBuffer,(head*stage.keys+pos)*depth*4,count*depth*4);
      }
    }
    await gpu.submit(cmd);
    gpu.drop(...kv);
    pos+=count;
    y+=n;
    ctx.progress('keys',tag,y,h);
  }
  if(pos!==stage.keys)throw Error('Incomplete global attention bank');
  gpu.pool.trim();
  return all;
}

// In-place commits overwrite earlier source rows. Before the first one,
// preserve just K/V, not the entire feature bank. One read per head keeps
// the transient copy small even when a stage has many heads.
async function checkpoint(ctx,kv){
  const {gpu,stores}=ctx;
  const [,heads,n,depth]=kv[0].dims;
  const count=n*depth;
  const copy=await stores.create(2*heads*n,depth);
  for(let b=0;b<2;b++)for(let i=0;i<heads;i++){
    await stores.room(count*4);
    await gpu.read(kv[b],a=>copy.write((b*heads+i)*n,a),i*count,count);
  }
  await ctx.validate();
  ctx.proof.keyBackupBytes=(ctx.proof.keyBackupBytes??0)+copy.data.byteLength;
  return copy;
}

async function restore(ctx,copy,stage){
  const {heads,keys}=stage;
  const dims=[1,heads,keys,copy.w];
  const load=i=>ctx.gpu.upload(dims,a=>copy.read(i*heads*keys,a));
  return [await load(0),await load(1)];
}

export async function block(ctx,tag,bank,stage){
  const {h,stride}=bank;
  const state={top:0,written:0};
  ctx.committedRows=0;
  let kv,owner,backup;
  try{
    while(state.top<h){
      await ctx.unit('block-'+tag,state.top,async loss=>{
        if(owner!==ctx.gpu){
          kv=backup?await restore(ctx,backup,stage):await keys(ctx,tag,bank,stage);
          owner=ctx.gpu;
        }
        const batch=await ctx.rows(stride,{copies:42,halo:2});
        const limit=replayRows(batch,bank.w,state.top,loss);
        const end=state.top+stripRows(h-state.top,bank.w,limit);
        if(limit<Math.min(batch,h-state.top))ctx.proof.replayCheckpoints=(ctx.proof.replayCheckpoints??0)+1;
        // If the whole block fits, its complete input remains available
        // until the single commit. No recovery copy is needed.
        const saved=backup??(end<h?await checkpoint(ctx,kv):undefined);
        if(end<h)ctx.gpu.pool.begin();
        await attentionStrip(ctx,tag,bank,stage,kv,state,end);
        ctx.committedRows=state.written;
        backup=saved;
      });
    }
    if(state.written!==h)throw Error('Incomplete MLP');
    ctx.gpu.drop(...kv);
    ctx.proof.blocks++;
  }finally{
    ctx.gpu.pool.end();
    // Keep the last published row count until an exception has been
    // recorded. A subsequent block initializes its own counter.
    if(state.written===h)ctx.committedRows=0;
    state.carry?.release();
    await backup?.release();
  }
}
