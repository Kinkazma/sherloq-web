import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Channel,wire,validJob} from './channel.mjs';

const attempt='2'.repeat(32), second='3'.repeat(32),link='e'.repeat(64),link2='d'.repeat(64);
const specimen=()=>({row:{runnable:true,kind:'analysis',id:'file.digest',fixtureSource:'synthetic'},
  modes:['cpu'],attempt,timeout:60000});
const setup=(inject='none')=>{
  const events=[],cuts=[];
  const channel=new Channel({inject,emit:m=>events.push(m),cut:x=>cuts.push(x)});
  const hello={schema:wire,page:'4'.repeat(32),ready:{hardware:{}}};
  const {session}=channel.open(hello);
  const post=(type,serial,fields={},key=attempt)=>({session,serial,body:{attempt:key,type,...fields}});
  const receipt=(serial=1)=>post('progress',serial,{detail:{receipt:'cpu',checkpoint:{output:{}}}});
  const end=(serial=2)=>post('result',serial,{result:{id:'file.digest'}});
  return {events,cuts,channel,hello,session,post,receipt,end};
};

test('a session is locked to the original page and only synthetic inputs or the registered lesson',()=>{
  const {channel,events,hello,session}=setup();
  assert.equal(channel.open(hello).session,session);
  assert.equal(events.length,1);
  assert.throws(()=>channel.open({...hello,page:attempt}));
  assert.throws(()=>channel.open({...hello,ready:{extra:true}}));
  assert.throws(()=>channel.delivery({session:attempt}));
  const base=specimen();
  for(const invalid of [{modes:[]},{modes:['cpu','cpu']},{timeout:0},{attempt:'42'},{sample:{}}]) assert.equal(validJob({...base,...invalid}),false);
  for(const invalid of [{runnable:false},{fixtureSource:'provided'},{kind:'other'},{expectedReferences:[{}]},
    {sample:'sample'},{auxiliaryHashes:[]},{fixtureSource:'lesson'},{fixtureSource:'lesson',kind:'studio'}])
    assert.equal(validJob({...base,row:{...base.row,...invalid}}),false);
  assert.ok(validJob({...base,row:{...base.row,kind:'studio',fixtureSource:'lesson',params:{scenario:'tutorial-ela'}}}));
  assert.deepEqual(channel.delivery({session}),{job:null});
  channel.assign(base);
  assert.deepEqual(channel.delivery({session}).job,base);
  assert.throws(()=>channel.assign(base));
});

test('one checkpoint write for concurrent and delayed identical HTTP retries',async()=>{
  const {channel,events,session,receipt,end}=setup();
  channel.assign(specimen());
  const message=receipt(),pending=channel.event(message);
  assert.equal(channel.event(structuredClone(message)),pending);
  const token=events.at(-1).wire;
  assert.equal(events.length,2);
  assert.equal(channel.delivery({session}).job,null);
  assert.throws(()=>channel.event(end()));
  const conflict=receipt();
  conflict.body.detail.checkpoint.output.extra=true;
  assert.throws(()=>channel.event(conflict));
  for (const invalid of [{attempt:second},{serial:2},{session:attempt},{kind:'end'},{previousRetransmissions:1}])
    assert.throws(()=>channel.commit({token:{...token,...invalid},link}));
  assert.throws(()=>channel.commit({token,link:'bad'}));
  channel.commit({token,link});
  assert.deepEqual(await pending,{serial:1,link});
  assert.deepEqual(await channel.event(message),await pending);
  assert.throws(()=>channel.commit({token,link}));
  const done=channel.event(end());
  assert.equal(events.at(-1).wire.previousRetransmissions,2);
  assert.throws(()=>channel.event(message));
  channel.commit({token:events.at(-1).wire,link:link2});
  assert.deepEqual(await done,{serial:2,link:link2});
  assert.throws(()=>channel.delivered({session,link}));
  // An order may already be queued, but never taken before confirmation.
  channel.assign({...specimen(),attempt:second});
  assert.equal(channel.delivery({session}).job,null);
  for(let i=0;i<2;i++)assert.deepEqual(channel.delivered({session,link:link2}),{committed:link2});
  assert.equal(events.filter(x=>x.type==='page-confirmed').length,1);
  assert.equal(channel.delivery({session}).job.attempt,second);
  assert.equal(channel.completed,1);
});

test('refuse missing receipts, skipped serials, stale attempts and stale sessions',()=>{
  const {channel,post,receipt}=setup();
  channel.assign(specimen());
  for(const message of [receipt(2),receipt(0),{...receipt(),session:attempt},post('unknown',1),
      post('progress',1,{detail:{receipt:'cpu'}}),post('progress',1,{detail:{checkpoint:{}}}),
      post('result',1,{result:{}},second)])
    assert.throws(()=>channel.event(message));
  assert.equal(channel.serial,0);
  channel.detach();
  assert.throws(()=>channel.event(receipt()));
});

test('before and after the write are distinct interruptions, never an agreement',async()=>{
  for(const drill of ['before-commit','after-commit','end-before-commit','end-after-commit']){
    const {channel,receipt,events,end,cuts}=setup(drill);
    channel.assign(specimen());
    const terminal=drill.startsWith('end-');
    const pending=channel.event(terminal?end(1):receipt());
    if(drill.includes('after-commit')){
      assert.equal(cuts.length,0);
      channel.commit({token:events.at(-1).wire,link});
    }
    assert.deepEqual(await pending,{cut:true});
    assert.deepEqual(cuts,[drill]);
    assert.equal(events.filter(e=>e.type==='page-drill'&&e.drill===drill).length,1);
    assert.equal(events.filter(e=>e.type==='progress'||e.type==='result').length,drill==='before-commit'?0:1);
    assert.equal(channel.completed,0);
    assert.equal(channel.detached,true);
  }
});

test('a vanished page cannot send contact or take a second order',()=>{
  const {channel,events,session}=setup('silent');
  channel.assign(specimen());
  assert.equal(channel.delivery({session}).disruption,'silent');
  assert.equal(channel.delivery({session}).disruption,'silent');
  assert.deepEqual(events.map(x=>x.type),['ready','page-drill']);
  assert.throws(()=>channel.assign({...specimen(),attempt:second}));
});

test('repeating a previous confirmation never releases a different result',async()=>{
  const {channel,events,session,post,end}=setup();
  channel.assign(specimen());
  for(const [key,digest,index]of [[attempt,link,1],[second,link2,2]]){
    if(index===2)channel.assign({...specimen(),attempt:second});
    const pending=channel.event(index===1?end(1):post('result',2,{result:{}},second));
    channel.commit({token:events.at(-1).wire,link:digest});
    assert.equal((await pending).link,digest);
    if(index===2){
      channel.delivered({session,link});
      assert.equal(channel.endLink,link2);
    }
    channel.delivered({session,link:digest});
    assert.throws(()=>channel.assign(specimen()));
  }
  assert.equal(channel.completed,2);
});
