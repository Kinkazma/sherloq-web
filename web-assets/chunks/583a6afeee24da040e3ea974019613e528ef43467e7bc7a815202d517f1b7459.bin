import "../../runtime-context.js?v=0.33.3";
import {attachWorkerMessageError,workerMessageFailure} from './worker-message-protocol.js';
import {decodeOwnedCameraRaw} from './raw-input.js';
import {createSHA256} from '../vendor/hash-wasm/hashes.js';
import {jpegHeader,readTiff,tiffImageHeader} from './image-headers.js';
import {decodeRawNativeImport,decodeRasterNativeImport,nativeRasterHeader,nativeRasterHeaderFromInfo} from './native-color-import.js';
import {decodeAvifNative,openingAvifResources} from './avif-hdr-runtime.js';
import {managedOpeningPreview} from './managed-opening-preview.js';
import {captureOwnedSourcePrefixIntegrity} from './source-prefix-integrity.js';
import {heicCell,heicGrid} from './heic-grid.js';
import {serializeEngineError,deserializeEngineError,EngineError,requireValue} from './errors.js';
import {extendedImageFormat,sourceImageFormat,isoChroma,webpChroma,isCameraRaw} from './media-format.js';
import {readVerifiedMediaResource,MEDIA_RESOURCE_PINS} from './media-resource-integrity.js';
let sequence=0;const pending=new Map();
function request(name,value,transfer=[]){
 const id=++sequence;
 return new Promise((resolve,reject)=>{
  pending.set(id,{name,resolve,reject});
  try{self.postMessage({request:name,sequence:id,value},transfer);}
  catch(error){pending.delete(id);reject(error);}
 });
}
// The receiving worker can fail to deserialize a compiled module even after
// postMessage succeeded on the sender. Only a sole program loan is optional.
const unreadableProgram=Symbol('unreadable-program');
function unreadable(event,reason){
 const error=workerMessageFailure('media-codec',event,reason);
 if(!pending.size){self.postMessage({error:serializeEngineError(error)});return;}
 for(const item of pending.values())
  item.reject(pending.size===1&&item.name==='magick-program'&&reason!=='unknown-reply'?unreadableProgram:error);
 pending.clear();
}
attachWorkerMessageError(self,()=>unreadable('messageerror','unreadable-data'));
const progress=(phase,fraction)=>self.postMessage({progress:{phase,fraction}});
const preview=value=>request('decoded-preview',value,value.pixels?.data?[value.pixels.data.buffer]:[]);
async function output(bytes,metadata){return outputParts([bytes],metadata);}
async function outputParts(parts,metadata){
 await request('output-start',{byteLength:parts.reduce((n,b)=>n+b.length,0),...metadata});let written=0;
 for(const bytes of parts)for(let offset=0;offset<bytes.byteLength;offset+=1024**2){const part=bytes.slice(offset,Math.min(bytes.byteLength,offset+1024**2));const length=part.length;await request('output-chunk',{bytes:part,offset:written},[part.buffer]);written+=length;}
 return metadata;
}
async function magick(resourceTransform,program=false){
 const pin=MEDIA_RESOURCE_PINS.magick.sha256;
 const getCompiled=async()=>{
  let admitted;
  try{admitted=await request('magick-program',{pin});}
  catch(error){
   if(error!==unreadableProgram&&error?.name!=='DataCloneError')throw error;
   await request('magick-drop',{});return null;
  }
  requireValue(admitted?.module instanceof WebAssembly.Module&&admitted.pin===pin,'Unexpected Q8 identity.');
  return admitted.module;
 };
 const [m,compiled]=await Promise.all([import('../vendor/media/magick/index.js'),program?getCompiled():null]);
 const resource=compiled??await readVerifiedMediaResource('magick');
 await m.initializeImageMagick(resourceTransform?resourceTransform(resource):resource);
 // The decoder creates internal images (orientation, profiles and pixel caches).
 // frameCount below selects one frame without preventing those temporary images.
 m.ResourceLimits.disk=0n;m.ResourceLimits.listLength=16n;m.ResourceLimits.width=65500n;m.ResourceLimits.height=65500n;return m;
}
async function decode({blob,name,inspectOnly=false,sourceSha256,colorBackend='auto',encodedInput,program}){
 requireValue(['auto','cpu'].includes(colorBackend),'Invalid source color backend.');
 if(encodedInput?.mode==='seekable'){
  const {decodeSeekable}=await import('./media-seekable-reader.js');
  return decodeSeekable({blob,name,encodedInput,inspectOnly,magick,decodeGeneric});
 }
 if(!inspectOnly&&isCameraRaw(name)&&typeof Blob!=='undefined'){
  const loaded=await decodeOwnedCameraRaw({blob,name,sourceSha256,colorBackend},
   {decode:decodeRawNativeImport,request,onProgress:p=>self.postMessage({progress:p}),onPreview:preview});
  if(loaded)return loaded;
 }
 const bytes=new Uint8Array(await blob.arrayBuffer());
 if(sourceSha256!==undefined){requireValue(typeof sourceSha256==='string'&&/^[a-f0-9]{64}$/i.test(sourceSha256),'Invalid encoded source identity.');const digest=await createSHA256();digest.update(bytes);if(digest.digest('hex')!==sourceSha256.toLowerCase())throw new EngineError('SOURCE_CHANGED','The encoded bytes consumed by the image inspector do not match the loaded original source.');}
 const format=extendedImageFormat(bytes,name);
 const managedJpeg=format==='JPEG'?jpegHeader(bytes,{allowCmyk:true}):null;
 const originalTiff=format==='TIFF'?tiffImageHeader(readTiff(bytes,0,bytes.length,{allowBigTiff:true})):null,managedTiff=originalTiff?.photometric===5&&originalTiff.samples===4?originalTiff:null;
 requireValue(format,'This image encoding is not supported by the extended image reader.');
 const loadNow=!inspectOnly&&!isCameraRaw(name);
 const tiff16=originalTiff&&nativeRasterHeaderFromInfo(originalTiff,'TIFF');
 const generic=managedJpeg||['HEIC','JP2','J2K','JXL','EXR','WEBP'].includes(format)||originalTiff&&!tiff16;
 const decoder=loadNow&&generic?magick(undefined,program&&(['WEBP','JXL','HEIC'].includes(format)||(format==='JPEG'&&managedJpeg?.channels===3&&managedJpeg.icc===true))):null;
 const avif=loadNow&&format==='AVIF'?openingAvifResources():null;
 const [captured,openingMagick,openingResources]=await Promise.all([inspectOnly?null:captureOwnedSourcePrefixIntegrity(bytes,{reserveMemory:()=>()=>{},onProgress:fraction=>progress('original-sha256',fraction)}),decoder,avif]);
 const nativeProgress=p=>self.postMessage({progress:p});
 let nativeResult,retained=false;
 const nativeRequest=async(action,value,transfer=[])=>{if(action==='decode-header'){value.format=sourceImageFormat(bytes,name)??value.format;value.sourceFormat=value.format;const admission=await request(action,value,transfer);retained=!!admission.retainOriginal;return admission;}return request(action,value,transfer);};
 // Camera RAW must be recognized before its TIFF-like container. Neither the
 // embedded JPEG nor an 8-bit ImageMagick raster is a native RAW analysis source.
 if(isCameraRaw(name)){
  // LibRaw re-reads the Blob for inspection and development. Bind every read
  // to the encoded bytes already owned by this job, including inspect-only.
  let rawSha256=captured?.manifest.sha256??sourceSha256;
  if(rawSha256===undefined){const digest=await createSHA256();digest.update(bytes);rawSha256=digest.digest('hex');}
  nativeResult=await decodeRawNativeImport({blob,sourceSha256:rawSha256,inspectOnly,colorBackend},{request:nativeRequest,onProgress:nativeProgress,onPreview:preview});
 }
 else if(format==='AVIF'){
  const result=await decodeAvifNative(bytes,{inspectOnly,openingResources,colorBackend,threads:navigator.hardwareConcurrency??1,onHeader:h=>nativeRequest('decode-header',h),onWorkspaceReady:value=>nativeRequest('decode-residency',value),onProgress:nativeProgress,onPreview:preview,onBand:async({nativeBytes,displayBytes,y,rows,width})=>{await nativeRequest('decoded-native-band',{bytes:nativeBytes,y,rows,width},[nativeBytes.buffer]);await nativeRequest('decoded-band',{bytes:displayBytes,y,rows,width},[displayBytes.buffer]);}});nativeResult=inspectOnly?{header:result}:result;
 }else if(tiff16||format==='PNG'&&nativeRasterHeader(bytes,format))nativeResult=await decodeRasterNativeImport({bytes,format,inspectOnly,colorBackend},{request:nativeRequest,onProgress:nativeProgress,onPreview:preview});
 if(nativeResult){const sourceFormat=sourceImageFormat(bytes,name)??nativeResult.header.format;nativeResult.header.format=nativeResult.header.sourceFormat=sourceFormat;if(inspectOnly)return nativeResult.header;return{...nativeResult,provenance:{...nativeResult.provenance,format:sourceFormat,sourceFormat},sourceIntegrity:captured.manifest,...(retained?{originalBytes:bytes}:{})};}
 const m=openingMagick??await magick(),settings=new m.MagickReadSettings({format:m.MagickFormat[format]??format,frameIndex:0,frameCount:1});
 const info=m.MagickImageInfo.create(bytes,settings);
 return decodeGeneric({m,settings,info,imageInput:bytes,bytes,name,format,inspectOnly,manifest:captured?.manifest,managedJpeg,managedTiff});
}

