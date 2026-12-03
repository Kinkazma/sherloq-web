import {createBatchArtifactStore} from './batch-artifacts.js?v=0.34.0';
import {diskBatchZip} from './batch-zip.js?v=0.34.0';
import {resolveComputeProfile} from './resource-policy.js?v=0.34.0';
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

export async function exportTabArchive(tabs, settings, {language, computeProfile, download, signal, onProgress}) {
 const french = language === 'fr';
 const artifacts = await createBatchArtifactStore();
 const used = new Set(), entries = [], skipped = [];
 const budget = new Budget(resolveComputeProfile(computeProfile).memoryBudgetBytes);
 const reserve = bytes => budget.reserve(bytes);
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

 try {
  for (const [index, {record, title}] of tabs.entries()) {
   signal.throwIfAborted();
   onProgress(index / (tabs.length + 1));
   const view = tabExportView(record), before = entries.length;
   let failure;
   if (view) {
    try {
     if (view.hasResult || view.hasRetainedHistogram) {
      await record.controller.exportImage(settings, {write, resultOnly:true, groupSignal:signal});
     }
     if (entries.length === before && view.hasReport) {
      const report = await record.controller.exportReport({write});
      if (report?.ok === false) throw report.error;
     }
    } catch (error) {
     signal.throwIfAborted();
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
  const output = await diskBatchZip(entries, {signal, reserve, onProgress:value=>onProgress((tabs.length + value) / (tabs.length + 1))});
  try {
   await download(output, french ? 'SHERLOQ-onglets.zip' : 'SHERLOQ-tabs.zip', {signal, autoDispatch:false});
  } catch (error) {
   if (!error?.downloadOwnershipTransferred) await output.cleanup?.();
   throw error;
  }
  return {exported, skipped:skipped.length};
 } finally {
  await artifacts.dispose();
 }
}
