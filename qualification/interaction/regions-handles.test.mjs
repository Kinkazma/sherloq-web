// No image, browser, filesystem fixture or clock delay. These are receipts
// with known geometry, independent of the product that emits real receipts.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
import {regionsHandles,runRegions,verifyRegionsHandles,original} from './regions-handles.mjs';
import {regionsSession,verifyRegionsSession} from './regions-session.mjs';
import {regionsMultiple,verifyRegionsMultiple} from './regions-multiple.mjs';

const blank='a'.repeat(64),marked='b'.repeat(64),attachment='c'.repeat(64);
const empty=(size)=>({bound:true,count:0,mask:Array(size).fill(true),mode:'whole',enabled:false,
  revision:0,undo:false,redo:false,pixels:1000000,sourceFingerprint:blank,zones:[]});
function receipt(scenario,probes,initial){
  const rows=[];
  const point=(step,facts)=>rows.push({step,ms:rows.length,facts:structuredClone(facts)});
  point('input',{sha256:original,probes});
  point('original',initial);
  const finish=()=>{
    point('closed',{bound:true,pendingCount:0,refused:0,documents:0});
    return {schema:'sherloq.interface-flow/1',scenario,status:'finished',step:'closed',samples:2,rows};
  };
  function drag(name,from,to,after){
    const cssStart=typeof from==='string'?[390,420]:from;
    point(name+'-gesture',{from,to,cssStart,cssEnd:to});
    const event=css=>({source:'mouse',css,overlay:[0,0,1000,1000],trusted:true});
    point(name+'-events',{pointerdown:event(cssStart),pointerup:event(to)});
    point(name,after);
  }
  return {point,drag,finish};
}

function check(doc,verify,edits){
  assert.equal(verify(doc),true);
  assert.equal(verify({...doc,status:'passed'}),true);
  assert.equal(verify({...doc,status:'failed'}),false);
  assert.equal(verify({...doc,rows:doc.rows.slice(1)}),false);
  assert.equal(verify({...doc,rows:doc.rows.toReversed()}),false);
  for(const [key,patch] of [...edits,['closed',{pendingCount:1}],['closed',{refused:1}],
    ['closed',{documents:1}],['input',{sha256:blank}],['original',{bound:false}]]){
    const clone=structuredClone(doc);
    Object.assign(clone.rows.find(r=>r.step===key).facts,patch);
    assert.equal(verify(clone),false,key+' '+Object.keys(patch));
  }
}

test('session restore requires the original binding, history, file, new document and release',()=>{
  const probes=[[200,173],[201,173],[337,383],[338,383],[337,384]];
  const start={active:true,bound:true,box:null,count:0,docs:1,domainBound:true,enabled:false,
    excluded:0,owner:1,pixels:1000000,probes:Array(5).fill(true),redo:false,revision:0,sourceFingerprint:blank,undo:false};
  const v={...start,box:[201,173,338,384],count:1,enabled:true,excluded:1,pixels:971093,
    probes:[true,false,false,true,true],revision:1,sourceFingerprint:marked,undo:true};
  const {point,finish}=receipt('regions-session',probes,start);
  const drawn={exclusion:true,editable:true,error:false,zones:2,undo:true,redo:false,coordinates:[148,159,222,295]};
  const placed={...drawn,coordinates:[201,173,137,211]};
  point('editing',{exclusion:true,error:false});
  point('drawn',drawn);
  for(const key of ['field-layout','field-layout-focused'])point(key,{clientWidth:230,scrollWidth:230,
    widths:Array(4).fill(100),clipped:Array(4).fill(false),centers:Array(4).fill(true)});
  point('updated',placed);point('undone',{...drawn,redo:true});point('redone',placed);
  point('committed',v);point('parent-undone',{...start,revision:2,redo:true});point('parent-redone',{...v,revision:3});
  point('saved',{attempts:0,session:true,bound:true,count:1,sourceFingerprint:marked,size:4000,
    sha256:attachment,prepared:attachment});
  point('empty',{docs:0});point('restored',{...v,owner:2});point('released',{blocked:0,remaining:0,pending:0});
  check(finish(),verifyRegionsSession,[['saved',{prepared:blank}],['saved',{sourceFingerprint:blank}],
    ['released',{remaining:1}],['restored',{owner:1}],['parent-undone',{redo:false}],
    ['undone',{coordinates:placed.coordinates}],['restored',{pixels:0}],['restored',{domainBound:false}]]);
});

