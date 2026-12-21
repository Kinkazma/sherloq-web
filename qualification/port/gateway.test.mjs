// Real HTTP on two ephemeral loopback listeners. No product assets, browser
// context, persistent journal or network name resolution are needed.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer,request} from 'node:http';
import {createHash} from 'node:crypto';
import {gateway} from './gateway.mjs';
import {prefix} from '../browser/server.mjs';

const loopback='127.0.0.1';
const asset=prefix+'fixture.mjs';
const link='a'.repeat(64);
const bounds={timeout:8000};

function call(port,path,{method='GET',headers={},body}={}){
  return new Promise((resolve,reject)=>{
    const req=request({host:loopback,port,path,method,agent:false,headers},res=>{
      const chunks=[];
      res.on('data',chunk=>chunks.push(chunk));
      res.once('error',reject);
      res.once('end',()=>resolve({status:res.statusCode,headers:res.headers,
        text:Buffer.concat(chunks).toString('utf8')}));
    });
    req.once('error',reject);
    req.setTimeout(2500,()=>req.destroy(Error('Unexpected loopback timeout')));
    req.end(body);
  });
}

async function fixture(t){
  const upstream=[],events=[];
  const backend=createServer((req,res)=>{
    const {url,method,headers}=req;
    upstream.push({url,method,headers});
    if(headers['x-local-key']!=='backend-only'){res.writeHead(403);res.end();return;}
    if(url!==asset){res.writeHead(404);res.end();return;}
    const partial=headers.range==='bytes=2-4';
    const content=partial?'cde':'abcdef';
    res.writeHead(partial?206:200,{'Content-Type':'text/javascript','Content-Length':content.length,
      'Accept-Ranges':'bytes',...(partial?{'Content-Range':'bytes 2-4/6'}:{}),
      'Set-Cookie':'should-not-leave=upstream','X-Internal':'backend-only','Cache-Control':'public'});
    res.end(content);
  });
  await new Promise((resolve,reject)=>{
    backend.once('error',reject);
    backend.listen(0,loopback,resolve);
  });
  let front;
  t.after(async()=>{
    try{await front?.close();}
    finally{
      await new Promise(done=>{backend.close(done);backend.closeAllConnections();});
    }
  });
  const receive=(name,reply)=>message=>{events.push({name,message});return reply;};
  const channel={inject:'none',disruptions:[],
    open:receive('hello',{session:'mock'}),delivery:receive('next',{job:null}),
    event:receive('event',{serial:1}),delivered:receive('confirm',{committed:link}),
    disrupt(name){this.disruptions.push(name);this.inject='none';}
  };
  const base={origin:'http://'+loopback+':'+backend.address().port,headers:{'x-local-key':'backend-only'}};
  front=await gateway(base,channel);
  const {origin}=front,port=Number(new URL(origin).port),ticket=new URL(front.start).pathname;
  assert.equal(new URL(origin).hostname,loopback);
  assert.notEqual(origin,base.origin);
  const get=(path,headers={},method='GET')=>call(port,path,{method,headers});
  const login=async()=>{
    const reply=await get(ticket);
    assert.equal(reply.status,303);
    assert.equal(reply.headers.location,'/lab/');
    const [setCookie]=reply.headers['set-cookie'];
    assert.match(setCookie,/; HttpOnly; SameSite=Strict; Path=\/$/);
    return setCookie.split(';')[0];
  };
  const post=(path,cookie,body='{}',headers={})=>call(port,path,{method:'POST',body,
    headers:{origin,cookie,'content-type':'application/json',...headers}});
  return {origin,other:base.origin,get,post,login,ticket,upstream,channel,events,startup:front.startup};
}

