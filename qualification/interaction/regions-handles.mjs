import {createHash} from 'node:crypto';
import {isDeepStrictEqual as same} from 'node:util';
import {makeInputs} from '../browser/inputs.mjs';
import {active,flow} from './flow.mjs';

export const original='50ea38908aff0250deb629e199313acde750382bb67d6269429ed592b3008d6f';
const probes=[[100,110],[330,360],[610,550],[760,810]];
const local=/^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}\/lab\/(?:\?sherloqSession=[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})?$/;
function issue(code){throw Object.assign(Error(),{code});}

// Shared by the three isolated traversals. Never close another document if
// the binding was lost. Keep the product close distinct from context cleanup.
export async function runRegions(page,note,scenario,traverse){
  const url=page.url();
  if(!local.test(url))return {scenario,status:'excluded',reason:'not-local'};
  return flow(page,note,scenario,async runtime=>{
    const empty=await page.evaluate(url=>self===top&&location.href===url&&
      globalThis.labWorkspace?.state.documents.size===0,url);
    if(!empty)issue('binding');
    await traverse(runtime);
    await runtime.read('closed',async()=>await page.evaluate(active)||page.evaluate(async({url,original})=>{
      const ws=globalThis.labWorkspace,doc=ws?.state.documents.get('original');
      if(self!==top||location.href!==url||!doc||ws.state.documents.size!==1||
         ws.state.active!=='original'||doc.controller?.input()?.hash!==original)return {bound:false};
      const {pending,refused}=await ws.closeAll();
      // flow.read reserves "pending" for polling. Never lose a rejected
      // closure, or call closeAll a second time to make its count disappear.
      return {bound:true,pendingCount:pending,refused,documents:ws.state.documents.size};
    },{url,original}));
  });
}

// Read geometry and history only. No picture, browser pathname or generated
// zone identifiers enter the journal.
function draftState(){
  const dialog=document.querySelector('dialog.batch-scope-editor[open]');
  if(!dialog)return null;
  const action=id=>dialog.querySelector('[data-scope-action="'+id+'"]');
  const status=dialog.querySelector('.batch-scope-editor-status');
  const loading=['Création de l’aperçu PNG annoté…','Creating annotated PNG preview…'];
  if(loading.includes(status?.textContent)||action('cancel')?.disabled)
    return {waitingFor:'editor-preview'};
  const zones=[...dialog.querySelectorAll('.batch-scope-editor-zone-hit')];
  const handles=[...dialog.querySelectorAll('[data-scope-handle]')];
  const selected=handles[0]?.dataset.zoneId;
  return {tool:['select','acquisition','exclusion'].find(id=>action(id).getAttribute('aria-pressed')==='true'),
    count:zones.length,acquired:zones.filter(z=>z.dataset.zoneKind==='acquisition').length,
    excluded:zones.filter(z=>z.dataset.zoneKind==='exclusion').length,
    selected:zones.findIndex(z=>z.dataset.zoneId===selected),
    handles:handles.filter(h=>h.getBoundingClientRect().width>0).length,
    coordinates:[...dialog.querySelectorAll('[data-scope-coordinate]')].map(e=>e.disabled?null:Number(e.value)),
    undo:!action('undo').disabled,redo:!action('redo').disabled,
    error:!!status?.classList.contains('batch-scope-editor-error')};
}

async function current({hash,probes}){
  if(document.querySelector('dialog.batch-scope-editor[open]'))return null;
  const doc=globalThis.labWorkspace.state.documents.get('original'),model=doc?.originalRegions;
  if(!model || doc.loading)return null;
  await model.ready;
  const api=await import('/wp-content/plugins/sherloq-browser/assets/original-source-regions.js');
  const state=model.snapshot();
  if(!state)return null;
  const domain=await api.compileOriginalSourceRegions(model.serialize());
  const mask=probes.map(([x,y])=>domain.containsOriginal(x,y));
  return {bound:state.sourceSha256===hash&&doc.controller?.input()?.hash===hash&&
      domain.sourceFingerprint===state.fingerprint,
    mode:state.positiveMode,enabled:state.enabled,revision:state.revision,undo:model.canUndo,redo:model.canRedo,
    count:state.zones.length,pixels:domain.countIncluded,mask,sourceFingerprint:state.fingerprint,
    zones:state.zones.slice(0,6).map(z=>({kind:z.kind,enabled:z.enabled,box:[z.x0,z.y0,z.x1,z.y1]}))};
}

// Capture the real DOM event separately from the pointer command sent to
// Playwright. Keep CSS coordinates, viewport and event type in different fields.
function pointerEvents(){
  const events={},controller=new AbortController();
  const number=v=>Math.round(v*100000)/100000;
  const measure=e=>{
    const rect=document.querySelector('.batch-scope-editor-overlay')?.getBoundingClientRect();
    events[e.type]={css:[e.clientX,e.clientY].map(number),trusted:e.isTrusted,
      source:['mouse','pen','touch'].includes(e.pointerType)?e.pointerType:'other',
      overlay:rect?[rect.x,rect.y,rect.width,rect.height].map(number):null};
  };
  for(const name of ['pointerdown','pointerup','pointercancel'])
    document.addEventListener(name,measure,{capture:true,signal:controller.signal});
  return ()=>{controller.abort();return events;};
}

