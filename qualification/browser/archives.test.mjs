import test from 'node:test';
import assert from 'node:assert/strict';
import {validArchiveCase} from './archives.mjs';
import {ids,sha,dimensions,request,run} from '../tests/archives-doubles.mjs';

const names=['grouped','isolated','both'];

test('Trace entries and preserve completed archive facts before an interruption',async()=>{
  const events=[];
  const r=request('both');
  r.progress=async detail=>events.push(structuredClone(detail));
  const {a}=await run(r,{fault:'pdf',at:1});
  const saved=events.filter(e=>e.phase==='archive-saved');
  assert.equal(saved.length,1);
  assert.equal(saved[0].archive.sha256,a.records[0].sha256);
  assert.equal(saved[0].completed,1);
  assert.equal(saved[0].index,0);
  assert.equal(events.at(-1).index,1);
  assert.equal(events.at(-1).phase,'archive-pdf');
  assert.equal(events.filter(e=>e.phase==='archive-zip-member'&&e.index===0).length,18);
  const entries=events.filter(e=>e.phase==='archive-zip-crc'&&e.index===0);
  assert.equal(entries.length,18);
  assert.ok(entries.every(e=>e.archive.expanded===e.archive.bytes&&e.archive.pieces>0&&
       /^[0-9a-f]{64}$/.test(e.archive.sha256)));
  assert.doesNotMatch(JSON.stringify(events),/\.png|\.json|\.pdf|original-token|opaque-source/);
});

test('Accept only this synthetic chart and explicit CPU method, gradient and export scope',()=>{
  const r=request();
  assert.ok(validArchiveCase(r));
  for(const change of [{runnable:false},{seed:1},{sample:'other'},{series:[1,2]},
    {fixture:'jpeg-edit'},{params:{...r.row.params,extra:true}},{kind:'batch'}])
    assert.equal(validArchiveCase({...r,row:{...r.row,...change}}),false);
  for(const wrong of [request('future'),request('both','invalid'),request('both','sobel',2),
    {...r,modes:['webgpu']},{...r,sample:{files:[]}}])assert.equal(validArchiveCase(wrong),false);
});

test('The combined job is exactly 1, 10 and 30 MP in order, never one 41 MP raster',()=>{
  const c=request('combined','krawetz',41);
  assert.ok(validArchiveCase(c));
  assert.equal(validArchiveCase(request('combined','sobel',30)),false);
  assert.equal(validArchiveCase(request('grouped','sobel',41)),false);
  for(const sizes of [undefined,[],[1,10],[30,10,1],[1,1,30],[1,10,30,1]]){
    c.row.params.sizes=sizes;
    assert.equal(validArchiveCase(c),false);
  }
});

test('One three-image analysis, 15 starts, one 50-entry ZIP, distinct source owners',async()=>{
  const {mode,a,stats,base}=await run(request('combined','krawetz',41));
  assert.equal(mode.functional,'passed',JSON.stringify(mode.error));
  assert.equal(a.schema,'sherloq.archive-batch/1');
  assert.equal(a.complete,true);
  assert.deepEqual(stats.calls,[[0,1,2,3,4]]);
  assert.equal(stats.reads,30);
  assert.equal(stats.params[3].border,'omit');
  assert.equal(ids[4],'ela.bitrate');
  assert.deepEqual(stats.params[4],{removed:1});
  assert.deepEqual(a.initial,Array.from({length:15},(_,i)=>i));
  assert.deepEqual(a.ticks,a.initial.map(i=>i+1));
  assert.deepEqual(mode.lifecycle.runs.map(r=>r.operation),ids.flatMap(id=>[id,id,id]));
  assert.deepEqual(base.inputs,a.sizes.map(size=>sha('original-token-'+size)));
  assert.deepEqual(a.sizes,[1,10,30]);
  assert.equal(new Set(a.frames.flatMap(frame=>frame.native.flatMap(m=>
    [m.jsonSha256,m.replaySha256]))).size,30);
  assert.equal(a.records.length,1);
  const [rec]=a.records;
  assert.deepEqual([rec.slot,rec.entries,rec.crcVerified,rec.hashedFiles,rec.pngCount,
    rec.pdfMethods,rec.pdfStudies,rec.cleanup],[-1,50,50,50,18,5,3,true]);
  for(const [index,frame] of a.frames.entries()){
    const archived=rec.frames[index];
    assert.equal(frame.index,index);
    assert.equal(archived.index,index);
    assert.equal(frame.inputSha256,base.inputs[index]);
    assert.equal(archived.sourceSha256,frame.inputSha256);
    assert.deepEqual([frame.width,frame.height],dimensions.get(a.sizes[index]));
    assert.equal(archived.documentPixelSha256,frame.sourcePixelSha256);
    assert.deepEqual(archived.methods.map(m=>m.slot),[0,1,2,3,4]);
    for(const m of archived.methods){
      for(const field of ['jsonSha256','replaySha256','pixelSha256'])
        assert.equal(m[field],frame.native[m.slot][field]);
    }
  }
  assert.doesNotMatch(JSON.stringify(a),/\.png|\.json|\.pdf|original-token|opaque-source/);
});

