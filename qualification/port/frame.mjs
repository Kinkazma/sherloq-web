// One visible, same-origin document per UI job. This isolates the DOM and
// module realm, not the browser profile or same-origin storage.
const hostPath='/lab/',framePath='/lab/frame/',entry='__sherloqUIFrame';
const invoke=Object.freeze({
  proxy:async job=>(await import('/lab/browser/proxy.mjs')).testProxy(job),
  studio:async job=>(await import('/lab/browser/studio.mjs')).testStudio(job),
  views:async job=>(await import('/lab/browser/views.mjs')).testViews(job)
});
const problem=code=>Object.assign(new Error(code),{code});
const at=(win,path)=>{
  try{
    const url=new URL(win.location.href);
    // runtime-context.js adds this UUID with history.replaceState in the
    // host AND in the child as soon as the production modules are loaded.
    const tail=/^\?sherloqSession=[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(url.search)?url.search:'';
    return ['http:','https:'].includes(url.protocol)&&['127.0.0.1','[::1]','localhost'].includes(url.hostname)&&
      url.href===url.origin+path+tail;
  }catch{return false;}
};
const childOf=(child,host)=>at(child,framePath)&&at(host,hostPath)&&child.parent===host&&
  child!==host&&child.location.origin===host.location.origin;

// Null is an explicit collection contract. Never coerce it to zero or send
// an infinite number through JSON. Timed historical jobs keep their limit.
export function validTiming({timeout,collect}){
  return (collect===undefined||typeof collect==='boolean')&&
    (timeout===null?collect===true:Number.isSafeInteger(timeout)&&timeout>0&&timeout<=2147483647);
}

function input(job,hardware){
  const {row,modes,attempt,timeout,sample}=job;
  const lesson=row.kind==='studio'&&row.params?.scenario==='tutorial-ela'&&row.fixture==='tutorial-ela';
  if(!Object.hasOwn(invoke,row.kind)||typeof row.kind!=='string'||
     !validTiming(job)||
     typeof row.id!=='string'||!/^[a-zA-Z0-9_.-]{1,256}$/.test(row.id)||
     typeof attempt!=='string'||!/^[a-f0-9]{32}$/.test(attempt)||
     !Array.isArray(modes)||!modes.length||new Set(modes).size!==modes.length||
     ![...modes].every(m=>['cpu','auto','webgpu','mixed','accelerated'].includes(m))||
     row.kind!=='proxy'&&(modes.length!==1||modes[0]!=='auto')||
     sample!=null||row.sample!==undefined||row.expectedReferences?.length||row.auxiliaryHashes!==undefined||
     row.fixtureSource!==undefined&&row.fixtureSource!==(lesson?'lesson':'synthetic')||
     !lesson&&(row.inputHashes!==undefined||row.native!==undefined||
       !['color-chart','jpeg-edit','edges'].includes(row.fixture)))throw problem('FRAME_INPUT');
  // The studio module checks the exact pinned lesson digest and dimensions.
  // Never send transport credentials, input manifests or a machine identity.
  const select=(obj,keys)=>Object.fromEntries(keys.filter(k=>Object.hasOwn(obj,k)).map(k=>[k,obj[k]]));
  const fields=['id','kind','config','operation','runnable','sizeMP','fixture','fixtureSource','seed',
    'series','portableControl','jpegComponents','native','inputHashes',row.kind==='proxy'?'gesture':'params'];
  return structuredClone({row:select(row,fields),modes,attempt,timeout,...(job.collect===true&&{collect:true}),
    hardware:select(hardware??{},['adapter','software','fallback','arithmetic'])});
}

// Only the explicitly served module in the child document installs an entry.
// The parent invokes it directly. No message listener, URL parameter or script
// string can select a module, and a document cannot run a second case.
function install(child){
  let used=false;
  Object.defineProperty(child,entry,{value:async(job,relay)=>{
    if(used||!childOf(child,child.parent)||typeof relay!=='function')throw problem('FRAME_CONTEXT');
    used=true;
    const payload=input(job,job.hardware);
    Object.defineProperty(child,'labProgress',{configurable:true,value:relay});
    try{return await invoke[payload.row.kind](payload);}
    finally{delete child.labProgress;}
  }});
}
if(at(globalThis.window,framePath)&&childOf(window,window.parent))install(window);

let active=false;
export async function uiCase(job,hardware,progress){
  const host=globalThis.window;
  if(!at(host,hostPath)||!host.document?.body)throw problem('FRAME_CONTEXT');
  if(active)throw problem('FRAME_BUSY');
  const start=performance.now();
  let payload;
  try{payload=input(job,hardware);}catch{throw problem('FRAME_INPUT');}
  if(typeof progress!=='function')throw problem('FRAME_INPUT');
  const {row,modes,attempt,timeout}=payload;
  const expired=()=>timeout!==null&&performance.now()-start>=timeout;
  const frame=host.document.createElement('iframe');
  const events=new AbortController(),options={signal:events.signal};
  let timer,closed=false,loaded=false;
  active=true;
  try{
    return await new Promise((resolve,reject)=>{
      const fail=code=>{closed=true;reject(problem(code));};
      const resize=()=>{
        frame.style.width=host.innerWidth+'px';
        frame.style.height=host.innerHeight+'px';
      };
      const relay=async(id,detail)=>{
        if(closed)return;
        if(expired())return fail('FRAME_TIMEOUT');
        if(id!==attempt)return fail('FRAME_PROGRESS');
        try{await progress(id,structuredClone(detail));}
        catch{fail('FRAME_PROGRESS');}
      };
      const navigation=()=>fail('FRAME_CONTEXT');
      const ready=async()=>{
        if(closed)return;
        if(loaded)return navigation();
        loaded=true;
        if(expired())return fail('FRAME_TIMEOUT');
        try{
          const child=frame.contentWindow;
          if(!childOf(child,host)||child.frameElement!==frame)return navigation();
          if(!Object.hasOwn(child,entry)||typeof child[entry]!=='function')return fail('FRAME_LOAD');
          child.addEventListener('pagehide',navigation,options);
          const output=await child[entry](payload,relay);
          if(closed)return;
          if(expired())return fail('FRAME_TIMEOUT');
          if(!frame.isConnected||frame.contentWindow!==child||!childOf(child,host))return navigation();
          const result=structuredClone(output);
          if(result?.id!==row.id||!Array.isArray(result.results)||result.results.length!==modes.length||
             !modes.every((m,i)=>result.results[i]?.requested===m))return fail('FRAME_EXECUTION');
          closed=true;
          resolve(result);
        }catch{fail('FRAME_EXECUTION');}
      };
      if(timeout!==null)timer=setTimeout(()=>fail('FRAME_TIMEOUT'),Math.max(0,timeout-(performance.now()-start)));
      host.addEventListener('pagehide',navigation,options);
      host.addEventListener('resize',resize,options);
      frame.addEventListener('error',()=>fail('FRAME_LOAD'),options);
      frame.addEventListener('load',ready,options);
      frame.title='SHERLOQ Web';
      frame.style.cssText='position:fixed;inset:0;display:block;border:0;margin:0;padding:0;z-index:2147483647';
      resize();
      frame.src=host.location.origin+framePath;
      host.document.body.append(frame);
    });
  }finally{
    closed=true;
    clearTimeout(timer);
    events.abort();
    frame.remove();
    active=false;
  }
}
