// One actual product client, three loads. A batch import deliberately coalesces
// duplicate pixels, so pass the same immutable A through the direct client API.
import {makeInputs,hashFile} from './inputs.mjs';
import {createLifecycle,workReporter} from './lifecycle.mjs';
import {batchError,batchLabel,batchMeasurements,summarizeDeclarations} from './batch.mjs';
import {observeRoute} from './backend.mjs';
import {fixtureShapes} from './fixtures.mjs';
import {inspectPng} from '../science/scientific.mjs';
import {validateRun} from '../science/oracles.mjs';

const op='colors.pca', sizes=[1,10,1], order=[0,1,0];
const now=()=>performance.now();
const root='/wp-content/plugins/sherloq-browser/assets/';
const keys=['mode','component','invert','equalize'];
const expected={mode:'distance',component:0,invert:false,equalize:false};
const matches=p=>p&&keys.every(k=>p[k]===expected[k])&&Object.keys(p).length===4;
const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
class Failure extends Error{}
const need=(v,code)=>{if(!v)throw new Failure(code);};
const ack=x=>x!==false&&x!==0;

const parameters=p=>Object.fromEntries(keys.map(k=>{
  const v=p?.[k];
  return [k,typeof v==='boolean'||Number.isFinite(v)?v:batchLabel(v)];
}));
async function exportsObserved(item,files,inspect){
  const json=files.get('result.json'),blob=files.get('result.png');
  if(json){
    item.jsonSha256=await hashFile(json);
    if(json.size<=2*1024**2){
      try{
        const doc=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await json.arrayBuffer()));
        const data=doc?.data,sha=doc?.provenance?.originalSha256;
        item.json={operation:batchLabel(doc?.operation),state:batchLabel(doc?.status),
          originalSha256:hash(sha)?sha:null,channelOrder:batchLabel(data?.channelOrder)};
        for(const [key,n] of [['mean',3],['eigenvalues',3],['eigenvectors',9]]){
          const v=data?.[key];
          item.json[key]=Array.isArray(v)&&v.length===n&&v.every(Number.isFinite)?v:null;
        }
      }catch(e){item.jsonReadError={code:batchLabel(e?.name)};}
    }else item.jsonReadLimit=2*1024**2;
  }
  if(!blob)return;
  try{
    const png=await inspect(blob);
    item.pngWidth=png.width;
    item.pngHeight=png.height;
    item.pixelSha256=hash(png.sampleSha256)?png.sampleSha256:null;
    item.pngSha256=hash(png.hash)?png.hash:null;
  }catch(e){item.pngReadError=batchError(e);}
  if(!item.pngSha256)item.pngSha256=await hashFile(blob);
}

export function accepts(job){
  const r=job?.row;
  return r?.kind==='residence'&&r.config===op&&r.operation===op&&r.fixture==='color-chart'&&
    r.id==='residence-aba-1mp'&&r.sizeMP===1&&r.params?.scenario==='aba'&&
    Object.keys(r.params).length===2&&JSON.stringify(r.params.sizes)===JSON.stringify(sizes)&&
    JSON.stringify(job.modes)==='["cpu"]'&&!job.sample&&r.sample===undefined&&
    r.runnable===true&&r.series===undefined&&r.seed===undefined&&
    (job.timeout===null?job.collect===true:Number.isSafeInteger(job.timeout)&&job.timeout>0&&job.timeout<=2147483647);
}

