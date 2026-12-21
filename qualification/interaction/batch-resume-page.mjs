// Serialized by Playwright. Inject observers through the public factory only.
// The product controls every decision, including interruption and reuse.
export async function mountBatchResume(){
  const prefix='/wp-content/plugins/sherloq-browser/assets/';
  const {openWorkspace}=await import('./browser/proxy.mjs');
  const calls=[],events=[],owners=[];
  const op=v=>['colors.pca','noise.planes'].includes(v)?v:'other';
  const sha=v=>/^[a-f0-9]{64}$/.test(v)?v:null;
  const digest=async blob=>Array.from(new Uint8Array(await crypto.subtle.digest(
    'SHA-256',await blob.arrayBuffer())),b=>b.toString(16).padStart(2,'0')).join('');
  let turn=0,batch,stop,started,entered,monitor,firstPlan,dropped=0;
  const append=(a,v)=>{if(a.length<24)a.push(v);else dropped++;};
  const action=k=>batch.dialog.querySelector('.batch-actions button[data-batch-word="'+k+'"]');
  const elapsed=()=>Math.round(performance.now()-started);
  const image=id=>batch.model.images.findIndex(i=>i.id===id);
  function observe(e){
    if(['tool','tool-reused','tool-skipped'].includes(e.phase))
      append(events,{turn,phase:e.phase,image:image(e.image.id),op:op(e.recipe.operation)});
    if(e.phase!=='pass-progress')return;
    append(events,{turn,phase:e.phase,completed:e.completed,total:e.total,ms:elapsed()});
    if(turn!==1||stop||e.completed!==2||e.total!==4)return;
    const button=action('stop'),bar=batch.dialog.querySelector('.batch-footer progress');
    const visible=!button.disabled&&!button.hidden&&button.getClientRects().length>0&&
      getComputedStyle(button).visibility==='visible';
    stop={visible,fraction:bar.value,clicked:false,ms:elapsed()};
    if(!visible||bar.value!==0.5)return;
    button.addEventListener('click',()=>{stop.clicked=true;},{once:true});
    button.click();
  }
  async function batchFactory(options){
    const {mountBatchUI}=await import(prefix+'batch-ui.js?v=0.35');
    const {createBatchRunner}=await import(prefix+'batch-runner.js?v=0.35');
    const {createToolClient}=await import(prefix+'tool-client.js?v=0.33.3-51cef0bd');
    async function toolFactory(settings){
      const owner=await createToolClient(settings),receipt={opened:turn};
      append(owners,receipt);
      return new Proxy(owner,{get(target,key){
        if(key==='run')return async(task,...args)=>{
          const row={turn,op:op(task.operation),image:image(task.imageId),returned:false};
          append(calls,row);
          const value=await target.run(task,...args);
          row.returned=true;
          return value;
        };
        if(key==='dispose')return async(...args)=>{
          const value=await target.dispose(...args);
          receipt.closed=turn;
          receipt.refused=value===false||value===0||value?.acknowledged===false;
          return value;
        };
        return Reflect.get(target,key,target);
      }});
    }
    const runnerFactory=opts=>createBatchRunner({...opts,toolFactory,onProgress(e){
      opts.onProgress(e);
      try{observe(e);}catch{dropped++;}
    }});
    batch=await mountBatchUI({...options,runnerFactory});
    return batch;
  }
  globalThis.labWorkspace=await openWorkspace({batchFactory});
  globalThis.labResume={
    arm(n){
      const button=action('stop');
      if(!button.hidden||batch.busy)return {waitingFor:'busy',sample:{busy:true}};
      turn=n;started=performance.now();entered=false;
      monitor?.disconnect();
      monitor=new MutationObserver(records=>{entered||=!button.hidden||records.some(r=>r.oldValue===null);});
      monitor.observe(button,{attributes:true,attributeFilter:['hidden'],attributeOldValue:true});
      return true;
    },
    sample(){
      const d=batch.dialog,busy=batch.busy||!action('stop').hidden;
      if(busy)return {waitingFor:'busy',sample:{busy:true,progress:d.querySelector('.batch-footer progress').value}};
      const label=d.querySelector('.batch-status').textContent;
      if(d.open&&(!entered||turn&&d.querySelector('.batch-panel:not([hidden])')?.dataset.batchStep!=='3'))
        return {pending:true};
      monitor.disconnect();
      return {entered,ms:elapsed(),open:d.open,incomplete:label==='Traitement incomplet',
        finished:label==='Traitement terminé',count:d.querySelectorAll('.batch-image-card').length};
    },
    async snapshot(){
      const model=batch.model,resume=action('resume'),plan=model.resumePlan;
      if(turn===1)firstPlan=plan?.runId;
      const out={resume:resume.hidden?'hidden':resume.disabled?'disabled':'enabled',
        cancelled:model.cancelled===true,resumptions:model.resumeEvents?.length??0,
        samePlan:!!firstPlan&&plan?.runId===firstPlan,edition:sha(plan?.engine?.dependencyManifest),
        errors:model.batchErrorReport?.errorCount??0,images:[]};
      for(const src of model.images.slice(0,3)){
        const runs=[];
        for(const row of (src.runs??[]).slice(0,3)){
          const files=[];
          for(const name of (row.files??[]).slice(0,4)){
            const blob=await model.artifacts.get(name);
            const kind=name===row.resumeEvidence?.files?.metadata?'metadata':
              name.endsWith('.png')?'png':name.endsWith('.json')?'json':'other';
            files.push({kind,bytes:blob?.size??0,sha256:blob&&blob.size<=4*1024**2?await digest(blob):null});
          }
          runs.push({op:op(row.operation),done:row.status==='done',reused:row.reused===true,
            ...(row.operation==='noise.planes'&&{bitZero:row.effectiveParams?.bit===0}),files});
        }
        out.images.push({source:sha(src.sourceSha256),state:['done','incomplete'].includes(src.state)?
          src.state:'other',runs});
      }
      return out;
    },
    trace(){return {calls,events,owners,stop,dropped};},
    async dispose(){
      monitor?.disconnect();
      if(batch)await batch.dispose();
      const result={disposed:!!batch&&!batch.dialog.isConnected};
      if(!navigator.storage?.getDirectory)return result;
      let files=0,bytes=0;
      async function walk(dir){
        for await(const entry of dir.values()){
          if(entry.kind==='directory')await walk(entry);
          else{files++;bytes+=(await entry.getFile()).size;}
        }
      }
      try{
        const base=await navigator.storage.getDirectory();
        await walk(await base.getDirectoryHandle('sherloq-batch-temporary-v1'));
      }catch(e){if(e.name!=='NotFoundError')return result;}
      return {...result,files,bytes};
    }
  };
}
