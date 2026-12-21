// One private context and one command. Only the local plan supplies the gesture.
import {readFileSync} from 'node:fs';
import {basename,isAbsolute,join} from 'node:path';
import {createInterface} from 'node:readline';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {launchOwned} from '../../browser/guardian.mjs';
import {parseRoots,serve} from '../../browser/server.mjs';
import {openPage} from '../menus/context.mjs';
import {createPageGuard,finishSingle} from '../observed/worker.mjs';
import {watchInterface} from '../observed/activity.mjs';
import {isLocalSession} from './measure.mjs';

const schema='sherloq.panel-gesture/1';
const plan=JSON.parse(readFileSync(new URL('./cases.json',import.meta.url),'utf8'));
const extra=JSON.parse(readFileSync(new URL('../controls/cases.json',import.meta.url),'utf8'));
const scenarios=new Set([...plan.cases,...extra.cases].map(({tool})=>{
  if(typeof tool!=='string'||!/^[a-z][a-zA-Z0-9.-]{0,62}$/.test(tool)||
     tool==='file.similarity'||tool==='original')throw Error('Invalid parameter tool');
  return 'parameter-'+tool;
}));
if(plan.schema!=='sherloq.panel-gestures/1'||extra.schema!=='sherloq.panel-controls/1'||
   !scenarios.size||scenarios.size!==plan.cases.length+extra.cases.length)
  throw Error('Invalid parameter plan');

export function settings(target,env,platform=process.platform){
  const tmp=env.TMPDIR,spec=env.SHERLOQ_PLAYWRIGHT,gpu=env.SHERLOQ_LAUNCH_GPU;
  if(!['chromium','firefox','webkit'].includes(target)||env.SHERLOQ_PARAMETER!=='1'||
     env.SHERLOQ_OBSERVE_UI!=='1'||['INPUTS','OBSERVE_COUNT','OBSERVE_SERIES','OBSERVE_DOWNLOAD',
       'MENU_WINDOW','MENU_NAMES'].some(k=>env['SHERLOQ_'+k]!==undefined)||
     !tmp||!isAbsolute(tmp)||!/^\.work-[a-zA-Z0-9_-]+$/.test(basename(tmp))||tmp!==env.TEMP||tmp!==env.TMP||
     gpu!==undefined&&(target!=='chromium'||gpu!=='enabled')||spec&&!isAbsolute(spec))
    throw Error('Invalid isolated worker settings');
  if(target==='firefox'&&platform==='darwin'&&
     (env.HOME!==join(tmp,'home')||env.CFFIXED_USER_HOME!==env.HOME))throw Error('Expected private home');
  return {paths:parseRoots(env.SHERLOQ_ASSETS),gpu:gpu==='enabled',spec};
}

async function command(line){
  if(!line||Buffer.byteLength(line)>512)throw Error('Invalid command size');
  const job=JSON.parse(line);
  // The host sends four plain strings. No repeated keys, payload or alternate script.
  if(job?.type!=='witness'||job.requested!=='auto'||typeof job.attempt!=='string'||
     !/^[a-f0-9]{32}$/.test(job.attempt)||typeof job.interaction!=='string'||
     Object.keys(job).length!==4||line.replace(/[ \t]/g,'')!==JSON.stringify(job))
    throw Error('Invalid parameter command');
  if(!scenarios.has(job.interaction)&&!(job.interaction.startsWith('parameter-')&&job.interaction.includes('--')&&
      (await import('../fields/recipes.mjs')).fieldCase(job.interaction)))throw Error('Invalid parameter command');
  return job;
}

const send=message=>new Promise((resolve,reject)=>process.stdout.write(JSON.stringify(message)+'\n',
  error=>error?reject(error):resolve()));

// Bound the UTF-8 bytes that will actually reach the journal. Never attach a
// free-form exception to an incident or silently encode a non-finite value as null.
function bounded(value,limit){
  if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Expected object');
  const raw=JSON.stringify(value,(_,v)=>{
    if(typeof v==='number'&&!Number.isFinite(v))throw Error('Invalid value');
    return v;
  });
  if(Buffer.byteLength(raw)>limit)throw Error('Oversized observation');
  return JSON.parse(raw);
}

async function mount(){
  if(self!==top||'labWorkspace' in globalThis)throw Error('Expected empty workspace');
  globalThis.labWorkspace=await (await import('./browser/proxy.mjs')).openWorkspace();
  await document.fonts.ready;
  await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
}

