// A single page, current attempt and outstanding message. The journal
// coordinator alone can commit a checkpoint or terminal response.
import {createHash,randomBytes} from 'node:crypto';
import {admitted} from './sources.mjs';

const id=x=>typeof x==='string' && /^[a-f0-9]{32}$/.test(x);
const digest=x=>typeof x==='string' && /^[a-f0-9]{64}$/.test(x);
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const valid=(v,message)=>{if(!v)throw Error(message);};

export const wire='sherloq.page-channel/1';
export const faults=['none','before-commit','after-commit','lost-reply','silent','end-before-commit','end-after-commit'];

// The main loop can end after the last HTTP route already failed. The
// about:blank fragment never leaves this context. It is not a receipt.
export function watchLoopExit(page,channel,stop){
  page.on('framenavigated',frame=>{
    if(channel.detached||frame!==page.mainFrame())return;
    const match=/^about:blank#sherloq-stop\/([0-9a-f]{32})\/(idle|[0-9a-f]{32})\/(startup|next|task|result|confirm)(\/gap|\/progress|\/both|\/context|\/import|\/initialize|\/hello)?$/.exec(frame.url());
    if(!match)return;
    const [,id,active,phase,gap]=match;
    if(channel.pageId?channel.pageId!==id:phase!=='startup')return;
    const idle=phase==='startup'||phase==='next';
    if(idle!==(active==='idle'))return;
    // The previous confirmation could have reached Node even though the
    // page did not receive its reply. Never reuse that token for new work.
    const current=channel.job?.attempt;
    if(phase==='startup'&&channel.serial||idle&&current&&current===channel.lastEventAttempt)return;
    const previous=((phase==='confirm'||phase==='result')&&active===channel.finalToken?.attempt)||
      (phase==='confirm'&&active===channel.lastDeliveredAttempt&&channel.serial===channel.lastDeliveredSerial);
    if(!idle&&active!==current&&!previous)return;
    const reason={'/gap':'heartbeat','/progress':'progress','/both':'heartbeat and progress'}[gap];
    if(gap&&!reason){
      if(phase==='startup')stop(current,'Page loop stopped startup',gap.slice(1));
      return;
    }
    stop(current??(idle?undefined:active),'Page loop stopped '+phase+(reason?' after missed '+reason:''));
  });
}
export function validJob(job,registry) {
  return id(job?.attempt) && (job.collect===undefined||typeof job.collect==='boolean') &&
    (job.timeout===null ? job.collect===true :
      Number.isSafeInteger(job.timeout)&&job.timeout>0&&job.timeout<=2147483647) &&
    Array.isArray(job.modes) && job.modes.length>0 &&
    new Set(job.modes).size===job.modes.length &&
    job.modes.every(k=>['auto','cpu','mixed','webgpu','accelerated'].includes(k)) &&
    ['analysis','proxy','studio','views','batch','archive','residence'].includes(job.row?.kind) &&
    job.row.runnable===true && admitted(job,registry) && typeof job.row.id==='string';
}

