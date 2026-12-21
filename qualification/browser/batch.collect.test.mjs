// Only opaque synthetic bytes and an in-memory importer. No browser or product.
import test from 'node:test';
import assert from 'node:assert/strict';
import {testBatch} from './batch.mjs';
import {hashFile} from './inputs.mjs';

const tools=['file.digest','file.hex'];
const row=scenario=>({id:'batch.resume-'+scenario+'-1mp',kind:'batch',config:'batch.resume',
  operation:'batch.resume',runnable:true,fixture:'noise-chart',series:[112,113,114],
  sizeMP:1,params:{tools,scenario}});

async function exercise(fault='',scenario='nominal',collect=true){
  const files=['ABC','DEF','GHI'].map(s=>new Blob([s]));
  const hashes=await Promise.all(files.map(hashFile)),events=[],calls=[];
  const store=new Map();
  store.dispose=()=>{calls.push('dispose');store.clear();};
  const model={images:[],artifacts:store,
    import(){
      this.images=files.map((blob,i)=>({blob,id:'input-'+i,width:1000,height:1000,runs:[],
        state:'done',sourceSha256:hashes[i],score:{incomplete:false}}));
      if(fault==='values')this.images[0].width=777;
      return {errors:[]};
    },
    clear(){calls.push('clear');this.images=[];}
  };
  const api={
    createBatchImporter:()=>model,
    catalogRecipe:id=>({id,operation:id,params:{offset:0,length:3}}),
    createBatchRunner({onProgress,evidenceSaver}){
      return {
        cancel(){model.cancelled=true;},
        clear(){calls.push('unload');if(fault==='cleanup')return false;},
        canResume:(m,recipes)=>fault==='unsafe'||recipes.length===2,
        async run(m,recipes,{resume}){
          if(recipes.length===1){
            calls.push('guard');
            throw Object.assign(Error('Changed plan'),{code:'BATCH_RESUME_MISMATCH'});
          }
          calls.push(resume?'resume':'run');
          if(fault==='throw')throw Object.assign(Error('Worker at /Users/name/data.bin refused'),{code:'BUSY'});
          m.resumePlan??={runId:'test'};
          m.cancelled=false;
          if(resume)m.resumeEvents=[{}];
          m.batchErrorReport=null;
          for(let slot=0;slot<6;slot++){
            const i=slot%3,image=m.images[i],index=Math.floor(slot/3),recipe=recipes[index];
            const previous=image.runs[index];
            if(previous?.status==='done'){
              previous.reused=true;
              onProgress({phase:'tool-reused',image,recipe});
            }else{
              onProgress({phase:'tool',image,recipe});
              const bad=fault==='values',proof='secret-'+slot+'-reprise.json',path='secret-'+slot+'.json';
              const run={toolId:recipe.id,status:'done',operation:recipe.id,backend:'cpu',
                files:[path,proof],resumeEvidence:{files:{metadata:proof}},
                metrics:{actualBackend:bad&&slot===2?'webgpu':'cpu',backendFallback:bad}};
              image.runs[index]=run;
              const data=index?{totalBytes:3,offset:0,bytes:bad?[65,0,67]:[65+i*3,66+i*3,67+i*3]}:
                {bytes:3,physicalFile:{sizeBytes:3},hashes:{'SHA2-256':bad?hashes[2]:hashes[i]}};
              store.set(path,new Blob([JSON.stringify({status:'ok',operation:recipe.id,data})]));
              if(fault==='parse'&&slot===0)store.set(path,new Blob(['secret-payload']));
              store.set(proof,new Blob(['evidence']));
              if(bad&&slot===3)image.runs.push({...image.runs[0],operation:'file.hex'});
              try{await evidenceSaver?.(image,run);}
              catch(e){
                run.status='failed';run.error=e;
                m.batchErrorReport={events:[{toolId:run.toolId,imageNumber:i+1,error:e}]};
              }
            }
            onProgress({phase:'pass-progress',completed:slot+1,total:6});
            if(fault==='interrupted')throw Object.assign(Error('Stopped'),{code:'ABORTED'});
            if(m.cancelled)break;
          }
        }
      };
    }
  };
  const result=await testBatch({row:row(scenario),modes:['cpu'],timeout:10000,api,
    progress:async d=>events.push(d),collect},{saveBatchRunEvidence(){},
    makeInputs:()=>fault==='missing'?null:{files,hashes,truths:[{},{},{}]}});
  const mode=result.results[0];
  assert.ok(!JSON.stringify(result).includes('secret-'));
  assert.ok(!JSON.stringify(result).includes('/Users/'));
  return {mode,b:mode.batch,events,calls,hashes};
}

