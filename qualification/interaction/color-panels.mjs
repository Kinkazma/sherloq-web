// UI only. Reuse the three-component portable JPEG, with neutral chroma.
// No reading or copying pixels, capture, export or access to the point table.
import {settledReading,reading,finishPending} from './sampling.mjs';
import {startOperation,chooseOperation} from './open-ui.mjs';
const scenario='color-panels',schema='sherloq.color-panels/1';
const digest='988caec6008e07951122ba27682129b5bc9f596b3efd506fede02116be92e3ad';
const local=/^http:\/\/127\.0\.0\.1:\d+\/lab\/(?:\?sherloqSession=[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})?$/;
const button=id=>'button.tool-open[data-tool-id="'+id+'"]';
const shadow='#workspace-desk > .document-window.selected > .panel-host ';
const close='css:light=#workspace-tabs .document-tab.selected .tab-close';
const groups=[
  ['plots',[['red','x',0],['green','y',1],['blue','z',2],['plane','kind','2d'],['volume','kind','3d']]],
  ['space',[['cmyk','space','cmyk'],['black','channel',3],['hsv','space','hsv']]],
  ['stats',[['average','mode','avg'],['ties','inclusive'],['maximum','mode','max']]]
];

// Standalone function serialized by Playwright. Keep the File, raw report
// identifiers and transient DOM objects inside the isolated page.
async function install({digest,origin},doubles){
  const ws=globalThis.labWorkspace,docs=ws?.state?.documents;
  const local=()=>self===top&&location.href===origin&&globalThis.labWorkspace===ws&&ws?.state?.documents===docs;
  if(!local()||docs?.size!==0||ws.state.language!=='fr'||ws.state.layout!=='tabs')return {reason:'workspace'};
  const {makeInputs,hashFile}=doubles??await import('./browser/inputs.mjs');
  const input=await makeInputs({fixture:'jpeg-edit',sizeMP:1,portableControl:true,jpegComponents:3});
  const [file]=input.files;
  if(input.files.length!==1||file?.type!=='image/jpeg'||input.hashes[0]!==digest||
    await hashFile(file)!==digest)return {reason:'fixture'};
  const seen=new Map();
  let original,publisher,published=false;
  const shown=el=>!!el&&!el.hidden&&el.getClientRects().length>0&&getComputedStyle(el).visibility==='visible'&&
    (!el.checkVisibility||el.checkVisibility());
  const current=r=>!!r&&r.id===ws.state.active&&shown(r.element)&&
    r.tab?.querySelector('[role="tab"]')?.getAttribute('aria-selected')==='true';
  const owner=r=>!!r&&r.controller?.input()?.file===file;
  const bound=r=>{
    const ref=r?.controller?.input();
    return ref?.file===file&&ref.hash===digest&&ref.source?.width===1000&&ref.source?.height===1000;
  };
  const n=value=>Number.isSafeInteger(value)&&value>=0&&value<=1000000?value:-1;
  const bool=value=>typeof value==='boolean'?value:null;
  const one=(value,options)=>options.includes(value)?value:null;
  const space=value=>one(value,['rgb','cmyk','gray','hsv','hls','ycrcb','xyz','lab','luv']);
  const mode=value=>one(value,['min','avg','max']);
  const axis=value=>one(value,['Red','Green','Blue','Hue','Saturation','Value']);
  const label=value=>one(value,['Rouge','Vert','Bleu','Cyan','Magenta','Jaune','Noir','Teinte','Saturation','Valeur']);
  function identity(report){
    const id=report?.id;
    if(typeof id!=='string'||!id||id.length>256)return 0;
    if(!seen.has(id)&&seen.size<32)seen.set(id,seen.size+1);
    return seen.get(id)??0;
  }
  function detail(id,root,params,info){
    const field=key=>root.getElementById('tool-param-'+key);
    const available=(...names)=>names.every(name=>shown(field(name))&&field(name).disabled===false);
    const value=key=>{
      const raw=field(key)?.value;
      if(typeof raw==='string'&&raw.length<=24)try{return JSON.parse(raw)}catch{}
      return null;
    };
    if(id==='colors.plots'){
      const body=root.getElementById('tool-results'),native=body?.querySelector('.plot-view .scatter-native');
      const text=native?.querySelector('.scatter-label')?.textContent;
      const axes=typeof text==='string'&&text.length<=100?text.split(' × ').slice(0,4).map(axis):[];
      return {controls:available('x','y','z','kind'),kind:one(value('kind'),['2d','3d']),
        axes:['x','y','z'].map(k=>n(value(k))),labels:axes,visible:shown(native),
        canvas:shown(native?.querySelector('canvas.scatter-canvas')),draft:!!body?.querySelector('.scatter-draft')};
    }
    if(id==='colors.space'){
      const opts=field('channel')?.options;
      return {controls:available('space','channel'),space:space(value('space')),channel:n(value('channel')),
        count:n(opts?.length),labels:Array.from({length:Math.min(4,opts?.length??0)},(_,i)=>label(opts[i]?.textContent)),
        reportedSpace:space(params?.space),reportedChannel:n(params?.channel),result:info?.hasResult===true};
    }
    return {controls:available('mode','inclusive'),mode:mode(value('mode')),inclusive:bool(field('inclusive')?.checked),
      count:n(field('mode')?.options?.length),reportedMode:mode(params?.mode),
      reportedInclusive:bool(params?.inclusive),result:info?.hasResult===true};
  }
  function activity(r,info){
    const ctrl=r?.controller;
    const busy=!!(ctrl?.busy||info?.busy||info?.sherloqScheduling?.active||info?.sherloqScheduling?.pending);
    const stopped=r?.error||/^(erreur\b|annul|échec|analyse suspendue)|cliquez sur calculer/i.test(info?.status??'');
    const preparing=!!(ctrl?.importing||ctrl?.previewPreparationBusy||!stopped&&(r?.loading||info?.previewPending));
    return {busy,preparing,pending:!r?.closed&&(busy||preparing),progress:info?.progress};
  }
  function safe(id){
    if(!local()||!original||docs.get('original')!==original||!owner(original))return false;
    if(!id)return docs.size===1&&current(original);
    const r=docs.get(id),info=r?.controller?.snapshot();
    return docs.size===2&&current(r)&&owner(r)&&!r.closed&&!activity(r,info).pending;
  }
  function arm(id,watch){
    publisher?.disconnect();
    published=false;
    if(!safe(id))return false;
    const target=docs.get(id)?.panel?.shadowRoot?.getElementById('provenance');
    if(watch&&target&&typeof MutationObserver==='function'){
      publisher=new MutationObserver(()=>{published=true;});
      publisher.observe(target,{childList:true,subtree:true,characterData:true});
    }
    return true;
  }
  function read({kind,id,last}){
    if(!local())return null;
    const src=docs.get('original'),r=docs.get(id),item=document.querySelector('#tool-tree button.tool-open[data-tool-id="'+id+'"]');
    const base={documents:n(docs.size),original:!!original&&src===original&&bound(src)};
    const reply=fields=>({values:{...base,...fields}});
    if(kind==='original'||kind==='closed'){
      if(src&&!src.closed&&!src.error&&(src.loading||src.controller?.importing))return {pending:true,preparing:true};
      return reply({active:current(src),ready:src?.loading===false,retained:!!r});
    }
    if(kind==='menu')return reply({open:item?.closest('details')?.open===true,visible:shown(item),
      enabled:item?.disabled===false,unique:document.querySelectorAll('#tool-tree button.tool-open[data-tool-id="'+id+'"]').length===1});
    const ctrl=r?.controller,info=ctrl?.snapshot(),root=r?.panel?.shadowRoot;
    const state=activity(r,info);
    if(state.pending)return state;
    const {busy}=state;
    if(!ctrl||!root)return reply({active:current(r),busy});
    let report;
    const text=root.getElementById('provenance')?.textContent;
    if(text&&text.length<=2097152)try{report=JSON.parse(text)}catch{}
    const index=identity(report);
    const stale=kind==='change'&&!published&&index===last;
    return reply({active:current(r),busy,selected:item?.classList.contains('active')===true,
      source:bound(r),operation:report?.operation===id,input:report?.provenance?.originalSha256===digest,
      success:report?.status==='ok'&&!report.error,report:index,reported:info?.hasReport===true,
      backend:one(report?.provenance?.backend,['cpu','webgpu','mixed'])??'unknown',
      detail:detail(id,root,report?.provenance?.params,info),...(stale?{stop:'unchanged'}:{})});
  }
  return {async open(){if(!local())return false;await ws.openImage(file);original=docs.get('original');return true;},
    ownedPanel:()=>local()&&owner(docs.get(ws.state.active))?docs.get(ws.state.active):null,
    read,arm,safe,dispose(){publisher?.disconnect();seen.clear();original=null;}};
}

