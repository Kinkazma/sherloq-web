import {openDetectorStudyDialog} from './detector-study-dialog.js?v=0.34.0';

// Étude SHERLOQ, image-classification.csv, ALL, seuil 0,5.
// Les deux scores de TruFor complet utilisent les mêmes images que Mini.
const mini = {tp: 3686, tn: 912, fp: 1367, fn: 281};
const fullShared = {tp: 3613, tn: 1028, fp: 1251, fn: 354};
const fullOfficial = {tp: 2835, tn: 2101, fp: 178, fn: 1132};
const studyPath = 'examples/studies/trufor-mini/TRUFOR-MINI-STUDY-EN.pdf';

export function truforMiniWarningText(language) {
 return language === 'en'
  ? '⚠️ EXPERIMENTAL — TruFor Mini can flag intact areas or miss an edit. The map is a clue, not proof.'
  : '⚠️ EXPÉRIMENTAL — TruFor Mini peut signaler une zone intacte ou manquer une retouche. La carte donne un indice, pas une preuve.';
}

export function fillTruForMiniEvaluation(document, popup, language) {
 const fr = language !== 'en';
 const node = (tag, text) => {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  return element;
 };
 const percent = new Intl.NumberFormat(fr ? 'fr' : 'en', {style:'percent', maximumFractionDigits:2, minimumFractionDigits:2});
 const measures = [
  [fr ? 'Images retouchées correctement repérées' : 'Edited images correctly found', ({tp,fn}) => tp/(tp+fn)],
  [fr ? 'Images intactes signalées à tort' : 'Intact images wrongly flagged', ({fp,tn}) => fp/(fp+tn)],
  [fr ? 'Alertes justifiées' : 'Correct alerts', ({tp,fp}) => tp/(tp+fp)],
  [fr ? 'Décisions correctes sur l’ensemble' : 'Correct decisions overall', ({tp,tn,fp,fn}) => (tp+tn)/(tp+tn+fp+fn)]
 ];
 function table(columns) {
  const result = node('table'), head = node('thead'), header = node('tr'), body = node('tbody');
  for (const text of [fr ? 'Mesure' : 'Measure', ...columns.map(c => c.label)]) {
   const th = node('th', text); th.scope = 'col'; header.append(th);
  }
  head.append(header);
  for (const [label, fraction] of measures) {
   const row = node('tr'), th = node('th', label); th.scope = 'row'; row.append(th);
   for (const {counts} of columns) row.append(node('td', percent.format(fraction(counts))));
   body.append(row);
  }
  result.append(head, body); return result;
 }
 const title = fr ? 'Étude Sherloq · TruFor et TruFor Mini' : 'Sherloq study · TruFor and TruFor Mini';
 const study = node('button', title);
 study.type = 'button';
 study.className = 'trufor-study-link';
 study.onclick = () => openDetectorStudyDialog({document: study.ownerDocument, language, opener: study, study: {
  title,
  pdfURL: new URL('./study-assets/trufor-mini.pdf', import.meta.url).href,
  fallbackURL: 'https://github.com/Kinkazma/sherloq-web/blob/main/' + studyPath
 }});
 popup.replaceChildren(
  node('h3', fr ? 'TruFor Mini — résultats et limites' : 'TruFor Mini — results and limits'),
  node('h4', fr ? 'Notre étude · TruFor Mini' : 'Our study · TruFor Mini'),
  table([{label:fr ? 'Résultat' : 'Result', counts:mini}]),
  node('p', fr ? '6 246 images, dont 3 967 retouchées et 2 279 intactes. Seuil 0,5 sur la moyenne des 1 % de réponses les plus fortes.' : '6,246 images, including 3,967 edited and 2,279 intact. Threshold 0.5 on the mean of the strongest 1% of responses.'),
  node('h4', fr ? 'TruFor complet · notre étude' : 'Full TruFor · our study'),
  table([
   {label:fr ? 'Même score que Mini' : 'Same score as Mini', counts:fullShared},
   {label:fr ? 'Score officiel' : 'Official score', counts:fullOfficial}
  ]),
  node('p', fr ? 'Mêmes images et même seuil. Avec les masques de référence, le F1 moyen de localisation par image est de 61,5 % pour Mini et 63,3 % pour TruFor complet. Les résultats dépendent des jeux d’essai.' : 'Same images and threshold. Against reference masks, mean per-image localization F1 is 61.5% for Mini and 63.3% for full TruFor. Results depend on the test sets.'),
  study
 );
}
