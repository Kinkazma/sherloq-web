'use strict';
const by=k=>document.getElementById(k);
const data=JSON.parse(by('data').textContent);
const labels={
 'destination-refused':'Destination refusée avant envoi',
 'ui-control-unavailable':'Commande indisponible','ui-close-unconfirmed':'Fermeture du panneau non confirmée',
 'ui-deadline':'Délai du panneau atteint','ui-binding-lost':'Liaison de la source perdue',
 'ui-attachment-missing':'Annexe absente','ui-report-error':'Erreur du panneau rapportée',
 'ui-no-result':'Aucun résultat au relevé',
 'menu-original':'Retour à l’original','menu-absent':'Aucun panneau','menu-unavailable':'Commande indisponible',
 'menu-ambiguous':'Plusieurs commandes','menu-loading':'Chargement en cours','menu-no-input':'Entrée absente',
 'menu-empty-attachment':'Pièce jointe absente','menu-report-error':'Erreur du calcul affichée',
 'menu-panel-error':'Erreur du panneau','menu-source-unavailable':'Source indisponible',
 'menu-return-missing':'Retour au panneau non constaté','menu-home-missing':'Retour à l’original non constaté',
 'menu-manual':'Commande manuelle','menu-links':'Liens proposés','menu-report':'Rapport affiché',
 'menu-result':'Résultat affiché','menu-preparing':'Préparation en cours','menu-busy':'Calcul en cours',
 'menu-idle':'Panneau au repos','menu-close-pending':'Onglet encore présent',
 'panel-no-result':'Aucun résultat au relevé','panel-click':'Calcul demandé par bouton',
 'panel-output':'Sortie ou rapport visible','panel-report':'Rapport disponible',
 'panel-attachment':'Annexe absente','panel-binding':'Liaison du panneau perdue',
 'panel-command-changed':'Commande modifiée','panel-command-unavailable':'Calculer inaccessible',
 'panel-deadline':'Délai du panneau atteint','panel-error':'Erreur affichée','panel-idle':'Repos sans sortie',
 'close-dialog-accepted':'Fermeture de l’onglet confirmée','close-dialog-dismissed':'Dialogue écarté',
 'close-dialog-error':'Erreur du dialogue','transfer-notification-error':'Notification de transfert manquante',
 'resource-close-refused':'Fermeture des ressources refusée','resource-close-unconfirmed':'Fermeture sans confirmation',
 'batch-before-loss':'Retour du calcul avant coupure','batch-error':'Erreur avant relecture',
 'batch-cpu-for-gpu-request':'CPU déclaré avant coupure sur demande GPU',
 'batch-reported-fallback':'Repli déclaré avant coupure',
 'last-in-interrupted-session':'Dernière demande de la session interrompue',
 'shutdown-error':'Fermeture non confirmée','abnormal-exit':'Sortie anormale',
 'read-error':'Lecture interrompue','export-error':'Incident d’export',
 'gradient-inconclusive':'Gradient non mesuré','export-difference':'Écart sur la sortie',
 'download-difference':'Écart à l’enregistrement','parameter-difference':'Paramètres différents',
 'non-finite-score':'Score non fini',
 'cpu-for-gpu-request':'GPU demandé, CPU déclaré',
 'earlier-attempt':'Reçu antérieur','missing-mode':'Sans retour de voie',
 'not-run':'Calcul non lancé','no-start':'Sans départ enregistré','open-attempt':'Tentative ouverte',
 'reported-fallback':'Repli déclaré','missing-final-ack':'Confirmation absente',
 'page-ack-missing':'Acquittement manquant','previous-fallback':'Repli antérieur',
 'earlier-route':'Autre voie auparavant','rejected-reply':'Réponse écartée',
 'previous-cpu-for-gpu-request':'CPU auparavant pour une demande GPU',
 'previous-reported-fallback':'Repli déclaré auparavant','previous-not-run':'Calcul non lancé auparavant',
 'previous-error':'Erreur antérieure','previous-difference':'Écart antérieur',
 'previous-timeout':'Délai dépassé auparavant','previous-crashed':'Interruption antérieure du navigateur',
 'binding-conflict':'Identité ou entrée contradictoire','request-aborted':'Requête annulée',
 'resume-unbound':'Reprise non rattachée','cleanup-error':'Incident de fermeture',
 'partial-only':'Retour partiel','partial-output':'Sortie partielle','checkpoint-only':'Reçu seul',
 'pulse-without-output':'Activité sans sortie','receipts-only':'Reçus sans réponse finale',
 'decoder-difference':'Écart de décodage','client-import-difference':'Import ≠ entrée outil',
 'gradient-difference':'Écart de gradient','browser-event':'Incident navigateur',
 'storage-incident':'Incident de stockage','no-actual':'Voie absente','resource-missing':'Ressource absente',
 'modes-excluded':'Voies exclues','bounded-estimate':'Durée estimée','harness-error':'Erreur du pilote',
 'unsupported':'Indisponible',crashed:'Interruption du navigateur',timeout:'Délai dépassé',
 interrupted:'Interruption',error:'Erreur signalée',difference:'Écart mesuré',retried:'Nouvel essai',
 skipped:'Écartée',unsettled:'En attente',received:'Réponse reçue',warning:'Avertissement'
};
const names={accelerated:'Accéléré',cpu:'CPU',webgpu:'WebGPU',mixed:'Mixte',auto:'Auto',unknown:'Inconnue',
  none:'Sans réponse',multiple:'Plusieurs voies'};
