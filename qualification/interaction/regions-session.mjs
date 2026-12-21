import {createHash} from 'node:crypto';
import {isDeepStrictEqual as same} from 'node:util';
import {active} from './flow.mjs';
import {makeInputs} from '../browser/inputs.mjs';
import {original,runRegions,readZones} from './regions-handles.mjs';

const box = {x:201,y:173,width:137,height:211};
const probes=[[200,173],[201,173],[337,383],[338,383],[337,384]];
const hash = data => createHash('sha256').update(data).digest('hex');
const issue = code => {throw Object.assign(Error(), {code});};

// Browser-only file custody. The native shelf prepares a resource, but the
// driver prevents automatic downloads. No session bytes go into the journal.
async function install({source,probes}) {
  const dir='/wp-content/plugins/sherloq-browser/assets/';
  const {getDocumentDownloadShelf}=await import(dir+'download-shelf.js?v=0.33.3-51cef0bd');
  const {compileOriginalSourceRegions}=await import(dir+'original-source-regions.js');
  const {hashFile}=await import('./browser/inputs.mjs');
  const ws=globalThis.labWorkspace, manager=getDocumentDownloadShelf(document).manager;
  const store=manager.download, owners=new WeakMap();
  let count=0, item, blocked=0;
  const prevent=e=>{if(e.target?.closest?.('a[download]')){blocked++;e.preventDefault();}};
  document.addEventListener('click',prevent,true);
  manager.download=function(blob,name,options){
    if (item || !(blob instanceof Blob) || !blob.size || blob.size>1024*1024 || blob.type!=='application/json')
      throw Error('Session file');
    const pending=store.call(manager,blob,name,{...options,autoDispatch:false});
    item={blob,pending};
    return pending;
  };
  const rect = z => [z.x0,z.y0,z.x1,z.y1].map(n=>Number.isSafeInteger(n)?n:null);
  async function snapshot(){
    const state=ws.state, r=state.documents.get('original'), regions=r?.originalRegions;
    const docs=state.documents.size;
    if (!r) return {docs};
    if (!regions || r.loading) return null;
    if (!owners.has(r)) owners.set(r,++count);
    const value=regions.snapshot();
    if (!value) return null;
    const domain=await compileOriginalSourceRegions(regions.serialize());
    const excluded=value.zones.filter(z=>z.enabled&&z.kind==='exclusion');
    const [z]=excluded;
    const contains=(x,y)=>domain.containsOriginal(x,y);
    return {docs, owner:owners.get(r), active:state.active==='original', enabled:value.enabled,
      undo:regions.canUndo,redo:regions.canRedo, revision:value.revision,
      bound:value.sourceSha256===source && r.controller?.input()?.hash===source,
      sourceFingerprint:value.fingerprint, domainBound:domain.sourceFingerprint===value.fingerprint,
      count:value.zones.length, excluded:excluded.length, box:z?rect(z):null,
      pixels:domain.countIncluded, probes:probes.map(p=>contains(...p))};
  }
  async function attachment(){
    if (!item) return null;
    const saved=await item.pending, entry=manager.snapshot().find(e=>e.id===saved.id);
    if (!entry || !entry.url.startsWith('blob:'+location.origin+'/')) throw Error('Missing lease');
    const raw=await new Promise((resolve,reject)=>{
      const req=new XMLHttpRequest();
      req.open('GET',entry.url);req.responseType='blob';
      req.onload=()=>req.status===200?resolve(req.response):reject(Error());
      req.onabort=req.onerror=()=>reject(Error());
      req.send();
    });
    if (!raw.size || raw.size>1024*1024) throw Error('Invalid size');
    const v=JSON.parse(await raw.text());
    return {size:raw.size, sha256:await hashFile(raw), prepared:await hashFile(item.blob),
      session:v.schema==='sherloq.session/1'&&v.operation==='original', bound:v.sha256===source,
      count:v.originalSourceRegions?.zones?.length??null,
      sourceFingerprint:v.originalSourceRegions?.fingerprint??null, attempts:entry.attempts};
  }
  async function close(){
    manager.download=store;
    document.removeEventListener('click',prevent,true);
    if (item) await (await item.pending).release();
    return {blocked, remaining:manager.retainedFiles, pending:manager.pendingCleanupCount};
  }
  return {snapshot,attachment,close,bytes:()=>item.blob.text()};
}

