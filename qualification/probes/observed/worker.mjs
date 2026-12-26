// One UI traversal or one bounded series per guarded process. The supervisor
// validates startup before sending the first request.
import {splitDocuments} from './document-parts.mjs';
import {createInterface} from 'node:readline';
import {isAbsolute} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {launchOwned,downloadOptions} from '../../browser/guardian.mjs';
import {createTransfer} from './download.mjs';
import {serve,parseRoots,prefix} from '../../browser/server.mjs';
import {admitted,photoManifest,temporaryPath} from '../../port/sources.mjs';

const regionEditors=new Set(['regions-session','regions-handles','regions-multiple']);

// Keep the controlled source fingerprint separate from browser script requests.
// The grouped panel is an independent asset with its own full digest. A script
// response alone cannot establish that its exports were used by a controller.
export function watchPanelScripts(page,origin,scripts){
  page.on('response',response=>{
    if(scripts.length>=8||response.request().resourceType()!=='script')return;
    const url=new URL(response.url());
    if(url.origin!==origin||!url.pathname.startsWith(prefix))return;
    const name=url.pathname.slice(prefix.length);
    const direct=name==='tool-workspace.js';
    if(!direct&&!/^opening-panel-[0-9a-f]{20}\.mjs$/.test(name))return;
    const row={status:response.status(),...(direct?{}:{asset:name})};
    scripts.push(response.body().then(b=>({...row,sha256:createHash('sha256').update(b).digest('hex')}),
      ()=>({...row,sha256:null})));
  });
}

export function allowed(req,origin,scope){
  try{
    const url=new URL(req.url());
    if(!/^http:\/\/127\.0\.0\.1:\d+$/.test(origin)||url.origin!==origin||
       url.username||url.password||!['GET','HEAD'].includes(req.method()))return false;
    if(url.protocol==='blob:'){
      const start='blob:'+origin+'/';
      // WebKit can request the original editor's preview as a blob image.
      // Only the active editor or private file traversal can request it.
      const localImage=(regionEditors.has(scope)||scope==='private-batch'||
        /^private-document-[0-9]{3}$/.test(scope))&&req.resourceType()==='image';
      return req.method()==='GET'&&(req.resourceType()==='xhr'||localImage)&&url.href.startsWith(start)&&
        /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(url.href.slice(start.length));
    }
    return url.protocol==='http:'&&(url.pathname.startsWith(prefix)||url.pathname.startsWith('/lab/')||
      temporaryPath(url.pathname));
  }catch{return false;}
}

// Never echo addresses, headers, filenames supplied as inputs, stacks or messages.
// Only known module basenames under the local product/harness may be named.
const files=new Set((
  'app.js workspace.js workspace-file-routing.js tool-client.js batch-runner.js batch-import.js '+
  'file-digest-panel.js bootstrap-metadata.js hashes.js metadata.js exiftool.js exiftool-worker.js '+
  'exiftool-runtime.js exiftool-report.js zeroperl.js zeroperl.wasm libraries.pack c2pa-worker.js '+
  'c2pa.js c2pa_bg.wasm c2pa-validation.js c2pa-report.js thumbnail-resize.wasm thumbnail-analysis.js '+
  'thumbnail-stream.js thumbnail-decode-worker.js native-magick-codec-worker.js media-codec-worker.js '+
  'unified-engine-worker.js native-magick.mjs native-magick.wasm magick.wasm jpeg.wasm jpeg-color.wasm '+
  'engine.mjs observed.mjs chart.mjs fixtures.mjs inputs.mjs proxy.mjs').split(' '));
const exceptionNames=new Set((
  'Error EvalError RangeError ReferenceError SyntaxError TypeError URIError AggregateError '+
  'AbortError DOMException NetworkError SecurityError NotSupportedError InvalidStateError '+
  'DataError DataCloneError NotAllowedError QuotaExceededError OperationError TimeoutError '+
  'TargetClosedError RuntimeError CompileError LinkError').split(' '));
const errorName=error=>exceptionNames.has(error?.name)?error.name:'unknown';
const requestTypes=new Set('document stylesheet image media font script texttrack xhr fetch eventsource websocket manifest other'.split(' '));
const limits={http:8,manifest:6,request:8,aborted:16,blocked:8,pageerror:8,crash:2,close:5};

