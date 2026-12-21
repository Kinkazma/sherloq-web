// Compare the import path and a second client load of the same encoded source.
// These are probes of the product, not independent decoder references.
import {sha} from './inputs.mjs';

export async function signatures(rgba,width,height) {
  const count=width*height;
  if(!Number.isSafeInteger(count)||count<=0||count>300000||rgba.length!==count*4)
    throw Error('Unexpected survey dimensions');
  const prefix=new TextEncoder().encode(width+'x'+height+' rgba8\n');
  const block=new Uint8Array(prefix.length+rgba.length);
  block.set(prefix);block.set(rgba,prefix.length);
  const bins=Array(1024).fill(0),sums=Array(1024),distinct=new Set();
  const low=new Uint8Array(3*count);
  for(let i=0,k=0;i<rgba.length;i+=4){
    const r=rgba[i],g=rgba[i+1],b=rgba[i+2];
    if(rgba[i+3]!==255)throw Error('Non-opaque control');
    const y=(9798*r+19235*g+3735*b+16384)>>15;
    bins[r]++;bins[256+g]++;bins[512+b]++;bins[768+y]++;
    distinct.add((r<<16)+(g<<8)+b);
    const bit=255*(y&1);
    low[k++]=bit;low[k++]=bit;low[k++]=bit;
  }
  for(let i=0;i<1024;i++)sums[i]=bins[i]+(i%256?sums[i-1]:0);
  return {pixelSha256:await sha(block),lowBit:await sha(low),
    histogram:await sha(new TextEncoder().encode(JSON.stringify([bins,sums,distinct.size])))};
}

async function canvasSamples(source,width,height,none) {
  let bitmap,canvas;
  try {
    bitmap=none?await createImageBitmap(source,{colorSpaceConversion:'none'}):await createImageBitmap(source);
    if(bitmap.width!==width||bitmap.height!==height)throw Error('Shape');
    canvas=new OffscreenCanvas(width,height);
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    ctx.drawImage(bitmap,0,0);
    return ctx.getImageData(0,0,width,height).data;
  } finally {
    bitmap?.close();
    if(canvas)canvas.width=canvas.height=1;
  }
}

async function clientSamples(source,width,height,inputSha256,open) {
  const client=await open({batchModelReuse:false});
  try {
    const id='survey-'+crypto.randomUUID();
    await client.load({id,blob:source});
    const {surface,sha256}=client.source;
    if(sha256!==inputSha256||surface.width!==width||surface.height!==height)throw Error('Source');
    const rgba=new Uint8Array(4*width*height);
    for(let y=0,d=0;y<height;y+=32){
      const h=Math.min(32,height-y);
      const frame=await client.readWindow(surface,{x:0,y,width,height:h});
      if(frame.width!==width||frame.height!==h||frame.data.length!==3*width*h)throw Error('Window');
      for(let i=0;i<frame.data.length;i+=3){
        rgba[d++]=frame.data[i];rgba[d++]=frame.data[i+1];rgba[d++]=frame.data[i+2];rgba[d++]=255;
      }
    }
    return rgba;
  } finally {
    if(await client.dispose()===false)throw Error('Survey client cleanup failed');
  }
}

export function disagreement(a,b){
  if(a.length!==b.length||a.length%4)throw Error('Different dimensions');
  let changed=0,l1=0,maxAbs=0;
  for(let i=0;i<a.length;i+=4){
    let different=false;
    for(let j=0;j<3;j++){
      const delta=Math.abs(a[i+j]-b[i+j]);
      l1+=delta;
      if(delta){different=true;maxAbs=Math.max(maxAbs,delta);}
    }
    if(different)changed++;
  }
  return {changed,l1,maxAbs};
}

async function observe(source,w,h,inputSha256,open){
  const client=await clientSamples(source,w,h,inputSha256,open);
  const result={schema:'sherloq.photo-probe/1',inputSha256,client:await signatures(client,w,h),
    independentLoad:true,clientDisposed:true};
  for(const name of ['default','none']) {
    try {
      const px=await canvasSamples(source,w,h,name==='none');
      result[name]={...await signatures(px,w,h),clientDifference:disagreement(client,px)};
    } catch {result[name]=null;}
  }
  return {result,client};
}

export async function survey(source,row,inputSha256,open){
  const [w,h]=row.native;
  if(!row.nativeControl||w*h>300000||row.inputHashes[0]!==inputSha256)
    throw Error('Unbound photo survey');
  const {result,client}=await observe(source,w,h,inputSha256,open);
  if(inputSha256==='c2dd0de7c538df8d111e479619b129464d0269d0ae5fd18ca91d33a7fdfea95c'){
    // One pre-registered APP2 segment, same compressed scan. Memory only.
    const alt=new File([source.slice(0,20),source.slice(598)],'control.jpg',
      {type:'image/jpeg',lastModified:0});
    const hash=await sha(await alt.arrayBuffer());
    if(hash!=='8c4a6eb16833e3f63dccf2199a0501507d77a4c47e795ee3935179415ca51cd8')
      throw Error('Control bytes changed');
    const second=await observe(alt,w,h,hash,open);
    result.withoutICC=second.result;
    result.clientProfileDifference=disagreement(client,second.client);
  }
  return result;
}
