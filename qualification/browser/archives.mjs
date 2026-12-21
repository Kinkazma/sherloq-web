// Export checks for known, opaque RGB test charts. All byte handles
// belong to the page. Return only counts, timings and cryptographic digests.
import {makeInputs,hashFile} from './inputs.mjs';
import {createLifecycle,workReporter} from './lifecycle.mjs';
import {observeRoute} from './backend.mjs';
import {inspectPng,pngBands,openHash} from '../science/scientific.mjs';

const tools=['colors.pca','inspection.histogram','ela.classic','detail.gradient','ela.bitrate'];
const gradients=['sobel','krawetz','disk','central','prewitt','scharr','farid','gaussian','kirsch'];
const dimensions=new Map([[1,[1000,1000]],[10,[4000,2500]],[30,[6000,5000]]]);
const combinedSizes=[1,10,30];
const slots=tools.map((_,i)=>i);
const manifestPath='sherloq-batch.json',pdfPath='rapport-SHERLOQ.pdf',MiB=1024**2;
const digest=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const now=()=>performance.now();
const equal=(a,b)=>a===b || !!a&&!!b&&typeof a==='object'&&typeof b==='object'&&
  Array.isArray(a)===Array.isArray(b)&&Object.keys(a).length===Object.keys(b).length&&
  Object.keys(a).every(k=>Object.hasOwn(b,k)&&equal(a[k],b[k]));
class ArchiveError extends Error {}
function check(ok,code){if(!ok)throw new ArchiveError(code);}

export function validArchiveCase({row,modes,sample,collect}) {
  const {scenario,gradient,members}=row?.params??{};
  if(members!==undefined&&(collect!==true||!Array.isArray(members)||!members.length||
      !equal(members,tools.filter(id=>members.includes(id)))))return false;
  const details={scenario,gradient,...(members!==undefined&&{members})};
  const validSize=scenario==='combined'?
    row.sizeMP===41&&equal(row.params,{...details,sizes:combinedSizes}):
    ['grouped','isolated','both'].includes(scenario)&&dimensions.has(row.sizeMP)&&
      equal(row.params,details);
  return row?.kind==='archive'&&row.operation==='batch.archive'&&row.config==='batch.archive'&&
    row.fixture==='color-chart'&&row.runnable===true&&validSize&&
    (row.seed===undefined||row.seed===112)&&row.series===undefined&&row.sample===undefined&&!sample&&
    equal(modes,['cpu'])&&gradients.includes(gradient)&&
    row.id==='batch.archive-'+scenario+'-'+row.sizeMP+'mp';
}

function archiveRecipes(api,method,members=tools){
  const recipes=members.map(id=>({...structuredClone(api.catalogRecipe(id)),backend:'cpu'}));
  check(recipes.every((r,i)=>r.id===members[i]&&r.operation===members[i]&&r.kind==='view'&&
    (r.id!=='ela.bitrate'||equal(r.params,{removed:1}))),'CATALOG_RECIPE');
  const gradient=recipes.find(r=>r.id==='detail.gradient');
  if(gradient)Object.assign(gradient.params,{method,intensity:method==='sobel'?95:0,
    kernelSize:method==='farid'?5:method==='gaussian'?9:3,border:method==='krawetz'?'omit':'reflect'});
  return recipes;
}

// Independent reader for exactly the small ZIP32 subset emitted here:
// contiguous files, UTF-8/ASCII, STORE or raw DEFLATE, no extra fields.
// Validate both directories and each expanded stream before trusting paths.
const table=Uint32Array.from({length:256},(_,c)=>{
  for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);
  return c;
});
const utf8=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
const u16=(v,p)=>v.getUint16(p,true),u32=(v,p)=>v.getUint32(p,true);

async function header(file,offset,length){
  check(offset>=0&&offset+length<=file.size,'ZIP_HEADER_RANGE');
  const bytes=await file.slice(offset,offset+length).arrayBuffer();
  check(bytes.byteLength===length,'ZIP_HEADER_LENGTH');
  return new DataView(bytes);
}

async function member(body,method,size,crc,retain,timely,trace){
  const hash=await openHash(),chunks=[];
  let stream=body.stream(),length=0,state=0xffffffff,done=false;
  if(method===8)stream=stream.pipeThrough(new DecompressionStream('deflate-raw'));
  const reader=stream.getReader();
  let pieces=0;
  try{
    while(!done){
      timely();
      if(pieces<2)await trace('zip-read',{expanded:length,pieces});
      const chunk=await reader.read();
      if(chunk.done){done=true;break;}
      const bytes=chunk.value;
      pieces++;
      length+=bytes.length;
      check(length<=size,'ZIP_EXPANDED_SIZE');
      for(let j=0;j<bytes.length;j++)state=table[(state^bytes[j])&255]^(state>>>8);
      hash.update(bytes);
      if(retain&&method===8)chunks.push(bytes);
    }
  }finally{
    // This local stream is never reused. WebKit has been observed stuck
    // inside releaseLock() on a drained reader. Cancel only unfinished I/O.
    if(!done)await reader.cancel();
  }
  check(length===size,'ZIP_EXPANDED_SIZE');
  check(((state^0xffffffff)>>>0)===crc,'ZIP_CRC');
  const sha256=hash.digest('hex');
  await trace('zip-crc',{expanded:length,pieces,sha256});
  return {size,sha256,blob:retain?(method===0?body:new Blob(chunks)):null};
}

