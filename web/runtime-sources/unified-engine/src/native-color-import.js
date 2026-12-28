import "../../runtime-context.js?v=0.33.3";
import {rawDemosaicCfa,requireRawDemosaic} from './raw-demosaic-contract.js';
import {pngColorimetry} from './png-colorimetry.js';
import {chooseColorRows,publishGroup,PAIR_BYTES,READY_RESERVE,rasterPairRows} from './native-color-groups.js';
import {EngineError,requireValue,createCooperator,checkAbort} from './errors.js';
import {imageHeader,readTiff,tiffImageHeader} from './image-headers.js';
import {readVerifiedRawResource} from './raw-native-resource.js';
import {inspectCameraRaw,decodeCameraRaw,nativeRawMemoryPlan} from './raw-codec-runtime.js';
import {createColorTransformCache} from './color-managed-runtime.js';
import {createNativeColorDisplay} from './native-color-display.js';
import {retireCompositeOwners} from './composite-owner-release.js';
import {readNative16CodecResource} from './native16-codec-resource.js';
import {createOpeningPreviewAccumulator,OPENING_PREVIEW_ACCUMULATOR_BYTES} from './opening-preview-accumulator.js';
const MiB=1024**2,roundHeap=n=>Math.max(16*MiB,Math.ceil(n/(16*MiB))*16*MiB),FLIP_TO_ORIENTATION=[1,2,4,3,5,8,6,7];
export function nativeRasterHeader(bytes,format){
 const header=format==='PNG'?imageHeader(bytes):tiffImageHeader(readTiff(bytes,0,bytes.length,{allowBigTiff:true}));
 return nativeRasterHeaderFromInfo(header,format);
}
export function nativeRasterHeaderFromInfo(h,format){
 if(h.depth!==16)return null;
 if(format==='TIFF'){
  const values=value=>Array.isArray(value)?value:[value],sampleFormat=h.directories[0].entries.find(e=>e.tag===339)?.value??1,samples=h.samples??1,photo=h.photometric,supported=photo===2&&[3,4].includes(samples)||photo===5&&samples===4||[0,1].includes(photo)&&[1,2].includes(samples)||photo===3&&samples===1;
  // This decoder owns unsigned16 samples only. Signed/float and other TIFF
  // colour layouts belong to the generic reader; do not relabel them uint16.
  if(!values(h.bits).every(n=>n===16)||!values(sampleFormat).every(n=>n===1)||![1,2].includes(h.planarConfig)||!supported)return null;
 }
 return{...h,width:h.sourceWidth,height:h.sourceHeight,orientationApplied:false,nativeDepth:16,...(h.interlace?{needsMultiplePasses:true,passes:7}:{})};
}
// uint16 / 257 never lands on a half step. Add 128 in the integer
// domain before truncation to preserve every 8-bit display code.
function band8(samples){const bytes=new Uint8Array(samples.length);for(let i=0;i<samples.length;i++)bytes[i]=((samples[i]+128)/257)|0;return bytes;}
async function thumbnailPixels({bytes,width,height,librawFlip},onPreview,source){if(!onPreview||typeof createImageBitmap!=='function'||typeof OffscreenCanvas!=='function'||bytes[0]!==255||bytes[1]!==216)return;let bitmap;try{const long=Math.max(width,height),factor=Math.min(1,1024/long);bitmap=await createImageBitmap(new Blob([bytes],{type:'image/jpeg'}),{imageOrientation:'none',resizeWidth:Math.max(1,Math.round(width*factor)),resizeHeight:Math.max(1,Math.round(height*factor)),resizeQuality:'high'});const canvas=new OffscreenCanvas(bitmap.width,bitmap.height),ctx=canvas.getContext('2d',{colorSpace:'srgb'});ctx.drawImage(bitmap,0,0);const rgba=ctx.getImageData(0,0,canvas.width,canvas.height).data,rgb=new Uint8Array(canvas.width*canvas.height*3);for(let i=0,j=0;i<rgba.length;i+=4){rgb[j++]=rgba[i];rgb[j++]=rgba[i+1];rgb[j++]=rgba[i+2];}await onPreview({pixels:{width:canvas.width,height:canvas.height,format:'rgb8',data:rgb},sourceWidth:source.sourceWidth,sourceHeight:source.sourceHeight,orientation:FLIP_TO_ORIENTATION[librawFlip]??1,decoder:'LibRaw embedded JPEG; display only'});}catch(error){if(error?.code==='CANCELLED')throw error;}finally{bitmap?.close();}}
export async function decodeRawNativeImport({blob,sourceSha256,inspectOnly=false,colorBackend='auto',processing,rawDemosaicRepresentation=false,publishWorkingProfile=false},{request,onProgress=()=>{},onPreview,rawInput,readResource,colorResource,signal,abortFlag}={}){
 requireValue(['auto','cpu'].includes(colorBackend),'Invalid source color backend.');
 // Encoded RAW precision is independent of the developed unsigned RGB16 view.
 // A float/32-bit original remains 32 in provenance; its developed sample codes
 // are 16-bit values. Sensor-only requests retain their separate typed domain.
 // The inspected and developed frames use the same pinned binary but
 // independent memories. No module or source escapes this one decode.
 let binary;
 const inspectMaximum=roundHeap(blob.size+32*MiB),rawHooks={rawInput,
  readResource:readResource??(options=>binary??=readVerifiedRawResource(options)),onProgress,signal,abortFlag},inspected=await inspectCameraRaw({blob,sourceSha256,maximumMemoryBytes:inspectMaximum},rawHooks),plan=nativeRawMemoryPlan(inspected,blob.size,rawDemosaicRepresentation?processing:undefined),header={format:'raw',sourceFormat:'raw',sourceWidth:inspected.width,sourceHeight:inspected.height,width:inspected.width,height:inspected.height,orientation:1,orientationApplied:true,sourceDepth:inspected.sourceBitDepth,codedDepth:inspected.sourceBitDepth,sourceSampleType:'unknown',nativeSampleDepth:16,nativeSampleType:'uint16',nativeSampleRole:'developed',depth:16,nativeDepth:16,deferBanks:true,nativeColor:{model:'RGB',primaries:'prophoto-d65',transfer:'linear',sourceModel:'camera-raw',sourceBitDepth:inspected.sourceBitDepth},codecMemoryBytes:plan.heapMaximumBytes+64*MiB+2*MiB+(onPreview?OPENING_PREVIEW_ACCUMULATOR_BYTES:0)};header.minimumCodecMemoryBytes=header.codecMemoryBytes;
 if(rawInput)header.encodedInputCopies=1;
 const rawDemosaic=rawDemosaicCfa(inspected);header.rawDemosaic=rawDemosaic;
 const rawDevelopment=rawDemosaicRepresentation?requireRawDemosaic(inspected,processing?.demosaic):null;
 if(rawDevelopment){header.rawDevelopment=rawDevelopment;header.rawInspection={decoder:inspected.decoder,filters:inspected.filters,colors:inspected.colors,colorDescription:inspected.colorDescription};}
 if(inspectOnly)return{header};
 const admission=await request('decode-header',header);requireValue(admission.nativeBytes>=header.codecMemoryBytes,'The native RAW workspace was not admitted.');const colors=createColorTransformCache({maximumMemoryBytes:64*MiB},colorResource?{readResource:colorResource}:{});let display,result,opening,previewPublished=false,failed=false,failure;
 // Prepare one next strip while its predecessor is being stored.
 // A single transport request can be pending. Drain it on failure as well.
 let flight,transform,groupRows=0;
 async function drainBand(){const pending=flight;flight=null;if(pending)await pending;}
 const publishPreview=async value=>{await onPreview(value);previewPublished=true;opening?.dispose();opening=null;};
 async function publish(b,shown,ready=false){
  if(flight&&!ready)await drainBand();
  checkAbort(signal);
  if(onPreview&&!previewPublished){opening??=createOpeningPreviewAccumulator({width:header.width,height:header.height});opening.add({bytes:shown,y:b.y,rows:b.rows,width:b.width});if(opening.complete){if(flight)await drainBand();await publishPreview({pixels:opening.finish(),sourceWidth:header.width,sourceHeight:header.height,orientation:1,decoder:'LibRaw shared SDR preview',presentationOnly:true});}}
  if(rawInput&&admission.acceptNativeDisplayPair===true&&b.bytes.buffer.byteLength+shown.buffer.byteLength<=PAIR_BYTES&&
     b.bytes.byteLength===b.bytes.buffer.byteLength&&shown.buffer.byteLength===b.bytes.byteLength/2){
   // The next conversion may start once the loan has been copied. The
   // receiver still sees exactly one acknowledged transfer at a time.
   const send=()=>{
    checkAbort(signal);
    return request('decoded-native-band',{bytes:b.bytes,displayBytes:shown,y:b.y,rows:b.rows},[b.bytes.buffer,shown.buffer]);
   };
   flight=flight?flight.then(send):Promise.resolve(send());
   void flight.catch(()=>{}); // Observed by drainBand, including the last strip.
  }else{
   await request('decoded-native-band',{bytes:b.bytes,y:b.y,rows:b.rows},[b.bytes.buffer]);
   await request('decoded-band',{bytes:shown,y:b.y,rows:b.rows},[shown.buffer]);
  }
 }
 try{result=await decodeCameraRaw({blob,sourceSha256,maximumMemoryBytes:plan.heapMaximumBytes,...(processing?{processing}: {})},{...rawHooks,onThumbnail:thumb=>thumbnailPixels(thumb,onPreview?publishPreview:undefined,inspected),onHeader:async h=>{await request('decode-residency',{codecMemoryBytes:header.codecMemoryBytes,rawGeometry:{owner:'libraw-developed-frame/1',width:h.width,height:h.height,developmentGeometry:h.developmentGeometry}});header.width=h.width;header.height=h.height;header.sourceWidth=h.width;header.sourceHeight=h.height;header.nativeColor.iccProfileBytes=h.workingProfileBytes;if(publishWorkingProfile)await request('decoded-native-profile',{bytes:h.workingProfileBytes,color:{model:'RGB',primaries:'prophoto-d65',transfer:'linear',workingColorSpace:h.workingColorSpace},developmentGeometry:h.developmentGeometry,rawDevelopment});
  transform=await colors.acquire({inputProfileBytes:h.workingProfileBytes,inputFormat:'rgb16',outputFormat:'rgb8'});
  if(rawInput&&admission.acceptNativeDisplayPair===true&&colorBackend==='auto'&&globalThis.navigator?.gpu?.requestAdapter){
   groupRows=chooseColorRows(h.width,h.height,64*MiB-colors.snapshot().heapCapacityBytes);
  }
 },borrowedDisplayRows:()=>groupRows,onBand:async b=>{
  if(!display){
   // Size the color owner for the block LibRaw actually admitted, even when
   // it declined the larger allocation. Only the last block can be shorter.
   const totalPixels=header.width*header.height;
   const maximumPixels=groupRows?b.width*b.rows:Math.min(totalPixels,Math.max(b.width,Math.floor(MiB/6)));
   display=await createNativeColorDisplay({backend:colorBackend,signal,nativeInput:{sampleType:'uint16',sourceDepth:header.nativeSampleDepth,decodedDepth:16,promoted:false},
     transform,colorCache:colors,totalPixels,maximumPixels,maximumMemoryBytes:64*MiB-(b.borrowed?READY_RESERVE:0)});
  }
  const samples=new Uint16Array(b.bytes.buffer,b.bytes.byteOffset,b.bytes.byteLength/2);
  const shown=await display.convert(samples,{signal});
  if(b.borrowed){
   // If the actual device or pipeline declined, continue at the CPU's
   // original cadence without replaying the already converted rows.
   if(!display.gpuActive)groupRows=0;
   await publishGroup(b,shown,publish,signal,drainBand);
  }else await publish(b,shown);
 }});await drainBand();return{header,admission,provenance:{...result.provenance,rawDemosaic,...(rawDevelopment?{rawDevelopment}:{}),format:'raw',sourceFormat:'raw',orientationApplied:true,codedDepth:header.codedDepth,sourceSampleType:header.sourceSampleType,nativeSampleDepth:16,nativeSampleType:'uint16',nativeSampleRole:'developed',analysisDepth:16,displayDepth:8,icc:'exact LibRaw working ICC to sRGB display; native linear RGB16 retained',rawSensorAvailableFromOriginal:true,metrics:result.metrics,colorProjection:display.metrics().numerics},metrics:{...result.metrics,colorDisplay:display.metrics()}};}catch(error){failed=true;failure=error;throw error;}finally{await retireCompositeOwners([drainBand,()=>opening?.dispose(),()=>display?display.dispose():transform?.dispose(),()=>colors.dispose()],failed?{primary:failure}:{});}
}
async function nativeIcc(bytes,header){
 if(header.format==='tiff'){const tag=header.directories?.[0]?.entries?.find(e=>e.tag===34675);return tag?bytes.slice(tag.offset,tag.offset+tag.byteLength):null;}
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.length);for(let at=8;at+12<=bytes.length;){const n=view.getUint32(at),kind=String.fromCharCode(...bytes.subarray(at+4,at+8));requireValue(n<=bytes.length-at-12,'PNG metadata outside original bytes.');if(kind==='iCCP'){let begin=at+8;while(begin<at+8+n&&bytes[begin])begin++;requireValue(begin+2<at+8+n&&bytes[begin+1]===0,'Invalid PNG ICC compression.');const reader=new Blob([bytes.subarray(begin+2,at+8+n)]).stream().pipeThrough(new DecompressionStream('deflate')).getReader(),parts=[];let length=0;try{for(;;){const p=await reader.read();if(p.done)break;length+=p.value.length;if(length>32*MiB)throw new EngineError('MEMORY_LIMIT','The embedded ICC exceeds its admitted color workspace.');parts.push(p.value);}const result=new Uint8Array(length);let offset=0;for(const p of parts){result.set(p,offset);offset+=p.length;}return result;}finally{await reader.cancel().catch(()=>{});reader.releaseLock();}}at+=n+12;if(kind==='IEND')break;}return null;
}
function nativeRasterPlan(h){const tiff=h.format==='tiff',sw=h.sourceWidth,sh=h.sourceHeight,tiled=tiff&&(h.tileWidth!==undefined||h.tileHeight!==undefined),bw=tiff?(tiled?h.tileWidth:sw):sw,bh=tiff?(tiled?h.tileHeight:Math.min(sh,h.directories[0].entries.find(e=>e.tag===278)?.value??sh)):1,heapMaximumBytes=roundHeap(8*MiB+(tiff?24*bw*bh:64*sw));if(heapMaximumBytes>2**32)throw new EngineError('MEMORY_LIMIT','The native16 codec block exceeds WebAssembly addressing.');return{heapMaximumBytes,bw,bh,codecMemoryBytes:heapMaximumBytes+64*MiB+4*MiB};}
export async function decodeRasterNativeImport({bytes,format,inspectOnly=false,colorBackend='auto'},{request,onProgress=()=>{},onPreview,readPngResource,readTiffResource,colorResource,signal}={}){
 requireValue(['auto','cpu'].includes(colorBackend),'Invalid source color backend.');
 const original=nativeRasterHeader(bytes,format);if(!original)return null;const tiff=format==='TIFF',plan=nativeRasterPlan(original),cmyk=tiff&&original.photometric===5,gray=tiff?[0,1].includes(original.photometric):[0,4].includes(original.colorType),header={...original,format:tiff?'tiff':'png',sourceFormat:tiff?'tiff':'png',sourceDepth:16,sourceSampleType:'unsigned-integer',depth:16,nativeDepth:16,encodedInputCopies:1,codecMemoryBytes:plan.codecMemoryBytes+(onPreview?OPENING_PREVIEW_ACCUMULATOR_BYTES:0),nativeColor:{model:'RGB',primaries:cmyk?'srgb':'source',transfer:cmyk?'srgb':'source',sourceModel:cmyk?'CMYK':gray?'GRAY':'RGB',sourceDepth:16,iccAppliedToNative:cmyk}};if(inspectOnly)return{header};
 const admission=await request('decode-header',header);requireValue(admission.nativeBytes>=header.codecMemoryBytes,'The native16 codec workspace was not admitted.');const colors=createColorTransformCache({maximumMemoryBytes:64*MiB},colorResource?{readResource:colorResource}:{}),cooperate=createCooperator();let icc=await nativeIcc(bytes,original),embeddedIcc=!!icc,displayInputFormat=cmyk?'cmyk16':gray?'gray16':'rgb16',m,close,display,working,pointer=0,peak=0,opening,failed=false,failure;
 // Fetch the already funded, pinned codec while the CMM prepares its
 // transform. A failed profile keeps priority and retires the outstanding
 // read. Caller-supplied readers retain their original ordering.
 const readCustom=tiff?readTiffResource:readPngResource,stop=new AbortController();
 let pending=readCustom?null:readNative16CodecResource(format,{signal:stop.signal})
  .then(value=>({value}),error=>({error}));
 const takeCodec=async()=>{
  if(readCustom)return readCustom();
  const result=await pending;pending=null;
  if('error' in result)throw result.error;
  return result.value;
 };
 try{
  if(onPreview)opening=createOpeningPreviewAccumulator({width:header.width,height:header.height});
  if(!icc&&!tiff){const declared=pngColorimetry(bytes);if(declared.cicp){requireValue(declared.cicp.matrixCoefficients===0&&declared.cicp.fullRange===1,'PNG CICP RGB full-range declaration required.');icc=await colors.createNominalProfile(declared.cicp);displayInputFormat='rgb16';header.nativeColor.colorimetry='PNG cICP';header.nativeColor.nominalColorimetry={declaration:'cICP',...declared.cicp};}else if(declared.srgb){header.nativeColor.primaries=header.nativeColor.transfer='srgb';header.nativeColor.colorimetry='PNG sRGB';}else if(declared.gamma||declared.chromaticities){icc=await colors.createRgbProfile({chromaticities:declared.chromaticities,gamma:declared.gamma?1/declared.gamma:2.2});displayInputFormat='rgb16';header.nativeColor.colorimetry='PNG gAMA/cHRM';header.nativeColor.nominalColorimetry={declaration:'gAMA/cHRM',decodingGamma:declared.gamma?1/declared.gamma:2.2,transferAssumed:!declared.gamma,primariesAssumed:!declared.chromaticities};}}
  const paired=admission.acceptNativeDisplayPair===true;
  let pairRows=0;
  if(icc){
   if(embeddedIcc)header.nativeColor.sourceIccProfileBytes=icc;
   header.nativeColor.profileOrigin=embeddedIcc?'embedded-icc':'generated-from-png-colorimetry';
   if(cmyk){
    working=await colors.acquire({inputProfileBytes:icc,inputFormat:'cmyk16',outputFormat:'rgb16'});
    header.nativeColor.iccProfileBytes=working.outputProfileBytes;
   }else{
    const transform=await colors.acquire({inputProfileBytes:icc,inputFormat:displayInputFormat,outputFormat:'rgb8'});
    if(paired&&colorBackend==='auto'&&globalThis.navigator?.gpu?.requestAdapter&&!gray)
     pairRows=rasterPairRows(header,plan,transform,signal);
    const maximum=pairRows?header.width*pairRows:Math.max(header.width,Math.floor(MiB/6));
    display=await createNativeColorDisplay({backend:colorBackend,signal,transform,
     nativeInput:{sampleType:'uint16',sourceDepth:header.sourceDepth,decodedDepth:16,promoted:false},
     colorCache:colors,totalPixels:header.width*header.height*(header.passes??1),
     maximumPixels:Math.min(header.width*header.height,maximum),maximumMemoryBytes:64*MiB});
    header.nativeColor.iccProfileBytes=icc;
   }
  }
  async function emit(data,x,y,width,rows,pass,passes,owned=false){const chunkRows=pairRows||Math.max(1,Math.floor(MiB/(width*(cmyk?8:6))));for(let row=0;row<rows;row+=chunkRows){await cooperate();const count=Math.min(chunkRows,rows-row),source=data.subarray(row*width*(cmyk?4:3),(row+count)*width*(cmyk?4:3));let native=source,shown;
    if(cmyk&&!working){native=new Uint16Array(width*count*3);for(let p=0,q=0;p<source.length;p+=4){const white=65535-source[p+3];native[q++]=Math.round((65535-source[p])*white/65535);native[q++]=Math.round((65535-source[p+1])*white/65535);native[q++]=Math.round((65535-source[p+2])*white/65535);}shown=band8(native);}else{if(working)native=working.convert(source,{signal});let input=source;if(displayInputFormat==='gray16'&&display){input=new Uint16Array(width*count);for(let i=0;i<input.length;i++)input[i]=source[i*3];}shown=display?await display.convert(input,{signal}):band8(native);}
    if(opening){opening.add({bytes:shown,x,y:y+row,width,rows:count,pass,passes});if(opening.complete){const pixels=opening.finish();opening=null;await onPreview({pixels,sourceWidth:header.orientation>=5?header.height:header.width,sourceHeight:header.orientation>=5?header.width:header.height,orientation:header.orientation,decoder:(tiff?'libtiff':'libpng')+' shared SDR preview',presentationOnly:true});}}
    const view=new Uint8Array(native.buffer,native.byteOffset,native.byteLength);
    // Transfer only a privately owned whole strip group. All borrowed
    // Wasm views keep the old copy before crossing the worker boundary.
    const raw=owned&&native===source&&view.byteLength===native.buffer.byteLength?view:view.slice();
    const rect={x,y:y+row,width,rows:count,...(pass===undefined?{}:{pass,passes})};
    if(paired&&raw.byteLength+shown.buffer.byteLength<=PAIR_BYTES&&shown.buffer.byteLength===raw.byteLength/2)
     await request('decoded-native-band',{...rect,bytes:raw,displayBytes:shown},[raw.buffer,shown.buffer]);
    else{
     await request('decoded-native-band',{...rect,bytes:raw},[raw.buffer]);
     await request('decoded-band',{...rect,bytes:shown},[shown.buffer]);
    }
   }
  }
  const memory=new WebAssembly.Memory({initial:256,maximum:plan.heapMaximumBytes/65536}),call=async(name,types=[],args=[])=>{const n=await m.ccall(name,'number',types,args,{async:true});if(m.readFailure)throw m.readFailure;if(!n)throw new EngineError(m[tiff?'_tiff16_error':'_png_stream_error']()===2?'MEMORY_ALLOCATION':'NATIVE_DECODE_FAILED','The native16 codec rejected this image.');return n;};
  if(tiff){const create=(await import('../vendor/tiff16-stream/tiff16-stream.js')).default;m=await create({wasmMemory:memory,wasmBinary:await takeCodec(),readEncoded:async(target,n,at)=>{requireValue(at>=0&&n<=bytes.length-at,'TIFF encoded read outside source.');m.HEAPU8.set(bytes.subarray(at,at+n),target);}});close=()=>m._tiff16_close();await call('tiff16_open',['number','number'],[bytes.length,plan.heapMaximumBytes/2]);requireValue(m._tiff16_width()===header.width&&m._tiff16_height()===header.height,'TIFF native grid mismatch.');const channels=m._tiff16_channels?.()??3;requireValue(channels===(cmyk?4:3),'Unexpected TIFF native sample layout.');
   // Very short strips used to force two round trips per codec block.
   // Only join complete, consecutive RGB strips with an admitted transfer.
   const strips=paired&&(!display||pairRows)&&!cmyk&&plan.bw===header.width&&plan.bh>0
    &&header.tileWidth===undefined&&header.tileHeight===undefined?
    (pairRows===header.height?Math.ceil(header.height/plan.bh):Math.floor((pairRows||Math.floor(MiB/(header.width*6)))/plan.bh)):0;
   let group,first,filled=0;
   for(let y=0;y<header.height;y+=plan.bh)for(let x=0;x<header.width;x+=plan.bw){
    await cooperate();await call('tiff16_block',['number','number'],[x,y]);
    const width=m._tiff16_out_width(),rows=m._tiff16_out_height(),at=m._tiff16_data()/2;
    const block=m.HEAPU16.subarray(at,at+width*rows*channels);
    peak=Math.max(peak,m.HEAPU8.buffer.byteLength);
    if(strips>1){
     requireValue(x===0&&width===header.width&&rows===Math.min(header.height-y,plan.bh)&&block.length===width*rows*3,'Unexpected TIFF16 strip extent.');
     if(!group){first=y;group=new Uint16Array(Math.min(header.height-y,plan.bh*strips)*width*3);}
     group.set(block,filled);filled+=block.length;
     if(filled<group.length)continue;
     await emit(group,0,first,width,y+rows-first,undefined,undefined,true);group=null;filled=0;
    }else await emit(block,x,y,width,rows);
    onProgress({phase:'decode-native16',fraction:(y+rows*Math.min(header.width,x+width)/header.width)/header.height});
   }
   requireValue(!group,'Incomplete TIFF16 strip group.');
  }
  else{let offset=0;const create=(await import('../vendor/png16-stream/png16-stream.js')).default;m=await create({wasmMemory:memory,wasmBinary:await takeCodec(),readEncoded:async(target,n)=>{requireValue(n<=bytes.length-offset,'PNG encoded read outside source.');m.HEAPU8.set(bytes.subarray(offset,offset+n),target);offset+=n;}});close=()=>m._png_stream_close();await call('png_stream_open',['number'],[0]);const passes=m._png_stream_passes();
   const limit=Math.max(1,Math.floor(MiB/(header.width*6))),originalRows=Math.min(32,limit);
   // native/png16-stream.c rejects any call over 256 rows, even if a
   // narrow raster fits entirely in the admitted one-MiB transfer.
   let bandRows=paired&&passes===1?(pairRows||(!display?Math.min(256,header.height,limit):originalRows)):originalRows;
   pointer=m._malloc(header.width*bandRows*6);
   if(!pointer&&bandRows>originalRows){bandRows=originalRows;pointer=m._malloc(header.width*bandRows*6);}
   if(!pointer)throw new EngineError('MEMORY_ALLOCATION','PNG16 row allocation failed.');for(let pass=0;pass<passes;pass++)for(let y=0;y<header.height;y+=bandRows){await cooperate();const rows=Math.min(bandRows,header.height-y),length=header.width*rows*6;if(pass){const old=await request('decoded-native-read-band',{x:0,y,width:header.width,rows});requireValue(old.bytes instanceof Uint8Array&&old.bytes.length===length,'Missing preceding Adam7 native row.');m.HEAPU8.set(old.bytes,pointer);}else m.HEAPU8.fill(0,pointer,pointer+length);await call('png_stream_rows',['number','number'],[pointer,rows]);await emit(m.HEAPU16.subarray(pointer/2,pointer/2+header.width*rows*3),0,y,header.width,rows,passes>1?pass:undefined,passes);peak=Math.max(peak,m.HEAPU8.buffer.byteLength);onProgress({phase:'decode-native16',fraction:(pass*header.height+y+rows)/(passes*header.height)});}await call('png_stream_end');}
  return{header,admission,provenance:{decoder:tiff?'libtiff-4.6.0/native16':'libpng-1.6.43/native16',format:header.format,sourceFormat:header.format,orientation:header.orientation,orientationApplied:false,sourceDepth:16,analysisDepth:16,displayDepth:8,icc:icc?(embeddedIcc?'embedded ICC to sRGB display':'absent; nominal PNG colorimetry to sRGB display'):'absent; RGB sRGB assumption for display',nativeColor:header.nativeColor,...(cmyk?{sourceColorSpace:'CMYK',sourceChannels:4,colorConversion:icc?'native CMYK16 ICC to working sRGB16; source encoded samples retained':'unprofiled CMYK16 multiplicative approximation; source encoded samples retained'}:{}),...(!display?{displayProjection:{kind:'nominal-code-view',policy:'nominal-interval-clipped',origin:'original-display-policy'}}:{}),codecHeapCapacityBytes:peak,...(display?{colorProjection:display.metrics().numerics}:{})},metrics:{...(display?{colorDisplay:display.metrics()}:{} )}};
 }catch(error){failed=true;failure=error;throw error;}finally{if(pending){stop.abort();await pending;}await retireCompositeOwners([()=>opening?.dispose(),()=>{if(pointer)m?._free(pointer);},()=>close?.(),()=>display?.dispose(),()=>working?.dispose(),()=>colors.dispose()],failed?{primary:failure}:{});}
}
