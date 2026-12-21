// Measure one synthetic source in seven real panels. Playwright runs on the
// host. A busy controller is never closed on a timer.
import {settledReading,reading,finishPending} from './sampling.mjs';
import {startOperation,chooseOperation} from './open-ui.mjs';
const schema='sherloq.file-panels/1',scenario='file-panels';
const digest='8759524e88170afb7fa30d0ffd587d2ae9fda136bd836088202ca066e31f66e4';
const panels=[
  ['digest','file.digest'],['hex','file.hex'],['structure','metadata.structure'],
  ['exif','metadata.exiftool'],['location','metadata.location'],
  ['thumbnail','metadata.thumbnail'],['c2pa','metadata.c2pa']
];
const local=/^http:\/\/127\.0\.0\.1:\d+\/lab\/(?:\?sherloqSession=[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})?$/;
const button=id=>'button.tool-open[data-tool-id="'+id+'"]';
const tab='#workspace-tabs .document-tab:not(.selected) .tab-label';
const close='#workspace-tabs .document-tab.selected .tab-close';
const shadow='#workspace-desk > .document-window.selected > .panel-host ';

// No model access, image readback, export or link activation. Emit bounded
// facts from the DOM and report. Never send text, coordinates or product IDs.
async function install({digest},doubles){
  const ws=globalThis.labWorkspace,docs=ws?.state?.documents,here=location.href;
  const local=()=>self===top&&location.href===here&&globalThis.labWorkspace===ws&&ws?.state?.documents===docs;
  if(!/^http:\/\/127\.0\.0\.1:\d+\/lab\/(?:\?sherloqSession=[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})?$/.test(here)||
    !local()||docs?.size!==0||ws.state.language!=='fr'||ws.state.layout!=='tabs')return {reason:'workspace'};
  const {makeInputs,hashFile}=doubles??await import('./browser/inputs.mjs');
  const input=await makeInputs({fixture:'exif-jpeg',sizeMP:1,portableControl:true});
  const [file]=input.files;
  if(input.files.length!==1||file.type!=='image/jpeg'||file.size<512||file.size>65536||
    input.hashes[0]!==digest||await hashFile(file)!==digest)return {reason:'fixture'};
  const bytes=new Uint8Array(await file.arrayBuffer());
  const shown=node=>!!node&&!node.hidden&&node.getClientRects().length>0&&
    getComputedStyle(node).visibility==='visible'&&(!node.checkVisibility||node.checkVisibility());
  const numeric=n=>Number.isSafeInteger(n)&&n>=0&&n<=1000000?n:-1;
  const row=(root,key)=>{
    const rows=[...root?.querySelectorAll(':scope > table')??[]].flatMap(t=>[...t.rows])
      .filter(r=>r.cells[0]?.textContent===key);
    return rows.length===1?rows[0].cells[1]:null;
  };
  const cell=(root,key)=>row(root,key)?.textContent?.trim()??'';
  const int=(root,key)=>{
    const value=cell(root,key);
    return /^\d{1,7}$/.test(value)?numeric(+value):-1;
  };
  const gps=root=>cell(root,'latitude')==='12.5'&&cell(root,'longitude')==='34.25';
  const name=id=>'#tool-tree button.tool-open[data-tool-id="'+id+'"]';
  const current=record=>!!record&&ws.state.active===record.id&&shown(record.element)&&
    record.tab?.querySelector('[role="tab"]')?.getAttribute('aria-selected')==='true';
  const bound=record=>{
    const ref=record?.controller?.input();
    return ref?.file===file&&ref?.hash===digest&&ref?.source?.width===1000&&ref?.source?.height===1000;
  };
  const reports=new Map();
  let original;
  function identity(report){
    if(typeof report?.id!=='string'||!report.id||report.id.length>256)return 0;
    if(!reports.has(report.id)&&reports.size<32)reports.set(report.id,reports.size+1);
    return reports.get(report.id)??0;
  }
  function details(id,root,body,report){
    const params=report?.provenance?.params;
    const field=key=>root.getElementById('tool-param-'+key);
    if(id==='file.digest'){
      const panel=body.querySelector('.file-digest-panel'),info=panel?.querySelector('details');
      const code=cell(panel,'SHA2-256');
      return {table:shown(panel),hash:code.toLowerCase()===digest,
        info:info?.open===true,bytes:int(info,'Taille (octets)')===file.size,
        mime:cell(info,'Type déclaré')===file.type,
        control:shown(field('imageHashes')),chosen:field('imageHashes')?.checked===true,
        requested:typeof params?.imageHashes==='boolean'?params.imageHashes:null,
        perceptual:panel?.querySelectorAll(':scope > table').length===2};
    }
    if(id==='file.hex'){
      const nodes=body.querySelectorAll('.hex-table input[data-offset]'),first=nodes[0];
      const offset=first?numeric(Number(first.dataset.offset)):-1;
      let mismatches=0;
      for(let i=0;i<Math.min(nodes.length,512);i++){
        const entry=nodes[i],at=offset+i;
        if(Number(entry.dataset.offset)!==at||at<0||at>=bytes.length||
          entry.value!==bytes[at].toString(16).padStart(2,'0'))mismatches++;
      }
      const buttons=body.querySelectorAll(':scope > .row > button');
      return {offset,length:numeric(nodes.length),mismatches:numeric(mismatches),
        control:numeric(Number(field('offset')?.value)),reported:numeric(params?.offset),
        pageSize:numeric(params?.length),previous:buttons[0]?.disabled===false,next:buttons[1]?.disabled===false,
        previousLabel:buttons[0]?.textContent==='← Page précédente',nextLabel:buttons[1]?.textContent==='Page suivante →'};
    }
    if(id==='metadata.structure'){
      const frame=body.querySelector('iframe[title="Structure du fichier"]');
      const source=frame?.getAttribute('srcdoc')??'';
      const text=source.length<=2097152?source:'';
      // Do not access frame.contentDocument or evaluate any fragment.
      return {frame:shown(frame),sandbox:frame?.getAttribute('sandbox')==='',noSrc:!frame?.hasAttribute('src'),
        restricted:text.startsWith('<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'">'),
        entries:numeric(text.match(/<div id=p\d+ class=tt>/g)?.length??0),
        app1:text.includes('APP1'),orientation:text.includes('Orientation'),
        gps:text.includes('GPSLatitude')&&text.includes('GPSLongitude')};
    }
    if(id==='metadata.exiftool'||id==='metadata.location'){
      const coordinates=row(body,'coordinates'),metadata=row(body,'metadata');
      const values={table:shown(body),gps:gps(coordinates),mapLinks:numeric(body.querySelectorAll('a[href]').length)};
      if(id==='metadata.location')return values;
      const mode=field('mode'),valid=v=>['dump','location','headers','thumbnail'].includes(v)?v:null;
      const reported=valid(params?.mode);
      return {...values,control:shown(mode),choices:numeric(mode?.options?.length),
        chosen:valid(mode?.value?.replace(/^"([^"]+)"$/,'$1')),reported,
        composite:cell(metadata,'Composite:GPSLatitude')==='12.5'&&cell(metadata,'Composite:GPSLongitude')==='34.25',
        frame:!!body.querySelector('iframe')};
    }
    if(id==='metadata.thumbnail'){
      const embedded=row(body,'embedded'),layers=root.getElementById('tool-layer');
      const extract=[...root.querySelectorAll('.tool-exports button')].filter(b=>b.textContent==='Extraire la miniature originale');
      return {available:cell(body,'available')==='true',width:int(embedded,'width'),height:int(embedded,'height'),
        extraction:numeric(extract.length),enabled:extract[0]?.disabled===false,exposed:shown(extract[0]),
        layers:numeric(layers?.options?.length),selector:shown(layers),measurements:shown(body)};
    }
    const anchors=root.querySelector('.tool-attachments textarea');
    return {table:shown(body),control:shown(anchors),empty:anchors?.value==='',editable:anchors?.disabled===false,
      absent:cell(body,'manifest')==='absent',integrityUnknown:cell(body,'integrity')==='unknown',
      signatureUnknown:cell(body,'signature')==='unknown',unconfigured:cell(body,'trust')==='not_configured'};
  }
  function read({kind,id,last}){
    if(!local())return null;
    const src=docs.get('original'),record=docs.get(id);
    const values={documents:numeric(docs.size),original:!!original&&original===src&&bound(src)};
    const reply=fields=>({values:{...values,...fields}});
    if(kind==='original'||kind==='closed'||kind==='away'){
      if(src&&!src.closed&&!src.error&&(src.loading||src.controller?.importing))return {pending:true,preparing:true};
      return reply({active:current(src),retained:!!record,ready:src?.loading===false});
    }
    const item=document.querySelector(name(id));
    if(kind==='menu')return reply({open:item?.closest('details')?.open===true,
      visible:shown(item),enabled:item?.disabled===false,unique:document.querySelectorAll(name(id)).length===1});
    const ctrl=record?.controller,info=ctrl?.snapshot(),root=record?.panel?.shadowRoot;
    const busy=!!(ctrl?.busy||info?.busy||info?.sherloqScheduling?.active||info?.sherloqScheduling?.pending);
    const stopped=record?.error||/^(erreur\b|annul|échec|analyse suspendue)|cliquez sur calculer/i.test(info?.status??'');
    const preparing=!!(ctrl?.importing||ctrl?.previewPreparationBusy||!stopped&&(record?.loading||info?.previewPending));
    if(!record?.closed&&(busy||preparing))return {pending:true,busy,preparing,progress:info?.progress};
    const text=root?.getElementById('provenance')?.textContent;
    let report;
    if(text&&text.length<=2097152)try{report=JSON.parse(text)}catch{}
    const number=identity(report),body=root?.getElementById('tool-results');
    const active=current(record);
    const reported=report?.provenance?.backend;
    const observation={active,busy,selected:item?.classList.contains('active')===true,
      source:bound(record),operation:report?.operation===id,input:report?.provenance?.originalSha256===digest,
      success:report?.status==='ok'&&!report.error,report:number,reported:info?.hasReport===true,
      backend:['cpu','webgpu','mixed'].includes(reported)?reported:'unknown'};
    if(!body||!report||stopped||kind==='change'&&last===number)
      observation.stop=stopped?'notice':!body||!report?'absent':'unchanged';
    if(!body||!report)return reply(observation);
    return reply({...observation,detail:details(id,root,body,report)});
  }
  return {async open(){await ws.openImage(file);original=docs.get('original')},
    ownedPanel:()=>local()&&bound(docs.get(ws.state.active))?docs.get(ws.state.active):null,
    read,dispose(){reports.clear();original=null}};
}

function sequence(key,id){
  const each=[['menu','menu'],['open','panel','css:light=#tool-tree '+button(id)]];
  if(key==='digest')each.push(
    ['info','keep',shadow+'.file-digest-panel > details > summary'],
    ['off','change',shadow+'#tool-param-imageHashes'],
    ['on','change',shadow+'#tool-param-imageHashes']);
  else if(key==='hex')each.push(
    ['next','change',shadow+'#tool-results > .row > button:last-child'],
    ['back','change',shadow+'#tool-results > .row > button:first-child']);
  else if(key==='exif')each.push(
    ['headers','change',shadow+'select#tool-param-mode','"headers"'],
    ['dump','change',shadow+'select#tool-param-mode','"dump"']);
  else each.push(['away','away','css:light='+tab],['return','keep','css:light='+tab]);
  each.push(['close','closed','css:light='+close]);
  return each.map(([suffix,kind,selector,value])=>({step:key+'-'+suffix,kind,id,selector,value}));
}

export async function filePanels(page,progress=async()=>{},{recordOnly=false}={}){
  const doc={schema,scenario,status:'failed',reason:null,step:'original',facts:[]};
  const here=page.url();
  if(!local.test(here))return {...doc,status:'excluded',reason:'not-local'};
  let handle,reason='setup',last=0;
  const requireSafe=(ok,code)=>{if(!ok){reason=code;throw Error()}};
  const guard=()=>{
    requireSafe(!page.isClosed?.()&&page.url()===here,'address');
  };
  async function measure({step,kind,id,selector,value}){
    doc.step=step;guard();
    if(kind==='menu'){
      reason='group';
      const closed=page.locator('css:light=#tool-tree details:not([open]):has('+button(id)+') > summary');
      if(await closed.count())await closed.click({timeout:4500});
    }else if(selector){
      const widget=page.locator(selector);
      reason=value?'choice':'click';
      if(value)await chooseOperation(widget,value,5500);
      else await startOperation(widget,5500);
    }
    reason='observe';
    const values=await settledReading(handle,{kind,id,last});
    requireSafe(values,'address');
    doc.facts.push({step,values});
    reason='progress';
    await progress(step,values);
    if(values.report)last=values.report;
    return values;
  }
  try{
    handle=await page.evaluateHandle(install,{digest});
    const issue=await handle.evaluate(s=>s.reason??null);
    if(issue)return Object.assign(doc,{status:'excluded',reason:issue});
    reason='input';
    await handle.evaluate(s=>s.open());
    const source=await measure({step:'original',kind:'original'});
    requireSafe(source.original&&source.documents===1,'source');
    for(const [key,id] of panels){
      last=0;
      const plan=sequence(key,id);
      // One unavailable secondary command must not hide independent panels.
      try{
        for(const action of plan.slice(0,-1)){
          const data=await measure(action);
          requireSafe(data.original,'source');
          if(action.kind==='menu')requireSafe(data.unique&&data.enabled,'menu');
          else if(action.kind==='away')requireSafe(data.documents===2&&data.active&&data.retained,'tabs');
          else requireSafe(data.documents===2&&data.active&&data.source&&!data.busy,'ownership');
        }
      }catch{
        if(['address','progress','source','tabs','ownership'].includes(reason))throw Error();
        doc.reason??=reason;
        const values={interrupted:true};
        doc.facts.push({step:doc.step+'-interrupted',values});
        await progress(doc.step+'-interrupted',values);
      }
      // Never close the original or confirm cancellation of a running job.
      guard();reason='ownership';
      const before=await settledReading(handle,{kind:'panel',id});
      if(before?.documents===1&&before.original)continue;
      requireSafe(before?.documents===2&&before.active&&before.original&&before.source&&!before.busy,'ownership');
      const closed=await measure(plan.at(-1));
      requireSafe(closed.original&&closed.documents===1,'source');
    }
    if(!doc.reason){
      doc.status='passed';
      if(!recordOnly&&!verifyFilePanels(doc)){doc.status='failed';doc.reason='observations'}
    }
  }catch{doc.reason??=reason}
  finally{
    if(handle){
      await finishPending(handle,doc);
      try{await handle.evaluate(s=>s.dispose?.())}catch{doc.status='failed';doc.reason??='release'}
      try{await handle.dispose()}catch{doc.status='failed';doc.reason??='dispose'}
    }
  }
  return doc;
}

const count=(min,max)=>Object.assign(v=>Number.isSafeInteger(v)&&v>=min&&v<=max,{range:[min,max]});
const flag=v=>typeof v==='boolean';
const route=v=>['cpu','webgpu','mixed','unknown'].includes(v);

function expectedDetail(key,step){
  if(key==='digest'){
    const enabled=step!=='digest-off';
    return {table:true,hash:true,info:step==='digest-info',bytes:true,mime:true,
      control:true,chosen:enabled,requested:enabled,perceptual:enabled};
  }
  if(key==='hex'){
    const offset=step==='hex-next'?256:0;
    return {offset,length:256,mismatches:0,control:offset,reported:offset,pageSize:256,
      previous:offset>0,next:true,previousLabel:true,nextLabel:true};
  }
  if(key==='structure')return {frame:true,sandbox:true,noSrc:true,restricted:true,entries:count(1,256),
    app1:true,orientation:true,gps:true};
  if(key==='location')return {table:true,gps:true,mapLinks:0};
  if(key==='exif'){
    const headers=step==='exif-headers',mode=headers?'headers':'dump';
    return {table:true,gps:!headers,mapLinks:0,control:true,choices:4,chosen:mode,
      reported:mode,composite:!headers,frame:headers};
  }
  if(key==='thumbnail')return {available:true,width:128,height:128,extraction:1,enabled:true,
    exposed:true,layers:count(1,32),selector:flag,measurements:flag};
  return {table:true,control:true,empty:true,editable:true,absent:true,integrityUnknown:true,
    signatureUnknown:true,unconfigured:true};
}

// Receiver only. Build the public labels from the fixed plan, never from a
// string or an extra key supplied by the packet.
const plan=panels.map(([key,operation])=>({key,operation,actions:sequence(key,operation)}));
const names=['original',...plan.flatMap(p=>p.actions.map(action=>action.step))];
const labels=new Set([...names,'passed','failed','excluded','dump','headers','location','thumbnail']);
const record=v=>!!v&&typeof v==='object'&&!Array.isArray(v);
const safe=v=>v==null?null:flag(v)||Number.isSafeInteger(v)&&v>=-1&&v<=1000000||route(v)||labels.has(v)?v:'other';
function description(test){
  if(test===flag)return 'boolean';
  if(test===route)return 'cpu|webgpu|mixed|unknown';
  if(test===Array.isArray)return 'array';
  if(typeof test==='function')return test.range;
  return record(test)?'object':test;
}

function check(issues,step,value,expected,prefix=''){
  if(!record(value)){
    issues.push({step,field:prefix||'record',kind:'type',expected:'object',observed:safe(value)});
    return;
  }
  const extra=Object.keys(value).filter(k=>!Object.hasOwn(expected,k)).length;
  if(extra)issues.push({step,field:prefix||'record',kind:'extra-fields',expected:0,observed:safe(extra)});
  for(const [key,test] of Object.entries(expected)){
    const field=prefix?prefix+'.'+key:key,observed=value[key];
    if(!Object.hasOwn(value,key)){
      issues.push({step,field,kind:'missing',expected:description(test),observed:null});
    }else if(record(test)){
      check(issues,step,observed,test,field);
    }else if(typeof test==='function'?!test(observed):test!==observed){
      issues.push({step,field,kind:'different',expected:description(test),observed:safe(observed)});
    }
  }
}

function review(doc){
  const issues=[],reports=[],original={documents:1,original:true,active:true,retained:false,ready:true};
  check(issues,'envelope',doc,{schema,scenario,status:'passed',reason:null,step:'c2pa-close',facts:Array.isArray});
  const facts=Array.isArray(doc?.facts)?doc.facts:[];
  if(facts.length!==names.length)issues.push({step:'envelope',field:'facts.length',kind:'count',
    expected:names.length,observed:safe(facts.length)});
  const byStep=new Map(),interrupted=new Set(),duplicates=new Set(),displaced=new Set();
  let unknown=0,previous=-1;
  for(const fact of facts.slice(0,48)){
    const step=fact?.step,index=names.indexOf(step);
    if(index<0){
      if(typeof step==='string'&&step.length<=64&&step.endsWith('-interrupted')&&
        names.includes(step.slice(0,-12)))interrupted.add(step.slice(0,-12));
      unknown++;continue;
    }
    if(byStep.has(step)){duplicates.add(step);continue}
    byStep.set(step,fact);
    if(index<previous)displaced.add(step);
    previous=Math.max(previous,index);
  }
  if(unknown)issues.push({step:'envelope',field:'facts',kind:'unplanned',expected:0,observed:unknown});
  function read(out,step,expected){
    if(duplicates.has(step))out.push({step,field:'step',kind:'duplicate',expected:'unique',observed:'repeated'});
    if(displaced.has(step))out.push({step,field:'step',kind:'order',expected:'in-order',observed:'out-of-order'});
    const fact=byStep.get(step);
    if(!fact){
      out.push({step,field:'step',kind:interrupted.has(step)?'interrupted':'missing',expected:'present',observed:null});
      return;
    }
    let values=fact.values;
    if(record(values))try{values=reading(values);}catch{/* Extra fields are rejected below. */}
    check(out,step,{...fact,values},{step,values:expected});
    return fact.values;
  }
  read(issues,'original',original);
  for(const {key,operation,actions} of plan){
    const out=[],seen=new Set();
    let last,detail;
    for(const {step,kind} of actions){
      if(kind==='menu')read(out,step,{documents:1,original:true,open:true,visible:true,enabled:true,unique:true});
      else if(kind==='closed')read(out,step,original);
      else if(kind==='away')read(out,step,{...original,documents:2,retained:true});
      else{
        const expected=expectedDetail(key,step);
        const values=read(out,step,{documents:2,original:true,active:true,busy:false,selected:true,source:true,
          operation:true,input:true,success:true,report:count(1,32),reported:true,backend:route,detail:expected});
        if(!values)continue;
        if(kind==='keep'){
          if(last!==undefined&&values.report!==last)out.push({step,field:'values.report',kind:'changed',
            expected:safe(last),observed:safe(values.report)});
          if(step!=='digest-info'&&record(detail)&&record(values.detail)){
            for(const k of Object.keys(expected))if(detail[k]!==values.detail[k])out.push({
              step,field:'values.detail.'+k,kind:'changed',expected:safe(detail[k]),observed:safe(values.detail[k])});
          }
        }else if(seen.has(values.report))out.push({step,field:'values.report',kind:'reused',
          expected:'new',observed:safe(values.report)});
        last=values.report;seen.add(last);detail=values.detail;
      }
    }
    reports.push({operation,accepted:!out.length,steps:actions.length,
      observed:actions.filter(a=>byStep.has(a.step)).length,issues:out});
  }
  return {schema:'sherloq.file-panels-review/1',accepted:!issues.length&&reports.every(r=>r.accepted),issues,panels:reports};
}

export function reviewFilePanels(doc){
  try{return review(doc)}catch{return review(null)}
}
export function verifyFilePanels(doc){return reviewFilePanels(doc).accepted}