function editor() {
  const dialog=document.querySelector('dialog.batch-scope-editor[open]');
  if(!dialog)return null;
  const action=name=>dialog.querySelector('[data-scope-action="'+name+'"]');
  const state=dialog.querySelector('.batch-scope-editor-status');
  if (state?.textContent==='Création de l’aperçu PNG annoté…'||action('cancel')?.disabled)
    return {waitingFor:'editor-preview'};
  const box=[...dialog.querySelectorAll('[data-scope-coordinate]')];
  return {zones:dialog.querySelectorAll('.batch-scope-editor-zone-hit').length,
    exclusion:action('exclusion')?.getAttribute('aria-pressed')==='true',
    undo:!action('undo')?.disabled, redo:!action('redo')?.disabled,
    coordinates:box.map(el=>el.value===''?null:Number(el.value)),
    editable:box.length===4 && box.every(el=>!el.disabled),
    error:!!state?.classList.contains('batch-scope-editor-error')};
}

function fields() {
  const aside=document.querySelector('.batch-scope-editor-inspector');
  const edge=aside.getBoundingClientRect();
  const nodes=[...aside.querySelectorAll('[data-scope-coordinate]')];
  const box=el=>el.getBoundingClientRect();
  return {clientWidth:aside.clientWidth,scrollWidth:aside.scrollWidth,
    widths:nodes.map(el=>Math.round(box(el).width)),
    clipped:nodes.map(el=>box(el).right>edge.right || box(el).left<edge.left),
    centers:nodes.map(el=>{
      const {x,y,width,height}=box(el);
      return document.elementFromPoint(x+width/2,y+height/2)===el;
    })};
}

async function traverse({page, at, read, click, point, cleanup}) {
  const {files}=await makeInputs({fixture:'jpeg-edit',sizeMP:1,portableControl:true,jpegComponents:1});
  const payload={name:'fixture.jpg',mimeType:'image/jpeg',buffer:Buffer.from(await files[0].arrayBuffer())};
  if (hash(payload.buffer)!==original) issue('source');
  const locate=s=>page.locator('css:light='+s);
  const scope=s=>locate('dialog.batch-scope-editor[open] [data-scope-action="'+s+'"]');
  const tool=s=>page.locator('.original-source-regions-toolbar [data-detection-action="'+s+'"]:visible');
  await point('input',{sha256:original,probes});
  const ctl=await page.evaluateHandle(install, {source:original,probes});
  const state=async(label,empty=false)=>read(label, async()=>{
    const busy=await page.evaluate(active);
    if(busy)return busy;
    if(await locate('dialog.batch-scope-editor[open]').count())return null;
    const value=await ctl.evaluate(s=>s.snapshot());
    return value&&(empty?value.docs===0:value.owner)?value:null;
  });
  const draft=label=>read(label,()=>page.evaluate(editor));
  const select=async(label,button)=>{
    const [chooser]=await Promise.all([page.waitForEvent('filechooser',{timeout:6000}),click(label,button)]);
    return chooser;
  };
  const send=async(label,picker,id,data)=>{
    if (await picker.element().evaluate(el=>el.id)!==id) issue('binding');
    await at(label,()=>picker.setFiles(data,{timeout:0}));
  };
  try {
    await send('import',await select('welcome',locate('#welcome-open')),'image-file',payload);
    await state('original');
    await click('add-exclusion',tool('add-exclusion'));
    const ready=await draft('editing');
    if (!ready.exclusion) issue('binding');
    await at('draw', async()=>{
      const frame=await locate('.batch-scope-editor-overlay').boundingBox();
      if(!frame || !frame.width || !frame.height)issue('missing');
      const move=(x,y)=>page.mouse.move(frame.x+frame.width*x,frame.y+frame.height*y);
      await move(.15,.16);await page.mouse.down();
      try{await move(.37,.45);}finally{await page.mouse.up();}
    });
    const drawn=await draft('drawn');
    if(!drawn.editable) issue('missing');
    const details=locate('.batch-scope-editor-inspector details');
    if(!await details.evaluate(el=>el.open))await click('coordinates',details.locator('summary'));
    await point('field-layout',await page.evaluate(fields));
    for (const [k,v] of Object.entries(box)) {
      const field=locate('[data-scope-coordinate="'+k+'"]');
      await at('fill-'+k, async()=>{
        await field.waitFor({state:'visible',timeout:6000});
        if(!await field.isEditable())issue('missing');
        await field.fill(String(v),{timeout:0});
      });
    }
    await point('field-layout-focused',await page.evaluate(fields));
    await click('apply',scope('coordinates'));await draft('updated');
    await click('undo',scope('undo'));await draft('undone');
    await click('redo',scope('redo'));await draft('redone');
    await click('commit',scope('save'));await state('committed');
    await click('parent-undo',tool('undo'));await state('parent-undone');
    await click('parent-redo',tool('redo'));await state('parent-redone');
    await click('save-menu',locate('#file-menu > summary'));
    await click('save',locate('#save-session'));
    const saved=await read('saved',()=>ctl.evaluate(s=>s.attachment()));
    if(!saved.session || !saved.bound || saved.sha256!==saved.prepared)issue('file');
    const file={name:'session.json',mimeType:'application/json',buffer:Buffer.from(await ctl.evaluate(s=>s.bytes()))};
    if(hash(file.buffer)!==saved.sha256) issue('file');
    await click('exit',locate('#workspace-tabs .tab-close'));await state('empty',true);
    await click('restore-menu',locate('#file-menu > summary'));
    const picker=await select('restore',locate('#restore-session'));
    const [image]=await Promise.all([page.waitForEvent('filechooser',{timeout:6000}),
      send('select-session',picker,'session-file',file)]);
    await send('select-source',image,'image-file',payload);
    await state('restored');
  } finally {
    try {await cleanup('released',await ctl.evaluate(s=>s.close()));}
    catch {await cleanup('release-unconfirmed');}
    await ctl.dispose();
  }
}

