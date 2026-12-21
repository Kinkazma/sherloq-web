// Playwright host, disposable /lab/ page. All input bytes come from a portable
// deterministic fixture. The caller owns isolation and teardown.
import {makeInputs} from '../browser/inputs.mjs';

// A trial checks actionability without dispatching a click. Once dispatched,
// a computing handler may keep the browser thread busy for an arbitrary time.
export async function startOperation(locator,timeout=6000){
  await locator.click({trial:true,timeout});
  await locator.click({timeout:0});
}

// selectOption() has no trial mode. Resolve the editable select and its
// requested option before sending any input. A synchronous change handler may
// keep the UI thread busy even when the new value is already in place.
export async function chooseOperation(locator,value,timeout=6000){
  await locator.click({trial:true,timeout});
  const ready=await locator.evaluate((node,v)=>node.tagName==='SELECT'&&
    Array.from(node.options).some(o=>o.value===v&&!o.matches(':disabled')),value);
  if(!ready)throw Error('Missing option');
  await locator.selectOption({value},{timeout:0});
}

// Shared by the isolated interaction drivers. Only an absent UI signal has
// a finite observation window. Active work suspends that window completely.
// Spaced samples are evidence, not a deadline or a progress-rate requirement.
export function interactionWait(note=async()=>{},{
  clock=()=>performance.now(),sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))
}={}){
  let samples=0; // keep room for terminal events in the worker's bounded journal
  return async function wait(step,read,idleMs=5000,interval=80){
    const start=clock();
    let idleSince,next=1000,phase;
    for(;;){
      const state=await read();
      if(state!=null&&!state.waitingFor&&state.pending!==true)return state;
      const now=clock(),elapsed=Math.max(0,Math.round(now-start));
      if(state?.waitingFor){
        idleSince=undefined;
        if((phase!==state.waitingFor||elapsed>=next)&&samples<64){
          samples++;
          phase=state.waitingFor;
          await note(step+'-waiting',{elapsedMs:elapsed,...state.sample,state:phase});
          next=Math.max(1000,elapsed*2);
        }
      }else{
        idleSince??=now;
        if(now-idleSince>=idleMs)return state;
      }
      await sleep(state?.waitingFor&&elapsed>=5000?Math.max(interval,500):interval);
    }
  };
}

const schema='sherloq.open-ui/1',scenario='open-ui';
const digest='50ea38908aff0250deb629e199313acde750382bb67d6269429ed592b3008d6f';
const menu='#file-menu > summary',close='#close-all',confirm='#confirm-close';
const similarity='[data-tool-id="file.similarity"]';
// [step, observation, optional button]. The picker and the subsequent native
// source are distinct observations. No link, download or upload is a target.
const steps=[
  ['start','empty'],
  ['welcome-picker','picker','#welcome-open'],['welcome-original','source'],
  ['fit','camera','#fit'],['larger','camera','#zoom-in'],['back','camera','#zoom-out'],
  ['smaller','camera','#zoom-out'],['refit','camera','#fit'],
  ['close-request','dialog',close],['cancel','source','#cancel-close'],
  ['close-again','dialog',close],['welcome-closed','empty',confirm],
  ['file-menu','menu',menu],['menu-picker','picker','#open-file-menu'],['menu-original','source'],
  ['menu-closed','empty','#workspace-tabs .tab-close'],
  ['toolbar-picker','picker','#open-image'],['toolbar-original','source'],
  ['group','group','#tool-tree details:has('+similarity+') > summary'],
  ['similarity','panel','#tool-tree button'+similarity],
  ['hide-original','panel','#workspace-tabs .document-tab:not(.selected) .tab-close'],
  ['original-menu','menu',menu],['show-original','source','#show-original'],
  ['close-others','dialog',close],['keep-original','source',confirm],
  ['close-last','dialog',close],['finish','empty',confirm]
];

