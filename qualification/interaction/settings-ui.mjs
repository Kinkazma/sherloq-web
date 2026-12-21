// A disposable Playwright page. Preserve preparation by the production manager,
// suppress only dispatch to the browser. The receiver checks the resulting facts.
import {createHash} from 'node:crypto';

const schema='sherloq.settings-ui/1',scenario='settings-ui';
const local=/^http:\/\/127\.0\.0\.1:\d+\/lab\/(?:\?sherloqSession=[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})?$/;
const bad=Buffer.from('{"schema":"sherloq.workspace/0","preferences":{"theme":"light"},"tools":{}}');
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const menu='#settings-menu > summary';
const stages=['start','changed','export','inverse','invalid-picker','rejected',
  'restore-picker','restored','backup','released','reopened','reexport','finish'];

// Serialized by Playwright. Never read a file in a user directory.
async function getShelf(reopen){
  if(self!==top||!/^http:\/\/127\.0\.0\.1:\d+\/lab\/(?:\?sherloqSession=[0-9a-f-]{36})?$/.test(location.href))return null;
  if(reopen){
    if(globalThis.labWorkspace)return null;
    globalThis.labWorkspace=await (await import('./browser/proxy.mjs')).openWorkspace();
    await document.fonts.ready;
  }
  const element=document.querySelector('#toolbox .download-shelf');
  if(!element)return null;
  const mod=await import('/wp-content/plugins/sherloq-browser/assets/download-shelf.js?v=0.33.3-51cef0bd');
  const shelf=mod.getDocumentDownloadShelf(document);
  return shelf.element===element?shelf:null;
}

