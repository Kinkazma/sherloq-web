// One portable JPEG and one PCA. Only the receiver interprets the measurements.
import {settledReading,reading,finishPending} from './sampling.mjs';
import {startOperation} from './open-ui.mjs';

const scenario='pca-layout',schema='sherloq.pca-layout/1';
const digest='988caec6008e07951122ba27682129b5bc9f596b3efd506fede02116be92e3ad';
const local=/^http:\/\/127\.0\.0\.1:\d+\/lab\/(?:\?sherloqSession=[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})?$/;
const viewport={width:1024,height:1080},delta=48;
const host='#workspace-desk > .document-window.selected > .panel-host ';
const moves=[
  ['open','cloud'],['drag-open','down'],['reset-open','Home'],['closed','tools'],
  ['drag-closed','left'],['kept','tools'],['keyboard','ArrowLeft'],['auto','Home'],['flat','cloud']
];

// Serialized into the isolated /lab/ page. Never return pixels, plot points,
// raw reports, local identifiers or arbitrary text from a workspace.
async function install({origin,digest},doubles){
  const ws=globalThis.labWorkspace,docs=ws?.state?.documents,id='colors.pca';
  const local=()=>self===top&&location.href===origin&&globalThis.labWorkspace===ws&&ws?.state?.documents===docs;
  if(!local()||docs?.size!==0||ws.state.language!=='fr'||ws.state.layout!=='tabs')return {reason:'workspace'};
  const {makeInputs}=doubles??await import('./browser/inputs.mjs');
  const input=await makeInputs({fixture:'jpeg-edit',sizeMP:1,portableControl:true,jpegComponents:3});
  const [file]=input.files;
  if(input.files.length!==1||file?.type!=='image/jpeg'||input.hashes[0]!==digest)return {reason:'fixture'};
  let original,panel,reportId;
  const shown=el=>!!el?.isConnected&&!el.hidden&&el.getClientRects().length>0&&
    getComputedStyle(el).visibility==='visible'&&(!el.checkVisibility||el.checkVisibility({checkOpacity:true}));
  const ownedPanel=()=>{
    const r=local()&&docs.get(ws.state.active);
    return r&&r.controller?.input()?.file===file?r:null;
  };
  const bound=r=>{
    const ref=r?.controller?.input();
    return ref?.file===file&&ref.hash===digest&&ref.source?.width===1000&&ref.source?.height===1000;
  };
  function activity(r){
    const ctrl=r?.controller,s=ctrl?.snapshot?.();
    const busy=!!(ctrl?.busy||s?.busy||s?.sherloqScheduling?.active||s?.sherloqScheduling?.pending);
    const stopped=r?.error||/^(erreur\b|annul|échec|analyse suspendue)|cliquez sur calculer/i.test(s?.status??'');
    const preparing=!!(ctrl?.importing||ctrl?.previewPreparationBusy||!stopped&&(r?.loading||s?.previewPending));
    return {pending:!r?.closed&&(busy||preparing),busy,preparing,progress:s?.progress};
  }
  function safe(r){
    return !!r&&ownedPanel()===r&&docs.get('original')===original&&docs.size===(r===original?1:2)&&
      (r===original||docs.get(id)===r)&&!r.closed&&shown(r.element)&&!activity(r).pending;
  }
  const rect=el=>{
    if(!shown(el))return null;
    const b=el.getBoundingClientRect();
    return [b.x,b.y,b.width,b.height].map(n=>Math.round(n*100)/100);
  };
  function read({kind}){
    if(!local())return null;
    const r=docs.get(kind==='original'?'original':id),work=activity(r);
    if(work.pending)return work;
    if(kind==='original')return {values:{active:safe(original),input:bound(original)}};
    const root=r?.panel?.shadowRoot,info=r?.controller?.snapshot?.();
    const text=root?.getElementById('provenance')?.textContent;
    let report;
    if(text&&text.length<=2097152)try{report=JSON.parse(text)}catch{}
    if(kind==='result'&&typeof report?.id==='string'&&report.id.length>0&&report.id.length<=256)reportId=report.id;
    const panelRoot=root?.querySelector('.pca-cloud-panel');
    const pressed=root?.querySelector('[data-pca-cloud="toggle"]')?.getAttribute('aria-pressed');
    const values={active:safe(panel),input:bound(panel)&&report?.provenance?.originalSha256===digest,
      result:info?.hasResult===true&&info.hasReport===true&&report?.operation===id&&report.status==='ok'&&!report.error,
      same:!!reportId&&reportId===report?.id,pressed:pressed==='true'?true:pressed==='false'?false:null,cloud:!!panelRoot};
    if(!panelRoot)return {values};
    const find=key=>panelRoot.querySelector('.'+key),bar=find('pca-cloud-controls'),sep=find('pca-splitter');
    const layout=panelRoot.dataset.layout,axis=sep?.getAttribute('aria-orientation');
    const canvas=el=>shown(el)&&el.width>0&&el.height>0&&el.clientWidth>0&&el.clientHeight>0;
    const px=sep?.getAttribute('aria-valuenow');
    return {values:{...values,layout:['stacked','side'].includes(layout)?layout:null,
      axis:['horizontal','vertical'].includes(axis)?axis:null,split:/^\d{1,5}$/.test(px)?Number(px):null,
      tools:rect(document.getElementById('toolbox'))?.[2]??0,root:rect(panelRoot),stage:rect(find('scatter-stage')),
      photo:rect(find('pca-image-pane')),separator:rect(sep),controls:shown(bar)&&bar.scrollWidth<=bar.clientWidth+1,
      surfaces:canvas(find('scatter-canvas'))&&canvas(find('pca-raster-canvas'))}};
  }
  return {ownedPanel,read,safe:()=>safe(panel),
    async open(){
      if(!local()||docs.size)return false;
      await ws.openImage(file);original=docs.get('original');return true;
    },
    async analyze(){
      if(!safe(original))return false;
      await ws.openTool(id);panel=docs.get(id);return true;
    },
    async close(){
      if(!safe(panel))return null;
      const {pending,refused}=await ws.closeAll();
      return {pending,refused,documents:docs.size};
    }};
}

