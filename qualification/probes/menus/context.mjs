// One empty UI context on the private loopback server. The caller owns its
// lifetime, including failures between allocation and completion of startup.
import {watchPanelScripts} from '../observed/worker.mjs';
import {prefix} from '../../browser/server.mjs';

export async function openPage(browser,server,observer,scripts,onContext=()=>{}){
  if(!/^http:\/\/127\.0\.0\.1:\d+$/.test(server.origin)||server.inputs!==null||
      !Array.isArray(scripts)||scripts.length)throw Error('Expected an empty local menu');
  const context=await browser.newContext({acceptDownloads:false,serviceWorkers:'block',
    permissions:[],extraHTTPHeaders:server.headers,locale:'fr-FR'});
  onContext(context);
  await context.route('**/*',route=>observer.permit(route.request())?route.continue():route.abort());
  await context.routeWebSocket('**/*',socket=>{observer.refuse('websocket');socket.close();});
  const page=await context.newPage();
  observer.watch(context,page);
  watchPanelScripts(page,server.origin,scripts);
  const root=server.origin+'/lab/';
  const res=await page.goto(root);
  if(!res?.ok()||page.url()!==root)throw Error('Page unavailable');
  const ready=await page.evaluate(async()=>(await import('./browser/engine.mjs')).initialize());
  ready.assets['tool-workspace.js']=await page.evaluate(async root=>{
    const response=await fetch(root+'tool-workspace.js',{cache:'no-store'});
    if(!response.ok)throw Error('Missing workspace asset');
    const digest=await crypto.subtle.digest('SHA-256',await response.arrayBuffer());
    return Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
  },prefix);
  return {context,page,ready};
}