function install({shelf,reopen}){
  const state=globalThis.labWorkspace?.state,here=location.href;
  const by=id=>document.getElementById(id);
  const pref='sherloq.workspace.preferences',stored=()=>localStorage.getItem(pref);
  const clean=()=>self===top&&location.href===here&&state&&state===globalThis.labWorkspace?.state&&
    state.documents.size===0&&state.language==='fr'&&localStorage.getItem('sherloq.workspace.tools')===null&&
    localStorage.getItem('sherloq.recovery.value.'+pref)===null;
  if(!shelf||!clean()||shelf.manager.retainedFiles!==0||(!reopen&&stored()!==null))return null;
  const records=[],manager=shelf.manager,original=shelf.download;
  let blocked=0,bytes;
  function guard(event){
    if(event.target?.closest?.('a[download]')){blocked++;event.preventDefault();}
  }
  // Both the explicit export and the automatic rescue pass through this shelf.
  function retain(blob,name,options){
    if(!clean()||!(blob instanceof Blob)||!blob.size||blob.size>262144||
        blob.type!=='application/json'||records.length>=2)throw Error('Unexpected payload');
    const lease=original.call(shelf,blob,name,{...options,autoDispatch:false});
    records.push({blob,lease});
    return lease;
  }
  document.addEventListener('click',guard,true);
  shelf.download=retain;
  const hash=async b=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),
    v=>v.toString(16).padStart(2,'0')).join('');
  const hashText=text=>hash(new TextEncoder().encode(text));
  const canonical=obj=>obj&&typeof obj==='object'?(Array.isArray(obj)?obj.map(canonical):
    Object.fromEntries(Object.keys(obj).sort().map(k=>[k,canonical(obj[k])]))):obj;
  const pick=o=>({
    theme:['dark','light'].includes(o?.theme)?o.theme:null,layout:['tabs','tile'].includes(o?.layout)?o.layout:null,
    highlight:typeof o?.highlight==='boolean'?o.highlight:null,
    allSliders:typeof o?.allSliders==='boolean'?o.allSliders:null
  });
  function status(){
    const message=by('workspace-status')?.textContent??'';
    return message==='Expected sherloq.workspace/1'?'rejected':
      message.startsWith('Réglages rappelés.')?'restored':'other';
  }
  async function snapshot(){
    const raw=stored(),input=by('settings-file'),file=input.files?.[0];
    if(file?.size>262144)throw Error('Unexpected file');
    const ui=pick({theme:document.documentElement.dataset.theme,layout:state.layout,
      allSliders:by('all-sliders').checked,highlight:by('highlight-tools').checked});
    return {empty:!!clean(),menu:by('settings-menu').open,ui,saved:raw===null?null:pick(JSON.parse(raw)),
      savedSha256:raw===null?null:await hashText(raw),layoutApplied:by('workspace-desk').dataset.layout===ui.layout,
      highlightApplied:by('workspace-app').classList.contains('highlight-new-features')===ui.highlight,
      prepared:records.length,notice:status(),fileSha256:file?await hash(await file.arrayBuffer()):null};
  }
  async function prepared(index){
    if(!records[index])return null;
    const {lease,blob}=records[index],file=await lease;
    const record=manager.snapshot().find(e=>e.id===file.id);
    if(!record||record.size!==blob.size||!clean())throw Error('Missing preparation');
    const prefix='blob:'+location.origin+'/';
    if(!record.url.startsWith(prefix)||!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(
      record.url.slice(prefix.length)))throw Error('Not a local blob');
    // Read the manager's actual retained bytes, including OPFS-backed preparations.
    const data=await new Promise((resolve,reject)=>{
      const request=new XMLHttpRequest();
      request.open('GET',record.url);
      request.responseType='arraybuffer';request.timeout=5000;
      request.onload=()=>request.status===200?resolve(request.response):reject(Error());
      request.onerror=request.onabort=request.ontimeout=()=>reject(Error());
      request.send();
    });
    if(!data||data.byteLength!==blob.size)throw Error('Length mismatch');
    const text=new TextDecoder('utf-8',{fatal:true}).decode(data),obj=JSON.parse(text);
    const info={size:data.byteLength,sha256:await hash(data),sourceSha256:await hash(await blob.arrayBuffer()),
      storage:['opfs','memory'].includes(record.storage)?record.storage:null,attempts:record.attempts,
      ready:record.state==='ready',json:record.mime==='application/json',blocked,
      rows:shelf.element.querySelectorAll('.download-shelf-row').length,
      named:(index?/^SHERLOQ-sauvegarde-reglages-[\dTZ-]+\.json$/:/^SHERLOQ-reglages-[\dTZ-]+\.json$/).test(record.filename)};
    if(index){
      const raw=obj.entries?.[pref]?.raw;
      return {...info,backup:obj.schema==='sherloq.preference-backup/1',
        previousSha256:typeof raw==='string'?await hashText(raw):null,
        importedSha256:obj.importedSource?await hashText(JSON.stringify(obj.importedSource,null,2)):null,
        issues:Array.isArray(obj.importedReport)?obj.importedReport.length:null};
    }
    if(obj.schema!=='sherloq.workspace/1'||!obj.preferences||!obj.tools||Object.keys(obj.tools).length)
      throw Error('Unexpected workspace');
    bytes=text;
    return {...info,workspace:true,preferences:pick(obj.preferences),keys:Object.keys(obj.preferences).length,
      preferencesSha256:await hashText(JSON.stringify(canonical(obj.preferences))),
      tools:Object.keys(obj.tools).length,adaptive:Object.hasOwn(obj,'adaptiveRuntime')};
  }
  async function close(){
    shelf.download=original;
    document.removeEventListener('click',guard,true);
    bytes=null;
    const results=await Promise.allSettled(records.map(async r=>(await r.lease).release()));
    return {blocked,prepared:records.length,released:results.filter(x=>x.status==='fulfilled').length,
      remaining:manager.retainedFiles,memory:manager.retainedMemoryBytes,pending:manager.pendingCleanupCount,
      hidden:shelf.element.hidden};
  }
  return {snapshot,prepared,close,getBytes:()=>clean()?bytes:null};
}