export async function colorPanels(page,progress=async()=>{},{recordOnly=false}={}){
  const doc={schema,scenario,status:'failed',reason:null,step:'original',facts:[]};
  const origin=page.url();
  if(!local.test(origin))return {...doc,status:'excluded',reason:'not-local'};
  let handle,reason='setup',last=0;
  const ensure=(ok,code)=>{if(!ok){reason=code;throw Error()}};
  const guard=()=>ensure(!page.isClosed?.()&&page.url()===origin,'address');
  async function push(step,values){
    doc.facts.push({step,values});
    reason='progress';
    await progress(step,values);
  }
  async function observe(kind,id){
    guard();reason='observe';
    const out=await settledReading(handle,{kind,id,last});
    ensure(out,'address');
    await push(doc.step,out);
    if(out.report)last=out.report;
    return out;
  }
  async function command(selector,value){
    guard();
    const click=value===undefined;
    reason=click?'click':'choice';
    const widget=page.locator(selector);
    if(click)await startOperation(widget,4500);
    else await chooseOperation(widget,JSON.stringify(value),4500);
  }
  const safe=id=>handle.evaluate((reader,key)=>reader.safe(key),id);
  try{
    handle=await page.evaluateHandle(install,{digest,origin});
    const issue=await handle.evaluate(reader=>reader.reason??null);
    if(issue)return Object.assign(doc,{status:'excluded',reason:issue});
    reason='input';
    ensure(await handle.evaluate(reader=>reader.open()),'address');
    await observe('original');
    for(const [key,changes] of groups){
      const id='colors.'+key;
      last=0;
      doc.step=key+'-menu';guard();
      ensure(await safe(),'source');
      try{
        reason='group';
        const summary='css:light=#tool-tree details:not([open]):has('+button(id)+') > summary';
        if(await page.locator(summary).count())await command(summary);
        const menu=await observe('menu',id);
        ensure(menu.unique&&menu.enabled,'menu');
        doc.step=key+'-open';
        await command('css:light=#tool-tree '+button(id));
        await observe('panel',id);
        for(const [suffix,control,value] of changes){
          doc.step=key+'-'+suffix;guard();
          const watch=key!=='plots';
          reason='ownership';
          ensure(await handle.evaluate((s,args)=>s.arm(args.id,args.watch),{id,watch}),'ownership');
          await command(shadow+(value===undefined?'input':'select')+'#tool-param-'+control,value);
          await observe(watch?'change':'view',id);
        }
      }catch{
        if(['address','progress','source','ownership'].includes(reason))throw Error();
        doc.reason??=reason;
        await push(doc.step+'-interrupted',{interrupted:true,reason});
      }
      // Never close the original or confirm cancellation of a pending job.
      guard();reason='ownership';
      if(await safe())continue;
      await settledReading(handle,{kind:'panel',id});
      ensure(await safe(id),'ownership');
      doc.step=key+'-close';
      await command(close);
      await observe('closed',id);
      ensure(await safe(),'source');
    }
    if(!doc.reason){
      doc.status='passed';
      if(!recordOnly&&!verifyColorPanels(doc)){doc.status='failed';doc.reason='observations';}
    }
  }catch{doc.reason??=reason;}
  finally{
    if(handle){
      await finishPending(handle,doc);
      try{await handle.evaluate(s=>s.dispose?.())}catch{doc.status='failed';doc.reason??='release';}
      try{await handle.dispose()}catch{doc.status='failed';doc.reason??='dispose';}
    }
  }
  return doc;
}