function resource(raw,origin){
  if(raw==='about:srcdoc'||raw==='about:blank')return 'embedded';
  try{
    const url=new URL(raw);
    if(url.protocol==='data:')return 'inline';
    if(url.origin!==origin||url.username||url.password)return 'other-origin';
    if(url.protocol==='blob:')return 'local-blob';
    const path=url.pathname;
    if(temporaryPath(path))return 'sample';
    if(path==='/lab/')return 'document';
    if(!path.startsWith(prefix)&&!path.startsWith('/lab/'))return 'other-local';
    const file=path.slice(path.lastIndexOf('/')+1);
    if(files.has(file))return file;
    if(/\.m?js$/.test(file))return 'module';
    if(/\.wasm$/.test(file))return 'wasm';
    return 'asset';
  }catch{return 'unknown';}
}

// A response code without a stable asset identifier cannot be investigated
// after delivery. Hash only the public path inside the build. Never include a
// query, a file handoff, the transient origin or a local filesystem path.
export function assetReference(raw,origin){
  try{
    const url=new URL(raw);
    if(url.protocol!=='http:'||url.origin!==origin||url.username||url.password||
        !url.pathname.startsWith(prefix)||!/^http:\/\/127\.0\.0\.1:\d+$/.test(origin))return {};
    const name=decodeURIComponent(url.pathname.slice(prefix.length));
    if(!name||name.length>1024||/[\\:\x00-\x1f]/.test(name)||
      name.split('/').some(s=>!s||s.startsWith('.')||s==='private'||s.startsWith('private-')))return {};
    const type=/\.(json|txt|mjs|js|wasm|bin|onnx|ort|f32|pack|data|params|css|wgsl|png|svg|jpe?g)$/i.exec(name);
    return {assetPathSha256:createHash('sha256').update(name,'utf8').digest('hex'),
      assetKind:type?type[1].toLowerCase():'other'};
  }catch{return {};}
}

function exception(error,origin){
  const out={code:errorName(error)};
  const lines=String(error?.stack??'').slice(0,8192).split('\n');
  if(out.code==='SecurityError'){
    const message=String(error?.message??'').slice(0,1024);
    out.serviceWorker=/serviceWorker/i.test(message);
    out.sandbox=/sandbox/i.test(message);
    const anon=lines.slice(1).map(s=>s.match(/<anonymous>:(\d{1,8}):(\d{1,8})\)?$/)).find(Boolean);
    if(anon)out.anonymous=[Number(anon[1]),Number(anon[2])];
  }
  for(const line of lines){
    // Chromium "at ... (url:line:column)", WebKit/Firefox "...@url:line:column".
    const frame=line.match(/^(?:\s*at (?:[^()]*\()?|[^@\s]*@)((?:https?:\/\/|blob:|about:)\S+):(\d{1,8}):(\d{1,8})\)?$/);
    if(!frame)continue;
    const label=resource(frame[1],origin);
    if(['other-origin','other-local','unknown'].includes(label))continue;
    out.site=label+':'+frame[2]+':'+frame[3];
    break;
  }
  return out;
}

function failureCode(req){
  const value=String(req.failure()?.errorText??'');
  // Keep the worker's original definition of a cancelled request.
  const cancelled=value.match(/ERR_ABORTED|NS_BINDING_ABORTED|cancelled/i);
  if(cancelled)return {kind:'aborted',code:cancelled[0].toUpperCase()};
  const code=value.match(/\b(?:ERR_(?:FAILED|BLOCKED_BY_CLIENT|BLOCKED_BY_RESPONSE|INTERNET_DISCONNECTED|NETWORK_CHANGED|CONNECTION_CLOSED|CONNECTION_REFUSED|CONNECTION_RESET|HTTP_RESPONSE_CODE_FAILURE|INSUFFICIENT_RESOURCES|TIMED_OUT|FILE_NOT_FOUND|INVALID_RESPONSE)|NS_ERROR_(?:FAILURE|NET_RESET|NET_TIMEOUT|CONNECTION_REFUSED|DOM_BAD_URI))\b/);
  return {kind:'request',code:code?.[0]??'unknown'};
}

