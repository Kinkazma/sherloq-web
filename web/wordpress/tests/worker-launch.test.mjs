import test from 'node:test';
import assert from 'node:assert/strict';

test('same-origin nested workers get distinct entry URLs without changing session or owner',async t=>{
  const sid=crypto.randomUUID(),owner=crypto.randomUUID();
  const base='https://example.test/assets/';
  const root=new URL('worker.mjs?sherloqSession='+sid+'&sherloqDependencyOwner='+owner,base);
  const marker=Symbol.for('sherloq.runtime.context');
  const originals=new Map();
  function install(key,value){
    originals.set(key,Object.getOwnPropertyDescriptor(globalThis,key));
    Object.defineProperty(globalThis,key,{configurable:true,writable:true,value});
  }
  t.after(()=>{
    for(const [key,descriptor] of originals){
      if(descriptor)Object.defineProperty(globalThis,key,descriptor);
      else delete globalThis[key];
    }
  });
  install(marker,undefined);
  install('location',root);
  install('fetch',undefined);
  install('BroadcastChannel',undefined);
  install('console',Object.create(console));
  install('Worker',class extends EventTarget{
    constructor(url,options){super();this.url=new URL(url,root);this.options=options;}
    terminate(){}
  });
  await import('../sherloq-browser/assets/runtime-context.js?nested-launch');
  const target=new URL('trufor-v3/noiseprint-worker.mjs?v=keep',base);
  const opts={type:'module'},spawn=url=>new Worker(url,opts);
  const children=[spawn(target),spawn(target),spawn(target)];
  assert.equal(new Set(children.map(c=>c.url.href)).size,3);
  assert.equal(target.search,'?v=keep');
  for(const child of children){
    const u=child.url;
    assert.equal(u.pathname,target.pathname);
    assert.equal(u.searchParams.get('v'),'keep');
    assert.equal(u.searchParams.get('sherloqSession'),sid);
    assert.equal(u.searchParams.get('sherloqDependencyOwner'),owner);
    assert.equal(child.options,opts);
    assert.equal(new URL('./native.program.json',u).search,'');
    child.terminate();
  }
  for(const address of ['blob:https://example.test/opaque','https://other.invalid/outside.js']){
    assert.equal(spawn(address).url.href,address);
  }
});
