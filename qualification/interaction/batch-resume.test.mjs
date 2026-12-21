import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {resumeInputs} from './batch-resume.mjs';
import {verify} from './dispatch.mjs';

const pca='colors.pca',planes='noise.planes',key='batch-resume';
const files=await resumeInputs();
const sources=files.map(f=>createHash('sha256').update(f.buffer).digest('hex'));
function sample(){
  const job=(op,reused)=>({op,reused,done:true,...(op===planes&&{bitZero:true}),
    files:['json','png','metadata'].map((kind,i)=>({kind,bytes:123+i,sha256:String(i).repeat(64)}))});
  const state=paused=>({cancelled:paused,resume:paused?'enabled':'hidden',
    resumptions:paused?0:1,samePlan:true,edition:'f'.repeat(64),errors:0,
    images:sources.map(source=>({source,state:paused?'incomplete':'done',
      runs:paused?[job(pca,false)]:[job(pca,true),job(planes,false)]}))});
  const calls=[],events=[];
  for(const [turn,op,phase,n] of [[1,pca,'tool',1],[2,pca,'tool-reused',1],[2,planes,'tool',3]]){
    for(const image of [0,1]){
      if(phase==='tool')calls.push({turn,op,image,returned:true});
      events.push({turn,op,image,phase},{phase:'pass-progress',turn,completed:n+image,total:4,ms:123});
    }
  }
  return {scenario:key,schema:'sherloq.batch-resume/1',step:'close',status:'finished',reason:null,
    sources:[...sources],ready:[true,true],selected:2,closed:true,cleanup:{disposed:true,files:0,bytes:0},
    transitions:[0,1,2].map(n=>({ms:123,count:2,entered:true,open:true,finished:n===2,incomplete:n===1})),
    start:state(true),resume:state(false),trace:{calls,events,owners:[1,2].map(n=>({opened:n,closed:n,refused:false})),
      dropped:0,stop:{visible:true,clicked:true,fraction:.5,ms:123}},
    rows:{errors:0,studies:2,images:[0,1].map(index=>({index,entries:[pca,planes].map(op=>
      ({op,done:true,visible:true,view:true}))}))}};
}

test('two pinned inputs and the complete interruption receipt',()=>{
  assert.equal(new Set(sources).size,2);
  assert.equal(verify(key,sample()),true);
  assert.equal(verify('batch-ui',sample()),false);
});

for(const [name,mutate] of Object.entries({
  redundantCall:r=>r.trace.calls.push({...r.trace.calls[0],turn:2}),
  falseReuse:r=>r.trace.events[4].phase='tool',
  missingCall:r=>r.trace.calls.pop(),
  missingEvent:r=>r.trace.events.pop(),
  partialTrace:r=>r.trace.dropped++,
  missingProgress:r=>r.transitions[1].entered=false,
  missedClick:r=>r.trace.stop.clicked=false,
  absentInput:r=>r.start.images.pop(),
  wrongSource:r=>r.resume.images.reverse(),
  wrongPlan:r=>r.resume.samePlan=false,
  wrongEdition:r=>r.start.edition='0'.repeat(64),
  changedEvidence:r=>r.resume.images[0].runs[0].files[2].sha256='a'.repeat(64),
  absentResult:r=>r.start.images[0].runs[0].files[1].sha256=null,
  wrongBit:r=>r.resume.images[0].runs[1].bitZero=false,
  concealedResult:r=>r.rows.images[0].entries[1].visible=false,
  refusedClient:r=>r.trace.owners[1].refused=true,
  remainingFile:r=>r.cleanup.files=1,
  unidentifiedStorage:r=>delete r.cleanup.bytes
}))test(name,()=>{
  const receipt=sample();
  mutate(receipt);
  assert.equal(verify(key,receipt),false);
});