// One guard per page. A response and the failure of its body can share a request
// number. These are event counters, not a count of distinct defective requests.
export function createPageGuard(origin,{now=()=>performance.now(),onLoss=()=>{},series=false,transfer=null}={}){
  const pending=new Set(),requests=new WeakMap();
  let guard,trace,retained,phase,index,seq,start,slot=0,nextRequest=0,closing=false,lost=false;
  function renew(){
    trace={schema:'sherloq.page-trace/1',events:[],omitted:{}};
    guard={requests:0,aborted:0,blocked:0,errors:0,closed:false,trace};
    phase=slot++?'between':'startup';
    start=now();index=seq=0;retained={};pending.clear();lost=false;
  }
  renew();
  function record(kind,facts,request){
    seq++;
    if(retained[kind]===limits[kind]){
      trace.omitted[kind]=(trace.omitted[kind]??0)+1;
      return;
    }
    retained[kind]=(retained[kind]??0)+1;
    // Keep an opaque reference only for retained events about unnamed product
    // resources. A 200 response and a later transport failure can coexist.
    if(request&&['asset','module','wasm'].includes(facts.resource))
      Object.assign(facts,assetReference(request.url(),origin));
    const event={seq,ms:Math.max(0,Math.floor(now()-start)),phase,index,kind,...facts};
    trace.events.push(event);
    pending.add(event);
  }
  function ticket(req){
    if(!requests.has(req))requests.set(req,{request:++nextRequest,startedIndex:index,
      ...(series&&{startedSlot:slot})});
    return requests.get(req);
  }
  function describe(req){
    const type=req.resourceType(),method=req.method();
    return {...ticket(req),resource:resource(req.url(),origin),
      type:requestTypes.has(type)?type:'unknown',method:['GET','HEAD','POST','OPTIONS'].includes(method)?method:'other',
      range:typeof req.headers().range==='string'};
  }
  function permit(req,scope){
    ticket(req);
    if(allowed(req,origin,scope)){guard.requests++;return true;}
    guard.blocked++;
    record('blocked',{code:'route',...describe(req)});
    return false;
  }
  function refuse(action){
    guard.blocked++;
    record('blocked',{code:['websocket','popup','download'].includes(action)?action:'other'});
  }
  function loss(){
    if(closing||lost)return;
    lost=true;
    onLoss();
  }
  function watch(context,page){
    context.on('page',p=>{if(p!==page){refuse('popup');void p.close().catch(()=>{});}});
    page.on('download',d=>{
      if(transfer?.accept(d))return;
      refuse('download');void d.cancel().catch(()=>{});
    });
    page.on('pageerror',error=>{guard.errors++;record('pageerror',exception(error,origin));});
    page.on('crash',()=>{guard.errors++;record('crash',{code:'page'});loss();});
    page.on('close',()=>{record('close',{code:closing?'page-shutdown':'page'});loss();});
    page.on('request',ticket);
    page.on('response',resp=>{
      const req=resp.request(),status=resp.status();
      ticket(req).status=status;
      if(status>=400){
        guard.errors++;
        record('http',{code:status,...describe(req)},req);
      }else if(status>=200&&status<300&&req.method()==='GET'&&
          /\/(?:native-manifest|model)\.json(?:[?#]|$)/.test(req.url())){
        // A retry can distinguish response headers from a manifest that
        // was never requested. Reading or parsing its body is a separate fact.
        const ref=assetReference(req.url(),origin);
        if(ref.assetKind==='json'&&/\/(?:native-manifest|model)\.json$/.test(new URL(req.url()).pathname))
          record('manifest',{code:status,...describe(req),...ref});
      }
    });
    page.on('requestfailed',req=>{
      const {kind,code}=failureCode(req);
      if(kind==='aborted')guard.aborted++;
      else guard.errors++;
      record(kind,{code,...describe(req)},req);
    });
  }
  // Preserve the probe observation, including its byte allowance. If space is
  // tight, attach a crash or an error before a cancellation. Send each once.
  function milestone(next,position,facts){
    phase=next;
    index=position;
    if(!pending.size||!facts||Array.isArray(facts)||typeof facts!=='object'||'pageEvents' in facts)return facts;
    const selected=[];
    const priority=e=>e.kind==='crash'||e.kind==='close'?0:e.kind==='aborted'?2:e.kind==='manifest'?3:1;
    const base=Buffer.byteLength(JSON.stringify({...facts,pageEvents:[]}));
    let bytes=base;
    for(const e of [...pending].sort((a,b)=>priority(a)-priority(b))){
      const length=Buffer.byteLength(JSON.stringify(e))+(selected.length?1:0);
      if(bytes+length>4000)continue;
      selected.push(e);
      pending.delete(e);
      bytes+=length;
    }
    return selected.length?{...facts,pageEvents:selected.sort((a,b)=>a.seq-b.seq)}:facts;
  }
  async function close(context,owner,server){
    closing=true;
    phase='shutdown';
    let contextClosed=false;
    try{await context?.close();contextClosed=!!context;}
    catch(error){guard.errors++;record('close',{...exception(error,origin),target:'context'});}
    const stopped=await Promise.allSettled([owner,server].map(async target=>target?.close()));
    stopped.forEach((result,i)=>{
      if(result.status==='rejected')record('close',{...exception(result.reason,origin),target:i?'server':'browser'});
    });
    guard.closed=!!owner&&!!server&&contextClosed&&stopped.every(r=>r.status==='fulfilled');
  }
  return {get guard(){return guard;},get lost(){return lost;},renew,permit,refuse,watch,milestone,close};
}

const send=message=>new Promise((resolve,reject)=>process.stdout.write(JSON.stringify(message)+'\n',
  err=>err?reject(err):resolve()));

const token=value=>typeof value==='string'&&/^[a-f0-9]{32}$/.test(value);
function acceptsSeriesRow(job,family){
  const {row,requested,width,height}=job;
  if(job.interaction!==undefined||row?.kind!=='analysis'||row.operation!==row.config||
      !Number.isSafeInteger(width)||!Number.isSafeInteger(height)||width<1||height<1)return false;
  if(family==='photos')return row.fixture==='photograph'&&row.fixtureSource==='provided'&&
    requested==='cpu'&&['inspection.histogram','noise.planes'].includes(row.operation)&&
    row.native?.[0]===width&&row.native[1]===height&&!!row.nativeControl&&!job.chart;
  return row.fixture==='gradient-fronts'&&row.fixtureSource==='synthetic'&&
    row.operation==='detail.gradient'&&!row.nativeControl&&[1,10,30].includes(row.sizeMP)&&
    width*height===row.sizeMP*1e6&&!!job.chart&&row.inputHashes?.[0]===job.chart.sha256&&
    (requested==='cpu'||requested==='accelerated'&&row.gpu===true);
}

// Only the measurement is retired here. Physical closure has its own ACK.
function released(answer){
  if(answer.unsupported&&answer.phase==='input'&&!answer.lifecycle&&!answer.input&&
      ['no-verified-dispatch','no-registered-gpu-path'].includes(answer.unsupported))return true;
  const life=answer.lifecycle,steps=life?.cleanup,end=life?.phases?.cleaned?.batch;
  return !answer.cleanupFault&&['runner','importer','artifacts'].every(k=>answer.closed?.[k]===true)&&
    Array.isArray(steps)&&steps.length===3&&['unload','clear','dispose'].every((name,i)=>
      steps[i]?.action===name&&steps[i].ok===true)&&life.failures?.length===0&&
    end?.running===false&&end.images===0&&end.studies===0&&end.artifacts?.files===0&&
    end.artifacts.bytes===0&&!(end.artifacts.retainedResultBlobBytes>0);
}

// One binding per page, but a fresh attempt token per invocation. A late
// callback from a previous measurement cannot advance the current one.
async function measureInPage(input){
  const {attempt}=input;
  if('instrumentMilestone' in globalThis)throw Error('Binding in use');
  Object.defineProperty(globalThis,'instrumentMilestone',{configurable:true,
    value:(phase,facts)=>globalThis.instrumentMilestoneFor(attempt,phase,facts)});
  try{return await (await import('./observed.mjs')).examine(input);}
  finally{delete globalThis.instrumentMilestone;}
}

function milestoneWriter(observer,job,emit){
  let serial=0;
  const progress=async(phase,facts={})=>{
    if(phase==='tool-activity'){
      const detail={requested:job.requested,phase:'kernel'};
      if(facts.phase==='heartbeat')Object.assign(detail,{phase:'heartbeat',source:'page'});
      else if(facts.phase==='resource-wait'&&['waiting','resumed','cleared'].includes(facts.waitStage))
        Object.assign(detail,{phase:facts.phase,waitStage:facts.waitStage});
      else if(['dependency-wait','dependency-cleared','dependency-resumed'].includes(facts.phase))
        detail.phase=facts.phase;
      for(const key of ['slot','groupSlot','groupAttempt','attempt','completed','total','pending'])
        if(Number.isSafeInteger(facts[key])&&facts[key]>=0)detail[key]=facts[key];
      if(detail.phase==='kernel'&&Number.isInteger(facts.seriesSlot)&&facts.seriesSlot>0&&facts.seriesSlot<=32)
        detail.seriesSlot=facts.seriesSlot;
      if(detail.phase==='kernel'&&Number.isInteger(facts.v3Slot)&&facts.v3Slot>0&&facts.v3Slot<=32&&
        ['recover','resumed','work'].includes(facts.v3Step)&&detail.attempt>0&&
        [facts.rowsDone,facts.restoredUnits].every(n=>Number.isSafeInteger(n)&&n>=0)){
        for(const key of ['v3Slot','v3Step','rowsDone','restoredUnits'])detail[key]=facts[key];
      }
      if(Number.isFinite(facts.fraction)&&facts.fraction>=0&&facts.fraction<=1)detail.fraction=facts.fraction;
      return emit({type:'progress',attempt:job.attempt,detail});
    }
    if(!/^[a-zA-Z0-9.-]{1,60}$/.test(phase)||++serial>180||JSON.stringify(facts).length>4096)
      throw Error('Bad milestone');
    await emit({type:'progress',attempt:job.attempt,detail:{phase,requested:job.requested,index:serial,
      observation:observer.milestone(phase,serial,facts)}});
  };
  return {progress,loss:()=>{if(serial<180)void progress('page-loss').catch(()=>{});}};
}

// readline starts consuming its input immediately. Install its async iterator
// before publishing readiness, even if the host answers during the write.
async function readyQueue(lines,announce){
  const queue=lines[Symbol.asyncIterator]();
  await announce();
  return queue;
}

export async function runSeries({family,count,lines,observer,server,ready,page,close,emit=send,
    refresh=()=>{},onLoss=()=>{},announce=()=>{}}){
  const photos=family==='photos';
  if(!['photos','gradients'].includes(family)||!Number.isSafeInteger(count)||count<2||
      count>(photos?8:9)||server.inputs!==(photos?photoManifest:null))throw Error('Bad series');
  let active,last=null,id,stopping=false,retired=false,badCallback=false;
  const seen=new Set();
  const matches=(s,index)=>s?.id===id&&token(id)&&s.family===family&&s.index===index&&
    s.reused===(index>1)&&Object.keys(s).length===4;
  await page.exposeFunction('instrumentMilestoneFor',async(attempt,phase,facts)=>{
    if(stopping)return;
    if(!active||active.attempt!==attempt){
      badCallback=true;
      throw Error('Late milestone');
    }
    return active.progress(phase,facts);
  });
  async function measure(job){
    let answer;
    try{
      if(observer.lost||badCallback||seen.size>1&&(observer.guard.errors||observer.guard.blocked))
        throw Error('Incident between measurements');
      const sample=await server.select(job.row);
      if(stopping)return;
      if(!admitted({row:job.row,sample})||!!sample!==photos)throw Error('Unexpected source');
      const {attempt,row,requested,width,height,chart}=job;
      answer=await page.evaluate(measureInPage,{attempt,row,requested,width,height,chart,sample,
        hardware:ready.hardware});
      if(!answer||answer.requested!==requested||answer.operation!==row.operation||
          answer.width!==width||answer.height!==height)throw Error('Unbound measurement');
    }catch(error){
      answer={status:'failed',phase:'instrument',reason:'driver',...exception(error,server.origin)};
    }finally{
      server.clear();
    }
    if(stopping)return;
    const {closed,...guard}=observer.guard;
    guard.session=job.session;
    guard.attemptClosed=released(answer);
    if(badCallback)guard.unboundMilestone=true;
    guard.continueSession=guard.attemptClosed&&seen.size<count&&!observer.lost&&!badCallback&&
      !guard.errors&&!guard.blocked&&!answer.issue&&!answer.fault&&!answer.cleanupFault&&
      answer.status!=='failed'&&(answer.phase==='finished'||!!answer.unsupported)&&
      !answer.lifecycle?.anomalies?.length;
    retired=!guard.continueSession;
    // Detach the immutable measurement before admitting a new one. Events
    // between requests belong to the next guard or the final closure.
    active=null;
    badCallback=false;
    onLoss(null);
    observer.renew();
    await emit({type:'observed',attempt:job.attempt,guard,answer});
  }
  // The page binding and the stdin listener must both exist at ready time.
  for await(const line of await readyQueue(lines,announce)){
    if(line.length>1024*1024)throw Error('Bad request');
    const job=JSON.parse(line);
    if(job.type==='finish-series'){
      if(!last||job.attempt!==last||!matches(job.session,seen.size)||
          typeof job.link!=='string'||!/^[a-f0-9]{64}$/.test(job.link))throw Error('Bad close token');
      stopping=true;
      onLoss(null);
      server.clear();
      await close();
      const guard=observer.guard;
      const late=!active&&(guard.errors||guard.blocked||observer.lost||badCallback);
      const closed=guard.closed===true&&!late;
      await emit({type:'series-closed',attempt:last,session:job.session,link:job.link,closed,
        ...(!closed&&{refused:!guard.closed?'resources':'late-event'})});
      return;
    }
    id??=job.session?.id;
    if(active||retired||job.type!=='witness'||!token(job.attempt)||seen.has(job.attempt)||
        job.previous!==last||seen.size>=count||!matches(job.session,seen.size+1)||!acceptsSeriesRow(job,family))
      throw Error('Unexpected series request');
    last=job.attempt;
    seen.add(last);
    const {progress,loss}=milestoneWriter(observer,job,emit);
    active={attempt:last,progress};
    onLoss(loss);
    refresh();
    await emit({type:'series-received',attempt:last,session:job.session,previous:job.previous,
      requested:job.requested,case:job.row.id,sample:job.row.sample??null});
    // Keep reading stdin so an expired in-flight attempt can be closed
    // immediately. No second work request is admitted until release.
    void measure(job).catch(()=>lines.close());
  }
  if(last)throw Error('Missing close token');
  // EOF before any request, e.g. cancellation immediately after startup.
  // In that case the coordinator can only rely on the process exit code.
  await close();
  if(!observer.guard.closed)throw Error('Unconfirmed idle close');
}

// One-shot observations carry their final resource receipt in the same frame.
// Flush it even on refusal. Exit 75 also signals refusal if the host missed that frame.
export async function finishSingle({attempt,guard,answer},emit=send){
  if(!answer)throw Error('No task');
  answer=await splitDocuments(answer,attempt,emit);
  await emit({type:'observed',attempt,guard,answer});
  return guard.closed===true?0:75;
}

async function start(target){
  if(!['chromium','chrome','webkit','firefox'].includes(target))throw Error('Target');
  const env=process.env;
  if(target==='firefox'&&process.platform==='darwin'&&(!env.HOME||env.CFFIXED_USER_HOME!==env.HOME))
    throw Error('A temporary home is required');
  env.NO_PROXY=env.no_proxy='127.0.0.1,localhost';
  for(const key of Object.keys(env))if(/^(?:https?_proxy|all_proxy|debug|pwdebug|node_debug)$/i.test(key))
    delete env[key];
  const spec=env.SHERLOQ_PLAYWRIGHT;
  if(spec&&!isAbsolute(spec))throw Error('Playwright module path must be absolute');
  const pw=await import(spec?pathToFileURL(spec).href:'playwright');
  const server=await serve(parseRoots(env.SHERLOQ_ASSETS),env.SHERLOQ_INPUTS,{nestedWorkerCookie:target==='firefox'});
  let notifyLoss;
  const family=env.SHERLOQ_OBSERVE_SERIES;
  const {downloadsPath}=downloadOptions(env);
  const transfer=downloadsPath?createTransfer(server.origin,downloadsPath):null;
  const observer=createPageGuard(server.origin,{series:!!family,onLoss:()=>notifyLoss?.(),transfer});
  const {guard}=observer;
  const exposed=new Map([['/lab/observed.mjs','./examine.mjs']]);
  if(!server.inputs)exposed.set('/lab/chart.mjs','../../science/outputs/gradients/gradients.mjs');
  let owner,context,closing,answer,attempt,interaction;
  const scripts=[];
  const lines=createInterface({input:process.stdin,crlfDelay:Infinity});
  const close=()=>closing??=observer.close(context,owner,server);
  const cancel=()=>void close().finally(()=>process.exit(observer.guard.closed?1:75));
  process.once('SIGINT',cancel);
  process.once('SIGTERM',cancel);
  try{
    if(server.inputs!==null&&server.inputs!==photoManifest)throw Error('Unexpected panel');
    if(family&&env.SHERLOQ_OBSERVE_UI==='1')throw Error('Interface requires an isolated process');
    owner=launchOwned(pw,target);
    const browser=await owner.ready;
    context=await browser.newContext({acceptDownloads:!!transfer,serviceWorkers:'block',
      permissions:[],extraHTTPHeaders:server.headers,locale:'fr-FR'});
    await context.route('**/*',async route=>{
      const req=route.request();
      if(!observer.permit(req,interaction))return route.abort();
      const url=new URL(req.url()),module=exposed.get(url.pathname);
      if(module&&req.method()==='GET'&&!url.search&&url.protocol==='http:'){
        return route.fulfill({status:200,body:await readFile(new URL(module,import.meta.url)),
          headers:{'Cache-Control':'no-store','Cross-Origin-Resource-Policy':'same-origin',
            'Content-Type':'text/javascript','X-Content-Type-Options':'nosniff'}});
      }
      return route.continue();
    });
    await context.routeWebSocket('**/*',socket=>{observer.refuse('websocket');socket.close();});
    const page=await context.newPage();
    observer.watch(context,page);
    if(env.SHERLOQ_OBSERVE_UI==='1')watchPanelScripts(page,server.origin,scripts);
    const res=await page.goto(server.origin+'/lab/');
    if(!res.ok()||page.url()!==server.origin+'/lab/')throw Error('Page unavailable');
    const ready=await page.evaluate(async()=>(await import('./browser/engine.mjs')).initialize());
    if(env.SHERLOQ_OBSERVE_UI==='1'){
      ready.assets['tool-workspace.js']=await page.evaluate(async root=>{
        const response=await fetch(root+'tool-workspace.js',{cache:'no-store'});
        if(!response.ok)throw Error('Missing workspace asset');
        const digest=await crypto.subtle.digest('SHA-256',await response.arrayBuffer());
        return Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
      },prefix);
    }
    if(env.SHERLOQ_LAUNCH_GPU==='enabled')ready.hardware.gpuLaunch='enabled';
    const announce=()=>send({type:'ready',target,version:browser.version(),platform:process.platform,
      arch:process.arch,inputs:server.inputs,...ready});
    if(family){
      await runSeries({family,count:Number(env.SHERLOQ_OBSERVE_COUNT),lines,observer,server,ready,page,close,announce,
        onLoss:value=>{notifyLoss=value;}});
      return 0;
    }
    for await(const line of await readyQueue(lines,announce)){
      if(line.length>1024*1024)throw Error('Bad request');
      const job=JSON.parse(line);
      attempt=job.attempt;
      if(job.type!=='witness'||!/^[a-f0-9]{32}$/.test(attempt))throw Error('Unexpected request');
      const {progress,loss}=milestoneWriter(observer,job,send);
      // The loss of the renderer can prevent every subsequent browser callback.
      // Best effort only, no extra deadline and no attempt outside an active job.
      notifyLoss=loss;
      if(job.interaction&&server.inputs===null&&env.SHERLOQ_OBSERVE_UI==='1'){
        const {interact}=await import('../../interaction/dispatch.mjs');
        const {watchInterface}=await import('./activity.mjs');
        interaction=job.interaction;
        try{
          answer=await watchInterface(page,job,guard,send,()=>interact(page,job.interaction,progress,transfer,job.documents),
            runtime=>({scenario:job.interaction,status:'excluded',reason:'dependency-wait',runtime}));
        }finally{interaction=undefined;}
        guard.workspaceScripts=await Promise.all(scripts);
        break;
      }
      if(job.interaction||env.SHERLOQ_OBSERVE_UI==='1')throw Error('Unexpected job family');
      const sample=await server.select(job.row);
      if(!admitted({row:job.row,sample})||!!sample!==!!server.inputs)throw Error('Unexpected source');
      await page.exposeFunction('instrumentMilestone',progress);
      answer=await page.evaluate(async input=>(await import('./observed.mjs')).examine(input),
        {...job,sample,hardware:ready.hardware});
      break;
    }
  }catch(error){
    if(!attempt)throw error;
    answer={status:'failed',reason:'driver',...exception(error,server.origin)};
  }finally{
    await close();
    lines.close();
    process.removeListener('SIGINT',cancel);
    process.removeListener('SIGTERM',cancel);
  }
  return finishSingle({attempt,guard,answer});
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
  try{process.exit(await start(process.argv[2]));}
  catch(error){
    await send({type:'error',code:errorName(error),message:'Observed worker stopped before a measurement'});
    process.exit(1);
  }
}