test('pre-greeting HTTP observations carry neither asset paths nor query strings',bounds,async t=>{
  const {channel,login,get,startup}=await fixture(t);
  await get('/lab/browser/engine.mjs'); // Not authenticated.
  const cookie=await login();
  await get(asset,{cookie});
  await get('/samples/private.jpeg',{cookie});
  assert.deepEqual(startup(),{});
  const name='science/region-binding.mjs';
  assert.equal((await get('/lab/'+name+'?private=secret',{cookie})).status,404);
  await get(prefix+'secret.jpeg',{cookie});
  await get('/lab/nested/private.mjs',{cookie});
  const nameSha256=createHash('sha256').update(name).digest('hex');
  const observed=startup();
  assert.deepEqual(observed,{http:[{scope:'lab',status:404,nameSha256},
    {scope:'asset',status:404},{scope:'lab',status:404}]});
  for(let i=0;i<5;i++)await get('/lab/missing'+i,{cookie});
  assert.equal(observed.http.length,3);
  assert.equal(startup().http.length,6);
  assert.equal(startup().omitted,2);
  channel.greeting='done';
  await get('/lab/browser/engine.mjs',{cookie});
  assert.equal(startup().omitted,2);
});

test('one-use entry, per-listener origin check and authenticated module documents',bounds,async t=>{
  const {other,get,login,ticket,upstream}=await fixture(t);
  assert.equal((await get('/lab/')).status,403);
  assert.equal((await get(ticket,{origin:other})).status,403);
  assert.equal((await get(ticket,{'sec-fetch-site':'cross-site'})).status,403);
  assert.equal((await get(ticket,{host:new URL(other).host})).status,403);
  assert.equal((await get(ticket,{},'HEAD')).status,403);
  const cookie=await login();
  assert.equal((await get(ticket)).status,403);
  assert.equal((await get(ticket,{cookie})).status,404);
  assert.equal((await get('/lab/',{cookie:cookie+'x'})).status,403);
  assert.equal((await get('/lab/',{cookie,origin:other})).status,403);
  for(const [path,name] of [['/lab/','page'],['/lab/frame/','frame']]){
    const page=await get(path,{cookie:'extra=test; '+cookie});
    assert.equal(page.status,200);
    assert.equal(page.headers['content-type'],'text/html');
    assert.equal(page.headers['cache-control'],'no-store');
    assert.equal(page.headers['cross-origin-opener-policy'],'same-origin');
    assert.equal(page.headers['cross-origin-embedder-policy'],'require-corp');
    assert.equal(page.headers['referrer-policy'],'no-referrer');
    assert.match(page.headers['content-security-policy'],/frame-ancestors 'self'/);
    const script='/lab/port/'+name+'.mjs';
    assert.ok(page.text.includes('type="module" src="'+script+'"'));
    assert.ok(!page.text.includes(cookie)&&!page.text.includes(ticket));
    assert.equal((await get(script)).status,403);
    const head=await get(script,{cookie},'HEAD');
    assert.equal(head.status,200);
    assert.equal(head.text,'');
    assert.equal(head.headers['content-type'],'text/javascript');
    assert.equal(head.headers['x-content-type-options'],'nosniff');
    assert.ok((await get(script,{cookie})).text.length>0);
  }
  assert.equal(upstream.length,0);
});