export {inventory as readBatchZip};
async function inventory(zip,expectedCount,timely,trace,capture){
  check(zip instanceof Blob&&zip.size>=22&&zip.size<=1024*MiB,'ZIP_SIZE');
  const end=await header(zip,zip.size-22,22);
  const count=u16(end,10),bytes=u32(end,12),directory=u32(end,16);
  check(u32(end,0)===0x06054b50&&u32(end,4)===0&&u16(end,8)===count&&
    (capture?count<=128:count===expectedCount)&&
    u16(end,20)===0&&bytes<=65536&&directory+bytes===zip.size-22,'ZIP_DIRECTORY');
  const central=await header(zip,directory,bytes),files=new Map(),names=new Set();
  let at=0,local=0,expandedBytes=0;
  for(let i=0;i<count;i++){
    timely();
    check(at+46<=bytes&&u32(central,at)===0x02014b50,'ZIP_ENTRY');
    const flags=u16(central,at+8),method=u16(central,at+10),crc=u32(central,at+16);
    const compressed=u32(central,at+20),size=u32(central,at+24),length=u16(central,at+28);
    check([0,0x800].includes(flags)&&[0,8].includes(method)&&compressed>0&&size>0&&
      (method===8||compressed===size)&&u32(central,at+30)===0&&u16(central,at+34)===0&&
      u32(central,at+42)===local&&length>0&&length<=1024&&at+46+length<=bytes,'ZIP_FIELDS');
    const name=new Uint8Array(central.buffer,at+46,length),path=utf8.decode(name);
    const key=path.normalize('NFC').toLowerCase();
    check(!names.has(key)&&!/[\\:\x00-\x1f]/.test(path)&&
      path.split('/').every(part=>part&&part!=='.'&&part!=='..')&&
      (flags===0x800||name.every(x=>x<128)),'ZIP_NAME');
    names.add(key);
    const png=path.endsWith('.png'),meta=path===manifestPath,pdf=path===pdfPath;
    expandedBytes+=size;
    check((png||pdf||path.endsWith('.json'))&&(!png||method===0)&&
      size<=(png?128:pdf?4:meta?8:32)*MiB&&expandedBytes<=1024*MiB,'ZIP_MEMBER_LIMIT');
    const start=local+30+length;
    check(start+compressed<=directory,'ZIP_OFFSET');
    const details={member:i+1,members:count,format:png?'png':pdf?'pdf':meta?'manifest':'json',
      compressed,bytes:size,method};
    if(capture)capture.last=details;
    else await trace('zip-member',details);
    const h=await header(zip,local,30+length);
    check(u32(h,0)===0x04034b50&&u16(h,6)===flags&&u16(h,8)===method&&u32(h,14)===crc&&
      u32(h,18)===compressed&&u32(h,22)===size&&u16(h,26)===length&&u16(h,28)===0&&
      name.every((b,j)=>b===h.getUint8(30+j)),'ZIP_LOCAL');
    if(capture){
      // The response contains the producer's declared CRC and the measured
      // digest of the stored bytes. No raster, PDF or filename leaves the page.
      // No extra stream or lock is needed to read a ZIP directory.
      const item={format:details.format,bytes:size,declaredCRC32:crc,method,compressed};
      if(method===0&&size<=4*MiB)item.sha256=await hashFile(zip.slice(start,start+size));
      capture.directory.push(item);
      delete capture.last;
    }else{
      files.set(path,await member(zip.slice(start,start+compressed),method,size,crc,png||meta||pdf,timely,
        (step,evidence)=>trace(step,{...details,...evidence})));
    }
    local=start+compressed;
    at+=46+length;
  }
  check(local===directory&&at===bytes,'ZIP_TRAILING');
  return {files,expandedBytes};
}

// Compare opaque pixels, including conversions between gray/RGB and RGBA.
// inspectPng verifies all chunk CRCs, raster size and decoded samples.
async function rgbDigest(blob,sha256,width,height,timely){
  const meta=await inspectPng(blob);
  check(meta.hash===sha256&&meta.width===width&&meta.height===height&&meta.bitDepth===8,'PNG_IDENTITY');
  if(meta.colorType===2)return meta.sampleSha256;
  const hash=await openHash();
  for await(const {channels,pixels} of pngBands(blob)){
    timely();
    const rgb=new Uint8Array(3*pixels.length/channels);
    for(let i=0,j=0;i<pixels.length;i+=channels,j+=3){
      if(channels===2||channels===4)check(pixels[i+channels-1]===255,'PNG_TRANSPARENCY');
      rgb[j]=pixels[i];
      rgb[j+1]=pixels[i+(channels>2?1:0)];
      rgb[j+2]=pixels[i+(channels>2?2:0)];
    }
    hash.update(rgb);
  }
  return hash.digest('hex');
}

async function pdfText(api,blob,timely,trace){
  const {pdfjs}=await api.batchLibraries();
  const task=pdfjs.getDocument({data:new Uint8Array(await blob.arrayBuffer()),isEvalSupported:false,
    disableFontFace:true,useWasm:false,useSystemFonts:true,stopAtErrors:true});
  const pages=[];
  try{
    await trace('pdf-load');
    const doc=await task.promise;
    check(doc.numPages>0&&doc.numPages<=8,'PDF_PAGES');
    for(let i=1;i<=doc.numPages;i++){
      timely();
      await trace('pdf-page',{page:i,pages:doc.numPages});
      const page=await doc.getPage(i);
      try{pages.push((await page.getTextContent()).items.map(x=>x.str??'').join(' '));}
      finally{page.cleanup();}
    }
  }finally{
    try{await trace('pdf-close');}
    finally{await task.destroy();}
  }
  return pages;
}

