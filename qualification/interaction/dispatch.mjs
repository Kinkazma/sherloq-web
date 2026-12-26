// Private, local UI experiments. Only the receiver calls verify().
import {fileURLToPath} from 'node:url';
import {readFileSync} from 'node:fs';
import {secondLesson,verifySecondLesson} from './lesson.mjs';
import {jpegMethod,subimages,verifySecondary} from './secondary.mjs';
import {chromeUi,verifyChromeUi} from './chrome-ui.mjs';
import {fallbackFields,mountDocumentBatch} from './document-batch.mjs';
import {documentScenario,observeDocuments,verifyDocuments} from './documents.mjs';
import {openUi,verifyOpenUi} from './open-ui.mjs';
import {settingsUi,verifySettingsUi} from './settings-ui.mjs';
import {exportsUi,verifyExportsUi,downloads,verifyDownload} from './exports-ui.mjs';
import {sessionUi,verifySessionUi} from './session-ui.mjs';
import {batchUi,verifyBatchUi} from './batch-ui.mjs';
import {batchExport,verifyBatchExport} from './batch-export.mjs';
import {batchResume,mountBatchResume,verifyBatchResume} from './batch-resume.mjs';
import {displayUi,verifyDisplayUi} from './display-ui.mjs';
import {filePanels,verifyFilePanels} from './file-panels.mjs';
import {colorPanels,verifyColorPanels} from './color-panels.mjs';
import {pcaLayout,verifyPcaLayout} from './pca-layout.mjs';
import {elaRadicalisation,verifyElaRadicalisation} from './ela-radicalisation.mjs';
import {wpFrame,verifyWpFrame} from './wp-frame.mjs';
import {lessonResume,verifyLessonResume} from './lesson-resume.mjs';
import {regionsSession,verifyRegionsSession} from './regions-session.mjs';
import {regionsHandles,verifyRegionsHandles} from './regions-handles.mjs';
import {regionsMultiple,verifyRegionsMultiple} from './regions-multiple.mjs';
import {comparisonPair,verifyComparisonPair} from './comparison.mjs';
import {cloneControls,verifyCloneControls} from './clones.mjs';
import {menuPanel,verifyMenuPanel} from './menu-panel.mjs';

import {catalog} from './menu-catalog.mjs';
const menu=catalog.tools;

const choices=new Map([
  ...menu.map(({id})=>['menu-'+id,[(page,progress,options)=>menuPanel(page,progress,options,id),
    answer=>verifyMenuPanel(answer,id)]]),
  ...menu.filter(({id})=>!['original','file.similarity'].includes(id)).map(({id})=>['panel-'+id,
    [(page,progress,options)=>menuPanel(page,progress,{...options,followResult:true},id),
      answer=>verifyMenuPanel(answer,id,true)]]),
  ...downloads.map(downloadKey=>['download-'+downloadKey,
    [(page,progress,options)=>exportsUi(page,progress,{...options,downloadKey}),verifyDownload]]),
  ['open-ui',[openUi,verifyOpenUi]],
  ['settings-ui',[settingsUi,verifySettingsUi]],['exports-ui',[exportsUi,verifyExportsUi]],
  ['session-ui',[sessionUi,verifySessionUi]],
  ['batch-ui',[batchUi,verifyBatchUi]],
  ['batch-export',[batchExport,verifyBatchExport]],
  ['batch-resume',[batchResume,verifyBatchResume]],
  ['display-ui',[displayUi,verifyDisplayUi]],
  ['file-panels',[filePanels,verifyFilePanels]],
  ['color-panels',[colorPanels,verifyColorPanels]],
  ['pca-layout',[pcaLayout,verifyPcaLayout]],
  ['ela-radicalisation',[elaRadicalisation,verifyElaRadicalisation]],
  ['wp-frame',[wpFrame,verifyWpFrame]],
  ['lesson-resume',[lessonResume,verifyLessonResume]],
  ['regions-session',[regionsSession,verifyRegionsSession]],
  ['regions-handles',[regionsHandles,verifyRegionsHandles]],
  ['regions-multiple',[regionsMultiple,verifyRegionsMultiple]],
  ['comparison-pair',[comparisonPair,verifyComparisonPair]],
  ['clone-controls',[cloneControls,verifyCloneControls]],
  ['chrome-ui',[chromeUi,verifyChromeUi]],['lesson-2',[secondLesson,verifySecondLesson]],
  ['jpeg-method',[jpegMethod,verifySecondary]],['subimages',[subimages,verifySecondary]]
]);

export async function interact(page,scenario,progress=async()=>{},transfer=null,files=null){
  const privateFiles=documentScenario(scenario);
  if(privateFiles!==!!files||!privateFiles&&!choices.has(scenario)||!/^http:\/\/127\.0\.0\.1:\d+\/lab\/(?:\?sherloqSession=[0-9a-f-]{36})?$/.test(page.url()))
    throw Error('Unsupported interaction');
  await progress('mount');
  await page.setViewportSize({width:1440,height:900});
  if(scenario==='batch-resume')await page.evaluate(mountBatchResume);
  if(scenario==='private-batch')await page.evaluate(mountDocumentBatch,fallbackFields);
  await page.evaluate(async mounted=>{
    if(!mounted)globalThis.labWorkspace=await (await import('./browser/proxy.mjs')).openWorkspace();
    await document.fonts.ready;
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  },scenario==='batch-resume'||scenario==='private-batch');
  await progress('mounted');
  if(!!transfer!==scenario.startsWith('download-'))throw Error('Download host mismatch');
  if(privateFiles)return observeDocuments(page,scenario,files,progress);
  const answer=await choices.get(scenario)[0](page,progress,{recordOnly:true,transfer});
  // Reaching the end of a script says nothing about the measurements.
  return answer?.status==='passed'?{...answer,status:'finished'}:answer;
}

export function verify(scenario,answer,expectedFiles){
  if(documentScenario(scenario))return verifyDocuments(scenario,answer,expectedFiles);
  if(!choices.has(scenario)||(scenario!=='lesson-2'&&answer?.scenario!==scenario))return false;
  // Historic readers use "passed" for reaching their terminal step.
  try{return choices.get(scenario)[1](answer?.status==='finished'&&!scenario.startsWith('menu-')&&
    !['comparison-pair','clone-controls'].includes(scenario)?
    {...answer,status:'passed'}:answer)===true;}
  catch{return false;}
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
  const request=JSON.parse(readFileSync(0,'utf8'));
  process.stdout.write(JSON.stringify(request.map(({scenario,answer,expectedFiles})=>verify(scenario,answer,expectedFiles)))+'\n');
}
