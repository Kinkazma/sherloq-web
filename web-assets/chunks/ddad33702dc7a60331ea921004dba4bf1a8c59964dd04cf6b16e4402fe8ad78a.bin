import {resize,sourceRows} from './resize.mjs';

export async function decode(ctx,features){
  const {gpu,stores,rows}=ctx;
  const {h,w}=features[0];
  const loc=await stores.create(h,w,2),conf=await stores.create(h,w),activation=await stores.create(h,w);
  for(let top=0;top<h;){
    const batch=await rows(w*64,{copies:38,halo:4});
    const end=Math.min(h,top+batch),n=end-top;
    const inputs=[],tops=[];
    for(const [i,src] of features.entries()){
      const {first,count}=i?sourceRows(src.h,h,top,end):{first:top,count:n};
      inputs.push(await src.upload(gpu,first,count,false,i));
      tops.push(first);
    }
    for(const [field,out] of [['localization',loc],['confidence',conf]]){
      let logits;
      for(let b=0;b<8;b++){
        const levels=await gpu.run(`project.${field}.${b}`,...inputs);
        const resized=await resize(gpu,levels,features,tops,w,h,top,n,64);
        gpu.drop(...levels.slice(1));
        const args=[levels[0],...resized];
        if(logits)args.push(logits);
        const [next,channel]=await gpu.run(`readout.${field}.${b}`,...args);
        gpu.drop(...args);
        logits=next;
        if(field==='localization'&&b===5){
          await gpu.read(channel,a=>{
            if(a.length!==n*w)throw Error('Invalid V3 channel 333');
            ctx.fields.channel333.append(a,top*w);
            ctx.proof.channel333Values=(ctx.proof.channel333Values??0)+a.length;
            return activation.write(top,a);
          });
          gpu.drop(channel);
        }
      }
      await gpu.read(logits,a=>out.write(top,a));
      gpu.drop(logits);
    }
    gpu.drop(...inputs);
    ctx.progress('decoder',0,end,h);
    top=end;
  }
  if(ctx.proof.channel333Values!==w*h)throw Error('Incomplete V3 channel 333');
  return {loc,conf,activation};
}

export async function nativeStrip(ctx,src,w,h,y,n){
  const {first,count}=sourceRows(src.h,h,y,y+n);
  const input=await src.upload(ctx.gpu,first,count,false,src.c);
  const [out]=await resize(ctx.gpu,[input],[src],[first],w,h,y,n,src.c);
  ctx.gpu.drop(input);
  return out;
}
