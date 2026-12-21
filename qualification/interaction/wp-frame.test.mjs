import {test} from 'node:test';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
import {wpFrame,verifyWpFrame} from './wp-frame.mjs';

const origin='http://127.0.0.1:48232',id='abcdabcd-1234-4056-8200-123456789abc';
const materialize=(fn,input,globals)=>runInNewContext('('+String(fn)+')(input)',{...globals,input,URLSearchParams});
const attributes=text=>{
  const table=Object.fromEntries(Array.from(text.matchAll(/([\w-]+)="([^"]*)"/g),
    ([,key,value])=>[key,value.replaceAll('&#038;','&')]));
  return {className:table.class,getAttribute:name=>table[name]??null};
};

// Real serialized driver functions over a tiny DOM double. No site or browser.
async function simulate(fault=''){
  let current,disposed=0,mounts=0,clicks=0;
  const notes=[],targets=[];
  const document={
    head:{append(sheet){
      assert.equal(sheet.href,'/wp-content/plugins/sherloq-browser/assets/workspace.css');
      sheet.sheet={};sheet.onload();
    }},
    body:{replaceChildren(){current=null;},append(el){
      targets.push(el.src);
      current=el;el.onload();
    }},
    createElement(type){
      if(type==='template'){
        let frame,sheet;
        return {set innerHTML(markup){
          if(fault==='source')markup=markup.replace('?v=','?unsafe=PRIVATE&v=');
          frame=attributes(markup.match(/<iframe [^>]+>/)[0]);
          sheet=attributes(markup.match(/<link [^>]+>/)?.[0]??'');
        },content:{querySelector:key=>key==='iframe'?frame:sheet,querySelectorAll:()=>[frame]}};
      }
      if(type==='link')return {};
      assert.equal(type,'iframe');
      return {style:{},clientHeight:900,clientWidth:1440,loading:'auto',scrollIntoView(){},
        setAttribute(k,v){
          if(k==='style'){
            this.style.height=v.match(/height:(\d+px)/)[1];
            this.clientHeight=parseInt(this.style.height);
          }else this[k]=v;
        },getAttribute(k){return this[k];},remove(){if(fault!=='retained')current=null;}};
    }
  };
  function element(){
    const node=current,url=new URL(node.src,origin);
    const state={language:new URLSearchParams(url.hash.slice(1)).get('lang'),documents:new Map()};
    const frame={
      url:()=>url.href,isDetached:()=>!current,
      locator:key=>({click:async({trial})=>{
        assert.equal(key,'#language-toggle');
        if(!trial){clicks++;if(fault!=='stuck')state.language=state.language==='en'?'fr':'en';}
      }}),
      evaluate:async fn=>{
        if(fn.name!=='observe'){
          mounts++;url.searchParams.set('sherloqSession',id);
          if(fault==='substitute')url.searchParams.set('private','PRIVATE');
          return;
        }
        const doc={documentElement:{lang:state.language},getElementById:()=>({
          href:origin+'/',textContent:fault==='version'?'0.34':'0.35',getAttribute:()=> 'true'
        })};
        return materialize(fn,null,{self:{},top:{},document:doc,location:{origin},labWorkspace:{state},
          innerWidth:node.clientWidth,innerHeight:node.clientHeight,crossOriginIsolated:true});
      }
    };
    return {contentFrame:async()=>frame,evaluate:async fn=>fn(node),dispose:async()=>disposed++};
  }
  const page={
    url:()=>origin+'/lab/?sherloqSession='+id,reload:async()=>{},
    evaluate:async(fn,input)=>fn.name==='active'?null:
      materialize(fn,input,{document,location:{origin},crossOriginIsolated:true}),
    locator:key=>{assert.equal(key,'iframe');return {elementHandle:element,count:()=>Number(!!current)};}
  };
  const doc=await wpFrame(page,async(name,item)=>{
    notes.push(name);
    assert.ok(JSON.stringify(item??{}).length<512);
  });
  assert.doesNotMatch(JSON.stringify(doc),/PRIVATE|abcdabcd|https?:|<iframe/);
  return {doc,disposed,mounts,clicks,notes,targets};
}

test('replays the recorded block, shortcode and dedicated page on the local application',async()=>{
  const {doc,disposed,mounts,clicks,notes,targets}=await simulate();
  assert.equal(verifyWpFrame(doc),true);
  assert.equal(verifyWpFrame({...doc,status:'passed'}),true);
  assert.equal(doc.rows.length,16);
  assert.equal(doc.rows[0].facts.extension,'0.34.0');
  assert.equal(doc.rows[0].facts.mode,'recorded-php');
  assert.equal(doc.rows[2].facts.version,'0.35');
  assert.deepEqual([disposed,mounts,clicks],[3,3,6]);
  assert.deepEqual(targets,['fr','en','fr'].map(lang=>'/lab/?v=0.34.0#'+new URLSearchParams({lang,home:origin+'/'})));
  assert.equal(notes.at(-1),'template-closed');
  for(const [index,key,value] of [[0,'mode','live'],[1,'measuredHeight',0],[2,'homeLocal',false],
      [4,'framed',false],[5,'remaining',1],[6,'queryVersion','0.35'],[11,'stylesheet',false],
      [13,'documentLang','fr'],[14,'documents',1],[15,'detached',false],[15,'free','PRIVATE']]){
    const copy=structuredClone(doc);
    copy.rows[index].facts[key]=value;
    assert.equal(verifyWpFrame(copy),false,key);
  }
  assert.equal(verifyWpFrame({...doc,rows:doc.rows.slice(1)}),false);
});

test('recorded outcomes are kept independently of receiver checks',async()=>{
  for(const fault of ['stuck','version','retained']){
    const {doc}=await simulate(fault);
    assert.equal(doc.status,'finished');
    assert.equal(verifyWpFrame(doc),false);
  }
});

test('a replaced public URL is rejected before use and a changed binding releases the handle',async()=>{
  const invalid=await simulate('source');
  assert.deepEqual(invalid.targets,[]);
  assert.equal(invalid.doc.status,'failed');
  assert.equal(invalid.doc.step,'block-create');
  const moved=await simulate('substitute');
  assert.equal(moved.doc.status,'failed');
  assert.equal(moved.doc.reason,'binding');
  assert.deepEqual([moved.clicks,moved.disposed],[0,1]);
});