function pickerInfo(input){
  return {target:input===document.getElementById('settings-file')&&input.type==='file',
    json:input.accept.split(',').includes('application/json'),empty:input.files.length===0,
    menuClosed:!document.getElementById('settings-menu').open};
}

export async function settingsUi(page,note=async()=>{},{recordOnly=false}={}){
  const doc={schema,scenario,status:'failed',reason:null,step:'start',facts:[]};
  let here=page.url();
  if(!local.test(here))return {...doc,status:'excluded',reason:'not-local'};
  let phase='precondition',hook,exported;
  // An empty workspace, with bounded selector, picker and preference reads only.
  const time=()=>6000;
  function guard(){
    if(page.url()!==here){phase='address';throw Error();}
  }
  async function connect(reopen){
    // The production workspace can assign a new session id during the deliberate reload.
    // Only that remount may change the URL, and never its origin, path or query format.
    const remount=()=>{
      const current=page.url();
      if(reopen&&local.test(current)&&new URL(current).origin===new URL(here).origin)here=current;
      guard();
    };
    remount();
    const shelf=await page.evaluateHandle(getShelf,reopen);
    try{remount();hook=await page.evaluateHandle(install,{shelf,reopen});}finally{await shelf.dispose();}
    if(!await hook.evaluate(s=>!!s))throw Error();
  }
  async function release(){
    const h=hook;hook=null;
    try{return await h.evaluate(s=>s?.close());}finally{await h.dispose();}
  }
  async function click(id){
    guard();phase='click';
    await page.locator('css:light='+id).click({timeout:time()});
  }
  async function change(layout){
    for(const id of ['#theme-toggle','#layout-'+layout,menu,'#all-sliders','#highlight-tools'])await click(id);
  }
  async function upload(bytes){
    await click(menu);phase='chooser';
    const [chooser]=await Promise.all([page.waitForEvent('filechooser',{timeout:time()}),click('#import-settings')]);
    phase='picker-target';
    const values=await chooser.element().evaluate(pickerInfo);
    values.single=!chooser.isMultiple();
    if(!values.target||!values.single)throw Error();
    guard();phase='input';
    await chooser.setFiles({name:'settings.json',mimeType:'application/json',buffer:bytes},{timeout:time()});
    return {...values,sha256:sha(bytes),size:bytes.length};
  }
  async function observe(attachment){
    phase=attachment===undefined?'observe':'preparation';
    const until=Date.now()+time();
    let values;
    do{
      guard();
      values=await hook.evaluate((s,i)=>i===undefined?s.snapshot():s.prepared(i),attachment);
      if(values&&!(doc.step==='rejected'&&values.notice==='other')&&
          !(doc.step==='restored'&&values.prepared<2))break;
      await new Promise(resolve=>setTimeout(resolve,40));
    }while(Date.now()<until);
    if(!values)throw Error();
    return values;
  }
  try{
    await connect(false);
    for(const step of stages){
      doc.step=step;guard();
      let values;
      switch(step){
        case 'changed':await change('tile');break;
        case 'export':
          await click('#export-settings');
          values=await observe(0);
          exported=Buffer.from(await hook.evaluate(s=>s.getBytes()),'utf8');
          if(exported.length!==values.size||sha(exported)!==values.sha256)throw Error();
          break;
        case 'inverse':await change('tabs');await click(menu);break;
        case 'invalid-picker':values=await upload(bad);break;
        case 'restore-picker':values=await upload(exported);break;
        case 'backup':values=await observe(1);break;
        case 'released':case 'finish':phase='release';values=await release();break;
        case 'reopened':{
          phase='reopen';
          const response=await page.reload({waitUntil:'domcontentloaded',timeout:time()});
          if(!response?.ok())throw Error();
          await connect(true);break;
        }
        case 'reexport':await click(menu);await click('#export-settings');values=await observe(0);break;
      }
      values??=await observe();
      doc.facts.push({step,values});
      phase='progress';await note(step,values);
      if((step==='released'||step==='finish')&&
        (values.remaining||values.memory||values.pending||values.released!==values.prepared)){
        doc.reason='cleanup';return doc;
      }
    }
    doc.status='passed';
    if(!recordOnly&&!verifySettingsUi(doc)){doc.status='failed';doc.reason='observations';}
  }catch{
    if(phase==='precondition')doc.status='excluded';
    doc.reason=phase;
  }finally{
    if(hook)try{doc.cleanup=await release();}catch{doc.cleanup=null;}
  }
  return doc;
}

