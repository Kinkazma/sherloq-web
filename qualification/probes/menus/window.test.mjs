import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {createPageGuard} from '../observed/worker.mjs';
import {menuOrder,runMenuWindow} from './window.mjs';
import {finishOwner} from './worker.mjs';
import {openPage} from './context.mjs';

const server={origin:'http://127.0.0.1:1234',inputs:null,headers:{local:'fixture'}};
const commands=['menu-analysis.clones','menu-file.similarity','menu-comparison.image',
  'menu-original','menu-file.hex','menu-ela.classic'];
const key=i=>String(i).repeat(32);
const session=i=>({family:'interface',index:i,id:key(0),reused:i>1});
const command=i=>({type:'witness',interaction:commands[i-1],requested:'auto',attempt:key(i),
  session:session(i),previous:i>1?key(i-1):null});
const stop=i=>({type:'finish-series',session:session(i),attempt:key(i),link:'e'.repeat(64)});

function scene({count=3,length=count,fault={},actor=true,edit=(_,job)=>job}={}){
  const contexts=[],exposed=[],records=[],trail=[];
  let wake;
  const q=[];
  const lines={
    [Symbol.asyncIterator](){return this;},
    next(){return q.length?Promise.resolve(q.shift()):new Promise(resolve=>{wake=resolve;});},
    close(){push(null);}
  };
  function push(data){
    const message=data?{value:JSON.stringify(data),done:false}:{done:true};
    if(wake){const f=wake;wake=null;f(message);}else q.push(message);
  }
  const send=i=>push(edit(i,command(i)));
  const args={count,names:commands.slice(0,length),lines,browser:{contexts:()=>contexts},server,
    announce:()=>send(1),
    open:async(browser,_,observer,scripts,retain)=>{
      const i=exposed.length+1;
      trail.push('opened'+i);
      assert.equal(browser.contexts().length,0);
      const context=fault.duplicate===i?exposed[0].context:new EventEmitter();
      retain(context);
      const page=new EventEmitter();
      page.context=()=>context;
      page.isClosed=()=>!contexts.includes(context);
      context.pages=()=>[page];
      context.close=async()=>{
        if(fault.close===i)throw Error('refused');
        page.emit('close');
        if(fault.residual!==i)contexts.pop();
        if(fault.noEvent!==i)context.emit('close');
        trail.push('released'+i);
      };
      observer.watch(context,page);
      contexts.push(context);exposed.push({page,context});
      const sha256=fault.change===i?'b'.repeat(64):'a'.repeat(64);
      scripts.push(Promise.resolve({status:200,sha256}));
      return {page,context,ready:{assets:{'tool-workspace.js':sha256},hardware:{probeMs:i}}};
    },
    interact:async(page,name,progress)=>{
      const i=exposed.length;
      trail.push('visit'+i);
      await progress('mounted',{index:i});
      if(fault.fail===i)throw Error('Refused interaction');
      if(fault.hang===i)return new Promise(()=>{});
      if(fault.error===i)page.emit('pageerror',Error());
      return {scenario:name,status:'finished'};
    },
    close:async()=>{trail.push('stop');return actor;},
    emit:async message=>{
      records.push(structuredClone(message));
      const i=(message.session??message.guard?.session)?.index;
      if(message.type==='series-received'){
        trail.push('ack'+i);
        if(fault.extra)push(command(2));
        if(fault.hang===i)push(stop(i));
      }
      if(message.type==='observed'){
        trail.push('return'+i);
        if(fault.late===i)exposed[0].page.emit('pageerror',Error());
        if(fault.drop)lines.close();
        else if(i<length&&message.guard.continueSession)send(i+1);
        else push(fault.badLink?{...stop(i),attempt:key(9)}:stop(i));
      }
    }};
  return {run:()=>runMenuWindow(args),trail,records};
}

test('one receipt and a new closed context per navigation, including short windows',async()=>{
  for(const [count,length] of [[3,3],[6,1],[6,6],[2,5]]){
    const s=scene({count,length});
    assert.equal(await s.run(),true);
    const n=Math.min(count,length),trail=['opened1'];
    for(let i=1;i<=n;i++){
      trail.push('ack'+i,...(i>1?['opened'+i]:[]),'visit'+i,'released'+i,'return'+i);
      const [ack,progress,item]=s.records.slice(3*(i-1));
      assert.deepEqual(ack,{type:'series-received',attempt:key(i),session:session(i),
        previous:i>1?key(i-1):null,requested:'auto',case:'interaction.'+commands[i-1],sample:null});
      assert.equal(progress.detail.index,1);
      assert.equal(progress.attempt,key(i));
      assert.equal(item.guard.attemptClosed,true);
      assert.equal(item.guard.continueSession,i<n);
      assert.equal(item.guard.trace.events[0].code,'page-shutdown');
      assert.ok(Object.values(item.guard.menuContext).every(b=>b===true));
      assert.ok(!('closed' in item.guard));
    }
    assert.deepEqual(s.trail,[...trail,'stop']);
    assert.deepEqual(s.records.at(-1),{...stop(n),type:'series-closed',closed:true});
  }
});