async function gesture(page,action){
  if(action==='cloud')return startOperation(page.locator(host+'[data-pca-cloud="toggle"]'));
  if(action==='tools')return startOperation(page.locator('css:light=#workspace-app > header #toggle-tools'));
  const sep=page.locator(host+'.pca-splitter');
  if(action==='Home'||action==='ArrowLeft')return sep.press(action);
  const box=await sep.boundingBox();
  if(!box)throw Error('Missing splitter');
  const x=box.x+box.width/2,y=box.y+box.height/2;
  await page.mouse.move(x,y);
  await page.mouse.down();
  try{await page.mouse.move(x-(action==='left'?delta:0),y+(action==='down'?delta:0),{steps:4});}
  finally{await page.mouse.up();}
}

export async function pcaLayout(page,progress=async()=>{}){
  const doc={schema,scenario,status:'failed',reason:null,step:'original',facts:[]};
  const origin=page.url();
  if(!local.test(origin))return {...doc,status:'excluded',reason:'not-local'};
  let handle,reason='setup';
  const requireLocal=ok=>{if(!ok||page.url()!==origin||page.isClosed?.()){reason='ownership';throw Error();}};
  async function observe(){
    reason='observe';
    await page.evaluate(async()=>{
      // The toolbar wraps the opacity slider after insertion. Let the layout
      // observer and a following paint complete before reading CSS pixels.
      for(let i=0;i<3;i++)await new Promise(r=>requestAnimationFrame(r));
    });
    const step=doc.step;
    const values=step==='finish'?await handle.evaluate(s=>s.close()):
      await settledReading(handle,{kind:step,id:step==='original'?'original':'colors.pca'});
    requireLocal(values);
    doc.facts.push({step,values});
    reason='progress';await progress(step,values);
  }
  try{
    await page.setViewportSize(viewport);
    handle=await page.evaluateHandle(install,{origin,digest});
    const issue=await handle.evaluate(s=>s.reason??null);
    if(issue)return Object.assign(doc,{status:'excluded',reason:issue});
    reason='input';requireLocal(await handle.evaluate(s=>s.open()));await observe();
    doc.step='result';reason='analysis';requireLocal(await handle.evaluate(s=>s.analyze()));await observe();
    for(const [step,action] of moves){
      doc.step=step;reason='ownership';requireLocal(await handle.evaluate(s=>s.safe()));
      reason='gesture';await gesture(page,action);await observe();
    }
    doc.step='finish';await observe();doc.status='finished';
  }catch{doc.reason=reason;}
  finally{
    await finishPending(handle,doc);
    if(handle)try{await handle.dispose();}catch{doc.status='failed';doc.reason??='dispose';}
  }
  return doc;
}

