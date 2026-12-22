import {localFeaturePolicy} from './feature-policy.js?v=0.37.0';
import {openDetectorStudyDialog} from './detector-study-dialog.js?v=0.37.0';

const revision = 'daf51b3bfbccb5a9e3e6de92545093adb2a46eaf';

// Study, pp. 2, 13–15. Counts against annotations, in TP, FP, TN, FN order.
// Agreement uses full WebGPU TruFor for the maps and original CPU TruFor for the verdicts.
const models = {
 'm2.trufor-v3': {
  name: 'TruFor V3',
  photo: [2835, 178, 2101, 1132],
  pixel: [133218526, 175525992, 3669876820, 57640175],
  matching: 6246, intersection: 18994752, union: 18994939, mapDigits: 3,
 },
 'm2.trufor-mini2p': {
  name: 'TruFor Mini 2P',
  photo: [2770, 160, 2119, 1197],
  pixel: [129915184, 160869846, 3684532966, 60943517],
  matching: 6025, intersection: 17049528, union: 21812507, mapDigits: 2,
 },
};

const questions = {
 photo: [
  ['Parmi les photos retouchées, combien ont été signalées ?', 'Of the edited photos, how many were flagged?'],
  ['Parmi les photos authentiques, combien ont été signalées à tort ?', 'Of the authentic photos, how many were flagged in error?'],
  ['Parmi les photos signalées, combien étaient réellement retouchées ?', 'Of the flagged photos, how many were actually edited?'],
  ['Sur l’ensemble des photos, combien ont été bien classées ?', 'Across all photos, how many were classified correctly?'],
 ],
 pixel: [
  ['Parmi les pixels retouchés, combien ont été signalés ?', 'Of the edited pixels, how many were flagged?'],
  ['Parmi les pixels intacts, combien ont été signalés à tort ?', 'Of the unedited pixels, how many were flagged in error?'],
  ['Parmi les pixels signalés, combien étaient réellement retouchés ?', 'Of the flagged pixels, how many were actually edited?'],
  ['Sur l’ensemble des pixels évalués, combien ont été bien classés ?', 'Across all evaluated pixels, how many were classified correctly?'],
 ],
};

export function fillTruForWebGPUEvaluation(document, popup, language, operation, reposition) {
 const model = models[operation];
 const fr = language === 'fr';
 const tr = (french, english) => fr ? french : english;
 const locale = tr('fr-FR', 'en-US');
 const number = new Intl.NumberFormat(locale).format;
 const rate = (value, digits = 2) => value.toLocaleString(locale, {
  style: 'percent', minimumFractionDigits: digits, maximumFractionDigits: digits,
 });
 const node = (tag, text) => {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  return element;
 };
 function table(label, rows) {
  const result = node('table');
  result.createCaption().textContent = label;
  const body = result.createTBody();
  for (const [question, answer, count] of rows) {
   const row = body.insertRow();
   const heading = node('th', question);
   heading.scope = 'row';
   const value = node('td');
   if (count) value.append(node('span', count), ' ');
   value.append(node('strong', answer));
   row.append(heading, value);
  }
  return result;
 }
 function results(unit, label) {
  const [tp, fp, tn, fn] = model[unit];
  const pairs = [[tp, tp+fn], [fp, fp+tn], [tp, tp+fp], [tp+tn, tp+fp+tn+fn]];
  return table(label, pairs.map(([n, total], i) => [
   tr(...questions[unit][i]), rate(n / total), number(n) + tr(' sur ', ' of ') + number(total),
  ]));
 }

 const title = node('h3', model.name + ' · WebGPU');
 title.id = popup.id + '-title';
 const info = node('section');
 info.className = 'trufor-evaluation';
 const pixels = node('details');
 pixels.append(
  node('summary', tr('Détail par pixel sur 5 874 photos', 'Pixel results for 5,874 photos')),
  results('pixel', tr('Localisation sur 4 036 261 513 pixels réunis', 'Localization across 4,036,261,513 pooled pixels')),
  node('p', tr('L’étude compare les pixels dont le score atteint 0,50 aux zones retouchées indiquées par les annotations. La plupart des pixels sont intacts.',
               'The study compares pixels scoring at least 0.50 with the annotated edits. Most pixels are unedited.')),
 );
 pixels.ontoggle = reposition;
 const study = node('button', tr('Lire l’étude', 'Read the study'));
 study.type = 'button';
 study.className = 'trufor-study-link';
 const path = revision + '/examples/studies/trufor-webgpu/TruFor-WebGPU-' + tr('FR', 'EN') + '.pdf';
 study.onclick = () => openDetectorStudyDialog({
  document: study.ownerDocument, language, opener: study,
  study: {
   title: tr('Étude SHERLOQ · TruFor WebGPU', 'SHERLOQ study · TruFor WebGPU'),
   pdfURL: localFeaturePolicy.local ? new URL(tr('./study-assets/trufor-webgpu-fr.pdf','./study-assets/trufor-webgpu.pdf'),import.meta.url).href : 'https://raw.githubusercontent.com/Kinkazma/sherloq-web/' + path,
   fallbackURL: 'https://github.com/Kinkazma/sherloq-web/blob/' + path,
  },
 });
 info.append(
  title,
  node('p', tr('Le modèle signale une photo si son score global atteint 0,50. Les résultats portent sur sept collections, dont certaines photos ont servi au développement.',
               'The model flags a photo if its overall score reaches 0.50. The study covers seven collections, including some photos used during development.')),
  results('photo', tr('Fiabilité sur les 6 246 photos de l’étude', 'Reliability on the 6,246 study photos')),
  table(tr('Accord avec la référence au seuil de 0,50', 'Agreement with the reference at a 0.50 threshold'), [
   [tr('IoU des cartes avec TruFor complet · 300 entrées RVB identiques sous WebGPU', 'Map IoU with full TruFor · 300 identical RGB inputs on WebGPU'),
    rate(model.intersection / model.union, model.mapDigits)],
   [tr('Verdicts identiques à TruFor (Original) sur CPU · 6 246 photos', 'Decisions matching TruFor (Original) on CPU · 6,246 photos'),
    rate(model.matching / 6246, model.matching === 6246 ? 0 : 2)],
  ]),
  node('p', tr('Le modèle et sa référence peuvent se tromper sur les mêmes photos.',
               'The model and its reference can both misclassify the same photos.')),
  pixels,
  study,
  node('p', tr('Nous avons utilisé Neural Atlas avec des agents pour adapter TruFor au calcul WebGPU dans le navigateur.',
               'We used Neural Atlas with agents to adapt TruFor for WebGPU in the browser.')),
 );
 popup.replaceChildren(info);
}
