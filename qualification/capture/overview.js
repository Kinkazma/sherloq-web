'use strict';
const by=id=>document.getElementById(id);
const data=JSON.parse(by('data').textContent);
const count=n=>n.toLocaleString('fr-FR');
const words=(n,s,p=s+'s')=>count(n)+' '+(n>1?p:s);
function element(tag,text,cls){
  const el=document.createElement(tag);
  if(text!==undefined)el.textContent=text;
  if(cls)el.className=cls;
  return el;
}
const unique=items=>[...new Set(items)];
const verified=data.filter(r=>r.verified);
const labels={
 'destination-refused':'Destination refusée avant envoi',
 'ui-control-unavailable':'Commande indisponible','ui-close-unconfirmed':'Fermeture du panneau non confirmée',
 'ui-deadline':'Délai du panneau atteint','ui-binding-lost':'Liaison de la source perdue',
 'ui-attachment-missing':'Annexe absente','ui-report-error':'Erreur du panneau rapportée',
 'ui-no-result':'Aucun résultat au relevé',
  'missing-mode':'Voie sans sortie','no-start':'Sans départ','not-run':'Non lancé',
  'cpu-for-gpu-request':'CPU avec demande GPU','reported-fallback':'Repli déclaré',
  'previous-fallback':'Repli antérieur','previous-timeout':'Délai dépassé auparavant',
  'resource-close-refused':'Fermeture de ressource refusée',
  'resource-close-unconfirmed':'Fermeture de ressource non confirmée',
  'shutdown-error':'Incident de fermeture','abnormal-exit':'Sortie anormale',
  'page-ack-missing':'Acquittement absent','request-aborted':'Requête annulée',
  'browser-event':'Événement navigateur','partial-output':'Sortie partielle',
  'panel-no-result':'Aucun résultat au relevé','panel-click':'Calcul demandé par bouton',
  'panel-output':'Sortie ou rapport visible','panel-report':'Rapport disponible',
  'panel-attachment':'Annexe absente','panel-binding':'Liaison du panneau perdue',
  'panel-command-changed':'Commande modifiée','panel-command-unavailable':'Calculer inaccessible',
  'panel-deadline':'Délai du panneau atteint','panel-error':'Erreur affichée','panel-idle':'Repos sans sortie',
  'cleanup-error':'Incident de libération','export-error':'Incident d’export',
  warning:'Avertissement',error:'Erreur signalée',difference:'Écart mesuré',
  received:'Réponse reçue',retried:'Nouvel essai',timeout:'Délai dépassé',
  unsettled:'En attente',interrupted:'Interruption',skipped:'Écartée'
};
const signalName=k=>Object.hasOwn(labels,k)?labels[k]+' · '+k:k;
const browserName=k=>({chromium:'Chromium',firefox:'Firefox',webkit:'WebKit',chrome:'Chrome',unknown:'Inconnu'})[k]||k;
const browsers=r=>unique(r.browsers.map(v=>v.browser));
const codes=r=>unique(r.incidents.map(i=>i.code).filter(Boolean));
const station=r=>r.station||'absent';
const stations=unique(verified.map(station));
const stationName=id=>{
  if(id==='absent')return 'Non renseigné';
  let length=9;
  while(length<id.length&&stations.some(s=>s!==id&&s.startsWith(id.slice(0,length))))length++;
  return id.slice(0,length)+(length===id.length?'':'…');
};
const options=(id,list,label=v=>v)=>{
  for(const v of unique(list).sort())by(id).add(new Option(label(v),v));
};
options('station',stations,stationName);
options('browser',verified.flatMap(r=>browsers(r).length?browsers(r):['absent']),
  k=>k==='absent'?'Sans session déclarée':browserName(k));
