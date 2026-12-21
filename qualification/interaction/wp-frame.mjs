import {flow} from './flow.mjs';

// Selected, public output of WordPress core APIs with a synthetic request.
// There is no PHP runtime, site, editor, database or site configuration here.
// The endpoint digest is historical. The live application identifies itself
// independently in each frame. Isolation is supplied by the lab server.
const reference={
  mode:'recorded-php',browser:'public-mount',wordpress:'7.1',php:'8.3.32',
  extension:'0.34.0',block:true,shortcode:true,api:3,editor:true,status:200,
  endpoint:'41c8c5bc552518b6d7b066a0cbe2da0c5dc2cee161893c9f1923b52abac6a6e1'
};
const frames=[
  {label:'block',lang:'fr',height:560,markup:"<iframe class=\"sherloq-browser-frame\" title=\"SHERLOQ Browser Lab\" src=\"https://lab.invalid/wp-content/plugins/sherloq-browser/assets/app.php?v=0.34.0#lang=fr&#038;home=https%3A%2F%2Flab.invalid%2F\" style=\"display:block;width:100%;height:560px;border:0;border-radius:12px\" loading=\"lazy\" allow=\"fullscreen\"></iframe>"},
  {label:'shortcode',lang:'en',height:1600,markup:"<iframe class=\"sherloq-browser-frame\" title=\"SHERLOQ Browser Lab\" src=\"https://lab.invalid/wp-content/plugins/sherloq-browser/assets/app.php?v=0.34.0#lang=en&#038;home=https%3A%2F%2Flab.invalid%2F\" style=\"display:block;width:100%;height:1600px;border:0;border-radius:12px\" loading=\"lazy\" allow=\"fullscreen\"></iframe>"},
  {label:'template',lang:'fr',height:null,markup:"<!doctype html>\n<html lang=\"fr\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>SHERLOQ</title><link rel=\"stylesheet\" href=\"https://lab.invalid/wp-content/plugins/sherloq-browser/assets/workspace.css\"></head><body><iframe title=\"SHERLOQ\" src=\"https://lab.invalid/wp-content/plugins/sherloq-browser/assets/app.php?v=0.34.0#lang=fr&#038;home=https%3A%2F%2Flab.invalid%2F\" allow=\"fullscreen\"></iframe></body></html>\n"}
];

// Serialized in the isolated parent page. Parse into an inert template.
// Rebuild local URLs from an allowlist and never forward arbitrary attributes.
async function inject({markup,lang,height,version}){
  const root='/wp-content/plugins/sherloq-browser/assets/',dedicated=height===null;
  const box=document.createElement('template');
  box.innerHTML=markup;
  const source=box.content.querySelector('iframe');
  const src='https://lab.invalid'+root+'app.php?v='+version+'#lang='+lang+'&home=https%3A%2F%2Flab.invalid%2F';
  if(source?.getAttribute('src')!==src||source.getAttribute('allow')!=='fullscreen'||
     box.content.querySelectorAll('iframe').length!==1)throw Error('Unexpected public fixture');
  const frame=document.createElement('iframe');
  frame.title=dedicated?'SHERLOQ':'SHERLOQ Browser Lab';
  frame.setAttribute('allow','fullscreen');
  document.body.replaceChildren();
  let stylesheet=null;
  if(dedicated){
    const sheet=box.content.querySelector('link[rel="stylesheet"]');
    if(sheet?.getAttribute('href')!=='https://lab.invalid'+root+'workspace.css')throw Error('Missing stylesheet');
    const link=document.createElement('link');
    link.rel='stylesheet';link.href=root+'workspace.css';
    stylesheet=await new Promise(resolve=>{
      link.onload=()=>resolve(!!link.sheet);
      link.onerror=()=>resolve(false);
      document.head.append(link);
    });
  }else{
    const style='display:block;width:100%;height:'+height+'px;border:0;border-radius:12px';
    if(source.getAttribute('style')!==style||source.getAttribute('loading')!=='lazy'||
       source.className!=='sherloq-browser-frame')throw Error('Unexpected block attributes');
    frame.className=source.className;
    frame.setAttribute('style',style);frame.loading='lazy';
  }
  const fragment=new URLSearchParams({lang,home:location.origin+'/'});
  frame.src='/lab/?v='+version+'#'+fragment;
  const ready=await new Promise(resolve=>{
    frame.onload=()=>resolve(true);frame.onerror=()=>resolve(false);
    document.body.append(frame);frame.scrollIntoView();
  });
  return {ready,dedicated,queryVersion:version,lang,requestedHeight:parseInt(frame.style.height)||null,
    measuredHeight:frame.clientHeight,width:frame.clientWidth,stylesheet,
    loading:frame.loading||null,fullscreen:frame.getAttribute('allow')==='fullscreen',
    parentIsolated:globalThis.crossOriginIsolated,transport:'local-lab'};
}