test('raw batch preserves divergent cells and window measurements without oracle decisions',async()=>{
  const {mode,b,hashes}=await exercise('values');
  assert.equal(mode.functional,'reported');
  assert.equal(mode.actual,'multiple');
  assert.equal(mode.reportedFallback,true);
  assert.equal(b.imported[0].width,777);
  assert.equal(b.imported[0].hashes['SHA2-256'],hashes[0]);
  assert.equal(b.imported[0].hashes['SHA-1'],'3c01bdbb26f358bab27f267924aa2c9a03fcfdb8');
  assert.equal(b.final.filter(c=>c.slot===0).length,2);
  assert.equal(b.final.find(c=>c.slot===1).artifacts[0].measurements.hashes['SHA2-256'],hashes[2]);
  const window=b.final.find(c=>c.slot===3).artifacts[0].measurements;
  assert.deepEqual([window.available,window.compared,window.changed,window.first],[3,3,1,1]);
  assert.equal(b.final.filter(c=>c.exportSha256&&c.evidenceSha256).length,7);
  assert.doesNotMatch(JSON.stringify(mode),/"(?:checks|oracle|complete|anomalies|acceleration|numerical)"/);
  assert.equal((await exercise('values','nominal',false)).mode.error.code,'INPUT_ORDER');
});

test('malformed JSON keeps structural read information without parser snippets',async()=>{
  const {b}=await exercise('parse');
  assert.equal(b.final.length,6);
  assert.equal(b.final[0].artifacts[0].measurements.readError.code,'SyntaxError');
  assert.match(b.final[0].exportSha256,/^[a-f0-9]{64}$/);
});

test('technical interruption, cleanup and absence remain distinct',async()=>{
  const absent=await exercise('missing');
  assert.equal(absent.mode.functional,'not-run');
  assert.equal(absent.calls.length,0);
  const stopped=await exercise('throw');
  assert.equal(stopped.mode.functional,'failed');
  assert.deepEqual(stopped.mode.error,{phase:'initial',code:'BUSY',message:'Worker at [resource] refused'});
  assert.deepEqual(stopped.calls.slice(-3),['unload','clear','dispose']);
  const cleanup=await exercise('cleanup');
  assert.equal(cleanup.mode.functional,'failed');
  assert.equal(cleanup.mode.cleanupError.code,'RETIREMENT_NACK');
  assert.equal(cleanup.b.final.length,6);
});

test('a later exception does not erase the first stored export',async()=>{
  const {mode,b,calls}=await exercise('interrupted');
  assert.equal(mode.functional,'failed');
  assert.equal(mode.error.code,'ABORTED');
  assert.equal(b.interrupted.cells.length,1);
  assert.match(b.interrupted.cells[0].exportSha256,/^[a-f0-9]{64}$/);
  assert.equal(b.final.length,0);
  assert.deepEqual(calls,['run','unload','clear','dispose']);
});

test('capture keeps both passes, the first write error and the negative guard reply',async()=>{
  const {b,mode,calls}=await exercise('','error-resume');
  assert.equal(mode.functional,'reported');
  assert.equal(b.before.find(c=>c.slot===4).error.code,'QUALIFICATION_WRITE_FAILURE');
  assert.equal(b.diagnostics[0].message,'Simulated evidence write failure');
  assert.equal(b.guard.error.code,'BATCH_RESUME_MISMATCH');
  assert.deepEqual(b.retried,[4]);
  assert.deepEqual(b.retained,[0,1,2,3,5]);
  assert.equal(b.final.find(c=>c.slot===4).state,'done');
  assert.deepEqual(calls,['run','guard','resume','unload','clear','dispose']);
});

test('skip unsafe negative plan while preserving both eligibility answers and cancellation',async()=>{
  const {mode,b,calls}=await exercise('unsafe','cancel-resume');
  assert.equal(mode.functional,'reported');
  assert.equal(b.cancelled,true);
  assert.equal(b.guard.canResumeOther,true);
  assert.equal(b.guard.attempted,false);
  assert.equal(calls.includes('guard'),false);
  assert.deepEqual(b.retried,[4,5]);
});

test('the synthetic-only front door still applies when collecting',async()=>{
  const request={row:row('nominal'),collect:true,modes:['cpu'],timeout:100};
  for(const change of [{sample:{}},{modes:['webgpu']},{timeout:0},{timeout:2**31}]){
    await assert.rejects(testBatch({...request,...change}),/UNSUPPORTED_BATCH_CASE|BATCH_TIMEOUT/);
  }
});