options('signal',verified.flatMap(r=>Object.keys(r.signals)),signalName);
options('code',verified.flatMap(codes));
for(const [title,n] of [
  ['Fichiers présentés',data.length],['Paquets vérifiés distincts',unique(verified.map(r=>r.packet)).length],
  ['Doublons',verified.filter(r=>r.duplicateOf).length],['Invérifiables',data.length-verified.length]
]){
  const tile=element('div');
  tile.append(element('strong',count(n)),title);
  by('totals').append(tile);
}
const agents=r=>r.browsers.map(b=>browserName(b.browser)+(b.version?' '+b.version:''));
const retries=r=>r.signals.retried||0;
const resourceFlags=['resource-close-refused','resource-close-unconfirmed'];
const resourceIncident=r=>resourceFlags.some(k=>r.signals[k]||r.signals['previous-'+k]);
function closing(r){
  const c=r.counts;
  return c.shutdownErrors||c.unclosedSessions||c.nonzeroClosures||resourceIncident(r);
}
function item(label,first,second){
  const span=element('span',undefined,'item');
  span.append(element('span',label,'caption'),element('span',first));
  if(second)span.append(element('small',second));
  return span;
}
function summary(r){
  const h=element('summary'),file=element('span',undefined,'item file');
  const title=element('b');
  title.append(element('span','#'+r.index,'serial'),r.file||'Nom masqué');
  file.append(title);
  if(r.ambiguous)file.append(element('small','Nom répété · '+(r.verified?r.packet.slice(0,12)+'…':'sans empreinte vérifiée')));
  if(r.duplicateOf)file.append(element('small','Doublon du n° '+r.duplicateOf));
  else if(r.sameCampaignAs)file.append(element('small','Même campagne que le n° '+r.sameCampaignAs));
  h.append(file);
  if(!r.verified){
    h.append(element('span','Paquet invérifiable · mesures indisponibles','invalid notice'));
    return h;
  }
  const c=r.counts,list=codes(r);
  const sessions=agents(r).join(', ')||'Prévu · '+r.targets.map(browserName).join(', ');
  h.append(item('Navigateur',sessions,'Poste · '+stationName(station(r))),
    item('Demandes',count(c.requested)+' · '+count(c.pending)+' en attente',count(retries(r))+' avec nouvel essai'),
    item('Sans début / sortie',count(c.withoutStart)+' / '+count(c.withoutOutput),words(c.missingModes,'voie sans sortie','voies sans sortie')));
  const close=item('Fermeture',words(c.shutdownErrors,'erreur')+' · '+count(c.unclosedSessions)+' sans fin',
    count(c.nonzeroClosures)+' avec code ≠ 0');
  if(resourceIncident(r))close.append(element('span','Signal de ressource'));
  if(closing(r))close.classList.add('notice');
  const more=list.length>2?' + '+count(list.length-2):'';
  h.append(close,item('Codes relevés',(list.slice(0,2).join(' · ')||'—')+more,r.incidentsLimited?'Extrait limité':''));
  return h;
}
function facts(panel,title,pairs,wide=false){
  const box=element('section',undefined,wide?'wide':''),dl=element('dl',undefined,wide?'facts identity':'facts');
  for(const [k,v] of pairs)dl.append(element('dt',k),element('dd',v==null?'—':typeof v==='number'?count(v):v));
  box.append(element('h3',title),dl);panel.append(box);
}
function button(text,action){
  const b=element('button',text);
  b.type='button';b.addEventListener('click',action);return b;
}
function commands(r,panel){
  const section=element('section',undefined,'wide');
  const named=r.file&&!r.ambiguous;
  const file=named?r.file:'"$FICHIER"';
  const lines=['python3 -B -m capture check '+file+(r.verified?' --expect-sha256 '+r.packet:'')];
  if(r.verified)lines.push('python3 -B -m capture read '+file+' --list');
  if(r.ambiguous)section.append(element('p',r.verified?
    'Nom répété. Repérez le fichier par son numéro dans la liste des arguments et vérifiez son empreinte avant la lecture.':
    'Nom répété. Retrouvez le fichier par son numéro dans la liste des arguments. Aucune empreinte vérifiée.','notice'));
  section.append(element('h3','Relecture locale depuis le dossier qualification'),
    element('p',named?'Exemple si ce nom désigne le fichier reçu dans le dossier courant.':
      'Définir FICHIER avec le chemin du fichier n° '+r.index+' avant la relecture.'),
    element('pre',lines.join(' &&\n')));
  panel.append(section);
}
function detail(r){
  const body=element('div',undefined,'detail');
  if(!r.verified){
    body.append(element('p','Le fichier est absent, illisible ou invérifiable. Son contenu ne peut pas servir au pointage.','wide'));
    commands(r,body);return body;
  }
  const c=r.counts,t=r.timing;
  const nav=element('div',undefined,'wide');
  nav.append(button('Isoler cette campagne',()=>focusRecord(r.index,r.campaign)));
  const related=r.duplicateOf||r.sameCampaignAs;
  if(related)nav.append(button('Voir le n° '+related,()=>focusRecord(related)));
  body.append(nav);
  facts(body,'Demandes et voies',[
    ['Demandes prévues',c.requested],['En attente',c.pending],['Sans début',c.withoutStart],
    ['Sans sortie',c.withoutOutput],['Tentatives',c.attempts],['Demandes réessayées',retries(r)],
    ['Voies demandées',c.modes],['Voies sans sortie',c.missingModes],['Sorties sans voie établie',c.reportedWithoutRoute]
  ]);
  facts(body,'Sessions et fermeture',[
    ['Sessions',c.sessions],['Erreurs au démarrage',c.startupErrors],['Erreurs de fermeture',c.shutdownErrors],
    ['Sessions sans fermeture confirmée',c.unclosedSessions],['Fermetures à code non nul',c.nonzeroClosures],
    ['Lignes inachevées',c.unfinishedLines],['Tentatives terminées chronométrées',t.endedAttemptsTimed],
    ['Durées estimées à part',t.endedEstimated],['Somme des durées chronométrées (s)',
      t.attemptSecondsSum?.toLocaleString('fr-FR',{maximumFractionDigits:6})??null]
  ]);
  const signals=element('section'),chips=element('ul',undefined,'detailsignals');
  for(const [key,n] of Object.entries(r.signals))chips.append(element('li',signalName(key)+' × '+count(n),'badge'));
  signals.append(element('h3','Signaux par demande'),chips,
    element('p','Une demande peut porter plusieurs signaux. Les compteurs peuvent se recouvrir.'));
  const incidents=element('section'),list=element('ul');
  for(const i of r.incidents)list.append(element('li',[i.stage,i.code].filter(Boolean).join(' · ')));
  incidents.append(element('h3','Phases et codes relevés'),list,element('p',r.incidentsLimited?
    'Extrait limité à dix couples distincts et aux libellés reconnus.':'Seuls les codes et phases reconnus sont indexés.'));
  body.append(signals,incidents);
  const identity=[['Poste',r.station],['Cibles prévues',r.targets.map(browserName).join(', ')],
    ['Sessions observées',agents(r).map((v,i)=>v+' × '+r.browsers[i].sessions).join(', ')||null],
    ['Campagne',r.campaign],['Plan',r.plan],['Paquet',r.packet],['Pilote',r.driver]];
  for(const [i,e] of r.editions.entries()){
    identity.push(['Édition '+(i+1),e.version],['Moteur',e.engineVersion],['Construction',e.build]);
    for(const h of e.harnesses)identity.push(['Banc',h]);
  }
  facts(body,'Identité du retour',identity,true);
  commands(r,body);
  return body;
}
const controls=['search','state','browser','station','signal','code'];
const normalize=s=>s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
const records=data.map(row=>{
  const node=element('details',undefined,'record');
  node.dataset.index=row.index;
  node.append(summary(row));
  node.addEventListener('toggle',()=>{
    if(node.open&&node.childElementCount===1)node.append(detail(row));
  });
  by('items').append(node);
  const terms=[row.file||'',node.textContent];
  if(row.verified)terms.push(row.station,row.campaign,row.packet,row.plan,row.driver,...row.targets,
    ...agents(row),...Object.keys(row.signals).map(signalName),
    ...row.editions.flatMap(e=>[e.build,e.version,e.engineVersion,...e.harnesses]),
    ...row.incidents.flatMap(i=>[i.stage,i.code]));
  return {row,node,query:normalize(terms.join(' '))};
});
function matches(r,f){
  if(!r.verified)return !f.browser&&!f.code&&!f.signal&&!f.station&&(!f.state||f.state==='unverified');
  if(f.station&&station(r)!==f.station||f.signal&&!Object.hasOwn(r.signals,f.signal)||
     f.code&&!codes(r).includes(f.code))return false;
  if(f.browser&&(f.browser==='absent'?r.browsers.length:!browsers(r).includes(f.browser)))return false;
  switch(f.state){
    case 'unverified':return false;
    case 'related':return r.sameCampaignAs;
    case 'duplicate':return r.duplicateOf;
    case 'absent':return r.counts.withoutStart||r.counts.withoutOutput;
    case 'waiting':return r.counts.pending;
    case 'retried':return retries(r);
    case 'closing':return closing(r);
    default:return true;
  }
}
function update(){
  const f=Object.fromEntries(controls.map(id=>[id,by(id).value]));
  const terms=normalize(f.search.trim()).split(/\s+/);
  let visible=0;
  for(const {row,node,query} of records){
    node.hidden=!matches(row,f)||!terms.every(t=>/^#\d+$/.test(t)?'#'+row.index===t:
      t.startsWith('campagne:')?row.campaign===t.slice(9):query.includes(t));
    if(!node.hidden)visible++;
  }
  by('found').textContent=words(visible,'fichier affiché','fichiers affichés')+' sur '+count(records.length);
  by('empty').hidden=visible!==0;
}
function reset(search=''){
  for(const k of controls)by(k).value=k==='search'?search:'';
  update();
}
function focusRecord(index,campaign=''){
  reset(campaign?'campagne:'+campaign:'');
  const target=records[index-1].node;
  target.open=true;
  target.firstElementChild.focus();
}
for(const k of controls)by(k).addEventListener(k==='search'?'input':'change',update);
by('clear').addEventListener('click',()=>{reset();by('search').focus()});
update();
