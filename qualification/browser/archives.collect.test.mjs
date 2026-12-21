// In-memory text tokens only. The doubles write real directory entries and
// compressed byte streams. Neither a raster nor a PDF should be rendered here.
import test from 'node:test';
import assert from 'node:assert/strict';
import {exerciseArchives,validArchiveCase} from './archives.mjs';
import {fake,ids,request} from '../tests/archives-doubles.mjs';

const pair=[ids[1],ids[3]];
function job(scenario='both',members=pair){
  const r=request(scenario,'farid',scenario==='combined'?41:1);
  r.collect=true;
  r.row.params.members=members;
  return r;
}

async function observe({scenario,members,mutate,refuse,fault,at}={}){
  const r=job(scenario,members),events=[],lookups=[],sent=[];
  r.progress=async e=>events.push(structuredClone(e));
  const {api,ports,stats}=fake(r,{fault,at});
  const catalog=api.catalogRecipe,runner=api.createBatchRunner,zip=ports.batchArchive;
  api.catalogRecipe=id=>{lookups.push(id);return catalog(id);};
  api.createBatchRunner=options=>{
    const client=runner(options),run=client.run;
    client.run=function(model,...args){
      run.call(this,model,...args);
      mutate?.(model);
    };
    return client;
  };
  ports.pdf=()=>assert.fail('Unexpected PDF read');
  ports.batchArchive=async(view,settings)=>{
    sent.push({recipes:view.configuration.recipes.map(r=>r.id),
      runs:view.images.map(i=>i.runs.map(r=>r.toolId))});
    if(refuse&&sent.length===1)throw refuse;
    return zip(view,settings);
  };
  const {results:[mode]}=await exerciseArchives(r,api,ports);
  const a=mode.archive;
  assert.equal(stats.reads,0);
  assert.equal(stats.working,0);
  assert.equal(stats.releases,stats.calls.length);
  assert.deepEqual(stats.steps,['unload','clear','dispose']);
  assert.equal(a.exportCalls,sent.length);
  assert.equal(a.attempted,a.records.length);
  assert.equal(a.saved,a.records.filter(v=>v.saved).length);
  assert.equal(a.complete,a.saved===a.expected);
  assert.doesNotMatch(JSON.stringify(mode),/original-token|opaque-source|\.png|\.pdf|\.json|private payload/);
  return {a,mode,stats,sent,events,lookups};
}

test('two actual recipes in one batch, one grouped archive and two isolated exports',async()=>{
  const {a,mode,stats,sent,events,lookups}=await observe();
  assert.equal(mode.functional,'reported');
  assert.equal(stats.batches,1);
  assert.deepEqual(lookups,pair);
  assert.deepEqual(a.tools,pair);
  assert.deepEqual(a.ticks,[[1,2],[2,2]]);
  assert.deepEqual(a.initial.map(e=>e.tool),[0,1]);
  assert.equal(a.frames[0].native.length,2);
  assert.equal(stats.params[1].method,'farid');
  assert.deepEqual(stats.calls,[[1,3],[1],[3]]);
  assert.deepEqual(sent.map(e=>e.runs[0]),[pair,[pair[0]],[pair[1]]]);
  assert.deepEqual(a.records.map(v=>v.entries),[9,6,7]);
  assert.deepEqual(a.records.map(v=>v.slot),[-1,0,1]);
  assert.deepEqual(a.records.slice(1).map(v=>v.requestedTool),pair);
  assert.deepEqual(a.records.slice(1).map(v=>v.observedTool),pair);
  assert.deepEqual([a.expected,a.attempted,a.exportCalls,a.saved],[3,3,3,3]);
  assert.deepEqual(events.filter(e=>e.phase==='archive-saved').map(e=>e.completed),[1,2,3]);
  for(const record of a.records){
    assert.match(record.sha256,/^[a-f0-9]{64}$/);
    assert.equal(record.directory.length,record.entries);
    assert.equal(record.cleanup,true);
    assert.ok(!('crcVerified' in record||'pdfPages' in record||'pixelSha256' in record));
    for(const entry of record.directory){
      assert.ok(Number.isInteger(entry.declaredCRC32));
      assert.equal(!!entry.sha256,entry.method===0);
    }
  }
});

test('a reduced combined export uses the selected methods at all three sizes',async()=>{
  const {a,stats,mode}=await observe({scenario:'combined',members:[ids[0],ids[4]]});
  assert.equal(a.gradient,null);
  assert.equal(mode.functional,'reported');
  assert.deepEqual(stats.calls,[[0,4]]);
  assert.equal(a.initial.length,6);
  assert.deepEqual(a.frames.map(f=>f.native.length),[2,2,2]);
  assert.equal(a.saved,1);
});

test('all ten two-of-five choices retain their own recipe indices',async()=>{
  for(let i=0;i<ids.length;i++)for(let j=i+1;j<ids.length;j++){
    const members=[ids[i],ids[j]];
    const {a,stats,lookups}=await observe({members});
    assert.deepEqual(lookups,members);
    assert.equal(a.initial.length,2);
    assert.deepEqual(stats.calls,[[i,j],[i],[j]]);
    assert.equal(a.saved,3);
    assert.equal(a.gradient,members.includes('detail.gradient')?'farid':null);
  }
});

