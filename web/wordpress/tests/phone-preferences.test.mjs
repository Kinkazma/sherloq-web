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
