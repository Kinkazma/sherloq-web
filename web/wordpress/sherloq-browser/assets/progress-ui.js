// Local counters restart for every block. The ordinal locates the work in
// the encoder and never implies an elapsed-time or whole-image percentage.
const v3Depths=[3,4,6,3];
const v3BlockCount=2*v3Depths.reduce((sum,n)=>sum+n,0);
function truforProgressLabel(phase,language){
  if(typeof phase!=='string'||!/^(?:trufor-v3|mini2p)-/.test(phase))return;
  const fr=language==='fr',key=phase.slice(phase.startsWith('mini2p-')?7:10);
  if(key==='single-open')return fr?'ouverture du modèle':'opening model';
  if(key==='single-noise')return 'Noiseprint++';
  if(key==='single-run')return fr?'calcul des cartes':'computing maps';
  if(key==='single-output')return fr?'préparation du résultat':'preparing result';
  const level=n=>(fr?'niveau ':'level ')+n+'/'+v3Depths.length;
  const block=/^(attention|keys)-([1-4])\.([01])\.([0-9])$/.exec(key);
  if(block){
    const [,op,i,m,b]=block, depth=v3Depths[i-1];
    if(+b>=depth)return;
    const before=2*v3Depths.slice(0,i-1).reduce((sum,n)=>sum+n,0);
    const ordinal=before+depth*m+Number(b)+1;
    const action=op==='keys'?(fr?'préparation du bloc ':'preparing block '):(fr?'bloc ':'block ');
    return action+ordinal+'/'+v3BlockCount+' · '+level(i);
  }
  const prep=/^projection-([1-4])\.([01])$/.exec(key);
  if(prep)return 'projection '+(prep[2]==='1'?'Noiseprint++':fr?'RVB':'RGB')+' · '+level(prep[1]);
  const stage=/^(rectify|fusion)-([1-4])$/.exec(key);
  if(stage)return (stage[1]==='fusion'?'fusion':fr?'préparation de la fusion':'preparing fusion')+' · '+level(stage[2]);
  if(key==='decoder-0')return fr?'décodage des cartes':'decoding maps';
  if(key==='statistics-0')return fr?'calcul de la confiance':'computing confidence';
  if(key==='statistics-1')return fr?'finalisation des cartes':'finishing maps';
  const recovery=/^(recover|resumed)-(?:block|patch|fusion|rectify|decoder|score)(?:-[0-9]+(?:\.[0-9]+){0,2})?$/.exec(key);
  if(recovery)return recovery[1]==='recover'?(fr?'réouverture du GPU':'reopening GPU'):(fr?'calcul repris':'computation resumed');
}

// Progress counters are optional: a valid fraction does not imply a native
// completed count, and a field's fraction is not an end-to-end estimate.
export function hasProgressCounts(event) {
 return Number.isFinite(event?.completed)&&Number.isFinite(event?.total)&&event.total>0;
}
export function progressFraction(event) {
 const value=Number.isFinite(event?.fraction)?event.fraction:hasProgressCounts(event)?event.completed/event.total:null;
 return value===null?null:Math.max(0,Math.min(1,value));
}
export function progressText(prefix,event,{counts=true,stage=false,language='en'}={}) {
 const label=truforProgressLabel(event?.phase,language);
 const parts=[prefix,label??event?.phase];
 // Model progress is local to each genuine RGB context. Display that identity
 // without deriving a whole-analysis percentage from one context's counters.
 if(Number.isSafeInteger(event?.fragmentIndex)&&Number.isSafeInteger(event?.fragments)&&event.fragments>0&&event.fragmentIndex>=0&&event.fragmentIndex<event.fragments)parts.push((language==='fr'?'zone ':'context ')+(event.fragmentIndex+1)+'/'+event.fragments);
 if(stage)parts.push(event?.stage);
 if(counts&&hasProgressCounts(event))parts.push(event.completed+'/'+event.total);
 return parts.filter(value=>value!==undefined&&value!==null&&value!=='').join(' · ');
}
export function renderProgress(bar,event) {
 const value=progressFraction(event);
 if(value===null)bar.removeAttribute('value');else bar.value=value;
 return value;
}
