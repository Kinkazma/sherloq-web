// The guard owns one browser. The NDJSON driver never selects a PID or
// passes a shutdown target. IPC disconnect is the entire shutdown protocol.
import {fork} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {basename,isAbsolute,join} from 'node:path';

const path=fileURLToPath(import.meta.url);
export function downloadOptions(env=process.env){
  if(!env.SHERLOQ_OBSERVE_DOWNLOAD)return {};
  if(env.SHERLOQ_OBSERVE_DOWNLOAD!=='1'||env.SHERLOQ_OBSERVE_UI!=='1'||
     !env.TMPDIR||!isAbsolute(env.TMPDIR)||!/^\.work-[a-zA-Z0-9_-]+$/.test(basename(env.TMPDIR)))
    throw RangeError('A dedicated temporary recording folder is required');
  return {downloadsPath:join(env.TMPDIR,'browser-output')};
}
export function launchOptions(target,mode=process.env.SHERLOQ_LAUNCH_GPU) {
  if(mode!==undefined){
    if(target!=='chromium'||mode!=='enabled')throw RangeError('Unexpected graphics launch option');
    return {args:['--enable-gpu']};
  }
  return target==='chrome' ? (process.env.CHROME_PATH ?
    {executablePath:process.env.CHROME_PATH} : {channel:'chrome'}) : {};
}
const typeFor=(pw,target)=>target==='chrome'?pw.chromium:pw[target];
const asError=code=>Object.assign(Error(code),{name:code});
const errCode=error=>{
  const message=String(error?.message??'');
  if (message.includes('Could not find profile folder')) return 'BROWSER_PROFILE_UNAVAILABLE';
  if (/executable .*exist|executable .*found|distribution .*not found/i.test(message))
    return 'BROWSER_EXECUTABLE_MISSING';
  if (error?.name==='TimeoutError') return 'BROWSER_STARTUP_TIMEOUT';
  return 'BROWSER_LAUNCH_FAILED';
};

export function localEndpoint(address) {
  try {
    const url=new URL(address);
    return url.protocol==='ws:' && url.hostname==='127.0.0.1' && !!url.port &&
      !url.username&&!url.password&&!url.search&&!url.hash&&/^\/[a-f0-9]{64}$/.test(url.pathname);
  } catch {return false;}
}

// Always consume both outcomes, even if an operation settles after its limit.
function within(start,ms) {
  return new Promise(resolve=>{
    const timer=setTimeout(()=>resolve(false),ms);
    Promise.resolve().then(start).then(()=>finish(true),()=>finish(false));
    function finish(ok) {clearTimeout(timer);resolve(ok);}
  });
}

export async function confirmClosure(exited,limit=4200) {
  const ok=await within(async()=>{
    if (!await exited) throw asError('BROWSER_OWNER_FAILED');
  },limit);
  if (!ok) throw asError('BROWSER_CLOSURE_UNCONFIRMED');
}

export async function retire(server,grace=1500,limit=2500) {
  if (await within(()=>server.close(),grace)) return true;
  const owned=server.process();
  if (owned.exitCode!==null||owned.signalCode!==null) return true;
  return within(()=>server.kill(),limit);
}

async function guard(target) {
  let stopping=false,server,retiring;
  const detach=()=>{if (process.connected) process.disconnect();};
  function stop() {
    stopping=true;
    if (server && !retiring) {
      retiring=retire(server).then(ok=>{
        detach();
        // Both graceful close and Playwright's own kill operation timed out.
        if (!ok) process.exit(1);
      });
    }
    return retiring;
  }
  process.once('disconnect',stop);
  for(const name of ['SIGINT','SIGTERM','SIGHUP']) process.once(name,stop);
  try {
    const spec=process.env.SHERLOQ_PLAYWRIGHT;
    const pw=await import(spec ? pathToFileURL(spec).href : 'playwright');
    if (!process.connected||stopping) {detach();return;}
    const type=typeFor(pw,target);
    server=await type.launchServer({headless:true,...launchOptions(target),...downloadOptions(),host:'127.0.0.1',port:0,
      wsPath:randomBytes(32).toString('hex'),timeout:30000,
      handleSIGINT:false,handleSIGTERM:false,handleSIGHUP:false});
    if (stopping||!process.connected) return await stop();
    server.once('close',()=>{if(!stopping) detach();});
    const endpoint=server.wsEndpoint();
    if (!localEndpoint(endpoint)) throw Error('Invalid loopback binding');
    process.send({endpoint},error=>{if(error)void stop();});
  } catch(error) {
    if (process.connected&&!stopping) process.send({error:errCode(error)},()=>detach());
    if (server) await stop();
    process.exitCode=1;
  }
}

// On POSIX, Playwright already uses an independent process group for the
// browser. Put its owner outside the driver's group as well. If the driver
// disappears, the owner can still close the exact BrowserServer it created.
export function launchOwned(pw,target) {
  const type=typeFor(pw,target);
  if (process.platform==='win32') {
    const ready=type.launch({headless:true,...launchOptions(target),...downloadOptions()});
    return {ready,close:()=>ready.then(browser=>browser.close())};
  }
  const child=fork(path,[target],{detached:true,execArgv:[],stdio:['ignore','ignore','ignore','ipc']});
  const exited=new Promise(resolve=>{
    child.once('error',()=>resolve(false));
    // fork() with ignored stdio can emit exit without close after an IPC
    // disconnect. No stream data is outstanding when the guard has exited.
    child.once('exit',code=>resolve(code===0));
  });
  const endpoint=new Promise((resolve,reject)=>{
    child.once('message',msg=>{
      if(localEndpoint(msg?.endpoint)) resolve(msg.endpoint);
      else reject(asError(msg?.error??'BROWSER_LAUNCH_FAILED'));
    });
    child.once('disconnect',()=>reject(asError('BROWSER_OWNER_DISCONNECTED')));
    exited.then(()=>reject(asError('BROWSER_OWNER_EXITED')));
  });
  const ready=endpoint.then(async address=>{
    try {return await type.connect(address,{timeout:10000});}
    catch {throw asError('BROWSER_CONNECTION_FAILED');}
  });
  let closing;
  return {ready,close(){
    if (!closing) {
      if (child.connected) child.disconnect();
      closing=confirmClosure(exited).catch(error=>{child.unref();throw error;});
    }
    return closing;
  }};
}

if (process.send && process.argv[1]===path) await guard(process.argv[2]);
