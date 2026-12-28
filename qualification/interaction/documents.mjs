// File inputs are mounted by the isolated guest. Neither the browser's
// local HTTP server nor the public workflow accepts original paths.
import {lstat,realpath} from 'node:fs/promises';
import {join,isAbsolute} from 'node:path';
import {imageExtension} from '../port/album.mjs';
import {inspectResults} from './document-batch.mjs';
import {binding,validZones,verifyReceipt} from './document-verify.mjs';
import {interactionWait,startOperation,chooseOperation} from './open-ui.mjs';

const schema='sherloq.original-files/1';
const batch='private-batch';
const admitted=(scenario,ext)=>imageExtension(ext)||(scenario===batch&&ext==='pdf');
const numbered=/^private-document-[0-9]{3}$/;
export function documentScenario(s){
  return typeof s==='string'&&(s===batch||(numbered.test(s)&&Number(s.slice(-3))>=1&&Number(s.slice(-3))<=512));
}

export async function pathsFor(scenario,files,root=process.env.SHERLOQ_ORIGINAL_ROOT){
  if(!documentScenario(scenario)||!Array.isArray(files)||!files.length||files.length>512||
     (scenario!==batch&&files.length!==1)||!validZones(files,scenario===batch)||!root||!isAbsolute(root)||await realpath(root)!==root)
    throw Error('Missing private input');
  let total=0;
  const paths=[],seen=new Set();
  for(const [i,{key,size,sha256,ext}] of files.entries()){
    if(key!==(scenario===batch?'document-'+String(i+1).padStart(3,'0'):scenario.slice(8))||
       !Number.isSafeInteger(size)||size<=0||(total+=size)>200*2**20||
       typeof sha256!=='string'||!/^[a-f0-9]{64}$/.test(sha256)||seen.has(sha256)||
       typeof ext!=='string'||!admitted(scenario,ext))throw Error('Bad input descriptor');
    seen.add(sha256);
    const path=join(root,key+'.'+ext),stat=await lstat(path);
    if(!stat.isFile()||stat.size!==size||stat.nlink!==1||(stat.mode&0o777)!==0o400)
      throw Error('Invalid staged file');
    paths.push(path);
  }
  return paths;
}

async function pick(page,selector,files,paths){
  const [picker]=await Promise.all([page.waitForEvent('filechooser',{timeout:10000}),
    selector.click({timeout:8000})]);
  if(files.length>1&&!picker.isMultiple())throw Error('Single-file picker');
  // Capture before the product clears the input, even on a detached picker.
  const ticket=await picker.element().evaluateHandle(el=>{
    const ref={};
    el.addEventListener('change',()=>{ref.files=Array.from(el.files);},{once:true,capture:true});
    return ref;
  });
  try{
    await picker.setFiles(paths,{timeout:0});
    return await ticket.evaluate(async({files},expected)=>{
      if(files?.length!==expected.length)return false;
      const {hashFile}=await import('./browser/inputs.mjs');
      for(const [i,f] of files.entries()){
        const {key,size,sha256,ext}=expected[i];
        if(f.name!==key+'.'+ext||f.size!==size||await hashFile(f)!==sha256)return false;
      }
      return true;
    },files);
  }finally{await ticket.dispose();}
}

function readOriginal({size,sha256}){
  const state=globalThis.labWorkspace.state,src=state.documents.get('original');
  if(!src)return {pending:true};
  if(src.error||src.closed)return {fault:true};
  const ctl=src.controller,info=ctl?.snapshot?.();
  if(src.loading||ctl?.busy||ctl?.importing||info?.busy||ctl?.previewPreparationBusy||
     info?.previewPending||src.openingPreview||info?.openingPresentation)
    return {waitingFor:'opening'};
  const input=ctl?.input(),canvas=src.panel?.shadowRoot?.getElementById('canvas');
  return {width:input?.source?.width??0,height:input?.source?.height??0,
    sameSource:input?.hash===sha256&&input?.file?.size===size,
    visible:!!(state.active===src.id&&src.loading===false&&src.panel?.inert===false&&
      canvas?.width&&canvas.height&&canvas.getClientRects().length&&
      getComputedStyle(canvas).visibility==='visible'&&(!canvas.checkVisibility||canvas.checkVisibility()))};
}

