// Counts at p > 0.5. Order: true positives, false positives, true negatives, false negatives.
// Paired 1,043-file study. Image counts flag any positive pixel. Pixel counts are pooled.
const study={
 'm2.dinolizer':{name:'DinoLizer',photo:[752,56,184,51],pixel:[54166112,11204749,550151370,28235414]},
 'm2.dinolizer-mini':{name:'DinoLizer Mini',photo:[749,63,177,54],pixel:[53631295,10503323,550852796,28770231]}
};
const phrases={
 photo:[
  ['Parmi les images retouchées, celles repérées à juste titre','Among manipulated images, those correctly flagged'],
  ['Parmi les images authentiques, celles accusées à tort','Among authentic images, those incorrectly flagged'],
  ['Parmi les images signalées, celles réellement retouchées','Among flagged images, those actually manipulated'],
  ['Sur l’ensemble des images, les décisions correctes','Across all images, correct decisions']
 ],
 pixel:[
  ['Parmi les pixels retouchés, ceux correctement repérés','Among manipulated pixels, those correctly flagged'],
  ['Parmi les pixels non retouchés, ceux signalés à tort','Among intact pixels, those incorrectly flagged'],
  ['Parmi les pixels signalés, ceux réellement retouchés','Among flagged pixels, those actually manipulated'],
  ['Sur tous les pixels évalués, les décisions correctes','Across all evaluated pixels, correct decisions']
 ]
};
export function fillDinoEvaluation(doc,popup,language,operation){
 const data=study[operation],fr=language==='fr',locale=fr?'fr-FR':'en-US';
 const tr=(a,b)=>fr?a:b;
 const node=(name,text)=>{const e=doc.createElement(name);if(text!==undefined)e.textContent=text;return e};
 const percent=new Intl.NumberFormat(locale,{style:'percent',minimumFractionDigits:2,maximumFractionDigits:2});
 const decimal=new Intl.NumberFormat(locale,{minimumFractionDigits:4,maximumFractionDigits:4});
 const integer=new Intl.NumberFormat(locale);
 function table(labels,rows){
   const el=node('table'),head=el.createTHead().insertRow(),body=el.createTBody();
   for(const label of labels){const th=node('th',label);th.scope='col';head.append(th);}
   for(const [label,...values] of rows){
     const row=body.insertRow(),th=node('th',label);
     th.scope='row';row.append(th);
     for(const value of values)row.append(node('td',value));
   }
   return el;
 }
 const scores=[];
 function questions(key,label){
   const [tp,fp,tn,fn]=data[key];
   const ratios=[[tp,tp+fn],[fp,fp+tn],[tp,tp+fp],[tp+tn,tp+fp+tn+fn]];
   scores.push([label,decimal.format(2*tp/(2*tp+fp+fn)),decimal.format(tp/(tp+fp+fn))]);
   return table([label,tr('Nombre','Count'),tr('Part','Rate')],ratios.map(([a,b],i)=>[
     tr(...phrases[key][i]),integer.format(a)+' / '+integer.format(b),percent.format(a/b)
   ]));
 }
 popup.replaceChildren(
   node('h3',data.name+tr(' · Localisation des retouches génératives',' · Generative edit localization')),
   node('p',tr('La teinte jaune et son contour plus foncé couvrent les zones où le score dépasse 0,5. L’intensité continue colore aussi les scores faibles. Les bords des fenêtres de calcul peuvent rester visibles.',
     'Yellow shading and a darker outline mark regions with scores above 0.5. The continuous overlay also shows low scores. Window boundaries may be visible.')),
   node('p',tr('Si un côté mesure moins de 504 pixels, le modèle analyse une version agrandie puis reporte la carte sur la grille d’origine.',
     'If either side is shorter than 504 pixels, the model analyses an enlarged image and maps the result back to the original pixel grid.')),
   node('p',tr('Étude SHERLOQ sur 1 043 images, dont 803 retouchées et 240 authentiques.','SHERLOQ study of 1,043 images, including 803 edited and 240 authentic images.')),
   questions('photo',tr('Par image','Per image')),
   questions('pixel',tr('Par pixel','Per pixel')),
   table([tr('Scores','Scores'),'F1','IoU'],scores),
   node('p',tr('Une image est signalée dès qu’un pixel dépasse le seuil de 0,50. L’alerte peut se situer en dehors de la retouche. Les scores par pixel réunissent tous les pixels évalués.',
     'An image is flagged when any pixel scores above 0.50. The alert can fall outside the edit. Pixel scores pool all evaluated pixels.'))
 );
}

const views={
  overlay:['Zones délimitées','Outlined regions'],
  paper:['Masque rouge et bleu','Red and blue mask'],
  mask:['Masque noir et blanc','Black and white mask'],
  probability:['Probabilité','Probability'],
  intensity:['Intensité continue','Continuous overlay']
};
export function dinoLabel(view,language){
  return views[view]?.[language==='fr'?0:1] ?? view;
}
