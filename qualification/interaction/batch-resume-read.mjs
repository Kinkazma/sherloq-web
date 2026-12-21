// Receiver only. Check actual client requests separately from displayed reuse.
import {isDeepStrictEqual as same} from 'node:util';

const pca='colors.pca',planes='noise.planes';
const sha=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const sources=['b0793d2adda0fa6ae899c03989482bff9a42d3d5690fc7e3648f2795d730c23a',
  '596aa1e7cb875eb79f437e310381d26b338a81c2da23439704a73c4651e8c4bb'];
const duration=t=>Number.isSafeInteger(t)&&t>=0;
const check=v=>{if(!v)throw Error();};

function trace({calls,owners,stop,events,dropped}){
  check(dropped===0&&stop.visible&&stop.clicked&&stop.fraction===.5&&duration(stop.ms));
  const order=[1,2].flatMap(turn=>[0,1].map(image=>({turn,image,op:turn===1?pca:planes})));
  check(same(calls,order.map(c=>({...c,returned:true}))));
  check(owners.length>0&&[1,2].every(n=>owners.some(o=>o.opened===n))&&
    owners.every(o=>[1,2].includes(o.opened)&&o.opened===o.closed&&o.refused===false));
  const actions=[...order.slice(0,2),...order.slice(0,2).map(c=>({...c,turn:2})),...order.slice(2)];
  check(events.length===2*actions.length);
  for(const [i,task] of actions.entries()){
    const step=events[2*i],next=events[2*i+1];
    check(same(step,{...task,phase:[2,3].includes(i)?'tool-reused':'tool'}));
    check(next.phase==='pass-progress'&&next.turn===task.turn&&next.total===4&&
      next.completed===[1,2,1,2,3,4][i]&&duration(next.ms));
  }
}

function evidence(row,op,reused){
  check(row.op===op&&row.reused===reused&&row.done===true&&(op!==planes||row.bitZero===true));
  check(same(row.files.map(f=>f.kind),['json','png','metadata']));
  for(const f of row.files)check(Number.isSafeInteger(f.bytes)&&f.bytes>0&&sha(f.sha256));
}

function snapshots(a,b){
  check(a.cancelled===true&&a.resume==='enabled'&&a.resumptions===0&&
    b.cancelled===false&&b.resume==='hidden'&&b.resumptions===1);
  check(sha(a.edition)&&a.edition===b.edition);
  for(const step of [a,b])check(step.samePlan===true&&step.errors===0&&same(step.images.map(x=>x.source),sources));
  for(let i=0;i<2;i++){
    const before=a.images[i],after=b.images[i];
    check(before.state==='incomplete'&&after.state==='done'&&before.runs.length===1&&after.runs.length===2);
    evidence(before.runs[0],pca,false);
    evidence(after.runs[0],pca,true);
    evidence(after.runs[1],planes,false);
    check(same(before.runs[0].files,after.runs[0].files));
  }
}

export function verifyBatchResume(doc){
  try{
    check(doc.schema==='sherloq.batch-resume/1'&&doc.scenario==='batch-resume'&&
      ['passed','finished'].includes(doc.status)&&doc.step==='close'&&doc.reason===null);
    check(same(doc.sources,sources)&&same(doc.ready,[true,true])&&doc.selected===2);
    check(doc.transitions.length===3&&doc.transitions.every(t=>t.entered&&t.open&&t.count===2&&duration(t.ms)));
    check(doc.transitions[1].incomplete&&!doc.transitions[1].finished&&
      !doc.transitions[2].incomplete&&doc.transitions[2].finished);
    trace(doc.trace);
    snapshots(doc.start,doc.resume);
    const rows=doc.rows;
    check(rows.studies===2&&rows.errors===0&&same(rows.images.map(i=>i.index).sort(),[0,1]));
    for(const image of rows.images){
      check(same(image.entries.map(e=>e.op),[pca,planes]));
      check(image.entries.every(e=>e.done===true&&e.visible===true&&e.view===true));
    }
    return doc.closed===true&&same(doc.cleanup,{disposed:true,files:0,bytes:0});
  }catch{return false;}
}