// This function runs inside the existing workspace. It retains only weak object
// identities, never a file, raster or controller from a previous opening.
function install({digest,bytes}){
  const local=()=>self===top&&/^http:\/\/127\.0\.0\.1:\d+\/lab\/(?:\?sherloqSession=[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})?$/.test(location.href);
  const state=globalThis.labWorkspace?.state;
  if(!local()||!state)return null;
  const by=id=>document.getElementById(id);
  const on=node=>!!node&&!node.hidden&&node.getClientRects().length>0&&
    getComputedStyle(node).visibility==='visible'&&
    (typeof node.checkVisibility!=='function'||node.checkVisibility());
  const numeric=n=>Number.isSafeInteger(n)&&n>=0&&n<=1000000?n:-1;
  const enabled=id=>by(id)?.disabled===false;
  const navigation=()=>['fit','zoom-in','zoom-out'].filter(enabled).length;
  const registrations=new WeakMap();
  let serial=0;
  function number(obj){
    if(!obj||typeof obj!=='object')return 0;
    if(!registrations.has(obj))registrations.set(obj,++serial);
    return registrations.get(obj);
  }
  // An ID per owner and per input, stable within this page, no product IDs.
  function read(kind){
    if(!local()||globalThis.labWorkspace?.state!==state)return null;
    const docs=state.documents,src=docs.get('original'),peer=docs.get('file.similarity');
    const shell=by('workspace-tabs'),chooser=by('image-file'),dialog=by('close-dialog');
    const tabs=numeric(shell?.querySelectorAll('[role="tab"]').length);
    const documents=numeric(docs.size),dialogOpen=dialog?.open===true;
    const current=record=>!!record&&state.active===record.id&&on(record.element)&&
      record.tab?.querySelector('[role="tab"]')?.getAttribute('aria-selected')==='true';
    const result=(values,pending=false)=>({values,pending:!!pending});
    const loading=record=>{
      const ctl=record?.controller,info=ctl?.snapshot?.();
      if(ctl?.busy||info?.busy)return {waitingFor:'busy',sample:{progress:Number.isFinite(info?.progress)?info.progress:null}};
      if(ctl?.importing)return {waitingFor:'importing'};
      if(record?.closed||record?.error)return {fault:record.closed?'closed':'opening-error'};
      if(ctl?.previewPreparationBusy||info?.previewPending)return {waitingFor:'preparing'};
      if(record?.openingPreview||info?.openingPresentation)return {waitingFor:'rendering'};
      return null;
    };
    const work=loading(src)||loading(peer);
    if(work)return work;
    if(kind==='empty')return result({documents,tabs,french:state.language==='fr',welcome:on(by('welcome-open')),
      dialogOpen,noSource:by('show-original')?.hidden===true,files:numeric(chooser?.files?.length),
      navigation:navigation(),tabsHidden:shell?.hidden===true});
    if(kind==='menu')return result({documents,open:by('file-menu')?.open===true,
      choose:on(by('open-file-menu')),show:on(by('show-original'))});
    if(kind==='group'){
      const opener=document.querySelector('#tool-tree button[data-tool-id="file.similarity"]');
      return result({open:opener?.closest('details')?.open===true,visible:on(opener),enabled:opener?.disabled===false});
    }
    if(kind==='dialog'){
      const action=by('confirm-close');
      return result({documents,tabs,dialogOpen,original:action?.textContent==='Fermer l’image',
        others:action?.textContent==='Fermer les autres onglets',cancel:on(by('cancel-close')),confirm:on(action)});
    }
    if(kind==='panel'){
      const root=peer?.panel.shadowRoot,panel=root?.querySelector('[data-similarity-panel]');
      const links=[...panel?.querySelectorAll('nav a')??[]];
      const input=peer?.controller?.input();
      return result({documents,tabs,active:current(peer),originalListed:!!src,
        available:by('show-original')?.hidden===false,ready:peer?.loading===false,
        input:number(input?.file),hash:input?.hash===digest,visible:on(panel),
        heading:panel?.querySelector('h2')?.textContent==='Recherche d’images similaires',
        notice:panel?.querySelector('p')?.textContent?.endsWith('Aucun envoi automatique.')===true,
        links:numeric(links.length),shown:links.filter(on).length,
        isolated:links.filter(a=>a.target==='_blank'&&a.relList.contains('noopener')&&a.relList.contains('noreferrer')).length,
        forms:numeric(panel?.querySelectorAll('input[type="file"],form').length),
        runDisabled:root?.getElementById('tool-run')?.disabled===true},!peer||peer.loading);
    }
    const root=src?.panel.shadowRoot,ctl=src?.controller,info=ctl?.snapshot(),input=ctl?.input();
    const view=root?.getElementById('viewport'),canvas=root?.getElementById('canvas');
    const zoomText=by('zoom')?.value;
    const camera={owner:number(src),input:number(input?.file),active:current(src),
      vw:numeric(view?.clientWidth),vh:numeric(view?.clientHeight),zoom:numeric(info?.zoom),
      toolbarZoom:/^\d+%$/.test(zoomText)?numeric(Number(zoomText.slice(0,-1))):-1};
    if(kind==='camera')return result(camera);
    const events=src?.openingTrace?.events??[];
    const phase=name=>events.find(e=>e.operation==='original'&&e.phase===name);
    const elapsed=e=>{
      const value=Math.round(e?.elapsedMs);
      return Number.isSafeInteger(value)&&value>=0?value:-1;
    };
    const drawn=phase('source-frame-drawn'),ready=phase('original-input-ready');
    const preview=!!src?.openingPreview||info?.openingPresentation===true;
    return result({...camera,documents,tabs,dialogOpen,navigation:navigation(),
      hash:input?.hash===digest,bytes:input?.file?.size===bytes,width:numeric(input?.source?.width),
      height:numeric(input?.source?.height),ready:src?.loading===false&&src?.panel.inert===false,
      preview,canvas:on(canvas)&&canvas.width>0&&canvas.height>0,
      drawnMs:elapsed(drawn),drawnHash:drawn?.sourceSha256===digest,readyMs:elapsed(ready)},
      !src||src.loading||preview);
  }
  // Observe two successive browser frames without selecting for an expected
  // value. If frames are suspended or keep changing, take the live state at
  // the old 75 ms boundary instead of losing the measurement.
  function settle(kind){
    return new Promise((resolve,reject)=>{
      let frame,previous,done=false;
      const timer=setTimeout(()=>sample(true),75);
      function stop(){
        done=true;
        clearTimeout(timer);
        if(frame!==undefined)cancelAnimationFrame(frame);
      }
      function sample(last){
        if(done)return;
        try{
          const current=read(kind);
          if(!current||current.waitingFor||current.fault||last||!current.pending&&previous&&!previous.pending&&
              JSON.stringify(current.values)===JSON.stringify(previous.values)){
            stop();resolve(current);return;
          }
          previous=current;
          frame=requestAnimationFrame(()=>sample(false));
        }catch(error){stop();reject(error);}
      }
      frame=requestAnimationFrame(()=>sample(false));
    });
  }
  return {read,settle};
}

