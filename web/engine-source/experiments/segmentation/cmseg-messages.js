import {EngineError} from '../../src/errors.js';
import {installWorkerMessageProtocol,workerMessageFailure} from '../../src/worker-message-protocol.js';

const unreadable=(error,label)=>error?.name==='DataCloneError'?workerMessageFailure(label):error;
const postFailed=(error,label)=>error?.name==='DataCloneError'?
  workerMessageFailure(label,'postMessage','send-failed'):error;
const remote=(packet,fallback)=>new EngineError(packet.code??packet.error?.code??fallback,
  packet.error?.message??packet.error,{details:packet.details??packet.error?.details});

// Each CNN request leases the port until one terminal response or incident.
export function requestCmsegCnn(worker,request,signal,onProgress,checkHeap,cancelText,unlock,drop){
  return new Promise((resolve,reject)=>{
    const label='cmseg-cnn-response';
    let settled=false;
    const cleanup=()=>{
      // A progress callback may abort synchronously, then throw.
      if(settled)return false;
      settled=true;
      signal?.removeEventListener('abort',abort);
      channel.dispose();worker.onerror=null;unlock?.();
      return true;
    };
    const abort=()=>{
      if(!cleanup())return;
      try{drop?.();}catch(error){reject(error);return;}
      reject(new EngineError('CANCELLED',cancelText));
    };
    const channel=installWorkerMessageProtocol(worker,data=>{
      if(data.phase!==undefined){
        if(data.ok!==undefined||!(data.phase==='model-load'||data.phase==='inference'&&data.stage===request.kind))
          throw workerMessageFailure(label,'message','invalid-progress');
        onProgress?.(data);return;
      }
      if(typeof data.ok!=='boolean')throw workerMessageFailure(label,'message','invalid-response');
      if(!data.ok)throw remote(data,'MODEL_FAILED');
      checkHeap(data.heapBytes);
      if(cleanup())resolve(data);
    },{label,onFailure:error=>{if(cleanup())reject(unreadable(error,label));}});
    worker.onerror=event=>channel.fail(new EngineError('WORKER_FAILED',event.message));
    signal?.addEventListener('abort',abort,{once:true});
    if(signal?.aborted)return abort();
    try{channel.post(request);}
    catch(error){channel.fail(postFailed(error,'cmseg-cnn-request'));}
  });
}

// A messageerror carries no id. Settle this port's requests only. Ownership
// of the Worker and its credit stays with the pool, including retirement retry.
export function attachCmsegPort(entry,scope){
  const {worker,pending}=entry,label=scope+'-response';
  let closed;
  const close=error=>{
    if(closed)return;
    closed=unreadable(error,label);
    channel.dispose();worker.onerror=null;
    for(const job of pending.values())job.reject(closed);
    pending.clear();
  };
  const channel=installWorkerMessageProtocol(worker,data=>{
    if(data.code==='WORKER_MESSAGE_FAILED'&&data.ok===false)throw remote(data);
    const job=pending.get(data.id);
    if(!job||typeof data.ok!=='boolean')throw workerMessageFailure(label,'message','invalid-response');
    const error=data.ok?null:remote(data,'COMPUTE_FAILED');
    pending.delete(data.id);
    if(error)job.reject(error);else job.resolve(data);
  },{label,onFailure:close});
  worker.onerror=event=>channel.fail(new EngineError('WORKER_FAILED',event.message));
  entry.closeChannel=close;
  entry.call=(id,data,transfer)=>new Promise((resolve,reject)=>{
    if(closed)return reject(closed);
    pending.set(id,{resolve,reject});
    try{channel.post({...data,id},transfer);}
    catch(error){channel.fail(postFailed(error,scope+'-request'));}
  });
}

// Worker side. A failed request may have no readable id. The receiver knows
// which port failed. If the error packet itself fails, use Worker.onerror.
export function serveCmseg(port,scope,handle){
  const label=scope+'-request',cnn=scope==='cmseg-cnn';
  const report=error=>{
    const failure=error?.code==='WORKER_MESSAGE_FAILED'?error:workerMessageFailure(label);
    try{port.postMessage({ok:false,code:failure.code,error:failure.message,details:failure.details});}
    catch(cause){queueMicrotask(()=>{throw cause;});}
  };
  const send=(packet,transfer)=>{
    if(channel.failed)return;
    try{channel.post(packet,transfer);}
    catch(error){
      const failure=workerMessageFailure(scope+'-response','postMessage','send-failed');
      channel.fail(failure);throw error;
    }
  };
  const channel=installWorkerMessageProtocol(port,async data=>{
    if(!cnn){
      if(!Number.isSafeInteger(data.id)||data.id<1||typeof data.type!=='string')
        throw workerMessageFailure(label,'message','invalid-request');
      return handle(data,send);
    }
    if(!['encoder','bypass','decoder'].includes(data.kind)||!data.model)
      throw workerMessageFailure(label,'message','invalid-request');
    let response;
    try{response=await handle(data,send);}
    catch(error){response={ok:false,code:error?.code??'MODEL_FAILED',error:String(error?.message??error)};}
    // The CNN handler's finally retires tensors before its one terminal post.
    send(response,response.ok?Object.values(response.values).map(v=>v.data.buffer):[]);
  },{label,onFailure:report});
}
