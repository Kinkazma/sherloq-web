// The same aliases are used in both presentations.
export function searchTerms(id){
 if(id.startsWith('m2.dinolizer'))return 'inpainting retouche générative generative fill dinov2';
 if(id.includes('trufor'))return 'noiseprint++ 333 confiance confidence';
 if(id==='ai.clones.d2prl')return 'd2prl forgeryscope cmseg mgcfdn selfdm';
 if(id==='tampering.copyMove.sparse')return 'sift patchmatch orb akaze brisk aliked xfeat ssg efficientloftr';
 return '';
}
export const searchKey=s=>s.toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g,'');

function toolFilter(tree,state,refresh){
 const doc=tree.ownerDocument;
 if(doc.documentElement?.dataset.presentation!=='desktop')return null;
 const input=doc.createElement('input');
 input.type='search';
 input.id='tool-search';
 input.enterKeyHint='search';
 input.spellcheck=false;
 input.autocomplete='off';
 tree.before(input);
 function change(){tree.scrollTop=0;refresh();}
 input.addEventListener('input',change);
 input.addEventListener('keydown',e=>{
  if(e.isComposing)return;
  if(e.key==='Escape'&&input.value){
   e.stopPropagation();e.preventDefault();input.value='';change();
  }
  if(e.key==='Enter'){
   e.preventDefault();
   const matches=tree.querySelectorAll('.tool-open');
   if(matches.length===1)matches[0].click();
   else matches[0]?.focus();
  }
 });
 return ()=>{
  input.placeholder=state.language==='fr'?'Rechercher un outil':'Search tools';
  input.setAttribute('aria-label',input.placeholder);
  return searchKey(input.value);
 };
}

export const TOOL_ORGANIZATIONS = {
 historical: {fr:'Historique', en:'Historical'},
 families: {fr:'Par familles', en:'By method family'},
};

export function toolOrganization(value){
 return Object.hasOwn(TOOL_ORGANIZATIONS,value)?value:'historical';
}

const families = [
 ['Fichier et provenance','File and provenance',
  'metadata.structure metadata.exiftool metadata.thumbnail metadata.location metadata.c2pa file.digest file.hex'],
 ['Observation et comparaison','Viewing and comparison',
  'inspection.magnifier comparison.image file.similarity inspection.adjust inspection.sherloq7c various.stereogram'],
 ['Couleurs et niveaux','Color and levels',
  'inspection.histogram colors.plots colors.pca colors.stats colors.space various.illuminant'],
 ['Détails et fréquences','Detail and frequencies',
  'detail.gradient detail.echo detail.frequency detail.wavelets various.median noise.minmax noise.planes ela.bitrate'],
 ['Compression et rééchantillonnage','Compression and resampling',
  'ela.classic jpeg.quality jpeg.multiple jpeg.ghosts jpeg.zero jpeg.comprint m2.catnet tampering.resampling'],
 ['Bruit et capteur','Noise and sensor',
  'noise.separation noise.blocking noise.noisesniffer composite m2.splicebuster m2.cfa noise.prnu pixels.defects'],
 ['Clones et régions','Clones and regions',
  'tampering.copyMove.sparse ai.clones.d2prl analysis.clones analysis.complete tampering.contrast m2.dinolizer m2.dinolizer-mini m2.trufor-v3 m2.trufor-mini2p m2.trufor m2.trufor-mini m2.rita ai.sources.safire ai.localization.focal ai.localization.adaifl'],
 ['Texte et documents','Text and documents','various.ocr ai.text.doctamper'],
 ['Détecteurs d’images IA','AI image detectors','ai-detectors'],
];

function familyGroups(historical){
 const tools=new Map(historical.flatMap(group=>group.items.map(tool=>[tool.id,tool])));
 const detectors=[...tools.keys()].filter(id=>id.startsWith('ai.generation.'));
 const groups=families.map(([fr,en,ids])=>({
  fr,en,items:(ids==='ai-detectors'?detectors:ids.split(' ')).map(id=>tools.get(id)).filter(Boolean),
 }));
 const placed=new Set(groups.flatMap(group=>group.items.map(tool=>tool.id)));
 // Keep newly registered tools discoverable before they receive an explicit placement.
 for(const group of historical){
  const items=group.items.filter(tool=>tool.id!=='original'&&!placed.has(tool.id));
  if(items.length)groups.push({...group,items});
 }
 return groups;
}

export function mountToolCatalog({tree,state,tools,historical,visible,openTool,savePreferences,text,markWarning}){
 const doc=tree.ownerDocument;
 const grouped=familyGroups(historical);

 function makeButton(label,action,className){
  const button=doc.createElement('button');
  button.type='button';button.className=className;button.textContent=label;button.onclick=action;
  return button;
 }

 function row(tool){
  const element=doc.createElement('div');
  element.className='tool-row';
  const opener=makeButton(tool[state.language],()=>openTool(tool.id),'tool-open');
  opener.dataset.toolId=tool.id;
  markWarning(opener,tool.id);
  opener.classList.toggle('active',tool.id===state.active);
  if(tool.newFeature)opener.dataset.newFeature=tool.newFeature;
  const favorite=state.favorites.has(tool.id);
  const star=makeButton(favorite?'★':'☆',()=>{
   state.toggleFavorite(tool.id);
   render(layout);
   savePreferences();
  },'tool-star');
  star.setAttribute('aria-pressed',String(favorite));
  star.title=text(favorite?'removeFavorite':'addFavorite')+' · '+tool[state.language];
  star.setAttribute('aria-label',star.title);
  element.append(opener,star);
  return element;
 }

 let query='',seen=new Set();
 const read=toolFilter(tree,state,()=>render(layout));
 const included=tool=>tool.id!=='original'&&visible(tool);
 function appendGroup(group,key=group.en){
  const items=group.items.filter(included).filter(tool=>{
   if(!query)return true;
   if(seen.has(tool.id))return false;
   const line=[tool.fr,tool.en,group.fr,group.en,tool.id,searchTerms(tool.id)].join(' ');
   if(!searchKey(line).includes(query))return false;
   seen.add(tool.id);
   return true;
  });
  if(!items.length)return;
  const details=doc.createElement('details'),summary=doc.createElement('summary');
  details.className='tool-group';
  details.open=!!query||state.groups.has(key);
  details.ontoggle=()=>{if(!query&&details.isConnected)state.setGroup(key,details.open);};
  summary.textContent=group[state.language];details.append(summary);
  for(const tool of items)details.append(row(tool));
  tree.append(details);
 }

 function renderGroups(groups,prefix=''){
  tree.replaceChildren();
  appendGroup({en:'Favorites',fr:text('favorites'),items:tools.filter(tool=>state.favorites.has(tool.id))});
  for(const group of groups)appendGroup(group,prefix+group.en);
 }

 let layout;
 function render(next){
  layout=next;
  query=read?.()||'';
  seen.clear();
  if(layout==='families')renderGroups(grouped,'families:');
  else renderGroups(historical);
  if(query&&!seen.size){
   const empty=doc.createElement('p');
   empty.setAttribute('role','status');
   empty.className='tool-empty';
   empty.textContent=state.language==='fr'?'Aucun outil trouvé':'No matching tool';
   tree.append(empty);
  }
 }
 return render;
}
