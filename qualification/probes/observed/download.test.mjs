import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {mkdtemp,writeFile,rm,unlink} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createTransfer} from './download.mjs';
import {downloadOptions} from '../../browser/guardian.mjs';

const origin='http://127.0.0.1:3110',token='blob:'+origin+'/12345678-4321-4321-4321-123456789abc';

test('normal contexts have no downloads folder, the opt-in needs a disposable workspace',()=>{
  const flags={SHERLOQ_OBSERVE_UI:'1',SHERLOQ_OBSERVE_DOWNLOAD:'1'};
  assert.deepEqual(downloadOptions({}),{});
  for(const name of ['','.',process.cwd()])assert.throws(()=>downloadOptions({...flags,TMPDIR:name}));
  const home=join(process.cwd(),'.work-1234');
  assert.equal(downloadOptions({...flags,TMPDIR:home}).downloadsPath,join(home,'browser-output'));
});

async function fixture(t,fault){
  const dir=await mkdtemp(fileURLToPath(new URL('../../../.work-transfer-',import.meta.url)));
  t.after(()=>rm(dir,{recursive:true}));
  const path=join(dir,'private-token');
  const data=Buffer.from('opaque artificial payload');
  const host=createTransfer(origin,dir,{waitMs:fault==='missing'?5:2000,
    ...(fault.startsWith('stall')&&{budgetMs:250,releaseMs:80})});
  const never=()=>new Promise(()=>{});
  const artifact={
    url:()=>token,
    async failure(){if(fault==='stall-write')await never();return fault==='write'?'private-reason':null;},
    async createReadStream(){if(fault==='stream')throw Error('private-error');return Readable.from([data]);},
    async delete(){if(fault==='stall-delete')await never();if(fault==='cleanup')throw Error('private-error');await unlink(path);}
  };
  const page={
    target(){return fault==='foreign'?'https://example.invalid/':token;},
    async dispatch(){
      assert.equal(host.accept({url:()=>token+'a'}),false);
      if(fault==='missing')return 1;
      await writeFile(path,data,{flag:'wx'});
      assert.equal(host.accept(artifact),true);
      assert.equal(host.accept(artifact),false);
      return 1;
    }
  };
  const handle={evaluate:(call,key)=>call(page,key)};
  assert.equal(host.accept(artifact),false);
  const steps=[];
  const out=await host.save(handle,'quick',(stage,values)=>steps.push({stage,values}));
  assert.equal(host.accept(artifact),false);
  assert.equal((await host.save(handle,'quick')).error,'preparation');
  assert.doesNotMatch(JSON.stringify(out),/private|payload|127\.0|blob:/);
  return {out,data,steps};
}

test('capture exactly one matching host event, count the transient file and delete it',async t=>{
  const {out,data}=await fixture(t,'');
  assert.equal(out.sha256,createHash('sha256').update(data).digest('hex'));
  assert.equal(out.bytes,data.length);assert.equal(out.diskBytes,data.length);
  assert.deepEqual([out.delivered,out.deleted,out.remaining],[true,true,0]);
});

test('a stuck write or release still leaves phase and byte evidence',{timeout:3000},async t=>{
  const a=await fixture(t,'stall-write');
  assert.equal(a.out.error,'browser-write');
  assert.equal(a.out.deleted,true);
  assert.deepEqual(a.steps.map(t=>t.stage),['host-dispatch','host-download-event','host-browser-write','host-delete']);
  const b=await fixture(t,'stall-delete');
  assert.equal(b.out.deleted,false);
  assert.equal(b.out.remaining,1);
  assert.equal(b.steps.at(-1).values.sha256,b.out.sha256);
  assert.equal(b.steps.at(-1).stage,'host-delete');
});

test('record a missing host event, failed write, failed read or unconfirmed removal separately',async t=>{
  for(const [fault,error,seen] of [['foreign','preparation',false],['missing','download-event',false],
      ['write','browser-write',true],['stream','readback',true],['cleanup',undefined,true]]){
    const {out}=await fixture(t,fault);
    assert.equal(out.error,error);
    assert.equal(out.received,seen);
    if(seen)assert.equal(out.deleted,fault!=='cleanup');
    assert.equal(out.remaining,fault==='cleanup'?1:0);
  }
});
