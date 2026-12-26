// The owner controls one fresh context. Jobs and receipts travel over HTTP only.
import {createInterface} from 'node:readline';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {isAbsolute} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import {parseRoots,serve} from '../browser/server.mjs';
import {launchOwned} from '../browser/guardian.mjs';
import {gateway} from './gateway.mjs';
import {Channel,watchLoopExit} from './channel.mjs';
import {photoManifest,panelManifest} from './sources.mjs';
import {albumRegistry} from './album.mjs';
import {pairedManifest} from './paired.mjs';
import {batch,auxiliary} from './panels.mjs';
import {compactEvents,requestEvents} from './request-events.mjs';

const [target,inject='none',transport]=process.argv.slice(2);
const android=transport==='android-usb';
let bindUsb;
const enabled=process.env.SHERLOQ_LAUNCH_GPU;
let backend,front,owner,browser,page,channel,closing=false,ended=false,closingTask,reportedError;
let between=false,lateError=false;
const failures=compactEvents(12,'omitted-errors'),warnings=compactEvents(8,'omitted-requests');
const record=f=>{
  if(between)lateError=true;
  else failures.add(f);
};
const facts=boundary=>({failures:failures.snapshot(boundary),warnings:warnings.snapshot(boundary)});
const send=item=>{if(!closing)process.stdout.write(JSON.stringify(item)+'\n');};

async function shutdown(){
  bindUsb?.(null);
  // Give the page the opportunity to report the final journal link.
  const limit=Date.now()+950;
  while(channel?.endLink&&Date.now()<limit&&!ended)await wait(15);
  if(channel?.endLink||channel?.pending?.token.kind==='end'||lateError)process.exitCode=74;
  channel?.detach();
  process.stdin.destroy();
  const results=await Promise.allSettled([owner?.close(),front?.close(),backend?.close()]);
  if(lateError)process.exitCode=74;
  if(results.some(s=>s.status==='rejected'))process.exitCode=75;
}
function stop(){
  if(!closing){closing=true;closingTask=shutdown();}
  return closingTask;
}
function startup(step){
  if(!channel||channel.greeting)return {};
  const observed=front?.startup()??{};
  return step||observed.http?{startup:{...observed,...(step?{step}:{})}}:{};
}
function lost(attempt,message,step){
  if(closing||ended)return;
  ended=true;
  if(!attempt||reportedError!==attempt)send({type:'error',attempt,message,...facts(),...startup(step)});
  void stop();
}
function disconnected(){lost(channel?.job?.attempt,'Page closed');}
const emit=item=>{
  if(item.type==='error')reportedError=item.attempt;
  if(item.type==='page-drill'||item.type==='page-confirmed'){
    send(item);return;
  }
  if(item.type==='progress'&&item.detail.phase==='page-start')between=false;
  if(item.type==='ready'){
    if(enabled==='enabled')item.hardware.gpuLaunch='enabled';
    const identity=android?owner.identity:{version:browser.version(),platform:process.platform,arch:process.arch};
    item={...item,target,...identity,inputs:backend.inputs};
  }
  const progress=item.type==='progress';
  const boundary=!progress?'terminal':item.detail.receipt?'checkpoint':'pulse';
  send({...item,...((!progress||item.detail.receipt||channel?.job?.collect)?facts(boundary):{})});
  if(['result','ready'].includes(item.type)){
    between=item.type==='result';
    if(between)backend.clear();
    failures.clear();warnings.clear();
  }
};

function observe(context){
  const events=requestEvents(front.origin,{record,warn:warnings.add});
  context.on('page',p=>{if(p!==page)void p.close().catch(()=>{});});
  page.once('close',disconnected);
  page.once('crash',()=>{record({kind:'crash'});disconnected();});
  watchLoopExit(page,channel,lost);
  page.on('pageerror',error=>{
    const code=['RangeError','TypeError','ReferenceError','Error','AbortError','QuotaExceededError',
      'CompileError','RuntimeError','SyntaxError','NotSupportedError'].includes(error.name)?error.name:'page-error';
    const site=String(error.stack??'').match(/\/([a-zA-Z0-9._-]{1,70}\.m?js:\d{1,8}:\d{1,8})\b/)?.[1];
    record({kind:'exception',code,...(site&&{site})});
  });
  page.on('response',response=>{
    if(!closing&&response.status()>=400&&response.status()<500&&
       new URL(response.url()).pathname==='/port/hello'&&!channel.greeting){
      send({type:'error',message:'Local page handshake refused ('+response.status()+')',...startup('hello')});
      void stop();
    }
    events.response(response);
  });
  page.on('requestfailed',events.failed);
}

