import {installWorkerMessageProtocol,workerMessageFailure} from '../../src/worker-message-protocol.js';

// A failed deserialization can lose the entire packet, including its id.
// The parent can still close the owning worker and reject its outstanding job.
export function installFeatureWorker(port,name,calculate){
  const label=name+'-request';
  const report=error=>{
    const failure=error?.code==='WORKER_MESSAGE_FAILED'?error:workerMessageFailure(label);
    try{port.postMessage({ok:false,code:failure.code,error:failure.message,details:failure.details});}
    catch(cause){queueMicrotask(()=>{throw cause;});}
  };
  const channel=installWorkerMessageProtocol(port,async data=>{
    if(!Number.isSafeInteger(data.id)||data.id<=0||!['init','load','compute','clear'].includes(data.kind))
      throw workerMessageFailure(label,'message','invalid-request');
    let response;
    try{response=await calculate(data);}
    catch(error){response={id:data.id,ok:false,error:String(error?.message??error)};}
    if(channel.failed)return;
    try{channel.post(response,response.values?[response.values.buffer]:[]);}
    catch{channel.fail(workerMessageFailure(name+'-response','postMessage','send-failed'));}
  },{label,onFailure:report});
  return channel;
}