// Receiver only. Check both the control state and an independent surface:
// the plot legend, or the effective parameters written in the new report.
function same(actual,expected){
  if(actual===expected)return true;
  return !!actual&&!!expected&&typeof actual==='object'&&typeof expected==='object'&&
    Array.isArray(actual)===Array.isArray(expected)&&Object.keys(actual).length===Object.keys(expected).length&&
    Object.keys(expected).every(k=>Object.hasOwn(actual,k)&&same(actual[k],expected[k]));
}
function plot(axes,labels,kind='3d'){
  return {controls:true,kind,axes,labels,visible:true,canvas:true,draft:false};
}
function conversion(space,channel,labels){
  return {controls:true,space,channel,count:labels.length,labels,reportedSpace:space,reportedChannel:channel,result:true};
}
function stats(mode,inclusive){
  return {controls:true,mode,inclusive,count:3,reportedMode:mode,reportedInclusive:inclusive,result:true};
}
const cmyk=['Cyan','Magenta','Jaune','Noir'];
const expected={
  plots:[plot([3,4,5],['Hue','Saturation','Value']),plot([0,4,5],['Red','Saturation','Value']),
    plot([0,1,5],['Red','Green','Value']),plot([0,1,2],['Red','Green','Blue']),
    plot([0,1,2],['Red','Green'],'2d'),plot([0,1,2],['Red','Green','Blue'])],
  space:[conversion('rgb',0,['Rouge','Vert','Bleu']),conversion('cmyk',0,cmyk),
    conversion('cmyk',3,cmyk),conversion('hsv',0,['Teinte','Saturation','Valeur'])],
  stats:[stats('min',false),stats('avg',false),stats('avg',true),stats('max',true)]
};
export function verifyColorPanels(doc){
  try{
    if(!Array.isArray(doc?.facts)||doc.facts.length!==21)return false;
    const source={documents:1,original:true,active:true,ready:true,retained:false};
    const menu={documents:1,original:true,open:true,visible:true,enabled:true,unique:true};
    const reports=new Set(),facts=[{step:'original',values:source}];
    for(const [key,changes] of groups){
      facts.push({step:key+'-menu',values:menu});
      let last;
      for(const [i,detail] of expected[key].entries()){
        const {report,backend}=doc.facts[facts.length].values;
        if(!Number.isSafeInteger(report)||report<1||report>32||!['cpu','webgpu','mixed','unknown'].includes(backend))
          return false;
        if(key==='plots'&&i>0?report!==last:reports.has(report))return false;
        reports.add(report);last=report;
        facts.push({step:key+'-'+(i?changes[i-1][0]:'open'),values:{documents:2,original:true,
          active:true,busy:false,selected:true,source:true,operation:true,input:true,success:true,
          report,reported:true,backend,detail}});
      }
      facts.push({step:key+'-close',values:source});
    }
    const stripped=doc.facts.map(item=>({...item,values:reading(item.values)}));
    return same({...doc,facts:stripped},{schema,scenario,status:'passed',reason:null,step:'stats-close',facts});
  }catch{return false;}
}
