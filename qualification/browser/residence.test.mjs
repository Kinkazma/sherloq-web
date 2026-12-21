// Protocol test only. All three passes use strings in small, opaque Blobs.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {accepts,exerciseResidence} from './residence.mjs';

const op='colors.pca';
const params={mode:'distance',component:0,invert:false,equalize:false};
const digest=n=>n.toString(16).padStart(64,'0');
const job=()=>({row:{id:'residence-aba-1mp',kind:'residence',config:op,operation:op,
  fixture:'color-chart',sizeMP:1,params:{scenario:'aba',sizes:[1,10,1]},runnable:true},
  modes:['cpu'],timeout:10000});

test('only the single CPU client scenario on two specified synthetic inputs is admitted',async()=>{
  assert.equal(accepts(job()),true);
  for(const override of [{sample:{}},{modes:['auto']},{modes:['cpu','cpu']},{timeout:0},
    {timeout:1.5},{timeout:2147483648}]){
    await assert.rejects(exerciseResidence({...job(),...override}),/UNSUPPORTED_RESIDENCE_CASE/);
  }
  for(const change of [{operation:'file.hex'},{config:'colors.space'},{fixture:'photo'},
    {runnable:false},{sample:'another'},{series:[1,2]},{seed:0},{sizeMP:10},
    {params:{scenario:'aba',sizes:[1,1,1]}},{params:{...job().row.params,extra:true}}]){
    const request=job();
    Object.assign(request.row,change);
    await assert.rejects(exerciseResidence(request),/UNSUPPORTED_RESIDENCE_CASE/);
  }
});

async function exercise(fault){
  const trace=[],phases=[],maps=[];
  const files=[new Blob(['A']),new Blob(['B'])],sizes=[[1000,1000],[4000,2500]];
  let turn=-1,index,invalidate;
  const client={
    capabilities(){return {};},
    load({id,blob}){
      turn++;
      index=files.indexOf(blob);
      assert.equal(index,[0,1,0][turn]);
      assert.equal(id,'input-'+index);
      trace.push('load'+index);
      if(!(turn===1&&fault==='stale'))this.result=null;
      const [width,height]=sizes[index];
      this.source={id,width,height,sha256:digest(index)};
      if(turn===1&&fault==='dimension')this.source.width=1000;
    },
    run(task,{file}){
      assert.equal(file,files[index]);
      assert.equal(task.id,'work-'+turn);
      assert.equal(task.imageId,this.source.id);
      assert.deepEqual(task.params,params);
      assert.equal(task.backend,'cpu');
      trace.push('run'+index);
      const provenance={originalSha256:digest(index),backend:'cpu'};
      if(turn===1&&fault==='owner')provenance.originalSha256=digest(0);
      if(turn===1&&fault==='backend')provenance.backend='webgpu';
      return this.result={operation:op,surface:{},provenance};
    },
    export(format,surface){
      assert.equal(surface,format==='png'?this.result.surface:undefined);
      trace.push(format);
      if(fault==='export'&&format==='png')throw Error('private error');
      const product={blob:new Blob([format]),cleanup(){
        trace.push('free-'+format);
        if(fault==='nack'&&format==='png')return false;
        if(fault==='throw'&&format==='png')throw Error('private cleanup error');
        return true;
      }};
      if(fault==='missing'&&format==='png')delete product.cleanup;
      return product;
    },
    release(){
      trace.push('release');
      if(fault!=='retained')this.result=null;
      return fault!=='release';
    },
    dispose(){
      trace.push('dispose');
      if(fault==='dispose')return 0;
    }
  };
  const api={
    catalogRecipe(key){assert.equal(key,op);return {operation:op,params};},
    batchTask(recipe,options){
      return {...recipe,...options,...(fault==='task'?{params:{...params,component:1}}:{})};
    }
  };
  const ports={
    input(row){
      const i=row.sizeMP===1?0:1;
      trace.push('input'+i);
      return {files:[files[i]],hashes:[digest(fault==='same-input'?0:i)],truths:[{i}]};
    },
    open(options){
      trace.push('open');
      assert.equal(options.batchModelReuse,true);
      assert.equal(options.computeProfile,'maximum');
      invalidate=options.onInvalidated;
      return client;
    },
    async inspect(blob){
      assert.equal(await blob.text(),'png');
      const [width,height]=sizes[index];
      // Re-encoding A may change the encoded digest without changing its samples.
      const shifted=fault==='drift'&&turn===2;
      return {width,height,hash:digest(10+turn),
        sampleSha256:digest(20+(fault==='constant'?0:shifted?2:index))};
    },
    async validate({row,source,truth,artifacts,inputSha256,run}){
      trace.push('validate');
      assert.equal(source,files[index]);
      assert.equal(truth.i,index);
      assert.equal(inputSha256,digest(index));
      assert.equal(row.kind,'analysis');
      assert.equal(row.sizeMP,[1,10,1][turn]);
      assert.deepEqual(row.params,params);
      assert.deepEqual(run.files,['result.json','result.png']);
      assert.equal(await artifacts.get('result.json').text(),'json');
      maps.push(artifacts);
      if(fault==='invalidate')invalidate();
      if(fault==='swapped')client.source={...client.source};
      return {status:fault==='oracle'?'INCONCLUSIVE':'PASSED'};
    },
    hash(file){return digest(fault==='changed'?3:files.indexOf(file));}
  };
  const result=await exerciseResidence({...job(),progress:e=>phases.push(e.phase)},api,ports);
  assert.ok(maps.every(m=>m.size===0),'the export index must be cleared after verification');
  assert.ok(!JSON.stringify(result).includes('private'));
  return {trace,phases,mode:result.results[0],result};
}