// The pinned source and target profiles, Q8 transform and rendering intent
// were checked on every RGB8 triple. Other conversions use the installed CMS.
async function exactSrgbIdentity(m,image,profile,header,bytes){
 if(header?.channels!==3||!header.icc||header.progressive||!(bytes instanceof Uint8Array)||
    m.Quantum.depth!==8||image.depth!==8||image.hasAlpha||image.channelCount!==3||
    image.colorSpace!==m.ColorSpace.sRGB||image.renderingIntent!==m.RenderingIntent.Perceptual||image.blackPointCompensation!==false||
    MEDIA_RESOURCE_PINS.magick.sha256!=='5393a3ae339a9b165a60ebc0fd5f71ff7a3471d1790e44e22a6ec1ecbf06ffca'||
    MEDIA_RESOURCE_PINS.srgb.sha256!=='43a3c4fdd280876312a6e0f98fb408528d5ba8ba0af6f9f78b7939730303d77a')return false;
 const parts=header.markers.filter(item=>item.marker===0xe2);
 if(parts.length!==1||parts[0].length!==474)return false;
 const offset=parts[0].offset+4,icc=profile.data;
 if(!(icc instanceof Uint8Array)||icc.length!==456||
    String.fromCharCode(...bytes.subarray(offset,offset+14))!=='ICC_PROFILE\x00\x01\x01'||
    !icc.every((v,i)=>v===bytes[offset+14+i]))return false;
 try{
  const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',icc));
  return Array.from(digest,x=>x.toString(16).padStart(2,'0')).join('')==='12afb4d9953adee0607d347daee5b78b18d6b3cab2d572b88970703f5edb37bc';
 }catch{return false;}
}

