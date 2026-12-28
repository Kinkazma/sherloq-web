import {createBatchArtifactStore} from './batch-artifacts.js?v=0.33.2';
import {diskBatchZip} from './batch-zip.js?v=0.33.2';
import {resolveComputeProfile} from './resource-policy.js?v=0.33.2';
import {memoryTabArchive,storageRefused} from './workspace-memory-archive.js?v=0.38.0';
import {Budget} from './unified-engine/src/cache.js';

export function tabExportView(record) {
 if (!record || record.id === 'original' || record.closed || record.loading || record.error) return null;
 const view = record.controller?.snapshot();
 return view && !view.busy && !view.importing && (view.hasResult || view.hasRetainedHistogram || view.hasReport) ? view : null;
}

function uniquePath(name, used) {
 const safe = name.normalize('NFC').replace(/[<>:"/\\|?*\p{Cc}]/gu, '-').replace(/^[. ]+|[. ]+$/g, '') || 'export';
 const dot = safe.lastIndexOf('.');
 const stem = dot > 0 ? safe.slice(0, dot) : safe;
 const extension = dot > 0 ? safe.slice(dot) : '';
 let candidate = safe;
 for (let count = 2; used.has(candidate.toLowerCase()); count++) candidate = `${stem}-${count}${extension}`;
 used.add(candidate.toLowerCase());
 return candidate;
}

export async function exportTabArchive(tabs, settings, options) {
 const {signal}=options;
 signal.throwIfAborted();
 const readyRecords=[];
 const targets=tabs.map(({record})=>{
  const view=tabExportView(record),controller=record.controller;
  const guard=controller?.tabExportGuard?.();
  if(view)readyRecords.push(record);
  const image=!!(view?.hasResult||view?.hasRetainedHistogram);
  const selectedPage=view?.pdf?view.selectedPage:undefined;
  const diskView=()=>{
   if(!view||record.controller!==controller||guard&&guard()!==true)return null;
   const now=tabExportView(record);
   if(!now||image!==!!(now.hasResult||now.hasRetainedHistogram)||
      view.pdf&&now.selectedPage!==selectedPage)return null;
   return now;
  };
  return {controller,image,diskView,current:()=>typeof guard==='function'&&!!diskView()};
 });
 options.onTargets?.(readyRecords);
 // Targets and guards are captured before any optional preview retirement.
 // Keep the hold across the entire disk attempt and a possible memory fallback.
 const holds=[];
 try{
  for(const {image,controller} of targets){
   const hold=image&&controller?.parkForArchive?.();
   if(hold)holds.push(hold);
  }
  if(holds.length)await Promise.all(holds.map(hold=>hold.ready));
  signal.throwIfAborted();
  return await preparedArchive(tabs,settings,options,targets);
 }finally{
  for(const hold of holds)hold.resume();
 }
}

async function preparedArchive(tabs,settings,options,targets){
 const {signal}=options;
 let artifacts;
 try{artifacts=await createBatchArtifactStore();}
 catch(error){
  if(!storageRefused(error,true))throw error;
  return memoryTabArchive(targets,settings,options,uniquePath);
 }
 const attempt={published:false,reserveIndexedArchive:options.reserveIndexedArchive};
 try{
  try{return await diskArchive(artifacts,tabs,settings,options,attempt,targets);}
  finally{
   try{await artifacts.dispose();}
   catch(cleanup){attempt.retirementFailed=true;throw cleanup;}
  }
 }catch(error){
  signal.throwIfAborted();
  if(attempt.published||attempt.retirementFailed||!storageRefused(error))throw error;
  // Only a second pass is a retry. A refusal when opening storage goes
  // straight to memory and keeps its ordinary first-pass progress.
  return memoryTabArchive(targets,settings,{
   ...options,onProgress:value=>options.onProgress(value,true)
  },uniquePath);
 }
}

async function diskArchive(artifacts,tabs,settings,{language,computeProfile,download,signal,onProgress},attempt,targets){
 const french = language === 'fr';
 const used = new Set(), entries = [], skipped = [];
 const budget = new Budget(resolveComputeProfile(computeProfile).memoryBudgetBytes);
 // Only the IndexedDB writer borrows here. Its own cleanup owns both
 // releases. A stand-alone caller without a shelf keeps its local budget.
 const reserve = bytes => attempt.reserveIndexedArchive
  ? attempt.reserveIndexedArchive(bytes,budget.limit,language)
  : budget.reserve(bytes);
 let exported = 0;

 async function store(path, blob) {
  signal.throwIfAborted();
  await artifacts.set(path, blob);
  entries.push({path, size:blob.size, read:()=>artifacts.get(path)});
 }

 async function write(output, name, options = {}) {
  const blob = output.blob ?? output;
  const path = uniquePath(name, used);
  try { await store(path, blob); }
  finally { await (options.cleanup ?? output.cleanup)?.(); }
  return {schema:'sherloq.download-lease/1', ownsTemporaryFile:true, id:path, state:'ready'};
 }

 for (const [index, {title}] of tabs.entries()) {
  signal.throwIfAborted();
  const local=value=>onProgress(.84*(index+value)/tabs.length);local(0);
  const {controller,diskView}=targets[index];
  const view = diskView(), before = entries.length;
  let failure;
  if (view) {
   try {
    if (view.hasResult || view.hasRetainedHistogram) {
     await controller.exportImage(settings, {write, resultOnly:true, groupSignal:signal,groupProgress:local});
    }
    if (entries.length === before && !view.hasResult && !view.hasRetainedHistogram && view.hasReport) {
     const report = await controller.exportReport({write,groupProgress:local});
     if (report?.ok === false) throw report.error;
    }
   } catch (error) {
    signal.throwIfAborted();
    if(storageRefused(error)||error?.exportCleanupPending||error?.downloadCleanupErrors?.length) throw error;
    failure = error?.message ?? String(error);
   }
  }
  if (entries.length > before) exported++;
  if (failure || entries.length === before) {
   const reason = failure || (french ? 'Aucun résultat disponible au moment de l’export.' : 'No result available at export time.');
   skipped.push(`${title} — ${reason}`);
  }
 }
 if (!exported) throw Error(skipped.join('\n') || (french ? 'Aucun résultat à exporter.' : 'No results to export.'));
 if (skipped.length) {
  const path = uniquePath(french ? 'Onglets non exportés.txt' : 'Tabs not exported.txt', used);
  await store(path, new Blob([skipped.join('\n') + '\n'], {type:'text/plain'}));
 }
 const output = await diskBatchZip(entries, {signal, reserve, onProgress:value=>onProgress(.84+.16*value)});
 attempt.published=true;
 try {
  await download(output, french ? 'SHERLOQ-onglets.zip' : 'SHERLOQ-tabs.zip', {signal, autoDispatch:false});
 } catch (error) {
  if (!error?.downloadOwnershipTransferred) await output.cleanup?.();
  throw error;
 }
 return {exported, skipped:skipped.length};
}