// Receiver only. Geometry describes the two panes, not the sampled pixels.
const exact=(v,expected)=>!!v&&Object.keys(v).length===Object.keys(expected).length&&
  Object.entries(expected).every(([k,w])=>Object.hasOwn(v,k)&&(typeof w==='function'?w(v[k]):v[k]===w));
const near=(a,b)=>Math.abs(a-b)<=1;
const size=n=>Number.isFinite(n)&&n>=0&&n<=1080;
const box=r=>Array.isArray(r)&&r.length===4&&r.every(size)&&r[2]>0&&r[3]>0;
const base={active:true,input:true,result:true,same:true};
function split(v,stacked,tools){
  if(!exact(v,{...base,pressed:true,cloud:true,layout:stacked?'stacked':'side',
    axis:stacked?'horizontal':'vertical',split:size,tools:tools?n=>size(n)&&n>0:0,root:box,
    stage:box,photo:box,separator:box,controls:true,surfaces:true}))return false;
  const [x,y,w,h]=v.root,[sx,sy,sw,sh]=v.stage,[a,b,c,d]=v.separator,[px,py,pw,ph]=v.photo;
  if(!near(x,v.tools)||!near(x+w,viewport.width)||y+h>viewport.height+1||
    Math.min(sw,sh)<240||sy<y||sy+sh>y+h+1)return false;
  if(stacked)return near(sx,x)&&near(sw,w)&&sy+sh<=b+1&&near(a,x)&&near(c,w)&&near(d,6)&&
    near(b-y,v.split)&&near(px,x)&&near(py,b+d)&&near(pw,w)&&near(py+ph,y+h);
  return near(sx,a+c)&&near(sw,v.split)&&near(sx+sw,x+w)&&near(b,y)&&near(c,6)&&near(d,h)&&
    near(px,x)&&near(py,y)&&near(px+pw,a)&&near(ph,h);
}

export function verifyPcaLayout(doc){
  try{
    const steps=['original','result',...moves.map(m=>m[0]),'finish'];
    if(!exact(doc,{schema,scenario,status:s=>['passed','finished'].includes(s),reason:null,step:'finish',
      facts:f=>Array.isArray(f)&&f.length===steps.length&&f.every((p,i)=>exact(p,{step:steps[i],
        values:v=>v&&typeof v==='object'&&!Array.isArray(v)}))}))return false;
    const [input,result,open,down,reset,closed,left,kept,key,auto,flat,end]=doc.facts.map(p=>reading(p.values));
    const off={...base,cloud:false,pressed:false};
    if(!exact(input,{active:true,input:true})||!exact(result,off)||!exact(flat,off)||
      !exact(end,{pending:0,refused:0,documents:0}))return false;
    if(![open,down,reset,auto].every(v=>split(v,true,true))||![closed,left].every(v=>split(v,false,false))||
      ![kept,key].every(v=>split(v,false,true)))return false;
    return near(down.split-open.split,delta)&&near(reset.split,open.split)&&near(auto.split,open.split)&&
      near(left.split-closed.split,delta)&&near(kept.split,left.split)&&near(key.split-kept.split,key.root[2]*.05)&&
      [down,reset,kept,key,auto].every(v=>near(v.tools,open.tools))&&
      open.photo[3]>open.root[2]-246&&closed.photo[2]>closed.root[3]-246;
  }catch{return false;}
}
