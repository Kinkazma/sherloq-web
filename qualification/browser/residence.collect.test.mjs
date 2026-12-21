// Opaque markers only. The PNG reader, catalog, task and client are doubles.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {exerciseResidence} from './residence.mjs';

const operation='colors.pca';
const params={mode:'distance',component:0,invert:false,equalize:false};
const row={id:'residence-aba-1mp',kind:'residence',config:operation,operation,fixture:'color-chart',
  runnable:true,sizeMP:1,params:{scenario:'aba',sizes:[1,10,1]}};
const sha=n=>n.toString(16).padStart(64,'0');

async function exercise(fault=''){
  const calls=[],phases=[],files=[new Blob(['A']),new Blob(['B'])];
  const drift=fault==='drift';
  let turn=-1;
  const api={
    catalogRecipe:()=>({operation,params}),
    batchTask:(recipe,options)=>({...recipe,...options,params:{...params,component:drift?1:0},
      backend:fault==='unsafe'?'webgpu':'cpu'})
  };
  const client={
    capabilities(){return {};},
    load({id,blob}){
      turn++;
      const i=files.indexOf(blob);
      calls.push('load'+i);
      if(!(drift&&turn===1))this.result=null;
      this.source={id,width:drift?900:1000,height:1000,sha256:sha(i)};
    },
    run(){
      calls.push('run');
      if(fault==='throw'&&turn===1)
        throw Object.assign(Error('Restart /private/folder/something'),{code:'CLIENT_LOST'});
      const other=drift&&turn===1;
      return this.result={operation,surface:{},metrics:{actualBackend:other?'webgpu':'cpu'},
        provenance:{originalSha256:other?sha(8):this.source.sha256,backend:other?'webgpu':'cpu'}};
    },
    export(format){
      if(fault==='export'&&format==='png')throw Object.assign(Error('No surface'),{code:'NO_SURFACE'});
      const json={operation,status:'ok',data:{mean:[10,20,30],channelOrder:'BGR',ignored:'private payload'}};
      const blob=new Blob([format==='json'?JSON.stringify(json):'unread']);
      return {blob,cleanup(){calls.push('free-'+format);return !(fault==='cleanup'&&format==='png');}};
    },
    release(){calls.push('release');if(!drift)this.result=null;},
    dispose(){calls.push('dispose');}
  };
  const ports={
    input(spec){
      if(fault==='missing')return null;
      const i=spec.sizeMP===1?0:1;
      return {files:[files[i]],hashes:[sha(i)],truths:[{}]};
    },
    open:()=>client,
    validate(){calls.push('oracle');throw Error('Oracle must not run');},
    hash:file=>sha(drift?5:files.indexOf(file)),
    inspect(){
      if(fault==='decoder')throw Object.assign(Error('Decoder unavailable'),{code:'DECODE'});
      return {width:101,height:102,hash:sha(10+turn),sampleSha256:sha(20+(drift?turn:turn%2))};
    }
  };
  const output=await exerciseResidence({row,modes:['cpu'],timeout:10000,collect:true,
    progress:e=>phases.push(e.phase)},api,ports);
  const mode=output.results[0];
  assert.equal(calls.includes('oracle'),false);
  assert.doesNotMatch(JSON.stringify(output),/private payload|\/private\/|"(?:science|anomalies|sameReturn|differentMiddle|sourceIntact|acceleration|numerical)"/);
  return {calls,mode,s:mode.residence,phases,output};
}

test('capture all source, task, execution, export and retirement facts even across divergences',async()=>{
  const {mode,s,calls,phases,output}=await exercise('drift');
  assert.equal(mode.functional,'reported');
  assert.equal(mode.actual,'multiple');
  assert.deepEqual(calls.filter(c=>c.startsWith('load')),['load0','load1','load0']);
  assert.deepEqual(s.loads.map(l=>l.pixelSha256),[sha(20),sha(21),sha(22)]);
  assert.deepEqual(s.loads.map(l=>l.task.params.component),[1,1,1]);
  assert.deepEqual(output.inputs,[sha(0),sha(1)]);
  assert.deepEqual(s.finalInputs,[sha(5),sha(5)]);
  const b=s.loads[1];
  assert.deepEqual([b.loadedSha256,b.originalSha256,b.priorResultAbsent,b.backend],
    [sha(1),sha(8),false,'webgpu']);
  assert.deepEqual([b.width,b.pngWidth,b.pngHeight],[900,101,102]);
  assert.deepEqual(b.json.mean,[10,20,30]);
  assert.match(b.jsonSha256,/^[a-f0-9]{64}$/);
  assert.equal(s.exportsReleased,6);
  assert.equal(s.resultAfterRelease,true);
  assert.equal(phases.at(-1),'aba-source-hash');
  assert.deepEqual(calls.slice(-2),['release','dispose']);
});

test('a later export exception preserves the available JSON before releasing it',async()=>{
  const {s,calls,mode}=await exercise('export');
  assert.equal(mode.functional,'failed');
  assert.equal(mode.error.code,'NO_SURFACE');
  assert.match(s.loads[0].jsonSha256,/^[a-f0-9]{64}$/);
  assert.equal(s.loads[0].pngSha256,undefined);
  assert.deepEqual(calls.slice(-3),['free-json','release','dispose']);
});

test('a reader error keeps the digest of each exported Blob and its error separately',async()=>{
  const {s}=await exercise('decoder');
  assert.equal(s.loads.length,3);
  for(const item of s.loads){
    assert.equal(item.pngReadError.code,'DECODE');
    assert.match(item.pngSha256,/^[a-f0-9]{64}$/);
    assert.equal(item.pixelSha256,undefined);
  }
});

test('preserve completed A and the load of B on technical failure, always release',async()=>{
  const {mode,s,calls}=await exercise('throw');
  assert.equal(mode.functional,'failed');
  assert.deepEqual(mode.error,{phase:'compute-1',code:'CLIENT_LOST',message:'Restart [resource]'});
  assert.equal(s.loads[0].pixelSha256,sha(20));
  assert.equal(s.loads[1].loadedSha256,sha(1));
  assert.equal(s.loads.length,2);
  assert.deepEqual(calls.slice(-2),['release','dispose']);
  const failed=await exercise('cleanup');
  assert.equal(failed.mode.functional,'failed');
  assert.equal(failed.mode.cleanupError.phase,'export');
  assert.deepEqual(failed.calls.slice(-4),['free-png','free-json','release','dispose']);
});

test('a missing fixture starts nothing and an unexpected task backend is never executed',async()=>{
  const absent=await exercise('missing');
  assert.equal(absent.mode.functional,'not-run');
  assert.deepEqual(absent.calls,[]);
  const unsafe=await exercise('unsafe');
  assert.equal(unsafe.mode.functional,'failed');
  assert.equal(unsafe.s.loads[0].task.backend,'webgpu');
  assert.ok(!unsafe.calls.includes('run'));
  await assert.rejects(exerciseResidence({row,modes:['cpu'],timeout:10,collect:true,sample:{}}),
    /UNSUPPORTED_RESIDENCE_CASE/);
});
