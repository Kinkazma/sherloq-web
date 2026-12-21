// One private /lab/ window. Keep the original open throughout the exercise.
import {createHash} from 'node:crypto';
import {interactionWait,startOperation} from './open-ui.mjs';

const schema='sherloq.session-ui/1',scenario='session-ui';
const digest='50ea38908aff0250deb629e199313acde750382bb67d6269429ed592b3008d6f';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const operation='noise.planes',menu='#file-menu > summary';
const order=['start','initial','chosen','save-menu','saved','changed','empty-picker','cancelled',
  'altered-picker','refused','restore-picker','restored','confirm-menu','resaved','finish'];
const local=/^http:\/\/127\.0\.0\.1:\d+\/lab\/(?:\?sherloqSession=[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})?$/;

// Executed in the browser. The optional doubles exist only for tests.
async function install({digest,operation},doubles){
  const ws=globalThis.labWorkspace,docs=ws?.state?.documents,here=location.href;
  const owner=()=>self===top&&location.href===here&&globalThis.labWorkspace===ws&&ws?.state?.documents===docs;
  const by=k=>document.getElementById(k);
  if(!/^http:\/\/127\.0\.0\.1:\d+\/lab\/(?:\?sherloqSession=[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})?$/.test(here)||
    !owner()||ws?.state?.language!=='fr'||docs?.size!==0||
    localStorage.getItem('sherloq.workspace.tools')!==null||
    localStorage.getItem('sherloq.workspace.preferences')!==null||
    localStorage.getItem('sherloq.recovery.value.sherloq.workspace.tools')!==null)
    return {reason:'precondition'};
  const {makeInputs,hashFile}=doubles??await import('./browser/inputs.mjs');
  const {getDocumentDownloadShelf}=doubles??await import(
    '/wp-content/plugins/sherloq-browser/assets/download-shelf.js?v=0.33.3-51cef0bd');
  const element=document.querySelector('#toolbox .download-shelf');
  if(!element)return {reason:'shelf'};
  const shelf=getDocumentDownloadShelf(document),manager=shelf.manager;
  if(element!==shelf.element||manager.retainedFiles!==0||manager.pendingCleanupCount)return {reason:'shelf'};
  const input=await makeInputs({fixture:'jpeg-edit',sizeMP:1,portableControl:true});
  const [file]=input.files;
  if(input.files.length!==1||input.hashes[0]!==digest||await hashFile(file)!==digest)return {reason:'fixture'};
  const sessions=[],reports=new Map(),initial=manager.download;
  const bound=1024**2;
  let blocked=0,original,study,source,chosen,inverse,bytes,armed=false;
  const guard=e=>{if(e.target?.closest?.('a[download]')){blocked++;e.preventDefault();}};
  // The UI can redraw its status line between two observations. Only count
  // notifications written after this particular file change. Never log text.
  const missing='Cette session appartient à une autre image.';
  const status=by('workspace-status'),picker=by('session-file');
  let notice=null;
  const observer=typeof MutationObserver==='function'&&status&&picker?new MutationObserver(records=>{
    if(!notice)return;
    for(const entry of records){
      for(const node of entry.addedNodes){
        notice.updates++;
        if(node.textContent===missing)notice.refusals++;
      }
    }
  }):null;
  function watch(){
    observer.disconnect();
    notice=picker.files?.length===1?{updates:0,refusals:0}:null;
    if(notice)observer.observe(status,{childList:true});
  }
  if(observer)picker.addEventListener('change',watch,true);
  function retain(blob,name,options){
    if(!owner()||!armed||sessions.length>=2||!(blob instanceof Blob)||blob.type!=='application/json'||
       !blob.size||blob.size>bound)throw Error('Unexpected session');
    armed=false;
    const lease=initial.call(manager,blob,name,{...options,autoDispatch:false});
    sessions.push({blob,lease,automatic:options?.autoDispatch!==false});
    return lease;
  }
  document.addEventListener('click',guard,true);
  manager.download=retain;
  const count=v=>Number.isSafeInteger(v)&&v>=0&&v<=bound?v:null;
  const params=v=>({bit:count(v?.bit),channel:count(v?.channel),filter:count(v?.filter)});
  // The unedited source has no user zones. Its inherited scientific scope,
  // however, materializes one acquisition, also projected into session.regions.
  function extent(v){
    const individual=v.scientificRegions,s=individual?.scope,d=s?.sourceRegionDomain,c=d?.ceiling;
    const number=a=>Array.isArray(a)?count(a.length):null;
    const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x)?x:null;
    const grid=x=>x?.width===1000&&x.height===1000;
    const bounds=x=>x?.x0===0&&x.y0===0&&x.x1===1000&&x.y1===1000;
    const rectangle=x=>bounds(x)&&x.enabled!==false&&!x.envelope&&
      JSON.stringify(x.polygon)==='[[0,0],[1000,0],[1000,1000],[0,1000]]';
    const frame=x=>rectangle(x)&&x.zoneId==='original-whole';
    const one=rows=>number(rows)===1&&frame(rows[0]);
    const gridDomain=x=>x?.schema==='sherloq.source-region-domain/1'&&grid(x)&&bounds(x.rect)&&
      JSON.stringify(x.origin)==='[0,0]';
    const initial=v.originalSourceRegions;
    const unedited=x=>x?.schema==='sherloq.source-regions/1'&&grid(x)&&x.sourceSha256===digest&&
      x.enabled===initial?.enabled&&x.positiveMode==='whole'&&number(x.zones)===0&&
      x.fingerprint===initial?.fingerprint;
    const masks=[initial,v.sourceRegions,s?.sourceRegions,s?.originalSourceRegions,d?.snapshot,c?.snapshot];
    const r=v.regions?.[0],manual=s?.manual?.zones;
    const scope={mode:['whole','pair','cross','independent'].includes(v.regionMode)?v.regionMode:null,
      regions:number(v.regions),acquisition:one(v.regions)&&r.kind==='acquisition'&&frame(r.originalGeometry),
      inherited:v.sourceRegionsLocalOverride===false,source:hex(initial?.fingerprint),
      enabled:typeof initial?.enabled==='boolean'?initial.enabled:null,unmodified:masks.every(unedited),
      bound:individual?.schema==='sherloq.individual-regions/1'&&individual.sourceSha256===digest&&
        s?.schema==='sherloq.scientific-scope/1'&&grid(s)&&s.sourceSha256===digest&&s.status==='ready',
      positive:one(s?.regions),search:one(s?.searchRegions),excluded:number(s?.excluded),
      manual:number(manual)===1&&rectangle(manual[0])&&manual[0].kind==='acquisition'&&manual[0].id==='original-whole',
      text:number(s?.text?.polygons),domain:hex(d?.fingerprint),pixels:count(d?.countIncluded),
      geometry:gridDomain(d),ceiling:hex(c?.fingerprint),ceilingPixels:count(c?.countIncluded),
      ceilingGeometry:gridDomain(c)&&c.ceiling===null};
    return {scope,whole:scope.mode==='whole'&&scope.acquisition&&scope.inherited&&scope.bound&&scope.unmodified&&
      scope.positive&&scope.search&&scope.manual&&scope.excluded===0&&scope.text===0&&scope.geometry&&
      scope.ceilingGeometry&&scope.pixels===1000000&&scope.ceilingPixels===1000000};
  }
  function inspect(){
    const originalNow=docs.get('original'),record=docs.get(operation),ctrl=record?.controller;
    const state=ctrl?.snapshot(),root=record?.panel?.shadowRoot,originalInput=originalNow?.controller?.input();
    const result=root?.getElementById('provenance')?.textContent,current=ctrl?.input();
    let report;
    if(result&&result.length<=bound)try{report=JSON.parse(result);}catch{}
    if(!original&&originalNow&&record&&originalInput?.file){
      original=originalNow;study=record;source=originalInput;
    }
    const id=report?.id;
    if(typeof id==='string'&&id&&!reports.has(id)&&reports.size<32)reports.set(id,reports.size+1);
    const control=root?.getElementById('tool-param-bit');
    const ready=!!state&&!state.busy&&!state.previewPending&&!record.loading&&state.hasReport===true&&
      state.hasResult===true&&by('restore-session')?.disabled===false&&by('save-session')?.disabled===false;
    return {tabs:count(docs.size),active:ws.state.active===operation,ready,prepared:sessions.length,
      sameDocument:!!original&&originalNow===original&&study===record&&
        !original.closed&&!record.closed&&source?.file===file&&originalInput?.file===file&&current?.file===file,
      sameInput:originalInput?.hash===digest&&current?.hash===digest&&
        typeof source?.imageId==='string'&&source.imageId===originalInput.imageId&&source.imageId===current.imageId,
      width:count(current?.source?.width),height:count(current?.source?.height),depth:count(state?.workingDepth),
      bit:control?.value?count(Number(control.value)):null,settings:params(ctrl?.settings()?.individual?.[operation]),
      report:reports.get(id)??0,reported:params(report?.provenance?.params),
      source:report?.provenance?.originalSha256===digest,operation:report?.operation===operation,
      successful:report?.status==='ok'&&!report.error};
  }
  async function attachment(index){
    if(!sessions[index])return null;
    const {blob,lease,automatic}=sessions[index],resource=await lease;
    const record=manager.snapshot().find(e=>e.id===resource.id);
    const prefix='blob:'+location.origin+'/';
    if(!record||record.size!==blob.size||!record.url.startsWith(prefix)||
      !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(record.url.slice(prefix.length)))throw Error();
    const raw=await new Promise((resolve,reject)=>{
      const request=new XMLHttpRequest();
      request.open('GET',record.url);request.responseType='blob';request.timeout=5000;
      request.onload=()=>request.status===200?resolve(request.response):reject(Error());
      request.onerror=request.onabort=request.ontimeout=()=>reject(Error());
      request.send();
    });
    if(!owner()||raw.size!==blob.size)throw Error();
    const text=new TextDecoder('utf-8',{fatal:true}).decode(await raw.arrayBuffer());
    const v=JSON.parse(text);
    if(!index&&v?.schema==='sherloq.session/1'&&v.operation===operation&&v.sha256===digest)bytes=text;
    return {number:index+1,rows:element.querySelectorAll('.download-shelf-row').length,automatic,
      named:record.filename==='sherloq-session.json',json:record.mime==='application/json',
      ready:resource.state==='ready'&&record.state==='ready',attempts:count(record.attempts),blocked,
      storage:['opfs','memory'].includes(record.storage)?record.storage:null,
      size:raw.size,sha256:await hashFile(raw),sourceSha256:await hashFile(blob),
      schema:v.schema==='sherloq.session/1',operation:v.operation===operation,source:v.sha256===digest,
      depth:count(v.workingDepth),french:v.language==='fr',...extent(v),params:params(v.individual?.[operation])};
  }
  async function read(step){
    if(!owner()||manager.download!==retain)throw Error();
    if(step==='start')return {intercepted:true,tabs:count(docs.size),prepared:manager.retainedFiles};
    for(const entry of docs.values()){
      const ctl=entry.controller,s=ctl?.snapshot?.();
      if(ctl?.busy||s?.busy)return {waitingFor:'busy',sample:{progress:Number.isFinite(s?.progress)?s.progress:null}};
      if(ctl?.importing)return {waitingFor:'importing'};
      if(ctl?.previewPreparationBusy||s?.sherloqScheduling?.pending)return {waitingFor:'preparing'};
      if(entry.closed||entry.error)return {fault:entry.closed?'closed':'opening-error'};
      if(!entry.loading&&s&&!s.hasReport){
        if(/^erreur\b/i.test(s.status))return {fault:'panel-error'};
        if(/cliquez sur calculer/i.test(s.status))return {fault:'manual'};
      }
      if(s?.previewPending||s?.openingPresentation)return {waitingFor:'preview'};
    }
    if(step==='save-menu'||step==='confirm-menu'){
      armed=true;
      return {open:by('file-menu').open,save:!by('save-session').disabled,restore:!by('restore-session').disabled};
    }
    if(step==='saved'||step==='resaved')return attachment(step==='saved'?0:1);
    const values=inspect();
    if(!values.ready||!values.report)return null;
    if(step==='chosen'){
      if(values.reported.bit===0)return null;
      chosen=values.report;
    }
    if(step==='changed'){
      if(values.report===chosen)return null;
      inverse=values.report;
    }
    const visible=status?.textContent===missing;
    if(step==='refused'&&!(observer?notice?.refusals:visible))return null;
    if(step==='restored'&&values.report===inverse)return null;
    const selected=by('session-file')?.files?.[0];
    if(selected&&selected.size>bound)throw Error();
    return {...values,missingImage:visible,notice:notice?{...notice}:null,
      selected:selected?await hashFile(selected):null};
  }
  async function close(){
    if(observer){observer.disconnect();picker.removeEventListener('change',watch,true);}
    manager.download=initial;document.removeEventListener('click',guard,true);bytes=null;
    const retired=await Promise.allSettled(sessions.map(async rec=>(await rec.lease).release()));
    return {blocked,prepared:sessions.length,released:retired.filter(r=>r.status==='fulfilled').length,
      remaining:manager.retainedFiles,pending:manager.pendingCleanupCount,memory:manager.retainedMemoryBytes,
      hidden:element.hidden,continuity:owner()&&docs.get('original')===original&&docs.get(operation)===study};
  }
  function last(){
    if(!owner())return null;
    return {...inspect(),menu:by('file-menu')?.open===true,armed,retained:manager.retainedFiles,blocked,
      missingImage:status?.textContent===missing,notice};
  }
  return {read,close,last,open:()=>ws.openImage(file,{requestedTool:operation}),bytes:()=>owner()?bytes:null};
}

