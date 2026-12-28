import {processingOf,outputOptions,recipeFor,attachView} from './export-recipe.js?v=0.38.0';
import {processingStem} from './export-label.js?v=0.38.0';
export {rememberProcessing,rememberDisplay} from './export-recipe.js?v=0.38.0';

export function processingReportName(report,operation){
 return processingStem(processingOf(report,operation))+'-report.json';
}
export function analysisExport(report,operation,view,surface,source){
 const processing=processingOf(report,operation);
 if(processing.regions?.length||processing.selection?.regions?.length){
  const {width,height}=source??{};
  if(Number.isInteger(width)&&width>0&&Number.isInteger(height)&&height>0)processing.sourceSize={width,height};
 }
 if(view&&/^[a-z0-9_.-]+$/i.test(view))processing.display=view;
 return attachView(processing,surface);
}
function adoptionFor(artifact,blob){
 const originalBytes=artifact.blob.size;
 // The manager admits the entire tagged file, whose slices keep the old
 // backing alive. The old owner must still release exactly its own credit.
 return receipt=>{
  if(receipt?.bytes!==blob.size||receipt.storage==='memory'&&receipt.memoryCreditBytes<blob.size){
   throw Object.assign(Error('Incomplete annotated file adoption.'),{code:'EXPORT_ADOPTION_INVALID'});
  }
  return artifact.adoptPreparedFile({...receipt,bytes:originalBytes});
 };
}
async function tagged(blob,processing,report,options,descriptor,signal,suffix=''){
 const output=outputOptions(options,descriptor);
 const nativeMini=suffix==='-7c-rgb16'&&processing.sherloq?.effectiveMode==='mini';
 const stem=processingStem(processing,output)+(nativeMini?'-rgb16':suffix);
 const recipe=recipeFor(report,processing,output,stem);
 const {embedProcessing}=await import('./export-xmp.js?v=0.38.0');
 const annotated=await embedProcessing(blob,recipe,signal);
 return {blob:annotated,name:stem+'.'+output.format};
}
export async function writeProcessed({output,processing,report,options,signal,write,current,suffix,surface}){
 const dimensions=output.descriptor??(!options.resize&&surface?{width:surface.width,height:surface.height}:null);
 const {blob,name}=await tagged(output.blob,processing,report,options,dimensions,signal,suffix);
 signal?.throwIfAborted();
 if(!current()){await output.cleanup?.();return false;}
 // Native descriptor hashes and IDs identify the encoder output. They cannot
 // identify the new container. The download manager only needs the backing.
 const {descriptor,adoptPreparedFile,...backing}=output;
 const artifact={...backing,blob,...(descriptor?{rasterDescriptor:descriptor}:{}),
  ...(adoptPreparedFile?{adoptPreparedFile:adoptionFor(output,blob)}:{})};
 await write(artifact,name,{signal});
 return true;
}

export async function annotateBatchResult(output,report,signal){
 const {conversion:c}=output;
 const processing=processingOf(report,report.toolId);
 const [width,height]=c.dimensions;
 const {blob}=await tagged(output.blob,processing,report,{...c.options,format:c.format},{width,height},signal);
 const {createSHA256}=await import('./unified-engine/vendor/hash-wasm/hashes.js');
 const hash=await createSHA256();
 hash.init();
 const reader=blob.stream().getReader();
 try{
  for(;;){
   signal?.throwIfAborted();
   const part=await reader.read();
   if(part.done)break;
   hash.update(part.value);
  }
  signal?.throwIfAborted();
 }finally{reader.releaseLock();}
 return {blob,conversion:{...c,encodedSha256:hash.digest('hex'),bytes:blob.size,
  scientificSourceCompatible:false,processingMetadata:'sherloq.processing/1'}};
}