const normalize=s=>s.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]/g,'');
function reportPages(pages,recipes,selected,studies){
  check(pages.length>0&&pages.length<=8&&pages.every(p=>normalize(p).includes('sherloqtraitementparlot')),
    'PDF_HEADER');
  const text=normalize(pages.join(' '));
  check(text.includes('rapportdulot')&&!text.includes('lotinterrompu')&&
    !text.includes('analysenonlancee'),'PDF_REPORT');
  for(const [i,r] of recipes.entries()){
    check(typeof r.fr==='string'&&normalize(r.fr).length>4&&
      text.includes(normalize(r.fr))===selected.includes(i),'PDF_RECIPES');
  }
  if(selected.includes(3))check(text.includes(normalize(recipes[3].params.method)),'PDF_GRADIENT');
  const report={pdfPages:pages.length,pdfMethods:selected.length};
  if(studies.length>1){
    const names=studies.map(s=>normalize(s.name));
    check(new Set(names).size===studies.length&&names.every(s=>s&&text.includes(s))&&
      text.split('imagesterminees11').length===studies.length+1,'PDF_STUDIES');
    report.pdfStudies=studies.length;
  }
  return report;
}

function checkConfiguration(configuration,recipes,selected){
  check(configuration?.options?.scientificFiltering===false&&configuration?.recipes?.length===selected.length&&
    selected.every((slot,i)=>{
      const r=configuration.recipes[i],expected=recipes[slot];
      return r?.id===expected.id&&r.operation===expected.operation&&r.backend==='cpu'&&
        equal(r.params,expected.params)&&equal(r.signal,expected.signal);
    }),'RECIPE_CONFIGURATION');
}

function checkPhoto(image,source,selected){
  check(image?.id===source.id&&image.selected===true&&image.state==='done'&&image.score?.incomplete===false&&
    image.width===source.width&&image.height===source.height&&image.sourceSha256===source.sourceSha256&&
    image.hash===source.hash&&digest(image.hash)&&image.runs?.length===selected.length&&
    !image.finalDisplay?.error&&!image.history?.length&&!image.pendingCurrentAttempt,'PHOTO_STATE');
}

function recipeFiles(run,recipe,image,slot){
  check(run?.status==='done'&&!run.error&&!run.exportError&&!run.partial&&run.kind==='view'&&
    run.toolId===recipe.id&&run.operation===recipe.operation&&run.backend==='cpu'&&
    equal(run.params,recipe.params)&&equal(run.effectiveParams,recipe.params)&&
    equal(run.signal,recipe.signal)&&run.provenance?.originalSha256===image.sourceSha256,'RECIPE_RESULT');
  const proof=run.resumeEvidence,replay=proof?.files?.metadata;
  check(proof?.schema==='sherloq.batch-resume-evidence/1'&&proof?.version===1&&
    proof.width===image.width&&proof.height===image.height&&proof.pixelHash===image.hash&&
    proof.sourceSha256===image.sourceSha256&&typeof proof.recipeSignature==='string'&&
    typeof replay==='string'&&replay.endsWith('.json')&&Object.keys(proof.files).length===1,'REPLAY_DESCRIPTOR');
  let signature;
  try{signature=JSON.parse(proof.recipeSignature);}catch{throw new ArchiveError('REPLAY_RECIPE');}
  check(equal(signature,{operation:recipe.operation,params:recipe.params,signal:recipe.signal,
    backend:'cpu',view:run.view??null}),'REPLAY_RECIPE');
  const files=run.files,png=files?.find(f=>f.endsWith('.png'))??null;
  const json=files?.find(f=>f.endsWith('.json')&&f!==replay);
  check(files?.length===(slot===1?2:3)&&new Set(files).size===files.length&&
    files.includes(replay)&&json&&(png!==null)===(slot!==1),'RECIPE_FILES');
  return {json,replay,png};
}

async function parse(blob,max){
  check(blob instanceof Blob&&blob.size>0&&blob.size<=max*MiB,'JSON_LENGTH');
  try{return JSON.parse(utf8.decode(await blob.arrayBuffer()));}
  catch{throw new ArchiveError('JSON_DECODE');}
}

function checkHistogram(data,n){
  check(Array.isArray(data?.bins)&&data.bins.length===1024&&
    Array.isArray(data.cumulative)&&data.cumulative.length===1024,'HISTOGRAM_LAYOUT');
  for(let i=0,total=0;i<1024;i++){
    if(i%256===0)total=0;
    const value=data.bins[i];
    total+=value;
    check(Number.isSafeInteger(value)&&value>=0&&total<=n&&data.cumulative[i]===total&&
      (i%256!==255||total===n),'HISTOGRAM_COUNTS');
  }
}