function chooserInfo(input){
  return {target:input===document.getElementById('session-file')&&input.type==='file',
    json:input.accept.split(',').includes('application/json'),empty:input.files.length===0,
    menuClosed:!document.getElementById('file-menu').open};
}

export async function sessionUi(page,progress=async()=>{},{recordOnly=false}={}){
  const doc={schema,scenario,status:'failed',step:'start',reason:null,facts:[]};
  const here=page.url(),wait=interactionWait(progress);
  if(!local.test(here))return {...doc,status:'excluded',reason:'not-local'};
  let phase='setup',handle,stored,altered;
  const time=()=>6000;
  function guard(){
    if(page.url()!==here){phase='address';throw Error();}
  }
  async function click(id){
    phase='click';guard();
    const locator=page.locator('css:light='+id);
    if(id==='#save-session')await startOperation(locator);
    else await locator.click({timeout:time()});
  }
  async function choose(buffer){
    await click(menu);
    const [chooser]=await Promise.all([page.waitForEvent('filechooser',{timeout:time()}),click('#restore-session')]);
    phase='picker-target';guard();
    const info=await chooser.element().evaluate(chooserInfo);
    info.single=!chooser.isMultiple();
    if(!info.target||!info.single)throw Error();
    phase='input';
    await chooser.setFiles(buffer?{name:'study.json',mimeType:'application/json',buffer}:[],{timeout:0});
    return {...info,size:buffer?.length??0,sha256:buffer?sha(buffer):null};
  }
  async function close(){
    const h=handle;handle=null;
    try{return await h.evaluate(s=>s.close?.()??null);}finally{await h.dispose();}
  }
  try{
    handle=await page.evaluateHandle(install,{digest,operation});
    const reason=await handle.evaluate(s=>s.reason??null);
    if(reason){doc.status='excluded';doc.reason=reason;return doc;}
    for(const step of order){
      doc.step=step;guard();
      let values=null;
      if(step==='initial'){
        phase='open';await handle.evaluate(s=>s.open());
      }else if(step==='chosen'||step==='changed'){
        phase='parameter';
        const field=page.locator('input#tool-param-bit');
        await field.waitFor({state:'visible',timeout:time()});
        if(!await field.isEditable({timeout:time()})){phase='field-unavailable';throw Error();}
        await field.fill(step==='chosen'?'5':'2',{timeout:0});
        await field.press('Tab',{timeout:0});
      }else if(step.endsWith('-menu'))await click(menu);
      else if(step==='saved'||step==='resaved')await click('#save-session');
      else if(step.endsWith('-picker'))values=await choose(step==='empty-picker'?null:step==='altered-picker'?altered:stored);
      else if(step==='finish'){phase='release';values=await close();}
      phase='observe';
      if(values===null)values=await wait(step,async()=>{
        guard();
        return handle.evaluate((s,id)=>s.read(id),step);
      },step==='refused'?5000:25000);
      if(values?.fault){phase=values.fault;throw Error();}
      if(values===null){phase='wait';throw Error();}
      doc.facts.push({step,values});
      phase='progress';await progress(step,values);
      if(step==='saved'){
        phase='session-binding';
        stored=Buffer.from(await handle.evaluate(s=>s.bytes()),'utf8');
        if(stored.length!==values.size||sha(stored)!==values.sha256||values.sourceSha256!==values.sha256)throw Error();
        const bad=JSON.parse(stored.toString('utf8'));
        if(!stored.equals(Buffer.from(JSON.stringify(bad,null,2))))throw Error();
        bad.sha256='0'.repeat(64);
        altered=Buffer.from(JSON.stringify(bad,null,2));
      }
    }
    doc.status='passed';
    if(!recordOnly&&!verifySessionUi(doc)){doc.status='failed';doc.reason='observations';}
  }catch{
    doc.reason=phase;
    if(handle)try{doc.last=await handle.evaluate(s=>s.last?.()??null);}catch{}
  }
  finally{
    if(handle)try{doc.cleanup=await close();}catch{doc.cleanup=null;}
  }
  return doc;
}

