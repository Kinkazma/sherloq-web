// Chromium only. No sample directory, download path, accelerated launch or
// result-following command is accepted by this worker.
import {createInterface} from 'node:readline';
import {isAbsolute} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {launchOwned} from '../../browser/guardian.mjs';
import {serve,parseRoots} from '../../browser/server.mjs';
import {interact} from '../../interaction/dispatch.mjs';
import {runMenuWindow,menuOrder} from './window.mjs';

const emit=message=>new Promise((resolve,reject)=>process.stdout.write(JSON.stringify(message)+'\n',
  error=>error?reject(error):resolve()));

export async function finishOwner(browser,owner,server){
  const connected=browser?.isConnected()===true;
  const results=await Promise.allSettled([owner,server].map(async obj=>obj?.close()));
  return connected&&!!owner&&!!server&&results.every(r=>r.status==='fulfilled');
}

async function start(){
  const env=process.env,count=Number(env.SHERLOQ_MENU_WINDOW),names=JSON.parse(env.SHERLOQ_MENU_NAMES);
  menuOrder(count,names);
  if(process.argv.length!==2||env.SHERLOQ_INPUTS||env.SHERLOQ_LAUNCH_GPU||env.SHERLOQ_OBSERVE_DOWNLOAD)
    throw Error('Unsupported settings');
  env.NO_PROXY=env.no_proxy='127.0.0.1,localhost';
  for(const key of Object.keys(env))if(/^(?:https?_proxy|all_proxy|debug|pwdebug|node_debug)$/i.test(key))
    delete env[key];
  const spec=env.SHERLOQ_PLAYWRIGHT;
  if(spec&&!isAbsolute(spec))throw Error('Playwright module path must be absolute');
  const pw=await import(spec?pathToFileURL(spec).href:'playwright');
  const server=await serve(parseRoots(env.SHERLOQ_ASSETS));
  let browser,owner,closing;
  const lines=createInterface({input:process.stdin,crlfDelay:Infinity});
  const close=()=>closing??=finishOwner(browser,owner,server);
  const cancel=()=>void close().finally(()=>process.exit(75));
  process.once('SIGINT',cancel);
  process.once('SIGTERM',cancel);
  try{
    if(server.inputs!==null)throw Error('Unexpected input');
    owner=launchOwned(pw,'chromium');
    browser=await owner.ready;
    const announce=ready=>emit({type:'ready',target:'chromium',version:browser.version(),
      platform:process.platform,arch:process.arch,inputs:null,...ready});
    const confirmed=await runMenuWindow({count,names,browser,server,lines,announce,emit,close,interact});
    return confirmed?0:75;
  }finally{
    await close();
    lines.close();
    process.removeListener('SIGINT',cancel);
    process.removeListener('SIGTERM',cancel);
  }
}

if(process.argv[1]===fileURLToPath(import.meta.url)){
  try{process.exit(await start());}
  catch{
    await emit({type:'error',code:'MENU_WINDOW',message:'Menu window stopped'});
    process.exit(1);
  }
}
