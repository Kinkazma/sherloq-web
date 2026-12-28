import "../../runtime-context.js?v=0.33.3";
import {resolveNativeGpuBackend} from './gpu-native-boundary.js';
import {retireCompositeOwners} from './composite-owner-release.js';
import {noisesnifferOwnerRetirement} from './noisesniffer-owner-retirement.js';
import {EngineError,requireValue,controlCheckpoint,checkAbort} from './errors.js';
import {WaveletStripPool} from './wavelet-strip-pool.js';
import {noisesnifferStreamMath,noisesnifferStreamHeapBytes} from './noisesniffer-stream-math.js';
import {createSegmentedBytes} from './segmented-bytes.js';
import {createFloatPlane} from './segmented-float-plane.js';
import {noisesnifferGpuBaseService} from './noisesniffer-gpu.js';
import {noisesnifferGpuDctService} from './noisesniffer-dct-gpu.js';
const reflect=(i,n)=>{while(i<0||i>=n)i=i<0?-i:2*n-i-2;return i;};
export async function segmentedNoisesnifferStatistics(image,w,{budget,signal,onProgress,storage='auto',profile={},blockPixels=32768,reserveAfter=0,backend='auto'}={}){
 const {width,height}=image.surface.descriptor,cols=width-w+1,rows=height-w+1;
 requireValue([3,5,7,8].includes(w)&&cols>0&&rows>0&&Number.isSafeInteger(cols*rows)&&cols*rows<=0xffffffff,'Invalid Noisesniffer dimensions.');
 requireValue(Number.isSafeInteger(blockPixels)&&blockPixels>0&&blockPixels<=32768,'Invalid Noisesniffer strip size.');
 const canPair=w!==8&&(backend==='webgpu'||backend==='auto'&&width*height>=262144);
 const selected=canPair&&(await resolveNativeGpuBackend('auto',signal))==='cpu'?'cpu':backend;
 const room=budget.limit-budget.retained-budget.active,heap=Math.max(12*1024**2,noisesnifferStreamHeapBytes()),perPixel=96+8*w*w;
 const stripRows=Math.min(rows,Math.max(1,Math.floor(Math.min(blockPixels,(room-heap-8*1024**2)/perPixel)/width))),pixels=cols*stripRows,haloBytes=width*((w-1)*6+4),workspace=heap+haloBytes+pixels*perPixel;
 const fftWorkspace=w===8?heap+256*256*112:0;
 if(workspace>room||fftWorkspace>room)throw new EngineError('MEMORY_LIMIT','One complete Noisesniffer strip and its DCT footprint must fit.');
 const allowance=budget.reserve(Math.max(workspace,fftWorkspace,reserveAfter)),owned=[];
 const options={budget,signal,chunkBytes:Math.max(8192,blockPixels*8),temporarySession:image.session,getTemporarySession:image.ensureTemporarySession,storage:storage==='auto'&&(image.session||image.ensureTemporarySession)&&37*cols*rows>room-Math.max(workspace,fftWorkspace,reserveAfter)?'temporary':storage};
 let failed=false,primary;let pool,math,valid,means,variance,validCount=0;const gpu=noisesnifferGpuBaseService(budget,{backend:selected}),dct=noisesnifferGpuDctService(budget,{backend:selected,expectedPixels:width*height}),gpuBases=new Map(),gpuDcts=new Map();
 const progress=(phase,completed,total)=>onProgress?.({phase,completed,total});
 try{
  valid=await createSegmentedBytes(cols*rows,options);owned.push(valid);means=await createFloatPlane(cols*3,rows,options);owned.push(means);variance=await createFloatPlane(cols,rows*3,{...options,ArrayType:Float32Array});owned.push(variance);
  math=await noisesnifferStreamMath();const extrema=[255,255,255,0,0,0];
  for(let y=0;y<height;y+=stripRows){await controlCheckpoint(signal);const part=await image.surface.readWindow({x:0,y,width,height:Math.min(stripRows,height-y)},{signal});try{for(let i=0;i<part.pixels.data.length;i++){const c=i%3,v=part.pixels.data[i];extrema[c]=Math.min(extrema[c],v);extrema[c+3]=Math.max(extrema[c+3],v);}}finally{part.release();}progress('noisesniffer-extrema',Math.min(height,y+stripRows),height);}
  const inflight=new Map();let gpuPairedStrips=0,highestStrip=-1;
  const optionalGpu=canPair&&selected!=='cpu';
  let pairOpen=optionalGpu&&w===3&&blockPixels===32768&&width<=blockPixels&&
   (backend==='webgpu'||width*height>=262144&&pixels>=4096);
  const publishPair=(index,owner,map)=>{
   let users=2;
   for(let j=0;j<2;j++){
    const offset=j*pixels;let live=true;
    const release=()=>{if(live){live=false;if(--users===0)return owner.release();}};
    if(map===gpuDcts)map.set(index+j,{variance:owner.variance,pairStride:2*pixels,pairOffset:offset,release});
    else map.set(index+j,{validFlags:owner.validFlags.subarray(offset,offset+pixels),
     means:owner.means.subarray(3*offset,3*(offset+pixels)),release});
   }
  };
  const pair=async(index,h)=>{
   const part=await image.surface.readWindow({x:0,y:index*stripRows,width,height:h},{signal});
   try{
    const transformed=await dct.run(part.pixels.data,width,h,w,{signal});
    if(!transformed){pairOpen=false;return;}
    publishPair(index,transformed,gpuDcts);
    const base=await gpu.base(part.pixels.data,width,h,w,{signal,extrema});
    if(!base){pairOpen=false;return;}
    publishPair(index,base,gpuBases);gpuPairedStrips+=2;
   }finally{part.release();}
  };
  function preparePair(i){
   const index=i-i%2,pending=inflight.get(index);if(pending)return pending;
   if(!pairOpen||i<=highestStrip)return;
   highestStrip=i;
   if(i%2||gpuDcts.has(i)||gpuBases.has(i)||(index+2)*stripRows>rows)return;
   if(budget.recovering||budget.isBackingUnderPressure?.('gpu')||budget.isBackingUnderPressure?.('array-buffer'))return;
   const h=2*stripRows+w-1,upload=4*Math.ceil(width*h*3/4);
   // Peak base workspace plus retained variance, RGB and upload copies.
   // Each provider still enforces its own budget and device limits.
   if(budget.limit-budget.total()<180*2*pixels+3*upload+65536)return;
   const job=pair(index,h).finally(()=>inflight.delete(index));
   inflight.set(index,job);return job;
  }
  pool=new WaveletStripPool(budget,{...profile,workerHeapBytes:12*1024**2+haloBytes,workerPixelBytes:perPixel,workerURL:new URL('./noisesniffer-strip-worker.js',import.meta.url),workerFactory:globalThis.Worker?()=>new Worker(new URL('./noisesniffer-strip-worker.js',import.meta.url),{type:'module'}):null});let done=0;
  await pool.run({count:Math.ceil(rows/stripRows),pixels,key:`noisesniffer/${w}/${width}/${stripRows}`,signal,prepareBytes:width*(stripRows+w)*3,
   preparedResult:optionalGpu?
    job=>job.op==='precomputed'?{}:undefined:undefined,
   prepare:async i=>{
    const pending=preparePair(i);if(pending)await pending;
    if(gpuDcts.has(i)&&gpuBases.has(i))return {op:'precomputed'};
    const y=i*stripRows,h=Math.min(stripRows,rows-y)+w-1;
    const part=await image.surface.readWindow({x:0,y,width,height:h},{signal});
    try{
     const transformed=gpuDcts.get(i)??await dct.run(part.pixels.data,width,h,w,{signal});
     if(transformed)gpuDcts.set(i,transformed);
     const base=gpuBases.get(i)??await gpu.base(part.pixels.data,width,h,w,{signal,extrema});
     if(base)gpuBases.set(i,base);
     if(transformed&&base)return {op:'precomputed'};
     return {op:transformed?'base':base?'dct':'blocks',rgb:part.pixels.data,width,height:h,w,extrema};
    }finally{part.release();}
   },
   local:j=>j.op==='precomputed'?{}:j.op==='base'?math.base(j.rgb,j.width,j.height,j.w,j.extrema):j.op==='dct'?math.dct(j.rgb,j.width,j.height,j.w):math.blocks(j.rgb,j.width,j.height,j.w,j.extrema),
   consume:async(r,i)=>{checkAbort(signal);let failed=false,primary;const base=gpuBases.get(i),transformed=gpuDcts.get(i);try{const y=i*stripRows,h=Math.min(stripRows,rows-y),v=base?.validFlags??r.valid,m=base?.means??r.means,values=transformed?.variance??r.variance,stride=transformed?.pairStride??(h*cols),offset=transformed?.pairOffset??0;await valid.write(v,y*cols);for(const value of v)validCount+=value;if(m)await means.write(m,0,y,cols*3,h,{signal});for(let c=0;c<3;c++)await variance.write(values.subarray(c*stride+offset,c*stride+offset+h*cols),0,c*rows+y,cols,h,{signal});done+=h;progress('noisesniffer-dct',done,rows);}catch(error){failed=true;primary=error;throw error;}finally{try{await retireCompositeOwners([()=>transformed?.release(),()=>base?.release()],failed?{primary}:{});}finally{gpuDcts.delete(i);gpuBases.delete(i);}}}
  });
  if(w===8){
   pool.workerHeapBytes=12*1024**2;pool.workerPixelBytes=112;
   const dw=math.optimal(Math.min(249,width)+7),dh=math.optimal(Math.min(249,height)+7),bw=Math.min(dw-7,width),bh=Math.min(dh-7,height),nx=Math.ceil(width/bw),ny=Math.ceil(height/bh);done=0;
   // Tile grid and FFT dimensions belong to the FULL image, including borders
   // outside the cropped valid means. Independent strip filter2D is not equal.
   await pool.run({count:nx*ny,pixels:256*256,key:`noisesniffer/mean8/${dw}/${dh}`,signal,prepareBytes:(256*256+256)*3,
    prepare:async i=>{const x=i%nx*bw,y=Math.floor(i/nx)*bh,tw=Math.min(bw,width-x),th=Math.min(bh,height-y),xs=Array.from({length:tw+7},(_,k)=>reflect(x+k-4,width)),ys=Array.from({length:th+7},(_,k)=>reflect(y+k-4,height)),left=Math.min(...xs),top=Math.min(...ys),rw=Math.max(...xs)-left+1,rh=Math.max(...ys)-top+1,part=await image.surface.readWindow({x:left,y:top,width:rw,height:rh},{signal});try{const rgb=new Uint8Array((tw+7)*(th+7)*3);for(let yy=0;yy<th+7;yy++)for(let xx=0;xx<tw+7;xx++){const at=((ys[yy]-top)*rw+xs[xx]-left)*3;rgb.set(part.pixels.data.subarray(at,at+3),(yy*(tw+7)+xx)*3);}return {op:'mean8',rgb,width:tw,height:th,dftWidth:dw,dftHeight:dh,blockHeight:bh};}finally{part.release();}},
    local:j=>math.mean8(j.rgb,j.width,j.height,j.dftWidth,j.dftHeight,j.blockHeight),
    consume:async(r,i)=>{checkAbort(signal);const x=i%nx*bw,y=Math.floor(i/nx)*bh,tw=Math.min(bw,width-x),th=Math.min(bh,height-y),left=Math.max(x,4),top=Math.max(y,4),right=Math.min(x+tw,cols+4),bottom=Math.min(y+th,rows+4);if(left<right&&top<bottom){const values=new Float64Array((right-left)*(bottom-top)*3);for(let yy=top;yy<bottom;yy++)values.set(r.means.subarray(((yy-y)*tw+left-x)*3,((yy-y)*tw+right-x)*3),(yy-top)*(right-left)*3);await means.write(values,(left-4)*3,top-4,(right-left)*3,bottom-top,{signal});}progress('noisesniffer-means-fft',++done,nx*ny);}
   });
  }
  return {width:cols,height:rows,blockSize:w,requestedBackend:backend,validCount,valid,means,variance,extrema,metrics:{...pool.metrics(),stripRows,gpuPairedStrips,...gpu.metrics(),...dct.metrics(),backend:dct.metrics().gpuDctCalls?'webgpu-native-DCT-hi-lo-guarded':gpu.metrics().backend},dispose:noisesnifferOwnerRetirement(owned.map(store=>()=>store.dispose()))};
 }catch(error){failed=true;primary=error;await retireCompositeOwners(owned.map(x=>()=>x.dispose()),{primary:error});throw error;}finally{pool?.clear();try{await retireCompositeOwners([()=>dct.dispose(),()=>gpu.dispose(),...Array.from(gpuDcts.values(),result=>()=>result.release()),...Array.from(gpuBases.values(),result=>()=>result.release()),()=>{gpuDcts.clear();gpuBases.clear();},allowance],failed?{primary}:{});}catch(error){await retireCompositeOwners(owned.map(store=>()=>store.dispose()),{primary:error});throw error;}}
}