const hash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
// Expected semantic fingerprints for this one fixed, unedited source. A source
// revision is a history counter and does not participate in its geometry hash.
function completeScope(s){
  if(typeof s?.enabled!=='boolean')return false;
  const schema='sherloq.source-regions/1',rect={x0:0,y0:0,x1:1000,y1:1000};
  const source=sha(JSON.stringify({schema,sourceSha256:digest,width:1000,height:1000,
    enabled:s.enabled,positiveMode:'whole',zones:[]}));
  const domain=parent=>sha(JSON.stringify([schema,'domain-1',source,parent,rect]));
  const ceiling=domain(null);
  return s.mode==='whole'&&s.regions===1&&s.acquisition===true&&s.inherited===true&&s.unmodified===true&&
    s.bound===true&&s.positive===true&&s.search===true&&s.manual===true&&s.excluded===0&&s.text===0&&
    s.geometry===true&&s.ceilingGeometry===true&&s.pixels===1000000&&s.ceilingPixels===1000000&&
    s.source===source&&s.ceiling===ceiling&&s.domain===domain(ceiling);
}
const params=(v,bit)=>v?.channel===0&&v?.filter===0&&v?.bit===bit;
const live=(v,bit,n,selected=null)=>v.sameDocument===true&&v.sameInput===true&&v.tabs===2&&v.active===true&&
  v.ready===true&&v.prepared===n&&v.width===1000&&v.height===1000&&v.depth===8&&v.bit===bit&&
  params(v.settings,bit)&&params(v.reported,bit)&&Number.isSafeInteger(v.report)&&v.report>0&&v.report<=32&&
  v.source===true&&v.operation===true&&v.successful===true&&v.selected===selected;