test('drag, both handles, history and cancellation preserve the committed exclusion',()=>{
  const probes=[[100,110],[330,360],[610,550],[760,810]];
  const {point,drag,finish}=receipt('regions-handles',probes,empty(4));
  const placed={tool:'exclusion',excluded:1,coordinates:[150,160,240,260],error:false};
  point('exclusion-draft',{tool:'exclusion'});
  drag('drawn',[150,160],[390,420],placed);
  point('placed-request',{coordinates:placed.coordinates});point('placed',placed);
  point('select',{...placed,tool:'select'});
  const moved={...placed,tool:'select',coordinates:[330,310,240,260],handles:8,selected:1,undo:true,redo:false};
  const resized={...moved,coordinates:[330,310,390,430]};
  drag('moved',[270,290],[450,440],moved);
  drag('resized','se',[720,740],resized);
  point('before-resize',{...moved,redo:true});point('after-resize',resized);
  drag('upper-left','nw',[260,240],{...moved,coordinates:[260,240,460,500]});
  const commit={...empty(4),count:1,enabled:true,revision:1,undo:true,pixels:770000,
    zones:[{box:[260,240,720,740],enabled:true,kind:'exclusion'}],mask:[true,false,false,true],sourceFingerprint:marked};
  point('committed',commit);point('reopen-draft',{excluded:1});
  drag('discarded',[65,50],[190,140],{...placed,excluded:2,coordinates:[65,50,125,90]});
  point('cancelled',commit);
  check(finish(),verifyRegionsHandles,[['moved',{handles:0}],['resized-gesture',{from:'nw'}],
    ['moved-events',{pointercancel:{}}],['discarded',{excluded:1}],['upper-left',{coordinates:[150,160,240,260]}],
    ['cancelled',{sourceFingerprint:blank}],['before-resize',{redo:false}]]);
});

test('two exclusions overlap once and the parent history restores boundary membership',()=>{
  const probes=[[99,120],[100,120],[199,220],[200,220],[325,315],[399,379],[400,380],[479,429],[480,430],[799,799],[800,799]];
  const initial=empty(probes.length);
  const {point,drag,finish}=receipt('regions-multiple',probes,initial);
  point('positive-draft',{tool:'acquisition',count:0});
  const zones=[];
  for(const [label,x,y,w,h] of [['main',100,120,700,680],['first',200,220,200,160],['second',320,310,160,120]]){
    if(label==='first')point('exclude',{tool:'exclusion'});
    const tool=label==='main'?'acquisition':'exclusion',coordinates=[x,y,w,h];
    zones.push({kind:tool,enabled:true,box:[x,y,x+w,y+h]});
    const state={tool,coordinates,acquired:1,count:zones.length,excluded:zones.length-1};
    drag(label+'-draw',[x,y],[x+w,y+h],state);point(label+'-request',{coordinates});point(label,state);
  }
  for(const [key,count] of [['deleted',2],['undo-delete',3],['redo-delete',2],['restore-second',3]])
    point(key,{count,acquired:1,excluded:count-1,undo:true,redo:count===3});
  const live={...initial,count:3,mode:'selected',mask:[false,true,true,false,false,false,false,false,true,true,false],
    enabled:true,pixels:430400,zones,revision:1,sourceFingerprint:marked,undo:true};
  point('committed',live);point('parent-undone',{...initial,revision:2,redo:true});
  point('parent-redone',{...live,revision:3});
  check(finish(),verifyRegionsMultiple,[['committed',{pixels:424800}],['parent-redone',{mask:initial.mask}],
    ['deleted',{count:3}],['restore-second',{excluded:1}],['first-request',{coordinates:[]}],
    ['parent-undone',{sourceFingerprint:marked}],['main-draw-events',{pointerup:{trusted:false}}]]);
});

test('only close a matching lab document once and preserve refusals in the receipt',async()=>{
  for(const drive of [regionsHandles,regionsSession,regionsMultiple])
    assert.equal((await drive({url:()=> 'https://outside.invalid/lab/'})).status,'excluded');
  for(const hash of [original,blank]){
    const url='http://127.0.0.1:31415/lab/',documents=new Map(),ws={state:{documents,active:'original'}};
    let calls=0;
    ws.closeAll=()=>{calls++;return {refused:1,pending:1};};
    const globals={self:0,top:0,location:{href:url},document:{querySelector:()=>null},labWorkspace:ws};
    const page={url:()=>url,evaluate:(fn,args)=>runInNewContext('('+fn+')(args)',{...globals,args})};
    const doc=await runRegions(page,async()=>{},'test',async()=>{
      documents.set('original',{controller:{input:()=>({hash})}});
    });
    const v=doc.rows.at(-1).facts;
    assert.equal(doc.status,'finished');assert.equal(v.bound,hash===original);
    assert.equal(calls,Number(hash===original));
    if(hash===original){assert.equal(v.refused,1);assert.equal(v.pendingCount,1);}
  }
});
