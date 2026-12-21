import {EngineError} from '../../src/errors.js';
import {installWorkerMessageProtocol,workerMessageFailure} from '../../src/worker-message-protocol.js';

const unreadable=(error,label)=>error?.name==='DataCloneError'?workerMessageFailure(label):error;
const remote=(packet,fallback)=>new EngineError(packet.code??fallback,packet.error,{details:packet.details});
function send(channel,data,label){
  try{channel.post(data);}
  catch(error){
    if(error?.name==='DataCloneError')throw workerMessageFailure(label,'postMessage','send-failed');
    throw error;
  }
}

// The shared ONNX tail emits progress, then one response without a request id.
export function runFeatureTail(worker,name,request,{signal,onProgress,validate}){
  return new Promise((resolve,reject)=>{
    const label=name+'-tail-response';
    const cleanup=()=>{
      signal?.removeEventListener('abort',abort);
      channel.dispose();worker.onerror=null;
    };
    const fail=error=>{cleanup();reject(unreadable(error,label));};
    const abort=()=>fail(new EngineError('CANCELLED',name.toUpperCase()+' inference cancelled'));
    const channel=installWorkerMessageProtocol(worker,data=>{
      if(data.phase!==undefined){
        if(data.ok!==undefined||!['model-load','inference'].includes(data.phase))
          throw workerMessageFailure(label,'message','invalid-progress');
        onProgress?.({phase:data.phase});return;
      }
      if(typeof data.ok!=='boolean')throw workerMessageFailure(label,'message','invalid-response');
      if(!data.ok)throw remote(data,'MODEL_FAILED');
      validate(data);cleanup();resolve(data);
    },{label,onFailure:fail});
    worker.onerror=event=>fail(new EngineError('WORKER_FAILED',event.message));
    signal?.addEventListener('abort',abort,{once:true});
    if(signal?.aborted)return abort();
    try{send(channel,request,name+'-tail-request');}
    catch(error){fail(error);}
  });
}

// Each entry owns one sequential chain init -> load -> compute(s) -> clear.
// If an id is lost, the response cannot be routed. Reject this entry's pending
// work and let the existing pool owner unwind the operation and its leases.
export function connectFeatureWorker(entry,name,heap){
  const {pending,worker}=entry,label=name+'-response';
  entry.requestLabel=name+'-request';
  const channel=entry.channel=installWorkerMessageProtocol(worker,data=>{
    if(data.ok===false&&data.code==='WORKER_MESSAGE_FAILED')throw remote(data);
    const job=Number.isSafeInteger(data.id)&&data.id>0&&pending.get(data.id);
    if(!job)throw workerMessageFailure(label,'message','unexpected-id');
    if(typeof data.ok!=='boolean')throw workerMessageFailure(label,'message','invalid-response');
    if(!data.ok)throw remote(data,'COMPUTE_FAILED');
    if(data.heapBytes!==heap)throw new EngineError('MEMORY_LIMIT',name+' worker heap');
    pending.delete(data.id);job.resolve(data);
  },{label,onFailure:error=>{
    const failure=unreadable(error,label);
    for(const job of pending.values())job.reject(failure);
    pending.clear();
  }});
  worker.onerror=event=>channel.fail(new EngineError('WORKER_FAILED',event.message));
}

export function requestFeatureJob(entry,message,id){
  return new Promise((resolve,reject)=>{
    entry.pending.set(id,{resolve,reject});
    try{send(entry.channel,{...message,id},entry.requestLabel);}
    catch(error){entry.pending.delete(id);reject(error);}
  });
}