async function originalRecords({image,frame,identity,artifacts,stored,recipes,raster,timely}){
  const records=[];
  checkPhoto(image,identity,slots);
  for(const [slot,run] of image.runs.entries()){
    timely();
    const {json,replay,png}=recipeFiles(run,recipes[slot],image,slot);
    for(const path of run.files)check(stored.delete(path),'NATIVE_OWNER');
    const result=await artifacts.get(json),proof=await artifacts.get(replay);
    const raw=await parse(result,32),evidence=await parse(proof,8);
    check(raw?.status==='ok'&&raw.operation===run.operation&&
      raw.provenance?.originalSha256===image.sourceSha256,'JSON_IDENTITY');
    if(slot===1)checkHistogram(raw.data,image.width*image.height);
    check(['schema','version','sourceSha256','pixelHash','width','height','recipeSignature']
      .every(key=>evidence?.[key]===run.resumeEvidence[key])&&equal(evidence.entries,[])&&
      !evidence.scientificArrays,'REPLAY_CONTENT');
    const observed=run.metrics?.usefulWork?.actualBackend;
    const recipe={operation:run.operation,params:structuredClone(run.params),requestedBackend:run.backend,
      effectiveParams:structuredClone(run.effectiveParams),observedBackend:
        ['cpu','webgpu','hybrid','mixed','wasm'].includes(observed)?observed:observed?'unknown':null};
    const record={slot,recipe,jsonSha256:await hashFile(result),replaySha256:await hashFile(proof),
      pngSha256:null,pixelSha256:null};
    if(png){
      const blob=await artifacts.get(png);
      check(blob instanceof Blob&&blob.size>0&&blob.size<=128*MiB,'NATIVE_PNG');
      record.pngSha256=await hashFile(blob);
      record.pixelSha256=await raster(blob,record.pngSha256,frame);
    }
    records.push(record);
  }
  return records;
}

// Project exactly one completed result, without rerunning a method or
// retaining a second artifact store. A five-method resume plan would be
// misleading here. The selected method's own replay file is still required.
function projection(api,model,slot,record){
  if(slot===-1)return model;
  check(model.images.length===1,'ISOLATION_CONTEXT');
  const original=model.images[0];
  let runs,recipes;
  if(record){
    // The positions of runs and recipes can differ after an incident. A
    // missing or ambiguous identity must not select a neighbouring result.
    runs=(original.runs??[]).filter(r=>r?.toolId===record.requestedTool);
    recipes=(model.configuration?.recipes??[]).filter(r=>r?.id===record.requestedTool);
    record.matchingRuns=runs.length;
    record.matchingRecipes=recipes.length;
    if(runs.length===1){
      record.observedTool=tag(runs[0].toolId);
      record.observedOperation=tag(runs[0].operation);
    }
    check(runs.length===1,runs.length?'AMBIGUOUS_RUN':'MISSING_RUN');
    check(recipes.length===1,recipes.length?'AMBIGUOUS_RECIPE':'MISSING_RECIPE');
    check(record.observedOperation===record.requestedTool&&recipes[0].operation===record.requestedTool,
      'ISOLATION_IDENTITY');
  }else{
    runs=[original.runs[slot]];
    recipes=[model.configuration.recipes[slot]];
  }
  const allowed=new Set(runs[0].files);
  const image={...original,runs,score:api.imageScore(runs)};
  for(const key of ['resumeState','restored','history','finalDisplay','resultDisplay'])delete image[key];
  const configuration={...model.configuration,recipes};
  const subset={...model,configuration,images:[image],comparisons:[],archivedComparisons:[],resumeEvents:[],
    results:api.studyScores(model.studies,[image],configuration.options),
    artifacts:{keys:()=>allowed.values(),has:path=>allowed.has(path)&&model.artifacts.has(path),
      get:path=>{check(allowed.has(path),'ISOLATION_PATH');return model.artifacts.get(path);}}};
  delete subset.resumePlan;
  return subset;
}

async function inspectArchive({slot,zip,model,recipes,frames,identities,raster,readPdf,timely,trace}){
  const selected=slot===-1?slots:[slot],count=frames.length;
  const pngCount=count*(2+selected.filter(i=>i!==1).length);
  const entries=2+2*count*selected.length+pngCount;
  const {files,expandedBytes}=await inventory(zip,entries,timely,trace);
  await trace('manifest',{members:entries,bytes:expandedBytes});
  const take=path=>{
    const f=files.get(path);
    check(f&&files.delete(path),'ZIP_MISSING_OR_SHARED');
    return f;
  };
  const manifestFile=take(manifestPath),pdf=take(pdfPath),manifest=await parse(manifestFile.blob,8);
  check(manifest?.schema==='sherloq.batch/1'&&manifest.archiveLayout==='flat/1'&&
    manifest.images?.length===count&&manifest.studies?.length===count&&!manifest.cancelled&&
    manifest.startedAt===model.startedAt&&manifest.finishedAt===model.finishedAt&&
    equal(manifest.comparisons,[])&&equal(manifest.archivedComparisons,[])&&equal(manifest.errors,[])&&
    manifest.imageExportSettings?.format==='png'&&manifest.imageExportSettings.resize===false&&
    manifest.archiveRasterConversions?.length===pngCount,'MANIFEST');
  checkConfiguration(manifest.configuration,recipes,selected);
  const conversions=new Map(manifest.archiveRasterConversions.map(c=>[c?.files?.visual,c]));
  check(conversions.size===pngCount,'CONVERSION_COUNT');
  const members=[];
  for(const [index,frame] of frames.entries()){
    await trace('images',{frame:index+1});
    const data=await archivedFrame({manifest,index,identity:identities[index],frame,selected,recipes,
      conversions,take,raster,timely});
    members.push(count===1?data:{index,...data});
  }
  check(!files.size,'ZIP_ORPHAN');
  await trace('pdf',{bytes:pdf.size});
  const report=reportPages(await readPdf(pdf.blob),recipes,selected,model.studies);
  timely();
  await trace('hash',{bytes:zip.size});
  return {slot,entries,bytes:zip.size,expandedBytes,crcVerified:entries,hashedFiles:entries,pngCount,...report,
    sha256:await hashFile(zip),manifestSha256:manifestFile.sha256,pdfSha256:pdf.sha256,
    ...(count===1?members[0]:{frames:members})};
}

