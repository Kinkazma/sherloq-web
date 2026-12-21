// Playwright host for the disposable, loopback-only French workspace.
import {makeInputs} from '../browser/inputs.mjs';
import {interactionWait,startOperation} from './open-ui.mjs';

const schema='sherloq.batch-ui/1',scenario='batch-ui';
const digest='50ea38908aff0250deb629e199313acde750382bb67d6269429ed592b3008d6f';
const target='input[data-batch-tool="inspection.sherloq7c"]',checked='input[data-batch-tool]:checked';
const recipe='.batch-tool:has('+target+')',root='#batch-dialog ';
const button=key=>'button[data-batch-word="'+key+'"]';
const nav=key=>'.batch-nav '+button(key),select=key=>'.batch-selection-bar '+button(key);
const output='.batch-individual-outputs .batch-run-result '+button('view');
const steps=['start','opened','analyses','cleared','configured','documents','picker','prepared',
  'none','all','confirmed','results','individual','output','reopened','returned'];

// In the page, observe only the visible protocol and the active original's
// identity. Never access the batch model, trigger an export or read a canvas.
function install({digest,bytes,target,checked}){
  const local=()=>self===top&&/^http:\/\/127\.0\.0\.1:\d+\/lab\/(?:\?sherloqSession=[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})?$/.test(location.href);
  const state=globalThis.labWorkspace?.state;
  if(!state||!local())return null;
  const by=id=>document.getElementById(id);
  const shown=node=>!!node&&!node.hidden&&node.getClientRects().length>0&&
    getComputedStyle(node).visibility==='visible'&&(!node.checkVisibility||node.checkVisibility());
  const num=n=>Number.isSafeInteger(n)&&n>=0&&n<=10000000?n:-1;
  const sha=async file=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',await file.arrayBuffer()))]
    .map(x=>x.toString(16).padStart(2,'0')).join('');
  let dialog,observer,trace,started,owner,openedFile,firstImage,firstStudy;
  const one=selector=>dialog.querySelector(selector);
  const count=selector=>num(dialog.querySelectorAll(selector).length);
  const clock=()=>Math.round(performance.now()-started);
  const stop=()=>one('.batch-actions button[data-batch-word="stop"]');
  const bar=()=>one('.batch-footer progress');
  const label=()=>one('.batch-status');
  const progress=()=>bar().hasAttribute('value')?num(Math.round(bar().value*1000)):-1;
  function observe(records){
    for(const entry of records){
      if(entry.type==='attributes'&&entry.attributeName==='hidden'){
        // A single observer delivery can cover the entire computation.
        if(entry.oldValue===null||!entry.target.hidden)trace.busySeen=true;
      }else if(entry.type==='attributes'&&entry.attributeName==='value'){
        if(entry.oldValue===null||!entry.target.hasAttribute('value'))trace.indeterminate=true;
        trace.updates=Math.min(trace.updates+1,1000000);
      }else if(entry.type==='childList'){
        for(const node of entry.addedNodes){
          const text=node.textContent??'';
          trace.preparing||=/^(Préparation des zones à analyser|Détection des textes|Préclassement des panneaux)/.test(text);
          trace.panels||=text.startsWith('Préclassement des panneaux');
          trace.text||=text.startsWith('Détection des textes');
          trace.running||=text.startsWith('Traitement en cours');
          trace.oneTool||=text.includes('Outil 1/1');
          trace.oneImage||=text.includes(' · 1/1 · ');
        }
      }
    }
  }
  function arm(){
    if(!local()||dialog!==by('batch-dialog')||!dialog?.open)throw Error();
    observer?.disconnect();
    trace={busySeen:false,indeterminate:false,updates:0,preparing:false,panels:false,text:false,
      running:false,oneTool:false,oneImage:false};
    started=performance.now();
    observer=new MutationObserver(observe);
    observer.observe(stop(),{attributes:true,attributeOldValue:true,attributeFilter:['hidden']});
    observer.observe(bar(),{attributes:true,attributeOldValue:true,attributeFilter:['value']});
    observer.observe(label(),{childList:true});
  }
  const timed=()=>{observe(observer.takeRecords());return {...trace,elapsedMs:clock(),progress:progress()}};
  const recipe=()=>{
    const choice=one(target),group=choice?.closest('.batch-tool');
    const param=key=>group?.querySelector('[data-parameter="'+key+'"]')?.value;
    return {checked:count(checked),available:choice?.disabled===false,chosen:choice?.checked===true,
      fast:param('computationMode')==='fast',side:num(Number(param('maxSide')))};
  };
  const selection=()=>({images:count('.batch-image-card'),
    selected:count('.batch-image-card > label > input[type="checkbox"]:checked'),
    excluded:count('.batch-image-card.excluded'),enabled:count('.batch-image-card > label > input[type="checkbox"]:enabled')});
  const resultRows=()=>{
    const image=one('.batch-image-result'),study=one('.batch-study-result'),details=one('.batch-individual-outputs');
    const row=one('.batch-individual-outputs .batch-run-result'),view=row?.querySelector('button[data-batch-word="view"]');
    firstImage??=image?.dataset.resultImage;
    firstStudy??=study?.dataset.studyId;
    return {studies:count('.batch-study-result'),images:count('.batch-image-result'),runs:count('.batch-run-result'),
      sameStudy:!!firstStudy&&study?.dataset.studyId===firstStudy,
      sameImage:!!firstImage&&image?.dataset.resultImage===firstImage&&one('.batch-image-card')?.dataset.imageId===firstImage,
      completed:/\b1\/1$/.test(study?.querySelector('p')?.textContent??''),
      noSignal:study?.querySelector('.batch-badge')?.dataset.batchWord==='noSignal',
      // batch-catalog.describe overrides the standalone tool-tree label.
      title:row?.querySelector('span')?.textContent==='SHERLOQ · image entière · Terminé',
      whole:row?.querySelector('.batch-evidence-support')?.textContent?.includes('sans vote automatique')===true,
      errors:count('.batch-results .batch-error'),failures:count('.batch-failure-summary'),
      resume:shown(one('.batch-actions button[data-batch-word="resume"]')),
      expanded:details?.open===true,rowVisible:shown(row),view:!!view,visible:shown(view),viewEnabled:view?.disabled===false,
      finished:label()?.textContent==='Traitement terminé',readyMessage:label()?.textContent==='Prêt à préparer un lot.',
      incomplete:label()?.textContent?.startsWith('Traitement incomplet')===true};
  };
  async function read(step){
    if(!local()||globalThis.labWorkspace?.state!==state)return null;
    const result=(values,pending=false)=>({values,pending:!!pending});
    const documents=num(state.documents.size);
    if(step==='start')return result({documents,french:state.language==='fr',welcome:shown(by('welcome-open')),
      available:shown(by('batch-open'))&&by('batch-open').disabled===false,fresh:!by('batch-dialog')});
    if(step==='opened')dialog=by('batch-dialog');
    if(!dialog)return step==='opened'?result({open:false},true):null;
    if(dialog!==by('batch-dialog'))return null;
    if(step==='output'||step==='returned'){
      const src=state.documents.get('original'),input=src?.controller?.input(),file=input?.file;
      const current=src?.controller,s=current?.snapshot?.();
      if(current?.busy||s?.busy)return {waitingFor:'busy'};
      if(current?.importing)return {waitingFor:'importing'};
      if(src?.error||src?.closed)return {fault:src.closed?'closed':'opening-error'};
      if(src?.openingPreview||s?.openingPresentation||s?.previewPending)return {waitingFor:'rendering'};
      const pending=dialog.open||!src||src.loading||!!src.openingPreview||!input?.source;
      const ready=!!src&&src.loading===false&&src.panel?.inert===false;
      const png=file?.type==='image/png',size=num(file?.size);
      const safe=png&&size>0&&size<=1048576&&!pending;
      const hash=safe?await sha(file):null;
      if(step==='output'&&!pending){owner=src;openedFile=file}
      return result({documents,closed:!dialog.open,active:!!src&&state.active===src.id&&shown(src.element)&&
          src.tab?.querySelector('[role="tab"]')?.getAttribute('aria-selected')==='true',
        ready,png,size,width:num(input?.source?.width),height:num(input?.source?.height),
        same:!!owner&&owner===src&&openedFile===file,consistent:!!hash&&hash===input.hash,
        different:!!hash&&hash!==digest,available:shown(by('batch-open'))},pending);
    }
    const panel=one('.batch-panel:not([hidden])');
    const page=panel?num(Number(panel.dataset.batchStep)):-1;
    const nav=['documents','images','analyses','results'][page];
    const common={open:dialog.open===true,page,shown:shown(panel),
      current:!!nav&&one('.batch-nav button[aria-current="step"]')?.dataset.batchWord===nav,
      busy:stop()?.hidden===false};
    if(step==='opened'||step==='documents')return result({...common,documents:count('.batch-document'),
      images:count('.batch-image-card'),runs:count('.batch-run-result'),progress:progress(),
      add:shown(one('.batch-drop .batch-primary')),live:label()?.getAttribute('aria-live')==='polite'},!dialog.open);
    if(step==='analyses'||step==='cleared'||step==='configured')return result({...common,...recipe()});
    if(step==='prepared'){
      const t=timed(),pending=common.busy||(!t.busySeen&&page===0&&t.updates===0);
      const input=one(':scope > input[type="file"]'),file=input?.files?.[0];
      const match=!pending&&file?.size===bytes&&file.type==='image/jpeg'&&await sha(file)===digest;
      const scope=one('.batch-scope-state')?.dataset.preparationStatus;
      return result({...common,...t,...selection(),documents:count('.batch-document'),errors:count('.batch-documents .batch-error'),
        files:num(input?.files?.length),match,scopeReady:scope==='ready',review:scope==='needs-review',
        scopeExcluded:scope==='excluded',scopeMissing:scope==='missing',
        native:/^1000 × 1000 · 1 /.test(one('.batch-image-card > small')?.textContent??''),
        imported:label()?.textContent==='1 images · 1 documents'},pending);
    }
    if(step==='none'||step==='all')return result({...common,...selection()},common.busy);
    if(step==='confirmed'){
      const launch=one('.batch-actions button[data-batch-word="start"]');
      return result({...common,...recipe(),...selection(),confirmed:label()?.textContent==='Sélection confirmée.',
        launch:shown(launch)&&launch.disabled===false},common.busy||page===2&&launch?.disabled);
    }
    if(step==='results'){
      const t=timed();
      const rows=resultRows();
      const terminal=rows.incomplete||rows.failures||rows.errors||rows.finished||rows.resume;
      return result({...common,...t,...rows},common.busy||!terminal&&(page!==3||!t.busySeen&&t.updates===0));
    }
    return result({...common,...resultRows()},!dialog.open);
  }
  return {arm,read,dispose(){observer?.disconnect();owner=openedFile=dialog=null}};
}

