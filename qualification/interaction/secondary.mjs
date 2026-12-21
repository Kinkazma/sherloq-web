// Isolated /lab/ pages only. The caller owns the workspace and the browser context.
import {settledReading,reading,finishPending} from './sampling.mjs';
import {startOperation,chooseOperation} from './open-ui.mjs';
const schema='sherloq.secondary/1';
const recording='sherloq.secondary/2';
const multiple='jpeg.multiple',curve='jpeg.recompression';
const fields=(o,keys)=>!!o&&typeof o==='object'&&!Array.isArray(o)&&
  Object.keys(o).length===keys.split(' ').length&&keys.split(' ').every(k=>Object.hasOwn(o,k));
const digest=h=>typeof h==='string'&&/^[a-f0-9]{64}$/.test(h);
const same=(a,b)=>Array.isArray(a)&&a.length===b.length&&b.every((v,i)=>Array.isArray(v)?same(a[i],v):a[i]===v);

/** Recheck a positive receipt, never turn an exclusion into evidence of success. */
export function verifySecondary(doc){
  try{
    if(Object.hasOwn(doc,'waits')){
      const {waits,...plain}=doc;
      const keys=doc.scenario==='jpeg-method'?['initial-dct','select-curve','return-dct']:['detect'];
      if(!waits||typeof waits!=='object'||Array.isArray(waits)||!Object.keys(waits).length)return false;
      for(const [phase,samples] of Object.entries(waits)){
        if(!keys.includes(phase))return false;
        reading({samples});
      }
      doc=plain;
    }
    const common='schema scenario status reason driver fixture sourceSha256 width height sourceStable';
    const raw=doc?.schema===recording;
    if((!raw&&doc?.schema!==schema)||!['passed','finished'].includes(doc.status)||doc.reason!==null||!digest(doc.sourceSha256)||
      doc.sourceStable!==true)return false;
    if(doc.scenario==='jpeg-method'){
      if(!fields(doc,common+' steps losses changes previews distinctResults')||
        doc.driver!=='select-option'||doc.fixture!=='jpeg-single'||doc.width!==1000||doc.height!==1000||
        !Array.isArray(doc.steps)||doc.steps.length!==3||!same(doc.changes,[curve,multiple])||
        doc.previews!==0||doc.distinctResults!==3)return false;
      const {losses}=doc;
      return [multiple,curve,multiple].every((method,i)=>{
        const r=doc.steps[i];
        if(raw&&(!fields(r,'operation reported backend csv csvDisabled csvHidden dct')||
          r.csvDisabled!==0||r.csvHidden!==0||(i===1?r.dct!==null:
            !fields(r.dct,'version frequencies rawPresent sourceSha256')||
            r.dct.version!=='aligned-lattice-v1'||r.dct.frequencies!==9||
            r.dct.rawPresent!==false||r.dct.sourceSha256!==doc.sourceSha256)))return false;
        return (raw||fields(r,'operation reported backend csv'))&&r.operation===method&&r.reported===true&&
          ['cpu','webgpu','mixed','unknown'].includes(r.backend)&&r.csv===(i===1?1:0);
      })&&
        (raw?fields(losses,'qualities firstOutOfOrder observed nonFinite belowZero above255 min max units')&&
          losses.firstOutOfOrder===-1&&losses.nonFinite===0&&losses.belowZero===0&&losses.above255===0:
          fields(losses,'qualities ordered observed valid min max units')&&losses.ordered===true&&losses.valid===101)&&
        losses.qualities===101&&losses.observed===101&&
        losses.units==='mean_absolute_pixel_error_0_255'&&Number.isFinite(losses.min)&&
        Number.isFinite(losses.max)&&0<=losses.min&&losses.min<losses.max&&losses.max<=255;
    }
    if(doc.scenario!=='subimages'||!fields(doc,common+' clicks mode boxes automatic geometry history'+
      (raw?' enabled zoneCount':''))||(raw&&(doc.enabled!==true||doc.zoneCount!==2))||
      doc.driver!=='original-toolbar'||doc.fixture!=='flat-gutter'||doc.width!==200||doc.height!==120||
      doc.clicks!==1||doc.mode!=='selected'||doc.automatic!==2||
      !same(doc.boxes,[[12,17,80,99],[110,17,178,99]]))return false;
    const {geometry:g,history:h}=doc;
    return fields(g,'tested included tp fp fn tn')&&g.tested===doc.width*doc.height&&
      g.included===2*68*82&&g.tp===g.included&&g.fp===0&&g.fn===0&&g.tn===g.tested-g.tp&&
      fields(h,'revisions initialWhole restored reapplied')&&same(h.revisions,[0,1,2,3])&&
      h.initialWhole===true&&h.restored===true&&h.reapplied===true;
  }catch{return false}
}