export async function begin({page,at,click,read,point,cleanup},probes=[]){
  const locate=s=>page.locator('css:light='+s);
  const scope=s=>locate('dialog.batch-scope-editor[open] [data-scope-action="'+s+'"]');
  const toolbar=s=>page.locator('.original-source-regions-toolbar [data-detection-action="'+s+'"]:visible');
  const draft=step=>read(step,()=>page.evaluate(draftState));
  const owner=step=>read(step,async()=>await page.evaluate(active)||
    page.evaluate(current,{hash:original,probes}));
  const open=async(kind,label)=>{
    await click(label+'-open',toolbar('add-'+kind));
    return draft(label+'-draft');
  };
  const editor=async(name,label)=>{
    await click(label+'-click',scope(name));
    return ['cancel','save'].includes(name)?owner(label):draft(label);
  };
  const history=async(name,label)=>{
    await click(label+'-click',toolbar(name));return owner(label);
  };
  const drag=async(label,from,to)=>{
    const frame=await locate('.batch-scope-editor-overlay').boundingBox();
    if(!frame?.width||!frame.height)issue('missing');
    const locatePixel=([x,y])=>({x:frame.x+frame.width*x/1000,y:frame.y+frame.height*y/1000});
    const start=typeof from==='string'?await locate('[data-scope-handle="'+from+'"]').boundingBox():null;
    if(typeof from==='string'&&!start?.width)issue('missing');
    const p=start?{x:start.x+start.width/2,y:start.y+start.height/2}:locatePixel(from);
    const end=locatePixel(to);
    const css=({x,y})=>[x,y].map(v=>Math.round(v*100000)/100000);
    await point(label+'-gesture',{from,to,cssStart:css(p),cssEnd:css(end)});
    const monitor=await page.evaluateHandle(pointerEvents);
    try {
      await at(label+'-drag',async()=>{
        await page.mouse.move(p.x,p.y);
        await page.mouse.down();
        try{await page.mouse.move(end.x,end.y,{steps:3});}
        finally{await page.mouse.up();}
      });
    } finally {
      try{await cleanup(label+'-events',await monitor.evaluate(take=>take()));}
      finally{await monitor.dispose();}
    }
    return draft(label);
  };
  const coordinates=async(label,values)=>{
    const details=locate('.batch-scope-editor-inspector details');
    if(!await details.evaluate(el=>el.open))await click(label+'-details',details.locator('summary'));
    for (const [index,key] of ['x','y','width','height'].entries()){
      const input=locate('[data-scope-coordinate="'+key+'"]');
      await at(label+'-'+key,async()=>{
        await input.waitFor({state:'visible',timeout:6000});
        if(!await input.isEditable())issue('missing');
        await input.fill(String(values[index]),{timeout:0});
      });
    }
    await point(label+'-request',{coordinates:values});
    return editor('coordinates',label);
  };
  const {files}=await makeInputs({fixture:'jpeg-edit',sizeMP:1,portableControl:true,jpegComponents:1});
  const buffer=Buffer.from(await files[0].arrayBuffer());
  if(createHash('sha256').update(buffer).digest('hex')!==original)issue('source');
  await point('input',{sha256:original,probes});
  const [dialog]=await Promise.all([page.waitForEvent('filechooser',{timeout:6000}),
    click('welcome',locate('#welcome-open'))]);
  if(await dialog.element().evaluate(e=>e.id)!=='image-file')issue('binding');
  await at('import',()=>dialog.setFiles({name:'fixture.jpg',mimeType:'image/jpeg',buffer},{timeout:0}));
  await owner('original');
  return {open, editor, drag, coordinates, history};
}

async function traverse(runtime){
  const {open,editor,drag,coordinates}=await begin(runtime,probes);
  await open('exclusion','exclusion');
  await drag('drawn',[150,160],[390,420]);
  await coordinates('placed',[150,160,240,260]);
  await editor('select','select');
  await drag('moved',[270,290],[450,440]);
  await drag('resized','se',[720,740]);
  await editor('undo','before-resize');
  await editor('redo','after-resize');
  await drag('upper-left','nw',[260,240]);
  await editor('save','committed');
  await open('exclusion','reopen');
  await drag('discarded',[65,50],[190,140]);
  await editor('cancel','cancelled');
}

export const regionsHandles=(page,note)=>runRegions(page,note,'regions-handles',traverse);

// Receiver only. Keep the requested gesture, the browser's real pointer
// coordinates and the editor's integer image coordinates distinct.
export function readZones(doc,scenario,probes,steps){
  if(doc.schema!=='sherloq.interface-flow/1'||doc.scenario!==scenario||
     !['passed','finished'].includes(doc.status)||doc.step!=='closed'||doc.reason!=null||
     !Number.isSafeInteger(doc.samples)||doc.samples<0||doc.samples>64)return null;
  const expected=['input','original',...steps.split(' '),'closed'];
  if(!same(doc.rows.map(r=>r.step),expected))return null;
  const facts={};let last=0;
  for(const {step,ms,facts:v} of doc.rows){
    if(!Number.isSafeInteger(ms)||ms<last||!v||typeof v!=='object'||v.error)return null;
    last=ms;facts[step]=v;
  }
  if(!same(facts.input,{sha256:original,probes})||
     !same(facts.closed,{bound:true,pendingCount:0,refused:0,documents:0}))return null;
  return facts;
}