async function archivedFrame({manifest,index,identity,frame,selected,recipes,conversions,take,raster,timely}){
  const image=manifest.images[index],study=manifest.studies[index];
  checkPhoto(image,identity,selected);
  check(study?.id===identity.studyId&&study.kind==='image'&&!study.errors?.length&&
    image.occurrences?.length===1&&image.occurrences[0].studyId===study.id,'MANIFEST_STUDY');
  if(manifest.images.length>1)check(study.name===identity.studyName&&study.completed===1&&
    study.selected===1&&study.status==='no-signal','MANIFEST_COMPLETION');
  if(selected.length===1)check(!manifest.resumePlan&&!image.resumeState&&!image.history?.length,
    'ISOLATION_CONTEXT');
  async function converted(path,role,originalSha256,pixelSha256,owner){
    const folder={source:'images/',result:'resultats/images/','document-image':'documents/'}[role];
    check(typeof path==='string'&&path.startsWith(folder)&&path.endsWith('.png'),'PNG_PATH');
    const entry=take(path),c=conversions.get(path),shape=[frame.width,frame.height];
    check(c?.schema==='sherloq.batch-image-conversion/1'&&c.role===role&&c.format==='png'&&
      c.mime==='image/png'&&c.originalSha256===originalSha256&&c.encodedSha256===entry.sha256&&
      c.bytes===entry.size&&equal(c.dimensions,shape)&&equal(c.sourceDimensions,shape)&&
      c.lossless===true&&c.pixelsPreserved===true&&
      (role==='result'||equal(owner?.archiveSourceConversion,c)),'CONVERSION');
    if(role==='source')check(entry.sha256===frame.inputSha256&&c.encodedSourcePreserved===true&&
      c.scientificSourceCompatible===true,'SOURCE_BYTES');
    const actual=await raster(entry.blob,entry.sha256,frame);
    check(actual===pixelSha256,'PIXELS_CHANGED');
    return {sha256:entry.sha256,pixelSha256:actual};
  }
  const source=await converted(image.archivePath,'source',frame.inputSha256,frame.sourcePixelSha256,image);
  const document=await converted(study.archivePath,'document-image',frame.inputSha256,frame.sourcePixelSha256,study);
  const methods=[];
  for(const [i,index] of selected.entries()){
    timely();
    const run=image.runs[i],native=frame.native[index];
    const {json,replay,png}=recipeFiles(run,recipes[index],image,index);
    check([json,replay].every(path=>path.startsWith('resultats/donnees/')),'DATA_PATH');
    const jsonSha256=take(json).sha256,replaySha256=take(replay).sha256;
    check(jsonSha256===native.jsonSha256&&replaySha256===native.replaySha256,'METHOD_BYTES');
    const rasterFile=png?await converted(png,'result',native.pngSha256,native.pixelSha256):null;
    methods.push({slot:index,jsonSha256,replaySha256,pngSha256:rasterFile?.sha256??null,
      pixelSha256:rasterFile?.pixelSha256??null});
  }
  return {sourceSha256:source.sha256,documentSha256:document.sha256,
    documentPixelSha256:document.pixelSha256,methods};
}

// Build one chart at a time so that no two canvases are live together.
// Only the encoded inputs are handed to the product. IDs and study names
// are kept locally for cross-checks, never in the observation.
async function generateInputs(row,sizes,frames,inputs,timely){
  const files=[],hashes=[],truths=[];
  for(const [index,sizeMP] of sizes.entries()){
    timely();
    const part=await inputs({...row,sizeMP},null);
    const truth=part?.truths?.[0],frame=frames[index];
    check(part?.files?.length===1&&part.files[0]?.type==='image/png'&&
      part.hashes?.length===1&&digest(part.hashes[0])&&part.truths?.length===1&&
      truth?.synthetic===true&&truth.seed===112&&truth.fixture===row.fixture&&
      truth.width===frame.width&&truth.height===frame.height,'FIXTURE');
    frame.inputSha256=part.hashes[0];
    files.push(part.files[0]);
    hashes.push(frame.inputSha256);
    truths.push(truth);
  }
  check(new Set(hashes).size===sizes.length,'DUPLICATE_INPUT');
  return {files,hashes,truths};
}

async function importedIdentities(model,input,frames,timely){
  const count=frames.length,identities=[];
  check(model.images.length===count&&model.studies.length===count&&
    new Set(model.studies.map(s=>s.id)).size===count&&
    new Set(model.images.map(i=>i.id)).size===count,'INPUT_COUNT');
  for(const [index,frame] of frames.entries()){
    timely();
    const image=model.images[index],study=model.studies[index];
    check(study.kind==='image'&&image.width===frame.width&&image.height===frame.height&&
      image.occurrences?.length===1&&image.occurrences[0].studyId===study.id&&
      (count===1||study.name===input.files[index].name)&&
      await hashFile(image.blob)===frame.inputSha256,'INPUT_IDENTITY');
    identities.push({id:image.id,hash:image.hash,sourceSha256:frame.inputSha256,width:frame.width,
      height:frame.height,studyId:study.id,studyName:study.name});
  }
  return identities;
}

const tag=value=>typeof value==='string'&&/^[a-zA-Z0-9._-]{1,90}$/.test(value)?value:null;
const failure=(error,phase)=>({phase,code:error instanceof ArchiveError?error.message:
  tag(error?.code)??tag(error?.name)??'ARCHIVE_FAILED'});

function cleanupIncidents(error,owner){
  if(error?.cleanupError)owner.cleanupError=failure(error.cleanupError,'cleanup');
  if(Array.isArray(error?.cleanupFailures)&&error.cleanupFailures.length){
    owner.cleanupFailures=error.cleanupFailures.slice(0,8).map(e=>failure(e,'cleanup'));
    owner.cleanupError??=owner.cleanupFailures[0];
  }
}

