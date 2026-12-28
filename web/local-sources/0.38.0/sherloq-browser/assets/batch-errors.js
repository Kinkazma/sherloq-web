// Only diagnostic fields. Never include a filename, source hash, image,
// stack trace, task input, raw exception message or prior session events.
export const batchFailureLimit = 12;
const id = value => typeof value === 'string' && /^[a-zA-Z0-9._-]{1,96}$/.test(value) ? value : undefined;
const code = value => typeof value === 'string' && /^[A-Z][A-Z_0-9]{1,79}$/.test(value) ? value : 'BATCH_ERROR';
const timestamp = () => new Date().toISOString();
export function createBatchDiagnostics(){
 const startedAt=timestamp(),passes=[],events=[];
 let images=0,engineVersion;
 function issue(phase,error,index,pass,run,image){
  const event={time:timestamp(),kind:'batch.'+phase,level:'error',error:{code:code(error?.code)}};
  if(Number.isInteger(index))event.imageNumber=index+1;
  if(pass)Object.assign(event,{toolId:pass.toolId,operation:pass.operation,backend:id(run?.backend)});
  if(image)for(const key of ['width','height'])if(Number.isSafeInteger(image[key]))event[key]=image[key];
  if(run?.partial)event.failedGroups=Object.entries(run.error?.groups?.states??{}).filter(([,state])=>['failed','paused','unavailable','cancelled'].includes(state)).map(([group])=>({group:id(group),code:code(run.error.groups.errors?.[group]?.code)}));
  events.push(event);
 }
 return {
  passes,issue,
  start(recipes,count,engine){
   images=count;engineVersion=id(engine.version);
   for(const recipe of recipes)passes.push({toolId:id(recipe.id),operation:id(recipe.operation),successful:0,reused:0,partial:0,failed:0,skipped:0});
  },
  record(pass,run,index,image){
   if(run.status==='done')pass.successful++;
   else{
    if(run.status==='partial'&&!run.noResult)pass.partial++;
    else pass.failed++;
    issue('tool',run.error,index,pass,run,image);
   }
   if(run.exportError||run.errorReportError)issue('export',run.exportError??run.errorReportError,index,pass,run,image);
  },
  report(cancelled){
   if(!events.length)return null;
   return {schema:'sherloq.session/1',session:crypto.randomUUID(),startedAt,exportedAt:timestamp(),engineVersion,
    batch:{schema:'sherloq.batch-errors/1',images,passes,cancelled,failureLimit:batchFailureLimit},
    eventCount:events.length,errorCount:events.length,events};
  }
 };
}

export const batchReportBlob=report=>new Blob([JSON.stringify(report,null,2)],{type:'application/json'});
export const batchReportName='rapport-erreurs-SHERLOQ.json';

let sender;
export function registerBatchReportSender(send){sender=send;}

export async function saveBatchErrors(document,report,download){
 const blob=batchReportBlob(report);
 if(download)return download(blob,batchReportName);
 const link=document.createElement('a'),url=URL.createObjectURL(blob);
 link.href=url;link.download=batchReportName;link.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
}

export function offerBatchReport({document,report,language,download,onStatus}){
 if(!report?.errorCount)return;
 const fr=language==='fr',send=sender;
 const popup=document.createElement('dialog');
 popup.className='batch-dialog batch-error-dialog';
 popup.setAttribute('aria-labelledby','batch-errors-title');
 popup.setAttribute('aria-describedby','batch-errors-text');
 const add=(parent,tag,text,cls)=>{
  const node=document.createElement(tag);if(cls)node.className=cls;
  if(text)node.textContent=text;parent.append(node);return node;
 };
 const header=add(popup,'header','','batch-header');
 const title=add(header,'h2',fr?'Rapport d’erreurs du lot':'Batch error report');
 title.id='batch-errors-title';
 const body=add(popup,'div','','batch-error-body');body.id='batch-errors-text';
 const n=report.errorCount,stopped=report.batch.passes.filter(p=>p.skipped>0);
 add(body,'p',fr?(n===1?'Une erreur a été consignée.':n+' erreurs ont été consignées.'):(n===1?'One error was recorded.':n+' errors were recorded.'));
 if(stopped.length){
  const skipped=stopped.reduce((sum,p)=>sum+p.skipped,0);
  add(body,'p',fr?(stopped.length===1?'Un outil a été arrêté après 12 échecs sans résultat.':stopped.length+' outils ont été arrêtés après 12 échecs chacun, sans résultat.')+' '+(skipped===1?'Une analyse a été ignorée.':skipped+' analyses ont été ignorées.'):(stopped.length===1?'One tool stopped after 12 failures without a result.':stopped.length+' tools stopped after 12 failures each without a result.')+' '+(skipped===1?'One analysis was skipped.':skipped+' analyses were skipped.'));
 }
 add(body,'p',fr?'Le rapport indique les outils utilisés, les dimensions des images et les codes d’erreur. Les photos et les noms de fichiers restent sur votre appareil.':'The report lists the tools used, image dimensions and error codes. Photos and filenames stay on your device.');
 if(!send)add(body,'p',fr?'L’envoi direct est indisponible dans cette version.':'Direct submission is unavailable in this version.');
 const question=add(body,'strong',send?(fr?'Envoyer ce rapport au développeur ?':'Send this report to the developer?'):(fr?'Enregistrer le rapport pour l’envoyer au développeur ?':'Save this report to send to the developer?'));
 const actions=add(popup,'footer','','batch-error-actions window-actions');
 const no=add(actions,'button',fr?'Non':'No'),yes=add(actions,'button',fr?'Oui':'Yes','batch-primary primary');
 yes.type=no.type='button';no.autofocus=true;
 let busy=false;
 popup.oncancel=event=>{if(busy)event.preventDefault();};
 popup.onclose=()=>popup.remove();
 no.onclick=()=>{if(!busy)popup.close();};
 yes.onclick=async event=>{
  if(!event.isTrusted||busy||!popup.open)return;
  busy=yes.disabled=no.disabled=true;
  question.textContent=fr?'Préparation du rapport…':'Preparing report…';
  try{
   if(send)await send(report);
   else await saveBatchErrors(document,report,download);
   popup.close();
   if(send)onStatus?.(fr?'Rapport du lot envoyé au développeur.':'Batch report sent to the developer.');
  }catch{
   question.textContent=fr?'Impossible de transmettre le rapport. Vous pouvez l’enregistrer depuis les résultats du lot.':'Could not deliver the report. You can save it from the batch results.';
   yes.hidden=true;busy=no.disabled=false;no.textContent=fr?'Fermer':'Close';no.focus();
  }
 };
 document.body.append(popup);popup.showModal();no.focus();
 return popup;
}
