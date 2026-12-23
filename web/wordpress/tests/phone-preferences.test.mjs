import test from 'node:test';
import assert from 'node:assert/strict';
import {chooseLayout,layoutMenu,readLayout} from '../sherloq-browser/assets/presentation.mjs';
import {searchKey,searchTerms} from '../sherloq-browser/assets/tool-organization.js';

function win({ua='iPhone',standalone=false,touch=5,width=428,height=926,query=''}={}){
 const changes=[],values=new Map();
 const x={changes,screen:{width,height},navigator:{userAgent:ua,standalone,maxTouchPoints:touch},
   location:{href:'https://example.test/entry?keep=1'+query+'#lang=fr',
     replace:href=>changes.push(href),reload:()=>changes.push('reload')},
   localStorage:{getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)}};
 x.parent=x;return x;
}

test('standalone phone can use desktop identity without inheriting desktop layout',()=>{
 assert.equal(chooseLayout(win({ua:'Macintosh',standalone:true})).layout,'phone');
 assert.equal(chooseLayout(win({ua:'Macintosh'})).layout,'desktop');
 assert.equal(chooseLayout(win({ua:'Macintosh',standalone:true,width:820,height:1180})).layout,'desktop');
 assert.equal(chooseLayout(win({ua:'iPad',standalone:true})).layout,'desktop');
 assert.equal(chooseLayout(win({ua:'Linux Android Mobile'})).layout,'phone');
 assert.equal(chooseLayout(win({ua:'Windows NT',width:390,touch:0})).layout,'desktop');
});
test('browser, standalone and a requested desktop view stay independent',()=>{
 const w=win();
 w.localStorage.setItem('sherloq.presentation.browser','bureau');
 assert.equal(chooseLayout(w).layout,'desktop');
 w.navigator.standalone=true;
 assert.equal(readLayout(w),null);
 assert.equal(chooseLayout(w).layout,'phone');
 w.parent=win({query:'&interface=bureau'});
 assert.equal(chooseLayout(w).layout,'desktop');
 w.location.href='https://example.test/?interface=mobile';
 assert.equal(chooseLayout(w).layout,'phone');
});
test('a same-origin wrapper may expose the standalone flag on behalf of the phone',()=>{
 const w=win({ua:'Macintosh'});
 w.parent=win({standalone:true});
 assert.equal(chooseLayout(w).layout,'phone');
});
test('unavailable storage and an inaccessible wrapper do not prevent automatic selection',()=>{
 const w=win();
 for(const key of ['localStorage','parent'])Object.defineProperty(w,key,{get(){throw Error('denied')}});
 assert.equal(chooseLayout(w).layout,'phone');
});
test('changing layout never discards documents or interrupts an operation',()=>{
 const w=win();let busy=true;
 const buttons=[],notices=[];
 const doc={defaultView:w,documentElement:{dataset:{presentation:'phone'}},createElement:()=>({}),
   querySelector:()=>({after:(...nodes)=>buttons.push(...nodes)})};
 layoutMenu({doc,busy:()=>busy,language:()=>'fr',notice:text=>notices.push(text),closeMenus(){}});
 buttons[0].onclick();
 assert.equal(readLayout(w),'bureau');
 assert.equal(w.changes.length,0);
 assert.equal(notices.length,1);
 busy=false;
 buttons[0].onclick();
 const url=new URL(w.changes[0]);
 assert.equal(url.searchParams.get('keep'),'1');
 assert.equal(url.searchParams.get('interface'),'bureau');
 assert.equal(url.hash,'#lang=fr');
 buttons[1].onclick();
 assert.equal(readLayout(w),null);
});
test('phone and desktop use the same search vocabulary',()=>{
 assert.equal(searchKey('TrU Fôr'),'trufor');
 assert.ok(searchTerms('tampering.copyMove.sparse').includes('sift'));
 assert.ok(searchTerms('m2.trufor-mini2p').includes('noiseprint++'));
});