export class Channel {
  constructor({emit,cut,inject='none',registry}){
    this.registry=registry;
    valid(faults.includes(inject),'Unknown disruption');
    this.session=randomBytes(16).toString('hex');
    this.emit=emit;this.cut=cut;this.inject=inject;
    this.serial=0;this.completed=0;this.retransmissions=0;this.detached=false;
    this.attempts=new Set();
  }
  open(message){
    valid(!this.detached && message?.schema===wire && id(message.page) && message.ready,'Wrong greeting');
    const fingerprint=hash(message);
    if(this.greeting) valid(this.greeting===fingerprint,'Unexpected page or version');
    else {
      this.greeting=fingerprint;
      this.pageId=message.page;
      this.emit({...message.ready,type:'ready',wire:{schema:wire,page:message.page,session:this.session}});
    }
    return {schema:wire,session:this.session};
  }
  assign(job){
    valid(this.greeting&&!this.detached&&!this.job&&!this.pending&&validJob(job,this.registry)&&
      !this.attempts.has(job.attempt),'Unexpected work or repeated attempt');
    valid(this.attempts.size<100000,'Session exhausted');
    this.attempts.add(job.attempt);
    this.job=job;
  }
  disrupt(kind){
    valid(this.job&&!this.detached&&kind!=='none'&&this.inject===kind,'Unbound disruption');
    this.inject='none';
    this.emit({type:'page-drill',drill:kind,session:this.session,attempt:this.job.attempt,serial:this.serial});
  }
  delivery(message){
    valid(this.greeting&&!this.detached&&message.session===this.session,'Wrong session');
    if(this.pending||!this.job||this.endLink)return {job:null};
    if(this.inject==='silent'){
      this.disrupt('silent');
      this.silent=true;
    }
    return {job:this.job,disruption:this.silent?'silent':null};
  }
  event(message){
    valid(this.greeting&&!this.detached&&message.session===this.session,'Stale session');
    const serial=message.serial,body=message.body;
    valid(Number.isSafeInteger(serial)&&serial>0&&id(body?.attempt),'Invalid delivery');
    const fingerprint=hash(message);
    if(serial===this.serial){
      valid(fingerprint===this.previous.fingerprint,'Conflicting retry');
      this.previous.retries++;
      this.retransmissions++;
      return this.previous.response;
    }
    valid(!this.pending&&!this.endLink&&serial===this.serial+1&&this.job?.attempt===body.attempt,
          'Expired, skipped or competing delivery');
    const kind=body.type;
    valid(kind==='result'&&body.result||kind==='progress'&&body.detail||kind==='error',
          'Unexpected page response');
    const checkpoint=kind==='progress'&&!!body.detail.receipt;
    if(checkpoint)valid(!!body.detail.checkpoint,'Missing checkpoint');
    if(kind==='progress')valid(checkpoint===!!body.detail.checkpoint,'Missing receipt');
    this.serial=serial;
    this.lastEventAttempt=body.attempt;
    let acknowledge;
    const response=new Promise(resolve=>{acknowledge=resolve;});
    this.previous={fingerprint,response,retries:0};
    if(checkpoint&&this.inject==='before-commit'){
      this.disrupt('before-commit');this.detach();this.cut('before-commit');
      acknowledge({cut:true});
      return response;
    }
    const token={session:this.session,serial,attempt:body.attempt,kind:checkpoint?'checkpoint':'end',
      previousRetransmissions:this.retransmissions};
    if(checkpoint||kind==='result')this.pending={token,acknowledge};
    const fault=['FRAME_TIMEOUT','FRAME_LOAD','FRAME_CONTEXT','FRAME_PROGRESS','FRAME_EXECUTION',
      'FRAME_BUSY','FRAME_INPUT','FRAME_BOOT','FRAME_RENDER','FRAME_IMPORT'].includes(body.code)?body.code:'page-error';
    const name=this.job.collect&&['RangeError','TypeError','ReferenceError','Error','AbortError',
      'OperationError','NotSupportedError','QuotaExceededError','OutOfMemoryError','DataError',
      'InvalidStateError','CompileError','RuntimeError'].includes(body.code)?body.code:fault;
    const site=this.job.collect&&typeof body.site==='string'&&/^[a-zA-Z0-9._-]{1,70}\.m?js:\d{1,8}:\d{1,8}$/.test(body.site)?
      ' '+body.site:'';
    const output=kind==='progress'?{detail:body.detail}:kind==='result'?{result:body.result}:
      {code:name,message:'Portable page operation failed '+name+site};
    const stop=kind==='result'&&this.inject==='end-before-commit';
    if(stop)this.disrupt('end-before-commit');
    this.emit({type:kind,attempt:body.attempt,...output,...(this.pending?{wire:token}:{})});
    if(stop){this.detach();this.cut('end-before-commit');return response;}
    if(!this.pending)acknowledge({serial});
    return response;
  }
  commit({token,link}){
    const p=this.pending;
    valid(!this.detached && p && digest(link) && token?.session===this.session &&
          token.serial===this.serial && token.attempt===this.job?.attempt && token.kind===p.token.kind &&
          token.previousRetransmissions===p.token.previousRetransmissions,
          'Stale or unbound commit');
    this.pending=null;
    const cut=token.kind==='checkpoint'?'after-commit':'end-after-commit';
    if(this.inject===cut){
      this.disrupt(cut);this.detach();this.cut(cut);p.acknowledge({cut:true});return;
    }
    if(token.kind==='end'){
      this.endLink=link;
      this.finalToken=token;
      this.job=null;
    }
    p.acknowledge({serial:token.serial,link});
  }
  delivered({session,link}){
    valid(!this.detached&&this.session===session&&digest(link)&&
      (this.endLink===link||this.lastDelivered===link),'Wrong final acknowledgement');
    if(this.endLink===link){
      this.completed++;
      this.lastDelivered=link;
      this.lastDeliveredAttempt=this.finalToken.attempt;
      this.lastDeliveredSerial=this.serial;
      this.endLink=null;
      this.emit({type:'page-confirmed',token:this.finalToken,link});
      this.finalToken=null;
    }
    return {committed:link};
  }
  detach(){
    this.detached=true;
    this.pending?.acknowledge({cut:true});
    this.pending=null;
  }
}