export async function openUi(page,note=async()=>{}){
  const doc={schema,scenario,status:'failed',reason:null,step:'start',facts:[]};
  const wait=interactionWait(note);
  let handle,phase='address';
  try{
    if(!/^http:\/\/127\.0\.0\.1:\d+\/lab\/(?:\?sherloqSession=[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})?$/.test(page.url()))
      return {...doc,status:'excluded',reason:'not-local'};
    phase='fixture';
    const {files,hashes}=await makeInputs({fixture:'jpeg-edit',sizeMP:1,portableControl:true});
    const [file]=files;
    if(files.length!==1||file.size>65536||hashes[0]!==digest)throw Error();
    const payload={name:'fixture.jpg',mimeType:'image/jpeg',buffer:Buffer.from(await file.arrayBuffer())};
    phase='workspace';
    handle=await page.evaluateHandle(install,{digest,bytes:file.size});
    for(const [step,kind,selector] of steps){
      doc.step=step;
      const record=values=>doc.facts.push({step,values});
      // panel.html repeats fit, zoom, close and tool-tree in its shadow root.
      // Select only the host workspace's controls.
      const click=()=>startOperation(page.locator('css:light='+selector),4500);
      if(kind==='picker'){
        phase='chooser';
        const [picker]=await Promise.all([page.waitForEvent('filechooser',{timeout:6000}),click()]);
        const values=await picker.element().evaluate(input=>({
          target:input===document.getElementById('image-file')&&input.type==='file',
          acceptsImage:input.accept?.split(',').includes('image/*')===true,menuClosed:document.getElementById('file-menu')?.open===false
        }));
        values.single=!picker.isMultiple();
        record(values);
        await note(step,values);
        if(!values.target){doc.reason='picker-target';break}
        phase='input';
        await picker.setFiles(payload,{timeout:0});
        continue;
      }
      if(selector){phase='click';await click()}
      phase='observe';
      const snapshot=()=>handle.evaluate((s,k)=>s?.read(k)??null,kind);
      const value=await wait(step,async()=>{
        const sample=await snapshot();
        if(!sample)return {fault:'unavailable'};
        if(sample.fault||sample.waitingFor||sample.pending||!['camera','source','panel'].includes(kind))
          return sample;
        return await handle.evaluate((s,id)=>s.settle(id),kind)??{fault:'unavailable'};
      },25000,70);
      if(value.fault){doc.reason=value.fault;break}
      record(value.values);
      await note(step,value.values);
      if(value.pending){doc.reason='wait';break}
      if(step==='start'&&(value.values.documents!==0||!value.values.french)){
        doc.status='excluded';doc.reason='precondition';break;
      }
    }
    if(doc.reason===null)doc.status='passed';
  }catch{doc.reason=phase}
  finally{
    if(handle)try{await handle.dispose()}catch{doc.status='failed';doc.reason??='dispose'}
  }
  return doc;
}