test('one client loads A, B and the original A, retiring six distinct exports in order',async()=>{
  const {mode,result,trace,phases}=await exercise();
  const r=mode.residence;
  assert.equal(mode.functional,'passed',mode.error?.code);
  assert.deepEqual(result.inputs,[digest(0),digest(1)]);
  assert.deepEqual(trace,['input0','input1','open',...[0,1,0].flatMap(i=>
    ['load'+i,'run'+i,'json','png','validate','free-png','free-json']),'release','dispose']);
  assert.deepEqual(phases,['aba-inputs','aba-open',...[0,1,2].flatMap(i=>
    ['load','compute','export','check'].map(step=>'aba-'+step+'-'+i)),'aba-comparison']);
  assert.deepEqual(Object.keys(mode.lifecycle.phases),['before','load0','load1','load2','after','cleaned']);
  assert.deepEqual(mode.lifecycle.runs.map(run=>run.operation),[op,op,op]);
  assert.deepEqual(r.loads.map(x=>x.index),[0,1,0]);
  assert.deepEqual(r.loads.map(x=>x.pixelSha256),[digest(20),digest(21),digest(20)]);
  assert.notEqual(r.loads[0].pngSha256,r.loads[2].pngSha256);
  assert.deepEqual([r.clients,r.invalidations,r.exportsReleased,r.release,r.dispose],[1,0,6,true,true]);
  assert.deepEqual([r.sourceIntact,r.sameReturn,r.differentMiddle],[true,true,true]);
  assert.deepEqual([mode.actual,mode.acceleration,mode.numerical],['unknown','unchecked','unchecked']);
});

test('reject stale state, wrong owner, lost client, missing oracle or inconsistent return',async()=>{
  for(const [fault,code] of Object.entries({'same-input':'CROSS_SOURCE',task:'TASK',stale:'REPLACEMENT',
    dimension:'REPLACEMENT',owner:'OUTPUT_OWNER',backend:'OUTPUT_OWNER',swapped:'NUMERICAL_OR_SOURCE',
    oracle:'NUMERICAL_OR_SOURCE',invalidate:'CLIENT_INVALIDATED',changed:'PCA_RETURN',
    drift:'PCA_RETURN',constant:'PCA_RETURN',export:'RESIDENCE_FAILED'})){
    const {mode,trace}=await exercise(fault);
    assert.equal(mode.functional,'failed',fault);
    assert.equal(mode.error.code,code,fault);
    if(fault==='same-input')assert.ok(!trace.includes('open'));
    else assert.deepEqual(trace.slice(-2),['release','dispose'],fault);
    if(fault==='export')assert.equal(trace.at(-3),'free-json');
    if(fault==='stale')assert.ok(!trace.includes('run1'));
  }
});

test('a refused or missing retirement cannot earn a pass or prevent further cleanup',async()=>{
  for(const [fault,phase] of Object.entries({missing:'export',nack:'export',throw:'export',
    retained:'result',release:'result',dispose:'client'})){
    const {mode,trace}=await exercise(fault);
    assert.equal(mode.functional,'failed',fault);
    assert.equal(mode.cleanupError.phase,phase,fault);
    assert.equal(mode.cleanupError.code,fault==='missing'?'MISSING_RETIREMENT':'RETIREMENT_FAILURE',fault);
    assert.deepEqual(trace.slice(-2),['release','dispose'],fault);
    if(phase==='export'){
      assert.equal(trace.at(-3),'free-json');
      assert.equal(mode.residence.exportsReleased,1);
      assert.ok(!trace.includes('load1'));
    }
  }
});