// The decoded ICC bytes and Relative Q8 transform were verified on all RGB8 triples.
async function exactJxlIdentity(m,image,profile,source){
 try{
  if(source?.coder!=='JXL'||source.sourceModel!=='RGB'||source.selection?.metadataComplete!==true||
     source.selection.preferredQuantumDepth!==8||source.alpha?.present!==false||
     source.valueEncoding?.extraChannelCount!==0||source.valueEncoding.uninspectedExtraChannels!==0||
     !Array.isArray(source.channels)||source.channels.length!==3||
     !source.channels.every((v,i)=>v.name==='RGB'[i]&&v.role==='color'&&v.codedType==='uint'&&v.codedBits===8&&v.exponentBits===0)||
     m.Quantum.depth!==8||image.depth!==8||image.hasAlpha!==false||image.channelCount!==3||
     image.colorSpace!==m.ColorSpace.sRGB||image.colorType!==m.ColorType.TrueColor||
     image.renderingIntent!==m.RenderingIntent.Relative||image.blackPointCompensation!==false||
     MEDIA_RESOURCE_PINS.magick.sha256!=='5393a3ae339a9b165a60ebc0fd5f71ff7a3471d1790e44e22a6ec1ecbf06ffca'||
     MEDIA_RESOURCE_PINS.srgb.sha256!=='43a3c4fdd280876312a6e0f98fb408528d5ba8ba0af6f9f78b7939730303d77a')return false;
  const icc=profile.data;
  if(!(icc instanceof Uint8Array)||icc.length!==504)return false;
  const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',icc));
  return Array.from(digest,x=>x.toString(16).padStart(2,'0')).join('')==='87948cdb39dc5fe2044fa8a340b09b27ad06a3a0795f6eed5b8ef4cbcf6ea051';
 }catch{return false;}
}