export async function runParameter({target,owner,server,lines,measure,gpu=false,emit=send}){
  let context,page,closed=false,closing,job,answer,armed=false,received=false,active=false;
  let index=0,step='mount',incident,notify,lossNotice;
  const scripts=[],interrupt=new Promise(resolve=>{notify=resolve;});
  const stop=reason=>{incident??=reason;notify();};
  const observer=createPageGuard(server.origin,{onLoss(){
    stop('page-loss');
    if(active)lossNotice=write('page-loss',{}).catch(()=>{});
  }});
  const {guard}=observer;
  const close=()=>closing??=observer.close(context,owner,server);
  const cancel=()=>void close().finally(()=>process.exit(guard.closed?1:75));
  process.once('SIGINT',cancel);
  process.once('SIGTERM',cancel);
  // Install the listener before readiness. Never wait for EOF after a task.
  const first=new Promise(resolve=>{
    lines.on('line',line=>{
      if(!armed||received){stop('unexpected-command');resolve('');return;}
      received=true;
      resolve(line);
    });
    lines.once('close',()=>resolve(null));
  });
  async function write(phase,facts){
    index++;
    await emit({type:'progress',attempt:job.attempt,detail:{phase,index,requested:'auto',
      observation:observer.milestone(phase,index,facts)}});
  }
  async function progress(phase,facts={}){
    if(!active||incident)throw Error('Inactive gesture');
    try{
      // Reserve the last marker for page loss, even if the renderer never replies.
      if(typeof phase!=='string'||!/^[a-zA-Z0-9._-]{1,60}$/.test(phase)||phase==='page-loss'||
         index>=179||Object.hasOwn(facts,'pageEvents'))throw Error('Bad milestone');
      const sample=bounded(facts,4096);
      step=phase;
      await write(phase,sample);
    }catch(error){
      // Reject the caller but let its finally wait for work it already sent.
      // A real page loss, confirmed dependency wait or cancellation can still
      // retire the session independently of that wait.
      incident??='milestone';
      throw error;
    }
  }
  async function run(){
    await progress('mount');
    await page.setViewportSize({width:1440,height:900});
    const url=page.url();
    if(!isLocalSession(url,server.origin)||incident){stop('mount-address');return;}
    await page.evaluate(mount);
    await progress('mounted');
    if(page.url()!==url||incident){stop('workspace-moved');return;}
    const result=await measure(page,job.interaction,progress);
    if(result?.schema!==schema||result.scenario!==job.interaction||
       !['finished','failed','excluded'].includes(result.status)){stop('reply-unbound');return;}
    try{return bounded(result,256*1024);}
    catch{stop('reply-invalid');}
  }
  try{
    const browser=await owner.ready;
    if(browser.contexts().length)throw Error('Expected empty browser');
    const opened=await openPage(browser,server,observer,scripts,ctx=>{
      context=ctx;
      ctx.once('close',()=>{closed=true;});
    });
    page=opened.page;
    const {ready}=opened;
    if(incident||opened.context!==context||page.context()!==context||browser.contexts().length!==1||
       context.pages().length!==1||!ready.assets['tool-workspace.js'])throw Error('Unavailable workspace');
    if(gpu)ready.hardware.gpuLaunch='enabled';
    armed=true;
    await emit({...ready,type:'ready',target,version:browser.version(),platform:process.platform,
      arch:process.arch,inputs:null});
    const line=await first;
    if(line!==null){
      job=await command(line);
      active=true;
      if(!incident){
        try{answer=await Promise.race([watchInterface(page,job,guard,emit,run,
          runtime=>({schema,scenario:job.interaction,status:'excluded',step,reason:'dependency-wait',runtime})),interrupt]);}
        catch{stop('driver');}
      }
    }
  }finally{
    active=false;
    lines.close();
    await close();
    process.removeListener('SIGINT',cancel);
    process.removeListener('SIGTERM',cancel);
  }
  if(!job)return guard.closed?0:75;
  await lossNotice;
  guard.workspaceScripts=await Promise.all(scripts);
  guard.parameterContext={closeEvent:closed,pageClosed:page.isClosed()};
  if(!closed||!page.isClosed())guard.closed=false;
  if(incident){
    // A broken milestone must not be copied back with the rejected payload.
    // Retain only the independently observed release state, if available.
    const tail=answer?.release;
    const release=incident==='milestone'&&['idle','binding'].includes(tail?.signal)&&
      typeof tail.seenBusy==='boolean'&&typeof tail.seenPending==='boolean'?
      {signal:tail.signal,seenBusy:tail.seenBusy,seenPending:tail.seenPending}:null;
    answer={schema,scenario:job.interaction,status:'failed',step,reason:incident,
      ...(release?{release}:answer?.releaseUnconfirmed===true?{releaseUnconfirmed:true}:{})};
  }
  return finishSingle({attempt:job.attempt,guard,answer},emit);
}

async function start(target){
  if(process.argv.length!==3)throw Error('Expected browser target');
  const env=process.env;
  const {paths,gpu,spec}=settings(target,env);
  env.NO_PROXY=env.no_proxy='127.0.0.1,localhost';
  for(const name of Object.keys(env))if(/^(?:https?_proxy|all_proxy|debug|pwdebug|node_debug)$/i.test(name))
    delete env[name];
  const {measure}=await import('./measure.mjs');
  const pw=await import(spec?pathToFileURL(spec).href:'playwright');
  const server=await serve(paths,null,{nestedWorkerCookie:target==='firefox'});
  let owner;
  try{owner=launchOwned(pw,target);}
  catch(error){await server.close();throw error;}
  return runParameter({target,owner,server,measure,gpu,
    lines:createInterface({input:process.stdin,crlfDelay:Infinity})});
}

if(process.argv[1]===fileURLToPath(import.meta.url)){
  try{process.exit(await start(process.argv[2]));}
  catch{
    await send({type:'error',code:'PARAMETER_WORKER',message:'Parameter worker stopped'});
    process.exit(1);
  }
}