// Keep the UI counts independent of the model receipt.
function readBatch(d){
  const count=s=>d.querySelectorAll(s).length;
  const importErrors=count('.batch-documents .batch-error');
  const result={busy:globalThis.labDocuments.busy(),importErrors,
    documents:count('.batch-document'),images:count('.batch-image-card'),
    selected:count('.batch-image-card > label > input:checked'),
    errors:count('.batch-error,.batch-failure-summary')-importErrors-
      globalThis.labDocuments.repeatedImportErrors(d),
    completed:0,flagged:0,sift:0,orb:0,
    outputs:count('.batch-individual-outputs .batch-run-result'),studies:count('.batch-study-result')};
  for(const title of d.querySelectorAll('.batch-individual-outputs .batch-run-result > span:first-child')){
    const parts=title.textContent.split(' · ');
    if(['À examiner','Inspect','flagged'].includes(parts.at(-1))){
      parts.pop();
      result.flagged++;
    }
    if(!['Terminé','done','Completed'].includes(parts.pop()))continue;
    result.completed++;
    const method=parts.join(' ');
    if(/\bSIFT\b/.test(method))result.sift++;
    if(/\bORB\b/.test(method))result.orb++;
  }
  return result;
}

async function declineReport(page,report){
  const cancel=page.locator('dialog.batch-error-dialog[open] .batch-error-actions button[autofocus]:not(.batch-primary)');
  if(await cancel.count()){
    await cancel.click({timeout:6000});
    report.declinedExport=true;
  }
}

async function finishBatch(page,dialog,report){
  await declineReport(page,report);
  await dialog.locator('.batch-window-actions .batch-close').first().click({timeout:8000});
  report.closed=!await dialog.isVisible();
  if(!report.closed)report.reason??='close-refused';
}

export async function runBatch(page,files,paths,report,wait,progress){
  report.pdf=files.flatMap((f,i)=>f.ext==='pdf'?[i+1]:[]);
  const dialog=page.locator('#batch-dialog');
  const get=s=>dialog.locator(s).first();
  const click=s=>get(s).click({timeout:8000});
  const word=(area,key)=>'.batch-'+area+' button[data-batch-word="'+key+'"]';
  const checked='input[data-batch-tool]:checked';
  async function toggle(s){
    for(const group of ['.batch-tool-group','.batch-ai-tools']){
      const selector='details'+group+':not([open]):has('+s+') > summary';
      if(await dialog.locator(selector).count())await click(selector);
    }
    await click(s);
  }
  report.step='open';
  await page.locator('#batch-open').click({timeout:8000});
  report.step='configure';
  await click(word('nav','analyses'));
  const n=await dialog.locator(checked).count();
  for(let i=0;i<n;i++)await toggle(checked);
  report.backends=[];
  for(const id of ['clone-0','clone-4']){
    const option='input[data-batch-tool="'+id+'"]';
    await toggle(option);
    const card=dialog.locator('.batch-tool:has('+option+')');
    const summary=card.locator('details:not([open]) > summary').first();
    if(await summary.count())await summary.click({timeout:6000});
    const backend=card.locator('select:has(option[value="cpu"]):has(option[value="auto"])');
    if(await backend.count()!==1)throw Error('Missing backend choice');
    const before=await backend.inputValue();
    if(!['auto','webgpu','cpu'].includes(before))throw Error('Unexpected backend');
    await chooseOperation(backend,'auto');
    if(await backend.inputValue()!=='auto')throw Error('Backend selection failed');
    report.backends.push({id,before,requested:'auto'});
  }
  if(await dialog.locator(checked).count()!==2)throw Error('Unexpected tool selection');
  await click(word('nav','documents'));
  report.step='picker';
  report.intact=await pick(page,get('.batch-drop .batch-primary'),files,paths);
  if(!report.intact){
    report.reason='source-unconfirmed';
    return;
  }
  async function settled(step,ready){
    report.step=step;
    const response=await wait(step,async()=>{
      const s=await dialog.evaluate(readBatch);
      return s.busy?{waitingFor:'working',sample:{images:s.images,outputs:s.outputs}}:
        {pending:!s.errors&&!ready(s),data:s};
    },8000,160);
    return response.data;
  }
  const ui=await settled('import',s=>s.documents===files.length||s.importErrors>0);
  const inventory=()=>page.evaluate(files=>globalThis.labDocuments.inventory(files),files);
  report.imported=await inventory();
  const {images,review,excluded,embeddedJpeg,decodedPdf,errors,records}=report.imported;
  await progress('file-import',{images,review,excluded,embeddedJpeg,decodedPdf,errors});
  const refused=report.imported.refused??[];
  const missing=refused.filter(f=>f.missing).length;
  if(errors)report.reason='import-error';
  // Continue only for attributable refusals. Unaccounted omissions or a UI
  // inconsistent with the model would invalidate every ordinal after a gap.
  if(ui.errors||ui.importErrors!==errors||ui.documents+missing!==files.length||
     refused.reduce((n,f)=>n+f.errors,0)!==errors||ui.images!==images){
    report.reason??='incomplete-import';
    return;
  }
  // Check the original automatic proposal before applying any test rectangle.
  // Never click an ambiguous checkbox: that would credit a human reviewer.
  if(records.some(r=>r.selected!==(r.state==='ready'))||
     records.filter(r=>r.selected).length!==ui.selected){
    report.reason??='selection-mismatch';return;
  }
  let current=ui;
  if(files.some(f=>f.zones)){
    report.step='zones';
    report.zones=await page.evaluate(files=>globalThis.labDocuments.applyZones(files),files);
    if(report.zones.unmatched.length)report.reason??='zone-unmatched';
    report.imported=await inventory();
    current=await dialog.evaluate(readBatch);
    if(report.imported.records.length!==records.length||report.imported.records.some((r,i)=>
      r.zone?r.zone.previousScope!==records[i].scope||r.zone.previousState!==records[i].state||
        r.pixels!==records[i].pixels:JSON.stringify(r)!==JSON.stringify(records[i]))){
      report.reason??='selection-changed';return;
    }
  }
  const selected=report.imported.records.flatMap((r,i)=>r.selected?[i+1]:[]);
  report.selected=selected.length;
  if(!report.selected||selected.length!==current.selected||
     report.imported.records.some(r=>r.selected!==(r.state==='ready'))){
    report.reason??=selected.length?'selection-mismatch':'no-eligible-image';
    return;
  }
  await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  if(JSON.stringify(report.imported)!==JSON.stringify(await inventory())){
    report.reason='selection-changed';
    return;
  }
  await click(word('selection-bar','selection'));
  report.step='launch';
  if(await dialog.locator(checked).count()!==2)throw Error('Unexpected tool selection');
  await startOperation(get(word('actions','start')));
  const result=await settled('compute',s=>s.studies>0&&s.outputs>0);
  report.runs=await page.evaluate(()=>globalThis.labDocuments.outputs());
  report.unchanged=JSON.stringify(report.imported)===JSON.stringify(await inventory());
  if(report.runs.some(run=>{
    const row=report.imported.records[run.image-1];
    return run.status==='done'&&(!row||run.preparation!==row.preparation||run.geometry!==row.geometry);
  }))report.reason??='preparation-mismatch';
  const {outputs,completed,studies,flagged,sift,orb}=result;
  report.results={outputs,completed,studies,flagged,sift,orb,errors:result.errors};
  if(result.errors||report.runs.length!==selected.length*2||
     report.runs.some(run=>run.status!=='done'||run.error)){
    report.reason??='batch-errors';
    report.gpuUnavailable=await dialog.locator('.batch-failure-summary').evaluateAll(nodes=>
      nodes.some(node=>node.textContent.includes('GPU_UNAVAILABLE')));
    await declineReport(page,report);
  }
  if(!report.unchanged||result.importErrors!==errors){
    report.reason??='selection-changed';
    return;
  }
  report.step='view';
  await inspectResults(page,dialog,wait,selected,report);
  if(report.views.some(v=>v.error))report.reason??='display-error';
  if(!report.reason)report.step='close';
}