for(const [fault,code] of Object.entries({swap:'PHOTO_STATE',foreign:'MANIFEST_STUDY',
  missing:'MANIFEST',cross:'ZIP_MISSING_OR_SHARED',studies:'PDF_STUDIES',order:'METHOD_ORDER',
  domain:'PNG_DOMAIN',rename:'MANIFEST_COMPLETION',partial:'MANIFEST_COMPLETION'})){
  test('Reject combined '+fault+' without retaining temporary files',async()=>{
    const {mode,a}=await run(request('combined','sobel',41),{fault});
    assert.equal(mode.error?.code,code);
    assert.equal(mode.functional,'failed');
    assert.equal(a.complete,false);
    assert.deepEqual(a.records,[]);
  });
}

for(const [i,name] of names.entries()){
  test('One analysis, complete '+name+' export and sequential retirement',async()=>{
    const r=request(name,['gaussian','farid','sobel'][i],[1,10,30][i]);
    const {mode,a,stats}=await run(r);
    assert.equal(mode.functional,'passed',JSON.stringify(mode.error));
    assert.equal(a.complete,true);
    assert.deepEqual(a.records.map(r=>r.slot),[[-1],[0,1,2,3,4],[-1,0,1,2,3,4]][i]);
    assert.deepEqual(a.native.map(m=>m.slot),[0,1,2,3,4]);
    assert.equal(a.native[1].pngSha256,null);
    assert.deepEqual(stats.params[3],{method:r.row.params.gradient,kernelSize:[9,5,3][i],
      intensity:i===2?95:0,border:'reflect'});
    assert.equal(stats.reads,10);
    for(const entry of a.records){
      assert.equal(entry.entries,entry.slot===-1?18:entry.slot===1?6:7);
      assert.equal(entry.entries,entry.crcVerified);
      assert.equal(entry.entries,entry.hashedFiles);
      assert.equal(entry.documentPixelSha256,a.sourcePixelSha256);
      assert.equal(entry.pdfMethods,entry.methods.length);
      assert.equal(entry.cleanup,true);
      for(const m of entry.methods){
        const orig=a.native[m.slot];
        assert.equal(m.pixelSha256,orig.pixelSha256);
        assert.equal(m.replaySha256,orig.replaySha256);
        assert.equal(m.jsonSha256,orig.jsonSha256);
        if(m.slot!==1)assert.notEqual(m.pngSha256,orig.pngSha256);
      }
    }
    assert.doesNotMatch(JSON.stringify(a),/\.png|\.json|\.pdf|original-token|opaque-source/);
  });
}

for(const [fault,code] of Object.entries({reuse:'METHOD_ORDER',params:'RECIPE_RESULT',
  histogram:'HISTOGRAM_COUNTS',crc:'ZIP_CRC',size:'ZIP_EXPANDED_SIZE',local:'ZIP_LOCAL',
  pixels:'PIXELS_CHANGED',method:'METHOD_BYTES',pdf:'PDF_RECIPES',orphan:'ZIP_DIRECTORY',
  manifest:'RECIPE_RESULT',conversion:'CONVERSION',context:'ISOLATION_CONTEXT',cleanup:'ZIP_CLEANUP',
  unload:'BATCH_CLEANUP'})){
  test('Reject '+fault+' and retire all owners',async()=>{
    const {a,mode}=await run(request('both'),{fault,at:1});
    assert.equal(mode.functional,'failed');
    assert.equal(a.complete,false);
    assert.equal(mode.error?.code,code);
    assert.equal(a.records.length,['reuse','params','histogram'].includes(fault)?0:fault==='unload'?6:1);
    if(fault==='cleanup'||fault==='unload')assert.equal(mode.cleanupError.code,code);
  });
}