function observe(){
  const state=globalThis.labWorkspace?.state;
  if(!state)return null;
  const version=document.getElementById('app-version')?.textContent;
  const language=v=>['fr','en'].includes(v)?v:null;
  return {framed:self!==top,version:/^\d{1,4}\.\d{1,4}(?:\.\d{1,4})?$/.test(version)?version:null,
    width:innerWidth,height:innerHeight,isolation:globalThis.crossOriginIsolated,
    sharedMemory:typeof SharedArrayBuffer==='function',lang:language(state.language),
    documentLang:language(document.documentElement.lang),
    homeLocal:document.getElementById('home')?.href===location.origin+'/',
    tools:document.getElementById('toggle-tools')?.getAttribute('aria-pressed')==='true',
    documents:state.documents.size};
}

function requireBinding(ok){
  if(!ok)throw Object.assign(Error(),{code:'binding'});
}

async function traverse({page,point,at,read,click}){
  const url=page.url();
  requireBinding(/^http:\/\/127\.0\.0\.1:\d+\/lab\/(?:\?sherloqSession=[0-9a-f-]{36})?$/.test(url));
  const origin=new URL(url).origin;
  await point('reference',{...reference});
  await at('blank-host',()=>page.reload({waitUntil:'domcontentloaded',timeout:0}));
  for(const record of frames){
    const {label,lang}=record;
    requireBinding(page.url()===url);
    const host=await at(label+'-create',()=>page.evaluate(inject,{...record,version:reference.extension}));
    await point(label+'-host',host);
    const locator=page.locator('iframe');
    const el=await locator.elementHandle({timeout:6000});
    try{
      const frame=await el?.contentFrame();
      if(!host.ready||!frame)throw Object.assign(Error(),{code:'detached'});
      const expected=origin+'/lab/?v='+reference.extension+'#'+new URLSearchParams({lang,home:origin+'/'});
      const bound=()=>{
        // runtime-context.js may attach its own session on mount. Accept
        // only that one query addition and never include it in the receipt.
        const current=new URL(frame.url()),ids=current.searchParams.getAll('sherloqSession');
        if(ids.length===1&&/^[a-f0-9-]{36}$/.test(ids[0]))current.searchParams.delete('sherloqSession');
        requireBinding(!frame.isDetached()&&current.href===expected&&page.url()===url);
      };
      bound();
      await at(label+'-mount',()=>frame.evaluate(async()=>{
        globalThis.labWorkspace=await (await import('./browser/proxy.mjs')).openWorkspace();
        await document.fonts.ready;
      }));
      const sample=phase=>read(label+'-'+phase,()=>{
        bound();return frame.evaluate(observe);
      });
      await sample('initial');
      await click(label+'-toggle',frame.locator('#language-toggle'));
      await sample('changed');
      await click(label+'-return',frame.locator('#language-toggle'));
      await sample('returned');
      await at(label+'-detach',()=>el.evaluate(node=>node.remove()));
      await point(label+'-closed',{detached:frame.isDetached(),remaining:await locator.count()});
    }finally{await el?.dispose();}
  }
}

export const wpFrame=(page,note)=>flow(page,note,'wp-frame',traverse);

const exact=(value,expected)=>value&&Object.keys(value).length===Object.keys(expected).length&&
  Object.entries(expected).every(([key,v])=>Object.hasOwn(value,key)&&value[key]===v);

// Receiver only. These observations cover the lab mount and its own policy.
// They say nothing about the permissions or response headers of a CMS.
export function verifyWpFrame(doc){
  try{
    if(!['passed','finished'].includes(doc?.status)||!Number.isSafeInteger(doc.samples)||doc.samples<0||
       !Array.isArray(doc.rows)||!exact(doc,{schema:'sherloq.interface-flow/1',scenario:'wp-frame',
         step:'template-closed',status:doc.status,samples:doc.samples,rows:doc.rows}))return false;
    let index=0,ms=0;
    function expect(step,values){
      const row=doc.rows[index++];
      requireBinding(Number.isSafeInteger(row?.ms)&&row.ms>=ms&&exact(row,{step,ms:row.ms,facts:row.facts})&&
        exact(row.facts,values));
      ms=row.ms;
    }
    expect('reference',reference);
    for(const {label,lang,height} of frames){
      const dedicated=height===null;
      const {width,measuredHeight,loading,parentIsolated}=doc.rows[index].facts;
      if(!Number.isSafeInteger(width)||width<=0||measuredHeight!==(height??900)||
         typeof parentIsolated!=='boolean'||!(dedicated?[null,'auto','eager']:['lazy',null]).includes(loading))return false;
      expect(label+'-host',{dedicated,fullscreen:true,lang,loading,measuredHeight,parentIsolated,
        queryVersion:reference.extension,ready:true,requestedHeight:height,stylesheet:dedicated?true:null,
        transport:'local-lab',width});
      const {version,sharedMemory}=doc.rows[index].facts;
      if(!['0.35','0.35.0'].includes(version)||typeof sharedMemory!=='boolean')return false;
      for(const phase of ['initial','changed','returned']){
        const language=phase==='changed'?(lang==='fr'?'en':'fr'):lang;
        expect(label+'-'+phase,{framed:true,width,height:measuredHeight,version,lang:language,
          documentLang:language,documents:0,homeLocal:true,tools:true,sharedMemory,isolation:parentIsolated});
      }
      expect(label+'-closed',{detached:true,remaining:0});
    }
    return index===doc.rows.length;
  }catch{return false;}
}
