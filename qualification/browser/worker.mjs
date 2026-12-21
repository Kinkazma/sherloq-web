// One NDJSON stream per browser session, one in-flight job at a time.
// The collection path accepts a task with no implicit computation deadline.
import {createInterface} from 'node:readline';
import {pathToFileURL} from 'node:url';
import {isAbsolute} from 'node:path';
import {parseRoots,serve} from './server.mjs';
import {launchOwned} from './guardian.mjs';

let owner,browser,server,closing=false,failures=[],warnings=[],omittedWarnings=0,omittedFailures=0;
const diagnostics=()=>({
  failures:omittedFailures?[...failures,{kind:'omitted-errors',count:omittedFailures}]:failures,
  warnings:omittedWarnings?[...warnings,{kind:'omitted-requests',count:omittedWarnings}]:warnings,
});
// A late error between jobs belongs to this session. Keep it until the
// following acknowledgement instead of erasing it on the next request.
const beginInterval=()=>{failures=[];warnings=[];omittedFailures=0;omittedWarnings=0;};
const target=process.argv[2];
const send=message=>{if (!closing) process.stdout.write(JSON.stringify(message)+'\n');};
const text=s=>String(s??'').replace(/(?:(?:https?|wss?):\/\/|blob:|file:|data:|\/(?:Users|home|var|private|opt|tmp)\/|[A-Za-z]:[\\/])\S+/ig,'[resource]')
  .replace(/\s+/g,' ').slice(0,240);
const issue=(e,privateData=false)=>{
  if (!privateData && (e?.name==='BROWSER_PROFILE_UNAVAILABLE'||e?.message?.includes('Could not find profile folder')))
    return {type:'error',code:'BROWSER_PROFILE_UNAVAILABLE',message:'Could not find profile folder.'};
  return {type:'error',code:e?.name??'Error',message:privateData?'Input or execution error':text(e?.message??e)};
};

async function close() {
  if (closing) return;
  closing=true;
  process.stdin.destroy();
  const results=await Promise.allSettled([owner?.close(),server?.close()]);
  // Distinct from a lost page. A failed cleanup always stops the supervisor.
  if(results.some(item=>item.status==='rejected'))process.exitCode=75;
}