export async function batchUi(page,progress=async()=>{},{recordOnly=false}={},observeExport=null){
  const doc={schema,scenario,status:'failed',reason:null,step:'start',facts:[]};
  const waitFor=interactionWait(progress);
  let handle,reason='workspace';
  const requireSafe=(ok,code)=>{if(!ok){reason=code;throw Error()}};
  const enter=step=>{doc.step=step;};
  const loc=selector=>page.locator('css:light='+selector);
  const click=async selector=>{
    reason='click';
    await loc(selector).click({timeout:6000});
  };
  const emit=async(step,values)=>{
    doc.facts.push({step,values});
    reason='progress';
    await progress(step,values);
    return values;
  };
  async function record(step,selector,wait=5000){
    enter(step);
    if(selector){
      if(step==='results'||step==='output'){
        reason='click';
        await startOperation(loc(selector));
      }else await click(selector);
    }
    const snapshot=await waitFor(step,async()=>{
      reason='observe';
      const state=await handle.evaluate((s,id)=>s?.read(id)??null,step);
      requireSafe(state,'unavailable');
      if(state.values?.busy)return {waitingFor:step==='prepared'?'preparing':'busy',sample:state.values};
      return state;
    },wait,150);
    requireSafe(!snapshot.fault,snapshot.fault);
    const values=await emit(step,snapshot.values);
    requireSafe(!snapshot.pending,'wait');
    return values;
  }
  async function unfold(input){
    for(const group of ['.batch-tool-group','.batch-ai-tools']){
      const summary=loc(root+'details'+group+':not([open]):has('+input+') > summary');
      if(await summary.count())await summary.first().click({timeout:6000});
    }
  }
  try{
    if(!/^http:\/\/127\.0\.0\.1:\d+\/lab\/(?:\?sherloqSession=[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})?$/.test(page.url()))
      return {...doc,status:'excluded',reason:'not-local'};
    reason='fixture';
    const {files,hashes}=await makeInputs({fixture:'jpeg-edit',sizeMP:1,portableControl:true});
    const [file]=files;
    requireSafe(files.length===1&&file.size<=65536&&hashes[0]===digest,'fixture');
    const payload={name:'fixture.jpg',mimeType:'image/jpeg',buffer:Buffer.from(await file.arrayBuffer())};
    reason='workspace';
    handle=await page.evaluateHandle(install,{digest,bytes:file.size,target,checked});
    const start=await record('start');
    if(!start.french||!start.fresh||start.documents!==0||!start.welcome){
      doc.status='excluded';reason='precondition';throw Error();
    }
    const opened=await record('opened','#batch-open',20000);
    requireSafe(!opened.documents&&!opened.images&&!opened.runs,'occupied');
    const defaults=await record('analyses',root+nav('analyses'));
    enter('cleared');
    reason='deselect';
    requireSafe(defaults.checked>=0&&defaults.checked<=8,'presets');
    for(let i=0;i<defaults.checked;i++){
      await unfold(checked);
      await loc(root+checked).first().click({timeout:6000});
    }
    const cleared=await record('cleared');
    requireSafe(cleared.checked===0,'presets');
    enter('configured');
    reason='method';
    await unfold(target);
    await click(root+target);
    await click(root+recipe+' .batch-parameters > summary');
    reason='size';
    await loc(root+recipe+' select[data-parameter="maxSide"]').selectOption('256',{timeout:6000});
    await record('configured');
    await record('documents',root+nav('documents'));
    enter('picker');
    reason='chooser';
    const [picker]=await Promise.all([page.waitForEvent('filechooser',{timeout:6000}),click(root+'.batch-drop .batch-primary')]);
    const values=await picker.element().evaluate(input=>({
      target:input===document.querySelector('#batch-dialog[open] > input[type="file"]'),
      hidden:input.hidden===true,acceptsImage:input.accept?.split(',').includes('image/*')===true
    }));
    values.multiple=picker.isMultiple();
    await emit('picker',values);
    requireSafe(values.target,'picker-target');
    enter('prepared');
    reason='input';
    await handle.evaluate(s=>s.arm());
    await picker.setFiles(payload,{timeout:0});
    const imported=await record('prepared');
    requireSafe(imported.match&&imported.files===1&&imported.images===1&&imported.documents===1,'source');
    await record('none',root+select('none'));
    await record('all',root+select('all'));
    const confirmed=await record('confirmed',root+select('selection'),15000);
    // Safety boundary: no unexpected model, restored recipe or additional source.
    requireSafe(confirmed.checked===1&&confirmed.chosen&&confirmed.side===256&&confirmed.fast&&
      confirmed.images===1&&confirmed.selected===1&&confirmed.launch,'selection');
    enter('results');
    reason='start';
    await handle.evaluate(s=>s.arm());
    const results=await record('results',root+'.batch-actions '+button('start'));
    requireSafe(results.runs>0,'no-output');
    const row=await record('individual',root+'.batch-individual-outputs > summary');
    requireSafe(row.runs===1&&row.view,'no-output');
    await record('output',root+output,30000);
    await record('reopened','#batch-open',10000);
    if(observeExport){
      enter('archive');
      reason='export';
      await emit('archive',await observeExport(page,waitFor,digest));
    }
    await record('returned',root+'.batch-window-actions .batch-close');
    doc.status='passed';
    if(!recordOnly&&!verifyBatchUi(doc)){doc.status='failed';doc.reason='observations'}
  }catch{doc.reason=reason}
  finally{
    if(handle){
      try{await handle.evaluate(s=>s?.dispose())}catch{doc.status='failed';doc.reason??='release'}
      try{await handle.dispose()}catch{doc.status='failed';doc.reason??='dispose'}
    }
  }
  return doc;
}