const file=(v,n)=>v.number===n&&v.rows===n&&v.automatic===true&&v.named===true&&v.json===true&&
  v.ready===true&&v.attempts===0&&v.blocked===0&&['memory','opfs'].includes(v.storage)&&
  Number.isSafeInteger(v.size)&&v.size>0&&v.size<=1024**2&&hash(v.sha256)&&v.sourceSha256===v.sha256&&
  v.schema===true&&v.operation===true&&v.source===true&&v.depth===8&&v.french===true&&
  v.whole===true&&completeScope(v.scope)&&params(v.params,5);
const picker=(v,size,sha256)=>v.target===true&&v.json===true&&v.empty===true&&v.single===true&&
  v.menuClosed===true&&v.size===size&&v.sha256===sha256;
const opened=v=>v.open===true&&v.save===true&&v.restore===true;
export function verifySessionUi(doc){
  try{
    if(doc?.schema!==schema||doc.scenario!==scenario||doc.status!=='passed'||doc.reason!==null||doc.step!=='finish'||
       !Array.isArray(doc.facts)||doc.facts.length!==order.length||
       !order.every((s,i)=>doc.facts[i].step===s))return false;
    const [start,initial,chosen,first,saved,changed,empty,cancel,bad,refused,good,restored,last,again,finish]=
      doc.facts.map(f=>f.values);
    return start.intercepted===true&&start.tabs===0&&start.prepared===0&&
      live(initial,0,0)&&live(chosen,5,0)&&chosen.report!==initial.report&&opened(first)&&file(saved,1)&&
      live(changed,2,1)&&changed.report!==chosen.report&&picker(empty,0,null)&&
      live(cancel,2,1)&&cancel.report===changed.report&&cancel.missingImage===false&&
      picker(bad,saved.size,bad.sha256)&&hash(bad.sha256)&&bad.sha256!==saved.sha256&&
      live(refused,2,1,bad.sha256)&&(refused.notice==null?refused.missingImage===true:
        Number.isSafeInteger(refused.notice.refusals)&&refused.notice.refusals>0&&
        Number.isSafeInteger(refused.notice.updates)&&refused.notice.updates>=refused.notice.refusals)&&
      refused.report===changed.report&&
      picker(good,saved.size,saved.sha256)&&live(restored,5,1,saved.sha256)&&restored.report!==changed.report&&
      opened(last)&&file(again,2)&&again.scope.domain===saved.scope.domain&&
      finish.blocked===0&&finish.prepared===2&&finish.released===2&&
      finish.remaining===0&&finish.pending===0&&finish.memory===0&&finish.hidden===true&&finish.continuity===true;
  }catch{return false;}
}