const vector=(v,n)=>Array.isArray(v)&&v.length===n&&v.every(Number.isFinite);
const near=(a,b,tolerance)=>Math.abs(a-b)<=tolerance;
export function validGesture(f,label,from,to){
  const cmd=f[label+'-gesture'],events=f[label+'-events'];
  if(!same(cmd.from,from)||!same(cmd.to,to)||events.pointercancel)return false;
  for(const [event,expected,image] of [[events.pointerdown,cmd.cssStart,from],[events.pointerup,cmd.cssEnd,to]]){
    if(event.source!=='mouse'||event.trusted!==true||!vector(expected,2)||!vector(event.css,2)||
       !vector(event.overlay,4)||!event.css.every((v,i)=>near(v,expected[i],1.001)))return false;
    const [x,y,w,h]=event.overlay;
    if(w<=0||h<=0)return false;
    if(Array.isArray(image)&&(!near(x+w*image[0]/1000,expected[0],.1)||
       !near(y+h*image[1]/1000,expected[1],.1)))return false;
  }
  const [x,y,w,h]=f[label].coordinates;
  return [x,y,w,h].every(Number.isSafeInteger)&&x>=0&&y>=0&&w>0&&h>0&&x+w<=1000&&y+h<=1000;
}

export function validDocument(v,points,zones=[],pixels=1000000){
  const contains=(box,x,y)=>x>=box[0]&&x<box[2]&&y>=box[1]&&y<box[3];
  const acquired=zones.filter(z=>z.kind==='acquisition'),excluded=zones.filter(z=>z.kind==='exclusion');
  const mask=points.map(([x,y])=>(!acquired.length||acquired.some(z=>contains(z.box,x,y)))&&
      !excluded.some(z=>contains(z.box,x,y)));
  return v.bound===true&&v.enabled===!!zones.length&&v.count===zones.length&&v.pixels===pixels&&
    v.mode===(acquired.length?'selected':'whole')&&same(v.mask,mask)&&same(v.zones,zones)&&
    /^[a-f0-9]{64}$/.test(v.sourceFingerprint)&&Number.isSafeInteger(v.revision)&&v.revision>=0;
}

export function verifyRegionsHandles(doc){
  try{
    const f=readZones(doc,'regions-handles',probes,
      'exclusion-draft drawn-gesture drawn-events drawn placed-request placed select '+
      'moved-gesture moved-events moved resized-gesture resized-events resized before-resize after-resize '+
      'upper-left-gesture upper-left-events upper-left committed reopen-draft discarded-gesture discarded-events '+
      'discarded cancelled');
    if(!f||!validDocument(f.original,probes))return false;
    for(const args of [['drawn',[150,160],[390,420]],['moved',[270,290],[450,440]],
      ['resized','se',[720,740]],['upper-left','nw',[260,240]],['discarded',[65,50],[190,140]]])
      if(!validGesture(f,...args))return false;
    const exact=[150,160,240,260];
    if(!['placed-request','placed','select'].every(k=>same(f[k].coordinates,exact))||
       f['exclusion-draft'].tool!=='exclusion'||f.drawn.excluded!==1||f.select.tool!=='select')return false;
    for(const k of ['moved','resized','before-resize','after-resize','upper-left']){
      const step=f[k];
      if(step.tool!=='select'||step.handles!==8||step.selected!==1||step.excluded!==1||
         step.error!==false||step.undo!==true||step.redo!==(k==='before-resize'))return false;
    }
    const [mx,my,mw,mh]=f.moved.coordinates,[rx,ry,rw,rh]=f.resized.coordinates;
    const [x,y,w,h]=f['upper-left'].coordinates;
    // At this viewport one CSS pixel can represent two image pixels.
    if(!near(mx,330,2)||!near(my,310,2)||mw!==240||mh!==260||rx!==mx||ry!==my||
       !near(rx+rw,720,2)||!near(ry+rh,740,2)||!near(x,260,2)||!near(y,240,2)||
       x+w!==rx+rw||y+h!==ry+rh||!same(f['before-resize'].coordinates,f.moved.coordinates)||
       !same(f['after-resize'].coordinates,f.resized.coordinates))return false;
    const zones=[{kind:'exclusion',enabled:true,box:[x,y,x+w,y+h]}];
    return validDocument(f.committed,probes,zones,1000000-w*h)&&
      f.committed.sourceFingerprint!==f.original.sourceFingerprint&&f.committed.revision>f.original.revision&&
      f['reopen-draft'].excluded===1&&f.discarded.excluded===2&&same(f.cancelled,f.committed);
  }catch{return false;}
}
