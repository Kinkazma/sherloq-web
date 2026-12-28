import {annotateBatchResult} from './export-processing.js?v=0.38.0';
import {exportSinkScopeFor} from './export-sink-owner.js?v=0.38.0';
import {withDownloadFailure,withDownloadCleanupFailure} from './download-manager.js?v=0.38.0';

async function accepted(value){
 const ack=await value;
 if(ack===false||ack===0){
  throw Object.assign(Error('Export retirement refused.'),{code:'EXPORT_RETIREMENT_NACK'});
 }
}

function cleanupFailure(primary,error){
 return primary?withDownloadCleanupFailure(primary,error,{cleanupError:primary.cleanupError??error}):
  withDownloadFailure(error,{});
}
import {batchReportBlob,batchReportName} from './batch-errors.js?v=0.38.0';
import {diskBatchZip} from './batch-zip.js?v=0.38.0';
import {batchLibraries,safeName,pdfPoint} from './batch-import.js?v=0.38.0';
import {studyScores,batchCatalog,batchRawInspectionNotice} from './batch-catalog.js?v=0.38.0';
import {batchArchiveLayout,remapBatchFilePointers} from './batch-archive-layout.js?v=0.38.0';
import {currentBatchImages,pendingBatchResumeImage} from './batch-run-resume.js?v=0.38.0';
import {BATCH_IMAGE_EXPORT_DEFAULTS,validateBatchImageExport,createBatchImageExporter,batchImagePath} from './batch-image-export.js?v=0.38.0';

