// Two existing native photographs, one interruption between methods, no export.
import {createHash} from 'node:crypto';
import {lstat,readFile} from 'node:fs/promises';
import {photoManifest} from '../port/sources.mjs';
import {interactionWait,startOperation} from './open-ui.mjs';
export {mountBatchResume} from './batch-resume-page.mjs';
export {verifyBatchResume} from './batch-resume-read.mjs';

const checked='input[data-batch-tool]:checked',ops=['colors.pca','noise.planes'];
const btn=word=>'button[data-batch-word="'+word+'"]';
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const requireState=v=>{if(!v)throw Error();};

export async function resumeInputs(){
  const folder=new URL('../photos/',import.meta.url);
  const bytes=await readFile(new URL('inputs.json',folder));
  requireState(digest(bytes)===photoManifest);
  const {samples}=JSON.parse(bytes);
  const files=[];
  for(const id of ['native-01','native-02']){
    const [{path,sha256}]=samples.find(s=>s.id===id).files;
    const url=new URL(path,folder),entry=await lstat(url);
    requireState(entry.isFile()&&entry.size<1024**2&&path.endsWith('.png'));
    const buffer=await readFile(url);
    requireState(digest(buffer)===sha256);
    files.push({name:id+'.png',mimeType:'image/png',buffer});
  }
  return files;
}

async function chooseMethods(root){
  async function toggle(selector){
    for(const kind of ['.batch-tool-group','.batch-ai-tools']){
      const parent=root.locator('details'+kind+':not([open]):has('+selector+') > summary');
      if(await parent.count())await parent.first().click();
    }
    await root.locator(selector).first().click();
  }
  await root.locator('.batch-nav '+btn('analyses')).click();
  const defaults=await root.locator(checked).count();
  requireState(defaults<=12);
  for(let i=0;i<defaults;i++)await toggle(checked);
  for(const id of ops)await toggle('input[data-batch-tool="'+id+'"]');
  const planes=root.locator('.batch-tool:has(input[data-batch-tool="noise.planes"])');
  await planes.locator('.batch-parameters > summary').click();
  const bit=planes.locator('[data-parameter="bit"]');
  if(await bit.inputValue()!=='0'){await bit.fill('0');await bit.press('Tab');}
  await root.locator('.batch-nav '+btn('documents')).click();
  return bit;
}

async function rows(root){
  const outputs=root.locator('.batch-individual-outputs');
  for(let i=0;i<Math.min(2,await outputs.count());i++){
    const panel=outputs.nth(i);
    if(await panel.getAttribute('open')===null)await panel.locator('summary').click();
  }
  return root.evaluate(dialog=>{
    const all=(node,selector)=>Array.from(node.querySelectorAll(selector));
    const cards=all(dialog,'.batch-image-card');
    const shown=el=>!!el&&el.getClientRects().length>0&&getComputedStyle(el).visibility==='visible';
    return {studies:all(dialog,'.batch-study-result').length,
      errors:all(dialog,'.batch-results .batch-error,.batch-failure-summary').length,
      images:all(dialog,'.batch-image-result').slice(0,3).map(card=>({
        index:cards.findIndex(x=>x.dataset.imageId===card.dataset.resultImage),
        entries:all(card,'.batch-individual-outputs .batch-run-result').slice(0,3).map(row=>{
          const name=row.querySelector('span')?.textContent??'';
          const button=row.querySelector('button[data-batch-word="view"]');
          return {op:name.startsWith('PCA ')?'colors.pca':name.startsWith('Plans de bits ')?'noise.planes':'other',
            done:name.endsWith(' · Terminé'),visible:shown(row),view:shown(button)&&!button.disabled};
        })
      }))};
  });
}

export async function batchResume(page,note=async()=>{}){
  const doc={schema:'sherloq.batch-resume/1',scenario:'batch-resume',status:'failed',
    reason:null,step:'inputs',transitions:[]};
  const root=page.locator('#batch-dialog'),cards=root.locator('.batch-image-card');
  const click=selector=>root.locator(selector).click();
  const wait=interactionWait(note);
  let actionStage;
  async function enter(step){actionStage=null;doc.step=step;await note(step);}
  async function observe(turn,action){
    actionStage='arm';
    requireState(await wait(doc.step,()=>page.evaluate(n=>globalThis.labResume.arm(n),turn))===true);
    actionStage='dispatch';
    await action();
    actionStage='observe';
    const seen=await wait(doc.step,()=>page.evaluate(()=>globalThis.labResume.sample()));
    doc.transitions.push(seen);
    requireState(seen?.entered&&seen.open);
    actionStage='snapshot';
  }
  async function execute(turn,key){
    await enter(key);
    await observe(turn,()=>startOperation(root.locator('.batch-actions '+btn(key))));
    doc[key]=await page.evaluate(()=>globalThis.labResume.snapshot());
    doc.trace=await page.evaluate(()=>globalThis.labResume.trace());
    await note(key+'-returned',{calls:doc.trace.calls.length,errors:doc[key].errors,
      cancelled:doc[key].cancelled,resumptions:doc[key].resumptions});
  }
  try{
    const files=await resumeInputs();
    doc.sources=files.map(f=>digest(f.buffer));
    await enter('recipes');
    await page.locator('#batch-open').click();
    const bit=await chooseMethods(root);
    await enter('import');
    const [picker]=await Promise.all([page.waitForEvent('filechooser'),click('.batch-drop .batch-primary')]);
    requireState(picker.isMultiple());
    await observe(0,()=>picker.setFiles(files,{timeout:0}));
    await enter('selection');
    requireState(await cards.count()===2);
    doc.ready=await cards.locator('.batch-scope-state').evaluateAll(all=>
      all.map(x=>x.dataset.preparationStatus==='ready'));
    await click('.batch-selection-bar '+btn('all'));
    doc.selected=await cards.locator('label > input[type="checkbox"]:checked').count();
    requireState(doc.ready.length===2&&doc.ready.every(Boolean)&&doc.selected===2);
    await click('.batch-selection-bar '+btn('selection'));
    const chosen=await root.locator(checked).evaluateAll(all=>all.map(x=>x.dataset.batchTool));
    requireState(chosen.length===2&&ops.every(id=>chosen.includes(id))&&await bit.inputValue()==='0');
    await execute(1,'start');
    requireState(doc.start.resume==='enabled');
    await execute(2,'resume');
    await enter('results');
    doc.rows=await rows(root);
    await enter('close');
    await click('.batch-window-actions .batch-close');
    await root.waitFor({state:'hidden'});
    doc.closed=true;
    doc.status='finished';
  }catch(error){
    doc.reason=actionStage??'interaction';
    doc.faultName=['Error','TypeError','RangeError','TimeoutError'].includes(error?.name)?error.name:'other';
    const line=String(error?.stack??'').match(/batch-resume(?:-page)?\.mjs:(\d{1,5}):\d+/);
    if(line)doc.line=Number(line[1]);
  }
  finally{
    try{
      doc.cleanup=await page.evaluate(()=>globalThis.labResume.dispose());
      doc.trace=await page.evaluate(()=>globalThis.labResume.trace());
    }catch{doc.status='failed';doc.reason??='dispose';}
  }
  return doc;
}