async function start(){
  const inputs=process.env.SHERLOQ_INPUTS;
  const bound=process.env.SHERLOQ_ALBUM_DIGEST;
  delete process.env.SHERLOQ_ALBUM_DIGEST;
  if(bound!==undefined&&(!inputs||!/^[a-f0-9]{64}$/.test(bound)||transport!==undefined||inject!=='none'||
      ['SHERLOQ_PANEL_ROOT','SHERLOQ_PANEL_PIPE','SHERLOQ_PANEL_AUXILIARY'].some(k=>k in process.env)))
    throw Error('Unexpected album context');
  const album=bound===undefined?null:await albumRegistry(inputs,bound);
  const pairs=inputs===fileURLToPath(new URL('../photos/panels/paired-inputs.json',import.meta.url));
  if(pairs&&(process.env.SHERLOQ_PANEL_PIPE!=='1'||process.env.SHERLOQ_PANEL_ROOT!==undefined||
      process.env.SHERLOQ_PANEL_AUXILIARY!==undefined))throw Error('Private pairs require a dedicated pipe');
  const science=pairs||inputs===fileURLToPath(new URL('../photos/panels/inputs.json',import.meta.url));
  if(transport!==undefined&&(!android||target!=='chrome'||!science||inject!=='none'||enabled))
    throw Error('Unsupported mobile request');
  if(!['chromium','chrome','firefox','webkit'].includes(target)||
      inputs&&!album&&!science&&inputs!==fileURLToPath(new URL('../photos/inputs.json',import.meta.url))||
      enabled&&(target!=='chromium'||enabled!=='enabled'))throw Error('Target or source refused');
  const spec=process.env.SHERLOQ_PLAYWRIGHT;
  if(spec&&!isAbsolute(spec))throw Error('Need local driver path');
  delete process.env.DEBUG;
  delete process.env.NODE_DEBUG;
  delete process.env.PWDEBUG;
  process.env.NO_PROXY=process.env.no_proxy='127.0.0.1,localhost';
  const pw=android?null:await import(spec?pathToFileURL(spec).href:'playwright');
  if(closing)return;
  const stage=science?batch(process.env.SHERLOQ_PANEL_PIPE==='1'?null:
    process.env.SHERLOQ_PANEL_ROOT??fileURLToPath(new URL('../photos/panels/artifacts',import.meta.url)),{pairs}):null;
  const attach=science&&process.env.SHERLOQ_PANEL_AUXILIARY?auxiliary(process.env.SHERLOQ_PANEL_AUXILIARY):null;
  delete process.env.SHERLOQ_PANEL_AUXILIARY;
  delete process.env.SHERLOQ_PANEL_PIPE;
  delete process.env.SHERLOQ_PANEL_ROOT;
  backend=await serve(parseRoots(process.env.SHERLOQ_ASSETS),inputs,{stage,attach});
  if(inputs&&backend.inputs!==(album?album.digest:pairs?pairedManifest:science?panelManifest:photoManifest))throw Error('Unapproved panel');
  if(closing){await backend.close();return;}
  if(android){
    const {openAndroid}=await import('./android.mjs');
    channel=new Channel({emit,inject,cut:disconnected});
    front=await gateway(backend,channel);
    if(closing){await front.close();return;}
    const link=await new Promise(resolve=>{
      bindUsb=resolve;
      send({type:'android-bind',port:Number(new URL(front.origin).port)});
    });
    if(closing)return;
    owner=openAndroid(link,front,channel,{lost,record});
    await owner.ready;
    return;
  }
  owner=launchOwned(pw,target);
  browser=await owner.ready;
  if(closing)return;
  browser.once('disconnected',disconnected);
  channel=new Channel({emit,inject,registry:album?.registry,cut:()=>{void page.close().catch(disconnected);}});
  front=await gateway(backend,channel,album);
  if(closing){await front.close();return;}
  const context=await browser.newContext({locale:'fr-FR',permissions:[],serviceWorkers:'block',acceptDownloads:false});
  // Guardrail for this laboratory only. The protocol works without intercepting
  // a successful request. All resource and work responses come from HTTP.
  await context.route('**/*',route=>{
    const r=route.request();
    if(new URL(r.url()).origin!==front.origin||!['GET','HEAD','POST'].includes(r.method())){
      record({kind:'blocked-request'});return route.abort();
    }
    return route.continue();
  });
  await context.routeWebSocket('**/*',socket=>socket.close());
  page=await context.newPage();
  observe(context);
  const response=await page.goto(front.start,{timeout:30000,waitUntil:'domcontentloaded'});
  if(!response?.ok())throw Error('Local page unavailable');
}

const stream=createInterface({input:process.stdin,crlfDelay:Infinity});
stream.on('line',async line=>{
  if(closing)return;
  let message;
  try {
    if(line.length>2**20)throw Error('Size');
    message=JSON.parse(line);
    if(bindUsb){
      const resume=bindUsb;bindUsb=null;
      resume(message);return;
    }
    if(message.type==='commit')channel.commit(message);
    else {
      if(lateError||message.row?.gpuLaunch!==enabled)throw Error('Launch profile or late error');
      if(android&&(message.collect!==true||message.timeout!==null||message.row?.kind!=='analysis'))
        throw Error('Mobile analysis only');
      if(message.sample)throw Error('Unexpected input');
      const sample=await backend.select(message.row,message.panelBytes);
      delete message.panelBytes;
      if(!closing)channel.assign({...message,sample});
    }
  } catch {
    send({type:'error',message:'Port binding rejected',attempt:channel?.job?.attempt??message?.attempt,...facts()});
    void stop();
  }
});
stream.once('close',stop);
process.stdout.once('error',stop);
process.once('SIGINT',stop);
process.once('SIGTERM',stop);
try{await start();}
catch {
  const message=android?'Android startup refused at '+(owner?.phase??'local binding'):'Local portable session unavailable';
  if(!closing)send({type:'error',message,...facts(),...startup()});
  await stop();
}