const desktopUA='Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/141 Safari/537.36 OPR/125';
function controls(w,busy=false){
 const buttons=[],notices=[];
 const doc={defaultView:w,documentElement:{dataset:{presentation:chooseLayout(w).layout}},
   createElement:()=>({}),querySelector:()=>({after:(...nodes)=>buttons.push(...nodes)})};
 layoutMenu({doc,busy:()=>busy,language:()=>'fr',notice:t=>notices.push(t),closeMenus(){}});
 return {change:buttons[0],reset:buttons[1],notices};
}

test('old phone choices do not control a computer or tablet, even in a narrow window',()=>{
 for(const ua of [desktopUA,'Windows NT','X11','CrOS','iPad']){
  for(const standalone of [false,true]){
   const w=win({ua,touch:ua==='iPad'?5:0,width:375,standalone});
   for(const kind of ['browser','standalone'])w.localStorage.setItem('sherloq.presentation.'+kind,'mobile');
   assert.deepEqual(chooseLayout(w),{layout:'desktop',standalone,reason:'auto'});
   assert.equal(controls(w).reset.hidden,true);
   assert.equal(readLayout(w),'mobile');
  }
 }
});

test('a desktop preview never needs storage and a restored address returns to desktop',()=>{
 const w=win({ua:desktopUA,touch:0});
 let reads=0;
 Object.defineProperty(w,'localStorage',{get(){reads++;throw Error('denied')}});
 assert.equal(chooseLayout(w).layout,'desktop');
 const guard=controls(w,true);
 guard.change.onclick();
 assert.equal(w.changes.length,0);
 assert.match(guard.notices[0],/Fermez/);
 controls(w).change.onclick();
 w.location.href=w.changes[0];
 assert.equal(chooseLayout(w).layout,'phone');
 w.history={state:{entry:1},replaceState(state,title,url){
   assert.equal(state,this.state);
   w.location.href=url;
 }};
 const preview=controls(w);
 assert.equal(chooseLayout(w).layout,'desktop');
 assert.equal(new URL(w.location.href).searchParams.get('keep'),'1');
 assert.equal(reads,0);
 preview.change.onclick();
 assert.equal(new URL(w.changes[1]).searchParams.get('interface'),'bureau');
});

test('an explicit wrapper choice can be overridden and reset in the embedded app',()=>{
 const w=win({ua:desktopUA,touch:0});
 w.parent=win({query:'&interface=mobile'});
 assert.equal(chooseLayout(w).layout,'phone');
 const menu=controls(w);
 assert.equal(menu.reset.hidden,false);
 menu.reset.onclick();
 w.location.href=w.changes[0];
 assert.equal(chooseLayout(w).layout,'desktop');
 assert.equal(new URL(w.location.href).hash,'#lang=fr');
});

test('a desktop-site request wins over a saved phone layout, including touch phones',()=>{
 const w=win({ua:desktopUA,touch:5});
 w.localStorage.setItem('sherloq.presentation.browser','mobile');
 assert.equal(chooseLayout(w).reason,'desktop-agent');
 assert.equal(chooseLayout(w).layout,'desktop');
 w.navigator.standalone=true;
 assert.equal(chooseLayout(w).layout,'phone');
 controls(w).change.onclick();
 assert.equal(readLayout(w),'bureau');
 assert.equal(chooseLayout(w).layout,'desktop');
});

test('phone settings preserve the active language, edition and return address without storage',()=>{
 const w=win({ua:'Android Mobile'});
 w.location.href='https://example.test/entry?v=123#lang=en&home=%2Fhome';
 Object.defineProperty(w,'localStorage',{get(){throw Error('denied')}});
 controls(w).change.onclick();
 const url=new URL(w.changes[0]),hash=new URLSearchParams(url.hash.slice(1));
 assert.equal(url.searchParams.get('v'),'123');
 assert.equal(hash.get('lang'),'fr');
 assert.equal(hash.get('home'),'/home');
 w.location.href=url.href;
 assert.equal(chooseLayout(w).layout,'desktop');
 controls(w).reset.onclick();
 w.location.href=w.changes[1];
 assert.equal(chooseLayout(w).layout,'phone');
});