// Passed to Playwright as a self-contained function. No file names, free text,
// image buffers or product reports are read back by Node.
async function install({scenario,url,recordOnly}){
  const ws=globalThis.labWorkspace,docs=ws?.state?.documents;
  const excluded=reason=>({reason,dispose(){}});
  if(location.href!==url||location.pathname!=='/lab/'||location.origin+location.pathname+location.search!==url||
    self!==top)return excluded('not-local');
  if(ws?.state?.language!=='fr'||docs?.size!==0)return excluded('precondition');
  const jpeg=scenario==='jpeg-method',id=jpeg?'jpeg.multiple':'original';
  const root=location.origin+'/wp-content/plugins/sherloq-browser/assets/';
  const {makeInputs,hashFile}=await import(location.origin+'/lab/browser/inputs.mjs');
  const truth=[[12,17,80,99],[110,17,178,99]];
  const width=jpeg?1000:200,height=jpeg?1000:120;
  const fixture=jpeg?'jpeg-single':'flat-gutter';
  const panels=async()=>{
    // Same analytical geometry and RGB pattern as individual-subimages.test.mjs.
    const c=document.createElement('canvas');
    c.width=width;c.height=height;
    try{
      const ctx=c.getContext('2d'),image=ctx.createImageData(width,height);
      image.data.fill(255);
      for(const [x0,y0,x1,y1] of truth)for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){
        const k=4*(width*y+x);
        image.data[k]=30+(x*7+y*3)%90;
        image.data[k+1]=60+(x*3+y*11)%100;
        image.data[k+2]=20+(x+y*5)%100;
      }
      ctx.putImageData(image,0,0);
      const blob=await new Promise(resolve=>c.toBlob(resolve,'image/png'));
      if(!blob?.size||blob.type!=='image/png')throw Error();
      return new File([blob],'panels.png',{type:blob.type,lastModified:0});
    }finally{c.width=c.height=1}
  };
  const file=jpeg?(await makeInputs({config:id,fixture,sizeMP:1,seed:112})).files[0]:await panels();
  const sourceSha256=await hashFile(file);
  if(location.href!==url||docs.size!==0||file.type!==(jpeg?'image/jpeg':'image/png'))throw Error();
  await ws.openImage(file,jpeg?{requestedTool:id}:{});
  const record=docs.get(id),original=docs.get('original'),ctl=record?.controller,shadow=record?.panel?.shadowRoot;
  const current=()=>{
    if(!ctl||!shadow||!original?.controller||record.closed||original.closed||location.href!==url||
      globalThis.labWorkspace!==ws||ws.state.documents!==docs||
      ws.state.active!==id||docs.size!==(jpeg?2:1)||docs.get(id)!==record||docs.get('original')!==original||
      ctl!==record.controller||!record.element.isConnected)return false;
    return [original.controller,ctl].every(owner=>{
      const input=owner.input();
      return input?.hash===sourceSha256&&input.source?.width===width&&input.source?.height===height;
    });
  };
  if(!current())return {issue:'source',dispose(){}};
  const base={fixture,width,height,sourceSha256};
  if(jpeg){
    const {runtimeContext}=await import(root+'runtime-context.js');
    const selector=shadow.getElementById('tool-jpeg-method'),report=shadow.getElementById('provenance');
    const results=shadow.getElementById('tool-results');
    if(!selector||!report||!results)return {issue:'control',dispose(){}};
    const changes=[],steps=[],ids=new Set();
    let previews=0,losses=null;
    const changed=()=>{
      if(changes.length<3)changes.push(['jpeg.multiple','jpeg.recompression'].includes(selector.value)?selector.value:null);
    };
    const unsubscribe=runtimeContext.subscribe(event=>{
      if(changes.length&&event.kind==='parameter-preview.frame'&&
        ['jpeg.multiple','jpeg.recompression'].includes(event.operation))previews++;
    });
    selector.addEventListener('change',changed);
    function read(name){
      // Some source-region reports also include a nested source_population.version.
      const matches=[...results.querySelectorAll(':scope > table')].flatMap(t=>[...t.rows])
        .filter(row=>row.cells[0]?.textContent===name);
      return matches.length===1?matches[0].cells[1]?.textContent?.trim():null;
    }
    function label(name,expected){
      const text=read(name);
      return text==null?null:text===expected?expected:'other';
    }
    function values(name){
      const text=read(name);
      if(!text||text.length>8192)return [];
      const terms=text.split(' · ');
      return terms.map(v=>/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(v)?Number(v):NaN);
    }
    function observe(expected){
      if(!current()||selector!==shadow.getElementById('tool-jpeg-method'))return 'source';
      const raw=report.textContent;
      if(!raw||raw.length>8*1024*1024)return 'report';
      const output=JSON.parse(raw);
      if(output.status!=='ok'||output.error)return 'product';
      if(output.operation!==expected)return ids.has(output.id)?'stale-result':'operation';
      if(typeof output.id!=='string'||!output.id||ids.has(output.id))return 'stale-result';
      if(selector.value!==expected||selector.disabled||output.provenance?.originalSha256!==sourceSha256)return 'binding';
      const csv=[...shadow.querySelectorAll('.tool-exports button')].filter(b=>b.textContent.trim()==='CSV');
      if(!recordOnly&&csv.some(b=>b.disabled||b.hidden))return 'export-state';
      const backend=output.provenance?.backend;
      const detail=recordOnly?{csvDisabled:csv.filter(b=>b.disabled).length,
        csvHidden:csv.filter(b=>b.hidden).length,dct:null}:{};
      if(expected==='jpeg.recompression'){
        const q=values('qualities'),v=values('raw');
        const units=label('units','mean_absolute_pixel_error_0_255');
        const finite=v.filter(Number.isFinite);
        if(recordOnly){
          losses={qualities:q.length,firstOutOfOrder:q.findIndex((n,i)=>n!==i),
            observed:v.length,nonFinite:v.length-finite.length,belowZero:finite.filter(n=>n<0).length,
            above255:finite.filter(n=>n>255).length,min:finite.length?Math.min(...finite):null,
            max:finite.length?Math.max(...finite):null,units};
        }else{
          if(units!=='mean_absolute_pixel_error_0_255')return 'units';
          const valid=finite.filter(n=>n>=0&&n<=255);
          if(v.length!==101||q.length!==101||!valid.length)return 'curve-size';
          losses={qualities:q.length,ordered:q.every((n,i)=>n===i),observed:v.length,valid:valid.length,
            min:Math.min(...valid),max:Math.max(...valid),units};
        }
      }else if(recordOnly){
        const frequency=read('tested_frequencies'),hash=read('source_sha256');
        detail.dct={version:label('version','aligned-lattice-v1'),
          frequencies:/^(?:0|-?[1-9]\d{0,14})$/.test(frequency)?Number(frequency):null,
          rawPresent:read('raw')!=null,sourceSha256:/^[a-f0-9]{64}$/.test(hash)?hash:null};
      }else if(read('version')!=='aligned-lattice-v1'||read('raw')!=null||
        read('source_sha256')!==sourceSha256||read('tested_frequencies')!=='9')return 'dct';
      ids.add(output.id);
      steps.push({operation:expected,reported:true,csv:csv.length,...detail,
        backend:['cpu','webgpu','mixed'].includes(backend)?backend:'unknown'});
      return true;
    }
    let active=false;
    function inspect({expected}){
      if(!current())return {values:{outcome:'source'}};
      const s=ctl.snapshot(),message=typeof s.status==='string'?s.status.slice(0,512):'';
      const busy=!!(ctl.busy||s.busy||ctl.importing||record.loading||s.sherloqScheduling?.active||
        s.sherloqScheduling?.pending);
      active||=busy;
      if(busy||ctl.previewPreparationBusy)return {pending:true,busy,preparing:!busy,progress:s.progress};
      if(record.error||/^(erreur\b|annul|échec|impossible de vérifier|les coefficients DCT)/i.test(message))
        return {values:{outcome:'product'}};
      if(/cliquez sur calculer/i.test(message))return {values:{outcome:'manual'}};
      // The DCT preflight can read the original JPEG after the automatic
      // run timer is cleared and before the busy flag is raised.
      if(s.previewPending||!s.hasReport&&!active&&expected==='jpeg.multiple')
        return {pending:true,preparing:true,progress:s.progress};
      active=false;
      return {values:{outcome:s.hasReport?observe(expected):'report'}};
    }
    return {read:inspect,ownedPanel:()=>current()?record:null,
      safe:()=>current()&&selector===shadow.getElementById('tool-jpeg-method')&&!selector.disabled,
      finish:()=>({...base,sourceStable:current(),driver:'select-option',steps,
      changes,previews,losses,distinctResults:ids.size}),
      dispose(){selector.removeEventListener('change',changed);unsubscribe();}};
  }
  const owner=original.originalRegions;
  const button=shadow.querySelector('button[data-original-regions="detect-subimages"]');
  if(!owner||!button)return {issue:'control',dispose(){}};
  await owner.ready;
  const first=owner.snapshot(),whole=s=>s?.positiveMode==='whole'&&!s.enabled&&s.zones?.length===0;
  const bound=s=>s?.sourceSha256===sourceSha256&&s.width===width&&s.height===height&&
    typeof s.fingerprint==='string'&&/^[0-9a-f]{64}$/.test(s.fingerprint);
  if(!whole(first)||!bound(first)||owner.busy||owner.canUndo||owner.canRedo)return excluded('initial-selection');
  const {compileOriginalSourceRegions}=await import(root+'original-source-regions.js');
  let clicks=0;
  const clicked=event=>{if(event.isTrusted)clicks++};
  button.addEventListener('click',clicked);
  const owns=()=>current()&&original.originalRegions===owner;
  const active=s=>{
    if(!owns()||owner.busy||!bound(s))return false;
    const now=owner.snapshot();
    return bound(now)&&now.fingerprint===s.fingerprint&&now.revision===s.revision;
  };
  function describe(selected){
    const zones=Array.isArray(selected.zones)?selected.zones:[];
    const boxes=zones.slice(0,16).map(z=>[z?.x0,z?.y0,z?.x1,z?.y1].map(n=>Number.isFinite(n)?n:null))
      .sort((a,b)=>a[0]-b[0]);
    const automatic=zones.filter(z=>z?.enabled&&z.kind==='acquisition'&&z.origin==='automatic').length;
    const mode=['whole','selected'].includes(selected.positiveMode)?selected.positiveMode:null;
    const detail=recordOnly?{enabled:typeof selected.enabled==='boolean'?selected.enabled:null,
      zoneCount:Array.isArray(selected.zones)?zones.length:null}:{};
    return {...base,driver:'original-toolbar',...detail,clicks,mode,boxes,automatic};
  }
  let observed;
  return {
    ownedPanel:()=>owns()?original:null,
    safe:()=>active(first)&&shadow.querySelector('button[data-original-regions="detect-subimages"]')===button,
    read(){
      if(!owns())return {values:{outcome:'source'}};
      // The product can explicitly complete detection without changing the domain.
      if(owner.busy)return {pending:true,busy:true};
      observed=owner.snapshot();
      return {values:{outcome:active(observed)?true:'source'}};
    },
    dimensions:()=>describe(observed),
    async finish(){
      const selected=observed;
      if(!active(selected))return {issue:'source'};
      const detail=describe(selected);
      if(!recordOnly&&(!owner.canUndo||selected.enabled!==true||
        selected.positiveMode!=='selected'||detail.boxes.length!==2))return {issue:'selection'};
      if(!recordOnly&&!detail.boxes.flat().every(Number.isSafeInteger))return {issue:'geometry'};
      const domain=await compileOriginalSourceRegions(owner.serialize());
      if(domain.sourceFingerprint!==selected.fingerprint||domain.sourceSha256!==sourceSha256||
        domain.sourceWidth!==width||domain.sourceHeight!==height)return {issue:'domain'};
      const geometry={tested:0,included:Number.isSafeInteger(domain.countIncluded)?domain.countIncluded:null,
        tp:0,fp:0,fn:0,tn:0};
      for(let y=0;y<height;y++)for(let x=0;x<width;x++){
        const actual=domain.containsOriginal(x,y);
        const expected=truth.some(([x0,y0,x1,y1])=>x>=x0&&x<x1&&y>=y0&&y<y1);
        geometry[actual?(expected?'tp':'fp'):(expected?'fn':'tn')]++;
        geometry.tested++;
      }
      if(!active(selected))return {issue:'source'};
      let undone=null,redone=null;
      if(owner.canUndo){
        await owner.undo();
        undone=owner.snapshot();
        if(!active(undone))return {issue:'source'};
        if(owner.canRedo){
          await owner.redo();
          redone=owner.snapshot();
          if(!active(redone))return {issue:'source'};
        }
      }
      const history={revisions:[first,selected,undone,redone].map(s=>Number.isSafeInteger(s?.revision)?s.revision:null),
        initialWhole:true,restored:undone?whole(undone)&&undone.fingerprint===first.fingerprint:null,
        reapplied:redone?redone.fingerprint===selected.fingerprint&&!!owner.canUndo&&!owner.canRedo:null};
      return {...detail,sourceStable:owns(),geometry,history};
    },
    dispose(){button.removeEventListener('click',clicked)}
  };
}