export async function exerciseResidence(job,api,ports) {
  need(accepts(job),'UNSUPPORTED_RESIDENCE_CASE');
  const {row,timeout,progress}=job;
  const collect=job.collect===true;
  const s={schema:'sherloq.residence/1',scenario:'aba',driver:'tool-client',clients:0,
    invalidations:0,order:[...order],loads:[],exportsReleased:0,release:false,dispose:false};
  const mode={requested:'cpu',backend:'cpu',functional:'failed',actual:'unknown',acceleration:'unchecked',
    outputs:[],numerical:'unchecked',residence:s};
  const base={id:row.id,config:op,operation:op,sizeMP:1,fixture:row.fixture,results:[mode]};
  const life=createLifecycle(),start=now();
  let stage='inputs',client,timedOut=false;
  const timer=timeout===null?undefined:setTimeout(()=>{timedOut=true;client?.cancel();},timeout);
  const timely=()=>need(!timedOut&&(timeout===null||now()-start<timeout),'TIMEOUT');
  const phase=async name=>{
    stage=name;timely();
    await progress?.({requested:'cpu',phase:'aba-'+name});
  };
  async function cleanup(action,method){
    try{need(ack(await method()),'NACK');return true;}
    catch(e){
      mode.cleanupError??={code:'RETIREMENT_FAILURE',phase:action,
        ...(collect&&!(e instanceof Failure)&&{detail:batchError(e)})};
      return false;
    }
  }
  async function snapshot(key){
    const c=await client.capabilities();
    await life.snapshot(key,{budget:c?.memory,resources:c?.resources,scheduler:c?.scheduler});
  }
  try{
    await phase('inputs');
    const inputs=[await ports.input({...row,sizeMP:1}),await ports.input({...row,sizeMP:10})];
    if(collect&&inputs.some(i=>!i)){
      Object.assign(mode,{functional:'not-run',phase:stage,reason:'missing-input'});
      return base;
    }
    base.inputs=inputs.map(i=>i.hashes[0]);base.truth=inputs.map(i=>i.truths[0]);
    need(inputs.every(i=>i.files.length===1&&hash(i.hashes[0]))&&(collect||new Set(base.inputs).size===2),'CROSS_SOURCE');
    base.inputMs=now()-start;
    if(collect)await progress?.({phase:'input-ready',requested:'cpu',inputs:base.inputs,inputMs:base.inputMs});
    await phase('open');
    const recipe={...structuredClone(api.catalogRecipe(op)),backend:'cpu'};
    if(collect)s.recipe=parameters(recipe.params);
    need(recipe.operation===op&&(collect||matches(recipe.params)),'RECIPE');
    const work=workReporter(detail=>progress?.({requested:'cpu',...detail}));
    client=await ports.open({batchModelReuse:true,computeProfile:'maximum',
      ...(collect&&{onProgress:event=>work(event,stage)}),onInvalidated:event=>{
      s.invalidations++;
      if(collect&&s.invalidations<=8)(s.invalidationEvents??=[]).push({phase:stage,
        resultLost:typeof event?.resultLost==='boolean'?event.resultLost:null});
    }});
    s.clients++;
    await snapshot('before');
    for(let i=0;i<order.length;i++){
      const index=order[i],input=inputs[index],file=input.files[0],sourceSha256=input.hashes[0];
      const id='input-'+index,[width,height]=fixtureShapes[sizes[i]];
      await phase('load-'+i);
      const item={index,sourceSha256};
      if(collect)s.loads.push(item);
      const loadStart=now();
      await client.load({id,blob:file});
      const loadMs=now()-loadStart;
      const source=client.source;
      if(collect)Object.assign(item,{loadMs,width:source?.width,height:source?.height,
        loadedId:batchLabel(source?.id),loadedSha256:hash(source?.sha256)?source.sha256:null,
        priorResultAbsent:!client.result});
      else need(!client.result&&source.id===id&&source.sha256===sourceSha256&&
        source.width===width&&source.height===height,'REPLACEMENT');
      const task=api.batchTask(recipe,{id:'work-'+i,imageId:id,regions:[]});
      if(collect)item.task={operation:batchLabel(task.operation),params:parameters(task.params),
        backend:batchLabel(task.backend),imageId:batchLabel(task.imageId)};
      need(task.operation===op&&(collect||matches(task.params))&&task.backend==='cpu','TASK');
      await phase('compute-'+i);
      const runStart=now();
      const out=await client.run(task,{file});
      const computeMs=now()-runStart;
      if(collect){
        Object.assign(item,{computeMs,operation:batchLabel(out?.operation),surface:!!out?.surface,
          backend:batchLabel(out?.provenance?.backend),declaration:observeRoute(out),
          originalSha256:hash(out?.provenance?.originalSha256)?out.provenance.originalSha256:null,
          resultCurrent:!!out&&client.result===out,loadedSourceCurrent:client.source===source});
        if(out?.error)item.error=batchError(out.error);
        need(out&&client.result,'MISSING_RESULT');
      }else need(out?.operation===op&&out.surface&&client.result===out&&client.source===source&&
        out.provenance?.originalSha256===sourceSha256&&out.provenance?.backend==='cpu','OUTPUT_OWNER');
      life.observe(collect?out:{operation:op,status:'done',metrics:out.metrics});
      await phase('export-'+i);
      const products=[],files=new Map();
      try{
        const exportStart=now();
        for(const format of collect&&!out.surface?['json']:['json','png']){
          const product=await client.export(format,format==='png'?out.surface:undefined);
          products.push(product);
          const blob=product?.blob??product;
          if(collect)item[format+'Bytes']=blob instanceof Blob?blob.size:null;
          need(blob instanceof Blob&&blob.size>0,'EXPORT');
          files.set('result.'+format,blob);
        }
        const exportMs=now()-exportStart;
        await phase((collect?'measure-':'check-')+i);
        if(collect){
          item.exportMs=exportMs;
          await exportsObserved(item,files,ports.inspect);
          item.sourceStable=client.source===source;
          item.resultStable=client.result===out;
        }else{
          const png=await ports.inspect(files.get('result.png'));
          need(png.width===width&&png.height===height&&hash(png.sampleSha256)&&hash(png.hash),'PNG');
          const run={operation:op,toolId:op,status:'done',provenance:out.provenance,files:[...files.keys()]};
          const science=await ports.validate({row:{...row,kind:'analysis',sizeMP:sizes[i],params:recipe.params},
            source:file,truth:input.truths[0],inputSha256:sourceSha256,artifacts:files,run});
          Object.assign(item,{width,height,loadMs,computeMs,exportMs,priorResultAbsent:true,
            sourceStable:client.source===source&&client.result===out,backend:out.provenance.backend,
            pixelSha256:png.sampleSha256,pngSha256:png.hash,science});
          s.loads.push(item);
          need(item.sourceStable&&science.status==='PASSED','NUMERICAL_OR_SOURCE');
        }
      }catch(e){
        // A later PNG export can fail after the JSON was already produced.
        // Preserve the first export without retrying either product call.
        if(collect&&!timedOut&&stage==='export-'+i&&files.has('result.json')){
          try{await exportsObserved(item,files,ports.inspect);}
          catch(readError){item.jsonReadError=batchError(readError);}
        }
        throw e;
      }finally{
        for(const product of products.reverse()){
          if(typeof product?.cleanup!=='function'){
            mode.cleanupError??={phase:'export',code:'MISSING_RETIREMENT'};continue;
          }
          if(await cleanup('export',()=>product.cleanup()))s.exportsReleased++;
        }
        files.clear();
      }
      if(collect&&mode.cleanupError)throw new Failure(mode.cleanupError.code);
      need(!mode.cleanupError&&!s.invalidations,'CLIENT_INVALIDATED');
      await snapshot('load'+i);
    }
    await phase(collect?'source-hash':'comparison');
    if(collect){
      s.finalInputs=[];
      for(const input of inputs)s.finalInputs.push(await ports.hash(input.files[0]));
    }else{
      s.sourceIntact=true;
      for(const input of inputs)if(await ports.hash(input.files[0])!==input.hashes[0])s.sourceIntact=false;
      const [a,b,c]=s.loads;
      s.sameReturn=a.pixelSha256===c.pixelSha256&&a.sourceSha256===c.sourceSha256;
      s.differentMiddle=a.pixelSha256!==b.pixelSha256&&a.sourceSha256!==b.sourceSha256;
      need(s.sourceIntact&&s.sameReturn&&s.differentMiddle,'PCA_RETURN');
    }
    await snapshot('after');
  }catch(e){
    mode.error=collect&&!timedOut&&!(e instanceof Failure)?{phase:stage,...batchError(e)}:
      {phase:stage,code:timedOut?'TIMEOUT':e instanceof Failure?e.message:'RESIDENCE_FAILED'};
  }finally{
    if(client){
      s.release=await cleanup('result',async()=>{
        const x=await client.release();
        if(collect){s.resultAfterRelease=!!client.result;return ack(x);}
        return ack(x)&&!client.result;
      });
      s.dispose=await cleanup('client',()=>client.dispose());
    }
    await life.snapshot('cleaned');
    clearTimeout(timer);
    mode.lifecycle=collect?batchMeasurements(life):life.report();
    base.elapsedMs=now()-start;
    mode.elapsedMs=base.elapsedMs-(base.inputMs??0);
    if(timeout!==null&&base.elapsedMs>=timeout)mode.error={phase:stage,code:'TIMEOUT'};
    if(collect){
      summarizeDeclarations(mode,s.loads);
      if(mode.cleanupError)mode.error??={phase:'cleanup',code:mode.cleanupError.code};
      if(mode.error)mode.functional='failed';
      else if(mode.functional!=='not-run')
        mode.functional=s.loads.some(item=>item.error||!item.surface)?'failed':'reported';
    }else if(!mode.error&&!mode.cleanupError&&!s.invalidations&&s.exportsReleased===6&&s.release&&s.dispose)
      mode.functional='passed';
    else mode.error??={phase:'cleanup',code:'RESIDENCE_END'};
  }
  return base;
}

export async function testResidence(job,api) {
  const {createToolClient}=await import(root+'tool-client.js');
  return exerciseResidence(job,api,{input:makeInputs,open:createToolClient,inspect:inspectPng,
    validate:validateRun,hash:hashFile});
}