// Keep the first failure and its step even if the close action also fails.
// The outer browser teardown has a separate receipt in guard.closed.
export async function batchLifecycle(page,report,run){
  try{await run();}
  catch{report.reason??='interaction';}
  if(report.step==='files'||report.step==='open')return;
  try{await finishBatch(page,page.locator('#batch-dialog'),report);}
  catch{
    report.closeUnconfirmed=true;
    report.reason??='close-unconfirmed';
  }
}

export async function observeDocuments(page,scenario,files,progress){
  const started=performance.now(),wait=interactionWait(progress);
  const report={schema,scenario,status:'failed',step:'files',intact:false,count:files.length};
  try{
    const paths=await pathsFor(scenario,files);
    report.binding=binding(files);
    if(scenario===batch)await batchLifecycle(page,report,()=>runBatch(page,files,paths,report,wait,progress));
    else{
      report.step='picker';
      report.intact=await pick(page,page.locator('#welcome-open'),files,paths);
      if(report.intact){
        report.step='original';
        await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
        report.original=await wait('original',()=>page.evaluate(readOriginal,files[0]));
        if(report.original.sameSource)report.sourceSha256=files[0].sha256;
        else report.reason=report.original.fault?'opening-error':'source-unconfirmed';
        if(!report.reason&&!report.original.visible)report.reason='canvas-unavailable';
      }
    }
    if(!report.reason&&(report.original||report.closed===true))report.status='finished';
  }catch{report.reason??='interaction';}
  report.elapsedMs=Math.round(performance.now()-started);
  return report;
}

// Checked by the receiver only. No scientific verdict is made on the runner.
export function verifyDocuments(scenario,r,expectedFiles){
  return documentScenario(scenario)&&verifyReceipt(scenario,r,expectedFiles,ext=>admitted(scenario,ext));
}
