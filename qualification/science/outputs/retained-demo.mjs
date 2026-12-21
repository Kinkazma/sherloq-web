// Hermetic protocol controls. No model, source file, image or browser.
import {readFile,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {sha256} from './double.mjs';
import {simulateRetained} from './retained-double.mjs';

const schema='sherloq.synthetic-retained-outputs/1';
const digest=v=>sha256(JSON.stringify(v));
const encode=doc=>JSON.stringify(doc)+'\n';
const limit=65536;
const modules=['retained-demo','retained-double','retained','double','adapter','compare',
  '../scientific','../metrics','../../browser/views','../../browser/proxy','../../browser/inputs','../../browser/fixtures'];
const names=['map','confidence','score'];
const expectations={
  'exact':['AGREEMENT',true,true],
  'same-display':['DIFFERENCE',false,true],
  'score-drift':['DIFFERENCE',false,true],
  'release-failure':['AGREEMENT',false,false],
  'no-evidence':['INCONCLUSIVE',false,true],
  'model-drift':['INCONCLUSIVE',false,true],
  'swapped-owner':['INCONCLUSIVE',false,true]
};

async function provenance(){
  const hashes=[];
  for(const name of modules)hashes.push(sha256(await readFile(new URL(name+'.mjs',import.meta.url))));
  return digest(hashes);
}

function measure(result){
  const m=result?.metrics;
  if(!m)return null;
  return {count:m.count,maxAbs:m.maxAbs,overTolerance:m.overTolerance,first:m.firstOverTolerance,
    changedSamples:m.changedSamples,decisions:result.decisions,fidelity:result.fidelity};
}

async function trial(id){
  const {diagnostic:d,totals,codes}=await simulateRetained(id);
  const c=d.comparison,s=d.summary;
  const equalCodes=Object.keys(codes.reference).every(k=>codes.reference[k]===codes.candidate[k]);
  const measures=Object.fromEntries(names.map(k=>[k,measure(c?.outputs[k])]));
  const [expected,accepted,clean]=expectations[id];
  const comparable=expected!=='INCONCLUSIVE';
  let verified=d.views.passed&&s.functional==='passed'&&s.accepted===accepted&&s.clean===clean&&
    s.numerical===expected&&s.exitCode===(accepted?0:2)&&s.approved===(id!=='no-evidence')&&
    s.linked===(id!=='swapped-owner')&&totals.reference===1&&totals.candidate===1&&totals.workspace===1&&
    totals.elements===(comparable?4000000:0)&&equalCodes;
  if(comparable){
    verified&&=s.checkpoints===9&&measures.map?.count===1e6&&measures.confidence?.count===1e6&&
      measures.score?.count===1&&measures.confidence.maxAbs===0&&
      c.summary.decisions===(id==='score-drift'?'CHANGED':'UNCHANGED');
    if(id==='same-display')verified&&=measures.map.maxAbs===Math.fround(.2515)-.25&&
      measures.map.first?.index===12345&&measures.map.overTolerance===1&&measures.map.changedSamples===0;
    else verified&&=measures.map.maxAbs===0;
    if(id==='score-drift')verified&&=Math.abs(measures.score.maxAbs-.002)<1e-14&&
      measures.score.overTolerance===1&&measures.score.changedSamples===1;
    else verified&&=measures.score.maxAbs===0;
  }
  if(id==='release-failure')verified&&=d.cleanup.candidate==='FAILED'&&d.cleanup.reference==='RELEASED'&&
    s.issues.includes('RELEASE_CANDIDATE');
  if(id==='no-evidence')verified&&=!c&&s.issues.includes('UNVERIFIED_REFERENCE');
  if(id==='model-drift')verified&&=c?.summary.issues.includes('candidate.unbound-modelSha256');
  if(id==='swapped-owner')verified&&=!c&&s.issues.includes('UNBOUND_PREDICTION');
  return {id,verified:!!verified,expected,summary:s,issues:c?.summary.issues??[],observed:d.views.observed,
    draws:d.views.draws,runClicks:d.views.runClicks,equalSyntheticCodes:equalCodes,codeSha256:digest(codes),
    measures,cleanup:d.cleanup,totals,diagnosticSha256:digest(d)};
}

export async function demonstrate(){
  const modulesSha256=await provenance(),cases=[];
  for(const id of Object.keys(expectations))cases.push(await trial(id));
  const ok=cases.every(t=>t.verified)&&await provenance()===modulesSha256;
  const receipt={schema,modulesSha256,controls:{width:1000,height:1000,tolerance:.001,thresholds:[.5],
      blockElements:65536,scope:'SYNTHETIC_ONLY',renderedPixelsVerified:false,modelExecutionVerified:false,
      accelerationVerified:false,deploymentVerified:false},cases,
    summary:{status:ok?'CONTROL_PASSED':'CONTROL_FAILED',checked:cases.length,
      matched:cases.filter(t=>t.verified).length,accepted:cases.filter(t=>t.summary.accepted).length,exitCode:ok?0:2}};
  return {...receipt,sha256:digest(receipt)};
}

export async function verifyReceipt(raw){
  if(typeof raw!=='string'||raw.length>limit)throw RangeError('Bad receipt');
  const {sha256:seal,...doc}=JSON.parse(raw);
  if(doc.schema!==schema||seal!==digest(doc)||encode(await demonstrate())!==raw)
    throw Error('Replay mismatch');
  return doc.summary;
}

async function main(args){
  const [command,key,file]=args;
  if(command==='verify'&&args.length===2){
    let raw='';
    if(key==='-'){
      process.stdin.setEncoding('utf8');
      for await(const part of process.stdin){
        raw+=part;
        if(raw.length>limit)throw Error('Oversize receipt');
      }
    }else{
      const {stat}=await import('node:fs/promises');
      const info=await stat(key);
      if(!info.isFile()||info.size>limit)throw Error('Invalid receipt');
      raw=await readFile(key,'utf8');
    }
    const summary=await verifyReceipt(raw);
    process.stdout.write(encode({verified:true,...summary}));
    return summary.exitCode;
  }
  if(command!=='run'||!(args.length===1||args.length===3&&key==='--out'&&file))
    throw Error('Expected run or verify');
  const doc=await demonstrate(),raw=encode(doc);
  if(raw.length>limit)throw Error('Oversize output');
  if(file){
    await writeFile(file,raw,{encoding:'utf8',flag:'wx'});
    process.stdout.write(encode(doc.summary));
  }else process.stdout.write(raw);
  return doc.summary.exitCode;
}

if(process.argv[1]===fileURLToPath(import.meta.url)){
  try{process.exitCode=await main(process.argv.slice(2))}
  catch{process.stderr.write('retained-demo: invalid command, receipt or control\n');process.exitCode=1}
}
