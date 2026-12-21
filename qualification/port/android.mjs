// Only the browser's version and a context created on this connection.
// No target enumeration, default profile, browser shutdown or script injection.
import {EventEmitter} from 'node:events';
import {watchLoopExit} from './channel.mjs';

const check=ok=>{if(!ok)throw Error('Android session unavailable');};
const token=value=>typeof value==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(value);

export function openAndroid(link,front,channel,{lost,record},io=globalThis){
  check(link?.type==='android-connect'&&Number.isInteger(link.port)&&link.port>=1024&&link.port<=65535&&
        ['arm64-v8a','armeabi-v7a','x86_64','x86'].includes(link.arch));
  const identity={platform:'android',arch:link.arch};
  const abort=new AbortController(),pending=new Map(),page=new EventEmitter();
  let socket,context,target,session,seq=0,stopping=false,closed=false,closeTask,phase='browser endpoint';
  const stop=message=>{if(!stopping)lost(channel.job?.attempt,message);};
  const disconnected=()=>{
    if(closed)return;
    closed=true;
    for(const entry of pending.values())entry.reject(Error('Chrome disconnected'));
    pending.clear();
    stop('Android observation link lost');
  };
  const call=(method,params={},sessionId)=>new Promise((resolve,reject)=>{
    check(!closed&&socket.readyState===1);
    const id=++seq;
    pending.set(id,{resolve,reject,sessionId});
    socket.send(JSON.stringify({id,method,params,sessionId}));
  });
  const owned=(method,params)=>{check(session);return call(method,params,session);};
  const main={url:()=>main.href};
  page.mainFrame=()=>main;
  watchLoopExit(page,channel,lost);
  const handle=async({id,method,params:p={},error,result,sessionId})=>{
    if(id!==undefined){
      const entry=pending.get(id);
      check(entry&&entry.sessionId===sessionId);
      pending.delete(id);
      if(error||!result)entry.reject(Error('Chrome declined a required operation'));
      else entry.resolve(result);
      return;
    }
    if(stopping||!session)return;
    if(method==='Target.detachedFromTarget'&&p.sessionId===session)return stop('Android target detached');
    if(sessionId!==session)return;
    if(method==='Inspector.targetCrashed'||method==='Inspector.detached'){
      if(method==='Inspector.targetCrashed')record({kind:'crash'});
      return stop(method==='Inspector.targetCrashed'?'Android page crash':'Android inspector detached');
    }
    if(method==='Fetch.requestPaused'){
      const req=p.request;
      const allow=new URL(req.url).origin===front.origin&&['GET','HEAD','POST'].includes(req.method);
      if(!allow)record({kind:'blocked-request'});
      // Interception is confined to this page. Never forward a request body or credential.
      await owned(allow?'Fetch.continueRequest':'Fetch.failRequest',
        {requestId:p.requestId,...(!allow&&{errorReason:'BlockedByClient'})});
    }
    if(method==='Page.frameNavigated'&&!p.frame.parentId){
      main.href=p.frame.url+(p.frame.urlFragment??'');
      if(main.href.startsWith('about:blank#sherloq-stop/'))page.emit('framenavigated',main);
      else if(main.href!==front.start&&main.href!==front.origin+'/lab/'&&
              !(main.href==='about:blank'&&phase==='guards'))stop('Android page left the lab');
    }
  };
  async function start(){
    const host='127.0.0.1:'+link.port;
    const version=await io.fetch('http://'+host+'/json/version',{redirect:'error',signal:abort.signal});
    check(version.ok);
    const url=new URL((await version.json()).webSocketDebuggerUrl);
    check(!stopping&&url.protocol==='ws:'&&url.host===host&&!url.username&&!url.password&&
      !url.search&&!url.hash&&/^\/devtools\/browser(?:\/[0-9a-f-]{16,64})?$/i.test(url.pathname));
    socket=new io.WebSocket(url.href);
    await new Promise((resolve,reject)=>{
      socket.addEventListener('open',resolve,{once:true});
      const fail=()=>{reject(Error('Android link lost'));disconnected();};
      socket.addEventListener('close',fail);
      socket.addEventListener('error',fail);
      socket.addEventListener('message',e=>{
        const invalid=()=>stop('Android observation failed');
        try{handle(JSON.parse(e.data)).catch(invalid);}
        catch{invalid();}
      });
    });
    phase='browser identity';
    const info=await call('Browser.getVersion');
    const versionNumber=/^Chrome\/(\d+\.\d+\.\d+\.\d+)$/.exec(info.product)?.[1];
    check(!stopping&&versionNumber&&/\bAndroid\b/.test(info.userAgent));
    identity.version=versionNumber;
    phase='temporary context';
    context=(await call('Target.createBrowserContext',{disposeOnDetach:true})).browserContextId;
    check(!stopping&&token(context));
    await call('Browser.setDownloadBehavior',{browserContextId:context,behavior:'deny'});
    phase='isolated page';
    target=(await call('Target.createTarget',{browserContextId:context,url:'about:blank'})).targetId;
    check(!stopping&&token(target));
    const {targetInfo}=await call('Target.getTargetInfo',{targetId:target});
    check(targetInfo?.browserContextId===context&&targetInfo.targetId===target&&
          targetInfo.type==='page'&&targetInfo.url==='about:blank');
    session=(await call('Target.attachToTarget',{targetId:target,flatten:true})).sessionId;
    check(!stopping&&token(session));
    phase='guards';
    for(const method of ['Inspector.enable','Page.enable','Fetch.enable'])await owned(method);
    await owned('Network.setBypassServiceWorker',{bypass:true});
    check(!stopping);
    phase='navigation';
    const nav=await owned('Page.navigate',{url:front.start});
    check(!nav.errorText&&!nav.isDownload&&token(nav.frameId));
  }
  async function retire(){
    stopping=true;
    abort.abort();
    let timer;
    try{
      if(token(context)){
        await Promise.race([call('Target.disposeBrowserContext',{browserContextId:context}),
          new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Unconfirmed disposal')),1800);})]);
      }
    }finally{
      clearTimeout(timer);
      socket?.close();
      disconnected();
    }
  }
  return {identity,ready:start(),get phase(){return phase;},close:()=>closeTask??=retire()};
}
