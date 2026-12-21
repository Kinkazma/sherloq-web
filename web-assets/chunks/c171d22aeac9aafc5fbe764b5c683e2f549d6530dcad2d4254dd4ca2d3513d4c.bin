import {installWorkerMessageProtocol,workerMessageFailure} from '../../src/worker-message-protocol.js';

// One job at a time. VIG and TNT also consume the CPU worker's string errors.
export function installInferenceWorker(port,calculate){
  const label='segmentation-request';
  const report=error=>{
    const failure=error?.code==='WORKER_MESSAGE_FAILED'?error:workerMessageFailure(label);
    try{
      port.postMessage({ok:false,code:failure.code,error:failure.message,details:failure.details});
    }catch(cause){
      // An async rejection alone does not reach the parent's Worker.onerror.
      queueMicrotask(()=>{throw cause;});
    }
  };
  const send=(data,transfer=[])=>{
    try{channel.post(data,transfer);}
    catch(cause){
      channel.fail(workerMessageFailure('segmentation-response','postMessage','send-failed'));
      throw cause;
    }
  };
  const channel=installWorkerMessageProtocol(port,async data=>{
    if(!(data.input instanceof Float32Array)||!data.model||typeof data.modelUrl!=='string')
      throw workerMessageFailure(label,'message','invalid-request');
    let response;
    try{response=await calculate(data,send);}
    catch(error){response={ok:false,code:error?.code??'MODEL_FAILED',error:String(error?.message??error)};}
    // Let tensor cleanup finish before publishing the one terminal response.
    if(!channel.failed)send(response,response.ok?[response.raw.buffer]:[]);
  },{label,onFailure:report});
  return channel;
}