const shape=(obj,keys)=>obj&&typeof obj==='object'&&!Array.isArray(obj)&&
  Object.keys(obj).length===keys.length&&keys.every(k=>Object.hasOwn(obj,k));
const number=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
const exact=(v,want)=>shape(v,Object.keys(want))&&Object.entries(want).every(([k,s])=>
  typeof s==='function'?s(v[k]):v[k]===s);
const dimension=n=>number(n,1,100000);
const percent=n=>number(n,1,3600);
const millis=n=>number(n,0,Number.MAX_SAFE_INTEGER);

// Called only by the receiver. A completed interaction can contain inconsistent
// observations. A failed or partial traversal never qualifies.
export function verifyOpenUi(doc){
  try{
    if(!shape(doc,['schema','scenario','status','reason','step','facts'])||doc.schema!==schema||
      doc.scenario!==scenario||doc.status!=='passed'||doc.reason!==null||doc.step!=='finish'||
      !Array.isArray(doc.facts)||doc.facts.length!==steps.length)return false;
    let owner,input,fit,larger,smaller,first;
    const seen=new Set();
    for(const [i,[step,kind]] of steps.entries()){
      const fact=doc.facts[i];
      if(!shape(fact,['step','values'])||fact.step!==step)return false;
      const v=fact.values;
      if(kind==='empty'){
        if(!exact(v,{documents:0,tabs:0,french:true,welcome:true,dialogOpen:false,noSource:true,
          files:0,navigation:0,tabsHidden:true}))return false;
        owner=input=first=null;
      }else if(kind==='picker'){
        if(!exact(v,{target:true,single:true,acceptsImage:true,menuClosed:true}))return false;
      }else if(kind==='menu'){
        const existing=step==='original-menu';
        if(!exact(v,{documents:existing?1:0,open:true,choose:true,show:existing}))return false;
      }else if(kind==='dialog'){
        const others=step==='close-others';
        if(!exact(v,{documents:others?2:1,tabs:others?2:1,dialogOpen:true,
          original:!others,others,cancel:true,confirm:true}))return false;
      }else if(kind==='group'){
        if(!exact(v,{open:true,visible:true,enabled:true}))return false;
      }else if(kind==='panel'){
        const shown=step==='similarity';
        if(!exact(v,{documents:shown?2:1,tabs:shown?2:1,active:true,originalListed:shown,
          available:true,ready:true,input,hash:true,visible:true,heading:true,notice:true,
          links:3,shown:3,isolated:3,forms:0,runDisabled:true}))return false;
      }else{
        if(!owner){
          if(!number(v.owner,1,100)||!number(v.input,1,100)||v.owner===v.input||
             seen.has(v.owner)||seen.has(v.input))return false;
          owner=v.owner;input=v.input;seen.add(owner);seen.add(input);first=v;
        }
        const camera={owner,input,active:true,vw:dimension,vh:dimension,zoom:percent,toolbarZoom:v.zoom};
        if(kind==='source'){
          const count=step==='show-original'?2:1;
          if(!exact(v,{...camera,documents:count,tabs:count,dialogOpen:false,navigation:3,hash:true,bytes:true,
            width:1000,height:1000,ready:true,preview:false,canvas:true,drawnHash:true,drawnMs:millis,readyMs:millis})||
            v.drawnMs!==first.drawnMs||v.readyMs!==first.readyMs)return false;
          if(step==='cancel'&&v.zoom!==fit.zoom)return false;
        }else{
          if(!exact(v,camera))return false;
          if(step==='fit'){
            fit=v;
            if(v.zoom!==Math.round(Math.min(v.vw/1000,v.vh/1000)*.95*100))return false;
          }else if(v.vw!==fit.vw||v.vh!==fit.vh)return false;
          // The UI reports integer percentages; the internal scale is not rounded.
          if(step==='larger')larger=v.zoom;
          if(step==='smaller')smaller=v.zoom;
          if((step==='back'||step==='refit')&&v.zoom!==fit.zoom)return false;
        }
      }
    }
    return seen.size===6&&larger>fit.zoom&&smaller<fit.zoom&&
      Math.abs(larger-fit.zoom*1.25)<=1&&Math.abs(smaller-fit.zoom*.8)<=1;
  }catch{return false}
}