const exclusions=['not-local','precondition','initial-selection'];
const failures=['setup','source','control','report','product','operation','stale-result','binding','export-state',
  'units','curve-size','dct','selection','geometry','domain','initial-dct','select-curve','return-dct','detect',
  'evidence','cleanup','manual'];
async function run(page,scenario,note=async()=>{},{recordOnly=false}={}){
  const version=recordOnly?recording:schema;
  let latest;
  const reject=(reason,status='failed')=>status==='excluded'&&exclusions.includes(reason)
    ?{schema:version,scenario,status,reason}
    :{...latest,schema:version,scenario,status:'failed',reason:failures.includes(reason)?reason:'evidence'};
  let handle,reason='setup',doc;
  let url;
  try{url=page.url()}catch{return reject('setup')}
  if(typeof url!=='string'||!/^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}\/lab\/(?:\?sherloqSession=[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})?$/.test(url)||
    Number(url.split(':')[2].split('/')[0])>65535)return reject('not-local','excluded');
  const waits={};
  const wait=async expected=>{
    const result=await settledReading(handle,{id:expected?multiple:'original',expected});
    if(result?.samples)waits[reason]=result.samples;
    if(result?.outcome!==true){reason=result?.outcome??'source';throw Error();}
  };
  const checkSource=async()=>{
    if(page.url()!==url||!await handle.evaluate(s=>s.safe())){reason='source';throw Error()}
  };
  const jpegStep=async()=>{
    if(!recordOnly)return note(reason);
    latest=await handle.evaluate(s=>s.finish());
    await note(reason,{...latest.steps.at(-1),...(reason==='select-curve'?{losses:latest.losses}:{}),
      ...(waits[reason]?{samples:waits[reason]}:{})});
  };
  try{
    handle=await page.evaluateHandle(install,{scenario,url,recordOnly});
    const state=await handle.evaluate(s=>({exclude:s.reason,problem:s.issue}));
    if(state.exclude)doc=reject(state.exclude,'excluded');
    else if(state.problem)doc=reject(state.problem);
    else{
      await note('prepared');
      if(scenario==='jpeg-method'){
        reason='initial-dct';
        await wait(multiple);
        await jpegStep();
        for(const target of [curve,multiple]){
          reason=target===curve?'select-curve':'return-dct';
          await checkSource();
          await chooseOperation(page.locator('#tool-jpeg-method:visible'),target,5000);
          await wait(target);
          await jpegStep();
        }
      }else{
        reason='detect';
        await checkSource();
        await startOperation(page.locator('button[data-original-regions="detect-subimages"]:visible'),5000);
        await wait(null);
        if(recordOnly)latest=await handle.evaluate(s=>s.dimensions());
        await note(reason,waits[reason]?{...latest,samples:waits[reason]}:latest);
      }
      reason='evidence';
      const evidence=await handle.evaluate(s=>s.finish());
      if(recordOnly&&!evidence.issue)latest=evidence;
      const result={...evidence,schema:version,scenario,status:recordOnly?'finished':'passed',reason:null};
      if(evidence.issue)doc=reject(evidence.issue);
      else if(recordOnly||verifySecondary(result))doc=result;
      else doc=reject('evidence');
    }
  }catch{doc=reject(reason)}
  finally{
    if(handle){
      await finishPending(handle,doc);
      try{await handle.evaluate(s=>s.dispose())}catch{doc=reject('cleanup')}
      try{await handle.dispose()}catch{doc=reject('cleanup')}
    }
  }
  return Object.keys(waits).length?{...doc,waits}:doc;
}

export async function jpegMethod(page,note,options){return run(page,'jpeg-method',note,options)}
export async function subimages(page,note,options){return run(page,'subimages',note,options)}