const shape=(obj,keys)=>obj&&typeof obj==='object'&&!Array.isArray(obj)&&
  Object.keys(obj).length===keys.length&&keys.every(k=>Object.hasOwn(obj,k));
const exact=(v,want)=>shape(v,Object.keys(want))&&Object.entries(want).every(([k,s])=>
  typeof s==='function'?s(v[k]):v[k]===s);
const integer=(min,max)=>v=>Number.isSafeInteger(v)&&v>=min&&v<=max;
const flag=v=>typeof v==='boolean';

// The receiving host evaluates observations. Neither a ready scope nor a vote
// is required of this whole-image method, but a completed preparation is.
export function verifyBatchUi(doc){
  try{
    if(!shape(doc,['schema','scenario','status','reason','step','facts'])||doc.schema!==schema||
      doc.scenario!==scenario||doc.status!=='passed'||doc.reason!==null||doc.step!=='returned'||
      !Array.isArray(doc.facts)||doc.facts.length!==steps.length)return false;
    const observed={};
    for(const [i,step] of steps.entries()){
      const f=doc.facts[i];
      if(!shape(f,['step','values'])||f.step!==step)return false;
      observed[step]=f.values;
    }
    const test=(key,want)=>exact(observed[key],want);
    const panel=page=>({open:true,page,shown:true,current:true,busy:false});
    const empty={...panel(0),documents:0,images:0,runs:0,progress:0,add:true,live:true};
    const preset={...panel(2),available:true,chosen:false,fast:true,side:512};
    const chosen={...preset,checked:1,chosen:true,side:256};
    const selected=n=>({images:1,selected:n,excluded:1-n,enabled:1});
    const timed=run=>({busySeen:true,indeterminate:true,updates:integer(2,1000000),elapsedMs:integer(0,Number.MAX_SAFE_INTEGER),
      progress:1000,preparing:!run,panels:run?false:flag,text:run?false:flag,running:run,oneTool:run,oneImage:true});
    const prep=observed.prepared;
    const rows=open=>({...panel(3),studies:1,images:1,runs:1,sameStudy:true,sameImage:true,completed:true,
      noSignal:true,title:true,whole:true,errors:0,failures:0,resume:false,expanded:open,rowVisible:open,
      view:true,visible:open,viewEnabled:true,finished:true,readyMessage:false,incomplete:false});
    const original={documents:1,closed:true,active:true,ready:true,png:true,size:integer(1,1048576),
      width:256,height:256,same:true,consistent:true,different:true,available:true};
    return test('start',{documents:0,french:true,welcome:true,available:true,fresh:true})&&
      test('opened',empty)&&test('analyses',{...preset,checked:integer(1,8)})&&
      test('cleared',{...preset,checked:0})&&test('configured',chosen)&&test('documents',empty)&&
      test('picker',{target:true,hidden:true,acceptsImage:true,multiple:true})&&
      [0,1].includes(prep.selected)&&[prep.scopeReady,prep.review,prep.scopeExcluded].filter(Boolean).length===1&&
      test('prepared',{...panel(1),...timed(false),...selected(prep.selected),documents:1,errors:0,files:1,
        match:true,scopeReady:flag,review:flag,scopeExcluded:flag,scopeMissing:false,native:true,imported:true})&&
      test('none',{...panel(1),...selected(0)})&&test('all',{...panel(1),...selected(1)})&&
      test('confirmed',{...chosen,...selected(1),confirmed:true,launch:true})&&
      test('results',{...timed(true),...rows(false)})&&test('individual',rows(true))&&
      test('output',original)&&test('reopened',{...rows(false),finished:flag,readyMessage:flag})&&
      observed.reopened.finished!==observed.reopened.readyMessage&&test('returned',original)&&
      observed.output.size===observed.returned.size;
  }catch{return false}
}