async function start() {
  if (!['chrome','chromium','firefox','webkit'].includes(target)) throw Error('Unsupported browser');
  const spec=process.env.SHERLOQ_PLAYWRIGHT;
  if (spec && !isAbsolute(spec)) throw Error('Expected absolute Playwright module path');
  // Keep the private browser control channel out of protocol/debug logs
  // and ensure that even a direct CLI execution uses no loopback proxy.
  delete process.env.DEBUG;
  delete process.env.NODE_DEBUG;
  delete process.env.PWDEBUG;
  process.env.NO_PROXY=process.env.no_proxy='127.0.0.1,localhost';
  const pw=await import(spec ? pathToFileURL(spec).href : 'playwright');
  server=await serve(parseRoots(process.env.SHERLOQ_ASSETS),process.env.SHERLOQ_INPUTS,
    {nestedWorkerCookie:target==='firefox'});
  if (closing) return;
  const type=target==='chrome'?pw.chromium:pw[target];
  owner=launchOwned(pw,target);
  browser=await owner.ready;
  browser.once('disconnected',()=>{
    if (!closing) {process.exitCode=1;void close();}
  });
  let privateData=false;
  const record=event=>{if (failures.length<12) failures.push(event);else omittedFailures++;};
  async function createPage() {
    const context=await browser.newContext({acceptDownloads:false,serviceWorkers:'block',
      extraHTTPHeaders:server.headers,permissions:[],locale:'fr-FR'});
    const page=await context.newPage();
    await context.route('**/*',route=>{
      const req=route.request();
      if (new URL(req.url()).origin!==server.origin || !['GET','HEAD'].includes(req.method())) {
        record({kind:'blocked-request'});
        return route.abort();
      }
      return route.continue();
    });
    await context.routeWebSocket('**/*',socket=>socket.close());
    context.on('page',p=>{if(p!==page) void p.close().catch(()=>{});});
    const resource=url=>{
      const parsed=new URL(url);
      return parsed.origin===server.origin && !parsed.pathname.startsWith('/samples/') ?
        parsed.pathname.split('/').pop().slice(0,90) : '[resource]';
    };
    const responses=new WeakMap();
    page.on('response',response=>{
      responses.set(response.request(),response.status());
      if (response.status()>=400) record({kind:'response',status:response.status(),file:resource(response.url())});
    });
    page.on('requestfailed',request=>{
      const cause=text(request.failure()?.errorText);
      const event={kind:'request',file:resource(request.url()),cause,
        status:responses.get(request)??null,range:'range' in request.headers()};
      if (/ERR_ABORTED|NS_BINDING_ABORTED|cancelled/i.test(cause)) {
        if (warnings.length<8) warnings.push(event);else omittedWarnings++;
      } else record(event);
    });
    page.on('pageerror',error=>record({kind:'exception',code:error.name,...(!privateData&&{detail:text(error.message)})}));
    page.on('crash',()=>record({kind:'crash'}));
    await page.exposeFunction('labProgress',(attempt,detail)=>{
      if (privateData && detail.checkpoint) redact(detail.checkpoint.output);
      send({type:'progress',attempt,detail,...(detail.checkpoint && {failures,warnings})});
    });
    await page.goto(server.origin+'/lab/');
    return page;
  }
  if (closing) return;
  const page=await createPage();
  const session=await page.evaluate(async()=>{
    globalThis.agent=await import('./browser/engine.mjs');
    return globalThis.agent.initialize();
  });
  let chromiumGPU=null;
  if (type===pw.chromium) {
    try {
      const cdp=await browser.newBrowserCDPSession();
      const {gpu,commandLine}=await cdp.send('SystemInfo.getInfo');
      let flags=commandLine?.split(/\s+/).filter(t=>t.startsWith('--'))??[];
      if(!flags.length){
        try{flags=(await cdp.send('Browser.getBrowserCommandLine')).arguments;}
        catch{/* Optional. A requested flag is not an observed one. */}
      }
      chromiumGPU={features:gpu.featureStatus?.webgpu,renderer:text(gpu.auxAttributes?.glRenderer),
        enableGpuFlag:flags.length?flags.includes('--enable-gpu'):null};
      await cdp.detach();
    } catch { /* Optional data, never used to prove an operation. */ }
  }
  if(process.env.SHERLOQ_LAUNCH_GPU==='enabled'){
    if(chromiumGPU?.enableGpuFlag===false)throw Error('Missing requested GPU flag');
    session.hardware.gpuLaunch='enabled';
  }
  send({type:'ready',target,version:browser.version(),platform:process.platform,arch:process.arch,
    inputs:server.inputs,chromiumGPU,...session,...diagnostics()});
  beginInterval();
  return async line=>{
    let attempt;
    // This timer runs in the driver even if the page event loop is unavailable.
    const beat=setInterval(()=>send({type:'progress',attempt,detail:{phase:'heartbeat',source:'driver'}}),2500);
    try {
      const job=JSON.parse(line);
      if(job.row?.gpuLaunch!==session.hardware.gpuLaunch)throw Error('Wrong launch profile');
      if (job.attempt!==undefined && !/^[a-f0-9]{32}$/.test(job.attempt)) throw Error('Invalid attempt');
      attempt=job.attempt;
      privateData=job.row?.sample!==undefined;
      if (!job.row || typeof job.row.id!=='string' || !job.modes?.length ||
          !Array.isArray(job.modes) || !job.modes.every(m=>['cpu','auto','webgpu','mixed','accelerated'].includes(m)) ||
          new Set(job.modes).size!==job.modes.length ||
          !(job.collect===true&&job.timeout===null) &&
          (!Number.isSafeInteger(job.timeout) || job.timeout<1 || job.timeout>2147483647))
        throw Error('Invalid job');
      const sample=await server.select(job.row);
      let result;
      if (['proxy','studio','views'].includes(job.row.kind)) {
        const ui=await createPage();
        try {
          result=await ui.evaluate(async input=>{
            if(input.row.kind==='studio')return (await import('./browser/studio.mjs')).testStudio(input);
            if(input.row.kind==='views')return (await import('./browser/views.mjs')).testViews(input);
            return (await import('./browser/proxy.mjs')).testProxy(input);
          },{...job,sample,hardware:session.hardware});
        } finally {await ui.context().close();}
      } else result=await page.evaluate(input=>globalThis.agent.testCase(input),{...job,sample});
      if (privateData) for (const output of result.results) redact(output);
      send({type:'result',attempt,result,...diagnostics()});
    } catch (e) {
      send({...issue(e,privateData),attempt,...diagnostics()});
    } finally {clearInterval(beat);beginInterval();server.clear();}
  };
}

// A private source can contain arbitrary strings even in an error message.
function redact(output) {
  for (const row of [output,...output.outputs]) {
    for (const e of [row.error,row.cleanupError]) if (e) delete e.message;
  }
}

async function main() {
  let pending=false;
  const stream=createInterface({input:process.stdin,crlfDelay:Infinity});
  const stop=()=>void close();
  process.stdout.once('error',stop);
  process.once('SIGINT',stop);
  process.once('SIGTERM',stop);
  stream.once('close',stop);
  try {
    const execute=await start();
    if (closing) {
      await Promise.allSettled([owner?.close(),server?.close()]);
      return;
    }
    stream.on('line',line=>{
      if (closing) return;
      if (pending || line.length>2**20) {
        send({type:'error',message:'One bounded request at a time',failures,warnings});
        return;
      }
      pending=true;
      void execute(line).finally(()=>{pending=false;});
    });
  } catch (e) {
    if (closing) return;
    send({...issue(e),failures,warnings});
    process.exitCode=1;
    await close();
  }
}

await main();