// Observe what was produced, including partial work, without interpreting a
// histogram, model score or report. The host can replay the selected methods.
async function archiveFiles(run,slot,model,timely){
  const files=Array.isArray(run?.files)?run.files:[];
  const recipe={operation:tag(run?.operation),params:run?.params,effectiveParams:run?.effectiveParams,
    requestedBackend:tag(run?.backend),observedBackend:tag(run?.metrics?.usefulWork?.actualBackend)};
  const result={slot,recipe,toolId:tag(run?.toolId),reported:tag(run?.status),partial:!!run?.partial,route:observeRoute(run),
    fileCount:files.length,files:[]};
  if(run?.error)result.error=failure(run.error,'batch');
  if(run?.exportError)result.exportError=failure(run.exportError,'export');
  for(const path of files.slice(0,16)){
    timely();
    const item={role:path===run.resumeEvidence?.files?.metadata?'replay':path.endsWith('.png')?'png':
      path.endsWith('.json')?'json':'other'};
    result.files.push(item);
    try{
      const data=await model.artifacts.get(path);
      check(data instanceof Blob,'MISSING_MEMBER');
      item.bytes=data.size;
      item.sha256=await hashFile(data);
    }catch(error){item.error=failure(error,'native');}
  }
  return result;
}

async function collectArchives({row,timeout,progress},api,ports){
  const {scenario,gradient,members=tools}=row.params;
  const combined=scenario==='combined',sizes=combined?combinedSizes:[row.sizeMP];
  const recipes=archiveRecipes(api,gradient,members);
  const indices=recipes.map((_,i)=>i);
  const targets=combined||scenario==='grouped'?[-1]:scenario==='isolated'?indices:[-1,...indices];
  const frames=sizes.map((size,index)=>{
    const [width,height]=dimensions.get(size);
    return {index,width,height,native:[]};
  });
  const a={schema:'sherloq.archive-observation/1',scenario,tools:members,
    gradient:members.includes('detail.gradient')?gradient:null,sizes,frames,
    initial:[],ticks:[],records:[],expected:targets.length,attempted:0,exportCalls:0,saved:0,complete:false};
  const mode={requested:'cpu',backend:'cpu',actual:'unknown',functional:'failed',outputs:[],archive:a};
  const base={id:row.id,config:row.config,operation:row.operation,sizeMP:row.sizeMP,
    fixture:row.fixture,results:[mode]};
  const life=createLifecycle(),start=now(),controller=new AbortController();
  const advance=(phase,metrics={})=>progress?.({requested:'cpu',phase,...metrics});
  let model,runner,phase='input';
  const timer=timeout===null?undefined:setTimeout(()=>{controller.abort();runner?.cancel();},timeout);
  const timely=()=>check(!controller.signal.aborted&&(timeout===null||now()-start<timeout),'TIMEOUT');
  try{
    await advance('starting');
    await life.snapshot('before');
    const input=await generateInputs(row,sizes,frames,ports.inputs,timely);
    base.inputs=input.hashes;
    base.truth=input.truths;
    base.inputMs=now()-start;
    phase='import';
    await advance('archive-import',{inputs:base.inputs,inputMs:base.inputMs});
    model=await api.createBatchImporter();
    const imported=await model.import(input.files,controller.signal);
    a.importErrors=imported.errors.slice(0,8).map(error=>failure(error,phase));
    const identities=await importedIdentities(model,input,frames,timely);
    mode.importMs=now()-start-base.inputMs;
    phase='batch';
    timely();
    const work=workReporter(detail=>progress?.({requested:'cpu',...detail}));
    runner=api.createBatchRunner({scientificFiltering:false,onProgress:e=>{
      if(e.phase==='kernel')work(e.detail,a.initial.length,e);
      if(e.phase==='tool'||e.phase==='tool-reused'){
        if(a.initial.length<48)a.initial.push({tool:members.indexOf(e.recipe?.id),
          image:identities.findIndex(x=>x.id===e.image?.id),reused:e.phase==='tool-reused'});
      }
      if(e.phase==='pass-progress'&&a.ticks.length<48){
        a.ticks.push([e.completed,e.total]);
        void advance('batch-archive',{completed:e.completed,total:e.total});
      }
    }});
    const begin=now();
    try{await runner.run(model,structuredClone(recipes),{});}
    catch(error){mode.error=failure(error,phase);cleanupIncidents(error,mode);}
    mode.batchMs=now()-begin;
    timely();
    phase='native';
    await advance('archive-native',{batchMs:mode.batchMs});
    a.cancelled=!!model.cancelled;
    a.errorCount=model.errors?.length??null;
    a.errors=(model.errors??[]).slice(0,8).map(e=>failure(e?.error??e,'batch'));
    a.events=(model.batchErrorReport?.events??[]).slice(0,16).map(e=>({
      toolId:tag(e.toolId),imageNumber:Number.isSafeInteger(e.imageNumber)?e.imageNumber:null,
      ...failure(e.error,'batch')}));
    for(const [index,frame] of frames.entries()){
      const image=model.images[index];
      frame.sourcePixelSha256=image?.hash;
      for(const [slot,run] of (image?.runs??[]).slice(0,16).entries()){
        life.observe(run);
        frame.native.push(await archiveFiles(run,slot,model,timely));
      }
    }
    const observations=frames.flatMap(f=>f.native),routes=new Set(observations.map(v=>v.route.actual));
    if(routes.size===1)mode.actual=observations[0].route.actual;
    if(routes.size>1)mode.actual='multiple';
    if(observations.some(v=>v.route.reportedFallback))mode.reportedFallback=true;
    if(mode.error||a.cancelled)return base;
    for(const slot of targets){
      timely();
      const record={slot,directory:[],called:false,saved:false,
        ...(slot>=0&&{requestedTool:members[slot],observedTool:null})};
      a.records.push(record);
      a.attempted++;
      const send=(step,archive)=>advance('archive-'+step,{index:slot+1,
        completed:a.saved,total:targets.length,archive});
      let output;
      try{
        phase='projection';
        const subset=projection(api,model,slot,record);
        phase='export';
        await send('export',{});
        timely();
        record.called=true;
        a.exportCalls++;
        const exporting=now();
        try{
          output=await ports.batchArchive(subset,{language:'fr',signal:controller.signal,
            imageExport:{format:'png',resize:false}});
        }finally{record.exportMs=now()-exporting;}
        check(output?.blob instanceof Blob,'ZIP_OUTPUT');
        record.bytes=output.blob.size;
        record.storage=tag(output.storage);
        phase='archive';
        await send('inspect',{bytes:record.bytes,exportMs:record.exportMs});
        const reading=now();
        try{
          timely();
          check(record.bytes<=1024*MiB,'ZIP_SIZE');
          record.sha256=await hashFile(output.blob);
          const info=await inventory(output.blob,null,timely,null,record);
          record.expandedBytes=info.expandedBytes;
          record.entries=record.directory.length;
        }finally{record.readMs=now()-reading;}
      }catch(error){
        record.error=failure(error,phase);
        cleanupIncidents(error,record);
      }finally{
        if(output){
          try{
            const ack=await output.cleanup();
            record.cleanup=ack!==false&&ack!==0;
            if(!record.cleanup)record.cleanupError={phase:'cleanup',code:'ZIP_CLEANUP'};
          }catch(error){
            record.cleanup=false;
            record.cleanupError=failure(error,'cleanup');
          }
        }
      }
      if(record.cleanupError)mode.cleanupError=record.cleanupError;
      record.saved=!record.error&&record.cleanup===true&&!record.cleanupError;
      if(record.saved)a.saved++;
      await send(record.saved?'saved':'incident',{sha256:record.sha256,
        bytes:record.bytes,members:record.entries,exportMs:record.exportMs,readMs:record.readMs,
        cleanup:record.cleanup,code:record.error?.code??mode.cleanupError?.code});
      if(mode.cleanupError)break;
    }
    a.complete=a.saved===a.expected;
    if(a.complete)mode.functional='reported';
  }catch(error){
    mode.error=failure(error,phase);
  }finally{
    clearTimeout(timer);
    try{await life.cleanup(runner,model);}
    catch{mode.cleanupError??={code:'BATCH_CLEANUP'};}
    mode.lifecycle=life.report();
    base.elapsedMs=now()-start;
    mode.elapsedMs=base.elapsedMs-(base.inputMs??0);
    if(mode.cleanupError||(timeout!==null&&base.elapsedMs>=timeout)){
      mode.functional='failed';
      mode.error??={phase:'cleanup',code:mode.cleanupError?.code??'TIMEOUT'};
    }
  }
  return base;
}