test('reject foreign menus, follow-result, downloads, bad order and crossed requests',async()=>{
  for(const count of [1,7,2.1,true])assert.throws(()=>menuOrder(count,commands));
  for(const names of [[],[commands[0],commands[0]],['menu-unknown'],['panel-original'],['download-quick']])
    assert.throws(()=>menuOrder(2,names));
  for(const bad of [{interaction:'panel-analysis.clones'},{interaction:'download-quick'},
      {interaction:'menu-file.hex'},{requested:'cpu'},{previous:key(1)},{session:session(2)},{row:{}}]){
    const s=scene({edit:(_,job)=>({...job,...bad})});
    await assert.rejects(s.run());assert.ok(!s.trail.includes('visit1'));
  }
  for(const bad of [{previous:null},{attempt:key(1)},{interaction:commands[0]}]){
    const s=scene({edit:(i,job)=>i===2?{...job,...bad}:job});
    await assert.rejects(s.run());assert.ok(!s.trail.includes('visit2'));
  }
  for(const issue of ['extra','drop','badLink'])await assert.rejects(scene({fault:{[issue]:true}}).run());
});

test('lost context, changed application and incomplete closure block further use',async()=>{
  for(const fault of [{close:1},{duplicate:2},{change:2},{noEvent:1},{residual:1}]){
    const s=scene({fault});
    assert.equal(await s.run(),false);
    assert.ok(!s.trail.includes('visit2'));
    assert.equal(s.records.at(-2).guard.attemptClosed,false);
    assert.equal(s.records.at(-1).refused,'resources');
  }
});

test('late event, loss of closure and missing physical owner are never acknowledged as closed',async()=>{
  const s=scene({fault:{late:3}});
  assert.equal(await s.run(),false);
  assert.equal(s.records.at(-1).refused,'late-event');
  for(const options of [{actor:false},{fault:{hang:2}}]){
    const failed=scene(options);
    assert.equal(await failed.run(),false);
    assert.equal(failed.records.at(-1).closed,false);
  }
  const lost=scene({fault:{late:1}});await assert.rejects(lost.run());
  assert.ok(!lost.trail.includes('visit2'));
});

test('a failed navigation is kept and its context must still close',async()=>{
  for(const fault of [{fail:2},{error:2}]){
    const s=scene({fault});
    assert.equal(await s.run(),true);
    const {answer,guard}=s.records.at(-2);
    if(fault.fail)assert.equal(answer.status,'failed');
    else assert.equal(guard.errors,1);
    assert.equal(guard.attemptClosed,true);
    assert.equal(guard.continueSession,false);
    assert.deepEqual(s.trail.slice(-3),['released2','return2','stop']);
  }
  const denied=scene({fault:{fail:2,close:2}});
  assert.equal(await denied.run(),false);
  assert.equal(denied.records.at(-2).answer.status,'failed');
  assert.equal(denied.records.at(-2).guard.attemptClosed,false);
});

test('physical confirmation requires both closures and a live owner before shutdown',async()=>{
  for(const fail of ['browser','server','lost','none']){
    const calls=[];
    const resource=k=>({async close(){calls.push(k);if(fail===k)throw Error();}});
    const result=await finishOwner({isConnected:()=>fail!=='lost'},resource('browser'),resource('server'));
    assert.equal(result,fail==='none');
    assert.deepEqual(calls,['browser','server']);
  }
});

test('context setup installs the standard HTTP, socket, popup and download fences before navigating',async()=>{
  const observer=createPageGuard(server.origin),context=new EventEmitter(),page=new EventEmitter();
  const scripts=[],calls=[];
  context.route=async(_,fn)=>{context.http=fn;};
  context.routeWebSocket=async(_,fn)=>{context.socket=fn;};
  context.newPage=async()=>page;
  page.url=()=>server.origin+'/lab/';
  page.goto=async url=>{
    assert.equal(url,page.url());
    assert.ok(context.http&&context.socket&&context.listenerCount('page')&&page.listenerCount('download'));
    return {ok:()=>true};
  };
  page.evaluate=async(_,p)=>p?'a'.repeat(64):{assets:{}};
  const browser={async newContext(options){
    assert.deepEqual(options,{acceptDownloads:false,serviceWorkers:'block',permissions:[],
      extraHTTPHeaders:server.headers,locale:'fr-FR'});
    return context;
  }};
  await assert.rejects(openPage(browser,{...server,inputs:'private'},observer,[]));
  const result=await openPage(browser,server,observer,scripts);
  assert.equal(result.ready.assets['tool-workspace.js'],'a'.repeat(64));
  const req={url:()=>server.origin+'/forbidden/',method:()=>'GET',resourceType:()=>'fetch',headers:()=>({})};
  await context.http({request:()=>req,abort:()=>calls.push('blocked')});
  context.socket({close:()=>calls.push('socket')});
  context.emit('page',{async close(){calls.push('popup');}});
  page.emit('download',{async cancel(){calls.push('download');}});
  assert.deepEqual(calls,['blocked','socket','popup','download']);
  assert.equal(observer.guard.blocked,4);
});