async function decodeGeneric({m,settings,info,imageInput,bytes,name,format,inspectOnly,manifest,managedJpeg,managedTiff,seekableHeapBytes,bandBytes,encodedSource}){
 const swapped=info.orientation>=5&&info.orientation<=8;
 // These bounded facts were copied by the SDK from this very Ping object.
 // They describe encoded channels, not preservation in the Q8 RGB raster.
 const sourceSamples=info.sourceSamples??null,sourceSamplesLimitation=info.sourceSamplesLimitation??(sourceSamples?null:'decoder-source-metadata-unavailable');
 const canonicalFormat=sourceImageFormat(bytes,name)??format.toLowerCase(),header={rgb8GeometryOwner:'magick8-auto-orient/1',format:canonicalFormat,sourceFormat:canonicalFormat,sourceWidth:info.width,sourceHeight:info.height,width:swapped?info.height:info.width,height:swapped?info.width:info.height,orientation:info.orientation||1,chroma:format==='WEBP'?webpChroma(bytes,encodedSource):isoChroma(bytes,encodedSource),sourceSamples,sourceSamplesLimitation,...(managedJpeg?.channels===4?{channels:4,depth:8,sourceColorSpace:managedJpeg.sourceColorSpace,adobeColorTransform:managedJpeg.adobeColorTransform,nativeJpegVerified:false}:{}),...(managedTiff?{channels:4,depth:managedTiff.depth,sourceDepth:managedTiff.depth,sourceColorSpace:'CMYK',nativeTiffVerified:false}:{})};
 requireValue(Number.isSafeInteger(header.width*header.height)&&header.width>0&&header.height>0,'Invalid image dimensions.');
 if(inspectOnly)return header;
 // Both encoded backings use this same decision between Ping and Read.
 const admission=await request('decode-header',header);
 const identity=seekableHeapBytes?{verifiedSourceSha256:manifest.sha256}:{sourceIntegrity:manifest};
 if(admission.action==='hp-source-handoff'){
  return {kind:'hp-source-handoff',header,...identity};
 }
 if(seekableHeapBytes)requireValue(admission.nativeBytes===seekableHeapBytes&&!admission.retainOriginal,'The mounted Read exceeds its admitted heap or requests a full encoded copy.');
 m.ResourceLimits.memory=BigInt(admission.nativeBytes);m.ResourceLimits.maxMemoryRequest=BigInt(admission.nativeBytes);
 let provenance;
 await m.ImageMagick.read(imageInput,settings,async image=>{
  const sourceWidth=image.width,sourceHeight=image.height,orientation=image.orientation||1;
  requireValue([sourceWidth,sourceHeight].every(v=>Number.isSafeInteger(v)&&v>0)&&sourceWidth*sourceHeight===header.width*header.height&&Number.isInteger(orientation)&&orientation>=1&&orientation<=8,'Unexpected decoded source geometry.');
  image.autoOrient();
  requireValue(image.width===(orientation>=5?sourceHeight:sourceWidth)&&image.height===(orientation>=5?sourceWidth:sourceHeight),'Unexpected oriented image size.');
  Object.assign(header,{sourceWidth,sourceHeight,width:image.width,height:image.height,orientation,orientationApplied:true});
  const rgb8Geometry={owner:header.rgb8GeometryOwner,sourceWidth,sourceHeight,width:image.width,height:image.height,orientation,orientationApplied:true};
  const profile=image.getColorProfile(),cicp=image.getAttribute('heic:cicp');
  let profileIdentity=false;
  if(profile){
   const target=await readVerifiedMediaResource('srgb');
   profileIdentity=!seekableHeapBytes&&(format==='JXL'
    ?await exactJxlIdentity(m,image,profile,sourceSamples)
    :await exactSrgbIdentity(m,image,profile,managedJpeg,bytes));
   if(!profileIdentity)image.transformColorSpace(new m.ColorProfile(target));
  }
  // CMYK samples are not RGB samples. With no embedded profile,
  // request ImageMagick's CMYK-to-sRGB conversion before exporting RGB bands.
  if((managedJpeg?.channels===4||managedTiff)&&image.colorSpace!==m.ColorSpace.sRGB)image.colorSpace=m.ColorSpace.sRGB;
  const mapPq=!profile&&cicp?.split(/[\/,]/)[1]==='16'?preparePqToSdr(cicp):undefined;
  // A read-only native area is borrowed only inside getPixels. Use a
  // separate array for every transferred band or preview. Other layouts
  // retain the SDK export and its color-channel mapping.
  const plain=!seekableHeapBytes&&!mapPq&&(['WEBP','JXL','HEIC'].includes(format)||(format==='JPEG'&&managedJpeg?.channels===3&&managedJpeg.icc===true))&&
   MEDIA_RESOURCE_PINS.magick.sha256==='5393a3ae339a9b165a60ebc0fd5f71ff7a3471d1790e44e22a6ec1ecbf06ffca'&&
   m.Quantum.depth===8&&image.depth===8&&image.classType===m.ClassType.Direct&&
   image.colorSpace===m.ColorSpace.sRGB&&image.channelCount===3&&image.hasAlpha===false&&
   image.getPixels(pixels=>[m.PixelChannel.Red,m.PixelChannel.Green,m.PixelChannel.Blue]
    .every((channel,index)=>pixels.getChannelIndex(channel)===index));
  const readRgb=(y,rows)=>image.getPixels(pixels=>{
   if(plain){
    const area=pixels.getReadOnlyArea(0,y,image.width,rows);
    if(area instanceof Uint8Array&&area.byteOffset>0&&area.length===image.width*rows*3)return area.slice();
   }
   return pixels.toByteArray(0,y,image.width,rows,'RGB');
  });
  const openingPixels=await managedOpeningPreview({width:image.width,height:image.height,readRows:readRgb,transform:mapPq});
  await preview({pixels:openingPixels,sourceWidth:image.width,sourceHeight:image.height,orientation:1,decoder:'ImageMagick shared SDR preview',presentationOnly:true});
  provenance={decoder:'ImageMagick-7.1.2-32/magick-wasm-0.0.44',format:header.format,sourceFormat:header.sourceFormat,chroma:header.chroma,sourceSize:[sourceWidth,sourceHeight],orientation:header.orientation,orientationApplied:true,analysisDepth:8,sourceSamples,sourceSamplesLimitation,...(profileIdentity?{colorConversion:'verified RGB8 identity to sRGB'}:{}),icc:profileIdentity?'sRGB-equivalent RGB8; no transform':profile?'converted to sRGB':'absent; native RGB conversion',frames:'first image only',alpha:image.hasAlpha?'present, RGB channels retained without alpha':'absent',cicp:profile?null:cicp,...(managedJpeg?.channels===4?{sourceColorSpace:managedJpeg.sourceColorSpace,sourceChannels:4,adobeColorTransform:managedJpeg.adobeColorTransform,nativeJpegVerified:false,colorConversion:profile?'embedded CMYK ICC to sRGB':'ImageMagick native CMYK to sRGB'}:{}),...(managedTiff?{sourceColorSpace:'CMYK',sourceChannels:4,sourceDepth:managedTiff.depth,depth:managedTiff.depth,nativeTiffVerified:false,colorConversion:profile?'embedded CMYK ICC to sRGB':'ImageMagick native CMYK to sRGB'}:{})};
  const bandRows=seekableHeapBytes?Math.min(32,Math.floor(bandBytes/(image.width*3))):
   plain?Math.max(1,Math.floor(1024**2/(image.width*3))):32;
  for(let y=0;y<image.height;y+=bandRows){const rows=Math.min(bandRows,image.height-y);const rgb=readRgb(y,rows);requireValue(rgb instanceof Uint8Array&&rgb.length===image.width*rows*3,'Invalid decoded RGB band.');
   mapPq?.(rgb);
   await request('decoded-band',{bytes:rgb,y,rows,width:image.width,...(y===0?{rgb8Geometry}: {})},[rgb.buffer]);progress('decode',(y+rows)/image.height);
  }
 });return {header,provenance,...identity,...(admission.retainOriginal?{originalBytes:bytes}:{})};
}
function preparePqToSdr(cicp){
 const bt2020=cicp.split(/[\/,]/)[0]==='9',m1=2610/16384,m2=2523/32,c1=3424/4096,c2=2413/128,c3=2392/128;
 const lut=Float64Array.from({length:256},(_,i)=>{const p=(i/255)**(1/m2);return 10000/203*(Math.max(0,p-c1)/(c2-c3*p))**(1/m1);});
 const out=v=>Math.round(255*Math.max(0,Math.min(1,v<=.0031308?v*12.92:1.055*v**(1/2.4)-.055)));
 return rgb=>{for(let i=0;i<rgb.length;i+=3){const r=lut[rgb[i]],g=lut[rgb[i+1]],b=lut[rgb[i+2]];rgb[i]=out(bt2020?1.660491*r-.587641*g-.072850*b:r);rgb[i+1]=out(bt2020?-.124550*r+1.132900*g-.008350*b:g);rgb[i+2]=out(bt2020?-.018151*r-.100579*g+1.118730*b:b);}};
}
async function encode({width,height,format,quality,chroma,lossless=false,threads=1,compression=6,nativeBytes}){
 if(format==='avif'){
  const mt=globalThis.crossOriginIsolated&&typeof SharedArrayBuffer==='function'&&threads>1;
  const {default:create}=await import(mt?'../vendor/media/avif/avif-mt.js':'../vendor/media/avif/avif-st.js');
  const m=await create({workerCount:Math.min(threads,64)}),check=ok=>{if(!ok)throw new EngineError('ENCODE_FAILED',m.UTF8ToString(m._public_avif_error()));};let pointer=0;
  try{check(m._public_avif_open(width,height,Number(chroma),Number(lossless)));pointer=m._malloc(width*32*3);if(!pointer)throw new EngineError('MEMORY_ALLOCATION','AVIF row allocation failed.');
   for(let y=0;y<height;y+=32){const rows=Math.min(32,height-y),{bytes}=await request('source-band',{y,rows,width});m.HEAPU8.set(bytes,pointer);check(m._public_avif_rows(pointer,rows));progress('prepare-avif',(y+rows)/height);}
   progress('encode-avif',0);check(m._public_avif_encode(quality,mt?Math.min(threads,64):1));progress('encode-avif',1);
   const bytes=m.HEAPU8.subarray(m._public_avif_output(),m._public_avif_output()+m._public_avif_size());
   return await output(bytes,{format,mime:'image/avif',width,height,chroma:lossless?'444':chroma,quality:lossless?100:quality,lossless,...(lossless?{depth:8,transfer:'sRGB',primaries:'BT.709',matrix:'identity'}:{depth:10,transfer:'PQ',primaries:'BT.2020',sdrWhiteNits:203}),gainMap:false,grid:width>2048||height>2048?{columns:Math.ceil(width/2048),rows:Math.ceil(height/2048)}:null,encoder:'libavif-1.4.2/libaom-3.14.1',threads:mt?Math.min(threads,64):1,heapBytes:m.HEAPU8.byteLength});
  }finally{if(pointer)m._free(pointer);m._public_avif_close();}
 }
 if(format==='heic'){
  if(lossless)chroma='444';
  if(!globalThis.crossOriginIsolated||typeof SharedArrayBuffer!=='function')throw new EngineError('ISOLATION_REQUIRED','HEIC encoding requires cross-origin isolation. Open the dedicated SHERLOQ application page.');
  const {default:create}=await import('../vendor/media/heic/heic-enc.js'),m=await create();
  const columns=Math.ceil(width/2048),rows=Math.ceil(height/2048),grid=columns*rows>1;
  const cellWidth=grid?Math.min(2048,Math.max(64,Math.ceil(width/64)*64)):width,cellHeight=grid?Math.min(2048,Math.max(64,Math.ceil(height/64)*64)):height;
  const data=new Uint8Array(cellWidth*cellHeight*4),cells=[];
  for(let cy=0;cy<rows;cy++)for(let cx=0;cx<columns;cx++){
   const x=cx*cellWidth,y=cy*cellHeight,actualWidth=Math.min(cellWidth,width-x),actualHeight=Math.min(cellHeight,height-y);
   for(let row=0;row<actualHeight;row+=32){const count=Math.min(32,actualHeight-row),{bytes}=await request('source-band',{x,y:y+row,rows:count,width:actualWidth});
    for(let r=0;r<count;r++){const target=(row+r)*cellWidth*4;for(let c=0;c<cellWidth;c++){const a=(r*actualWidth+Math.min(c,actualWidth-1))*3,b=target+c*4;data[b]=bytes[a];data[b+1]=bytes[a+1];data[b+2]=bytes[a+2];data[b+3]=255;}}
   }
   const last=data.subarray((actualHeight-1)*cellWidth*4,actualHeight*cellWidth*4);for(let row=actualHeight;row<cellHeight;row++)data.set(last,row*cellWidth*4);
   progress('encode-heic',(cy*columns+cx)/(columns*rows));
   const bytes=m.encode(data,cellWidth,cellHeight,{quality:lossless?100:quality,lossless,preset:'medium',tune:'ssim',tuIntraDepth:2,complexity:50,chroma,sharpYUV:false,bitDepth:8});
   if(!(bytes instanceof Uint8Array))throw new EngineError('ENCODE_FAILED',typeof bytes==='string'?bytes:'HEIC encoder failed.');
   if(!grid)return output(bytes,{format,mime:'image/heic',width,height,chroma,quality:lossless?100:quality,lossless,depth:8,encoder:'icodec-0.6.0/libheif-1.19.1/x265-4.0'});
   cells.push(heicCell(bytes));progress('encode-heic',cells.length/(columns*rows));
  }
  const packed=heicGrid(cells,{width,height,columns,rows});return outputParts(packed.parts,{format,mime:'image/heic',width,height,chroma,quality:lossless?100:quality,lossless,depth:8,grid:{columns,rows,cellWidth,cellHeight},encoder:'icodec-0.6.0/libheif-1.19.1/x265-4.0'});
 }
 requireValue(format==='webp'||format==='tiff','Unsupported media export format.');
 const m=await magick();m.ResourceLimits.memory=BigInt(nativeBytes);m.ResourceLimits.maxMemoryRequest=BigInt(nativeBytes);
 const profile=await readVerifiedMediaResource('srgb');
 return m.ImageMagick.read(m.MagickColors.Black,width,height,async image=>{
  for(let y=0;y<height;y+=32){const rows=Math.min(32,height-y),{bytes}=await request('source-band',{y,rows,width});image.getPixels(pixels=>pixels.setArea(0,y,width,rows,bytes));progress('prepare-'+format,(y+rows)/height);}
  image.depth=8;image.setProfile('icc',profile);
  if(format==='tiff'){
   image.settings.compression=compression===0?m.CompressionMethod.NoCompression:m.CompressionMethod.Zip;image.settings.depth=8;image.settings.colorType=m.ColorType.TrueColor;image.quality=compression*10;image.settings.setDefine('tiff:rows-per-strip','32');image.settings.setDefine('tiff:predictor','2');progress('encode-tiff',0);
   return image.write(m.MagickFormat.Tiff,bytes=>output(bytes,{format,mime:'image/tiff',width,height,chroma:'444',lossless:true,depth:8,transfer:'sRGB',compression:compression===0?'None':'Deflate',compressionLevel:compression,encoder:'magick-wasm-0.0.44/libtiff'}));
  }
  image.quality=lossless?100:quality;image.settings.setDefine('webp:lossless',String(lossless));image.settings.setDefine('webp:method','4');
  // ImageMagick maps quality to near-lossless too; explicit lossless must
  // preserve every RGB sample, irrespective of the last lossy quality setting.
  progress('encode-webp',0);
  return image.write(m.MagickFormat.WebP,bytes=>output(bytes,{format,mime:'image/webp',width,height,chroma:lossless?'444':'420',quality:lossless?100:quality,lossless,depth:8,encoder:'magick-wasm-0.0.44/libwebp-1.6.0'}));
 });
}
self.onmessage=async event=>{
 let data;
 try{data=event.data;}catch{return unreadable('message','unreadable-data');}
 if(data==null)return unreadable('message','null-data');
 if(data.reply){
  const item=pending.get(data.reply);
  if(!item)return unreadable('message','unknown-reply');
  pending.delete(data.reply);
  try{data.error?item.reject(deserializeEngineError(data.error)):item.resolve(data.value);}
  catch(error){item.reject(error);}
  return;
 }
 try{
  const value=await(data.action==='decode'?decode(data.payload):data.action==='encode'?encode(data.payload):Promise.reject(new EngineError('INVALID_INPUT','Unknown media operation.')));
  if(value?.kind==='hp-source-handoff'&&value.sourceIntegrity){
   self.postMessage({done:true,value},[value.sourceIntegrity.states.buffer]);
  }else self.postMessage({done:true,value});
 }
 catch(error){self.postMessage({error:serializeEngineError(error,'MEDIA_CODEC_FAILED')});}
};