// The ports are fixed by testArchives in the browser. Node unit tests can
// supply byte-only doubles without opening a page, a ZIP file or a raster.
export async function exerciseArchives(request,api,ports){
  check(validArchiveCase(request),'UNSUPPORTED_ARCHIVE_CASE');
  const {row,timeout,progress}=request,{scenario,gradient}=row.params;
  check(timeout===null?request.collect===true:Number.isSafeInteger(timeout)&&timeout>0&&timeout<=2147483647,'ARCHIVE_TIMEOUT');
  if(request.collect===true)return collectArchives(request,api,ports);
  const combined=scenario==='combined',sizes=combined?[...combinedSizes]:[row.sizeMP];
  const count=sizes.length,total=tools.length*count;
  const a={schema:combined?'sherloq.archive-batch/1':'sherloq.archive-check/1',
    scenario,gradient,tools:[...tools],initial:[],ticks:[],complete:false,records:[]};
  const frames=sizes.map((size,index)=>{
    const [width,height]=dimensions.get(size);
    return Object.assign(combined?{index}:a,{width,height,native:[]});
  });
  if(combined)Object.assign(a,{sizes,frames});
  const mode={requested:'cpu',backend:'cpu',actual:'unknown',acceleration:'unchecked',
    functional:'failed',numerical:'unchecked',outputs:[],archive:a};
  const base={id:row.id,config:row.config,operation:row.operation,sizeMP:row.sizeMP,
    fixture:row.fixture,results:[mode]};
  const life=createLifecycle(),start=now(),controller=new AbortController();
  const advance=(phase,metrics={})=>progress?.({requested:'cpu',phase,...metrics});
  let model,runner,phase='input';
  const timer=setTimeout(()=>{controller.abort();runner?.cancel();},timeout);
  const timely=()=>check(!controller.signal.aborted&&now()-start<timeout,'TIMEOUT');
  const verified=new Map();
  const raster=async(blob,hash,{width,height})=>{
    timely();
    if(!verified.has(hash)){
      const sample=await ports.raster(blob,hash,width,height,timely);
      check(digest(sample),'PNG_HASH');
      verified.set(hash,{width,height,sample});
    }
    const prior=verified.get(hash);
    check(prior.width===width&&prior.height===height,'PNG_DOMAIN');
    return prior.sample;
  };
  try{
    await advance('starting');
    await life.snapshot('before');
    const input=await generateInputs(row,sizes,frames,ports.inputs,timely);
    base.inputs=input.hashes;
    base.truth=input.truths;
    base.inputMs=now()-start;
    phase='import';
    const recipes=archiveRecipes(api,gradient);
    model=await api.createBatchImporter();
    const imported=await model.import(input.files,controller.signal);
    check(!imported.errors.length,'INPUT_COUNT');
    const identities=await importedIdentities(model,input,frames,timely);
    mode.importMs=now()-start-base.inputMs;
    phase='batch';
    timely();
    runner=api.createBatchRunner({scientificFiltering:false,onProgress:e=>{
      if(e.phase==='tool'){
        const index=count===1?0:identities.findIndex(x=>x.id===e.image?.id);
        a.initial.push(index<0?-1:tools.indexOf(e.recipe.id)*count+index);
      }
      if(e.phase==='tool-reused'||(e.phase==='image-done'&&e.reused))a.initial.push(-1);
      if(e.phase==='pass-progress'){
        a.ticks.push(e.total===total?e.completed:-1);
        void advance('batch-archive',{completed:e.completed,total:e.total});
      }
    }});
    const begin=now();
    await runner.run(model,structuredClone(recipes),{});
    mode.batchMs=now()-begin;
    timely();
    for(const slot of slots)for(const image of model.images){
      if(image.runs[slot])life.observe(image.runs[slot]);
    }
    check(a.initial.length===total&&a.initial.every((v,i)=>v===i)&&
      a.ticks.length===total&&a.ticks.every((v,i)=>v===i+1),'METHOD_ORDER');
    phase='native';
    await advance('archive-native');
    checkConfiguration(model.configuration,recipes,slots);
    check(!model.cancelled&&!model.errors?.length&&!model.batchErrorReport&&model.results?.length===count&&
      model.results.every((s,i)=>s.id===identities[i].studyId),'BATCH_FAILED');
    const stored=new Set(model.artifacts.keys());
    for(const [index,frame] of frames.entries()){
      const image=model.images[index],identity=identities[index];
      frame.sourcePixelSha256=await raster(image.blob,frame.inputSha256,frame);
      frame.native=await originalRecords({image,frame,identity,artifacts:model.artifacts,stored,
        recipes,raster,timely});
    }
    check(!stored.size,'NATIVE_EXTRA');
    const targets=combined||scenario==='grouped'?[-1]:scenario==='isolated'?slots:[-1,...slots];
    for(const slot of targets){
      // Index zero is the whole batch. 1..5 are the methods in receipt order.
      const trace=(step,data={})=>advance('archive-'+step,{index:slot+1,
        completed:a.records.length,total:targets.length,archive:data});
      phase='export';
      await trace('export');
      timely();
      const subset=projection(api,model,slot);
      const exporting=now();
      let output,record;
      try{
        output=await ports.batchArchive(subset,{language:'fr',signal:controller.signal,
          imageExport:{format:'png',resize:false}});
        const exportMs=now()-exporting;
        check(output?.blob instanceof Blob&&typeof output.cleanup==='function','ZIP_OUTPUT');
        phase='archive';
        await trace('inspect',{bytes:output.blob.size,exportMs});
        timely();
        const verifying=now();
        record=await inspectArchive({slot,zip:output.blob,model,recipes,frames,identities,raster,timely,trace,
          readPdf:blob=>ports.pdf(api,blob,timely,trace)});
        record.exportMs=exportMs;
        record.verifyMs=now()-verifying;
        await trace('cleanup',{sha256:record.sha256,bytes:record.bytes,members:record.entries});
        timely();
      }finally{
        if(output){
          try{
            const ack=await output.cleanup();
            check(ack!==false&&ack!==0,'ZIP_CLEANUP');
          }catch{mode.cleanupError={code:'ZIP_CLEANUP'};}
        }
      }
      check(!mode.cleanupError,'ZIP_CLEANUP');
      timely();
      for(const [index,identity] of identities.entries())checkPhoto(model.images[index],identity,slots);
      checkConfiguration(model.configuration,recipes,slots);
      a.records.push({...record,cleanup:true});
      await trace('saved',{sha256:record.sha256,manifestSha256:record.manifestSha256,
        pdfSha256:record.pdfSha256,bytes:record.bytes,members:record.entries,
        exportMs:record.exportMs,verifyMs:record.verifyMs});
    }
    a.complete=true;
    mode.functional='passed';
  }catch(error){
    if(error?.cleanupError||error?.cleanupFailures?.length)mode.cleanupError={code:'EXPORT_CLEANUP'};
    mode.error={phase,code:controller.signal.aborted?'TIMEOUT':
      error instanceof ArchiveError?error.message:'ARCHIVE_FAILED'};
  }finally{
    clearTimeout(timer);
    try{await life.cleanup(runner,model);}
    catch{mode.cleanupError??={code:'BATCH_CLEANUP'};}
    mode.lifecycle=life.report();
    base.elapsedMs=now()-start;
    mode.elapsedMs=base.elapsedMs-(base.inputMs??0);
    if(mode.cleanupError||base.elapsedMs>=timeout){
      mode.functional='failed';
      mode.error??={phase:'cleanup',code:mode.cleanupError?.code??'TIMEOUT'};
      a.complete=false;
    }
  }
  return base;
}

export async function testArchives(request,api){
  const {batchArchive}=await import('/wp-content/plugins/sherloq-browser/assets/batch-export.js');
  return exerciseArchives(request,api,{batchArchive,inputs:makeInputs,raster:rgbDigest,pdf:pdfText});
}