export const regionsSession=(page,note)=>runRegions(page,note,'regions-session',traverse);

// Receiver only. Session IDs are deliberately distinct across restorations.
export function verifyRegionsSession(doc){
  try{
    const f=readZones(doc,'regions-session',probes,
      'editing drawn field-layout field-layout-focused updated undone redone committed '+
      'parent-undone parent-redone saved empty restored released');
    if(!f||f.editing.exclusion!==true||f.editing.error!==false||f.empty.docs!==0||
       !same(f.released,{blocked:0,remaining:0,pending:0}))return false;
    for(const key of ['field-layout','field-layout-focused']){
      const v=f[key];
      if(!(v.clientWidth>0&&v.scrollWidth<=v.clientWidth+1&&v.widths.length===4&&
           v.widths.every(n=>n>0)&&same(v.clipped,[false,false,false,false])))return false;
    }
    const placed=Object.values(box),drawn=f.drawn.coordinates;
    if(drawn.length!==4||!drawn.every(Number.isSafeInteger)||same(drawn,placed))return false;
    for(const key of ['drawn','updated','undone','redone']){
      const v=f[key],reverted=key==='undone';
      if(v.exclusion!==true||v.editable!==true||v.error!==false||v.undo!==true||v.redo!==reverted||
         !same(v.coordinates,key==='drawn'||reverted?drawn:placed))return false;
    }
    const initial=f.original,commit=f.committed,undo=f['parent-undone'],redo=f['parent-redone'];
    for(const v of [initial,commit,undo,redo,f.restored]){
      const excluded=v!==initial&&v!==undo;
      if(v.bound!==true||v.active!==true||v.domainBound!==true||v.docs!==1||
        v.owner!==(v===f.restored?2:1)||v.count!==Number(excluded)||v.excluded!==v.count||
        v.enabled!==excluded||v.pixels!==(excluded?1000000-box.width*box.height:1000000)||
        !same(v.probes,excluded?[true,false,false,true,true]:probes.map(()=>true))||
        !same(v.box,excluded?[201,173,338,384]:null)||!/^[a-f0-9]{64}$/.test(v.sourceFingerprint)||
        v.sourceFingerprint!==(excluded?commit:initial).sourceFingerprint)return false;
    }
    const saved=f.saved;
    return commit.sourceFingerprint!==initial.sourceFingerprint&&commit.undo===true&&undo.redo===true&&
      initial.revision<commit.revision&&commit.revision<undo.revision&&undo.revision<redo.revision&&
      saved.attempts===0&&saved.session===true&&saved.bound===true&&saved.count===1&&
      saved.sourceFingerprint===commit.sourceFingerprint&&Number.isSafeInteger(saved.size)&&
      saved.size>0&&saved.size<=1024**2&&/^[a-f0-9]{64}$/.test(saved.sha256)&&saved.sha256===saved.prepared;
  }catch{return false;}
}
