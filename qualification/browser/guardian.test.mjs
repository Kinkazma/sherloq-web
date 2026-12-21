import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fork} from 'node:child_process';
import {once} from 'node:events';
import {pathToFileURL} from 'node:url';
import {localEndpoint,retire,confirmClosure} from './guardian.mjs';

test('Owner shutdown requires a successful exit before the deadline',async()=>{
  await confirmClosure(Promise.resolve(true),100);
  for (const exit of [Promise.resolve(false),new Promise(()=>{})])
    await assert.rejects(confirmClosure(exit,10),/BROWSER_CLOSURE_UNCONFIRMED/);
});

test('Private control address is restricted to an opaque loopback WebSocket',()=>{
  const path='a'.repeat(64),valid='ws://127.0.0.1:1234/'+path;
  assert(localEndpoint(valid));
  for (const address of ['ws://example.invalid:1234/'+path,'ws://0.0.0.0:1234/'+path,
      'http://127.0.0.1:1234/'+path,valid+'?abc',valid+'#fragment',valid.slice(0,-1),
      'ws://name@127.0.0.1:1234/'+path,undefined]) assert(!localEndpoint(address));
});

test('Close deadline escalates only on the owned handle if it still reports a live child',async()=>{
  // The fake methods below record intent. They never touch an OS process.
  const calls=[];
  const fake={close:async()=>{calls.push('close');},process:()=>({exitCode:null,signalCode:null}),
    kill:async()=>{calls.push('kill');}};
  assert(await retire(fake));
  assert.deepEqual(calls,['close']);
  const stall=()=>new Promise(()=>{});
  assert(await retire({...fake,close:stall},5,50));
  assert.deepEqual(calls,['close','kill']);
  assert(await retire({...fake,close:stall,process:()=>({exitCode:0,signalCode:null})},5,50));
  assert.deepEqual(calls,['close','kill']);
  assert.equal(await retire({...fake,close:stall,kill:stall},5,5),false);
});

if (process.env.SHERLOQ_TEST_GUARDIAN==='1' && process.platform!=='win32') {
  test('Actual disposable Chromium disconnects when its guard loses IPC', {timeout:45000}, async t=>{
    const spec=process.env.SHERLOQ_PLAYWRIGHT;
    const {chromium}=await import(spec?pathToFileURL(spec).href:'playwright');
    const child=fork(new URL('./guardian.mjs',import.meta.url),['chromium'],{
      detached:true,execArgv:[],stdio:['ignore','ignore','ignore','ipc']});
    t.after(()=>{if(child.connected) child.disconnect();});
    const exit=once(child,'exit');
    const [{endpoint}]=await Promise.race([once(child,'message'),exit.then(()=>{throw Error('No guard');})]);
    assert(localEndpoint(endpoint));
    const browser=await chromium.connect(endpoint,{timeout:10000}).catch(()=>{throw Error('Connection failed');});
    const disconnected=once(browser,'disconnected');
    child.disconnect();
    const [[code]]=await Promise.all([exit,disconnected]);
    assert.equal(code,0);
    assert(!browser.isConnected());
  });
}
