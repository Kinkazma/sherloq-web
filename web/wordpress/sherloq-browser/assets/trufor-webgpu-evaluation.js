import {openDetectorStudyDialog} from './detector-study-dialog.js?v=0.33.2';
import {localFeaturePolicy} from './feature-policy.js?v=0.33.2';

const revision = '3a64f9ba52d66692da4e86c83062955c4f17e1ff';
const studyPath = 'examples/studies/trufor-webgpu/TruFor-WebGPU-EN.pdf';
const pdfURL = `https://raw.githubusercontent.com/Kinkazma/sherloq-web/${revision}/${studyPath}`;
const fallbackURL = `https://github.com/Kinkazma/sherloq-web/blob/${revision}/${studyPath}`;

export function fillTruForWebGPUEvaluation(document, popup, language, operation) {
 const french = language === 'fr';
 const mini = operation === 'm2.trufor-mini2p';
 const name = mini ? 'TruFor Mini 2P' : 'TruFor';
 const node = (tag, text) => {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  return element;
 };
 const table = node('table');
 const body = node('tbody');
 for (const [label, value] of french ? [
  ['IoU des cartes · 300 entrées RVB identiques', mini ? '78,16 %' : '99,999 %'],
  ['Verdicts identiques à TruFor (Original) · 6 246 photos', mini ? '96,46 %' : '100 %'],
 ] : [
  ['Map IoU · 300 identical RGB inputs', mini ? '78.16%' : '99.999%'],
  ['Decisions matching TruFor (Original) · 6,246 photos', mini ? '96.46%' : '100%'],
 ]) {
  const row = node('tr');
  const heading = node('th', label);
  heading.scope = 'row';
  row.append(heading, node('td', value));
  body.append(row);
 }
 table.append(body);
 const study = node('button', french ? 'Lire l’étude' : 'Read the study');
 study.type = 'button';
 study.className = 'trufor-study-link';
 study.onclick = () => openDetectorStudyDialog({
  document:study.ownerDocument,
  language,
  opener:study,
  study:{title:french ? 'Étude Sherloq · TruFor WebGPU' : 'Sherloq study · TruFor WebGPU',
   pdfURL:localFeaturePolicy.local ? new URL('./study-assets/trufor-webgpu.pdf', import.meta.url).href : pdfURL,
   fallbackURL},
 });
 popup.replaceChildren(
  node('h3', french ? `${name} · version WebGPU de Sherloq` : `${name} · Sherloq’s WebGPU version`),
  node('p', french
   ? 'Nous avons utilisé Neural Atlas avec des agents pour adapter TruFor au calcul WebGPU dans le navigateur.'
   : 'We used Neural Atlas with agents to adapt TruFor for WebGPU in the browser.'),
  table,
  node('p', french ? 'Les deux comparaisons utilisent un seuil de 0,50.' : 'Both comparisons use a threshold of 0.50.'),
  study,
 );
}
