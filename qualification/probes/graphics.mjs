// Local capability experiment. No model or image opened, no product work submitted.
import {isAbsolute} from 'node:path';
import {pathToFileURL} from 'node:url';
import {serve,parseRoots} from '../browser/server.mjs';
import {profile} from '../browser/profile.mjs';

const path=process.env.SHERLOQ_PLAYWRIGHT;
if(path&&!isAbsolute(path))throw Error('Use an absolute module path');
const {chromium}=await import(path?pathToFileURL(path).href:'playwright');
const server=await serve(parseRoots(process.env.SHERLOQ_ASSETS),undefined);
const trial=async(spec)=>{
  const name=spec.id;
  const launch={headless:true,timeout:25000};
  if(spec.channel)launch.channel=spec.channel;
  if(spec.enable)launch.args=['--enable-gpu'];
  if(spec.omitFallback)launch.ignoreDefaultArgs=['--enable-unsafe-swiftshader'];
  const browser=await chromium.launch(launch);
  try{
    const cdp=await browser.newBrowserCDPSession();
    const {gpu,commandLine}=await cdp.send('SystemInfo.getInfo');
    let config=commandLine?.split(/\s+/).filter(t=>t.startsWith('--'))??[];
    if(!config.length){
      try{config=(await cdp.send('Browser.getBrowserCommandLine')).arguments;}
      catch{/* Command line reporting is optional for headless builds. */}
    }
    const flags=config.length?Object.fromEntries(['enable-gpu','disable-gpu','enable-unsafe-swiftshader',
      'enable-unsafe-webgpu','ignore-gpu-blocklist'].map(k=>[k,config.includes('--'+k)])):{};
    await cdp.detach();
    if(flags['enable-unsafe-webgpu']||flags['ignore-gpu-blocklist'])throw Error('Unapproved flag');
    const context=await browser.newContext({acceptDownloads:false,serviceWorkers:'block',
      extraHTTPHeaders:server.headers,permissions:[],locale:'fr-FR'});
    let blocked=0;
    await context.route('**/*',route=>{
      const req=route.request();
      if(req.url()!==server.origin+'/lab/'||req.method()!=='GET'){
        blocked++;return route.abort();
      }
      return route.continue();
    });
    await context.routeWebSocket('**/*',socket=>socket.close());
    const page=await context.newPage();
    const response=await page.goto(server.origin+'/lab/');
    if(!response?.ok())throw Error('Loopback context unavailable');
    const p=await page.evaluate(profile);
    await context.close();
    if(blocked)throw Error('Unexpected request');
    const webgpu=gpu.featureStatus?.webgpu;
    return {name,version:browser.version(),flags,feature:/^[a-z_]+$/.test(webgpu)?webgpu:'unknown',
      secure:p.secure,isolated:p.isolated,api:p.webgpu,request:p.adapterRequest,
      fallback:p.fallback,software:p.software,adapter:p.adapter,arithmetic:p.arithmetic,
      secondary:p.recovery?.arithmetic??null,errors:p.errors,
      webglSoftware:/swiftshader|llvmpipe|software/i.test(p.webgl?.renderer||'')};
  }finally{await browser.close();}
};
try {
  const cases=[{id:'default'},{id:'enable',enable:true},{id:'no-software-opt-in',omitFallback:true},
               {id:'full',channel:'chromium'},{id:'installed',channel:'chrome'}];
  const rows=[];
  for(const spec of [...cases,...[...cases].reverse()]){
    try{rows.push(await trial(spec));}
    catch(e){rows.push({name:spec.id,error:e.name==='TimeoutError'?'timeout':'unavailable'});}
  }
  process.stdout.write(JSON.stringify({schema:'sherloq.gpu-probe/1',rows,productOperationsExecuted:0}));
}finally{await server.close();}