const el=(tag,text,kind)=>{
  const n=document.createElement(tag);
  if(text!==undefined)n.textContent=String(text);
  if(kind)n.className=kind;
  return n;
};
const clear=n=>n.replaceChildren();
const num=n=>n.toLocaleString('fr-FR');
const word=(n,s,p=s+'s')=>num(n)+' '+(n>1?p:s);
function json(parent,title,value,open=false){
 const wrap=el('details');wrap.append(el('summary',title));
 const add=()=>{if(wrap.open&&wrap.childElementCount===1)wrap.append(el('pre',JSON.stringify(value,null,2)))};
 wrap.addEventListener('toggle',add);parent.append(wrap);
 if(open){wrap.open=true;add()}
}
function options(id,values,labels,all){
 const select=by(id);clear(select);
 if(all)select.add(new Option(all,''));
 for(const v of [...new Set(values)])select.add(new Option(labels[v]??v,v));
}
const route=m=>m.actual??'none';
const requested=m=>names[m.requested]??m.requested;
const histories=m=>[m,...m.previous];
const stamp=s=>typeof s==='string'?s.substring(11,23):'—';
function moment(t,x){
 const d=el('div',undefined,'moment');d.append(el('span',stamp(t)),el('span',x));return d;
}
function field(box,title,value){
 const item=el('div');item.append(el('small',title),el('span',value??'Non renseigné'));box.append(item);
}
const duration=n=>Number.isFinite(n)?num(Math.round(n*100)/100)+' ms':'Indisponible';
const memory=n=>Number.isFinite(n)?num(Math.round(n/1048576*100)/100)+' Mio':'Indisponible';
const alias=s=>s?s.slice(0,12)+'…':'Non renseigné';
function panelDetails(d,output){
 const o=output?.witness?.measurement;
 if(!o)return;
 const items=Array.isArray(o.facts)?o.facts:[];
 const values=key=>items.find(x=>x?.step===key)?.values;
 const readable=x=>typeof x==='string'&&x.length<=100?x:null;
 const yes=x=>x===true?'Oui':x===false?'Non':null;
 const bytes=x=>Number.isSafeInteger(x)&&x>=0?num(x)+' octets':null;
 const facts=el('div',undefined,'readings');
 const add=(name,value)=>field(facts,name,value);
 const route=x=>x==='cpu'?'CPU':x==='webgpu'?'WebGPU':x==='mixed'?'Mixte':readable(x);
 if(o.schema==='sherloq.comparison-pair/1'){
   add('Référence jointe',yes(values('attached')?.attached));
   for(const [key,title] of [['normal','Vue normale'],['ssim','SSIM']]){
     const v=values(key);
     if(!v)continue;
     add(title+' · travail déclaré',route(v.route?.actual));
     add(title+' · moteur du rapport',route(v.report?.backend));
     add(title+' · résultat présent',yes(v.hasResult));
   }
   if(o.pixels)for(const [key,title] of [['source','Source'],['reference','Référence']]){
     const p=o.pixels[key];
     add(title+' · pixels du canevas',p?.signal==='read'?alias(readable(p.sha256)):readable(p?.signal));
   }
   add('Panneau fermé',yes(values('closed')?.closed));
 }else if(o.schema==='sherloq.clone-controls/1'){
   const run=values('result'),params=run?.report?.params;
   const clicks=[...items].reverse().find(x=>Number.isInteger(x?.values?.events?.run))?.values?.events?.run;
   add('Méthode initiale',readable(values('initial')?.method));
   add('Méthode choisie',readable(values('zernike')?.method));
   add('Clics de calcul',clicks);
   if(params){
     add('Méthode du rapport',readable(params.profile));
     add('Itérations déclarées',Number.isInteger(params.iterations)?params.iterations:null);
     add('Miroir',yes(params.flip));
   }
   for(const [step,title] of [['zernike-wait','Méthode'],['short-wait','Itérations'],['configured-wait','Miroir']]){
     if(values(step))add('Attente · '+title,duration(values(step).ms));
   }
   add('Panneau fermé',yes(values('closed')?.closed));
 }else if(o.transfer){
   const t=o.transfer;
   add('Préparé en mémoire',bytes(values(t.key)?.bytes));
   add('Remis au navigateur',yes(t.received));
   add('Écriture terminée',yes(t.delivered));
   if(t.error)add('Étape interrompue',readable(t.error));
   if(t.received){
     add('Sur le disque',bytes(t.diskBytes));
     add('Relu',bytes(t.bytes));
     add('Fichier supprimé',yes(t.deleted));
   }
   add('Entrées du dossier à la fin',Number.isInteger(t.remaining)?t.remaining:null);
 }
 if(facts.childElementCount)d.append(facts);
}
function instruments(d,m,row){
 const t=m.measurement;
 if(!t)return;
 const a=row.attempts.find(a=>a.attempt===m.attempt);
 const env=active.sessions[a?.session];
 if(a)d.append(el('p','Tentative n° '+a.sessionRank+' dans la session '+alias(a.session)+
     ' · profil '+alias(env?.deviceId),'dim'));
 if(t.scope==='not-run')return;
 const readings=el('div',undefined,'readings');
 if([t.importMs,t.batchMs,t.elapsedMs].some(Number.isFinite)){
   field(readings,'Import',duration(t.importMs));
   field(readings,'Lot',duration(t.batchMs));
   field(readings,'Durée de la voie',duration(t.elapsedMs));
 }
 if(t.scope==='batch-with-source-readback'){
   field(readings,'Relecture des pixels',duration(t.readbackMs));
   field(readings,'Appel à l’outil',duration(t.forwardedMs));
   d.append(el('p','Ici le temps du lot comprend la relecture supplémentaire des pixels. Les durées se recouvrent.','dim'));
 }
 if(t.runs.length===1){
   const run=t.runs[0];
   field(readings,'Budget du moteur',memory(run.budgetBytes));
   field(readings,'Pic comptabilisé',memory(run.peakAccountedBytes));
   field(readings,'Session de calcul réutilisée',run.sessionReused===true?'Oui':run.sessionReused===false?'Non':'Inconnu');
 }
 if(Object.keys(t.memory).length){
   const end=t.memory.cleaned;
   field(readings,'Tas JavaScript après nettoyage',memory(end?.heapUsedBytes));
   field(readings,'Mémoire résidente',memory(end?.rssBytes));
   field(readings,'Mémoire physique GPU',memory(end?.physicalGpuBytes));
 }
 if(readings.childElementCount)d.append(readings);
}
function showTask(target,row){
 const d=el('div',undefined,'detail'),r=row.request;
 target.append(d);
 d.append(el('p',r.id+' · '+r.operation));
 if(row.bindingConflicts)json(d,'Données contradictoires dans les différentes pièces',row.bindingConflicts,true);
 json(d,'Demande et paramètres',r);
 for(const m of row.modes){
   const o=m.output;
   const title=requested(m)+' → '+(names[route(m)]??route(m));
   const parts=[];
   if(m.source==='checkpoint')parts.push('reçu intermédiaire');
   if(m.source==='partial')parts.push('retour partiel');
   if(o?.reason)parts.push(o.reason);
   if(o?.error)parts.push(o.error.code??'erreur');
   d.append(el('h3',[title,...parts].join(' · ')));
   instruments(d,m,row);
   panelDetails(d,o);
   if(m.previous.length)json(d,'Autres observations conservées pour cette voie',m.previous);
   if(o){
     for(const a of o.outputs??[]){
       const reason=a.science?.reason??a.error?.code;
       if(reason)d.append(el('p',reason));
       if(a.photo)json(d,'Décodage de la photographie',a.photo);
       const comparisons=(a.files??[]).filter(f=>f.comparison);
       if(comparisons.length)json(d,'Comparaisons des fichiers',comparisons);
     }
     if(o.witness)json(d,'Mesures du parcours',o.witness);
     if(o.archive)json(d,'Composition et contenu des exports',o.archive);
     if(o.views)json(d,'Vues et transitions',o.views);
   }
   json(d,'Retour de la voie',m);
 }
 if(row.rejected?.length)json(d,'Fragments non admis comme résultats',row.rejected);
 d.append(el('h3',word(row.attempts.length,'tentative')+' · UTC'));
 if(!row.attempts.length)d.append(el('p',row.reason??'Aucune tentative enregistrée.'));
 for(const [index,a] of row.attempts.entries()){
   const timeline=el('details');timeline.open=index===row.attempts.length-1||!!a.error;
   timeline.append(el('summary','Essai '+(index+1)+' · '+(a.start?.slice(0,10)??'')+' · '+
      (a.elapsed!==null?num(a.elapsed)+' s':'durée inconnue')+' · '+(a.phase??'départ')));
   timeline.append(moment(a.start,'Départ de la tentative'));
   const trace=a.pulses.map(p=>{
     const values=[p.requested,p.phase];
     const batch=p.progress?.batch;
     if(batch&&Array.isArray(batch.outputs)){
       const first=batch.outputs[0];
       values.push('Lot déclaré');
       if(first?.actual)values.push(names[first.actual]??first.actual);
       if(Number.isInteger(first?.files))values.push(word(first.files,'fichier')+' pour la première sortie');
     }
     return {seq:p.seq,display:moment(p.at,values.filter(Boolean).join(' · '))};
   });
   for(const [name,seq] of Object.entries(a.receipts)){
     const m=row.modes.flatMap(histories).find(item=>item.seq===seq);
     trace.push({seq,display:moment(m?.at,'Reçu de calcul · '+name)});
   }
   for(const v of trace.sort((x,y)=>x.seq-y.seq))timeline.append(v.display);
   if(a.end)timeline.append(moment(a.end,'Fin · '+(a.error?.code??a.report?.collection??a.status)));
   if(a.error)json(timeline,'Incident',a.error,true);
   json(timeline,'Observations et événements',a);
   if(active.sessions[a.session])json(timeline,'Session de mesure',active.sessions[a.session]);
   d.append(timeline);
 }
 if(r.runnable&&r.modes.length&&/^[a-f0-9]{64}$/.test(r.id)&&/^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(row.stage)){
   d.append(el('h3','Préparer une relance ciblée'));
   d.append(el('p','Depuis la racine du banc, avec le fichier reçu dans ce dossier. Ces commandes préparent la sélection et affichent son plan. Aucun navigateur ne démarre.'));
   if(active.renamed)d.append(el('p','Employer la copie locale nommée '+active.file+' pour ces exemples.'));
   const prefix='choix-'+r.id.slice(0,12)+'.json';
   d.append(el('pre','python3 -B -m capture select '+active.file+' --step '+row.stage+' --task '+r.id+
      ' --candidate --out '+prefix+'\npython3 -B -m capture plan '+prefix));
   d.append(el('p','La variante candidate accepte une autre édition compatible. Pour exiger l’édition de page d’origine, retirer --candidate. La sélection reprend les paires liées.'));
 }
}
function entry(row){
 const d=el('details',undefined,'task'),s=el('summary'),r=row.request;
 const who=el('span'),path=el('span'),facts=el('span');
 const size=Array.isArray(r.native)?r.native.join(' × '):r.sizeMP===41?'1 + 10 + 30 Mpx':r.sizeMP?num(r.sizeMP)+' Mpx':'';
 who.append(el('b',r.case),el('small',[row.stage,r.sample,size,'n° '+r.repetition].filter(Boolean).join(' · ')));
 for(const m of row.modes){
   const tag=el('span',requested(m)+' → '+(names[route(m)]??route(m)),'badge');
   tag.title=[m.output?.functional,m.output?.acceleration,m.output?.reason].filter(Boolean).join(' · ');
   path.append(tag);
   for(const v of m.previous)path.append(el('span','Autre relevé · '+(names[route(v)]??route(v)),'badge'));
 }
 if(!row.modes.length)path.append(el('small','Aucune voie retenue'));
 const flags=row.flags;
 for(const f of flags)facts.append(el('span',labels[f]??f,'badge '+(f==='received'?'received':'signal')));
 if(!flags.length)facts.append(el('span',row.status??'Sans statut','badge'));
 s.append(who,path,facts);d.append(s);
 d.addEventListener('toggle',()=>{if(d.open&&d.childElementCount===1)showTask(d,row)});
 return d;
}
let active,filtered,offset=0;
const pageSize=20;
const ids=['step','flag','requested','actual','search'];
function paint(){
 const box=by('items');clear(box);
 for(const r of filtered.slice(offset,offset+pageSize))box.append(entry(r));
 by('found').textContent=word(filtered.length,'tâche')+' sur '+num(active.tasks.length);
 by('prev').disabled=offset===0;by('next').disabled=offset+pageSize>=filtered.length;
 by('current').textContent=filtered.length?(offset/pageSize+1)+' / '+Math.ceil(filtered.length/pageSize):'0 / 0';
 if(!filtered.length)box.append(el('p','Aucune tâche ne réunit ces critères.'));
}
function select(){
 offset=0;
 const [s,f,r,a,search]=ids.map(k=>by(k).value);
 const text=search.trim().toLowerCase();
 filtered=active.tasks.filter(t=>(!s||t.stage===s)&&(!f||t.flags.includes(f))&&
   ((!r&&!a)||t.modes.some(m=>(!r||m.requested===r)&&(!a||(by('history').checked?histories(m):[m]).some(v=>route(v)===a))))&&
   (!text||JSON.stringify(t).toLowerCase().includes(text)));
 paint();
}
function load(){
 active=data[Number(by('lot').value)];
 const all=active.tasks,modes=all.flatMap(t=>t.modes);
 const cards=by('totals');clear(cards);
 for(const [v,title] of [[all.length,'Demandes'],[all.reduce((a,t)=>a+t.attempts.length,0),'Tentatives'],
    [modes.filter(m=>m.output).length+' / '+modes.length,'Voies avec retour'],
    [all.filter(t=>t.flags.includes('unsettled')).length,'Tâches en attente']]){
   const card=el('div');card.append(el('strong',v),el('span',title));cards.append(card);
 }
 const context=by('environment');clear(context);
 const identity=by('identity');clear(identity);
 const first=active.steps[0];
 const same=new Set(active.steps.map(s=>s.build?.sha256)).size===1;
 field(identity,'Code du poste',active.station);
 field(identity,'Navigateur',Array.from(new Set(Object.values(active.sessions).map(x=>
    [x.device?.target,x.device?.version].filter(Boolean).join(' ')).filter(Boolean))).join(' · ')||'Aucune session identifiée');
 field(identity,'Moteur',same?[first.build?.engineVersion,alias(first.build?.sha256)].filter(Boolean).join(' · '):'Plusieurs éditions');
 field(identity,'Pilote de collecte',alias(active.driver));
 context.append(el('p','Campagne '+active.campaign+' · Poste '+(active.station??'non renseigné')));
 context.append(el('p','Programme '+active.plan+' · Pilote de collecte '+(active.driver??'non renseigné')));
 context.append(el('p','Empreinte SHA-256 du retour · '+active.sha256));
 if(active.uiDraw)json(context,'Position de tirage et périmètre des commandes',active.uiDraw);
 for(const stage of active.steps){
   const incident=stage.events.some(e=>e.kind!=='stop');
   json(context,stage.name+' · '+stage.browser+' · '+word(stage.requested,'demande')+
        (!stage.opened?' · sans ouverture':incident?' · incident technique':''),stage);
 }
 json(context,'Sessions et capacités déclarées',active.sessions);
 options('step',active.steps.map(v=>v.name),{},'Toutes');
 options('flag',all.flatMap(t=>t.flags).sort(),labels,'Toutes');
 options('requested',modes.map(m=>m.requested),names,'Toutes');
 options('actual',modes.flatMap(histories).map(route),names,'Toutes');
 by('history').checked=false;
 by('search').value='';select();
}
data.forEach((v,i)=>by('lot').add(new Option(v.file,String(i))));
by('lot').addEventListener('change',load);
ids.forEach(id=>by(id).addEventListener(id==='search'?'input':'change',select));
by('history').addEventListener('change',select);
by('clear').addEventListener('click',()=>{ids.forEach(k=>by(k).value='');by('history').checked=false;select();by('search').focus()});
by('prev').addEventListener('click',()=>{offset=Math.max(0,offset-pageSize);paint();by('found').focus()});
by('next').addEventListener('click',()=>{offset+=pageSize;paint();by('found').focus()});
load();