const hex=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const size=v=>Number.isSafeInteger(v)&&v>0&&v<=262144;
const match=(v,changed)=>v?.theme===(changed?'light':'dark')&&v?.layout===(changed?'tile':'tabs')&&
  v?.highlight===changed&&v?.allSliders===!changed;
const state=(v,changed,count,open=false)=>v.empty===true&&v.menu===open&&v.prepared===count&&
  v.layoutApplied===true&&v.highlightApplied===true&&match(v.ui,changed)&&
  (v.saved===null?v.savedSha256===null:hex(v.savedSha256)&&match(v.saved,changed));
const file=(v,rows)=>size(v.size)&&hex(v.sha256)&&v.sourceSha256===v.sha256&&v.ready===true&&
  v.attempts===0&&v.blocked===0&&v.rows===rows&&['memory','opfs'].includes(v.storage)&&v.json===true&&v.named===true;
const workspace=v=>file(v,1)&&v.workspace===true&&match(v.preferences,true)&&hex(v.preferencesSha256)&&
  size(v.keys)&&v.keys>=4&&v.tools===0&&v.adaptive===true;
const picker=(v,hash,n)=>v.target===true&&v.json===true&&v.empty===true&&v.menuClosed===true&&
  v.single===true&&v.sha256===hash&&v.size===n;
const empty=(v,count)=>v.blocked===0&&v.prepared===count&&v.released===count&&v.remaining===0&&
  v.memory===0&&v.pending===0&&v.hidden===true;

export function verifySettingsUi(doc){
  try{
    if(doc?.schema!==schema||doc.scenario!==scenario||doc.status!=='passed'||doc.reason!==null||doc.step!=='finish'||
       !Array.isArray(doc.facts)||doc.facts.length!==stages.length||
       !stages.every((s,i)=>doc.facts[i].step===s))return false;
    const [start,changed,first,inverse,invalid,rejected,valid,restored,backup,released,reopened,again,finish]=
      doc.facts.map(f=>f.values);
    return state(start,false,0)&&start.saved===null&&start.fileSha256===null&&
      state(changed,true,0,true)&&hex(changed.savedSha256)&&workspace(first)&&
      state(inverse,false,1)&&hex(inverse.savedSha256)&&inverse.savedSha256!==changed.savedSha256&&
      picker(invalid,sha(bad),bad.length)&&state(rejected,false,1)&&rejected.notice==='rejected'&&
      rejected.savedSha256===inverse.savedSha256&&rejected.fileSha256===invalid.sha256&&
      picker(valid,first.sha256,first.size)&&state(restored,true,2)&&restored.notice==='restored'&&
      restored.fileSha256===first.sha256&&hex(restored.savedSha256)&&file(backup,2)&&
      backup.backup===true&&backup.importedSha256===first.sha256&&backup.previousSha256===inverse.savedSha256&&
      backup.issues===0&&empty(released,2)&&
      state(reopened,true,0)&&reopened.savedSha256===restored.savedSha256&&reopened.fileSha256===null&&
      workspace(again)&&again.keys===first.keys&&again.preferencesSha256===first.preferencesSha256&&empty(finish,1);
  }catch{return false;}
}