const pdfText=text=>String(text??'').replace(/[\u2010-\u2015]/g,'-').replace(/[^\x20-\x7e\xa0-\xff\n]/g,' ');
const proposalExecutionLines=(support,language)=>{
 const execution=support?.nativeExecution;if(support?.mode!=='candidate-domain-exclusions'||execution?.validated!==true||execution.variant!=='selfdm-proposal')return [];
 const regions=execution.regions??[],names={'selfdm':'SelfDM','selfdm-scoped':'SelfDM','deepmask':'DeepMask','superpoint':'SuperPoint','superpoint-post':'SuperPoint NMS/TopK','superglue':'SuperGlue','crf':'CRF','crf-scoped':'CRF','roi-and-SEEDS':'ROI/SEEDS'},unique=values=>[...new Set(values)].join(', ');
 const executed=unique(regions.flatMap(r=>(r.executedStages??[]).map(s=>names[s]??s))),skipped=unique(regions.flatMap(r=>(r.skippedStages??[]).map(s=>names[s.stage]??s.stage)));
 return [...(executed?[(language==='fr'?'Étapes neuronales exécutées dans cette passe : ':'Neural stages executed in this pass: ')+executed+'.']:[]),...(skipped?[(language==='fr'?'Étapes non exécutées dans au moins une région : ':'Stages not executed in at least one region: ')+skipped+'.']:[])];
};
const polygons=run=>[...[...(run.entries??[]),...(run.additionalEntries??[])].flatMap(e=>e.polygons??[]),...(run.regions??[]).filter(r=>r.bbox).map(r=>{const [x,y,w,h]=r.bbox;return [[x,y],[x+w,y],[x+w,y+h],[x,y+h]];})];
export function batchImageDisplay(image,artifacts){
 if(!['done','incomplete'].includes(image.state))return null;
 const available=files=>(files??[]).find(path=>/\.png$/i.test(path)&&artifacts.has(path));
 const validNative=display=>{
  if(!display||display.pendingRendering!==false||image.preparation?.fingerprint&&display.scopeFingerprint!==image.preparation.fingerprint)return false;
  if(display.width!==undefined&&display.width!==image.width||display.height!==undefined&&display.height!==image.height)return false;
  const identities=[image.sourceSha256,image.preparation?.sourceSha256,display.sourceSha256,display.source?.originalSha256].filter(value=>value!==undefined&&value!==null);
  return identities.every(value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value)&&value===identities[0]);
 };
 const biomeRun=run=>['tampering.copyMove.sparse','tampering.copyMove.dense'].includes(run.operation)&&run.params?.algorithm!=='SSG',nativeBiomeView=run=>{const view=run.effectiveView??run.view;return biomeRun(run)&&view?.areas===true&&view.circles===false&&view.lines===false&&view.points===false;},view=image.resultDisplay,prefs=image.displayPreferences,validView=view?.schema==='sherloq.batch-result-display/1'&&validNative(view)&&['biomes','corroboration'].includes(view.mode)&&(view.mode!=='biomes'||view.version>=2&&view.presentation?.biomes?.schema==='sherloq.batch-biome-geometry/1')&&view.width===image.width&&view.height===image.height&&view.sourceSha256===image.sourceSha256&&view.scopeFingerprint===image.preparation?.fingerprint&&view.mode===(prefs?.mode??view.mode)&&view.opacity===(prefs?.opacity??view.opacity)&&available(view.files),final=validView?{...view,kind:view.mode,methods:view.mode==='biomes'?view.presentation.biomes.methods:image.finalDisplay?.methods??image.finalDisplay?.algorithmsConfigured,maximum:image.finalDisplay?.maximum??image.score?.clones,palette:image.finalDisplay?.palette}:validNative(image.finalDisplay)?image.finalDisplay:null,path=final?available(final.files):null;
 if(path){const methods=final.methods??final.algorithmsConfigured??[],runs=(image.runs??[]).filter(r=>r.kind==='clones'||r.kind==='automatic'),incomplete=image.state==='incomplete'||!!image.score?.incomplete||runs.some(r=>r.status!=='done'),kind=(final.kind??final.mode)==='biomes'&&!validView&&!runs.some(run=>nativeBiomeView(run)&&run.files?.includes(path))?'native':final.kind??final.mode;return {kind,path,methods,maximum:final.maximum??image.score?.clones??0,palette:final.palette,biomes:validView&&view.mode==='biomes'?view.presentation.biomes:undefined,scopeFingerprint:final.scopeFingerprint,incomplete,...(incomplete?{completedRuns:runs.filter(r=>r.status==='done').length,requestedRuns:runs.length}:{})};}
 const native=(image.runs??[]).find(run=>run.kind==='clones'&&['done','partial'].includes(run.status)&&run.scopeSupport?.mode!=='raw-only'&&(!image.preparation?.schema||run.preparation?.fingerprint===image.preparation.fingerprint)&&available(run.files));
 if(native)return {kind:nativeBiomeView(native)?'biomes':'native',path:available(native.files),methods:[native.title??native.toolId],maximum:image.score?.clones??0,nativeMethod:true};
 const rita=(image.runs??[]).find(run=>run.operation==='m2.rita'&&['done','partial'].includes(run.status)&&(!image.preparation?.schema||run.preparation?.fingerprint===image.preparation.fingerprint)&&available(run.files));
 if(rita)return {kind:'native',path:available(rita.files),methods:[rita.title??'RITA'],nativeMethod:true,rawInspection:rita.scopeSupport?.mode==='raw-only',scopeSupport:rita.scopeSupport,view:rita.effectiveView??rita.view};
 return null;
}
export function batchDisplayCaption(display,{language='fr'}={}){
 if(!display)return '';
 const count=display.methods?.length??0;
 if(display.kind==='native')return (display.rawInspection?(language==='fr'?'Sortie brute — exclusions non appliquées':'Raw output — exclusions not applied'):(language==='fr'?'Carte native':'Native map'))+' · '+(display.methods??[]).join(' · ');
 if(display.kind==='biomes'&&display.biomes?.schema==='sherloq.batch-biome-geometry/1')return (language==='fr'?'Biomes appariés':'Paired biomes')+' · '+display.biomes.groupCount+' '+(language==='fr'?'groupes':'groups')+' · '+(display.methods??[]).join(' · ')+(display.incomplete?(language==='fr'?' · analyses partielles':' · partial analyses'):'');
 if(display.incomplete)return language==='fr'?(display.kind==='corroboration'?'Carte de corroboration partielle':'Biomes partiels')+' · '+display.completedRuns+'/'+display.requestedRuns+' analyses terminées · maximum C'+display.maximum:(display.kind==='corroboration'?'Partial corroboration map':'Partial biomes')+' · '+display.completedRuns+'/'+display.requestedRuns+' completed analyses · maximum C'+display.maximum;
 return language==='fr'?(display.kind==='corroboration'?'Carte de corroboration':'Biomes')+' · '+count+' méthode'+(count===1?'':'s')+' · maximum C'+display.maximum:(display.kind==='corroboration'?'Corroboration map':'Biomes')+' · '+count+' method'+(count===1?'':'s')+' · maximum C'+display.maximum;
}
export const batchCorroborationLegend=language=>language==='fr'?'0 : pixels originaux · 1 : bleu · 2 : jaune · 3 et plus : rouge. Les valeurs exactes sont conservées dans le NPZ ; elles comptent des algorithmes concordants.':'0: original pixels · 1: blue · 2: yellow · 3 or more: red. Exact values are retained in the NPZ; they count agreeing algorithms.';
export function comparisonPolygons(image,comparisons,images){
 const runs=[];for(const pair of comparisons??[]){if(pair.kind!=='geometric-matches'||pair.status!=='done'||!pair.images.includes(image.id))continue;const side=pair.images.indexOf(image.id),offset=side?pair.offset[1]:0,rings=[];
  for(const entry of pair.entries??[])for(const ring of entry.polygons??[]){if(side?ring.every(p=>p[1]>=offset):ring.every(p=>p[1]<pair.offset[1]-32))rings.push(ring.map(([x,y])=>[x,y-offset]));}
  if(rings.length)runs.push({title:'Comparaison avec '+(images.find(i=>i.id===pair.images[side?0:1])?.name??'autre image'),positive:true,entries:[{polygons:rings}]});
 }return runs;
}
// A failed import stays visible after reopening a batch. Keep only the
// diagnostic, never the rejected bytes or a raster conversion of them.
async function batchImportIncident(study,images){
 const {kind,errors,blob}=study,restored=kind==='import-error';
 const failed=Array.isArray(errors)&&errors.length&&errors.every(e=>typeof e==='string')&&
   !images.some(image=>image.occurrences.some(o=>o.studyId===study.id));
 if(!restored&&(!failed||!['image','pdf'].includes(kind)))return null;
 const schema='sherloq.batch-import-error/1',name=safeName(study.name);
 let originalSize=blob.size;
 if(restored){
  const invalid=()=>Error('Reçu d’import du lot invalide.');
  if(!failed||blob.size>8*1024**2)throw invalid();
  const saved=JSON.parse(await blob.text());
  if(saved?.schema!==schema||saved.name!==name||JSON.stringify(saved.errors)!==JSON.stringify(errors)||
     !Number.isSafeInteger(saved.originalSize)||saved.originalSize<0)throw invalid();
  originalSize=saved.originalSize;
 }
 return new Blob([JSON.stringify({schema,name,originalSize,errors})],{type:'application/json'});
}
export function artifactName(study){return (study.retained?'A_VERIFIER_C'+study.score.clones+'_T'+study.score.total+'_':'')+safeName(study.name.replace(/^A_VERIFIER_C\d+_[AT]\d+_/i,''));}
export async function annotatedStudy(study,images,pdf,comparisons=[]){
 const doc=await pdf.PDFDocument.load(await study.blob.arrayBuffer(),{updateMetadata:false}),P=pdf.PDFName;
 for(const page of doc.getPages()){
  const old=page.node.Annots();if(!old)continue;const keep=[];
  for(let i=0;i<old.size();i++){const ref=old.get(i),annotation=doc.context.lookup(ref),name=annotation?.get?.(P.of('NM'));if(!String(name??'').includes('sherloq-batch:'))keep.push(ref);}page.node.set(P.of('Annots'),doc.context.obj(keep));
 }
 let count=0;
 for(const image of images.filter(i=>i.selected&&(i.score?.total>0||comparisonPolygons(i,comparisons,images).length)))for(const occurrence of image.occurrences.filter(o=>o.studyId===study.id&&o.page&&o.matrix)){
  const page=doc.getPage(occurrence.page-1);
  for(const run of [...image.runs.filter(r=>r.positive),...comparisonPolygons(image,comparisons,images)])for(const ring of polygons(run)){
   if(ring.length<3)continue;const points=ring.map(([x,y])=>pdfPoint(occurrence.matrix,x/image.width,1-y/image.height)),xs=points.map(p=>p[0]),ys=points.map(p=>p[1]);
   const left=Math.min(...xs),bottom=Math.min(...ys),right=Math.max(...xs),top=Math.max(...ys),w=Math.max(1,right-left),h=Math.max(1,top-bottom);
   const line=points.map(([x,y],i)=>(x-left).toFixed(3)+' '+(y-bottom).toFixed(3)+(i?' l':' m')).join('\n')+'\nh S';
   const appearance=doc.context.register(doc.context.flateStream('q\n1 0.25 0.12 RG\n1.5 w\n'+line+'\nQ',{Type:'XObject',Subtype:'Form',BBox:[0,0,w,h],Resources:{}}));
   const annotation=doc.context.register(doc.context.obj({Type:'Annot',Subtype:'Polygon',Rect:[left,bottom,right,top],Vertices:points.flat(),C:[1,.25,.12],BS:{W:1.5},F:4,NM:pdf.PDFString.of('sherloq-batch:'+count++),Contents:pdf.PDFString.of(pdfText(run.title+' | C'+image.score.clones+' + A'+image.score.additional+' | '+image.name)),AP:{N:appearance}}));
   page.node.addAnnot(annotation);
  }
 }
 return new Blob([await doc.save()],{type:'application/pdf'});
}
// ZIP entries can lack a MIME type. Keep JPEG and PNG bytes intact. For
// other source formats reuse the small preview already made by the importer.
// Never silently replace a missing analysis map with a source photograph.
async function reportRaster(doc,blob,thumbnail,check){
 const head=new Uint8Array(await blob.slice(0,8).arrayBuffer());
 check();
 const jpg=head[0]===255&&head[1]===216&&head[2]===255;
 const png=head.length===8&&[137,80,78,71,13,10,26,10].every((v,i)=>head[i]===v);
 if(jpg||png){
  const bytes=await blob.arrayBuffer();check();
  return {embedded:await (jpg?doc.embedJpg(bytes):doc.embedPng(bytes))};
 }
 if(!thumbnail||thumbnail===blob)throw Error('Missing source preview');
 const bitmap=await createImageBitmap(thumbnail);
 let canvas;
 try{
  check();
  canvas=new OffscreenCanvas(bitmap.width,bitmap.height);
  canvas.getContext('2d').drawImage(bitmap,0,0);
  const preview=await canvas.convertToBlob({type:'image/png'});check();
  const bytes=await preview.arrayBuffer();check();
  return {embedded:await doc.embedPng(bytes),preview:true};
 }finally{
  bitmap.close();
  if(canvas)canvas.width=canvas.height=1;
 }
}
export async function batchReport(model,{language='fr',signal,pdfLibrary,onProgress}={}){
 const currentImages=currentBatchImages(model),pending=currentImages.some(image=>image.pendingCurrentAttempt),pdf=pdfLibrary??(await batchLibraries()).pdf,doc=await pdf.PDFDocument.create(),font=await doc.embedFont(pdf.StandardFonts.Helvetica),bold=await doc.embedFont(pdf.StandardFonts.HelveticaBold);let page,y;
 const check=()=>signal?.throwIfAborted();
 const addPage=()=>{page=doc.addPage([595.28,841.89]);y=793;page.drawText('SHERLOQ  /  TRAITEMENT PAR LOT',{x:42,y,font:bold,size:11,color:pdf.rgb(.16,.24,.3)});y-=30;};
 const line=(text,{size=10,heading=false}={})=>{
  const words=pdfText(text).split(/\s+/),face=heading?bold:font;let current='';
  const write=t=>{if(y<55)addPage();page.drawText(t,{x:42,y,size,font:face,color:pdf.rgb(.14,.18,.22)});y-=size+5;};
  for(let word of words){if(face.widthOfTextAtSize(word,size)>510){if(current){write(current);current='';}while(face.widthOfTextAtSize(word,size)>510){let length=Math.max(1,Math.floor(word.length*510/face.widthOfTextAtSize(word,size)));while(face.widthOfTextAtSize(word.slice(0,length),size)>510)length--;write(word.slice(0,length));word=word.slice(length);}}const next=current?current+' '+word:word;if(face.widthOfTextAtSize(next,size)>510&&current){write(current);current=word;}else current=next;}if(current)write(current);y-=4;
 };
 addPage();line(language==='fr'?'Rapport du lot':'Batch report',{heading:true,size:22});
 line('Terminé : '+(model.finishedAt?new Intl.DateTimeFormat(language,{dateStyle:'long',timeStyle:'short'}).format(new Date(model.finishedAt)):'analyse non lancée'));
 line('Les signaux orientent une inspection humaine. Ils ne constituent pas un verdict de manipulation.');
 const results=pending?studyScores(model.studies,currentImages,model.configuration?.options??{}):model.results??studyScores(model.studies,currentImages,model.configuration?.options??{});
 line(results.filter(s=>s.retained).length+' étude(s) retenue(s) / '+results.length+' document(s). '+model.images.filter(i=>i.selected).length+' image(s) unique(s) sélectionnée(s).');
 const allRuns=currentImages.filter(i=>i.selected).flatMap(i=>i.runs??[]),failedRuns=allRuns.filter(r=>['error','partial','cancelled','skipped'].includes(r.status));if(failedRuns.length)line(language==='fr'?failedRuns.length+' analyse(s) incomplète(s) sur '+allRuns.length+'. Les sorties terminées et les diagnostics restent exportables.':failedRuns.length+' incomplete analyses out of '+allRuns.length+'. Completed outputs and diagnostics remain exportable.');
 if(model.cancelled)line('Lot interrompu : les éléments non terminés restent explicitement incomplets.');
 if(model.excludedFeatures?.length)line((language==='fr'?'Fonctions non exécutées (désinstallation volontaire) : ':'Functions not executed (intentional uninstall): ')+model.excludedFeatures.map(feature=>feature.title??feature.id).join(', '));
 const options=model.configuration?.options??{};line('C = maximum de méthodes de clonage concordantes sur une zone. A = autres méthodes positives sur la même image. Tri = C + A ; maximum sur une image de l’étude.');
 if(options.scientificFiltering){line(language==='fr'?'Préclassement automatique des acquisitions réelles ; textes, graphiques et zones non classées exclus des preuves utilisées pour le tri. Les pixels originaux et les cartes scientifiques brutes restent conservés.':'Automatic classification of real acquisitions; text, charts and unclassified areas are excluded from evidence used for sorting. Original pixels and raw scientific maps are retained.');const review=model.images.filter(image=>image.preparation?.status==='needs-review').length;if(review)line(language==='fr'?review+' image(s) à vérifier, écartée(s) tant que leur préparation reste incertaine.':review+' image(s) need review and remain excluded while preparation is uncertain.');}
 line('Seuil : '+(options.threshold??1)+' sur '+(options.basis==='total'?'le compteur de tri':'la corroboration des clones')+'. Comparaisons entre études : '+(options.compare?'oui':'non')+'.');
 for(const r of model.configuration?.recipes??[]){const descriptor=batchCatalog.find(d=>d.id===r.id);line((descriptor?.[language]??r.id)+' : '+Object.entries(r.params).filter(([key])=>!['maskImageId','maxConcurrent','variant','referenceImageId','databaseId','modelId','selectionPresent','compare','independent','compact','showPoints','hideLines'].includes(key)).map(([key,value])=>(descriptor?.fields.find(f=>f.key===key)?.label??key)+' = '+JSON.stringify(value)).join(', '));}
 const stateNames={flagged:'À examiner',incomplete:'Incomplet',unselected:'Aucune image retenue','no-signal':'Sans signal avec ces méthodes'};
 const pages=currentImages.filter(i=>i.selected&&(i.score?.total>0||i.state!=='done'||i.score?.incomplete||(i.runs??[]).some(r=>r.status!=='done')));
 // Text rows are cheaper than embedded illustrations. Reserve the last
 // interval for PDF serialization even in reports without illustrations.
 const units=Math.max(1,results.length+8*(pages.length+(model.comparisons?.length??0)));
 let done=0,lastPaint=performance.now();
 async function progress(weight){
  check();
  if(!onProgress)return;
  onProgress(.87*(done+=weight)/units);
  // Only yield on long stretches of synchronous PDF layout.
  if(performance.now()-lastPaint>24){
   if(globalThis.scheduler?.yield)await globalThis.scheduler.yield();
   else await new Promise(resolve=>setTimeout(resolve,0));
   lastPaint=performance.now();check();
  }
 }
 for(const study of results){check();line(study.name,{heading:true,size:12});line('État : '+stateNames[study.status]+' | maximum clones C'+study.score.clones+' | maximum tri '+study.score.total+' | images terminées '+study.completed+'/'+study.selected+(study.manualMarked?' | présélection manuelle':''));for(const error of study.errors??[])line('Import : '+error);await progress(1);}
 for(const image of pages){
  check();addPage();line(image.name,{heading:true,size:15});line('C'+(image.score?.clones??0)+' + A'+(image.score?.additional??0)+' | état : '+image.state+' | '+image.width+' x '+image.height+' pixels');
  if(image.pendingCurrentAttempt)line(language==='fr'?'En attente dans cette tentative. Les sorties précédentes restent archivées et ne sont pas comptées comme analyses courantes.':'Pending in this attempt. Previous outputs are retained as diagnostics and do not count as current analyses.');
  for(const occurrence of image.occurrences){const study=results.find(s=>s.id===occurrence.studyId);line((study?.name??'')+(occurrence.page?' - page '+occurrence.page:''));}
  if(image.encoding==='pdf-decoded-png')line('Pixels extraits du PDF en PNG. Historique de compression JPEG original non conservé.');
  if(image.preparation?.text?.review?.actor==='human')line(image.preparation.text.review.decision==='edit-scientific-scope'?(language==='fr'?"Zones d'acquisition et d'exclusion ajustées manuellement. Les propositions initiales restent dans les données de préparation.":'Acquisition and exclusion regions adjusted manually. Initial proposals remain in the preparation data.'):(language==='fr'?'Conflit texte / acquisition corrigé par validation humaine. Les propositions OCR initiales restent dans les données de préparation.':'Text / acquisition conflict corrected by human review. Original OCR proposals remain in the preparation data.'));
  for(const run of image.runs){line(run.title+' : '+run.status+(run.positive?' - éléments signalés':'')+(run.error?' - '+run.error.message:''));if(run.scopeSupport?.mode==='raw-only')line(batchRawInspectionNotice(run.operation,language)??(language==='fr'?'Sortie brute pour inspection ; exclusions scientifiques non prises en charge, aucun vote filtré.':'Raw inspection output; scientific exclusions unsupported, no filtered vote.'));else if(run.scopeSupport?.mode==='derived-evidence')line(language==='fr'?'Exclusions appliquées aux preuves dérivées ; les cartes et masques natifs restent bruts.':'Exclusions applied to derived evidence; native maps and masks remain raw.');else if(run.scopeSupport?.mode==='candidate-domain-exclusions')line(language==='fr'?'Sources et cibles exclues avant les corrélations neuronales ; contexte CNN original conservé. Les sorties projetées respectent les exclusions.':'Sources and targets excluded before neural correlations; original CNN context retained. Projected outputs respect the exclusions.');else if(run.scopeSupport?.mode==='geometry-before-matching')line(language==='fr'?'Forgeryscope : points exclus avant appariement géométrique. Similarités des embeddings et pistes conservées brutes, sans vote filtré.':'Forgeryscope: points excluded before geometric matching. Embedding and lane similarities remain raw and do not cast a filtered vote.');for(const message of proposalExecutionLines(run.scopeSupport,language))line(message);if(run.operation==='m2.rita')line(language==='fr'?'RITA : score de marge non calibré ; le seuil 0,5 reproduit le masque du modèle.':'RITA: uncalibrated margin score; threshold 0.5 reproduces the model mask.');if(run.scopeSupport?.mode==='native-full-frame')line(language==='fr'?'Image entière analysée à la taille native, sans pixel exclu.':'Whole image analyzed at native size, with no excluded pixels.');if(run.threshold!==undefined)line('Seuil '+run.threshold+' | '+run.pixels+' pixels | minimum '+run.minimumPixels);if(run.descriptive)line('Régions descriptives ELA ; interprétation humaine nécessaire.');}
  const finalDisplay=batchImageDisplay(image,model.artifacts);if(finalDisplay){line(batchDisplayCaption(finalDisplay,{language}),{heading:true});if(finalDisplay.kind==='corroboration')line(batchCorroborationLegend(language));}
  if(y<350)addPage();
  const outputPath=finalDisplay?.path??(!options.scientificFiltering?image.runs.find(r=>r.positive)?.files?.find(p=>p.endsWith('.png')):undefined);
  const blob=outputPath?await model.artifacts.get(outputPath):image.blob;
  try{
   const {embedded,preview}=await reportRaster(doc,blob,outputPath?null:image.thumbnail,check);
   check();
   if(preview)line(language==='fr'?'Aperçu de la source':'Source preview');
   const scale=Math.min(510/embedded.width,Math.max(120,y-80)/embedded.height,1),w=embedded.width*scale,h=embedded.height*scale;page.drawImage(embedded,{x:42,y:y-h,width:w,height:h});y-=h+20;}catch{check();line(language==='fr'?'Illustration indisponible dans ce PDF.':'Image unavailable in this PDF.');}
  await progress(8);
 }
 if(model.comparisons?.length){for(const pair of model.comparisons){check();addPage();line('Comparaisons entre études retenues',{heading:true,size:16});line(pair.kind==='identical-pixels'?'Pixels strictement identiques entre les études sélectionnées.':pair.status==='error'?'Comparaison incomplète : '+pair.message:'Correspondances géométriques entre deux images.');line((pair.images??[]).map(id=>model.images.find(i=>i.id===id)?.name??id).join(' / '));const path=pair.files?.find(p=>p.endsWith('.png'));if(path){const blob=await model.artifacts.get(path);if(blob){const embedded=await doc.embedPng(await blob.arrayBuffer()),scale=Math.min(510/embedded.width,(y-60)/embedded.height);page.drawImage(embedded,{x:42,y:y-embedded.height*scale,width:embedded.width*scale,height:embedded.height*scale});}}await progress(8);}}
 check();onProgress?.(.88);
 const bytes=await doc.save();
 check();onProgress?.(1);
 return new Blob([bytes],{type:'application/pdf'});
}
export async function batchArchive(model,{language='fr',signal,onProgress=()=>{},onImageProgress=()=>{},computeProfile='maximum',imageExport=model.imageExportSettings??BATCH_IMAGE_EXPORT_DEFAULTS,dependencies={}}={}){
 // A refused retirement must stay reachable after batchArchive has returned.
 // A later export or the parent store's close retries only unacknowledged work.
 const scope=exportSinkScopeFor(model.artifacts);
 await scope.retryFailed();
 signal?.throwIfAborted();
 const ticket=scope.begin();
 let converter,result,failure,retryZip;
 ticket.after(async()=>{
  let problem;
  if(retryZip)try{await accepted(retryZip());retryZip=null;}
  catch(error){problem=withDownloadFailure(error,{});}
  if(converter)try{await accepted(converter.dispose());converter=null;}
  catch(error){problem=cleanupFailure(problem,error);}
  // The last progress event and the worker close can both deliver Stop.
  if(!failure&&signal?.aborted)failure=withDownloadFailure(signal.reason,{});
  if(result&&(problem||failure))try{await accepted(result.cleanup?.());result=null;}
  catch(error){problem=cleanupFailure(problem,error);}
  if(problem)throw problem;
 });
 try{
 const currentImages=currentBatchImages(model),pending=currentImages.some(image=>image.pendingCurrentAttempt),settings=validateBatchImageExport(imageExport),{pdf}=await (dependencies.libraryLoader??batchLibraries)(),entries=[],results=pending?studyScores(model.studies,currentImages,model.configuration?.options??{}):model.results??studyScores(model.studies,currentImages,model.configuration?.options??{}),layout=batchArchiveLayout(model,{imageFormat:settings.format}),manifest={schema:'sherloq.batch/1',archiveLayout:'flat/1',startedAt:model.startedAt,finishedAt:model.finishedAt,configuration:model.configuration,engine:model.engine,cancelled:model.cancelled,excludedFeatures:model.excludedFeatures??[],resumeEvents:model.resumeEvents,resumePlan:model.resumePlan,studies:[],images:layout.images,comparisons:layout.comparisons,archivedComparisons:layout.archivedComparisons,errors:model.errors,imageExportSettings:settings,archiveRasterConversions:[]};
 const imageTotal=model.studies.filter(s=>s.kind==='image'&&!s.errors?.length).length+model.images.length+
  [...model.artifacts.keys()].reduce((n,key)=>n+Number(batchImagePath(key)),0);
 let produced=0,floor=0;
 const advance=value=>{if(value>floor){floor=value;onProgress(value);}};
 const imageStep=f=>advance(.075+.69*Math.min(1,(produced+f)/Math.max(1,imageTotal)));
 const imageEvent=e=>{
  onImageProgress(e);
  const f=Number.isFinite(e?.fraction)?e.fraction:e?.total>0&&Number.isFinite(e.completed)?e.completed/e.total:0;
  const start=/^(encode|write|complete)/.test(e?.phase)?.32:0;
  imageStep(start+Math.min(1,Math.max(0,f))*(start?.52:.26));
 };
 converter=(dependencies.imageExporterFactory??createBatchImageExporter)(settings,{computeProfile,onProgress:imageEvent});
 const converted=new Map();
 const contextFields=['engine','configuration','startedAt','finishedAt','cancelled','resumeEvents','resumePlan','excludedFeatures'],contextValue=value=>Object.fromEntries(contextFields.filter(key=>value[key]!==undefined).map(key=>[key,value[key]])),globalContext=JSON.stringify(contextValue(model));
 manifest.importedBatchContexts=(model.importedBatchContexts??[]).map(context=>JSON.stringify(contextValue(context))===globalContext?{id:context.id,sourceArchive:context.sourceArchive,usesGlobalContext:true}:context);if(model.mixedImportedContexts)manifest.mixedImportedContexts=true;
 const add=(path,blob)=>entries.push({path,size:blob.size,read:async()=>blob});
 const convert=async(blob,name,path,role,owner)=>{
  signal?.throwIfAborted();
  const encoded=await converter.convert(blob,{name,role,signal});
  // The encoder cache may be shared by multiple roles. Never modify a source or
  // a cached output when adding metadata specific to one result.
  const output=role==='result'&&owner?await annotateBatchResult(encoded,owner,signal):encoded;
  const record={...output.conversion,originalName:name,role,files:{visual:path}};manifest.archiveRasterConversions.push(record);produced++;imageStep(0);return {blob:output.blob,conversion:record};};
 for(const image of manifest.images)if(pendingBatchResumeImage(model,image))image.pendingCurrentAttempt=true;
 if(model.batchErrorReport)add(batchReportName,batchReportBlob(model.batchErrorReport));
 add('rapport-SHERLOQ.pdf',await (dependencies.report??batchReport)(model,{language,signal,onProgress:value=>advance(.075*value)}));imageStep(0);
 for(const [index,study]of results.entries()){
  signal?.throwIfAborted();
  if(study.kind==='import-error'||study.errors?.length){
   const incident=await batchImportIncident(study,model.images);
   signal?.throwIfAborted();
   if(incident){
    const {blob:ignored,...record}=study,archivePath='documents/'+index+'-import-refuse.json';
    add(archivePath,incident);
    manifest.studies.push({...record,kind:'import-error',archivePath});
    continue;
   }
  }
  let path='documents/'+index+'-'+artifactName(study),blob=study.kind==='pdf'?await annotatedStudy(study,currentImages,pdf,model.comparisons):study.blob,conversion;
  if(study.kind==='image'){path=path.replace(/\.[^.]+$/,'.'+settings.format);const output=await convert(blob,study.name,path,'document-image');blob=output.blob;conversion=output.conversion;}add(path,blob);
  const {blob:ignored,...rest}=study;manifest.studies.push({...rest,...(conversion?{originalName:study.name,name:study.name.replace(/\.[^.]+$/,'.'+settings.format),archiveSourceConversion:conversion}:{}),archivePath:path});
 }
 for(const [index,image]of model.images.entries()){const output=await convert(image.blob,image.name,layout.sources.get(image.id),'source');add(layout.sources.get(image.id),output.blob);manifest.images[index].archiveSourceConversion=output.conversion;manifest.images[index].originalName=image.originalName??image.name;manifest.images[index].name=image.name.replace(/\.[^.]+$/,'.'+settings.format);}
 for(const path of model.artifacts.keys())if(batchImagePath(path)){const output=await convert(await model.artifacts.get(path),path.split('/').pop(),layout.paths.get(path),'result',layout.processing.get(path));converted.set(path,output);}
 for(const path of model.artifacts.keys()){
  signal?.throwIfAborted();if(converted.has(path)){add(layout.paths.get(path),converted.get(path).blob);continue;}
  const read=async()=>{
   const raw=await model.artifacts.get(path);if(!/\.json$/i.test(path))return raw;
   const original=JSON.parse(await raw.text()),remapped=remapBatchFilePointers(original,layout.paths,{contextPath:path}),references=new Set(),visit=value=>{if(typeof value==='string'){references.add(value);return;}if(value&&typeof value==='object')for(const child of Object.values(value))visit(child);};visit(original);
   const historical=path.match(/^historique\/[^/]+\//)?.[0],records=[];for(const reference of references){const resolved=historical&&converted.has(historical+reference)?historical+reference:reference;if(converted.has(resolved))records.push(converted.get(resolved).conversion);}
   if(!records.length&&remapped===original)return raw;return new Blob([JSON.stringify(records.length?{...remapped,archiveRasterConversions:records,archiveRasterMetadata:'Native scientific metadata and PNG descriptors describe the original method output; archiveRasterConversions describes the converted presentation files.'}:remapped)],{type:raw.type||'application/json'});
  },blob=await read();entries.push({path:layout.paths.get(path),size:blob.size,read});
 }
 const inventory=JSON.stringify(manifest,null,2);if(new TextEncoder().encode(inventory).length>8*1024**2)throw Error('Inventaire supérieur à 8 Mio : fractionnez le lot pour permettre sa reprise.');add('sherloq-batch.json',new Blob([inventory],{type:'application/json'}));
 result=await (dependencies.zipWriter??diskBatchZip)(entries,{signal,onProgress:value=>advance(.765+.235*value),reserve:converter.reserveMemory,retainCleanup:retry=>{retryZip=retry;}});
 }catch(error){failure=withDownloadFailure(error,{});}
 ticket.complete();
 try{await ticket.retire();}
 catch(error){failure=cleanupFailure(failure,error);}
 if(failure)throw failure;
 return result;
}