test('the isolated owner is selected by unique tool ID despite either array changing position',async()=>{
  for(const mutate of [m=>m.images[0].runs.reverse(),m=>m.configuration.recipes.reverse()]){
    const {a,sent}=await observe({scenario:'isolated',mutate});
    assert.equal(a.saved,2);
    for(const [i,item] of sent.entries()){
      assert.deepEqual(item.recipes,[pair[i]]);
      assert.deepEqual(item.runs,[[pair[i]]]);
    }
  }
});

test('ambiguity, missing ownership or contradictory operation never select a neighbour',async()=>{
  const cases=[
    ['MISSING_RUN',m=>m.images[0].runs.shift()],
    ['AMBIGUOUS_RUN',m=>m.images[0].runs.push(m.images[0].runs[0])],
    ['MISSING_RECIPE',m=>m.configuration.recipes.shift()],
    ['AMBIGUOUS_RECIPE',m=>m.configuration.recipes.push(m.configuration.recipes[0])],
    ['ISOLATION_IDENTITY',m=>m.images[0].runs[0].operation=ids[0]]
  ];
  for(const [code,mutate] of cases){
    const {a,mode,sent,events}=await observe({scenario:'isolated',mutate});
    assert.equal(mode.functional,'failed');
    assert.deepEqual(a.records[0].error,{phase:'projection',code});
    assert.equal(a.records[0].called,false);
    assert.deepEqual(sent,[{recipes:[pair[1]],runs:[[pair[1]]]}]);
    assert.deepEqual([a.expected,a.attempted,a.exportCalls,a.saved],[2,2,1,1]);
    assert.deepEqual(events.filter(e=>['archive-incident','archive-saved'].includes(e.phase))
      .map(e=>[e.index,e.completed]),[[1,0],[2,1]]);
  }
});

test('a rejected export or an unreadable directory never inflates later progress',async()=>{
  for(const options of [{refuse:{code:'WRITE_REFUSED'}},{fault:'local'}]){
    const {a,mode,events}=await observe(options);
    assert.equal(mode.functional,'failed');
    assert.equal(a.records[0].error.code,options.refuse?'WRITE_REFUSED':'ZIP_LOCAL');
    assert.deepEqual([a.attempted,a.exportCalls,a.saved,a.complete],[3,3,2,false]);
    assert.deepEqual(events.filter(e=>e.phase==='archive-saved').map(e=>e.completed),[1,2]);
    assert.ok(a.records[0].exportMs>=0);
    if(!options.refuse)assert.equal(a.records[0].cleanup,true);
  }
});

test('retain both refusal and retirement errors, stop on a lost cleanup acknowledgement',async()=>{
  for(const extra of [{cleanupError:{code:'NO_ACK'}},{cleanupFailures:[{code:'NO_ACK'}]}]){
    const {a,mode,events}=await observe({refuse:{code:'WRITE_REFUSED',...extra}});
    assert.equal(mode.cleanupError.code,'NO_ACK');
    assert.equal(a.records[0].error.code,'WRITE_REFUSED');
    assert.equal(a.records[0].cleanupError.code,'NO_ACK');
    assert.deepEqual([a.attempted,a.exportCalls,a.saved],[1,1,0]);
    assert.equal(events.at(-1).phase,'archive-incident');
  }
  const {a,mode}=await observe({fault:'cleanup',at:1});
  assert.equal(mode.functional,'failed');
  assert.equal(a.records[1].cleanup,false);
  assert.equal(a.records[1].cleanupError.code,'ZIP_CLEANUP');
  assert.deepEqual([a.attempted,a.saved],[2,1]);
});

test('retain method errors, partial output and native read refusals inside a delivered archive',async()=>{
  const {a}=await observe({scenario:'grouped',mutate:m=>{
    const run=m.images[0].runs[0];
    run.status='failed';
    run.partial=true;
    run.error={code:'RUN_REFUSED',message:'private payload'};
    run.exportError={code:'OUTPUT_REFUSED'};
    m.errors.push(run.error);
    m.batchErrorReport={events:[{toolId:run.toolId,imageNumber:1,error:run.error}]};
    const get=m.artifacts.get;
    m.artifacts.get=path=>{m.artifacts.get=get;throw {code:'READ_REFUSED'};};
  }});
  assert.equal(a.saved,1);
  const item=a.frames[0].native[0];
  assert.equal(item.toolId,pair[0]);
  assert.equal(item.error.code,'RUN_REFUSED');
  assert.equal(item.exportError.code,'OUTPUT_REFUSED');
  assert.equal(item.partial,true);
  assert.equal(item.files[0].error.code,'READ_REFUSED');
  assert.equal(a.errors[0].code,'RUN_REFUSED');
  assert.equal(a.events[0].toolId,pair[0]);
});

test('the compact reader reports a declared CRC without certifying it',async()=>{
  const {a}=await observe({fault:'crc',scenario:'grouped'});
  assert.equal(a.records[0].directory[0].declaredCRC32,0);
  assert.equal(a.records[0].crcVerified,undefined);
  assert.equal(a.saved,1);
});

test('partial membership is canonical and available only for explicit synthetic collection',()=>{
  for(const members of [[],[ids[0],ids[0]],pair.toReversed(),['unknown']])
    assert.equal(validArchiveCase(job('both',members)),false);
  for(const change of [{collect:false},{collect:'true'},{sample:{}},{modes:['webgpu']}]){
    assert.equal(validArchiveCase({...job(),...change}),false);
  }
});