test('forward only accepted asset paths, Range and backend credentials, including HEAD',bounds,async t=>{
  const {get,login,upstream}=await fixture(t);
  const cookie=await login();
  assert.equal((await get(asset)).status,403);
  assert.equal((await get('/samples/one',{cookie})).status,404);
  assert.equal((await get('/port/event',{cookie})).status,404);
  assert.equal((await get('/lab/../unknown',{cookie})).status,404);
  assert.equal((await get(asset,{cookie},'PUT')).status,405);
  assert.equal(upstream.length,0);
  const head=await get(asset,{cookie},'HEAD');
  assert.equal(head.status,200);
  assert.equal(head.text,'');
  assert.equal(head.headers['content-length'],'6');
  const partial=await get(asset,{cookie,range:'bytes=2-4','x-visitor':'front-only'});
  assert.equal(partial.status,206);
  assert.equal(partial.text,'cde');
  assert.equal(partial.headers['content-range'],'bytes 2-4/6');
  assert.equal(partial.headers['accept-ranges'],'bytes');
  assert.equal(partial.headers['content-length'],'3');
  assert.equal(partial.headers['content-type'],'text/javascript');
  assert.equal(partial.headers['cache-control'],'no-store');
  assert.equal(partial.headers['set-cookie'],undefined);
  assert.equal(partial.headers['x-internal'],undefined);
  assert.equal((await get(asset,{cookie})).text,'abcdef');
  assert.equal((await get('/lab/unlisted.mjs',{cookie})).status,404);
  assert.deepEqual(upstream.map(r=>r.method),['HEAD','GET','GET','GET']);
  assert.deepEqual(upstream.map(r=>r.headers.range),[undefined,'bytes=2-4',undefined,undefined]);
  assert.ok(upstream.every(r=>!r.headers.cookie&&!r.headers['x-visitor']&&r.headers['x-local-key']==='backend-only'));
});

test('accept only the four JSON channel calls, with explicit origin and bounded UTF-8 body',bounds,async t=>{
  const {post,other,login,events,upstream,channel}=await fixture(t);
  const cookie=await login();
  for(const headers of [{origin:''},{origin:other},{cookie:''},{'sec-fetch-site':'cross-site'}]){
    assert.equal((await post('/port/event',cookie,'{}',headers)).status,403);
  }
  for(const path of ['/port/unknown','/port/hello?query','/lab/',asset])
    assert.equal((await post(path,cookie)).status,403);
  for(const [body,headers] of [['{}',{'content-type':'text/plain'}],['{}',{'transfer-encoding':'chunked'}],
    ['{}',{'content-length':2*1024*1024+1}],['{',{}],[Buffer.from([34,255,34]),{}]]){
    assert.equal((await post('/port/event',cookie,body,headers)).status,409);
  }
  assert.equal(events.length,0);
  for(const name of ['hello','next','event','confirm']){
    const reply=await post('/port/'+name,cookie,'{"ok":true}');
    assert.equal(reply.status,200);
    assert.equal(reply.headers['content-type'],'application/json');
    assert.deepEqual(events.at(-1),{name,message:{ok:true}});
  }
  channel.event=()=>{throw Error('sensitive backend details');};
  const conflict=await post('/port/event',cookie);
  assert.equal(conflict.status,409);
  assert.equal(conflict.text,'');
  assert.equal(upstream.length,0);
});

test('lose only the first checkpoint reply after the simulated durable commit and allow retry',bounds,async t=>{
  const {post,login,channel}=await fixture(t);
  const cookie=await login();
  channel.inject='lost-reply';
  const timeline=[];
  const disrupt=channel.disrupt.bind(channel);
  channel.disrupt=name=>{timeline.push('drop');disrupt(name);};
  const packet=JSON.stringify({serial:2,body:{type:'progress',detail:{receipt:'completed:cpu'}}});
  channel.event=async message=>{
    if(message.serial===1)return {serial:1,link};
    timeline.push('request');
    if(!timeline.includes('commit')){await Promise.resolve();timeline.push('commit');}
    return {serial:message.serial,link};
  };
  assert.equal((await post('/port/event',cookie,'{"serial":1}')).status,200);
  assert.equal(channel.inject,'lost-reply');
  await assert.rejects(post('/port/event',cookie,packet),{code:'ECONNRESET'});
  assert.deepEqual(timeline,['request','commit','drop']);
  assert.equal(channel.inject,'none');
  const retry=await post('/port/event',cookie,packet);
  assert.equal(retry.status,200);
  assert.deepEqual(JSON.parse(retry.text),{serial:2,link});
  assert.deepEqual(timeline,['request','commit','drop','request']);
  assert.deepEqual(channel.disruptions,['lost-reply']);
});
